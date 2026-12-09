# BMGRAPHIC site – project overview

This file explains how the project is organised: what each folder and file is for, and where to look when you want to change something.
For installation and going live, see [README.md](README.md).

## What the site does

`bmgraphic.fr` has two jobs:

1. **Online print shop** connected to the **Realisaprint API**. The customer picks a product, gets a price (Realisaprint price × `PRICE_MULTIPLIER` + VAT), downloads the template (gabarit), uploads their print files and pays online with **Mollie**. The paid order is then sent to Realisaprint, which prints and ships it.
2. **Agency showcase** (identity, print design, web, covering, marketing, photo, video, 3D, flocking…) with a **"Demander un devis"** quote form for custom work.

Tech stack: **Node.js 22 + Express 5**, **EJS** templates, **SQLite** (`better-sqlite3`), packaged with **Docker**.

```
Customer ──► bmgraphic.fr (this app) ──► Realisaprint API (prices, orders) + FTP (print files)
                    └──► Mollie (payment) ──► webhook back to the site
```

## Folder structure

```
bmgraphic-site/
├── src/                     Server code (Node.js)
│   ├── server.js            Entry point: Express setup, security headers, sessions, routes
│   ├── config.js            Reads every setting from environment variables (.env)
│   ├── db.js                SQLite database: tables and migrations
│   ├── seed.js              First products put in the catalogue on a new database
│   ├── pricing.js           Realisaprint price → BMGRAPHIC retail price (HT / TTC)
│   ├── jobs.js              Background tasks: order status sync, cleanup, cache warm-up
│   ├── data/
│   │   └── catalogue-rp.js  Full catalogue: every Realisaprint product, categories, images
│   ├── routes/
│   │   ├── shop.js          Public pages: home, catalogue, product, cart, checkout, quote, contact
│   │   ├── admin.js         Admin area (/admin): orders, catalogue, messages
│   │   ├── legal.js         Legal pages (mentions légales, CGV, confidentialité, cookies)
│   │   └── webhook.js       Mollie payment notifications
│   ├── services/
│   │   ├── quotes.js        Price calculation (queued: Realisaprint allows 1 call / 15 s)
│   │   ├── orders.js        Orders, continuous invoice numbers, sending to Realisaprint
│   │   ├── files.js         Upload checks (real file type) and renaming for Realisaprint
│   │   └── mailer.js        E-mails (SMTP)
│   ├── payments/index.js    Payment providers (Mollie, or "demo" for testing)
│   ├── realisaprint/
│   │   ├── client.js        Realisaprint API client with the 15-second queue
│   │   └── mock.js          Fake API data, used when REALISAPRINT_MOCK=1
│   └── util/                Small helpers: categories, price display, demo PDF templates
│
├── views/                   Page templates (EJS)
│   ├── *.ejs                Public pages (home, catalogue, product, cart, checkout, devis…)
│   ├── admin/               Admin pages
│   ├── legal/               Legal pages
│   └── partials/            Shared pieces: header, footer, product card, icons, totals
│
├── public/                  Static files served at /static
│   ├── css/                 style.css (site), invoice.css (printable invoice)
│   ├── js/                  app.js (site behaviour), theme.js (light/dark mode)
│   ├── fonts/               Inter Tight + Holimount (subset)
│   └── img/
│       ├── logo*.png, favicon.png
│       ├── products/        One illustration per product (rp-<id>.svg) + default images
│       ├── categories/      One illustration per category
│       └── illus/           Home page / services illustrations (webp)
│
├── tools/
│   ├── illustrations.js     Regenerates public/img/products/rp-*.svg and categories/*.svg
│   └── assets/              Logos used by that generator
│
├── deploy/                  Server scripts
│   ├── setup-env.sh         Creates the .env file and generates secrets
│   ├── install-nginx.sh     Publishes the site with nginx + free HTTPS certificate
│   ├── nginx-bmgraphic.conf nginx configuration
│   ├── Caddyfile            Alternative to nginx (Caddy)
│   └── backup.sh            Nightly backup of the database and uploaded files
│
├── Dockerfile, docker-compose.yml   Run the site in Docker
├── .env.example             List of every setting (copy to .env and fill in; .env is never committed)
├── package.json             Dependencies and npm scripts
├── README.md                Full technical documentation (English)
└── PROJECT-OVERVIEW.md      This file
```

Not in git (see `.gitignore`): `node_modules/`, `data/` (database and customer uploads), `.env` (secrets) and logs.

## Where to change what

| I want to…                                   | Look in                                              |
|----------------------------------------------|------------------------------------------------------|
| Change prices / margin                       | `PRICE_MULTIPLIER` in `.env`, logic in `src/pricing.js` |
| Add or hide a product                        | Admin > Catalogue, or `src/data/catalogue-rp.js`     |
| Change a page's text or layout               | `views/<page>.ejs`                                   |
| Change colours / design                      | `public/css/style.css` (brand colours also in `.env`) |
| Change company info (SIRET, address…)        | `COMPANY_*` in `.env`                                |
| Change legal pages                           | `views/legal/`                                       |
| Regenerate product illustrations             | `node tools/illustrations.js`                        |

## Run it

```bash
npm install
npm run dev        # offline demo: fake Realisaprint data, demo payment, admin password "admin"
```

Open http://localhost:3000 (admin at `/admin`). Production: see README section 4.
