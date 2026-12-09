'use strict';
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const config = require('./config');

fs.mkdirSync(config.dataDir, { recursive: true });
const db = new Database(path.join(config.dataDir, 'bmgraphic.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS cache (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS catalogue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  rp_product INTEGER NOT NULL,
  rp_stock INTEGER NOT NULL,
  category TEXT DEFAULT '',
  title TEXT NOT NULL,
  subtitle TEXT DEFAULT '',
  description TEXT DEFAULT '',
  image TEXT DEFAULT '',
  position INTEGER DEFAULT 100,
  active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  slug TEXT NOT NULL,
  request TEXT NOT NULL,
  status TEXT NOT NULL,
  result TEXT,
  error TEXT
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference TEXT UNIQUE,
  token TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  customer TEXT NOT NULL,
  total_ht REAL NOT NULL,
  total_vat REAL NOT NULL,
  total_ttc REAL NOT NULL,
  supplier_total_ht REAL NOT NULL,
  payment_provider TEXT,
  payment_id TEXT,
  paid_at INTEGER,
  invoice_number TEXT,
  admin_notes TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  rp_product INTEGER,
  rp_stock INTEGER,
  variables TEXT,
  code INTEGER,
  quantity INTEGER,
  details TEXT,
  files_spec TEXT,
  delai TEXT,
  supplier_ht REAL NOT NULL,
  retail_ht REAL NOT NULL,
  rp_reference TEXT,
  rp_order_id TEXT,
  rp_status INTEGER,
  rp_status_label TEXT,
  tracking TEXT,
  supplier_state TEXT DEFAULT 'pending',
  files_state TEXT DEFAULT 'pending',
  last_error TEXT
);
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL,
  item_key TEXT NOT NULL,
  spec_index INTEGER NOT NULL,
  folder TEXT NOT NULL,
  original_name TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  name TEXT, email TEXT, phone TEXT, subject TEXT, body TEXT
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  order_id INTEGER,
  message TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rp_xml_files (
  name TEXT PRIMARY KEY,
  size INTEGER,
  read_at INTEGER NOT NULL,
  result TEXT
);
`);

// Lightweight migrations for databases created by older versions.
function addColumn(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn('catalogue', 'from_ht', 'REAL');
addColumn('catalogue', 'from_qty', 'INTEGER');
addColumn('catalogue', 'from_updated', 'INTEGER');
addColumn('catalogue', 'badge', "TEXT DEFAULT ''");
addColumn('messages', 'kind', "TEXT DEFAULT 'contact'");
// Full catalogue: products are checked against Realisaprint in the background and only shown
// when a price can be calculated (available = 1). defaults = valid default options (JSON).
addColumn('catalogue', 'featured', 'INTEGER DEFAULT 0');
addColumn('catalogue', 'available', 'INTEGER DEFAULT 1');
addColumn('catalogue', 'checked_at', 'INTEGER');
addColumn('catalogue', 'check_error', 'TEXT');
addColumn('catalogue', 'defaults', 'TEXT');
addColumn('messages', 'attachment', 'TEXT');
// Invoice Ninja copy of the invoice: NULL = not concerned (orders paid before the feature, test
// payments), pending → done, or error (retried by the jobs, see src/services/invoiceninja.js).
addColumn('orders', 'ninja_state', 'TEXT');
addColumn('orders', 'ninja_invoice_id', 'TEXT');
addColumn('orders', 'ninja_error', 'TEXT');
addColumn('orders', 'ninja_attempts', 'INTEGER DEFAULT 0');
addColumn('orders', 'ninja_synced_at', 'INTEGER');

function nextCounter(name) {
  const tx = db.transaction(() => {
    db.prepare('INSERT INTO counters(name, value) VALUES (?, 0) ON CONFLICT(name) DO NOTHING').run(name);
    db.prepare('UPDATE counters SET value = value + 1 WHERE name = ?').run(name);
    return db.prepare('SELECT value FROM counters WHERE name = ?').get(name).value;
  });
  return tx();
}

function logEvent(orderId, message) {
  db.prepare('INSERT INTO events(created_at, order_id, message) VALUES (?, ?, ?)').run(Date.now(), orderId || null, String(message).slice(0, 2000));
}

module.exports = { db, nextCounter, logEvent };
