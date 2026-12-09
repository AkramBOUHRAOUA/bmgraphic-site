'use strict';
const config = require('./config');

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Realisaprint HT price (+ paid options) -> BMGRAPHIC retail prices. */
function retail(supplierHt) {
  const ht = round2(Number(supplierHt) * config.pricing.multiplier);
  const vat = config.pricing.vatExempt ? 0 : round2(ht * config.pricing.vatRate);
  return { ht, vat, ttc: round2(ht + vat) };
}

function totals(items) {
  const ht = round2(items.reduce((s, i) => s + Number(i.retail_ht), 0));
  const vat = config.pricing.vatExempt ? 0 : round2(ht * config.pricing.vatRate);
  const supplier = round2(items.reduce((s, i) => s + Number(i.supplier_ht), 0));
  return { ht, vat, ttc: round2(ht + vat), supplier };
}

const fmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const euro = (n) => fmt.format(Number(n) || 0);

module.exports = { retail, totals, euro, round2 };
