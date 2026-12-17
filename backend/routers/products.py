from datetime import date, datetime, time, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import and_, func, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from backend.core.database import get_db
from backend.models.city import City
from backend.models.enums import InventoryStatus, LockerStatus, ReservationStatus
from backend.models.inventory_unit import InventoryUnit
from backend.models.locker_location import LockerLocation
from backend.models.product import Product
from backend.models.product_category import ProductCategory
from backend.models.reservation import Reservation
from backend.utils.auth_utils import get_current_client_user
from backend.utils.esi_client import locker_can_take_bookings
from backend.utils.featured_product import get_featured_product_state
from backend.utils.lockers_utils import fetch_min_price_plans_by_product
from backend.utils.products_utils import (
    CatalogAvailability,
    aggregate_placed_at_locker,
    aggregate_placed_globally,
    aggregate_placed_in_city,
    product_calendar_availability,
    load_available_lockers_for_product,
    load_catalog_availability,
    load_media_files_by_ids,
    load_price_plans_for_product,
    load_product_images_with_urls,
    public_media_url,
    serialize_product_list_item,
)
from backend.utils.reservation_handover import (
    booking_occupied_until, daily_pickup_limit, find_unit_for_period, load_bookable_units, pickup_day_end,
)
from backend.utils.reservation_utils import LOCAL_DAY_TZ
from backend.utils.product_filters import (
    is_product_visible,
    load_product_filter,
    load_product_filters_by_product_ids,
    resolve_effective_detail_item,
    resolve_effective_list_item,
    resolve_effective_price_plans,
    serialize_base_price_plan,
)
from backend.utils.rental_pricing import (
    load_product_weekday_markups,
    rental_start_day,
    resolve_rental_price,
)

router = APIRouter(prefix="/products", tags=["products"])


async def _get_filter_only_product_ids(db: AsyncSession) -> set[UUID]:
    """Return product IDs that have an active product_filter and is_active=True,
    but no inventory placed in any locker cell. These are 'catalog-only' items
    shown as unavailable for rental."""
    from backend.models.product_filter import ProductFilter

    stmt = (
        select(ProductFilter.product_id)
        .join(Product, Product.id == ProductFilter.product_id)
        .where(
            ProductFilter.is_active.is_(True),
            Product.is_active.is_(True),
            ~Product.id.in_(
                select(InventoryUnit.product_id)
                .where(InventoryUnit.locker_cell_id.isnot(None))
                .distinct()
            ),
        )
    )
    return {row for row in (await db.scalars(stmt)).all()}


def _parse_uuid_param(raw: str | None, error_code: str) -> UUID | None:
    if raw is None or raw == "":
        return None
    try:
        return UUID(raw)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=error_code) from exc


async def _load_reschedule_reservation(
    request: Request,
    db: AsyncSession,
    reservation_id: UUID | None,
    *,
    product_id: UUID | None = None,
    locker_id: UUID | None = None,
) -> Reservation | None:
    if reservation_id is None:
        return None

    user = await get_current_client_user(request, db)
    reservation = await db.get(Reservation, reservation_id)
    if reservation is None or reservation.user_id != user.id:
        raise HTTPException(status_code=404, detail="RESERVATION_NOT_FOUND")
    if reservation.status not in (
        ReservationStatus.CREATED,
        ReservationStatus.AWAITING_PAYMENT,
        ReservationStatus.PAYMENT_AUTHORIZED,
    ):
        return None
    if product_id is not None and reservation.product_id != product_id:
        return None
    if locker_id is not None and reservation.locker_id != locker_id:
        return None
    return reservation


async def _serialize_product_list_payload(
    db: AsyncSession,
    product: Product,
    product_filter,
    *,
    city_uuid: UUID | None = None,
    locker_uuid: UUID | None = None,
) -> dict:
    availability = await load_catalog_availability(
        db, [product.id], city_id=city_uuid, locker_id=locker_uuid,
    )

    plans = await fetch_min_price_plans_by_product(db, [product.id])
    media_map = await load_media_files_by_ids(
        db,
        [product.cover_file_id] if product.cover_file_id else [],
    )

    cover_url = None
    if product.cover_file_id:
        media = media_map.get(product.cover_file_id)
        if media:
            cover_url = public_media_url(media.file_key)

    if locker_uuid is not None:
        placed_ids = await aggregate_placed_at_locker(db, locker_uuid)
    elif city_uuid is not None:
        placed_ids = await aggregate_placed_in_city(db, city_uuid)
    else:
        placed_ids = await aggregate_placed_globally(db)

    is_in_stock = product.id in placed_ids
    payload = serialize_product_list_item(
        product,
        plans.get(product.id),
        cover_url,
        available=is_in_stock,
        availability=availability.get(product.id, CatalogAvailability()),
    )
    return resolve_effective_list_item(payload, product_filter)


@router.get("")
async def get_products(
    db: AsyncSession = Depends(get_db),
    cityId: str | None = Query(None),
    lockerId: str | None = Query(None),
    categoryId: str | None = Query(None),
    search: str | None = Query(None),
    availableOnly: bool = Query(False),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
):
    city_uuid = _parse_uuid_param(cityId, "INVALID_CITY_ID")
    locker_uuid = _parse_uuid_param(lockerId, "INVALID_LOCKER_ID")
    category_uuid = _parse_uuid_param(categoryId, "INVALID_CATEGORY_ID")

    if city_uuid is not None:
        city = await db.get(City, city_uuid)
        if not city:
            raise HTTPException(status_code=404, detail="CITY_NOT_FOUND")

    locker: LockerLocation | None = None
    if locker_uuid is not None:
        locker = await db.get(LockerLocation, locker_uuid)
        if not locker:
            raise HTTPException(status_code=404, detail="LOCKER_NOT_FOUND")
        if city_uuid is not None and locker.city_id != city_uuid:
            raise HTTPException(status_code=400, detail="INVALID_FILTERS")

    if category_uuid is not None:
        category = await db.get(ProductCategory, category_uuid)
        if not category:
            raise HTTPException(status_code=404, detail="CATEGORY_NOT_FOUND")

    conditions = [Product.is_active.is_(True)]

    if category_uuid is not None:
        conditions.append(Product.category_id == category_uuid)

    if search:
        term = f"%{search.strip()}%"
        conditions.append(
            or_(
                Product.name.ilike(term),
                Product.slug.ilike(term),
                Product.brand.ilike(term),
                Product.short_description.ilike(term),
                Product.full_description.ilike(term),
                Product.kit_description.ilike(term),
            ),
        )

    # Показываем все активные товары. Товары, размещённые в выбранном
    # городе/постамате, получают available=true. Остальные — available=false
    # ("Недоступно"), но всё равно видны в каталоге.
    if locker_uuid is not None:
        placed_ids = await aggregate_placed_at_locker(db, locker_uuid)
    elif city_uuid is not None:
        placed_ids = await aggregate_placed_in_city(db, city_uuid)
    else:
        placed_ids = await aggregate_placed_globally(db)

    where_clause = and_(*conditions) if conditions else true()

    try:
        total_stmt = select(func.count()).select_from(Product).where(where_clause)
        total = (await db.execute(total_stmt)).scalar_one()

        list_stmt = (
            select(Product)
            .where(where_clause)
            .order_by(Product.name.asc())
            .offset((page - 1) * limit)
            .limit(limit)
        )
        rows = list((await db.scalars(list_stmt)).all())
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="PRODUCTS_FETCH_FAILED") from exc

    product_ids = [p.id for p in rows]
    try:
        availability = await load_catalog_availability(
            db, product_ids, city_id=city_uuid, locker_id=locker_uuid,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail="PRODUCTS_FETCH_FAILED") from exc
    plans = await fetch_min_price_plans_by_product(db, product_ids)
    filters_by_product_id = await load_product_filters_by_product_ids(db, product_ids)
    cover_ids = [p.cover_file_id for p in rows if p.cover_file_id]
    media_map = await load_media_files_by_ids(db, [cid for cid in cover_ids if cid])
    category_ids = list({p.category_id for p in rows})
    category_map: dict[UUID, str] = {}
    if category_ids:
        category_rows = (
            await db.scalars(select(ProductCategory).where(ProductCategory.id.in_(category_ids)))
        ).all()
        category_map = {category.id: category.name for category in category_rows}

    products_payload: list[dict] = []
    for p in rows:
        product_filter = filters_by_product_id.get(p.id)
        if not is_product_visible(p, product_filter):
            continue
        plan = plans.get(p.id)
        cover_url = None
        if p.cover_file_id and p.cover_file_id in media_map:
            cover_url = public_media_url(media_map[p.cover_file_id].file_key)
        is_in_stock = p.id in placed_ids
        products_payload.append(
            resolve_effective_list_item(
                serialize_product_list_item(
                    p,
                    plan,
                    cover_url,
                    available=is_in_stock,
                    availability=availability.get(p.id, CatalogAvailability()),
                    category_name=category_map.get(p.category_id),
                ),
                product_filter,
            )
        )

    # Сортировка: доступные товары сверху, недоступные — внизу.
    products_payload.sort(key=lambda item: (not item.get("available", False), item.get("name", "")))

    return {
        "data": {"products": products_payload},
        "meta": {"page": page, "limit": limit, "total": len(products_payload)},
    }


@router.get("/featured")
async def get_featured_product(
    db: AsyncSession = Depends(get_db),
    cityId: str | None = Query(None),
):
    city_uuid = _parse_uuid_param(cityId, "INVALID_CITY_ID")
    if city_uuid is not None:
        city = await db.get(City, city_uuid)
        if not city:
            raise HTTPException(status_code=404, detail="CITY_NOT_FOUND")

    state = await get_featured_product_state()
    if state is None:
        raise HTTPException(status_code=404, detail="FEATURED_PRODUCT_NOT_FOUND")

    product = await db.get(Product, state.product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="FEATURED_PRODUCT_NOT_FOUND")

    product_filter = await load_product_filter(db, product.id)
    if not is_product_visible(product, product_filter):
        raise HTTPException(status_code=410, detail="FEATURED_PRODUCT_INACTIVE")

    payload = await _serialize_product_list_payload(
        db,
        product,
        product_filter,
        city_uuid=city_uuid,
    )
    return {
        "data": {
            "product": payload,
            "activeDate": state.active_date.isoformat(),
        }
    }


@router.get("/{product_id}/busy-dates")
async def get_product_busy_dates(
    product_id: UUID,
    db: AsyncSession = Depends(get_db),
    lockerId: str | None = Query(None),
    reservationId: str | None = Query(None),
):
    """Список занятых дат (YYYY-MM-DD) для товара.

    Эти даты фронт делает недоступными в календаре выбора периода. Сам
    товар при этом остаётся в каталоге. Если передан ``lockerId`` —
    занятость считается только по этому постамату.
    """
    product = await db.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="PRODUCT_NOT_FOUND")

    locker_uuid = _parse_uuid_param(lockerId, "INVALID_LOCKER_ID")
    reservation_uuid = _parse_uuid_param(reservationId, "INVALID_RESERVATION_ID")
    busy, limits = await product_calendar_availability(
        db, product_id, locker_id=locker_uuid, exclude_reservation_id=reservation_uuid
    )
    return {"data": {"productId": str(product_id), "busyDates": busy, "maxRentalDaysByStartDate": limits}}


@router.get("/{product_id}/pricing")
async def get_product_pricing(
    product_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
    lockerId: str = Query(..., description="Pickup point UUID"),
    durationType: str = Query("day"),
    durationValue: int = Query(1, ge=1),
    reservationId: str | None = Query(None),
    startDate: str | None = Query(
        None, description="Дата выдачи YYYY-MM-DD; без неё — сегодня"
    ),
):
    product = await db.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="PRODUCT_NOT_FOUND")
    product_filter = await load_product_filter(db, product_id)
    if not is_product_visible(product, product_filter):
        raise HTTPException(status_code=410, detail="PRODUCT_INACTIVE")

    locker_uuid = _parse_uuid_param(lockerId, "INVALID_LOCKER_ID")
    if locker_uuid is None:
        raise HTTPException(status_code=400, detail="INVALID_LOCKER_ID")
    reservation_uuid = _parse_uuid_param(reservationId, "INVALID_RESERVATION_ID")
    start_date = rental_start_day(None)
    if startDate:
        try:
            start_date = date.fromisoformat(startDate.strip())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="INVALID_START_DATE") from exc

    locker = await db.get(LockerLocation, locker_uuid)
    if not locker:
        raise HTTPException(status_code=404, detail="LOCKER_NOT_FOUND")
    if locker.status == LockerStatus.OFFLINE:
        raise HTTPException(status_code=409, detail="LOCKER_OFFLINE")
    if not locker_can_take_bookings(locker):
        raise HTTPException(status_code=409, detail="LOCKER_NOT_BOOKABLE")

    price = await resolve_rental_price(
        db,
        product_id,
        product_filter,
        durationType,
        durationValue,
        start_date=start_date,
    )
    if price is None:
        raise HTTPException(status_code=404, detail="PRICE_PLAN_NOT_FOUND")

    reschedule_reservation = await _load_reschedule_reservation(
        request,
        db,
        reservation_uuid,
        product_id=product_id,
        locker_id=locker_uuid,
    )
    units = await load_bookable_units(db, locker_id=locker_uuid, product_id=product_id)
    pickup_before_midnight = False
    if startDate:
        source_unit_id = reschedule_reservation.inventory_unit_id if reschedule_reservation else None
        units.sort(key=lambda unit: (unit.id != source_unit_id, unit.status != InventoryStatus.AVAILABLE))
        now = datetime.now(timezone.utc)
        start = max(now, datetime.combine(start_date, time.min, tzinfo=LOCAL_DAY_TZ))
        available = await find_unit_for_period(
            db, units, now=now, start=start,
            end=booking_occupied_until(start, now, durationType, durationValue),
            exclude_reservation_id=reschedule_reservation.id if reschedule_reservation else None,
        )
        if available is None:
            raise HTTPException(status_code=409, detail="PRODUCT_NOT_AVAILABLE")
        if durationType.strip().lower() == "day":
            limit = await daily_pickup_limit(
                db, unit_id=available.id, start=start, days=durationValue, now=now,
                exclude_reservation_id=reschedule_reservation.id if reschedule_reservation else None,
            )
            pickup_before_midnight = limit == pickup_day_end(start)
    elif not units and reschedule_reservation is None:
        raise HTTPException(status_code=409, detail="PRODUCT_NOT_AVAILABLE")

    base = price.amount_minor
    currency = price.currency
    return {
        "data": {
            "productId": str(product_id),
            "lockerId": str(locker_uuid),
            "durationType": durationType,
            "durationValue": durationValue,
            "startDate": start_date.isoformat(),
            "pickupBeforeMidnight": pickup_before_midnight,
            "currency": currency,
            "baseAmount": base,
            "discountAmount": 0,
            "depositAmount": 0,
            "preauthAmount": base,
            "totalAmount": base,
            "available": True,
        }
    }


@router.get("/{product_id}")
async def get_product(
    product_id: UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
    cityId: str | None = Query(None),
    reservationId: str | None = Query(None),
):
    product = await db.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="PRODUCT_NOT_FOUND")
    product_filter = await load_product_filter(db, product_id)
    if not is_product_visible(product, product_filter):
        raise HTTPException(status_code=410, detail="PRODUCT_INACTIVE")

    city_uuid = _parse_uuid_param(cityId, "INVALID_CITY_ID")
    reservation_uuid = _parse_uuid_param(reservationId, "INVALID_RESERVATION_ID")
    if city_uuid is not None:
        city = await db.get(City, city_uuid)
        if not city:
            raise HTTPException(status_code=404, detail="CITY_NOT_FOUND")

    try:
        plans = await load_price_plans_for_product(db, product_id)
        images = await load_product_images_with_urls(db, product_id)
        lockers = await load_available_lockers_for_product(db, product_id, city_uuid)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="PRODUCT_FETCH_FAILED") from exc

    reschedule_reservation = await _load_reschedule_reservation(
        request,
        db,
        reservation_uuid,
        product_id=product_id,
    )
    if reschedule_reservation is not None:
        locker = await db.get(LockerLocation, reschedule_reservation.locker_id)
        if locker is not None and locker.status == LockerStatus.ONLINE:
            existing = next(
                (item for item in lockers if item["lockerId"] == str(locker.id)),
                None,
            )
            if existing is not None:
                existing["availableUnits"] = max(int(existing["availableUnits"]), 1)
            else:
                lockers.append(
                    {
                        "lockerId": str(locker.id),
                        "name": locker.name,
                        "address": locker.address,
                        "status": locker.status.value,
                        "availableUnits": 1,
                        "bookableUnits": 1,
                    }
                )
                lockers.sort(key=lambda item: item["name"])

    price_plans_out = resolve_effective_price_plans(
        [serialize_base_price_plan(pl) for pl in plans],
        product_filter,
    )
    weekday_markups = await load_product_weekday_markups(db, product_id)

    cover_url = None
    if product.cover_file_id:
        media_map = await load_media_files_by_ids(db, [product.cover_file_id])
        m = media_map.get(product.cover_file_id)
        if m:
            cover_url = public_media_url(m.file_key)

    return {
        "data": {
            "product": resolve_effective_detail_item(
                {
                    "id": str(product.id),
                    "categoryId": str(product.category_id),
                    "name": product.name,
                    "slug": product.slug,
                    "shortDescription": product.short_description,
                    "fullDescription": product.full_description,
                    "brand": product.brand,
                    "specs": product.specs_json,
                    "rulesText": product.rules_text,
                    "kitDescription": product.kit_description,
                    "coverUrl": cover_url,
                    "images": images,
                    "pricePlans": price_plans_out,
                    # Наценки в процентах с пн по вс, если цена товара
                    # зависит от дня недели, — для оценки суммы на витрине.
                    "weekdayMarkups": (
                        list(weekday_markups) if weekday_markups else None
                    ),
                    "availableLockers": lockers,
                },
                product_filter,
            )
        }
    }
