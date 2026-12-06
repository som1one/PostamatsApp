"""Return flow bootstrap: choose a cell, write its PIN, persist a return request."""

import logging
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select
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
from backend.models.inventory_movement import InventoryMovement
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
    claimed_return_cells,
    fail_return_request,
    generate_return_deadline,
    get_active_return_request_for_rental,
    get_latest_return_request,
    return_cell_was_opened,
    serialize_return_request_payload,
)

# Юниты в этих статусах физически лежат в своей ячейке. RENTED/LOST/RETIRED
# ячейку не занимают, даже если locker_cell_id ещё не обнулён (stale reference).
_PHYSICALLY_PRESENT_UNIT_STATUSES = (
    InventoryStatus.AVAILABLE,
    InventoryStatus.RESERVED,
    InventoryStatus.RETURN_PENDING,
    InventoryStatus.AWAITING_CONFIRMATION,
    InventoryStatus.MAINTENANCE,
    InventoryStatus.DAMAGED,
)


class ReturnRequestError(Exception):
    def __init__(self, code: str, message: str | None = None):
        self.code = code
        self.message = message or code
        super().__init__(self.message)


async def _find_home_return_cell(
    db: AsyncSession,
    *,
    unit: InventoryUnit,
    locker_id: UUID,
) -> LockerCell | None:
    """«Родная» ячейка: та, из которой товар забрали при выдаче.

    Товар должен возвращаться в свою ячейку, поэтому она проверяется
    первой. Статус ячейки в БД сразу после выдачи — гонка confirm-pickup,
    вебхуков и reconcile со снапшотами железа: реальный кейс — возврат
    через минуту после забора, когда reconcile успел перезаписать VACANT
    на RESERVED («PIN назначен») или OPENED («дверь открыта»). Поэтому по
    статусу отсекаем только FAULT/DISABLED, а безопасность обеспечивают
    содержательные проверки:
    - в ячейке не числится другой физически присутствующий юнит;
    - на неё не смотрит чужой активный возврат (иначе мы перезапишем
      его PIN на постамате);
    - для не-VACANT статусов: после нашей выдачи в ячейку не оформляли
      никакой возврат (даже проваленный — товар могли успеть положить).
    Если ячейка непригодна — вернём None, и сработает общий подбор.
    """
    last_pickup_move = (
        await db.scalars(
            select(InventoryMovement)
            .where(
                InventoryMovement.inventory_unit_id == unit.id,
                InventoryMovement.from_locker_id == locker_id,
                InventoryMovement.from_cell_id.is_not(None),
                InventoryMovement.to_status == InventoryStatus.RENTED,
            )
            .order_by(InventoryMovement.created_at.desc())
            .limit(1)
        )
    ).first()
    if last_pickup_move is None or last_pickup_move.from_cell_id is None:
        return None

    cell = await db.get(LockerCell, last_pickup_move.from_cell_id)
    if (
        cell is None
        or cell.locker_id != locker_id
        or not cell.supports_return
        or cell.status in (LockerCellStatus.FAULT, LockerCellStatus.DISABLED)
    ):
        return None

    other_unit_inside = (
        await db.scalars(
            select(InventoryUnit.id)
            .where(
                InventoryUnit.locker_cell_id == cell.id,
                InventoryUnit.id != unit.id,
                InventoryUnit.status.in_(_PHYSICALLY_PRESENT_UNIT_STATUSES),
            )
            .limit(1)
        )
    ).first()
    if other_unit_inside is not None:
        return None

    if await db.scalar(claimed_return_cells().where(ReturnRequest.cell_id == cell.id).limit(1)):
        return None

    if cell.status != LockerCellStatus.VACANT:
        # «Сталый» не-VACANT статус принимаем, только если после нашей
        # выдачи в эту ячейку не оформляли НИКАКОЙ возврат — даже
        # проваленный. Провал заявки не гарантирует, что товар не положили
        # физически (вебхук закрытия мог потеряться), а выдавать PIN на
        # ячейку с чужим товаром нельзя. Настоящие фантомные статусы
        # (рассинхрон с ESI без каких-либо возвратов) фильтр не задевает.
        later_return = (
            await db.scalars(
                select(ReturnRequest.id)
                .where(
                    ReturnRequest.cell_id == cell.id,
                    ReturnRequest.requested_at >= last_pickup_move.created_at,
                )
                .limit(1)
            )
        ).first()
        if later_return is not None:
            return None

    return cell


async def _find_legacy_return_cell(
    db: AsyncSession,
    *,
    unit: InventoryUnit,
    locker_id: UUID,
) -> LockerCell | None:
    _PHYSICALLY_PRESENT_STATUSES = (
        InventoryStatus.AVAILABLE,
        InventoryStatus.RESERVED,
        InventoryStatus.RETURN_PENDING,
        InventoryStatus.AWAITING_CONFIRMATION,
        InventoryStatus.MAINTENANCE,
        InventoryStatus.DAMAGED,
    )
    occupied_cell_ids_subq = (
        select(InventoryUnit.locker_cell_id)
        .where(
            InventoryUnit.locker_cell_id.is_not(None),
            InventoryUnit.id != unit.id,
            InventoryUnit.status.in_(_PHYSICALLY_PRESENT_STATUSES),
        )
        .subquery()
    )
    # Ячейки под чужими активными возвратами не трогаем — там уже
    # выставлен чужой PIN на постамате.
    stmt = (
        select(LockerCell)
        .join(InventoryMovement, InventoryMovement.from_cell_id == LockerCell.id)
        .where(
            InventoryMovement.inventory_unit_id == unit.id,
            InventoryMovement.from_locker_id == locker_id,
            InventoryMovement.from_cell_id.is_not(None),
            InventoryMovement.to_status == InventoryStatus.RENTED,
            LockerCell.locker_id == locker_id,
            LockerCell.supports_return.is_(True),
            LockerCell.status.not_in((LockerCellStatus.FAULT, LockerCellStatus.DISABLED)),
            LockerCell.id.not_in(select(occupied_cell_ids_subq)),
            LockerCell.id.not_in(claimed_return_cells()),
        )
        .order_by(InventoryMovement.created_at.desc())
        .limit(1)
    )
    return (await db.scalars(stmt)).first()


async def lock_return_cell_for_attempt(
    db: AsyncSession, attempt: ReturnRequest, unit: InventoryUnit,
) -> LockerCell | None:
    """Проверяем, что после выдачи кода ячейка не перешла к другому заказу."""
    cell = await db.get(LockerCell, attempt.cell_id, with_for_update=True, populate_existing=True)
    if cell is None or cell.locker_id != attempt.locker_id:
        return None
    if await db.scalar(
        claimed_return_cells(excluding_rental_id=attempt.rental_id)
        .where(ReturnRequest.cell_id == cell.id).limit(1)
    ):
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


async def _expired_return_cell_is_closed(locker: LockerLocation, cell: LockerCell) -> bool:
    if cell.status in (LockerCellStatus.FAULT, LockerCellStatus.DISABLED):
        raise ReturnRequestError("RETURN_CELL_NOT_OPERABLE")
    if settings.ESI_DEV_STUB:
        return True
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
) -> dict:
    previous_attempt = None
    if rental.status == RentalStatus.RETURN_IN_PROGRESS:
        active_request = await get_active_return_request_for_rental(db, rental.id)
        if active_request is None:
            raise ReturnRequestError("RETURN_ALREADY_IN_PROGRESS")
        if ensure_utc(active_request.deadline_at) > datetime.now(timezone.utc):
            return await serialize_return_request_payload(db, active_request)
        if not retry_expired:
            raise ReturnRequestError("RETURN_PIN_EXPIRED")
        previous_attempt = active_request
    elif rental.status == RentalStatus.INCIDENT and retry_expired:
        previous_attempt = await get_latest_return_request(db, rental.id)
        if (
            rental.cancel_reason != RETURN_TIMEOUT
            or previous_attempt is None
            or previous_attempt.status != ReturnRequestStatus.FAILED
            or previous_attempt.failure_reason != RETURN_TIMEOUT
        ):
            raise ReturnRequestError("RETURN_REVIEW_REQUIRED")
    elif rental.status not in (RentalStatus.ACTIVE, RentalStatus.OVERDUE):
        raise ReturnRequestError("INVALID_RENTAL_STATUS")

    if previous_attempt is not None:
        return_locker_id = previous_attempt.locker_id
    else:
        active_request = await get_active_return_request_for_rental(db, rental.id)
        if active_request is not None:
            return await serialize_return_request_payload(db, active_request)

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

    # Возврат разрешаем только в постамат того же города, где был получен товар.
    # Это защищает от ситуаций, когда пользователь случайно (или намеренно)
    # выбирает локер в другом городе через прямой API-вызов.
    if return_locker_id != rental.pickup_locker_id:
        pickup_locker = (
            await db.execute(
                select(LockerLocation).where(LockerLocation.id == rental.pickup_locker_id)
            )
        ).scalar_one_or_none()
        if pickup_locker is not None and pickup_locker.city_id != locker.city_id:
            raise ReturnRequestError("RETURN_LOCKER_DIFFERENT_CITY")

    # Приоритет 1: «родная» ячейка — товар возвращается туда, откуда его
    # забрали при выдаче. При возврате в другой постамат (разрешён в рамках
    # города) движения выдачи там нет, и поиск сам вернёт None.
    if previous_attempt is not None:
        cell = await lock_return_cell_for_attempt(db, previous_attempt, unit)
        if (
            unit.status != InventoryStatus.RETURN_PENDING
            or cell is None
            or return_cell_was_opened(previous_attempt, cell)
        ):
            raise ReturnRequestError("RETURN_REVIEW_REQUIRED")
        if not await _expired_return_cell_is_closed(locker, cell):
            now = datetime.now(timezone.utc)
            cell.status = LockerCellStatus.OPENED
            cell.last_opened_at = now
            previous_attempt.opened_at = now
            if previous_attempt.status == ReturnRequestStatus.FAILED:
                previous_attempt.failure_reason = RETURN_NEEDS_REVIEW
                rental.cancel_reason = RETURN_NEEDS_REVIEW
            else:
                await fail_return_request(db, request=previous_attempt, reason=RETURN_NEEDS_REVIEW)
            await db.commit()
            raise ReturnRequestError("RETURN_REVIEW_REQUIRED")
    else:
        cell = await _find_home_return_cell(db, unit=unit, locker_id=return_locker_id)

    if cell is None:
        # Приоритет 2: любая реально пустая ячейка — статус VACANT и в ней
        # не висит `InventoryUnit` с "физически присутствующим" статусом.
        # Юниты со статусом RENTED/LOST/RETIRED не занимают ячейку физически,
        # даже если locker_cell_id ещё не обнулён (stale reference).
        # Ячейки под чужими активными возвратами исключаем даже если их
        # статус в БД VACANT (рассинхрон) — иначе перезапишем чужой PIN.
        occupied_cell_ids_subq = (
            select(InventoryUnit.locker_cell_id)
            .where(
                InventoryUnit.locker_cell_id.is_not(None),
                InventoryUnit.status.in_(_PHYSICALLY_PRESENT_UNIT_STATUSES),
            )
            .subquery()
        )
        stmt = (
            select(LockerCell)
            .where(
                LockerCell.locker_id == return_locker_id,
                LockerCell.supports_return.is_(True),
                LockerCell.status == LockerCellStatus.VACANT,
                LockerCell.id.not_in(select(occupied_cell_ids_subq)),
                LockerCell.id.not_in(claimed_return_cells()),
            )
            .order_by(LockerCell.label.asc().nulls_last(), LockerCell.created_at.asc())
            .limit(1)
        )
        cell = (await db.scalars(stmt)).first()
    if cell is None:
        legacy_cell = await _find_legacy_return_cell(
            db,
            unit=unit,
            locker_id=return_locker_id,
        )
        if legacy_cell is not None:
            cell = legacy_cell
        else:
            raise ReturnRequestError("RETURN_CELL_NOT_AVAILABLE")

    if previous_attempt is None:
        cell = await db.get(LockerCell, cell.id, with_for_update=True, populate_existing=True)
        if cell is None or await db.scalar(claimed_return_cells().where(
            ReturnRequest.cell_id == cell.id,
        ).limit(1)):
            raise ReturnRequestError("RETURN_CELL_NOT_AVAILABLE")
        if await db.scalar(select(InventoryUnit.id).where(
            InventoryUnit.locker_cell_id == cell.id,
            InventoryUnit.id != unit.id,
            InventoryUnit.status.in_(_PHYSICALLY_PRESENT_UNIT_STATUSES),
        ).limit(1)):
            raise ReturnRequestError("RETURN_CELL_NOT_AVAILABLE")

    now = datetime.now(timezone.utc)
    return_pin = generate_pickup_pin()
    if previous_attempt is not None:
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
