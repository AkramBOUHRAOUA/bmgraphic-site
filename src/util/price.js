'use strict';
// Renders a price in both HT and TTC; CSS shows the one the visitor chose (HT/TTC switch).
const config = require('../config');
const { retail } = require('../pricing');

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function split(n) {
  const [int, dec] = Number(n).toFixed(2).split('.');
  return { int: Number(int).toLocaleString('fr-FR'), dec };
}

/** Big price "163,20 € TTC" with small cents. `ht` = retail price before tax. */
function priceHtml(ht, opts = {}) {
  const ttc = config.pricing.vatExempt ? ht : Math.round(ht * (1 + config.pricing.vatRate) * 100) / 100;
  const one = (v, cls, label) => {
    const p = split(v);
    return `<span class="${cls}"><strong>${p.int}</strong><sup>,${p.dec} €</sup> <span class="tax">${label}</span></span>`;
  };
  if (config.pricing.vatExempt) return one(ht, 'p-any', '');
  return one(ttc, 'p-ttc', 'TTC') + one(ht, 'p-ht', 'HT') + (opts.suffix ? ` ${esc(opts.suffix)}` : '');
}

module.exports = { priceHtml, retail };
