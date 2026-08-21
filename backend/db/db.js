// db/db.js
// Uses Node's built-in node:sqlite module (available Node >= 22.5).
// No external database driver dependency is required.
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'society.db');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');

// ---------- SCHEMA ----------
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('resident','admin')) DEFAULT 'resident',
  flat_no TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS complaints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  resident_id INTEGER NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  photo_path TEXT,
  priority TEXT NOT NULL CHECK (priority IN ('Low','Medium','High')) DEFAULT 'Medium',
  status TEXT NOT NULL CHECK (status IN ('Open','In Progress','Resolved')) DEFAULT 'Open',
  is_overdue_flag INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT,
  FOREIGN KEY (resident_id) REFERENCES users(id) ON DELETE CASCADE
);
`);

// complaint_history is an append-only audit log: every row is a transition,
// never overwritten or deleted. old_status is nullable because the very
// first row (complaint creation) has no prior state.
db.exec(`
CREATE TABLE IF NOT EXISTS complaint_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id INTEGER NOT NULL,
  old_status TEXT,
  status TEXT NOT NULL,
  note TEXT,
  actor_id INTEGER,
  actor_role TEXT,
  actor_name TEXT,
  timestamp TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (complaint_id) REFERENCES complaints(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_id) REFERENCES users(id)
);
`);

// Index supporting the overdue-detection query pattern: filtering non-Resolved
// complaints and ordering/comparing by created_at is the hot path for both
// the admin complaints list and the dashboard.
db.exec(`CREATE INDEX IF NOT EXISTS idx_complaints_status_created
  ON complaints (status, created_at);`);

db.exec(`CREATE INDEX IF NOT EXISTS idx_history_complaint
  ON complaint_history (complaint_id, timestamp);`);

db.exec(`
CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  important INTEGER NOT NULL DEFAULT 0,
  posted_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (posted_by) REFERENCES users(id)
);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

// Default configurable overdue threshold (days) if not present.
// Seeded from OVERDUE_THRESHOLD_DAYS in .env on first run only; after that,
// the value lives in the DB and is edited live via Admin > Settings
// (PUT /api/settings/overdue-threshold), not by editing .env again.
const existing = db.prepare('SELECT value FROM settings WHERE key = ?').get('overdue_threshold_days');
if (!existing) {
  const seed = process.env.OVERDUE_THRESHOLD_DAYS || '3';
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('overdue_threshold_days', seed);
}

module.exports = db;
