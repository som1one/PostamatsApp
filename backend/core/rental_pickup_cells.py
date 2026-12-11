from sqlalchemy import Connection, Uuid, inspect, text


def ensure_rental_pickup_cells(conn: Connection) -> None:
    """Upgrade existing databases, including installations that use create_all."""
    catalog = inspect(conn)
    if not catalog.has_table("rentals"):
        return
    if "pickup_cell_id" not in {column["name"] for column in catalog.get_columns("rentals")}:
        uuid_type = Uuid().compile(dialect=conn.dialect)
        if_missing = "IF NOT EXISTS " if conn.dialect.name == "postgresql" else ""
        conn.execute(text(
            f"ALTER TABLE rentals ADD COLUMN {if_missing}pickup_cell_id {uuid_type} "
            "REFERENCES locker_cells(id) ON DELETE SET NULL"
        ))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_rentals_pickup_cell_id ON rentals (pickup_cell_id)"))
    # Both pickup paths wrote the event and the movement in the same transaction.
    # A later rental of the same unit can have a different pickup cell.
    conn.execute(text("""
        WITH pickups AS (
            SELECT DISTINCT r.id AS rental_id, m.from_cell_id AS cell_id
            FROM rentals r
            JOIN inventory_movements m ON m.inventory_unit_id = r.inventory_unit_id
                AND m.from_locker_id = r.pickup_locker_id
                AND m.reason IN ('pickup_confirmed_by_user', 'pickup_completed')
            JOIN locker_cells c ON c.id = m.from_cell_id AND c.locker_id = r.pickup_locker_id
            LEFT JOIN rental_events e ON e.rental_id = r.id AND e.event_type = 'pickup_completed'
            WHERE r.pickup_cell_id IS NULL AND (
                m.created_at = e.created_at OR (
                    e.id IS NULL AND m.created_at >= r.created_at
                    AND LOWER(CAST(r.status AS VARCHAR)) IN ('active', 'overdue', 'return_in_progress', 'completed', 'incident')
                    AND (r.completed_at IS NULL OR m.created_at <= r.completed_at)
                    AND NOT EXISTS (SELECT 1 FROM rentals other
                        WHERE other.inventory_unit_id = r.inventory_unit_id AND other.id <> r.id)
                )
            )
        )
        UPDATE rentals SET pickup_cell_id = (SELECT cell_id FROM pickups WHERE rental_id = rentals.id)
        WHERE pickup_cell_id IS NULL AND id IN (
            SELECT rental_id FROM pickups GROUP BY rental_id HAVING COUNT(*) = 1
        )
    """))
    conn.execute(text("""
        UPDATE rentals SET pickup_cell_id = (
            SELECT c.id FROM inventory_units u JOIN locker_cells c ON c.id = u.locker_cell_id
            WHERE u.id = rentals.inventory_unit_id AND c.locker_id = rentals.pickup_locker_id
        )
        WHERE pickup_cell_id IS NULL AND LOWER(CAST(status AS VARCHAR)) IN ('pickup_ready', 'pickup_opened')
    """))
