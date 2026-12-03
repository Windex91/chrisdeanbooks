-- Additive only. Old orders, reservations and inventory are untouched.
CREATE TABLE IF NOT EXISTS shipping_config_versions (
 version TEXT PRIMARY KEY, config_json TEXT NOT NULL CHECK(json_valid(config_json)),
 actor TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS shipping_config_active (
 id INTEGER PRIMARY KEY CHECK(id=1), version TEXT NOT NULL REFERENCES shipping_config_versions(version)
);
CREATE TABLE IF NOT EXISTS shipping_quotes (
 id TEXT PRIMARY KEY, reservation_id TEXT UNIQUE,
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 expires_at INTEGER NOT NULL, session_id TEXT UNIQUE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS order_shipping_actuals (
 session_id TEXT PRIMARY KEY REFERENCES orders(session_id),
 data_json TEXT NOT NULL CHECK(json_valid(data_json)), version INTEGER NOT NULL DEFAULT 1,
 actor TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS shipping_admin_history (
 id TEXT PRIMARY KEY, session_id TEXT, actor TEXT NOT NULL,
 previous_json TEXT, new_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
