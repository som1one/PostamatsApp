import unittest
from datetime import datetime, timezone, timedelta
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

from fastapi import HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from backend.core.database import Base
from backend.core.settings import settings
from backend.models.admin_account import AdminAccount
from backend.models.admin_account_city import admin_account_cities
from backend.models.admin_audit_event import AdminAuditEvent
from backend.models.admin_user import AdminUser
from backend.models.bonus_transaction import BonusTransaction
from backend.models.city import City
from backend.models.condition_report import ConditionReport
from backend.models.condition_report_photo import ConditionReportPhoto
from backend.models.enums import (
    AdminRole,
    ConditionReportType,
    InventoryStatus,
    LockerCellStatus,
    LockerStatus,
    MediaFileKind,
    RentalEventSource,
    RentalStatus,
    ReturnRequestStatus,
    VerificationStatus,
)
from backend.models.inventory_movement import InventoryMovement
from backend.models.inventory_unit import InventoryUnit
from backend.models.locker_cell import LockerCell
from backend.models.locker_location import LockerLocation
from backend.models.media_file import MediaFile
from backend.models.product import Product
from backend.models.product_category import ProductCategory
from backend.models.user import User
from backend.models.rental import Rental
from backend.models.rental_event import RentalEvent
from backend.models.reservation import Reservation
from backend.models.return_request import ReturnRequest
from backend.models.price_plan import PricePlan
from backend.routers.admin import inventory as inventory_router
from backend.utils import return_photos as return_photos_utils
from backend.schemas.admin_panel_schemas import (
    AdminConfirmInventoryReadyPayload,
    AdminPlaceProductInCellPayload,
    AdminTakeForServicePayload,
)


TEST_DB_URL = "sqlite+aiosqlite:///test_admin_inventory_placement.sqlite"
test_engine = create_async_engine(TEST_DB_URL, echo=False)
TestSessionLocal = async_sessionmaker(
    bind=test_engine,
    class_=AsyncSession,
    autoflush=False,
    expire_on_commit=False,
)

TEST_TABLES = [
    City.__table__,
    ProductCategory.__table__,
    Product.__table__,
    AdminAccount.__table__,
    admin_account_cities,
    AdminUser.__table__,
    AdminAuditEvent.__table__,
    LockerLocation.__table__,
    LockerCell.__table__,
    InventoryUnit.__table__,
    InventoryMovement.__table__,
    User.__table__,
    Reservation.__table__,
    PricePlan.__table__,
    Rental.__table__,
    RentalEvent.__table__,
    # Подтверждение готовности закрывает аренду и начисляет бонусы.
    BonusTransaction.__table__,
    # Сетка ячеек показывает последний возврат юнитов «На проверке» с фото.
    ReturnRequest.__table__,
    MediaFile.__table__,
    ConditionReport.__table__,
    ConditionReportPhoto.__table__,
]


def _make_request() -> Request:
    scope = {
        "type": "http",
        "method": "POST",
        "headers": [(b"user-agent", b"pytest")],
        "path": "/api/admin/inventory",
        "client": ("127.0.0.1", 0),
    }
    return Request(scope)


class AdminInventoryPlacementTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.original_stub = settings.ESI_DEV_STUB
        self.original_base_url = settings.ESI_BASE_URL
        settings.ESI_DEV_STUB = True
        settings.ESI_BASE_URL = None

        async with test_engine.begin() as conn:
            await conn.run_sync(
                lambda sync_conn: Base.metadata.create_all(sync_conn, tables=TEST_TABLES)
            )

        # Build a baseline admin + city + product + locker + cell.
        async with TestSessionLocal() as db:
            admin = AdminAccount(
                id=uuid4(),
                name="Test Admin",
                login="test-admin",
                role=AdminRole.SUPER_ADMIN,
                password_hash="x",
            )
            city = City(
                id=uuid4(),
                name="Minsk",
                slug="minsk",
                timezone="Europe/Minsk",
                is_active=True,
                sort_order=0,
            )
            category = ProductCategory(
                id=uuid4(),
                name="Consoles",
                slug="consoles",
                is_active=True,
                sort_order=0,
            )
            product = Product(
                id=uuid4(),
                category_id=category.id,
                name="PS5",
                slug="ps5",
                is_active=True,
            )
            locker = LockerLocation(
                id=uuid4(),
                city_id=city.id,
                name="Locker A",
                address="Center, 1",
                status=LockerStatus.ONLINE,
                external_provider="esi",
                external_locker_id="LOCKER-001",
            )
            cell = LockerCell(
                id=uuid4(),
                locker_id=locker.id,
                label="A1",
                external_cell_id="A1",
                status=LockerCellStatus.VACANT,
                supports_return=True,
            )
            db.add_all([admin, city, category, product, locker, cell])
            await db.commit()

            self.admin_id = admin.id
            self.city_id = city.id
            self.product_id = product.id
            self.locker_id = locker.id
            self.cell_id = cell.id

        async def fake_get_current_admin(request, db):
            account = await db.get(AdminAccount, self.admin_id)
            return account, None

        self.auth_patcher = patch(
            "backend.routers.admin.inventory.get_current_admin",
            new=fake_get_current_admin,
        )
        self.auth_patcher.start()

    async def asyncTearDown(self):
        self.auth_patcher.stop()
        settings.ESI_DEV_STUB = self.original_stub
        settings.ESI_BASE_URL = self.original_base_url
        async with test_engine.begin() as conn:
            await conn.run_sync(
                lambda sync_conn: Base.metadata.drop_all(
                    sync_conn, tables=list(reversed(TEST_TABLES))
                )
            )
        await test_engine.dispose()

    async def test_place_creates_unit_when_no_free_unit_exists(self):
        async with TestSessionLocal() as db:
            payload = AdminPlaceProductInCellPayload(productId=self.product_id)
            response = await inventory_router.place_product_in_cell(
                _make_request(), self.cell_id, payload, db
            )
            data = response["data"]
            self.assertTrue(data["createdNewUnit"])
            self.assertIsNotNone(data["cell"]["currentUnit"])
            self.assertEqual(data["cell"]["status"], LockerCellStatus.OCCUPIED.value)

        async with TestSessionLocal() as db:
            cell = await db.get(LockerCell, self.cell_id)
            self.assertEqual(cell.status, LockerCellStatus.OCCUPIED)
            unit = (
                await db.execute(
                    select(InventoryUnit).where(InventoryUnit.locker_cell_id == self.cell_id)
                )
            ).scalar_one()
            self.assertEqual(unit.product_id, self.product_id)
            self.assertEqual(unit.status, InventoryStatus.AVAILABLE)

            movements = (
                await db.scalars(
                    select(InventoryMovement).where(
                        InventoryMovement.inventory_unit_id == unit.id
                    )
                )
            ).all()
            self.assertEqual(len(movements), 1)
            self.assertEqual(movements[0].reason, "admin_place_in_cell")
            self.assertEqual(movements[0].to_cell_id, self.cell_id)
            self.assertEqual(movements[0].performed_by_admin_id, self.admin_id)

            audits = (
                await db.scalars(
                    select(AdminAuditEvent).where(AdminAuditEvent.action == "inventory.place")
                )
            ).all()
            self.assertEqual(len(audits), 1)

    async def test_place_reuses_existing_free_unit(self):
        async with TestSessionLocal() as db:
            existing = InventoryUnit(
                id=uuid4(),
                product_id=self.product_id,
                status=InventoryStatus.AVAILABLE,
                locker_cell_id=None,
                serial_number="SN-EXISTING",
            )
            db.add(existing)
            await db.commit()
            existing_id = existing.id

        async with TestSessionLocal() as db:
            payload = AdminPlaceProductInCellPayload(productId=self.product_id)
            response = await inventory_router.place_product_in_cell(
                _make_request(), self.cell_id, payload, db
            )
            self.assertFalse(response["data"]["createdNewUnit"])
            self.assertEqual(response["data"]["cell"]["currentUnit"]["id"], str(existing_id))

        async with TestSessionLocal() as db:
            units = (
                await db.scalars(
                    select(InventoryUnit).where(InventoryUnit.product_id == self.product_id)
                )
            ).all()
            self.assertEqual(len(units), 1)
            self.assertEqual(units[0].id, existing_id)
            self.assertEqual(units[0].locker_cell_id, self.cell_id)

    async def test_place_rejects_already_occupied_cell(self):
        async with TestSessionLocal() as db:
            cell = await db.get(LockerCell, self.cell_id)
            cell.status = LockerCellStatus.OCCUPIED
            await db.commit()

        async with TestSessionLocal() as db:
            payload = AdminPlaceProductInCellPayload(productId=self.product_id)
            with self.assertRaises(Exception) as ctx:
                await inventory_router.place_product_in_cell(
                    _make_request(), self.cell_id, payload, db
                )
            self.assertEqual(getattr(ctx.exception, "status_code", None), 409)

    async def test_place_keeps_pickup_cell_free_for_outstanding_rental(self):
        async with TestSessionLocal() as db:
            user = User(id=uuid4(), phone="+79999999001")
            unit = InventoryUnit(id=uuid4(), product_id=self.product_id, status=InventoryStatus.RENTED)
            now = datetime.now(timezone.utc)
            rental = Rental(
                user_id=user.id, inventory_unit_id=unit.id, pickup_locker_id=self.locker_id,
                pickup_cell_id=self.cell_id, status=RentalStatus.ACTIVE, starts_at=now,
                planned_end_at=now + timedelta(days=1),
            )
            db.add_all([user, unit, rental])
            await db.commit()
            payload = AdminPlaceProductInCellPayload(productId=self.product_id)
            with self.assertRaises(HTTPException) as ctx:
                await inventory_router.place_product_in_cell(_make_request(), self.cell_id, payload, db)
            self.assertEqual(ctx.exception.status_code, 409)
            self.assertIsNone(unit.locker_cell_id)
            cell = await db.get(LockerCell, self.cell_id)
            self.assertEqual(cell.status, LockerCellStatus.VACANT)

    async def test_take_for_service_marks_maintenance_and_frees_cell(self):
        async with TestSessionLocal() as db:
            payload = AdminPlaceProductInCellPayload(productId=self.product_id)
            await inventory_router.place_product_in_cell(
                _make_request(), self.cell_id, payload, db
            )
        async with TestSessionLocal() as db:
            unit_before = (
                await db.execute(
                    select(InventoryUnit).where(InventoryUnit.locker_cell_id == self.cell_id)
                )
            ).scalar_one()
            unit_id = unit_before.id

        async with TestSessionLocal() as db:
            response = await inventory_router.take_cell_for_service(
                _make_request(),
                self.cell_id,
                AdminTakeForServicePayload(reason="починить корпус"),
                db,
            )
            self.assertEqual(response["data"]["cell"]["status"], LockerCellStatus.VACANT.value)
            self.assertIsNone(response["data"]["cell"]["currentUnit"])

        async with TestSessionLocal() as db:
            cell = await db.get(LockerCell, self.cell_id)
            self.assertEqual(cell.status, LockerCellStatus.VACANT)

            unit = await db.get(InventoryUnit, unit_id)
            self.assertEqual(unit.status, InventoryStatus.MAINTENANCE)
            self.assertIsNone(unit.locker_cell_id)

            movements = (
                await db.scalars(
                    select(InventoryMovement).where(
                        InventoryMovement.inventory_unit_id == unit_id,
                        InventoryMovement.reason == "admin_take_for_service",
                    )
                )
            ).all()
            self.assertEqual(len(movements), 1)
            self.assertEqual(movements[0].to_status, InventoryStatus.MAINTENANCE)
            self.assertEqual(movements[0].comment, "починить корпус")

            audits = (
                await db.scalars(
                    select(AdminAuditEvent).where(
                        AdminAuditEvent.action == "inventory.take_for_service"
                    )
                )
            ).all()
            self.assertEqual(len(audits), 1)

    async def test_take_for_service_with_target_status_damaged(self):
        async with TestSessionLocal() as db:
            await inventory_router.place_product_in_cell(
                _make_request(),
                self.cell_id,
                AdminPlaceProductInCellPayload(productId=self.product_id),
                db,
            )

        async with TestSessionLocal() as db:
            await inventory_router.take_cell_for_service(
                _make_request(),
                self.cell_id,
                AdminTakeForServicePayload(targetStatus="damaged"),
                db,
            )

        async with TestSessionLocal() as db:
            unit = (
                await db.execute(
                    select(InventoryUnit).where(InventoryUnit.product_id == self.product_id)
                )
            ).scalar_one()
            self.assertEqual(unit.status, InventoryStatus.DAMAGED)

    async def test_confirm_ready_marks_unit_available(self):
        async with TestSessionLocal() as db:
            await inventory_router.place_product_in_cell(
                _make_request(),
                self.cell_id,
                AdminPlaceProductInCellPayload(productId=self.product_id),
                db,
            )

        async with TestSessionLocal() as db:
            unit = (
                await db.execute(
                    select(InventoryUnit).where(InventoryUnit.locker_cell_id == self.cell_id)
                )
            ).scalar_one()
            unit.status = InventoryStatus.AWAITING_CONFIRMATION
            await db.commit()
            unit_id = unit.id

        async with TestSessionLocal() as db:
            response = await inventory_router.confirm_inventory_ready(
                _make_request(),
                AdminConfirmInventoryReadyPayload(cellId=self.cell_id, comment="проверено"),
                db,
            )
            self.assertEqual(response["data"]["cell"]["currentUnit"]["status"], InventoryStatus.AVAILABLE.value)

        async with TestSessionLocal() as db:
            unit = await db.get(InventoryUnit, unit_id)
            self.assertEqual(unit.status, InventoryStatus.AVAILABLE)
            self.assertIsNotNone(unit.last_check_at)

            movements = (
                await db.scalars(
                    select(InventoryMovement).where(
                        InventoryMovement.inventory_unit_id == unit_id,
                        InventoryMovement.reason == "admin_confirm_ready",
                    )
                )
            ).all()
            self.assertEqual(len(movements), 1)
            self.assertEqual(movements[0].comment, "проверено")
            self.assertEqual(movements[0].performed_by_admin_id, self.admin_id)

            audits = (
                await db.scalars(
                    select(AdminAuditEvent).where(
                        AdminAuditEvent.action == "inventory.confirm_ready"
                    )
                )
            ).all()
            self.assertEqual(len(audits), 1)

    async def test_confirm_ready_never_touches_the_locker(self):
        """«Всё в порядке» из карточки аренды: только статус юнита, без ESI.

        Ячейку не открываем и её статус не меняем — вещь остаётся внутри.
        """
        async with TestSessionLocal() as db:
            await inventory_router.place_product_in_cell(
                _make_request(),
                self.cell_id,
                AdminPlaceProductInCellPayload(productId=self.product_id),
                db,
            )
        async with TestSessionLocal() as db:
            unit = (
                await db.execute(
                    select(InventoryUnit).where(InventoryUnit.locker_cell_id == self.cell_id)
                )
            ).scalar_one()
            unit.status = InventoryStatus.AWAITING_CONFIRMATION
            cell = await db.get(LockerCell, self.cell_id)
            cell_status_before = cell.status
            await db.commit()
            unit_id = unit.id

        open_cell = AsyncMock(side_effect=AssertionError("confirm-ready не должен открывать ячейку"))
        sync_cell = AsyncMock(side_effect=AssertionError("confirm-ready не должен ходить в ESI"))
        with patch.object(inventory_router, "admin_trigger_open_cell", new=open_cell), patch.object(
            inventory_router, "sync_cell_state", new=sync_cell
        ):
            async with TestSessionLocal() as db:
                await inventory_router.confirm_inventory_ready(
                    _make_request(),
                    AdminConfirmInventoryReadyPayload(
                        inventoryUnitId=unit_id, comment="Проверено по фото возврата"
                    ),
                    db,
                )

        open_cell.assert_not_awaited()
        sync_cell.assert_not_awaited()
        async with TestSessionLocal() as db:
            cell = await db.get(LockerCell, self.cell_id)
            unit = await db.get(InventoryUnit, unit_id)
        self.assertEqual(cell.status, cell_status_before)
        self.assertEqual(unit.locker_cell_id, self.cell_id)
        self.assertEqual(unit.status, InventoryStatus.AVAILABLE)

    async def test_confirm_ready_rejects_wrong_status(self):
        async with TestSessionLocal() as db:
            await inventory_router.place_product_in_cell(
                _make_request(),
                self.cell_id,
                AdminPlaceProductInCellPayload(productId=self.product_id),
                db,
            )

        async with TestSessionLocal() as db:
            with self.assertRaises(Exception) as ctx:
                await inventory_router.confirm_inventory_ready(
                    _make_request(),
                    AdminConfirmInventoryReadyPayload(cellId=self.cell_id),
                    db,
                )
            self.assertEqual(getattr(ctx.exception, "status_code", None), 409)

    async def test_take_for_service_on_empty_cell_returns_404(self):
        async with TestSessionLocal() as db:
            with self.assertRaises(Exception) as ctx:
                await inventory_router.take_cell_for_service(
                    _make_request(),
                    self.cell_id,
                    AdminTakeForServicePayload(),
                    db,
                )
            self.assertEqual(getattr(ctx.exception, "status_code", None), 404)

    async def test_test_open_rejects_cell_without_external_id(self):
        async with TestSessionLocal() as db:
            cell = await db.get(LockerCell, self.cell_id)
            cell.external_cell_id = None
            await db.commit()

        async with TestSessionLocal() as db:
            with self.assertRaises(Exception) as ctx:
                await inventory_router.test_open_cell(_make_request(), self.cell_id, db)
            self.assertEqual(getattr(ctx.exception, "status_code", None), 400)

    async def test_test_open_reports_machine_offline(self):
        from backend.utils.esi_client import EsiOpenError

        async def fake_snapshot(serial: str):
            return {"online": False, "cells": {"A1": {"state": "vacant", "open": False}}}

        async def fake_open(db, *, locker_id, cell_id):
            raise EsiOpenError("ESI_MACHINE_OFFLINE")

        with patch(
            "backend.routers.admin.inventory.fetch_machine_snapshot",
            side_effect=fake_snapshot,
        ), patch(
            "backend.routers.admin.inventory.admin_trigger_open_cell",
            side_effect=fake_open,
        ):
            async with TestSessionLocal() as db:
                response = await inventory_router.test_open_cell(
                    _make_request(), self.cell_id, db
                )
        data = response["data"]
        self.assertFalse(data["ok"])
        self.assertEqual(data["result"], "machine_offline")

        async with TestSessionLocal() as db:
            audits = (
                await db.scalars(
                    select(AdminAuditEvent).where(
                        AdminAuditEvent.action == "inventory.test_open"
                    )
                )
            ).all()
            self.assertEqual(len(audits), 1)
            self.assertEqual(audits[0].payload_json.get("result"), "machine_offline")

    async def test_test_open_reports_opened_when_cell_becomes_open(self):
        snapshots = [
            {"online": True, "cells": {"A1": {"state": "vacant", "open": False}}},
            {"online": True, "cells": {"A1": {"state": "vacant", "open": False}}},
            {"online": True, "cells": {"A1": {"state": "vacant", "open": True}}},
        ]
        call_count = {"value": 0}

        async def fake_snapshot(serial: str):
            idx = min(call_count["value"], len(snapshots) - 1)
            call_count["value"] += 1
            return snapshots[idx]

        async def fast_sleep(_seconds):
            return None

        async def fake_open(db, *, locker_id, cell_id):
            return None

        with patch(
            "backend.routers.admin.inventory.fetch_machine_snapshot",
            side_effect=fake_snapshot,
        ), patch(
            "backend.routers.admin.inventory.admin_trigger_open_cell",
            side_effect=fake_open,
        ), patch(
            "backend.routers.admin.inventory.asyncio.sleep",
            side_effect=fast_sleep,
        ):
            async with TestSessionLocal() as db:
                response = await inventory_router.test_open_cell(
                    _make_request(), self.cell_id, db
                )
        data = response["data"]
        self.assertTrue(data["ok"])
        self.assertEqual(data["result"], "opened")
        self.assertTrue(data["openAfter"])
        self.assertGreaterEqual(data["pollAttempts"], 1)

    async def test_test_open_reports_not_opened_when_cell_stays_closed(self):
        async def fake_snapshot(serial: str):
            return {"online": True, "cells": {"A1": {"state": "vacant", "open": False}}}

        async def fast_sleep(_seconds):
            return None

        async def fake_open(db, *, locker_id, cell_id):
            return None

        with patch(
            "backend.routers.admin.inventory.fetch_machine_snapshot",
            side_effect=fake_snapshot,
        ), patch(
            "backend.routers.admin.inventory.admin_trigger_open_cell",
            side_effect=fake_open,
        ), patch(
            "backend.routers.admin.inventory.asyncio.sleep",
            side_effect=fast_sleep,
        ):
            async with TestSessionLocal() as db:
                response = await inventory_router.test_open_cell(
                    _make_request(), self.cell_id, db
                )
        data = response["data"]
        self.assertFalse(data["ok"])
        self.assertEqual(data["result"], "not_opened")
        self.assertFalse(data["openAfter"])

    async def test_test_open_reports_open_failed(self):
        from backend.utils.esi_client import EsiOpenError

        async def fake_snapshot(serial: str):
            return {"online": True, "cells": {"A1": {"state": "vacant", "open": False}}}

        async def fake_open(db, *, locker_id, cell_id):
            raise EsiOpenError("ESI_OPEN_FAILED")

        with patch(
            "backend.routers.admin.inventory.fetch_machine_snapshot",
            side_effect=fake_snapshot,
        ), patch(
            "backend.routers.admin.inventory.admin_trigger_open_cell",
            side_effect=fake_open,
        ):
            async with TestSessionLocal() as db:
                response = await inventory_router.test_open_cell(
                    _make_request(), self.cell_id, db
                )
        data = response["data"]
        self.assertFalse(data["ok"])
        self.assertEqual(data["result"], "open_failed")

        async with TestSessionLocal() as db:
            audit = (
                await db.scalars(
                    select(AdminAuditEvent).where(
                        AdminAuditEvent.action == "inventory.test_open"
                    )
                )
            ).all()[-1]
            self.assertEqual(audit.payload_json.get("result"), "open_failed")
            self.assertEqual(audit.payload_json.get("esiError"), "ESI_OPEN_FAILED")

    async def test_confirm_ready_completes_active_rental(self):
        async with TestSessionLocal() as db:
            unit = InventoryUnit(
                id=uuid4(),
                product_id=self.product_id,
                status=InventoryStatus.AWAITING_CONFIRMATION,
                locker_cell_id=self.cell_id,
                serial_number="SN-RETURN-TEST",
            )
            cell = await db.get(LockerCell, self.cell_id)
            cell.status = LockerCellStatus.OCCUPIED

            user = User(
                id=uuid4(),
                phone="+79990000002",
                verification_status=VerificationStatus.APPROVED,
            )
            
            rental = Rental(
                id=uuid4(),
                user_id=user.id,
                inventory_unit_id=unit.id,
                pickup_locker_id=self.locker_id,
                pickup_cell_id=self.cell_id,
                status=RentalStatus.RETURN_IN_PROGRESS,
                starts_at=datetime.now(timezone.utc) - timedelta(days=1),
                planned_end_at=datetime.now(timezone.utc) + timedelta(hours=10),
            )
            db.add_all([unit, user, rental])
            await db.commit()
            rental_id = rental.id
            unit_id = unit.id

        async with TestSessionLocal() as db:
            response = await inventory_router.confirm_inventory_ready(
                _make_request(),
                AdminConfirmInventoryReadyPayload(cellId=self.cell_id, comment="ready"),
                db,
            )
            self.assertEqual(response["data"]["cell"]["currentUnit"]["status"], InventoryStatus.AVAILABLE.value)

        async with TestSessionLocal() as db:
            unit_db = await db.get(InventoryUnit, unit_id)
            self.assertEqual(unit_db.status, InventoryStatus.AVAILABLE)

            rental_db = await db.get(Rental, rental_id)
            self.assertEqual(rental_db.status, RentalStatus.COMPLETED)
            self.assertIsNotNone(rental_db.completed_at)
            self.assertIsNotNone(rental_db.actual_end_at)

            events = (
                await db.scalars(
                    select(RentalEvent).where(RentalEvent.rental_id == rental_id)
                )
            ).all()
            self.assertEqual(len(events), 1)
            self.assertEqual(events[0].event_type, "rental_completed_by_admin_confirm_ready")

    # --- Последний возврат в сетке ячеек ----------------------------------

    def _add_returned_rental(
        self,
        db,
        *,
        unit: InventoryUnit,
        cell: LockerCell,
        user: User,
        completed_at: datetime,
        photo_sort_orders: list[int] | None = None,
        note: str | None = None,
    ) -> tuple[Rental, list[MediaFile]]:
        """Аренда, которую клиент вернул через постамат (и, может быть, сфотографировал).

        Возвращает аренду и фото в том порядке, в котором их снял клиент.
        """
        rental = Rental(
            id=uuid4(),
            user_id=user.id,
            inventory_unit_id=unit.id,
            pickup_locker_id=self.locker_id,
            return_locker_id=self.locker_id,
            status=RentalStatus.COMPLETED,
            starts_at=completed_at - timedelta(days=1),
            planned_end_at=completed_at,
            completed_at=completed_at,
        )
        request = ReturnRequest(
            id=uuid4(),
            rental_id=rental.id,
            locker_id=self.locker_id,
            cell_id=cell.id,
            pin="1234",
            status=ReturnRequestStatus.COMPLETED,
            requested_at=completed_at - timedelta(minutes=3),
            deadline_at=completed_at + timedelta(minutes=27),
            completed_at=completed_at,
        )
        db.add_all([rental, request])
        if photo_sort_orders is None:
            return rental, []

        report = ConditionReport(
            id=uuid4(),
            inventory_unit_id=unit.id,
            rental_id=rental.id,
            report_type=ConditionReportType.AFTER_RETURN,
            note=note,
            created_by_user_id=user.id,
        )
        files = [
            MediaFile(
                id=uuid4(),
                storage_provider="filesystem",
                bucket="filesystem-private",
                file_key=f"condition/2026/09/14/{uuid4().hex}-cell.jpg",
                mime_type="image/jpeg",
                file_size=90_000,
                kind=MediaFileKind.CONDITION_PHOTO_AFTER,
                uploaded_by_user_id=user.id,
                created_at=completed_at,
            )
            for _ in photo_sort_orders
        ]
        db.add_all([report, *files])
        db.add_all(
            [
                ConditionReportPhoto(
                    id=uuid4(),
                    condition_report_id=report.id,
                    file_id=media.id,
                    sort_order=sort_order,
                )
                for media, sort_order in zip(files, photo_sort_orders)
            ]
        )
        ordered = [media for _, media in sorted(zip(photo_sort_orders, files), key=lambda p: p[0])]
        return rental, ordered

    async def test_cells_carry_last_return_for_awaiting_units(self):
        now = datetime.now(timezone.utc)
        async with TestSessionLocal() as db:
            cells = {
                label: LockerCell(
                    id=uuid4(),
                    locker_id=self.locker_id,
                    label=label,
                    external_cell_id=label,
                    status=LockerCellStatus.OCCUPIED,
                    supports_return=True,
                )
                for label in ("B1", "B2", "B3")
            }
            units = {
                "B1": InventoryUnit(
                    id=uuid4(),
                    product_id=self.product_id,
                    locker_cell_id=cells["B1"].id,
                    status=InventoryStatus.AWAITING_CONFIRMATION,
                ),
                "B2": InventoryUnit(
                    id=uuid4(),
                    product_id=self.product_id,
                    locker_cell_id=cells["B2"].id,
                    status=InventoryStatus.AWAITING_CONFIRMATION,
                ),
                # Уже проверенный юнит: его старый возврат с фото в сетке не нужен.
                "B3": InventoryUnit(
                    id=uuid4(),
                    product_id=self.product_id,
                    locker_cell_id=cells["B3"].id,
                    status=InventoryStatus.AVAILABLE,
                ),
            }
            anna = User(
                id=uuid4(),
                phone="+79990000101",
                first_name="Анна",
                last_name="Петрова",
                verification_status=VerificationStatus.APPROVED,
            )
            nameless = User(
                id=uuid4(),
                phone="+79990000102",
                verification_status=VerificationStatus.APPROVED,
            )
            db.add_all([*cells.values(), *units.values(), anna, nameless])
            await db.flush()

            # У B1 два возврата: позавчерашний и свежий — показываем свежий.
            self._add_returned_rental(
                db,
                unit=units["B1"],
                cell=cells["B1"],
                user=nameless,
                completed_at=now - timedelta(days=2),
                photo_sort_orders=[0],
                note="старый возврат",
            )
            fresh_rental, fresh_photos = self._add_returned_rental(
                db,
                unit=units["B1"],
                cell=cells["B1"],
                user=anna,
                completed_at=now - timedelta(minutes=20),
                photo_sort_orders=[1, 0],
                note="Кейс в пыли",
            )
            fresh_completed_at = fresh_rental.completed_at
            no_photo_rental, _ = self._add_returned_rental(
                db,
                unit=units["B2"],
                cell=cells["B2"],
                user=nameless,
                completed_at=now - timedelta(minutes=5),
            )
            self._add_returned_rental(
                db,
                unit=units["B3"],
                cell=cells["B3"],
                user=anna,
                completed_at=now - timedelta(days=1),
                photo_sort_orders=[0],
            )
            await db.commit()

        original = return_photos_utils.load_return_report_views
        calls: list[list] = []

        async def spy(db, rental_ids):
            calls.append(list(rental_ids))
            return await original(db, rental_ids)

        with patch.object(inventory_router, "load_return_report_views", new=spy), patch.object(
            settings, "STORAGE_PROVIDER", "filesystem"
        ), patch.object(settings, "MEDIA_PUBLIC_BASE_URL", ""):
            async with TestSessionLocal() as db:
                response = await inventory_router.list_inventory_locker_cells(
                    _make_request(), self.locker_id, db
                )

        # Отчёты грузятся одним батчем на всю сетку, а не по запросу на ячейку.
        self.assertEqual(len(calls), 1)
        self.assertEqual(set(calls[0]), {fresh_rental.id, no_photo_rental.id})

        by_label = {cell["label"]: cell for cell in response["data"]["cells"]}
        self.assertIsNone(by_label["A1"]["currentUnit"])

        with_photos = by_label["B1"]["currentUnit"]["lastReturn"]
        self.assertEqual(with_photos["rentalId"], str(fresh_rental.id))
        self.assertEqual(with_photos["userName"], "Анна Петрова")
        self.assertEqual(with_photos["note"], "Кейс в пыли")
        self.assertEqual(with_photos["photoCount"], 2)
        self.assertEqual(
            with_photos["photos"],
            [
                {"id": str(media.id), "url": f"/assets/runtime-uploads/{media.file_key}"}
                for media in fresh_photos
            ],
        )
        self.assertEqual(datetime.fromisoformat(with_photos["returnedAt"]), fresh_completed_at)
        # Фото уже есть — ждать досылки нечего.
        self.assertIsNone(with_photos["attachPhotosUntil"])

        without_photos = by_label["B2"]["currentUnit"]["lastReturn"]
        self.assertEqual(
            without_photos,
            {
                "rentalId": str(no_photo_rental.id),
                "returnedAt": without_photos["returnedAt"],
                "userName": None,
                "note": None,
                "photoCount": 0,
                "photos": [],
                "attachPhotosUntil": without_photos["attachPhotosUntil"],
            },
        )
        self.assertIsNotNone(without_photos["returnedAt"])
        # Вернули 5 минут назад без фото: клиент ещё может дослать до конца окна.
        self.assertEqual(
            datetime.fromisoformat(without_photos["attachPhotosUntil"]),
            datetime.fromisoformat(without_photos["returnedAt"])
            + timedelta(minutes=settings.RETURN_PHOTO_LATE_WINDOW_MINUTES),
        )

        self.assertIsNone(by_label["B3"]["currentUnit"]["lastReturn"])

    async def test_cells_without_awaiting_units_skip_return_lookup(self):
        async with TestSessionLocal() as db:
            await inventory_router.place_product_in_cell(
                _make_request(),
                self.cell_id,
                AdminPlaceProductInCellPayload(productId=self.product_id),
                db,
            )
        async with TestSessionLocal() as db:
            # Юнит «На проверке», но через постамат его не возвращали
            # (статус выставили руками) — показывать нечего.
            unit = (
                await db.execute(
                    select(InventoryUnit).where(InventoryUnit.locker_cell_id == self.cell_id)
                )
            ).scalar_one()
            unit.status = InventoryStatus.AWAITING_CONFIRMATION
            await db.commit()

        original = return_photos_utils.load_return_report_views
        calls: list[list] = []

        async def spy(db, rental_ids):
            calls.append(list(rental_ids))
            return await original(db, rental_ids)

        with patch.object(inventory_router, "load_return_report_views", new=spy):
            async with TestSessionLocal() as db:
                response = await inventory_router.list_inventory_locker_cells(
                    _make_request(), self.locker_id, db
                )

        self.assertEqual(calls, [])
        current = response["data"]["cells"][0]["currentUnit"]
        self.assertEqual(current["status"], InventoryStatus.AWAITING_CONFIRMATION.value)
        self.assertIsNone(current["lastReturn"])



if __name__ == "__main__":
    unittest.main()
