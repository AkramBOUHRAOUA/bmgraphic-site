'use strict';
// Product photos.
// - Shipped with the site: public/img/photos/produits/<slug>/01.webp, 02.webp…
// - Managed in the admin (product page > Photos): once a product's photos are changed there, its
//   list is kept in data/media/produits/<slug>/photos.json (kept across deployments), with the
//   uploaded files next to it. That list then replaces the default one. The first photo is the
//   product's picture in the catalogue.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');

const root = path.join(__dirname, '..', '..', 'public', 'img', 'photos', 'produits');
const shipped = new Map();
try {
  for (const d of fs.readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory() || !/^[a-z0-9-]+$/.test(d.name)) continue;
    const files = fs.readdirSync(path.join(root, d.name)).filter((f) => /^\d+\.(webp|jpe?g|png)$/i.test(f)).sort();
    if (files.length) shipped.set(d.name, files.map((f) => `/static/img/photos/produits/${d.name}/${f}`));
  }
} catch { /* no folder: no extra photos */ }

const managedRoot = path.join(config.dataDir, 'media', 'produits');
const okSlug = (s) => /^[a-z0-9-]{1,80}$/.test(String(s || ''));
const dirOf = (slug) => path.join(managedRoot, slug);
const listFile = (slug) => path.join(dirOf(slug), 'photos.json');
// A list entry is a shipped photo, an uploaded one, or an older picture of the catalogue.
const validSrc = (s) => typeof s === 'string' && s.length < 300 && /^\/(static|media)\/[\w./-]+$/.test(s) && !s.includes('..');
const fileOfSrc = (slug, src) => {
  const m = src.match(/^\/media\/produits\/([a-z0-9-]+)\/([a-z0-9-]+\.(?:webp|jpg|png))$/);
  return m && m[1] === slug ? path.join(dirOf(slug), m[2]) : null;
};

const cache = new Map(); // slug -> array (managed) or null (not managed)
function managed(slug) {
  if (!okSlug(slug)) return null;
  if (cache.has(slug)) return cache.get(slug);
  let list = null;
  try {
    list = JSON.parse(fs.readFileSync(listFile(slug), 'utf8')).filter(validSrc)
      .filter((src) => { const f = fileOfSrc(slug, src); return !src.startsWith('/media/produits/') || (f && fs.existsSync(f)); });
  } catch { list = null; }
  cache.set(slug, list);
  return list;
}
function save(slug, list) {
  fs.mkdirSync(dirOf(slug), { recursive: true });
  fs.writeFileSync(listFile(slug), JSON.stringify(list, null, 1));
  cache.set(slug, list);
}

// Pictures shipped with the site (not chosen by hand in the admin).
const isDefault = (img) => !img || img.startsWith('/static/img/photos/produits/') || img.startsWith('/static/img/products/');

/** Default photos (before any change in the admin). */
// With shipped photos, the original catalogue picture is no longer shown (unless it was chosen by
// hand in the admin); without any, it stays the product's only picture.
function defaults(p) {
  const extra = shipped.get(p.slug) || [];
  if (!extra.length) return p.image ? [p.image] : [];
  if (!isDefault(p.image)) return [p.image, ...extra];
  return extra;
}

/** All pictures of a product, the main one first. */
function photos(p) {
  return managed(p.slug) || defaults(p);
}
const cover = (p) => photos(p)[0] || '';

/** Add an uploaded photo (type already checked). Returns the new list. */
function add(p, buf, ext) {
  if (!okSlug(p.slug)) throw new Error('Produit invalide.');
  const list = photos(p).slice();
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}.${ext}`;
  fs.mkdirSync(dirOf(p.slug), { recursive: true });
  fs.writeFileSync(path.join(dirOf(p.slug), name), buf);
  list.push(`/media/produits/${p.slug}/${name}`);
  save(p.slug, list);
  return list;
}

/** Reorder or remove a photo: action = first | up | down | remove. Returns the new list. */
function update(p, src, action) {
  if (!okSlug(p.slug)) return photos(p);
  const list = photos(p).slice();
  const i = list.indexOf(src);
  if (i < 0) return list;
  if (action === 'first') list.unshift(list.splice(i, 1)[0]);
  if (action === 'up' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
  if (action === 'down' && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
  if (action === 'remove') {
    list.splice(i, 1);
    const f = fileOfSrc(p.slug, src);
    if (f) fs.rmSync(f, { force: true });
  }
  save(p.slug, list);
  return list;
}

/** Go back to the photos shipped with the site (uploaded files are deleted). */
function reset(p) {
  if (!okSlug(p.slug)) return;
  fs.rmSync(dirOf(p.slug), { recursive: true, force: true });
  cache.delete(p.slug);
}

/** The page address of a product changed: move its managed photos along. */
function rename(oldSlug, newSlug) {
  if (!okSlug(oldSlug) || !okSlug(newSlug) || oldSlug === newSlug || !fs.existsSync(dirOf(oldSlug)) || fs.existsSync(dirOf(newSlug))) return;
  const list = managed(oldSlug) || [];
  fs.renameSync(dirOf(oldSlug), dirOf(newSlug));
  save(newSlug, list.map((s) => s.replace(`/media/produits/${oldSlug}/`, `/media/produits/${newSlug}/`)));
  cache.delete(oldSlug);
}

const isManaged = (p) => !!managed(p.slug);

module.exports = { photos, cover, add, update, reset, rename, isManaged, W: 1200, H: 900 };
