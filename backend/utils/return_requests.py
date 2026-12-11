from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from backend.core.settings import settings
from backend.models.enums import (
    InventoryStatus,
    LockerCellStatus,
    RentalEventSource,
    RentalStatus,
    ReturnRequestStatus,
)
from backend.models.inventory_unit import InventoryUnit
from backend.models.locker_cell import LockerCell
from backend.models.locker_location import LockerLocation
from backend.models.rental import Rental
from backend.models.rental_event import RentalEvent
from backend.models.return_request import ReturnRequest
from backend.utils.bonus_ledger import accrue_rental_bonus
from backend.utils.inventory_tracking import add_inventory_movement
from backend.utils.reservation_utils import ensure_utc

ACTIVE_RETURN_REQUEST_STATUSES: tuple[ReturnRequestStatus, ...] = (
    ReturnRequestStatus.CREATED,
    ReturnRequestStatus.LOCKER_OPENED,
    ReturnRequestStatus.AWAITING_CLOSE,
)
RETURN_TIMEOUT = "return_timeout"
RETURN_NEEDS_REVIEW = "return_needs_review"
RETURN_INCIDENT_REASONS = (RETURN_TIMEOUT, RETURN_NEEDS_REVIEW)


def claimed_return_cells(*, excluding_rental_id: UUID | None = None):
    """Ячейки, куда ещё может вернуться товар или где его нужно проверить."""
    later = aliased(ReturnRequest)
    superseded = select(later.id).where(
        later.requested_at > ReturnRequest.requested_at,
        or_(later.rental_id == ReturnRequest.rental_id, later.cell_id == ReturnRequest.cell_id),
    ).exists()
    stmt = select(ReturnRequest.cell_id).join(Rental, Rental.id == ReturnRequest.rental_id).where(
        or_(
            ReturnRequest.status.in_(ACTIVE_RETURN_REQUEST_STATUSES),
            and_(
                Rental.status == RentalStatus.INCIDENT,
                Rental.cancel_reason.in_(RETURN_INCIDENT_REASONS),
                ReturnRequest.status == ReturnRequestStatus.FAILED,
                ReturnRequest.failure_reason.in_(RETURN_INCIDENT_REASONS),
                ~superseded,
            ),
        )
    )
    if excluding_rental_id is not None:
        stmt = stmt.where(ReturnRequest.rental_id != excluding_rental_id)
    return stmt


async def get_latest_return_request(db: AsyncSession, rental_id: UUID) -> ReturnRequest | None:
    return await db.scalar(
        select(ReturnRequest)
        .where(ReturnRequest.rental_id == rental_id)
        .order_by(ReturnRequest.requested_at.desc(), ReturnRequest.created_at.desc())
        .limit(1)
    )


async def cell_is_claimed_for_return(
    db: AsyncSession, cell_id: UUID, *, excluding_rental_id: UUID | None = None,
) -> bool:
    attempts = claimed_return_cells(excluding_rental_id=excluding_rental_id).where(
        ReturnRequest.cell_id == cell_id
    )
    rentals = select(Rental.pickup_cell_id).where(
        Rental.pickup_cell_id == cell_id,
        Rental.status.in_((
            RentalStatus.PICKUP_READY, RentalStatus.PICKUP_OPENED, RentalStatus.ACTIVE,
            RentalStatus.OVERDUE, RentalStatus.RETURN_IN_PROGRESS, RentalStatus.INCIDENT,
        )),
    )
    if excluding_rental_id is not None:
        rentals = rentals.where(Rental.id != excluding_rental_id)
    return await db.scalar(attempts.union_all(rentals).limit(1)) is not None


def return_matches_pickup(rental: Rental, attempt: ReturnRequest) -> bool:
    return attempt.cell_id == rental.pickup_cell_id and attempt.locker_id == rental.pickup_locker_id


def return_cell_was_opened(request: ReturnRequest, cell: LockerCell | None) -> bool:
    return (
        request.opened_at is not None
        or request.status in (ReturnRequestStatus.LOCKER_OPENED, ReturnRequestStatus.AWAITING_CLOSE)
        or (
            cell is not None
            and (
                cell.status == LockerCellStatus.OPENED
                or (
                    cell.last_opened_at is not None
                    and ensure_utc(cell.last_opened_at) >= ensure_utc(request.requested_at)
                )
            )
        )
    )


def generate_return_deadline(now: datetime | None = None) -> datetime:
    base = now or datetime.now(timezone.utc)
    return base + timedelta(seconds=settings.RETURN_REQUEST_TIMEOUT_SECONDS)


async def get_active_return_request_for_rental(
    db: AsyncSession,
    rental_id: UUID,
) -> ReturnRequest | None:
    stmt = (
        select(ReturnRequest)
        .where(
            ReturnRequest.rental_id == rental_id,
            ReturnRequest.status.in_(ACTIVE_RETURN_REQUEST_STATUSES),
        )
        .order_by(ReturnRequest.created_at.desc())
        .limit(1)
    )
    return (await db.scalars(stmt)).first()


async def get_active_return_request_by_cell(
    db: AsyncSession,
    *,
    locker_id: UUID,
    cell_id: UUID,
) -> ReturnRequest | None:
    stmt = (
        select(ReturnRequest)
        .where(
            ReturnRequest.locker_id == locker_id,
            ReturnRequest.cell_id == cell_id,
            ReturnRequest.status.in_(ACTIVE_RETURN_REQUEST_STATUSES),
        )
        .order_by(ReturnRequest.created_at.desc())
        .limit(1)
    )
    return (await db.scalars(stmt)).first()


async def serialize_return_request_payload(
    db: AsyncSession,
    request: ReturnRequest,
) -> dict:
    locker = await db.get(LockerLocation, request.locker_id)
    cell = await db.get(LockerCell, request.cell_id)
    label = cell.display_label if cell is not None else None
    return {
        "id": str(request.id),
        "rentalId": str(request.rental_id),
        "status": request.status.value,
        "lockerId": str(request.locker_id),
        "lockerName": locker.name if locker else None,
        "cellId": str(request.cell_id),
        "cellLabel": label,
        "pin": request.pin,
        "instructions": f"Введите PIN-код {request.pin} на клавиатуре постамата, положите товар в ячейку {label} и закройте дверцу." if label else None,
        "expiresAt": request.deadline_at.isoformat(),
    }


async def fail_return_request(
    db: AsyncSession,
    *,
    request: ReturnRequest,
    reason: str,
    source: RentalEventSource = RentalEventSource.SYSTEM,
) -> None:
    rental = await db.get(Rental, request.rental_id)
    unit = await db.get(InventoryUnit, rental.inventory_unit_id) if rental else None
    cell = await db.get(LockerCell, request.cell_id)

    if request.status not in ACTIVE_RETURN_REQUEST_STATUSES:
        return

    if reason == RETURN_TIMEOUT and (
        return_cell_was_opened(request, cell)
        or (rental is not None and not return_matches_pickup(rental, request))
    ):
        reason = RETURN_NEEDS_REVIEW
    prev_rental_status = rental.status if rental else None
    request.status = ReturnRequestStatus.FAILED
    request.failure_reason = reason
    if rental is not None and rental.status == RentalStatus.RETURN_IN_PROGRESS:
        rental.status = RentalStatus.INCIDENT
        rental.cancel_reason = reason
    if unit is not None:
        unit.status = InventoryStatus.RETURN_PENDING
    if cell is not None and cell.status == LockerCellStatus.VACANT:
        cell.status = LockerCellStatus.RESERVED

    if rental is not None:
        db.add(
            RentalEvent(
                rental_id=rental.id,
                event_type="return_incident",
                from_status=prev_rental_status,
                to_status=rental.status,
                source=source,
                payload_json={
                    "returnRequestId": str(request.id),
                    "reason": reason,
                },
            )
        )


async def complete_return_request(
    db: AsyncSession,
    *,
    request: ReturnRequest,
    provider_event_id: str | None,
    source: RentalEventSource,
    ready_by_admin_id: UUID | None = None,
) -> tuple[Rental | None, InventoryUnit | None]:
    now = datetime.now(timezone.utc)
    if source == RentalEventSource.LOCKER_WEBHOOK:
        rental = await db.get(Rental, request.rental_id, with_for_update=True, populate_existing=True)
        await db.refresh(request)
    else:
        rental = await db.get(Rental, request.rental_id)
    if rental is None:
        return None, None
    unit = await db.get(InventoryUnit, rental.inventory_unit_id)
    cell = await db.get(LockerCell, request.cell_id)

    if request.status == ReturnRequestStatus.COMPLETED:
        return rental, unit
    if ready_by_admin_id is None and (
        rental.status != RentalStatus.RETURN_IN_PROGRESS
        or request.status not in ACTIVE_RETURN_REQUEST_STATUSES
    ):
        return None, None
    if not return_matches_pickup(rental, request):
        await fail_return_request(db, request=request, reason=RETURN_NEEDS_REVIEW, source=source)
        return None, None

    request.status = ReturnRequestStatus.COMPLETED
    request.provider_event_id = provider_event_id
    request.closed_at = now if ready_by_admin_id is not None else request.closed_at or now
    request.completed_at = now

    await complete_return_at_cell(
        db,
        rental=rental,
        unit=unit,
        cell=cell,
        locker_id=request.locker_id,
        cell_id=request.cell_id,
        now=now,
        source=source,
        event_payload={"returnRequestId": str(request.id), "providerEventId": provider_event_id},
        ready_by_admin_id=ready_by_admin_id,
    )
    return rental, unit


async def complete_return_at_cell(
    db: AsyncSession,
    *,
    rental: Rental,
    unit: InventoryUnit | None,
    cell: LockerCell | None,
    locker_id: UUID,
    cell_id: UUID,
    now: datetime,
    source: RentalEventSource,
    event_payload: dict,
    ready_by_admin_id: UUID | None = None,
) -> None:
    prev_rental_status = rental.status
    prev_unit_status = unit.status if unit is not None else None
    prev_cell_id = unit.locker_cell_id if unit is not None else None
    prev_locker_id = None
    if prev_cell_id is not None:
        prev_cell = await db.get(LockerCell, prev_cell_id)
        prev_locker_id = prev_cell.locker_id if prev_cell is not None else None

    rental.status = RentalStatus.COMPLETED
    rental.return_locker_id = locker_id
    rental.actual_end_at = now
    rental.completed_at = now
    rental.cancel_reason = None

    if unit is not None:
        unit.status = (
            InventoryStatus.AVAILABLE if ready_by_admin_id is not None
            else InventoryStatus.AWAITING_CONFIRMATION
        )
        unit.locker_cell_id = cell_id
        if ready_by_admin_id is not None:
            unit.last_check_at = now

    if cell is not None:
        cell.status = LockerCellStatus.OCCUPIED
        cell.last_closed_at = now
        cell.last_event_at = now

    if unit is not None:
        add_inventory_movement(
            db,
            unit=unit,
            from_locker_id=prev_locker_id,
            to_locker_id=locker_id,
            from_cell_id=prev_cell_id,
            to_cell_id=cell_id,
            from_status=prev_unit_status,
            to_status=unit.status,
            reason="admin_confirm_return" if ready_by_admin_id is not None else "return_awaiting_confirmation",
            performed_by_admin_id=ready_by_admin_id,
        )

    db.add(
        RentalEvent(
            rental_id=rental.id,
            event_type="return_completed",
            from_status=prev_rental_status,
            to_status=RentalStatus.COMPLETED,
            source=source,
            payload_json=event_payload,
        )
    )

    # Бонусы за заказ начисляем именно здесь — аренда закрылась, товар у нас,
    # отзывать начисление уже не придётся.
    await accrue_rental_bonus(db, rental=rental)
