'use strict';
const crypto = require('crypto');
const path = require('path');
const ftp = require('basic-ftp');
const config = require('../config');
const { db, nextCounter, logEvent } = require('../db');
const rp = require('../realisaprint/client');
const files = require('./files');
const mailer = require('./mailer');
const { totals, euro } = require('../pricing');

// Customer-friendly labels for Realisaprint statuses (annexe 2 of the API doc).
const RP_STATUS = {
  2: 'En préparation', 3: 'En attente de fichier', 5: 'En attente de validation du BAT', 6: 'En impression',
  7: 'Expédiée', 16: "En cours d'annulation", 17: 'Vérification des fichiers', 18: 'Annulée', 19: 'Remboursée',
  20: 'En préparation', 21: 'En préparation', 22: 'Problème : nous vous contactons', 24: 'Pré-presse',
  26: "Bloquée à l'impression : nous vous contactons", 27: 'Prête à expédier', 30: "Bloquée à l'expédition", 31: 'Livrée', 34: 'Avoir',
};

const ORDER_STATUS = {
  pending_payment: 'En attente de paiement',
  paid: 'Payée',
  in_production: 'En production',
  shipped: 'Expédiée',
  delivered: 'Livrée',
  cancelled: 'Annulée',
  payment_failed: 'Paiement échoué',
};

function getOrder(reference) {
  const order = db.prepare('SELECT * FROM orders WHERE reference = ?').get(reference);
  if (!order) return null;
  return hydrate(order);
}
function getOrderById(id) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  return order ? hydrate(order) : null;
}
function hydrate(order) {
  order.customer = JSON.parse(order.customer);
  order.items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY position').all(order.id).map((i) => ({
    ...i,
    files_spec: JSON.parse(i.files_spec || '[]'),
    tracking: i.tracking ? JSON.parse(i.tracking) : null,
    variables: JSON.parse(i.variables || '{}'),
    uploaded: files.filesFor(`order-${order.id}`, `item-${i.position}`),
  }));
  order.status_label = ORDER_STATUS[order.status] || order.status;
  return order;
}

/** Create an order from the cart. Prices come from server-side quotes, never from the browser. */
function createFromCart(cart, cartOwner, customer) {
  if (!cart.items.length) throw new Error('Panier vide');
  const t = totals(cart.items);
  const token = crypto.randomBytes(16).toString('hex');
  const tx = db.transaction(() => {
    const info = db.prepare(`INSERT INTO orders(token, created_at, status, customer, total_ht, total_vat, total_ttc, supplier_total_ht, payment_provider)
      VALUES (?, ?, 'pending_payment', ?, ?, ?, ?, ?, ?)`).run(token, Date.now(), JSON.stringify(customer), t.ht, t.vat, t.ttc, t.supplier, config.payment.provider);
    const id = info.lastInsertRowid;
    const reference = `BMG${new Date().getFullYear()}${String(id).padStart(5, '0')}`;
    db.prepare('UPDATE orders SET reference = ? WHERE id = ?').run(reference, id);
    cart.items.forEach((item, idx) => {
      const position = idx + 1;
      db.prepare(`INSERT INTO order_items(order_id, position, title, rp_product, rp_stock, variables, code, quantity, details, files_spec, delai, supplier_ht, retail_ht, rp_reference)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, position, item.title, item.rp_product, item.rp_stock, JSON.stringify(item.variables || {}), item.code, item.quantity,
        item.details, JSON.stringify(item.files || []), item.delai, item.supplier_ht, item.retail_ht, `${reference}-${position}`);
      files.transferToOrder(cartOwner, item.key, id, position);
    });
    return id;
  });
  const id = tx();
  logEvent(id, 'Commande créée');
  return getOrderById(id);
}

async function markPaid(order, paymentInfo) {
  if (order.status !== 'pending_payment' && order.status !== 'payment_failed') return order;
  if (paymentInfo && paymentInfo.amount && Math.abs(paymentInfo.amount - order.total_ttc) > 0.01) {
    logEvent(order.id, `ALERTE : montant payé ${paymentInfo.amount} différent du total ${order.total_ttc}`);
    await mailer.toAdmin(`Montant incohérent ${order.reference}`, `Payé ${paymentInfo.amount} € pour un total de ${order.total_ttc} €. Vérifiez la commande.`);
    return order;
  }
  // Invoice numbers must be continuous with no gaps (French law): assign atomically, once.
  const invoice = db.transaction(() => {
    const cur = db.prepare('SELECT status FROM orders WHERE id = ?').get(order.id);
    if (!['pending_payment', 'payment_failed'].includes(cur.status)) return null;
    const year = new Date().getFullYear();
    const number = `${config.invoicing.prefix}-${year}-${String(nextCounter(`invoice-${year}`)).padStart(5, '0')}`;
    // Only real (live) payments go to Invoice Ninja; a Mollie test payment stays out of the accounts.
    const ninja = paymentInfo && paymentInfo.mode === 'live' ? 'pending' : 'test';
    db.prepare("UPDATE orders SET status = 'paid', paid_at = ?, invoice_number = ?, ninja_state = ? WHERE id = ?").run(Date.now(), number, ninja, order.id);
    return number;
  })();
  if (!invoice) return getOrderById(order.id);
  logEvent(order.id, `Paiement reçu (${paymentInfo ? paymentInfo.status : 'ok'}) – facture ${invoice}`);
  const fresh = getOrderById(order.id);
  await notifyPaid(fresh);
  require('./invoiceninja').syncPending().catch((err) => console.error('[invoiceninja]', err.message));
  if (config.realisaprint.autoOrder) {
    // Realisaprint is in production: every order sent is really printed and charged. A Mollie
    // TEST payment (fake card) must never start a real order; it stays for a manual decision.
    if (paymentInfo && paymentInfo.mode === 'live') {
      sendToSupplier(fresh).catch((err) => logEvent(order.id, `Erreur envoi Realisaprint : ${err.message}`));
    } else {
      logEvent(order.id, "Paiement de test : commande NON envoyée automatiquement à Realisaprint");
      await mailer.toAdmin(`Paiement de test ${order.reference}`, `Cette commande a été payée en mode test (Mollie) : elle n'a pas été envoyée à Realisaprint.\n${config.baseUrl}/admin/commandes/${order.id}`);
    }
  }
  return fresh;
}

async function notifyPaid(order) {
  const c = order.customer;
  const lines = order.items.map((i) => `- ${i.title} (x${i.quantity}) : ${euro(i.retail_ht)} HT`).join('\n');
  const md = config.company.mediation;
  await mailer.send({
    to: c.email,
    subject: `Confirmation de votre commande ${order.reference} – BMGRAPHIC`,
    text: `Bonjour ${c.firstname || ''} ${c.lastname || ''},\n\nMerci pour votre commande ${order.reference}. Votre paiement de ${euro(order.total_ttc)} a bien été reçu.\n\n${lines}\n\nSuivez votre commande et téléchargez votre facture ici :\n${config.baseUrl}/commande/${order.reference}?t=${order.token}\n\nÀ bientôt,\nL'équipe ${config.company.name}\n\nMédiation de la consommation : conformément aux dispositions du Code de la consommation concernant « le processus de médiation des litiges de la consommation », après nous avoir sollicités et à défaut de réponse vous satisfaisant, vous avez la possibilité de recourir gratuitement à une procédure de médiation de la consommation auprès de : ${md.name}, ${md.address} – Tél. : ${md.phone} – ${md.url} – ${md.email}`,
  });
  // Without automatic sending, the order waits for BMGRAPHIC to check the files and send it.
  const todo = config.realisaprint.autoOrder ? '' : "\n\nÀ FAIRE : vérifiez les fichiers du client, puis cliquez sur « Envoyer à Realisaprint » dans l'admin (la commande n'est PAS partie automatiquement).";
  await mailer.toAdmin(`Nouvelle commande payée ${order.reference}${config.realisaprint.autoOrder ? '' : ' – à vérifier et envoyer'}`, `${c.company || ''} ${c.firstname} ${c.lastname} – ${euro(order.total_ttc)} TTC\nCoût Realisaprint estimé : ${euro(order.supplier_total_ht)} HT\n\n${lines}${todo}\n\n${config.baseUrl}/admin/commandes/${order.id}`);
}

/** Create the Realisaprint order(s) and upload the files by FTP. Safe to call again after a failure. */
async function sendToSupplier(order) {
  const c = order.customer;
  const ship = c.shipping_same === false && c.shipping ? c.shipping : c;
  for (const item of order.items) {
    try {
      if (item.supplier_state !== 'sent') {
        // Codes "change regularly": regenerate one from the saved variables before ordering.
        let code = item.code;
        if (item.rp_product && Object.keys(item.variables).length) {
          const saved = await rp.saveConfiguration(item.rp_product, item.rp_stock, item.variables);
          if (saved.error) throw new Error(saved.error);
          code = saved.code;
        }
        const params = {
          code,
          quantity: item.quantity,
          control_file: config.realisaprint.controlFile,
          reference: item.rp_reference,
          company: ship.company || '',
          name: ship.lastname,
          surname: ship.firstname,
          phone: ship.phone || c.phone,
          email: c.email,
          address: [ship.address1, ship.address2].filter(Boolean).join(', '),
          zip: ship.zip,
          city: ship.city,
          country: ship.country || 'FR',
        };
        if (require('./quotes').isTextile(item.rp_product)) delete params.quantity;
        let res;
        try {
          res = await rp.createOrder(params);
        } catch (err) {
          // One-size textile (caps): Realisaprint wants the number of pieces after all.
          if (params.quantity !== undefined || !/quantity/i.test(String(err.message))) throw err;
          res = await rp.createOrder({ ...params, quantity: item.quantity });
        }
        db.prepare("UPDATE order_items SET supplier_state = 'sent', rp_order_id = ?, code = ?, last_error = NULL WHERE id = ?").run(String(res.id_order), code, item.id);
        logEvent(order.id, `Ligne ${item.position} : commande Realisaprint n° ${res.id_order} créée`);
      }
      if (item.files_state !== 'sent') {
        if (!config.realisaprint.ftp.host) {
          db.prepare("UPDATE order_items SET files_state = 'manual' WHERE id = ?").run(item.id);
          logEvent(order.id, `Ligne ${item.position} : FTP non configuré, fichiers à transmettre manuellement`);
        } else {
          await uploadFiles(order, item);
          db.prepare("UPDATE order_items SET files_state = 'sent' WHERE id = ?").run(item.id);
          logEvent(order.id, `Ligne ${item.position} : fichiers envoyés par FTP`);
        }
      }
    } catch (err) {
      db.prepare('UPDATE order_items SET last_error = ? WHERE id = ?').run(String(err.message).slice(0, 500), item.id);
      logEvent(order.id, `Ligne ${item.position} : erreur ${err.message}`);
      await mailer.toAdmin(`Erreur envoi Realisaprint ${order.reference}`, `Ligne ${item.position} : ${err.message}\n${config.baseUrl}/admin/commandes/${order.id}`);
    }
  }
  const fresh = getOrderById(order.id);
  if (fresh.items.every((i) => i.supplier_state === 'sent') && fresh.status === 'paid') {
    db.prepare("UPDATE orders SET status = 'in_production' WHERE id = ?").run(order.id);
  }
  return getOrderById(order.id);
}

async function uploadFiles(order, item) {
  const f = config.realisaprint.ftp;
  const client = new ftp.Client(60000);
  try {
    await client.access({ host: f.host, port: f.port, user: f.user, password: f.password, secure: f.secure });
    for (const file of item.uploaded) {
      const remoteDir = path.posix.join(f.baseDir, item.rp_reference, file.folder);
      await client.ensureDir(remoteDir);
      await client.uploadFrom(files.absolutePath(file), path.posix.basename(file.stored_path));
    }
  } finally {
    client.close();
  }
}

/**
 * Store a Realisaprint status (and tracking) on an order line and e-mail the customer the first
 * time the line ships. `item` is an order_items row joined with o.reference, o.token, o.customer.
 */
async function applyRpStatus(item, status, label, tracking) {
  status = Number(status);
  if (!Number.isFinite(status)) return;
  const wasShipped = item.rp_status === 7 || item.rp_status === 31;
  db.prepare('UPDATE order_items SET rp_status = ?, rp_status_label = ?, tracking = ? WHERE id = ?')
    .run(status, RP_STATUS[status] || label || null, tracking ? JSON.stringify(tracking) : item.tracking, item.id);
  if (item.rp_status !== status) logEvent(item.order_id, `Ligne ${item.position} : statut Realisaprint « ${RP_STATUS[status] || label || status} »`);
  if (status === 7 && !wasShipped && tracking) {
    const c = typeof item.customer === 'string' ? JSON.parse(item.customer) : item.customer;
    await mailer.send({
      to: c.email,
      subject: `Votre commande ${item.reference} a été expédiée`,
      text: `Bonjour,\n\nVotre commande ${item.reference} (${item.title}) a été expédiée.\nTransporteur : ${tracking.carrier || '-'}\nSuivi : ${tracking.tracking_url || tracking.tracking_numbers || '-'}\n\n${config.baseUrl}/commande/${item.reference}?t=${item.token}\n\n${config.company.name}`,
    });
  }
  if (item.rp_status === status) return;
  // Status 3 ("waiting for the file") is normal while our FTP upload runs: a problem only once it is done.
  const kind = status === 22 || (status === 3 && item.files_state === 'sent') ? 'file' : status === 26 ? 'print' : status === 30 ? 'ship' : status === 5 ? 'bat' : null;
  if (!kind) return;
  const admin = {
    file: ['Fichier non conforme ou autre problème', status === 3
      ? "Realisaprint attend toujours le fichier alors que le site l'a déposé sur leur FTP : le fichier n'a pas été accepté (non conforme, illisible ou mal placé)."
      : 'Realisaprint a bloqué la commande : fichier non conforme ou autre problème.'],
    print: ["Bloquée à l'impression", "Realisaprint a bloqué la commande pendant l'impression."],
    ship: ["Bloquée à l'expédition", "Realisaprint a bloqué la commande à l'expédition (adresse, transporteur…)."],
    bat: ['BAT à valider', 'Un BAT (bon à tirer) attend votre validation sur realisaprint.com : la commande ne sera pas imprimée avant.'],
  }[kind];
  const customerTold = kind !== 'bat';
  await mailer.toAdmin(`${admin[0]} – commande ${item.reference}`,
    `Ligne ${item.position} (${item.title}) – statut Realisaprint : ${RP_STATUS[status] || label || status}.\n${admin[1]}\n\nÀ faire : contactez Realisaprint pour connaître le détail, puis le client avec la solution (nouveau fichier, correction…).${customerTold ? '\nLe client a déjà reçu un e-mail lui annonçant le problème et votre appel.' : ''}\n\nCommande Realisaprint n° ${item.rp_order_id}\n${config.baseUrl}/admin/commandes/${item.order_id}`);
  if (!customerTold) return;
  const c = typeof item.customer === 'string' ? JSON.parse(item.customer) : item.customer;
  const what = {
    file: ["Fichier non conforme ou problème sur votre commande", `notre atelier a détecté un problème sur votre commande ${item.reference} (${item.title}) : votre fichier d'impression n'est pas conforme, ou un autre point doit être réglé avant de lancer l'impression.`, " Si vous avez déjà un fichier corrigé, vous pouvez l'envoyer en réponse à cet e-mail."],
    print: ["Problème à l'impression de votre commande", `l'impression de votre commande ${item.reference} (${item.title}) a été interrompue par un problème technique.`, ''],
    ship: ["Problème à l'expédition de votre commande", `l'expédition de votre commande ${item.reference} (${item.title}) est bloquée (adresse de livraison ou transporteur).`, ''],
  }[kind];
  await mailer.send({
    to: c.email,
    subject: `${what[0]} ${item.reference} – ${config.company.name}`,
    text: `Bonjour ${c.firstname || ''},\n\nNous vous informons que ${what[1]}\n\nNotre équipe vous contacte très rapidement pour trouver la solution avec vous.${what[2]} Vous pouvez aussi nous écrire à ${config.company.email}${config.company.phone ? ` ou nous appeler au ${config.company.phone}` : ''}.\n\nSuivre votre commande : ${config.baseUrl}/commande/${item.reference}?t=${item.token}\n\nMerci de votre compréhension,\nL'équipe ${config.company.name}`,
  });
}

/** Order lines linked to Realisaprint, with what applyRpStatus needs. */
const ITEM_SQL = `SELECT oi.*, o.reference, o.token, o.customer FROM order_items oi JOIN orders o ON o.id = oi.order_id`;

/** Roll item statuses up to the order. */
function rollUpStatuses() {
  for (const o of db.prepare("SELECT id FROM orders WHERE status IN ('in_production','shipped')").all()) {
    const st = db.prepare('SELECT rp_status FROM order_items WHERE order_id = ?').all(o.id).map((r) => r.rp_status);
    if (st.length && st.every((s) => s === 31)) db.prepare("UPDATE orders SET status = 'delivered' WHERE id = ?").run(o.id);
    else if (st.length && st.every((s) => s === 7 || s === 31)) db.prepare("UPDATE orders SET status = 'shipped' WHERE id = ?").run(o.id);
  }
}

/** Refresh Realisaprint statuses and tracking numbers of open orders. */
async function syncStatuses() {
  const items = db.prepare(`${ITEM_SQL}
    WHERE oi.rp_order_id IS NOT NULL AND (oi.rp_status IS NULL OR oi.rp_status NOT IN (18, 19, 31)) AND o.status IN ('paid','in_production','shipped')`).all();
  for (const item of items) {
    try {
      const data = await rp.getOrder({ id_order: item.rp_order_id });
      const tracking = data.tracking && data.tracking.sent ? data.tracking : null;
      await applyRpStatus(item, data.status, data.status_label, tracking);
    } catch (err) {
      console.error('[sync]', item.rp_order_id, err.message);
    }
  }
  rollUpStatuses();
}

module.exports = { RP_STATUS, ORDER_STATUS, ITEM_SQL, getOrder, getOrderById, createFromCart, markPaid, sendToSupplier, syncStatuses, applyRpStatus, rollUpStatuses };
