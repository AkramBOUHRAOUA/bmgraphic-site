// Génère views/partials/hero-map.ejs : carte de France animée (Marseille -> villes).
// Usage : node tools/hero-map.js
const fs = require('fs');
const path = require('path');

const K = 46; // pixels par degré de latitude
const COS = Math.cos((46.5 * Math.PI) / 180);
const LON0 = -5.6, LAT0 = 51.5, PAD = 0;
const px = ([lon, lat]) => [+((lon - LON0) * COS * K + PAD).toFixed(1), +((LAT0 - lat) * K + PAD).toFixed(1)];

// Contour simplifié de la France métropolitaine (lon, lat), sens horaire depuis Dunkerque.
const france = [
  [2.37, 51.05], [2.55, 51.09], [3.0, 50.78], [3.3, 50.52], [3.7, 50.32], [4.15, 49.98], [4.83, 50.15], [4.8, 49.8],
  [5.4, 49.62], [5.82, 49.55], [6.36, 49.47], [6.73, 49.16], [7.05, 49.12], [7.6, 49.08], [8.2, 48.97],
  [7.8, 48.6], [7.58, 48.1], [7.55, 47.58], [6.85, 47.35], [6.45, 46.95], [6.1, 46.6], [6.12, 46.25],
  [6.8, 46.4], [6.85, 46.12], [7.0, 45.9], [6.8, 45.65], [7.1, 45.25], [6.65, 45.1], [6.95, 44.85],
  [6.85, 44.5], [7.0, 44.25], [7.7, 44.15], [7.52, 43.78], [7.27, 43.7], [7.0, 43.55], [6.7, 43.35],
  [6.35, 43.1], [5.93, 43.08], [5.6, 43.17], [5.37, 43.28], [5.0, 43.35], [4.85, 43.4], [4.6, 43.35],
  [4.2, 43.47], [3.7, 43.4], [3.25, 43.25], [3.05, 43.0], [3.05, 42.65], [3.17, 42.43], [2.6, 42.35],
  [2.0, 42.4], [1.72, 42.5], [1.4, 42.7], [0.7, 42.8], [0.0, 42.7], [-0.6, 42.8], [-1.35, 43.05],
  [-1.78, 43.37], [-1.5, 43.5], [-1.25, 44.2], [-1.2, 44.65], [-1.1, 45.5], [-1.2, 45.8], [-1.15, 46.2],
  [-1.8, 46.5], [-2.15, 46.85], [-2.5, 47.3], [-3.1, 47.5], [-3.5, 47.7], [-4.2, 47.8], [-4.37, 47.8],
  [-4.5, 48.0], [-4.75, 48.35], [-4.6, 48.6], [-4.0, 48.72], [-3.5, 48.83], [-3.0, 48.8], [-2.3, 48.65],
  [-1.6, 48.65], [-1.6, 49.2], [-1.9, 49.7], [-1.3, 49.7], [-1.15, 49.38], [-0.3, 49.3], [0.2, 49.45],
  [0.6, 49.85], [1.4, 50.1], [1.6, 50.4], [1.6, 50.85],
];
const corse = [[9.42, 43.0], [9.5, 42.7], [9.55, 42.2], [9.4, 41.7], [9.2, 41.38], [8.8, 41.6], [8.6, 41.9], [8.6, 42.35], [8.95, 42.65], [9.3, 42.75]];

const poly = (pts) => 'M' + pts.map((p) => px(p).join(' ')).join('L') + 'Z';

const HUB = { name: 'Marseille', at: [5.37, 43.3] };
// label : côté de l'étiquette (r = droite, l = gauche) ; sans label = simple point
const cities = [
  { name: 'Lille', at: [3.06, 50.63], label: 'r' },
  { name: 'Paris', at: [2.35, 48.86], label: 'r' },
  { name: 'Strasbourg', at: [7.75, 48.58], label: 'r' },
  { name: 'Brest', at: [-4.49, 48.39], label: 'r' },
  { name: 'Nantes', at: [-1.55, 47.22], label: 'r' },
  { name: 'Bordeaux', at: [-0.58, 44.84], label: 'r' },
  { name: 'Toulouse', at: [1.44, 43.6], label: 'r' },
  { name: 'Lyon', at: [4.84, 45.76], label: 'r' },
  { name: 'Nice', at: [7.26, 43.7], label: 'r' },
  { name: 'Ajaccio', at: [8.74, 41.93] },
  { name: 'Rouen', at: [1.1, 49.44] },
  { name: 'Rennes', at: [-1.68, 48.11] },
  { name: 'Reims', at: [4.03, 49.26] },
  { name: 'Dijon', at: [5.04, 47.32] },
  { name: 'Clermont-Ferrand', at: [3.08, 45.78] },
  { name: 'Limoges', at: [1.26, 45.83] },
  { name: 'Montpellier', at: [3.88, 43.61] },
  { name: 'Tours', at: [0.69, 47.39] },
];

const [hx, hy] = px(HUB.at);
let arcs = '', dots = '', marks = '', labels = '', delays = '', nLabel = 0;
cities.forEach((c, i) => {
  const [x, y] = px(c.at);
  const dx = x - hx, dy = y - hy, len = Math.hypot(dx, dy);
  // courbure : vers la gauche de la trajectoire, proportionnelle à la distance
  const bend = 0.16 * (i % 2 ? 1 : 0.7);
  const cx = +((hx + x) / 2 - (dy / len) * len * bend).toFixed(1);
  const cy = +((hy + y) / 2 + (dx / len) * len * bend).toFixed(1);
  const d = `M${hx} ${hy}Q${cx} ${cy} ${x} ${y}`;
  const delay = (i * 0.12).toFixed(2);
  arcs += `<path id="hm-a${i}" class="hm-arc" d="${d}" pathLength="1"/>`;
  delays += `.hm-arcs > :nth-child(${i + 1}) { animation-delay: ${delay}s; } .hm-cities > :nth-child(${i + 1}) { animation-delay: ${(+delay + 0.9).toFixed(2)}s; }\n`;
  const dur = (2.6 + (i % 4) * 0.45).toFixed(2);
  const begin = (1.2 + i * 0.37).toFixed(2);
  dots += `<circle class="hm-dot" r="3.2" opacity="0"><animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.12;.85;1" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"/><animateMotion dur="${dur}s" begin="${begin}s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines=".45 0 .55 1"><mpath href="#hm-a${i}"/></animateMotion></circle>`;
  marks += `<circle class="hm-city${c.label ? '' : ' hm-minor'}" cx="${x}" cy="${y}" r="${c.label ? 5 : 4}"/>`;
  if (c.label) labels += `<text class="hm-label" x="${x + 9}" y="${y + 4.5}">${c.name}</text>`;
  if (c.label) delays += `.hm-labels > :nth-child(${++nLabel}) { animation-delay: ${(+delay + 1).toFixed(2)}s; }\n`;
});

const all = [...france, ...corse].map(px);
const W = Math.ceil(Math.max(...all.map((p) => p[0])) + 72);
const H = Math.ceil(Math.max(...all.map((p) => p[1])) + 16);

const svg = `<%# Généré par tools/hero-map.js — ne pas modifier à la main %>
<svg class="hero-map" viewBox="-8 -12 ${W + 8} ${H + 12}" role="img" aria-label="Carte de France : livraison depuis Marseille vers toute la France">
  <defs>
    <pattern id="hm-dots" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="3.5" r="1.05"/></pattern>
    <radialGradient id="hm-glow"><stop offset="0" stop-color="#80cc28" stop-opacity=".55"/><stop offset=".45" stop-color="#80cc28" stop-opacity=".18"/><stop offset="1" stop-color="#80cc28" stop-opacity="0"/></radialGradient>
  </defs>
  <g class="hm-land"><path d="${poly(france)}"/><path d="${poly(corse)}"/></g>
  <g class="hm-land-dots"><path d="${poly(france)}"/><path d="${poly(corse)}"/></g>
  <circle class="hm-glow" cx="${hx}" cy="${hy}" r="120" fill="url(#hm-glow)"/>
  <g class="hm-arcs">${arcs}</g>
  <g class="hm-dots">${dots}</g>
  <g class="hm-cities">${marks}</g>
  <g class="hm-labels">${labels}</g>
  <circle class="hm-pulse" cx="${hx}" cy="${hy}" r="10"/>
  <circle class="hm-pulse hm-pulse-2" cx="${hx}" cy="${hy}" r="10"/>
  <circle class="hm-hub" cx="${hx}" cy="${hy}" r="8"/>
  <text class="hm-hub-label" x="${hx - 12}" y="${hy + 32}" text-anchor="middle">Marseille</text>
</svg>
`;
fs.writeFileSync(path.join(__dirname, '..', 'views', 'partials', 'hero-map.ejs'), svg);
// La CSP (style-src 'self') interdit les attributs style= : les délais vont dans style.css.
const cssPath = path.join(__dirname, '..', 'public', 'css', 'style.css');
const css = fs.readFileSync(cssPath, 'utf8');
const re = /\/\* hm-delays:start \*\/[\s\S]*?\/\* hm-delays:end \*\//;
if (!re.test(css)) throw new Error('marqueurs hm-delays absents de style.css');
fs.writeFileSync(cssPath, css.replace(re, () => `/* hm-delays:start */\n${delays}/* hm-delays:end */`));
console.log('hero-map.ejs écrit', W, 'x', H, svg.length, 'octets');
