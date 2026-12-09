'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { db, logEvent } = require('../db');
const rp = require('../realisaprint/client');
const orders = require('../services/orders');
const invoiceNinja = require('../services/invoiceninja');
const files = require('../services/files');
const jobs = require('../jobs');

const router = express.Router();

// ---------- authentication (HTTP Basic over HTTPS) ----------
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, skipSuccessfulRequests: true });
function same(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
router.use(authLimiter, (req, res, next) => {
  if (!config.admin.password) return res.status(503).send('Admin disabled: set ADMIN_PASSWORD');
  const [scheme, value] = String(req.get('authorization') || '').split(' ');
  if (scheme === 'Basic' && value) {
    const [user, ...rest] = Buffer.from(value, 'base64').toString().split(':');
    if (same(user, config.admin.user) && same(rest.join(':'), config.admin.password)) {
      res.set('Cache-Control', 'no-store');
      res.set('X-Robots-Tag', 'noindex');
      return next();
    }
  }
  res.set('WWW-Authenticate', 'Basic realm="BMGRAPHIC admin", charset="UTF-8"');
  res.status(401).send('Authentification requise');
});

const mediaDir = path.join(config.dataDir, 'media');
fs.mkdirSync(mediaDir, { recursive: true });
const imageUpload = multer({
  storage: multer.diskStorage({
    destination: mediaDir,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${files.safeName(file.originalname)}`),
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /\.(jpe?g|png|webp|svg)$/i.test(file.originalname)),
});

// ---------- dashboard / orders ----------
router.get('/', (req, res) => {
  const status = String(req.query.status || '');
  const list = status
    ? db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC LIMIT 200').all(status)
    : db.prepare("SELECT * FROM orders WHERE status != 'pending_payment' OR created_at > ? ORDER BY id DESC LIMIT 200").all(Date.now() - 3 * 864e5);
  const stats = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(total_ht),0) AS ca, COALESCE(SUM(supplier_total_ht),0) AS cost FROM orders WHERE status NOT IN ('pending_payment','payment_failed','cancelled') AND created_at > ?").get(Date.now() - 30 * 864e5);
  res.render('admin/index', { title: 'Commandes', orders: list.map((o) => ({ ...o, customer: JSON.parse(o.customer), label: orders.ORDER_STATUS[o.status] || o.status })), stats, status, statuses: orders.ORDER_STATUS, layoutAdmin: true });
});

router.get('/commandes/:id', (req, res, next) => {
  const order = orders.getOrderById(Number(req.params.id));
  if (!order) return next();
  const events = db.prepare('SELECT * FROM events WHERE order_id = ? ORDER BY id DESC').all(order.id);
  res.render('admin/order', { title: `Commande ${order.reference}`, order, events, ftpConfigured: !!config.realisaprint.ftp.host, ninjaEnabled: config.invoiceNinja.enabled && !!config.invoiceNinja.token, statuses: orders.ORDER_STATUS, layoutAdmin: true });
});

router.post('/commandes/:id/envoyer', async (req, res) => {
  const order = orders.getOrderById(Number(req.params.id));
  if (!order || !['paid', 'in_production'].includes(order.status)) return res.redirect('/admin');
  await orders.sendToSupplier(order);
  res.redirect(`/admin/commandes/${order.id}`);
});

// Copy (again) the invoice into Invoice Ninja, e.g. after an error the automatic retries gave up on.
router.post('/commandes/:id/invoiceninja', async (req, res) => {
  const order = orders.getOrderById(Number(req.params.id));
  if (order && order.invoice_number && ['error', 'pending'].includes(order.ninja_state)) {
    logEvent(order.id, 'Copie dans Invoice Ninja relancée depuis l\'admin');
    db.prepare("UPDATE orders SET ninja_state = 'pending', ninja_attempts = 0 WHERE id = ?").run(order.id);
    await invoiceNinja.syncPending();
  }
  res.redirect(`/admin/commandes/${req.params.id}`);
});

router.post('/commandes/:id/statut', (req, res) => {
  const order = orders.getOrderById(Number(req.params.id));
  const status = String(req.body.status || '');
  if (order && orders.ORDER_STATUS[status]) {
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, order.id);
    logEvent(order.id, `Statut modifié manuellement : ${orders.ORDER_STATUS[status]}`);
  }
  res.redirect(`/admin/commandes/${req.params.id}`);
});

router.post('/commandes/:id/ligne/:item/manuel', (req, res) => {
  const item = db.prepare('SELECT * FROM order_items WHERE id = ? AND order_id = ?').get(Number(req.params.item), Number(req.params.id));
  if (item) {
    const rpId = String(req.body.rp_order_id || '').replace(/\D/g, '');
    db.prepare("UPDATE order_items SET supplier_state = 'sent', files_state = 'sent', rp_order_id = COALESCE(NULLIF(?, ''), rp_order_id), last_error = NULL WHERE id = ?").run(rpId, item.id);
    logEvent(item.order_id, `Ligne ${item.position} marquée comme transmise manuellement${rpId ? ` (commande Realisaprint ${rpId})` : ''}`);
    const o = db.prepare('SELECT status FROM orders WHERE id = ?').get(item.order_id);
    const pending = db.prepare("SELECT COUNT(*) AS n FROM order_items WHERE order_id = ? AND supplier_state != 'sent'").get(item.order_id).n;
    if (o.status === 'paid' && !pending) db.prepare("UPDATE orders SET status = 'in_production' WHERE id = ?").run(item.order_id);
  }
  res.redirect(`/admin/commandes/${req.params.id}`);
});

router.post('/commandes/:id/notes', (req, res) => {
  db.prepare('UPDATE orders SET admin_notes = ? WHERE id = ?').run(String(req.body.notes || '').slice(0, 5000), Number(req.params.id));
  res.redirect(`/admin/commandes/${req.params.id}`);
});

router.get('/fichiers/:id', (req, res, next) => {
  const row = db.prepare("SELECT * FROM files WHERE id = ? AND owner LIKE 'order-%'").get(Number(req.params.id));
  if (!row) return next();
  res.download(files.absolutePath(row), path.basename(row.stored_path));
});

router.post('/sync', async (req, res) => {
  orders.syncStatuses().catch((e) => console.error(e));
  res.redirect('/admin');
});

// ---------- catalogue ----------
router.get('/catalogue', (req, res) => {
  const filter = String(req.query.etat || '');
  const all = db.prepare('SELECT * FROM catalogue ORDER BY position, title').all();
  const state = (p) => (!p.active ? 'off' : p.available ? 'ok' : p.check_error ? 'error' : 'pending');
  const counts = { ok: 0, pending: 0, error: 0, off: 0 };
  all.forEach((p) => { p.state = state(p); counts[p.state]++; });
  const items = filter ? all.filter((p) => p.state === filter) : all;
  res.render('admin/catalogue', { title: 'Catalogue', items, counts, filter, checking: jobs.isRefreshing(), layoutAdmin: true });
});

router.get('/catalogue/realisaprint', async (req, res) => {
  let products = null;
  let error = null;
  try {
    products = (await rp.productsForPrescript()).products;
  } catch (e) {
    try { products = Object.fromEntries(Object.entries((await rp.products()).products).map(([id, name]) => [id, { name, stocks: {} }])); } catch (e2) { error = e2.message; }
  }
  res.render('admin/rp-products', { title: 'Produits Realisaprint', products, error, layoutAdmin: true });
});

router.get('/catalogue/nouveau', (req, res) => {
  res.render('admin/product-form', { title: 'Nouveau produit', p: { rp_product: req.query.product || '', rp_stock: req.query.stock || '', title: req.query.name || '', active: 1, position: 100 }, layoutAdmin: true });
});
router.get('/catalogue/:id', (req, res, next) => {
  const p = db.prepare('SELECT * FROM catalogue WHERE id = ?').get(Number(req.params.id));
  if (!p) return next();
  res.render('admin/product-form', { title: p.title, p, isManagedPhotos: require('../services/product-photos').isManaged(p), layoutAdmin: true });
});

function slugify(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || `produit-${Date.now()}`;
}

router.post('/catalogue/enregistrer', (req, res, next) => {
  imageUpload.single('image_file')(req, res, (err) => {
    if (err) return next(err);
    // Multipart body: CSRF was checked via the ?_csrf query parameter.
    const b = req.body;
    const data = {
      slug: slugify(b.slug || b.title), rp_product: parseInt(b.rp_product, 10), rp_stock: parseInt(b.rp_stock, 10),
      category: String(b.category || '').slice(0, 60), title: String(b.title || '').slice(0, 120), subtitle: String(b.subtitle || '').slice(0, 200),
      description: String(b.description || '').slice(0, 5000), image: req.file ? `/media/${req.file.filename}` : String(b.image || ''),
      position: parseInt(b.position || '100', 10) || 100, active: b.active === 'on' ? 1 : 0, badge: String(b.badge || '').slice(0, 30),
      featured: b.featured === 'on' ? 1 : 0,
    };
    if (!data.title || !data.rp_product || !data.rp_stock) return res.status(400).send('Titre, ID produit et ID stock obligatoires.');
    let id = Number(b.id) || 0;
    const before = id ? db.prepare('SELECT rp_product, rp_stock, slug FROM catalogue WHERE id = ?').get(id) : null;
    if (before && before.slug !== data.slug) require('../services/product-photos').rename(before.slug, data.slug);
    if (id) db.prepare('UPDATE catalogue SET slug=@slug, rp_product=@rp_product, rp_stock=@rp_stock, category=@category, title=@title, subtitle=@subtitle, description=@description, image=@image, position=@position, active=@active, badge=@badge, featured=@featured WHERE id=@id').run({ ...data, id });
    else id = Number(db.prepare('INSERT INTO catalogue(slug, rp_product, rp_stock, category, title, subtitle, description, image, position, active, badge, featured, available) VALUES (@slug, @rp_product, @rp_stock, @category, @title, @subtitle, @description, @image, @position, @active, @badge, @featured, 0)').run(data).lastInsertRowid);
    // New product or new Realisaprint ids: check it again (in the background) before showing it.
    if (!before || before.rp_product !== data.rp_product || before.rp_stock !== data.rp_stock) {
      db.prepare('UPDATE catalogue SET available = 0, checked_at = NULL, check_error = NULL, defaults = NULL, from_ht = NULL, from_updated = NULL WHERE id = ?').run(id);
      jobs.checkOne(id);
    }
    res.redirect('/admin/catalogue');
  });
});

router.post('/catalogue/:id/supprimer', (req, res) => {
  db.prepare('DELETE FROM catalogue WHERE id = ?').run(Number(req.params.id));
  res.redirect('/admin/catalogue');
});

router.post('/cache/vider', (req, res) => {
  db.prepare('DELETE FROM cache').run();
  jobs.warmUp().then(() => jobs.refreshFromPrices(true)).catch(() => {});
  res.redirect('/admin/catalogue');
});

router.post('/catalogue/prix-depart', (req, res) => {
  jobs.refreshFromPrices(true).catch((e) => console.error('[from-price]', e.message));
  req.session.flash = { type: 'success', message: 'Vérification des produits et calcul des prix « à partir de » lancés en arrière-plan. Cela prend quelques minutes ; les clients restent prioritaires.' };
  res.redirect('/admin/catalogue');
});

// ---------- logo ----------
const logoUpload = multer({ dest: path.join(config.dataDir, 'tmp'), limits: { fileSize: 4 * 1024 * 1024 } });
router.post('/logo', (req, res, next) => {
  logoUpload.single('logo')(req, res, (err) => {
    if (err) return next(err);
    const ext = req.file ? path.extname(req.file.originalname).slice(1).toLowerCase() : '';
    if (!req.file || !['svg', 'png', 'webp', 'jpg', 'jpeg'].includes(ext)) {
      if (req.file) fs.rmSync(req.file.path, { force: true });
      return res.status(400).send('Formats acceptés : SVG, PNG, WebP, JPG');
    }
    const base = req.body.variant === 'white' ? 'logo-white' : 'logo';
    for (const e of ['svg', 'png', 'webp', 'jpg']) fs.rmSync(path.join(mediaDir, `${base}.${e}`), { force: true });
    fs.renameSync(req.file.path, path.join(mediaDir, `${base}.${ext === 'jpeg' ? 'jpg' : ext}`));
    res.redirect('/admin/catalogue');
  });
});

// ---------- photos du site ----------
const siteImages = require('../services/site-images');
const gallery = require('../services/gallery');
const photoUpload = multer({ dest: path.join(config.dataDir, 'tmp'), limits: { fileSize: 8 * 1024 * 1024, files: 20 } });
const sizeWarning = (size, w, h) => {
  if (!size || size.vector) return '';
  if (size.w < w * 0.75 || size.h < h * 0.75) return ` Attention : l'image fait ${size.w} × ${size.h} px, plus petite que les ${w} × ${h} px conseillés : elle risque d'être floue.`;
  const r = size.w / size.h, want = w / h;
  if (Math.abs(r - want) / want > 0.12) return ` Attention : ses proportions (${size.w} × ${size.h} px) diffèrent du format conseillé (${w} × ${h} px) : elle sera recadrée.`;
  return '';
};
const tooBig = (err) => (err && err.code === 'LIMIT_FILE_SIZE' ? 'Fichier trop lourd (8 Mo maximum).' : err ? err.message : '');

router.get('/photos', (req, res) => {
  const groups = [];
  for (const s of siteImages.slots()) {
    let g = groups.find((x) => x.name === s.group);
    if (!g) groups.push(g = { name: s.group, items: [] });
    g.items.push(s);
  }
  res.render('admin/photos', { title: 'Photos du site', groups, videos: require('../services/tiktok').videos(), videosVisible: require('../services/tiktok').isVisible(), videosMax: require('../services/tiktok').MAX, gallery: gallery.photos(), galleryW: gallery.W, galleryH: gallery.H, layoutAdmin: true });
});

router.post('/photos/galerie/ajouter', (req, res) => {
  photoUpload.array('photos', 20)(req, res, (err) => {
    const tmp = (req.files || []).map((f) => f.path);
    try {
      if (err) { req.session.flash = { type: 'error', message: tooBig(err) }; return res.redirect('/admin/photos#galerie'); }
      let added = 0, refused = 0, warn = '';
      for (const f of req.files || []) {
        const buf = fs.readFileSync(f.path);
        const ext = siteImages.sniff(buf);
        if (!['jpg', 'png', 'webp'].includes(ext)) { refused++; continue; }
        const file = gallery.add(buf, ext, (req.files.length === 1 && req.body.caption) || '');
        warn = warn || sizeWarning(siteImages.imageSize(path.join(gallery.dir, file)), gallery.W, gallery.H);
        added++;
      }
      req.session.flash = added
        ? { type: 'success', message: `${added} photo(s) ajoutée(s) au diaporama.${refused ? ` ${refused} fichier(s) refusé(s) (JPG, PNG ou WebP seulement).` : ''}${warn}` }
        : { type: 'error', message: 'Aucune photo ajoutée : choisissez des fichiers JPG, PNG ou WebP.' };
      res.redirect('/admin/photos#galerie');
    } finally { tmp.forEach((p) => fs.rmSync(p, { force: true })); }
  });
});

router.post('/photos/galerie/:file', (req, res) => {
  const action = String(req.body.action || '');
  if (['up', 'down', 'caption', 'delete'].includes(action)) gallery.update(String(req.params.file), action, req.body.caption);
  if (action === 'delete') req.session.flash = { type: 'success', message: 'Photo retirée du diaporama.' };
  res.redirect('/admin/photos#galerie');
});

// TikTok video files (played by the site itself). Up to 100 MB: phone videos are heavy.
const tiktok = require('../services/tiktok');
const videoUpload = multer({ dest: path.join(config.dataDir, 'tmp'), limits: { fileSize: 100 * 1024 * 1024, files: 1 } });
router.post('/videos/affichage', (req, res) => {
  const on = req.body.visible === '1';
  tiktok.setVisible(on);
  req.session.flash = { type: 'success', message: on ? 'La section vidéos est affichée sur la page d\'accueil.' : 'La section vidéos est masquée sur la page d\'accueil.' };
  res.redirect('/admin/photos#videos');
});
router.post('/videos/ajouter', (req, res) => {
  const r = tiktok.addVideo(req.body.url);
  req.session.flash = r.ok ? { type: 'success', message: 'Vidéo ajoutée. Son emplacement de couverture est créé dans « Couvertures des vidéos TikTok ».' } : { type: 'error', message: r.error };
  res.redirect('/admin/photos#videos');
});
router.post('/videos/:id/liste', (req, res) => {
  const action = String(req.body.action || '');
  if (['up', 'down', 'remove'].includes(action)) tiktok.updateVideo(String(req.params.id), action);
  if (action === 'remove') req.session.flash = { type: 'success', message: 'Vidéo retirée du site (avec son fichier et sa couverture).' };
  res.redirect('/admin/photos#videos');
});
router.post('/videos/:id', (req, res) => {
  videoUpload.single('video')(req, res, (err) => {
    const id = String(req.params.id);
    try {
      if (err) { req.session.flash = { type: 'error', message: err.code === 'LIMIT_FILE_SIZE' ? 'Vidéo trop lourde (100 Mo maximum).' : err.message }; return res.redirect('/admin/photos#videos'); }
      if (!req.file) { req.session.flash = { type: 'error', message: 'Choisissez un fichier MP4.' }; return res.redirect('/admin/photos#videos'); }
      const r = tiktok.saveVideo(id, req.file.path);
      req.session.flash = r.ok ? { type: 'success', message: 'Vidéo ajoutée : elle est lue directement sur le site.' } : { type: 'error', message: r.error };
      res.redirect('/admin/photos#videos');
    } finally { if (req.file) fs.rmSync(req.file.path, { force: true }); }
  });
});
router.post('/videos/:id/retirer', (req, res) => {
  tiktok.removeVideo(String(req.params.id));
  req.session.flash = { type: 'success', message: 'Fichier vidéo retiré : la vidéo est de nouveau lue par TikTok.' };
  res.redirect('/admin/photos#videos');
});

// Photos of one product (product page in the admin): add, remove, reorder.
const productPhotos = require('../services/product-photos');
const productOf = (id) => db.prepare('SELECT * FROM catalogue WHERE id = ?').get(Number(id));
router.post('/catalogue/:id/photos/ajouter', (req, res, next) => {
  const p = productOf(req.params.id);
  if (!p) return next();
  photoUpload.array('photos', 20)(req, res, (err) => {
    const tmp = (req.files || []).map((f) => f.path);
    try {
      if (err) { req.session.flash = { type: 'error', message: tooBig(err) }; return res.redirect(`/admin/catalogue/${p.id}#photos`); }
      let added = 0, refused = 0, warn = '';
      for (const f of req.files || []) {
        const buf = fs.readFileSync(f.path);
        const ext = siteImages.sniff(buf);
        if (!['jpg', 'png', 'webp'].includes(ext)) { refused++; continue; }
        productPhotos.add(p, buf, ext);
        warn = warn || sizeWarning(siteImages.imageSize(f.path), productPhotos.W, productPhotos.H);
        added++;
      }
      req.session.flash = added
        ? { type: 'success', message: `${added} photo(s) ajoutée(s).${refused ? ` ${refused} fichier(s) refusé(s) (JPG, PNG ou WebP seulement).` : ''}${warn}` }
        : { type: 'error', message: 'Aucune photo ajoutée : choisissez des fichiers JPG, PNG ou WebP.' };
      res.redirect(`/admin/catalogue/${p.id}#photos`);
    } finally { tmp.forEach((t) => fs.rmSync(t, { force: true })); }
  });
});
router.post('/catalogue/:id/photos/origine', (req, res, next) => {
  const p = productOf(req.params.id);
  if (!p) return next();
  productPhotos.reset(p);
  req.session.flash = { type: 'success', message: 'Photos d\'origine remises.' };
  res.redirect(`/admin/catalogue/${p.id}#photos`);
});
router.post('/catalogue/:id/photos', (req, res, next) => {
  const p = productOf(req.params.id);
  if (!p) return next();
  const action = String(req.body.action || '');
  if (['first', 'up', 'down', 'remove'].includes(action)) {
    const list = productPhotos.update(p, String(req.body.src || ''), action);
    if (action === 'remove') req.session.flash = { type: 'success', message: list.length ? 'Photo retirée.' : 'Photo retirée. Ce produit n\'a plus de photo : ajoutez-en une.' };
  }
  res.redirect(`/admin/catalogue/${p.id}#photos`);
});

router.post('/photos/:key', (req, res) => {
  photoUpload.single('photo')(req, res, (err) => {
    const key = String(req.params.key);
    try {
      if (err) { req.session.flash = { type: 'error', message: tooBig(err) }; return res.redirect(`/admin/photos#${key}`); }
      if (!req.file) { req.session.flash = { type: 'error', message: 'Choisissez un fichier.' }; return res.redirect(`/admin/photos#${key}`); }
      const r = siteImages.save(key, req.file.path);
      req.session.flash = r.ok
        ? { type: 'success', message: `Photo « ${r.slot.label} » remplacée.${sizeWarning(r.size, r.slot.w, r.slot.h)}` }
        : { type: 'error', message: r.error };
      res.redirect(`/admin/photos#${key}`);
    } finally { if (req.file) fs.rmSync(req.file.path, { force: true }); }
  });
});

router.post('/photos/:key/defaut', (req, res) => {
  siteImages.remove(String(req.params.key));
  req.session.flash = { type: 'success', message: 'Image d\'origine remise.' };
  res.redirect(`/admin/photos#${req.params.key}`);
});

// ---------- messages ----------
router.get('/messages', (req, res) => {
  const messages = db.prepare('SELECT * FROM messages ORDER BY id DESC LIMIT 200').all();
  res.render('admin/messages', { title: 'Messages', messages, layoutAdmin: true });
});

// Attachment of a quote request (stored outside the public folders).
router.get('/messages/:id/piece-jointe', (req, res, next) => {
  const m = db.prepare('SELECT attachment FROM messages WHERE id = ?').get(Number(req.params.id));
  if (!m || !m.attachment) return next();
  const att = JSON.parse(m.attachment);
  const abs = path.join(config.dataDir, 'devis', path.basename(att.stored));
  if (!fs.existsSync(abs)) return next();
  res.download(abs, att.name);
});

module.exports = router;
