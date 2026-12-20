// Two static, labelled heart diagrams built on the heart picture (heart.js):
//
//   wiringDiagram(root)   chapter 2, "The wiring": the conduction system,
//                         numbered in the order a normal beat uses it.
//   reentryDiagram(root)  chapter 5, "Why WPW matters": the loop down the AV
//                         node and back up a left-sided accessory pathway,
//                         with sinus rhythm with pre-excitation for contrast.
//
// Both are relaxed hearts with no controls. Each figure is drawn twice: a wide
// version with the labels in the picture, and a narrow one with numbers only
// and the labels as a list underneath. A container query in
// css/diagrams-heart.css shows the one that fits.

import { el, h } from './widgets.js';
import { heartView, HEART_GEO as G } from './heart.js';

const f1 = (v) => +v.toFixed(1);
const S = G.toScreen;
// The heart group's own transform, for drawing in the local (untilted) frame.
const LOCAL = `translate(${G.CX} ${G.CY}) rotate(${G.TILT})`;

// A point a fraction of the way along a wire piece, in the local frame.
function onWire(id, piece, frac) {
  const pts = G.sample(G.WIRES[id][piece].d, 0.5);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const want = frac * cum[cum.length - 1];
  const i = Math.max(0, cum.findIndex((c) => c >= want));
  return pts[i];
}

// A relaxed heart picture, taken out of its own figure so it can be framed
// and labelled here. Its svg keeps the heart's coordinates; viewBox sets the crop.
function bareHeart(viewBox, label, extraClass = '') {
  const hv = heartView(h('div'), {});
  const svg = hv.svg;
  svg.setAttribute('viewBox', viewBox.join(' '));
  svg.setAttribute('class', `ecg-svg dh-svg ${extraClass}`.trim());
  svg.setAttribute('aria-label', label);
  return hv;
}

// Greedy word wrap by an estimated character width.
function wrap(text, maxChars) {
  const out = [];
  let line = '';
  for (const w of text.split(/\s+/)) {
    if (line && (line + ' ' + w).length > maxChars) {
      out.push(line);
      line = w;
    } else line = line ? line + ' ' + w : w;
  }
  if (line) out.push(line);
  return out;
}

// Multi-line text: one tspan per line.
function textBlock(parent, x, y, lines, cls, anchor, lh) {
  const t = el('text', { x: f1(x), y: f1(y), class: cls, 'text-anchor': anchor }, parent);
  lines.forEach((s, i) => {
    const sp = el('tspan', { x: f1(x), dy: i ? lh : 0 }, t);
    sp.textContent = s;
  });
  return t;
}

// Stack blocks in a column without overlap, each as near its wanted position
// as it can be. Each item has want (wanted y of its anchor), anchor (offset of
// the anchor from the block top) and ht; sets item.top.
function stack(items, top, bottom, gap) {
  items.sort((a, b) => a.want - b.want);
  let y = top;
  for (const it of items) {
    it.top = Math.max(it.want - it.anchor, y);
    y = it.top + it.ht + gap;
  }
  for (let i = items.length - 1; i >= 0; i--) {
    const lim = i === items.length - 1 ? bottom - items[i].ht : items[i + 1].top - gap - items[i].ht;
    items[i].top = Math.min(items[i].top, lim);
  }
  // If pushing up went past the top, the column is simply too full: keep order.
  for (let i = 1; i < items.length; i++) items[i].top = Math.max(items[i].top, items[i - 1].top + items[i - 1].ht + gap);
}

// A leader: a line from the label to each target, with a dot on the target.
// Several targets share a short stem, then fan out.
function leader(parent, from, tips, minor) {
  const g = el('g', { class: `dh-leader${minor ? ' minor' : ''}` }, parent);
  let start = from;
  if (tips.length > 1) {
    // Stem toward the targets' centre, ending a little before the nearest.
    const cx = tips.reduce((s, p) => s + p[0], 0) / tips.length;
    const cy = tips.reduce((s, p) => s + p[1], 0) / tips.length;
    const near = Math.min(...tips.map((p) => Math.abs(p[0] - from[0])));
    const k = Math.max(0.2, Math.min(0.75, (near - 16) / Math.max(1, Math.abs(cx - from[0]))));
    const fork = [from[0] + (cx - from[0]) * k, from[1] + (cy - from[1]) * k];
    el('path', { d: `M ${f1(from[0])},${f1(from[1])} L ${f1(fork[0])},${f1(fork[1])}` }, g);
    start = fork;
  }
  for (const p of tips) {
    el('path', { d: `M ${f1(start[0])},${f1(start[1])} L ${f1(p[0])},${f1(p[1])}` }, g);
    el('circle', { cx: f1(p[0]), cy: f1(p[1]), r: minor ? 1.6 : 1.9, class: 'dh-tip' }, g);
  }
  return g;
}

function badge(parent, x, y, n, minor, r) {
  const g = el('g', { class: `dh-badge${minor ? ' minor' : ''}` }, parent);
  el('circle', { cx: f1(x), cy: f1(y), r }, g);
  el('text', { x: f1(x), y: f1(y), 'text-anchor': 'middle', dy: '0.35em' }, g).textContent = n;
  return g;
}

// An HTML list of numbered labels (narrow layouts, and the loop's legs).
function badgeList(parent, items, cls = '') {
  const ul = h('ul', { className: `dh-list ${cls}`.trim() }, parent);
  for (const it of items) {
    const li = h('li', { className: it.minor ? 'minor' : '' }, ul);
    h('span', { className: `dh-num${it.minor ? ' minor' : ''}`, textContent: it.n }, li);
    const body = h('span', {}, li);
    if (it.title) h('strong', { textContent: it.title }, body);
    if (it.text) h('span', { textContent: it.title ? `: ${it.text}` : it.text }, body);
  }
  return ul;
}

function key(parent, items) {
  const k = h('div', { className: 'dh-key' }, parent);
  for (const [cls, label, text] of items) {
    const item = h('span', { className: 'dh-key-item' }, k);
    h('i', { className: `dh-sw ${cls}` }, item);
    const t = h('span', {}, item);
    h('strong', { textContent: label }, t);
    if (text) h('span', { textContent: `: ${text}` }, t);
  }
  return k;
}

// ---------------------------------------------------------------------------
// 1. The wiring
// ---------------------------------------------------------------------------

const WIRING = () => [
  { n: '1', title: 'SA node', text: 'high in the right atrium; fires first', side: 'L', tips: [S(...G.SA_NODE)] },
  { n: '2', title: 'Atrial muscle', text: 'the wave spreads through it, cell to cell', side: 'R', tips: [S(89.5, -34)] },
  {
    n: '3',
    title: 'AV node',
    text: 'the only electrical connection between atria and ventricles; holds the signal briefly',
    side: 'L',
    tips: [S(-10, -8.5)],
  },
  {
    n: '4',
    title: 'Bundle of His and the left and right bundle branches',
    text: 'carry it fast down the septum',
    side: 'R',
    tips: [S(...onWire('his', 0, 0.55)), S(...onWire('lbb', 1, 0.3)), S(...onWire('rbb', 0, 0.55))],
  },
  { n: '5', title: 'Ventricular muscle', text: 'depolarises, then repolarises', side: 'R', tips: [S(90, 92)] },
  {
    n: 'a',
    minor: true,
    title: 'Purkinje fibres',
    text: 'the fine endings of the bundle branches',
    side: 'L',
    tips: [S(...onWire('rbb', 2, 0.45))],
  },
  {
    n: 'b',
    minor: true,
    title: 'Moderator band',
    text: 'a strap of muscle that carries the right bundle branch across the right ventricle',
    side: 'L',
    tips: [S(...onWire('rbb', 1, 0.5))],
  },
  {
    n: 'c',
    minor: true,
    title: 'Fibrous ring',
    text: 'insulates the atria from the ventricles',
    side: 'R',
    tips: [S(80, 1)],
  },
];

const WIRING_LABEL =
  "The heart's conduction system, seen from the front with the heart cut open. " +
  '1, the SA node, high in the right atrium. 2, atrial muscle. 3, the AV node, the only electrical connection ' +
  'between atria and ventricles, which holds the signal briefly. 4, the bundle of His and the left and right ' +
  'bundle branches running down the septum. 5, ventricular muscle. Also shown: the Purkinje fibres, the fine ' +
  'endings of the bundle branches; the moderator band, a strap of muscle carrying the right bundle branch across ' +
  'the right ventricle; and the fibrous ring that insulates the atria from the ventricles.';

// Thicker conducting tissue and a larger SA node (the muscle is quietened in CSS).
function emphasiseWiring(svg) {
  const walk = (n) => {
    if (n.tagName === 'ellipse' && (n.getAttribute('class') || '').split(' ').includes('hv-node')) {
      n.setAttribute('rx', 7);
      n.setAttribute('ry', 5.2);
    }
    for (const c of n.children || []) walk(c);
  };
  walk(svg);
}

export function wiringDiagram(root) {
  root.classList.add('ecg-island', 'dh-island', 'dh-wiring');
  const fig = h('figure', { className: 'dh-figure ecg-heart' }, root);

  // Wide: labels in two columns either side of the heart.
  {
    const VB = [-134, 16, 568, 304];
    const hv = bareHeart(VB, WIRING_LABEL, 'dh-wide');
    fig.appendChild(hv.svg);
    emphasiseWiring(hv.svg);
    const g = el('g', { class: 'dh-labels' }, hv.svg);
    const FS = { title: 11, text: 10, lh: 12.2 };
    const cols = { L: [], R: [] };
    for (const it of WIRING()) {
      const width = it.minor ? 136 : 128;
      const cw = it.minor ? 0.49 * 9.8 : 0.51 * FS.title;
      const title = wrap(it.title, Math.floor(width / cw));
      const text = wrap(it.text, Math.floor(width / (0.47 * (it.minor ? 9.4 : FS.text))));
      const lh = it.minor ? 11.2 : FS.lh;
      it.lines = { title, text, lh };
      it.ht = (title.length + text.length) * lh;
      it.anchor = lh * 0.62;
      const mid = it.tips.reduce((s, p) => s + p[1], 0) / it.tips.length;
      it.want = it.n === '4' ? it.tips[0][1] : mid;
      cols[it.side].push(it);
    }
    for (const side of ['L', 'R']) {
      stack(cols[side], VB[1] + 8, VB[1] + VB[3] - 4, 9);
      for (const it of cols[side]) {
        const left = side === 'L';
        const bx = left ? 14 : 288; // badge centre
        const r = 7.2;
        const edge = it.minor ? (left ? bx + r : bx - r) : left ? bx - r - 4 : bx + r + 4;
        const anchor = left ? 'end' : 'start';
        const y0 = it.top + it.lines.lh * 0.8;
        const { title, text, lh } = it.lines;
        textBlock(g, edge, y0, title, `dh-title${it.minor ? ' minor' : ''}`, anchor, lh);
        textBlock(g, edge, y0 + title.length * lh, text, `dh-text${it.minor ? ' minor' : ''}`, anchor, lh);
        const ay = it.top + it.anchor;
        const from = it.minor ? [left ? edge + 3 : edge - 3, ay] : [left ? bx + r : bx - r, ay];
        leader(g, from, it.tips, it.minor);
        if (!it.minor) badge(g, bx, ay, it.n, false, r);
      }
    }
  }

  // Narrow: numbers beside the heart, labels listed underneath.
  {
    const VB = [10, 16, 280, 304];
    const hv = bareHeart(VB, WIRING_LABEL, 'dh-narrow');
    fig.appendChild(hv.svg);
    emphasiseWiring(hv.svg);
    const g = el('g', { class: 'dh-labels' }, hv.svg);
    const cols = { L: [], R: [] };
    const items = WIRING();
    for (const it of items) {
      it.ht = 19;
      it.anchor = 9.5;
      it.want = it.tips[0][1];
      cols[it.side].push(it);
    }
    for (const side of ['L', 'R']) {
      stack(cols[side], VB[1] + 4, VB[1] + VB[3] - 4, 4);
      for (const it of cols[side]) {
        const left = side === 'L';
        const bx = left ? 24 : 276;
        const ay = it.top + it.anchor;
        const r = it.minor ? 7.6 : 8.6;
        leader(g, [left ? bx + r : bx - r, ay], it.tips, it.minor);
        badge(g, bx, ay, it.n, it.minor, r);
      }
    }
    badgeList(fig, items.filter((i) => !i.minor), 'dh-narrow-only');
    badgeList(fig, items.filter((i) => i.minor), 'dh-narrow-only dh-minor-list');
  }

  key(fig, [
    ['muscle', 'Ordinary muscle', 'conducts slowly, has bulk, makes the arrow'],
    ['wire', 'Conducting tissue', 'conducts fast, almost no bulk, no visible arrow of its own'],
  ]);
  h(
    'figcaption',
    {
      className: 'dh-caption',
      textContent:
        'The wiring, numbered in the order a normal beat uses it. The heart is seen from the front, so the ' +
        "patient's left is on your right.",
    },
    fig,
  );
  return { figure: fig };
}

// ---------------------------------------------------------------------------
// 2. Re-entry in WPW
// ---------------------------------------------------------------------------

// The circuit, in the local frame. Each leg is a cubic path; its badge sits
// at a fraction along it.
const LOOP = [
  // Down the AV node, bundle of His and left bundle branch, beside the wires.
  { d: 'M 3,-11 C 9,6 16,22 19,48 C 22,80 22,108 36,134', at: 0.42 },
  // Out through the ventricular muscle to the pathway.
  { d: 'M 48,158 C 74,146 87,118 90,86 C 92,62 92,48 92,36', at: 0.5 },
  // Back up the accessory pathway (beside it, outside the heart).
  { d: 'M 101,34 C 113,18 113,-6 102,-24', at: 0.5 },
  // Across the atria back to the AV node.
  { d: 'M 82,-30 C 62,-48 28,-48 10,-34 C 2,-28 -4,-22 -7,-17', at: 0.45 },
];

// Sinus rhythm with pre-excitation: from the SA node across the atria, then
// down both routes at once.
const SINUS = [
  { d: 'M -54,-58 C -36,-44 -22,-32 -14,-20' }, // SA node to the AV node
  { d: 'M -50,-70 C -10,-70 40,-66 76,-40' }, // SA node across to the pathway
  { d: 'M 3,-11 C 9,6 16,22 19,48 C 21,64 22,78 22,90' }, // down the AV node and bundles (late)
  { d: 'M 104,-20 C 113,-6 113,16 102,32' }, // down the pathway (early)
];

function arrow(parent, d, cls, { head = 7, half = 4.4 } = {}) {
  const pts = G.sample(d, 0.5);
  // Stop the line short of the tip so it does not poke through the head.
  let cut = pts.length - 1;
  let run = 0;
  while (cut > 1 && run < head * 0.7) {
    run += Math.hypot(pts[cut][0] - pts[cut - 1][0], pts[cut][1] - pts[cut - 1][1]);
    cut--;
  }
  const line = pts.slice(0, cut + 1);
  const g = el('g', { class: `dh-arrow ${cls}`.trim() }, parent);
  el('path', { d: 'M ' + line.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' L ') }, g);
  // Direction from a point one head-length back.
  const tip = pts[pts.length - 1];
  let j = pts.length - 1;
  let back = 0;
  while (j > 0 && back < head) {
    back += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]);
    j--;
  }
  const ux = (tip[0] - pts[j][0]) / (back || 1);
  const uy = (tip[1] - pts[j][1]) / (back || 1);
  const bx = tip[0] - ux * head;
  const by = tip[1] - uy * head;
  el(
    'polygon',
    { points: [tip, [bx - uy * half, by + ux * half], [bx + uy * half, by - ux * half]].map(([x, y]) => `${f1(x)},${f1(y)}`).join(' ') },
    g,
  );
  return pts;
}

const pointAt = (pts, frac) => {
  let L = 0;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push((L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])));
  const i = cum.findIndex((c) => c >= frac * L);
  return pts[Math.max(0, i)];
};

// A tiny strip: a narrow-complex tachycardia, or one pre-excited sinus beat.
function miniStrip(parent, kind, label) {
  const W = 230;
  const H = 62;
  const base = 40;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ecg-svg ecg-trace dh-strip' }, parent);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  for (let x = 0; x <= W; x += 10) el('line', { x1: x, x2: x, y1: 0, y2: H, class: 'grid' }, svg);
  for (let y = 0; y <= H; y += 10) el('line', { x1: 0, x2: W, y1: y, y2: y, class: 'grid' }, svg);
  const pts = [];
  const bump = (x0, w, a) => {
    for (let x = x0 - w * 2; x <= x0 + w * 2; x += 1) pts.push([x, base - a * Math.exp(-(((x - x0) / w) ** 2))]);
  };
  const flat = (x) => pts.push([x, base]);
  if (kind === 'avrt') {
    // Fast, regular, narrow QRS; no P wave visible ahead of it, no delta wave.
    flat(0);
    for (let x0 = 14; x0 < W - 30; x0 += 46) {
      flat(x0);
      pts.push([x0 + 2, base + 2], [x0 + 5, base - 27], [x0 + 8.5, base + 5], [x0 + 10.5, base]);
      flat(x0 + 15);
      bump(x0 + 26, 4.5, 7);
    }
    flat(W);
  } else {
    // P, short PR, slurred delta wave, wide QRS, T.
    const beat = (x0) => {
      bump(x0, 4, 5);
      flat(x0 + 14);
      pts.push([x0 + 17, base - 2], [x0 + 21, base - 6], [x0 + 25, base - 11], [x0 + 28, base - 29], [x0 + 32, base + 5], [x0 + 35, base]);
      flat(x0 + 46);
      bump(x0 + 68, 7, 6);
    };
    flat(0);
    beat(42);
    flat(146);
    beat(158);
    flat(W);
  }
  el('path', { d: 'M ' + pts.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' L '), class: 'live' }, svg);
  if (kind !== 'avrt') {
    el('path', { d: `M 61,${base - 7} L 44,${base - 22}`, class: 'dh-strip-lead' }, svg);
    el('text', { x: 4, y: base - 26, class: 'dh-strip-note' }, svg).textContent = 'delta wave';
  }
  return svg;
}

const LEGS = [
  { n: '1', text: 'Down the AV node, the bundle of His and the bundle branches into the ventricles: the normal wiring' },
  { n: '2', text: 'Through ventricular muscle to the accessory pathway' },
  { n: '3', text: 'Back up the pathway into the atria' },
  { n: '4', text: 'Across atrial muscle to the AV node, and round again' },
];

const REENTRY_LABEL =
  'Re-entry in Wolff-Parkinson-White: the heart from the front, cut open, with an accessory pathway bridging the ' +
  "atrium and ventricle on the patient's left. A loop of arrows: 1, down the AV node, bundle of His and bundle " +
  'branches into the ventricles; 2, through ventricular muscle to the pathway; 3, back up the pathway into the ' +
  'atria; 4, across atrial muscle back to the AV node, and round again. The ventricles are activated through ' +
  'the normal wiring, so the QRS is narrow and there is no delta wave.';

const SINUS_LABEL =
  'For contrast, sinus rhythm with pre-excitation: from the SA node across the atria, then down both routes at ' +
  'once. Down the accessory pathway the impulse arrives early and spreads slowly through muscle, making the ' +
  'delta wave; down the AV node it arrives later but spreads fast through the wiring.';

export function reentryDiagram(root) {
  root.classList.add('ecg-island', 'dh-island', 'dh-reentry');
  const fig = h('figure', { className: 'dh-figure ecg-heart' }, root);

  // Main panel: the loop.
  const main = h('div', { className: 'dh-panel dh-main' }, fig);
  const pic = h('div', { className: 'dh-pic' }, main);
  const hv = bareHeart([26, 22, 248, 298], REENTRY_LABEL);
  pic.appendChild(hv.svg);
  hv.set({ pathway: 'left' });
  {
    const svg = hv.svg;
    const loc = el('g', { transform: LOCAL, class: 'dh-loop' }, svg);
    const legs = LOOP.map((leg) => arrow(loc, leg.d, ''));
    const g = el('g', {}, svg);
    // Labels for the two structures the loop joins.
    // The AV node, named where the loop passes through it; the RA label
    // moves up to make room.
    for (const t of svg.children) {
      if (t.tagName === 'text' && t.textContent === 'RA') t.setAttribute('y', +t.getAttribute('y') - 16);
    }
    const [ax, ay] = S(-15, -10);
    textBlock(g, ax - 3, ay + 7, ['AV node'], 'dh-tag', 'end', 11);
    LOOP.forEach((leg, i) => {
      const [x, y] = S(...pointAt(legs[i], leg.at));
      badge(g, x, y, String(i + 1), false, 8.2);
    });
  }
  key(pic, [
    ['impulse', 'The circulating impulse', ''],
    ['path', 'Accessory pathway', "on the patient's left"],
  ]);
  const side = h('div', { className: 'dh-side' }, main);
  h('p', { className: 'dh-head', textContent: 'The loop' }, side);
  badgeList(side, LEGS, 'dh-legs');
  miniStrip(side, 'avrt', 'A fast, regular tachycardia with narrow QRS complexes and no delta wave.');
  h('p', { className: 'dh-strip-cap', textContent: 'During the tachycardia: fast, regular, narrow QRS, no delta wave' }, side);

  // Contrast: sinus rhythm with pre-excitation.
  const alt = h('div', { className: 'dh-panel dh-contrast' }, fig);
  const pic2 = h('div', { className: 'dh-pic small' }, alt);
  const hv2 = bareHeart([24, 40, 256, 282], SINUS_LABEL);
  pic2.appendChild(hv2.svg);
  hv2.set({ pathway: 'left' });
  // Muscle near the pathway already activated: where the delta wave comes from.
  hv2.light({ waves: [{ src: 'viaL', regions: ['lv'], kind: 'dep', p: 0.2, front: true }] });
  {
    const loc = el('g', { transform: LOCAL, class: 'dh-loop' }, hv2.svg);
    SINUS.forEach((leg, i) => arrow(loc, leg.d, i === 3 ? 'early' : ''));
  }
  const side2 = h('div', { className: 'dh-side' }, alt);
  h('p', { className: 'dh-head', textContent: 'For contrast: sinus rhythm with pre-excitation' }, side2);
  h('p', {
    className: 'dh-note',
    textContent:
      'Each sinus beat goes down both routes at once. Through the pathway it arrives early but spreads slowly ' +
      'through muscle (shaded): the delta wave. Through the AV node it arrives late but spreads fast. The QRS is a ' +
      'fusion of the two.',
  }, side2);
  miniStrip(side2, 'wpw', 'Sinus beats with a short PR interval, a delta wave and a wide QRS.');
  h('p', { className: 'dh-strip-cap', textContent: 'Short PR, delta wave, wide QRS' }, side2);

  h(
    'figcaption',
    {
      className: 'dh-caption',
      textContent:
        'Re-entry in WPW. The impulse goes down the AV node and back up the accessory pathway, round and round. ' +
        'The ventricles are activated through the normal wiring, so the QRS is narrow and there is no delta wave.',
    },
    fig,
  );
  return { figure: fig };
}
