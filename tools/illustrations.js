#!/usr/bin/env node
'use strict';
// Generates the product and category illustrations in the BMGRAPHIC style (same look as the
// original *-v2.svg files): dark radial background, green accents, soft shadow, real logo.
//   node tools/illustrations.js          -> public/img/products/rp-<id>.svg + public/img/categories/<slug>.svg
// Objects are drawn in their own coordinates and placed with put(x, y, scale, rotation).
const fs = require('fs');
const path = require('path');
const { CATEGORIES, PRODUCTS } = require('../src/data/catalogue-rp');

const ROOT = path.join(__dirname, '..');
const LOGO_W = fs.readFileSync(path.join(__dirname, 'assets', 'logo-white-140.png')).toString('base64');
const LOGO_D = fs.readFileSync(path.join(__dirname, 'assets', 'logo-dark-140.png')).toString('base64');

// ---------- palette ----------
const G = '#80cc28'; const G2 = '#addc6a'; const G3 = '#4f8317'; const GD = '#1a2f08';
const N1 = '#e6e9e2'; const N2 = '#c5c9bf'; const N3 = '#9ba196'; const N4 = '#737a6e'; const N5 = '#41463e'; const N6 = '#2a2e28'; const N7 = '#1a1d18';
const W = '#ffffff';

// ---------- helpers ----------
const r = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
const rr = (x, y, w, h, rx, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${extra}/>`;
const c = (cx, cy, rad, fill, extra = '') => `<circle cx="${cx}" cy="${cy}" r="${rad}" fill="${fill}" ${extra}/>`;
const e = (cx, cy, rx, ry, fill, extra = '') => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" ${extra}/>`;
const p = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const line = (x1, y1, x2, y2, stroke, w = 2, extra = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" ${extra}/>`;
/** Logo: variant 'w' (white text, for dark surfaces) or 'd' (dark text, for light surfaces). */
const logo = (x, y, size, v = 'w') => { used[v] = true; return `<use href="#logo-${v}" xlink:href="#logo-${v}" transform="translate(${x} ${y}) scale(${size / 140})"/>`; };
/** Fake text lines. */
const lines = (x, y, widths, color, h = 8, gap = 15) => widths.map((w, i) => rr(x, y + i * gap, w, h, h / 2, color)).join('');
/** Place an object drawn around its own origin. */
const put = (x, y, s, rot, svg, shadow = true) => `<g transform="translate(${x} ${y}) rotate(${rot || 0}) scale(${s})"${shadow ? ' filter="url(#sh)"' : ''}>${svg}</g>`;
let used = {};

function svgDoc(content) {
  const defs = [
    '<radialGradient id="bg" cx="70%" cy="20%" r="90%"><stop offset="0" stop-color="#2a2e28"/><stop offset="1" stop-color="#10120f"/></radialGradient>',
    '<linearGradient id="paper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e6e9e2"/></linearGradient>',
    '<linearGradient id="dark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a2e28"/><stop offset="1" stop-color="#151713"/></linearGradient>',
    '<linearGradient id="green" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#93d143"/><stop offset="1" stop-color="#66a81c"/></linearGradient>',
    '<linearGradient id="metal" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9ba196"/><stop offset=".5" stop-color="#eef0ec"/><stop offset="1" stop-color="#9ba196"/></linearGradient>',
    '<linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".55"/><stop offset="1" stop-color="#ffffff" stop-opacity=".08"/></linearGradient>',
    '<linearGradient id="kraft" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c8a173"/><stop offset="1" stop-color="#a77f52"/></linearGradient>',
    '<linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#cbe99f"/><stop offset="1" stop-color="#66a81c"/></linearGradient>',
    // Same shadow as feDropShadow(dy 18, blur 18, 55 %), written with SVG 1.1 primitives so every viewer draws it.
    '<filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur in="SourceAlpha" stdDeviation="18"/><feOffset dy="18" result="b"/><feComponentTransfer in="b" result="s"><feFuncA type="linear" slope=".55"/></feComponentTransfer><feMerge><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge></filter>',
  ];
  if (used.w) defs.push(`<image id="logo-w" width="140" height="141" xlink:href="data:image/png;base64,${LOGO_W}"/>`);
  if (used.d) defs.push(`<image id="logo-d" width="140" height="141" xlink:href="data:image/png;base64,${LOGO_D}"/>`);
  // rgba() colours are not understood by every SVG viewer: write them as colour + opacity.
  content = content.replace(/fill="rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)"/g, 'fill="rgb($1,$2,$3)" fill-opacity="$4"');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="800" height="600" viewBox="0 0 800 600">
<defs>${defs.join('')}</defs>
<rect width="800" height="600" fill="url(#bg)"/>
<circle cx="640" cy="110" r="170" fill="#80cc28" opacity=".08"/>
<circle cx="120" cy="520" r="120" fill="#80cc28" opacity=".05"/>
${content}
</svg>
`;
}

// ======================================================================
// Objects (drawn around 0,0, roughly 200 px wide unless noted)
// ======================================================================
const O = {
  // --- paper products ---
  card: (dark) => rr(-100, -58, 200, 116, 8, dark ? 'url(#dark)' : 'url(#paper)') + logo(-82, -38, 56, dark ? 'w' : 'd') + lines(-10, -18, [92, 64], dark ? W : N7, 8, 18) + lines(-10, 18, [70, 50], dark ? N4 : N3, 6, 13) + (dark ? p('M40 58 Q100 20 100 -20 L100 58Z', G) : r(-100, 50, 200, 8, G)),
  pvcCard: () => rr(-100, -62, 200, 124, 12, 'url(#green)') + rr(-74, -24, 38, 30, 5, 'url(#gold)', `stroke="${G3}" stroke-width="1.5"`) + p('M-74 -9h38M-55 -24v30', 'none', `stroke="${G3}" stroke-width="1.5"`) + logo(30, -50, 60, 'w') + lines(-74, 26, [110, 70], W, 8, 16),
  flyer: (accent = G) => rr(-75, -105, 150, 210, 3, 'url(#paper)') + r(-75, -105, 150, 92, accent) + logo(-38, -100, 76, 'w') + lines(-55, 5, [110, 90, 100], N7, 9, 17) + lines(-55, 62, [80, 60], N3, 6, 13) + c(48, 80, 14, G),
  sheet: () => rr(-75, -105, 150, 210, 3, 'url(#paper)') + lines(-55, -80, [110, 90, 100, 70, 105, 85, 95], N2, 7, 16),
  letter: () => rr(-80, -112, 160, 224, 3, 'url(#paper)') + logo(-66, -100, 46, 'd') + lines(-8, -92, [70, 50], N3, 6, 12) + lines(-62, -30, [124, 116, 124, 100, 120, 124, 84], N2, 6, 14) + r(-80, 104, 160, 8, G),
  postcard: () => rr(-110, -72, 220, 144, 4, 'url(#green)') + p('M-110 40 L-40 -20 L20 30 L60 0 L110 40 L110 72 L-110 72Z', G3) + c(60, -30, 18, '#cbe99f') + logo(-96, -62, 46, 'w'),
  folded: () => p('M-120 -90 L-40 -100 L-40 100 L-120 90Z', 'url(#paper)') + p('M-40 -100 L40 -90 L40 90 L-40 100Z', '#f1f3ef') + p('M40 -90 L120 -100 L120 100 L40 90Z', 'url(#paper)') + p('M-120 -90 L-40 -100 L-40 -30 L-120 -25Z', G) + logo(-104, -88, 50, 'w') + lines(-22, -60, [48, 40, 46, 30], N3, 6, 14) + lines(58, -60, [48, 40, 46], N3, 6, 14) + c(80, 40, 22, G),
  doorhanger: () => p('M-50 -120 h100 v240 h-100z M0 -92 a22 22 0 1 0 0.1 0z', 'url(#paper)', 'fill-rule="evenodd"') + r(-50, 0, 100, 120, G) + logo(-30, 10, 60, 'w') + lines(-34, -54, [68, 50], N3, 6, 13),
  bookmark: () => p('M-28 -120 h56 v240 l-28 -22 l-28 22z', 'url(#green)') + logo(-22, -100, 44, 'w') + lines(-16, -30, [32, 24, 30], W, 5, 12),
  fan: () => Array.from({ length: 7 }, (_, i) => `<g transform="rotate(${-54 + i * 18})">${rr(-10, -150, 20, 150, 8, i % 2 ? G : 'url(#paper)')}</g>`).join('') + c(0, 0, 10, N5),
  ticket: () => p('M-120 -45 h240 v28 a17 17 0 0 0 0 34 v28 h-240 v-28 a17 17 0 0 0 0 -34z', 'url(#paper)') + r(-120, -45, 70, 90, G) + logo(-110, -26, 50, 'w') + lines(-30, -20, [110, 80], N7, 8, 18) + line(60, -40, 60, 40, N2, 2, 'stroke-dasharray="4 6"') + lines(-30, 22, [60], N3, 6),
  ballot: () => rr(-90, -60, 180, 150, 10, 'url(#paper)') + r(-90, -60, 180, 22, G) + rr(-50, -66, 100, 10, 4, N6) + put(20, -90, 0.55, 8, O.flyer(G), false) + c(0, 30, 26, G, 'opacity=".25"') + p('M-12 30 l9 10 l18 -20', 'none', `stroke="${G3}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"`),
  invitation: () => rr(-95, -65, 190, 130, 4, 'url(#paper)') + rr(-80, -50, 160, 100, 3, 'none', `stroke="${G}" stroke-width="2"`) + logo(-22, -42, 44, 'd') + lines(-50, 12, [100, 70], N4, 6, 13) + c(0, 44, 5, G),
  envelope: () => rr(-120, -75, 240, 150, 6, 'url(#paper)') + p('M-120 -75 L0 15 L120 -75', 'none', `stroke="${N2}" stroke-width="3"`) + logo(-108, 22, 46, 'd') + lines(10, 20, [90, 70, 80], N3, 6, 13) + rr(80, -62, 28, 34, 3, G),
  folder: () => rr(-90, -120, 180, 240, 6, 'url(#dark)') + p('M-90 40 L90 40 L90 120 L-90 120Z', G) + p('M-90 40 L-40 40 L-60 66 L-90 66Z', G3) + logo(-34, -92, 68, 'w') + lines(-50, -6, [100, 70], N4, 7, 15),
  carbonBook: () => [2, 1, 0].map((i) => rr(-90 + i * 8, -110 + i * 8, 180, 210, 4, i ? (i === 1 ? '#ffe9a8' : '#ffd1dc') : 'url(#paper)')).reverse().join('') + r(-90, -110, 180, 30, G) + logo(-80, -106, 22, 'w') + lines(-70, -60, [140, 140, 140, 140, 140, 90], N2, 3, 22) + lines(40, -100, [36], W, 8),
  notepad: (spiral) => rr(-90, -115, 180, 230, 6, 'url(#paper)') + (spiral ? Array.from({ length: 9 }, (_, i) => e(-70 + i * 17.5, -115, 5, 12, 'none', `stroke="${N3}" stroke-width="3"`)).join('') : r(-90, -115, 180, 22, G)) + logo(-78, -84, 44, 'd') + lines(-70, -20, [140, 140, 140, 140, 140, 140], N1, 2, 20),
  stickyNotes: () => rr(-80, -80, 160, 160, 3, '#cbe99f') + rr(-70, -90, 160, 160, 3, G2) + rr(-60, -100, 160, 160, 3, G) + logo(-46, -86, 44, 'w') + lines(-40, -10, [110, 90, 100], GD, 4, 16, 'opacity=".5"'),
  deskPad: (cal) => rr(-160, -95, 320, 190, 8, 'url(#paper)') + r(-160, -95, 320, 26, G) + logo(-150, -92, 20, 'w') + (cal ? Array.from({ length: 12 }, (_, i) => rr(-140 + (i % 6) * 48, -50 + Math.floor(i / 6) * 70, 38, 56, 3, N1) + lines(-134 + (i % 6) * 48, -42 + Math.floor(i / 6) * 70, [26, 18, 22], N3, 3, 9)).join('') : lines(-130, -40, [260, 240, 260, 200, 250], N1, 3, 24)),
  stamp: () => rr(-40, -110, 80, 70, 14, N6) + rr(-20, -40, 40, 40, 4, N5) + rr(-75, 0, 150, 50, 6, G) + rr(-75, 50, 150, 14, 3, N7) + e(0, -112, 40, 10, N4),
  letterhead: () => O.letter(),

  // --- books & calendars ---
  book: (color = G, thick = 18) => p(`M-80 -110 h160 v220 h-160z`, color) + r(-80, -110, thick, 220, color === G ? G3 : N7) + rr(-50, -80, 110, 80, 4, 'rgba(255,255,255,.18)') + logo(-30, -74, 70, color === G ? 'w' : 'w') + lines(-50, 30, [110, 80], W, 8, 18, 'opacity=".85"') + p(`M-80 110 h160 v8 h-160z`, N1),
  brochure: () => p('M0 -110 L120 -96 L120 110 L0 120Z', 'url(#paper)') + p('M0 -110 L-120 -96 L-120 110 L0 120Z', '#f1f3ef') + p('M0 -110 L120 -96 L120 -10 L0 -16Z', G) + logo(40, -100, 54, 'w') + lines(-100, -76, [80, 70, 84, 60], N3, 6, 15) + rr(-100, 10, 84, 60, 4, G2) + lines(20, 10, [80, 70, 84, 60], N3, 6, 15),
  wallCal: () => rr(-100, -130, 200, 260, 4, 'url(#paper)') + rr(-100, -130, 200, 110, 4, 'url(#green)') + p('M-100 -40 L-40 -80 L10 -50 L60 -90 L100 -60 L100 -20 L-100 -20Z', G3) + Array.from({ length: 6 }, (_, i) => c(-70 + i * 28, -130, 6, N5)) + Array.from({ length: 28 }, (_, i) => rr(-86 + (i % 7) * 25, 0 + Math.floor(i / 7) * 28, 18, 18, 3, i === 12 ? G : N1)).join('') + logo(70, 104, 22, 'd'),
  deskCal: () => p('M-120 70 L-80 -80 L80 -80 L120 70Z', N2) + p('M-110 70 L-70 -84 L70 -84 L110 70Z', 'url(#paper)') + p('M-70 -84 L70 -84 L60 -36 L-60 -36Z', G) + logo(-18, -80, 40, 'w') + Array.from({ length: 21 }, (_, i) => rr(-74 + (i % 7) * 21 - (Math.floor(i / 7) * -6), -20 + Math.floor(i / 7) * 26, 14, 14, 3, i === 9 ? G : N1)).join(''),
  agenda: () => rr(-85, -115, 170, 230, 10, 'url(#dark)') + r(56, -115, 12, 230, G) + logo(-50, -70, 90, 'w') + lines(-50, 50, [80, 50], N4, 6, 14) + rr(-85, 100, 170, 10, 4, N1),
  advent: () => rr(-130, -90, 260, 180, 8, 'url(#green)') + Array.from({ length: 24 }, (_, i) => rr(-116 + (i % 8) * 30, -76 + Math.floor(i / 8) * 48, 22, 36, 4, i % 5 === 0 ? W : 'rgba(255,255,255,.35)')).join('') + logo(84, 50, 34, 'w'),

  // --- stickers & adhesives ---
  stickerRound: () => c(0, 0, 90, 'url(#green)') + c(0, 0, 72, 'none', `stroke="${W}" stroke-width="3" stroke-dasharray="6 8"`) + logo(-52, -54, 104, 'w') + p('M56 56 Q70 44 90 30 L70 74Z', N1),
  stickerSheet: () => rr(-95, -120, 190, 240, 6, 'url(#paper)') + [[-45, -60], [45, -60], [-45, 30], [45, 30]].map(([x, y], i) => (i % 2 ? rr(x - 34, y - 34, 68, 68, 12, G) : c(x, y, 36, G)) + logo(x - 24, y - 24, 48, 'w')).join('') + lines(-60, 92, [120], N2, 5),
  labelRoll: () => c(0, 0, 90, 'url(#paper)') + c(0, 0, 34, N7) + c(0, 0, 26, N5) + p('M90 0 L200 0 L200 70 L90 70Z', 'url(#paper)') + rr(108, 12, 74, 46, 8, G) + logo(124, 14, 42, 'w') + c(0, 0, 90, 'none', `stroke="${G}" stroke-width="8" stroke-dasharray="30 12"`),
  tape: () => c(0, 0, 80, G) + c(0, 0, 44, N1) + c(0, 0, 36, N6) + p('M70 -40 L210 -40 L210 0 L80 0Z', G2) + logo(120, -40, 40, 'w'),
  doming: () => c(0, 0, 85, 'url(#green)') + e(-25, -35, 40, 22, 'url(#glass)') + logo(-50, -46, 100, 'w') + c(0, 0, 85, 'none', `stroke="${G2}" stroke-width="4"`),
  lettering: () => rr(-150, -110, 300, 220, 6, '#2f3a33') + r(-150, -110, 300, 220, 'url(#glass)', 'opacity=".25"') + rr(-160, -118, 320, 236, 8, 'none', `stroke="${N2}" stroke-width="10"`) + logo(-110, -80, 80, 'w') + lines(-10, -50, [120, 90], W, 14, 30) + lines(-110, 40, [220, 160], G, 12, 26),
  bigSticker: () => rr(-150, -100, 300, 200, 6, N5) + rr(-120, -70, 240, 140, 70, 'url(#green)') + logo(-110, -54, 106, 'w') + lines(10, -20, [90, 70], W, 12, 26) + p('M100 50 Q115 40 120 20 L120 70 L90 70Z', N1),
  transferSheet: () => rr(-95, -120, 190, 240, 4, 'rgba(255,255,255,.85)') + rr(-95, -120, 190, 240, 4, 'url(#glass)') + logo(-60, -90, 120, 'd') + lines(-60, 50, [120, 90], G, 12, 24) + p('M60 120 Q80 100 95 80 L95 120Z', N2),

  // --- posters & decoration ---
  poster: () => rr(-100, -140, 200, 280, 4, 'url(#paper)') + r(-86, -126, 172, 170, 'url(#green)') + p('M-86 10 L-30 -40 L20 0 L50 -20 L86 10 L86 44 L-86 44Z', G3) + c(40, -80, 20, '#cbe99f') + logo(-76, -116, 40, 'w') + lines(-70, 64, [140, 110, 120], N7, 9, 20),
  canvas: () => p('M-110 -100 L110 -100 L110 100 L-110 100Z', 'url(#green)') + p('M110 -100 L126 -88 L126 112 L110 100Z', G3) + p('M-110 100 L110 100 L126 112 L-94 112Z', GD) + p('M-110 40 L-40 -20 L10 20 L60 -30 L110 30 L110 100 L-110 100Z', G3) + c(60, -60, 18, '#e4f4cc') + logo(-100, -90, 40, 'w'),
  wallpaper: () => rr(-160, -120, 220, 240, 0, 'url(#green)') + Array.from({ length: 12 }, (_, i) => logo(-150 + (i % 3) * 70, -110 + Math.floor(i / 3) * 60, 44, 'w')).join('') + c(90, 60, 50, N1) + c(90, 60, 50, 'none', `stroke="${N3}" stroke-width="2"`) + p('M60 -120 L120 -120 L120 60 L60 60Z', 'url(#green)') + c(90, 60, 18, N4),
  singlePrint: () => O.poster(),

  // --- restaurant ---
  menuCard: () => rr(-85, -120, 170, 240, 6, 'url(#dark)') + logo(-30, -108, 60, 'w') + rr(-60, -36, 120, 3, 1, G) + lines(-60, -18, [90, 70, 100, 60, 84, 96], N3, 6, 18) + p('M-10 92 v20 M-16 92 v8 a6 6 0 0 0 12 0 v-8 M14 92 c-6 0 -8 8 -8 14 s4 6 8 6 v14', 'none', `stroke="${G}" stroke-width="3" stroke-linecap="round"`),
  placemat: () => rr(-170, -110, 340, 220, 10, 'url(#paper)') + r(-170, -110, 340, 30, G) + logo(-160, -106, 24, 'w') + c(0, 20, 70, W, `stroke="${N1}" stroke-width="6"`) + c(0, 20, 48, 'none', `stroke="${N1}" stroke-width="2"`) + rr(-120, -40, 8, 120, 4, N3) + rr(112, -40, 8, 120, 4, N3) + lines(-150, 70, [70, 50], N3, 6, 14),
  coaster: () => c(0, 0, 80, 'url(#paper)') + c(0, 0, 66, 'none', `stroke="${G}" stroke-width="6"`) + logo(-40, -44, 80, 'd'),
  encapsulated: () => rr(-95, -130, 190, 260, 16, 'url(#glass)', `stroke="${W}" stroke-opacity=".4" stroke-width="2"`) + put(0, 0, 1, 0, O.menuCard(), false) + p('M-60 -130 L-20 -130 L-95 -40 L-95 -80Z', W, 'opacity=".18"'),

  // --- large format ---
  banner: () => rr(-170, -80, 340, 160, 4, 'url(#green)') + [-160, 160].map((x) => [-70, 70].map((y) => c(x, y, 6, N1) + c(x, y, 3, N6)).join('')).join('') + logo(-150, -60, 120, 'w') + lines(-20, -40, [170, 130], W, 14, 30) + lines(-20, 20, [150], GD, 10, 20),
  fabricBanner: () => p('M-170 -80 Q0 -60 170 -80 L170 80 Q0 60 -170 80Z', 'url(#green)') + logo(-150, -56, 110, 'w') + lines(-20, -30, [160, 120], W, 12, 28) + r(-176, -90, 8, 180, N3) + r(168, -90, 8, 180, N3),
  barrier: (dbl) => Array.from({ length: 9 }, (_, i) => r(-170 + i * 42, -60, 6, 130, N3)).join('') + rr(-180, -70, 360, 14, 6, N3) + rr(-180, 66, 360, 8, 4, N3) + rr(-170, -50, 340, 100, 3, 'url(#green)', dbl ? '' : 'opacity=".96"') + logo(-160, -46, 90, 'w') + lines(-50, -26, [180, 140], W, 12, 26) + r(-176, 74, 8, 40, N4) + r(168, 74, 8, 40, N4) + rr(-196, 110, 48, 8, 3, N4) + rr(148, 110, 48, 8, 3, N4),
  rollup: (out) => rr(-100, -220, 200, 440, 0, 'url(#dark)') + r(-100, -220, 200, 190, G) + logo(-65, -190, 130, 'w') + rr(-75, 10, 150, 14, 7, W) + lines(-75, 36, [110, 130], N4, 8, 17) + rr(-55, 150, 110, 32, 16, G) + rr(-120, 220, 240, 22, 6, out ? N3 : N2) + r(-100, 240, 12, 14, N3) + r(88, 240, 12, 14, N3) + (out ? rr(-118, 254, 236, 10, 4, N4) : ''),
  xbanner: () => line(-110, -220, 0, 0, N3, 6) + line(110, -220, 0, 0, N3, 6) + line(-110, 230, 0, 0, N3, 6) + line(110, 230, 0, 0, N3, 6) + rr(-100, -210, 200, 430, 0, 'url(#dark)') + r(-100, -210, 200, 170, G) + logo(-60, -190, 120, 'w') + lines(-70, 0, [140, 110, 120], W, 10, 24),
  standWall: () => p('M-200 -150 Q0 -190 200 -150 L200 150 Q0 110 -200 150Z', 'url(#dark)') + p('M-200 -150 Q0 -190 200 -150 L200 -30 Q0 -70 -200 -30Z', G) + logo(-70, -160, 140, 'w') + lines(-120, 10, [240, 180], W, 14, 30) + rr(-200, 150, 400, 10, 3, N4),
  counter: () => p('M-130 -50 L130 -50 L120 110 L-120 110Z', 'url(#dark)') + rr(-145, -70, 290, 24, 6, N1) + p('M-130 -46 L130 -46 L127 20 L-127 20Z', G) + logo(-46, -48, 66, 'w') + lines(-70, 50, [140, 100], N4, 8, 18),
  totem: () => rr(-60, -200, 120, 400, 6, 'url(#dark)') + r(-60, -200, 120, 160, G) + logo(-46, -186, 92, 'w') + lines(-40, -10, [80, 60, 70, 50], W, 8, 22) + rr(-74, 196, 148, 14, 5, N4),
  totemCube: () => [0, 1, 2].map((i) => rr(-70, 120 - i * 100, 140, 100, 4, i % 2 ? 'url(#dark)' : G) + (i === 2 ? logo(-40, -78, 80, 'w') : lines(-46, 150 - i * 100, [92, 70], i % 2 ? N4 : W, 9, 20))).join(''),
  tent: () => p('M-200 -40 L0 -150 L200 -40Z', G) + p('M-200 -40 L200 -40 L200 0 Q150 20 100 0 Q50 20 0 0 Q-50 20 -100 0 Q-150 20 -200 0Z', G3) + logo(-50, -128, 90, 'w') + r(-194, -40, 8, 200, N3) + r(186, -40, 8, 200, N3) + rr(-150, 30, 300, 130, 4, 'url(#dark)', 'opacity=".75"') + lines(-60, 70, [120, 90], W, 10, 24),
  carpet: () => p('M-200 60 L-120 -60 L200 -60 L120 60Z', 'url(#green)') + p('M-200 60 L120 60 L120 72 L-200 72Z', G3) + p('M120 60 L200 -60 L200 -48 L120 72Z', GD) + logo(-46, -56, 100, 'w'),
  mat: () => rr(-170, -90, 340, 180, 20, N6) + rr(-150, -70, 300, 140, 12, G) + logo(-60, -64, 120, 'w'),
  photobooth: () => rr(-150, -130, 300, 260, 6, 'url(#green)') + rr(-90, -80, 180, 150, 4, '#10120f') + logo(-136, -124, 50, 'w') + lines(-60, 90, [120], W, 10) + p('M-60 -30 a20 20 0 1 0 0.1 0 M-20 30 q20 -30 40 0', 'none', `stroke="${N3}" stroke-width="4"`),
  lightFrame: () => rr(-170, -120, 340, 240, 4, N2) + rr(-160, -110, 320, 220, 2, 'url(#green)') + r(-160, -110, 320, 220, 'url(#glass)', 'opacity=".5"') + logo(-140, -90, 120, 'w') + lines(0, -50, [130, 100], W, 12, 28),
  arch: () => p('M-180 120 L-180 -40 A180 150 0 0 1 180 -40 L180 120 L130 120 L130 -40 A130 110 0 0 0 -130 -40 L-130 120Z', 'url(#green)') + logo(-40, -168, 80, 'w'),

  // --- flags & signs ---
  beachFlag: () => line(0, -220, 0, 210, N3, 6) + p('M3 -220 Q110 -200 100 0 Q90 120 60 180 L3 180Z', 'url(#green)') + logo(10, -150, 80, 'w') + lines(18, 0, [60, 40], W, 8, 18) + rr(-40, 206, 80, 12, 5, N4),
  flag: () => line(-120, -200, -120, 210, N3, 7) + c(-120, -206, 8, N2) + p('M-116 -190 Q0 -170 140 -190 L140 -40 Q0 -20 -116 -40Z', 'url(#green)') + logo(-60, -184, 120, 'w'),
  pennants: () => p('M-200 -60 Q0 0 200 -60', 'none', `stroke="${N2}" stroke-width="3"`) + Array.from({ length: 7 }, (_, i) => { const x = -170 + i * 57; const y = -60 + 60 * (1 - Math.pow((x) / 200, 2)) - 0; return p(`M${x - 22} ${y - 6} L${x + 22} ${y - 6} L${x} ${y + 50}Z`, i % 2 ? 'url(#paper)' : G); }).join('') + logo(-26, 30, 52, 'w'),
  panel: (color = 'url(#paper)') => rr(-160, -110, 320, 220, 4, color) + r(-160, -110, 320, 70, G) + logo(-150, -106, 64, 'w') + lines(-130, -10, [260, 200, 230], N7, 12, 28) + rr(-140, 100, 6, 100, 0, N3) + rr(134, 100, 6, 100, 0, N3),
  plaque: () => rr(-150, -90, 300, 180, 10, 'url(#metal)') + rr(-136, -76, 272, 152, 6, 'url(#dark)') + logo(-120, -60, 80, 'w') + lines(-20, -40, [130, 100], W, 10, 24) + lines(-20, 20, [110], G, 8) + [[-136, -76], [136, -76], [-136, 76], [136, 76]].map(([x, y]) => c(x, y, 5, N2)).join(''),
  shopSign: () => rr(-200, -60, 400, 120, 8, 'url(#dark)') + logo(-190, -56, 112, 'w') + lines(-60, -30, [230], W, 22) + lines(-60, 8, [180], G, 12) + rr(-210, 60, 420, 120, 0, N5) + rr(-150, 80, 120, 100, 0, '#10120f') + rr(30, 80, 150, 70, 0, 'url(#glass)', 'opacity=".35"'),
  letters3d: () => ['M', 'B'].map((L, i) => `<text x="${-120 + i * 130}" y="40" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="170" fill="${GD}" transform="translate(10 10)">${L}</text><text x="${-120 + i * 130}" y="40" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="170" fill="${G}">${L}</text>`).join(''),
  flagSign: (lit) => rr(-160, -120, 20, 240, 4, N3) + rr(-140, -20, 60, 12, 4, N3) + c(0, 0, 90, lit ? '#cbe99f' : 'url(#dark)') + c(0, 0, 80, lit ? G : 'url(#green)') + logo(-50, -50, 100, 'w') + (lit ? c(0, 0, 110, G, 'opacity=".18"') : ''),
  stanchions: () => [-130, 130].map((x) => rr(x - 10, -100, 20, 200, 6, 'url(#metal)') + e(x, 104, 44, 10, N4)).join('') + p('M-120 -80 Q0 -40 120 -80', 'none', `stroke="${G}" stroke-width="14"`) + logo(-24, -70, 48, 'w'),
  film: () => rr(-150, -100, 300, 200, 8, 'url(#metal)') + rr(-140, -90, 280, 180, 4, 'url(#glass)') + c(60, -10, 40, G, 'opacity=".35"') + p('M48 -10 l9 10 l18 -20', 'none', `stroke="${W}" stroke-width="6"`) + logo(-130, -80, 60, 'w'),

  // --- POS ---
  tentCard: () => p('M-90 80 L-40 -110 L40 -110 L90 80Z', N2) + p('M-80 80 L-30 -118 L50 -118 L100 80Z', 'url(#paper)') + p('M-30 -118 L50 -118 L36 -60 L-44 -60Z', G) + logo(-20, -116, 52, 'w') + lines(-40, -30, [80, 60], N4, 7, 16),
  flyerHolder: () => rr(-80, -90, 160, 180, 8, 'url(#glass)', `stroke="${W}" stroke-opacity=".5" stroke-width="3"`) + put(0, -20, 0.7, 0, O.flyer(), false) + rr(-80, 30, 160, 60, 6, 'rgba(255,255,255,.25)', `stroke="${W}" stroke-opacity=".5" stroke-width="3"`) + rr(-90, 90, 180, 12, 4, N4),
  sidewalk: () => p('M-110 150 L-40 -150 L40 -150 L110 150', 'none', `stroke="${N3}" stroke-width="10" stroke-linejoin="round"`) + p('M-90 120 L-34 -130 L34 -130 L90 120Z', 'url(#dark)') + p('M-34 -130 L34 -130 L46 -60 L-46 -60Z', G) + logo(-26, -128, 52, 'w') + lines(-40, -30, [80, 60, 70], W, 8, 20),
  plexi: () => rr(-90, -130, 180, 230, 6, 'url(#glass)', `stroke="${W}" stroke-opacity=".6" stroke-width="3"`) + logo(-60, -100, 120, 'w') + lines(-50, 40, [100, 70], G, 8, 18) + rr(-110, 100, 220, 26, 6, N5),
  ledDisplay: () => rr(-120, -110, 240, 200, 10, N6) + rr(-108, -98, 216, 176, 4, 'url(#green)') + r(-108, -98, 216, 176, 'url(#glass)', 'opacity=".5"') + c(0, -10, 130, G, 'opacity=".12"') + logo(-60, -86, 120, 'w') + rr(-80, 90, 160, 16, 6, N4),

  // --- objects ---
  mug: () => rr(-70, -80, 140, 160, 14, 'url(#paper)') + p('M70 -40 a46 46 0 0 1 0 92', 'none', `stroke="${N1}" stroke-width="20"`) + e(0, -80, 70, 12, N2) + e(0, -80, 60, 8, N6) + rr(-70, 10, 140, 40, 0, G) + logo(-40, -62, 80, 'd'),
  bottle: () => rr(-26, -150, 52, 30, 8, N4) + p('M-26 -120 L26 -120 L46 -80 L46 130 Q46 150 26 150 L-26 150 Q-46 150 -46 130 L-46 -80Z', 'url(#green)') + r(-46, -30, 92, 100, 'url(#dark)') + logo(-34, -26, 68, 'w') + p('M-36 -80 L-36 120', 'none', `stroke="${W}" stroke-opacity=".35" stroke-width="8" stroke-linecap="round"`),
  cup: () => p('M-60 -90 L60 -90 L46 100 L-46 100Z', 'url(#glass)', `stroke="${W}" stroke-opacity=".5" stroke-width="3"`) + p('M-54 -10 L54 -10 L46 100 L-46 100Z', G, 'opacity=".55"') + logo(-36, -76, 72, 'w'),
  usb: () => rr(-120, -36, 180, 72, 14, 'url(#dark)') + rr(60, -24, 60, 48, 4, 'url(#metal)') + rr(76, -12, 12, 10, 2, N5) + rr(96, -12, 12, 10, 2, N5) + logo(-104, -30, 60, 'w') + rr(-30, -10, 70, 20, 10, G),
  mousepad: () => rr(-170, -110, 340, 220, 22, 'url(#green)') + logo(-150, -90, 110, 'w') + p('M60 -10 q0 -60 40 -60 q40 0 40 60 v60 q0 40 -40 40 q-40 0 -40 -40z', 'url(#paper)') + line(100, -70, 100, -20, N2, 3),
  keychain: () => c(0, -110, 30, 'none', `stroke="${N2}" stroke-width="8"`) + rr(-6, -84, 12, 30, 4, N3) + rr(-70, -56, 140, 160, 30, 'url(#green)') + logo(-46, -40, 92, 'w'),
  lanyard: () => p('M-60 -200 L-14 40 M60 -200 L14 40', 'none', `stroke="${G}" stroke-width="22"`) + rr(-20, 30, 40, 30, 6, N3) + rr(-80, 56, 160, 110, 10, 'url(#paper)') + logo(-70, 66, 50, 'd') + lines(-10, 80, [76, 56], N4, 7, 16),
  buttonBadge: (variant) => c(0, 0, 80, N2) + c(0, -4, 78, variant === 'mirror' ? 'url(#metal)' : 'url(#green)') + (variant === 'mirror' ? e(-20, -30, 30, 18, 'url(#glass)') : logo(-50, -54, 100, 'w')) + e(-30, -40, 24, 12, W, 'opacity=".25"'),
  umbrella: () => p('M-170 0 Q-170 -150 0 -150 Q170 -150 170 0 Q150 -20 128 0 Q106 -20 85 0 Q64 -20 42 0 Q21 -20 0 0 Q-21 -20 -42 0 Q-64 -20 -85 0 Q-106 -20 -128 0 Q-150 -20 -170 0Z', 'url(#green)') + p('M-85 0 Q-60 -130 0 -150 M85 0 Q60 -130 0 -150', 'none', `stroke="${G3}" stroke-width="3"`) + line(0, -150, 0, 130, N3, 8) + p('M0 130 q0 30 -26 30 q-20 0 -20 -20', 'none', `stroke="${N3}" stroke-width="8" stroke-linecap="round"`) + logo(-36, -120, 72, 'w'),
  cloth: () => p('M-120 -90 L120 -100 Q130 0 110 100 L-110 90 Q-130 0 -120 -90Z', 'url(#green)') + p('M-120 -90 L120 -100 Q130 0 110 100 L-110 90 Q-130 0 -120 -90Z', 'none', `stroke="${G2}" stroke-width="3" stroke-dasharray="4 5"`) + logo(-40, -50, 90, 'w') + p('M40 60 q40 -20 70 40', 'none', `stroke="${N3}" stroke-width="4"`),
  balloon: () => e(0, -50, 90, 110, 'url(#green)') + e(-34, -100, 22, 34, W, 'opacity=".3"') + p('M-10 58 L10 58 L0 72Z', G3) + p('M0 72 Q-30 120 10 160 Q40 190 0 220', 'none', `stroke="${N2}" stroke-width="3"`) + logo(-42, -92, 84, 'w'),
  puzzle: () => p('M-150 -110 h130 v40 a20 20 0 1 0 0 40 v40 h-130z', 'url(#green)') + p('M-10 -110 h150 v120 h-40 a20 20 0 1 1 -40 0 h-70 v-40 a20 20 0 1 0 0 -40z', G2) + p('M-150 -0 h130 v40 a20 20 0 1 1 0 40 v30 h-130z', 'url(#paper)', 'transform="translate(10 20)"') + logo(-130, -100, 80, 'w'),
  snowGlobe: () => c(0, -30, 110, 'url(#glass)', `stroke="${W}" stroke-opacity=".5" stroke-width="3"`) + c(0, -30, 104, G, 'opacity=".12"') + logo(-50, -84, 100, 'w') + Array.from({ length: 14 }, (_, i) => c(-70 + ((i * 37) % 140), -110 + ((i * 53) % 150), 4, W, 'opacity=".8"')).join('') + p('M-110 70 L110 70 L130 130 L-130 130Z', 'url(#dark)') + rr(-60, 92, 120, 10, 5, G),
  chocolate: () => p('M-150 -60 L150 -60 L150 60 L-150 60Z', '#5a3a26') + Array.from({ length: 6 }, (_, i) => rr(-140 + i * 48, -50, 40, 46, 4, '#6d4630')).join('') + p('M-150 -60 L40 -60 L80 60 L-150 60Z', 'url(#green)') + logo(-130, -54, 100, 'w') + lines(-10, -20, [70, 50], W, 8, 18),
  candyBox: () => rr(-130, -70, 260, 140, 10, 'url(#dark)') + Array.from({ length: 8 }, (_, i) => c(-90 + (i % 4) * 60, -24 + Math.floor(i / 4) * 52, 22, i % 2 ? G : '#cbe99f')).join('') + rr(-130, -94, 260, 30, 8, G) + logo(-20, -100, 40, 'w'),
  tattoo: () => rr(-120, -90, 240, 180, 8, 'url(#paper)') + [[-60, -30], [60, -30], [0, 40]].map(([x, y]) => c(x, y, 44, 'none', `stroke="${G}" stroke-width="3" stroke-dasharray="5 5"`) + logo(x - 32, y - 33, 64, 'd')).join(''),

  // --- textile ---
  tshirt: (color = 'url(#paper)', lg = 'd') => p('M-60 -120 Q0 -96 60 -120 L140 -80 L110 -20 L80 -36 L80 130 L-80 130 L-80 -36 L-110 -20 L-140 -80Z', color) + p('M-28 -110 Q0 -84 28 -110', 'none', `stroke="${N2}" stroke-width="4"`) + logo(-36, -60, 72, lg),
  polo: () => O.tshirt(G, 'w') + p('M-28 -112 L0 -80 L28 -112 L16 -122 L0 -104 L-16 -122Z', W) + c(0, -66, 3, W) + c(0, -52, 3, W),
  sweat: () => p('M-62 -120 Q0 -100 62 -120 L120 -80 L150 120 L118 126 L92 -10 L80 -10 L80 130 L-80 130 L-80 -10 L-92 -10 L-118 126 L-150 120 L-120 -80Z', 'url(#dark)') + p('M-30 -110 Q0 -90 30 -110', 'none', `stroke="${N4}" stroke-width="5"`) + rr(-80, 112, 160, 18, 4, N5) + logo(-40, -60, 80, 'w'),
  jacket: () => p('M-62 -120 L62 -120 L120 -80 L150 120 L118 126 L92 -10 L80 -10 L80 130 L-80 130 L-80 -10 L-92 -10 L-118 126 L-150 120 L-120 -80Z', 'url(#green)') + line(0, -112, 0, 130, GD, 4) + p('M-30 -120 L0 -96 L30 -120', 'none', `stroke="${GD}" stroke-width="5"`) + logo(-62, -70, 50, 'w'),
  vest: () => p('M-40 -120 L40 -120 L80 -90 L80 130 L-80 130 L-80 -90Z', 'url(#dark)') + line(0, -110, 0, 130, N4, 4) + logo(-66, -70, 50, 'w') + rr(-80, 40, 160, 14, 0, G),
  apron: () => p('M-60 -130 L60 -130 L60 -70 L100 -40 L100 140 L-100 140 L-100 -40 L-60 -70Z', 'url(#dark)') + p('M-60 -130 Q-100 -180 -60 -200 M60 -130 Q100 -180 60 -200', 'none', `stroke="${N3}" stroke-width="5"`) + rr(-60, 40, 120, 60, 6, 'none', `stroke="${N4}" stroke-width="3"`) + logo(-40, -64, 80, 'w'),
  beanie: () => p('M-100 40 Q-100 -110 0 -110 Q100 -110 100 40Z', 'url(#green)') + rr(-110, 30, 220, 60, 12, G3) + c(0, -116, 22, G2) + logo(-28, 34, 52, 'w'),
  cap: () => p('M-110 20 Q-110 -110 10 -110 Q120 -110 120 20Z', 'url(#dark)') + p('M60 10 Q180 0 200 40 Q150 50 60 36Z', G) + c(10, -110, 8, N4) + p('M10 -110 L10 20', 'none', `stroke="${N5}" stroke-width="2"`) + logo(-80, -80, 76, 'w'),
  totebag: () => p('M-50 -60 Q-50 -150 0 -150 Q50 -150 50 -60', 'none', `stroke="#d9d2c0" stroke-width="12"`) + rr(-110, -70, 220, 220, 4, '#ece6d6') + logo(-50, -30, 100, 'd') + lines(-50, 90, [100], G, 10),
  pouch: () => rr(-140, -60, 280, 120, 30, 'url(#dark)') + line(-110, -50, 110, -50, N4, 4) + rr(100, -60, 30, 20, 6, G) + logo(-40, -36, 80, 'w'),
  towel: () => rr(-160, -40, 320, 140, 8, 'url(#green)') + r(-160, 70, 320, 12, W, 'opacity=".5"') + p('M-160 -40 Q-160 -90 -110 -90 L110 -90 Q160 -90 160 -40', 'url(#green)') + logo(-50, -16, 100, 'w'),
  flipflop: () => p('M-60 -120 Q-10 -130 0 -60 Q10 40 -10 110 Q-40 130 -70 100 Q-90 0 -60 -120Z', G) + p('M-36 -60 L-70 -20 M-36 -60 L-10 -10', 'none', `stroke="${N7}" stroke-width="8"`) + p('M60 -110 Q110 -120 120 -50 Q130 40 110 110 Q80 130 50 100 Q30 0 60 -110Z', G2) + p('M84 -50 L50 -10 M84 -50 L110 0', 'none', `stroke="${N7}" stroke-width="8"`) + logo(-60, 30, 40, 'w'),
  patch: () => c(0, 0, 90, 'url(#dark)') + c(0, 0, 82, 'none', `stroke="${G}" stroke-width="8" stroke-dasharray="3 4"`) + logo(-52, -54, 104, 'w'),
  heatPress: () => rr(-150, 60, 300, 40, 6, N6) + rr(-130, 30, 260, 34, 4, N4) + rr(-140, -70, 280, 50, 8, 'url(#metal)') + rr(110, -150, 30, 100, 8, N5) + rr(80, -170, 140, 26, 12, G) + rr(-130, 20, 260, 14, 2, '#ffffff') + logo(-30, -10, 40, 'd'),

  // --- packaging ---
  paperBag: (fill = 'url(#paper)', lg = 'd') => p('M-50 -60 Q-50 -150 0 -150 Q50 -150 50 -60', 'none', `stroke="${N3}" stroke-width="8"`) + p('M-100 -70 L100 -70 L110 150 L-110 150Z', fill) + p('M-100 -70 L-80 -50 L80 -50 L100 -70', 'none', `stroke="${N2}" stroke-width="2"`) + logo(-50, -20, 100, lg),
  bottleBox: () => p('M-60 -170 L60 -170 L60 170 L-60 170Z', 'url(#dark)') + p('M60 -170 L90 -150 L90 186 L60 170Z', N5) + p('M-60 -170 L-30 -190 L90 -190 L60 -170Z', N4) + logo(-46, -60, 92, 'w') + r(-60, 60, 120, 14, G),
  giftWrap: () => rr(-170, -110, 300, 220, 0, 'url(#green)') + Array.from({ length: 9 }, (_, i) => logo(-160 + (i % 3) * 100, -100 + Math.floor(i / 3) * 70, 50, 'w')).join('') + c(130, 0, 26, G3) + r(130, -110, 50, 220, G3) + p('M130 -110 L180 -110 L180 110 L130 110', 'none', `stroke="${GD}" stroke-width="2"`),

  // --- awards ---
  trophy: (shape = 'cup') => (shape === 'cup'
    ? p('M-80 -150 L80 -150 Q80 -30 0 -10 Q-80 -30 -80 -150Z', 'url(#gold)') + p('M-80 -130 Q-140 -130 -120 -80 Q-110 -50 -66 -50 M80 -130 Q140 -130 120 -80 Q110 -50 66 -50', 'none', `stroke="${G2}" stroke-width="10"`) + rr(-14, -12, 28, 60, 4, G3) + logo(-34, -138, 68, 'w')
    : shape === 'star' ? p('M0 -170 L30 -90 L115 -90 L46 -40 L72 40 L0 -8 L-72 40 L-46 -40 L-115 -90 L-30 -90Z', 'url(#glass)', `stroke="${W}" stroke-opacity=".6" stroke-width="3"`) + logo(-30, -100, 60, 'w')
      : shape === 'lamp' ? rr(-90, -170, 180, 210, 8, 'url(#glass)', `stroke="${W}" stroke-opacity=".6" stroke-width="3"`) + c(0, -70, 100, G, 'opacity=".18"') + logo(-50, -120, 100, 'w')
        : rr(-80, -170, 160, 210, shape === 'round' ? 80 : 10, 'url(#glass)', `stroke="${W}" stroke-opacity=".6" stroke-width="3"`) + logo(-46, -120, 92, 'w') + lines(-40, -10, [80, 60], G, 6, 14))
    + rr(-70, 40, 140, 50, 6, 'url(#dark)') + rr(-90, 86, 180, 26, 6, N6) + rr(-40, 54, 80, 14, 4, G),

  // --- PVC & cards ---
  musicCard: () => p('M-120 -80 L0 -96 L0 104 L-120 90Z', 'url(#green)') + p('M0 -96 L130 -80 L130 90 L0 104Z', 'url(#paper)') + logo(-104, -60, 80, 'w') + p('M50 10 v-60 l40 -10 v60', 'none', `stroke="${N6}" stroke-width="5"`) + e(42, 12, 10, 8, N6) + e(82, 2, 10, 8, N6) + p('M20 60 q10 -10 20 0 t20 0 t20 0', 'none', `stroke="${G}" stroke-width="4"`),
};

// ======================================================================
// Scenes: one per Realisaprint product (rp id) and one per category.
// ======================================================================
const S = {
  297: () => put(300, 330, 1.45, -12, O.card(true)) + put(510, 290, 1.45, 8, O.card(false)),
  253: () => put(300, 330, 1.3, -10, O.pvcCard()) + put(500, 280, 1.3, 8, O.card(true)),
  239: () => put(400, 300, 1.4, 0, O.musicCard()),
  278: () => put(310, 320, 1.45, -10, O.flyer()) + put(500, 290, 1.45, 8, O.flyer(G3)),
  369: () => put(400, 300, 1.5, 0, O.folded()),
  136: () => put(380, 260, 1.4, -8, O.ticket()) + put(430, 380, 1.4, 6, O.ticket()),
  211: () => put(400, 320, 1.5, 0, O.ballot()),
  289: () => put(400, 300, 1.4, 0, O.brochure()),
  329: () => put(400, 300, 1.4, -4, O.notepad(true)),
  334: () => put(330, 310, 1.3, -8, O.book(G)) + put(480, 300, 1.3, 6, O.book('url(#dark)', 14)),
  144: () => put(400, 300, 1.6, 4, O.letter()),
  257: () => put(400, 310, 1.45, -4, O.envelope()),
  161: () => put(400, 300, 1.5, -4, O.folder()),
  173: () => put(380, 300, 1.2, -6, O.folder()) + put(470, 330, 0.8, 10, O.letter()),
  20: () => put(400, 310, 1.2, -4, O.carbonBook()),
  29: () => put(400, 310, 1.2, 4, O.carbonBook()),
  335: () => put(330, 310, 1.15, -8, O.notepad(false)) + put(500, 300, 1.15, 6, O.notepad(true)),
  120: () => put(400, 310, 1.45, -6, O.stickyNotes()),
  77: () => put(400, 310, 1.15, 0, O.deskPad(true)),
  79: () => put(400, 300, 1.4, 0, O.stamp()),
  319: () => put(320, 300, 1.05, -6, O.wallCal()) + put(520, 360, 1.0, 4, O.deskCal()),
  291: () => put(400, 310, 1.1, 0, O.wallCal()),
  322: () => put(400, 310, 1.1, 3, O.wallCal()),
  354: () => put(400, 300, 1.25, -6, O.agenda()),
  370: () => put(320, 320, 1.3, -8, O.stickerRound()) + put(510, 290, 1.1, 8, O.stickerSheet()),
  252: () => put(400, 300, 1.3, 0, O.bigSticker()),
  97: () => put(400, 300, 1.2, 0, O.lettering()),
  162: () => put(330, 300, 1.55, 0, O.labelRoll()),
  32: () => put(400, 300, 1.6, 0, O.doming()),
  137: () => put(320, 320, 1.7, 0, O.tape()),
  346: () => put(400, 300, 1.3, -4, O.transferSheet()),
  231: () => put(400, 300, 1.45, 0, O.poster()),
  364: () => put(400, 300, 1.15, -4, O.encapsulated()),
  90: () => put(400, 300, 1.45, 0, O.canvas()),
  226: () => put(440, 300, 1.3, 0, O.wallpaper()),
  116: () => put(370, 300, 1.4, -6, O.poster()) + put(570, 370, 0.7, 8, O.sheet()),
  153: () => put(400, 300, 1.15, -3, O.placemat()),
  288: () => put(320, 300, 1.4, -8, O.coaster()) + put(500, 320, 1.2, 10, O.coaster()),
  357: () => put(400, 300, 1.25, 0, O.banner()),
  341: () => put(400, 300, 1.05, 0, O.barrier(true)),
  222: () => put(320, 300, 0.95, 0, O.rollup()) + put(530, 330, 0.8, 0, O.xbanner()),
  305: () => put(400, 300, 1.1, 0, O.lightFrame()),
  303: () => put(400, 250, 1.15, 0, O.totemCube()),
  310: () => put(400, 300, 1.15, 0, O.totem()),
  347: () => put(400, 300, 1.25, 0, O.tent()),
  351: () => put(400, 320, 1.4, 0, O.carpet()),
  215: () => put(400, 300, 1.2, -4, O.mat()),
  160: () => put(340, 300, 1.05, 0, O.beachFlag()) + put(520, 320, 0.85, 0, O.beachFlag()),
  131: () => put(400, 310, 1.15, 0, O.flag()),
  423: () => put(400, 260, 1.5, 0, O.pennants()),
  223: () => put(400, 260, 1.15, 0, O.panel()),
  195: () => put(400, 260, 1.4, 0, O.shopSign()),
  299: () => put(420, 300, 1.4, 0, O.flagSign(true)),
  224: () => put(400, 300, 1.3, 0, O.stanchions()),
  359: () => put(310, 330, 1.15, 0, O.flyerHolder()) + put(510, 320, 1.1, 0, O.tentCard()),
  258: () => put(330, 320, 1.4, 0, O.mug()) + put(520, 300, 1.1, 6, O.bottle()),
  248: () => put(340, 310, 1.3, -4, O.cup()) + put(480, 320, 1.15, 6, O.cup()),
  25: () => put(410, 300, 1.95, -12, O.usb()),
  88: () => put(400, 300, 1.2, -4, O.mousepad()),
  293: () => put(400, 300, 1.4, 8, O.keychain()),
  437: () => put(400, 280, 1.15, 0, O.lanyard()),
  356: () => put(330, 300, 1.2, 0, O.buttonBadge()) + put(500, 340, 1.0, 0, O.buttonBadge('mirror')),
  333: () => put(400, 300, 1.35, 0, O.umbrella()),
  295: () => put(400, 300, 1.4, -6, O.cloth()),
  272: () => put(330, 260, 1.0, -8, O.balloon()) + put(500, 280, 0.9, 8, O.balloon()),
  274: () => put(420, 300, 1.4, 0, O.puzzle()),
  276: () => put(400, 300, 1.35, 0, O.snowGlobe()),
  275: () => put(380, 280, 1.25, -6, O.chocolate()) + put(470, 420, 0.9, 4, O.candyBox()),
  402: () => put(400, 300, 1.4, -4, O.tattoo()),
  264: () => put(320, 320, 1.25, -4, O.tshirt()) + put(500, 300, 1.2, 4, O.polo()),
  284: () => put(360, 340, 1.75, -6, O.cap()),
  348: () => put(380, 300, 1.2, -4, O.towel()) + put(560, 380, 0.7, 10, O.flipflop()),
  409: () => put(400, 300, 1.6, 0, O.patch()),
  287: () => put(400, 300, 1.3, 6, O.transferSheet()),
  337: () => put(400, 320, 1.3, 0, O.heatPress()),
  432: () => put(320, 320, 1.15, -4, O.paperBag('url(#kraft)', 'w')) + put(510, 320, 1.0, 4, O.paperBag()),
  238: () => put(400, 310, 1.15, 0, O.bottleBox()),
  193: () => put(420, 300, 1.3, -4, O.giftWrap()),
  311: () => put(310, 300, 1.05, 0, O.trophy('cup')) + put(510, 310, 0.95, 0, O.trophy('star')),
};

// Categories: a small composition of their typical products.
const CAT_SCENES = {
  cartes: () => put(300, 330, 1.25, -12, O.card(true)) + put(500, 290, 1.25, 8, O.card(false)) + put(560, 440, 0.8, -4, O.postcard()),
  flyers: () => put(280, 320, 1.25, -12, O.flyer()) + put(420, 290, 1.25, 0, O.flyer(G3)) + put(560, 320, 1.25, 10, O.flyer()),
  brochures: () => put(300, 310, 1.2, -8, O.book(G)) + put(500, 300, 1.15, 0, O.brochure()),
  papeterie: () => put(290, 300, 1.1, -6, O.letter()) + put(500, 360, 1.05, 4, O.envelope()) + put(560, 220, 0.6, 10, O.stamp()),
  calendriers: () => put(310, 300, 1.0, -6, O.wallCal()) + put(520, 370, 0.85, 4, O.deskCal()) + put(560, 200, 0.6, 10, O.agenda()),
  autocollants: () => put(300, 330, 1.25, -8, O.stickerRound()) + put(510, 290, 1.05, 8, O.stickerSheet()),
  affiches: () => put(310, 300, 1.05, -4, O.poster()) + put(520, 320, 1.0, 4, O.canvas()),
  restauration: () => put(300, 300, 1.0, -6, O.menuCard()) + put(520, 380, 0.75, 0, O.placemat()) + put(560, 200, 0.8, 0, O.coaster()),
  baches: () => put(400, 300, 1.2, 0, O.banner()),
  stands: () => put(290, 300, 0.95, 0, O.rollup()) + put(500, 330, 0.85, 0, O.standWall()),
  drapeaux: () => put(300, 300, 1.0, 0, O.beachFlag()) + put(520, 310, 0.95, 0, O.flag()),
  panneaux: () => put(380, 250, 1.1, 0, O.panel()) + put(580, 420, 0.6, 0, O.flagSign(true)),
  plv: () => put(300, 330, 1.1, 0, O.sidewalk()) + put(510, 340, 1.0, 0, O.flyerHolder()),
  objets: () => put(290, 330, 1.2, 0, O.mug()) + put(470, 300, 1.0, 6, O.bottle()) + put(600, 400, 0.8, 8, O.keychain()),
  textile: () => put(310, 320, 1.2, -4, O.tshirt()) + put(530, 330, 1.05, 6, O.cap()),
  emballages: () => put(320, 320, 1.1, -4, O.paperBag('url(#kraft)', 'w')) + put(520, 320, 1.0, 4, O.bottleBox()),
  trophees: () => put(320, 300, 1.0, 0, O.trophy('cup')) + put(520, 310, 0.95, 0, O.trophy('round')),
};

function write(file, scene) {
  used = {};
  const content = scene();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, svgDoc(content));
}

let count = 0;
for (const prod of PRODUCTS) {
  if (!S[prod.rp]) throw new Error(`No illustration scene for product ${prod.rp}`);
  write(path.join(ROOT, 'public/img/products', `rp-${prod.rp}.svg`), S[prod.rp]);
  count++;
}
for (const cat of CATEGORIES) {
  if (!CAT_SCENES[cat.image]) throw new Error(`No illustration for category ${cat.name}`);
  write(path.join(ROOT, 'public/img/categories', `${cat.image}.svg`), CAT_SCENES[cat.image]);
  count++;
}
console.log(`${count} illustrations écrites.`);
