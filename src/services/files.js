'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const { db } = require('../db');

const UPLOAD_ROOT = path.join(config.dataDir, 'uploads');
const TMP_ROOT = path.join(config.dataDir, 'tmp');
fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
fs.mkdirSync(TMP_ROOT, { recursive: true });

/** Realisaprint only accepts letters, digits, "-" and "_" in file names. */
function safeName(original) {
  const ext = path.extname(original).toLowerCase().replace(/[^a-z0-9.]/g, '');
  const base = path.basename(original, path.extname(original))
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'fichier';
  return base + ext;
}

function allowedExt(spec) {
  return String(spec.ext || 'pdf').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
}

// Magic-byte check so an .exe renamed to .pdf is refused.
function looksValid(filePath, ext) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(12);
  fs.readSync(fd, buf, 0, 12, 0);
  fs.closeSync(fd);
  const hex = buf.toString('hex');
  switch (ext) {
    case 'pdf': case 'ai': return buf.slice(0, 4).toString() === '%PDF';
    case 'jpg': case 'jpeg': return hex.startsWith('ffd8ff');
    case 'png': return hex.startsWith('89504e47');
    case 'tif': case 'tiff': return hex.startsWith('49492a00') || hex.startsWith('4d4d002a');
    case 'eps': return buf.slice(0, 4).toString() === '%!PS' || hex.startsWith('c5d0d3c6');
    default: return true;
  }
}

/** Store an uploaded temp file for a cart item. Returns the file row or throws a user-facing error. */
function storeUpload({ owner, itemKey, specIndex, spec, tmpPath, originalName, size }) {
  const ext = path.extname(originalName).slice(1).toLowerCase();
  const allowed = allowedExt(spec);
  if (!allowed.includes(ext)) {
    fs.rmSync(tmpPath, { force: true });
    throw new Error(`Format non accepté. Formats acceptés : ${allowed.join(', ')}`);
  }
  if (!looksValid(tmpPath, ext)) {
    fs.rmSync(tmpPath, { force: true });
    throw new Error('Le fichier semble corrompu ou ne correspond pas à son extension.');
  }
  const dir = path.join(UPLOAD_ROOT, owner, itemKey, String(specIndex));
  fs.mkdirSync(dir, { recursive: true });
  // One file per slot: replace a previous one.
  removeSlot(owner, itemKey, specIndex);
  const name = safeName(originalName);
  const dest = path.join(dir, name);
  fs.renameSync(tmpPath, dest);
  const info = db.prepare('INSERT INTO files(owner, item_key, spec_index, folder, original_name, stored_path, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(owner, itemKey, specIndex, spec.folder || 'impression/recto', originalName.slice(0, 200), path.relative(UPLOAD_ROOT, dest), size, Date.now());
  return db.prepare('SELECT * FROM files WHERE id = ?').get(info.lastInsertRowid);
}

function removeSlot(owner, itemKey, specIndex) {
  const rows = db.prepare('SELECT * FROM files WHERE owner = ? AND item_key = ? AND spec_index = ?').all(owner, itemKey, specIndex);
  for (const r of rows) {
    fs.rmSync(path.join(UPLOAD_ROOT, r.stored_path), { force: true });
    db.prepare('DELETE FROM files WHERE id = ?').run(r.id);
  }
}

function filesFor(owner, itemKey) {
  return db.prepare('SELECT * FROM files WHERE owner = ? AND item_key = ? ORDER BY spec_index').all(owner, itemKey);
}

function removeItemFiles(owner, itemKey) {
  for (const r of filesFor(owner, itemKey)) removeSlot(owner, itemKey, r.spec_index);
  fs.rmSync(path.join(UPLOAD_ROOT, owner, itemKey), { recursive: true, force: true });
}

/** Move a cart's files to the order (owner becomes "order-<id>"). */
function transferToOrder(cartOwner, itemKey, orderId, position) {
  const newOwner = `order-${orderId}`;
  const newKey = `item-${position}`;
  for (const r of filesFor(cartOwner, itemKey)) {
    const src = path.join(UPLOAD_ROOT, r.stored_path);
    const dir = path.join(UPLOAD_ROOT, newOwner, newKey, String(r.spec_index));
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, path.basename(src));
    if (fs.existsSync(src)) fs.renameSync(src, dest);
    db.prepare('UPDATE files SET owner = ?, item_key = ?, stored_path = ? WHERE id = ?').run(newOwner, newKey, path.relative(UPLOAD_ROOT, dest), r.id);
  }
  return newKey;
}

function absolutePath(row) {
  const p = path.join(UPLOAD_ROOT, row.stored_path);
  if (!p.startsWith(UPLOAD_ROOT + path.sep)) throw new Error('Invalid path');
  return p;
}

function newKey() {
  return crypto.randomBytes(8).toString('hex');
}

/** Delete files of abandoned carts after 7 days. */
function purgeAbandoned() {
  const limit = Date.now() - 7 * 24 * 3600 * 1000;
  const rows = db.prepare("SELECT * FROM files WHERE owner NOT LIKE 'order-%' AND created_at < ?").all(limit);
  for (const r of rows) {
    fs.rmSync(path.join(UPLOAD_ROOT, r.stored_path), { force: true });
    db.prepare('DELETE FROM files WHERE id = ?').run(r.id);
  }
  // Print files of orders are deleted 6 months after the order (see privacy policy).
  const old = db.prepare("SELECT f.* FROM files f JOIN orders o ON f.owner = 'order-' || o.id WHERE o.created_at < ?").all(Date.now() - 183 * 24 * 3600 * 1000);
  for (const r of old) {
    fs.rmSync(path.join(UPLOAD_ROOT, r.stored_path), { force: true });
    db.prepare('DELETE FROM files WHERE id = ?').run(r.id);
  }
  for (const f of fs.readdirSync(TMP_ROOT)) {
    const p = path.join(TMP_ROOT, f);
    try { if (fs.statSync(p).mtimeMs < Date.now() - 24 * 3600 * 1000) fs.rmSync(p, { force: true, recursive: true }); } catch { /* ignore */ }
  }
}

module.exports = { UPLOAD_ROOT, TMP_ROOT, safeName, allowedExt, storeUpload, removeSlot, filesFor, removeItemFiles, transferToOrder, absolutePath, newKey, purgeAbandoned };
