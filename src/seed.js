'use strict';
// Initial curated catalogue. Product/stock IDs checked against the shop's product list
// (API "products" + "configurations") on 2026-11-30.
const { db } = require('./db');
const full = require('./data/catalogue-rp');

const DEFAULTS = [
  { slug: 'cartes-de-visite', rp_product: 297, rp_stock: 1073, category: 'Cartes', title: 'Cartes de visite', subtitle: 'La première impression compte', image: '/static/img/products/cartes-de-visite-v2.svg',
    description: 'Des cartes de visite nettes et durables, imprimées en quadrichromie sur papier épais. Plusieurs finitions disponibles : mat, brillant, soft touch.', position: 1 },
  { slug: 'flyers', rp_product: 278, rp_stock: 988, category: 'Flyers et dépliants', title: 'Flyers & prospectus', subtitle: 'Du A6 au A4, recto ou recto verso', image: '/static/img/products/flyers-v2.svg',
    description: 'Idéals pour vos promotions, événements et distributions. Large choix de formats et de papiers.', position: 2 },
  { slug: 'baches', rp_product: 357, rp_stock: 1256, category: 'Bâches et banderoles', title: 'Bâches & banderoles', subtitle: 'Visibles de loin, résistantes aux intempéries', image: '/static/img/products/baches-v2.svg',
    description: 'Bâches PVC, mesh anti-vent ou tissu, sur mesure, avec œillets en option. Parfaites pour façades, chantiers et événements.', position: 3 },
  { slug: 'stickers', rp_product: 370, rp_stock: 1272, category: 'Autocollants', title: 'Stickers & autocollants', subtitle: 'Découpe droite ou à la forme', image: '/static/img/products/stickers-v2.svg',
    description: 'Autocollants papier ou vinyle, pour vos produits, vitrines et packagings.', position: 4 },
  { slug: 'roll-up', rp_product: 222, rp_stock: 814, category: 'Roll-up et stands', title: 'Roll-up', subtitle: 'Kakémono enrouleur prêt à poser', image: '/static/img/products/roll-up-v2.svg',
    description: 'Structure et visuel livrés ensemble, montage en 30 secondes. Idéal pour salons et points de vente.', position: 5 },
];

function run() {
  // Rename the categories of the first version to the new navigation names.
  const renames = [['cartes-de-visite', 'Papeterie', 'Cartes'], ['flyers', 'Papeterie', 'Flyers et dépliants'], ['baches', 'Grand format', 'Bâches et stands'], ['stickers', 'Adhésifs', 'Autocollants'], ['roll-up', 'Grand format', 'Bâches et stands']];
  for (const [slug, from, to] of renames) db.prepare('UPDATE catalogue SET category = ? WHERE slug = ? AND category = ?').run(to, slug, from);
  for (const p of DEFAULTS) db.prepare("UPDATE catalogue SET image = ? WHERE slug = ? AND image IN ('/static/img/products/' || slug || '.svg')").run(p.image, p.slug);
  // Replace the provisional Realisaprint IDs of the first version (they don't exist on the shop).
  const fixes = [['baches', 336, 1158, 357, 1256], ['stickers', 247, 1100, 370, 1272], ['roll-up', 410, 1300, 222, 814]];
  for (const [slug, op, os, np, ns] of fixes) {
    const r = db.prepare('UPDATE catalogue SET rp_product = ?, rp_stock = ?, from_ht = NULL, from_updated = NULL WHERE slug = ? AND rp_product = ? AND rp_stock = ?').run(np, ns, slug, op, os);
    if (r.changes) console.log(`[seed] ${slug}: IDs Realisaprint ${op}/${os} -> ${np}/${ns}`);
  }
  const count = db.prepare('SELECT COUNT(*) AS n FROM catalogue').get().n;
  if (count === 0) {
    const ins = db.prepare('INSERT INTO catalogue(slug, rp_product, rp_stock, category, title, subtitle, description, image, position, active, featured) VALUES (@slug, @rp_product, @rp_stock, @category, @title, @subtitle, @description, @image, @position, 1, 1)');
    for (const p of DEFAULTS) ins.run(p);
  }
  importFullCatalogue();
}

/**
 * One-time import of every Realisaprint product (src/data/catalogue-rp.js). Runs once per
 * version, so products the admin edits or deletes afterwards are left alone. New products start
 * hidden (available = 0) until the background check has calculated a price for them.
 */
function importFullCatalogue() {
  // Bump the version to import entries added to catalogue-rp.js (existing ones are never touched).
  const VERSION = 'catalogue-import-v2';
  if (db.prepare('SELECT value FROM counters WHERE name = ?').get(VERSION)) return;
  const tx = db.transaction(() => {
    // The 5 original products become the featured ones, in the new categories.
    for (const p of DEFAULTS) db.prepare("UPDATE catalogue SET featured = 1, category = ? WHERE slug = ? AND category IN ('Bâches et stands', ?)").run(p.category, p.slug, p.category);
    const exists = db.prepare('SELECT 1 FROM catalogue WHERE (rp_product = ? AND rp_stock = ?) OR slug = ?');
    const ins = db.prepare(`INSERT INTO catalogue(slug, rp_product, rp_stock, category, title, subtitle, description, image, position, active, available, featured)
      VALUES (@slug, @rp_product, @rp_stock, @category, @title, @subtitle, @description, @image, @position, 1, 0, 0)`);
    let added = 0;
    for (const e of full.entries()) {
      if (exists.get(e.rp_product, e.rp_stock, e.slug)) continue;
      ins.run(e);
      added++;
    }
    db.prepare('INSERT INTO counters(name, value) VALUES (?, 1)').run(VERSION);
    return added;
  });
  const added = tx();
  console.log(`[seed] catalogue complet : ${added} produits ajoutés (affichés dès que leur prix est vérifié)`);
}

module.exports = { run, DEFAULTS };
