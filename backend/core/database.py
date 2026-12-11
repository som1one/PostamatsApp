from datetime import datetime
from enum import Enum
from importlib import import_module

from sqlalchemy import DateTime, func
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from backend.core.settings import settings
from backend.core.rental_pickup_cells import ensure_rental_pickup_cells

engine = create_async_engine(settings.ASYNC_DB_URL)
SessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    autoflush=False,
    expire_on_commit=False,
)


class Base(DeclarativeBase):
    pass


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


async def get_db():
    async with SessionLocal() as db:
        yield db

def _resolve_postgres_enum_labels(
    enum_cls: type[Enum],
    existing: set[str],
) -> set[str]:
    names = {member.name for member in enum_cls}
    values = {
        str(member.value)
        for member in enum_cls
        if isinstance(member.value, str)
    }
    if existing & names:
        return names
    if existing & values:
        return values
    return names


async def _ensure_postgres_enum_values(
    conn,
    *,
    type_name: str,
    enum_cls: type[Enum],
) -> None:
    """Synchronize a Postgres enum type with the current Python enum members."""
    from sqlalchemy import text

    rows = await conn.execute(
        text(
            "SELECT enumlabel FROM pg_enum e "
            "JOIN pg_type t ON e.enumtypid = t.oid "
            "WHERE t.typname = :type_name"
        ),
        {"type_name": type_name},
    )
    existing = {row[0] for row in rows.all()}
    expected = _resolve_postgres_enum_labels(enum_cls, existing)

    for label in expected - existing:
        safe = label.replace("'", "''")
        await conn.execute(
            text(f"ALTER TYPE {type_name} ADD VALUE IF NOT EXISTS '{safe}'")
        )


async def _table_has_column(
    conn,
    *,
    table_name: str,
    column_name: str,
) -> bool:
    from sqlalchemy import inspect

    def _inspect(sync_conn):
        columns = inspect(sync_conn).get_columns(table_name)
        return any(column.get("name") == column_name for column in columns)

    return bool(await conn.run_sync(_inspect))


async def _ensure_inventory_last_check_column(conn) -> None:
    from sqlalchemy import text

    if await _table_has_column(
        conn,
        table_name="inventory_units",
        column_name="last_check_at",
    ):
        return

    dialect = conn.dialect.name
    if dialect == "postgresql":
        await conn.execute(
            text(
                "ALTER TABLE inventory_units "
                "ADD COLUMN IF NOT EXISTS last_check_at TIMESTAMP WITH TIME ZONE"
            )
        )
    elif dialect == "sqlite":
        await conn.execute(
            text(
                "ALTER TABLE inventory_units "
                "ADD COLUMN last_check_at DATETIME"
            )
        )


# Колонки, добавленные миграцией `n0i1j2k3l4m5` (франшизы). Дублируем их
# здесь, потому что `create_all` не достраивает существующие таблицы:
# без этого dev-база (sqlite, без alembic) ломается на первом же запросе.
# (таблица, колонка, DDL для postgres, DDL для sqlite)
_FRANCHISE_COLUMNS: tuple[tuple[str, str, str, str], ...] = (
    ("admin_accounts", "city_id", "UUID", "CHAR(32)"),
    (
        "admin_accounts",
        "is_active",
        "BOOLEAN NOT NULL DEFAULT true",
        "BOOLEAN NOT NULL DEFAULT 1",
    ),
    ("admin_accounts", "last_login_at", "TIMESTAMP WITH TIME ZONE", "DATETIME"),
    ("admin_accounts", "created_at", "TIMESTAMP WITH TIME ZONE", "DATETIME"),
    ("telegram_admin_subscribers", "city_id", "UUID", "CHAR(32)"),
    ("max_admin_subscribers", "city_id", "UUID", "CHAR(32)"),
)

# Колонки из миграции `t6o7p8q9r0s1` (цена по дням недели) — по той же
# причине: на проде схему держит create_all, а alembic не коммитит.
_WEEKDAY_PRICING_COLUMNS: tuple[tuple[str, str, str, str], ...] = (
    (
        "products",
        "weekday_pricing_enabled",
        "BOOLEAN NOT NULL DEFAULT false",
        "BOOLEAN NOT NULL DEFAULT 0",
    ),
)

# Колонки из миграции `u7p8q9r0s1t2`: какие поля поправили в админке, чтобы
# синхронизация каталога их не затирала (backend/utils/admin_edits.py).
_ADMIN_EDIT_COLUMNS: tuple[tuple[str, str, str, str], ...] = (
    ("products", "admin_edited_fields", "JSON", "JSON"),
    ("cities", "admin_edited_fields", "JSON", "JSON"),
    ("product_filters", "admin_edited_fields", "JSON", "JSON"),
)


async def _ensure_franchise_columns(conn) -> None:
    from sqlalchemy import text

    dialect = conn.dialect.name
    if dialect not in ("postgresql", "sqlite"):
        return

    for table_name, column_name, pg_ddl, sqlite_ddl in (
        *_FRANCHISE_COLUMNS,
        *_WEEKDAY_PRICING_COLUMNS,
        *_ADMIN_EDIT_COLUMNS,
    ):
        try:
            has_column = await _table_has_column(
                conn,
                table_name=table_name,
                column_name=column_name,
            )
        except Exception:
            # Таблицы ещё нет — её создаст create_all уже с колонкой.
            continue
        if has_column:
            continue
        if dialect == "postgresql":
            await conn.execute(
                text(
                    f"ALTER TABLE {table_name} "
                    f"ADD COLUMN IF NOT EXISTS {column_name} {pg_ddl}"
                )
            )
        else:
            await conn.execute(
                text(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {sqlite_ddl}")
            )


async def init_db():
    for module_name in (
        "backend.models.admin_account",
        "backend.models.admin_audit_event",
        "backend.models.admin_auth_session",
        "backend.models.admin_user",
        "backend.models.auth_session",
        "backend.models.auth_verification_session",
        "backend.models.bonus_transaction",
        "backend.models.city",
        "backend.models.condition_report",
        "backend.models.condition_report_photo",
        "backend.models.esi_event_log",
        "backend.models.feedback_message",
        "backend.models.featured_product_state",
        "backend.models.inventory_movement",
        "backend.models.inventory_unit",
        "backend.models.locker_cell",
        "backend.models.locker_location",
        "backend.models.max_admin_subscriber",
        "backend.models.media_file",
        "backend.models.payment",
        "backend.models.payment_event",
        "backend.models.price_plan",
        "backend.models.product",
        "backend.models.product_filter",
        "backend.models.product_category",
        "backend.models.product_image",
        "backend.models.rental",
        "backend.models.rental_event",
        "backend.models.return_request",
        "backend.models.reservation",
        "backend.models.support_conversation",
        "backend.models.support_conversation_read",
        "backend.models.support_message",
        "backend.models.telegram_admin_subscriber",
        "backend.models.user",
        "backend.models.verification_request",
        "backend.models.weekday_price_markup",
    ):
        import_module(module_name)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(ensure_rental_pickup_cells)
        try:
            await _ensure_inventory_last_check_column(conn)
        except Exception:
            import logging
            logging.getLogger(__name__).exception("failed to sync inventory_units.last_check_at")
        try:
            await _ensure_franchise_columns(conn)
        except Exception:
            import logging
            logging.getLogger(__name__).exception("failed to sync franchise columns")
    if engine.dialect.name == "postgresql":
        async with engine.begin() as conn:
            try:
                from backend.models.enums import AdminRole, InventoryStatus, MediaFileKind, RentalStatus

                await _ensure_postgres_enum_values(
                    conn,
                    type_name="media_file_kind",
                    enum_cls=MediaFileKind,
                )
                await _ensure_postgres_enum_values(
                    conn,
                    type_name="inventory_status",
                    enum_cls=InventoryStatus,
                )
                await _ensure_postgres_enum_values(
                    conn,
                    type_name="rental_status",
                    enum_cls=RentalStatus,
                )
                # Роль `franchise` появилась позже обоих enum-типов роли.
                for role_type_name in ("admin_account_role", "admin_role"):
                    await _ensure_postgres_enum_values(
                        conn,
                        type_name=role_type_name,
                        enum_cls=AdminRole,
                    )
            except Exception:
                import logging
                logging.getLogger(__name__).exception("failed to sync postgres enum values")

            try:
                from sqlalchemy import text
                await conn.execute(text("CREATE SEQUENCE IF NOT EXISTS support_message_seq"))
            except Exception:
                import logging
                logging.getLogger(__name__).exception("failed to create support_message_seq")

            try:
                from sqlalchemy import text
                await conn.execute(text(
                    """
                    DO $$
                    DECLARE
                        r RECORD;
                    BEGIN
                        -- 1. Drop any foreign keys from inventory_movements to admin_users
                        FOR r IN (
                            SELECT conname
                            FROM pg_constraint c
                            JOIN pg_class t1 ON c.conrelid = t1.oid
                            JOIN pg_class t2 ON c.confrelid = t2.oid
                            WHERE t1.relname = 'inventory_movements'
                              AND t2.relname = 'admin_users'
                              AND c.contype = 'f'
                        ) LOOP
                            EXECUTE 'ALTER TABLE inventory_movements DROP CONSTRAINT ' || quote_ident(r.conname);
                        END LOOP;
                        
                        -- 2. Drop the specific target constraint if it exists to recreate it correctly
                        IF EXISTS (
                            SELECT 1 FROM pg_constraint WHERE conname = 'inventory_movements_performed_by_admin_id_fkey'
                        ) THEN
                            ALTER TABLE inventory_movements DROP CONSTRAINT inventory_movements_performed_by_admin_id_fkey;
                        END IF;

                        -- 3. Set any performed_by_admin_id that does not exist in admin_accounts to NULL
                        UPDATE inventory_movements 
                        SET performed_by_admin_id = NULL 
                        WHERE performed_by_admin_id IS NOT NULL 
                          AND performed_by_admin_id NOT IN (SELECT id FROM admin_accounts);

                        -- 4. Recreate the correct constraint
                        ALTER TABLE inventory_movements ADD CONSTRAINT inventory_movements_performed_by_admin_id_fkey 
                        FOREIGN KEY (performed_by_admin_id) REFERENCES admin_accounts(id);
                    END $$;
                    """
                ))
                import logging
                logging.getLogger(__name__).info("Successfully ensured inventory_movements FK references admin_accounts.")
            except Exception:
                import logging
                logging.getLogger(__name__).exception("failed to ensure inventory_movements FK constraint")

async def close_db():
    await engine.dispose()
