// Static teaching diagrams drawn from the simulator, so they agree with the
// interactive figures:
//   intervalsDiagram      chapter 2, the intervals
//   infarctStagesDiagram  chapter 6, how an infarct changes with time
//   rateRulerDiagram      chapter 7, step 1: rate
//   earlyBeatsDiagram     chapter 4, premature beats and pauses
//   v1CompareDiagram      chapter 5, telling the bundle branch blocks apart
//   labelledBeatDiagram   chapter 1, one beat with its waves and the paper's scale
//   qrsNamingDiagram      chapter 1, naming the parts of the QRS
//
// Each figure is one SVG whose viewBox is as wide as its container (up to
// MAX_W), so one viewBox unit is one CSS pixel and the text keeps its size on
// a phone. It is redrawn when the container changes width. Labels are placed
// by a small collision checker: each label tries a list of positions and takes
// the first that is clear of the traces, the brackets and the other labels.

import { NORMAL_BEAT, RHYTHMS, buildBeat, buildStrip, leadDir, sampleBeat, traceFor } from './engine.js';
import { el, h, differenceRegions, regionsPath, refKey } from './widgets.js';
import { INJURY_PRESETS, injuryVector } from './ch6.js';

const MIN_W = 300;
const MAX_W = 760;
const DEFAULT_W = 700;
const STACK_BELOW = 640; // narrower than this, a strip shows a shorter stretch of time
const FS = 12; // label size, px
const LH = 1.22; // line height, em
const ms = (t) => Math.round(t * 1000);

// Rough width of a line of text. Generous, so that real fonts fit inside.
const textW = (s, size = FS, bold = false) => s.length * size * (bold ? 0.6 : 0.56);

// ---------------------------------------------------------------------------
// The figure: an island with one SVG and a caption, redrawn on resize.
// draw(svg, width, ctx) returns { height, info }.
// ---------------------------------------------------------------------------
function figure(root, cls, { label, caption, draw, after }) {
  root.classList.add('ecg-island', 'dtr', cls);
  const host = h('div', { className: 'dtr-host' }, root);
  if (after) after(root);
  h('p', { className: 'dtr-caption', textContent: caption }, root);
  const api = { svg: null, width: 0, issues: [], info: null };
  api.render = (avail) => {
    const w = Math.round(Math.min(MAX_W, Math.max(MIN_W, avail || DEFAULT_W)));
    if (w === api.width) return api;
    const svg = el('svg', { class: 'ecg-svg dtr-svg', role: 'img', 'aria-label': label });
    const ctx = { issues: [] };
    const { height, info } = draw(svg, w, ctx);
    svg.setAttribute('viewBox', `0 0 ${w} ${Math.ceil(height)}`);
    host.replaceChildren(svg);
    Object.assign(api, { svg, width: w, issues: ctx.issues, info });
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

// ---------------------------------------------------------------------------
// Traces
// ---------------------------------------------------------------------------

// One lead of a beat or strip: { t, v, dt }. Samples start at t = 0.
const lead = (samples, name) => ({ t: samples.t, v: traceFor(samples, leadDir(name)), dt: samples.t[1] - samples.t[0] });
const beatTrace = (beat, name, dt = 0.001) => ({ ...lead(sampleBeat(beat, dt), name), marks: beat.marks });
const valueAt = (tr, t) => tr.v[Math.min(tr.v.length - 1, Math.max(0, Math.round(t / tr.dt)))];

// The largest (sign +1) or most negative (sign -1) sample between t0 and t1.
function extreme(tr, t0, t1, sign) {
  let best = null;
  for (let i = Math.max(0, Math.ceil(t0 / tr.dt)); i < tr.v.length && i * tr.dt <= t1 + 1e-9; i++) {
    if (best === null || sign * tr.v[i] > sign * tr.v[best]) best = i;
  }
  return { t: best * tr.dt, v: tr.v[best] };
}

function tracePoints(tr, X, Y, t0, t1) {
  const out = [];
  const i0 = Math.max(0, Math.floor(t0 / tr.dt));
  const i1 = Math.min(tr.v.length - 1, Math.ceil(t1 / tr.dt));
  for (let i = i0; i <= i1; i++) out.push([X(i * tr.dt), Y(tr.v[i])]);
  return out;
}
const pathD = (pts) => 'M' + pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L');

// ECG paper: small squares 40 ms by 0.1 mV, large squares 200 ms by 0.5 mV.
// Lines sit at whole multiples from t = 0 and 0 mV, as on the strip itself.
function paper(parent, { x0, y0, w, h: ht, X, Y, t0, t1, v0, v1, small = true, hSmall = small }) {
  const g = el('g', { class: 'dtr-paper' }, parent);
  el('rect', { x: x0, y: y0, width: w, height: ht, class: 'dtr-sheet' }, g);
  const lines = [];
  for (let k = Math.ceil(t0 / 0.04 - 1e-6); k * 0.04 <= t1 + 1e-6; k++) {
    if (k % 5 && !small) continue;
    const x = X(k * 0.04);
    lines.push([k % 5 ? 'minor' : 'major', x, y0, x, y0 + ht]);
  }
  for (let k = Math.ceil(v0 / 0.1 - 1e-6); k * 0.1 <= v1 + 1e-6; k++) {
    if (k % 5 && !hSmall) continue;
    const y = Y(k * 0.1);
    lines.push([k === 0 ? 'base' : k % 5 ? 'minor' : 'major', x0, y, x0 + w, y]);
  }
  // Minor lines first, so the major ones are drawn over them.
  const order = { minor: 0, major: 1, base: 2 };
  lines.sort((a, b) => order[a[0]] - order[b[0]]);
  for (const [cls, x1, y1, x2, y2] of lines) el('line', { x1, y1, x2, y2, class: cls }, g);
  return g;
}

// ---------------------------------------------------------------------------
// Label placement
// ---------------------------------------------------------------------------

// Does segment (x1,y1)-(x2,y2) touch rectangle r? (Liang-Barsky clipping.)
function segHits(x1, y1, x2, y2, r) {
  let a = 0;
  let b = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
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
// Do two segments cross?
function segSeg(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}
const grow = (b, p) => ({ x0: b.x0 - p, y0: b.y0 - p, x1: b.x1 + p, y1: b.y1 + p });
const boxesMeet = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
function polyBox(pts) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

// The obstacles in one region of the figure.
function placer(bounds, issues) {
  const P = { bounds, boxes: [], polys: [], issues };
  P.addBox = (b, name) => P.boxes.push({ ...b, name });
  P.addPoly = (pts, name, kind = 'line') => P.polys.push({ pts, name, kind, box: polyBox(pts) });
  // What a box would collide with, or null.
  P.clash = (b, { pad = 2, ignore = [] } = {}) => {
    const B = P.bounds;
    if (b.x0 < B.x0 - 0.5 || b.y0 < B.y0 - 0.5 || b.x1 > B.x1 + 0.5 || b.y1 > B.y1 + 0.5) return 'edge';
    const r = grow(b, pad);
    for (const o of P.boxes) if (!ignore.includes(o.name) && boxesMeet(r, o)) return `label ${o.name}`;
    for (const poly of P.polys) {
      if (ignore.includes(poly.name) || !boxesMeet(r, grow(poly.box, 1))) continue;
      for (let i = 1; i < poly.pts.length; i++) {
        if (segHits(...poly.pts[i - 1], ...poly.pts[i], r)) return `${poly.kind} ${poly.name}`;
      }
    }
    return null;
  };
  // What a leader line would cross: labels, or any line other than at its
  // own end (it ends on the feature it points at).
  P.leaderClash = (a, b, own) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1) return null;
    const k = Math.max(0, (L - 5) / L);
    const end = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    const lb = polyBox([a, end]);
    for (const o of P.boxes) if (o.name !== own && segHits(...a, ...end, o)) return `label ${o.name}`;
    for (const poly of P.polys) {
      if (!boxesMeet(grow(lb, 1), grow(poly.box, 1))) continue;
      for (let i = 1; i < poly.pts.length; i++) if (segSeg(a, end, poly.pts[i - 1], poly.pts[i])) return `${poly.kind} ${poly.name}`;
    }
    return null;
  };
  return P;
}

// Candidate positions round a point: direction, then the box's alignment
// (ax, ay: 0 = box starts at the point, 0.5 = centred, 1 = ends there).
const DIRS = {
  C: [0, 0, 0.5, 0.5],
  N: [0, -1, 0.5, 1],
  S: [0, 1, 0.5, 0],
  E: [1, 0, 0, 0.5],
  W: [-1, 0, 1, 0.5],
  NE: [0.7, -0.7, 0, 1],
  NW: [-0.7, -0.7, 1, 1],
  SE: [0.7, 0.7, 0, 0],
  SW: [-0.7, 0.7, 1, 0],
};
function around(order = 'N S E W NE NW SE SW', dists = [5, 12, 22, 34, 48], shifts = [0]) {
  const out = [];
  for (const d of dists) {
    for (const k of order.split(' ')) {
      const [ux, uy, ax, ay] = DIRS[k];
      for (const s of shifts) out.push({ dx: ux * d + (uy ? s : 0), dy: uy * d + (uy ? 0 : s), ax, ay });
    }
  }
  return out;
}

// A text label, placed at the first clear candidate. With a leader it draws a
// line to the point (and a dot if asked). Returns the box.
function note(g, P, opts) {
  const { x, y, lines, name, size = FS, bold = false, cls = 'dtr-label', cands = around(), leader = true, dot = false } = opts;
  const w = Math.max(...lines.map((s) => textW(s, size, bold)));
  const ht = lines.length * size * LH;
  const boxAt = (c) => {
    const x0 = x + c.dx - c.ax * w;
    const y0 = y + c.dy - c.ay * ht;
    return { x0, y0, x1: x0 + w, y1: y0 + ht };
  };
  const tip = (b) => [Math.min(b.x1, Math.max(b.x0, x)), Math.min(b.y1, Math.max(b.y0, y))];
  const needLeader = (b) => leader && Math.hypot(tip(b)[0] - x, tip(b)[1] - y) > 7;
  let box = null;
  const why = new Set();
  for (const c of cands) {
    const b = boxAt(c);
    const hit = P.clash(b, opts);
    if (hit) {
      why.add(hit);
      continue;
    }
    if (needLeader(b)) {
      const lc = P.leaderClash(tip(b), [x, y], name);
      if (lc) {
        why.add(`leader: ${lc}`);
        continue;
      }
    }
    box = b;
    break;
  }
  if (!box) {
    box = boxAt(cands[0]);
    P.issues.push(`"${lines.join(' ')}" has no clear place (${[...why].join(', ')})`);
  }
  const gg = el('g', { class: `dtr-note ${opts.group || ''}` }, g);
  for (const [k, v] of Object.entries(opts.attrs || {})) gg.setAttribute(k, v);
  if (needLeader(box)) {
    const [tx, ty] = tip(box);
    const L = Math.hypot(tx - x, ty - y);
    const k = (L - 2.5) / L; // stop just short of the trace
    el('line', { x1: tx, y1: ty, x2: tx + (x - tx) * k, y2: ty + (y - ty) * k, class: 'dtr-leader' }, gg);
    P.addPoly([[tx, ty], [x, y]], `${name} leader`, 'leader');
  }
  if (dot) el('circle', { cx: x, cy: y, r: 2.6, class: 'dtr-dot' }, gg);
  if (opts.knock) el('rect', { x: box.x0 - 2, y: box.y0, width: w + 4, height: ht, class: 'dtr-knock' }, gg);
  textBlock(gg, box, lines, size, `${cls}${bold ? ' dtr-bold' : ''}`);
  P.addBox(box, name);
  return box;
}

function textBlock(parent, box, lines, size, cls, anchor = 'middle') {
  const x = anchor === 'middle' ? (box.x0 + box.x1) / 2 : anchor === 'start' ? box.x0 : box.x1;
  const t = el('text', { class: cls, 'text-anchor': anchor, style: `font-size:${size}px` }, parent);
  lines.forEach((s, i) => {
    const sp = el('tspan', { x, y: box.y0 + size * (0.93 + i * LH) }, t);
    sp.textContent = s;
  });
  return t;
}
// Plain text that is not placed (headings, keys). Returns its box.
function text(parent, x, y, s, { size = FS, cls = 'dtr-label', anchor = 'start', bold = false } = {}) {
  const w = textW(s, size, bold);
  const x0 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
  const box = { x0, y0: y, x1: x0 + w, y1: y + size * LH };
  textBlock(parent, box, [s], size, `${cls}${bold ? ' dtr-bold' : ''}`, anchor);
  return box;
}

// Split text into lines no wider than maxW.
function wrap(s, maxW, size = FS) {
  const out = [];
  let line = '';
  for (const word of s.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && textW(next, size) > maxW) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

// A bracket from x0 to x1 at height y, ends turned toward the trace
// (dir +1 = down, -1 = up). Checked against the trace polylines.
function bracket(g, P, { x0, x1, y, dir = 1, tick = 6, cls = '', name, attrs = {} }) {
  const gg = el('g', { class: `dtr-bracket ${cls}`, ...attrs }, g);
  const pts = [
    [x0, y + dir * tick],
    [x0, y],
    [x1, y],
    [x1, y + dir * tick],
  ];
  el('path', { d: pathD(pts) }, gg);
  for (const poly of P.polys) {
    if (poly.kind !== 'trace') continue;
    for (let i = 1; i < pts.length; i++) {
      const r = grow(polyBox([pts[i - 1], pts[i]]), 1.5);
      if (poly.pts.some((p, j) => j > 0 && segHits(...poly.pts[j - 1], ...p, r))) {
        P.issues.push(`bracket ${name} touches trace ${poly.name}`);
        i = pts.length;
        break;
      }
    }
  }
  P.addPoly(pts, name, 'bracket');
  return gg;
}
// A dotted guide from a bracket end to the trace.
function guide(g, P, x, y0, y1, name, cls = '') {
  el('line', { x1: x, x2: x, y1: y0, y2: y1, class: `dtr-guide ${cls}` }, g);
  P.addPoly(
    [
      [x, y0],
      [x, y1],
    ],
    name,
    'guide',
  );
}

// ---------------------------------------------------------------------------
// 1. The intervals (chapter 2)
// ---------------------------------------------------------------------------
export function intervalsDiagram(root) {
  const tr = beatTrace(NORMAL_BEAT, 'II');
  const m = tr.marks;
  const pEnd = m.pOn + 0.1; // the P wave lasts 100 ms (as in phaseAt)
  const pr = ms(m.qOn - m.pOn);
  const qrs = ms(m.qOff - m.qOn);
  const qt = ms(m.tOff - m.qOn);
  return figure(root, 'dtr-intervals', {
    label:
      `One normal beat in lead II, enlarged on ECG paper, with its waves and intervals marked. ` +
      `PR interval ${pr} ms (start of P to start of QRS, normal 120 to 200 ms), PR segment from the end of P to the start of QRS, ` +
      `QRS duration ${qrs} ms (normal under 120 ms), ST segment from the end of QRS to the start of T, ` +
      `QT interval ${qt} ms (start of QRS to end of T). One small square is 40 ms, one large square 200 ms.`,
    caption: `A normal beat in lead II from the simulator. In this beat the PR interval is ${pr} ms, the QRS ${qrs} ms and the QT interval ${qt} ms.`,
    draw(svg, W, ctx) {
      const pad = 8;
      const t0 = 0;
      const t1 = 0.7;
      const v0 = -0.5;
      const v1 = 1.5;
      const pw = W - 2 * pad;
      const pxs = pw / (t1 - t0);
      const sy = Math.max(13, Math.min(20, pxs * 0.04 * 0.55)); // px per 0.1 mV
      const top = 4;
      const ph = (v1 - v0) * 10 * sy;
      const X = (t) => pad + (t - t0) * pxs;
      const Y = (v) => top + (v1 - v) * 10 * sy;
      const P = placer({ x0: pad, y0: top, x1: pad + pw, y1: top + ph }, ctx.issues);
      paper(svg, { x0: pad, y0: top, w: pw, h: ph, X, Y, t0, t1, v0, v1 }).classList.add('strong');

      // One large and one small square, top left where the paper is empty.
      const sq = el('g', { class: 'dtr-squares' }, svg);
      el('rect', { x: X(0), y: Y(1.5), width: X(0.2) - X(0), height: Y(1.0) - Y(1.5), class: 'dtr-sq-large' }, sq);
      el('rect', { x: X(0), y: Y(1.5), width: X(0.04) - X(0), height: Y(1.4) - Y(1.5), class: 'dtr-sq-small' }, sq);

      // The two segments, picked out along the trace itself.
      const segs = el('g', { class: 'dtr-seg-hl' }, svg);
      for (const [a, b] of [
        [pEnd, m.qOn],
        [m.qOff, m.tOn],
      ]) {
        el('path', { d: pathD(tracePoints(tr, X, Y, a, b)) }, segs);
      }
      const pts = tracePoints(tr, X, Y, t0, t1);
      el('path', { d: pathD(pts), class: 'dtr-trace' }, svg);
      P.addPoly(pts, 'II', 'trace');

      const lay = el('g', { class: 'dtr-layer' }, svg);
      // Brackets: [name, from mark, to mark, height (mV), ticks, kind]
      const B = [
        ['PR interval', 'pOn', 'qOn', -0.15, -1, 'interval'],
        ['PR segment', 'pEnd', 'qOn', 0.3, 1, 'segment'],
        ['QRS duration', 'qOn', 'qOff', 1.22, 1, 'interval'],
        ['ST segment', 'qOff', 'tOn', -0.3, -1, 'segment'],
        ['QT interval', 'qOn', 'tOff', 1.42, 1, 'interval'],
      ];
      const markT = { ...m, pEnd };
      const at = {};
      for (const [name, a, b, v, dir, kind] of B) {
        const xa = X(markT[a]);
        const xb = X(markT[b]);
        const y = Y(v);
        for (const [x, t] of [
          [xa, markT[a]],
          [xb, markT[b]],
        ]) {
          const yt = Y(valueAt(tr, t));
          guide(lay, P, x, y + dir * 6, yt - dir * 3, `${name} guide`, kind);
        }
        bracket(lay, P, {
          x0: xa,
          x1: xb,
          y,
          dir,
          cls: kind,
          name,
          attrs: { 'data-name': name, 'data-from': a, 'data-to': b, 'data-t0': markT[a], 'data-t1': markT[b], 'data-x0': xa, 'data-x1': xb },
        });
        at[name] = { x: (xa + xb) / 2, xa, xb, y };
      }

      // The waves, nearest the trace first.
      const pk = {
        P: extreme(tr, m.pOn, pEnd, 1),
        Q: extreme(tr, m.qOn, m.qOn + 0.03, -1),
        R: extreme(tr, m.qOn, m.qOff, 1),
        S: extreme(tr, m.qOn + 0.05, m.qOff, -1),
        T: extreme(tr, m.tOn, m.tOff, 1),
      };
      const waveOrder = { P: 'N NW NE', Q: 'SE S SW E', R: 'E W NE NW', S: 'SW S W SE', T: 'N NE NW' };
      for (const [k, p] of Object.entries(pk)) {
        note(lay, P, {
          x: X(p.t),
          y: Y(p.v),
          lines: [k],
          name: k,
          bold: true,
          size: 14,
          cls: 'dtr-wave',
          cands: around(waveOrder[k], [4, 8, 14, 22]),
          attrs: { 'data-wave': k, 'data-t': p.t.toFixed(3), 'data-v': p.v.toFixed(3) },
        });
      }

      const shiftsL = [0, -8, -16, -24, -32, -42, -54, 8, 16];
      const lab = (name, lines, x, y, order, cls, extra = {}) =>
        note(lay, P, { x, y, lines, name: `${name} label`, cls: `dtr-label ${cls}`, leader: false, cands: around(order, [3, 6, 10], shiftsL), ...extra });
      lab('PR interval', ['PR interval', '120 to 200 ms'], at['PR interval'].x, at['PR interval'].y, 'S', 'interval');
      lab('PR segment', ['PR segment'], at['PR segment'].x, at['PR segment'].y, 'N', 'segment');
      lab('ST segment', ['ST segment'], at['ST segment'].x, at['ST segment'].y, 'S', 'segment');
      note(lay, P, {
        x: at['QRS duration'].xb,
        y: at['QRS duration'].y + 2,
        lines: ['QRS duration', 'under 120 ms'],
        name: 'QRS label',
        cls: 'dtr-label interval',
        leader: false,
        cands: around('E', [6, 10, 16], [0, 4, 8, -4]),
      });
      note(lay, P, {
        x: at['QT interval'].x,
        y: at['QT interval'].y,
        lines: ['QT interval'],
        name: 'QT label',
        cls: 'dtr-label interval',
        leader: false,
        knock: true,
        ignore: ['QT interval'],
        cands: [{ dx: 0, dy: 0, ax: 0.5, ay: 0.5 }],
      });
      // The squares.
      note(lay, P, {
        x: X(0.04),
        y: Y(1.5),
        lines: ['40 ms'],
        name: 'small square',
        cls: 'dtr-label sq',
        leader: false,
        cands: [{ dx: 4, dy: 1, ax: 0, ay: 0 }, { dx: 4, dy: 3, ax: 0, ay: 0 }],
      });
      note(lay, P, {
        x: X(0.1),
        y: Y(1.22),
        lines: ['200 ms'],
        name: 'large square',
        cls: 'dtr-label sq',
        leader: false,
        cands: [{ dx: 0, dy: 0, ax: 0.5, ay: 0.5 }, ...around('S N', [4, 8])],
      });

      // Key under the paper.
      const y = top + ph + 10;
      const height = keyRows(
        svg,
        [
          { sw: 'small', text: 'Small square: 40 ms' },
          { sw: 'large', text: 'Large square: 200 ms (5 small squares)' },
          { sw: 'interval', text: 'Interval: includes at least one wave' },
          { sw: 'segment', text: 'Segment: the flat line between two waves' },
        ],
        pad,
        y,
        W - pad,
      );
      return { height: y + height + 2, info: { X, Y, marks: markT, pk } };
    },
  });
}

// A key: swatch + text items, wrapped onto as many rows as needed.
function keyRows(svg, items, x0, y0, xMax) {
  const g = el('g', { class: 'dtr-key' }, svg);
  const rowH = 20;
  let x = x0;
  let y = y0;
  for (const it of items) {
    const w = 22 + 6 + textW(it.text, 12) + 18;
    if (x > x0 && x + w - 18 > xMax) {
      x = x0;
      y += rowH;
    }
    const sw = el('g', { class: `dtr-sw ${it.sw}` }, g);
    const cy = y + 8;
    if (it.sw === 'small') el('rect', { x: x + 6, y: cy - 5, width: 10, height: 10, class: 'dtr-sq-small' }, sw);
    else if (it.sw === 'large') el('rect', { x: x + 1, y: cy - 7, width: 20, height: 14, class: 'dtr-sq-large' }, sw);
    else if (it.sw === 'interval' || it.sw === 'segment') {
      el('path', { d: `M${x + 1},${cy + 5}V${cy}H${x + 21}V${cy + 5}`, class: `dtr-bracket-sw ${it.sw}` }, sw);
    }
    text(g, x + 28, y + 1, it.text, { size: 12, cls: 'dtr-key-text' });
    x += w;
  }
  return y + rowH - y0;
}

// ---------------------------------------------------------------------------
// Panels side by side, or stacked on a narrow screen.
// ---------------------------------------------------------------------------
// The text keeps its size whatever the width (one viewBox unit is one CSS
// pixel), so panels go side by side as soon as each is at least minPw wide.
function panelGrid(W, n, minPw) {
  const gap = 14;
  const cols = (W - gap * (n - 1)) / n >= minPw ? n : 1;
  const pw = (W - gap * (cols - 1)) / cols;
  return { cols, pw, gap, xOf: (i) => (i % cols) * (pw + gap), row: (i) => Math.floor(i / cols) };
}

// ---------------------------------------------------------------------------
// 2. How an infarct changes with time (chapter 6)
// ---------------------------------------------------------------------------
const STAGES = [
  {
    key: 'acute',
    title: 'Acute',
    time: 'minutes to hours',
    notes: [
      { name: 'ST', lines: ['ST elevation'], feature: 'st', expect: 'pos' },
      { name: 'T', lines: ['tall T wave'], feature: 'tPeak', expect: 'tall' },
    ],
  },
  {
    key: 'evolving',
    title: 'Evolving',
    time: 'hours to days',
    notes: [
      { name: 'Q', lines: ['Q wave', 'appears'], feature: 'q', expect: 'q' },
      { name: 'ST', lines: ['ST elevation', 'settling'], feature: 'st', expect: 'pos' },
      { name: 'T', lines: ['T wave inverts'], feature: 'tTrough', expect: 'neg' },
    ],
  },
  {
    key: 'old',
    title: 'Old',
    time: 'weeks onward',
    notes: [
      { name: 'Q', lines: ['Q wave', 'remains'], feature: 'q', expect: 'q' },
      { name: 'ST', lines: ['ST level'], feature: 'st', expect: 'level' },
      { name: 'T', lines: ['T wave may', 'recover'], feature: 'tPeak', expect: 'pos', order: 'S SE SW' },
    ],
  },
];
const INFARCT_LEAD = 'aVF';
const INFARCT_MIN_PW = 170; // panels side by side when each is at least this wide

export function infarctStagesDiagram(root) {
  const pre = INJURY_PRESETS.inferior;
  const v = injuryVector(pre.frontal, pre.tilt, pre.mag);
  const ref = beatTrace(NORMAL_BEAT, INFARCT_LEAD);
  const m = NORMAL_BEAT.marks;
  const tSt = m.qOff + 0.05; // middle of the ST segment
  const stages = STAGES.map((s) => {
    const tr = beatTrace(buildBeat({ injury: { v, stage: s.key } }), INFARCT_LEAD);
    const f = {
      q: extreme(tr, m.qOn, m.qOn + 0.04, -1),
      st: { t: tSt, v: valueAt(tr, tSt) },
      tPeak: extreme(tr, m.tOn, m.tOff, 1),
      tTrough: extreme(tr, m.tOn, m.tOff, -1),
    };
    return { ...s, tr, f };
  });
  return figure(root, 'dtr-infarct', {
    label:
      `Lead ${INFARCT_LEAD} facing an inferior infarct at three stages, each drawn over the normal beat. ` +
      'Acute (minutes to hours): ST elevation and a tall T wave. Evolving (hours to days): a Q wave appears, the ST elevation settles and the T wave inverts. ' +
      'Old (weeks onward): the Q wave remains, the ST segment is level and the T wave may recover.',
    caption: `Lead ${INFARCT_LEAD}, which faces the inferior wall, at each stage of an inferior infarct. The thin grey line is the normal beat.`,
    after: (r) => refKey(r).classList.add('dtr-refkey'),
    draw(svg, W, ctx) {
      const G = panelGrid(W, 3, INFARCT_MIN_PW);
      const t0 = 0.15;
      const t1 = 0.68;
      const v0 = -1.0;
      const v1 = 1.0;
      const pxs = G.pw / (t1 - t0);
      const pxmv = G.cols > 1 ? 118 : 104;
      const headH = 38;
      const plotH = (v1 - v0) * pxmv;
      const panelH = headH + plotH + 8;
      const info = [];
      stages.forEach((s, i) => {
        const ox = G.xOf(i);
        const oy = G.row(i) * panelH;
        const g = el('g', { class: `dtr-panel ${s.key}` }, svg);
        text(g, ox + 2, oy + 2, s.title, { size: 15, bold: true, cls: 'dtr-head' });
        text(g, ox + 2, oy + 20, s.time, { size: 12, cls: 'dtr-sub' });
        const top = oy + headH;
        const X = (t) => ox + (t - t0) * pxs;
        const Y = (vv) => top + (v1 - vv) * pxmv;
        paper(g, { x0: ox, y0: top, w: G.pw, h: plotH, X, Y, t0, t1, v0, v1, hSmall: false });
        // The difference from normal, shaded as in the interactive figures.
        const regs = differenceRegions(s.tr.t, s.tr.v, ref.v);
        // Cut to the panel's time window, so no sliver runs past its edge.
        const inside = ([t]) => t >= t0 && t <= t1;
        const clip = (polys) => polys.map((poly) => poly.filter(inside)).filter((poly) => poly.length > 2);
        el('path', { d: regionsPath(clip(regs.above), X, Y), class: 'shade above' }, g);
        el('path', { d: regionsPath(clip(regs.below), X, Y), class: 'shade below' }, g);
        const refPts = tracePoints(ref, X, Y, t0, t1);
        el('path', { d: pathD(refPts), class: 'dtr-ref' }, g);
        const pts = tracePoints(s.tr, X, Y, t0, t1);
        el('path', { d: pathD(pts), class: 'dtr-trace' }, g);
        text(g, ox + 6, top + 3, INFARCT_LEAD, { size: 12, bold: true, cls: 'dtr-lead' });
        const P = placer({ x0: ox, y0: top, x1: ox + G.pw, y1: top + plotH }, ctx.issues);
        P.addPoly(pts, s.key, 'trace');
        P.addPoly(refPts, `${s.key} normal`, 'trace');
        P.addBox({ x0: ox + 4, y0: top + 2, x1: ox + 30, y1: top + 18 }, 'lead name');
        const order = { q: 'SW W S SE', st: 'NE N E SE S NW', tPeak: 'N NE NW E', tTrough: 'S SE SW E' };
        const rank = { q: 0, tPeak: 1, tTrough: 1, st: 2 };
        for (const n of [...s.notes].sort((a, b) => rank[a.feature] - rank[b.feature])) {
          const p = s.f[n.feature];
          const dists = [10, 18, 28, 40, 54];
          note(g, P, {
            x: X(p.t),
            y: Y(p.v),
            lines: n.lines,
            name: `${s.key} ${n.name}`,
            dot: true,
            cls: 'dtr-label dtr-feature',
            cands: around(n.order || order[n.feature], dists, [0, -16, 16, -32, 32]),
            attrs: { 'data-feature': n.feature, 'data-expect': n.expect, 'data-stage': s.key, 'data-t': p.t.toFixed(3), 'data-v': p.v.toFixed(3) },
          });
        }
        info.push({ stage: s.key, f: s.f });
      });
      const rows = Math.ceil(stages.length / G.cols);
      return { height: rows * panelH - 6, info: { stages: info, ref, lead: INFARCT_LEAD } };
    },
  });
}

// ---------------------------------------------------------------------------
// 3. The rate ruler (chapter 7)
// ---------------------------------------------------------------------------
const RR = 0.8; // 75 a minute
const R0 = 0.4; // the first R peak, on a heavy line

// Time from the moment the ventricles fire to the R peak in lead II, found
// from the simulator to 0.1 ms.
function rPeakOffset() {
  const tr = beatTrace(NORMAL_BEAT, 'II', 0.0001);
  return Math.round((extreme(tr, tr.marks.qOn, tr.marks.qOff, 1).t - tr.marks.qNode) * 1e4) / 1e4;
}

export function rateRulerDiagram(root) {
  const off = rPeakOffset();
  const events = [];
  for (let k = 0; k < 3; k++) {
    const tV = R0 - off + k * RR;
    events.push({ tA: tV - 0.16, p: 'sinus', tV, link: 'av' });
  }
  const tr = lead(buildStrip(events, 2.4, { dt: 0.002 }), 'II');
  return figure(root, 'dtr-rate', {
    label:
      'A lead II strip of regular sinus rhythm at 75 a minute. The first R wave sits on a heavy line. ' +
      'The following heavy lines are labelled 300, 150, 100, 75, 60 and 50: the rate if the next R wave fell there. ' +
      'The next R wave falls on 75, four large squares later: 300 divided by 4 is 75.',
    caption: 'Count the large squares from one R wave to the next and divide 300 by that number. Here the gap is 4 large squares (800 ms), so the rate is 75 a minute.',
    draw(svg, W, ctx) {
      const pad = 6;
      const narrow = W < STACK_BELOW;
      const t0 = narrow ? 0.12 : 0;
      const t1 = narrow ? 1.72 : 2.4;
      const pw = W - 2 * pad;
      const pxs = pw / (t1 - t0);
      const pxmv = (0.2 * pxs) / 0.5; // square large squares
      const v0 = -0.4;
      const v1 = 1.3;
      const labelsH = 44;
      const top = labelsH;
      const ph = (v1 - v0) * pxmv;
      const X = (t) => pad + (t - t0) * pxs;
      const Y = (v) => top + (v1 - v) * pxmv;
      paper(svg, { x0: pad, y0: top, w: pw, h: ph, X, Y, t0, t1, v0, v1, small: 0.04 * pxs >= 8 });
      const g = el('g', { class: 'dtr-layer' }, svg);
      // The heavy lines from the first R onward.
      const rates = [300, 150, 100, 75, 60, 50];
      el('line', { x1: X(R0), x2: X(R0), y1: top - 6, y2: top + ph, class: 'dtr-heavy start' }, g);
      text(g, X(R0), top - 36, 'start', { size: 12, anchor: 'middle', cls: 'dtr-sub' });
      text(g, X(R0), top - 22, 'on an R', { size: 12, anchor: 'middle', cls: 'dtr-sub' });
      rates.forEach((r, j) => {
        const x = X(R0 + (j + 1) * 0.2);
        const hit = r === 75;
        el('line', { x1: x, x2: x, y1: top - 12, y2: top + ph, class: `dtr-heavy${hit ? ' hit' : ''}` }, g);
        const gg = el('g', { class: `dtr-rate-label${hit ? ' hit' : ''}`, 'data-rate': r, 'data-t': (R0 + (j + 1) * 0.2).toFixed(3) }, g);
        if (hit) el('rect', { x: x - 17, y: top - 33, width: 34, height: 20, rx: 4, class: 'dtr-hit-box' }, gg);
        text(gg, x, top - 31, String(r), { size: hit ? 14 : 13, anchor: 'middle', bold: true, cls: 'dtr-rate-num' });
      });
      const pts = tracePoints(tr, X, Y, t0, t1);
      el('path', { d: pathD(pts), class: 'dtr-trace' }, svg);
      text(svg, pad + 5, top + 3, 'II', { size: 12, bold: true, cls: 'dtr-lead' });
      // Under the strip: the four large squares, counted, then the sum.
      const y = top + ph + 4;
      const fg = el('g', { class: 'dtr-count' }, svg);
      for (let j = 0; j < 4; j++) {
        const a = X(R0 + j * 0.2);
        const b = X(R0 + (j + 1) * 0.2);
        el('rect', { x: a + 1, y, width: b - a - 2, height: 18, rx: 3, class: 'dtr-count-box' }, fg);
        text(fg, (a + b) / 2, y + 2, String(j + 1), { size: 12, anchor: 'middle', bold: true, cls: 'dtr-count-num' });
      }
      const by = y + 26;
      const P = placer({ x0: 0, y0: 0, x1: W, y1: by + 40 }, ctx.issues);
      bracket(fg, P, {
        x0: X(R0),
        x1: X(R0 + RR),
        y: by,
        dir: -1,
        cls: 'interval',
        name: 'R to R',
        attrs: { 'data-t0': R0, 'data-t1': R0 + RR },
      });
      const sum = narrow ? ['4 large squares:', '300 ÷ 4 = 75 a minute'] : ['4 large squares → 300 ÷ 4 = 75 a minute'];
      const tx = Math.min(W - pad - textW(sum[0], 13) / 2, Math.max(pad + textW(sum[sum.length - 1], 13) / 2, (X(R0) + X(R0 + RR)) / 2));
      sum.forEach((s, i) => text(fg, tx, by + 4 + i * 16, s, { size: 13, anchor: 'middle', bold: i === sum.length - 1 || sum.length === 1, cls: 'dtr-sum' }));
      // Where the R peaks really are, for the checks.
      const peaks = events.map((e) => extreme(tr, e.tV, e.tV + 0.09, 1).t);
      return { height: by + 4 + sum.length * 16 + 4, info: { X, events, peaks, off, window: [t0, t1] } };
    },
  });
}

// ---------------------------------------------------------------------------
// 4. Early beats and pauses (chapter 4)
// ---------------------------------------------------------------------------
const CYCLE = 0.86; // the sinus cycle used by RHYTHMS (s)
const ANCHOR = 0.04; // the ladder draws each atrial impulse 40 ms after it starts
const EARLY_SIDE_BY_SIDE = 640; // rows (a) and (b) side by side from this width
const r2 = (x) => Math.round(x * 100) / 100;

function earlyRow(key) {
  const { events } = RHYTHMS[key].make(6);
  const samples = buildStrip(events, 6, { dt: 0.002 });
  const tr = lead(samples, 'II');
  const atrial = events.filter((e) => e.tA != null).sort((a, b) => a.tA - b.tA);
  const early = events.find((e) => (key === 'pac' ? e.p === 'ectopic' : e.qrs === 'vent'));
  const before = events.filter((e) => e.link === 'av' && e.tV < early.tV).at(-1); // last normal beat before it
  const after = events.find((e) => e.link === 'av' && e.tV > early.tV); // first conducted beat after it
  return { key, events, tr, atrial, early, before, after };
}

export function earlyBeatsDiagram(root) {
  const rows = [earlyRow('pac'), earlyRow('pvc')];
  const [a, b] = rows;
  const facts = {
    pac: {
      cycle: r2(a.atrial[1].tA - a.atrial[0].tA),
      coupling: r2(a.early.tA - a.before.tA),
      afterEarly: r2(a.after.tA - a.early.tA),
      span: r2(a.after.tA - a.before.tA),
      spanRR: r2(a.after.tV - a.before.tV),
      afterEarlyRR: r2(a.after.tV - a.early.tV),
    },
    pvc: {
      cycle: r2(b.atrial[1].tA - b.atrial[0].tA),
      coupling: r2(b.early.tV - b.before.tV),
      span: r2(b.after.tA - b.before.tA),
      spanRR: r2(b.after.tV - b.before.tV),
      blockedP: b.events.find((e) => e.link === 'blocked').tA,
    },
  };
  const fmtS = (x) => `${x.toFixed(2)} s`;
  return figure(root, 'dtr-early', {
    label:
      'Two lead II strips, each with its ladder diagram. ' +
      `(a) A premature atrial beat: an early P of a different shape and a narrow QRS. The sinus node is reset, so the next P comes one sinus cycle (${ms(CYCLE)} ms) after the early P, ` +
      `and the interval across the premature beat, ${fmtS(facts.pac.span)}, is less than two cycles (${fmtS(2 * CYCLE)}). ` +
      '(b) A premature ventricular beat: a wide QRS with no P in front. The sinus P waves keep their schedule; the one just after the premature beat is not conducted. ' +
      `The interval across the premature beat is ${fmtS(facts.pvc.span)}, exactly two sinus cycles: a compensatory pause.`,
    caption: `Each calliper is one sinus cycle (${ms(CYCLE)} ms), set on the P waves at the same points as the atrial lines of the ladder.`,
    draw(svg, W, ctx) {
      const pad = 6;
      // Rows (a) and (b) side by side when each can have the short window;
      // one under the other otherwise.
      const gap = 16;
      const cols = W >= EARLY_SIDE_BY_SIDE ? 2 : 1;
      const cw = (W - gap * (cols - 1)) / cols;
      const narrow = cw < STACK_BELOW;
      const t0 = narrow ? 0.95 : 0.12;
      const t1 = narrow ? 4.45 : 5.3;
      const pw = cw - 2 * pad;
      const pxs = pw / (t1 - t0);
      const pxmv = Math.max(52, (0.2 * pxs) / 0.5);
      const inWin = (t) => t >= t0 + 0.02 && t <= t1 - 0.02;
      let bottom = 0;
      const info = { facts, rows: [] };

      for (const [ri, row] of rows.entries()) {
        const pac = row.key === 'pac';
        const ox = cols > 1 ? ri * (cw + gap) : 0;
        const L = ox + pad; // the row's left and right edges
        const R = ox + cw - pad;
        const X = (t) => L + (t - t0) * pxs;
        const xA = (e) => X(e.tA + ANCHOR);
        let y = cols > 1 ? 0 : bottom;
        const g = el('g', { class: `dtr-row ${row.key}` }, svg);
        // Heading.
        text(g, L, y + 2, pac ? '(a) Premature atrial beat' : '(b) Premature ventricular beat', { size: 14, bold: true, cls: 'dtr-head' });
        y += 22;
        // Side by side, row (b) has no "2 cycles" lane: line its strip up with (a)'s.
        if (cols > 1 && !pac) y += 28;
        const P = placer({ x0: L, y0: y, x1: R, y1: y + 1000 }, ctx.issues);
        const callipers = [];
        const lanes = el('g', { class: 'dtr-lanes' }, g);
        const B = row.before;
        const A2 = row.after;
        const xb = xA(B);
        const xa = xA(A2);
        // Lane 1 (and 2 in row a): the interval across the early beat.
        if (pac) {
          const two = X(B.tA + ANCHOR + 2 * CYCLE);
          const yG = y + 20;
          bracket(lanes, P, { x0: xb, x1: two, y: yG, dir: 1, cls: 'ghost', name: 'two cycles', attrs: { 'data-t0': B.tA, 'data-t1': B.tA + 2 * CYCLE } });
          note(lanes, P, {
            x: xb,
            y: yG,
            lines: [`2 cycles: ${fmtS(2 * CYCLE)}`],
            name: 'two label',
            cls: 'dtr-label dtr-muted',
            leader: false,
            cands: [{ dx: 4, dy: -4, ax: 0, ay: 1 }, { dx: -4, dy: -4, ax: 1, ay: 1 }, { dx: 40, dy: -4, ax: 0, ay: 1 }],
          });
          y += 28;
        }
        const yS = y + 20;
        bracket(lanes, P, {
          x0: xb,
          x1: xa,
          y: yS,
          dir: 1,
          cls: 'span',
          name: 'span',
          attrs: { 'data-t0': B.tA, 'data-t1': A2.tA, 'data-role': 'span' },
        });
        const spanText = pac
          ? [`${fmtS(facts.pac.span)}: less than 2 cycles`]
          : [`${fmtS(facts.pvc.span)}: exactly 2 cycles`];
        note(lanes, P, {
          x: xb,
          y: yS,
          lines: spanText,
          name: 'span label',
          cls: 'dtr-label dtr-span-text',
          leader: false,
          cands: [{ dx: 4, dy: -4, ax: 0, ay: 1 }, { dx: -4, dy: -4, ax: 1, ay: 1 }, { dx: 40, dy: -4, ax: 0, ay: 1 }],
        });
        y += 28;
        // Lane 3: callipers, one sinus cycle each, set on the P waves.
        const yC = y + 20;
        const anchors = row.atrial.map((e) => ({ e, x: xA(e), t: e.tA + ANCHOR }));
        const pairs = [];
        for (let i = 1; i < anchors.length; i++) {
          const p0 = anchors[i - 1];
          const p1 = anchors[i];
          const len = r2(p1.e.tA - p0.e.tA);
          if (!inWin(p0.t) || !inWin(p1.t)) continue;
          pairs.push({ p0, p1, len, cycle: Math.abs(len - CYCLE) < 1e-6 });
        }
        for (const { p0, p1, len, cycle } of pairs) {
          // Picked out: the cycle after the early P (a), the two cycles across the early beat (b).
          const emph = cycle && (pac ? p0.e === row.early : p0.e.tA >= B.tA - 1e-9 && p1.e.tA <= A2.tA + 1e-9);
          const cls = cycle ? `calliper${emph ? ' emph' : ''}` : 'calliper short';
          bracket(lanes, P, {
            x0: p0.x + 1.5,
            x1: p1.x - 1.5,
            y: yC,
            dir: 1,
            tick: 7,
            cls,
            name: `cal ${p0.t.toFixed(2)}`,
            attrs: { 'data-role': 'calliper', 'data-t0': p0.e.tA, 'data-t1': p1.e.tA, 'data-len': len, 'data-cycle': cycle },
          });
          callipers.push({ t0: p0.e.tA, t1: p1.e.tA, len, cycle, emph, x0: p0.x, x1: p1.x });
        }
        // Say what a calliper is on the first one, and on the picked-out ones.
        callipers.forEach((c, i) => {
          if (i > 0 && !c.emph) return;
          note(lanes, P, {
            x: (c.x0 + c.x1) / 2,
            y: yC,
            lines: [i === 0 ? `1 cycle, ${ms(CYCLE)} ms` : '1 cycle'],
            name: `cal label ${i}`,
            cls: `dtr-label dtr-cal-text${c.emph ? ' emph' : ''}`,
            leader: false,
            cands: around('N', [4], [0, 10, -10, 20, -20, 30, -30]),
          });
        });
        y += 32;

        // The strip.
        const v1 = 1.6;
        const v0 = pac ? -0.75 : -1.3;
        const top = y;
        const ph = (v1 - v0) * pxmv;
        const Y = (v) => top + (v1 - v) * pxmv;
        P.bounds = { x0: L, y0: top, x1: R, y1: top + ph };
        paper(g, { x0: L, y0: top, w: pw, h: ph, X, Y, t0, t1, v0, v1, small: false });
        // Guides from each calliper end down to its P wave and through the ladder.
        const guides = el('g', { class: 'dtr-guides' }, g);
        const pts = tracePoints(row.tr, X, Y, t0, t1);
        el('path', { d: pathD(pts), class: 'dtr-trace' }, g);
        P.addPoly(pts, row.key, 'trace');
        text(g, L + 5, top + 3, 'II', { size: 12, bold: true, cls: 'dtr-lead' });
        P.addBox({ x0: L + 3, y0: top + 2, x1: L + 24, y1: top + 18 }, 'lead');

        // Labels on the strip.
        const lay = el('g', { class: 'dtr-layer' }, g);
        const E = row.early;
        if (pac) {
          const pPeak = extreme(row.tr, E.tA, E.tA + 0.05, 1);
          note(lay, P, {
            x: X(pPeak.t),
            y: Y(pPeak.v),
            lines: ['early P, different shape'],
            name: 'early P',
            dot: true,
            cls: 'dtr-label dtr-early-label',
            cands: around('N', [50, 56, 62, 70, 80], [-30, 30, -45, 45, -60, 60, 0]),
            attrs: { 'data-feature': 'early P', 'data-t': pPeak.t.toFixed(3), 'data-v': pPeak.v.toFixed(3) },
          });
          // Pointed at the middle of the down-stroke, below the label above.
          const r = extreme(row.tr, E.tV, E.tV + 0.09, 1);
          let i = Math.round(r.t / row.tr.dt);
          while (row.tr.v[i] > 0.5) i++;
          note(lay, P, {
            x: X(i * row.tr.dt),
            y: Y(row.tr.v[i]),
            lines: ['narrow QRS'],
            name: 'early R',
            dot: true,
            cls: 'dtr-label dtr-early-label',
            cands: around('E SE NE S', [10, 16, 24, 34, 46]),
            attrs: { 'data-feature': 'early QRS', 'data-t': r.t.toFixed(3), 'data-v': r.v.toFixed(3) },
          });
        } else {
          const s = extreme(row.tr, E.tV, E.tV + 0.16, -1);
          note(lay, P, {
            x: X(s.t),
            y: Y(s.v),
            lines: ['early wide QRS,', 'no P in front'],
            name: 'early QRS',
            dot: true,
            cls: 'dtr-label dtr-early-label',
            cands: around('W SW E SE', [12, 22, 34, 48], [0, 10, -10]),
            attrs: { 'data-feature': 'early QRS', 'data-t': s.t.toFixed(3), 'data-v': s.v.toFixed(3) },
          });
          const bl = row.events.find((e) => e.link === 'blocked');
          const p = extreme(row.tr, bl.tA + 0.02, bl.tA + 0.08, 1);
          note(lay, P, {
            x: X(p.t),
            y: Y(p.v),
            lines: ['sinus P,', 'not conducted'],
            name: 'blocked P',
            dot: true,
            cls: 'dtr-label dtr-early-label',
            cands: around('NE N E', [22, 34, 46, 60], [0, 12, 24]),
            attrs: { 'data-feature': 'blocked P', 'data-t': p.t.toFixed(3), 'data-v': p.v.toFixed(3) },
          });
        }
        y = top + ph + 4;

        // The ladder.
        const lad = el('g', { class: 'dtr-ladder' }, g);
        const LA = y;
        const L1 = y + 18; // A / AV
        const L2 = y + 46; // AV / V
        const LB = y + 64;
        el('rect', { x: L, y: LA, width: pw, height: LB - LA, class: 'dtr-lad-bg' }, lad);
        el('rect', { x: L, y: L1, width: pw, height: L2 - L1, class: 'dtr-lad-av' }, lad);
        for (const yy of [L1, L2]) el('line', { x1: L, x2: R, y1: yy, y2: yy, class: 'dtr-lad-tier' }, lad);
        for (const [s, yy] of [
          ['A', LA + 2],
          ['AV', L1 + 7],
          ['V', L2 + 2],
        ]) {
          text(lad, L + 4, yy, s, { size: 11, bold: true, cls: 'dtr-lad-label' });
        }
        const ev = el('g', { class: 'dtr-lad-ev' }, lad);
        const seg = (x1, y1, x2, y2, cls = '') => el('line', { x1, y1, x2, y2, class: cls }, ev);
        const dotAt = (x, yy) => el('circle', { cx: x, cy: yy, r: 3, class: 'dtr-lad-dot' }, ev);
        const vTick = (tV) => seg(X(tV), L2, X(tV + 0.05), LB);
        const mid = (L1 + L2) / 2;
        for (const e of row.events) {
          const inside = (e.tA != null ? inWin(e.tA + ANCHOR) : true) && (e.tV != null ? inWin(e.tV) : true);
          if (!inside) continue;
          const x = e.tA != null ? xA(e) : null;
          if (x != null) {
            if (e.p === 'ectopic') {
              // Starts in the atrial muscle, spreads up to the sinus node and down.
              seg(x, LA, x, L1, 'ectopic');
              dotAt(x, (LA + L1) / 2);
            } else {
              seg(x, LA, x, L1);
              dotAt(x, LA + 3);
            }
          }
          if (e.link === 'av') {
            seg(x, L1, X(e.tV), L2);
            vTick(e.tV);
          } else if (e.link === 'blocked') {
            const xs = X(e.tA + 0.1);
            seg(x, L1, xs, mid);
            seg(xs - 5, mid, xs + 5, mid, 'stop');
          } else if (e.link === 'v') {
            const xs = X(e.tV + (0.05 * (LB - mid - 4)) / (LB - L2));
            seg(X(e.tV), LB, xs, mid + 4);
            seg(xs - 5, mid + 4, xs + 5, mid + 4, 'stop');
            dotAt(X(e.tV), LB - 3);
          }
        }
        // Guides: calliper ends to the P waves, continued in the atrial row.
        const used = new Set(callipers.flatMap((c) => [c.t0, c.t1]));
        for (const an of anchors) {
          if (!used.has(an.e.tA)) continue;
          const yp = Y(valueAt(row.tr, an.t));
          el('line', { x1: an.x, x2: an.x, y1: yC + 7, y2: yp - 6, class: 'dtr-guide' }, guides);
        }
        y = LB + 22;
        bottom = Math.max(bottom, y);
        info.rows.push({ key: row.key, callipers, span: { t0: B.tA, t1: A2.tA }, before: B, after: A2, early: E });
      }
      return { height: bottom - 12, info };
    },
  });
}

// ---------------------------------------------------------------------------
// 5. V1 in bundle branch block (chapter 5)
// ---------------------------------------------------------------------------
const V1_PANELS = [
  {
    key: 'normal',
    title: 'Normal',
    labels: [
      ['r', 'r', 1],
      ['S', 'S', -1],
    ],
    text: 'Small r, then deep S. The QRS ends back at the baseline.',
  },
  {
    key: 'rbbb',
    title: 'Right bundle branch block',
    labels: [
      ['r', 'r', 1],
      ['S', 'S', -1],
      ['R2', 'R′', 1],
    ],
    last: 'pos',
    text: 'Last part upright (R′): late vector points forward and right, toward the right ventricle.',
  },
  {
    key: 'lbbb',
    title: 'Left bundle branch block',
    labels: [['S', 'deep wide S', -1]],
    last: 'neg',
    text: 'Last part downward (deep wide S): late vector points backward and left, toward the left ventricle.',
  },
];
const LAST = 0.06; // the "last part" of the QRS that is shaded, s
const V1_MIN_PW = 160; // panels side by side when each is at least this wide

// Where each labelled deflection is, from the trace: r is the first upward
// peak, S the deepest point, R′ the upward peak after the S.
function v1Features(tr) {
  const m = tr.marks;
  const S = extreme(tr, m.qOn, m.qOff, -1);
  return {
    r: extreme(tr, m.qOn, S.t, 1),
    S,
    R2: extreme(tr, S.t, m.qOff, 1),
  };
}

export function v1CompareDiagram(root) {
  const panels = V1_PANELS.map((p) => {
    const tr = beatTrace(p.key === 'normal' ? NORMAL_BEAT : buildBeat({ qrs: p.key }), 'V1');
    return { ...p, tr, f: v1Features(tr), qrs: ms(tr.marks.qOff - tr.marks.qOn) };
  });
  return figure(root, 'dtr-v1', {
    label:
      'Lead V1 in three panels on the same scale: normal, right bundle branch block and left bundle branch block. ' +
      `Normal: small r and deep S, QRS ${panels[0].qrs} ms. ` +
      `Right bundle branch block: r, S, then an upright R′ at the end, QRS ${panels[1].qrs} ms; the last part is upright because the late vector points forward and right, toward the right ventricle. ` +
      `Left bundle branch block: a deep wide S, QRS ${panels[2].qrs} ms; the last part is downward because the late vector points backward and left, toward the left ventricle.`,
    caption: 'Lead V1 from the simulator, all three on the same scale. Look at the last part of the QRS: the shaded stretch at the end of each block.',
    draw(svg, W, ctx) {
      const G = panelGrid(W, 3, V1_MIN_PW);
      const t0 = 0.18;
      const t1 = 0.46;
      const v0 = -1.0;
      const v1 = 0.7;
      const pxs = G.pw / (t1 - t0);
      const pxmv = G.cols > 1 ? 120 : 110;
      const headH = 22;
      const lastLane = 20;
      const plotH = (v1 - v0) * pxmv;
      const tw = G.pw - 4;
      const descLines = panels.map((p) => wrap(p.text, tw, 12));
      const descH = Math.max(...descLines.map((l) => l.length)) * 12 * LH;
      const qrsLane = 30;
      const panelH = headH + lastLane + plotH + qrsLane + descH + 18;
      const info = [];
      panels.forEach((p, i) => {
        const ox = G.xOf(i);
        const oy = G.row(i) * panelH;
        const g = el('g', { class: `dtr-panel ${p.key}` }, svg);
        text(g, ox + 2, oy + 2, p.title, { size: 14, bold: true, cls: 'dtr-head' });
        const top = oy + headH + lastLane;
        const X = (t) => ox + (t - t0) * pxs;
        const Y = (v) => top + (v1 - v) * pxmv;
        const m = p.tr.marks;
        paper(g, { x0: ox, y0: top, w: G.pw, h: plotH, X, Y, t0, t1, v0, v1 });
        const P = placer({ x0: ox, y0: top, x1: ox + G.pw, y1: top + plotH }, ctx.issues);
        // The last part of the QRS: the area between trace and baseline.
        if (p.last) {
          const a = m.qOff - LAST;
          const pts = tracePoints(p.tr, X, Y, a, m.qOff);
          const d = `${pathD(pts)}L${X(m.qOff).toFixed(1)},${Y(0).toFixed(1)}L${X(a).toFixed(1)},${Y(0).toFixed(1)}Z`;
          el('path', { d, class: `dtr-last ${p.last}` }, g);
          const lp = placer({ x0: ox, y0: oy + headH, x1: ox + G.pw, y1: top }, ctx.issues);
          bracket(g, lp, { x0: X(a), x1: X(m.qOff), y: top - 8, dir: 1, tick: 4, cls: `last ${p.last}`, name: 'last part', attrs: { 'data-t0': a, 'data-t1': m.qOff } });
          note(g, lp, {
            x: X(m.qOff),
            y: top - 8,
            lines: ['last part'],
            name: 'last label',
            cls: `dtr-label dtr-last-text ${p.last}`,
            leader: false,
            cands: [...around('E', [4]), ...around('W', [X(m.qOff) - X(a) + 4])],
          });
        }
        const pts = tracePoints(p.tr, X, Y, t0, t1);
        el('path', { d: pathD(pts), class: 'dtr-trace' }, g);
        P.addPoly(pts, p.key, 'trace');
        text(g, ox + 6, top + 3, 'V1', { size: 12, bold: true, cls: 'dtr-lead' });
        P.addBox({ x0: ox + 4, y0: top + 2, x1: ox + 26, y1: top + 18 }, 'lead');
        for (const [k, s, sign] of p.labels) {
          const f = p.f[k];
          note(g, P, {
            x: X(f.t),
            y: Y(f.v),
            lines: [s],
            name: `${p.key} ${k}`,
            bold: s.length < 3,
            size: s.length < 3 ? 15 : 12,
            cls: 'dtr-wave',
            dot: s.length >= 3,
            cands: around(sign > 0 ? 'N NE NW E W' : 'S SE SW E W', [4, 8, 14, 22, 32]),
            attrs: { 'data-wave': s, 'data-sign': sign, 'data-t': f.t.toFixed(3), 'data-v': f.v.toFixed(3) },
          });
        }
        // QRS duration under the paper.
        const qy = top + plotH + 8;
        const qp = placer({ x0: ox, y0: qy - 6, x1: ox + G.pw, y1: qy + 26 }, ctx.issues);
        bracket(g, qp, {
          x0: X(m.qOn),
          x1: X(m.qOff),
          y: qy,
          dir: -1,
          tick: 5,
          cls: 'interval',
          name: 'QRS',
          attrs: { 'data-role': 'qrs', 'data-t0': m.qOn, 'data-t1': m.qOff },
        });
        text(g, (X(m.qOn) + X(m.qOff)) / 2, qy + 4, `QRS ${p.qrs} ms`, { size: 12, anchor: 'middle', bold: true, cls: 'dtr-label interval' });
        const dy = qy + qrsLane - 4;
        textBlock(g, { x0: ox + 2, y0: dy, x1: ox + G.pw, y1: dy + descH }, descLines[i], 12, `dtr-desc ${p.last || ''}`, 'start');
        info.push({ key: p.key, f: p.f, qrs: p.qrs, marks: m });
      });
      const rows = Math.ceil(panels.length / G.cols);
      return { height: rows * panelH - 10, info };
    },
  });
}

// ---------------------------------------------------------------------------
// 6. One labelled beat (chapter 1)
// ---------------------------------------------------------------------------
// The squares are drawn square here (one small square is 1 mm by 1 mm), so
// the scale mark really is ten small squares tall. The beat is placed BEAT_AT
// seconds in, after the scale mark; flat baseline fills the rest of the paper.
const BEAT_AT = 0.16;
const SCALE_AT = 0.04; // the 1 mV scale mark, on a grid line
const BEAT_SQ_MAX = 22; // px per small square, at most
const BEAT_SQUARES = 24; // small squares across the paper, at least

export function labelledBeatDiagram(root) {
  const beat = beatTrace(NORMAL_BEAT, 'II');
  const bm = beat.marks;
  return figure(root, 'dtr-beat', {
    label:
      'One normal beat in lead II on ECG paper. From left to right: the P wave, the QRS complex and the T wave, each labelled. ' +
      'The flat line between beats is labelled as the baseline. One small square is marked 40 ms and one large square 200 ms. ' +
      'A vertical scale mark ten small squares tall is labelled 10 mm = 1 mV.',
    caption: 'One beat in lead II. Time runs left to right; voltage is up and down.',
    draw(svg, W, ctx) {
      const pad = 8;
      const pw = W - 2 * pad;
      const q = Math.min(BEAT_SQ_MAX, pw / BEAT_SQUARES); // px per small square, both ways
      const pxs = q / 0.04;
      const pxmv = q / 0.1;
      const t0 = 0;
      const t1 = pw / pxs;
      const v0 = -0.4;
      const v1 = 1.5;
      const top = 4;
      const ph = (v1 - v0) * pxmv;
      const X = (t) => pad + (t - t0) * pxs;
      const Y = (v) => top + (v1 - v) * pxmv;

      // The beat, with flat baseline before and after it.
      const dt = beat.dt;
      const n = Math.round(t1 / dt) + 1;
      const n0 = Math.round(BEAT_AT / dt);
      const v = new Float64Array(n);
      for (let i = 0; i < n; i++) v[i] = i >= n0 && i - n0 < beat.v.length ? beat.v[i - n0] : 0;
      const tr = { v, dt };
      const m = Object.fromEntries(Object.entries(bm).map(([k, x]) => [k, x + BEAT_AT]));
      const pEnd = m.pOn + 0.1; // the P wave lasts 100 ms (as in phaseAt)

      const P = placer({ x0: pad, y0: top, x1: pad + pw, y1: top + ph }, ctx.issues);
      paper(svg, { x0: pad, y0: top, w: pw, h: ph, X, Y, t0, t1, v0, v1 }).classList.add('strong');
      // The baseline, picked out under the trace.
      el('line', { x1: pad, x2: pad + pw, y1: Y(0), y2: Y(0), class: 'dtr-baseline' }, svg);

      // One large square with one small square in its corner, top right of the beat, on grid lines.
      const ts = Math.ceil((m.qOn + 0.2) / 0.2 - 1e-6) * 0.2;
      const sq = el('g', { class: 'dtr-squares' }, svg);
      el('rect', { x: X(ts), y: Y(1.5), width: X(ts + 0.2) - X(ts), height: Y(1.0) - Y(1.5), class: 'dtr-sq-large', 'data-role': 'large square', 'data-t0': ts }, sq);
      el('rect', { x: X(ts), y: Y(1.5), width: X(ts + 0.04) - X(ts), height: Y(1.4) - Y(1.5), class: 'dtr-sq-small', 'data-role': 'small square', 'data-t0': ts }, sq);
      P.addBox({ x0: X(ts), y0: Y(1.5), x1: X(ts + 0.2), y1: Y(1.0) }, 'large square');

      // The 1 mV scale mark: a vertical bar with end ticks, ten small squares tall.
      const xs = X(SCALE_AT);
      const scale = el('g', { class: 'dtr-scale', 'data-v0': 0, 'data-v1': 1, 'data-y0': Y(0), 'data-y1': Y(1) }, svg);
      el('path', { d: `M${xs - 5},${Y(1)}H${xs + 5}M${xs},${Y(1)}V${Y(0)}M${xs - 5},${Y(0)}H${xs + 5}` }, scale);
      P.addPoly([[xs, Y(1)], [xs, Y(0)]], 'scale', 'line');

      const pts = tracePoints(tr, X, Y, t0, t1);
      el('path', { d: pathD(pts), class: 'dtr-trace' }, svg);
      P.addPoly(pts, 'II', 'trace');
      text(svg, X(t1) - 6, top + 3, 'II', { size: 12, bold: true, anchor: 'end', cls: 'dtr-lead' });
      P.addBox({ x0: X(t1) - 24, y0: top + 2, x1: X(t1) - 4, y1: top + 18 }, 'lead');

      const lay = el('g', { class: 'dtr-layer' }, svg);
      // The three waves: a bracket over each, its name above.
      const waves = [
        ['P', 'P wave', m.pOn, pEnd, 0.25],
        ['QRS', 'QRS complex', m.qOn, m.qOff, 1.22],
        ['T', 'T wave', m.tOn, m.tOff, 0.42],
      ];
      for (const [k, name, a, b, h] of waves) {
        const y = Y(h);
        bracket(lay, P, { x0: X(a), x1: X(b), y, dir: 1, cls: 'wave', name: `${k} bracket`, attrs: { 'data-wave': k, 'data-t0': a, 'data-t1': b } });
        note(lay, P, {
          x: (X(a) + X(b)) / 2,
          y,
          lines: [name],
          name: `${k} label`,
          bold: true,
          size: 13,
          cls: 'dtr-label dtr-wave-name',
          leader: false,
          cands: around('N', [3, 6], [0, 8, -8, 16, -16]),
        });
      }

      // The scale mark's label, beside the middle of the bar.
      note(lay, P, {
        x: xs,
        y: Y(0.5),
        lines: ['10 mm = 1 mV'],
        name: 'scale label',
        cls: 'dtr-label sq',
        leader: false,
        knock: true,
        cands: [{ dx: 7, dy: 0, ax: 0, ay: 0.5 }, { dx: 7, dy: -10, ax: 0, ay: 0.5 }, { dx: 7, dy: 10, ax: 0, ay: 0.5 }],
      });
      // The squares, as in the intervals figure.
      note(lay, P, {
        x: X(ts + 0.04),
        y: Y(1.5),
        lines: ['40 ms'],
        name: 'small square',
        cls: 'dtr-label sq',
        leader: false,
        ignore: ['large square'],
        cands: [{ dx: 4, dy: 1, ax: 0, ay: 0 }, { dx: 4, dy: 3, ax: 0, ay: 0 }],
      });
      note(lay, P, {
        x: X(ts + 0.1),
        y: Y(1.18),
        lines: ['200 ms'],
        name: 'large square label',
        cls: 'dtr-label sq',
        leader: false,
        ignore: ['large square'],
        cands: [{ dx: 0, dy: 0, ax: 0.5, ay: 0.5 }, ...around('S N', [4, 8])],
      });

      // The baseline's label: after the T wave if there is room, else before the P wave.
      const bw = textW('baseline');
      const after = X(t1) - X(m.tOff + 0.03) >= bw + 24;
      const tB = after ? (m.tOff + 0.03 + t1) / 2 : (SCALE_AT + m.pOn) / 2;
      note(lay, P, {
        x: X(tB),
        y: Y(0),
        lines: ['baseline'],
        name: 'baseline label',
        cls: 'dtr-label dtr-base-label',
        ignore: ['scale'],
        cands: around(after ? 'S SE SW' : 'SE S SW', [16, 22, 30], [0, 10, -10]),
        attrs: { 'data-feature': 'baseline', 'data-t': tB.toFixed(3) },
      });

      return { height: top + ph + 2, info: { X, Y, q, t1, beatAt: BEAT_AT, marks: m, squareAt: ts, tr } };
    },
  });
}

// ---------------------------------------------------------------------------
// 7. Naming the parts of the QRS (chapter 1)
// ---------------------------------------------------------------------------
// Schematic complexes, not simulator traces. x runs 0 to 1 across the panel;
// y is the height of the deflection, 1 = a tall wave. Each label sits at a
// corner of the polyline.
const QRS_SHAPES = [
  {
    key: 'qR',
    name: 'qR',
    desc: 'a small q, then a tall R',
    pts: [[0, 0], [0.3, 0], [0.37, -0.18], [0.5, 1], [0.62, 0], [1, 0]],
    labels: [['q', 2, -1], ['R', 3, 1]],
  },
  {
    key: 'rS',
    name: 'rS',
    desc: 'a small r, then a deep S',
    pts: [[0, 0], [0.28, 0], [0.36, 0.3], [0.5, -1], [0.63, 0], [1, 0]],
    labels: [['r', 2, 1], ['S', 3, -1]],
  },
  {
    key: 'rSR',
    name: 'rSR′',
    desc: 'a small r, an S, then a second, taller upward wave R′',
    pts: [[0, 0], [0.2, 0], [0.28, 0.34], [0.4, -0.55], [0.55, 0.9], [0.68, 0], [1, 0]],
    labels: [['r', 2, 1], ['S', 3, -1], ['R′', 4, 1]],
  },
  {
    key: 'QS',
    name: 'QS',
    desc: 'a single downward wave',
    pts: [[0, 0], [0.32, 0], [0.47, -1], [0.62, 0], [1, 0]],
    labels: [['QS', 2, -1]],
  },
];
const QRS_MIN_PW = 130; // four panels in a row when each is at least this wide; else two by two

export function qrsNamingDiagram(root) {
  return figure(root, 'dtr-qrs', {
    label:
      'Four schematic QRS complexes, each deflection labelled with its letter. ' +
      QRS_SHAPES.map((s) => `${s.name}: ${s.desc}.`).join(' '),
    caption: 'Upward is R. Downward before an R is Q; downward after an R is S. Lower case means small. A second upward wave is R′.',
    draw(svg, W, ctx) {
      const gap = 14;
      const cols = (W - gap * 3) / 4 >= QRS_MIN_PW ? 4 : 2;
      const pw = (W - gap * (cols - 1)) / cols;
      const amp = 46; // px for a deflection of 1
      const lab = 24; // room for the letters above and below
      const nameH = 26;
      const plotH = 2 * (amp + lab);
      const panelH = plotH + nameH;
      const rowGap = 12;
      const info = [];
      QRS_SHAPES.forEach((s, i) => {
        const ox = (i % cols) * (pw + gap);
        const oy = Math.floor(i / cols) * (panelH + rowGap);
        const g = el('g', { class: `dtr-panel dtr-qrs-panel ${s.key}`, 'data-shape': s.key }, svg);
        el('rect', { x: ox + 0.5, y: oy + 0.5, width: pw - 1, height: plotH - 1, rx: 4, class: 'dtr-qrs-box' }, g);
        const base = oy + plotH / 2;
        const X = (x) => ox + 10 + x * (pw - 20);
        const Y = (y) => base - y * amp;
        el('line', { x1: ox + 4, x2: ox + pw - 4, y1: base, y2: base, class: 'dtr-qrs-base' }, g);
        const pts = s.pts.map(([x, y]) => [X(x), Y(y)]);
        el('path', { d: pathD(pts), class: 'dtr-trace dtr-qrs-line' }, g);
        const P = placer({ x0: ox, y0: oy, x1: ox + pw, y1: oy + plotH }, ctx.issues);
        P.addPoly(pts, s.key, 'trace');
        for (const [letter, k, sign] of s.labels) {
          const [x, y] = pts[k];
          note(g, P, {
            x,
            y,
            lines: [letter],
            name: `${s.key} ${letter}`,
            bold: true,
            size: 15,
            cls: 'dtr-wave',
            leader: false,
            cands: around(sign > 0 ? 'N NE NW' : 'S SE SW', [4, 8, 12], [0, 6, -6]),
            attrs: { 'data-wave': letter, 'data-sign': sign },
          });
        }
        text(g, ox + pw / 2, oy + plotH + 5, s.name, { size: 15, bold: true, anchor: 'middle', cls: 'dtr-head dtr-qrs-name' });
        info.push({ key: s.key, name: s.name, pts, base, ox, oy, pw });
      });
      const rows = Math.ceil(QRS_SHAPES.length / cols);
      return { height: rows * panelH + (rows - 1) * rowGap, info: { cols, panels: info } };
    },
  });
}
