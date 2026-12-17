import logging
from datetime import datetime, timezone
from typing import NoReturn
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from backend.core.database import get_db
from backend.models.enums import (
    DocumentType,
    InventoryStatus,
    LockerCellStatus,
    PaymentStatus,
    PaymentType,
    RentalEventSource,
    RentalStatus,
    ReservationStatus,
    ReturnRequestStatus,
    VerificationStatus,
)
from backend.models.payment import Payment
from backend.models.inventory_unit import InventoryUnit
from backend.models.locker_cell import LockerCell
from backend.models.locker_location import LockerLocation
from backend.models.product import Product
from backend.models.rental import Rental
from backend.models.rental_event import RentalEvent
from backend.models.reservation import Reservation
from backend.models.return_request import ReturnRequest
from backend.models.user import User
from backend.models.verification_request import VerificationRequest
from backend.utils.esi_client import (
    EsiOpenError,
    EsiReserveError,
    admin_trigger_open_cell,
    reserve_cell_with_pin,
)
from backend.utils.inventory_tracking import add_inventory_movement
from backend.utils.return_requests import (
    ACTIVE_RETURN_REQUEST_STATUSES,
    complete_return_request,
    get_latest_return_request,
    return_matches_pickup,
)
from backend.utils.return_photos import (
    RETURN_PHOTOS_MAX,
    ReturnPhotoError,
    ReturnReportView,
    attach_photos_to_return_report,
    create_return_report,
    load_return_report_view,
    load_return_report_views,
    normalize_return_note,
    normalize_return_photo_ids,
    resolve_return_photo_files,
    return_photo_window_end,
    serialize_client_return_report,
)
from backend.schemas.me_schemas import (
    CreateVerificationRequest,
    DeleteVerificationRequest,
    RentalConfirmReturnPayload,
    RentalExtendPayload,
    RentalReturnRequestPayload,
    UpdateMePayload,
)
from backend.utils.auth_utils import get_current_client_user
from backend.utils.document_numbers import normalize_document_number
from backend.utils.payment_reconcile import (
    reconcile_reservation_payments,
    resolve_payment_before_release,
)
from backend.utils.yookassa_service import (
    cancel_yookassa_payment,
    create_yookassa_preauth_payment,
    refund_yookassa_payment,
)
from backend.utils.payment_flow import serialize_payment_for_user
from backend.utils.product_filters import minor_to_major_decimal
from backend.utils.me_utils import (
    UPDATE_ME_FIELD_MAP,
    VerificationFileResolveError,
    normalize_email,
    resolve_verification_file_ids,
    serialize_user,
    serialize_verification_not_started,
    serialize_verification_request,
)
from backend.utils.inventory_confirmation_notifications import (
    notify_inventory_awaiting_confirmation,
    notify_return_photos_attached,
)
from backend.utils.products_utils import load_media_files_by_ids, public_media_url
from backend.utils.bonus_ledger import (
    get_balance as get_bonus_balance,
    list_transactions as list_bonus_transactions,
    release_bonus_spend,
    serialize_bonus_transaction,
)
from backend.utils.lockers_utils import price_plan_to_minor_units
from backend.utils.rental_extension import (
    EXTENDABLE_STATUSES,
    EXTENSION_REQUESTED_EVENT,
    get_extension_barrier,
    list_extension_options,
    resolve_extension_price,
)
from backend.utils.rental_cancellation import reset_pin_after_pickup_cancel
from backend.utils.rental_return_flow import ReturnRequestError, start_rental_return
from backend.utils.rental_serialization import serialize_rental_detail, serialize_rental_list_item
from backend.utils.reservation_handover import (
    get_handover_blocker,
    release_unit_from_reservation,
)
from backend.utils.reservation_utils import (
    calculate_paid_reservation_expires_at,
    calculate_planned_end_at,
    ensure_utc,
)
from backend.utils.admin_notifications import escape_html, fire_and_forget_notify
from backend.core.settings import settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/me", tags=["me"])


def _build_verification_admin_link(user_id: UUID) -> str | None:
    base = settings.ADMIN_PANEL_URL
    if not base:
        return None
    return f"{base.rstrip('/')}/?section=verification&user={user_id}"


def _build_verification_notification(
    user: User,
    verification_request: VerificationRequest,
) -> tuple[str, list[tuple[str, str]]]:
    """Формирует HTML-текст уведомления и список inline-кнопок.

    Безопасно ко всем пользовательским полям: они проходят через
    ``escape_html``. Если админский deep-link недоступен, кнопок не
    будет — текст всё равно отправится.
    """

    full_name = " ".join(
        part for part in (user.last_name, user.first_name) if part
    ).strip()
    display_name = full_name or "Без имени"
    phone = user.phone or "—"
    document_type = (
        verification_request.document_type.value
        if verification_request.document_type
        else "—"
    )
    document_label = (
        verification_request.document_name
        or document_type
    )

    lines = [
        "🆕 <b>Новая заявка на верификацию</b>",
        f"👤 {escape_html(display_name)}",
        f"📞 {escape_html(phone)}",
        f"📄 {escape_html(document_label)}",
    ]
    if verification_request.document_number:
        lines.append(
            f"№ {escape_html(verification_request.document_number)}"
        )

    text = "\n".join(lines)

    buttons: list[tuple[str, str]] = []
    admin_link = _build_verification_admin_link(user.id)
    if admin_link:
        buttons.append(("Открыть в админке", admin_link))

    return text, buttons

_RETURN_REQUEST_ERRORS: dict[str, tuple[int, str]] = {
    "INVALID_RENTAL_STATUS": (409, "INVALID_RENTAL_STATUS"),
    "RETURN_ALREADY_IN_PROGRESS": (409, "RETURN_ALREADY_IN_PROGRESS"),
    "RETURN_DOOR_OPEN": (409, "RETURN_DOOR_OPEN"),
    "RETURN_PIN_EXPIRED": (409, "RETURN_PIN_EXPIRED"),
    "RETURN_REVIEW_REQUIRED": (409, "RETURN_REVIEW_REQUIRED"),
    "LOCKER_NOT_FOUND": (404, "LOCKER_NOT_FOUND"),
    "LOCKER_OFFLINE": (409, "LOCKER_OFFLINE"),
    "RETURN_LOCKER_MISMATCH": (409, "RETURN_LOCKER_MISMATCH"),
    "RETURN_PICKUP_CELL_UNKNOWN": (409, "RETURN_PICKUP_CELL_UNKNOWN"),
    "RETURN_CELL_NOT_AVAILABLE": (409, "RETURN_CELL_NOT_AVAILABLE"),
    "INVENTORY_NOT_FOUND": (500, "RETURN_REQUEST_FAILED"),
    # Код не удалось записать в постамат — заявки нет, показывать нечего.
    "RETURN_PIN_SYNC_FAILED": (502, "RETURN_PIN_SYNC_FAILED"),
    "ESI_OPEN_FAILED": (502, "ESI_OPEN_FAILED"),
    "ESI_OPEN_NOT_CONFIRMED": (504, "LOCKER_OPEN_NOT_CONFIRMED"),
    "ESI_NOT_CONFIGURED": (503, "ESI_NOT_CONFIGURED"),
    "RETURN_CELL_NOT_FOUND": (502, "ESI_OPEN_FAILED"),
    "RETURN_CELL_NOT_OPERABLE": (409, "RETURN_CELL_NOT_OPERABLE"),
    "RETURN_REQUEST_FAILED": (500, "RETURN_REQUEST_FAILED"),
}

_RENTAL_STATUS_GROUPS: dict[str, tuple[RentalStatus, ...]] = {
    "active": (
        RentalStatus.PICKUP_READY,
        RentalStatus.PICKUP_OPENED,
        RentalStatus.ACTIVE,
        RentalStatus.RETURN_IN_PROGRESS,
        RentalStatus.OVERDUE,
    ),
    "completed": (RentalStatus.COMPLETED,),
    "cancelled": (RentalStatus.CANCELLED, RentalStatus.INCIDENT),
}

_UPCOMING_RESERVATION_STATUSES: tuple[ReservationStatus, ...] = (
    ReservationStatus.CREATED,
    ReservationStatus.AWAITING_PAYMENT,
    ReservationStatus.PAYMENT_AUTHORIZED,
)


@router.get("")
async def me(
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    user = await get_current_client_user(request, db)

    return {
        "data": {
            "user": serialize_user(user),
        }
    }


@router.patch("")
async def update_me(
    request: Request,
    db: AsyncSession = Depends(get_db),
    payload: UpdateMePayload = Body(...),
):
    user = await get_current_client_user(request, db)

    try:
        payload_dict = payload.model_dump(exclude_none=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid payload") from exc

    email = payload_dict.get("email")
    if email is not None:
        normalized_email = normalize_email(email)
        result = await db.execute(
            select(User).where(
                User.email == normalized_email,
                User.id != user.id,
            )
        )
        existing_user = result.scalar_one_or_none()
        if existing_user is not None:
            raise HTTPException(status_code=409, detail="Email is already in use")
        payload_dict["email"] = normalized_email

    for api_key, value in payload_dict.items():
        model_key = UPDATE_ME_FIELD_MAP.get(api_key, api_key)
        if hasattr(user, model_key):
            setattr(user, model_key, value)

    try:
        await db.commit()
        await db.refresh(user)
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail="Failed to update user") from exc

    return {"data": {"user": serialize_user(user)}}


@router.post("/verification")
async def create_verification_request(
    request: Request,
    db: AsyncSession = Depends(get_db),
    payload: CreateVerificationRequest = Body(...),
):
    user = await get_current_client_user(request, db)

    if user.verification_status == VerificationStatus.APPROVED:
        raise HTTPException(status_code=400, detail="User is already verified")

    if user.verification_status == VerificationStatus.PENDING_REVIEW:
        raise HTTPException(status_code=400, detail="Verification request already in review")

    document_name = (payload.documentName or "").strip() or None
    if payload.documentType == DocumentType.OTHER and not document_name:
        raise HTTPException(status_code=400, detail="DOCUMENT_NAME_REQUIRED")

    try:
        document_number = normalize_document_number(payload.documentNumber)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    existing_request = (
        await db.execute(
            select(VerificationRequest).where(
                VerificationRequest.document_number == document_number
            )
        )
    ).scalar_one_or_none()
    # Номер документа уникален во всей базе, а отклонённая заявка остаётся в ней.
    # Свою отклонённую заявку человек подаёт заново с тем же паспортом — её
    # заменяем новой (как кнопка «Удалить отклонённую заявку»; отказ остаётся в
    # журнале админов). Чужой номер или живая заявка — по-прежнему 409.
    replaced_request = None
    if existing_request is not None:
        if (
            existing_request.user_id != user.id
            or existing_request.status != VerificationStatus.REJECTED
        ):
            raise HTTPException(status_code=409, detail="DOCUMENT_NUMBER_ALREADY_EXISTS")
        replaced_request = existing_request

    try:
        front_id, back_id, selfie_id = await resolve_verification_file_ids(
            db, user.id, payload.files
        )
    except VerificationFileResolveError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if replaced_request is not None:
        await db.delete(replaced_request)
        # DELETE должен уйти до INSERT новой заявки: unit of work ставит удаления
        # в конец flush, и вставка упала бы на уникальном номере документа.
        await db.flush()

    user.first_name = payload.firstName
    user.last_name = payload.lastName
    user.birth_date = payload.birthDate
    user.verification_status = VerificationStatus.PENDING_REVIEW

    verification_request = VerificationRequest(
        user_id=user.id,
        status=VerificationStatus.PENDING_REVIEW,
        document_type=payload.documentType,
        document_name=document_name,
        document_number=document_number,
        document_issue_date=payload.documentIssueDate,
        document_expiry_date=payload.documentExpiryDate,
        front_file_id=front_id,
        back_file_id=back_id,
        selfie_file_id=selfie_id,
    )
    db.add(verification_request)

    try:
        await db.commit()
        await db.refresh(verification_request)
        await db.refresh(user)
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail="Failed to save verification request") from exc

    if replaced_request is not None:
        logger.info(
            "Verification request %s replaced rejected request %s for user %s",
            verification_request.id,
            replaced_request.id,
            user.id,
        )

    notification_text, notification_buttons = _build_verification_notification(
        user, verification_request
    )
    # Верификацию проверяет франшиза города пользователя — адресуем туда.
    fire_and_forget_notify(
        notification_text,
        buttons=notification_buttons,
        city_id=user.preferred_city_id,
    )

    return {
        "data": {
            "verification": serialize_verification_request(verification_request),
        }
    }


@router.delete("/verification")
async def delete_verification_request(
    request: Request,
    db: AsyncSession = Depends(get_db),
    payload: DeleteVerificationRequest = Body(...),
):
    user = await get_current_client_user(request, db)

    try:
        document_number = normalize_document_number(payload.documentNumber)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    result = await db.execute(
        select(VerificationRequest)
        .where(
            VerificationRequest.user_id == user.id,
            VerificationRequest.document_number == document_number,
        )
        .order_by(VerificationRequest.created_at.desc())
        .limit(1)
    )
    verification_request = result.scalar_one_or_none()

    if verification_request is None:
        raise HTTPException(status_code=404, detail="VERIFICATION_REQUEST_NOT_FOUND")

    if verification_request.status == VerificationStatus.APPROVED:
        raise HTTPException(status_code=400, detail="VERIFICATION_ALREADY_APPROVED")

    await db.delete(verification_request)
    user.verification_status = VerificationStatus.DRAFT

    try:
        await db.commit()
        await db.refresh(user)
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail="FAILED_TO_DELETE_VERIFICATION") from exc

    return {"data": {"verification": serialize_verification_not_started()}}


@router.get("/verification")
async def get_verification_request(
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    user = await get_current_client_user(request, db)

    result = await db.execute(
        select(VerificationRequest)
        .where(VerificationRequest.user_id == user.id)
        .order_by(VerificationRequest.created_at.desc())
        .limit(1)
    )
    verification_request = result.scalar_one_or_none()

    if verification_request is None:
        return {"data": {"verification": serialize_verification_not_started()}}

    return {
        "data": {
            "verification": serialize_verification_request(verification_request),
        }
    }


@router.get("/bonuses")
async def get_my_bonuses(
    request: Request,
    db: AsyncSession = Depends(get_db),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
):
    """Баланс бонусов и история операций для личного кабинета."""

    user = await get_current_client_user(request, db)

    balance = await get_bonus_balance(db, user.id)
    transactions, total = await list_bonus_transactions(
        db, user_id=user.id, page=page, limit=limit
    )

    return {
        "data": {
            "balance": price_plan_to_minor_units(balance, "RUB"),
            "currency": "RUB",
            "accrualPercent": float(settings.BONUS_ACCRUAL_PERCENT),
            "maxOrderSharePercent": float(settings.BONUS_MAX_ORDER_SHARE_PERCENT),
            "transactions": [serialize_bonus_transaction(tx) for tx in transactions],
        },
        "meta": {"page": page, "limit": limit, "total": total},
    }


@router.get("/reservations")
async def list_my_reservations(
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    user = await get_current_client_user(request, db)

    stmt = (
        select(Reservation)
        .where(
            Reservation.user_id == user.id,
            Reservation.status.in_(_UPCOMING_RESERVATION_STATUSES),
        )
        .order_by(Reservation.created_at.desc())
    )
    reservations = (await db.scalars(stmt)).all()

    if not reservations:
        return {"data": {"reservations": []}}

    # ── Reconciliation: если бронь в awaiting_payment, но платёж уже
    # прошёл (webhook задержался), обновляем статус брони на лету. ──
    awaiting = [r for r in reservations if r.status == ReservationStatus.AWAITING_PAYMENT]
    if awaiting:
        awaiting_ids = [r.id for r in awaiting]
        payment_stmt = select(Payment).where(
            Payment.reservation_id.in_(awaiting_ids),
            Payment.status.in_((PaymentStatus.AUTHORIZED, PaymentStatus.CAPTURED)),
        )
        confirmed_payments = (await db.scalars(payment_stmt)).all()
        confirmed_reservation_ids = {p.reservation_id for p in confirmed_payments}
        changed = bool(confirmed_reservation_ids)
        if confirmed_reservation_ids:
            for r in reservations:
                if r.id in confirmed_reservation_ids and r.status == ReservationStatus.AWAITING_PAYMENT:
                    r.status = ReservationStatus.PAYMENT_AUTHORIZED
                    r.expires_at = calculate_paid_reservation_expires_at(r)
        # Локальной сверки мало: платёж мог остаться PENDING у нас, потому
        # что уведомление ЮKassa не дошло, а клиент не возвращался на
        # /payment/return (оплата через СБП/приложение банка). Тогда карточка
        # показывала «Оплатить» и таймер отмены поверх уже оплаченной брони.
        # Спрашиваем провайдера — обновление списка чинит статус сразу.
        changed = (
            await reconcile_reservation_payments(db, list(reservations), min_age_seconds=10)
            or changed
        )
        if changed:
            await db.commit()

    product_ids = list({reservation.product_id for reservation in reservations})
    products = (
        (await db.scalars(select(Product).where(Product.id.in_(product_ids)))).all()
        if product_ids
        else []
    )
    product_by_id = {product.id: product for product in products}

    locker_ids = list({reservation.locker_id for reservation in reservations})
    lockers = (
        (await db.scalars(select(LockerLocation).where(LockerLocation.id.in_(locker_ids)))).all()
        if locker_ids
        else []
    )
    locker_by_id = {locker.id: locker for locker in lockers}

    cover_ids = [product.cover_file_id for product in products if product.cover_file_id]
    media_by_id = await load_media_files_by_ids(db, cover_ids) if cover_ids else {}

    now = datetime.now(timezone.utc)
    items: list[dict] = []
    for reservation in reservations:
        product = product_by_id.get(reservation.product_id)
        locker = locker_by_id.get(reservation.locker_id)
        cover_url = None
        if product is not None and product.cover_file_id:
            media = media_by_id.get(product.cover_file_id)
            if media is not None:
                cover_url = public_media_url(media.file_key)

        # Оплаченная бронь без аренды: либо confirm ещё не дошёл (секунды),
        # либо вещь занята и PIN выдавать пока некуда — тогда клиенту нужно
        # сказать, чего он ждёт.
        waiting_for_unit = False
        if reservation.status == ReservationStatus.PAYMENT_AUTHORIZED:
            unit = await db.get(InventoryUnit, reservation.inventory_unit_id)
            waiting_for_unit = (
                await get_handover_blocker(db, reservation, unit, now=now)
            ) not in (None, "pickup_scheduled")

        items.append(
            {
                "id": str(reservation.id),
                "status": reservation.status.value,
                "waitingForUnit": waiting_for_unit,
                "expiresAt": ensure_utc(reservation.expires_at).isoformat(),
                "pickupAt": (
                    ensure_utc(reservation.pickup_at).isoformat()
                    if reservation.pickup_at is not None
                    else None
                ),
                "product": {
                    "id": str(product.id) if product is not None else str(reservation.product_id),
                    "name": product.name if product is not None else None,
                    "coverUrl": cover_url,
                },
                "locker": {
                    "id": str(locker.id) if locker is not None else str(reservation.locker_id),
                    "name": locker.name if locker is not None else None,
                    "address": locker.address if locker is not None else None,
                },
            }
        )

    return {"data": {"reservations": items}}


@router.post("/reservations/{reservation_id}/cancel")
async def cancel_my_reservation(
    reservation_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    user = await get_current_client_user(request, db)

    reservation = (
        await db.execute(select(Reservation).where(Reservation.id == reservation_id))
    ).scalar_one_or_none()
    if reservation is None:
        raise HTTPException(status_code=404, detail="RESERVATION_NOT_FOUND")
    if reservation.user_id != user.id:
        raise HTTPException(status_code=403, detail="RESERVATION_FORBIDDEN")

    # Отмена и выдача берут одну блокировку перед возвратом денег или записью PIN.
    await db.get(InventoryUnit, reservation.inventory_unit_id, with_for_update=True, populate_existing=True)
    await db.refresh(reservation)

    cancellable_statuses = (
        ReservationStatus.CREATED,
        ReservationStatus.AWAITING_PAYMENT,
        ReservationStatus.PAYMENT_AUTHORIZED,
    )
    if reservation.status not in cancellable_statuses:
        raise HTTPException(status_code=409, detail="RESERVATION_NOT_CANCELLABLE")

    now = datetime.now(timezone.utc)

    # Бронь может числиться неоплаченной только потому, что до нас не дошло
    # уведомление ЮKassa. Сверяемся с провайдером до отмены: иначе клиент,
    # нажавший «Отменить» на карточке с зависшей кнопкой «Оплатить»,
    # остался бы и без брони, и без денег.
    await resolve_payment_before_release(db, reservation)

    # Возврат денег при отмене оплаченной брони. Одностадийная оплата =
    # деньги уже списаны (CAPTURED) → нужен refund. Если платёж только
    # захолдирован (AUTHORIZED, двухстадийная схема) → cancel холда.
    payment_id: UUID | None = None
    provider_payment_id: str | None = None
    final_payment_status: PaymentStatus | None = None
    if reservation.status == ReservationStatus.PAYMENT_AUTHORIZED:
        payment_row = (
            await db.execute(
                select(
                    Payment.id,
                    Payment.provider_payment_id,
                    Payment.status,
                    Payment.amount,
                    Payment.currency,
                )
                .where(
                    Payment.reservation_id == reservation.id,
                    Payment.status.in_(
                        ("AUTHORIZED", "authorized", "CAPTURED", "captured")
                    ),
                    Payment.type.in_(("PREAUTH", "preauth")),
                )
                .limit(1)
            )
        ).first()
        if payment_row is not None:
            payment_id, provider_payment_id, pay_status, pay_amount, pay_currency = payment_row
            pay_status_value = getattr(pay_status, "value", pay_status)
            is_captured = str(pay_status_value).lower() == "captured"
            if provider_payment_id:
                try:
                    if is_captured:
                        await refund_yookassa_payment(
                            provider_payment_id,
                            amount_value=pay_amount,
                            currency=pay_currency or "RUB",
                        )
                        final_payment_status = PaymentStatus.REFUNDED
                    else:
                        await cancel_yookassa_payment(provider_payment_id)
                        final_payment_status = PaymentStatus.CANCELLED
                except Exception as exc:
                    raise HTTPException(
                        status_code=502, detail="YOOKASSA_REFUND_FAILED"
                    ) from exc
            else:
                final_payment_status = (
                    PaymentStatus.REFUNDED if is_captured else PaymentStatus.CANCELLED
                )

    try:
        if payment_id is not None and final_payment_status is not None:
            await db.execute(
                update(Payment)
                .where(Payment.id == payment_id)
                .values(status=final_payment_status, processed_at=now)
            )

        # Деньги ушли обратно — возвращаем и бонусы, списанные за эту бронь.
        await release_bonus_spend(db, reservation_id=reservation.id)

        # Резерв снимаем аккуратно: бронь могла быть оформлена заранее на
        # вещь, которая сейчас на руках у другого клиента, — её статус
        # отмена трогать не должна.
        await release_unit_from_reservation(db, reservation, now=now)

        await db.execute(
            update(Reservation)
            .where(Reservation.id == reservation.id)
            .values(
                status=ReservationStatus.CANCELLED,
                cancelled_at=now,
                cancel_reason="cancelled_by_user",
            )
        )
        await db.commit()
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail="RESERVATION_CANCEL_FAILED") from exc

    return {
        "data": {
            "reservation": {
                "id": str(reservation.id),
                "status": ReservationStatus.CANCELLED.value,
                "cancelledAt": now.isoformat(),
            }
        }
    }


@router.get("/rentals")
async def list_my_rentals(
    request: Request,
    db: AsyncSession = Depends(get_db),
    status: str | None = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
):
    user = await get_current_client_user(request, db)

    # Пока выдача ждёт, в личном кабинете видна исходная оплаченная бронь.
    filters = [Rental.user_id == user.id, Rental.status != RentalStatus.SCHEDULED]
    if status is not None and status != "":
        group = _RENTAL_STATUS_GROUPS.get(status)
        if group is None:
            raise HTTPException(status_code=400, detail="INVALID_STATUS_FILTER")
        return_incident = and_(
            Rental.status == RentalStatus.INCIDENT,
            Rental.actual_end_at.is_(None),
            Rental.completed_at.is_(None),
        )
        status_filter = Rental.status.in_(group)
        if status == "active":
            status_filter = or_(status_filter, return_incident)
        elif status == "cancelled":
            status_filter = and_(status_filter, ~return_incident)
        filters.append(status_filter)

    total = (
        await db.scalar(select(func.count()).select_from(Rental).where(*filters)) or 0
    )

    stmt = (
        select(Rental)
        .where(*filters)
        .order_by(Rental.created_at.desc())
        .offset((page - 1) * limit)
        .limit(limit)
    )
    rentals = (await db.scalars(stmt)).all()

    if not rentals:
        return {
            "data": {"rentals": []},
            "meta": {"page": page, "limit": limit, "total": total},
        }

    unit_ids = [r.inventory_unit_id for r in rentals]
    units = (
        (await db.scalars(select(InventoryUnit).where(InventoryUnit.id.in_(unit_ids)))).all()
        if unit_ids
        else []
    )
    unit_by_id = {u.id: u for u in units}
    product_ids = [u.product_id for u in units if u.product_id]
    products = (
        (await db.scalars(select(Product).where(Product.id.in_(product_ids)))).all()
        if product_ids
        else []
    )
    prod_by_id = {p.id: p for p in products}
    locker_ids = list({r.pickup_locker_id for r in rentals})
    lockers = (
        (await db.scalars(select(LockerLocation).where(LockerLocation.id.in_(locker_ids)))).all()
        if locker_ids
        else []
    )
    locker_by_id = {loc.id: loc for loc in lockers}
    return_report_views = await load_return_report_views(db, [r.id for r in rentals])

    items = []
    for r in rentals:
        unit = unit_by_id.get(r.inventory_unit_id)
        prod = prod_by_id.get(unit.product_id) if unit else None
        loc = locker_by_id.get(r.pickup_locker_id)
        items.append(
            await serialize_rental_list_item(
                db, r, prod, loc, return_report_view=return_report_views.get(r.id)
            )
        )

    return {
        "data": {"rentals": items},
        "meta": {"page": page, "limit": limit, "total": total},
    }


@router.get("/rentals/{rental_id}")
async def get_my_rental(
    rental_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    user = await get_current_client_user(request, db)

    rental = (
        await db.execute(select(Rental).where(Rental.id == rental_id))
    ).scalar_one_or_none()
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    if rental.user_id != user.id:
        raise HTTPException(status_code=403, detail="RENTAL_FORBIDDEN")

    detail = await serialize_rental_detail(db, rental)
    return {"data": detail}


@router.post("/rentals/{rental_id}/return-request")
async def request_rental_return(
    rental_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
    payload: RentalReturnRequestPayload = Body(default_factory=RentalReturnRequestPayload),
):
    user = await get_current_client_user(request, db)

    rental = await db.get(Rental, rental_id, with_for_update=True, populate_existing=True)
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    if rental.user_id != user.id:
        raise HTTPException(status_code=403, detail="RENTAL_FORBIDDEN")

    return_locker_id = payload.lockerId or rental.pickup_locker_id

    try:
        result = await start_rental_return(
            db, rental=rental, return_locker_id=return_locker_id, retry_expired=payload.retryExpired,
            item_in_hand=payload.itemInHand,
        )
    except ReturnRequestError as exc:
        mapped = _RETURN_REQUEST_ERRORS.get(
            exc.code,
            (500, "RETURN_REQUEST_FAILED"),
        )
        raise HTTPException(status_code=mapped[0], detail=mapped[1]) from exc

    return {"data": {"return": result}}


async def _get_extendable_rental(
    rental_id: UUID,
    request: Request,
    db: AsyncSession,
) -> tuple[User, Rental]:
    user = await get_current_client_user(request, db)

    rental = await db.get(Rental, rental_id)
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    if rental.user_id != user.id:
        raise HTTPException(status_code=403, detail="RENTAL_FORBIDDEN")
    if rental.status not in EXTENDABLE_STATUSES:
        raise HTTPException(status_code=409, detail="RENTAL_NOT_EXTENDABLE")
    return user, rental


@router.get("/rentals/{rental_id}/extension-options")
async def rental_extension_options(
    rental_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Варианты продления аренды: тарифы товара + потолок по следующей брони.

    Продление не трогает постамат: команда в ESI отсюда не уходит.
    """
    _, rental = await _get_extendable_rental(rental_id, request, db)

    unit = await db.get(InventoryUnit, rental.inventory_unit_id)
    if unit is None or unit.product_id is None:
        raise HTTPException(status_code=409, detail="RENTAL_NOT_EXTENDABLE")

    extension = await list_extension_options(db, rental, unit.product_id)
    return {"data": {"extension": extension}}


@router.post("/rentals/{rental_id}/extend")
async def extend_rental(
    rental_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
    payload: RentalExtendPayload = Body(...),
):
    """Создаёт платёж ЮKassa на продление аренды.

    Срок аренды сдвигается НЕ здесь, а после подтверждения оплаты (вебхук,
    поллинг GET /payments/{id} или фоновая сверка) — см.
    backend.utils.rental_extension. Никакие команды в постамат не уходят:
    товар уже у клиента, ячейка в продлении не участвует.
    """
    user, rental = await _get_extendable_rental(rental_id, request, db)

    unit = await db.get(InventoryUnit, rental.inventory_unit_id)
    if unit is None or unit.product_id is None:
        raise HTTPException(status_code=409, detail="RENTAL_NOT_EXTENDABLE")

    plan, amount_minor, currency = await resolve_extension_price(
        db,
        unit.product_id,
        payload.durationType,
        payload.durationValue,
        starts_at=ensure_utc(rental.planned_end_at),
    )
    if plan is None or amount_minor <= 0:
        raise HTTPException(status_code=404, detail="PRICE_PLAN_NOT_FOUND")

    base_end = ensure_utc(rental.planned_end_at)
    new_end = calculate_planned_end_at(
        base_end, payload.durationType, payload.durationValue
    )
    barrier = await get_extension_barrier(db, rental)
    if barrier is not None and new_end > barrier:
        # Дальше начала следующей брони продлить нельзя (обещание из FAQ).
        raise HTTPException(
            status_code=409,
            detail={
                "code": "EXTENSION_CONFLICT",
                "maxEndAt": barrier.isoformat(),
            },
        )

    payment = Payment(
        user_id=user.id,
        reservation_id=None,
        rental_id=rental.id,
        provider="yookassa",
        provider_payment_id=None,
        type=PaymentType.EXTRA_CHARGE,
        status=PaymentStatus.PENDING,
        amount=minor_to_major_decimal(amount_minor),
        currency=currency,
    )
    db.add(payment)
    await db.flush()

    resolved_return_url = (
        payload.returnUrl
        or (
            f"{settings.WEB_APP_ORIGIN}/profile/orders/{rental.id}"
            if settings.WEB_APP_ORIGIN
            else None
        )
        or settings.YOOKASSA_RETURN_URL
        or "https://example.com/payment-return"
    )
    # Возвращаем клиента сразу с id платежа: страница заказа по нему
    # поллит GET /payments/{id}, который и доводит продление до конца.
    separator = "&" if "?" in resolved_return_url else "?"
    resolved_return_url = (
        f"{resolved_return_url}{separator}extensionPaymentId={payment.id}"
    )

    metadata = {
        "internal_payment_id": str(payment.id),
        "rental_id": str(rental.id),
        "user_id": str(user.id),
        "purpose": "rental_extension",
    }
    try:
        yk = await create_yookassa_preauth_payment(
            amount_value=payment.amount,
            currency=currency,
            return_url=resolved_return_url,
            metadata=metadata,
        )
    except Exception as exc:
        await db.rollback()
        logger.exception("YooKassa extension payment failed for rental %s", rental.id)
        raise HTTPException(status_code=502, detail="YOOKASSA_REQUEST_FAILED") from exc

    payment.provider_payment_id = yk["provider_payment_id"]
    db.add(
        RentalEvent(
            rental_id=rental.id,
            event_type=EXTENSION_REQUESTED_EVENT,
            from_status=rental.status,
            to_status=rental.status,
            source=RentalEventSource.USER,
            payload_json={
                "paymentId": str(payment.id),
                "durationType": payload.durationType,
                "durationValue": payload.durationValue,
                "amountMinor": amount_minor,
                "currency": currency,
                "requestedEndAt": new_end.isoformat(),
            },
        )
    )

    try:
        await db.commit()
        await db.refresh(payment)
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail="EXTENSION_REQUEST_FAILED") from exc

    return {
        "data": {
            "extension": {
                "rentalId": str(rental.id),
                "newEndAt": new_end.isoformat(),
            },
            "payment": serialize_payment_for_user(payment),
            "confirmation": {
                "type": yk.get("confirmation_type", "redirect"),
                "confirmationUrl": yk.get("confirmation_url"),
            },
        }
    }


@router.post("/rentals/{rental_id}/cancel-before-pickup")
async def cancel_rental_before_pickup(
    rental_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    user = await get_current_client_user(request, db)

    rental = await db.get(Rental, rental_id)
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    if rental.user_id != user.id:
        raise HTTPException(status_code=403, detail="RENTAL_FORBIDDEN")
    if rental.status != RentalStatus.PICKUP_READY:
        raise HTTPException(status_code=409, detail="RENTAL_NOT_CANCELLABLE")

    reservation = (
        await db.get(Reservation, rental.reservation_id)
        if rental.reservation_id is not None
        else None
    )
    now = datetime.now(timezone.utc)

    # Отмена разрешена только если starts_at — завтра или позже.
    # Если аренда начинается сегодня (или starts_at не задан) — отмена запрещена.
    if rental.starts_at is not None:
        starts_at = ensure_utc(rental.starts_at)
        starts_date = starts_at.date()
        today = now.date()
        if starts_date <= today:
            raise HTTPException(status_code=409, detail="RENTAL_NOT_CANCELLABLE")
    else:
        # Нет starts_at — считаем, что аренда на сегодня, отмена запрещена.
        raise HTTPException(status_code=409, detail="RENTAL_NOT_CANCELLABLE")

    payment_id: UUID | None = None
    provider_payment_id: str | None = None
    final_payment_status: PaymentStatus | None = None

    if reservation is not None:
        payment_row = (
            await db.execute(
                select(
                    Payment.id,
                    Payment.provider_payment_id,
                    Payment.status,
                    Payment.amount,
                    Payment.currency,
                )
                .where(
                    Payment.reservation_id == reservation.id,
                    Payment.status.in_(
                        ("AUTHORIZED", "authorized", "CAPTURED", "captured")
                    ),
                    Payment.type.in_(("PREAUTH", "preauth")),
                )
                .limit(1)
            )
        ).first()
        if payment_row is not None:
            payment_id, provider_payment_id, pay_status, pay_amount, pay_currency = payment_row
            pay_status_value = getattr(pay_status, "value", pay_status)
            is_captured = str(pay_status_value).lower() == "captured"
            if provider_payment_id:
                try:
                    if is_captured:
                        await refund_yookassa_payment(
                            provider_payment_id,
                            amount_value=pay_amount,
                            currency=pay_currency or "RUB",
                        )
                        final_payment_status = PaymentStatus.REFUNDED
                    else:
                        await cancel_yookassa_payment(provider_payment_id)
                        final_payment_status = PaymentStatus.CANCELLED
                except Exception as exc:
                    raise HTTPException(
                        status_code=502, detail="YOOKASSA_REFUND_FAILED"
                    ) from exc
            else:
                final_payment_status = (
                    PaymentStatus.REFUNDED if is_captured else PaymentStatus.CANCELLED
                )

    prev_status = rental.status
    unit = await db.get(InventoryUnit, rental.inventory_unit_id)
    cell = (
        await db.get(LockerCell, unit.locker_cell_id)
        if unit is not None and unit.locker_cell_id is not None
        else None
    )

    try:
        if payment_id is not None and final_payment_status is not None:
            await db.execute(
                update(Payment)
                .where(Payment.id == payment_id)
                .values(status=final_payment_status, processed_at=now)
            )

        if reservation is not None:
            # Деньги ушли обратно — возвращаем и бонусы, списанные за бронь.
            await release_bonus_spend(db, reservation_id=reservation.id)
            reservation.status = ReservationStatus.CANCELLED
            reservation.cancelled_at = now
            reservation.cancel_reason = "cancelled_before_pickup"

        if unit is not None and unit.status in (
            InventoryStatus.RESERVED,
            InventoryStatus.RENTED,
        ):
            unit.status = InventoryStatus.AVAILABLE
        if cell is not None and cell.status in (
            LockerCellStatus.RESERVED,
            LockerCellStatus.OPENED,
        ):
            cell.status = LockerCellStatus.OCCUPIED
            cell.last_closed_at = now
            cell.last_event_at = now

        rental.status = RentalStatus.CANCELLED
        rental.cancel_reason = "cancelled_before_pickup"
        rental.actual_end_at = now
        rental.completed_at = now

        db.add(
            RentalEvent(
                rental_id=rental.id,
                event_type="cancel_before_pickup",
                from_status=prev_status,
                to_status=RentalStatus.CANCELLED,
                source=RentalEventSource.USER,
                payload_json={
                    "reservationId": str(reservation.id) if reservation is not None else None,
                },
            )
        )
        await db.commit()
        await db.refresh(rental)
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail="RENTAL_CANCEL_FAILED") from exc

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
    # Деньги вернули — старый PIN больше не должен открывать ячейку.
    await reset_pin_after_pickup_cancel(db, rental)
    return response


@router.post("/rentals/{rental_id}/open-cell")
async def open_pickup_cell(
    rental_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Открывает ячейку постамата для получения товара клиентом.

    Доступно владельцу аренды в статусах PICKUP_READY/PICKUP_OPENED.
    Триггерит команду открытия в ESI (или dev-stub) и помечает аренду
    PICKUP_OPENED. Реальное событие забора (transition в ACTIVE) приходит
    позднее веб-хуком от постамата.
    """
    user = await get_current_client_user(request, db)

    rental = (
        await db.execute(select(Rental).where(Rental.id == rental_id))
    ).scalar_one_or_none()
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    if rental.user_id != user.id:
        raise HTTPException(status_code=403, detail="RENTAL_FORBIDDEN")

    if rental.status not in (RentalStatus.PICKUP_READY, RentalStatus.PICKUP_OPENED):
        raise HTTPException(status_code=409, detail="RENTAL_NOT_PICKUP_READY")

    # Запрет открывать ячейку раньше выбранной пользователем даты выдачи.
    # Допускаем доступ за 1 час до фактического `starts_at`, чтобы клиент
    # мог подойти к постамату чуть раньше.
    if rental.starts_at is not None:
        starts_at = ensure_utc(rental.starts_at)
        now = datetime.now(timezone.utc)
        if (starts_at - now).total_seconds() > 60 * 60:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "PICKUP_NOT_YET_AVAILABLE",
                    "startsAt": starts_at.isoformat(),
                },
            )

    inventory_unit = await db.get(InventoryUnit, rental.inventory_unit_id)
    if inventory_unit is None or inventory_unit.locker_cell_id is None:
        raise HTTPException(status_code=409, detail="INVENTORY_CELL_MISSING")

    cell = await db.get(LockerCell, inventory_unit.locker_cell_id)
    if cell is None:
        raise HTTPException(status_code=409, detail="INVENTORY_CELL_MISSING")

    locker_id = rental.pickup_locker_id

    # Командуем постамату открыть ячейку через ESI. Если железо недоступно
    # (офлайн / нет связи / API ругается), возвращаем понятную ошибку, а не
    # молча "успех". Статус rental в этом случае не меняется.
    try:
        await admin_trigger_open_cell(
            db, locker_id=locker_id, cell_id=cell.id
        )
    except EsiOpenError as exc:
        code = str(exc) or "ESI_OPEN_FAILED"
        if code == "ESI_MACHINE_OFFLINE":
            raise HTTPException(status_code=503, detail="LOCKER_OFFLINE") from exc
        if code == "ESI_NOT_CONFIGURED":
            raise HTTPException(status_code=503, detail="LOCKER_NOT_CONFIGURED") from exc
        if code == "CELL_NOT_OPERABLE":
            raise HTTPException(status_code=409, detail="CELL_NOT_OPERABLE") from exc
        if code == "ESI_OPEN_NOT_CONFIRMED":
            # Команда ушла в ESI, но дверца не открылась за отведённый таймаут.
            # Не трогаем статус rental — пользователь сможет повторить попытку.
            raise HTTPException(
                status_code=504, detail="LOCKER_OPEN_NOT_CONFIRMED"
            ) from exc
        raise HTTPException(status_code=502, detail="ESI_OPEN_FAILED") from exc

    now = datetime.now(timezone.utc)
    if rental.status == RentalStatus.PICKUP_READY:
        prev_status = rental.status
        rental.status = RentalStatus.PICKUP_OPENED
        db.add(
            RentalEvent(
                rental_id=rental.id,
                event_type="pickup_cell_opened",
                from_status=prev_status,
                to_status=RentalStatus.PICKUP_OPENED,
                source=RentalEventSource.USER,
                payload_json={"trigger": "client_open_cell"},
            )
        )

    try:
        await db.commit()
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail="OPEN_CELL_FAILED") from exc

    return {
        "data": {
            "rental": {
                "id": str(rental.id),
                "status": rental.status.value,
            }
        }
    }


@router.post("/rentals/{rental_id}/confirm-pickup")
async def confirm_pickup(
    rental_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Подтверждает, что клиент забрал товар.

    Используется после `open-cell`, когда у нас нет реального ESI-вебхука
    о закрытии ячейки (dev-режим, флаки железа). Переводит rental из
    PICKUP_OPENED/PICKUP_READY в ACTIVE и фиксирует, что инвентарь уехал
    из постамата.
    """
    user = await get_current_client_user(request, db)

    rental = await db.get(Rental, rental_id)
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    if rental.user_id != user.id:
        raise HTTPException(status_code=403, detail="RENTAL_FORBIDDEN")

    if rental.status == RentalStatus.ACTIVE:
        return {
            "data": {
                "rental": {
                    "id": str(rental.id),
                    "status": rental.status.value,
                }
            }
        }
    if rental.status not in (RentalStatus.PICKUP_READY, RentalStatus.PICKUP_OPENED):
        raise HTTPException(status_code=409, detail="RENTAL_NOT_PICKUP_READY")

    # Запрет подтверждать забор раньше выбранной даты выдачи. Допуск
    # 1 час до фактического `starts_at` — тот же, что у /open-cell.
    if rental.starts_at is not None:
        starts_at = ensure_utc(rental.starts_at)
        now_check = datetime.now(timezone.utc)
        if (starts_at - now_check).total_seconds() > 60 * 60:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "PICKUP_NOT_YET_AVAILABLE",
                    "startsAt": starts_at.isoformat(),
                },
            )

    now = datetime.now(timezone.utc)
    unit = await db.get(InventoryUnit, rental.inventory_unit_id)
    cell = (
        await db.get(LockerCell, unit.locker_cell_id)
        if unit is not None and unit.locker_cell_id is not None
        else None
    )

    # Перезаписываем PIN в самом постамате перед тем, как показать его
    # клиенту. Код попадал в железо только один раз — при подтверждении
    # брони, и любой сброс постамата (или перевод ячейки в свободную, при
    # котором ESI затирает pin) оставлял в приложении код, которого на
    # клавиатуре уже не существует. Это `set-cell`: он назначает ячейке
    # состояние и код, но НЕ открывает её — открытие делает отдельная
    # команда `/open-cell`, и здесь она не вызывается.
    if cell is not None:
        try:
            await reserve_cell_with_pin(
                db,
                locker_id=rental.pickup_locker_id,
                cell_id=cell.id,
                pin=rental.pickup_pin,
            )
        except EsiReserveError as exc:
            # Аренду не стартуем: лучше честная ошибка, чем активная аренда
            # с кодом, который постамат не примет.
            code = str(exc) or "PIN_SYNC_FAILED"
            if code == "ESI_MACHINE_OFFLINE":
                raise HTTPException(status_code=503, detail="LOCKER_OFFLINE") from exc
            if code == "ESI_NOT_CONFIGURED":
                raise HTTPException(
                    status_code=503, detail="LOCKER_NOT_CONFIGURED"
                ) from exc
            raise HTTPException(status_code=502, detail="PIN_SYNC_FAILED") from exc
        except Exception as exc:
            # Любой неожиданный сбой записи — тоже причина не выдавать код.
            # Клиенту нужен работающий PIN, а не 500 у постамата.
            logger.exception(
                "Unexpected failure syncing pickup PIN for rental %s", rental.id
            )
            raise HTTPException(status_code=502, detail="PIN_SYNC_FAILED") from exc

    prev_rental_status = rental.status
    prev_unit_status = unit.status if unit is not None else None
    prev_cell_id = unit.locker_cell_id if unit is not None else None

    if cell is not None:
        rental.pickup_cell_id = cell.id
    rental.status = RentalStatus.ACTIVE
    # Аренда стартует в момент фактического забора. День = 24 часа от
    # этого момента, а не от выбранного календарного дня. Поэтому
    # пересчитываем `starts_at` и `planned_end_at` здесь, переопределяя
    # ранее проставленные при confirm-reservation значения.
    rental.starts_at = now
    if rental.reservation_id is not None:
        reservation = await db.get(Reservation, rental.reservation_id)
        if reservation is not None:
            rental.planned_end_at = calculate_planned_end_at(
                now,
                reservation.duration_type,
                reservation.duration_value,
            )

    if unit is not None:
        unit.status = InventoryStatus.RENTED
        unit.locker_cell_id = None

    if cell is not None:
        cell.status = LockerCellStatus.VACANT
        cell.last_closed_at = now
        cell.last_event_at = now

    if unit is not None:
        add_inventory_movement(
            db,
            unit=unit,
            from_locker_id=rental.pickup_locker_id,
            to_locker_id=None,
            from_cell_id=prev_cell_id,
            to_cell_id=None,
            from_status=prev_unit_status,
            to_status=InventoryStatus.RENTED,
            reason="pickup_confirmed_by_user",
        )

    db.add(
        RentalEvent(
            rental_id=rental.id,
            event_type="pickup_completed",
            from_status=prev_rental_status,
            to_status=RentalStatus.ACTIVE,
            source=RentalEventSource.USER,
            payload_json={"trigger": "client_confirm_pickup"},
        )
    )

    try:
        await db.commit()
        await db.refresh(rental)
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail="CONFIRM_PICKUP_FAILED") from exc

    return {
        "data": {
            "rental": {
                "id": str(rental.id),
                "status": rental.status.value,
            }
        }
    }


def _raise_return_photo_error(exc: ReturnPhotoError) -> NoReturn:
    raise HTTPException(status_code=exc.status_code, detail=exc.code) from exc


async def _confirm_return_response(
    db: AsyncSession,
    rental: Rental,
    view: ReturnReportView | None = None,
) -> dict:
    if view is None:
        view = await load_return_report_view(db, rental.id)
    return {
        "data": {
            "rental": {
                "id": str(rental.id),
                "status": rental.status.value,
            },
            "returnReport": serialize_client_return_report(rental, view),
        }
    }


@router.post("/rentals/{rental_id}/confirm-return")
async def confirm_return(
    rental_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
    payload: RentalConfirmReturnPayload = Body(default_factory=RentalConfirmReturnPayload),
):
    """Подтверждает, что клиент уже положил товар в выбранный постамат.

    Используется после `return-request`, когда у нас нет реального ESI
    вебхука `return_cell_closed`. Переводит rental в COMPLETED и
    return-request в COMPLETED через ту же утилиту, что и автоматический
    обработчик железа.

    Вместе с подтверждением клиент присылает фото вещи в открытой ячейке
    (`photoFileIds`) и комментарий. Дверца может завершить возврат раньше
    кнопки — тогда тот же вызов досылает фото к уже завершённой аренде,
    пока не истекло окно `RETURN_PHOTO_LATE_WINDOW_MINUTES`. Тело
    необязательно: старые клиенты подтверждают без фото.
    """
    user = await get_current_client_user(request, db)

    # Блокируем аренду до любых проверок: двойное нажатие, повтор после
    # таймаута или вторая вкладка иначе прошли бы обе ветки одновременно —
    # два завершения, два отчёта с одними и теми же фото и два уведомления.
    # Второй запрос дождётся commit первого и увидит COMPLETED. populate_existing
    # перечитывает строку, даже если аренда уже лежит в сессии.
    # SQLite FOR UPDATE игнорирует.
    rental = (
        await db.execute(
            select(Rental)
            .where(Rental.id == rental_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if rental is None:
        raise HTTPException(status_code=404, detail="RENTAL_NOT_FOUND")
    if rental.user_id != user.id:
        raise HTTPException(status_code=403, detail="RENTAL_FORBIDDEN")

    photo_file_ids = normalize_return_photo_ids(payload.photoFileIds)
    note = normalize_return_note(payload.note)
    if len(photo_file_ids) > RETURN_PHOTOS_MAX:
        raise HTTPException(status_code=400, detail="RETURN_PHOTOS_TOO_MANY")

    if payload.returnRequestId is not None:
        latest_request = await get_latest_return_request(db, rental.id)
        if latest_request is None or latest_request.id != payload.returnRequestId:
            raise HTTPException(status_code=409, detail="RETURN_REQUEST_CHANGED")

    if rental.status == RentalStatus.COMPLETED:
        return await _attach_late_return_photos(
            db,
            user=user,
            rental=rental,
            photo_file_ids=photo_file_ids,
            note=note,
        )
    if rental.status != RentalStatus.RETURN_IN_PROGRESS:
        raise HTTPException(status_code=409, detail="RENTAL_NOT_RETURNING")

    # Заявку читаем уже под блокировкой аренды и тоже заново из базы.
    return_request = (
        await db.scalars(
            select(ReturnRequest)
            .where(
                ReturnRequest.rental_id == rental.id,
                ReturnRequest.status.in_(ACTIVE_RETURN_REQUEST_STATUSES),
            )
            .order_by(ReturnRequest.created_at.desc())
            .limit(1)
            .execution_options(populate_existing=True)
        )
    ).first()
    if return_request is None:
        raise HTTPException(status_code=409, detail="RETURN_REQUEST_NOT_FOUND")
    if not return_matches_pickup(rental, return_request):
        raise HTTPException(status_code=409, detail="RETURN_REVIEW_REQUIRED")

    if return_request.status not in (
        ReturnRequestStatus.CREATED,
        ReturnRequestStatus.LOCKER_OPENED,
        ReturnRequestStatus.AWAITING_CLOSE,
    ):
        raise HTTPException(status_code=409, detail="RETURN_REQUEST_NOT_ACTIVE")

    # Файлы проверяем до перевода аренды: кривой fileId не должен оставить
    # возврат завершённым без фото, которые клиент считал отправленными.
    try:
        photo_files = await resolve_return_photo_files(
            db,
            user_id=user.id,
            file_ids=photo_file_ids,
        )
    except ReturnPhotoError as exc:
        _raise_return_photo_error(exc)

    try:
        completed_rental, unit = await complete_return_request(
            db,
            request=return_request,
            provider_event_id=None,
            source=RentalEventSource.USER,
        )
        if completed_rental is None:
            raise RuntimeError("return request has no rental")
        # Отчёт пишем в той же транзакции, что и завершение: операторы не
        # должны получить «ожидает подтверждения» раньше, чем фото легли в базу.
        if photo_files or note:
            await create_return_report(
                db,
                rental=completed_rental,
                user_id=user.id,
                files=photo_files,
                note=note,
                return_request=return_request,
            )
        await db.commit()
    except Exception as exc:
        await db.rollback()
        # Логируем полный traceback, иначе наружу видно только generic 500
        # и невозможно понять, что именно упало в complete_return_request.
        logger.exception("confirm-return failed")
        raise HTTPException(status_code=500, detail="CONFIRM_RETURN_FAILED") from exc

    if unit is not None and unit.locker_cell_id is not None:
        product = await db.get(Product, unit.product_id)
        locker = await db.get(LockerLocation, return_request.locker_id)
        cell = await db.get(LockerCell, unit.locker_cell_id)
        if product is not None and locker is not None and cell is not None:
            # Пустой список — явный сигнал операторам «клиент фото не приложил».
            notify_inventory_awaiting_confirmation(
                product=product,
                locker=locker,
                cell=cell,
                unit=unit,
                rental=completed_rental,
                return_photos=list(photo_files),
                note=note,
            )

    return await _confirm_return_response(db, completed_rental)


async def _attach_late_return_photos(
    db: AsyncSession,
    *,
    user: User,
    rental: Rental,
    photo_file_ids: list[UUID],
    note: str | None,
) -> dict:
    """Досылка фото и комментария к аренде, которую уже завершила дверца.

    Аренда уже заблокирована в `confirm_return`. Отчёт на аренду один.
    Отчёт с фото закрыт: повтор того же набора — не ошибка, другой набор — 409.
    Отчёт без фото (подтвердили с комментарием, когда камера подвела) ждёт
    фото, пока идёт окно. Комментарий без фото тоже сохраняем — иначе он
    терялся бы только потому, что дверца успела закрыть возврат раньше кнопки.
    """
    view = await load_return_report_view(db, rental.id)
    report = view.report

    if report is not None and view.photos:
        if not photo_file_ids:
            return await _confirm_return_response(db, rental, view)
        if {media.id for media in view.photos} != set(photo_file_ids):
            raise HTTPException(status_code=409, detail="RETURN_PHOTOS_ALREADY_SENT")
        # Повтор того же запроса (например, ответ потерялся в сети) — не ошибка.
        try:
            await resolve_return_photo_files(
                db,
                user_id=user.id,
                file_ids=photo_file_ids,
                allow_attached_to_report_id=report.id,
            )
        except ReturnPhotoError as exc:
            _raise_return_photo_error(exc)
        return await _confirm_return_response(db, rental, view)

    # Нечего сохранять: пустое тело или тот же комментарий, что уже в отчёте.
    if not photo_file_ids and (note is None or (report is not None and note == report.note)):
        return await _confirm_return_response(db, rental, view)

    return_request = view.completed_return_request
    window_end = return_photo_window_end(view)
    if (
        return_request is None
        or window_end is None
        or datetime.now(timezone.utc) > window_end
    ):
        raise HTTPException(status_code=409, detail="RETURN_PHOTOS_WINDOW_CLOSED")

    try:
        photo_files = await resolve_return_photo_files(
            db,
            user_id=user.id,
            file_ids=photo_file_ids,
        )
    except ReturnPhotoError as exc:
        _raise_return_photo_error(exc)

    # Операторам пишем, когда появился отчёт или в нём появились фото;
    # правка комментария в отчёте без фото уведомления не стоит.
    should_notify = report is None or bool(photo_files)
    try:
        if report is None:
            report = await create_return_report(
                db,
                rental=rental,
                user_id=user.id,
                files=photo_files,
                note=note,
                return_request=return_request,
            )
        elif photo_files:
            await attach_photos_to_return_report(
                db,
                rental=rental,
                report=report,
                files=photo_files,
                note=note,
                return_request=return_request,
            )
        else:
            report.note = note
        await db.commit()
    except Exception as exc:
        await db.rollback()
        logger.exception("confirm-return: late return photos failed")
        raise HTTPException(status_code=500, detail="CONFIRM_RETURN_FAILED") from exc

    if should_notify:
        unit = await db.get(InventoryUnit, rental.inventory_unit_id)
        product = await db.get(Product, unit.product_id) if unit is not None else None
        locker = await db.get(LockerLocation, return_request.locker_id)
        cell = await db.get(LockerCell, return_request.cell_id)
        if unit is not None and product is not None and locker is not None and cell is not None:
            # Пустой список фото — отчёт с одним комментарием: «клиент фото не приложил».
            notify_return_photos_attached(
                product=product,
                locker=locker,
                cell=cell,
                unit=unit,
                rental=rental,
                return_photos=list(photo_files),
                note=report.note,
            )

    return await _confirm_return_response(db, rental)
