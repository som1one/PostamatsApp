"""Keep a prematurely issued rental while its paid reservation waits."""

from alembic import op
import sqlalchemy as sa

revision = "v3s4t5u6v7w8"
down_revision = "u7p8q9r0s1t2"
branch_labels = None
depends_on = None


def upgrade():
    conn = op.get_bind()
    if conn.dialect.name != "postgresql":
        return
    labels = set(conn.scalars(sa.text(
        "SELECT enumlabel FROM pg_enum WHERE enumtypid = to_regtype('rental_status')"
    )))
    # On a fresh database the application can create the rental tables after Alembic.
    if "PICKUP_READY" in labels:
        op.execute(sa.text("ALTER TYPE rental_status ADD VALUE IF NOT EXISTS 'SCHEDULED'"))
    elif "pickup_ready" in labels:
        op.execute(sa.text("ALTER TYPE rental_status ADD VALUE IF NOT EXISTS 'scheduled'"))


def downgrade():
    # PostgreSQL keeps enum labels that may already be referenced by history.
    pass
