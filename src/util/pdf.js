'use strict';
// Minimal PDF generator used for demo templates (gabarits) when the real API is not available.
// Draws the bleed area (fond perdu), the trim line (coupe, 2 mm inside) and the safe zone (5 mm inside).

const CM = 72 / 2.54;

function simplePdf(widthCm, heightCm, label) {
  const W = widthCm * CM;
  const H = heightCm * CM;
  const bleed = 0.2 * CM;
  const safe = 0.5 * CM;
  const esc = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '').replace(/([()\\])/g, '\\$1');
  const fontSize = Math.max(5, Math.min(12, W / 40));
  const content = [
    '0.9 0.1 0.1 RG 0.5 w',
    `0 0 ${W.toFixed(2)} ${H.toFixed(2)} re S`,
    '0 0.5 0.9 RG [4 2] 0 d',
    `${bleed.toFixed(2)} ${bleed.toFixed(2)} ${(W - 2 * bleed).toFixed(2)} ${(H - 2 * bleed).toFixed(2)} re S`,
    '0.1 0.7 0.3 RG [2 2] 0 d',
    `${safe.toFixed(2)} ${safe.toFixed(2)} ${(W - 2 * safe).toFixed(2)} ${(H - 2 * safe).toFixed(2)} re S`,
    `BT /F1 ${fontSize.toFixed(1)} Tf 0 0 0 rg ${(safe + 4).toFixed(2)} ${(H / 2 + fontSize).toFixed(2)} Td (${esc(label)}) Tj ET`,
    `BT /F1 ${(fontSize * 0.8).toFixed(1)} Tf 0.4 0.4 0.4 rg ${(safe + 4).toFixed(2)} ${(H / 2 - fontSize).toFixed(2)} Td (Rouge: fond perdu  Bleu: coupe  Vert: zone de securite) Tj ET`,
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W.toFixed(2)} ${H.toFixed(2)}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`,
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

module.exports = { simplePdf };
