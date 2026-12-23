// Two static, labelled heart diagrams built on the heart picture (heart.js):
//
//   wiringDiagram(root)   chapter 2, "The wiring": the conduction system,
//                         numbered in the order a normal beat uses it.
//   reentryDiagram(root)  chapter 5, "Why WPW matters": the loop down the AV
//                         node and back up a left-sided accessory pathway,
//                         with sinus rhythm with pre-excitation for contrast.
//
// Both are relaxed hearts with no controls. The picture carries only small
// numbered badges, each on or right beside its structure; the names are in a
// list beside the picture, which wraps underneath it when the figure is
// narrow (css/diagrams-heart.css).

import { el, h } from './widgets.js';
import { heartView, HEART_GEO as G } from './heart.js';

const f1 = (v) => +v.toFixed(1);
const S = G.toScreen;
// The heart group's own transform, for drawing in the local (untilted) frame.
const LOCAL = `translate(${G.CX} ${G.CY}) rotate(${G.TILT})`;

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
// The point of a sampled path nearest q.
const nearest = (pts, q) => pts.reduce((best, p) => (dist(p, q) < dist(best, q) ? p : best));
// The point of a wire piece nearest q, in the local frame.
const onWire = (id, piece, q) => nearest(G.sample(G.WIRES[id][piece].d, 0.5), q);

// The first descendant of n for which test is true.
function findDeep(n, test) {
  for (const c of n.children || []) {
    if (test(c)) return c;
    const f = findDeep(c, test);
    if (f) return f;
  }
  return null;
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

// Multi-line text: one tspan per line.
function textBlock(parent, x, y, lines, cls, anchor, lh) {
  const t = el('text', { x: f1(x), y: f1(y), class: cls, 'text-anchor': anchor }, parent);
  lines.forEach((s, i) => {
    const sp = el('tspan', { x: f1(x), dy: i ? lh : 0 }, t);
    sp.textContent = s;
  });
  return t;
}

// A badge at p (screen) with, if it does not sit on its structure, a short
// straight stub from its edge to the point `to`, with a dot there.
function markAt(parent, p, n, minor, r, to = null) {
  if (to && dist(p, to) - r > 2.5) {
    const g = el('g', { class: `dh-leader${minor ? ' minor' : ''}` }, parent);
    const k = r / dist(p, to);
    const from = [p[0] + (to[0] - p[0]) * k, p[1] + (to[1] - p[1]) * k];
    el('path', { d: `M ${f1(from[0])},${f1(from[1])} L ${f1(to[0])},${f1(to[1])}` }, g);
    el('circle', { cx: f1(to[0]), cy: f1(to[1]), r: minor ? 1.6 : 1.9, class: 'dh-tip' }, g);
  }
  return badge(parent, p[0], p[1], n, minor, r);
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

// The numbered list, in the order a normal beat uses the wiring, then the
// minor structures.
const WIRING_LIST = [
  { n: '1', title: 'SA node', text: 'high in the right atrium; fires first' },
  { n: '2', title: 'Atrial muscle', text: 'the wave spreads through it, cell to cell' },
  { n: '3', title: 'AV node', text: 'with the bundle of His, the normal electrical connection between atria and ventricles; holds the signal briefly' },
  { n: '4', title: 'Bundle of His and the left and right bundle branches', text: 'carry it fast down the septum' },
  { n: '5', title: 'Ventricular muscle', text: 'depolarises, then repolarises' },
  { n: 'a', minor: true, title: 'Purkinje fibres', text: 'a fine network at the ends of the bundle branches, spreading the signal through the ventricular wall' },
  {
    n: 'b',
    minor: true,
    title: 'Moderator band',
    text: 'a strap of muscle that carries the right bundle branch across the right ventricle',
  },
  { n: 'c', minor: true, title: 'Fibrous ring', text: 'insulates the atria from the ventricles' },
];

// The crop: the whole heart, with the great vessels cut short above it.
const WIRING_VB = [34, 40, 248, 282];

// Where each number sits on the picture, in the local frame. at: the badge
// centre; to: the point on its structure that a short straight stub runs to
// (none where the badge sits on the structure itself). Step 4 has a badge on
// each bundle branch, either side of the septum, level with each other, below
// the chordae of the valves.
const WIRING_MARKS = () => {
  // Middle of an atrium's free wall, beside a point outside it.
  const wall = (q, cav) => {
    const o = nearest(G.sample(G.OUTLINE, 0.5), q);
    const c = nearest(G.sample(G.CAV[cav], 0.5), q);
    return [(o[0] + c[0]) / 2, (o[1] + c[1]) / 2];
  };
  return [
    { n: '1', at: [-40, -82], to: G.SA_NODE }, // in the right atrium, under the node
    { n: '2', at: [-72, -66], to: wall([-104, -66], 'ra') }, // in the right atrium, beside its free wall
    { n: '3', at: [23, -43], to: onWire('avn', 0, [23, -43]) }, // beside the window in the pulmonary trunk that the node is seen through
    { n: '4', at: [25, 63], to: onWire('lbb', 1, [25, 63]) }, // left bundle branch, in the LV (below its label)
    { n: '4', at: [-18, 34], to: onWire('rbb', 0, [-18, 34]) }, // right bundle branch, in the RV
    { n: '5', at: [6, 126] }, // on the thick muscle at the foot of the septum, near the apex
    { n: 'a', minor: true, at: [68, 52], to: onWire('lbb', 2, [68, 52]) }, // in the LV, beside its free wall
    { n: 'b', minor: true, at: [-30, 64], to: onWire('rbb', 1, [-30, 64]) }, // above the moderator band
    { n: 'c', minor: true, at: [-89, -9], to: [-91, 5] }, // in the right atrium, above the tricuspid ring where it meets the wall
  ];
};

const WIRING_LABEL =
  "The heart's conduction system, seen from the front with the heart cut open. " +
  '1, the SA node, high in the right atrium. 2, atrial muscle. 3, the AV node, which with the bundle of His is the normal electrical connection ' +
  'between atria and ventricles, and holds the signal briefly. 4, the bundle of His and the left and right ' +
  'bundle branches running down the septum. 5, ventricular muscle. Also shown: the Purkinje fibres, a fine ' +
  'network at the ends of the bundle branches; the moderator band, a strap of muscle carrying the right bundle branch across ' +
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

  // The picture, with numbered badges; the list beside it (or underneath).
  const body = h('div', { className: 'dh-panel dh-wiring-body' }, fig);
  const pic = h('div', { className: 'dh-pic' }, body);
  const hv = bareHeart(WIRING_VB, WIRING_LABEL);
  pic.appendChild(hv.svg);
  emphasiseWiring(hv.svg);
  const g = el('g', { class: 'dh-labels' }, hv.svg);
  for (const m of WIRING_MARKS()) {
    markAt(g, S(...m.at), m.n, m.minor, m.minor ? 6.4 : 7.6, m.to ? S(...m.to) : null);
  }
  const side = h('div', { className: 'dh-side' }, body);
  badgeList(side, WIRING_LIST.filter((i) => !i.minor));
  badgeList(side, WIRING_LIST.filter((i) => i.minor), 'dh-minor-list');

  key(fig, [
    ['muscle', 'Ordinary muscle', 'conducts slowly, has bulk, makes the vector'],
    ['wire', 'Conducting tissue', 'conducts fast, almost no bulk, no visible vector of its own'],
  ]);
  h(
    'figcaption',
    {
      className: 'dh-caption',
      textContent:
        'The conduction system, numbered in the order a normal beat uses it. The heart is seen from the front, so the ' +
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

// Of the two runs between a and b, the one over the roof (the higher one).
const overRoof = (pts, a, b) => {
  const fwd = run(pts, a, b);
  const back = run(pts, a, b, true);
  const top = (r) => Math.min(...r.map((p) => p[1]));
  return top(fwd) < top(back) ? fwd : back;
};
// Left atrial wall from its free wall near the top of the pathway, over the
// roof to the top of the atrial septum, then down the septum (halfway between
// the two atrial cavities) to just above the AV node.
const LA_WALL = (() => {
  const inner = overRoof(CAV_PTS.la, [95, -22], [12, -46]);
  return wallMid(inner, [...OUT_PTS, ...CAV_PTS.ra]);
})();
// Right atrial roof from the SA node to the top of the septum, then down the septum.
const RA_WALL = (() => {
  const inner = overRoof(CAV_PTS.ra, G.SA_NODE, [0, -48]);
  return wallMid(inner, [...OUT_PTS, ...CAV_PTS.la]);
})();
// Left ventricular free wall, outside the Purkinje fibres: from where they
// fan out near the apex up to the pathway's ventricular end.
const LV_WALL = (() => {
  const purk = G.sample(G.WIRES.lbb[2].d, 1);
  const i = nearestIdx(purk, [36, 120]);
  const j = nearestIdx(purk, [90, 30]);
  return wallMid(purk.slice(i, j + 1), OUT_PTS);
})();
const toAVNode = [[4, -43]]; // the last bit: onto the top of the node

// The circuit. Each leg is a path; its badge sits beside it, a fraction of
// the way along and off units to one side (see besideAt), clear of the arrow,
// the outline and the wires.
const LOOP = [
  // Down the AV node, bundle of His and left bundle branch, beside the wires
  // (between the septum and the chordae of the mitral valve). Badge in the
  // middle of the left ventricular cavity.
  { d: 'M 12,-36 C 14,-20 15,-4 18,10 C 22,30 25,50 26,70 C 27,84 27,94 27,104', at: 0.55, off: -27 },
  // Out through the left ventricular free wall to the pathway. Badge outside the heart.
  { d: polyD(smooth(LV_WALL)), at: 0.5, off: 22, wall: true },
  // Back up the accessory pathway (beside it, outside the heart). Badge further out.
  { d: 'M 107,32 C 121,20 121,-10 106,-23', at: 0.2, off: 12 },
  // Across the back wall of the left atrium and behind the aortic root (it
  // is drawn under the great arteries, which lie in front) to the atrial
  // septum, then down the septum onto the AV node. Badge inside the bend
  // of the arrow, where it turns down the septum (pos: a fixed spot).
  { d: 'M 94,-28 C 86,-50 70,-60 52,-62 C 34,-64 16,-62 8,-56 C 5,-52 5,-48 5,-44', pos: [20, -48], wall: true, behind: true },
];

// Sinus rhythm with pre-excitation: from the SA node through the atrial walls,
// then down both routes at once.
const SEPT_TOP = (() => {
  // Where the left atrial run leaves the septum for the roof.
  const k = LA_WALL.findIndex((p) => p[0] < 14 && p[1] < -40);
  return k < 0 ? LA_WALL.length - 1 : k;
})();
const SINUS = [
  // SA node over the right atrial roof and down the septum to the AV node.
  { d: polyD(smooth([...RA_WALL.filter((p) => p[1] < -47), ...toAVNode])), wall: true },
  // Branching off at the top of the septum: over the left atrial roof and
  // down its free wall to the top of the pathway.
  { d: polyD(smooth(LA_WALL.slice(0, SEPT_TOP + 1).reverse().filter((p) => p[1] < -20))), wall: true },
  { d: 'M 12,-36 C 14,-20 15,-4 18,10 C 22,30 25,50 26,72' }, // down the AV node and bundles (late)
  { d: 'M 107,-22 C 120,-10 120,18 107,30' }, // down the pathway (early)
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

// The point off units to one side of a sampled path, a fraction of the way
// along it. Positive off is the direction of travel turned a quarter turn
// clockwise on the page (for a path running down the page: to the viewer's left).
const besideAt = (pts, frac, off) => {
  let L = 0;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push((L += dist(pts[i], pts[i - 1])));
  const i = Math.max(1, cum.findIndex((c) => c >= frac * L));
  const a = pts[Math.max(0, i - 4)];
  const b = pts[Math.min(pts.length - 1, i + 4)];
  const len = dist(a, b) || 1;
  const [tx, ty] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  return [pts[i][0] - ty * off, pts[i][1] + tx * off];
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
  { n: '1', text: 'Down the AV node, the bundle of His and the bundle branches into the ventricles: the normal conduction system' },
  { n: '2', text: 'Through ventricular muscle to the accessory pathway' },
  { n: '3', text: 'Back up the pathway into the atria' },
  { n: '4', text: 'Across atrial muscle to the AV node, and round again' },
];

const REENTRY_LABEL =
  'Re-entry in Wolff-Parkinson-White: the heart from the front, cut open, with an accessory pathway bridging the ' +
  "atrium and ventricle on the patient's left. A loop of arrows: 1, down the AV node, bundle of His and bundle " +
  'branches into the ventricles; 2, through ventricular muscle to the pathway; 3, back up the pathway into the ' +
  'atria; 4, across atrial muscle back to the AV node, and round again. The ventricles are activated through ' +
  'the normal conduction system, so the QRS is narrow and there is no delta wave.';

const SINUS_LABEL =
  'For contrast, sinus rhythm with pre-excitation: from the SA node across the atria, then down both routes at ' +
  'once. Down the accessory pathway the impulse arrives early and spreads slowly through muscle, making the ' +
  'delta wave; down the AV node it arrives later but spreads fast through the conduction system.';

export function reentryDiagram(root) {
  root.classList.add('ecg-island', 'dh-island', 'dh-reentry');
  const fig = h('figure', { className: 'dh-figure ecg-heart' }, root);

  // Main panel: the loop.
  const main = h('div', { className: 'dh-panel dh-main' }, fig);
  const pic = h('div', { className: 'dh-pic' }, main);
  const hv = bareHeart([32, 40, 264, 282], REENTRY_LABEL);
  pic.appendChild(hv.svg);
  hv.set({ pathway: 'left' });
  {
    const svg = hv.svg;
    const loc = el('g', { transform: LOCAL, class: 'dh-loop' }, svg);
    // Legs that pass behind the great arteries go in a group under them (in
    // the heart's own tilted group, just before the vessels in front).
    const front = findDeep(svg, (n) => (n.getAttribute?.('class') || '').split(' ').includes('front'));
    const under = front ? el('g', { class: 'dh-loop' }, front.parentNode) : el('g', { transform: LOCAL, class: 'dh-loop' }, svg);
    if (front) front.parentNode.insertBefore?.(under, front);
    const legs = LOOP.map((leg) => arrow(leg.behind ? under : loc, leg.d, leg.wall ? 'wall' : '', leg.wall ? WALL_HEAD : undefined));
    const g = el('g', {}, svg);
    // Labels for the two structures the loop joins.
    // The AV node, named beside it (left of the window in the pulmonary trunk).
    const [ax, ay] = S(-16, -48);
    textBlock(g, ax, ay, ['AV', 'node'], 'dh-tag', 'middle', 11);
    LOOP.forEach((leg, i) => {
      const [x, y] = S(...(leg.pos || besideAt(legs[i], leg.at, leg.off)));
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
  const hv2 = bareHeart([30, 60, 262, 262], SINUS_LABEL);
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
        'The ventricles are activated through the normal conduction system, so the QRS is narrow and there is no delta wave.',
    },
    fig,
  );
  return { figure: fig };
}
