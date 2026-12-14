# BMGRAPHIC online print shop

The online shop of BMGRAPHIC, a print and communication agency. Customers pick a product, configure it, get a price, download the template, upload their print files and pay. The order is then sent to Realisaprint, a print-on-demand supplier, which prints it and ships it under BMGRAPHIC's name. Nobody has to copy anything from one system to another.

I built it from the first sketch to the server: the storefront, the admin area, the integrations and the deployment. It's Node.js 22 and Express 5 with EJS templates and SQLite (`better-sqlite3`), packaged with Docker. [PROJECT-OVERVIEW.md](PROJECT-OVERVIEW.md) explains what each folder and file is for.

```
customer ──► bmgraphic.fr (this app) ──► Realisaprint API (prices, orders) and FTP (print files)
                    └──► Mollie (payment) ──► webhook back to the site
```

## How an order goes through

1. **Catalogue.** In the admin you choose which Realisaprint products to sell and give each one your own title, text and photo.
2. **Price.** The site asks Realisaprint for its price before tax, multiplies it by `PRICE_MULTIPLIER` (the margin) and adds 20% VAT. The customer never sees Realisaprint's price, name or links.
3. **Files.** The customer downloads the template and uploads one file per side (front, back, cut line...). Sizes and formats come from Realisaprint. Each file is checked by its extension and its real content, then renamed the way Realisaprint expects.
4. **Payment.** Mollie's hosted page handles the card, so card details never reach this server. The webhook only tells the site to go and check: an order counts as paid once the site has asked Mollie itself, so a fake notification can't mark it paid.
5. **Sending it to the printer.** Once paid, the site creates the Realisaprint order (`create_order`) and uploads the files by FTP into a folder named after the order. That happens on its own with `REALISAPRINT_AUTO_ORDER=1`, or from a button in the admin. Without API order access, the admin can download the files and pass the order on by hand.
6. **Tracking.** Every 5 minutes the site reads the XML status files Realisaprint drops on FTP (files checked, printing, shipped), and every 30 minutes it also asks `get_order` in case a file was missed. The customer's order page updates, they get an email when the parcel ships, and the admin is warned if Realisaprint reports a problem.

### The 15-second limit

In test mode Realisaprint accepts one call every 15 seconds per function, and a new configuration needs two calls (save, then price). In production there's no limit. The site handles both: every call goes through a queue that waits as long as needed (`REALISAPRINT_MIN_INTERVAL_MS`), options and prices are cached for 12 to 24 hours so the same configuration is never asked twice, options for active products are loaded in the background, and while the queue runs the customer sees roughly how many seconds the price will take.

### Test mode

In Realisaprint's test mode every price is 100 € before tax and nothing is printed. Opening the shop for real means asking Realisaprint to switch the account to production, turn on real prices and order creation by API, and send the FTP credentials.

`REALISAPRINT_MOCK=1` runs everything on built-in demo data with no API calls, which is handy for working offline.

## Payments and legal pages

I chose Mollie because it had the lowest fees with no subscription when I compared providers in November 2026 (1.20% + 0.25 € per European card, against 1.5% + 0.25 € at Stripe), it supports Cartes Bancaires, Apple Pay, PayPal and SEPA, and 3-D Secure is built in.

The site has the pages a French online shop needs: legal notice, terms of sale for custom print (including the fact that personalised goods can't be returned, which the customer also ticks at checkout), a privacy policy, and a cookie notice. It only sets one strictly necessary session cookie, so it doesn't need a consent banner. Invoices are numbered in sequence, and accepting the terms is recorded with the date and IP for each order. Company details go in `.env` (`COMPANY_*`).

## Running it locally

```bash
npm install
npm run dev        # http://localhost:3000, demo data, demo payment, admin password "admin"
```

## Deploying it

The app container only listens on `127.0.0.1:3100`, so it sits behind a reverse proxy and doesn't clash with other containers. The repo has a script for an existing nginx and a Caddyfile for running Caddy in Docker instead.

1. Point `bmgraphic.fr` and `www.bmgraphic.fr` at the server with A records.
2. Copy the code to the server, then run `bash deploy/setup-env.sh` in the project folder. It creates `.env`, generates the secrets and the admin password (shown once), and asks for the domain, the Realisaprint and Mollie keys and the contact details. Anything you don't have yet can be skipped and added later in `.env`.
3. Start it:
   ```bash
   docker compose up -d --build
   curl -s http://127.0.0.1:3100/healthz      # should print {"ok":true,...}
   ```
4. Put it online with HTTPS, either with nginx:
   ```bash
   bash deploy/install-nginx.sh bmgraphic.fr you@example.com
   ```
   which adds the nginx site (uploads up to 250 MB), reloads nginx without touching other sites and gets a Let's Encrypt certificate with automatic renewal; or, if ports 80 and 443 are free, with the Caddy container: `docker compose --profile caddy up -d`.
5. Back up every night, for example at 3:15:
   ```bash
   15 3 * * * /home/<user>/bmgraphic-site/deploy/backup.sh >> /home/<user>/bmgraphic-backup.log 2>&1
   ```
   and copy the backups off the server from time to time.

To update later, copy the new code over and run `docker compose up -d --build` again. `.env` and `data/` are kept.

Before going live, it's worth deploying with `REALISAPRINT_MOCK=0`, the Realisaprint test key and a Mollie `test_` key, and placing an order from start to finish. Once Realisaprint has validated it, swap in the production key, the FTP credentials, `REALISAPRINT_AUTO_ORDER=1` and the Mollie `live_` key.

## The admin area

At `/admin`:

- **Orders**: paid orders with their margin, customer details and files, a button to send them to Realisaprint, a manual "transmitted" status, internal notes and history
- **Catalogue**: add products from the Realisaprint list, change their title, text, photo, category and order, hide them, and clear the price cache
- **Messages**: what people sent through the contact form
- **Logo**: the main logo and a light version for the dark footer, at the bottom of the catalogue page

Brand colours are set in `.env` with `BRAND_PRIMARY` and `BRAND_ACCENT`.

## Security

Secrets only live in `.env`, which is never committed, and the API keys are only used on the server. The site uses HTTPS with HSTS, a strict Content Security Policy, CSRF tokens on every form, secure session cookies, and rate limits on prices, forms and the admin login. Uploads are checked, renamed and stored outside the web root. The container runs as a non-root user. Print files are deleted 6 months after the order, and abandoned carts after 7 days.

## License

The code is public so people can read it, but all rights are reserved: there's no license to reuse, copy or redistribute it (`"license": "UNLICENSED"` in `package.json`). The BMGRAPHIC name, logo and illustrations belong to BMGRAPHIC SAS.
