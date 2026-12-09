'use strict';
// Price quotes run as background jobs because Realisaprint calls are queued (up to 15 s each in test mode).
// The browser starts a quote, then polls /api/quotes/:id until it is done.
const crypto = require('crypto');
const config = require('../config');
const { db } = require('../db');
const rp = require('../realisaprint/client');
const { retail } = require('../pricing');

// Realisaprint sometimes puts its own (supplier) prices and HTML in option labels, e.g.
// "Roll up Eco <b>- 27&euro;</b>". The customer must never see them: strip tags and prices.
const ENTITIES = { euro: '€', amp: '&', nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", laquo: '«', raquo: '»', deg: '°', sup2: '²', times: '×' };
const ACCENTS = { acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', cedil: '\u0327', tilde: '\u0303' };
function cleanText(value) {
  if (typeof value !== 'string') return value;
  return value
    .replace(/&([a-z])(acute|grave|circ|uml|cedil|tilde);/gi, (m, l, a) => (l + ACCENTS[a.toLowerCase()]).normalize('NFC'))
    .replace(/&(#\d+|[a-z0-9]+);/gi, (m, e) => (e[0] === '#' ? String.fromCharCode(Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m))
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\s(+-]*\d+(?:[ .,]\d+)*\s*(?:€|EUR\b|euros?\b)\s*(?:HT|TTC)?\s*\)?/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s*[-–:]\s*$/, '')
    .trim();
}
/** Clean { id: "text" } or { id: { value: "label" } }. */
function cleanMap(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) out[k] = v && typeof v === 'object' ? cleanMap(v) : cleanText(v);
  return out;
}

function getProduct(slug) {
  return db.prepare('SELECT * FROM catalogue WHERE slug = ? AND active = 1 AND available = 1').get(slug);
}

// Textile products (sizes) are priced without a quantity parameter.
const TEXTILE_PRODUCTS = new Set([264, 284]);
const isTextile = (rpProduct) => TEXTILE_PRODUCTS.has(Number(rpProduct));

function storedDefaults(product) {
  try { return product && product.defaults ? JSON.parse(product.defaults) : null; } catch { return null; }
}

/** Error that means "this product cannot be configured" (as opposed to a network or rate-limit problem). */
function productError(message) {
  return Object.assign(new Error(message), { productError: true });
}
function isProductError(err) {
  return !!(err && (err.productError || (err instanceof rp.RealisaprintError && err.data && err.data.error && !err.data.transient)));
}

/**
 * Load and normalise the option list of a catalogue product (cached for 24 h).
 * With applyDefaults, the valid defaults found by the background check (checkProduct) replace
 * Realisaprint's raw defaults, which often don't match the stock, and options that don't apply
 * to this stock are marked hidden.
 */
async function productOptions(product, { applyDefaults = true } = {}) {
  const conf = await rp.configurations(product.rp_product);
  const d = applyDefaults ? storedDefaults(product) : null;
  const vars = Object.entries(conf.variables || {})
    .map(([id, v]) => {
      const out = { id, ...v, name: cleanText(v.name), values: v.values && typeof v.values === 'object' ? cleanMap(v.values) : v.values, position: Number(v.position) || 0, area: String(v.area || '1') };
      out.default = selectKey(out, out.default);
      if (d) {
        if (d.vars && d.vars[id] !== undefined) out.default = d.vars[id];
        if (d.shown && d.shown[id] === false) out.hidden = true;
        if (d.values && d.values[id] && Object.keys(d.values[id]).length) out.values = d.values[id];
      }
      return out;
    })
    .filter((v) => v.type !== 'session')
    .sort((a, b) => (a.area === b.area ? a.position - b.position : a.area.localeCompare(b.area)));
  // BMGRAPHIC sells the Standard delay by default (cheapest); Express / Urgence are offered in the price grid.
  const dv = vars.find(isDelayVariable);
  if (dv) {
    const std = delayChoices(dv).find((d) => d.code === 'std');
    if (std) dv.default = std.key;
  }
  return { stocks: conf.stocks || {}, variables: vars };
}

// ---------- delays (production_time variable) ----------
const isDelayVariable = (v) => v.production_time === true || v.production_time === 'true';
const DELAY_CODES = [['std', /standard/i], ['xps', /express/i], ['urg', /urgen/i]];
/** The delay choices of a delay variable, Standard first: [{ key, label, code }]. */
function delayChoices(v) {
  const out = [];
  for (const [key, label] of Object.entries((v && v.values) || {})) {
    const found = DELAY_CODES.find(([, re]) => re.test(label));
    out.push({ key: String(key), label: String(label), code: found ? found[0] : key });
  }
  const rank = (d) => { const i = DELAY_CODES.findIndex(([c]) => c === d.code); return i < 0 ? 9 : i; };
  return out.sort((a, b) => rank(a) - rank(b));
}

/**
 * Estimated delivery date: manufacturing + delivery working days (weekends skipped), counted from
 * the next working day (files still have to be uploaded and checked), so it is never too optimistic.
 */
function deliveryDate(fab, liv, from = new Date()) {
  const d = new Date(from);
  let days = 1 + (Number(fab) || 0) + (Number(liv) || 0);
  while (days > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) days--;
  }
  return d.toISOString().slice(0, 10);
}

/** Realisaprint price + paid options (the BAT only when BMGRAPHIC asks for one). */
function supplierPrice(price) {
  let supplierHt = Number(price.price);
  const paidOptions = [];
  for (const o of Object.values(price.options || {})) {
    const isBat = /BAT/i.test(o.name || '');
    if (isBat && !config.realisaprint.controlFile) continue;
    supplierHt += Number(o.price) || 0;
    paidOptions.push(o.name);
  }
  return { supplierHt: Number(supplierHt.toFixed(2)), paidOptions };
}

/** Realisaprint's quantity table from save_configuration: { table: [n…], min: {std…}, max: {std…} }. */
function quantityTable(saved) {
  const q = (saved && saved.quantities) || {};
  const num = (x) => (Number.isFinite(Number(x)) && x !== '' && x !== null ? Number(x) : null);
  const table = Object.values(q.default_table && typeof q.default_table === 'object' ? q.default_table : {}).map(Number).filter((n) => n > 0);
  const bound = (o, code) => (o && typeof o === 'object' ? num(o[code]) : null);
  return { table, min: (code) => bound(q.min, code), max: (code) => bound(q.max, code) };
}

/** Text of the configuration without its quantity line (the grid shows the quantity). */
const detailsWithoutQuantity = (text) => String(text || '').split('\n').filter((l) => !/^\s*Quantit/i.test(l)).join('\n');

/** A starting value for a size field Realisaprint leaves empty (corrected later from its alerts). */
function guessNumber(v) {
  if (v.quantity === true || v.quantity === 'true') return String(v.default || 1);
  return '10';
}

/**
 * "La variable VARTICLE_4389_ ne peut pas avoir une valeur supérieure à 1000" -> set it to the limit.
 * Returns true if an option was changed.
 */
function applyLimitError(message, vars) {
  const m = /variable (VARTICLE_\d+_) ne peut pas avoir une valeur (sup[ée]rieure|inf[ée]rieure) [àa] ([\d.,]+)/i.exec(String(message || ''));
  if (!m) return false;
  const limit = String(Number(m[3].replace(',', '.')));
  if (String(vars[m[1]]) === limit) return false;
  vars[m[1]] = limit;
  return true;
}

/**
 * "La variable VARTICLE_19738_ ne peut pas avoir la valeur \"\"" -> pick another allowed value.
 * Returns true if an option was changed.
 */
function applyValueError(message, vars, options) {
  const m = /variable (VARTICLE_\d+_) ne peut pas avoir la valeur "([^"]*)"/i.exec(String(message || ''));
  if (!m) return false;
  const v = options.variables.find((x) => x.id === m[1]);
  if (!v) { delete vars[m[1]]; return true; }
  if (v.type === 'select' && v.values) {
    const next = Object.keys(v.values).find((k) => k !== '' && k !== m[2] && k !== String(vars[m[1]]));
    if (next === undefined) return false;
    vars[m[1]] = next;
    return true;
  }
  if (v.type === 'float' && String(vars[m[1]]) !== '1') { vars[m[1]] = '1'; return true; }
  return false;
}

/**
 * "Merci d'indiquer au moins une zone de personnalisation" (caps, textile): mark the first
 * placement option (front, back, side…) that is still set to "Sans". Returns true if changed.
 */
function applyZoneError(message, vars, options, allowed = {}) {
  if (!/zone de personnalisation|zone de marquage/i.test(String(message || ''))) return false;
  const NONE = /^(sans|aucun|aucune|-+|non)$/i;
  for (const v of options.variables) {
    if (v.readonly || v.type !== 'select' || !v.values) continue;
    if (!/^(avant|devant|face avant|c[oœ]ur|poitrine|arri[eè]re|dos|c[ôo]t[ée]|manche|zone)/i.test(v.name.trim())) continue;
    const values = allowed[v.id] && Object.keys(allowed[v.id]).length ? allowed[v.id] : v.values;
    const cur = String(vars[v.id] ?? v.default ?? '');
    if (!NONE.test(String(values[cur] || v.values[cur] || '').trim())) continue;
    const next = Object.keys(values).find((k) => k !== '' && !NONE.test(String(values[k]).trim()));
    if (next === undefined) continue;
    vars[v.id] = next;
    return true;
  }
  return false;
}

/** Realisaprint sometimes gives a select's default as its label ("Grand côté") instead of its key ("1"). */
function selectKey(v, value) {
  if (v.type !== 'select' || !v.values || typeof v.values !== 'object' || value === undefined || value === null) return value;
  if (Object.prototype.hasOwnProperty.call(v.values, String(value))) return value;
  const byLabel = Object.keys(v.values).find((k) => v.values[k] === value);
  return byLabel !== undefined ? byLabel : value;
}

/**
 * Turn a set of options into one Realisaprint accepts for this stock, with show_variables:
 * values that are not allowed are replaced by the first allowed one, and visible size fields
 * left empty get a value. Returns the fixed options and the last show_variables answer.
 */
async function fixVariables(product, options, input) {
  const vars = { ...input };
  let sv = null;
  for (let round = 0; round < 4; round++) {
    try {
      sv = await rp.showVariables(product.rp_product, product.rp_stock, vars);
    } catch (err) {
      // A value out of Realisaprint's limits: use the limit and ask again.
      if (err instanceof rp.RealisaprintError && (applyLimitError(err.message, vars) || applyValueError(err.message, vars, options))) { sv = null; continue; }
      throw err;
    }
    if (!sv || sv.error) break;
    let changed = false;
    // Realisaprint returns the configuration it corrected itself (updated_variables, current_values):
    // take those values for every option the customer can choose and that applies to this stock.
    for (const v of options.variables) {
      if (sv[v.id] === false) continue;
      const cur = sv.current_values ? sv.current_values[v.id] : undefined;
      // A size of 0 means "not filled in" (stickers): keep it empty so a size is chosen below.
      if (v.type === 'float' && Number(cur) === 0) continue;
      if (cur !== undefined && cur !== null && cur !== '' && String(vars[v.id]) !== String(cur)) { vars[v.id] = String(cur); changed = true; }
    }
    for (const [id, val] of Object.entries(sv.updated_variables || {})) {
      if (val !== null && val !== undefined && String(vars[id]) !== String(val)) { vars[id] = String(val); changed = true; }
    }
    for (const [id, vals] of Object.entries(sv.variable_values || {})) {
      const keys = Object.keys(vals || {}).filter((k) => k !== '');
      if (sv[id] === false || !keys.length) continue;
      if (vars[id] === undefined || !keys.includes(String(vars[id]))) { vars[id] = keys[0]; changed = true; }
    }
    for (const [id, inv] of Object.entries(sv.invalid_variables || {})) {
      const valid = Object.values((inv && inv.valid_values) || {}).map(String);
      if (valid.length && !valid.includes(String(vars[id]))) { vars[id] = valid[0]; changed = true; }
    }
    for (const v of options.variables) {
      if (v.readonly || sv[v.id] !== true || v.type !== 'float') continue;
      // Only sizes (height, width…) and the quantity need a value; other numbers may stay at 0.
      const isSize = /hauteur|largeur|longueur|dimension|diam[eè]tre|c[ôo]t[ée]|\(cm\)|\(mm\)/i.test(v.name);
      const isQty = v.quantity === true || v.quantity === 'true';
      if (!isSize && !isQty) continue;
      if (vars[v.id] === undefined || vars[v.id] === '' || Number(vars[v.id]) === 0) { vars[v.id] = guessNumber(v); changed = true; }
    }
    if (!changed) break;
  }
  return { vars, sv };
}

/** Use Realisaprint's alerts ("entre 10 et 500 cm", "minimum 2") to correct number fields. Returns true if something changed. */
function applyAlerts(options, vars, alerts) {
  let changed = false;
  for (const [id, msg] of Object.entries(alerts || {})) {
    const v = options.variables.find((x) => x.id === id);
    if (!v || v.type !== 'float') continue;
    const nums = String(msg).replace(/(\d) (\d{3})/g, '$1$2').match(/\d+(?:[.,]\d+)?/g);
    if (!nums) continue;
    const n = nums.map((x) => Number(x.replace(',', '.')));
    const target = /max|inf[ée]rieur|au plus/i.test(msg) && !/min|entre|sup[ée]rieur|au moins/i.test(msg) ? Math.min(...n) : n[0];
    if (Number.isFinite(target) && String(target) !== String(vars[id])) { vars[id] = String(target); changed = true; }
  }
  return changed;
}

/**
 * Keep only known variable ids with sane values. Read-only options are dropped unless
 * keepReadonly is set: they must come from Realisaprint (stored defaults), never from the browser.
 */
function sanitiseVariables(options, input, { keepReadonly = false } = {}) {
  const out = {};
  for (const v of options.variables) {
    if (v.readonly && !keepReadonly) continue;
    let val = input ? input[v.id] : undefined;
    if (val === undefined || val === null || val === '') {
      if (v.type === 'checkbox') val = '0';
      else continue;
    }
    val = String(val).slice(0, 100);
    if (v.type === 'float' && !/^\d+(?:[.,]\d+)?$/.test(val)) continue;
    if (v.type === 'float') val = val.replace(',', '.');
    if (v.type === 'select' && v.values && !Object.prototype.hasOwnProperty.call(v.values, val)) continue;
    out[v.id] = val;
  }
  return out;
}

function quantityVariable(options) {
  return options.variables.find((v) => v.quantity === true || v.quantity === 'true');
}

function startQuote(slug, rawVariables, rawQuantity) {
  const product = getProduct(slug);
  if (!product) throw new Error('Produit introuvable');
  const id = crypto.randomBytes(12).toString('hex');
  const request = { slug, variables: rawVariables || {}, quantity: rawQuantity };
  db.prepare('INSERT INTO quotes(id, created_at, slug, request, status) VALUES (?, ?, ?, ?, ?)').run(id, Date.now(), slug, JSON.stringify(request), 'queued');
  // Fire and forget: errors are stored on the quote row.
  runQuote(id, product, request).catch((err) => {
    db.prepare("UPDATE quotes SET status = 'error', error = ? WHERE id = ?").run(String(err.message || err), id);
  });
  return { id, wait: rp.estimatedWait('save_configuration') + rp.estimatedWait('get_price') };
}

async function runQuote(id, product, request) {
  const options = await productOptions(product);
  const variables = sanitiseVariables(options, request.variables);
  // Read-only options (set by Realisaprint for this stock) come from the stored defaults.
  const d = storedDefaults(product);
  if (d && d.vars) for (const v of options.variables) if (v.readonly && d.vars[v.id] !== undefined) variables[v.id] = String(d.vars[v.id]);
  const qVar = quantityVariable(options);
  let quantity = parseInt(request.quantity || (qVar && variables[qVar.id]) || (qVar && qVar.default) || '1', 10);
  if (!Number.isFinite(quantity) || quantity < 1) quantity = 1;
  if (qVar) variables[qVar.id] = String(quantity);
  const textile = isTextile(product.rp_product);
  const dv = options.variables.find(isDelayVariable);
  // Price grid (quantities x delays) like on Realisaprint, except for textile (priced size by size).
  if (dv && qVar && !textile) return runGrid(id, product, options, variables, qVar, quantity, dv);
  if (dv && variables[dv.id] === undefined && dv.default !== undefined) variables[dv.id] = String(dv.default);

  db.prepare("UPDATE quotes SET status = 'running' WHERE id = ?").run(id);
  let saved = await rp.saveConfiguration(product.rp_product, product.rp_stock, variables);
  if (saved.error && !Object.keys(saved.variable_alerts || {}).length) {
    // Generic refusal: some options don't fit this stock. Correct them once and retry.
    const fixed = await fixVariables(product, options, variables);
    if (qVar) fixed.vars[qVar.id] = String(quantity);
    const retry = await rp.saveConfiguration(product.rp_product, product.rp_stock, sanitiseVariables(options, fixed.vars, { keepReadonly: true }));
    if (!retry.error) { saved = retry; Object.assign(variables, sanitiseVariables(options, fixed.vars, { keepReadonly: true })); }
  }
  if (saved.error) {
    return finish(id, { ok: false, error: cleanText(saved.error), alerts: cleanMap(saved.variable_alerts || {}), variable_values: cleanMap(saved.variable_values || {}) });
  }
  if (textile) quantity = pieceCount(options, variables) || quantity;
  const price = await priceOf(saved.code, quantity, textile);
  if (price.error) {
    return finish(id, { ok: false, error: cleanText(price.error), alerts: cleanMap(price.variable_alerts || {}) });
  }
  const { supplierHt, paidOptions } = supplierPrice(price);
  const r = retail(supplierHt);
  return finish(id, {
    ok: true,
    slug: product.slug,
    title: product.title,
    rp_product: product.rp_product,
    rp_stock: product.rp_stock,
    variables,
    code: saved.code,
    quantity,
    details: cleanText(price.details || saved.details || ''),
    delai: price.delai || saved.delai || '',
    delai_fab: Number(price.delai_fab || saved.delai_fab || 0),
    delai_liv: Number(price.delai_liv || saved.delai_liv || 0),
    files: Object.values(saved.files || {}),
    has_files: saved.has_files !== false,
    template: price.template || saved.template || '',
    shown_variables: saved.shown_variables || {},
    variable_values: cleanMap(saved.variable_values || {}),
    alerts: cleanMap(saved.variable_alerts || {}),
    infos: cleanMap(saved.variable_infos || {}),
    descriptions: cleanMap(saved.variable_descriptions || {}),
    paid_options: paidOptions,
    supplier_ht: Number(supplierHt.toFixed(2)),
    retail_ht: r.ht,
    retail_vat: r.vat,
    retail_ttc: r.ttc,
  });
}

/** save_configuration for one delay, with the same one-time correction as the single quote. */
async function saveForDelay(product, options, variables, qVar, quantity, dv, key) {
  const vars = { ...variables, [dv.id]: key, [qVar.id]: String(quantity) };
  let saved = await rp.saveConfiguration(product.rp_product, product.rp_stock, vars);
  if (saved.error && !Object.keys(saved.variable_alerts || {}).length) {
    const fixed = await fixVariables(product, options, vars);
    fixed.vars[qVar.id] = String(quantity);
    fixed.vars[dv.id] = key;
    const clean = sanitiseVariables(options, fixed.vars, { keepReadonly: true });
    const retry = await rp.saveConfiguration(product.rp_product, product.rp_stock, clean);
    if (!retry.error) return { saved: retry, vars: clean };
  }
  return { saved, vars };
}

const GRID_ROWS = 10;

/** Rows of the grid: Realisaprint's quantity table around the quantity the customer asked for. */
function gridQuantities(tables, delays, requested) {
  let all = [...new Set(tables.flatMap((t) => t.table))].sort((a, b) => a - b);
  if (!all.length) all = [1, 2, 3, 5, 10, 20, 50, 100];
  const mins = delays.map((d) => d.min).filter((n) => n !== null);
  const maxs = delays.map((d) => d.max).filter((n) => n !== null);
  const lo = mins.length ? Math.min(...mins) : 1;
  const hi = maxs.length ? Math.max(...maxs) : Infinity;
  all = all.filter((n) => n >= lo && n <= hi);
  if (requested >= lo && requested <= hi && !all.includes(requested)) all.push(requested);
  all.sort((a, b) => a - b);
  if (all.length <= GRID_ROWS) return all;
  const i = Math.max(0, all.indexOf(requested));
  const start = Math.max(0, Math.min(i - 3, all.length - GRID_ROWS));
  return all.slice(start, start + GRID_ROWS);
}

async function runGrid(id, product, options, variables, qVar, quantity, dv) {
  // id = null: background warm-up, results only go to the API cache.
  if (id) db.prepare("UPDATE quotes SET status = 'running' WHERE id = ?").run(id);
  const choices = delayChoices(dv);
  // 1. One configuration code per delay (calls run side by side through the API queue).
  const saves = await Promise.all(choices.map((c) => saveForDelay(product, options, variables, qVar, quantity, dv, c.key)));
  const okIdx = saves.map((s, i) => (s.saved.error ? -1 : i)).filter((i) => i >= 0);
  if (!okIdx.length) {
    const s = saves[0].saved;
    return finish(id, { ok: false, error: cleanText(s.error), alerts: cleanMap(s.variable_alerts || {}), variable_values: cleanMap(s.variable_values || {}) });
  }
  const base = saves[okIdx[0]];
  const tables = saves.map((s) => quantityTable(s.saved));
  const delays = choices.map((c, i) => ({
    key: c.key, label: c.label, code: c.code,
    ok: !saves[i].saved.error,
    min: saves[i].saved.error ? null : tables[i].min(c.code),
    max: saves[i].saved.error ? null : tables[i].max(c.code),
  }));
  const quantities = gridQuantities(tables.filter((t, i) => delays[i].ok), delays.filter((d) => d.ok), quantity);
  const variablesOut = { ...base.vars };
  delete variablesOut[dv.id];
  const result = {
    ok: true,
    grid: true,
    slug: product.slug,
    title: product.title,
    requested: quantity,
    default_delay: choices[0].key,
    delays: delays.map(({ key, label, code, ok }) => ({ key, label, code, ok })),
    quantities,
    cells: Object.fromEntries(delays.map((d) => [d.key, {}])),
    details: cleanText(detailsWithoutQuantity(base.saved.details || '')),
    files: Object.values(base.saved.files || {}),
    template: base.saved.template || '',
    shown_variables: base.saved.shown_variables || {},
    variable_values: cleanMap(base.saved.variable_values || {}),
    alerts: cleanMap(base.saved.variable_alerts || {}),
    infos: cleanMap(base.saved.variable_infos || {}),
    variables: variablesOut,
  };
  const save = () => id && db.prepare('UPDATE quotes SET result = ? WHERE id = ?').run(JSON.stringify(result), id);
  save();
  // 2. One price per cell; every finished cell is shown at once (the browser polls).
  const jobs = [];
  delays.forEach((d, i) => {
    if (!d.ok) return;
    for (const qty of quantities) {
      if ((d.min !== null && qty < d.min) || (d.max !== null && qty > d.max)) continue;
      jobs.push(rp.getPrice(saves[i].saved.code, qty, 'FR', false).then((price) => {
        if (price.error || !(Number(price.price) > 0)) { result.cells[d.key][qty] = { error: true }; return; }
        const { supplierHt } = supplierPrice(price);
        const r = retail(supplierHt);
        result.cells[d.key][qty] = {
          ht: r.ht, ttc: r.ttc, vat: r.vat,
          fab: Number(price.delai_fab || 0), liv: Number(price.delai_liv || 0),
          date: deliveryDate(price.delai_fab, price.delai_liv),
        };
        save();
      }).catch(() => { result.cells[d.key][qty] = { error: true }; }));
    }
  });
  await Promise.all(jobs);
  return finish(id, result);
}

/**
 * Pre-compute the price grid of a product with the options a customer sees first (the values the
 * product page pre-fills), so the first customer gets it at once from the cache.
 */
async function warmGrid(product) {
  const options = await productOptions(product);
  const dv = options.variables.find(isDelayVariable);
  const qVar = quantityVariable(options);
  if (!dv || !qVar || isTextile(product.rp_product)) return null;
  const form = {};
  for (const v of options.variables) {
    if (v.readonly || v.hidden || v === dv) continue;
    if (v.type === 'checkbox') form[v.id] = String(v.default) !== '0' && v.default ? Object.keys(v.values || { 1: 1 })[0] : '0';
    else form[v.id] = v.default == null ? '' : String(v.default);
  }
  return runQuote(null, product, { variables: form, quantity: form[qVar.id] });
}

/**
 * Turn the cell the customer clicked into a cart line. The configuration is saved again with the
 * exact delay and quantity, and priced again, so the cart never relies on a number from the browser.
 */
async function gridItem(quote, delayKey, qty) {
  const r = quote && quote.result;
  if (!r || !r.ok || !r.grid) throw new Error('Tarif introuvable');
  const delay = r.delays.find((d) => d.key === String(delayKey) && d.ok);
  qty = parseInt(qty, 10);
  if (!delay || !r.quantities.includes(qty)) throw new Error('Choix invalide');
  const cell = r.cells[delay.key] && r.cells[delay.key][qty];
  if (!cell || cell.error) throw new Error('Ce tarif n\'est pas disponible');
  const product = getProduct(r.slug);
  if (!product) throw new Error('Produit indisponible');
  const options = await productOptions(product);
  const dv = options.variables.find(isDelayVariable);
  const qVar = quantityVariable(options);
  const vars = sanitiseVariables(options, { ...r.variables, [dv.id]: delay.key, [qVar.id]: String(qty) }, { keepReadonly: true });
  const saved = await rp.saveConfiguration(product.rp_product, product.rp_stock, vars);
  if (saved.error) throw new Error(cleanText(saved.error));
  const price = await rp.getPrice(saved.code, qty, 'FR', false);
  if (price.error || !(Number(price.price) > 0)) throw new Error(cleanText(price.error || 'Prix indisponible'));
  const { supplierHt } = supplierPrice(price);
  const retailPrice = retail(supplierHt);
  return {
    slug: product.slug, title: product.title, rp_product: product.rp_product, rp_stock: product.rp_stock, variables: vars,
    code: saved.code, quantity: qty, details: cleanText(price.details || saved.details || ''),
    delai: price.delai || delay.label, delai_fab: Number(price.delai_fab || 0), delai_liv: Number(price.delai_liv || 0),
    files: Object.values(saved.files || {}), template: price.template || saved.template || '',
    supplier_ht: supplierHt, retail_ht: retailPrice.ht,
    changed: Math.abs(retailPrice.ht - cell.ht) > 0.01,
  };
}

function finish(id, result) {
  if (!id) return result;
  db.prepare("UPDATE quotes SET status = 'done', result = ? WHERE id = ?").run(JSON.stringify(result), id);
  return result;
}

function getQuote(id) {
  const row = db.prepare('SELECT * FROM quotes WHERE id = ?').get(id);
  if (!row) return null;
  return { id: row.id, status: row.status, error: row.error, result: row.result ? JSON.parse(row.result) : null, created_at: row.created_at };
}

// Piece counts of textile products: one field per size, or a single "Quantité" for one-size items (caps).
const PIECE_NAME = /^(quantit|(taille\s*)?(xxs|xs|s|m|l|xl|xxl|\dxl|\d|unique)$)/i;
function pieceCount(options, vars) {
  return options.variables
    .filter((v) => !v.readonly && v.type === 'float' && !/_dispo|marquage/i.test(v.name) && PIECE_NAME.test(v.name.trim()))
    .reduce((sum, v) => sum + (Number(vars[v.id]) || 0), 0);
}

/**
 * Price of a code. Textile is priced without a quantity (it is in the sizes), but for some items
 * (one-size caps) Realisaprint still asks for one: then the number of pieces is sent.
 */
async function priceOf(code, quantity, textile) {
  const price = await rp.getPrice(code, quantity, 'FR', textile);
  if (textile && price.error && /quantity/i.test(String(price.error))) return rp.getPrice(code, quantity, 'FR', false);
  return price;
}

/** Sizes (height, width…) shown for this configuration. */
function sizeVariables(options, sv) {
  return options.variables.filter((v) => !v.readonly && v.type === 'float' && (!sv || sv[v.id] !== false)
    && /hauteur|largeur|longueur|\(cm\)/i.test(v.name) && !(v.quantity === true || v.quantity === 'true'));
}

/**
 * Last tries when Realisaprint still refuses the product's default configuration (only used by the
 * background check; every try is a save_configuration, never an order). In order:
 * 1. Realisaprint's own raw defaults; 2. minimum sizes read in its messages ("5 x 42cm");
 * 3. textile: one marking zone and 10 pieces; 4. one option changed at a time.
 * Returns { vars, saved, quantity } for the first configuration accepted, or null.
 */
async function rescueConfiguration(product, options, { start, vars, sv, saved, qVar, quantity }) {
  const ro = { keepReadonly: true };
  const save = (v) => rp.saveConfiguration(product.rp_product, product.rp_stock, sanitiseVariables(options, v, ro));
  const accept = async (candidates) => {
    const results = await Promise.all(candidates.map(async ([v, qty]) => ({ v, qty, s: await save(v) })));
    const ok = results.find((r) => !r.s.error);
    return ok ? { vars: ok.v, saved: ok.s, quantity: ok.qty || quantity } : null;
  };
  const allowed = (sv && sv.variable_values) || {};
  const messages = `${saved.error || ''} ${Object.values(saved.variable_alerts || {}).join(' ')}`;

  // 1. Raw defaults
  let r = await accept([[{ ...start, ...(qVar ? { [qVar.id]: String(quantity) } : {}) }]]);
  if (r) return r;

  // 2. Sizes: "La taille minimale est de 5 x 42cm", "Le format minimum est de 30 x 100cm", or empty sizes
  const sizes = sizeVariables(options, sv);
  if (sizes.length) {
    const pair = /(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)\s*cm/i.exec(messages);
    const values = pair ? [String(Math.ceil(Math.max(Number(pair[1].replace(',', '.')), Number(pair[2].replace(',', '.')))))] : [];
    values.push('10', '30', '100');
    r = await accept([...new Set(values)].map((val) => [{ ...vars, ...Object.fromEntries(sizes.map((v) => [v.id, val])) }]));
    if (r) return r;
  }

  // 3. Textile (caps…): a marking zone and 10 pieces, in one size or as "quantité" for one-size items
  if (isTextile(product.rp_product)) {
    const zoned = { ...vars };
    applyZoneError('zone de personnalisation', zoned, options, allowed);
    // Every size field is reset (hidden ones too: a size left at 1 makes Realisaprint refuse one-size caps).
    const allPieces = options.variables.filter((v) => !v.readonly && v.type === 'float'
      && !/_dispo|marquage/i.test(v.name) && (/^quantit/i.test(v.name) || /^(taille\s*)?(xxs|xs|s|m|l|xl|xxl|\dxl|\d|unique)$/i.test(v.name.trim())));
    const pieces = allPieces.filter((v) => !sv || sv[v.id] !== false || /^quantit/i.test(v.name));
    const avail = (v) => { const d = options.variables.find((x) => x.name === `Taille_${v.name.replace(/^taille\s*/i, '').trim()}_dispo`); return !d || !sv || Number((sv.current_values || {})[d.id] ?? 1) !== -1; };
    const ordered = [...pieces.filter((v) => /^quantit/i.test(v.name)), ...pieces.filter((v) => !/^quantit/i.test(v.name) && avail(v))];
    r = await accept(ordered.slice(0, 8).map((p) => [{ ...zoned, ...Object.fromEntries(allPieces.map((v) => [v.id, v === p ? '10' : '0'])) }, 10]));
    if (r) return r;
  }

  // 4. One option changed at a time (up to 48 tries, side by side)
  const tries = [];
  for (const v of options.variables) {
    if (v.readonly || (sv && sv[v.id] === false) || isDelayVariable(v) || v.type !== 'select') continue;
    const keys = Object.keys(allowed[v.id] || v.values || {}).filter((k) => k !== '' && k !== String(vars[v.id])).slice(0, 6);
    for (const k of keys) tries.push([{ ...vars, [v.id]: k }]);
  }
  return accept(tries.slice(0, 48));
}

/**
 * Background check of a catalogue product: find options Realisaprint accepts for this stock,
 * calculate the "from" price (smallest quantity) and store both. A product is shown to customers
 * only once this succeeds (available = 1). Throws on failure; see jobs.refreshFromPrices.
 */
async function checkProduct(product) {
  const options = await productOptions(product, { applyDefaults: false });
  const start = {};
  for (const v of options.variables) {
    if (v.readonly || v.default === undefined || v.default === null || v.default === '') continue;
    start[v.id] = String(selectKey(v, v.default));
  }
  if (isTextile(product.rp_product)) {
    // Textile is ordered size by size: price one piece in size M (or the first size offered).
    const sizes = options.variables.filter((v) => v.type === 'float' && !v.readonly && !(v.quantity === true || v.quantity === 'true'));
    const m = sizes.find((v) => /^(taille\s*)?m$/i.test(v.name.trim())) || sizes[0];
    if (m) start[m.id] = '1';
  }
  const qVar = quantityVariable(options);
  let quantity = parseInt((qVar && qVar.default) || '1', 10);
  if (qVar && qVar.type === 'select' && qVar.values) {
    const nums = Object.keys(qVar.values).map(Number).filter((n) => n > 0);
    if (nums.length) quantity = Math.min(...nums);
  }
  if (!Number.isFinite(quantity) || quantity < 1) quantity = 1;
  if (qVar) start[qVar.id] = String(quantity);

  let { vars, sv } = await fixVariables(product, options, start);
  if (qVar) vars[qVar.id] = String(quantity);
  const ro = { keepReadonly: true };
  let saved = await rp.saveConfiguration(product.rp_product, product.rp_stock, sanitiseVariables(options, vars, ro));
  const alertText = `${saved.error || ''} ${Object.values(saved.variable_alerts || {}).join(' ')}`;
  if (saved.error && (applyAlerts(options, vars, saved.variable_alerts) | applyLimitError(saved.error, vars) | applyValueError(saved.error, vars, options) | applyZoneError(alertText, vars, options, (sv && sv.variable_values) || {}))) {
    const corrected = { ...vars };
    ({ vars, sv } = await fixVariables(product, options, vars));
    saved = await rp.saveConfiguration(product.rp_product, product.rp_stock, sanitiseVariables(options, vars, ro));
    if (saved.error) {
      // fixVariables may put back a value Realisaprint itself suggested (e.g. "Avant: Sans"): try the corrections as they were.
      const direct = await rp.saveConfiguration(product.rp_product, product.rp_stock, sanitiseVariables(options, corrected, ro));
      if (!direct.error) { saved = direct; vars = corrected; }
    }
  }
  if (saved.error) {
    const rescue = await rescueConfiguration(product, options, { start, vars, sv, saved, qVar, quantity });
    if (rescue) ({ vars, saved, quantity } = rescue);
  }
  if (saved.error) throw productError(cleanText(saved.error) + (Object.keys(saved.variable_alerts || {}).length ? ` (${Object.values(cleanMap(saved.variable_alerts)).join(' ; ')})` : ''));
  if (qVar && saved.current_variables && saved.current_variables[qVar.id]) quantity = parseInt(saved.current_variables[qVar.id], 10) || quantity;
  if (isTextile(product.rp_product)) quantity = pieceCount(options, vars) || quantity;
  const price = await priceOf(saved.code, quantity, isTextile(product.rp_product));
  if (price.error) throw productError(cleanText(price.error));
  const r = retail(Number(price.price));
  const shown = {};
  if (sv) for (const v of options.variables) if (typeof sv[v.id] === 'boolean') shown[v.id] = sv[v.id];
  const defaults = { vars: sanitiseVariables(options, vars, ro), shown, values: cleanMap((sv && sv.variable_values) || {}) };
  db.prepare('UPDATE catalogue SET from_ht = ?, from_qty = ?, from_updated = ?, available = 1, checked_at = ?, check_error = NULL, defaults = ? WHERE id = ?')
    .run(r.ht, quantity, Date.now(), Date.now(), JSON.stringify(defaults), product.id);
  return { ht: r.ht, quantity };
}

function purgeOldQuotes() {
  db.prepare('DELETE FROM quotes WHERE created_at < ?').run(Date.now() - 3 * 24 * 3600 * 1000);
}

module.exports = { warmGrid, gridItem, deliveryDate, delayChoices, isDelayVariable, cleanText, checkProduct, computeFromPrice: checkProduct, isProductError, isTextile, productOptions, startQuote, getQuote, getProduct, purgeOldQuotes, sanitiseVariables };
