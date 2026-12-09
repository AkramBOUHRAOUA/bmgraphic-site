'use strict';
// Realisaprint API client.
// - Every call is POST, x-www-form-urlencoded (PHP-style arrays: variables[VARTICLE_1_]=2).
// - The API allows ONE call every 15 seconds per IP and per function, so calls are
//   serialised per function through a queue, and results are cached in SQLite.
const crypto = require('crypto');
const config = require('../config');
const { db } = require('../db');
const mock = require('./mock');

const rp = config.realisaprint;

class RealisaprintError extends Error {
  constructor(message, data) {
    super(message);
    this.data = data;
  }
}

// ---------- form encoding ----------
function encodeForm(params) {
  const parts = [];
  const add = (k, v) => parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v == null ? '' : String(v)));
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (value && typeof value === 'object') {
      for (const [sub, subVal] of Object.entries(value)) add(`${key}[${sub}]`, subVal);
    } else if (typeof value === 'boolean') {
      add(key, value ? 'true' : 'false');
    } else {
      add(key, value);
    }
  }
  return parts.join('&');
}

// ---------- per-function queue ----------
// Two priorities per function: calls made for a customer waiting on a page go first, background
// work (catalogue checks, "from" prices, warm-up) only uses the free slots. Background code runs
// inside background(() => ...), so no API function needs an extra argument.
const { AsyncLocalStorage } = require('async_hooks');
const bgContext = new AsyncLocalStorage();
const background = (fn) => bgContext.run(true, fn);
const isBackground = () => bgContext.getStore() === true;

const queues = new Map(); // fn -> { last, high: [], low: [], active, starting }

function getQueue(fn) {
  let q = queues.get(fn);
  if (!q) {
    q = { last: 0, high: [], low: [], active: 0, starting: false };
    queues.set(fn, q);
  }
  return q;
}

function queueDepth(fn) {
  const q = queues.get(fn);
  return q ? q.high.length + q.low.length + q.active : 0;
}

// Up to `concurrency` calls of the same function run at once (1 in test mode, where Realisaprint
// allows one call per 15 s), and two calls never START less than minIntervalMs apart.
async function pump(q) {
  if (q.starting) return;
  q.starting = true;
  try {
    while ((q.high.length || q.low.length) && q.active < rp.concurrency) {
      const wait = q.last + rp.minIntervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      // Picked after the wait, so a customer who arrived meanwhile still goes first.
      const job = q.high.length ? q.high.shift() : q.low.shift();
      if (!job) break;
      q.active++;
      q.last = Date.now();
      Promise.resolve()
        .then(job.task)
        .then(job.resolve, job.reject)
        .finally(() => {
          q.active--;
          // With a single slot, the interval counts from the END of the previous call (test mode).
          if (rp.concurrency === 1) q.last = Date.now();
          pump(q);
        });
    }
  } finally {
    q.starting = false;
  }
}

function schedule(fn, task) {
  const q = getQueue(fn);
  return new Promise((resolve, reject) => {
    (isBackground() ? q.low : q.high).push({ task, resolve, reject });
    pump(q);
  });
}

/** Estimated seconds before a new customer call of `fn` would start (background work is skipped). */
function estimatedWait(fn, calls = 1) {
  const q = queues.get(fn);
  const interval = rp.mock ? 0 : rp.minIntervalMs / 1000;
  if (!q) return interval * (calls - 1);
  const sinceLast = (Date.now() - q.last) / 1000;
  const base = Math.max(0, interval - sinceLast);
  return Math.round(base + (interval * (q.high.length + q.active + calls - 1)) / rp.concurrency);
}

// ---------- cache ----------
function cacheGet(key) {
  const row = db.prepare('SELECT value, expires_at FROM cache WHERE key = ?').get(key);
  if (!row) return null;
  if (row.expires_at < Date.now()) return null;
  return JSON.parse(row.value);
}
function cacheGetStale(key) {
  const row = db.prepare('SELECT value FROM cache WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : null;
}
function cacheSet(key, value, hours = rp.cacheHours) {
  db.prepare('INSERT INTO cache(key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at')
    .run(key, JSON.stringify(value), Date.now() + hours * 3600 * 1000);
}
function hashKey(obj) {
  return crypto.createHash('sha1').update(JSON.stringify(obj)).digest('hex');
}

// ---------- raw call ----------
async function call(fn, params = {}) {
  if (rp.mock) return mock.handle(fn, params);
  if (!rp.shopId || !rp.apiKey) throw new RealisaprintError('Realisaprint API is not configured (REALISAPRINT_SHOP_ID / REALISAPRINT_API_KEY).');
  return schedule(fn, async () => {
    const body = encodeForm({ shop_id: rp.shopId, api_key: rp.apiKey, ...params });
    // Realisaprint counts the 15 s in whole seconds and sometimes still refuses a call made just
    // after: in that case wait a little more and try again (at most 2 retries).
    for (let attempt = 0; ; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 60000);
      let res;
      try {
        res = await fetch(`${rp.baseUrl}/${fn}`, {
          method: 'POST',
          // No "Accept: application/json": the Realisaprint server answers 406 Not Acceptable to it.
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: '*/*' },
          body,
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        if (/toutes les \d+ secondes/i.test(text) && attempt < 2) {
          await new Promise((r) => setTimeout(r, 5000));
          continue;
        }
        // Show the start of the answer to make problems easy to diagnose.
        throw new RealisaprintError(`Invalid response from Realisaprint (${res.status}): ${text.slice(0, 120).replace(/\s+/g, ' ')}`, { body: text.slice(0, 500), transient: true });
      }
      if (data && data.error) throw new RealisaprintError(String(data.error), data);
      return data;
    }
  });
}

// ---------- high level helpers ----------
async function cached(key, hours, loader) {
  const hit = cacheGet(key);
  if (hit) return hit;
  try {
    const value = await loader();
    cacheSet(key, value, hours);
    return value;
  } catch (err) {
    const stale = cacheGetStale(key); // better old data than nothing
    if (stale) return stale;
    throw err;
  }
}

const api = {
  RealisaprintError,
  background,
  estimatedWait,
  queueDepth,
  encodeForm,

  products: () => cached('products', rp.cacheHours, () => call('products')),
  productsForPrescript: () => cached('products_for_prescript', rp.cacheHours, () => call('products_for_prescript')),
  configurations: (product) => cached(`configurations:${product}`, rp.cacheHours, () => call('configurations', { product })),
  isoCountries: () => cached('iso_countries', 24 * 7, () => call('get_iso_countries')),

  showVariables: (product, stock, variables) =>
    cached(`show:${hashKey([product, stock, variables])}`, rp.cacheHours, () => call('show_variables', { product, stock, variables, retry: 1 })),

  /** save_configuration; errors (invalid config) are returned, not thrown, so the UI can show alerts. */
  async saveConfiguration(product, stock, variables) {
    const key = `save:${hashKey([product, stock, variables])}`;
    const hit = cacheGet(key);
    if (hit) return hit;
    try {
      const data = await call('save_configuration', { product, stock, variables });
      cacheSet(key, data, Math.min(rp.cacheHours, 12)); // codes "change regularly"
      return data;
    } catch (err) {
      if (err instanceof RealisaprintError && err.data && err.data.error) return { error: err.data.error, ...err.data };
      throw err;
    }
  },

  async getPrice(code, quantity, country = 'FR', textile = false) {
    const key = `price:${code}:${textile ? '-' : quantity}:${country}`;
    const hit = cacheGet(key);
    if (hit) return hit;
    try {
      const params = { code, country };
      if (!textile) params.quantity = quantity;
      const data = await call('get_price', params);
      cacheSet(key, data, Math.min(rp.cacheHours, 12));
      return data;
    } catch (err) {
      if (err instanceof RealisaprintError && err.data && err.data.error) return { error: err.data.error, ...err.data };
      throw err;
    }
  },

  configDetails: (code) => call('config_details', { code }),
  createOrder: (params) => call('create_order', params),
  getOrder: (params) => call('get_order', params),
  getProductFromUrl: (url) => call('get_product_from_url', { url }),
};

module.exports = api;
