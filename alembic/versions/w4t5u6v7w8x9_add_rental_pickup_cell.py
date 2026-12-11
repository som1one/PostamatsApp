"""Remember the pickup cell for the lifetime of a rental."""

from alembic import op
from sqlalchemy import inspect

from backend.core.rental_pickup_cells import ensure_rental_pickup_cells

revision = "w4t5u6v7w8x9"
down_revision = "v3s4t5u6v7w8"
branch_labels = None
depends_on = None


def upgrade():
    ensure_rental_pickup_cells(op.get_bind())


def downgrade():
    catalog = inspect(op.get_bind())
    if catalog.has_table("rentals") and "pickup_cell_id" in {
        column["name"] for column in catalog.get_columns("rentals")
    }:
        op.drop_index("ix_rentals_pickup_cell_id", table_name="rentals")
        op.drop_column("rentals", "pickup_cell_id")
