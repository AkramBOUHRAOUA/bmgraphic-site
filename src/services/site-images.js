'use strict';
// Every place of the site where a picture can be changed from the admin (Admin > Photos du site).
// A replaced picture is stored in data/media/site/<key>.<ext> (kept across deployments, like the
// logo); without one, the default picture shipped with the site is used.
const fs = require('fs');
const path = require('path');
const config = require('../config');

const dir = path.join(config.dataDir, 'media', 'site');
fs.mkdirSync(dir, { recursive: true });
const EXTS = ['webp', 'jpg', 'png', 'svg'];

/** Fixed places. w/h = recommended size in pixels. */
const FIXED = [
  { key: 'services-competences-clair', group: 'Page Services', label: 'Domaines de compétences (thème clair)', where: '/services', def: '/static/img/illus/competences-clair.webp', w: 1400, h: 933, note: 'Illustration sur fond clair.' },
  { key: 'services-competences-fonce', group: 'Page Services', label: 'Domaines de compétences (thème sombre)', where: '/services', def: '/static/img/illus/competences-fonce.webp', w: 1400, h: 933, note: 'Même image, version pour fond sombre.' },
  { key: 'services-flocage', group: 'Page Services', label: 'Flocage et sérigraphie', where: '/services#flocage', def: '/static/img/illus/flocage-atelier.svg', w: 1280, h: 960, note: 'Format 4:3. Évitez les fonds transparents sombres : invisibles en mode nuit.' },
  { key: 'partage', group: 'Partage sur les réseaux', label: 'Image de partage (Facebook, WhatsApp…)', where: '/', def: '/static/img/og-cover.png', w: 1200, h: 630, note: 'Image affichée quand on partage un lien du site. JPG ou PNG (pas de SVG ni WebP).', formats: ['jpg', 'png'] },
];

const fileOf = (key) => {
  for (const e of EXTS) {
    const f = path.join(dir, `${key}.${e}`);
    if (fs.existsSync(f)) return f;
  }
  return null;
};
const urlOf = (f) => `/media/site/${path.basename(f)}?v=${Math.floor(fs.statSync(f).mtimeMs / 1000).toString(36)}`;

/** URL of a picture: the one uploaded in the admin, otherwise the default. */
function img(key, def) {
  const f = fileOf(key);
  if (f) return urlOf(f);
  if (def !== undefined) return def;
  const slot = FIXED.find((s) => s.key === key);
  return slot ? slot.def : '';
}

/** All places, grouped, for the admin page. */
function slots() {
  const { CATEGORIES } = require('../data/catalogue-rp');
  const { catImage } = require('../util/categories');
  const tiktok = require('./tiktok');
  const list = FIXED.slice();
  CATEGORIES.forEach((c) => list.push({
    key: `categorie-${c.image}`, group: 'Photos des catégories', label: c.name, where: `/produits?categorie=${encodeURIComponent(c.name)}`,
    def: catImage(c.name, true), w: 1200, h: 900, note: 'Format 4:3, affichée sur l\'accueil, le menu et en tête de la catégorie.',
  }));
  tiktok.videos().forEach((v, i) => list.push({
    key: `tiktok-${v.id}`, group: 'Couvertures des vidéos TikTok', label: `Vidéo en position ${i + 1}${v.title ? ` : ${v.title.slice(0, 50)}` : ''}`, where: v.url,
    def: tiktok.autoCover(v.id) || '', w: 720, h: 1280, note: 'Format portrait 9:16 (une capture d\'écran de la vidéo convient).',
  }));
  return list.map((s) => {
    const f = fileOf(s.key);
    return { ...s, custom: !!f, url: f ? urlOf(f) : s.def, size: f ? imageSize(f) : null };
  });
}

/** Width and height of a PNG, JPEG, WebP or SVG file (null if unknown). */
function imageSize(file) {
  let b;
  try { b = fs.readFileSync(file); } catch { return null; }
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      const len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      i += 2 + len;
    }
    return null;
  }
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const t = b.toString('ascii', 12, 16);
    if (t === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (t === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (t === 'VP8L') { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 }; }
    return null;
  }
  const s = b.toString('utf8', 0, Math.min(b.length, 4000));
  const vb = s.match(/viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/);
  return vb ? { w: Math.round(+vb[1]), h: Math.round(+vb[2]), vector: true } : null;
}

/** Detect the real type from the bytes (the file name is not trusted). */
function sniff(buf) {
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  const head = buf.toString('utf8', 0, 1000).trim();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)) return 'svg';
  return null;
}

/** An SVG must not carry scripts or external content. */
function safeSvg(text) {
  return !/<script|<foreignObject|\bon[a-z]+\s*=|javascript:|<iframe|<embed|<object|xlink:href\s*=\s*["']https?:|href\s*=\s*["']https?:/i.test(text);
}

/** Store an uploaded file for a place. Returns { ok, error, size }. */
function save(key, tmpPath) {
  const slot = slots().find((s) => s.key === key);
  if (!slot) return { ok: false, error: 'Emplacement inconnu.' };
  const buf = fs.readFileSync(tmpPath);
  const ext = sniff(buf);
  const allowed = slot.formats || EXTS;
  if (!ext || !allowed.includes(ext)) return { ok: false, error: `Format refusé. Formats acceptés ici : ${allowed.map((e) => e.toUpperCase()).join(', ')}.` };
  if (ext === 'svg' && !safeSvg(buf.toString('utf8'))) return { ok: false, error: 'Ce SVG contient du code ou des liens externes : refusé par sécurité.' };
  remove(key);
  const dest = path.join(dir, `${key}.${ext}`);
  fs.writeFileSync(dest, buf);
  return { ok: true, size: imageSize(dest), slot };
}

function remove(key) {
  if (!/^[a-z0-9-]+$/.test(key)) return;
  for (const e of EXTS) fs.rmSync(path.join(dir, `${key}.${e}`), { force: true });
}

module.exports = { img, slots, save, remove, imageSize, sniff, safeSvg, dir };
