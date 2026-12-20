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

// Move one of the heart's own chamber labels (RA, LA, RV, LV) to make room.
// They are placed once when the heart is drawn and stay put while it is relaxed.
function nudgeLabel(svg, name, dx, dy) {
  for (const t of svg.children) {
    if (t.tagName !== 'text' || t.textContent !== name) continue;
    t.setAttribute('x', +t.getAttribute('x') + dx);
    t.setAttribute('y', +t.getAttribute('y') + dy);
  }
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
// A tip is a point, or { to, via } to bend round anything it must not cross.
// stem: points the shared part runs through before it forks (several tips).
const tipTo = (t) => (Array.isArray(t) ? t : t.to);
const tipVia = (t) => (Array.isArray(t) ? [] : t.via || []);
const polyline = (pts) => 'M ' + pts.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' L ');
function leader(parent, from, tips, minor, stem = null) {
  const g = el('g', { class: `dh-leader${minor ? ' minor' : ''}` }, parent);
  let start = from;
  if (stem) {
    el('path', { d: polyline([from, ...stem]) }, g);
    start = stem[stem.length - 1];
  } else if (tips.length > 1) {
    // Stem toward the targets' centre, ending a little before the nearest.
    const ends = tips.map(tipTo);
    const cx = ends.reduce((s, p) => s + p[0], 0) / ends.length;
    const cy = ends.reduce((s, p) => s + p[1], 0) / ends.length;
    const near = Math.min(...ends.map((p) => Math.abs(p[0] - from[0])));
    const k = Math.max(0.2, Math.min(0.75, (near - 16) / Math.max(1, Math.abs(cx - from[0]))));
    const fork = [from[0] + (cx - from[0]) * k, from[1] + (cy - from[1]) * k];
    el('path', { d: polyline([from, fork]) }, g);
    start = fork;
  }
  for (const t of tips) {
    const p = tipTo(t);
    el('path', { d: polyline([start, ...tipVia(t), p]) }, g);
    el('circle', { cx: f1(p[0]), cy: f1(p[1]), r: minor ? 1.6 : 1.9, class: 'dh-tip' }, g);
  }
  return g;
}
// Where a label would like to sit: level with the first bend of its leader,
// or with its target(s).
function wantY(it) {
  if (it.stem) return it.stem[0][1];
  const t = it.tips[0];
  if (tipVia(t).length) return tipVia(t)[0][1];
  return it.tips.reduce((s, q) => s + tipTo(q)[1], 0) / it.tips.length;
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

// Leaders must not cross conducting tissue they do not point at, so some
// bend: into the right ventricle through the tricuspid opening (entering
// above the right ventricular Purkinje fibres), and into the left ventricle
// through the left atrium and the mitral opening.
const WIRING = () => [
  { n: '1', title: 'SA node', text: 'high in the right atrium; fires first', side: 'L', tips: [S(...G.SA_NODE)] },
  { n: '2', title: 'Atrial muscle', text: 'the wave spreads through it, cell to cell', side: 'R', tips: [S(40, -64)] }, // the atrial roof
  {
    n: '3',
    title: 'AV node',
    text: 'the only electrical connection between atria and ventricles; holds the signal briefly',
    side: 'L',
    tips: [S(-10, -8.5)],
  },
  {
    // Step 4 has two labels in the wide figure (one each side) and one list entry.
    n: '4',
    title: 'Bundle of His and the left bundle branch',
    listTitle: 'Bundle of His and the left and right bundle branches',
    text: 'carry it fast down the septum',
    side: 'R',
    stem: [S(110, -13), S(44, -13)],
    tips: [S(...onWire('his', 0, 0.55)), { to: S(...onWire('lbb', 1, 0.22)), via: [S(40, 30)] }],
  },
  {
    n: '4',
    title: 'Right bundle branch',
    text: 'down the right side of the septum',
    side: 'L',
    unlisted: true,
    tips: [{ to: S(...onWire('rbb', 0, 0.62)), via: [S(-114, -7), S(-60, -2)] }],
  },
  { n: '5', title: 'Ventricular muscle', text: 'depolarises, then repolarises', side: 'R', tips: [S(90, 92)] },
  {
    n: 'a',
    minor: true,
    title: 'Purkinje fibres',
    text: 'the fine endings of the bundle branches',
    side: 'R',
    tips: [S(...onWire('lbb', 2, 0.55))],
  },
  {
    n: 'b',
    minor: true,
    title: 'Moderator band',
    text: 'a strap of muscle that carries the right bundle branch across the right ventricle',
    side: 'L',
    tips: [{ to: S(...onWire('rbb', 1, 0.45)), via: [S(-114, 5), S(-62, 3)] }],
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
    nudgeLabel(hv.svg, 'RV', -11, 0); // clear of the moderator band's leader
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
      it.want = wantY(it);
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
        leader(g, from, it.tips, it.minor, it.stem);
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
    nudgeLabel(hv.svg, 'RV', -11, 0);
    const g = el('g', { class: 'dh-labels' }, hv.svg);
    const cols = { L: [], R: [] };
    const items = WIRING();
    for (const it of items) {
      it.ht = 19;
      it.anchor = 9.5;
      it.want = wantY(it);
      cols[it.side].push(it);
    }
    for (const side of ['L', 'R']) {
      stack(cols[side], VB[1] + 4, VB[1] + VB[3] - 4, 4);
      for (const it of cols[side]) {
        const left = side === 'L';
        const bx = left ? 24 : 276;
        const ay = it.top + it.anchor;
        const r = it.minor ? 7.6 : 8.6;
        leader(g, [left ? bx + r : bx - r, ay], it.tips, it.minor, it.stem);
        badge(g, bx, ay, it.n, it.minor, r);
      }
    }
    const listed = items.filter((i) => !i.minor && !i.unlisted).map((i) => ({ ...i, title: i.listTitle || i.title }));
    badgeList(fig, listed.sort((a, b) => a.n.localeCompare(b.n)), 'dh-narrow-only');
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

// Arrows that run through muscle follow the middle of the wall: halfway
// between a cavity edge (or a wire lying along the wall) and the nearest point
// of the outline or of another cavity. All in the local frame.
const OUT_PTS = G.sample(G.OUTLINE, 1);
const CAV_PTS = Object.fromEntries(Object.entries(G.CAV).map(([k, d]) => [k, G.sample(d, 1)]));
const nearestIdx = (pts, q) => {
  let best = 0;
  for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i][0] - q[0], pts[i][1] - q[1]) < Math.hypot(pts[best][0] - q[0], pts[best][1] - q[1])) best = i;
  return best;
};
// The run of a closed boundary from the point nearest a to the point nearest b,
// forward (sampling order) or backward.
function run(pts, a, b, backward = false) {
  const n = pts.length;
  const i = nearestIdx(pts, a);
  const j = nearestIdx(pts, b);
  const out = [];
  for (let k = i; ; k = (k + (backward ? n - 1 : 1)) % n) {
    out.push(pts[k]);
    if (k === j || out.length > n) break;
  }
  return out;
}
function wallMid(inner, others) {
  return inner.map((p) => {
    const q = others[nearestIdx(others, p)];
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  });
}
// Moving average (ends kept), then thinned for a compact path.
function smooth(pts, k = 4) {
  const out = pts.map((p, i) => {
    if (i < 1 || i > pts.length - 2) return p;
    const lo = Math.max(0, i - k);
    const hi = Math.min(pts.length - 1, i + k);
    let x = 0;
    let y = 0;
    for (let j = lo; j <= hi; j++) {
      x += pts[j][0];
      y += pts[j][1];
    }
    return [x / (hi - lo + 1), y / (hi - lo + 1)];
  });
  return out.filter((_, i) => i % 2 === 0 || i === out.length - 1);
}
const polyD = (pts) => 'M ' + pts.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' L ');

// Left atrial wall from its free wall near the top of the pathway, over the
// roof to the top of the atrial septum, then down the septum (halfway between
// the two atrial cavities) to just above the AV node.
const LA_WALL = (() => {
  const inner = run(CAV_PTS.la, [83, -24], [8, -16], true);
  return wallMid(inner, [...OUT_PTS, ...CAV_PTS.ra]);
})();
// Right atrial roof from the SA node to the top of the septum, then down the septum.
const RA_WALL = (() => {
  const inner = run(CAV_PTS.ra, [-60, -62], [-8, -16]);
  return wallMid(inner, [...OUT_PTS, ...CAV_PTS.la]);
})();
// Left ventricular free wall, outside the Purkinje fibres: from where they
// fan out near the apex up to the pathway's ventricular end.
const LV_WALL = (() => {
  const purk = G.sample(G.WIRES.lbb[2].d, 1);
  const i = nearestIdx(purk, [48, 158]);
  const j = nearestIdx(purk, [80, 34]);
  return wallMid(purk.slice(i, j + 1), OUT_PTS);
})();
const toAVNode = [[-1, -13], [-4, -11]]; // the last few units: onto the node

// The circuit. Each leg is a path; its badge sits at a fraction along it.
const LOOP = [
  // Down the AV node, bundle of His and left bundle branch, beside the wires.
  { d: 'M 5,-3 C 10,8 16,22 19,48 C 22,80 22,108 36,134', at: 0.42 },
  // Out through the left ventricular free wall to the pathway.
  { d: polyD(smooth(LV_WALL)), at: 0.5, wall: true },
  // Back up the accessory pathway (beside it, outside the heart).
  { d: 'M 101,34 C 113,18 112,-6 101,-21', at: 0.5 },
  // Through the left atrial wall and down the atrial septum to the AV node.
  { d: polyD(smooth([...LA_WALL.filter((p) => p[1] < -14), ...toAVNode])), at: 0.33, wall: true },
];

// Sinus rhythm with pre-excitation: from the SA node through the atrial walls,
// then down both routes at once.
const SEPT_TOP = (() => {
  // Where the left atrial run leaves the septum for the roof.
  const k = LA_WALL.findIndex((p) => p[0] < 2 && p[1] < -40);
  return k < 0 ? LA_WALL.length - 1 : k;
})();
const SINUS = [
  // SA node over the right atrial roof and down the septum to the AV node.
  { d: polyD(smooth([...RA_WALL.filter((p) => p[1] < -14), ...toAVNode])), wall: true },
  // Branching off at the top of the septum: over the left atrial roof and
  // down its free wall to the top of the pathway.
  { d: polyD(smooth(LA_WALL.slice(0, SEPT_TOP + 1).reverse().filter((p) => p[1] < -20))), wall: true },
  { d: 'M 5,-3 C 10,8 16,22 19,48 C 21,64 22,78 22,90' }, // down the AV node and bundles (late)
  { d: 'M 104,-20 C 113,-6 113,16 102,32' }, // down the pathway (early)
];

const WALL_HEAD = { head: 6.2, half: 3.6 };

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
    const legs = LOOP.map((leg) => arrow(loc, leg.d, leg.wall ? 'wall' : '', leg.wall ? WALL_HEAD : undefined));
    const g = el('g', {}, svg);
    // Labels for the two structures the loop joins.
    // The AV node, named where the loop passes through it; the RA label
    // moves up to make room.
    nudgeLabel(svg, 'RA', 0, -16);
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
    SINUS.forEach((leg, i) => arrow(loc, leg.d, leg.wall ? 'wall' : '', leg.wall ? WALL_HEAD : undefined));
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
