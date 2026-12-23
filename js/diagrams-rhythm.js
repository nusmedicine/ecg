// Static rhythm and conduction diagrams:
//   originsDiagram          chapter 4, where a beat starts and what it gives in lead II
//   pacemakerRatesDiagram   chapter 4, the backup pacemakers and their rates
//   avBlockCompareDiagram   chapter 4, the four kinds of AV block on one time axis
//   bundleStDiagram         chapter 5, the ST segment and T wave in bundle branch block
//   preexcitedAfDiagram     chapter 5, atrial fibrillation with and without an accessory pathway
//
// Each figure is one SVG whose viewBox is as wide as its container (260 to
// 760 px), so one viewBox unit is one CSS pixel and text keeps its size on a
// phone; it is redrawn when the container changes width. Every trace, PR
// interval and R-R interval is read from engine.js when the figure is drawn,
// so the figures follow any change to the engine's rhythms or timings. The
// small hearts are the book's heart picture (heart.js), with the starting
// point marked through its own API and arrows drawn over it.

import { NORMAL_BEAT, P_WAVES, RHYTHMS, buildBeat, buildRhythm, leadDir, sampleBeat, traceFor } from './engine.js';
import { el, h } from './widgets.js';
import { heartView, HEART_GEO as G } from './heart.js';

const MIN_W = 260;
const MAX_W = 760;
const DEFAULT_W = 700;
const FS = 12; // label size, px
const LH = 1.22; // line height, em
const f1 = (v) => (Math.round(v * 10) / 10).toString();
const ms = (s) => Math.round(s * 1000);

// Rough width of a line of text: generous, so real fonts fit inside.
const textW = (s, size = FS, bold = false) => s.length * size * (bold ? 0.6 : 0.56);

// A block of text, one tspan per line, each with its own x and y.
function text(parent, x, y, s, { size = FS, cls = '', anchor = 'start', bold = false, lh = LH, attrs = {} } = {}) {
  const lines = Array.isArray(s) ? s : [s];
  const t = el(
    'text',
    { x: f1(x), y: f1(y), 'text-anchor': anchor, class: `dgr-t ${cls}${bold ? ' dgr-b' : ''}`.trim(), style: `font-size:${size}px`, ...attrs },
    parent,
  );
  lines.forEach((line, i) => {
    el('tspan', { x: f1(x), y: f1(y + i * size * lh) }, t).textContent = line;
  });
  return t;
}
// The box of a text block whose first baseline is at y.
function tbox(x, y, lines, size = FS, anchor = 'start', bold = false) {
  const w = Math.max(...lines.map((l) => textW(l, size, bold)));
  const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  return { x0, x1: x0 + w, y0: y - 0.8 * size, y1: y + (lines.length - 1) * size * LH + 0.25 * size };
}
const blockH = (n, size = FS) => (n - 1) * size * LH + 1.05 * size;

// Split text into lines no wider than maxW.
function wrap(s, maxW, size = FS, bold = false) {
  const out = [];
  let line = '';
  for (const word of s.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && textW(next, size, bold) > maxW) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

const pathD = (pts) => 'M' + pts.map(([x, y]) => `${f1(x)},${f1(y)}`).join('L');
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---------------------------------------------------------------------------
// Geometry for placing labels: boxes { x0, y0, x1, y1 }.
// ---------------------------------------------------------------------------
function segHits(x1, y1, x2, y2, r) {
  let a = 0;
  let b = 1;
  const p = [x1 - x2, x2 - x1, y1 - y2, y2 - y1];
  const q = [x1 - r.x0, r.x1 - x1, y1 - r.y0, r.y1 - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const u = q[i] / p[i];
      if (p[i] < 0) {
        if (u > b) return false;
        if (u > a) a = u;
      } else {
        if (u < a) return false;
        if (u < b) b = u;
      }
    }
  }
  return true;
}
const polyHits = (pts, r) => pts.some((p, i) => i > 0 && segHits(pts[i - 1][0], pts[i - 1][1], p[0], p[1], r));
const grow = (b, d) => ({ x0: b.x0 - d, y0: b.y0 - d, x1: b.x1 + d, y1: b.y1 + d });
const meet = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

// Things already drawn, for labels to keep clear of.
function placer(bounds) {
  const boxes = [];
  const polys = [];
  return {
    bounds,
    box(b) {
      boxes.push(b);
    },
    poly(p) {
      polys.push(p);
    },
    free(b, pad = 2) {
      const B = this.bounds;
      if (B && (b.x0 < B.x0 || b.x1 > B.x1 || b.y0 < B.y0 || b.y1 > B.y1)) return false;
      const g = grow(b, pad);
      return !boxes.some((o) => meet(g, o)) && !polys.some((p) => polyHits(p, g));
    },
    // Is the straight line a-b clear (sampled as small boxes)?
    lineFree(a, b) {
      const n = Math.max(2, Math.ceil(dist(a, b) / 2));
      for (let k = 0; k <= n; k++) {
        const u = k / n;
        const q = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
        if (!this.free({ x0: q[0] - 0.4, x1: q[0] + 0.4, y0: q[1] - 0.4, y1: q[1] + 0.4 }, 0.6)) return false;
      }
      return true;
    },
  };
}

// A label near a point: the first candidate whose box (and leader, if it has
// one) is clear. cands: [{ dx, dy, anchor }]; the box's first baseline is at
// (to + d). Returns the placed spec, or null.
function placeLabel(P, to, lines, cands, { size = FS, bold = false, leader = true } = {}) {
  for (const c of cands) {
    const x = to[0] + c.dx;
    const y = to[1] + c.dy;
    const box = tbox(x, y, lines, size, c.anchor || 'start', bold);
    if (!P.free(box, 2)) continue;
    let from = null;
    if (leader) {
      // The leader runs from the nearest point of the box edge to `to`.
      from = [Math.max(box.x0, Math.min(box.x1, to[0])), Math.max(box.y0, Math.min(box.y1, to[1]))];
      if (dist(from, to) > 4) {
        const k = 3 / dist(from, to);
        const end = [to[0] + (from[0] - to[0]) * k, to[1] + (from[1] - to[1]) * k];
        if (!P.lineFree([from[0] + (to[0] - from[0]) * 0.08, from[1] + (to[1] - from[1]) * 0.08], end)) continue;
      } else from = null;
    }
    P.box(box);
    return { x, y, box, anchor: c.anchor || 'start', from };
  }
  return null;
}
// Candidate offsets on rings round a point.
function around(dirs, dists, size = FS) {
  const D = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0], NE: [0.71, -0.71], NW: [-0.71, -0.71], SE: [0.71, 0.71], SW: [-0.71, 0.71] };
  const out = [];
  for (const d of dists) {
    for (const k of dirs.split(' ')) {
      const [ux, uy] = D[k];
      const anchor = ux > 0.3 ? 'start' : ux < -0.3 ? 'end' : 'middle';
      // Baseline offset so that the box, not the baseline, sits at the distance.
      const dy = uy * d + (uy > 0.3 ? 0.8 * size : uy < -0.3 ? -0.25 * size : 0.3 * size);
      out.push({ dx: ux * d, dy, anchor });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// The figure: an island with one SVG, an optional key and a caption, redrawn
// when its container changes width. draw(svg, W) returns { height, info }.
// ---------------------------------------------------------------------------
function figure(root, cls, { label, caption, draw, after }) {
  root.classList.add('ecg-island', 'dgr', cls);
  const host = h('div', { className: 'dgr-host' }, root);
  if (after) after(root);
  h('p', { className: 'dgr-caption', textContent: caption }, root);
  const api = { svg: null, width: 0, info: null };
  api.render = (avail) => {
    const w = Math.round(Math.min(MAX_W, Math.max(MIN_W, avail || DEFAULT_W)));
    if (w === api.width) return api;
    const svg = el('svg', { class: 'ecg-svg dgr-svg', role: 'img', 'aria-label': label });
    const { height, info } = draw(svg, w);
    svg.setAttribute('viewBox', `0 0 ${w} ${Math.ceil(height)}`);
    host.replaceChildren(svg);
    Object.assign(api, { svg, width: w, info });
    return api;
  };
  api.render(host.clientWidth);
  if (typeof ResizeObserver === 'function') {
    let pending = false;
    new ResizeObserver(() => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        api.render(host.clientWidth);
      });
    }).observe(host);
  }
  return api;
}

// A key under a figure: [{ sw: swatch class, text }].
function key(root, items) {
  const box = h('div', { className: 'dgr-key' }, root);
  for (const it of items) {
    const item = h('span', { className: 'dgr-key-item' }, box);
    h('i', { className: `dgr-sw ${it.sw}` }, item);
    h('span', { textContent: it.text }, item);
  }
  return box;
}

// A leader: a line ending in a dot on the thing it names.
function leader(parent, from, to, cls = '') {
  const g = el('g', { class: `dgr-leader ${cls}`.trim() }, parent);
  el('line', { x1: f1(from[0]), y1: f1(from[1]), x2: f1(to[0]), y2: f1(to[1]) }, g);
  el('circle', { cx: f1(to[0]), cy: f1(to[1]), r: 1.9, class: 'dgr-tip' }, g);
  return g;
}

// A straight arrow from a to b, its head (len, half-width hw) at b.
function arrow(parent, a, b, { cls = '', len = 7, hw = 4, attrs = {} } = {}) {
  const g = el('g', { class: `dgr-arrow ${cls}`.trim(), ...attrs }, parent);
  const L = dist(a, b) || 1;
  const ux = (b[0] - a[0]) / L;
  const uy = (b[1] - a[1]) / L;
  const base = [b[0] - ux * len, b[1] - uy * len];
  el('line', { x1: f1(a[0]), y1: f1(a[1]), x2: f1(base[0] + ux * 1), y2: f1(base[1] + uy * 1) }, g);
  const pts = [b, [base[0] - uy * hw, base[1] + ux * hw], [base[0] + uy * hw, base[1] - ux * hw]];
  el('polygon', { points: pts.map((p) => `${f1(p[0])},${f1(p[1])}`).join(' ') }, g);
  return g;
}

// ---------------------------------------------------------------------------
// ECG paper and traces
// ---------------------------------------------------------------------------

// Paper: small squares q px (40 ms by 0.1 mV), large squares every five.
// Grid lines are counted from (gx, gy), the point at 0 ms and 0 mV.
function paper(parent, { x0, y0, w, h: ht, q, gx = x0, gy = null, base = true }) {
  const g = el('g', { class: 'dgr-paper' }, parent);
  el('rect', { x: f1(x0), y: f1(y0), width: f1(w), height: f1(ht), class: 'dgr-sheet' }, g);
  const oy = gy ?? y0 + ht / 2;
  const lines = [];
  for (let k = Math.ceil((x0 - gx) / q - 1e-6); gx + k * q <= x0 + w + 1e-6; k++) {
    const x = gx + k * q;
    lines.push([k % 5 ? 'minor' : 'major', x, y0, x, y0 + ht]);
  }
  for (let k = Math.ceil((y0 - oy) / q - 1e-6); oy + k * q <= y0 + ht + 1e-6; k++) {
    const y = oy + k * q;
    lines.push([k === 0 && base ? 'base' : k % 5 ? 'minor' : 'major', x0, y, x0 + w, y]);
  }
  const order = { minor: 0, major: 1, base: 2 };
  lines.sort((a, b) => order[a[0]] - order[b[0]]);
  // Fine squares only where they are at least 3 px apart.
  for (const [cls, x1, y1, x2, y2] of lines) {
    if (cls === 'minor' && q < 3) continue;
    el('line', { x1: f1(x1), y1: f1(y1), x2: f1(x2), y2: f1(y2), class: cls }, g);
  }
  return g;
}

// One lead of a beat or a strip: { t, v, dt }.
function beatLead(beat, name, dt = 0.001) {
  const s = sampleBeat(beat, dt);
  return { t: s.t, v: traceFor(s, leadDir(name)), dt, marks: beat.marks };
}
const leadOf = (samples, name) => ({ t: samples.t, v: traceFor(samples, leadDir(name)), dt: samples.t[1] - samples.t[0] });
function tracePts(tr, X, Y, t0, t1) {
  const out = [];
  const i0 = Math.max(0, Math.ceil(t0 / tr.dt - 1e-9));
  const i1 = Math.min(tr.v.length - 1, Math.floor(t1 / tr.dt + 1e-9));
  for (let i = i0; i <= i1; i++) out.push([X(i * tr.dt), Y(tr.v[i])]);
  return out;
}
const valueAt = (tr, t) => tr.v[Math.min(tr.v.length - 1, Math.max(0, Math.round(t / tr.dt)))];
function extreme(tr, t0, t1, sign) {
  let best = null;
  for (let i = Math.max(0, Math.ceil(t0 / tr.dt - 1e-9)); i < tr.v.length && i * tr.dt <= t1 + 1e-9; i++) {
    if (best === null || sign * tr.v[i] > sign * tr.v[best]) best = i;
  }
  return { t: best * tr.dt, v: tr.v[best] };
}
function range(tr, t0, t1) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = Math.max(0, Math.ceil(t0 / tr.dt)); i < tr.v.length && i * tr.dt <= t1; i++) {
    lo = Math.min(lo, tr.v[i]);
    hi = Math.max(hi, tr.v[i]);
  }
  return { lo, hi };
}
// The stretch of a P wave (from the start of atrial activation), from the
// engine's own P-wave shapes: where its bumps are above about 4% of their peak.
function pSpan(type) {
  const comps = P_WAVES[type];
  return [Math.min(...comps.map((c) => c.t - 2.5 * c.sigma)), Math.max(...comps.map((c) => c.t + 2.5 * c.sigma))];
}
// Time of the peak of a P wave's largest bump, from its start.
const pPeakAt = (type) => P_WAVES[type].reduce((m, c) => (Math.hypot(...c.v) > Math.hypot(...m.v) ? c : m)).t;
// The peak of a P wave (largest deflection in the lead), from its start.
const pPeak = (tr, tA, type) => {
  const [a, b] = pSpan(type);
  const up = extreme(tr, tA + a, tA + b, 1);
  const dn = extreme(tr, tA + a, tA + b, -1);
  return Math.abs(up.v) >= Math.abs(dn.v) ? up : dn;
};

// ---------------------------------------------------------------------------
// The small heart: the book's heart picture, relaxed, in a box of the
// figure. It keeps its own coordinates (an inner svg with a viewBox); the
// starting point is set through heartView's own API (set({ site })), and the
// arrows are drawn in the heart's local frame. Its short labels are left out
// (too small at this size).
// ---------------------------------------------------------------------------
const HEART_BOX = (() => {
  const xs = G.OUTLINE_SCREEN.map((p) => p[0]);
  const ys = G.OUTLINE_SCREEN.map((p) => p[1]);
  const m = 5;
  const x0 = Math.min(...xs) - m;
  const y0 = Math.min(...ys) - m;
  return { x0, y0, w: Math.max(...xs) + m - x0, h: Math.max(...ys) + m - y0 };
})();
const LOCAL = `translate(${G.CX} ${G.CY}) rotate(${G.TILT})`;
function findAll(node, pred, out = []) {
  for (const c of node.children) {
    if (pred(c)) out.push(c);
    findAll(c, pred, out);
  }
  return out;
}
function removeAll(node, pred) {
  for (const c of [...node.children]) {
    if (pred(c)) c.remove();
    else removeAll(c, pred);
  }
}
function smallHeart(parent, x, y, w, { site = null, cls = '' } = {}) {
  const hv = heartView(h('div'), {});
  if (site) hv.set({ site });
  const svg = hv.svg;
  const s = w / HEART_BOX.w; // px per heart unit
  const ht = HEART_BOX.h * s;
  svg.setAttribute('viewBox', [HEART_BOX.x0, HEART_BOX.y0, HEART_BOX.w, HEART_BOX.h].map(f1).join(' '));
  for (const [k, v] of Object.entries({ x: f1(x), y: f1(y), width: f1(w), height: f1(ht) })) svg.setAttribute(k, v);
  // ecg-heart carries the picture's colours (styles.css).
  svg.setAttribute('class', `ecg-heart dgr-heart ${cls}`.trim());
  svg.removeAttribute('role');
  svg.setAttribute('aria-hidden', 'true');
  // Without its short labels (too small to read here) or the vessels behind
  // the heart; the aorta, the pulmonary trunk and the superior vena cava stay
  // (as stubs, cut off at the top of the box), so the roof of the atria is
  // covered as in the full picture.
  removeAll(svg, (n) => n.tagName === 'text' || (n.getAttribute?.('class') || '') === 'hv-vessels');
  // The starting point a little larger, so it shows at this size.
  for (const c of findAll(svg, (n) => n.tagName === 'circle')) {
    const k = c.getAttribute('class') || '';
    if (k === 'focus-dot' || k === 'focus-ring') c.setAttribute('r', f1((site === 'af' ? 2.4 : 4) / s));
  }
  parent.appendChild(svg);
  const local = el('g', { transform: LOCAL, class: 'dgr-heart-over' }, svg);
  // Map a local point to figure px.
  const toFig = (p) => {
    const [sx, sy] = G.toScreen(p[0], p[1]);
    return [x + (sx - HEART_BOX.x0) * s, y + (sy - HEART_BOX.y0) * s];
  };
  return {
    svg,
    h: ht,
    s,
    toFig,
    // An arrow in the heart's local frame, with a head of a fixed size in px.
    arrow(a, b, cls2 = '') {
      return arrow(local, a, b, { cls: `dgr-harrow ${cls2}`.trim(), len: 6 / s, hw: 3.6 / s });
    },
    // A short curved arrow (a wavelet), centre c, radius r, from angle a0 to a1 (degrees).
    wavelet(c, r, a0, a1) {
      const P = (a) => [c[0] + r * Math.cos((a * Math.PI) / 180), c[1] + r * Math.sin((a * Math.PI) / 180)];
      const pts = [];
      for (let k = 0; k <= 8; k++) pts.push(P(a0 + ((a1 - a0) * k) / 8));
      const g = el('g', { class: 'dgr-arrow dgr-harrow dgr-wavelet' }, local);
      el('path', { d: pathD(pts.slice(0, -1)) }, g);
      const b = pts[8];
      const a = pts[6];
      const L = dist(a, b);
      const ux = (b[0] - a[0]) / L;
      const uy = (b[1] - a[1]) / L;
      const len = 5 / s;
      const hw = 3 / s;
      const base = [b[0] - ux * len, b[1] - uy * len];
      el('polygon', { points: [b, [base[0] - uy * hw, base[1] + ux * hw], [base[0] + uy * hw, base[1] - ux * hw]].map((p) => `${f1(p[0])},${f1(p[1])}`).join(' ') }, g);
      return g;
    },
    dot(p, r, cls2 = '') {
      return el('circle', { cx: f1(p[0]), cy: f1(p[1]), r: f1(r / s), class: `dgr-hdot ${cls2}`.trim() }, local);
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Where the beat starts (chapter 4)
// ---------------------------------------------------------------------------
// The five origins, each with the rhythm that shows it, the arrows on the
// heart (heart's local frame: x to the patient's left, y down; the atria lie
// above the AV rings, which run from about y = 5 at the sides up to y = -16
// at the septum, and the ventricles below them) and the three findings, worded
// as in the chapter's table.
const SEPTUM_DOWN = [[9, 22], [5, 110]]; // down the septum, through the bundle branches
const ORIGINS = [
  {
    key: 'sinus',
    title: 'Sinus node',
    arrows: [[[-55, -80], [-65, -20]], [[-40, -78], [50, -45]], SEPTUM_DOWN],
    read: ['Upright', 'P before every QRS, constant PR', 'Narrow'],
  },
  {
    key: 'lowAtrial',
    title: 'Elsewhere in the atria',
    arrows: [[[-10, -40], [-50, -85]], [[12, -40], [55, -65]], SEPTUM_DOWN],
    read: ['Different shape, sometimes inverted', 'P before every QRS, PR at least 120 ms', 'Narrow'],
  },
  {
    key: 'af',
    title: 'Atria, fibrillating',
    // Small circling wavelets: centre, radius, from and to (degrees).
    wavelets: [[[-72, -44], 13, 200, 470], [[-44, -64], 10, 30, 300], [[30, -40], 12, 160, 430], [[58, -26], 9, -20, 250]],
    arrows: [SEPTUM_DOWN],
    read: ['None; the baseline wavers', 'No relationship; QRS complexes irregular throughout', 'Narrow'],
  },
  {
    key: 'juncAfter',
    title: 'AV junction',
    arrows: [[[-4, -32], [-40, -75]], [[14, -34], [50, -62]], SEPTUM_DOWN],
    read: ['Inverted, or hidden', 'P just before (PR under 120 ms), inside, or after the QRS', 'Narrow'],
  },
  {
    key: 'vt',
    title: 'Ventricles',
    // Spreading up from the focus near the apex, through muscle.
    arrows: [[[34, 140], [-40, 100]], [[50, 130], [84, 60]]],
    read: ['Absent, unrelated, or inverted after the QRS', 'No fixed PR interval', 'Wide'],
  },
];
const ORIGIN_ROWS = ['P wave', 'P and QRS', 'QRS'];
const VT_NOTE = 'P waves, where visible, are unrelated to the QRS complexes';
// The QRS complex of a beat of this type, from its event time tV (s).
const qrsSpanCache = {};
function qrsSpan(type = 'normal') {
  if (!qrsSpanCache[type]) {
    const m = buildBeat({ p: null, qrs: type }).marks;
    qrsSpanCache[type] = [m.qOn - m.qNode, m.qOff - m.qNode];
  }
  return qrsSpanCache[type];
}
// P waves that show as separate deflections: not inside or touching a QRS
// complex.
function visibleP(R, tA, a, b) {
  return !R.events.some((e) => {
    if (e.tV == null) return false;
    const [qa, qb] = qrsSpan(e.qrs);
    return tA + a < e.tV + qb && tA + b > e.tV + qa;
  });
}
const ORIGIN_COLUMNS = 620; // five columns from this width
const ORIGIN_WIN = 1.5; // s of strip in each column

const ORIGINS_LABEL =
  'Five small hearts side by side, each with a dot where the beat starts and arrows showing the direction in which the atria and the ventricles are activated, ' +
  'and under each a short lead II strip with its P waves shaded. Sinus node: the dot high in the right atrium, the atria activated from the top down, ' +
  'the ventricles down the septum; upright P waves, a P before every QRS with a constant PR interval, narrow QRS complexes. Elsewhere in the atria: ' +
  'the dot low in the right atrium, the atria activated from the bottom up; P waves of a different shape, here inverted, a P before every QRS with a PR ' +
  'interval of at least 120 ms, narrow QRS complexes. Atria, fibrillating: small circling wavelets all over the atria; no P waves, the baseline wavers, ' +
  'the QRS complexes are narrow and irregular. AV junction: the dot between the atria and the ventricles, arrows up into the atria and down the septum; ' +
  'the P wave is inverted and here falls just after each narrow QRS complex. Ventricles: the dot near the apex, arrows spreading up through the ventricular ' +
  'muscle; wide QRS complexes with no fixed relation to the P waves.';

function originStrips() {
  return ORIGINS.map((o) => {
    const R = buildRhythm(o.key, 6, { dt: 0.004 });
    const tr = leadOf(R.samples, 'II');
    // From a little before the first P wave, or 0.2 s before the first QRS
    // (room for the lead's name), whichever is earlier.
    const tAs = R.events.map((e) => e.tA).filter((t) => t != null);
    const tVs = R.events.map((e) => e.tV).filter((t) => t != null);
    const t0 = Math.max(0, +Math.min(Math.min(...tAs) - 0.08, Math.min(...tVs) - 0.2).toFixed(3));
    return { ...o, R, tr, t0, site: RHYTHMS[o.key].site };
  });
}

export function originsDiagram(root) {
  const strips = originStrips();
  return figure(root, 'dgr-origins', {
    label: ORIGINS_LABEL,
    caption:
      'Where each beat starts, the direction in which the atria and the ventricles are then activated, and the beat it gives in lead II. Traces from the simulator.',
    after: (r) =>
      key(r, [
        { sw: 'dot', text: 'where the beat starts' },
        { sw: 'arw', text: 'direction of activation' },
        { sw: 'pshade', text: 'P wave' },
      ]),
    draw(svg, W) {
      const wide = W >= ORIGIN_COLUMNS;
      const info = { wide, cols: [] };
      const g = el('g', {}, svg);
      const TS = 11.5; // table text
      const lab = (x, y, s) => text(g, x, y, s, { size: TS, bold: true, cls: 'dgr-rowlab' });

      // The strip window and the voltage range (the same for every strip).
      let win = ORIGIN_WIN;
      let q;
      let colW;
      let gut = 0;
      const gap = 8;
      let hw;
      if (wide) {
        gut = 70;
        colW = (W - gut - 4 * gap) / 5;
        q = (colW / win) * 0.04;
        hw = Math.min(colW, 118);
      } else {
        hw = Math.max(78, Math.min(130, 0.28 * W));
        const sw = W - hw - 10;
        q = Math.min(5.2, (sw / ORIGIN_WIN) * 0.04);
        win = Math.min(2.4, (sw / q) * 0.04);
      }
      let lo = Infinity;
      let hi = -Infinity;
      for (const s of strips) {
        const r = range(s.tr, s.t0, s.t0 + win);
        lo = Math.min(lo, r.lo);
        hi = Math.max(hi, r.hi);
      }
      const v0 = Math.floor((lo - 0.12) * 10) / 10;
      const v1 = Math.ceil((hi + 0.12) * 10) / 10;
      const sh = (v1 - v0) * 10 * q; // strip height

      // One strip: paper, shaded P waves, the trace.
      const strip = (s, x, y, w, withLead) => {
        const sg = el('g', { class: 'dgr-strip', 'data-key': s.key }, g);
        const pxs = q / 0.04;
        const X = (t) => x + (t - s.t0) * pxs;
        const Y = (v) => y + (v1 - v) * 10 * q;
        const t1 = s.t0 + w / pxs;
        paper(sg, { x0: x, y0: y, w, h: sh, q, gx: X(0), gy: Y(0) });
        const shades = [];
        for (const e of s.R.events) {
          if (e.tA == null || !e.p) continue;
          const [a, b] = pSpan(e.p);
          if (e.tA + a < s.t0 || e.tA + b > t1) continue;
          if (!visibleP(s.R, e.tA, a, b)) continue;
          el('rect', { x: f1(X(e.tA + a)), y: f1(y + 1), width: f1((b - a) * pxs), height: f1(sh - 2), class: 'dgr-pshade', 'data-t0': (e.tA + a).toFixed(3), 'data-t1': (e.tA + b).toFixed(3) }, sg);
          shades.push([e.tA + a, e.tA + b]);
        }
        const pts = tracePts(s.tr, X, Y, s.t0, t1);
        el('path', { d: pathD(pts), class: 'dgr-trace' }, sg);
        if (withLead) {
          const lb = tbox(x + 3, y + 12, ['II'], 11.5, 'start', true);
          el('rect', { x: f1(lb.x0 - 2), y: f1(lb.y0 - 1), width: f1(lb.x1 - lb.x0 + 4), height: f1(lb.y1 - lb.y0 + 2), class: 'dgr-knock' }, sg);
          text(sg, x + 3, y + 12, 'II', { size: 11.5, bold: true, cls: 'dgr-lead' });
        }
        return { shades, t1 };
      };
      // One heart with its starting point and arrows.
      const heart = (s, x, y, w) => {
        const H = smallHeart(g, x, y, w, { site: s.site, cls: s.key });
        for (const [a, b] of s.arrows || []) H.arrow(a, b);
        for (const [c, r, a0, a1] of s.wavelets || []) H.wavelet(c, r, a0, a1);
        return H;
      };

      let y = 2;
      if (wide) {
        const X0 = (i) => gut + i * (colW + gap);
        // Titles.
        const titles = strips.map((s) => wrap(s.title, colW - 2, 12.5, true));
        const nT = Math.max(...titles.map((t) => t.length));
        strips.forEach((s, i) => text(g, X0(i) + colW / 2, y + 12, titles[i], { size: 12.5, bold: true, anchor: 'middle', cls: 'dgr-head' }));
        y += blockH(nT, 12.5) + 6;
        // Hearts.
        let hh = 0;
        strips.forEach((s, i) => {
          const H = heart(s, X0(i) + (colW - hw) / 2, y, hw);
          hh = Math.max(hh, H.h);
        });
        y += hh + 6;
        // Strips.
        lab(4, y + sh / 2 + 4, 'Lead II');
        strips.forEach((s, i) => {
          const r = strip(s, X0(i), y, colW, false);
          info.cols.push({ key: s.key, x: X0(i), w: colW, t0: s.t0, t1: r.t1, shades: r.shades });
        });
        y += sh + 4;
        // Under the ventricles' strip: what the P waves there are.
        {
          const i = strips.findIndex((s) => s.key === 'vt');
          const nl = wrap(VT_NOTE, colW - 2, 11);
          text(g, X0(i) + 1, y + 11, nl, { size: 11, cls: 'dgr-note' });
          y += blockH(nl.length, 11) + 6;
        }
        // The three findings, as a table.
        ORIGIN_ROWS.forEach((rl, k) => {
          el('line', { x1: 0, x2: W, y1: f1(y), y2: f1(y), class: 'dgr-rule' }, g);
          const cells = strips.map((s) => wrap(s.read[k], colW - 4, TS));
          const rlLines = wrap(rl, gut - 6, TS, true);
          const n = Math.max(rlLines.length, ...cells.map((c) => c.length));
          lab(4, y + 14, rlLines);
          strips.forEach((s, i) => text(g, X0(i) + 2, y + 14, cells[i], { size: TS, cls: 'dgr-cell' }));
          y += blockH(n, TS) + 9;
        });
      } else {
        const sx = hw + 10;
        const sw = W - sx;
        strips.forEach((s, i) => {
          if (i) {
            el('line', { x1: 0, x2: W, y1: f1(y), y2: f1(y), class: 'dgr-divider' }, g);
            y += 10;
          }
          text(g, 2, y + 12, s.title, { size: 13, bold: true, cls: 'dgr-head' });
          y += 20;
          const H = heart(s, 0, y, hw);
          const sy = y + Math.max(0, (H.h - sh) / 2);
          const r = strip(s, sx, sy, sw, true);
          info.cols.push({ key: s.key, x: sx, w: sw, t0: s.t0, t1: r.t1, shades: r.shades });
          y = Math.max(y + H.h, sy + sh) + 8;
          if (s.key === 'vt') {
            const nl = wrap(VT_NOTE, sw - 2, 11);
            text(g, sx + 1, sy + sh + 13, nl, { size: 11, cls: 'dgr-note' });
            y = Math.max(y, sy + sh + 4 + blockH(nl.length, 11) + 8);
          }
          const lw = 74;
          ORIGIN_ROWS.forEach((rl, k) => {
            const cell = wrap(s.read[k], W - lw - 4, TS);
            lab(2, y + 12, rl);
            text(g, lw, y + 12, cell, { size: TS, cls: 'dgr-cell' });
            y += blockH(cell.length, TS) + 5;
          });
          y += 4;
        });
      }
      info.q = q;
      info.win = win;
      return { height: y + 2, info };
    },
  });
}

// ---------------------------------------------------------------------------
// 2. Pacemaker rates (chapter 4, escape rhythms)
// ---------------------------------------------------------------------------
// Each site in the heart's local frame: the sinus node, the AV junction (the
// AV node, where the junctional pacemaker of the engine's rhythms sits), and
// the ventricles (on the left bundle branch, low in the septum).
const nearestOn = (d, q) => G.sample(d, 0.5).reduce((b, p) => (dist(p, q) < dist(b, q) ? p : b));
const PACEMAKERS = () => [
  { key: 'sa', name: 'Sinus node', rate: '60 to 100', at: G.SA_NODE },
  { key: 'junction', name: 'AV junction', rate: '40 to 60', at: nearestOn(G.WIRES.avn[0].d, [5, -33]) },
  { key: 'ventricle', name: 'Ventricles', rate: '20 to 40', at: nearestOn(G.WIRES.lbb[1].d, [17, 105]) },
];
const PACE_MAX = 470; // the figure's content is at most this wide

export function pacemakerRatesDiagram(root) {
  return figure(root, 'dgr-pace', {
    label:
      'The heart with its conduction system and three pacemaker sites marked. The sinus node, high in the right atrium: usually 60 to 100 per minute. ' +
      'The AV junction, between the atria and the ventricles: 40 to 60 per minute. The ventricles: 20 to 40 per minute. ' +
      'An arrow pointing down beside the list reads: slower further down.',
    caption: 'Each part of the conduction system can act as a pacemaker. The further down it lies, the slower its rate.',
    draw(svg, W) {
      const g = el('g', {}, svg);
      const cw = Math.min(W, PACE_MAX);
      const sites = PACEMAKERS();
      const NS = 12.5;
      const RS = 12;
      const lwMax = Math.max(...sites.map((s) => textW(s.name, NS, true)));
      // The rate on one line, or as 'X to Y' over 'per minute'.
      const rateLines = (w) => sites.map((s) => (textW(`${s.rate} per minute`, RS) <= w ? [`${s.rate} per minute`] : [s.rate, 'per minute']));
      let lw = Math.max(lwMax, ...sites.map((s) => textW(`${s.rate} per minute`, RS)));
      // Narrow: let the rates wrap so the heart keeps its size.
      const hwFor = (w) => cw - 18 - w - 26;
      if (hwFor(lw) < 130) lw = Math.max(lwMax, ...sites.map((s) => textW(s.rate, RS)), textW('per minute', RS));
      const rates = rateLines(lw);
      const hw = Math.min(210, hwFor(lw));
      // The label column (an arrow at its left edge, the labels beside it),
      // then the heart; the two together centred.
      const ox = Math.round((W - Math.min(cw, 18 + lw + 34 + hw)) / 2);
      const ax = ox + 6;
      const lx = ox + 18;
      const hx = Math.max(lx + lw + 26, ox + Math.min(cw, 18 + lw + 34 + hw) - hw);
      const H = smallHeart(g, hx, 4, hw, { cls: 'pace' });
      const pts = sites.map((s) => H.toFig(s.at));
      sites.forEach((s) => H.dot(s.at, 4.2, `dgr-site ${s.key}`));
      // Labels at the heights of their sites, pushed apart where they would meet.
      const blocks = sites.map((s, i) => ({ s, lines: [s.name, ...rates[i]], h: blockH(1 + rates[i].length, RS) }));
      let prevBottom = -Infinity;
      const placed = blocks.map((b, i) => {
        let top = pts[i][1] - b.h / 2;
        top = Math.max(top, prevBottom + 8, 2);
        prevBottom = top + b.h;
        return { ...b, top };
      });
      const info = { sites: [] };
      placed.forEach((b, i) => {
        const y = b.top + 0.8 * NS;
        text(g, lx, y, b.s.name, { size: NS, bold: true, cls: `dgr-site-name ${b.s.key}` });
        text(g, lx, y + NS * LH, rates[i], { size: RS, cls: 'dgr-rate' });
        const wTxt = Math.max(textW(b.s.name, NS, true), ...rates[i].map((l) => textW(l, RS)));
        const from = [lx + wTxt + 4, b.top + 0.45 * NS];
        const to = pts[i];
        // A plain line from the label to the edge of the site's dot.
        const k = 5.4 / dist(from, to);
        const end = [to[0] + (from[0] - to[0]) * k, to[1] + (from[1] - to[1]) * k];
        el('line', { x1: f1(from[0]), y1: f1(from[1]), x2: f1(end[0]), y2: f1(end[1]), class: 'dgr-pace-leader', 'data-site': b.s.key }, g);
        info.sites.push({ key: b.s.key, at: to, label: [lx, b.top] });
      });
      // Slower further down: an arrow down the label column, the words under it.
      const yA0 = placed[0].top + 2;
      const yA1 = prevBottom + 16;
      arrow(g, [ax, yA0], [ax, yA1], { cls: 'dgr-slower', len: 8, hw: 4.5 });
      // Under the heart there is the whole width; beside it, only the label column.
      const room = yA1 - 0.8 * RS > 4 + H.h + 4 ? W - lx - 2 : hx - lx - 6;
      const words = wrap('slower further down', room, RS, true);
      text(g, lx, yA1 + 3, words, { size: RS, bold: true, cls: 'dgr-slower-t' });
      const bottom = Math.max(4 + H.h, yA1 + 3 + blockH(words.length, RS));
      info.heart = { x: hx, w: hw, h: H.h };
      return { height: bottom + 4, info };
    },
  });
}

// ---------------------------------------------------------------------------
// 3. AV block compared (chapter 4)
// ---------------------------------------------------------------------------
const AV_ROWS = [
  { key: 'firstDegree', title: 'First-degree', note: 'PR long, the same in every beat' },
  { key: 'mobitz1', title: 'Second-degree, Mobitz type I', note: 'PR lengthens, then one P wave is not conducted' },
  { key: 'mobitz2', title: 'Second-degree, Mobitz type II', note: 'PR the same, then one P wave is not conducted' },
  { key: 'chb', title: 'Third-degree (complete)', note: 'P waves and QRS complexes unrelated' },
];
const AV_T = [0, 4.1]; // the shared time axis (s): one whole cycle of the second-degree blocks and the first beat after it
const AV_GUT = 24; // left margin for the ladder's row names
const ANCHOR = 0.04; // the ladder draws each atrial impulse 40 ms after it starts, as in widgets.js

const AV_LABEL =
  'Four lead II strips on one time axis of about 4 seconds, each with a ladder diagram beneath it (rows: atria, AV junction, ventricles). ' +
  'First-degree: a bracket over every PR interval, all 280 ms: PR long, the same in every beat. ' +
  'Second-degree, Mobitz type I: PR intervals of 160, 260 and 310 ms, then a circled P wave with no QRS complex after it, then 160 ms again; in the ladder the line through the AV junction slopes more each beat and then stops. ' +
  'Second-degree, Mobitz type II: PR intervals all 160 ms, then a circled P wave with no QRS complex; in the ladder the blocked impulse stops below the AV node. ' +
  'Third-degree (complete): tick marks over the P waves, evenly spaced, and over the wide QRS complexes, evenly spaced at a slower rate; the two are unrelated. ' +
  'In the ladder every atrial impulse stops in the AV junction and each ventricular beat starts in the ventricles.';

function avRow(row) {
  const R = buildRhythm(row.key, 6, { dt: 0.002 });
  const tr = leadOf(R.samples, 'II');
  const [T0, T1] = AV_T;
  const inside = (e) => {
    const a = e.tA != null ? e.tA + pSpan(e.p || 'sinus')[0] >= T0 && e.tA + pSpan(e.p || 'sinus')[1] <= T1 : true;
    const v = e.tV != null ? e.tV >= T0 && e.tV + 0.1 <= T1 : true;
    return a && v;
  };
  const events = R.events.filter(inside).sort((a, b) => (a.tA ?? a.tV) - (b.tA ?? b.tV));
  const conducted = events.filter((e) => e.link === 'av' && e.tA != null && e.tV != null);
  const blocked = events.filter((e) => e.link === 'blocked');
  return { ...row, R, tr, events, conducted, blocked, complete: !conducted.length && blocked.length > 0 };
}

export function avBlockCompareDiagram(root) {
  const rows = AV_ROWS.map(avRow);
  return figure(root, 'dgr-av', {
    label: AV_LABEL,
    caption:
      'The same sinus rate drives the atria in every row; only conduction through the AV junction changes. Traces from the simulator.',
    after: (r) =>
      key(r, [
        { sw: 'pr', text: 'PR interval, in ms' },
        { sw: 'ring', text: 'P wave not followed by a QRS complex' },
        { sw: 'tick', text: 'third-degree: each P wave and each QRS complex, with the time between them in ms' },
      ]),
    draw(svg, W) {
      const g = el('g', {}, svg);
      const [T0, T1] = AV_T;
      const x0 = AV_GUT;
      const x1 = W - 2;
      const pxs = (x1 - x0) / (T1 - T0);
      const q = pxs * 0.04;
      const X = (t) => x0 + (t - T0) * pxs;
      const info = { q, pxs, rows: [] };
      let y = 2;
      rows.forEach((row, ri) => {
        const rg = el('g', { class: 'dgr-av-row', 'data-key': row.key }, g);
        if (ri) {
          el('line', { x1: 0, x2: W, y1: f1(y), y2: f1(y), class: 'dgr-divider' }, rg);
          y += 8;
        }
        // Heading: the title, and the note beside it or under it.
        const TS = 13;
        const NS = 12;
        const tw = textW(row.title, TS, true);
        text(rg, 2, y + 13, row.title, { size: TS, bold: true, cls: 'dgr-head' });
        if (2 + tw + 12 + textW(row.note, NS) <= W - 2) {
          text(rg, 2 + tw + 12, y + 13, row.note, { size: NS, cls: 'dgr-note' });
          y += 20;
        } else {
          const lines = wrap(row.note, W - 4, NS);
          text(rg, 2, y + 13 + TS * LH, lines, { size: NS, cls: 'dgr-note' });
          y += 20 + blockH(lines.length, NS);
        }
        const r = range(row.tr, T0, T1);
        const v1 = Math.ceil((r.hi + 0.12) * 10) / 10;
        const v0 = Math.floor((r.lo - 0.12) * 10) / 10;
        const rowInfo = { key: row.key, brackets: [], rings: [], ticks: { P: [], QRS: [] } };

        // Lanes above the strip: PR brackets, or (complete block) the ticks.
        const lane = el('g', { class: 'dgr-lanes' }, rg);
        const LS = 11;
        if (!row.complete) {
          const yb = y + 18; // bracket line
          for (const e of row.conducted) {
            const xa = X(e.tA);
            const xv = X(e.tV);
            const len = ms(e.tV - e.tA);
            el('path', { d: `M${f1(xa)},${f1(yb + 5)}V${f1(yb)}H${f1(xv)}V${f1(yb + 5)}`, class: 'dgr-pr', 'data-t0': e.tA, 'data-t1': e.tV, 'data-ms': len }, lane);
            text(lane, (xa + xv) / 2, yb - 3, String(len), { size: LS, anchor: 'middle', cls: 'dgr-pr-t', bold: true });
            rowInfo.brackets.push({ t0: e.tA, t1: e.tV, ms: len });
          }
          y = yb + 8;
        } else {
          const atrial = row.events.filter((e) => e.tA != null);
          const vent = row.events.filter((e) => e.tV != null);
          const lanes = [
            // At the peak of each P wave (from the engine's P-wave shape) and
            // at the deepest point of each QRS complex (all the same shape, so
            // measured once): the times come from the events, not from the
            // trace, where waves that fall on each other would move them.
            { name: 'P', list: atrial.map((e) => e.tA + pPeakAt(e.p)) },
            {
              name: 'QRS',
              list: (() => {
                const e0 = vent[0];
                const up = extreme(row.tr, e0.tV, e0.tV + 0.16, 1);
                const dn = extreme(row.tr, e0.tV, e0.tV + 0.16, -1);
                const off = (Math.abs(dn.v) > Math.abs(up.v) ? dn : up).t - e0.tV;
                return vent.map((e) => e.tV + off);
              })(),
            },
          ];
          for (const L of lanes) {
            const yl = y + 18;
            const xs = L.list.map(X);
            el('line', { x1: f1(xs[0]), x2: f1(xs[xs.length - 1]), y1: f1(yl), y2: f1(yl), class: 'dgr-tick-line' }, lane);
            for (const [i, x] of xs.entries()) {
              el('line', { x1: f1(x), x2: f1(x), y1: f1(yl - 5), y2: f1(yl + 5), class: 'dgr-tick', 'data-lane': L.name, 'data-t': L.list[i].toFixed(3) }, lane);
              if (i) text(lane, (xs[i - 1] + x) / 2, yl - 4, String(ms(L.list[i] - L.list[i - 1])), { size: LS, anchor: 'middle', cls: 'dgr-tick-t' });
            }
            rowInfo.ticks[L.name] = L.list;
            // The lane's name: after the last tick if there is room, otherwise before the first.
            const nw = textW(L.name, LS, true);
            if (xs[xs.length - 1] + 6 + nw <= W - 2) text(lane, xs[xs.length - 1] + 6, yl + 4, L.name, { size: LS, bold: true, cls: 'dgr-lane-name' });
            else text(lane, xs[0] - 6, yl + 4, L.name, { size: LS, bold: true, anchor: 'end', cls: 'dgr-lane-name' });
            y = yl + 4;
          }
          y += 6;
        }

        // The strip.
        const top = y;
        const sh = (v1 - v0) * 10 * q;
        const Y = (v) => top + (v1 - v) * 10 * q;
        const sg = el('g', { class: 'dgr-strip', 'data-key': row.key }, rg);
        paper(sg, { x0, y0: top, w: x1 - x0, h: sh, q, gx: X(0), gy: Y(0) });
        el('path', { d: pathD(tracePts(row.tr, X, Y, T0, T1)), class: 'dgr-trace' }, sg);
        text(rg, x0 - 4, top + 12, 'II', { size: 11.5, bold: true, anchor: 'end', cls: 'dgr-lead' });
        // Rings round the P waves that are not conducted (second-degree only:
        // in complete block none is, and the ticks show them instead).
        if (!row.complete) {
          for (const e of row.blocked) {
            const pk = pPeak(row.tr, e.tA, e.p);
            const [a, b] = pSpan(e.p);
            const rr = Math.max(7, Math.min(13, ((b - a) * pxs) / 2 + 3));
            const c = [X(e.tA + (a + b) / 2), Y(pk.v / 2)];
            el('circle', { cx: f1(c[0]), cy: f1(c[1]), r: f1(rr), class: 'dgr-ring', 'data-t': e.tA }, rg);
            rowInfo.rings.push({ tA: e.tA, c, r: rr });
          }
        }
        y = top + sh + 3;

        // The ladder: the drawing of widgets.js's ladder, compressed into a
        // short band (its rows A 0-22, AV 22-58, V 58-80 map to these heights).
        const lad = el('g', { class: 'dgr-ladder' }, rg);
        const LA = y;
        const hA = 12;
        const hAV = 20;
        const hV = 12;
        const Ly = (u) => (u <= 22 ? LA + (u / 22) * hA : u <= 58 ? LA + hA + ((u - 22) / 36) * hAV : LA + hA + hAV + ((u - 58) / 22) * hV);
        el('rect', { x: f1(x0), y: f1(LA), width: f1(x1 - x0), height: hA + hAV + hV, class: 'dgr-lad-bg' }, lad);
        el('rect', { x: f1(x0), y: f1(Ly(22)), width: f1(x1 - x0), height: hAV, class: 'dgr-lad-av' }, lad);
        for (const u of [22, 58]) el('line', { x1: f1(x0), x2: f1(x1), y1: f1(Ly(u)), y2: f1(Ly(u)), class: 'dgr-lad-tier' }, lad);
        text(lad, x0 - 4, Ly(11) + 4, 'A', { size: 11, bold: true, anchor: 'end', cls: 'dgr-lad-label' });
        text(lad, x0 - 4, Ly(40) + 4, 'AV', { size: 11, bold: true, anchor: 'end', cls: 'dgr-lad-label' });
        text(lad, x0 - 4, Ly(69) + 4, 'V', { size: 11, bold: true, anchor: 'end', cls: 'dgr-lad-label' });
        const ev = el('g', { class: 'dgr-lad-ev' }, lad);
        const seg = (xa, ua, xb, ub, cls = '') => el('line', { x1: f1(xa), y1: f1(Ly(ua)), x2: f1(xb), y2: f1(Ly(ub)), class: cls }, ev);
        const stop = (x, u) => seg(x - 4, u, x + 4, u, 'stop');
        const origin = (x, u) => el('circle', { cx: f1(x), cy: f1(Ly(u)), r: 2.6, class: 'dgr-lad-dot' }, ev);
        const vTick = (tV) => seg(X(tV), 58, X(tV + 0.05), 80);
        for (const e of row.events) {
          const xA = e.tA != null ? X(e.tA + ANCHOR) : null;
          if (xA != null) {
            seg(xA, 0, xA, 22);
            if (e.link === 'av' || e.link === 'blocked') origin(xA, 4);
          }
          if (e.link === 'av' && xA != null && e.tV != null) {
            seg(xA, 22, X(e.tV), 58);
            vTick(e.tV);
          } else if (e.link === 'blocked' && xA != null && e.below) {
            // Through the AV node on the usual slope, stopped low in the junction (Mobitz type II).
            const u = 58 - 5;
            const x = X(e.tA + ANCHOR + (0.12 * (u - 22)) / 36);
            seg(xA, 22, x, u);
            stop(x, u);
          } else if (e.link === 'blocked' && xA != null) {
            const x = X(e.tA + 0.1);
            seg(xA, 22, x, 40);
            stop(x, 40);
          } else if (e.link === 'v' && e.tV != null) {
            // Climbs back up the ventricles and dies out in the AV junction.
            const x = X(e.tV + (0.05 * (80 - 48)) / 22);
            seg(X(e.tV), 80, x, 48);
            stop(x, 48);
            origin(X(e.tV), 77);
          }
        }
        y = LA + hA + hAV + hV + 10;
        info.rows.push(rowInfo);
      });
      return { height: y - 4, info };
    },
  });
}

// ---------------------------------------------------------------------------
// 4. The ST segment and T wave in bundle branch block (chapter 5)
// ---------------------------------------------------------------------------
// Panel (b) is left bundle branch block with an injury (ST) vector added,
// pointing toward V5, so that its ST segment is raised on the same side as
// its upright QRS complex. INJ is the size of that vector (mV).
const INJ = 0.32;
const scaleV = (v, k) => v.map((x) => x * k);
const BUNDLE_PANELS = [
  {
    id: 'a',
    lead: 'V1',
    beat: () => buildBeat({ qrs: 'lbbb' }),
    title: '(a) Left bundle branch block, V1',
    desc: 'QRS down, ST and T up.',
    verdict: 'Expected',
    tone: 'ok',
    qrsMode: 'main',
    st: 'ST raised',
  },
  {
    id: 'b',
    lead: 'V5',
    beat: () => buildBeat({ qrs: 'lbbb', injury: { v: scaleV(leadDir('V5'), INJ), stage: 'acute' } }),
    title: '(b) Left bundle branch block, V5',
    desc: 'ST raised on the same side as the QRS.',
    verdict: 'Not expected: suggests infarction',
    tone: 'bad',
    qrsMode: 'main',
    st: 'ST raised',
  },
  {
    id: 'c',
    lead: 'V1',
    beat: () => buildBeat({ qrs: 'rbbb' }),
    title: '(c) Right bundle branch block, V1',
    desc: 'T wave inverted, ST segment on the baseline.',
    verdict: 'Read the ST segment as usual',
    tone: 'ok',
    qrsMode: 'last',
    st: 'ST on the baseline',
  },
];
const BUNDLE_Q = 9; // px per small square, at most
const BUNDLE_SIDE = 700; // panels side by side from this width
const ST_MIN = 0.05; // mV: an ST shift or T wave smaller than this counts as level

// What each panel shows, read from its trace: the QRS direction (its main
// deflection, or for right bundle branch block its last part, the R'), the
// ST level 40 ms after the QRS, and the T wave's direction.
function bundleFacts(p) {
  const beat = p.beat();
  const tr = beatLead(beat, p.lead);
  const m = beat.marks;
  const up = extreme(tr, m.qOn, m.qOff, 1);
  const dn = extreme(tr, m.qOn, m.qOff, -1);
  let qrs;
  if (p.qrsMode === 'last') {
    const lastUp = extreme(tr, dn.t, m.qOff, 1);
    qrs = { dir: Math.sign(lastUp.v) || 1, at: lastUp, name: 'R′' };
  } else qrs = { dir: Math.abs(dn.v) > Math.abs(up.v) ? -1 : 1, at: Math.abs(dn.v) > Math.abs(up.v) ? dn : up, name: 'QRS' };
  const tJ = m.qOff + 0.04;
  const st = valueAt(tr, tJ);
  const tUp = extreme(tr, m.tOn, m.tOff, 1);
  const tDn = extreme(tr, m.tOn, m.tOff, -1);
  const T = Math.abs(tDn.v) > Math.abs(tUp.v) ? tDn : tUp;
  const parts = [];
  if (Math.abs(st) >= ST_MIN) parts.push(['ST', Math.sign(st)]);
  if (Math.abs(T.v) >= ST_MIN) parts.push(['T', Math.sign(T.v)]);
  const dir = parts[0][1];
  const name = parts.filter(([, s]) => s === dir).map(([n]) => n).join(' and ');
  const rel = dir === qrs.dir ? 'same side' : 'opposite';
  return { ...p, beat, tr, m, qrs, st: { v: st, t: tJ, label: p.st }, T, stt: { dir, name }, rel };
}

export function bundleStDiagram(root) {
  const panels = BUNDLE_PANELS.map(bundleFacts);
  return figure(root, 'dgr-bundle', {
    label:
      'Three single beats on ECG paper, each with an arrow beside the QRS complex showing its direction and an arrow after the T wave showing the direction of the ST segment and T wave. ' +
      '(a) Left bundle branch block, lead V1: the QRS complex points down, the ST segment and T wave up, tagged opposite. Expected. ' +
      '(b) Left bundle branch block, lead V5, with the ST segment raised on the same side as the upright QRS complex, tagged same side. Not expected: suggests infarction. ' +
      '(c) Right bundle branch block, lead V1: the last part of the QRS complex, the R′ wave, points up and the T wave down, tagged opposite; the ST segment is on the baseline. Read the ST segment as usual.',
    caption:
      'In bundle branch block the ST segment and T wave normally point opposite to the QRS complex. Panel (b) adds an injury current to the simulator’s left bundle branch block.',
    draw(svg, W) {
      const g = el('g', {}, svg);
      const side = W >= BUNDLE_SIDE;
      const gap = 14;
      const pw = side ? (W - 2 * gap) / 3 : W;
      // Each beat from just before its P wave to well after its T wave (room
      // for the ST-T arrow and its words).
      const span = (p) => [p.m.pOn - 0.02, p.m.tOff + 0.42];
      const secs = Math.max(...panels.map((p) => span(p)[1] - span(p)[0]));
      const q = Math.min(BUNDLE_Q, (pw / secs) * 0.04);
      const pxs = q / 0.04;
      const beatW = secs * pxs;
      // At least 0.75 mV each side of the baseline: room for an arrow and its tag.
      let lo = -0.75;
      let hi = 0.75;
      for (const p of panels) {
        const r = range(p.tr, ...span(p));
        lo = Math.min(lo, r.lo - 0.1);
        hi = Math.max(hi, r.hi + 0.1);
      }
      const v0 = Math.floor(lo * 10) / 10;
      const v1 = Math.ceil(hi * 10) / 10;
      const ph = (v1 - v0) * 10 * q;
      const info = { q, panels: [] };
      // Text beside the beat (stacked layout with room) or above it.
      const besideText = !side && W - beatW - 12 >= 150;
      let yRow = 2;
      let bottom = 0;
      panels.forEach((p, i) => {
        const px = side ? i * (pw + gap) : 0;
        let y = side ? 2 : yRow;
        const pg = el('g', { class: 'dgr-bpanel', 'data-id': p.id }, g);
        if (!side && i) {
          el('line', { x1: 0, x2: W, y1: f1(y - 6), y2: f1(y - 6), class: 'dgr-divider' }, pg);
        }
        // The words: title, description, verdict.
        const tx = besideText ? beatW + 12 : px;
        const tw = besideText ? W - tx : pw;
        const title = wrap(p.title, tw - 2, 12.5, true);
        const desc = wrap(p.desc, tw - 2, 12);
        const verdict = wrap(p.verdict, tw - 2, 12, true);
        let ty = y + 12;
        text(pg, tx, ty, title, { size: 12.5, bold: true, cls: 'dgr-head' });
        ty += title.length * 12.5 * LH + 2;
        text(pg, tx, ty, desc, { size: 12, cls: 'dgr-desc' });
        ty += desc.length * 12 * LH;
        text(pg, tx, ty, verdict, { size: 12, bold: true, cls: `dgr-verdict ${p.tone}` });
        ty += (verdict.length - 1) * 12 * LH + 8;
        // In the side-by-side layout all three beats start at the same height.
        const textH = (pp) => {
          const w2 = pw - 2;
          return wrap(pp.title, w2, 12.5, true).length * 12.5 * LH + 2 + wrap(pp.desc, w2, 12).length * 12 * LH + (wrap(pp.verdict, w2, 12, true).length - 1) * 12 * LH + 8 + 12;
        };
        const top = besideText ? y : side ? 2 + Math.max(...panels.map(textH)) : ty;
        const [t0] = span(p);
        const X = (t) => px + (t - t0) * pxs;
        const Y = (v) => top + (v1 - v) * 10 * q;
        const bg = el('g', { class: 'dgr-beat', 'data-id': p.id }, pg);
        paper(bg, { x0: px, y0: top, w: beatW, h: ph, q, gx: X(0), gy: Y(0) });
        const pts = tracePts(p.tr, X, Y, ...span(p));
        el('path', { d: pathD(pts), class: 'dgr-trace' }, bg);
        const P = placer({ x0: px + 1, y0: top + 1, x1: px + beatW - 1, y1: top + ph - 1 });
        P.poly(pts);
        // Lead name, top left.
        const lb = tbox(px + 4, top + 13, [p.lead], 11.5, 'start', true);
        el('rect', { x: f1(lb.x0 - 2), y: f1(lb.y0 - 1), width: f1(lb.x1 - lb.x0 + 4), height: f1(lb.y1 - lb.y0 + 2), class: 'dgr-knock' }, bg);
        text(bg, px + 4, top + 13, p.lead, { size: 11.5, bold: true, cls: 'dgr-lead' });
        P.box(lb);
        // The arrows: beside the QRS, and after the T wave; each starts just
        // off the baseline and points the way its wave points.
        const yb = Y(0);
        const AL = 26;
        const ax1 = X(p.m.qOn) - 7;
        const ax2 = X(p.m.tOff) + 9;
        const aQ = [[ax1, yb - p.qrs.dir * 3], [ax1, yb - p.qrs.dir * (3 + AL)]];
        const aT = [[ax2, yb - p.stt.dir * 3], [ax2, yb - p.stt.dir * (3 + AL)]];
        arrow(bg, ...aQ, { cls: 'dgr-qarrow', len: 7, hw: 4, attrs: { 'data-dir': p.qrs.dir } });
        arrow(bg, ...aT, { cls: 'dgr-tarrow', len: 7, hw: 4, attrs: { 'data-dir': p.stt.dir } });
        for (const a of [aQ, aT]) P.box({ x0: a[0][0] - 4.5, x1: a[0][0] + 4.5, y0: Math.min(a[0][1], a[1][1]) - 4, y1: Math.max(a[0][1], a[1][1]) + 4 });
        const LS = 11.5;
        // The QRS arrow's name, at its head.
        const qName = placeLabel(P, aQ[1], [p.qrs.name], [
          { dx: 0, dy: p.qrs.dir > 0 ? -10 : 10 + 0.8 * LS, anchor: 'middle' },
          { dx: -6, dy: p.qrs.dir > 0 ? 4 : 4, anchor: 'end' },
          { dx: 5, dy: p.qrs.dir > 0 ? -10 : 10 + 0.8 * LS, anchor: 'end' },
          { dx: -6, dy: p.qrs.dir > 0 ? 12 : -4, anchor: 'end' },
        ], { size: LS, bold: true, leader: false });
        if (qName) text(bg, qName.x, qName.y, p.qrs.name, { size: LS, bold: true, anchor: qName.anchor, cls: 'dgr-qarrow-t' });
        // The ST-T arrow's name beside its shaft, and the tag beyond its head.
        const mid = [ax2, (aT[0][1] + aT[1][1]) / 2];
        const tName = placeLabel(P, mid, [p.stt.name], [
          { dx: 7, dy: 4, anchor: 'start' },
          { dx: -7, dy: 4, anchor: 'end' },
          { dx: 7, dy: 4 + p.stt.dir * 10, anchor: 'start' },
        ], { size: LS, bold: true, leader: false });
        if (tName) text(bg, tName.x, tName.y, p.stt.name, { size: LS, bold: true, anchor: tName.anchor, cls: 'dgr-tarrow-t' });
        // The tag: a pill beyond the arrow's head.
        const tagW = textW(p.rel, LS, true) + 10;
        const tagH = LS + 6;
        const head = aT[1];
        const tagCands = [
          [head[0] - tagW / 2, p.stt.dir > 0 ? head[1] - 7 - tagH : head[1] + 7],
          [head[0] - tagW + 6, p.stt.dir > 0 ? head[1] - 7 - tagH : head[1] + 7],
          [head[0] - 6, p.stt.dir > 0 ? head[1] - 7 - tagH : head[1] + 7],
          [head[0] + 7, p.stt.dir > 0 ? head[1] - 2 : head[1] - tagH + 2],
          [head[0] - 7 - tagW, p.stt.dir > 0 ? head[1] - 2 : head[1] - tagH + 2],
        ];
        let tag = null;
        for (const [tx0, ty0] of tagCands) {
          const b = { x0: tx0, y0: ty0, x1: tx0 + tagW, y1: ty0 + tagH };
          if (!P.free(b, 1.5)) continue;
          P.box(b);
          tag = b;
          break;
        }
        if (tag) {
          const tg = el('g', { class: `dgr-tag ${p.rel === 'same side' ? 'same' : 'opp'}`, 'data-rel': p.rel }, bg);
          el('rect', { x: f1(tag.x0), y: f1(tag.y0), width: f1(tagW), height: f1(tagH), rx: tagH / 2, class: 'dgr-tag-r' }, tg);
          text(tg, (tag.x0 + tag.x1) / 2, tag.y0 + tagH / 2 + LS * 0.36, p.rel, { size: LS, bold: true, anchor: 'middle', cls: 'dgr-tag-t' });
        }
        // The ST segment, 40 ms after the QRS.
        const stPt = [X(p.st.t), Y(p.st.v)];
        const stL = placeLabel(P, stPt, [p.st.label], [
          ...around('S SE SW', [14, 20, 28, 38], LS),
          ...around('N NE NW', [14, 20, 28, 38], LS),
          ...around('E W', [14, 22], LS),
        ], { size: LS, leader: true });
        if (stL) {
          if (stL.from) leader(bg, stL.from, stPt, 'dgr-st-leader');
          else el('circle', { cx: f1(stPt[0]), cy: f1(stPt[1]), r: 1.9, class: 'dgr-tip' }, bg);
          text(bg, stL.x, stL.y, p.st.label, { size: LS, anchor: stL.anchor, cls: 'dgr-st-t' });
        }
        info.panels.push({
          id: p.id,
          qrsDir: p.qrs.dir,
          sttDir: p.stt.dir,
          sttName: p.stt.name,
          rel: p.rel,
          st: +p.st.v.toFixed(3),
          T: +p.T.v.toFixed(3),
          missing: [!qName && 'qrs name', !tName && 'st-t name', !tag && 'tag', !stL && 'st label'].filter(Boolean),
        });
        const pb = top + ph;
        bottom = Math.max(bottom, pb, besideText ? ty : 0);
        if (!side) yRow = Math.max(pb, besideText ? ty : 0) + 20;
      });
      return { height: (side ? bottom : yRow - 20) + 4, info };
    },
  });
}

// ---------------------------------------------------------------------------
// 5. Atrial fibrillation with an accessory pathway (chapter 5)
// ---------------------------------------------------------------------------
const PAF_SECONDS = 6;
const PAF_ONE_LINE = 520; // each 6 s strip on one line from this width; on two lines below it
const PAF_STRIPS = [
  { key: 'af', title: 'Atrial fibrillation' },
  { key: 'afWpw', title: 'Atrial fibrillation with an accessory pathway', notes: true },
];

// R waves from the trace: the tallest point of each QRS complex.
function pafStrip(s) {
  const R = buildRhythm(s.key, PAF_SECONDS, { dt: 0.002 });
  const tr = leadOf(R.samples, 'II');
  const beats = R.events
    .filter((e) => e.tV != null)
    .sort((a, b) => a.tV - b.tV)
    .map((e) => {
      const pk = extreme(tr, e.tV - 0.1, e.tV + 0.14, 1);
      // Where the QRS complex starts and ends: walking out from the peak to
      // where the trace is back within 0.05 mV of the baseline.
      let i0 = Math.round(pk.t / tr.dt);
      while (i0 > 0 && Math.abs(tr.v[i0]) > 0.05) i0--;
      let i1 = Math.round(pk.t / tr.dt);
      while (i1 < tr.v.length - 1 && Math.abs(tr.v[i1]) > 0.05) i1++;
      return { e, r: pk, q0: i0 * tr.dt, q1: i1 * tr.dt, degree: e.degree ?? null };
    })
    .filter((b) => b.q0 > 0.02 && b.q1 < PAF_SECONDS - 0.02);
  const rr = beats.slice(1).map((b, i) => ({ a: beats[i], b, s: b.r.t - beats[i].r.t }));
  const mean = rr.reduce((x, r) => x + r.s, 0) / rr.length;
  const shortest = rr.reduce((m, r) => (r.s < m.s ? r : m));
  return { ...s, R, tr, beats, rr, mean, rate: Math.round(60 / mean), shortest };
}

// Split a strip into lines: one line, or two, broken in the middle of an R-R
// interval near the middle of the strip (never inside the shortest one).
function pafLines(st, two) {
  if (!two) return [[0, PAF_SECONDS]];
  const cands = st.rr.filter((r) => r !== st.shortest).map((r) => ({ t: (r.a.q1 + r.b.q0) / 2, r }));
  const cut = cands.reduce((m, c) => (Math.abs(c.t - PAF_SECONDS / 2) < Math.abs(m.t - PAF_SECONDS / 2) ? c : m)).t;
  return [[0, +cut.toFixed(3)], [+cut.toFixed(3), PAF_SECONDS]];
}

export function preexcitedAfDiagram(root) {
  const strips = PAF_STRIPS.map(pafStrip);
  const [A, B] = strips;
  return figure(root, 'dgr-paf', {
    label:
      `Two lead II strips of ${PAF_SECONDS} seconds on the same scale. Atrial fibrillation: narrow QRS complexes, all the same shape, at irregular intervals; mean rate about ${A.rate} per minute. ` +
      `Atrial fibrillation with an accessory pathway: wide QRS complexes at irregular intervals, much faster, mean rate about ${B.rate} per minute. ` +
      `The shortest R–R interval, ${ms(B.shortest.s)} ms, is bracketed: a rate of ${Math.round(60 / B.shortest.s)} per minute. ` +
      'Two complexes of different shape are boxed: the shape changes from beat to beat.',
    caption: 'The same irregular rhythm, but through an accessory pathway the ventricles are driven far faster, by complexes that keep changing shape. Traces from the simulator.',
    draw(svg, W) {
      const g = el('g', {}, svg);
      const two = W < PAF_ONE_LINE;
      const lines = strips.map((s) => pafLines(s, two));
      const longest = Math.max(...lines.flat().map(([a, b]) => b - a));
      const x0 = 2;
      const pxs = (W - 4) / longest;
      const q = pxs * 0.04;
      let lo = Infinity;
      let hi = -Infinity;
      for (const s of strips) {
        const r = range(s.tr, 0, PAF_SECONDS);
        lo = Math.min(lo, r.lo);
        hi = Math.max(hi, r.hi);
      }
      const v0 = Math.floor((lo - 0.12) * 10) / 10;
      const v1 = Math.ceil((hi + 0.08) * 10) / 10;
      const ph = (v1 - v0) * 10 * q;
      const info = { q, pxs, two, strips: [] };
      let y = 2;
      strips.forEach((s, si) => {
        const sg = el('g', { class: 'dgr-paf-strip', 'data-key': s.key }, g);
        if (si) {
          el('line', { x1: 0, x2: W, y1: f1(y), y2: f1(y), class: 'dgr-divider' }, sg);
          y += 10;
        }
        // Heading: the title, and the mean rate beside it or under it.
        const rateTxt = `mean rate ${s.rate} per minute`;
        const title = wrap(s.title, W - 4, 13, true);
        const tw = textW(title[title.length - 1], 13, true);
        text(sg, 2, y + 13, title, { size: 13, bold: true, cls: 'dgr-head' });
        y += (title.length - 1) * 13 * LH;
        if (2 + tw + 14 + textW(rateTxt, 12, true) <= W - 2) {
          text(sg, 2 + tw + 14, y + 13, rateTxt, { size: 12, bold: true, cls: 'dgr-rate-t', attrs: { 'data-rate': s.rate } });
          y += 20;
        } else {
          text(sg, 2, y + 13 + 13 * LH, rateTxt, { size: 12, bold: true, cls: 'dgr-rate-t', attrs: { 'data-rate': s.rate } });
          y += 20 + 12 * LH;
        }
        const sInfo = { key: s.key, rate: s.rate, mean: s.mean, lines: lines[si], boxes: [], shortest: null };
        // Which two complexes to box (afWpw): the most different in shape
        // (how much went through the pathway), on one line, not side by side.
        let pair = null;
        if (s.notes) {
          let best = -1;
          for (let i = 0; i < s.beats.length; i++)
            for (let j = i + 2; j < s.beats.length; j++) {
              const a = s.beats[i];
              const b = s.beats[j];
              const sameLine = lines[si].some(([l0, l1]) => a.q0 >= l0 + 0.05 && b.q1 <= l1 - 0.05);
              const clear = ![a, b].some((x) => x === s.shortest.a || x === s.shortest.b);
              const d = Math.abs(a.degree - b.degree);
              if (sameLine && clear && d > best) {
                best = d;
                pair = [a, b];
              }
            }
        }
        lines[si].forEach(([l0, l1], li) => {
          const lg = el('g', { class: 'dgr-paf-line', 'data-key': s.key, 'data-t0': l0, 'data-t1': l1 }, sg);
          const X = (t) => x0 + (t - l0) * pxs;
          const has = (b) => b.q0 >= l0 && b.q1 <= l1;
          // A lane above the strip for the shortest R-R interval.
          const sr = s.notes && has(s.shortest.a) && has(s.shortest.b) ? s.shortest : null;
          let laneTop = y;
          if (sr) {
            const len = ms(sr.s);
            const rate = Math.round(60 / sr.s);
            const xa = X(sr.a.r.t);
            const xb = X(sr.b.r.t);
            const lab = [`shortest R–R ${len} ms,`, `a rate of ${rate} per minute`];
            const one = [`shortest R–R ${len} ms, a rate of ${rate} per minute`];
            const txt = textW(one[0], 11.5, true) <= W - 8 ? one : lab;
            const tH = blockH(txt.length, 11.5);
            const yb = y + tH + 8; // bracket line
            const cx = (xa + xb) / 2;
            const wT = Math.max(...txt.map((t) => textW(t, 11.5, true)));
            const tx = Math.max(2 + wT / 2, Math.min(W - 2 - wT / 2, cx));
            text(lg, tx, y + 11, txt, { size: 11.5, bold: true, anchor: 'middle', cls: 'dgr-rr-t' });
            el('path', { d: `M${f1(xa)},${f1(yb + 5)}V${f1(yb)}H${f1(xb)}V${f1(yb + 5)}`, class: 'dgr-rr', 'data-t0': sr.a.r.t.toFixed(3), 'data-t1': sr.b.r.t.toFixed(3), 'data-ms': len }, lg);
            laneTop = yb + 6;
            sInfo.shortest = { t0: sr.a.r.t, t1: sr.b.r.t, ms: len, rate };
            info.rrGuides = true;
            // Guides from the bracket down to the two R waves (drawn after the paper).
            sInfo._guides = [xa, xb, yb + 5];
          }
          const top = laneTop;
          const Y = (v) => top + (v1 - v) * 10 * q;
          paper(lg, { x0, y0: top, w: (l1 - l0) * pxs, h: ph, q, gx: X(0), gy: Y(0) });
          const pts = tracePts(s.tr, X, Y, l0, l1);
          if (sr) {
            const [xa, xb, yg] = sInfo._guides;
            for (const [x, b] of [[xa, sr.a], [xb, sr.b]]) el('line', { x1: f1(x), x2: f1(x), y1: f1(yg), y2: f1(Y(b.r.v) - 3), class: 'dgr-rr-guide' }, lg);
            delete sInfo._guides;
          }
          el('path', { d: pathD(pts), class: 'dgr-trace' }, lg);
          const lb = tbox(x0 + 3, top + 12, ['II'], 11.5, 'start', true);
          el('rect', { x: f1(lb.x0 - 2), y: f1(lb.y0 - 1), width: f1(lb.x1 - lb.x0 + 4), height: f1(lb.y1 - lb.y0 + 2), class: 'dgr-knock' }, lg);
          text(lg, x0 + 3, top + 12, 'II', { size: 11.5, bold: true, cls: 'dgr-lead' });
          y = top + ph;
          // Two complexes of different shape, boxed, with one label under the strip.
          if (pair && pair.every(has)) {
            const boxes = pair.map((b) => {
              const r = range(s.tr, b.q0, b.q1);
              const bx = { x0: X(b.q0) - 3, x1: X(b.q1) + 3, y0: Math.max(top + 1, Y(r.hi) - 4), y1: Math.min(top + ph - 1, Y(r.lo) + 4) };
              el('rect', { x: f1(bx.x0), y: f1(bx.y0), width: f1(bx.x1 - bx.x0), height: f1(bx.y1 - bx.y0), rx: 3, class: 'dgr-shape-box', 'data-t0': b.q0.toFixed(3), 'data-t1': b.q1.toFixed(3), 'data-degree': b.degree }, lg);
              sInfo.boxes.push({ t0: b.q0, t1: b.q1, degree: b.degree, width: ms(b.q1 - b.q0) });
              return bx;
            });
            const txt = 'shape changes from beat to beat';
            const lines2 = textW(txt, 11.5, true) <= W - 8 ? [txt] : wrap(txt, W - 8, 11.5, true);
            const wT = Math.max(...lines2.map((t) => textW(t, 11.5, true)));
            const cx = (boxes[0].x0 + boxes[1].x1) / 2;
            const tx = Math.max(2 + wT / 2, Math.min(W - 2 - wT / 2, cx));
            const ty = y + 22;
            text(lg, tx, ty, lines2, { size: 11.5, bold: true, anchor: 'middle', cls: 'dgr-shape-t' });
            for (const bx of boxes) {
              const to = [(bx.x0 + bx.x1) / 2, bx.y1];
              const from = [Math.max(tx - wT / 2, Math.min(tx + wT / 2, to[0])), ty - 11.5 * 0.8 - 2];
              leader(lg, from, to, 'dgr-shape-leader');
            }
            y = ty + (lines2.length - 1) * 11.5 * LH + 4;
          }
          y += li < lines[si].length - 1 ? 10 : 6;
        });
        info.strips.push(sInfo);
      });
      return { height: y, info };
    },
  });
}
