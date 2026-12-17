from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from backend.core.database import get_db
from backend.models.city import City
from backend.models.condition_report import ConditionReport
from backend.models.enums import (
    InventoryStatus,
    LockerCellStatus,
    PaymentStatus,
    PaymentType,
    RentalEventSource,
    RentalStatus,
    ReservationStatus,
    ReturnRequestStatus,
)
from backend.models.inventory_unit import InventoryUnit
from backend.models.locker_cell import LockerCell
from backend.models.locker_location import LockerLocation
from backend.models.payment import Payment
from backend.models.price_plan import PricePlan
from backend.models.product import Product
from backend.models.rental import Rental
from backend.models.rental_event import RentalEvent
from backend.models.reservation import Reservation
from backend.models.return_request import ReturnRequest
from backend.models.user import User
from backend.routers.admin.auth import get_current_admin
from backend.schemas.admin_panel_schemas import AdminManualRentalReturnPayload
from backend.utils.admin_audit import record_admin_audit
from backend.utils.admin_scope import ensure_locker_in_scope, ensure_rental_in_scope, franchise_city_ids
from backend.utils.bonus_ledger import accrue_rental_bonus
from backend.utils.inventory_tracking import add_inventory_movement
from backend.utils.lockers_utils import price_plan_to_minor_units
from backend.utils.payment_flow import release_reservation_payment
from backend.utils.rental_cancellation import (
    release_unit_kept_in_cell,
    replace_pickup_pin,
    reset_pin_after_pickup_cancel,
)
from backend.utils.rental_serialization import rental_is_overdue, serialize_rental_detail
from backend.utils.esi_client import (
    EsiDiscoveryError,
    EsiOpenError,
    EsiReserveError,
    fetch_machine_snapshot,
    locker_can_take_bookings,
    reserve_cell_with_pin,
    sync_cell_state,
)
from backend.utils.rental_return_flow import available_pickup_cell_for_return, lock_return_cell_for_attempt
from backend.utils.reservation_handover import ACTIVE_RESERVATION_STATUSES
from backend.utils.reservation_utils import (
    calculate_paid_reservation_expires_at,
    calculate_planned_end_at,
    ensure_utc,
    generate_pickup_pin,
)
from backend.utils.return_photos import (
    load_latest_returned_rentals,
    load_return_report_views,
    serialize_admin_return_report,
)
from backend.utils.return_requests import (
    ACTIVE_RETURN_REQUEST_STATUSES,
    return_matches_pickup,
    complete_return_at_cell,
    complete_return_request,
    get_active_return_request_for_rental,
    get_latest_return_request,
)

router = APIRouter(prefix="/api/admin/rentals", tags=["admin-rentals"])

_TERMINAL_RENTAL: frozenset[RentalStatus] = frozenset(
    {
        RentalStatus.COMPLETED,
        RentalStatus.CANCELLED,
        RentalStatus.INCIDENT,
    }
)

_NO_CANCEL_RENTAL: frozenset[RentalStatus] = frozenset(
    {
        RentalStatus.COMPLETED,
        RentalStatus.CANCELLED,
    }
)
_MANUAL_RETURN_STATUSES = (RentalStatus.INCIDENT, RentalStatus.RETURN_IN_PROGRESS)
_MANUAL_PLACEMENT_STATUSES = (*_MANUAL_RETURN_STATUSES, RentalStatus.ACTIVE, RentalStatus.OVERDUE)
_MANUAL_RETURN_UNIT_STATUSES = (InventoryStatus.RETURN_PENDING, InventoryStatus.RENTED)
_MANUAL_RETURN_ATTEMPT_STATUSES = (*ACTIVE_RETURN_REQUEST_STATUSES, ReturnRequestStatus.FAILED)


def _parse_rental_id(rental_id: str) -> UUID:
    try:
        return UUID(str(rental_id).strip())
    except ValueError:
        raise HTTPException(status_code=400, detail="Некорректный идентификатор аренды") from None


def _user_display_name(user: User) -> str:
    return " ".join(p for p in (user.first_name, user.last_name) if p).strip() or "Без имени"


def _is_overdue_row(rental: Rental, now: datetime) -> bool:
    # Одна и та же формула нужна и в списке аренд, и в карточке пользователя,
    # поэтому живёт в utils, а не тут.
    return rental_is_overdue(rental, now)


def _minor_units(amount, currency: str | None = "RUB") -> int:
    return price_plan_to_minor_units(amount, currency or "RUB") if amount is not None else 0


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value is not None else None


async def _serialize_rental_user_card(db: AsyncSession, user: User) -> dict:
    """Профиль арендатора прямо в карточке аренды.

    Оператору почти всегда нужно не «кто это», а «можно ли ему доверять»:
    сколько у него аренд, есть ли просрочки, верифицирован ли, не заблокирован.
    Раньше здесь были только имя и телефон, за остальным приходилось уходить
    в раздел пользователей и искать руками.
    """
    city_name = None
    if user.preferred_city_id:
        city = await db.get(City, user.preferred_city_id)
        city_name = city.name if city else None

    counts = (
        await db.execute(
            select(Rental.status, func.count(Rental.id))
            .where(Rental.user_id == user.id)
            .group_by(Rental.status)
        )
    ).all()
    by_status = {status: count for status, count in counts}

    return {
        "id": str(user.id),
        "phone": user.phone,
        "name": _user_display_name(user),
        "email": user.email,
        "cityName": city_name,
        "verificationStatus": user.verification_status.value,
        "isBlocked": user.is_blocked,
        "blockedReason": user.blocked_reason,
        "registeredAt": _iso(user.created_at),
        "lastLoginAt": _iso(user.last_login_at),
        "rentalsTotal": sum(by_status.values()),
        "rentalsCompleted": by_status.get(RentalStatus.COMPLETED, 0),
        "rentalsActive": by_status.get(RentalStatus.ACTIVE, 0)
        + by_status.get(RentalStatus.PICKUP_READY, 0)
        + by_status.get(RentalStatus.PICKUP_OPENED, 0),
        "rentalsOverdue": by_status.get(RentalStatus.OVERDUE, 0),
        "rentalsIncident": by_status.get(RentalStatus.INCIDENT, 0),
    }


async def _serialize_rental_reservation(db: AsyncSession, rental: Rental) -> dict | None:
    """Условия, на которых аренду оформили: срок, дата выдачи, цена."""
    if not rental.reservation_id:
        return None
    res = await db.get(Reservation, rental.reservation_id)
    if res is None:
        return None

    plan = await db.get(PricePlan, res.price_plan_id) if res.price_plan_id else None
    currency = plan.currency if plan else "RUB"
    plan_name = plan.name if plan else None
    if plan is not None and (
        plan.duration_type != res.duration_type
        or plan.duration_value != res.duration_value
    ):
        # Срок без своего тарифа посчитан по шкале от суточного
        # (backend/utils/rental_pricing.py) — имя «1 день» рядом со сроком
        # в 9 дней только запутает оператора.
        plan_name = f"По шкале от «{plan.name}»"
    return {
        "id": str(res.id),
        "status": res.status.value,
        "createdAt": _iso(res.created_at),
        "pickupAt": _iso(res.pickup_at),
        "expiresAt": _iso(res.expires_at),
        "confirmedAt": _iso(res.confirmed_at),
        "cancelledAt": _iso(res.cancelled_at),
        "cancelReason": res.cancel_reason,
        "durationType": res.duration_type,
        "durationValue": res.duration_value,
        "quotedAmount": _minor_units(res.quoted_amount, currency),
        "preauthAmount": _minor_units(res.preauth_amount, currency),
        "currency": currency,
        "pricePlanName": plan_name,
    }


async def _serialize_rental_payments(db: AsyncSession, rental: Rental) -> list[dict]:
    """Все платежи по аренде, а не только две суммы в сводке.

    Идентификатор на стороне ЮKassa нужен, чтобы оператор мог за секунду
    найти платёж в личном кабинете — например, когда клиент утверждает, что
    деньги списаны, а у нас платёж висит.
    """
    conditions = []
    if rental.reservation_id:
        conditions.append(Payment.reservation_id == rental.reservation_id)
    conditions.append(Payment.rental_id == rental.id)

    stmt = (
        select(Payment)
        .where(or_(*conditions))
        .order_by(Payment.created_at.asc())
    )
    return [
        {
            "id": str(p.id),
            "providerPaymentId": p.provider_payment_id,
            "type": p.type.value,
            "status": p.status.value,
            "amount": _minor_units(p.amount, p.currency),
            "currency": p.currency,
            "createdAt": _iso(p.created_at),
            "processedAt": _iso(p.processed_at),
            "failureCode": p.failure_code,
            "failureMessage": p.failure_message,
        }
        for p in (await db.scalars(stmt)).all()
    ]


async def _serialize_rental_cell(db: AsyncSession, unit: InventoryUnit | None) -> dict | None:
    if unit is None or unit.locker_cell_id is None:
        return None
    cell = await db.get(LockerCell, unit.locker_cell_id)
    if cell is None:
        return None
    return {
        "id": str(cell.id),
        # Постамат ячейки: кнопка «Забрать на ремонт в «Размещении»» ведёт
        # прямо в его сетку — возврат мог уйти не в постамат выдачи.
        "lockerId": str(cell.locker_id),
        "label": cell.label,
        "externalCellId": cell.external_cell_id,
        "status": cell.status.value,
        "supportsReturn": cell.supports_return,
    }


async def _release_unit_and_cell(db: AsyncSession, rental: Rental) -> None:
    unit = await db.get(InventoryUnit, rental.inventory_unit_id)
    if unit is not None:
        if unit.status in (
            InventoryStatus.RESERVED,
            InventoryStatus.RENTED,
            InventoryStatus.RETURN_PENDING,
        ):
            unit.status = InventoryStatus.AVAILABLE
        if unit.locker_cell_id is not None:
            # Юнит числится в ячейке — значит, вещь внутри: ячейка занята,
            # а не пуста, иначе туда можно положить вторую вещь.
            cell = await db.get(LockerCell, unit.locker_cell_id)
            if cell is not None and cell.status == LockerCellStatus.RESERVED:
                cell.status = LockerCellStatus.OCCUPIED


async def _current_return_attempt(db: AsyncSession, rental: Rental) -> ReturnRequest | None:
    attempt = await get_latest_return_request(db, rental.id)
    if attempt is not None and (
        attempt.status in ACTIVE_RETURN_REQUEST_STATUSES
        or (rental.status in _MANUAL_RETURN_STATUSES and attempt.status == ReturnRequestStatus.FAILED)
    ):
        return attempt
    return None


async def _require_no_other_open_rental(db: AsyncSession, rental: Rental) -> None:
    other_rental = await db.scalar(select(Rental.id).where(
        Rental.inventory_unit_id == rental.inventory_unit_id,
        Rental.id != rental.id,
        Rental.status.not_in((RentalStatus.COMPLETED, RentalStatus.CANCELLED, RentalStatus.SCHEDULED)),
    ).limit(1))
    if other_rental is not None:
        raise HTTPException(status_code=409, detail="У товара уже есть другая незавершённая аренда.")


async def _protect_returned_cell(
    db: AsyncSession, cell: LockerCell, *, previous_pins: tuple[str | None, ...],
) -> None:
    # Меняем клиентский PIN перед публикацией товара для следующей аренды.
    pin = generate_pickup_pin()
    while pin == "0000" or pin in previous_pins:
        pin = generate_pickup_pin()
    try:
        await reserve_cell_with_pin(db, locker_id=cell.locker_id, cell_id=cell.id, pin=pin)
    except EsiReserveError as exc:
        raise HTTPException(status_code=502, detail="Постамат не сменил код ячейки. Повторите позже.") from exc


@router.get("")
async def list_rentals(
    request: Request,
    db: AsyncSession = Depends(get_db),
    status: str | None = Query(None),
    city_id: UUID | None = Query(None),
    locker_id: UUID | None = Query(None),
    overdue_only: bool = Query(False),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
):
    admin, _ = await get_current_admin(request, db)
    scope_city_ids = franchise_city_ids(admin)

    filters: list = []
    if status:
        try:
            st = RentalStatus(status.strip())
        except ValueError:
            raise HTTPException(status_code=400, detail="INVALID_STATUS_FILTER") from None
        filters.append(Rental.status == st)

    if scope_city_ids is not None:
        # Город франшизы жёстче любого фильтра из запроса.
        filters.append(LockerLocation.city_id.in_(scope_city_ids))
    elif city_id is not None:
        filters.append(LockerLocation.city_id == city_id)

    if locker_id is not None:
        filters.append(
            or_(
                Rental.pickup_locker_id == locker_id,
                Rental.return_locker_id == locker_id,
            )
        )

    now = datetime.now(timezone.utc)
    if overdue_only:
        filters.append(
            or_(
                Rental.status == RentalStatus.OVERDUE,
                (Rental.status == RentalStatus.ACTIVE) & (Rental.planned_end_at < now),
            )
        )

    count_stmt = (
        select(func.count(Rental.id))
        .select_from(Rental)
        .join(User, Rental.user_id == User.id)
        .join(InventoryUnit, Rental.inventory_unit_id == InventoryUnit.id)
        .join(Product, InventoryUnit.product_id == Product.id)
        .join(LockerLocation, Rental.pickup_locker_id == LockerLocation.id)
        .join(City, LockerLocation.city_id == City.id)
        .where(*filters)
    )
    total = (await db.scalar(count_stmt)) or 0

    stmt = (
        select(Rental, User, Product, LockerLocation, City)
        .join(User, Rental.user_id == User.id)
        .join(InventoryUnit, Rental.inventory_unit_id == InventoryUnit.id)
        .join(Product, InventoryUnit.product_id == Product.id)
        .join(LockerLocation, Rental.pickup_locker_id == LockerLocation.id)
        .join(City, LockerLocation.city_id == City.id)
        .where(*filters)
        .order_by(Rental.created_at.desc())
        .offset((page - 1) * limit)
        .limit(limit)
    )
    rows = (await db.execute(stmt)).all()

    items = []
    for rental, user, product, locker, city in rows:
        items.append(
            {
                "id": str(rental.id),
                "status": rental.status.value,
                "createdAt": rental.created_at.isoformat(),
                "plannedEndAt": rental.planned_end_at.isoformat(),
                "isOverdue": _is_overdue_row(rental, now),
                "user": {
                    "id": str(user.id),
                    "phone": user.phone,
                    "name": _user_display_name(user),
                },
                "product": {
                    "id": str(product.id),
                    "name": product.name,
                },
                "pickupLocker": {
                    "id": str(locker.id),
                    "name": locker.name,
                    "cityName": city.name,
                },
            }
        )

    return {
        "data": {"rentals": items},
        "meta": {"page": page, "limit": limit, "total": total},
    }


@router.get("/pending-reservations")
async def list_pending_reservations(
    request: Request,
    db: AsyncSession = Depends(get_db),
    city_id: UUID | None = Query(None),
    locker_id: UUID | None = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
):
    admin, _ = await get_current_admin(request, db)
    scope_city_ids = franchise_city_ids(admin)
    stmt = (
        select(Reservation, User, Product, LockerLocation, City)
        .join(User, Reservation.user_id == User.id)
        .join(Product, Reservation.product_id == Product.id)
        .join(LockerLocation, Reservation.locker_id == LockerLocation.id)
        .join(City, LockerLocation.city_id == City.id)
        .where(
            Reservation.status.in_(ACTIVE_RESERVATION_STATUSES),
            or_(
                Reservation.expires_at > datetime.now(timezone.utc),
                Reservation.status == ReservationStatus.PAYMENT_AUTHORIZED,
            ),
            ~select(Rental.id).where(Rental.reservation_id == Reservation.id).exists(),
        )
    )
    if scope_city_ids is not None:
        stmt = stmt.where(LockerLocation.city_id.in_(scope_city_ids))
    elif city_id is not None:
        stmt = stmt.where(LockerLocation.city_id == city_id)
    if locker_id is not None:
        stmt = stmt.where(Reservation.locker_id == locker_id)

    stmt = stmt.order_by(Reservation.created_at.desc(), Reservation.id.desc())
    rows = (await db.execute(stmt.offset((page - 1) * limit).limit(limit + 1))).all()
    items = []
    for reservation, user, product, locker, city in rows[:limit]:
        starts_at = ensure_utc(reservation.pickup_at or reservation.created_at)
        planned_end_at = calculate_planned_end_at(starts_at, reservation.duration_type, reservation.duration_value)
        items.append(
            {
                "id": str(reservation.id),
                "status": reservation.status.value,
                "startsAt": starts_at.isoformat(),
                "plannedEndAt": planned_end_at.isoformat(),
                "user": {"id": str(user.id), "phone": user.phone, "name": _user_display_name(user)},
                "product": {"id": str(product.id), "name": product.name},
                "pickupLocker": {"id": str(locker.id), "name": locker.name, "cityName": city.name},
            }
        )
    return {
        "data": {"reservations": items},
        "meta": {"page": page, "hasMore": len(rows) > limit},
    }


@router.get("/{rental_id}")
async def get_rental(
    rental_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    admin, _ = await get_current_admin(request, db)
    rid = _parse_rental_id(rental_id)
    rental = await db.get(Rental, rid)
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    await ensure_rental_in_scope(db, franchise_city_ids(admin), rental)

    user = await db.get(User, rental.user_id)
    unit = await db.get(InventoryUnit, rental.inventory_unit_id)
    product = await db.get(Product, unit.product_id) if unit and unit.product_id else None
    return_locker = (
        await db.get(LockerLocation, rental.return_locker_id)
        if rental.return_locker_id
        else None
    )
    pickup_city = None
    pickup_locker = await db.get(LockerLocation, rental.pickup_locker_id)
    if pickup_locker is not None and pickup_locker.city_id:
        city = await db.get(City, pickup_locker.city_id)
        pickup_city = city.name if city else None

    # Отчёт о возврате грузим один раз: он нужен и клиентскому returnReport
    # внутри data.rental, и операторскому data.returnReport ниже.
    return_report_view = (await load_return_report_views(db, [rental.id]))[rental.id]
    detail = await serialize_rental_detail(db, rental, return_report_view=return_report_view)
    detail["user"] = await _serialize_rental_user_card(db, user) if user else None
    detail["inventoryUnit"] = (
        {
            "id": str(unit.id),
            "status": unit.status.value,
            "serialNumber": unit.serial_number,
            "barcode": unit.barcode,
        }
        if unit
        else None
    )
    detail["productId"] = str(product.id) if product else None
    detail["reservation"] = await _serialize_rental_reservation(db, rental)
    detail["payments"] = await _serialize_rental_payments(db, rental)
    detail["cell"] = await _serialize_rental_cell(db, unit)
    detail["pickupCityName"] = pickup_city
    detail["returnLocker"] = (
        {
            "id": str(return_locker.id),
            "name": return_locker.name,
            "address": return_locker.address,
        }
        if return_locker
        else None
    )
    detail["manualReturn"] = None
    detail["manualReturnPlacement"] = None
    if rental.status in _MANUAL_PLACEMENT_STATUSES and unit and unit.status in _MANUAL_RETURN_UNIT_STATUSES:
        attempt = await _current_return_attempt(db, rental)
        # Keep the existing API shape for cached admin clients. There is at most one destination.
        placement = {"lockerName": pickup_locker.name if pickup_locker else None, "cells": []}
        if attempt is None:
            if pickup_locker is not None and locker_can_take_bookings(pickup_locker):
                cell = await available_pickup_cell_for_return(db, rental, unit, manual=True)
                if cell is not None:
                    placement["cells"].append({
                        "id": str(cell.id), "label": cell.display_label,
                        "size": cell.size, "occupied": cell.status == LockerCellStatus.OCCUPIED,
                    })
            detail["manualReturnPlacement"] = placement
        elif rental.status in _MANUAL_RETURN_STATUSES and return_matches_pickup(rental, attempt):
            pickup_cell = detail["rental"]["pickupCell"]
            if pickup_cell is not None:
                detail["manualReturn"] = {
                    "requestId": str(attempt.id), "cellId": pickup_cell["id"],
                    "lockerName": placement["lockerName"], "cellLabel": pickup_cell["label"],
                }
        else:
            detail["manualReturnPlacement"] = placement
    # Собственные сроки аренды: сводка сверху карточки отвечает на «что с ней
    # сейчас», а эти поля — на «что уже произошло и когда».
    detail["timeline"] = {
        "createdAt": _iso(rental.created_at),
        "pickupExpiresAt": _iso(rental.pickup_expires_at),
        "overdueStartedAt": _iso(rental.overdue_started_at),
        "completedAt": _iso(rental.completed_at),
        "cancelReason": rental.cancel_reason,
        "isOverdue": _is_overdue_row(rental, datetime.now(timezone.utc)),
    }
    # Проверку предлагаем только на карточке того возврата, которого юнит
    # сейчас ждёт: у старой аренды того же юнита inventoryUnit.status тоже
    # «На проверке», но её фото к нынешнему состоянию вещи отношения не имеют.
    pending_review = False
    if unit is not None and unit.status == InventoryStatus.AWAITING_CONFIRMATION:
        latest_returned = (await load_latest_returned_rentals(db, [unit.id])).get(unit.id)
        pending_review = latest_returned is not None and latest_returned.id == rental.id
    # Фото, которые клиент снял в открытой ячейке. null — аренда через
    # постамат не возвращалась; expected без фото — вернули, но не сфотографировали.
    detail["returnReport"] = serialize_admin_return_report(
        rental,
        return_report_view,
        pending_review=pending_review,
    )

    return {"data": detail}


@router.post("/{rental_id}/defer-pickup")
async def defer_future_pickup(rental_id: str, request: Request, db: AsyncSession = Depends(get_db)):
    admin, _ = await get_current_admin(request, db)
    rental = await db.get(Rental, _parse_rental_id(rental_id))
    if rental is None:
        raise HTTPException(404, "RENTAL_NOT_FOUND")
    await ensure_rental_in_scope(db, franchise_city_ids(admin), rental)
    unit = await db.get(InventoryUnit, rental.inventory_unit_id, with_for_update=True)
    await db.refresh(rental, with_for_update=True)
    if rental.status == RentalStatus.SCHEDULED:
        return {"data": {"status": rental.status.value}}
    now = datetime.now(timezone.utc)
    if (
        rental.status != RentalStatus.PICKUP_READY
        or not rental.pickup_pin
        or rental.starts_at is None
        or ensure_utc(rental.starts_at) <= now + timedelta(hours=1)
        or unit is None
        or unit.status != InventoryStatus.RESERVED
        or unit.locker_cell_id is None
        or rental.reservation_id is None
    ):
        raise HTTPException(409, "Отложить можно только предстоящую выдачу вещи в ячейке.")
    booking = await db.get(Reservation, rental.reservation_id, with_for_update=True)
    if (
        booking is None
        or booking.status != ReservationStatus.CONFIRMED
        or booking.pickup_at is None
        or ensure_utc(booking.pickup_at) != ensure_utc(rental.starts_at)
        or booking.inventory_unit_id != unit.id
        or booking.locker_id != rental.pickup_locker_id
        or booking.user_id != rental.user_id
    ):
        raise HTTPException(409, "Данные аренды и брони расходятся.")
    paid = await db.scalar(
        select(Payment.id).where(
            Payment.reservation_id == booking.id,
            Payment.user_id == rental.user_id,
            Payment.type == PaymentType.PREAUTH,
            Payment.status.in_((PaymentStatus.CAPTURED, PaymentStatus.AUTHORIZED)),
        ).limit(1)
    )
    if paid is None:
        raise HTTPException(409, "Не найдена оплата этой брони.")
    cell = await db.get(LockerCell, unit.locker_cell_id, with_for_update=True)
    if (
        cell is None
        or cell.locker_id != booking.locker_id
        or cell.status not in (LockerCellStatus.OCCUPIED, LockerCellStatus.RESERVED)
    ):
        raise HTTPException(409, "Проверьте размещение вещи в ячейке.")
    if cell.last_opened_at and ensure_utc(cell.last_opened_at) >= ensure_utc(rental.created_at):
        raise HTTPException(409, "После выдачи кода ячейку открывали. Проверьте наличие вещи.")
    locker = await db.get(LockerLocation, cell.locker_id)
    if not locker or locker.external_provider != "esi" or not locker.external_locker_id:
        raise HTTPException(409, "Постамат не подключён к ESI.")
    try:
        snapshot = await fetch_machine_snapshot(locker.external_locker_id)
        remote_cell = (snapshot or {}).get("cells", {}).get(str(cell.external_cell_id), {})
        state = str(remote_cell.get("state") or "").strip().lower()
        if remote_cell.get("open") not in (False, 0) or state not in ("occupied", "assigned"):
            raise HTTPException(409, "Постамат не подтвердил закрытую занятую ячейку.")
        outcome = await replace_pickup_pin(db, rental)
        if outcome != "replaced":
            raise HTTPException(409, "Ячейка задействована в другой операции.")
    except (EsiOpenError, EsiDiscoveryError) as exc:
        raise HTTPException(502, "Не удалось подтвердить смену кода в постамате.") from exc

    rental.pickup_pin = None
    rental.pickup_cell_id = None
    rental.status = RentalStatus.SCHEDULED
    booking.status = ReservationStatus.PAYMENT_AUTHORIZED
    booking.expires_at = calculate_paid_reservation_expires_at(booking)
    cell.status = LockerCellStatus.OCCUPIED
    db.add(RentalEvent(
        rental_id=rental.id,
        event_type="pickup_deferred",
        from_status=RentalStatus.PICKUP_READY,
        to_status=RentalStatus.SCHEDULED,
        source=RentalEventSource.ADMIN,
    ))
    record_admin_audit(
        db, admin_account_id=admin.id, action="rental.defer_pickup", request=request,
        resource_type="rental", resource_id=rental.id,
        payload={"reservationId": str(booking.id), "pickupAt": booking.pickup_at.isoformat()},
    )
    await db.commit()
    return {"data": {"status": rental.status.value}}


@router.post("/{rental_id}/cancel")
async def cancel_rental(
    rental_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    admin, _ = await get_current_admin(request, db)
    rid = _parse_rental_id(rental_id)
    rental = await db.get(Rental, rid)
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    await ensure_rental_in_scope(db, franchise_city_ids(admin), rental)
    if rental.status in _NO_CANCEL_RENTAL:
        raise HTTPException(status_code=409, detail="RENTAL_NOT_CANCELLABLE")
    if rental.status != RentalStatus.PICKUP_READY:
        # Ячейку уже открывали или вещь у клиента: «снять» такую аренду
        # значило бы объявить вещь свободной, хотя её нет в постамате.
        raise HTTPException(
            status_code=409,
            detail=(
                "Снять можно только аренду, которую ещё не забрали из постамата. "
                "Если вещь у клиента — завершите аренду."
            ),
        )

    prev = rental.status
    now = datetime.now(timezone.utc)
    reservation = (
        await db.get(Reservation, rental.reservation_id)
        if rental.reservation_id is not None
        else None
    )

    # Деньги — до отмены, как при отмене клиентом и по таймауту забора.
    # Не вышло вернуть — аренду не снимаем.
    if reservation is not None:
        released = await release_reservation_payment(
            db, reservation.id, now, context="admin-cancelled rental"
        )
        if not released:
            await db.rollback()
            raise HTTPException(
                status_code=502,
                detail="Не удалось вернуть деньги клиенту через ЮKassa — аренда не снята. Попробуйте позже.",
            )
        reservation.status = ReservationStatus.CANCELLED
        reservation.cancelled_at = now
        reservation.cancel_reason = "cancelled_by_admin"

    rental.status = RentalStatus.CANCELLED
    rental.cancel_reason = "cancelled_by_admin"
    rental.actual_end_at = now
    rental.completed_at = now

    await release_unit_kept_in_cell(db, rental, now)

    db.add(
        RentalEvent(
            rental_id=rental.id,
            event_type="admin_cancel",
            from_status=prev,
            to_status=RentalStatus.CANCELLED,
            source=RentalEventSource.ADMIN,
            payload_json={"moneyReturned": reservation is not None},
        )
    )
    try:
        record_admin_audit(
            db,
            admin_account_id=admin.id,
            action="rental.cancel",
            request=request,
            resource_type="rental",
            resource_id=rental.id,
            payload={"fromStatus": prev.value},
        )
        await db.commit()
        await db.refresh(rental)
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail="RENTAL_CANCEL_FAILED") from exc

    # Ответ — до смены PIN: если постамат не ответит, сессия откатится и
    # поля аренды прочитать уже не выйдет, а отмена всё равно состоялась.
    response = {
        "data": {
            "rental": {
                "id": str(rental.id),
                "status": rental.status.value,
                "actualEndAt": rental.actual_end_at.isoformat() if rental.actual_end_at else None,
                "completedAt": rental.completed_at.isoformat() if rental.completed_at else None,
            }
        }
    }
    await reset_pin_after_pickup_cancel(db, rental)
    return response


async def _prepare_incident_without_placement(
    db: AsyncSession, rental: Rental, cities: list[UUID] | None, *, in_person: bool,
) -> tuple[InventoryUnit, bool]:
    """Товар у клиента или принят оператором. Ячейку другой аренды не трогаем."""
    if rental.status != RentalStatus.INCIDENT:
        raise HTTPException(409, "Статус аренды изменился. Обновите карточку.")
    unit = await db.get(InventoryUnit, rental.inventory_unit_id, with_for_update=True)
    if unit is None or unit.status not in _MANUAL_RETURN_UNIT_STATUSES:
        raise HTTPException(409, "Проверьте текущий статус товара.")
    await _require_no_other_open_rental(db, rental)
    if await get_active_return_request_for_rental(db, rental.id) is not None:
        raise HTTPException(409, "У аренды ещё есть незавершённая заявка на возврат.")

    attempt = await get_latest_return_request(db, rental.id)
    if unit.locker_cell_id and unit.locker_cell_id not in (
        rental.pickup_cell_id, attempt.cell_id if attempt else None,
    ):
        raise HTTPException(409, "Товар уже размещён в другой ячейке.")
    if attempt is None:
        return unit, False
    if attempt.status != ReturnRequestStatus.FAILED:
        raise HTTPException(409, "Проверьте последнюю заявку на возврат.")
    cell = await lock_return_cell_for_attempt(db, attempt, unit)
    if cell is None:
        return unit, False
    await ensure_locker_in_scope(db, cities, cell.locker_id)
    if cell.status in (LockerCellStatus.FAULT, LockerCellStatus.DISABLED):
        return unit, True
    try:
        await sync_cell_state(db, locker_id=cell.locker_id, cell_id=cell.id, state="vacant", pin=None)
    except EsiOpenError as exc:
        if in_person:
            # Товар уже у оператора. Не объявляем ячейку свободной без ответа постамата.
            return unit, True
        raise HTTPException(502, "Постамат не сбросил код возврата. Повторите позже.") from exc
    cell.status = LockerCellStatus.VACANT
    return unit, False


@router.post("/{rental_id}/restore")
async def restore_rental(
    rental_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    admin, _ = await get_current_admin(request, db)
    rid = _parse_rental_id(rental_id)
    rental = await db.get(Rental, rid, with_for_update=True)
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    cities = franchise_city_ids(admin)
    await ensure_rental_in_scope(db, cities, rental)
    unit, check_cell = await _prepare_incident_without_placement(db, rental, cities, in_person=False)

    incident_reason = rental.cancel_reason
    if ensure_utc(rental.planned_end_at) <= datetime.now(timezone.utc):
        rental.status = RentalStatus.OVERDUE
        rental.overdue_started_at = rental.overdue_started_at or rental.planned_end_at
    else:
        rental.status = RentalStatus.ACTIVE
        rental.overdue_started_at = None
    rental.cancel_reason = None
    rental.return_locker_id = None
    rental.actual_end_at = None
    rental.completed_at = None
    unit.status = InventoryStatus.RENTED
    unit.locker_cell_id = None

    payload = {
        "fromStatus": RentalStatus.INCIDENT.value,
        "toStatus": rental.status.value,
        "incidentReason": incident_reason,
        "checkCell": check_cell,
    }
    db.add(
        RentalEvent(
            rental_id=rid,
            event_type="admin_restore_rental",
            from_status=RentalStatus.INCIDENT,
            to_status=rental.status,
            source=RentalEventSource.ADMIN,
            payload_json=payload,
        )
    )
    record_admin_audit(
        db,
        admin_account_id=admin.id,
        action="rental.restore",
        request=request,
        resource_type="rental",
        resource_id=rid,
        payload=payload,
    )
    try:
        await db.commit()
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail="RENTAL_RESTORE_FAILED") from exc

    return {"data": {"rental": {"id": str(rid), "status": payload["toStatus"], "checkCell": check_cell}}}


@router.post("/{rental_id}/confirm-returned/{return_request_id}")
async def confirm_rental_returned(
    rental_id: str,
    return_request_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
    incident_only: bool = False,
):
    admin, _ = await get_current_admin(request, db)
    rid = _parse_rental_id(rental_id)
    rental = await db.get(Rental, rid, with_for_update=True)
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    cities = franchise_city_ids(admin)
    await ensure_rental_in_scope(db, cities, rental)
    if incident_only and rental.status != RentalStatus.INCIDENT:
        raise HTTPException(409, "Статус аренды изменился. Обновите карточку.")
    attempt = await get_latest_return_request(db, rid)
    if attempt is None or attempt.id != return_request_id:
        raise HTTPException(status_code=409, detail="Заявка на возврат изменилась. Обновите карточку аренды.")
    if not return_matches_pickup(rental, attempt):
        raise HTTPException(409, "Ячейка заявки отличается от ячейки выдачи. Требуется проверка.")
    if rental.status not in _MANUAL_RETURN_STATUSES or attempt.status not in _MANUAL_RETURN_ATTEMPT_STATUSES:
        raise HTTPException(status_code=409, detail="Эту аренду уже нельзя подтвердить вручную.")

    unit = await db.get(InventoryUnit, rental.inventory_unit_id, with_for_update=True)
    if unit is None or unit.status not in _MANUAL_RETURN_UNIT_STATUSES:
        raise HTTPException(status_code=409, detail="Текущий статус товара не позволяет подтвердить возврат.")
    cell = await lock_return_cell_for_attempt(db, attempt, unit)
    if cell is None:
        raise HTTPException(status_code=409, detail="Ячейку возврата уже использует другой заказ или товар.")
    if not cell.supports_return or cell.status in (LockerCellStatus.FAULT, LockerCellStatus.DISABLED):
        raise HTTPException(status_code=409, detail="Ячейка выдачи недоступна для возврата.")
    locker = await db.get(LockerLocation, attempt.locker_id)
    if locker is None:
        raise HTTPException(status_code=404, detail="Постамат не найден.")
    await ensure_locker_in_scope(db, cities, locker)
    await _require_no_other_open_rental(db, rental)
    await _protect_returned_cell(db, cell, previous_pins=(attempt.pin, rental.pickup_pin))

    await complete_return_request(
        db, request=attempt, provider_event_id=None, source=RentalEventSource.ADMIN,
        ready_by_admin_id=admin.id,
    )
    record_admin_audit(
        db,
        admin_account_id=admin.id,
        action="rental.confirm_returned",
        request=request,
        resource_type="rental",
        resource_id=rid,
        payload={
            "returnRequestId": str(attempt.id),
            "lockerId": str(locker.id),
            "cellId": str(cell.id),
            "inventoryUnitId": str(unit.id),
        },
    )
    await db.commit()
    return {"data": {"rental": {"id": str(rid), "status": rental.status.value}}}


@router.post("/{rental_id}/manual-return")
async def accept_manual_rental_return(
    rental_id: str,
    payload: AdminManualRentalReturnPayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
    incident_only: bool = False,
):
    admin, _ = await get_current_admin(request, db)
    rid = _parse_rental_id(rental_id)
    rental = await db.get(Rental, rid, with_for_update=True)
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    cities = franchise_city_ids(admin)
    await ensure_rental_in_scope(db, cities, rental)
    if incident_only and rental.status != RentalStatus.INCIDENT:
        raise HTTPException(409, "Статус аренды изменился. Обновите карточку.")
    if rental.status not in _MANUAL_PLACEMENT_STATUSES:
        raise HTTPException(status_code=409, detail="Эту аренду уже нельзя подтвердить вручную.")
    if await _current_return_attempt(db, rental) is not None:
        raise HTTPException(status_code=409, detail="У аренды есть заявка на возврат. Обновите карточку аренды.")

    unit = await db.get(InventoryUnit, rental.inventory_unit_id, with_for_update=True)
    if unit is None or unit.status not in _MANUAL_RETURN_UNIT_STATUSES:
        raise HTTPException(status_code=409, detail="Текущий статус товара не позволяет подтвердить возврат.")
    await _require_no_other_open_rental(db, rental)
    locker = await db.get(LockerLocation, rental.pickup_locker_id)
    if locker is None or not locker_can_take_bookings(locker):
        raise HTTPException(status_code=409, detail="Постамат сейчас недоступен для аренды.")
    await ensure_locker_in_scope(db, cities, locker)
    if payload.cellId != rental.pickup_cell_id:
        raise HTTPException(409, "Возврат возможен только в ячейку выдачи этой аренды.")
    cell = await available_pickup_cell_for_return(db, rental, unit, manual=True, lock=True)
    if cell is None:
        raise HTTPException(status_code=409, detail="Ячейка недоступна для возврата. Обновите карточку аренды.")

    await _protect_returned_cell(db, cell, previous_pins=(rental.pickup_pin,))
    event_payload = {
        "lockerId": str(locker.id),
        "cellId": str(cell.id),
        "inventoryUnitId": str(unit.id),
    }
    await complete_return_at_cell(
        db,
        rental=rental,
        unit=unit,
        cell=cell,
        locker_id=locker.id,
        cell_id=cell.id,
        now=datetime.now(timezone.utc),
        source=RentalEventSource.ADMIN,
        event_payload=event_payload,
        ready_by_admin_id=admin.id,
    )
    record_admin_audit(
        db,
        admin_account_id=admin.id,
        action="rental.confirm_returned",
        request=request,
        resource_type="rental",
        resource_id=rid,
        payload=event_payload,
    )
    await db.commit()
    return {"data": {"rental": {"id": str(rid), "status": rental.status.value}}}


@router.post("/{rental_id}/return-in-person")
async def accept_incident_in_person(
    rental_id: str, request: Request, db: AsyncSession = Depends(get_db),
):
    admin, _ = await get_current_admin(request, db)
    rid = _parse_rental_id(rental_id)
    rental = await db.get(Rental, rid, with_for_update=True)
    if rental is None:
        raise HTTPException(404, "RENTAL_NOT_FOUND")
    cities = franchise_city_ids(admin)
    await ensure_rental_in_scope(db, cities, rental)
    unit, check_cell = await _prepare_incident_without_placement(db, rental, cities, in_person=True)
    payload = {
        "incidentReason": rental.cancel_reason,
        "inventoryUnitId": str(unit.id),
        "checkCell": check_cell,
    }
    old_cell = await db.get(LockerCell, unit.locker_cell_id) if unit.locker_cell_id else None
    add_inventory_movement(
        db, unit=unit, from_status=unit.status, to_status=InventoryStatus.AVAILABLE,
        from_cell_id=unit.locker_cell_id, from_locker_id=old_cell.locker_id if old_cell else None,
        to_cell_id=None, to_locker_id=None, reason="admin_return_in_person",
        performed_by_admin_id=admin.id,
    )
    now = datetime.now(timezone.utc)
    # Без ячейки товар доступен оператору для размещения, но не для бронирования.
    unit.locker_cell_id = None
    unit.status = InventoryStatus.AVAILABLE
    unit.last_check_at = now
    rental.status = RentalStatus.COMPLETED
    rental.actual_end_at = rental.completed_at = now
    rental.return_locker_id = None
    rental.cancel_reason = None
    db.add(RentalEvent(
        rental_id=rid, event_type="admin_return_in_person", source=RentalEventSource.ADMIN,
        from_status=RentalStatus.INCIDENT, to_status=RentalStatus.COMPLETED, payload_json=payload,
    ))
    await accrue_rental_bonus(db, rental=rental)
    record_admin_audit(
        db, admin_account_id=admin.id, action="rental.return_in_person", request=request,
        resource_type="rental", resource_id=rid, payload=payload,
    )
    await db.commit()
    return {"data": {"rental": {"id": str(rid), "status": "completed", "checkCell": check_cell}}}


@router.post("/{rental_id}/force-complete")
async def force_complete_rental(
    rental_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    admin, _ = await get_current_admin(request, db)
    rid = _parse_rental_id(rental_id)
    rental = await db.get(Rental, rid, with_for_update=True)
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    await ensure_rental_in_scope(db, franchise_city_ids(admin), rental)
    if rental.status in (RentalStatus.COMPLETED, RentalStatus.CANCELLED, RentalStatus.SCHEDULED):
        raise HTTPException(status_code=409, detail="RENTAL_NOT_FORCE_COMPLETABLE")

    prev = rental.status
    now = datetime.now(timezone.utc)
    rental.status = RentalStatus.COMPLETED
    rental.actual_end_at = now
    rental.completed_at = now

    await _release_unit_and_cell(db, rental)

    db.add(
        RentalEvent(
            rental_id=rental.id,
            event_type="admin_force_complete",
            from_status=prev,
            to_status=RentalStatus.COMPLETED,
            source=RentalEventSource.ADMIN,
            payload_json=None,
        )
    )

    # Аренду закрыл оператор, но для клиента она всё равно завершилась —
    # бонусы начисляем так же, как при штатном возврате.
    await accrue_rental_bonus(db, rental=rental)

    try:
        record_admin_audit(
            db,
            admin_account_id=admin.id,
            action="rental.force_complete",
            request=request,
            resource_type="rental",
            resource_id=rental.id,
            payload={"fromStatus": prev.value},
        )
        await db.commit()
        await db.refresh(rental)
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail="RENTAL_FORCE_COMPLETE_FAILED") from exc

    return {
        "data": {
            "rental": {
                "id": str(rental.id),
                "status": rental.status.value,
                "actualEndAt": rental.actual_end_at.isoformat() if rental.actual_end_at else None,
                "completedAt": rental.completed_at.isoformat() if rental.completed_at else None,
            }
        }
    }


@router.delete("/{rental_id}")
async def delete_rental(
    rental_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    admin, _ = await get_current_admin(request, db)
    rid = _parse_rental_id(rental_id)
    rental = await db.get(Rental, rid, with_for_update=True)
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    await ensure_rental_in_scope(db, franchise_city_ids(admin), rental)
    if rental.status not in _TERMINAL_RENTAL:
        raise HTTPException(status_code=409, detail="RENTAL_NOT_DELETABLE")

    try:
        await db.execute(delete(RentalEvent).where(RentalEvent.rental_id == rid))
        await db.execute(update(Payment).where(Payment.rental_id == rid).values(rental_id=None))
        await db.execute(
            update(ConditionReport).where(ConditionReport.rental_id == rid).values(rental_id=None)
        )
        await db.delete(rental)
        record_admin_audit(
            db,
            admin_account_id=admin.id,
            action="rental.delete",
            request=request,
            resource_type="rental",
            resource_id=rid,
            payload=None,
        )
        await db.commit()
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail="RENTAL_DELETE_FAILED") from exc

    return {"data": {"deleted": True}}
