from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from uuid import UUID

from sqlalchemy import and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.core.settings import settings
from backend.models.enums import InventoryStatus, LockerStatus, RentalStatus
from backend.models.inventory_unit import InventoryUnit
from backend.models.locker_cell import LockerCell
from backend.models.locker_location import LockerLocation
from backend.models.media_file import MediaFile
from backend.models.price_plan import PricePlan
from backend.models.product_image import ProductImage
from backend.utils.lockers_utils import (
    LOCKER_CELL_STATUSES_BLOCKING_AVAILABILITY,
    price_plan_to_minor_units,
)
from backend.utils.reservation_utils import LOCAL_DAY_TZ, ensure_utc


async def aggregate_available_in_city(
    db: AsyncSession,
    city_id: UUID,
) -> tuple[dict[UUID, int], dict[UUID, int]]:
    stmt = (
        select(
            InventoryUnit.product_id,
            func.count(InventoryUnit.id).label("units"),
            func.count(func.distinct(LockerCell.locker_id)).label("lockers"),
        )
        .select_from(InventoryUnit)
        .join(LockerCell, InventoryUnit.locker_cell_id == LockerCell.id)
        .join(LockerLocation, LockerCell.locker_id == LockerLocation.id)
        .where(
            LockerLocation.city_id == city_id,
            # Витрина показывает товары и для постаматов на обслуживании
            # (`MAINTENANCE`/`DEGRADED`) — пользователь видит карточки,
            # но при попытке оформить аренду reservation вернёт
            # ``LOCKER_NOT_BOOKABLE``. Полностью скрываем только OFFLINE.
            LockerLocation.status != LockerStatus.OFFLINE,
            InventoryUnit.status.in_((InventoryStatus.AVAILABLE, InventoryStatus.AWAITING_CONFIRMATION)),
            LockerCell.status.not_in(LOCKER_CELL_STATUSES_BLOCKING_AVAILABILITY),
        )
        .group_by(InventoryUnit.product_id)
    )
    result = await db.execute(stmt)
    units_map: dict[UUID, int] = {}
    lockers_map: dict[UUID, int] = {}
    for row in result:
        units_map[row.product_id] = int(row.units)
        lockers_map[row.product_id] = int(row.lockers)
    return units_map, lockers_map


async def aggregate_available_globally(
    db: AsyncSession,
) -> tuple[dict[UUID, int], dict[UUID, int]]:
    stmt = (
        select(
            InventoryUnit.product_id,
            func.count(InventoryUnit.id).label("units"),
            func.count(func.distinct(LockerCell.locker_id)).label("lockers"),
        )
        .select_from(InventoryUnit)
        .join(LockerCell, InventoryUnit.locker_cell_id == LockerCell.id)
        .join(LockerLocation, LockerCell.locker_id == LockerLocation.id)
        .where(
            # См. комментарий в aggregate_available_in_city — допускаем
            # MAINTENANCE/DEGRADED, чтобы товары не пропадали с витрины,
            # пока постамат на обслуживании.
            LockerLocation.status != LockerStatus.OFFLINE,
            InventoryUnit.status.in_((InventoryStatus.AVAILABLE, InventoryStatus.AWAITING_CONFIRMATION)),
            LockerCell.status.not_in(LOCKER_CELL_STATUSES_BLOCKING_AVAILABILITY),
        )
        .group_by(InventoryUnit.product_id)
    )
    result = await db.execute(stmt)
    units_map: dict[UUID, int] = {}
    lockers_map: dict[UUID, int] = {}
    for row in result:
        units_map[row.product_id] = int(row.units)
        lockers_map[row.product_id] = int(row.lockers)
    return units_map, lockers_map


# Статусы инвентаря, означающие, что единица физически размещена в
# постамате и относится к каталогу, даже если прямо сейчас занята бронью
# или арендой. Используются для видимости товара в каталоге: товар не
# должен исчезать, пока его экземпляр стоит в ячейке — занятость
# отражается в календаре отдельными датами.
PLACED_INVENTORY_STATUSES = (
    InventoryStatus.AVAILABLE,
    InventoryStatus.RESERVED,
    InventoryStatus.RENTED,
    InventoryStatus.RETURN_PENDING,
    InventoryStatus.AWAITING_CONFIRMATION,
)


async def aggregate_placed_in_city(
    db: AsyncSession,
    city_id: UUID,
) -> set[UUID]:
    """Множество product_id, у которых есть размещённый инвентарь в городе.

    В отличие от ``aggregate_available_in_city`` учитывает не только
    свободные единицы, но и занятые бронью/арендой — чтобы товар не
    пропадал из каталога, пока экземпляр физически в постамате.

    Также учитывает юниты, которые сейчас на руках у арендатора
    (locker_cell_id IS NULL, статус RENTED) — находим их через таблицу
    Rental по pickup_locker_id.
    """
    from backend.models.rental import Rental
    from backend.models.enums import RentalStatus

    # 1) Юниты, физически стоящие в ячейках постаматов города
    stmt_in_cell = (
        select(InventoryUnit.product_id)
        .select_from(InventoryUnit)
        .join(LockerCell, InventoryUnit.locker_cell_id == LockerCell.id)
        .join(LockerLocation, LockerCell.locker_id == LockerLocation.id)
        .where(
            LockerLocation.city_id == city_id,
            LockerLocation.status != LockerStatus.OFFLINE,
            InventoryUnit.status.in_(PLACED_INVENTORY_STATUSES),
        )
        .distinct()
    )
    result_in_cell = {row for row in (await db.scalars(stmt_in_cell)).all()}

    # 2) Юниты на руках у арендатора (locker_cell_id = NULL, статус RENTED)
    active_rental_statuses = (
        RentalStatus.PICKUP_READY,
        RentalStatus.PICKUP_OPENED,
        RentalStatus.ACTIVE,
        RentalStatus.OVERDUE,
        RentalStatus.RETURN_IN_PROGRESS,
        RentalStatus.INCIDENT,
    )
    stmt_rented_out = (
        select(InventoryUnit.product_id)
        .select_from(InventoryUnit)
        .join(Rental, Rental.inventory_unit_id == InventoryUnit.id)
        .join(LockerLocation, Rental.pickup_locker_id == LockerLocation.id)
        .where(
            LockerLocation.city_id == city_id,
            InventoryUnit.locker_cell_id.is_(None),
            InventoryUnit.status.in_((InventoryStatus.RENTED, InventoryStatus.RETURN_PENDING)),
            Rental.status.in_(active_rental_statuses),
        )
        .distinct()
    )
    result_rented_out = {row for row in (await db.scalars(stmt_rented_out)).all()}

    return result_in_cell | result_rented_out


async def aggregate_placed_globally(db: AsyncSession) -> set[UUID]:
    from backend.models.rental import Rental
    from backend.models.enums import RentalStatus

    stmt_in_cell = (
        select(InventoryUnit.product_id)
        .select_from(InventoryUnit)
        .join(LockerCell, InventoryUnit.locker_cell_id == LockerCell.id)
        .join(LockerLocation, LockerCell.locker_id == LockerLocation.id)
        .where(
            LockerLocation.status != LockerStatus.OFFLINE,
            InventoryUnit.status.in_(PLACED_INVENTORY_STATUSES),
        )
        .distinct()
    )
    result_in_cell = {row for row in (await db.scalars(stmt_in_cell)).all()}

    active_rental_statuses = (
        RentalStatus.PICKUP_READY,
        RentalStatus.PICKUP_OPENED,
        RentalStatus.ACTIVE,
        RentalStatus.OVERDUE,
        RentalStatus.RETURN_IN_PROGRESS,
        RentalStatus.INCIDENT,
    )
    stmt_rented_out = (
        select(InventoryUnit.product_id)
        .select_from(InventoryUnit)
        .join(Rental, Rental.inventory_unit_id == InventoryUnit.id)
        .where(
            InventoryUnit.locker_cell_id.is_(None),
            InventoryUnit.status.in_((InventoryStatus.RENTED, InventoryStatus.RETURN_PENDING)),
            Rental.status.in_(active_rental_statuses),
        )
        .distinct()
    )
    result_rented_out = {row for row in (await db.scalars(stmt_rented_out)).all()}

    return result_in_cell | result_rented_out


async def aggregate_placed_at_locker(
    db: AsyncSession,
    locker_id: UUID,
) -> set[UUID]:
    from backend.models.rental import Rental
    from backend.models.enums import RentalStatus

    stmt_in_cell = (
        select(InventoryUnit.product_id)
        .select_from(InventoryUnit)
        .join(LockerCell, InventoryUnit.locker_cell_id == LockerCell.id)
        .join(LockerLocation, LockerCell.locker_id == LockerLocation.id)
        .where(
            LockerCell.locker_id == locker_id,
            LockerLocation.status != LockerStatus.OFFLINE,
            InventoryUnit.status.in_(PLACED_INVENTORY_STATUSES),
        )
        .distinct()
    )
    result_in_cell = {row for row in (await db.scalars(stmt_in_cell)).all()}

    active_rental_statuses = (
        RentalStatus.PICKUP_READY,
        RentalStatus.PICKUP_OPENED,
        RentalStatus.ACTIVE,
        RentalStatus.OVERDUE,
        RentalStatus.RETURN_IN_PROGRESS,
        RentalStatus.INCIDENT,
    )
    stmt_rented_out = (
        select(InventoryUnit.product_id)
        .select_from(InventoryUnit)
        .join(Rental, Rental.inventory_unit_id == InventoryUnit.id)
        .where(
            Rental.pickup_locker_id == locker_id,
            InventoryUnit.locker_cell_id.is_(None),
            InventoryUnit.status.in_((InventoryStatus.RENTED, InventoryStatus.RETURN_PENDING)),
            Rental.status.in_(active_rental_statuses),
        )
        .distinct()
    )
    result_rented_out = {row for row in (await db.scalars(stmt_rented_out)).all()}

    return result_in_cell | result_rented_out


async def load_media_files_by_ids(
    db: AsyncSession,
    file_ids: list[UUID],
) -> dict[UUID, MediaFile]:
    if not file_ids:
        return {}
    rows = (await db.scalars(select(MediaFile).where(MediaFile.id.in_(file_ids)))).all()
    return {m.id: m for m in rows}


def public_media_url(file_key: str) -> str | None:
    if settings.MEDIA_PUBLIC_BASE_URL:
        return f"{settings.MEDIA_PUBLIC_BASE_URL}/{file_key.lstrip('/')}"
    if settings.STORAGE_PROVIDER == "filesystem":
        return f"/assets/runtime-uploads/{file_key.lstrip('/')}"
    return None


async def load_price_plans_for_product(
    db: AsyncSession,
    product_id: UUID,
) -> list[PricePlan]:
    stmt = (
        select(PricePlan)
        .where(
            PricePlan.product_id == product_id,
            PricePlan.is_active.is_(True),
        )
        .order_by(PricePlan.sort_order.asc(), PricePlan.base_amount.asc())
    )
    return list((await db.scalars(stmt)).all())


async def load_product_images_with_urls(
    db: AsyncSession,
    product_id: UUID,
) -> list[dict]:
    stmt = (
        select(ProductImage)
        .where(ProductImage.product_id == product_id)
        .order_by(ProductImage.sort_order.asc(), ProductImage.created_at.asc())
    )
    images = list((await db.scalars(stmt)).all())
    if not images:
        return []
    file_ids = [img.file_id for img in images]
    media_map = await load_media_files_by_ids(db, file_ids)
    out: list[dict] = []
    for img in images:
        media = media_map.get(img.file_id)
        url = public_media_url(media.file_key) if media else None
        out.append(
            {
                "id": str(img.id),
                "fileId": str(img.file_id),
                "url": url,
                "sortOrder": img.sort_order,
            }
        )
    return out


async def load_available_lockers_for_product(
    db: AsyncSession,
    product_id: UUID,
    city_id: UUID | None,
) -> list[dict]:
    """Постаматы, где товар можно взять или забронировать.

    ``availableUnits`` — сколько единиц можно забронировать на сегодня.
    ``bookableUnits`` — сколько вообще закреплено за постаматом,
    включая занятые бронью и выданные из него на руки: на них принимаем
    бронь на даты, когда вещь освободится. Занятость по дням отдаёт
    ``compute_busy_dates_for_product``.
    """
    from backend.models.rental import Rental
    from backend.utils.reservation_handover import (
        BOOKABLE_IN_CELL_STATUSES,
        ON_HANDS_UNIT_STATUSES,
        UNFINISHED_RENTAL_STATUSES,
    )

    stmt = (
        select(
            LockerLocation.id,
            LockerLocation.name,
            LockerLocation.address,
            LockerLocation.status,
            func.sum(
                case(
                    (
                        and_(
                            InventoryUnit.status.in_(BOOKABLE_IN_CELL_STATUSES),
                            LockerCell.status.not_in(LOCKER_CELL_STATUSES_BLOCKING_AVAILABILITY)
                        ),
                        1
                    ),
                    else_=0,
                )
            ).label("bookable"),
        )
        .select_from(InventoryUnit)
        .join(LockerCell, InventoryUnit.locker_cell_id == LockerCell.id)
        .join(LockerLocation, LockerCell.locker_id == LockerLocation.id)
        .where(
            InventoryUnit.product_id == product_id,
            InventoryUnit.status.in_(PLACED_INVENTORY_STATUSES),
            # Скрываем только OFFLINE; MAINTENANCE/DEGRADED показываем
            # с пометкой статуса — фронт делает кнопку «оформить» серой.
            LockerLocation.status != LockerStatus.OFFLINE,
        )
        .group_by(
            LockerLocation.id,
            LockerLocation.name,
            LockerLocation.address,
            LockerLocation.status,
        )
    )
    if city_id is not None:
        stmt = stmt.where(LockerLocation.city_id == city_id)
    result = await db.execute(stmt)
    lockers = {
        row.id: {
            "lockerId": str(row.id),
            "name": row.name,
            "address": row.address,
            "status": row.status.value,
            "availableUnits": 0,
            "bookableUnits": int(row.bookable or 0),
        }
        for row in result
    }

    # Вещи на руках в ячейках не числятся (locker_cell_id обнулён при
    # заборе) — к постамату их привязывает незавершённая аренда.
    on_hands_stmt = (
        select(
            LockerLocation.id,
            LockerLocation.name,
            LockerLocation.address,
            LockerLocation.status,
            func.count(func.distinct(InventoryUnit.id)).label("units"),
        )
        .select_from(InventoryUnit)
        .join(Rental, Rental.inventory_unit_id == InventoryUnit.id)
        .join(LockerLocation, Rental.pickup_locker_id == LockerLocation.id)
        .where(
            InventoryUnit.product_id == product_id,
            InventoryUnit.locker_cell_id.is_(None),
            InventoryUnit.status.in_(ON_HANDS_UNIT_STATUSES),
            Rental.status.in_(UNFINISHED_RENTAL_STATUSES),
            LockerLocation.status != LockerStatus.OFFLINE,
        )
        .group_by(
            LockerLocation.id,
            LockerLocation.name,
            LockerLocation.address,
            LockerLocation.status,
        )
    )
    if city_id is not None:
        on_hands_stmt = on_hands_stmt.where(LockerLocation.city_id == city_id)
    for row in await db.execute(on_hands_stmt):
        entry = lockers.setdefault(
            row.id,
            {
                "lockerId": str(row.id),
                "name": row.name,
                "address": row.address,
                "status": row.status.value,
                "availableUnits": 0,
                "bookableUnits": 0,
            },
        )
        entry["bookableUnits"] += int(row.units or 0)

    availability = await load_catalog_availability(db, [product_id], city_id=city_id, by_locker=True)
    for location_id, entry in lockers.items():
        stock = availability.get(location_id, CatalogAvailability())
        entry["availableUnits"] = stock.unit_count
        entry["nextAvailableDate"] = stock.next_date.isoformat() if stock.next_date else None

    return sorted(lockers.values(), key=lambda item: item["name"])


async def find_price_plan(
    db: AsyncSession,
    product_id: UUID,
    duration_type: str,
    duration_value: int,
) -> PricePlan | None:
    stmt = select(PricePlan).where(
        PricePlan.product_id == product_id,
        PricePlan.duration_type == duration_type,
        PricePlan.duration_value == duration_value,
        PricePlan.is_active.is_(True),
    )
    return (await db.scalars(stmt)).first()


@dataclass(frozen=True)
class CatalogAvailability:
    unit_count: int = 0
    locker_count: int = 0
    next_date: date | None = None


async def minimum_rental_days(db: AsyncSession, product_ids: list[UUID]) -> dict[UUID, int]:
    # Витрина оформляет аренду посуточно. Берём самый короткий активный
    # тариф товара, чтобы не обещать окно, в которое тариф не помещается.
    return dict((await db.execute(
        select(PricePlan.product_id, func.min(PricePlan.duration_value))
        .where(
            PricePlan.product_id.in_(product_ids),
            PricePlan.is_active.is_(True),
            PricePlan.duration_type == "day",
            PricePlan.duration_value > 0,
        )
        .group_by(PricePlan.product_id)
    )).all())


async def load_catalog_availability(
    db: AsyncSession,
    product_ids: list[UUID],
    *,
    city_id: UUID | None = None,
    locker_id: UUID | None = None,
    by_locker: bool = False,
    now: datetime | None = None,
) -> dict[UUID, CatalogAvailability]:
    from backend.models.rental import Rental
    from backend.utils.esi_client import locker_can_take_bookings
    from backend.utils.reservation_handover import (
        HANDOVER_READY_UNIT_STATUSES,
        UNKNOWN_RETURN,
        bookable_unit_locations,
        pickup_day_end,
        load_booking_conflicts,
    )

    if not product_ids:
        return {}
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(LOCAL_DAY_TZ).date()

    minimum_days = await minimum_rental_days(db, product_ids)
    if not minimum_days:
        return {}

    by_id = {}
    for stmt, location in bookable_unit_locations():
        stmt = (
            stmt.add_columns(LockerLocation)
            .join(LockerLocation, LockerLocation.id == location)
            .where(
                InventoryUnit.product_id.in_(minimum_days),
                LockerLocation.status == LockerStatus.ONLINE,
            )
        )
        if city_id is not None:
            stmt = stmt.where(LockerLocation.city_id == city_id)
        if locker_id is not None:
            stmt = stmt.where(location == locker_id)
        for unit, locker in await db.execute(stmt):
            if locker_can_take_bookings(locker):
                by_id[unit.id] = (unit, locker.id)

    on_hands = [unit.id for unit, _ in by_id.values() if unit.locker_cell_id is None]
    expected_returns = {}
    if on_hands:
        expected_returns = dict((await db.execute(
            select(Rental.inventory_unit_id, func.max(Rental.planned_end_at))
            .where(
                Rental.inventory_unit_id.in_(on_hands),
                Rental.status == RentalStatus.ACTIVE,
                Rental.planned_end_at > now,
            )
            .group_by(Rental.inventory_unit_id)
        )).all())

    conflicts = await load_booking_conflicts(db, [unit for unit, _ in by_id.values()], now=now)
    units_today: dict[UUID, int] = defaultdict(int)
    lockers_today: dict[UUID, set[UUID]] = defaultdict(set)
    next_dates: dict[UUID, date] = {}

    def day_at_or_after(moment: datetime) -> datetime:
        local = moment.astimezone(LOCAL_DAY_TZ)
        midnight = datetime.combine(local.date(), time.min, tzinfo=LOCAL_DAY_TZ)
        return midnight if local == midnight else midnight + timedelta(days=1)

    for unit, location_id in by_id.values():
        product_id = unit.product_id
        if unit.id in expected_returns:
            start = day_at_or_after(ensure_utc(expected_returns[unit.id]))
        elif unit.status in HANDOVER_READY_UNIT_STATUSES and unit.locker_cell_id is not None:
            start = now.astimezone(LOCAL_DAY_TZ)
        else:
            # Включая просроченный возврат без известной даты готовности.
            continue

        duration = timedelta(days=minimum_days[product_id])
        if any(end == UNKNOWN_RETURN for _, end in conflicts[unit.id]):
            continue
        for blocked_from, blocked_until in sorted(conflicts[unit.id]):
            if pickup_day_end(start) + duration <= blocked_from:
                break
            if blocked_until > start:
                start = day_at_or_after(blocked_until)

        key = location_id if by_locker else product_id
        day = start.date()
        if day == today:
            units_today[key] += 1
            lockers_today[key].add(location_id)
        elif key not in next_dates or day < next_dates[key]:
            next_dates[key] = day

    return {
        key: CatalogAvailability(
            unit_count=units_today[key],
            locker_count=len(lockers_today[key]),
            next_date=None if units_today[key] else next_dates.get(key),
        )
        for key in units_today.keys() | next_dates.keys()
    }


def serialize_product_list_item(
    product,
    plan: PricePlan | None,
    cover_url: str | None,
    available: bool,
    availability: CatalogAvailability,
    category_name: str | None = None,
) -> dict:
    price_from = (
        price_plan_to_minor_units(plan.base_amount, plan.currency) if plan else None
    )
    currency = plan.currency if plan else "RUB"
    return {
        "id": str(product.id),
        "categoryId": str(product.category_id),
        "categoryName": category_name,
        "name": product.name,
        "slug": product.slug,
        "coverUrl": cover_url,
        "shortDescription": product.short_description,
        "brand": product.brand,
        "priceFrom": price_from,
        "currency": currency,
        "available": available,
        "availableLockerCount": availability.locker_count,
        "availableUnitCount": availability.unit_count,
        "nextAvailableDate": availability.next_date.isoformat() if availability.next_date else None,
    }


async def product_calendar_availability(
    db: AsyncSession,
    product_id: UUID,
    *,
    locker_id: UUID | None = None,
    exclude_reservation_id: UUID | None = None,
) -> tuple[list[str], dict[str, int]]:
    """Занятые дни и максимальный срок, который помещается на одном экземпляре."""
    from backend.utils.reservation_handover import (
        UNKNOWN_RETURN, pickup_day_end, load_bookable_units, load_booking_conflicts,
    )

    units = await load_bookable_units(db, locker_id=locker_id, product_id=product_id)
    now = datetime.now(timezone.utc)
    today = now.astimezone(LOCAL_DAY_TZ).date()
    conflicts = await load_booking_conflicts(
        db,
        units,
        now=now,
        exclude_reservation_id=exclude_reservation_id,
    )
    busy_by_unit = []
    for ranges in conflicts.values():
        days = set()
        for start, end in ranges:
            if end <= start:
                continue
            start_day = start.astimezone(LOCAL_DAY_TZ).date()
            if end == UNKNOWN_RETURN:
                # У просроченной вещи нет дня возврата. Закрываем весь горизонт календаря.
                days.update(today + timedelta(days=offset) for offset in range(366))
            last_day = (end - timedelta(microseconds=1)).astimezone(LOCAL_DAY_TZ).date()
            # Дата на границе принадлежит следующей аренде, если предыдущая
            # заканчивается ровно в полночь.
            for offset in range(min((last_day - start_day).days + 1, 366)):
                days.add(start_day + timedelta(days=offset))
        busy_by_unit.append(days)
    busy = set.intersection(*busy_by_unit) if busy_by_unit else set()
    limits: dict[str, int] = {}
    # Для каждой даты выбираем экземпляр, на котором целиком помещается самый
    # длинный срок. Дату с пределом 0 иногда можно выбрать как день возврата.
    for offset in range(61):
        day = today + timedelta(days=offset)
        start = max(now, datetime.combine(day, time.min, tzinfo=LOCAL_DAY_TZ))
        latest = pickup_day_end(start)
        max_days = 0
        for ranges in conflicts.values():
            next_conflict = min((a for a, b in ranges if b > start), default=None)
            if next_conflict is None:
                # У этого экземпляра нет следующей брони: длительность не ограничена.
                break
            max_days = max(max_days, (next_conflict - latest).days)
        else:
            limits[day.isoformat()] = max_days
    return sorted(day.isoformat() for day in busy), limits


async def compute_busy_dates_for_product(
    db: AsyncSession, product_id: UUID, *, locker_id: UUID | None = None,
    exclude_reservation_id: UUID | None = None,
) -> list[str]:
    busy, _ = await product_calendar_availability(
        db, product_id, locker_id=locker_id, exclude_reservation_id=exclude_reservation_id
    )
    return busy
