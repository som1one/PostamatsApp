"""PIN возврата: код должен существовать в железе к моменту показа.

Возврат жил по правилу «не блокируем клиента»: если ESI не принял
`set-cell`, ошибку глотали, заявку создавали и всё равно показывали
четыре цифры. Человек приходил к постамату, набирал код — постамат его
не знал, а вещь оставалась на руках.

Здесь проверяется:
  * `return-request` пишет PIN в ячейку перед тем, как отдать его клиенту;
  * если постамат код не принял, заявки нет и аренда остаётся ACTIVE;
  * `esi_reconcile` возвращает забытый PIN возврата сам;
  * ни один из путей НЕ открывает ячейку — уходит только `/set-cell`.
"""

from __future__ import annotations

import os
import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

TEST_DB_PATH = os.path.abspath(f"./backend/tests/test_return_pin_{uuid4().hex}.sqlite")
TEST_DB_URL = f"sqlite+aiosqlite:///{TEST_DB_PATH}"
os.environ["DB_URL"] = TEST_DB_URL
os.environ["ASYNC_DB_URL"] = TEST_DB_URL
os.environ["YOOKASSA_DEV_STUB"] = "true"
# ESI-стаб выключен намеренно: нам нужен реальный путь построения запроса,
# сам HTTP при этом замокан на уровне `_esi_post`.
os.environ["ESI_DEV_STUB"] = "false"
os.environ["ESI_BASE_URL"] = "https://esi.test"
os.environ["UPLOAD_DEV_STUB"] = "true"

from backend.main import app  # noqa: E402
from backend.core import database as core_db  # noqa: E402
from backend.core.database import Base, get_db  # noqa: E402
from backend.core.settings import settings  # noqa: E402
from backend.models.auth_session import AuthSession  # noqa: E402
from backend.models.city import City  # noqa: E402
from backend.models.enums import (  # noqa: E402
    AuthPlatform,
    InventoryStatus,
    LockerCellStatus,
    LockerStatus,
    RentalStatus,
    ReturnRequestStatus,
    VerificationStatus,
)
from backend.models.inventory_unit import InventoryUnit  # noqa: E402
from backend.models.locker_cell import LockerCell  # noqa: E402
from backend.models.locker_location import LockerLocation  # noqa: E402
from backend.models.price_plan import PricePlan  # noqa: E402
from backend.models.product import Product  # noqa: E402
from backend.models.product_category import ProductCategory  # noqa: E402
from backend.models.rental import Rental  # noqa: E402
from backend.models.rental_event import RentalEvent  # noqa: E402
from backend.models.return_request import ReturnRequest  # noqa: E402
from backend.models.user import User  # noqa: E402
from backend.utils.auth_utils import create_access_token  # noqa: E402
from backend.utils.esi_reconcile import reconcile_esi_and_returns  # noqa: E402
from backend.utils.return_requests import fail_return_request  # noqa: E402

test_engine = create_async_engine(TEST_DB_URL, echo=False)
TestSessionLocal = async_sessionmaker(
    bind=test_engine,
    class_=AsyncSession,
    autoflush=False,
    expire_on_commit=False,
)


async def override_get_db():
    async with TestSessionLocal() as db:
        yield db


app.dependency_overrides[get_db] = override_get_db

SERIAL = "ESI-TEST-RET"
EXTERNAL_CELL_ID = "7"
RETURN_PIN = "4417"


def _opened_cell_paths(esi_post: AsyncMock) -> list[str]:
    """Пути, которыми ESI просили ОТКРЫТЬ ячейку. Должен быть пустым."""
    return [
        call.args[0]
        for call in esi_post.await_args_list
        if call.args and str(call.args[0]).startswith("/open-cell")
    ]


def _set_cell_calls(esi_post: AsyncMock) -> list[tuple[str, dict]]:
    return [
        (call.args[0], call.kwargs.get("payload") or {})
        for call in esi_post.await_args_list
        if call.args and str(call.args[0]).startswith("/set-cell")
    ]


class ReturnPinTestBase(unittest.IsolatedAsyncioTestCase):
    """Аренда на руках, в постамате есть свободная ячейка под возврат."""

    async def asyncSetUp(self):
        settings.YOOKASSA_DEV_STUB = True
        settings.ESI_DEV_STUB = False
        settings.ESI_BASE_URL = "https://esi.test"
        settings.UPLOAD_DEV_STUB = True

        self._session_local_patch = patch.object(core_db, "SessionLocal", TestSessionLocal)
        self._session_local_patch.start()

        async with test_engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
            await conn.run_sync(Base.metadata.create_all)

        self.city_id = uuid4()
        self.category_id = uuid4()
        self.product_id = uuid4()
        self.plan_id = uuid4()
        self.user_id = uuid4()
        self.locker_id = uuid4()
        self.cell_id = uuid4()
        self.unit_id = uuid4()
        self.rental_id = uuid4()
        self.session_id = uuid4()

        now = datetime.now(timezone.utc)
        async with TestSessionLocal() as db:
            db.add_all(
                [
                    City(
                        id=self.city_id,
                        name="Test City",
                        slug="test-city",
                        timezone="Europe/Moscow",
                        is_active=True,
                        sort_order=0,
                    ),
                    ProductCategory(
                        id=self.category_id,
                        name="Cat",
                        slug="cat",
                        is_active=True,
                        sort_order=0,
                    ),
                    Product(
                        id=self.product_id,
                        category_id=self.category_id,
                        name="Моющий пылесос",
                        slug="washing-vacuum",
                        is_active=True,
                    ),
                    PricePlan(
                        id=self.plan_id,
                        product_id=self.product_id,
                        name="1 day",
                        duration_type="day",
                        duration_value=1,
                        base_amount=Decimal("750.00"),
                        currency="RUB",
                        is_active=True,
                    ),
                    User(
                        id=self.user_id,
                        phone="+79995556677",
                        verification_status=VerificationStatus.APPROVED,
                    ),
                    AuthSession(
                        id=self.session_id,
                        user_id=self.user_id,
                        refresh_token_hash=f"hash-{uuid4().hex}",
                        platform=AuthPlatform.WEB,
                        expires_at=now + timedelta(days=30),
                    ),
                    LockerLocation(
                        id=self.locker_id,
                        city_id=self.city_id,
                        name="ТРЦ Тестовый",
                        address="ул. Тестовая, 1",
                        status=LockerStatus.ONLINE,
                        external_provider="esi",
                        external_locker_id=SERIAL,
                    ),
                    LockerCell(
                        id=self.cell_id,
                        locker_id=self.locker_id,
                        label="B7",
                        external_cell_id=EXTERNAL_CELL_ID,
                        status=LockerCellStatus.VACANT,
                        supports_return=True,
                    ),
                    InventoryUnit(
                        id=self.unit_id,
                        product_id=self.product_id,
                        locker_cell_id=None,
                        status=InventoryStatus.RENTED,
                        serial_number=f"SN-{uuid4().hex[:6]}",
                    ),
                    Rental(
                        id=self.rental_id,
                        user_id=self.user_id,
                        inventory_unit_id=self.unit_id,
                        pickup_locker_id=self.locker_id,
                        pickup_cell_id=self.cell_id,
                        status=RentalStatus.ACTIVE,
                        pickup_pin="1234",
                        starts_at=now - timedelta(days=1),
                        planned_end_at=now + timedelta(hours=2),
                    ),
                ]
            )
            await db.commit()

    async def asyncTearDown(self):
        self._session_local_patch.stop()
        # Файл БД не удаляем: на Windows он ещё удерживается пулом, а между
        # тестами схему всё равно пересоздаёт `drop_all` в setUp.
        async with test_engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)

    async def _reload_rental(self) -> Rental:
        async with TestSessionLocal() as db:
            return await db.get(Rental, self.rental_id)

    async def _return_requests(self) -> list[ReturnRequest]:
        async with TestSessionLocal() as db:
            return list((await db.scalars(select(ReturnRequest))).all())

    async def _events(self, event_type: str) -> list[RentalEvent]:
        async with TestSessionLocal() as db:
            return list(
                (
                    await db.scalars(
                        select(RentalEvent).where(
                            RentalEvent.rental_id == self.rental_id,
                            RentalEvent.event_type == event_type,
                        )
                    )
                ).all()
            )


class ReturnRequestWritesPinTests(ReturnPinTestBase):
    """«Оформить возврат» должен положить код в постамат, не открывая ячейку."""

    async def asyncSetUp(self):
        await super().asyncSetUp()
        self.auth_headers = {
            "Authorization": f"Bearer {create_access_token(self.user_id, self.session_id)}"
        }

    async def _request_return(self, *, retry_expired: bool = False, item_in_hand: bool = False) -> httpx.Response:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.post(
                f"/me/rentals/{self.rental_id}/return-request",
                headers=self.auth_headers,
                json={"retryExpired": retry_expired, "itemInHand": item_in_hand},
            )

    async def test_expired_code_is_replaced_once_in_the_same_cell(self):
        esi_post = AsyncMock(return_value={})
        snapshot = {"cells": {EXTERNAL_CELL_ID: {"state": "assigned", "open": False}}}
        with patch("backend.utils.esi_client._esi_post", new=esi_post), patch(
            "backend.utils.esi_client.is_machine_online", return_value=True,
        ), patch("backend.utils.rental_return_flow.fetch_machine_snapshot", return_value=snapshot):
            first = (await self._request_return()).json()["data"]["return"]
            async with TestSessionLocal() as db:
                attempt = await db.get(ReturnRequest, UUID(first["id"]))
                attempt.deadline_at = datetime.now(timezone.utc) - timedelta(seconds=1)
                await db.commit()

            response = await self._request_return(retry_expired=True)
            self.assertEqual(response.status_code, 200, response.text)
            second = response.json()["data"]["return"]
            duplicate = await self._request_return(retry_expired=True)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                stale_confirmation = await client.post(
                    f"/me/rentals/{self.rental_id}/confirm-return",
                    headers=self.auth_headers,
                    json={"returnRequestId": first["id"]},
                )

        self.assertEqual(duplicate.json()["data"]["return"], second)
        self.assertEqual(stale_confirmation.status_code, 409, stale_confirmation.text)
        self.assertIn("RETURN_REQUEST_CHANGED", stale_confirmation.text)
        self.assertEqual(first["cellId"], second["cellId"])
        self.assertNotEqual(first["pin"], second["pin"])
        self.assertNotEqual(first["id"], second["id"])
        self.assertEqual([payload["pin"] for _, payload in _set_cell_calls(esi_post)], [first["pin"], second["pin"]])
        self.assertEqual(_opened_cell_paths(esi_post), [])
        attempts = {str(attempt.id): attempt for attempt in await self._return_requests()}
        self.assertEqual(attempts[first["id"]].status, ReturnRequestStatus.FAILED)
        self.assertEqual(attempts[second["id"]].status, ReturnRequestStatus.CREATED)

    async def test_retry_after_timeout_in_incident_checks_that_the_door_is_closed(self):
        esi_post = AsyncMock(return_value={})
        snapshot = {"cells": {EXTERNAL_CELL_ID: {"state": "assigned", "open": True}}}
        with patch("backend.utils.esi_client._esi_post", new=esi_post), patch(
            "backend.utils.esi_client.is_machine_online", return_value=True,
        ), patch("backend.utils.rental_return_flow.fetch_machine_snapshot", return_value=snapshot):
            first = (await self._request_return()).json()["data"]["return"]
            async with TestSessionLocal() as db:
                attempt = await db.get(ReturnRequest, UUID(first["id"]))
                attempt.deadline_at = datetime.now(timezone.utc) - timedelta(seconds=1)
                await fail_return_request(db, request=attempt, reason="return_timeout")
                await db.commit()

            response = await self._request_return(retry_expired=True)
            self.assertEqual(response.status_code, 409, response.text)
            self.assertIn("RETURN_REVIEW_REQUIRED", response.text)
            self.assertEqual(len(_set_cell_calls(esi_post)), 1)

            snapshot["cells"][EXTERNAL_CELL_ID]["open"] = False
            response = await self._request_return(retry_expired=True)
            self.assertEqual(response.status_code, 409, response.text)
            self.assertEqual(len(_set_cell_calls(esi_post)), 1)
        self.assertEqual((await self._reload_rental()).cancel_reason, "return_needs_review")
        self.assertEqual(_opened_cell_paths(esi_post), [])

    async def test_incident_retry_after_opening_requires_confirmation_and_closed_door(self):
        snapshot = {"cells": {EXTERNAL_CELL_ID: {"state": "assigned", "open": True}}}
        with patch("backend.utils.esi_client._esi_post", return_value={}) as esi_post, patch(
            "backend.utils.esi_client.is_machine_online", return_value=True,
        ), patch("backend.utils.rental_return_flow.fetch_machine_snapshot", return_value=snapshot):
            first = (await self._request_return()).json()["data"]["return"]
            async with TestSessionLocal() as db:
                attempt = await db.get(ReturnRequest, UUID(first["id"]))
                attempt.opened_at = datetime.now(timezone.utc)
                await fail_return_request(db, request=attempt, reason="return_timeout")
                await db.commit()
            self.assertEqual((await self._reload_rental()).cancel_reason, "return_needs_review")
            blocked = await self._request_return(retry_expired=True, item_in_hand=True)
            self.assertEqual(blocked.status_code, 409)
            self.assertIn("RETURN_DOOR_OPEN", blocked.text)
            snapshot["cells"][EXTERNAL_CELL_ID]["open"] = False
            self.assertEqual((await self._request_return(retry_expired=True)).status_code, 409)
            retry = await self._request_return(retry_expired=True, item_in_hand=True)
            self.assertEqual(retry.status_code, 200, retry.text)
            second = retry.json()["data"]["return"]
            self.assertEqual(first["cellId"], second["cellId"])
            self.assertNotEqual(first["pin"], second["pin"])
            duplicate = await self._request_return(retry_expired=True, item_in_hand=True)
            self.assertEqual(duplicate.json()["data"]["return"], second)
            self.assertEqual(len(_set_cell_calls(esi_post)), 2)
            self.assertEqual(_opened_cell_paths(esi_post), [])
            rental = await self._reload_rental()
            self.assertEqual(rental.status, RentalStatus.RETURN_IN_PROGRESS)
            self.assertIsNone(rental.cancel_reason)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                done = await client.post(
                    f"/me/rentals/{self.rental_id}/confirm-return", headers=self.auth_headers,
                    json={"returnRequestId": second["id"]},
                )
            self.assertEqual(done.status_code, 200, done.text)
            self.assertEqual((await self._reload_rental()).status, RentalStatus.COMPLETED)

    async def test_incident_without_previous_attempt_is_active_and_can_be_returned(self):
        async with TestSessionLocal() as db:
            rental = await db.get(Rental, self.rental_id)
            rental.status = RentalStatus.INCIDENT
            rental.cancel_reason = "legacy_incident"
            rental.planned_end_at = datetime.now(timezone.utc) - timedelta(days=1)
            await db.commit()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            for status, total in (("active", 1), ("cancelled", 0)):
                page = await client.get(f"/me/rentals?status={status}", headers=self.auth_headers)
                self.assertEqual(page.status_code, 200, page.text)
                self.assertEqual(page.json()["meta"]["total"], total)
        snapshot = {"cells": {EXTERNAL_CELL_ID: {"state": "vacant", "open": False}}}
        with patch("backend.utils.rental_return_flow.fetch_machine_snapshot", return_value=snapshot), patch(
            "backend.utils.rental_return_flow.reserve_cell_with_pin",
        ) as reserve:
            self.assertEqual((await self._request_return()).status_code, 409)
            retry = await self._request_return(item_in_hand=True)
            self.assertEqual(retry.status_code, 200, retry.text)
            self.assertEqual(retry.json()["data"]["return"]["cellId"], str(self.cell_id))
            reserve.assert_awaited_once()

    async def test_incident_does_not_overwrite_foreign_item_or_finished_rental(self):
        async with TestSessionLocal() as db:
            rental = await db.get(Rental, self.rental_id)
            rental.status = RentalStatus.INCIDENT
            db.add(InventoryUnit(product_id=self.product_id, locker_cell_id=self.cell_id, status=InventoryStatus.AVAILABLE))
            await db.commit()
        with patch("backend.utils.rental_return_flow.reserve_cell_with_pin") as reserve:
            response = await self._request_return(item_in_hand=True)
            self.assertIn("RETURN_CELL_NOT_AVAILABLE", response.text)
            async with TestSessionLocal() as db:
                rental = await db.get(Rental, self.rental_id)
                rental.actual_end_at = datetime.now(timezone.utc)
                await db.commit()
            response = await self._request_return(item_in_hand=True)
            self.assertIn("INVALID_RENTAL_STATUS", response.text)
            reserve.assert_not_awaited()

    async def test_pin_is_written_to_locker_and_cell_is_not_opened(self):
        esi_post = AsyncMock(return_value={})
        with patch("backend.utils.esi_client._esi_post", new=esi_post), patch(
            "backend.utils.esi_client.is_machine_online", new=AsyncMock(return_value=True)
        ):
            response = await self._request_return()

        self.assertEqual(response.status_code, 200, response.text)
        shown_pin = response.json()["data"]["return"]["pin"]

        set_cell_calls = _set_cell_calls(esi_post)
        self.assertEqual(len(set_cell_calls), 1, set_cell_calls)
        path, payload = set_cell_calls[0]
        self.assertEqual(path, f"/set-cell/{SERIAL}/{EXTERNAL_CELL_ID}")
        self.assertEqual(payload.get("state"), "assigned")
        # Клиенту показали ровно тот код, который ушёл в железо.
        self.assertEqual(payload.get("pin"), shown_pin)

        # Главное требование: оформление возврата не открывает дверцу.
        self.assertEqual(_opened_cell_paths(esi_post), [])

        rental = await self._reload_rental()
        self.assertEqual(rental.status, RentalStatus.RETURN_IN_PROGRESS)

        requests = await self._return_requests()
        self.assertEqual(len(requests), 1)
        self.assertEqual(requests[0].pin, shown_pin)
        self.assertEqual(requests[0].status, ReturnRequestStatus.CREATED)

    async def test_no_request_is_created_when_locker_rejects_the_pin(self):
        """ESI недоступен — код мёртвый, поэтому заявку не заводим."""

        esi_post = AsyncMock(side_effect=RuntimeError("esi is down"))
        with patch("backend.utils.esi_client._esi_post", new=esi_post), patch(
            "backend.utils.esi_client.is_machine_online", new=AsyncMock(return_value=True)
        ):
            response = await self._request_return()

        self.assertEqual(response.status_code, 502, response.text)
        self.assertIn("RETURN_PIN_SYNC_FAILED", response.text)
        self.assertEqual(_opened_cell_paths(esi_post), [])

        self.assertEqual(await self._return_requests(), [])

        rental = await self._reload_rental()
        self.assertEqual(rental.status, RentalStatus.ACTIVE)

        async with TestSessionLocal() as db:
            unit = await db.get(InventoryUnit, self.unit_id)
            cell = await db.get(LockerCell, self.cell_id)
        self.assertEqual(unit.status, InventoryStatus.RENTED)
        self.assertEqual(cell.status, LockerCellStatus.VACANT)

    async def test_offline_locker_answers_with_a_readable_code(self):
        esi_post = AsyncMock(return_value={})
        with patch("backend.utils.esi_client._esi_post", new=esi_post), patch(
            "backend.utils.esi_client.is_machine_online", new=AsyncMock(return_value=False)
        ):
            response = await self._request_return()

        self.assertEqual(response.status_code, 409, response.text)
        self.assertIn("LOCKER_OFFLINE", response.text)
        self.assertEqual(esi_post.await_args_list, [])
        self.assertEqual(await self._return_requests(), [])

        rental = await self._reload_rental()
        self.assertEqual(rental.status, RentalStatus.ACTIVE)

    async def test_unknown_serial_does_not_hand_out_a_dead_pin(self):
        """ESI не знает такой постамат — код записывать некуда."""

        esi_post = AsyncMock(return_value={})
        with patch("backend.utils.esi_client._esi_post", new=esi_post), patch(
            "backend.utils.esi_client.is_machine_online", new=AsyncMock(return_value=None)
        ):
            response = await self._request_return()

        self.assertEqual(response.status_code, 503, response.text)
        self.assertIn("ESI_NOT_CONFIGURED", response.text)
        self.assertEqual(await self._return_requests(), [])


class ReconcileRestoresReturnPinTests(ReturnPinTestBase):
    """Сброс постамата посреди возврата тоже должен лечиться сам."""

    async def asyncSetUp(self):
        await super().asyncSetUp()
        self.request_id = uuid4()
        now = datetime.now(timezone.utc)
        self.requested_at = now - timedelta(minutes=5)
        async with TestSessionLocal() as db:
            rental = await db.get(Rental, self.rental_id)
            rental.status = RentalStatus.RETURN_IN_PROGRESS
            rental.return_locker_id = self.locker_id
            unit = await db.get(InventoryUnit, self.unit_id)
            unit.status = InventoryStatus.RETURN_PENDING
            cell = await db.get(LockerCell, self.cell_id)
            cell.status = LockerCellStatus.RESERVED
            db.add(
                ReturnRequest(
                    id=self.request_id,
                    rental_id=self.rental_id,
                    locker_id=self.locker_id,
                    cell_id=self.cell_id,
                    pin=RETURN_PIN,
                    status=ReturnRequestStatus.CREATED,
                    requested_at=self.requested_at,
                    deadline_at=now + timedelta(minutes=25),
                )
            )
            await db.commit()

    def _snapshot(self, *, state: str, is_open: bool = False) -> list[dict]:
        return [
            {
                "serial": SERIAL,
                "cells": {EXTERNAL_CELL_ID: {"state": state, "open": is_open}},
            }
        ]

    async def _run_reconcile(self, snapshot: list[dict]) -> AsyncMock:
        esi_post = AsyncMock(return_value={})
        with patch("backend.utils.esi_client._esi_post", new=esi_post), patch(
            "backend.utils.esi_reconcile.fetch_machines_snapshot",
            new=AsyncMock(return_value=snapshot),
        ), patch(
            "backend.utils.esi_reconcile.fetch_machine_snapshot",
            new=AsyncMock(return_value=snapshot[0] if snapshot else None),
        ):
            await reconcile_esi_and_returns()
        return esi_post

    async def test_pin_is_restored_when_locker_forgot_it(self):
        esi_post = await self._run_reconcile(self._snapshot(state="unassigned"))

        set_cell_calls = _set_cell_calls(esi_post)
        self.assertEqual(len(set_cell_calls), 1, set_cell_calls)
        path, payload = set_cell_calls[0]
        self.assertEqual(path, f"/set-cell/{SERIAL}/{EXTERNAL_CELL_ID}")
        self.assertEqual(payload.get("pin"), RETURN_PIN)
        self.assertEqual(payload.get("state"), "assigned")

        # Восстановление кода не должно открывать дверцу.
        self.assertEqual(_opened_cell_paths(esi_post), [])

        events = await self._events("return_pin_restored")
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0].payload_json["externalCellId"], EXTERNAL_CELL_ID)
        self.assertEqual(events[0].payload_json["returnRequestId"], str(self.request_id))

        async with TestSessionLocal() as db:
            cell = await db.get(LockerCell, self.cell_id)
            request = await db.get(ReturnRequest, self.request_id)
        self.assertEqual(cell.status, LockerCellStatus.RESERVED)
        self.assertEqual(request.status, ReturnRequestStatus.CREATED)

    async def test_pin_is_left_alone_when_locker_still_holds_it(self):
        esi_post = await self._run_reconcile(self._snapshot(state="assigned"))

        self.assertEqual(_set_cell_calls(esi_post), [])
        self.assertEqual(_opened_cell_paths(esi_post), [])
        self.assertEqual(await self._events("return_pin_restored"), [])

    async def test_open_cell_is_never_touched_during_return(self):
        """Дверца открыта — клиент прямо сейчас кладёт вещь, не мешаем."""

        esi_post = await self._run_reconcile(
            self._snapshot(state="unassigned", is_open=True)
        )

        self.assertEqual(_set_cell_calls(esi_post), [])
        self.assertEqual(_opened_cell_paths(esi_post), [])

    async def test_pin_is_not_restored_after_the_cell_was_opened(self):
        """Ячейку уже открывали по этому возврату — вещь, скорее всего, внутри."""

        async with TestSessionLocal() as db:
            cell = await db.get(LockerCell, self.cell_id)
            cell.last_opened_at = self.requested_at + timedelta(minutes=1)
            await db.commit()

        esi_post = await self._run_reconcile(self._snapshot(state="unassigned"))

        self.assertEqual(_set_cell_calls(esi_post), [])
        self.assertEqual(await self._events("return_pin_restored"), [])

    async def test_pin_is_not_restored_for_an_expired_request(self):
        async with TestSessionLocal() as db:
            request = await db.get(ReturnRequest, self.request_id)
            request.deadline_at = datetime.now(timezone.utc) - timedelta(minutes=1)
            await db.commit()

        esi_post = await self._run_reconcile(self._snapshot(state="unassigned"))

        self.assertEqual(_set_cell_calls(esi_post), [])
        self.assertEqual(await self._events("return_pin_restored"), [])

        async with TestSessionLocal() as db:
            request = await db.get(ReturnRequest, self.request_id)
        self.assertEqual(request.status, ReturnRequestStatus.FAILED)


if __name__ == "__main__":
    unittest.main()
