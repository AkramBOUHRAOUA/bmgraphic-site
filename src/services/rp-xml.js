'use strict';
// Realisaprint order feedback by FTP (API doc, part 10). For orders created through the API,
// Realisaprint drops one small XML file in the "XML" FTP account each time an order line goes to
// "vérification des fichiers" (17), "en impression" (6) or "expédiée" (7, at 18:00 that day).
// We read every new file once, update the matching order line and remember the file name so it is
// never read twice. Files are left on the FTP: the account may be read-only and they are tiny.
// The get_order sync (every 30 min, see orders.syncStatuses) stays as a fallback.
const { Writable } = require('stream');
const ftp = require('basic-ftp');
const config = require('../config');
const { db } = require('../db');
const orders = require('./orders');

/** Text of the first <tag>…</tag> (CDATA allowed), XML entities decoded. */
function tag(xml, name) {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  if (!m) return '';
  return m[1].replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1').trim()
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

/** Parse one feedback file. Returns null if it is not a Realisaprint order file. */
function parse(xml) {
  if (!/<order>/.test(xml)) return null;
  const product = (/<product>([\s\S]*?)<\/product>/.exec(xml) || [])[1] || '';
  return {
    ref: tag(xml, 'ref_order'),
    rpOrderId: tag(xml, 'ref_order_realisaprint'),
    shopId: tag(xml, 'id_boutique'),
    status: Number(tag(product, 'statut')),
    label: tag(product, 'libelle_statut'),
    date: tag(product, 'date'),
    carrier: tag(product, 'carrier'),
    trackingNumber: tag(product, 'tracking_number'),
    trackingLink: tag(product, 'tracking_link'),
  };
}

async function download(client, name) {
  const chunks = [];
  const sink = new Writable({ write(chunk, _enc, cb) { chunks.push(chunk); cb(); } });
  await client.downloadTo(sink, name);
  return Buffer.concat(chunks).toString('utf8');
}

/** Apply one parsed file. Returns a short text kept with the file name (for the logs/admin). */
async function apply(info) {
  if (!info) return 'ignoré : pas un XML de commande';
  if (info.shopId && String(info.shopId) !== String(config.realisaprint.shopId)) return `ignoré : boutique ${info.shopId}`;
  if (!Number.isFinite(info.status) || !info.status) return 'ignoré : pas de statut';
  const item = db.prepare(`${orders.ITEM_SQL} WHERE oi.rp_reference = ? OR (oi.rp_order_id IS NOT NULL AND oi.rp_order_id = ?) ORDER BY oi.id DESC LIMIT 1`)
    .get(info.ref, String(info.rpOrderId || '-'));
  if (!item) return `ignoré : commande ${info.ref || info.rpOrderId} inconnue`;
  const tracking = info.trackingNumber || info.trackingLink
    ? { sent: true, carrier: info.carrier, tracking_numbers: info.trackingNumber, tracking_url: info.trackingLink }
    : null;
  await orders.applyRpStatus(item, info.status, info.label, tracking);
  return `${item.reference} ligne ${item.position} : statut ${info.status}`;
}

let running = false;

/** Read the new XML files of the feedback FTP account. Safe to call often. */
async function readFeedback() {
  const f = config.realisaprint.ftp;
  const x = config.realisaprint.ftpXml;
  if (running || config.realisaprint.mock || !f.host || !x.user) return { skipped: true };
  running = true;
  const client = new ftp.Client(60000);
  let read = 0;
  try {
    await client.access({ host: f.host, port: f.port, user: x.user, password: x.password, secure: f.secure });
    if (x.dir && x.dir !== '/') await client.cd(x.dir);
    const list = (await client.list()).filter((e) => e.isFile && /\.xml$/i.test(e.name));
    const seen = db.prepare('SELECT size FROM rp_xml_files WHERE name = ?');
    const save = db.prepare('INSERT INTO rp_xml_files(name, size, read_at, result) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET size = excluded.size, read_at = excluded.read_at, result = excluded.result');
    // Oldest first, so statuses are applied in the order they happened.
    list.sort((a, b) => (a.modifiedAt || 0) - (b.modifiedAt || 0) || a.name.localeCompare(b.name));
    for (const e of list) {
      const prev = seen.get(e.name);
      if (prev && prev.size === e.size) continue;
      let result;
      try {
        result = await apply(parse(await download(client, e.name)));
      } catch (err) {
        console.error('[xml]', e.name, err.message);
        continue; // retried at the next run
      }
      save.run(e.name, e.size, Date.now(), String(result).slice(0, 300));
      read++;
      console.log('[xml]', e.name, '→', result);
    }
    if (read) orders.rollUpStatuses();
  } finally {
    client.close();
    running = false;
  }
  return { read };
}

module.exports = { readFeedback, parse };
