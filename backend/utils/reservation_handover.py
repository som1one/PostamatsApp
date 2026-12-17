"""Очередь на вещь: что можно бронировать и когда бронь становится арендой.

Бронь создаётся по календарю, поэтому вещь может быть занята прямо
сейчас — на руках у клиента, на проверке после возврата, отложена в
ячейке под чужую выдачу — но свободна на выбранные даты. Аренда же — это
PIN на конкретную ячейку: создать её можно, только когда вещь лежит в
постамате и ни за кем не числится. До этого оплаченная бронь ждёт в
PAYMENT_AUTHORIZED, и её дожимает ``auto_confirm_paid_reservations``.

Две незавершённые аренды на одну вещь недопустимы: подтверждение возврата
в админке закрывает все незавершённые аренды юнита разом, и следующая
аренда пропала бы вместе с вернувшейся.
"""
from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import and_, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from backend.models.enums import (
    InventoryStatus,
    LockerCellStatus,
    RentalEventSource,
    RentalStatus,
    ReservationStatus,
)
from backend.models.inventory_unit import InventoryUnit
from backend.models.locker_cell import LockerCell
from backend.models.rental import Rental
from backend.models.rental_event import RentalEvent
from backend.models.reservation import Reservation
from backend.models.user import User
from backend.utils.lockers_utils import LOCKER_CELL_STATUSES_BLOCKING_AVAILABILITY
from backend.utils.products_utils import PLACED_INVENTORY_STATUSES
from backend.utils.reservation_utils import (
    DEFAULT_PAYMENT_WINDOW_MINUTES,
    LOCAL_DAY_TZ,
    calculate_paid_reservation_expires_at,
    calculate_pickup_expires_at,
    calculate_planned_end_at,
    ensure_utc,
)

ACTIVE_RESERVATION_STATUSES = (
    ReservationStatus.CREATED,
    ReservationStatus.AWAITING_PAYMENT,
    ReservationStatus.PAYMENT_AUTHORIZED,
)

# Аренда оформлена, вещь лежит в ячейке и ждёт своего клиента.
AWAITING_PICKUP_RENTAL_STATUSES = (
    RentalStatus.PICKUP_READY,
    RentalStatus.PICKUP_OPENED,
)

# Вещь на руках у клиента (или возврат ещё не закрыт).
ON_HANDS_RENTAL_STATUSES = (
    RentalStatus.ACTIVE,
    RentalStatus.OVERDUE,
    RentalStatus.RETURN_IN_PROGRESS,
    RentalStatus.INCIDENT,
)

UNFINISHED_RENTAL_STATUSES = AWAITING_PICKUP_RENTAL_STATUSES + ON_HANDS_RENTAL_STATUSES

ON_HANDS_UNIT_STATUSES = (
    InventoryStatus.RENTED,
    InventoryStatus.RETURN_PENDING,
)

# Вещь в ячейке и проверена оператором — её можно выдавать. Всё остальное
# (AWAITING_CONFIRMATION, MAINTENANCE, …) ждёт человека.
HANDOVER_READY_UNIT_STATUSES = (
    InventoryStatus.AVAILABLE,
    InventoryStatus.RESERVED,
)

# Вернувшуюся вещь нельзя бронировать, пока оператор её не проверил, —
# поэтому AWAITING_CONFIRMATION сюда не входит.
BOOKABLE_IN_CELL_STATUSES = tuple(
    status
    for status in PLACED_INVENTORY_STATUSES
    if status != InventoryStatus.AWAITING_CONFIRMATION
)

NEXT_BOOKING_NOTICE_EVENT = "next_booking_notice"

# An overdue unit outside the locker has no reliable return date.
# Leave room for conversion to the local time zone.
UNKNOWN_RETURN = datetime(9999, 12, 30, tzinfo=timezone.utc)


def is_unit_on_hands(unit: InventoryUnit) -> bool:
    return unit.locker_cell_id is None and unit.status in ON_HANDS_UNIT_STATUSES


def latest_booking_pickup(start: datetime, booked_at: datetime, payment_by: datetime | None = None) -> datetime:
    """Клиент может оплатить в конце окна оплаты и забрать вещь в конце окна выдачи."""
    if payment_by is None:
        payment_by = min(start, booked_at) + timedelta(minutes=DEFAULT_PAYMENT_WINDOW_MINUTES)
    return calculate_handover_pickup_expires_at(
        max(start, payment_by), start, waited=False, booked_at=booked_at
    )


def pickup_day_end(start: datetime) -> datetime:
    """Исключающая граница выдачи в выбранный день по Москве."""
    local = start.astimezone(LOCAL_DAY_TZ)
    return local.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)


def booking_occupied_until(
    start: datetime, booked_at: datetime, duration_type: str, duration_value: int, *,
    payment_by: datetime | None = None, existing: bool = False,
) -> datetime:
    # Для новой посуточной аренды можно ограничить получение полуночью.
    # Уже обещанные окна учитываем целиком, не сдвигая чужую выдачу.
    if duration_type.strip().lower() == "day" and not existing:
        latest = pickup_day_end(start)
    else:
        latest = latest_booking_pickup(start, booked_at, payment_by)
    return calculate_planned_end_at(latest, duration_type, duration_value)


async def daily_pickup_limit(
    db: AsyncSession, *, unit_id: UUID, start: datetime, days: int, now: datetime,
    exclude_reservation_id: UUID | None = None,
) -> datetime | None:
    """До какого момента можно забрать вещь и сохранить полные сутки аренды."""
    stmt = select(Reservation.pickup_at).where(
        Reservation.inventory_unit_id == unit_id,
        Reservation.status.in_(ACTIVE_RESERVATION_STATUSES),
        Reservation.pickup_at > ensure_utc(start),
        or_(Reservation.expires_at > now, Reservation.status == ReservationStatus.PAYMENT_AUTHORIZED),
    )
    if exclude_reservation_id is not None:
        stmt = stmt.where(Reservation.id != exclude_reservation_id)
    next_pickup = await db.scalar(stmt.order_by(Reservation.pickup_at).limit(1))
    if next_pickup is None:
        return None
    next_day = ensure_utc(next_pickup).astimezone(LOCAL_DAY_TZ).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    return ensure_utc(next_day - timedelta(days=days))


async def pickup_limit_before_next_booking(
    db: AsyncSession, reservation: Reservation, *, now: datetime,
    source_reservation_id: UUID | None = None,
) -> datetime | None:
    if reservation.duration_type.strip().lower() != "day":
        return None
    return await daily_pickup_limit(
        db, unit_id=reservation.inventory_unit_id,
        start=ensure_utc(reservation.pickup_at or reservation.created_at),
        days=reservation.duration_value, now=now,
        exclude_reservation_id=source_reservation_id or reservation.id,
    )


def bookable_unit_locations():
    """Единица и её постамат в ячейке или по незавершённой аренде."""
    in_cell_stmt = (
        select(InventoryUnit)
        .join(LockerCell, InventoryUnit.locker_cell_id == LockerCell.id)
        .where(
            InventoryUnit.status.in_(BOOKABLE_IN_CELL_STATUSES),
            LockerCell.status.not_in(LOCKER_CELL_STATUSES_BLOCKING_AVAILABILITY),
            LockerCell.status.not_in((LockerCellStatus.FAULT, LockerCellStatus.DISABLED)),
        )
    )
    on_hands_stmt = (
        select(InventoryUnit)
        .join(Rental, Rental.inventory_unit_id == InventoryUnit.id)
        .where(
            Rental.status.in_(UNFINISHED_RENTAL_STATUSES),
            InventoryUnit.locker_cell_id.is_(None),
            InventoryUnit.status.in_(ON_HANDS_UNIT_STATUSES),
        )
    )
    return (in_cell_stmt, LockerCell.locker_id), (on_hands_stmt, Rental.pickup_locker_id)


async def load_bookable_units(
    db: AsyncSession,
    *,
    locker_id: UUID | None,
    product_id: UUID,
    lock: bool = False,
) -> list[InventoryUnit]:
    async def load_units(locked_ids: list[UUID] | None = None) -> dict[UUID, InventoryUnit]:
        units = {}
        for stmt, location in bookable_unit_locations():
            stmt = stmt.where(InventoryUnit.product_id == product_id)
            if locker_id is not None:
                stmt = stmt.where(location == locker_id)
            if locked_ids is not None:
                stmt = stmt.where(InventoryUnit.id.in_(locked_ids)).execution_options(populate_existing=True)
            for unit in await db.scalars(stmt.order_by(InventoryUnit.created_at)):
                units.setdefault(unit.id, unit)
        return units

    units = await load_units()
    if lock and units:
        # Все оформления блокируют экземпляры в одном порядке и проверяют
        # пересечения после блокировки, включая свежие брони других клиентов.
        await db.scalars(
            select(InventoryUnit.id)
            .where(InventoryUnit.id.in_(units))
            .order_by(InventoryUnit.id)
            .with_for_update()
        )
        # За время ожидания блокировки вещь могла сменить статус или ячейку.
        units = await load_units(list(units))
    return list(units.values())


async def load_booking_conflicts(
    db: AsyncSession,
    units: list[InventoryUnit],
    *,
    now: datetime,
    exclude_reservation_id: UUID | None = None,
) -> dict[UUID, list[tuple[datetime, datetime]]]:
    """Интервалы, пересечение с которыми запрещает новую бронь."""
    by_id = {unit.id: unit for unit in units}
    conflicts: dict[UUID, list[tuple[datetime, datetime]]] = {unit_id: [] for unit_id in by_id}
    if not by_id:
        return conflicts

    reservations = await db.scalars(
        select(Reservation).where(
            Reservation.inventory_unit_id.in_(by_id),
            Reservation.status.in_(ACTIVE_RESERVATION_STATUSES),
            or_(Reservation.expires_at > now, Reservation.status == ReservationStatus.PAYMENT_AUTHORIZED),
        )
    )
    for reservation in reservations:
        if reservation.id == exclude_reservation_id:
            continue
        if reservation.status == ReservationStatus.PAYMENT_AUTHORIZED:
            if calculate_paid_reservation_expires_at(reservation) <= now:
                continue
        start = ensure_utc(reservation.pickup_at or reservation.created_at)
        end = booking_occupied_until(
            start, ensure_utc(reservation.created_at), reservation.duration_type, reservation.duration_value,
            existing=True,
            payment_by=ensure_utc(reservation.expires_at) if reservation.status != ReservationStatus.PAYMENT_AUTHORIZED else None,
        )
        conflicts[reservation.inventory_unit_id].append((start, end))

    rentals = await db.scalars(
        select(Rental).where(
            Rental.inventory_unit_id.in_(by_id),
            or_(
                Rental.status.in_(UNFINISHED_RENTAL_STATUSES),
                and_(Rental.status == RentalStatus.COMPLETED, Rental.actual_end_at >= now - timedelta(days=2)),
            ),
        )
    )
    for rental in rentals:
        if exclude_reservation_id is not None and rental.reservation_id == exclude_reservation_id:
            continue
        unit = by_id[rental.inventory_unit_id]
        start = ensure_utc(rental.starts_at or rental.created_at)
        end = ensure_utc(rental.planned_end_at)
        if rental.status == RentalStatus.COMPLETED:
            if unit.locker_cell_id is not None and unit.status in HANDOVER_READY_UNIT_STATUSES:
                continue
            end = ensure_utc(rental.actual_end_at) + timedelta(hours=24)
        elif rental.status in AWAITING_PICKUP_RENTAL_STATUSES:
            duration = end - start
            start = min(start, now)
            if rental.pickup_expires_at is not None and ensure_utc(rental.pickup_expires_at) > now:
                end = max(end, ensure_utc(rental.pickup_expires_at) + max(duration, timedelta()))
        elif is_unit_on_hands(unit):
            if end <= now or rental.status != RentalStatus.ACTIVE:
                end = UNKNOWN_RETURN
            else:
                # Новую выдачу в день возврата открывает оператор после проверки.
                local_end = end.astimezone(LOCAL_DAY_TZ)
                end = local_end.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
        conflicts[unit.id].append((start, end))
    return conflicts


async def find_unit_for_period(
    db: AsyncSession, units: list[InventoryUnit], *, start: datetime, end: datetime,
    now: datetime, exclude_reservation_id: UUID | None = None,
) -> InventoryUnit | None:
    conflicts = await load_booking_conflicts(
        db, units, now=now, exclude_reservation_id=exclude_reservation_id
    )
    return next((
        unit for unit in units
        if all(end <= blocked_from or blocked_until <= start
               for blocked_from, blocked_until in conflicts[unit.id])
    ), None)


def _queue_key(reservation: Reservation) -> tuple[datetime, datetime, str]:
    start = ensure_utc(reservation.pickup_at or reservation.created_at)
    return start, ensure_utc(reservation.created_at), str(reservation.id)


async def _is_unit_held_for_pickup(
    db: AsyncSession,
    unit_id: UUID,
    *,
    now: datetime,
    ignore_reservation_id: UUID | None = None,
) -> bool:
    """Лежит ли вещь в ячейке под чужую, ещё не начатую выдачу."""
    rentals = (
        await db.scalars(
            select(Rental).where(
                Rental.inventory_unit_id == unit_id,
                Rental.status.in_(AWAITING_PICKUP_RENTAL_STATUSES),
            )
        )
    ).all()
    for rental in rentals:
        if ignore_reservation_id is not None and rental.reservation_id == ignore_reservation_id:
            continue
        # Аренда, чей срок целиком в прошлом, — мусор из старых данных, а не
        # живая выдача: шедулер такие уже не трогает, и ждать её незачем.
        release_at = max(
            ensure_utc(rental.planned_end_at),
            ensure_utc(rental.pickup_expires_at or rental.planned_end_at),
        )
        if release_at > now:
            return True
    return False


async def get_handover_blocker(
    db: AsyncSession,
    reservation: Reservation,
    unit: InventoryUnit | None,
    *,
    now: datetime,
) -> str | None:
    """Почему бронь ещё нельзя превратить в аренду. ``None`` — можно.

    Коды уходят клиенту в ответе confirm, поэтому это часть API.
    """
    if unit is None or unit.locker_cell_id is None:
        return "unit_out"
    cell = await db.get(LockerCell, unit.locker_cell_id)
    if cell is None or cell.locker_id != reservation.locker_id:
        # Вернули в другой постамат города — PIN туда выдавать нельзя,
        # клиент бронировал этот адрес.
        return "unit_elsewhere"
    if unit.status not in HANDOVER_READY_UNIT_STATUSES:
        return "unit_not_ready"
    if await _is_unit_held_for_pickup(
        db, unit.id, now=now, ignore_reservation_id=reservation.id
    ):
        return "unit_held"
    if reservation.pickup_at is not None and ensure_utc(reservation.pickup_at) > now:
        return "pickup_scheduled"

    # Очередь: вещь уходит тому, чья выдача раньше. Иначе бронь на более
    # позднюю дату заняла бы ячейку первой, и ранняя её бы не дождалась.
    # Свои же брони не считаем — так выглядит перенос (старая + новая).
    others = (
        await db.scalars(
            select(Reservation).where(
                Reservation.inventory_unit_id == unit.id,
                Reservation.id != reservation.id,
                Reservation.user_id != reservation.user_id,
                Reservation.status.in_(ACTIVE_RESERVATION_STATUSES),
            )
        )
    ).all()
    own_key = _queue_key(reservation)
    for other in others:
        if ensure_utc(other.expires_at) <= now:
            continue
        if _queue_key(other) < own_key:
            return "queue"
    return None


async def release_unit_from_reservation(
    db: AsyncSession,
    reservation: Reservation,
    *,
    now: datetime,
) -> None:
    """Снимает с вещи резерв отменённой или истёкшей брони.

    Трогаем только RESERVED: вещь на руках, на проверке или в ремонте
    обязана остаться в своём статусе, даже если бронь на неё отменили.
    И только если на вещь больше никто не претендует.
    """
    await db.execute(
        update(Rental)
        .where(Rental.reservation_id == reservation.id, Rental.status == RentalStatus.SCHEDULED)
        .values(status=RentalStatus.CANCELLED, completed_at=now, cancel_reason="reservation_released")
    )
    unit = await db.get(InventoryUnit, reservation.inventory_unit_id)
    if unit is None or unit.status != InventoryStatus.RESERVED:
        return
    if await _is_unit_held_for_pickup(
        db, unit.id, now=now, ignore_reservation_id=reservation.id
    ):
        return
    others = (
        await db.scalars(
            select(Reservation).where(
                Reservation.inventory_unit_id == unit.id,
                Reservation.id != reservation.id,
                Reservation.status.in_(ACTIVE_RESERVATION_STATUSES),
            )
        )
    ).all()
    if any(ensure_utc(other.expires_at) > now for other in others):
        return
    unit.status = InventoryStatus.AVAILABLE


async def waited_for_unit(
    db: AsyncSession,
    reservation: Reservation,
    unit_id: UUID,
) -> bool:
    """Была ли вещь у кого-то другого уже после того, как её забронировали."""
    stmt = (
        select(Rental.id)
        .where(
            Rental.inventory_unit_id == unit_id,
            Rental.actual_end_at.is_not(None),
            Rental.actual_end_at > reservation.created_at,
        )
        .limit(1)
    )
    return (await db.scalars(stmt)).first() is not None


async def set_pickup_times(db: AsyncSession, rental: Rental, now: datetime) -> None:
    # Ячейку могли открыть вовремя, а подтверждение получить уже после полуночи.
    # Задержка подтверждения не должна сдвигать возврат на следующую бронь.
    start = min(now, ensure_utc(rental.pickup_expires_at)) if rental.pickup_expires_at else now
    rental.starts_at = start
    if rental.reservation_id is not None:
        reservation = await db.get(Reservation, rental.reservation_id)
        if reservation is not None:
            rental.planned_end_at = calculate_planned_end_at(
                start, reservation.duration_type, reservation.duration_value
            )


def prepare_pickup_rental(
    reservation: Reservation, existing: Rental | None, pin: str, now: datetime,
    starts_at: datetime, *, cell_id: UUID, waited: bool, pickup_limit: datetime | None,
) -> Rental:
    rental = existing if existing is not None else Rental(
        user_id=reservation.user_id, reservation_id=reservation.id,
        inventory_unit_id=reservation.inventory_unit_id, pickup_locker_id=reservation.locker_id,
    )
    rental.status = RentalStatus.PICKUP_READY
    rental.pickup_cell_id = cell_id
    rental.pickup_pin = pin
    rental.starts_at = starts_at
    rental.planned_end_at = calculate_planned_end_at(
        starts_at, reservation.duration_type, reservation.duration_value
    )
    rental.pickup_expires_at = calculate_handover_pickup_expires_at(
        now, starts_at, waited=waited, booked_at=reservation.created_at
    )
    if pickup_limit is not None:
        rental.pickup_expires_at = min(rental.pickup_expires_at, pickup_limit)
    return rental


def calculate_handover_pickup_expires_at(
    now: datetime,
    starts_at: datetime,
    *,
    waited: bool,
    booked_at: datetime,
) -> datetime:
    """Дедлайн забора для аренды, созданной из брони."""
    if starts_at > now:
        return starts_at + timedelta(hours=24)
    standard = calculate_pickup_expires_at(now)
    if waited or ensure_utc(booked_at) < starts_at:
        # Клиент бронировал день заранее, а вещь освободилась уже в этот
        # день. За ним остаётся весь день выдачи, а не три часа с момента,
        # о котором он не знал.
        return max(standard, starts_at + timedelta(hours=24))
    return standard


async def claim_next_booking_notice(
    db: AsyncSession,
    *,
    reservation: Reservation,
    unit: InventoryUnit | None,
) -> str | None:
    """Телефон клиента, у которого вещь на руках, если его пора предупредить.

    Возвращает номер один раз на аренду: отметку ставим событием, чтобы
    повторные confirm (обновление страницы оплаты) не слали SMS снова.
    """
    if unit is None:
        return None
    rental = (
        await db.scalars(
            select(Rental)
            .where(
                Rental.inventory_unit_id == unit.id,
                Rental.status.in_((RentalStatus.ACTIVE, RentalStatus.OVERDUE)),
                Rental.user_id != reservation.user_id,
            )
            .limit(1)
        )
    ).first()
    if rental is None:
        return None
    already_notified = (
        await db.scalars(
            select(RentalEvent.id)
            .where(
                RentalEvent.rental_id == rental.id,
                RentalEvent.event_type == NEXT_BOOKING_NOTICE_EVENT,
            )
            .limit(1)
        )
    ).first()
    if already_notified is not None:
        return None
    renter = await db.get(User, rental.user_id)
    if renter is None or not renter.phone:
        return None
    db.add(
        RentalEvent(
            rental_id=rental.id,
            event_type=NEXT_BOOKING_NOTICE_EVENT,
            from_status=rental.status,
            to_status=rental.status,
            source=RentalEventSource.SYSTEM,
            payload_json={"reservationId": str(reservation.id)},
        )
    )
    return renter.phone
