'use strict';
// Catalogue categories: menu order, icon and illustration come from src/data/catalogue-rp.js.
// Categories created later in the admin get an icon from the rules below.
const fs = require('fs');
const path = require('path');
const { CATEGORIES } = require('../data/catalogue-rp');

const BY_NAME = new Map(CATEGORIES.map((c, i) => [c.name, { ...c, order: i }]));
const RULES = [
  [/flyer|d[ée]pliant|prospectus/i, 'flyer'],
  [/carte/i, 'card'],
  [/calendrier|agenda/i, 'calendar'],
  [/papeterie|enveloppe|t[êe]te de lettre/i, 'mail'],
  [/brochure|livre|catalogue|magazine/i, 'book'],
  [/affiche|poster/i, 'poster'],
  [/roll|stand|kak[ée]mono/i, 'rollup'],
  [/b[âa]che|banderole|grand format/i, 'banner'],
  [/drapeau|oriflamme|flag/i, 'flag'],
  [/panneau|signal|enseigne/i, 'sign'],
  [/plv|pr[ée]sentoir/i, 'display'],
  [/autocollant|sticker|[ée]tiquette|adh[ée]sif|vitrophanie/i, 'sticker'],
  [/textile|t-shirt|tee|flocage|v[êe]tement/i, 'shirt'],
  [/emballage|sac|packaging/i, 'package'],
  [/troph[ée]e|r[ée]compense/i, 'award'],
  [/restau|menu/i, 'menu-card'],
  [/objet|goodies|mug/i, 'mug'],
];

function catIcon(name) {
  const known = BY_NAME.get(name);
  if (known) return known.icon;
  for (const [re, icon] of RULES) if (re.test(name || '')) return icon;
  return 'grid';
}

// Category photos (public/img/photos/categories/<image>.webp) replace the drawn illustrations.
const PHOTO_DIR = path.join(__dirname, '..', '..', 'public', 'img', 'photos', 'categories');
const photos = new Set(fs.existsSync(PHOTO_DIR) ? fs.readdirSync(PHOTO_DIR) : []);

/** Photo or illustration of a category, or '' if none. A photo uploaded in Admin > Photos du site
 * comes first, unless defaultOnly is set. */
function catImage(name, defaultOnly) {
  const known = BY_NAME.get(name);
  if (!known) return '';
  const def = photos.has(`${known.image}.webp`) ? `/static/img/photos/categories/${known.image}.webp` : `/static/img/categories/${known.image}.svg`;
  return defaultOnly ? def : require('../services/site-images').img(`categorie-${known.image}`, def);
}

/** Sort key: known categories in menu order, new ones after them alphabetically. */
function catOrder(name) {
  const known = BY_NAME.get(name);
  return known ? known.order : 1000;
}

module.exports = { catIcon, catImage, catOrder };
