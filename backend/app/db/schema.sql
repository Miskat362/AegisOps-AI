CREATE TABLE IF NOT EXISTS customers (
    customer_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    tier TEXT NOT NULL,
    account_age_days INTEGER NOT NULL,
    historical_return_rate REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
    order_id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES customers(customer_id),
    product_name TEXT NOT NULL,
    category TEXT NOT NULL,
    amount_bdt REAL NOT NULL,
    payment_method TEXT NOT NULL,
    order_date TEXT NOT NULL,
    delivery_date TEXT,
    status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tickets_and_states (
    ticket_id TEXT PRIMARY KEY,
    order_id TEXT REFERENCES orders(order_id),
    customer_message TEXT NOT NULL,
    agent_state_json TEXT NOT NULL,
    fraud_score INTEGER,
    status TEXT NOT NULL,
    resolution_summary TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    log_id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id TEXT NOT NULL REFERENCES tickets_and_states(ticket_id),
    step_number INTEGER NOT NULL,
    agent_name TEXT NOT NULL,
    tool_used TEXT NOT NULL,
    input_payload TEXT NOT NULL,
    output_summary TEXT NOT NULL,
    latency_ms REAL NOT NULL,
    tokens_used INTEGER NOT NULL,
    cost_usd REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outbox_notifications (
    notif_id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES tickets_and_states(ticket_id),
    channel TEXT NOT NULL,
    recipient TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    sent_at TEXT NOT NULL
);
