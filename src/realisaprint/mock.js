'use strict';
// Offline demo data that mimics the Realisaprint API responses (shapes taken from the v2.24 docs).
// Used when REALISAPRINT_MOCK=1, so the site can be developed and demonstrated without the API.

const QTY = ['25', '50', '100', '250', '500', '1000', '2000', '5000'];
const qtyTable = Object.fromEntries(QTY.map((q, i) => [String(i), q]));

const PRODUCTS = {
  297: {
    name: 'Carte de visite',
    stocks: { 1073: 'Carte de visite' },
    base: 18,
    variables: {
      VARTICLE_1001_: { name: 'Format', type: 'select', default: '1', values: { 1: 'Standard 8,5 x 5,5cm', 2: 'Carré 5,5 x 5,5cm' }, position: '1' },
      VARTICLE_1002_: { name: 'Face imprimée', type: 'select', default: '2', values: { 1: 'Recto', 2: 'Recto verso' }, position: '2' },
      VARTICLE_1003_: { name: 'Support', type: 'select', default: '1', values: { 1: '350g/m² couché mat', 2: '350g/m² couché brillant', 3: '400g/m² premium' }, position: '3' },
      VARTICLE_1004_: { name: 'Pelliculage', type: 'select', default: '0', values: { 0: 'Sans', 1: 'Mat recto verso', 2: 'Soft touch' }, position: '4' },
      VARTICLE_1005_: { name: 'Quantité (du même visuel)', type: 'float', default: '250', values: false, quantity: true, position: '5' },
      VARTICLE_1006_: { name: 'Délai', type: 'select', default: '1', values: { 1: 'Standard', 2: 'Express' }, production_time: true, position: '6' },
    },
    files: [{ type: 'Fichier impression : recto', folder: 'impression/recto', height: '5.9', width: '8.9', ext: 'pdf,jpg,jpeg,tif,tiff' },
            { type: 'Fichier impression : verso', folder: 'impression/verso', height: '5.9', width: '8.9', ext: 'pdf,jpg,jpeg,tif,tiff' }],
  },
  278: {
    name: 'Prospectus',
    stocks: { 988: 'Prospectus / Flyer' },
    base: 25,
    variables: {
      VARTICLE_2001_: { name: 'Format prédéfini', type: 'select', default: '2', values: { 1: 'A4 21 x 29,7cm', 2: 'A5 14,8 x 21cm', 3: 'A6 10,5 x 14,8cm', 6: 'Long 9,9 x 21cm' }, position: '1' },
      VARTICLE_2002_: { name: 'Face imprimée', type: 'select', default: '2', values: { 1: 'Recto', 2: 'Recto verso' }, position: '2' },
      VARTICLE_2003_: { name: 'Support', type: 'select', default: '2', values: { 1: '115g/m² couché brillant', 2: '135g/m² couché brillant', 3: '170g/m² couché mat', 4: '350g/m² couché mat' }, position: '3' },
      VARTICLE_2004_: { name: 'Quantité (du même visuel)', type: 'float', default: '500', values: false, quantity: true, position: '4' },
      VARTICLE_2005_: { name: 'Délai', type: 'select', default: '1', values: { 1: 'Standard', 2: 'Express', 3: 'Urgent' }, production_time: true, position: '5' },
    },
    files: [{ type: 'Fichier impression : recto', folder: 'impression/recto', height: '21.4', width: '15.2', ext: 'pdf,jpg,jpeg,tif,tiff' },
            { type: 'Fichier impression : verso', folder: 'impression/verso', height: '21.4', width: '15.2', ext: 'pdf,jpg,jpeg,tif,tiff' }],
  },
  357: {
    name: 'Bache',
    stocks: { 1256: 'Bâche' },
    base: 40,
    variables: {
      VARTICLE_26870_: { name: 'Support', type: 'select', default: '5', values: { 10: 'Eco 340g/m²', 5: 'Eco 450g/m²', 1: 'Pro 510g/m² enduite M1', 2: 'Mesh 370g/m² anti-vent (microperforée)' }, position: '1' },
      VARTICLE_26889_: { name: 'Orientation', type: 'select', default: '2', values: { 1: 'Portrait', 2: 'Paysage' }, position: '2' },
      VARTICLE_26890_: { name: 'Hauteur (cm)', type: 'float', default: '100', values: false, position: '3' },
      VARTICLE_26891_: { name: 'Largeur (cm)', type: 'float', default: '200', values: false, position: '4' },
      VARTICLE_26892_: { name: 'Oeillets', type: 'checkbox', default: '1', values: { 1: 'Oui' }, position: '5' },
      VARTICLE_26893_: { name: 'Quantité (du même visuel)', type: 'float', default: '1', values: false, quantity: true, position: '6' },
      VARTICLE_26894_: { name: 'Délai', type: 'select', default: '1', values: { 1: 'Standard', 2: 'Express' }, production_time: true, position: '7' },
    },
    files: [{ type: 'Fichier impression : recto', folder: 'impression/recto', height: '100', width: '200', ext: 'pdf,jpg,jpeg,tif,tiff' }],
  },
  370: {
    name: 'Sticker',
    stocks: { 1272: 'Sticker' },
    base: 30,
    variables: {
      VARTICLE_18126_: { name: 'Support', type: 'select', default: '2', values: { 1: 'Papier 80g/m² couché brillant', 2: 'Vinyle blanc monomère', 4: 'Vinyle transparent monomère' }, position: '1' },
      VARTICLE_18129_: { name: 'Découpe', type: 'select', default: '1', values: { 1: 'Droite unitaire', 4: 'A la forme unitaire (selon tracé)' }, position: '2' },
      VARTICLE_18130_: { name: 'Hauteur (cm)', type: 'float', default: '10', values: false, position: '3' },
      VARTICLE_18131_: { name: 'Largeur (cm)', type: 'float', default: '10', values: false, position: '4' },
      VARTICLE_18132_: { name: 'Quantité (du même visuel)', type: 'float', default: '100', values: false, quantity: true, position: '5' },
      VARTICLE_18133_: { name: 'Délai', type: 'select', default: '1', values: { 1: 'Standard', 2: 'Express' }, production_time: true, position: '6' },
    },
    files: [{ type: 'Fichier impression : recto', folder: 'impression/recto', height: '10.4', width: '10.4', ext: 'pdf,jpg,jpeg,tif,tiff' },
            { type: 'Fichier découpe', folder: 'decoupe', height: '10', width: '10', ext: 'pdf' }],
  },
  222: {
    name: 'Roll-up',
    stocks: { 814: "Roll'up" },
    base: 55,
    variables: {
      VARTICLE_3001_: { name: 'Format', type: 'select', default: '1', values: { 1: '85 x 200cm', 2: '100 x 200cm', 3: '120 x 200cm' }, position: '1' },
      VARTICLE_3002_: { name: 'Gamme', type: 'select', default: '1', values: { 1: 'Eco', 2: 'Premium' }, position: '2' },
      VARTICLE_3003_: { name: 'Quantité (du même visuel)', type: 'float', default: '1', values: false, quantity: true, position: '3' },
      VARTICLE_3004_: { name: 'Délai', type: 'select', default: '1', values: { 1: 'Standard', 2: 'Express' }, production_time: true, position: '4' },
    },
    files: [{ type: 'Fichier impression : recto', folder: 'impression/recto', height: '210', width: '85', ext: 'pdf' }],
  },
};

// Every other product of the full catalogue gets a generic demo configuration, so the whole
// catalogue can be tried in demo mode.
(function addGenericProducts() {
  const { PRODUCTS: FULL } = require('../data/catalogue-rp');
  for (const fp of FULL) {
    if (PRODUCTS[fp.rp]) {
      for (const stock of Object.keys(fp.stocks)) if (!PRODUCTS[fp.rp].stocks[stock]) PRODUCTS[fp.rp].stocks[stock] = fp.stocks[stock][0];
      continue;
    }
    const n = fp.rp * 10;
    PRODUCTS[fp.rp] = {
      name: Object.values(fp.stocks)[0][0],
      stocks: Object.fromEntries(Object.entries(fp.stocks).map(([k, v]) => [k, v[0]])),
      base: 20 + (fp.rp % 40),
      variables: {
        [`VARTICLE_${n + 1}_`]: { name: 'Modèle', type: 'select', default: '1', values: { 1: 'Standard', 2: 'Premium' }, position: '1' },
        [`VARTICLE_${n + 2}_`]: { name: 'Finition', type: 'select', default: '1', values: { 1: 'Sans', 2: 'Mat', 3: 'Brillant' }, position: '2' },
        [`VARTICLE_${n + 3}_`]: { name: 'Quantité (du même visuel)', type: 'float', default: '1', values: false, quantity: true, position: '3' },
        [`VARTICLE_${n + 4}_`]: { name: 'Délai', type: 'select', default: '1', values: { 1: 'Standard', 2: 'Express' }, production_time: true, position: '4' },
      },
      files: [{ type: 'Fichier impression', folder: 'impression', height: '21', width: '29.7', ext: 'pdf,jpg,jpeg,tif,tiff' }],
    };
  }
}());

const codes = new Map(); // code -> { product, stock, variables }
let nextCode = 50000;
let nextOrder = 900000;

function fullVariables(p) {
  const out = {};
  for (const [id, v] of Object.entries(p.variables)) {
    out[id] = { name: v.name, type: v.type, default: v.default, values: v.values, readonly: false, quantity: !!v.quantity, production_time: !!v.production_time, area: '1', position: v.position };
  }
  return out;
}

function details(p, vars) {
  const lines = [`Libellé produit : ${p.name}`];
  for (const [id, v] of Object.entries(p.variables)) {
    const val = vars[id] ?? v.default;
    lines.push(`${v.name} : ${v.values ? (v.values[val] || val) : val}`);
  }
  return lines.join('\n');
}

function priceFor(p, vars, quantity) {
  const q = Math.max(1, Number(quantity) || 1);
  let price = p.base + Math.sqrt(q) * (p.base / 6);
  for (const [id, v] of Object.entries(p.variables)) {
    if (v.production_time && String(vars[id]) === '2') price *= 1.35;
    if (v.production_time && String(vars[id]) === '3') price *= 1.7;
  }
  const h = Number(vars.VARTICLE_26890_ || vars.VARTICLE_18130_ || 0);
  const w = Number(vars.VARTICLE_26891_ || vars.VARTICLE_18131_ || 0);
  if (h && w) price *= Math.max(1, (h * w) / 10000) * (p.name === 'Sticker' ? 0.6 : 1);
  return price.toFixed(2);
}

function delaiOf(p, vars) {
  for (const [id, v] of Object.entries(p.variables)) if (v.production_time) return v.values[vars[id] ?? v.default];
  return 'Standard';
}

function err(message, extra = {}) {
  const e = new (require('./client').RealisaprintError)(message, { error: message, ...extra });
  throw e;
}

async function handle(fn, params) {
  await new Promise((r) => setTimeout(r, 150)); // tiny latency
  switch (fn) {
    case 'products':
      return { products: Object.fromEntries(Object.entries(PRODUCTS).map(([id, p]) => [id, p.name])) };
    case 'products_for_prescript':
      return { products: Object.fromEntries(Object.entries(PRODUCTS).map(([id, p]) => [id, { name: p.name, stocks: p.stocks }])) };
    case 'get_iso_countries':
      return { iso_countries: { France: 'FR', Belgique: 'BE', Luxembourg: 'LU', Monaco: 'FR' } };
    case 'configurations': {
      const p = PRODUCTS[params.product] || err('Produit introuvable ou désactivé');
      return { stocks: p.stocks, variables: fullVariables(p) };
    }
    case 'show_variables': {
      const p = PRODUCTS[params.product] || err('Produit introuvable ou désactivé');
      const shown = Object.fromEntries(Object.keys(p.variables).map((k) => [k, true]));
      return { ...shown, invalid_variables: {}, variable_values: Object.fromEntries(Object.entries(p.variables).filter(([, v]) => v.values).map(([k, v]) => [k, v.values])), current_variables: params.variables || {}, variable_alerts: {}, variable_infos: {}, variable_descriptions: {}, variables_areas: {}, variables_positions: {}, pictures: {} };
    }
    case 'save_configuration': {
      const p = PRODUCTS[params.product] || err('Produit introuvable ou désactivé');
      const vars = { ...(params.variables || {}) };
      const qtyVar = Object.entries(p.variables).find(([, v]) => v.quantity);
      if (qtyVar && Number(vars[qtyVar[0]]) > 100000) {
        err("Erreur lors de la configuration du produit : Le résultat du calcul renvoie un code d'erreur (limite de quantité ou blocage donné dans la logique)",
          { variable_alerts: { [qtyVar[0]]: 'La quantité maximale est atteinte (100000 ex.). Merci de demander un devis.' } });
      }
      const code = nextCode++;
      codes.set(code, { product: params.product, stock: params.stock, variables: vars });
      const d = details(p, vars);
      return {
        code, is_new: true, details: d, details_html: d.replace(/\n/g, '<br>'), delai: delaiOf(p, vars), delai_fab: '3', delai_liv: '2',
        has_files: true, files: Object.fromEntries(p.files.map((f, i) => [String(i), f])),
        template: `mock-template-${code}`,
        shown_variables: Object.fromEntries(Object.keys(p.variables).map((k) => [k, true])),
        variable_alerts: {}, variable_infos: {}, variable_descriptions: {},
        variable_values: Object.fromEntries(Object.entries(p.variables).filter(([, v]) => v.values).map(([k, v]) => [k, v.values])),
        current_variables: vars,
        quantities: { default_table: qtyTable, min: { std: 1, xps: 1, urg: 1 }, max: { std: 100000, xps: 100000, urg: 2000 } },
      };
    }
    case 'get_price': {
      const c = codes.get(Number(params.code)) || err('Code introuvable ou désactivé.');
      const p = PRODUCTS[c.product];
      const d = details(p, c.variables);
      return { code: String(params.code), price: priceFor(p, c.variables, params.quantity), details: d, details_html: d.replace(/\n/g, '<br>'), delai: delaiOf(p, c.variables), delai_fab: '3', delai_liv: '2', options: {}, template: `mock-template-${params.code}` };
    }
    case 'config_details': {
      const c = codes.get(Number(params.code)) || err('Code introuvable ou désactivé.');
      const p = PRODUCTS[c.product];
      return { code: String(params.code), product: String(c.product), stock: String(c.stock), details: details(p, c.variables), has_files: true, files: Object.fromEntries(p.files.map((f, i) => [String(i), f])), variables: c.variables };
    }
    case 'create_order': {
      const c = codes.get(Number(params.code)) || err('Code introuvable ou désactivé.');
      const p = PRODUCTS[c.product];
      return { reference: params.reference, id_order: String(nextOrder++), delai: delaiOf(p, c.variables), delai_fab: '3', delai_liv: '2', has_files: true, files: Object.fromEntries(p.files.map((f, i) => [String(i), f])) };
    }
    case 'get_order':
      return { id: params.id_order || '900000', date: new Date().toISOString().slice(0, 10), status: '17', status_label: 'En cours de verification', planned_exp_date: '', products: {}, tracking: { sent: false, sent_date: false, carrier: false, tracking_numbers: false, tracking_url: false }, addresses: {} };
    case 'get_product_from_url':
      return { product: { id: '297', name: 'Carte de visite' } };
    default:
      return err(`Unknown mock function ${fn}`);
  }
}

module.exports = { handle, PRODUCTS };
