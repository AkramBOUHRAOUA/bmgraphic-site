# BMGRAPHIC – online print shop

> **Project structure: see [PROJECT-OVERVIEW.md](PROJECT-OVERVIEW.md).**

A complete web-to-print shop for BMGRAPHIC, built on the Realisaprint API (v2.24), packaged with Docker.

Customers pick a product, configure it, get a price, download the template (gabarit), upload their print files and pay online. BMGRAPHIC then sends the order to Realisaprint, which prints and ships it. Realisaprint bills BMGRAPHIC by monthly direct debit.

---

## 1. How it works

```
Customer ──► bmgraphic.fr (this app, Docker) ──► Realisaprint API (prices, orders)
                 │                          └──► Realisaprint FTP (print files)
                 └──► Mollie (secure card payment) ──► BMGRAPHIC bank account
```

1. **Catalogue**: you choose which Realisaprint products to sell (Admin > Catalogue) and give each one your own title, text and photo.
2. **Price**: the site asks Realisaprint for its price (HT, before tax), multiplies it by `PRICE_MULTIPLIER` (your margin), then adds 20 % VAT. The customer never sees the Realisaprint price, name or links.
3. **Files**: after the price is calculated, the customer downloads the template and uploads one file per side (front, back, cut line…). Sizes and accepted formats come from Realisaprint. Files are checked (extension and real content) and renamed to the format Realisaprint requires.
4. **Payment**: Mollie's hosted page (card, Apple Pay, etc.). Card data never touches your server. The order counts as paid only after the site checks it with Mollie itself, so a fake notification can't mark an order as paid.
5. **Sending to Realisaprint**: once the order is paid, the site creates the Realisaprint order (`create_order`) and uploads the files by FTP into a folder named after the order reference. This happens automatically if `REALISAPRINT_AUTO_ORDER=1`, or when you click a button in the admin. Until Realisaprint gives you API order access and FTP credentials, you can download the files in the admin and pass the order on by hand.
6. **Tracking**: every 5 minutes the site reads the XML files Realisaprint drops on the XML FTP account (files checked, printing, shipped), and every 30 minutes it also asks `get_order` as a fallback. It updates the customer's order page, e-mails them when the parcel ships and alerts the admin when Realisaprint reports a problem.

### Call limit

In **test mode** Realisaprint accepts one call every 15 seconds per function (`REALISAPRINT_MIN_INTERVAL_MS=16500`). In **production** there is no limit any more (`REALISAPRINT_MIN_INTERVAL_MS=500`). The site handles both:
- every call goes through a queue that waits the required time;
- product options and prices are cached for 12 to 24 hours, so the same configuration is never asked twice;
- options for active products are pre-loaded in the background;
- the customer sees a "calculating your price, about N seconds" message while the queue runs.

A new configuration costs 2 calls (save + price): in production a price takes a few seconds, in test mode up to about 30 seconds.

### Test mode

In Realisaprint test mode, **every price is 100 € HT** and orders are never printed. To open the shop you must ask Realisaprint to:
1. switch the shop to **production** after their validation,
2. enable **real prices** ("récupération des prix réels"),
3. enable **order creation by API** ("création de commande par API"),
4. send the **FTP credentials** for files (they are blank in your welcome e-mail).

`REALISAPRINT_MOCK=1` runs the site with built-in demo data and no API calls, so you can try everything offline.

---

## 2. Online payment: recommendation

| Provider | EU consumer card | Monthly fee | On a 100 € order |
|---|---|---|---|
| **Mollie** (recommended) | **1.20 % + 0.25 €** | none | **1.45 €** |
| Stripe | 1.5 % + 0.25 € | none | 1.75 € |
| PayPlug Starter | 1.5 % + 0.25 € | 10 €/month | 1.75 € + subscription |
| SumUp (online links) | 2.5 % | none | 2.50 € |
| PayPal | about 2.9 % + fixed fee | none | about 3.20 € |
| Bank solution (Up2pay, Monetico, Systempay, Sogenactif) | negotiated with your bank | usually a monthly subscription + setup fee | only worth it at high volume |

Prices are from the providers' public pages in November 2026 (Mollie's card-payments page, stripe.com/fr/pricing). Business and premium cards cost more everywhere (Mollie 2.90 % + 0.25 €). Check the rate in your contract when you sign up.

**Why Mollie**: it has the lowest fee with no subscription, it's an EU payment institution (Netherlands) used by many French shops, it supports Cartes Bancaires, Apple Pay, PayPal and SEPA, and 3-D Secure (the strong authentication banks require) is built in. You open a free account at mollie.com with your SIRET and IBAN; money is paid out to your business account.

---

## 3. Legal checklist (France)

Already on the site:
- **Mentions légales** (LCEN): publisher, director of publication, host.
- **CGV** for custom print: prices, ordering, payment, customer's responsibility for files and image rights, delivery, **no right of withdrawal for personalised goods** (art. L221-28 3° Code de la consommation, which the customer also ticks at checkout), the mandatory legal-guarantee text, and B2B clauses.
- **Privacy policy (RGPD)**: purposes, legal bases, retention periods, processors (printer, Mollie, host), rights, CNIL.
- **Cookies**: only a session cookie that's strictly necessary, so no consent banner is legally required (an information notice is shown). If you add Google Analytics or a Facebook pixel later, you'll need a real consent banner.
- **Invoices** with the mandatory details, numbered in sequence (F2026-00001…).
- CGV acceptance is recorded with date and IP for each order.

**You still need to:**
1. Check your company details in `.env` (`COMPANY_*`). Legal form, capital, RCS, SIRET, VAT number, address and president are already filled in from the company register. Add the contact email and phone.
2. **Sign up with a consumer mediator** (médiateur de la consommation). It's required for any site that sells to individuals, and costs roughly 50 to 150 € per year (for example CM2C, Medicys or AME Conso). Put its name and website in `COMPANY_MEDIATOR`.
3. From **1 September 2026**, every French company must be able to **receive** electronic invoices, and SMEs must **send** them from September 2027. Your Invoice Ninja, or an approved platform (PA), can handle this. Ask your accountant.
4. Keep invoices for 10 years (the backup script below helps).
5. Only use photos you own or have a licence for. The product images included are neutral placeholders: replace them with your own photos in Admin > Catalogue.

---

## 4. Install on the server (VOTRE_IP_SERVEUR)

The app container only listens on `127.0.0.1:3100`, so it won't clash with your other containers.

### 4.1 Point the domain
At your registrar, create **A** records for `bmgraphic.fr` and `www.bmgraphic.fr` pointing to `VOTRE_IP_SERVEUR`.

### 4.2 Check the server
```bash
ssh utilisateur@VOTRE_IP_SERVEUR
docker compose version   # needs v2 (or docker-compose >= 1.28)
```
Your server already runs **nginx on port 80**, so the site goes through that nginx (step 4.6). The app itself only listens on `127.0.0.1:3100`.

### 4.3 Copy the code
From your computer (in the folder where you downloaded `bmgraphic-site.tar.gz`):
```bash
scp bmgraphic-site.tar.gz utilisateur@VOTRE_IP_SERVEUR:~
ssh utilisateur@VOTRE_IP_SERVEUR
mkdir -p ~/bmgraphic-site && tar -xzf bmgraphic-site.tar.gz -C ~/bmgraphic-site && cd ~/bmgraphic-site
```

### 4.4 Configure
Run this **in the terminal**, inside the `bmgraphic-site` folder:
```bash
bash deploy/setup-env.sh
```
It creates the `.env` file, generates the secret keys and the admin password (shown once, so write it down), and asks for your domain, Realisaprint API key, Mollie key and contact details. You can press Enter to skip anything you don't have yet.

To change a setting later, open the file with `nano .env`. Each line is just `NAME=value` (for example `COMPANY_PHONE=04 91 00 00 00`). Never paste commands into this file. Save with Ctrl+O, Enter, then quit with Ctrl+X, and restart the site (step 4.5).

### 4.5 Start the site
```bash
docker compose up -d --build
curl -s http://127.0.0.1:3100/healthz      # should print {"ok":true,...}
```

### 4.6 Publish it on your domain with HTTPS (needs sudo, and the domain pointing to the server)
```bash
bash deploy/install-nginx.sh bmgraphic.fr commande@bmgraphic.fr
```
Replace `bmgraphic.fr` with your domain and use your own email. The script:
1. creates the nginx site `/etc/nginx/sites-available/bmgraphic` (from `deploy/nginx-bmgraphic.conf`), which forwards `bmgraphic.fr` and `www.bmgraphic.fr` to `127.0.0.1:3100` and allows uploads up to 250 MB,
2. checks the nginx configuration and reloads it (your other sites are not touched),
3. installs certbot if needed,
4. gets a free Let's Encrypt certificate, turns on the HTTP-to-HTTPS redirect and sets up automatic renewal.

If ports 80 and 443 are not open yet in the firewall:
```bash
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable && sudo ufw status
```

### 4.7 Check
```bash
docker compose ps
docker compose logs -f web
curl -s http://127.0.0.1:3100/healthz
```
Open `https://bmgraphic.fr` and `https://bmgraphic.fr/admin`.

Before the domain is ready, you can preview the site from your computer through an SSH tunnel:
```bash
ssh -L 8081:127.0.0.1:3100 utilisateur@VOTRE_IP_SERVEUR
```
Then open http://localhost:8081 in your browser. Some features need HTTPS and the real domain (payment return, secure cookies), so use this only to look around.

### 4.8 Backups (every night at 3:15)
```bash
crontab -e
15 3 * * * /home/utilisateur/bmgraphic-site/deploy/backup.sh >> /home/utilisateur/bmgraphic-backup.log 2>&1
```
Also copy `~/bmgraphic-backups` off the server from time to time (or turn on DigitalOcean backups).

### 4.9 Update the site later
```bash
cd ~/bmgraphic-site && tar -xzf ~/bmgraphic-site.tar.gz && docker compose up -d --build   # .env and data/ are kept
```

---

## 5. Going live, step by step
1. Deploy with `REALISAPRINT_MOCK=0`, the Realisaprint test key and a Mollie **test_** key. Place a test order end-to-end (prices will show 100 € HT × `PRICE_MULTIPLIER`).
2. Send Realisaprint the test order references so they can validate, and ask for the 4 items in section 1.
3. Add the new API key, the FTP credentials and `REALISAPRINT_AUTO_ORDER=1`, then restart with `docker compose up -d`.
4. Swap in the Mollie **live_** key, and go.

## 6. Admin area (`/admin`)
- **Commandes**: paid orders, margin, customer details, files to download, a "send to Realisaprint" button, a manual "transmitted" status, internal notes and history.
- **Catalogue**: add products from the Realisaprint list, edit the title, text, photo, category and order, show or hide products, and clear the price cache.
- **Messages**: messages sent through the contact form.
- **Logo** (at the bottom of the Catalogue page): upload the main logo (header, invoices) and a light version for the dark footer. SVG or transparent PNG.
- **Colours**: set `BRAND_PRIMARY` (dark main colour) and `BRAND_ACCENT` (buttons) in `.env` as hex codes, then run `docker compose up -d`.

## 7. Local development
```bash
npm install
npm run dev        # http://localhost:3000, demo data, demo payment, admin password "admin"
```

## 8. Security
- Secrets only live in `.env` (never committed). The API key is used only on the server.
- HTTPS, HSTS, a strict Content Security Policy, CSRF tokens on every form, secure session cookies, and rate limits on price requests, forms and admin login.
- Uploads are checked by extension and content, renamed, and stored outside the web root.
- The container runs as a non-root user. The app is only reachable through the reverse proxy.
- Print files are deleted 6 months after the order; abandoned carts after 7 days.

## 9. License and brand

The source code is published for transparency and reference. **All rights reserved**: no license is granted to reuse, copy or redistribute it (see `"license": "UNLICENSED"` in `package.json`).
The BMGRAPHIC name, logo and illustrations are the exclusive property of BMGRAPHIC SAS and may not be reused.

Never commit the `.env` file or the `data/` folder: they hold the secret keys and the customers' orders.
