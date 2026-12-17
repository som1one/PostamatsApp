from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.models.enums import InventoryStatus, LockerCellStatus
from backend.models.inventory_unit import InventoryUnit
from backend.models.locker_cell import LockerCell
from backend.models.locker_location import LockerLocation
from backend.models.price_plan import PricePlan
from backend.models.product import Product

LOCKER_CELL_STATUSES_BLOCKING_AVAILABILITY = frozenset()


async def available_cell_units(
    db: AsyncSession, locker_ids: list[UUID], product_id: UUID | None = None,
) -> dict[UUID, tuple[UUID, UUID]]:
    """Доступные сегодня экземпляры по ID, с постаматом и товаром."""
    from backend.utils.products_utils import minimum_rental_days
    from backend.utils.reservation_handover import (
        HANDOVER_READY_UNIT_STATUSES, load_booking_conflicts, pickup_day_end,
    )

    if not locker_ids:
        return {}
    stmt = (
        select(InventoryUnit, LockerCell.locker_id)
        .join(LockerCell, InventoryUnit.locker_cell_id == LockerCell.id)
        .where(
            LockerCell.locker_id.in_(locker_ids),
            InventoryUnit.status.in_(HANDOVER_READY_UNIT_STATUSES),
            LockerCell.status.not_in((LockerCellStatus.DISABLED, LockerCellStatus.FAULT)),
            LockerCell.status.not_in(LOCKER_CELL_STATUSES_BLOCKING_AVAILABILITY),
        )
    )
    if product_id is not None:
        stmt = stmt.where(InventoryUnit.product_id == product_id)
    rows = (await db.execute(stmt)).all()
    if not rows:
        return {}
    now = datetime.now(timezone.utc)
    minimum = await minimum_rental_days(db, list({unit.product_id for unit, _ in rows}))
    conflicts = await load_booking_conflicts(db, [unit for unit, _ in rows], now=now)
    available = {}
    for unit, locker_id in rows:
        end = pickup_day_end(now) + timedelta(days=minimum.get(unit.product_id, 1))
        if all(end <= start or until <= now for start, until in conflicts[unit.id]):
            available[unit.id] = (locker_id, unit.product_id)
    return available


async def load_locker_availability_counts(
    db: AsyncSession, locker_ids: list[UUID]
) -> dict[UUID, tuple[int, int]]:
    counts = defaultdict(Counter)
    for locker_id, product_id in (await available_cell_units(db, locker_ids)).values():
        counts[locker_id][product_id] += 1
    return {key: (len(products), sum(products.values())) for key, products in counts.items()}


def serialize_locker_location(
    loc: LockerLocation,
    available_product_count: int,
    available_unit_count: int,
) -> dict:
    lat = float(loc.lat) if loc.lat is not None else None
    lon = float(loc.lon) if loc.lon is not None else None
    return {
        "id": str(loc.id),
        "cityId": str(loc.city_id),
        "name": loc.name,
        "address": loc.address,
        "lat": lat,
        "lon": lon,
        "status": loc.status.value,
        "workingHours": loc.working_hours_json,
        "availableProductCount": available_product_count,
        "availableUnitCount": available_unit_count,
    }


async def aggregate_available_inventory_by_product(
    db: AsyncSession,
    locker_id: UUID,
    product_id_filter: UUID | None,
    include_placed: bool = False,
) -> dict[UUID, int]:
    if not include_placed:
        units = await available_cell_units(db, [locker_id], product_id_filter)
        return dict(Counter(product_id for _, product_id in units.values()))

    stmt = (
        select(InventoryUnit.product_id)
        .join(LockerCell, InventoryUnit.locker_cell_id == LockerCell.id)
        .where(
            LockerCell.locker_id == locker_id,
            LockerCell.status.not_in(LOCKER_CELL_STATUSES_BLOCKING_AVAILABILITY),
            InventoryUnit.status.in_((
                InventoryStatus.AVAILABLE, InventoryStatus.RESERVED,
                InventoryStatus.RENTED, InventoryStatus.RETURN_PENDING,
            )),
        )
    )
    if product_id_filter is not None:
        stmt = stmt.where(InventoryUnit.product_id == product_id_filter)
    return dict(Counter(await db.scalars(stmt)))


async def fetch_min_price_plans_by_product(
    db: AsyncSession, product_ids: list[UUID]
) -> dict[UUID, PricePlan]:
    if not product_ids:
        return {}
    stmt = (
        select(PricePlan)
        .where(
            PricePlan.product_id.in_(product_ids),
            PricePlan.is_active.is_(True),
        )
        .order_by(PricePlan.product_id, PricePlan.base_amount.asc())
    )
    rows = (await db.scalars(stmt)).all()
    out: dict[UUID, PricePlan] = {}
    for plan in rows:
        if plan.product_id not in out:
            out[plan.product_id] = plan
    return out


async def load_products_by_ids(
    db: AsyncSession, product_ids: list[UUID]
) -> dict[UUID, Product]:
    if not product_ids:
        return {}
    rows = (await db.scalars(select(Product).where(Product.id.in_(product_ids)))).all()
    return {p.id: p for p in rows}


def price_plan_to_minor_units(amount: Decimal, _currency: str) -> int:
    return int(amount * 100)


def build_availability_items(
    product_counts: dict[UUID, int],
    products: dict[UUID, Product],
    plans: dict[UUID, PricePlan],
) -> list[dict]:
    items: list[dict] = []
    for product_id, available_units in sorted(product_counts.items(), key=lambda x: str(x[0])):
        if available_units <= 0:
            continue
        product = products.get(product_id)
        name = product.name if product else ""
        plan = plans.get(product_id)
        if plan:
            items.append(
                {
                    "productId": str(product_id),
                    "productName": name,
                    "availableUnits": available_units,
                    "minDurationType": plan.duration_type,
                    "minDurationValue": plan.duration_value,
                    "priceFrom": price_plan_to_minor_units(plan.base_amount, plan.currency),
                    "currency": plan.currency,
                }
            )
        else:
            items.append(
                {
                    "productId": str(product_id),
                    "productName": name,
                    "availableUnits": available_units,
                    "minDurationType": None,
                    "minDurationValue": None,
                    "priceFrom": None,
                    "currency": "RUB",
                }
            )
    return items


def build_locker_product_summaries(
    product_counts: dict[UUID, int],
    products: dict[UUID, Product],
    plans: dict[UUID, PricePlan],
) -> list[dict]:
    out: list[dict] = []
    for product_id, n in product_counts.items():
        if n <= 0:
            continue
        product = products.get(product_id)
        plan = plans.get(product_id)
        price_from = (
            price_plan_to_minor_units(plan.base_amount, plan.currency) if plan else None
        )
        out.append(
            {
                "productId": str(product_id),
                "name": product.name if product else "",
                "available": True,
                "priceFrom": price_from,
            }
        )
    return out
