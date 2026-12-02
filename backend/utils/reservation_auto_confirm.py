"""Auto-confirm for paid reservations stuck in PAYMENT_AUTHORIZED.

В нормальном сценарии страница /payment/return вызывает
POST /reservations/{id}/confirm через секунды после оплаты, и бронь
превращается в аренду (PICKUP_READY). Но возврат с оплаты хрупкий:
при оплате через СБП/приложение банка пользователь часто не возвращается
в тот же браузер, где лежит pendingCheckout, или confirm падает из-за
офлайна постамата. Такая бронь застревала в PAYMENT_AUTHORIZED и через
2 часа после создания отменялась шедулером с возвратом холда.

Этот sweep вызывается из тика reservation_expiry (раз в 60 секунд),
ДО прохода экспирации, и делает две вещи:

1. Продлевает expires_at оплаченной брони до конца дня выдачи
   (pickup_at + 24 ч, либо created_at + 24 ч, если pickup_at пуст) —
   страховка для броней, оплаченных до выкатки продления в местах
   смены статуса.
2. Пытается выполнить тот же переход, что и confirm-эндпоинт: PIN,
   резерв ячейки через ESI, создание Rental(PICKUP_READY), статус
   CONFIRMED. Если постамат офлайн или ESI недоступен — просто ждёт
   следующего тика.

Тот же sweep выдаёт вещь броням, оформленным заранее: пока она на руках у
предыдущего клиента, на проверке после возврата или до начала выдачи
бронь ждёт оплаченной. Аренда с PIN создаётся, когда наступило время
выдачи и вещь готова к получению.

Свежие брони (моложе AUTO_CONFIRM_MIN_AGE_SECONDS) не трогаем, чтобы
не гоняться с confirm-запросом фронта сразу после оплаты.
"""
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from backend.core.database import SessionLocal
from backend.models.enums import (
    InventoryStatus,
    LockerStatus,
    RentalEventSource,
    RentalStatus,
    ReservationStatus,
)
from backend.models.inventory_unit import InventoryUnit
from backend.models.locker_location import LockerLocation
from backend.models.rental import Rental
from backend.models.rental_event import RentalEvent
from backend.models.reservation import Reservation
from backend.utils.esi_client import (
    EsiReserveError,
    locker_can_take_bookings,
    reserve_cell_with_pin,
)
from backend.utils.reservation_handover import (
    calculate_handover_pickup_expires_at,
    get_handover_blocker,
    waited_for_unit,
)
from backend.utils.reservation_utils import (
    calculate_paid_reservation_expires_at,
    calculate_planned_end_at,
    ensure_utc,
    generate_pickup_pin,
)

logger = logging.getLogger(__name__)

# Не трогаем бронь первые полторы минуты после создания: в это время
# фронт сам делает confirm со страницы возврата с оплаты.
AUTO_CONFIRM_MIN_AGE_SECONDS = 90


async def auto_confirm_paid_reservations(*, now: datetime | None = None) -> None:
    now = now or datetime.now(timezone.utc)
    min_created = now - timedelta(seconds=AUTO_CONFIRM_MIN_AGE_SECONDS)

    async with SessionLocal() as db:
        stmt = select(Reservation).where(
            Reservation.status == ReservationStatus.PAYMENT_AUTHORIZED,
            Reservation.created_at <= min_created,
        ).order_by(func.coalesce(Reservation.pickup_at, Reservation.created_at), Reservation.created_at)
        reservations = list((await db.scalars(stmt)).all())
        if not reservations:
            return

        # ── Шаг 1: продление. Коммитим отдельно, чтобы падение ESI на
        # шаге 2 не откатило продление и бронь не умерла в проходе
        # экспирации. ──
        extended = 0
        due_ids = []
        for reservation in reservations:
            deadline = calculate_paid_reservation_expires_at(reservation)
            if ensure_utc(reservation.expires_at) < deadline:
                reservation.expires_at = deadline
                extended += 1
            if deadline > now and (
                reservation.pickup_at is None or ensure_utc(reservation.pickup_at) <= now
            ):
                due_ids.append(reservation.id)
        if extended:
            try:
                await db.commit()
                logger.info("Extended expires_at for %d paid reservation(s)", extended)
            except Exception:
                await db.rollback()
                logger.exception("Failed to commit paid reservation extension")
                return

    # Отдельная сессия на выдачу освобождает блокировку и позволяет
    # обработать остальные брони после сбоя ESI.
    for reservation_id in due_ids:
        async with SessionLocal() as db:
            try:
                reservation = await db.get(Reservation, reservation_id)
                if reservation is not None:
                    await _confirm_reservation(db, reservation, now)
            except EsiReserveError as exc:
                await db.rollback()
                logger.warning(
                    "Auto-confirm: ESI reserve failed for reservation %s: %s (will retry)",
                    reservation_id,
                    exc,
                )
            except Exception:
                await db.rollback()
                logger.exception("Auto-confirm failed for reservation %s", reservation_id)


async def _confirm_reservation(db, reservation: Reservation, now: datetime) -> None:
    """Повторяет переход confirm-эндпоинта (routers/reservation.py)."""
    inventory_unit = await db.get(
        InventoryUnit, reservation.inventory_unit_id, with_for_update=True, populate_existing=True
    )
    await db.refresh(reservation)
    if reservation.status != ReservationStatus.PAYMENT_AUTHORIZED or ensure_utc(reservation.expires_at) <= now:
        return
    # Фронт мог успеть подтвердить параллельно — тогда rental уже есть.
    existing = (
        await db.scalars(
            select(Rental).where(Rental.reservation_id == reservation.id).limit(1)
        )
    ).first()
    if existing is not None:
        if reservation.status == ReservationStatus.PAYMENT_AUTHORIZED:
            reservation.status = ReservationStatus.CONFIRMED
            reservation.confirmed_at = now
            await db.commit()
        return

    locker = await db.get(LockerLocation, reservation.locker_id)
    if locker is None or not locker_can_take_bookings(locker):
        # Постамат офлайн/не бронируем — подождём следующего тика.
        return

    blocker = await get_handover_blocker(db, reservation, inventory_unit, now=now)
    if blocker is not None:
        # Штатное ожидание (вещь на руках или на проверке) может длиться
        # днями, поэтому не warning: иначе лог зарастает строкой в минуту.
        logger.debug(
            "Auto-confirm: reservation %s is waiting for its unit (%s)",
            reservation.id,
            blocker,
        )
        return

    pickup_pin = generate_pickup_pin()
    await reserve_cell_with_pin(
        db,
        locker_id=reservation.locker_id,
        cell_id=inventory_unit.locker_cell_id,
        pin=pickup_pin,
    )

    # Пока ходили в ESI, фронт мог успеть подтвердить бронь сам —
    # перечитываем статус, чтобы не создать вторую аренду.
    await db.refresh(reservation)
    if reservation.status != ReservationStatus.PAYMENT_AUTHORIZED:
        await db.rollback()
        return

    starts_at = (
        ensure_utc(reservation.pickup_at) if reservation.pickup_at is not None else now
    )
    waited = starts_at <= now and await waited_for_unit(
        db, reservation, inventory_unit.id
    )
    rental = Rental(
        user_id=reservation.user_id,
        reservation_id=reservation.id,
        inventory_unit_id=reservation.inventory_unit_id,
        pickup_locker_id=reservation.locker_id,
        pickup_pin=pickup_pin,
        status=RentalStatus.PICKUP_READY,
        pickup_expires_at=calculate_handover_pickup_expires_at(
            now, starts_at, waited=waited, booked_at=reservation.created_at
        ),
        starts_at=starts_at,
        planned_end_at=calculate_planned_end_at(
            starts_at,
            reservation.duration_type,
            reservation.duration_value,
        ),
    )
    reservation.status = ReservationStatus.CONFIRMED
    reservation.confirmed_at = now
    # После проверки оператором вещь числится AVAILABLE — с этого момента
    # она отложена под выдачу.
    if inventory_unit.status == InventoryStatus.AVAILABLE:
        inventory_unit.status = InventoryStatus.RESERVED
    db.add(rental)
    await db.flush()
    db.add(
        RentalEvent(
            rental_id=rental.id,
            event_type="reservation_confirmed",
            from_status=None,
            to_status=RentalStatus.PICKUP_READY,
            source=RentalEventSource.SYSTEM,
            payload_json={
                "reservationId": str(reservation.id),
                "trigger": "auto_confirm_scheduler",
            },
        )
    )
    await db.commit()
    logger.info(
        "Auto-confirmed paid reservation %s into rental %s",
        reservation.id,
        rental.id,
    )
