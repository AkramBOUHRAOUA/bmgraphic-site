'use strict';
// Photos of the "Nos produits en photos" slider on the home page.
// Managed in Admin > Photos du site: stored in data/media/site/galerie/ with their order and
// captions in galerie.json. Without any, photos put in public/img/atelier (tools/atelier-photos.py)
// are shown, and otherwise a selection of the category photos.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');

const dir = path.join(config.dataDir, 'media', 'site', 'galerie');
const listFile = path.join(dir, 'galerie.json');
const pub = path.join(__dirname, '..', '..', 'public', 'img');
const list = (d) => {
  try { return fs.readdirSync(path.join(pub, d)).filter((f) => /\.(webp|jpe?g|png)$/i.test(f)).sort(); } catch { return []; }
};

function read() {
  try {
    return JSON.parse(fs.readFileSync(listFile, 'utf8')).filter((p) => p && /^[a-z0-9-]+\.(webp|jpg|png)$/.test(p.file) && fs.existsSync(path.join(dir, p.file)));
  } catch { return []; }
}
function write(items) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(listFile, JSON.stringify(items, null, 1));
}

/** Photos for the page: { source, items: [{ src, alt }] }. */
function photos() {
  const managed = read();
  if (managed.length) return { source: 'admin', items: managed.map((p) => ({ src: `/media/site/galerie/${p.file}`, alt: p.caption || '', file: p.file })) };
  const own = list('atelier');
  if (own.length) return { source: 'dossier', items: own.map((f) => ({ src: `/static/img/atelier/${f}`, alt: f.replace(/^\d+[-_ ]*/, '').replace(/\.[a-z]+$/i, '').replace(/[-_]+/g, ' ') })) };
  const names = { cartes: 'Cartes de visite', flyers: 'Flyers et dépliants', textile: 'Textile floqué', baches: 'Bâches et banderoles', stands: 'Roll-up et stands', objets: 'Objets publicitaires', panneaux: 'Panneaux et enseignes', restauration: 'Restauration', emballages: 'Emballages et sacs' };
  return { source: 'exemple', items: Object.keys(names).filter((k) => list('photos/categories').includes(`${k}.webp`)).map((k) => ({ src: `/static/img/photos/categories/${k}.webp`, alt: names[k] })) };
}

/** Add an uploaded photo (type already checked). */
function add(buf, ext, caption) {
  const items = read();
  const file = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}.${ext}`;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, file), buf);
  items.push({ file, caption: String(caption || '').trim().slice(0, 60) });
  write(items);
  return file;
}

function update(file, action, caption) {
  const items = read();
  const i = items.findIndex((p) => p.file === file);
  if (i < 0) return;
  if (action === 'up' && i > 0) [items[i - 1], items[i]] = [items[i], items[i - 1]];
  if (action === 'down' && i < items.length - 1) [items[i + 1], items[i]] = [items[i], items[i + 1]];
  if (action === 'caption') items[i].caption = String(caption || '').trim().slice(0, 60);
  if (action === 'delete') {
    fs.rmSync(path.join(dir, items[i].file), { force: true });
    items.splice(i, 1);
  }
  write(items);
}

module.exports = { photos, add, update, dir, W: 1600, H: 800 };
