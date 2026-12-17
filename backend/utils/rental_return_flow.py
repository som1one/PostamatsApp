"""Start a return in the rental's pickup cell."""

import logging
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.core.settings import settings
from backend.models.enums import (
    InventoryStatus,
    LockerCellStatus,
    LockerStatus,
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
from backend.utils.esi_client import (
    EsiDiscoveryError,
    EsiReserveError,
    fetch_machine_snapshot,
    reserve_cell_with_pin,
)
from backend.utils.reservation_utils import ensure_utc, generate_pickup_pin
from backend.utils.return_requests import (
    ACTIVE_RETURN_REQUEST_STATUSES,
    RETURN_NEEDS_REVIEW,
    RETURN_TIMEOUT,
    cell_is_claimed_for_return,
    fail_return_request,
    generate_return_deadline,
    get_active_return_request_for_rental,
    get_latest_return_request,
    return_cell_was_opened,
    return_matches_pickup,
    serialize_return_request_payload,
)


class ReturnRequestError(Exception):
    def __init__(self, code: str, message: str | None = None):
        self.code = code
        self.message = message or code
        super().__init__(self.message)


async def available_pickup_cell_for_return(
    db: AsyncSession, rental: Rental, unit: InventoryUnit, *, manual: bool = False, lock: bool = False,
) -> LockerCell | None:
    if rental.pickup_cell_id is None:
        return None
    cell = await db.get(LockerCell, rental.pickup_cell_id, with_for_update=lock, populate_existing=lock)
    if (
        cell is None or cell.locker_id != rental.pickup_locker_id
        or not cell.supports_return or not cell.display_label
        or cell.status in (LockerCellStatus.DISABLED, LockerCellStatus.FAULT)
        or unit.locker_cell_id not in (None, cell.id)
    ):
        return None
    if manual and (cell.status == LockerCellStatus.OPENED or (
        cell.status == LockerCellStatus.RESERVED and unit.locker_cell_id != cell.id
    )):
        return None
    if await cell_is_claimed_for_return(db, cell.id, excluding_rental_id=rental.id):
        return None
    other_unit = await db.scalar(select(InventoryUnit.id).where(
        InventoryUnit.locker_cell_id == cell.id, InventoryUnit.id != unit.id,
    ).limit(1))
    if other_unit is not None:
        return None

    # ESI can still report the pickup PIN or an open door immediately after pickup.
    # A subsequent return to that cell may represent a real item inside.
    if cell.status != LockerCellStatus.VACANT:
        picked_up_at = select(func.max(RentalEvent.created_at)).where(
            RentalEvent.rental_id == rental.id, RentalEvent.event_type == "pickup_completed",
        ).scalar_subquery()
        later_return = await db.scalar(select(ReturnRequest.id).where(
            ReturnRequest.cell_id == cell.id,
            ReturnRequest.rental_id != rental.id,
            ReturnRequest.requested_at >= func.coalesce(picked_up_at, rental.created_at),
        ).limit(1))
        if later_return is not None:
            return None
    return cell


async def lock_return_cell_for_attempt(
    db: AsyncSession, attempt: ReturnRequest, unit: InventoryUnit,
) -> LockerCell | None:
    """Проверяем, что после выдачи кода ячейка не перешла к другому заказу."""
    cell = await db.get(LockerCell, attempt.cell_id, with_for_update=True, populate_existing=True)
    if cell is None or cell.locker_id != attempt.locker_id:
        return None
    if await cell_is_claimed_for_return(db, cell.id, excluding_rental_id=attempt.rental_id):
        return None
    if await db.scalar(select(ReturnRequest.id).where(
        ReturnRequest.cell_id == cell.id, ReturnRequest.requested_at > attempt.requested_at,
    ).limit(1)):
        return None
    other_unit = await db.scalar(select(InventoryUnit.id).where(
        InventoryUnit.locker_cell_id == cell.id, InventoryUnit.id != unit.id,
    ).limit(1))
    if other_unit is not None or unit.locker_cell_id not in (None, cell.id):
        return None
    return cell


async def _return_cell_is_closed(locker: LockerLocation, cell: LockerCell) -> bool:
    if not cell.supports_return or cell.status in (LockerCellStatus.FAULT, LockerCellStatus.DISABLED):
        raise ReturnRequestError("RETURN_CELL_NOT_OPERABLE")
    if settings.ESI_DEV_STUB:
        return cell.status != LockerCellStatus.OPENED
    if locker.external_provider != "esi" or not locker.external_locker_id or not cell.external_cell_id:
        raise ReturnRequestError("ESI_NOT_CONFIGURED")
    try:
        machine = await fetch_machine_snapshot(locker.external_locker_id)
    except EsiDiscoveryError as exc:
        raise ReturnRequestError("LOCKER_OFFLINE") from exc
    cells = machine.get("cells") if machine else None
    snapshot = cells.get(cell.external_cell_id) if isinstance(cells, dict) else None
    if not isinstance(snapshot, dict):
        raise ReturnRequestError("LOCKER_OFFLINE")
    if snapshot.get("open") is True:
        return False
    if snapshot.get("open") is not False or snapshot.get("state") not in (
        "assigned", "occupied", "unassigned", "vacant",
    ):
        raise ReturnRequestError("RETURN_REVIEW_REQUIRED")
    return True


async def start_rental_return(
    db: AsyncSession,
    *,
    rental: Rental,
    return_locker_id: UUID,
    retry_expired: bool = False,
    item_in_hand: bool = False,
) -> dict:
    if return_locker_id != rental.pickup_locker_id:
        raise ReturnRequestError("RETURN_LOCKER_MISMATCH")
    previous_attempt = None
    incident = rental.status == RentalStatus.INCIDENT
    if incident:
        if rental.actual_end_at or rental.completed_at:
            raise ReturnRequestError("INVALID_RENTAL_STATUS")
        previous_attempt = await get_latest_return_request(db, rental.id)
        # Старые клиенты подтверждали только повтор после истечения неиспользованного кода.
        if not item_in_hand and not (
            retry_expired and rental.cancel_reason == RETURN_TIMEOUT
            and previous_attempt and previous_attempt.failure_reason == RETURN_TIMEOUT
        ):
            raise ReturnRequestError("RETURN_REVIEW_REQUIRED")
        if previous_attempt and (
            previous_attempt.status != ReturnRequestStatus.FAILED
            or not return_matches_pickup(rental, previous_attempt)
        ):
            raise ReturnRequestError("RETURN_REVIEW_REQUIRED")
        if await get_active_return_request_for_rental(db, rental.id):
            raise ReturnRequestError("RETURN_REVIEW_REQUIRED")
    elif rental.status in (RentalStatus.ACTIVE, RentalStatus.OVERDUE, RentalStatus.RETURN_IN_PROGRESS):
        active_request = await get_active_return_request_for_rental(db, rental.id)
        if active_request is not None:
            if not return_matches_pickup(rental, active_request):
                raise ReturnRequestError("RETURN_REVIEW_REQUIRED")
            if ensure_utc(active_request.deadline_at) > datetime.now(timezone.utc):
                return await serialize_return_request_payload(db, active_request)
            if not retry_expired:
                raise ReturnRequestError("RETURN_PIN_EXPIRED")
            previous_attempt = active_request
        elif rental.status == RentalStatus.RETURN_IN_PROGRESS:
            raise ReturnRequestError("RETURN_ALREADY_IN_PROGRESS")
    else:
        raise ReturnRequestError("INVALID_RENTAL_STATUS")

    locker = (
        await db.execute(select(LockerLocation).where(LockerLocation.id == return_locker_id))
    ).scalar_one_or_none()
    if locker is None:
        raise ReturnRequestError("LOCKER_NOT_FOUND")
    if locker.status != LockerStatus.ONLINE:
        raise ReturnRequestError("LOCKER_OFFLINE")

    unit = await db.get(InventoryUnit, rental.inventory_unit_id, with_for_update=True)
    if unit is None:
        raise ReturnRequestError("INVENTORY_NOT_FOUND")

    if incident:
        if unit.status not in (InventoryStatus.RENTED, InventoryStatus.RETURN_PENDING):
            raise ReturnRequestError("RETURN_REVIEW_REQUIRED")
        other_rental = await db.scalar(select(Rental.id).where(
            Rental.inventory_unit_id == unit.id, Rental.id != rental.id,
            Rental.status.not_in((RentalStatus.COMPLETED, RentalStatus.CANCELLED, RentalStatus.SCHEDULED)),
        ).limit(1))
        if other_rental:
            raise ReturnRequestError("RETURN_REVIEW_REQUIRED")

    if previous_attempt is not None:
        cell = await lock_return_cell_for_attempt(db, previous_attempt, unit)
        if (
            cell is None
            or (not incident and unit.status != InventoryStatus.RETURN_PENDING)
            or (not item_in_hand and return_cell_was_opened(previous_attempt, cell))
        ):
            raise ReturnRequestError("RETURN_REVIEW_REQUIRED")
    else:
        if rental.pickup_cell_id is None:
            raise ReturnRequestError("RETURN_PICKUP_CELL_UNKNOWN")
        cell = await available_pickup_cell_for_return(db, rental, unit, lock=True)
        if cell is None:
            raise ReturnRequestError("RETURN_CELL_NOT_AVAILABLE")

    if (incident or previous_attempt) and not await _return_cell_is_closed(locker, cell):
        now = datetime.now(timezone.utc)
        cell.status = LockerCellStatus.OPENED
        cell.last_opened_at = now
        if previous_attempt:
            previous_attempt.opened_at = previous_attempt.opened_at or now
            if previous_attempt.status in ACTIVE_RETURN_REQUEST_STATUSES:
                await fail_return_request(db, request=previous_attempt, reason=RETURN_NEEDS_REVIEW)
            elif previous_attempt.failure_reason == RETURN_TIMEOUT:
                previous_attempt.failure_reason = RETURN_NEEDS_REVIEW
                rental.cancel_reason = RETURN_NEEDS_REVIEW
        await db.commit()
        raise ReturnRequestError("RETURN_DOOR_OPEN" if item_in_hand else "RETURN_REVIEW_REQUIRED")

    now = datetime.now(timezone.utc)
    return_pin = generate_pickup_pin()
    if incident or previous_attempt is not None:
        old_pins = set((await db.scalars(
            select(ReturnRequest.pin).where(ReturnRequest.rental_id == rental.id),
        )).all())
        old_pins.add(rental.pickup_pin)
        while return_pin in old_pins:
            return_pin = generate_pickup_pin()
    deadline = generate_return_deadline(now)
    # Читаем id заранее: после rollback объекты сессии протухают, и обращение
    # к их полям в обработчике ошибки уже не сходит с рук.
    rental_id = rental.id

    # Назначаем ячейке код возврата и только потом показываем его клиенту.
    # Раньше ошибку записи глотали «чтобы не блокировать возврат», и человек
    # уходил к постамату с четырьмя цифрами, которых на клавиатуре нет.
    # Заявку в этом случае не создаём: честная ошибка лучше мёртвого кода.
    # Это `set-cell` — он назначает состояние и код; `/open-cell` отсюда
    # не вызывается, дверца сама не откроется.
    try:
        await reserve_cell_with_pin(
            db,
            locker_id=return_locker_id,
            cell_id=cell.id,
            pin=return_pin,
        )
    except EsiReserveError as exc:
        await db.rollback()
        code = str(exc) or "RETURN_PIN_SYNC_FAILED"
        if code == "ESI_MACHINE_OFFLINE":
            raise ReturnRequestError("LOCKER_OFFLINE") from exc
        if code == "ESI_NOT_CONFIGURED":
            raise ReturnRequestError("ESI_NOT_CONFIGURED") from exc
        if code == "CELL_NOT_RESERVABLE":
            raise ReturnRequestError("RETURN_CELL_NOT_OPERABLE") from exc
        raise ReturnRequestError("RETURN_PIN_SYNC_FAILED") from exc
    except Exception as exc:
        await db.rollback()
        logging.getLogger(__name__).exception(
            "Unexpected failure writing return PIN for rental %s", rental_id
        )
        raise ReturnRequestError("RETURN_PIN_SYNC_FAILED") from exc

    prev = rental.status
    incident_reason = rental.cancel_reason
    if previous_attempt is not None and previous_attempt.status in ACTIVE_RETURN_REQUEST_STATUSES:
        previous_attempt.status = ReturnRequestStatus.FAILED
        previous_attempt.failure_reason = RETURN_TIMEOUT
    rental.return_locker_id = return_locker_id
    rental.status = RentalStatus.RETURN_IN_PROGRESS
    rental.cancel_reason = None
    unit.status = InventoryStatus.RETURN_PENDING
    cell.status = LockerCellStatus.RESERVED

    return_request = ReturnRequest(
        rental_id=rental.id,
        locker_id=return_locker_id,
        cell_id=cell.id,
        pin=return_pin,
        status=ReturnRequestStatus.CREATED,
        requested_at=now,
        deadline_at=deadline,
        opened_at=None,
    )
    db.add(return_request)

    db.add(
        RentalEvent(
            rental_id=rental.id,
            event_type="return_requested",
            from_status=prev,
            to_status=RentalStatus.RETURN_IN_PROGRESS,
            source=RentalEventSource.USER,
            payload_json={
                "returnLockerId": str(return_locker_id),
                "cellId": str(cell.id),
                "pin": return_pin,
                **(
                    {"previousReturnRequestId": str(previous_attempt.id)}
                    if previous_attempt is not None else {}
                ),
                **({"incidentReason": incident_reason} if incident else {}),
                **({"itemInHand": True} if item_in_hand else {}),
                "expiresAt": deadline.isoformat(),
            },
        )
    )

    try:
        await db.commit()
        await db.refresh(return_request)
    except Exception as exc:
        await db.rollback()
        raise ReturnRequestError("RETURN_REQUEST_FAILED") from exc

    return await serialize_return_request_payload(db, return_request)
