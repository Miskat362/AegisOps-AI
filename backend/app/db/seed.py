import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

from app.db.database import get_connection, init_db


def _iso(value: datetime) -> str:
    return value.isoformat()


def seed_demo_data(conn: sqlite3.Connection, now: datetime | None = None) -> None:
    if now is None:
        now = datetime.now(timezone.utc)
    elif now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)

    customers = [
        ("CUST-1001", "Rahim Ahmed", "rahim@example.com", "+8801710001001", "Gold", 420, 0.08),
        ("CUST-1002", "Nusrat Jahan", "nusrat@example.com", "+8801710001002", "Platinum", 610, 0.05),
        ("CUST-1003", "Tanvir Hasan", "tanvir@example.com", "+8801710001003", "Standard", 200, 0.10),
        ("CUST-1004", "Farhana Akter", "farhana@example.com", "+8801710001004", "Standard", 200, 0.10),
        ("CUST-1005", "Sakib Khan", "sakib@example.com", "+8801710001005", "Standard", 260, 0.12),
        ("CUST-1006", "Mariam Chowdhury", "mariam@example.com", "+8801710001006", "Standard", 150, 0.10),
        ("CUST-1007", "Arif Hossain", "arif@example.com", "+8801710001007", "Standard", 12, 0.55),
        ("CUST-1008", "Sadia Rahman", "sadia@example.com", "+8801710001008", "Standard", 100, 0.05),
        ("CUST-1009", "Imran Kabir", "imran@example.com", "+8801710001009", "Standard", 180, 0.06),
        ("CUST-1010", "Jannatul Ferdous", "jannatul@example.com", "+8801710001010", "Gold", 420, 0.08),
    ]

    orders = [
        ("ORD-1001", "CUST-1001", "Anker Soundcore Earbuds", "Electronics", 3200.0, "bKash",
         _iso(now - timedelta(days=3)), _iso(now - timedelta(hours=18)), "DELIVERED"),
        ("ORD-1002", "CUST-1002", "Samsung Galaxy Watch 6", "Electronics", 14500.0, "Card",
         _iso(now - timedelta(days=3)), _iso(now - timedelta(hours=12)), "DELIVERED"),
        ("ORD-1003", "CUST-1003", "Walton Blender Pro", "Home", 5000.0, "Nagad",
         _iso(now - timedelta(days=3)), _iso(now - timedelta(hours=20)), "DELIVERED"),
        ("ORD-1004", "CUST-1004", "Philips Air Fryer", "Home", 5001.0, "Card",
         _iso(now - timedelta(days=3)), _iso(now - timedelta(hours=20)), "DELIVERED"),
        ("ORD-1005", "CUST-1005", "Logitech MX Master 3S", "Electronics", 4800.0, "bKash",
         _iso(now - timedelta(days=13)), _iso(now - timedelta(hours=240)), "DELIVERED"),
        ("ORD-1006", "CUST-1006", "Aarong Dairy & Organic Basket", "Groceries", 1650.0, "COD",
         _iso(now - timedelta(days=5)), _iso(now - timedelta(hours=72)), "DELIVERED"),
        ("ORD-1007", "CUST-1007", "Nike Running Tee", "Fashion", 1800.0, "COD",
         _iso(now - timedelta(days=4)), _iso(now - timedelta(hours=24)), "DELIVERED"),
        ("ORD-1008", "CUST-1008", "Xiaomi Smart Desk Lamp", "Home", 2400.0, "bKash",
         _iso(now - timedelta(days=1)), None, "IN_TRANSIT"),
        ("ORD-1009", "CUST-1009", "Baseus 65W GaN Charger", "Electronics", 2900.0, "Nagad",
         _iso(now - timedelta(days=3)), _iso(now - timedelta(hours=15)), "REFUNDED"),
        ("ORD-1010", "CUST-1010", "Aarong Panjabi Classic", "Fashion", 2200.0, "bKash",
         _iso(now - timedelta(days=4)), _iso(now - timedelta(hours=48)), "DELIVERED"),
    ]

    prior_tickets = [
        ("TKT-PRIOR-1007-1", "ORD-1007", "Prior support ticket 1", "{}", 10, "REJECTED", "Prior ticket",
         _iso(now - timedelta(days=10)), _iso(now - timedelta(days=10))),
        ("TKT-PRIOR-1007-2", "ORD-1007", "Prior support ticket 2", "{}", 10, "REJECTED", "Prior ticket",
         _iso(now - timedelta(days=5)), _iso(now - timedelta(days=5))),
    ]

    conn.executemany(
        "INSERT OR IGNORE INTO customers (customer_id, name, email, phone, tier, account_age_days, historical_return_rate) VALUES (?, ?, ?, ?, ?, ?, ?)",
        customers,
    )
    conn.executemany(
        "INSERT OR IGNORE INTO orders (order_id, customer_id, product_name, category, amount_bdt, payment_method, order_date, delivery_date, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        orders,
    )
    conn.executemany(
        "INSERT OR IGNORE INTO tickets_and_states (ticket_id, order_id, customer_message, agent_state_json, fraud_score, status, resolution_summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        prior_tickets,
    )
    conn.commit()


def reset_demo_data(db_path: Path | str, now: datetime | None = None) -> None:
    init_db(db_path)
    with get_connection(db_path) as conn:
        for table in ("outbox_notifications", "audit_logs", "tickets_and_states", "orders", "customers"):
            conn.execute(f"DELETE FROM {table}")
        seed_demo_data(conn, now=now)
