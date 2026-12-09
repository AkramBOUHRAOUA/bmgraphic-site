'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { db } = require('../db');
const rp = require('../realisaprint/client');
const quotes = require('../services/quotes');
const files = require('../services/files');
const orders = require('../services/orders');
const mailer = require('../services/mailer');
const { provider } = require('../payments');
const { totals } = require('../pricing');
const { simplePdf } = require('../util/pdf');

const router = express.Router();

const upload = multer({ dest: files.TMP_ROOT, limits: { fileSize: config.uploads.maxFileMb * 1024 * 1024, files: 1 } });
const quoteLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop de demandes, merci de patienter quelques minutes.' } });
const formLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

// ---------- protection of the disk against mass uploads ----------
function wantsJson(req) { return !!(req.get('accept') && req.get('accept').includes('application/json')); }
function uploadRefused(req, res, status, message) {
  if (wantsJson(req)) return res.status(status).json({ error: message });
  flash(req, 'error', message);
  return res.redirect('/panier');
}
const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: config.uploads.maxUploadsPerHour, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => uploadRefused(req, res, 429, 'Trop de fichiers envoyés en peu de temps. Merci de réessayer dans une heure ou de nous contacter.'),
});
let lowDiskAlertAt = 0;
/** Refuse uploads before writing anything when the disk is nearly full (and warn the admin, once an hour). */
function diskGuard(req, res, next) {
  let freeGb = Infinity;
  try {
    const st = fs.statfsSync(config.dataDir);
    freeGb = (st.bavail * st.bsize) / 1024 ** 3;
  } catch { /* statfs unavailable: do not block */ }
  if (freeGb >= config.uploads.minFreeDiskGb) return next();
  if (Date.now() - lowDiskAlertAt > 3600 * 1000) {
    lowDiskAlertAt = Date.now();
    mailer.toAdmin('Disque du serveur presque plein', `Il reste ${freeGb.toFixed(1)} Go libres : les dépôts de fichiers des clients sont refusés tant qu'il reste moins de ${config.uploads.minFreeDiskGb} Go.`).catch(() => {});
  }
  return uploadRefused(req, res, 503, 'Le dépôt de fichiers est momentanément indisponible. Merci de réessayer plus tard ou de nous contacter.');
}
/** Bytes of print files already stored for this cart. */
function cartBytes(c) {
  return db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM files WHERE owner = ?').get(c.owner).n;
}

function cart(req) {
  if (!req.session.cart) req.session.cart = { owner: `cart-${files.newKey()}`, items: [] };
  return req.session.cart;
}
function flash(req, type, message) { req.session.flash = { type, message }; }
function cartItemsWithFiles(c) {
  return c.items.map((i) => {
    const up = files.filesFor(c.owner, i.key);
    const missing = (i.files || []).filter((_, idx) => !up.find((u) => u.spec_index === idx)).length;
    return { ...i, uploaded: up, missing };
  });
}

// ---------- pages ----------
const VISIBLE = 'active = 1 AND available = 1';

router.get('/', (req, res) => {
  // Featured products first, completed with other products so the section is never empty.
  const products = db.prepare(`SELECT * FROM catalogue WHERE ${VISIBLE} ORDER BY featured DESC, position, title LIMIT 8`).all();
  res.render('home', { title: 'Impression en ligne et agence de communication', seoTitle: 'BMGRAPHIC – Imprimerie en ligne & agence de communication à Marseille', products, videos: require('../services/tiktok').isVisible() ? require('../services/tiktok').videos() : [], gallery: require('../services/gallery').photos() });
});

router.get('/produits', (req, res) => {
  const cat = String(req.query.categorie || '').slice(0, 60);
  const q = String(req.query.q || '').trim().slice(0, 60);
  let products = db.prepare(`SELECT * FROM catalogue WHERE ${VISIBLE} ORDER BY position, title`).all();
  if (cat) products = products.filter((p) => p.category === cat);
  if (q) {
    const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const words = norm(q).split(/\s+/).filter(Boolean).map((w) => w.replace(/s$/, ''));
    products = products.filter((p) => {
      const hay = norm(`${p.title} ${p.subtitle} ${p.category} ${p.description}`);
      return words.every((w) => hay.includes(w));
    });
  }
  res.locals.currentCategoryName = cat;
  const title = q ? `Résultats pour « ${q} »` : cat || 'Tous nos produits';
  // Without a filter, show the catalogue category by category (a few products each).
  const groups = !cat && !q ? res.locals.categories.map((c) => ({ ...c, products: products.filter((p) => p.category === c.name) })).filter((g) => g.products.length) : null;
  const count = products.length;
  const description = q ? '' : cat
    ? `${cat} sur mesure : ${count} produit${count > 1 ? 's' : ''} à configurer en ligne chez BMGRAPHIC, imprimerie à Marseille. Prix en direct, livraison incluse partout en France.`
    : `Plus de ${Math.floor(count / 10) * 10} produits imprimés à configurer en ligne : cartes de visite, flyers, brochures, bâches, roll-up, stickers, textile, objets publicitaires. Livraison incluse.`;
  const canonicalPath = cat ? `/produits?categorie=${encodeURIComponent(cat)}` : '/produits';
  res.render('catalogue', { title, products, groups, currentCategory: cat, q, description, canonicalPath, noindex: !!q });
});

router.get('/produits/:slug', async (req, res, next) => {
  const product = quotes.getProduct(req.params.slug);
  if (!product) return next();
  let options = null;
  let unavailable = false;
  try {
    options = await quotes.productOptions(product);
  } catch (err) {
    console.error('[product]', product.slug, err.message);
    unavailable = true;
  }
  res.locals.currentCategoryName = product.category || '';
  res.render('product', { title: product.title, product, options, unavailable, description: product.description });
});

router.get('/preparer-vos-fichiers', (req, res) => res.render('guide', { title: 'Préparer vos fichiers', description: 'Comment préparer un fichier prêt à imprimer : format PDF, fonds perdus, marges de sécurité, résolution, couleurs CMJN. Gabarits fournis pour chaque produit.' }));
router.get('/services', (req, res) => res.render('services', { title: 'Nos services d\'agence', description: 'Identité visuelle, design print et web, illustration, covering, photo, vidéo, 3D, flocage et sérigraphie : l\'agence BMGRAPHIC à Marseille.' }));
router.get('/a-propos', (req, res) => res.render('about', { title: 'À propos', description: 'BMGRAPHIC, agence de communication et imprimerie à Marseille : un collectif créatif et stratégique, obsédé par les résultats.' }));

// ---------- quotes (AJAX) ----------
router.post('/api/quotes', quoteLimiter, (req, res) => {
  try {
    const { slug, variables, quantity } = req.body || {};
    const q = quotes.startQuote(String(slug || ''), variables && typeof variables === 'object' ? variables : {}, quantity);
    req.session.quotes = [...(req.session.quotes || []).slice(-20), q.id];
    res.json(q);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/api/quotes/:id', (req, res) => {
  if (!(req.session.quotes || []).includes(req.params.id)) return res.status(404).json({ error: 'not found' });
  const q = quotes.getQuote(req.params.id);
  if (!q) return res.status(404).json({ error: 'not found' });
  if (q.result && q.result.ok) {
    const r = q.result;
    // Never expose supplier prices to the browser (grid cells only hold retail prices).
    if (r.grid) {
      q.result = { ok: true, grid: true, requested: r.requested, default_delay: r.default_delay, delays: r.delays, quantities: r.quantities, cells: r.cells, details: r.details, files: r.files, shown_variables: r.shown_variables, variable_values: r.variable_values, alerts: r.alerts, infos: r.infos };
      return res.json(q);
    }
    q.result = { ok: true, retail_ht: r.retail_ht, retail_vat: r.retail_vat, retail_ttc: r.retail_ttc, quantity: r.quantity, details: r.details, delai: r.delai, delai_fab: r.delai_fab, delai_liv: r.delai_liv, files: r.files, shown_variables: r.shown_variables, variable_values: r.variable_values, alerts: r.alerts, infos: r.infos };
  }
  res.json(q);
});

// ---------- cart ----------
router.post('/panier/ajouter', async (req, res) => {
  const id = String(req.body.quote || '');
  if (!(req.session.quotes || []).includes(id)) return res.redirect('/panier');
  const q = quotes.getQuote(id);
  if (q) q.slug = (q.result && q.result.slug) || '';
  const back = q && q.slug ? `/produits/${encodeURIComponent(q.slug)}` : '/produits';
  if (!q || !q.result || !q.result.ok || Date.now() - q.created_at > 24 * 3600 * 1000) {
    flash(req, 'error', 'Ce tarif a expiré, merci de recalculer le prix.');
    return res.redirect(back);
  }
  let r = q.result;
  if (r.grid) {
    // Price grid: the clicked cell (delay + quantity) is configured and priced again server-side.
    try {
      r = await quotes.gridItem(q, req.body.delay, req.body.qty);
    } catch (e) {
      flash(req, 'error', `${e.message}. Merci de recalculer le prix.`);
      return res.redirect(back);
    }
  }
  const c = cart(req);
  if (c.items.length >= config.uploads.maxCartItems) {
    flash(req, 'error', `Votre panier contient déjà ${config.uploads.maxCartItems} articles, le maximum pour une commande. Passez commande ou contactez-nous pour une commande plus importante.`);
    return res.redirect('/panier');
  }
  if (r.changed) flash(req, 'success', 'Le tarif Realisaprint vient d\'être mis à jour : le prix de votre panier tient compte du dernier tarif.');
  c.items.push({
    key: files.newKey(), slug: r.slug, title: r.title, rp_product: r.rp_product, rp_stock: r.rp_stock, variables: r.variables,
    code: r.code, quantity: r.quantity, details: r.details, delai: r.delai, delai_fab: r.delai_fab, delai_liv: r.delai_liv,
    files: r.files, template: r.template, supplier_ht: r.supplier_ht, retail_ht: r.retail_ht, added_at: Date.now(),
  });
  if (!r.changed) flash(req, 'success', 'Produit ajouté au panier. Déposez maintenant vos fichiers d\'impression.');
  res.redirect('/panier');
});

router.get('/panier', (req, res) => {
  const c = cart(req);
  // Prices are valid 24 h; older items must be re-quoted.
  const before = c.items.length;
  c.items = c.items.filter((i) => Date.now() - i.added_at < 24 * 3600 * 1000 || (files.removeItemFiles(c.owner, i.key), false));
  if (c.items.length < before) res.locals.flash = { type: 'error', message: 'Certains articles ont été retirés car leur tarif avait expiré (24 h). Merci de les reconfigurer.' };
  const items = cartItemsWithFiles(c);
  res.render('cart', { title: 'Mon panier', items, totals: totals(items), maxMb: config.uploads.maxFileMb });
});

router.post('/panier/:key/supprimer', (req, res) => {
  const c = cart(req);
  files.removeItemFiles(c.owner, req.params.key);
  c.items = c.items.filter((i) => i.key !== req.params.key);
  res.redirect('/panier');
});

// The cart line and file slot must exist before the body is read: no temp file for unknown carts.
function uploadTarget(req, res, next) {
  const item = req.session.cart && req.session.cart.items.find((i) => i.key === req.params.key);
  const idx = parseInt(req.params.spec, 10);
  if (!item || !item.files || !item.files[idx]) return uploadRefused(req, res, 400, 'Article introuvable dans votre panier.');
  next();
}
router.post('/panier/:key/fichier/:spec', uploadLimiter, uploadTarget, diskGuard, (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    const wantsJson = req.get('accept') && req.get('accept').includes('application/json');
    const reply = (status, payload) => (wantsJson ? res.status(status).json(payload) : (flash(req, status === 200 ? 'success' : 'error', payload.message || payload.error), res.redirect('/panier')));
    if (err) return reply(400, { error: err.code === 'LIMIT_FILE_SIZE' ? `Fichier trop volumineux (maximum ${config.uploads.maxFileMb} Mo).` : 'Échec de l\'envoi du fichier.' });
    const c = cart(req);
    const item = c.items.find((i) => i.key === req.params.key);
    const idx = parseInt(req.params.spec, 10);
    if (!item || !req.file || !item.files[idx]) {
      if (req.file) fs.rmSync(req.file.path, { force: true });
      return reply(400, { error: 'Fichier manquant.' });
    }
    // Volume of the cart, without the file this upload replaces.
    const replaced = files.filesFor(c.owner, item.key).filter((f) => f.spec_index === idx).reduce((s, f) => s + f.size, 0);
    if (cartBytes(c) - replaced + req.file.size > config.uploads.maxCartMb * 1024 * 1024) {
      fs.rmSync(req.file.path, { force: true });
      return reply(413, { error: `Vos fichiers dépassent ${config.uploads.maxCartMb >= 1024 ? `${config.uploads.maxCartMb / 1024} Go` : `${config.uploads.maxCartMb} Mo`} pour ce panier. Contactez-nous pour l'envoi de gros fichiers.` });
    }
    try {
      const row = files.storeUpload({ owner: c.owner, itemKey: item.key, specIndex: idx, spec: item.files[idx], tmpPath: req.file.path, originalName: req.file.originalname, size: req.file.size });
      reply(200, { ok: true, name: row.original_name, message: 'Fichier reçu.' });
    } catch (e) {
      reply(400, { error: e.message });
    }
  });
});

router.post('/panier/:key/fichier/:spec/supprimer', (req, res) => {
  const c = cart(req);
  files.removeSlot(c.owner, req.params.key, parseInt(req.params.spec, 10));
  res.redirect('/panier');
});

// Template (gabarit) download, proxied so customers stay on the BMGRAPHIC site.
async function sendTemplate(res, url, spec, filename) {
  if (config.realisaprint.mock || !url) {
    const w = Number(spec && spec.width) || 21;
    const h = Number(spec && spec.height) || 29.7;
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="${filename}.pdf"`);
    return res.send(simplePdf(w, h, `Gabarit ${filename} – ${w} x ${h} cm (fond perdu inclus)`));
  }
  if (!/^https:\/\/www\.realisaprint\.com\//.test(url)) return res.status(400).end();
  const cacheDir = path.join(config.dataDir, 'templates');
  fs.mkdirSync(cacheDir, { recursive: true });
  const unavailable = () => res.status(502).render('error', { title: 'Gabarit indisponible', message: 'Le gabarit est momentanément indisponible. Contactez-nous et nous vous l\'enverrons.' });
  // Realisaprint first answers with a small HTML page whose script redirects
  // (window.location='…') to the real file: follow it, on realisaprint.com only.
  let body;
  for (let hop = 0; hop < 3; hop++) {
    const r = await fetch(url);
    if (!r.ok) return unavailable();
    body = Buffer.from(await r.arrayBuffer());
    const head = body.subarray(0, 2048).toString('latin1');
    const next = /^\s*</.test(head) && head.match(/location(?:\.href)?\s*=\s*['"](https:\/\/www\.realisaprint\.com\/[^'"]+)['"]/);
    if (!next) break;
    url = next[1];
    body = null;
  }
  // The type is read from the file itself: Realisaprint sends application/octet-stream.
  const kind = !body ? null
    : body.subarray(0, 4).toString('latin1') === 'PK\x03\x04' ? { ext: 'zip', type: 'application/zip' }
    : body.subarray(0, 5).toString('latin1') === '%PDF-' ? { ext: 'pdf', type: 'application/pdf' }
    : null;
  if (!kind) {
    console.error('[gabarit] fichier non reconnu', filename, body ? body.subarray(0, 80).toString('latin1') : 'trop de redirections');
    return unavailable();
  }
  res.set('Content-Type', kind.type);
  res.set('Content-Disposition', `attachment; filename="${filename}.${kind.ext}"`);
  res.send(body);
}

router.get('/panier/:key/gabarit', async (req, res, next) => {
  const item = cart(req).items.find((i) => i.key === req.params.key);
  if (!item) return next();
  try { await sendTemplate(res, item.template, item.files[0], `gabarit-${item.slug}`); } catch (e) { next(e); }
});

// ---------- checkout ----------
router.get('/commande', (req, res) => {
  const c = cart(req);
  const items = cartItemsWithFiles(c);
  if (!items.length) return res.redirect('/panier');
  if (items.some((i) => i.missing)) {
    flash(req, 'error', 'Merci de déposer tous vos fichiers avant de passer commande.');
    return res.redirect('/panier');
  }
  res.render('checkout', { title: 'Finaliser ma commande', items, totals: totals(items), form: req.session.checkoutForm || {}, countries: config.pricing.shippingCountries, errors: [] });
});

const required = ['firstname', 'lastname', 'email', 'phone', 'address1', 'zip', 'city', 'country'];
function readCustomer(body) {
  const s = (v, n = 120) => String(v || '').trim().slice(0, n);
  const c = {
    type: body.type === 'pro' ? 'pro' : 'particulier', company: s(body.company), vat_number: s(body.vat_number, 30), siret: s(body.siret, 20),
    firstname: s(body.firstname), lastname: s(body.lastname), email: s(body.email, 200).toLowerCase(), phone: s(body.phone, 30),
    address1: s(body.address1, 200), address2: s(body.address2, 200), zip: s(body.zip, 10), city: s(body.city), country: s(body.country, 2).toUpperCase() || 'FR',
    shipping_same: body.shipping_same !== '0', notes: s(body.notes, 1000),
  };
  if (!c.shipping_same) {
    c.shipping = { company: s(body.s_company), firstname: s(body.s_firstname), lastname: s(body.s_lastname), phone: s(body.s_phone, 30), address1: s(body.s_address1, 200), address2: s(body.s_address2, 200), zip: s(body.s_zip, 10), city: s(body.s_city), country: s(body.s_country, 2).toUpperCase() || 'FR' };
  }
  return c;
}
function validateCustomer(c, body) {
  const errors = [];
  for (const f of required) if (!c[f]) errors.push('Merci de remplir tous les champs obligatoires.');
  if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) errors.push('Adresse e-mail invalide.');
  if (c.type === 'pro' && !c.company) errors.push('Le nom de la société est obligatoire pour un compte professionnel.');
  const countries = config.pricing.shippingCountries;
  if (!countries.includes(c.country)) errors.push('Pays de livraison non desservi.');
  if (c.country === 'FR' && !/^\d{5}$/.test(c.zip)) errors.push('Code postal invalide.');
  if (c.shipping) {
    for (const f of ['firstname', 'lastname', 'address1', 'zip', 'city', 'country']) if (!c.shipping[f]) errors.push('Merci de compléter l\'adresse de livraison.');
    if (!countries.includes(c.shipping.country)) errors.push('Pays de livraison non desservi.');
  }
  if (body.cgv !== 'on') errors.push('Vous devez accepter les conditions générales de vente.');
  if (body.custom !== 'on') errors.push('Merci de confirmer avoir pris connaissance de l\'absence de droit de rétractation pour les produits personnalisés.');
  return [...new Set(errors)];
}

router.post('/commande', formLimiter, async (req, res, next) => {
  const c = cart(req);
  const items = cartItemsWithFiles(c);
  if (!items.length) return res.redirect('/panier');
  if (items.some((i) => i.missing)) return res.redirect('/panier');
  const customer = readCustomer(req.body);
  req.session.checkoutForm = { ...req.body, _csrf: undefined, cgv: undefined, custom: undefined };
  const errors = validateCustomer(customer, req.body);
  if (errors.length) {
    return res.status(400).render('checkout', { title: 'Finaliser ma commande', items, totals: totals(items), form: req.body, countries: config.pricing.shippingCountries, errors });
  }
  try {
    customer.accepted_cgv_at = new Date().toISOString();
    customer.ip = req.ip;
    const order = orders.createFromCart(c, c.owner, customer);
    const pay = await provider().create(order);
    db.prepare('UPDATE orders SET payment_id = ? WHERE id = ?').run(pay.paymentId, order.id);
    req.session.cart = null;
    req.session.checkoutForm = null;
    req.session.orders = [...(req.session.orders || []), order.reference];
    res.redirect(303, pay.redirectUrl);
  } catch (err) {
    next(err);
  }
});

// ---------- order pages ----------
function loadOrder(req, res, next) {
  const order = orders.getOrder(req.params.ref);
  if (!order || String(req.query.t || '') !== order.token) return res.status(404).render('error', { title: 'Commande introuvable', message: 'Lien de commande invalide.' });
  req.order = order;
  next();
}

router.get('/commande/:ref/retour', loadOrder, async (req, res) => {
  const order = req.order;
  if (order.status === 'pending_payment' && order.payment_id && !order.payment_id.startsWith('demo_')) {
    try {
      const st = await provider().status(order.payment_id);
      if (st.paid) await orders.markPaid(order, st);
      else if (st.failed) db.prepare("UPDATE orders SET status = 'payment_failed' WHERE id = ?").run(order.id);
    } catch (e) { console.error('[return]', e.message); }
  }
  res.redirect(`/commande/${order.reference}?t=${order.token}`);
});

router.get('/commande/:ref', loadOrder, (req, res) => {
  res.render('order', { title: `Commande ${req.order.reference}`, order: req.order });
});

router.post('/commande/:ref/payer', loadOrder, async (req, res, next) => {
  const order = req.order;
  if (!['pending_payment', 'payment_failed'].includes(order.status)) return res.redirect(`/commande/${order.reference}?t=${order.token}`);
  try {
    const pay = await provider().create(order);
    db.prepare("UPDATE orders SET payment_id = ?, status = 'pending_payment' WHERE id = ?").run(pay.paymentId, order.id);
    res.redirect(303, pay.redirectUrl);
  } catch (e) { next(e); }
});

router.get('/commande/:ref/facture', loadOrder, (req, res) => {
  if (!req.order.invoice_number) return res.redirect(`/commande/${req.order.reference}?t=${req.order.token}`);
  res.render('invoice', { title: `Facture ${req.order.invoice_number}`, order: req.order, layout: false });
});

// ---------- demo payment (development only) ----------
router.get('/paiement/demo/:ref', loadOrder, (req, res) => {
  if (config.env === 'production') return res.status(404).end();
  res.render('demo-payment', { title: 'Paiement (démo)', order: req.order });
});
router.post('/paiement/demo/:ref', loadOrder, async (req, res) => {
  if (config.env === 'production') return res.status(404).end();
  if (req.body.action === 'pay') await orders.markPaid(req.order, { status: 'demo', amount: req.order.total_ttc });
  else db.prepare("UPDATE orders SET status = 'payment_failed' WHERE id = ?").run(req.order.id);
  res.redirect(`/commande/${req.order.reference}?t=${req.order.token}`);
});

// ---------- special quote request (services not sold online) ----------
const DEVIS_EXT = /\.(pdf|jpe?g|png|webp|ai|eps|psd|svg|zip)$/i;
const devisUpload = multer({ dest: files.TMP_ROOT, limits: { fileSize: 25 * 1024 * 1024, files: 1 }, fileFilter: (req, file, cb) => cb(null, DEVIS_EXT.test(file.originalname)) });
const DEVIS_TYPES = ['Identité visuelle / logo', 'Design graphique (print)', 'Site web / webdesign', 'Covering / adhésivage véhicule', 'Enseigne / signalétique', 'Flocage / sérigraphie textile', 'Objets publicitaires', 'Photo / vidéo', 'Impression hors catalogue', 'Autre'];
const devisView = (res, extra) => res.render('devis', { title: 'Demander un devis', description: 'Demande de devis pour un projet sur mesure : logo, site web, covering, enseigne, flocage, impression spéciale.', types: DEVIS_TYPES, form: {}, sent: false, errors: [], ...extra });

router.get('/devis', (req, res) => devisView(res, { form: { type: DEVIS_TYPES.includes(req.query.type) ? req.query.type : '' } }));
router.post('/devis', formLimiter, (req, res, next) => {
  devisUpload.single('attachment')(req, res, async (err) => {
    const cleanup = () => { if (req.file) fs.rmSync(req.file.path, { force: true }); };
    if (err) {
      cleanup();
      return devisView(res.status(400), { errors: [err.code === 'LIMIT_FILE_SIZE' ? 'Pièce jointe trop volumineuse (25 Mo maximum).' : 'Échec de l\'envoi de la pièce jointe.'] });
    }
    // Multipart body: CSRF was checked via the ?_csrf query parameter.
    const s = (v, n) => String(v || '').trim().slice(0, n);
    const b = req.body || {};
    const form = { name: s(b.name, 120), company: s(b.company, 120), email: s(b.email, 200), phone: s(b.phone, 30), type: s(b.type, 80), budget: s(b.budget, 60), deadline: s(b.deadline, 60), body: s(b.body, 5000) };
    if (b.website) { cleanup(); return devisView(res, { sent: true }); } // honeypot
    const errors = [];
    if (!form.name || !form.email || !form.body) errors.push('Merci de remplir les champs obligatoires.');
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) errors.push('Adresse e-mail invalide.');
    if (form.type && !DEVIS_TYPES.includes(form.type)) form.type = 'Autre';
    if (b.consent !== 'on') errors.push('Merci d\'accepter le traitement de vos données pour que nous puissions vous répondre.');
    if (errors.length) { cleanup(); return devisView(res.status(400), { form, errors }); }
    try {
      let attachment = null;
      if (req.file) {
        const dir = path.join(config.dataDir, 'devis');
        fs.mkdirSync(dir, { recursive: true });
        const stored = `${Date.now()}-${files.newKey()}${path.extname(req.file.originalname).toLowerCase()}`;
        fs.renameSync(req.file.path, path.join(dir, stored));
        attachment = JSON.stringify({ name: files.safeName(req.file.originalname), stored, size: req.file.size });
      }
      const subject = `Devis : ${form.type || 'Autre'}${form.company ? ` – ${form.company}` : ''}`;
      const body = `${form.body}\n\nSociété : ${form.company || '-'}\nBudget : ${form.budget || '-'}\nÉchéance : ${form.deadline || '-'}`;
      db.prepare("INSERT INTO messages(created_at, kind, name, email, phone, subject, body, attachment) VALUES (?, 'devis', ?, ?, ?, ?, ?, ?)").run(Date.now(), form.name, form.email, form.phone, subject, body, attachment);
      await mailer.toAdmin(`Demande de devis de ${form.name}`, `${form.name} <${form.email}> ${form.phone}\n${subject}\n\n${body}${attachment ? '\n\nPièce jointe disponible dans l\'administration > Messages.' : ''}`);
      devisView(res, { sent: true });
    } catch (e) { cleanup(); next(e); }
  });
});

// ---------- contact ----------
router.get('/contact', (req, res) => res.render('contact', { title: 'Contact', description: 'Contactez BMGRAPHIC, imprimerie et agence de communication à Marseille : une question sur une commande, un fichier ou un produit ? Nous répondons en jours ouvrés.', form: {}, sent: false, errors: [] }));
router.post('/contact', formLimiter, async (req, res) => {
  const s = (v, n) => String(v || '').trim().slice(0, n);
  const form = { name: s(req.body.name, 120), email: s(req.body.email, 200), phone: s(req.body.phone, 30), subject: s(req.body.subject, 200), body: s(req.body.body, 5000) };
  const errors = [];
  if (req.body.website) return res.render('contact', { title: 'Contact', form: {}, sent: true, errors: [] }); // honeypot
  if (!form.name || !form.email || !form.body) errors.push('Merci de remplir les champs obligatoires.');
  if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) errors.push('Adresse e-mail invalide.');
  if (req.body.consent !== 'on') errors.push('Merci d\'accepter le traitement de vos données pour que nous puissions vous répondre.');
  if (errors.length) return res.status(400).render('contact', { title: 'Contact', form, sent: false, errors });
  db.prepare('INSERT INTO messages(created_at, name, email, phone, subject, body) VALUES (?, ?, ?, ?, ?, ?)').run(Date.now(), form.name, form.email, form.phone, form.subject, form.body);
  await mailer.toAdmin(`Message de ${form.name}`, `${form.name} <${form.email}> ${form.phone}\nSujet : ${form.subject}\n\n${form.body}`);
  res.render('contact', { title: 'Contact', form: {}, sent: true, errors: [] });
});

// ---------- SEO ----------
router.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /panier\nDisallow: /commande\nSitemap: ${config.baseUrl}/sitemap.xml\n`));
router.get('/sitemap.xml', (req, res) => {
  const products = db.prepare(`SELECT slug FROM catalogue WHERE ${VISIBLE}`).all();
  const urls = ['/', '/produits', '/services', '/a-propos', '/devis', '/preparer-vos-fichiers', '/contact', ...res.locals.categories.map((cat) => `/produits?categorie=${encodeURIComponent(cat.name)}`), ...products.map((p) => `/produits/${p.slug}`), '/mentions-legales', '/cgv', '/confidentialite', '/cookies'];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${config.baseUrl}${u}</loc></url>`).join('')}</urlset>`);
});
router.get('/healthz', (req, res) => res.json({ ok: true, queue: { save: rp.queueDepth('save_configuration'), price: rp.queueDepth('get_price') } }));

module.exports = router;
