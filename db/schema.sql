-- Cider yard schema (D1 / SQLite)
CREATE TABLE IF NOT EXISTS tanks (
  id            TEXT PRIMARY KEY,          -- e.g. IBC-01
  type          TEXT NOT NULL,             -- IBC | BP | OST | BUFF | BT
  capacity_l    INTEGER NOT NULL,
  location      TEXT,
  status        TEXT,                      -- manual flag: Cleaning, Maintenance, etc. NULL = normal
  notes         TEXT,
  last_cleaned  TEXT,
  sort_order    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS batches (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code          TEXT NOT NULL UNIQUE,      -- e.g. IBC-01-2025
  tank_id       TEXT NOT NULL REFERENCES tanks(id),
  created_date  TEXT,
  variety       TEXT,
  ferm_status   TEXT,                      -- Active | Completed | Racked ...
  ferm_start    TEXT,
  ferm_end      TEXT,
  initial_sg    REAL,
  current_sg    REAL,
  ph            REAL,
  acidity_gl    REAL,
  notes         TEXT,
  observations  TEXT
);
CREATE INDEX IF NOT EXISTS idx_batches_tank ON batches(tank_id);

-- Batch lineage: a transfer/blend creates a child batch from one or more parents
CREATE TABLE IF NOT EXISTS batch_parents (
  child_id   INTEGER NOT NULL REFERENCES batches(id),
  parent_id  INTEGER NOT NULL REFERENCES batches(id),
  PRIMARY KEY (child_id, parent_id)
);

-- Every litre in or out of a batch. Batch volume = SUM(volume_l).
CREATE TABLE IF NOT EXISTS movements (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  date        TEXT NOT NULL,
  batch_id    INTEGER NOT NULL REFERENCES batches(id),
  volume_l    REAL NOT NULL,               -- + in, - out
  kind        TEXT NOT NULL,               -- fill | transfer_in | transfer_out | loss | bottled | adjust
  transfer_id INTEGER,                     -- groups the legs of one transfer
  note        TEXT
);
CREATE INDEX IF NOT EXISTS idx_movements_batch ON movements(batch_id);

CREATE VIEW IF NOT EXISTS batch_volumes AS
  SELECT b.*, COALESCE(SUM(m.volume_l),0) AS volume_l
  FROM batches b LEFT JOIN movements m ON m.batch_id = b.id
  GROUP BY b.id;

-- App settings. yard_key_sha256 = SHA-256 of the device key (set directly in D1, never committed in plain text)
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

-- Things added to a batch that don't change its volume (sugar, malic acid, SO2)
CREATE TABLE IF NOT EXISTS additions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, batch_id INTEGER NOT NULL REFERENCES batches(id),
  kind TEXT NOT NULL, amount REAL NOT NULL, unit TEXT NOT NULL, detail TEXT, note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_additions_batch ON additions(batch_id);
-- movements.created_at added later: ALTER TABLE movements ADD COLUMN created_at TEXT;
