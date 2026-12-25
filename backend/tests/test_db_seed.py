from datetime import datetime, timezone
from pathlib import Path

from app.db.database import get_connection, init_db
from app.db.seed import reset_demo_data, seed_demo_data


def test_schema_wal_and_seed_orders(tmp_path: Path) -> None:
    db_path = tmp_path / "test_aegis.db"
    init_db(db_path)
    now = datetime(2026, 11, 28, 12, 0, tzinfo=timezone.utc)
    with get_connection(db_path) as conn:
        assert conn.execute("PRAGMA journal_mode;").fetchone()[0].lower() == "wal"
        assert conn.execute("PRAGMA foreign_keys;").fetchone()[0] == 1
        seed_demo_data(conn, now=now)
        seed_demo_data(conn, now=now)  # idempotent
        orders = conn.execute("SELECT order_id, amount_bdt, status FROM orders ORDER BY order_id").fetchall()
        order_ids = [r["order_id"] for r in orders]
        assert order_ids == [f"ORD-{i}" for i in range(1001, 1011)]
        ord_1007_prior = conn.execute(
            "SELECT COUNT(*) FROM tickets_and_states WHERE order_id IN (SELECT order_id FROM orders WHERE customer_id = (SELECT customer_id FROM orders WHERE order_id = 'ORD-1007'))"
        ).fetchone()[0]
        assert ord_1007_prior == 2


def test_reset_demo_data_clears_dynamic_tickets(tmp_path: Path) -> None:
    db_path = tmp_path / "test_reset.db"
    init_db(db_path)
    with get_connection(db_path) as conn:
        seed_demo_data(conn)
        conn.execute(
            "INSERT INTO tickets_and_states VALUES ('TKT-999', 'ORD-1001', 'msg', '{}', 10, 'RESOLVED_AUTO', 'ok', '2026-11-28T00:00:00Z', '2026-11-28T00:00:00Z')"
        )
        conn.execute("UPDATE orders SET status = 'REFUNDED' WHERE order_id = 'ORD-1001'")
    reset_demo_data(db_path)
    with get_connection(db_path) as conn:
        assert conn.execute("SELECT status FROM orders WHERE order_id = 'ORD-1001'").fetchone()["status"] == "DELIVERED"
        assert conn.execute("SELECT COUNT(*) FROM tickets_and_states WHERE ticket_id = 'TKT-999'").fetchone()[0] == 0
