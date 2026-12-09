'use strict';
// Copy of every paid site invoice into Invoice Ninja (INVOICENINJA_URL).
//
// The site stays the issuer: it numbers its invoices in its own series (WEB-2026-00001…),
// distinct from the invoices made by hand in Invoice Ninja, so the two series
// never collide. Each paid order is sent once with the same number, lines, VAT and total,
// then marked as paid with the Mollie payment. Nothing is e-mailed by Invoice Ninja: the
// customer already received the site's confirmation.
//
// Safe to call again: the invoice is looked up by its number before anything is created.
const config = require('../config');
const { db, logEvent } = require('../db');
const mailer = require('./mailer');

const nj = config.invoiceNinja;

async function api(method, path, body) {
  const res = await fetch(`${nj.url}/api/v1${path}`, {
    method,
    headers: { 'X-API-TOKEN': nj.token, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = null; }
  if (!res.ok) {
    const detail = data && (data.message || JSON.stringify(data.errors || {}));
    throw new Error(`Invoice Ninja ${method} ${path.split('?')[0]} : ${res.status} ${detail || text.slice(0, 200)}`);
  }
  return data;
}

// Invoice Ninja identifies countries by its own ids: read them once from /statics.
let countryIds = null;
async function countryId(iso2) {
  if (!countryIds) {
    const statics = await api('GET', '/statics');
    countryIds = Object.fromEntries((statics.countries || []).map((c) => [String(c.iso_3166_2).toUpperCase(), String(c.id)]));
  }
  return countryIds[String(iso2 || 'FR').toUpperCase()] || countryIds.FR || '';
}

async function findOrCreateClient(order) {
  const c = order.customer;
  const found = await api('GET', `/clients?email=${encodeURIComponent(c.email)}&per_page=5`);
  const existing = (found.data || []).find((cl) => !cl.is_deleted && (cl.contacts || []).some((ct) => String(ct.email).toLowerCase() === c.email));
  if (existing) return existing.id;
  const ship = c.shipping_same === false && c.shipping ? c.shipping : null;
  const client = {
    name: c.company || `${c.firstname} ${c.lastname}`.trim(),
    vat_number: c.vat_number || '',
    id_number: c.siret || '',
    phone: c.phone || '',
    address1: c.address1 || '', address2: c.address2 || '', city: c.city || '', postal_code: c.zip || '',
    country_id: await countryId(c.country),
    private_notes: `Client créé automatiquement depuis bmgraphic.fr (commande ${order.reference}).`,
    contacts: [{ first_name: c.firstname || '', last_name: c.lastname || '', email: c.email, phone: c.phone || '' }],
  };
  if (ship) {
    Object.assign(client, {
      shipping_address1: ship.address1 || '', shipping_address2: ship.address2 || '', shipping_city: ship.city || '',
      shipping_postal_code: ship.zip || '', shipping_country_id: await countryId(ship.country),
    });
  }
  const created = await api('POST', '/clients', client);
  return created.data.id;
}

function invoicePayload(order, clientId) {
  const date = new Date(order.paid_at).toISOString().slice(0, 10);
  return {
    client_id: clientId,
    number: order.invoice_number,
    date,
    due_date: date,
    po_number: order.reference,
    // One line per product, at its total price HT (delivery included), as on the site invoice.
    line_items: order.items.map((i) => ({
      product_key: i.title,
      notes: [String(i.details || '').split('\n').slice(1).join(' · '), `Quantité : ${i.quantity} ex. · Livraison incluse`, `Réf. ${i.rp_reference || order.reference}`].filter(Boolean).join('\n'),
      cost: i.retail_ht,
      quantity: 1,
      type_id: '1',
    })),
    // VAT on the total HT, rounded once: the same calculation as the site (src/pricing.js).
    tax_name1: config.pricing.vatExempt ? '' : nj.taxName,
    tax_rate1: config.pricing.vatExempt ? 0 : Math.round(config.pricing.vatRate * 10000) / 100,
    uses_inclusive_taxes: false,
    public_notes: `Commande ${order.reference} passée sur bmgraphic.fr, payée en ligne par carte le ${new Date(order.paid_at).toLocaleDateString('fr-FR')}.`,
    private_notes: `Facture émise par le site bmgraphic.fr (série ${config.invoicing.prefix}). Ne pas modifier : la facture de référence est celle du site.`,
  };
}

/** Send one paid order to Invoice Ninja. Returns the Invoice Ninja invoice id. */
async function pushOrder(order) {
  if (!nj.token) throw new Error('INVOICENINJA_TOKEN manquant dans .env');
  if (!order.invoice_number || !order.paid_at) throw new Error('commande sans facture');
  const num = encodeURIComponent(order.invoice_number);
  const found = await api('GET', `/invoices?number=${num}&per_page=5`);
  let invoice = (found.data || []).find((inv) => inv.number === order.invoice_number && !inv.is_deleted);
  if (!invoice) {
    const clientId = await findOrCreateClient(order);
    invoice = (await api('POST', '/invoices?mark_sent=true', invoicePayload(order, clientId))).data;
    logEvent(order.id, `Facture ${order.invoice_number} créée dans Invoice Ninja`);
  }
  if (Math.abs(Number(invoice.amount) - order.total_ttc) > 0.005) {
    // Never silently keep a copy that differs from the real invoice.
    throw new Error(`montant différent dans Invoice Ninja (${invoice.amount} € au lieu de ${order.total_ttc} €) : vérifiez la facture ${order.invoice_number}`);
  }
  if (Number(invoice.balance) > 0.005) {
    await api('POST', '/payments?email_receipt=false', {
      client_id: invoice.client_id,
      amount: Number(invoice.balance),
      date: new Date(order.paid_at).toISOString().slice(0, 10),
      type_id: nj.paymentTypeId,
      transaction_reference: order.payment_id || order.reference,
      private_notes: `Paiement en ligne (${order.payment_provider || 'carte'}) – commande ${order.reference}`,
      invoices: [{ invoice_id: invoice.id, amount: Number(invoice.balance) }],
    });
    logEvent(order.id, `Paiement enregistré dans Invoice Ninja (${order.invoice_number})`);
  }
  return invoice.id;
}

const MAX_ATTEMPTS = 8;
let running = false;

/** Send every paid order waiting for Invoice Ninja (new payments, and retries after an error). */
async function syncPending() {
  if (!nj.enabled || !nj.token || running) return;
  running = true;
  try {
    const rows = db.prepare("SELECT id FROM orders WHERE ninja_state IN ('pending', 'error') AND ninja_attempts < ? ORDER BY id").all(MAX_ATTEMPTS);
    for (const { id } of rows) {
      const order = require('./orders').getOrderById(id);
      try {
        const invoiceId = await pushOrder(order);
        db.prepare("UPDATE orders SET ninja_state = 'done', ninja_invoice_id = ?, ninja_error = NULL, ninja_synced_at = ? WHERE id = ?").run(invoiceId, Date.now(), id);
      } catch (e) {
        const attempts = (order.ninja_attempts || 0) + 1;
        db.prepare("UPDATE orders SET ninja_state = 'error', ninja_error = ?, ninja_attempts = ? WHERE id = ?").run(String(e.message).slice(0, 500), attempts, id);
        logEvent(id, `Erreur Invoice Ninja (essai ${attempts}) : ${e.message}`);
        console.error('[invoiceninja]', order.invoice_number, e.message);
        if (attempts === 3 || attempts === MAX_ATTEMPTS) {
          await mailer.toAdmin(`Facture ${order.invoice_number} non copiée dans Invoice Ninja`,
            `La facture ${order.invoice_number} (commande ${order.reference}) n'a pas pu être copiée dans Invoice Ninja après ${attempts} essais${attempts === MAX_ATTEMPTS ? ' : le site ne réessaiera plus tout seul' : ''}.\n\nErreur : ${e.message}\n\nRéessayer : ${config.baseUrl}/admin/commandes/${id}`);
        }
      }
    }
  } finally { running = false; }
}

module.exports = { pushOrder, syncPending, MAX_ATTEMPTS };
