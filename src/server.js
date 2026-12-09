'use strict';
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const config = require('./config');
const { db } = require('./db');
const { euro } = require('./pricing');
const seed = require('./seed');
const { catIcon, catImage, catOrder } = require('./util/categories');
const { priceHtml } = require('./util/price');

// ---------- session store in SQLite ----------
class SqliteStore extends session.Store {
  get(sid, cb) {
    try {
      const row = db.prepare('SELECT data, expires FROM sessions WHERE sid = ?').get(sid);
      if (!row || row.expires < Date.now()) return cb(null, null);
      cb(null, JSON.parse(row.data));
    } catch (e) { cb(e); }
  }
  set(sid, sess, cb) {
    try {
      const expires = sess.cookie && sess.cookie.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 7 * 864e5;
      db.prepare('INSERT INTO sessions(sid, data, expires) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET data = excluded.data, expires = excluded.expires').run(sid, JSON.stringify(sess), expires);
      cb && cb(null);
    } catch (e) { cb && cb(e); }
  }
  destroy(sid, cb) {
    db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
    cb && cb(null);
  }
  touch(sid, sess, cb) { this.set(sid, sess, cb); }
}

seed.run();

const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      'img-src': ["'self'", 'data:'],
      // TikTok player: loaded only after the visitor asks for it (see app.js).
      'frame-src': ['https://www.tiktok.com'],
      'script-src': ["'self'"],
      'style-src': ["'self'"],
      'form-action': ["'self'", 'https://www.mollie.com', 'https://*.mollie.com'],
      'frame-ancestors': ["'none'"],
      'upgrade-insecure-requests': config.baseUrl.startsWith('https') ? [] : null,
    },
  },
  hsts: config.baseUrl.startsWith('https'),
}));

// Versioned URLs for CSS/JS (/static/js/app.js?v=<hash of the file>): a new deployment changes the
// URL, so browsers never keep an old script with a new page.
const assetVersions = {};
function asset(rel) {
  if (!(rel in assetVersions)) {
    try {
      assetVersions[rel] = require('crypto').createHash('md5').update(require('fs').readFileSync(path.join(__dirname, '..', 'public', rel))).digest('hex').slice(0, 10);
    } catch { assetVersions[rel] = ''; }
  }
  return `/static/${rel}${assetVersions[rel] ? `?v=${assetVersions[rel]}` : ''}`;
}
app.locals.asset = asset;
// Pictures that can be replaced in Admin > Photos du site.
app.locals.siteImg = require('./services/site-images').img;
const productPhotos = require('./services/product-photos');
app.locals.productPhotos = productPhotos.photos;
app.locals.productCover = productPhotos.cover;
app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: '7d' }));
// Previews of the TikTok videos (downloaded by src/services/tiktok.js).
app.use('/media/tiktok', express.static(path.join(config.dataDir, 'media', 'tiktok'), { maxAge: '1d', fallthrough: false }));
// Brand colours and logo can be changed without touching the code (see README).
const fsx = require('fs');
app.get('/brand.css', (req, res) => {
  const b = config.brand;
  const hex = (v) => (/^#[0-9a-fA-F]{3,8}$/.test(v) ? v : '');
  const vars = [['--brand', b.primary], ['--brand-2', b.primary2 || b.primary], ['--accent', b.accent], ['--accent-dark', b.accentDark || b.accent], ['--yellow', b.highlight]]
    .filter(([, v]) => hex(v)).map(([k, v]) => `${k}:${v};`).join('');
  res.type('text/css').set('Cache-Control', 'public, max-age=3600').send(vars ? `:root{${vars}}` : '');
});
function logoUrl(light) {
  for (const ext of ['svg', 'png', 'webp', 'jpg']) {
    const name = `${light ? 'logo-white' : 'logo'}.${ext}`;
    if (fsx.existsSync(path.join(config.dataDir, 'media', name))) return `/media/${name}`;
  }
  if (light) return logoUrl(false) === '/static/img/logo.png' ? '/static/img/logo-white.png' : logoUrl(false);
  return '/static/img/logo.png';
}
app.use('/media', express.static(path.join(config.dataDir, 'media'), { maxAge: '7d' }));

// Mollie webhook must be reachable without session or CSRF.
app.use('/paiement/webhook', express.urlencoded({ extended: false, limit: '10kb' }), require('./routes/webhook'));

app.use(express.urlencoded({ extended: true, limit: '200kb' }));
app.use(express.json({ limit: '200kb' }));
app.use(session({
  name: 'bmg.sid',
  secret: config.sessionSecret,
  store: new SqliteStore(),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  // 'auto': secure cookie when the visit is HTTPS (through nginx), plain cookie over the local
  // SSH tunnel (http://localhost), so the site can be tested before the domain is live.
  cookie: { httpOnly: true, sameSite: 'lax', secure: config.baseUrl.startsWith('https') ? 'auto' : false, maxAge: 7 * 864e5 },
}));

// Shared template variables.
app.use((req, res, next) => {
  res.locals.company = config.company;
  res.locals.logo = logoUrl(false);
  res.locals.logoLight = logoUrl(true);
  res.locals.euro = euro;
  res.locals.vatExempt = config.pricing.vatExempt;
  res.locals.cartCount = (req.session.cart && req.session.cart.items.length) || 0;
  res.locals.path = req.path;
  res.locals.flash = req.session.flash || null;
  res.locals.baseUrl = config.baseUrl;
  res.locals.mock = config.realisaprint.mock;
  // DEMO_BANNER=0 hides the « Mode démonstration » banner (local previews only: keep it on a public demo).
  res.locals.demoBanner = config.realisaprint.mock && process.env.DEMO_BANNER !== '0';
  res.locals.categories = db.prepare("SELECT category, COUNT(*) AS count FROM catalogue WHERE active = 1 AND available = 1 AND category != '' GROUP BY category").all()
    .map((r) => ({ name: r.category, count: r.count, icon: catIcon(r.category), image: catImage(r.category) }))
    .sort((a, b) => catOrder(a.name) - catOrder(b.name) || a.name.localeCompare(b.name, 'fr'));
  res.locals.productCount = db.prepare('SELECT COUNT(*) AS n FROM catalogue WHERE active = 1 AND available = 1').get().n;
  res.locals.catIcon = catIcon;
  res.locals.catImage = catImage;
  res.locals.currentCategoryName = '';
  res.locals.price = priceHtml;
  delete req.session.flash;
  next();
});

// CSRF protection (synchroniser token) for every state-changing request.
app.use((req, res, next) => {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString('hex');
  res.locals.csrf = req.session.csrf;
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
    const sent = (req.body && req.body._csrf) || req.get('x-csrf-token') || req.query._csrf;
    const a = Buffer.from(String(sent || ''));
    const b = Buffer.from(req.session.csrf);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).render('error', { title: 'Session expirée', message: 'Votre session a expiré. Merci de recharger la page et de réessayer.' });
    }
  }
  next();
});

app.use('/admin', require('./routes/admin'));
app.use('/', require('./routes/shop'));
app.use('/', require('./routes/legal'));

app.use((req, res) => res.status(404).render('error', { title: 'Page introuvable', message: "La page que vous cherchez n'existe pas ou a été déplacée." }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  const status = err.status || 500;
  res.status(status).render('error', { title: 'Une erreur est survenue', message: status === 413 ? 'Fichier trop volumineux.' : 'Merci de réessayer dans quelques instants. Si le problème persiste, contactez-nous.' });
});

require('./jobs').start();

if (require.main === module) {
  app.listen(config.port, () => console.log(`BMGRAPHIC listening on :${config.port} (${config.env}, realisaprint ${config.realisaprint.mock ? 'MOCK' : 'live'}, payment ${config.payment.provider})`));
}

module.exports = app;
