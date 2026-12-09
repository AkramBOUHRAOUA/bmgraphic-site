'use strict';
// Payment providers.
// - mollie: Mollie hosted checkout (card/CB, Apple Pay, PayPal, SEPA…). The card data never
//   touches our server (PCI-DSS handled by Mollie). The webhook only sends a payment id;
//   we always re-fetch the payment from Mollie, so a forged webhook cannot mark an order paid.
// - demo: fake payment page for local testing. Refused in production.
const config = require('../config');

const MOLLIE = 'https://api.mollie.com/v2';

async function mollie(method, path, body) {
  if (!config.payment.mollieApiKey) throw new Error('MOLLIE_API_KEY is not set');
  const res = await fetch(MOLLIE + path, {
    method,
    headers: { Authorization: `Bearer ${config.payment.mollieApiKey}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Mollie ${res.status}: ${data.detail || data.title || 'error'}`);
  return data;
}

const providers = {
  mollie: {
    async create(order) {
      const payment = await mollie('POST', '/payments', {
        amount: { currency: 'EUR', value: order.total_ttc.toFixed(2) },
        description: `Commande ${order.reference} - BMGRAPHIC`,
        redirectUrl: `${config.baseUrl}/commande/${order.reference}/retour?t=${order.token}`,
        webhookUrl: `${config.baseUrl}/paiement/webhook/mollie`,
        locale: 'fr_FR',
        metadata: { order_reference: order.reference },
      });
      return { paymentId: payment.id, redirectUrl: payment._links.checkout.href };
    },
    async status(paymentId) {
      const p = await mollie('GET', `/payments/${encodeURIComponent(paymentId)}`);
      return {
        paid: p.status === 'paid',
        failed: ['failed', 'canceled', 'expired'].includes(p.status),
        status: p.status,
        // 'live' or 'test': only real (live) payments may trigger a real print order.
        mode: p.mode,
        amount: Number(p.amount && p.amount.value),
        reference: p.metadata && p.metadata.order_reference,
      };
    },
  },

  demo: {
    async create(order) {
      if (config.env === 'production') throw new Error('Demo payments are disabled in production');
      return { paymentId: `demo_${order.reference}`, redirectUrl: `${config.baseUrl}/paiement/demo/${order.reference}?t=${order.token}` };
    },
    async status(paymentId) {
      return { paid: false, failed: false, status: 'open', reference: paymentId.replace(/^demo_/, '') };
    },
  },
};

function provider() {
  const p = providers[config.payment.provider];
  if (!p) throw new Error(`Unknown PAYMENT_PROVIDER ${config.payment.provider}`);
  return p;
}

module.exports = { provider, providers };
