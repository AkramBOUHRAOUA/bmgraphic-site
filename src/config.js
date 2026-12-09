'use strict';
// All settings come from environment variables (see .env.example).
// Secrets (API key, payment key, passwords) must NEVER be committed.

const env = process.env;

function bool(v, def = false) {
  if (v === undefined || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}

// Social link: empty = default, "-" = hidden.
const social = (v, def) => (v === '-' ? '' : v || def);

const config = {
  env: env.NODE_ENV || 'development',
  port: parseInt(env.PORT || '3000', 10),
  baseUrl: (env.BASE_URL || 'http://localhost:3000').replace(/\/$/, ''),
  dataDir: env.DATA_DIR || require('path').join(__dirname, '..', 'data'),
  sessionSecret: env.SESSION_SECRET || '',
  trustProxy: bool(env.TRUST_PROXY, true),

  realisaprint: {
    baseUrl: (env.REALISAPRINT_BASE_URL || 'https://www.realisaprint.com/api').replace(/\/$/, ''),
    shopId: env.REALISAPRINT_SHOP_ID || '',
    apiKey: env.REALISAPRINT_API_KEY || '',
    // Offline demo data instead of calling the real API.
    mock: bool(env.REALISAPRINT_MOCK, false),
    // Minimum delay between two calls of the same function. Production has no limit any more
    // (test mode had 15 s per IP and per function: use 16500 there).
    minIntervalMs: parseInt(env.REALISAPRINT_MIN_INTERVAL_MS || '500', 10),
    // Calls of the same function allowed at the same time (production: a few; test mode: 1).
    concurrency: Math.max(1, parseInt(env.REALISAPRINT_CONCURRENCY || '1', 10) || 1),
    // Automatically send paid orders to Realisaprint (needs create_order access).
    autoOrder: bool(env.REALISAPRINT_AUTO_ORDER, false),
    controlFile: bool(env.REALISAPRINT_BAT, false),
    ftp: {
      host: env.REALISAPRINT_FTP_HOST || '',
      port: parseInt(env.REALISAPRINT_FTP_PORT || '21', 10),
      user: env.REALISAPRINT_FTP_USER || '',
      password: env.REALISAPRINT_FTP_PASSWORD || '',
      secure: bool(env.REALISAPRINT_FTP_SECURE, false),
      baseDir: env.REALISAPRINT_FTP_DIR || '/',
    },
    // Second FTP account where Realisaprint drops one XML file per status change (API orders only).
    ftpXml: {
      user: env.REALISAPRINT_FTP_XML_USER || '',
      password: env.REALISAPRINT_FTP_XML_PASSWORD || '',
      dir: env.REALISAPRINT_FTP_XML_DIR || '/',
    },
    cacheHours: parseFloat(env.REALISAPRINT_CACHE_HOURS || '24'),
  },

  pricing: {
    multiplier: parseFloat(env.PRICE_MULTIPLIER || '1.5'),
    vatRate: parseFloat(env.VAT_RATE || '0.20'),
    // true = company is VAT-exempt (franchise en base, art. 293 B du CGI): no VAT shown or charged.
    vatExempt: bool(env.VAT_EXEMPT, false),
    shippingCountries: (env.SHIP_COUNTRIES || 'FR').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
  },

  payment: {
    provider: env.PAYMENT_PROVIDER || 'mollie', // mollie | demo
    mollieApiKey: env.MOLLIE_API_KEY || '',
  },

  mail: {
    host: env.SMTP_HOST || '',
    port: parseInt(env.SMTP_PORT || '587', 10),
    secure: bool(env.SMTP_SECURE, false),
    user: env.SMTP_USER || '',
    password: env.SMTP_PASSWORD || '',
    from: env.MAIL_FROM || 'BMGRAPHIC <commande@bmgraphic.fr>',
    adminTo: env.ADMIN_EMAIL || 'commande@bmgraphic.fr',
  },

  admin: {
    user: env.ADMIN_USER || 'admin',
    password: env.ADMIN_PASSWORD || '',
  },

  uploads: {
    maxFileMb: parseInt(env.MAX_UPLOAD_MB || '200', 10),
    // Protection against filling the disk: per cart, per IP, and a free-space floor.
    maxCartItems: parseInt(env.MAX_CART_ITEMS || '20', 10),
    maxCartMb: parseInt(env.MAX_CART_UPLOAD_MB || '1024', 10),
    maxUploadsPerHour: parseInt(env.MAX_UPLOADS_PER_HOUR || '30', 10),
    minFreeDiskGb: parseFloat(env.MIN_FREE_DISK_GB || '5'),
  },

  // Brand colours (hex). Empty = defaults from public/css/style.css.
  brand: {
    primary: env.BRAND_PRIMARY || '',
    primary2: env.BRAND_PRIMARY_2 || '',
    accent: env.BRAND_ACCENT || '',
    accentDark: env.BRAND_ACCENT_DARK || '',
    highlight: env.BRAND_HIGHLIGHT || '',
  },

  // Site invoices: own series "<prefix>-<year>-00001", distinct from the invoices made by hand in Invoice Ninja.
  invoicing: {
    prefix: (env.INVOICE_PREFIX || 'WEB').replace(/[^A-Za-z0-9]/g, '') || 'WEB',
  },
  // Copy of each paid invoice into Invoice Ninja (src/services/invoiceninja.js).
  invoiceNinja: {
    enabled: bool(env.INVOICENINJA_ENABLED, false),
    url: (env.INVOICENINJA_URL || 'https://facturation.bmgraphic.fr').replace(/\/+$/, ''),
    token: env.INVOICENINJA_TOKEN || '',
    taxName: env.INVOICENINJA_TAX_NAME || 'T.V.A',
    // Payment type "Credit Card Other" in Invoice Ninja.
    paymentTypeId: env.INVOICENINJA_PAYMENT_TYPE || '12',
  },
  // Legal information shown on the legal pages and invoices.
  company: {
    name: env.COMPANY_NAME || 'BMGRAPHIC',
    legalForm: env.COMPANY_LEGAL_FORM || 'SAS (société par actions simplifiée)',
    capital: env.COMPANY_CAPITAL || '1 000 €',
    address: env.COMPANY_ADDRESS || '24 B rue Rabutin Chantal, 13009 Marseille, France',
    siret: env.COMPANY_SIRET || '921 654 455 00028',
    rcs: env.COMPANY_RCS || 'RCS Marseille 921 654 455',
    vatNumber: env.COMPANY_VAT || 'FR08921654455',
    director: env.COMPANY_DIRECTOR || 'Mehdi Bouzouidja, Président',
    email: env.COMPANY_EMAIL || 'commande@bmgraphic.fr',
    phone: env.COMPANY_PHONE || '',
    mediator: env.COMPANY_MEDIATOR || 'CM2C',
    // Consumer mediator (art. L612-1 and L641-1 Code de la consommation): shown on the site, CGV, order form, invoice and e-mail.
    mediation: {
      name: env.MEDIATOR_NAME || 'CM2C',
      address: env.MEDIATOR_ADDRESS || '49 rue de Ponthieu, 75008 Paris',
      phone: env.MEDIATOR_PHONE || '01 89 47 00 14',
      url: env.MEDIATOR_URL || 'https://www.cm2c.net/declarer-un-litige.php',
      email: env.MEDIATOR_EMAIL || 'litiges@cm2c.net',
    },
    host: env.HOST_INFO || 'DigitalOcean, LLC – 101 6th Avenue, New York, NY 10013, USA – www.digitalocean.com',
    iban: env.COMPANY_IBAN || '',
    hours: env.COMPANY_HOURS || '',
    facebook: social(env.SOCIAL_FACEBOOK, 'https://www.facebook.com/StudioBMgraphic/'),
    instagram: social(env.SOCIAL_INSTAGRAM, 'https://www.instagram.com/bmgraphic.fr/'),
    whatsapp: social(env.SOCIAL_WHATSAPP, ''),
    tiktok: social(env.SOCIAL_TIKTOK, 'https://www.tiktok.com/@bmgraphicfr'),
    // TikTok videos shown on the home page: links separated by commas or spaces.
    tiktokVideos: String(env.TIKTOK_VIDEOS || [
      'https://www.tiktok.com/@bmgraphicfr/video/7333323833492999457',
      'https://www.tiktok.com/@bmgraphicfr/video/7714666976232213799',
      'https://www.tiktok.com/@bmgraphicfr/video/7708485489791126817',
      'https://www.tiktok.com/@bmgraphicfr/video/7709762880488410400',
    ].join(' ')).split(/[\s,]+/)
      .map((url) => ({ url, id: (url.match(/\/video\/(\d{15,25})/) || [])[1] })).filter((v) => v.id).slice(0, 12),
  },
};

if (config.env === 'production' && !env.PRICE_MULTIPLIER) {
  throw new Error('PRICE_MULTIPLIER must be set in production');
}

if (!config.sessionSecret) {
  if (config.env === 'production') {
    throw new Error('SESSION_SECRET must be set in production');
  }
  config.sessionSecret = 'dev-only-insecure-secret';
}

module.exports = config;
