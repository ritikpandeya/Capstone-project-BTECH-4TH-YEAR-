// Opens the SQLite database and creates tables on first run. Existing data is never deleted here.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath =
  process.env.DB_PATH === ':memory:'
    ? ':memory:'
    : path.resolve(__dirname, process.env.DB_PATH || 'data/smartspend.db');
if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS transactions (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      type           TEXT    NOT NULL CHECK (type IN ('income','expense','refund')),
      amount_paise   INTEGER NOT NULL CHECK (amount_paise > 0),
      description    TEXT    NOT NULL,
      merchant       TEXT    NOT NULL DEFAULT '',
      category       TEXT    NOT NULL,
      payment_method TEXT    NOT NULL DEFAULT 'Other',
      date           TEXT    NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
      notes          TEXT    NOT NULL DEFAULT '',
      source         TEXT    NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','csv','alert','demo')),
      import_hash    TEXT,
      created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at     TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_import_hash ON transactions(import_hash) WHERE import_hash IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_tx_date     ON transactions(date);
    CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category);
    CREATE INDEX IF NOT EXISTS idx_tx_type     ON transactions(type);

    CREATE TABLE IF NOT EXISTS budgets (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      category    TEXT    NOT NULL,
      month       TEXT    NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
      limit_paise INTEGER NOT NULL CHECK (limit_paise > 0),
      source      TEXT    NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','demo')),
      created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT    NOT NULL DEFAULT (datetime('now')),
      UNIQUE (category, month)
    );

    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

    -- ---- Added in v2 (all additive; existing tables and data are untouched) ----
    -- Cross-channel duplicate protection: one row per bank reference number already imported
    CREATE TABLE IF NOT EXISTS import_refs (
      ref_key        TEXT PRIMARY KEY,
      transaction_id INTEGER REFERENCES transactions(id) ON DELETE CASCADE,
      channel        TEXT NOT NULL,
      created_at     TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Category corrections made by the user: labeled examples for retraining the ML model
    CREATE TABLE IF NOT EXISTS ml_feedback (
      id                   INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant             TEXT NOT NULL DEFAULT '',
      description          TEXT NOT NULL DEFAULT '',
      predicted_category   TEXT,
      predicted_confidence REAL,
      final_category       TEXT NOT NULL,
      was_correction       INTEGER NOT NULL DEFAULT 0,
      created_at           TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Android companion app pairing (only a hash of the device token is stored)
    CREATE TABLE IF NOT EXISTS sms_devices (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      name         TEXT NOT NULL,
      token_hash   TEXT NOT NULL UNIQUE,
      revoked      INTEGER NOT NULL DEFAULT 0,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sms_pairing (
      code_hash  TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );
    -- Financial SMS received from a paired phone, waiting for the user's review
    CREATE TABLE IF NOT EXISTS sms_inbox (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id   INTEGER,
      msg_hash    TEXT NOT NULL UNIQUE,
      ref_key     TEXT,
      sender      TEXT NOT NULL DEFAULT '',
      excerpt     TEXT NOT NULL DEFAULT '',
      received_at TEXT NOT NULL,
      parsed      TEXT NOT NULL,
      status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','imported','dismissed')),
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sms_inbox_status ON sms_inbox(status);
    CREATE INDEX IF NOT EXISTS idx_sms_inbox_ref ON sms_inbox(ref_key);
  `);
}

export function getMeta(key) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : null;
}
export function setMeta(key, value) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

initDatabase();
