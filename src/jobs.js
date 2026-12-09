'use strict';
// Background jobs: order status sync, cleanup, cache warm-up.
const config = require('./config');
const { db } = require('./db');
const rp = require('./realisaprint/client');
const orders = require('./services/orders');
const files = require('./services/files');
const quotes = require('./services/quotes');
const rpXml = require('./services/rp-xml');
const invoiceNinja = require('./services/invoiceninja');
const tiktok = require('./services/tiktok');

let started = false;

async function warmUp() {
  // Pre-load option lists so customers don't wait for them (calls are queued per function).
  // Featured and visible products first.
  const products = db.prepare('SELECT rp_product, MAX(featured) AS f, MAX(available) AS a FROM catalogue WHERE active = 1 GROUP BY rp_product ORDER BY f DESC, a DESC').all();
  await rp.background(async () => {
    for (const p of products) {
      try { await rp.configurations(p.rp_product); } catch (e) { console.error('[warmup]', p.rp_product, e.message); }
    }
  });
}

let fromRunning = false;
/** Refresh the "from" prices of the catalogue (one product at a time, API calls are queued). */
async function refreshFromPrices(force = false) {
  if (fromRunning) return;
  fromRunning = true;
  try {
    const maxAge = config.realisaprint.cacheHours * 3600 * 1000;
    // Featured products first, then the ones never checked, then the others.
    const rows = db.prepare('SELECT * FROM catalogue WHERE active = 1 ORDER BY featured DESC, (checked_at IS NULL) DESC, position').all()
      .filter((p) => force || !p.checked_at || !p.from_updated || Date.now() - p.from_updated > maxAge);
    let ok = 0;
    let hidden = 0;
    // A few products at a time: each API function has its own queue, so this keeps every
    // queue busy. All of it is background work, customers always go first.
    const next = () => rows.shift();
    const worker = async () => {
      for (let p = next(); p; p = next()) {
        try {
          await quotes.checkProduct(p);
          ok++;
        } catch (e) {
          if (quotes.isProductError(e)) {
            // Realisaprint refuses this product: hide it until a later check succeeds.
            db.prepare('UPDATE catalogue SET available = 0, checked_at = ?, check_error = ? WHERE id = ?').run(Date.now(), String(e.message).slice(0, 500), p.id);
            hidden++;
          }
          console.error('[check]', p.slug, e.message);
        }
      }
    };
    await rp.background(() => Promise.all([worker(), worker(), worker()]));
    console.log(`[check] terminé : ${ok} produits vérifiés, ${hidden} masqués`);
    await warmGrids();
  } finally { fromRunning = false; }
}

/** Price grids of the featured products, ready in the cache before the first customer asks. */
async function warmGrids() {
  const featured = db.prepare('SELECT * FROM catalogue WHERE active = 1 AND available = 1 AND featured = 1 ORDER BY position').all();
  for (const p of featured) {
    try { await rp.background(() => quotes.warmGrid(p)); } catch (e) { console.error('[grid]', p.slug, e.message); }
  }
  if (featured.length) console.log(`[grid] ${featured.length} grilles de prix préparées`);
}

/** Check one product now (after it was added or changed in the admin). */
function checkOne(id) {
  const p = db.prepare('SELECT * FROM catalogue WHERE id = ?').get(id);
  if (!p) return;
  rp.background(() => quotes.checkProduct(p)).catch((e) => {
    if (quotes.isProductError(e)) db.prepare('UPDATE catalogue SET available = 0, checked_at = ?, check_error = ? WHERE id = ?').run(Date.now(), String(e.message).slice(0, 500), id);
    console.error('[check]', p.slug, e.message);
  });
}

function start() {
  if (started || process.env.NO_JOBS) return;
  started = true;
  // The product check loads the option lists itself, so no separate warm-up is needed.
  setTimeout(() => refreshFromPrices().catch((e) => console.error('[check]', e.message)), 2000);
  setInterval(() => rp.background(() => orders.syncStatuses()).catch((e) => console.error('[sync]', e.message)), 30 * 60 * 1000).unref();
  // Previews of the TikTok videos shown on the home page.
  setTimeout(() => tiktok.refresh().catch((e) => console.error('[tiktok]', e.message)), 5 * 1000);
  setInterval(() => tiktok.refresh().catch((e) => console.error('[tiktok]', e.message)), 24 * 3600 * 1000).unref();
  // Invoices not yet copied into Invoice Ninja (it was down, or a retry after an error).
  setTimeout(() => invoiceNinja.syncPending().catch((e) => console.error('[invoiceninja]', e.message)), 20 * 1000);
  setInterval(() => invoiceNinja.syncPending().catch((e) => console.error('[invoiceninja]', e.message)), 15 * 60 * 1000).unref();
  // Realisaprint status files on the XML FTP account (faster than the get_order sync above).
  setInterval(() => rpXml.readFeedback().catch((e) => console.error('[xml]', e.message)), 5 * 60 * 1000).unref();
  setInterval(() => {
    try {
      files.purgeAbandoned();
      quotes.purgeOldQuotes();
      db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
      db.prepare('DELETE FROM cache WHERE expires_at < ?').run(Date.now() - 7 * 864e5);
    } catch (e) { console.error('[cleanup]', e.message); }
  }, 60 * 60 * 1000).unref();
  setInterval(() => refreshFromPrices().catch((e) => console.error('[check]', e.message)), config.realisaprint.cacheHours * 3600 * 1000).unref();
  // Grid prices are cached 12 h: prepare the featured ones again a little before they expire.
  setInterval(() => warmGrids().catch((e) => console.error('[grid]', e.message)), 11 * 3600 * 1000).unref();
}

module.exports = { start, warmGrids, warmUp, refreshFromPrices, checkOne, isRefreshing: () => fromRunning };
