// More static teaching diagrams:
//   vectorDefinitionDiagram  chapter 1, the cardiac vector
//   stMeasureDiagram         chapter 6, how much ST elevation counts
//   methodMapDiagram         the reading method: where each step looks
//   wideQrsTreeDiagram       the reading method: a wide QRS complex
//   timingChartDiagram       chapter 2, the ECG beside the valves and the squeeze
//   tWaveSignsDiagram        chapter 6, T-wave signs of a blocked artery
//   stLookalikesDiagram      chapter 6, causes of ST elevation side by side
//   brugadaDiagram           the Brugada pattern beside its look-alikes
//
// Each figure is one SVG whose viewBox is as wide as its container (260 to
// 760 px), so one viewBox unit is one CSS pixel and text keeps its size on a
// phone; it is redrawn when the container changes width. Traces from the
// simulator are read from engine.js when the figure is drawn, so they follow
// any change to the engine's timings. Hand-drawn traces (marked so in their
// captions) are given as points on the millimetre grid of ECG paper.

import { NORMAL_BEAT, RHYTHMS, buildBeat, buildStrip, leadDir, mechanicsAt, qtFactor, sampleBeat, traceFor } from './engine.js';
import { el, h } from './widgets.js';

const MIN_W = 260;
const MAX_W = 760;
const DEFAULT_W = 700;
const FS = 12; // label size, px
const LH = 1.22; // line height, em
const f1 = (v) => (Math.round(v * 10) / 10).toString();

// Rough width of a line of text: generous, so real fonts fit inside.
const textW = (s, size = FS, bold = false) => s.length * size * (bold ? 0.6 : 0.56);

// A block of text, one tspan per line, each with its own x and y.
function text(parent, x, y, s, { size = FS, cls = '', anchor = 'start', bold = false, lh = LH, attrs = {} } = {}) {
  const lines = Array.isArray(s) ? s : [s];
  const t = el(
    'text',
    { x: f1(x), y: f1(y), 'text-anchor': anchor, class: `dgx-t ${cls}${bold ? ' dgx-b' : ''}`.trim(), style: `font-size:${size}px`, ...attrs },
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
// Geometry for placing things: boxes { x0, y0, x1, y1 }.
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
const circBox = (c, r) => ({ x0: c[0] - r, x1: c[0] + r, y0: c[1] - r, y1: c[1] + r });

// Things already drawn, for labels and badges to keep clear of.
function placer(bounds) {
  const boxes = [];
  const polys = [];
  return {
    box(b) {
      boxes.push(b);
    },
    poly(p) {
      polys.push(p);
    },
    free(b, pad = 2) {
      if (bounds && (b.x0 < bounds.x0 || b.x1 > bounds.x1 || b.y0 < bounds.y0 || b.y1 > bounds.y1)) return false;
      const g = grow(b, pad);
      return !boxes.some((o) => meet(g, o)) && !polys.some((p) => polyHits(p, g));
    },
  };
}

// ---------------------------------------------------------------------------
// The figure: an island with one SVG, an optional legend and a caption,
// redrawn when its container changes width. draw(svg, W) returns
// { height, info }.
// ---------------------------------------------------------------------------
function figure(root, cls, { label, caption, draw, after }) {
  root.classList.add('ecg-island', 'dgx', cls);
  const host = h('div', { className: 'dgx-host' }, root);
  if (after) after(root);
  h('p', { className: 'dgx-caption', textContent: caption }, root);
  const api = { svg: null, width: 0, info: null };
  api.render = (avail) => {
    const w = Math.round(Math.min(MAX_W, Math.max(MIN_W, avail || DEFAULT_W)));
    if (w === api.width) return api;
    const svg = el('svg', { class: 'ecg-svg dgx-svg', role: 'img', 'aria-label': label });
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

// A numbered list under a figure: [{ n, title, text }].
function legend(root, items, { cls = '', head = '' } = {}) {
  const box = h('div', { className: `dgx-legend ${cls}`.trim() }, root);
  if (head) h('p', { className: 'dgx-legend-head', textContent: head }, box);
  const ul = h('ul', { className: 'dgx-list' }, box);
  for (const it of items) {
    const li = h('li', {}, ul);
    h('span', { className: 'dgx-num', textContent: String(it.n) }, li);
    const span = h('span', {}, li);
    h('strong', { textContent: it.title }, span);
    span.appendChild(document.createTextNode ? document.createTextNode(`: ${it.text}`) : h('span', { textContent: `: ${it.text}` }));
  }
  return box;
}

// A leader: a line ending in a dot on the thing it names.
function leader(parent, from, to, cls = '') {
  const g = el('g', { class: `dgx-leader ${cls}`.trim() }, parent);
  el('line', { x1: f1(from[0]), y1: f1(from[1]), x2: f1(to[0]), y2: f1(to[1]) }, g);
  el('circle', { cx: f1(to[0]), cy: f1(to[1]), r: 1.9, class: 'dgx-tip' }, g);
  return g;
}

// A numbered badge at p, with a stub from its edge to `to` (if given).
const BADGE_R = 9;
function badge(parent, p, n, { to = null, r = BADGE_R, cls = '', attrs = {} } = {}) {
  const g = el('g', { class: `dgx-badge ${cls}`.trim(), 'data-n': n, ...attrs }, parent);
  if (to && dist(p, to) - r > 2) {
    const k = r / dist(p, to);
    leader(g, [p[0] + (to[0] - p[0]) * k, p[1] + (to[1] - p[1]) * k], to).setAttribute('data-for', n);
  }
  el('circle', { cx: f1(p[0]), cy: f1(p[1]), r, class: 'dgx-badge-c' }, g);
  text(g, p[0], p[1] + 11 * 0.36, String(n), { size: 11.5, anchor: 'middle', cls: 'dgx-badge-num', bold: true });
  return g;
}
// The first place around `to` (at the given offsets) where a badge is clear.
function placeBadge(P, to, offsets, r = BADGE_R) {
  for (const [dx, dy] of offsets) {
    const c = [to[0] + dx, to[1] + dy];
    const b = circBox(c, r);
    if (!P.free(b, 2)) continue;
    // The stub must not cross anything either (it may touch its target).
    const L = dist(c, to);
    if (L > r + 2) {
      const e = [to[0] + ((c[0] - to[0]) * 3) / L, to[1] + ((c[1] - to[1]) * 3) / L];
      const s = [c[0] + ((to[0] - c[0]) * r) / L, c[1] + ((to[1] - c[1]) * r) / L];
      const lb = { x0: Math.min(s[0], e[0]), x1: Math.max(s[0], e[0]), y0: Math.min(s[1], e[1]), y1: Math.max(s[1], e[1]) };
      if (lb.x1 - lb.x0 > 0.5 || lb.y1 - lb.y0 > 0.5) {
        // Sample the stub as small boxes.
        let ok = true;
        for (let k = 0; k <= 8 && ok; k++) {
          const u = k / 8;
          const q = [s[0] + (e[0] - s[0]) * u, s[1] + (e[1] - s[1]) * u];
          if (!P.free({ x0: q[0] - 0.5, x1: q[0] + 0.5, y0: q[1] - 0.5, y1: q[1] + 0.5 }, 0.5)) ok = false;
        }
        if (!ok) continue;
      }
    }
    P.box(b);
    return c;
  }
  return null;
}
// Offsets on rings around a point, in a given order of directions.
function ring(dirs, dists) {
  const D = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0], NE: [0.71, -0.71], NW: [-0.71, -0.71], SE: [0.71, 0.71], SW: [-0.71, 0.71] };
  const out = [];
  for (const d of dists) for (const k of dirs.split(' ')) out.push([D[k][0] * d, D[k][1] * d]);
  return out;
}

// ---------------------------------------------------------------------------
// ECG paper and traces
// ---------------------------------------------------------------------------

// Paper: small squares q px (40 ms by 0.1 mV), large squares every five.
// Grid lines are counted from (gx, gy), the point at 0 ms and 0 mV.
function paper(parent, { x0, y0, w, h: ht, q, gx = x0, gy = null, base = true }) {
  const g = el('g', { class: 'dgx-paper' }, parent);
  el('rect', { x: f1(x0), y: f1(y0), width: f1(w), height: f1(ht), class: 'dgx-sheet' }, g);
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
  // Fine squares only where they are at least 3 px apart; where even the
  // large squares are crowded (under 8 px), only every fifth large one.
  const coarse = 5 * q < 8;
  for (const [cls, x1, y1, x2, y2] of lines) {
    if (cls === 'minor' && q < 3) continue;
    if (coarse && cls === 'major' && Math.abs(Math.round((x1 === x2 ? x1 - gx : y1 - oy) / q)) % 25) continue;
    el('line', { x1: f1(x1), y1: f1(y1), x2: f1(x2), y2: f1(y2), class: cls }, g);
  }
  return g;
}

// One lead of a beat from the engine: { t, v, dt, marks }.
function beatLead(beat, name, dt = 0.001) {
  const s = sampleBeat(beat, dt);
  return { t: s.t, v: traceFor(s, leadDir(name)), dt, marks: beat.marks };
}
const leadOf = (samples, name) => ({ t: samples.t, v: traceFor(samples, leadDir(name)), dt: samples.t[1] - samples.t[0] });
function tracePts(tr, X, Y, t0, t1) {
  const out = [];
  const i0 = Math.max(0, Math.floor(t0 / tr.dt + 1e-9));
  const i1 = Math.min(tr.v.length - 1, Math.ceil(t1 / tr.dt - 1e-9));
  for (let i = i0; i <= i1; i++) out.push([X(i * tr.dt), Y(tr.v[i])]);
  return out;
}
const valueAt = (tr, t) => tr.v[Math.min(tr.v.length - 1, Math.max(0, Math.round(t / tr.dt)))];
function extreme(tr, t0, t1, sign) {
  let best = null;
  for (let i = Math.max(0, Math.ceil(t0 / tr.dt)); i < tr.v.length && i * tr.dt <= t1 + 1e-9; i++) {
    if (best === null || sign * tr.v[i] > sign * tr.v[best]) best = i;
  }
  return { t: best * tr.dt, v: tr.v[best] };
}

// A hand-drawn trace: points [x, y] in millimetres of paper (x: 1 mm = 40 ms,
// y: 1 mm = 0.1 mV). The curve passes through every point, as one smooth
// curve that never overshoots (monotone cubic). A point with a third element
// 'k' is a turning point of the QRS complex. Where the trace turns back there
// (the tip of an R or S wave, a high take-off) the curve is level at the
// point, so each stroke of the QRS eases out of one tip and into the next, and
// the tips are slightly rounded, as on a recorded trace; heights are exact.
// Where it only bends (the QRS onset, the J point) it leaves along the gentler
// side, so the QRS runs smoothly into the ST segment.
function drawnPts(spec, step = 0.08) {
  const n = spec.length;
  const x = spec.map((p) => p[0]);
  const y = spec.map((p) => p[1]);
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  const m = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    const turn = d[i - 1] * d[i] <= 0;
    if (spec[i][2] === 'k') m[i] = turn ? 0 : Math.abs(d[i - 1]) < Math.abs(d[i]) ? d[i - 1] : d[i];
    else m[i] = turn ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  }
  const out = [[x[0], y[0]]];
  for (let i = 0; i < n - 1; i++) {
    const hx = x[i + 1] - x[i];
    // Finer steps on the steep strokes of the QRS.
    const k = Math.max(2, Math.ceil(hx / step), Math.ceil(Math.abs(y[i + 1] - y[i]) / (4 * step)));
    for (let j = 1; j <= k; j++) {
      const u = j / k;
      const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
      const h10 = u ** 3 - 2 * u ** 2 + u;
      const h01 = -2 * u ** 3 + 3 * u ** 2;
      const h11 = u ** 3 - u ** 2;
      out.push([x[i] + u * hx, h00 * y[i] + h10 * hx * m[i] + h01 * y[i + 1] + h11 * hx * m[i + 1]]);
    }
  }
  return out;
}

// A panel of paper with a hand-drawn trace. Panel spans mm x from mx0 to mx1
// and mm y from my0 (bottom) to my1 (top); q px per mm.
function drawnPanel(g, { x, y, q, mx0, mx1, my0, my1, spec, lead = '', cls = '' }) {
  const w = (mx1 - mx0) * q;
  const ht = (my1 - my0) * q;
  const X = (mx) => x + (mx - mx0) * q;
  const Y = (my) => y + (my1 - my) * q;
  paper(g, { x0: x, y0: y, w, h: ht, q, gx: X(0), gy: Y(0) });
  // Only the stretch of the trace that is on this panel's paper.
  const pts = drawnPts(spec)
    .filter(([a]) => a >= mx0 - 1e-6 && a <= mx1 + 1e-6)
    .map(([a, b]) => [X(a), Y(b)]);
  el('path', { d: pathD(pts), class: `dgx-trace ${cls}`.trim() }, g);
  if (lead) {
    const lb = tbox(x + 4, y + 13, [lead], 11.5, 'start', true);
    el('rect', { x: f1(lb.x0 - 2), y: f1(lb.y0 - 1), width: f1(lb.x1 - lb.x0 + 4), height: f1(lb.y1 - lb.y0 + 2), class: 'dgx-knock' }, g);
    text(g, x + 4, y + 13, lead, { size: 11.5, bold: true, cls: 'dgx-lead' });
  }
  return { X, Y, pts, w, h: ht, box: { x0: x, y0: y, x1: x + w, y1: y + ht } };
}

// Rows of panels: each panel has a width in units; as many as fit go in a
// row, and a unit is as wide as the narrowest row allows (at most uMax).
function packRows(W, units, gap, minUnit, uMax) {
  // Try putting everything in one row, then two rows, and so on.
  for (let perRow = units.length; perRow >= 1; perRow--) {
    const rows = [];
    let cur = [];
    let curU = 0;
    for (let i = 0; i < units.length; i++) {
      // Keep the order; start a new row when the count is reached.
      if (cur.length && (cur.length >= perRow || curU + units[i] > Math.max(...units) * perRow)) {
        rows.push(cur);
        cur = [];
        curU = 0;
      }
      cur.push(i);
      curU += units[i];
    }
    if (cur.length) rows.push(cur);
    const u = Math.min(uMax, ...rows.map((r) => (W - gap * (r.length - 1)) / r.reduce((s, i) => s + units[i], 0)));
    if (u >= minUnit || perRow === 1) return { rows, u };
  }
  return null;
}

// An arrow from a to b, its head drawn as a triangle.
function arrowLine(parent, a, b, cls = '', head = 10, hw = 5.5) {
  const g = el('g', { class: `dgx-arrow ${cls}`.trim() }, parent);
  const L = dist(a, b);
  const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const base = [b[0] - u[0] * head, b[1] - u[1] * head];
  el('line', { x1: f1(a[0]), y1: f1(a[1]), x2: f1(base[0] + u[0]), y2: f1(base[1] + u[1]) }, g);
  const p = [b, [base[0] - u[1] * hw, base[1] + u[0] * hw], [base[0] + u[1] * hw, base[1] - u[0] * hw]];
  el('polygon', { points: p.map((q) => `${f1(q[0])},${f1(q[1])}`).join(' ') }, g);
  return g;
}

// ---------------------------------------------------------------------------
// 1. The cardiac vector (chapter 1)
// ---------------------------------------------------------------------------
// A strip of muscle with a wave of depolarisation part-way along it. The
// strip is drawn as a rounded band; `frac` of it (from the left) is
// depolarised. Returns the strip's box and the wavefront's x.
function muscleStrip(g, x, y, w, ht, frac, cls = '') {
  const r = Math.min(10, ht / 3);
  const bx = x + w * frac;
  const sg = el('g', { class: `dgx-strip ${cls}`.trim(), 'data-frac': f1(frac) }, g);
  el('rect', { x: f1(x), y: f1(y), width: f1(w), height: f1(ht), rx: r, class: 'dgx-rest' }, sg);
  if (frac > 0) {
    // The depolarised part: the left end of the rounded band.
    const clipW = Math.max(0, bx - x);
    const d =
      frac >= 1
        ? null
        : `M${f1(x + r)},${f1(y)}H${f1(bx)}V${f1(y + ht)}H${f1(x + r)}A${r},${r} 0 0 1 ${f1(x)},${f1(y + ht - r)}V${f1(y + r)}A${r},${r} 0 0 1 ${f1(x + r)},${f1(y)}Z`;
    if (d && clipW > r) el('path', { d, class: 'dgx-dep' }, sg);
    else el('rect', { x: f1(x), y: f1(y), width: f1(w), height: f1(ht), rx: r, class: 'dgx-dep' }, sg);
  }
  el('rect', { x: f1(x), y: f1(y), width: f1(w), height: f1(ht), rx: r, class: 'dgx-strip-edge' }, sg);
  return { box: { x0: x, y0: y, x1: x + w, y1: y + ht }, bx };
}

const VEC_SIDE_BY_SIDE = 600;

export function vectorDefinitionDiagram(root) {
  return figure(root, 'dgx-vector', {
    label:
      'Left: a strip of heart muscle with a wave of depolarisation part-way along it. The left part is depolarised, the right part ' +
      'not yet depolarised, and the boundary between them is the wavefront. One arrow, the vector, points from the depolarised part ' +
      'into the rest. Its direction is the way the wave is travelling; its length is how much muscle is depolarising now. Right: the ' +
      'same strip at rest (no vector), with the wave part-way (a vector), and fully depolarised (no vector): no difference in voltage, no vector.',
    caption: 'The vector exists only while a wave is passing: where one part of the muscle is depolarised and the next is not.',
    draw(svg, W) {
      const side = W >= VEC_SIDE_BY_SIDE;
      const gap = side ? 28 : 0;
      const lw = side ? Math.round((W - gap) * 0.56) : W;
      const rw = side ? W - gap - lw : W;
      const info = {};

      // --- Left: the definition -------------------------------------------
      const L = el('g', { class: 'dgx-vec-def' }, svg);
      let y = 2;
      const headL = wrap('A wave of depolarisation passing along muscle', lw - 4, 12.5, true);
      text(L, 2, y + 12.5 * 0.9, headL, { size: 12.5, bold: true, cls: 'dgx-head' });
      y += blockH(headL.length, 12.5) + 10;
      const sx = 2;
      const sw = lw - 4;
      const frac = 0.52;
      const bx = sx + sw * frac;
      const depLines = wrap('depolarised', bx - sx - 12, FS, true);
      const restLines = wrap('not yet depolarised', sx + sw - bx - 12, FS, true);
      const rows = Math.max(depLines.length, restLines.length);
      const sh = 16 + rows * FS * LH + 30;
      const strip = muscleStrip(L, sx, y, sw, sh, frac, 'main');
      text(L, (sx + bx) / 2, y + 18, depLines, { anchor: 'middle', bold: true, cls: 'dgx-dep-t' });
      text(L, (bx + sx + sw) / 2, y + 18, restLines, { anchor: 'middle', bold: true, cls: 'dgx-rest-t' });
      // The wavefront: a dashed line across the strip at the boundary.
      el('line', { x1: f1(bx), x2: f1(bx), y1: f1(y - 4), y2: f1(y + sh + 8), class: 'dgx-front' }, L);
      // The vector: one arrow across the wavefront, from depolarised into the rest.
      const ay = y + 16 + rows * FS * LH + 10;
      const aLen = Math.min(120, sw * 0.42);
      const a0 = [bx - aLen * 0.45, ay];
      const a1 = [bx + aLen * 0.55, ay];
      arrowLine(L, a0, a1, 'dgx-vec', 11, 6);
      const vecRight = a1[0] + 6 + textW('vector', FS, true) <= sx + sw - 4;
      if (vecRight) text(L, a1[0] + 6, ay + 4, 'vector', { bold: true, cls: 'dgx-vec-t' });
      else text(L, a0[0] - 6, ay + 4, 'vector', { bold: true, anchor: 'end', cls: 'dgx-vec-t' });
      text(L, bx, y + sh + 22, 'wavefront', { anchor: 'middle', bold: true, cls: 'dgx-front-t' });
      y += sh + 22 + 16;
      // The two rules.
      const ruleLines = [];
      for (const s of ['direction: the way the wave is travelling', 'length: how much muscle is depolarising now']) {
        const ls = wrap(s, sw - 14, FS);
        ruleLines.push(ls);
      }
      for (const ls of ruleLines) {
        el('circle', { cx: f1(sx + 4), cy: f1(y - 4), r: 2.2, class: 'dgx-dot' }, L);
        text(L, sx + 12, y, ls, { cls: 'dgx-rule' });
        y += blockH(ls.length) + 6;
      }
      const leftH = y;
      info.left = { strip: strip.box, wavefront: bx, arrow: [a0, a1] };

      // --- Right: three moments -------------------------------------------
      const ox = side ? lw + gap : 0;
      const oy = side ? 0 : leftH + 14;
      const R = el('g', { class: 'dgx-vec-states' }, svg);
      if (side) el('line', { x1: f1(lw + gap / 2), x2: f1(lw + gap / 2), y1: 4, y2: f1(leftH - 4), class: 'dgx-divider' }, svg);
      else el('line', { x1: 2, x2: f1(W - 2), y1: f1(leftH + 5), y2: f1(leftH + 5), class: 'dgx-divider' }, svg);
      let ry = oy + 2;
      const headR = wrap('Three moments in the same strip', rw - 4, 12.5, true);
      text(R, ox + 2, ry + 12.5 * 0.9, headR, { size: 12.5, bold: true, cls: 'dgx-head' });
      ry += blockH(headR.length, 12.5) + 10;
      const states = [
        { name: 'at rest', frac: 0, note: 'no vector' },
        { name: 'wave part-way', frac: 0.5, note: null },
        { name: 'fully depolarised', frac: 1, note: 'no vector' },
      ];
      const msh = 30;
      info.states = [];
      for (const s of states) {
        text(R, ox + 2, ry + 11, s.name, { size: FS, bold: true, cls: 'dgx-state' });
        ry += 17;
        const st = muscleStrip(R, ox + 2, ry, rw - 4, msh, s.frac, 'mini');
        if (s.note) text(R, ox + 2 + (rw - 4) / 2, ry + msh / 2 + 4, s.note, { anchor: 'middle', cls: 'dgx-none-t' });
        else {
          el('line', { x1: f1(st.bx), x2: f1(st.bx), y1: f1(ry - 3), y2: f1(ry + msh + 3), class: 'dgx-front' }, R);
          const l = Math.min(70, (rw - 4) * 0.34);
          arrowLine(R, [st.bx - l * 0.45, ry + msh / 2], [st.bx + l * 0.55, ry + msh / 2], 'dgx-vec', 9, 5);
        }
        info.states.push({ name: s.name, frac: s.frac, vector: !s.note });
        ry += msh + 12;
      }
      const capLines = wrap('No difference in voltage, no vector', rw - 4, FS, true);
      text(R, ox + 2, ry + 10, capLines, { bold: true, cls: 'dgx-rule-b' });
      ry += blockH(capLines.length) + 6;
      return { height: Math.max(leftH, ry) + 4, info: { ...info, side } };
    },
  });
}

// ---------------------------------------------------------------------------
// 2. How much ST elevation counts (chapter 6)
// ---------------------------------------------------------------------------
// One drawn beat with the ST segment raised 2 mm at the end of the QRS.
const ST_J = 7.8; // mm: the end of the QRS complex (J point)
const ST_RISE = 2; // mm at the J point
const ST_BEAT = [
  [0, 0],
  [2.4, 0],
  [3.0, 0.9],
  [3.6, 1.4],
  [4.2, 0.9],
  [4.8, 0],
  [5.6, 0, 'k'],
  [5.95, -1, 'k'],
  [6.75, 11.5, 'k'],
  [7.45, -2.2, 'k'],
  [ST_J, ST_RISE, 'k'],
  [9.0, 2.9],
  [10.2, 4.2],
  [11.2, 5.6],
  [11.9, 6.3],
  [12.4, 6.4],
  [13.0, 5.6],
  [13.8, 3.2],
  [14.6, 0.9],
  [15.3, 0.1],
  [15.8, 0],
  [18.6, 0],
];
const ST_RULES = [
  { group: 'Most leads', bars: [{ who: 'two neighbouring leads', mm: 1 }], line: 'Most leads: 1 mm in two neighbouring leads' },
  {
    group: 'V2 and V3',
    bars: [
      { who: 'men aged 40 and over', mm: 2 },
      { who: 'men under 40', mm: 2.5 },
      { who: 'women', mm: 1.5 },
    ],
    line: 'V2 and V3: 2 mm in men aged 40 and over; 2.5 mm in men under 40; 1.5 mm in women',
  },
];

export function stMeasureDiagram(root) {
  return figure(root, 'dgx-stm', {
    label:
      'One enlarged beat on ECG paper with the ST segment raised. The baseline is the flat line before the P wave, carried on as a ' +
      'dashed line. At the end of the QRS complex, the J point, a calliper from the baseline up to the ST segment reads 2 mm, which is ' +
      '0.2 mV. Below, the amounts that count: ' +
      ST_RULES.map((r) => r.line).join('. ') +
      '.',
    caption: 'Measure at the end of the QRS complex, from the baseline before the P wave. Drawn example, not from the simulator.',
    draw(svg, W) {
      const mx0 = 0;
      const mx1 = 18.6;
      const my0 = -4;
      const my1 = 13;
      const q = Math.min(26, (W - 4) / (mx1 - mx0));
      const px = (W - (mx1 - mx0) * q) / 2;
      const g = el('g', { class: 'dgx-stm-beat' }, svg);
      const P = drawnPanel(g, { x: px, y: 2, q, mx0, mx1, my0, my1, spec: ST_BEAT });
      const { X, Y } = P;
      const pl = placer({ x0: px + 2, y0: 4, x1: px + P.w - 2, y1: 2 + P.h - 2 });
      pl.poly(P.pts);
      // The baseline: solid along the flat stretch before the P wave, then dashed on.
      const b = el('g', { class: 'dgx-baseline' }, g);
      el('line', { x1: f1(X(0)), x2: f1(X(2.2)), y1: f1(Y(0)), y2: f1(Y(0)), class: 'dgx-base-solid' }, b);
      el('line', { x1: f1(X(2.2)), x2: f1(X(ST_J + 4.5)), y1: f1(Y(0)), y2: f1(Y(0)), class: 'dgx-base-dash' }, b);
      pl.box({ x0: X(0), x1: X(ST_J + 4.5), y0: Y(0) - 1.5, y1: Y(0) + 1.5 });
      // The calliper at the J point, from the baseline up to the ST segment.
      const cx = X(ST_J);
      const cg = el('g', { class: 'dgx-calliper', 'data-mm': ST_RISE, 'data-x': f1(cx), 'data-y0': f1(Y(0)), 'data-y1': f1(Y(ST_RISE)) }, g);
      el('path', { d: `M${f1(cx - 5)},${f1(Y(0))}H${f1(cx + 5)}M${f1(cx)},${f1(Y(0))}V${f1(Y(ST_RISE))}M${f1(cx - 5)},${f1(Y(ST_RISE))}H${f1(cx + 5)}` }, cg);
      pl.box({ x0: cx - 6, x1: cx + 6, y0: Y(ST_RISE) - 1, y1: Y(0) + 1 });
      // Labels, each tried in a few places, first clear wins.
      const labels = [];
      const put = (name, cands, cls) => {
        for (const c of cands) {
          const bx = tbox(c.x, c.y, c.lines, FS, c.anchor, true);
          if (!pl.free(bx, 2)) continue;
          pl.box(bx);
          text(g, c.x, c.y, c.lines, { anchor: c.anchor, bold: true, cls, attrs: { 'data-label': name } });
          if (c.to) leader(g, c.from, c.to);
          labels.push({ name, box: bx, to: c.to });
          return true;
        }
        labels.push({ name, missing: true });
        return false;
      };
      // "2 mm = 0.2 mV": beside the calliper, under the ST segment.
      const midY = (Y(0) + Y(ST_RISE)) / 2 + 4;
      const calLines = textW('2 mm = 0.2 mV', FS, true) < X(13.6) - cx - 10 ? ['2 mm = 0.2 mV'] : ['2 mm =', '0.2 mV'];
      put(
        'calliper',
        [
          { x: cx + 8, y: midY - (calLines.length - 1) * 7, lines: calLines, anchor: 'start' },
          { x: cx + 8, y: Y(0) + 15, lines: ['2 mm = 0.2 mV'], anchor: 'start' },
          { x: cx + 8, y: Y(-1.2) + 4, lines: ['2 mm = 0.2 mV'], anchor: 'start' },
        ],
        'dgx-cal-t',
      );
      // The J point: a label with a leader to the corner at the end of the QRS.
      const jp = [X(ST_J), Y(ST_RISE)];
      const jLines = W < 420 ? ['end of the QRS complex', '(J point)'] : ['end of the QRS complex (J point)'];
      const jW = Math.max(...jLines.map((l) => textW(l, FS, true)));
      const jc = [];
      // Above the J point, higher than the T wave, with a leader straight down.
      for (const v of [8.6, 9.6, 10.6, 7.8]) {
        for (const dx of [-14, -4, -30]) {
          const lx = Math.min(px + P.w - 4 - jW, Math.max(px + 4, jp[0] + dx));
          const ly = Y(v) - (jLines.length - 1) * FS * LH;
          const box = tbox(lx, ly, jLines, FS, 'start', true);
          const from = [jp[0] + 1, box.y1 + 2];
          const to = [jp[0] + 1, jp[1] - 2.5];
          if (polyHits(P.pts, { x0: from[0] - 0.5, x1: from[0] + 0.5, y0: from[1], y1: to[1] - 3 })) continue;
          jc.push({ x: lx, y: ly, lines: jLines, anchor: 'start', from, to });
        }
      }
      put('j', jc, 'dgx-j-t');
      // The baseline, named over its flat stretch before the P wave.
      const bLines = W < 420 ? ['baseline'] : ['baseline (before the P wave)'];
      put(
        'baseline',
        [
          { x: X(0.3), y: Y(0) - 8, lines: bLines, anchor: 'start' },
          { x: X(0.3), y: Y(0) + 16, lines: bLines, anchor: 'start' },
          { x: X(0.3), y: Y(0) - 8, lines: ['baseline'], anchor: 'start' },
          { x: X(0.3), y: Y(0) + 16, lines: ['baseline'], anchor: 'start' },
        ],
        'dgx-base-t',
      );
      let y = 2 + P.h + 16;

      // --- The amounts that count ---------------------------------------
      const T = el('g', { class: 'dgx-stm-rules' }, svg);
      const head = wrap('How much ST elevation counts, at the J point', W - 4, 12.5, true);
      text(T, 2, y + 11, head, { size: 12.5, bold: true, cls: 'dgx-head' });
      y += blockH(head.length, 12.5) + 8;
      // Bars on a millimetre scale, 0 to 3 mm.
      const narrow = W < 480;
      const labW = narrow ? 0 : Math.min(250, Math.max(...ST_RULES.flatMap((r) => r.bars.map((b2) => textW(b2.who, FS)))) + 16);
      const bx0 = narrow ? 8 : 2 + labW;
      const unit = Math.min(60, (W - bx0 - 70) / 3); // px per mm of elevation
      const bars = [];
      for (const r of ST_RULES) {
        text(T, 2, y + 11, `${r.group}:`, { bold: true, cls: 'dgx-group' });
        y += 18;
        for (const b2 of r.bars) {
          if (narrow) {
            text(T, bx0, y + 11, wrap(b2.who, W - bx0 - 4, FS), { cls: 'dgx-who' });
            y += 16;
          } else text(T, bx0 - 10, y + 12, b2.who, { anchor: 'end', cls: 'dgx-who' });
          const bw = b2.mm * unit;
          el('rect', { x: f1(bx0), y: f1(y + 2), width: f1(bw), height: 13, rx: 2, class: 'dgx-bar', 'data-mm': b2.mm }, T);
          text(T, bx0 + bw + 6, y + 13, `${b2.mm} mm`, { bold: true, cls: 'dgx-bar-t' });
          bars.push({ group: r.group, who: b2.who, mm: b2.mm, w: bw });
          y += 21;
        }
        y += 4;
      }
      // The scale under the bars.
      const sg = el('g', { class: 'dgx-scale' }, T);
      el('line', { x1: f1(bx0), x2: f1(bx0 + 3 * unit), y1: f1(y), y2: f1(y) }, sg);
      for (let k = 0; k <= 6; k++) {
        const x = bx0 + (k / 2) * unit;
        el('line', { x1: f1(x), x2: f1(x), y1: f1(y), y2: f1(y + (k % 2 ? 3 : 5)) }, sg);
        if (k % 2 === 0) text(sg, x, y + 17, `${k / 2}`, { size: 11, anchor: 'middle', cls: 'dgx-tick' });
      }
      text(sg, bx0 + 3 * unit + 10, y + 17, 'mm', { size: 11, cls: 'dgx-tick' });
      y += 24;
      return { height: y, info: { q, J: jp, base: Y(0), labels, bars, unit } };
    },
  });
}

// ---------------------------------------------------------------------------
// 3. The reading method: where each step looks
// ---------------------------------------------------------------------------
const METHOD_STEPS = [
  { n: 1, title: 'Rate', text: 'how fast, and regular?' },
  { n: 2, title: 'Rhythm', text: 'where do the beats start?' },
  { n: 3, title: 'Axis', text: 'which way does the QRS vector point?' },
  { n: 4, title: 'PR interval', text: 'how long to reach the ventricles?' },
  { n: 5, title: 'QRS', text: 'activated through the conduction system? Q waves?' },
  { n: 6, title: 'ST segment and T wave', text: 'is there an ST vector? T waves and QT normal?' },
  { n: 7, title: 'Synthesis', text: 'one explanation that fits everything' },
];
const LAYOUT_12 = [
  ['I', 'aVR', 'V1', 'V4'],
  ['II', 'aVL', 'V2', 'V5'],
  ['III', 'aVF', 'V3', 'V6'],
];
// On a narrow screen: two columns of six, limb leads then chest leads, so
// each lead is twice the size; the rhythm strip then shows 5 s.
const LAYOUT_NARROW = [
  ['I', 'V1'],
  ['II', 'V2'],
  ['III', 'V3'],
  ['aVR', 'V4'],
  ['aVL', 'V5'],
  ['aVF', 'V6'],
];
const MAP_NARROW = 450;
const ECG_SECONDS = 10;

// A normal 12-lead ECG from the engine: 10 s of sinus rhythm.
function normalTwelve() {
  const make = RHYTHMS.sinus.make(ECG_SECONDS);
  const events = make.events.filter((e) => e.tV != null);
  const s = buildStrip(make.events, ECG_SECONDS, { dt: 0.004 });
  // Strip beats follow the rate: the engine scales the time from the QRS to
  // the end of the T wave by qtFactor(RR) and narrows the T wave by its
  // square root, RR being the gap from the QRS before (the next, for the first).
  const m = NORMAL_BEAT.marks;
  const tVs = events.map((e) => e.tV);
  const beats = events.map((e, i) => {
    const rr = i > 0 ? tVs[i] - tVs[i - 1] : tVs.length > 1 ? tVs[1] - tVs[0] : NORMAL_BEAT.duration;
    const f = +qtFactor(rr).toFixed(3);
    const tOff = e.tV + f * (m.tOff - m.qNode);
    return {
      tA: e.tA,
      tV: e.tV,
      qOn: e.tV + (m.qOn - m.qNode),
      qOff: e.tV + (m.qOff - m.qNode),
      tOn: tOff - Math.sqrt(f) * (m.tOff - m.tOn),
      tOff,
    };
  });
  return { s, beats };
}

export function methodMapDiagram(root) {
  return figure(root, 'dgx-map', {
    label:
      'A normal 12-lead ECG in the standard layout of three rows and four columns, with a 10-second lead II rhythm strip beneath. ' +
      'Seven numbered badges show where each step of the reading method looks: 1 rate, the distance from one R wave to the next on ' +
      'the rhythm strip; 2 rhythm, the P waves in lead II; 3 axis, leads I and aVF; 4 the PR interval, marked on the strip; 5 the QRS, ' +
      'its width marked on the strip and its shape in V1; 6 the ST segment and T wave, shaded lightly in every lead, badge on V2 and V3; ' +
      '7 synthesis, beside the whole ECG.',
    caption: 'Each step looks at a different part of the same ECG. A normal ECG from the simulator.',
    after: (r) => legend(r, METHOD_STEPS, { head: 'The seven steps' }),
    draw(svg, W) {
      const { s, beats } = normalTwelve();
      const narrow = W < MAP_NARROW;
      const layout = narrow ? LAYOUT_NARROW : LAYOUT_12;
      const right = 30; // room for step 7 beside the whole
      const gw = W - 4 - right;
      const gx = 2;
      const cellT = ECG_SECONDS / 4; // each lead shows 2.5 s
      const span = layout[0].length * cellT; // the seconds across the paper
      const pxs = gw / span; // px per second
      const q = pxs * 0.04; // px per small square
      const mv = q * 10; // px per mV
      const tX = (t) => gx + t * pxs;
      const labelBand = 14;
      // Each row of the grid is as tall as its biggest waves.
      const rowR = layout.map((row) => {
        let hi = 0.2;
        let lo = -0.2;
        row.forEach((name, c) => {
          const tr = leadOf(s, name);
          for (let i = Math.floor((c * cellT) / tr.dt); i <= Math.min(tr.v.length - 1, ((c + 1) * cellT) / tr.dt); i++) {
            hi = Math.max(hi, tr.v[i]);
            lo = Math.min(lo, tr.v[i]);
          }
        });
        return { hi: hi + 0.08, lo: lo - 0.08 };
      });
      const II = leadOf(s, 'II');
      const stripV = II.v.slice(0, Math.round(span / II.dt) + 1);
      const stripR = { hi: Math.max(...stripV) + 0.08, lo: Math.min(...stripV) - 0.08 };
      const stripTop = 26; // room above the R waves for the R-to-R bracket
      const stripBottom = 40; // room below for the PR and QRS brackets
      // On a narrow screen the waves are small, so the rows are spaced out to
      // leave room for the badges between them.
      const rowGap = W < 560 && !narrow ? 22 : narrow ? 6 : 0;
      let y = 4 + (W < 560 ? 16 : 0);
      const rows = rowR.map((r, i) => {
        if (i) y += rowGap;
        const top = y;
        const base = top + labelBand + r.hi * mv;
        y = base - r.lo * mv;
        return { top, base, bottom: y };
      });
      const gridBottom = y;
      const sTop = gridBottom + 6 + rowGap;
      const sBase = sTop + stripTop + labelBand + stripR.hi * mv;
      const sBottom = sBase - stripR.lo * mv + stripBottom;
      paper(svg, { x0: gx, y0: 4, w: gw, h: sBottom - 4, q, gx, gy: rows[0].base, base: false });

      const P = placer({ x0: 0, y0: 0, x1: W, y1: sBottom + 4 });
      const layer = el('g', { class: 'dgx-map-ecg' }, svg);
      const stt = el('g', { class: 'dgx-stt-all' }, layer);
      const traces = el('g', {}, layer);
      const marks = el('g', {}, svg);
      const cells = {};
      // The ST segment and T wave of every beat, shaded lightly in every lead.
      const shade = (t0, t1, y0, y1, lead) => {
        if (!(t1 > t0)) return;
        el('rect', { x: f1(tX(t0)), y: f1(y0), width: f1(tX(t1) - tX(t0)), height: f1(y1 - y0), class: 'dgx-stt', 'data-lead': lead }, stt);
      };
      layout.forEach((row, ri) => {
        const R = rows[ri];
        row.forEach((name, c) => {
          const t0 = c * cellT;
          const t1 = (c + 1) * cellT;
          const tr = leadOf(s, name);
          const Y = (v) => R.base - v * mv;
          for (const b of beats) {
            const a = Math.max(t0, b.qOff);
            const z = Math.min(t1, b.tOff);
            if (z > a + 0.01) shade(a, z, R.top + labelBand - 2, R.bottom - 2, name);
          }
          const pts = tracePts(tr, tX, Y, t0 + (c ? 0.004 : 0), t1);
          el('path', { d: pathD(pts), class: 'dgx-trace dgx-trace-12', 'data-lead': name }, traces);
          P.poly(pts);
          // Lead name, top left of the cell.
          const lb = tbox(tX(t0) + 4, R.top + 11, [name], 11.5, 'start', true);
          text(layer, tX(t0) + 4, R.top + 11, name, { size: 11.5, bold: true, cls: 'dgx-lead' });
          P.box(grow(lb, 3)); // badges keep clear of the lead names
          if (c) el('line', { x1: f1(tX(t0)), x2: f1(tX(t0)), y1: f1(R.base - 6), y2: f1(R.base + 6), class: 'dgx-cut' }, layer);
          cells[name] = { t0, t1, tr, Y, R };
        });
      });
      // The rhythm strip: lead II for all 10 s.
      const sY = (v) => sBase - v * mv;
      for (const b of beats) if (b.qOff < span) shade(b.qOff, Math.min(span, b.tOff), sTop + stripTop + labelBand - 2, sBase - stripR.lo * mv + 2, 'II strip');
      const sPts = tracePts(II, tX, sY, 0, span);
      el('path', { d: pathD(sPts), class: 'dgx-trace dgx-trace-12', 'data-lead': 'II strip' }, traces);
      P.poly(sPts);
      text(layer, gx + 4, sTop + stripTop + 11, 'II', { size: 11.5, bold: true, cls: 'dgx-lead' });
      P.box(tbox(gx + 4, sTop + stripTop + 11, ['II'], 11.5, 'start', true));

      const targets = [];
      const put = (n, to, offs, extra = {}, quiet = false) => {
        const c = placeBadge(P, to, offs);
        if (!c) {
          if (!quiet) targets.push({ n, to, missing: true });
          return null;
        }
        badge(marks, c, n, { to, attrs: { 'data-tx': f1(to[0]), 'data-ty': f1(to[1]), ...extra } });
        targets.push({ n, at: c, to });
        return c;
      };
      // A bracket: a line with end ticks pointing toward the trace.
      const bracket = (x0, x1, yb, dir, n) => {
        el('path', { d: `M${f1(x0)},${f1(yb + dir * 5)}V${f1(yb)}H${f1(x1)}V${f1(yb + dir * 5)}`, class: 'dgx-bracket', 'data-step': n }, marks);
        P.box({ x0: x0 - 1, x1: x1 + 1, y0: Math.min(yb, yb + dir * 5) - 1, y1: Math.max(yb, yb + dir * 5) + 1 });
        return [(x0 + x1) / 2, yb];
      };
      // Beats on the strip, away from the ends.
      const mid = beats.filter((b) => b.tA > 1 && b.tOff < span - 0.5);
      const pick = (i) => mid[Math.min(i, mid.length - 1)];
      // Which beats carry which mark: spread out on the 10 s strip; on the
      // 5 s strip, one mark per beat.
      const use = narrow || mid.length < 8 ? { r1: 0, r2: 1, p: 2, pr: 2, qrs: 3 } : { r1: 3, r2: 4, p: 1, pr: 5, qrs: 7 };
      const rPeak = (b) => extreme(II, b.qOn, b.qOff, 1);
      // 1. Rate: R to R.
      {
        const [b1, b2] = [pick(use.r1), pick(use.r2)];
        const r1 = rPeak(b1);
        const r2 = rPeak(b2);
        const yb = sY(Math.max(r1.v, r2.v)) - 8;
        const m1 = bracket(tX(r1.t), tX(r2.t), yb, 1, 1);
        put(1, [m1[0], m1[1] - 1], ring('N NE NW', [13, 16, 20]));
      }
      // 2. Rhythm: a P wave in lead II.
      {
        const b = pick(use.p);
        const p = extreme(II, b.tA, b.tA + 0.12, 1);
        put(2, [tX(p.t), sY(p.v) - 2.5], ring('N NW NE W', [18, 24, 30, 38]));
      }
      // 4. PR interval and 5. QRS width: brackets under one beat each.
      const lowest = Math.min(...stripV);
      const yl = sY(lowest) + 9;
      {
        const b = pick(use.pr);
        const m4 = bracket(tX(b.tA), tX(b.qOn), yl, -1, 4);
        put(4, [m4[0], m4[1] + 1], ring('S SW SE', [13, 16, 20]));
      }
      {
        const b = pick(use.qrs);
        const m5 = bracket(tX(b.qOn), tX(b.qOff), yl, -1, 5);
        put(5, [m5[0], m5[1] + 1], ring('S SE SW', [13, 16, 20]));
      }
      // 3. Axis: the QRS in I and in aVF.
      // (Each tries the beats in its cell in turn until one has room.)
      for (const name of ['I', 'aVF']) {
        const C = cells[name];
        const inCell = beats.filter((bb) => bb.qOn > C.t0 + 0.05 && bb.qOff < C.t1 - 0.05);
        let done = false;
        for (const [k, b] of inCell.entries()) {
          const r = extreme(C.tr, b.qOn, b.qOff, 1);
          const last = k === inCell.length - 1;
          if (put(3, [tX(r.t), C.Y(r.v) - 2.5], ring('NE E NW W SE N S SW', [14, 18, 22, 28, 34, 42, 52, 64]), { 'data-lead': name }, !last)) {
            done = true;
            break;
          }
        }
        if (!done && !inCell.length) targets.push({ n: 3, missing: true });
      }
      // 5. The shape of the QRS in V1.
      {
        const C = cells.V1;
        const b = beats.find((bb) => bb.qOn > C.t0 + 0.15 && bb.qOff < C.t1 - 0.1);
        const sw = extreme(C.tr, b.qOn, b.qOff, -1);
        put(5, [tX(sw.t) + 1.5, C.Y(sw.v) + 2.5], ring('SE E SW W', [14, 18, 22, 28]), { 'data-lead': 'V1' });
      }
      // 6. ST segment and T wave: on V2 and V3.
      {
        const C = cells.V2;
        const b = beats.find((bb) => bb.tOn > C.t0 + 0.1 && bb.tOff < C.t1 - 0.05);
        const tp = extreme(C.tr, b.tOn, b.tOff, 1);
        const C3 = cells.V3;
        put(6, [tX(tp.t), C.Y(tp.v) - 2.5], ring('E SE NE W N NW S SW', [16, 20, 26, 32, 40, 50, 62]), { 'data-lead': 'V2' });
        const tp3 = extreme(C3.tr, b.tOn, b.tOff, 1);
        put(6, [tX(tp3.t), C3.Y(tp3.v) - 2.5], ring('E NE SE W S SW N NW', [16, 20, 26, 32, 40, 50, 62]), { 'data-lead': 'V3' });
      }
      // 7. Synthesis: a bracket beside the whole ECG.
      {
        const x = gx + gw + 8;
        el('path', { d: `M${f1(x - 4)},6H${f1(x)}V${f1(sBottom - 6)}H${f1(x - 4)}`, class: 'dgx-bracket dgx-all', 'data-step': 7 }, marks);
        const c = [x + 2 + BADGE_R + 1, (6 + sBottom - 6) / 2];
        el('rect', { x: f1(c[0] - BADGE_R - 2), y: f1(c[1] - BADGE_R - 2), width: (BADGE_R + 2) * 2, height: (BADGE_R + 2) * 2, class: 'dgx-knock-w' }, marks);
        badge(marks, c, 7, { attrs: { 'data-whole': 1 } });
        targets.push({ n: 7, at: c, to: null });
      }
      return { height: sBottom + 4, info: { q, rows, targets, beats, narrow, span } };
    },
  });
}

// ---------------------------------------------------------------------------
// The reading method: a wide QRS complex
// ---------------------------------------------------------------------------
const WIDE_ROOT = 'QRS complex wide (120 ms or more)';
const WIDE_BRANCHES = [
  {
    key: 'wpw',
    cond: 'Short PR interval, slurred start',
    leaf: 'Pre-excitation',
    beat: () => buildBeat({ wpw: { degree: 0.9, side: 'left' } }),
    // Lead III shows the slow, slurred start of the QRS (the delta wave) best.
    leads: ['III'],
  },
  {
    key: 'rbbb',
    cond: 'P wave in front, normal PR, abnormal end',
    leaf: 'Bundle branch block: look at V1',
    beat: () => buildBeat({ qrs: 'rbbb' }),
    // Lead II for the P wave in front (in V1 it is nearly flat), and V1 for
    // the abnormal end of the QRS: the same beat in both.
    leads: ['II', 'V1'],
  },
  {
    key: 'vent',
    cond: 'No P wave in front',
    leaf: 'Started in the ventricles. If fast and regular, treat as ventricular tachycardia',
    beat: () => buildBeat({ p: null, qrs: 'vent' }),
    leads: ['II'],
  },
];
const WIDE_NOTE = 'Wide with tall pointed T waves: think of high potassium';
const TREE_SIDE_BY_SIDE = 600;

// A small beat from the engine on paper, w px wide.
// All the thumbnails show the same stretch of time and the same range of
// voltage, so they are the same size and on the same scale.
function thumbRange() {
  let hi = 0.3;
  let lo = -0.3;
  let t0 = Infinity;
  let t1 = 0;
  for (const b of WIDE_BRANCHES) {
    const beat = b.beat();
    for (const L of b.leads) {
      const tr = beatLead(beat, L, 0.002);
      hi = Math.max(hi, ...tr.v);
      lo = Math.min(lo, ...tr.v);
    }
    t0 = Math.min(t0, Math.max(0, (beat.marks.pOn ?? beat.marks.qOn) - 0.05));
    t1 = Math.max(t1, Math.min(beat.duration, beat.marks.tOff + 0.06));
  }
  return { hi, lo, t0, t1 };
}
// Several leads of the same beat are stacked, on one scale.
// Each strip's paper is cropped to its own trace, but all are on one scale:
// small squares of at most THUMB_Q px.
const THUMB_Q = 8;
const thumbWidth = (w, { t0, t1 } = thumbRange()) => Math.min(w, THUMB_Q * ((t1 - t0) / 0.04));
function thumbnail(g, x, y, w, beat, names, { t0, t1 } = thumbRange()) {
  const q = w / ((t1 - t0) / 0.04);
  const X = (t) => x + (t - t0) * (q / 0.04);
  let top = y;
  let pts = [];
  names.forEach((name, i) => {
    const tr = beatLead(beat, name, 0.002);
    const hi = Math.max(0.15, ...tr.v);
    const lo = Math.min(-0.15, ...tr.v);
    const base = top + 16 + (hi + 0.06) * q * 10;
    const ht = base - top + (-lo + 0.08) * q * 10;
    const Y = (v) => base - v * q * 10;
    paper(g, { x0: x, y0: top, w, h: ht, q, gx: X(0), gy: base });
    const p = tracePts(tr, X, Y, t0, t1);
    el('path', { d: pathD(p), class: 'dgx-trace', 'data-thumb': name }, g);
    text(g, x + 4, top + 12, name, { size: 11.5, bold: true, cls: 'dgx-lead' });
    if (!i) pts = p;
    top += ht + (i < names.length - 1 ? 4 : 0);
  });
  return { h: top - y, pts };
}

// A box with wrapped text; returns its height.
function textBoxEl(g, x, y, w, s, { cls = '', bold = false, size = FS, pad = 7 } = {}) {
  const lines = wrap(s, w - 2 * pad, size, bold);
  const ht = blockH(lines.length, size) + 2 * pad;
  el('rect', { x: f1(x), y: f1(y), width: f1(w), height: f1(ht), rx: 5, class: `dgx-box ${cls}`.trim() }, g);
  text(g, x + w / 2, y + pad + size * 0.85, lines, { size, bold, anchor: 'middle', cls: `dgx-box-t ${cls}`.trim() });
  return ht;
}

export function wideQrsTreeDiagram(root) {
  return figure(root, 'dgx-tree', {
    label:
      `A decision tree. ${WIDE_ROOT}. ` +
      WIDE_BRANCHES.map((b) => `If ${b.cond.toLowerCase()}: ${b.leaf}.`).join(' ') +
      ` Each answer has a small example beat from the simulator. Beside the tree: ${WIDE_NOTE}.`,
    caption: 'Three questions about the beat in front of a wide QRS complex. Example beats from the simulator.',
    draw(svg, W) {
      const side = W >= TREE_SIDE_BY_SIDE;
      const g = el('g', { class: 'dgx-tree-g' }, svg);
      const info = { side, branches: [] };
      let y = 2;
      if (side) {
        const rw = Math.min(W - 4, 340);
        const rh = textBoxEl(g, (W - rw) / 2, y, rw, WIDE_ROOT, { cls: 'root', bold: true, size: 12.5 });
        const rootBottom = y + rh;
        y = rootBottom + 26;
        const gap = 14;
        const cw = (W - 4 - 2 * gap) / 3;
        // Condition boxes in a row, all as tall as the tallest.
        const condLines = WIDE_BRANCHES.map((b) => wrap(b.cond, cw - 14, FS));
        const condH = blockH(Math.max(...condLines.map((l) => l.length))) + 14;
        const leafLines = WIDE_BRANCHES.map((b) => wrap(b.leaf, cw - 14, FS, true));
        const leafTextH = blockH(Math.max(...leafLines.map((l) => l.length))) + 12;
        const yJoin = rootBottom + 12;
        el('path', { d: `M${f1(W / 2)},${f1(rootBottom)}V${f1(yJoin)}`, class: 'dgx-link' }, g);
        let bottom = y;
        WIDE_BRANCHES.forEach((b, i) => {
          const x = 2 + i * (cw + gap);
          const cx = x + cw / 2;
          el('path', { d: `M${f1(W / 2)},${f1(yJoin)}H${f1(cx)}V${f1(y - 3)}`, class: 'dgx-link' }, g);
          el('polygon', { points: `${f1(cx - 4)},${f1(y - 7)} ${f1(cx + 4)},${f1(y - 7)} ${f1(cx)},${f1(y - 1)}`, class: 'dgx-link-head' }, g);
          el('rect', { x: f1(x), y: f1(y), width: f1(cw), height: f1(condH), rx: 5, class: 'dgx-box cond' }, g);
          text(g, cx, y + 7 + FS * 0.85, condLines[i], { anchor: 'middle', cls: 'dgx-box-t cond' });
          const ly = y + condH + 20;
          el('path', { d: `M${f1(cx)},${f1(y + condH)}V${f1(ly - 3)}`, class: 'dgx-link' }, g);
          el('polygon', { points: `${f1(cx - 4)},${f1(ly - 7)} ${f1(cx + 4)},${f1(ly - 7)} ${f1(cx)},${f1(ly - 1)}`, class: 'dgx-link-head' }, g);
          const th = el('g', { class: 'dgx-leaf', 'data-key': b.key }, g);
          const box = el('rect', { x: f1(x), y: f1(ly), width: f1(cw), height: 10, rx: 5, class: 'dgx-box leaf' }, th);
          text(th, cx, ly + 7 + FS * 0.85, leafLines[i], { bold: true, anchor: 'middle', cls: 'dgx-box-t leaf' });
          const tw = thumbWidth(cw - 14);
          const tn = thumbnail(th, x + (cw - tw) / 2, ly + leafTextH, tw, b.beat(), b.leads);
          const lh = leafTextH + tn.h + 7;
          box.setAttribute('height', f1(lh));
          bottom = Math.max(bottom, ly + lh);
          info.branches.push({ key: b.key, x, cw });
        });
        y = bottom + 14;
      } else {
        const rh = textBoxEl(g, 2, y, W - 4, WIDE_ROOT, { cls: 'root', bold: true, size: 12.5 });
        y += rh + 10;
        const trunkX = 12;
        const bx = 26;
        const bw = W - 2 - bx;
        const trunkTop = y - 10;
        let lastMid = y;
        for (const b of WIDE_BRANCHES) {
          const ch = textBoxEl(g, bx, y, bw, b.cond, { cls: 'cond' });
          lastMid = y + ch / 2;
          el('path', { d: `M${trunkX},${f1(lastMid)}H${f1(bx - 3)}`, class: 'dgx-link' }, g);
          el('polygon', { points: `${f1(bx - 7)},${f1(lastMid - 4)} ${f1(bx - 7)},${f1(lastMid + 4)} ${f1(bx - 1)},${f1(lastMid)}`, class: 'dgx-link-head' }, g);
          const ly = y + ch + 16;
          el('path', { d: `M${f1(bx + bw / 2)},${f1(y + ch)}V${f1(ly - 3)}`, class: 'dgx-link' }, g);
          el('polygon', { points: `${f1(bx + bw / 2 - 4)},${f1(ly - 7)} ${f1(bx + bw / 2 + 4)},${f1(ly - 7)} ${f1(bx + bw / 2)},${f1(ly - 1)}`, class: 'dgx-link-head' }, g);
          const th = el('g', { class: 'dgx-leaf', 'data-key': b.key }, g);
          const lines = wrap(b.leaf, bw - 14, FS, true);
          const ltH = blockH(lines.length) + 12;
          const box = el('rect', { x: f1(bx), y: f1(ly), width: f1(bw), height: 10, rx: 5, class: 'dgx-box leaf' }, th);
          text(th, bx + bw / 2, ly + 7 + FS * 0.85, lines, { bold: true, anchor: 'middle', cls: 'dgx-box-t leaf' });
          const tw = thumbWidth(Math.min(bw - 14, 180));
          const tn = thumbnail(th, bx + (bw - tw) / 2, ly + ltH, tw, b.beat(), b.leads);
          const lh = ltH + tn.h + 7;
          box.setAttribute('height', f1(lh));
          info.branches.push({ key: b.key, x: bx, cw: bw });
          y = ly + lh + 16;
        }
        el('path', { d: `M${trunkX},${f1(trunkTop)}V${f1(lastMid)}`, class: 'dgx-link' }, g);
      }
      // The side note.
      const nh = textBoxEl(g, 2, y, W - 4, WIDE_NOTE, { cls: 'note', bold: true });
      y += nh;
      return { height: y + 2, info };
    },
  });
}

// ---------------------------------------------------------------------------
// 4. How the ECG relates to contraction (chapter 2)
// ---------------------------------------------------------------------------
// Everything here is read from the engine: its normal beat for lead II, and
// mechanicsAt (the same timetable the beating heart uses) for the valves and
// the squeeze.
const TIMING_LABELS_LEFT = 470; // row names to the left from this width; else above each row

// Runs of a state along the beat: [{ t0, t1, s }].
function runs(ts, states) {
  const out = [];
  for (let i = 0; i < ts.length; i++) {
    const s = states[i];
    if (out.length && out[out.length - 1].s === s) out[out.length - 1].t1 = ts[i];
    else out.push({ t0: ts[i], t1: ts[i], s });
  }
  // Each run ends where the next begins.
  for (let i = 0; i < out.length - 1; i++) out[i].t1 = out[i + 1].t0;
  return out;
}

function beatMechanics(beat, dt = 0.001) {
  const ts = [];
  for (let t = 0; t <= beat.duration + 1e-9; t += dt) ts.push(+t.toFixed(4));
  const m = ts.map((t) => mechanicsAt(beat, t));
  const pair = (a, b) => m.map((x) => (x.valves[a] === 'open' && x.valves[b] === 'open' ? 'open' : x.valves[a] !== 'open' && x.valves[b] !== 'open' ? 'shut' : 'part'));
  const inlet = runs(ts, pair('tricuspid', 'mitral'));
  const outlet = runs(ts, pair('pulmonary', 'aortic'));
  const allShut = runs(
    ts,
    m.map((x) => (Object.values(x.valves).every((v) => v !== 'open') ? 'shut' : 'no')),
  ).filter((r) => r.s === 'shut');
  const squeeze = m.map((x) => (x.contraction.lv + x.contraction.rv) / 2);
  return { ts, inlet, outlet, allShut, squeeze };
}

export function timingChartDiagram(root) {
  return figure(root, 'dgx-timing', {
    label:
      'One beat on one time axis. Top, lead II. Below it, the tricuspid and mitral valves, open while the ventricles fill and shut ' +
      'just after the QRS complex; the aortic and pulmonary valves, open while blood is pumped out, shutting at the end of the T wave; ' +
      'and how hard the ventricles are squeezing. Twice in each beat all four valves are shut for a moment: as the squeeze builds ' +
      'just after the QRS complex, and as it lets go just after the T wave. Timings from the simulator.',
    caption: 'The QRS complex comes just before the squeeze, and the end of the T wave just before the relaxation. Timings from the simulator.',
    draw(svg, W) {
      const beat = NORMAL_BEAT;
      const dur = beat.duration;
      const M = beatMechanics(beat);
      const II = beatLead(beat, 'II', 0.002);
      const left = W >= TIMING_LABELS_LEFT;
      const names = ['Lead II', 'Tricuspid and mitral valves', 'Aortic and pulmonary valves', 'Ventricles'];
      const labW = left ? Math.min(150, Math.max(...names.map((n) => Math.min(textW(n, FS, true), 116))) + 14) : 0;
      const x0 = 2 + labW;
      const x1 = W - 8;
      const X = (t) => x0 + (t / dur) * (x1 - x0);
      const info = { left, rows: {}, guides: [], allShut: [] };
      const g = el('g', { class: 'dgx-timing-g' }, svg);
      const bands = el('g', { class: 'dgx-shut-bands' }, g);
      const guides = el('g', { class: 'dgx-guides' }, g);
      const P = placer({ x0: 0, y0: 0, x1: W, y1: 2000 });

      // Labels for the two moments when all four valves are shut, above the rows.
      let y = 4;
      const shutCx = M.allShut.map((r) => X((r.t0 + r.t1) / 2));
      const roomFor = (i) => {
        const others = shutCx.filter((_, j) => j !== i);
        // Two neighbouring labels, each centred on its band, must not meet.
        const sep = Math.min(...others.map((c) => Math.abs(c - shutCx[i])), Infinity) - 8;
        return Math.min(sep, 2 * Math.min(shutCx[i] - 2, W - 2 - shutCx[i]));
      };
      const shutLines = M.allShut.map((_, i) => wrap('all four valves shut', Math.max(52, roomFor(i)), FS, true));
      const shutH = Math.max(0, ...shutLines.map((l) => blockH(l.length)));
      const labelY = y + FS * 0.85;
      y += shutH + 12;

      const rowName = (name, top, ht) => {
        if (left) {
          const lines = wrap(name, labW - 12, FS, true);
          const ty = top + ht / 2 - blockH(lines.length) / 2 + FS * 0.85;
          text(g, 2, ty, lines, { bold: true, cls: 'dgx-row-name' });
          return 0;
        }
        const lines = wrap(name, W - 4, FS, true);
        text(g, 2, top + FS * 0.85, lines, { bold: true, cls: 'dgx-row-name' });
        return blockH(lines.length) + 4;
      };
      const top0 = y;

      // Row 1: lead II.
      {
        y += rowName(names[0], y, 70);
        const hi = Math.max(...II.v);
        const lo = Math.min(...II.v);
        const ht = 70;
        const k = (ht - 8) / (hi - lo);
        const base = y + 4 + hi * k;
        const Y = (v) => base - v * k;
        el('line', { x1: f1(x0), x2: f1(x1), y1: f1(base), y2: f1(base), class: 'dgx-base-faint' }, g);
        const pts = tracePts(II, X, Y, 0, dur);
        el('path', { d: pathD(pts), class: 'dgx-trace', 'data-row': 'ecg' }, g);
        P.poly(pts);
        info.rows.ecg = { top: y, bottom: y + ht };
        y += ht + 10;
      }
      // Rows 2 and 3: the valves.
      const valveRow = (key, name, rs) => {
        y += rowName(name, y, 24);
        const ht = 22;
        const rg = el('g', { class: `dgx-valves ${key}` }, g);
        for (const r of rs) {
          const xa = X(r.t0);
          const xb = X(r.t1);
          el('rect', { x: f1(xa), y: f1(y), width: f1(Math.max(0.5, xb - xa)), height: ht, class: `dgx-v ${r.s}`, 'data-t0': r.t0, 'data-t1': r.t1 }, rg);
          const word = r.s === 'open' ? 'open' : r.s === 'shut' ? 'shut' : '';
          if (word && xb - xa > textW(word, FS, true) + 8) text(rg, (xa + xb) / 2, y + 15.5, word, { anchor: 'middle', bold: true, cls: `dgx-v-t ${r.s}` });
        }
        el('rect', { x: f1(x0), y: f1(y), width: f1(x1 - x0), height: ht, class: 'dgx-v-edge' }, rg);
        info.rows[key] = { top: y, bottom: y + ht, runs: rs };
        y += ht + 12;
      };
      valveRow('inlet', names[1], M.inlet);
      valveRow('outlet', names[2], M.outlet);
      // Row 4: how hard the ventricles squeeze (0 relaxed, 1 squeezing hardest).
      {
        y += rowName(names[3], y, 56);
        const ht = 50;
        const base = y + ht;
        const Y = (u) => base - u * (ht - 4);
        const pts = M.ts.map((t, i) => [X(t), Y(M.squeeze[i])]);
        el('path', { d: `${pathD(pts)}L${f1(x1)},${f1(base)}L${f1(x0)},${f1(base)}Z`, class: 'dgx-squeeze' }, g);
        el('path', { d: pathD(pts), class: 'dgx-squeeze-line' }, g);
        el('line', { x1: f1(x0), x2: f1(x1), y1: f1(base), y2: f1(base), class: 'dgx-base-faint' }, g);
        // "contracting" over the hump, "relaxed" where it is flat.
        let iMax = 0;
        M.squeeze.forEach((v, i) => (v > M.squeeze[iMax] ? (iMax = i) : 0));
        const on = M.ts.filter((_, i) => M.squeeze[i] > 0.5);
        const cx = X((on[0] + on[on.length - 1]) / 2);
        text(g, cx, Y(0.5) + 4, 'contracting', { anchor: 'middle', bold: true, cls: 'dgx-sq-t' });
        const lastOn = on[on.length - 1];
        const relaxStart = M.ts.find((t, i) => t > lastOn && M.squeeze[i] < 0.02) ?? lastOn;
        const rx = (X(relaxStart) + x1) / 2;
        const w = textW('relaxed', FS, true);
        if (x1 - X(relaxStart) > w + 6) text(g, rx, base - 6, 'relaxed', { anchor: 'middle', cls: 'dgx-sq-r' });
        else text(g, (x0 + X(on[0])) / 2, base - 6, 'relaxed', { anchor: 'middle', cls: 'dgx-sq-r' });
        info.rows.vent = { top: y, bottom: base, peak: M.ts[iMax] };
        y = base + 8;
      }
      const bottom = y;
      // The two moments when all four valves are shut: shaded through every row.
      M.allShut.forEach((r, i) => {
        const xa = X(r.t0);
        const xb = X(r.t1);
        el('rect', { x: f1(xa), y: f1(top0 - 4), width: f1(xb - xa), height: f1(bottom - top0 + 4), class: 'dgx-shut', 'data-t0': r.t0, 'data-t1': r.t1 }, bands);
        for (const t of [r.t0, r.t1]) {
          el('line', { x1: f1(X(t)), x2: f1(X(t)), y1: f1(top0 - 4), y2: f1(bottom), class: 'dgx-guide', 'data-t': t }, guides);
          info.guides.push(t);
        }
        const lines = shutLines[i];
        text(g, shutCx[i], labelY, lines, { anchor: 'middle', bold: true, cls: 'dgx-shut-t', attrs: { 'data-band': i } });
        info.allShut.push({ t0: r.t0, t1: r.t1, cx: shutCx[i] });
      });
      // Time axis.
      const ax = el('g', { class: 'dgx-time' }, g);
      el('line', { x1: f1(x0), x2: f1(x1), y1: f1(y), y2: f1(y) }, ax);
      for (let t = 0; t <= dur + 1e-9; t += 0.2) {
        el('line', { x1: f1(X(t)), x2: f1(X(t)), y1: f1(y), y2: f1(y + 4) }, ax);
        const s = `${Math.round(t * 1000)}${t + 0.2 > dur + 1e-9 ? ' ms' : ''}`;
        text(ax, X(t), y + 16, s, { size: 11, anchor: t === 0 ? 'start' : t + 0.2 > dur + 1e-9 ? 'end' : 'middle', cls: 'dgx-tick' });
      }
      return { height: y + 22, info: { ...info, mech: M } };
    },
  });
}

// ---------------------------------------------------------------------------
// Hand-drawn beats. Points are millimetres of paper: x from the start of the
// panel (1 mm = 40 ms), y from the baseline (1 mm = 0.1 mV). A third element
// 'k' marks a turning point of the QRS complex (drawn with a slightly rounded
// tip). Proportions follow a recorded beat at 25 mm/s: the P wave 2.4 mm wide
// (96 ms) and 1 to 1.2 mm tall; a narrow QRS 2.1 to 2.3 mm (84 to 92 ms) from
// its onset to the J point; the wide ones (bundle branch block) 3.2 to 3.6 mm.
// ---------------------------------------------------------------------------
const P_SMALL = [[0, 0], [1.6, 0], [2.2, 0.7], [2.8, 1], [3.4, 0.7], [4.0, 0]];
const ON = [4.6, 0, 'k']; // QRS onset: PR interval 3.0 mm (120 ms)
const beatOf = (...parts) => [...P_SMALL, ON, ...parts.flat()];

const DRAWN = {
  // T-wave signs, V2 to V3.
  normal: beatOf([[5.0, 3, 'k'], [6.0, -9, 'k'], [6.7, 0.5, 'k'], [7.8, 1.0], [9.0, 2.0], [10.2, 3.8], [11.2, 4.8], [11.7, 4.6], [12.5, 2.4], [13.3, 0.5], [14.0, 0], [17, 0]]),
  hyperacute: beatOf([[5.0, 2.5, 'k'], [6.0, -8.5, 'k'], [6.7, 1.0, 'k'], [7.6, 2.4], [8.6, 5.0], [9.6, 8.6], [10.6, 12.2], [11.2, 13.4], [11.7, 12.8], [12.4, 9.0], [13.2, 4.0], [14.0, 1.0], [14.8, 0], [17, 0]]),
  deWinter: beatOf([[5.0, 2.5, 'k'], [6.0, -8, 'k'], [6.7, -2.5, 'k'], [7.5, -1.8], [8.3, -0.4], [9.1, 1.8], [9.9, 5.4], [10.5, 8.6], [11.0, 9.6], [11.5, 8.6], [12.1, 5.4], [12.9, 1.8], [13.7, 0.2], [14.3, 0], [17, 0]]),
  wellensDeep: beatOf([[5.0, 3, 'k'], [6.0, -8, 'k'], [6.7, 0.5, 'k'], [7.6, 0.6], [8.4, 0.2], [9.2, -1.5], [10.0, -4.5], [10.7, -6.8], [11.1, -7.2], [11.5, -6.8], [12.2, -4.5], [13.0, -1.5], [13.8, -0.2], [14.5, 0], [17, 0]]),
  wellensBiphasic: beatOf([[5.0, 3, 'k'], [6.0, -8, 'k'], [6.7, 0.4, 'k'], [7.6, 0.8], [8.6, 1.8], [9.4, 2.6], [9.9, 2.7], [10.5, 1.6], [11.1, -1.2], [11.7, -2.8], [12.2, -3.0], [12.8, -2.2], [13.6, -0.6], [14.4, 0], [17, 0]]),

  // Causes of ST elevation.
  infarct: beatOf([[4.95, -1, 'k'], [5.65, 7, 'k'], [6.6, 3, 'k'], [7.4, 4.2], [8.4, 5.0], [9.3, 5.3], [10.2, 5.0], [11.0, 4.0], [11.8, 2.2], [12.6, 0.6], [13.3, 0], [17, 0]]),
  earlyRepol: beatOf([[4.9, -0.6, 'k'], [5.6, 13, 'k'], [6.5, 2.6, 'k'], [6.75, 3.8], [7.0, 3.2], [7.4, 2.7], [8.2, 2.9], [9.0, 3.7], [9.9, 5.4], [10.8, 7.5], [11.3, 8.0], [11.8, 7.4], [12.6, 4.2], [13.4, 1.2], [14.2, 0], [17, 0]]),
  pericarditis: [[0, 0], [1.6, 0], [2.2, 0.8], [2.8, 1.2], [3.4, 0.8], [4.0, 0], [4.25, -0.7], [4.6, -0.8, 'k'], [5.4, 9, 'k'], [6.2, -0.6, 'k'], [6.7, 1.8, 'k'], [7.3, 2.0], [8.3, 2.6], [9.3, 3.8], [10.2, 4.8], [10.7, 5.0], [11.2, 4.6], [12.0, 2.4], [12.8, 0.6], [13.5, 0], [17, 0]],
  lvh: beatOf([[5.0, 1.5, 'k'], [6.05, -14, 'k'], [6.9, 2.0, 'k'], [7.8, 2.6], [8.8, 3.6], [9.8, 5.4], [10.6, 6.6], [11.1, 6.8], [11.6, 6.2], [12.4, 3.4], [13.2, 1.0], [14.0, 0], [17, 0]]),
  lbbb: [...P_SMALL, [5.0, 0, 'k'], [5.35, 1.0, 'k'], [6.1, -10], [6.8, -13, 'k'], [7.6, -7], [8.6, 2.5, 'k'], [9.4, 3.2], [10.4, 4.6], [11.2, 5.6], [11.7, 5.8], [12.2, 5.3], [13.0, 2.8], [13.8, 0.6], [14.6, 0], [17, 0]],
  aneurysm: beatOf([[5.7, -12, 'k'], [6.8, 2.5, 'k'], [7.6, 2.7], [8.6, 2.6], [9.6, 2.1], [10.4, 1.0], [11.0, -0.6], [11.6, -1.5], [12.2, -1.2], [13.0, -0.2], [13.6, 0], [17, 0]]),
  brugadaV1: beatOf([[5.0, 1.5, 'k'], [5.9, -5, 'k'], [6.9, 4.5, 'k'], [7.8, 3.8], [8.8, 2.6], [9.8, 0.8], [10.6, -1.2], [11.2, -2.4], [11.6, -2.6], [12.1, -2.2], [12.9, -0.8], [13.6, 0], [17, 0]]),
  brugadaV2: beatOf([[5.0, 2, 'k'], [5.9, -6, 'k'], [6.9, 5, 'k'], [7.8, 4.3], [8.8, 3.0], [9.8, 1.0], [10.6, -1.2], [11.2, -2.6], [11.6, -2.8], [12.1, -2.4], [12.9, -0.9], [13.6, 0], [17, 0]]),

  // The Brugada comparison, V1 and V2.
  normalV1: beatOf([[5.0, 2, 'k'], [6.0, -9, 'k'], [6.7, 0.3, 'k'], [7.6, 0.5], [8.6, 0.8], [9.6, 1.4], [10.4, 1.8], [10.9, 1.6], [11.6, 0.6], [12.4, 0], [17, 0]]),
  normalV2: beatOf([[5.0, 4, 'k'], [6.0, -10, 'k'], [6.7, 0.8, 'k'], [7.6, 1.2], [8.8, 2.4], [9.8, 4.0], [10.6, 5.0], [11.1, 4.7], [11.8, 2.6], [12.6, 0.6], [13.2, 0], [17, 0]]),
  rbbbV1: [...P_SMALL, [5.0, 0, 'k'], [5.3, 2.5, 'k'], [5.9, -3.5, 'k'], [6.95, 8, 'k'], [8.2, 0, 'k'], [9.0, 0], [9.8, -0.8], [10.6, -2.6], [11.2, -3.0], [11.8, -2.4], [12.6, -0.6], [13.2, 0], [17, 0]],
  rbbbV2: [...P_SMALL, [5.0, 0, 'k'], [5.3, 3, 'k'], [6.0, -6, 'k'], [7.0, 5, 'k'], [8.2, 0, 'k'], [9.0, 0], [9.8, -0.6], [10.6, -1.8], [11.2, -2.1], [11.8, -1.5], [12.6, -0.3], [13.2, 0], [17, 0]],
};
// QRS onset and J point (mm) of each drawn beat, for the checks.
export const DRAWN_QRS = Object.fromEntries(
  Object.entries(DRAWN).map(([k, s]) => {
    const ks = s.filter((p) => p[2] === 'k');
    // The J point: the last turning point; for early repolarisation, the end of the notch.
    const j = k === 'earlyRepol' ? 7.0 : ks[ks.length - 1][0];
    return [k, { on: ks[0][0], j, p: [1.6, 4.0], pMax: Math.max(...s.filter((q) => q[0] <= 4.0).map((q) => q[1])) }];
  }),
);
export const DRAWN_BEATS = DRAWN;
export const drawnTrace = (spec) => drawnPts(spec);
const BEAT_MM = [1.0, 15.2]; // the stretch of paper shown for one drawn beat
const specRange = (specs) => {
  const ys = specs.flat().map((p) => p[1]);
  return [Math.floor(Math.min(...ys) - 1.5), Math.ceil(Math.max(...ys) + 1.5)];
};
// Several beats one after another on one strip of paper.
function chain(specs) {
  const span = BEAT_MM[1] - BEAT_MM[0];
  const out = [];
  specs.forEach((s, i) => {
    const pts = s.filter((p) => p[0] >= BEAT_MM[0] - 1e-9 && p[0] <= BEAT_MM[1] + 1e-9);
    // Start and end each beat on the baseline at the edges of its stretch.
    const body = [[BEAT_MM[0], 0], ...pts.filter((p) => p[0] > BEAT_MM[0] && p[0] < BEAT_MM[1]), [BEAT_MM[1], 0]];
    for (const p of body) {
      const q = [p[0] + i * span, p[1], p[2]].filter((v) => v !== undefined);
      if (out.length && Math.abs(out[out.length - 1][0] - q[0]) < 1e-9) continue;
      out.push(q);
    }
  });
  return out;
}

// Titled panels of drawn beats, packed in rows. Each panel: { title, specs,
// lead, subs } (subs: a short name under each beat).
function drawnPanels(svg, W, panels, { minQ = 8, maxQ = 12, gap = 14 } = {}) {
  const span = BEAT_MM[1] - BEAT_MM[0];
  const units = panels.map((p) => p.specs.length);
  const pack = packRows(W, units, gap, minQ * span, maxQ * span);
  const u = pack.u;
  const q = u / span;
  const [lo, hi] = specRange(panels.flatMap((p) => p.specs));
  let y = 2;
  const info = [];
  for (const row of pack.rows) {
    const rowW = row.reduce((s, i) => s + units[i] * u, 0) + gap * (row.length - 1);
    let x = (W - rowW) / 2;
    const titles = row.map((i) => wrap(panels[i].title, units[i] * u - 2, FS, true));
    const tH = Math.max(...titles.map((t) => blockH(t.length)));
    const hasSubs = row.some((i) => panels[i].subs);
    row.forEach((i, k) => {
      const p = panels[i];
      const pw = units[i] * u;
      const g = el('g', { class: 'dgx-dpanel', 'data-key': p.key }, svg);
      text(g, x + 1, y + FS * 0.85, titles[k], { bold: true, cls: 'dgx-ptitle' });
      const spec = chain(p.specs);
      const D = drawnPanel(g, { x, y: y + tH + 6, q, mx0: BEAT_MM[0], mx1: BEAT_MM[0] + span * p.specs.length, my0: lo, my1: hi, spec, lead: p.lead });
      if (p.subs) {
        p.subs.forEach((s, j) => {
          const cx = x + (j + 0.5) * u;
          text(g, cx, y + tH + 6 + D.h + 15, wrap(s, u - 6, FS), { anchor: 'middle', cls: 'dgx-sub' });
        });
      }
      info.push({ key: p.key, x, y: y + tH + 6, w: pw, h: D.h, pts: D.pts, q });
      x += pw + gap;
    });
    const subH = hasSubs ? Math.max(...row.flatMap((i) => (panels[i].subs || []).map((s) => blockH(wrap(s, u - 6, FS).length)))) + 6 : 0;
    y += tH + 6 + (hi - lo) * q + subH + 14;
  }
  return { height: y - 8, info, q };
}

// ---------------------------------------------------------------------------
// 5. T-wave signs of a blocked artery (chapter 6)
// ---------------------------------------------------------------------------
export function tWaveSignsDiagram(root) {
  const panels = [
    { key: 'normal', title: 'Normal', specs: [DRAWN.normal], lead: 'V2–V3' },
    { key: 'hyperacute', title: 'Tall, broad T wave: first minutes of a blocked artery', specs: [DRAWN.hyperacute], lead: 'V2–V3' },
    { key: 'deWinter', title: 'ST depression at the end of the QRS rising into a tall T wave', specs: [DRAWN.deWinter], lead: 'V2–V3' },
    {
      key: 'wellens',
      title: 'Deep T-wave inversion or an up-then-down T wave, after pain has settled',
      specs: [DRAWN.wellensDeep, DRAWN.wellensBiphasic],
      lead: 'V2–V3',
      subs: ['deep and symmetric', 'up, then down'],
    },
  ];
  return figure(root, 'dgx-twave', {
    label:
      'Drawn beats in leads V2 to V3 on ECG paper. Normal. A tall, broad T wave in the first minutes of a blocked artery: bigger ' +
      'than the QRS, broad at its base and lopsided, with the ST segment barely raised. ST depression at the end of the QRS that rises ' +
      'into a tall, symmetric T wave. After the pain has settled, a deep symmetric T-wave inversion, or a T wave that goes up and then down.',
    caption: 'Drawn examples, not from the simulator.',
    draw(svg, W) {
      const r = drawnPanels(svg, W, panels, { minQ: 8.5, maxQ: 11 });
      return { height: r.height, info: r };
    },
  });
}

// ---------------------------------------------------------------------------
// 7. The Brugada pattern
// ---------------------------------------------------------------------------
const BRUGADA_COLS = [
  { key: 'normal', title: 'Normal', V1: DRAWN.normalV1, V2: DRAWN.normalV2 },
  { key: 'rbbb', title: 'Right bundle branch block', V1: DRAWN.rbbbV1, V2: DRAWN.rbbbV2 },
  { key: 'brugada', title: 'Brugada pattern', V1: DRAWN.brugadaV1, V2: DRAWN.brugadaV2 },
];
export function brugadaDiagram(root) {
  return figure(root, 'dgx-brugada', {
    label:
      'Drawn beats in V1 and V2, in three columns. Normal. Right bundle branch block: an rSR′ complex, a level ST segment and an ' +
      'inverted T wave. Brugada pattern: the QRS ends in a high take-off, at least 2 mm, that slopes straight down into an inverted ' +
      'T wave, with no separate r′ wave.',
    caption: 'Drawn examples, not from the simulator.',
    draw(svg, W) {
      const span = BEAT_MM[1] - BEAT_MM[0];
      const gap = 14;
      const cols = (W - 2 * gap) / 3 >= 8.5 * span;
      const [lo, hi] = specRange(BRUGADA_COLS.flatMap((c) => [c.V1, c.V2]));
      const info = { cols, panels: [] };
      let y = 2;
      if (cols) {
        const q = Math.min(12, (W - 2 * gap) / 3 / span);
        const cw = q * span;
        const x0 = (W - 3 * cw - 2 * gap) / 2;
        const titles = BRUGADA_COLS.map((c) => wrap(c.title, cw - 2, FS, true));
        const tH = Math.max(...titles.map((t) => blockH(t.length)));
        let bottom = 0;
        BRUGADA_COLS.forEach((c, i) => {
          const x = x0 + i * (cw + gap);
          const g = el('g', { class: 'dgx-dpanel', 'data-key': c.key }, svg);
          text(g, x + 1, y + FS * 0.85, titles[i], { bold: true, cls: 'dgx-ptitle' });
          let py = y + tH + 6;
          for (const lead of ['V1', 'V2']) {
            const D = drawnPanel(g, { x, y: py, q, mx0: BEAT_MM[0], mx1: BEAT_MM[1], my0: lo, my1: hi, spec: c[lead], lead });
            info.panels.push({ key: c.key, lead, x, y: py, w: D.w, h: D.h, pts: D.pts });
            py += D.h + 8;
          }
          bottom = Math.max(bottom, py);
        });
        y = bottom;
      } else {
        const pw = (W - 10) / 2;
        const q = Math.min(12, pw / span);
        const cw = q * span;
        const x0 = (W - 2 * cw - 10) / 2;
        for (const c of BRUGADA_COLS) {
          const g = el('g', { class: 'dgx-dpanel', 'data-key': c.key }, svg);
          const t = wrap(c.title, W - 4, FS, true);
          text(g, x0 + 1, y + FS * 0.85, t, { bold: true, cls: 'dgx-ptitle' });
          const py = y + blockH(t.length) + 6;
          let ph = 0;
          ['V1', 'V2'].forEach((lead, j) => {
            const x = x0 + j * (cw + 10);
            const D = drawnPanel(g, { x, y: py, q, mx0: BEAT_MM[0], mx1: BEAT_MM[1], my0: lo, my1: hi, spec: c[lead], lead });
            info.panels.push({ key: c.key, lead, x, y: py, w: D.w, h: D.h, pts: D.pts });
            ph = D.h;
          });
          y = py + ph + 14;
        }
      }
      return { height: y, info };
    },
  });
}

// ---------------------------------------------------------------------------
// 6. Causes of ST elevation, side by side (chapter 6)
// ---------------------------------------------------------------------------
const MAP_UP = 'up';
const MAP_DOWN = 'down';
const lmap = (up, down) => Object.fromEntries(LAYOUT_12.flat().map((n) => [n, up.includes(n) ? MAP_UP : down.includes(n) ? MAP_DOWN : 'level']));
const LOOKALIKES = [
  {
    key: 'infarct',
    name: 'Acute infarct',
    shape: 'ST straight or domed',
    line: 'One wall, with depression on the far side',
    lead: 'III',
    spec: DRAWN.infarct,
    map: lmap(['II', 'III', 'aVF'], ['I', 'aVL']),
  },
  {
    key: 'early',
    name: 'Early repolarisation',
    shape: 'concave ST, a notch at the end of the QRS, tall T wave',
    line: 'Young, well, unchanged from earlier ECGs',
    lead: 'V4',
    spec: DRAWN.earlyRepol,
    map: lmap(['V2', 'V3', 'V4', 'V5'], []),
  },
  {
    key: 'pericarditis',
    name: 'Pericarditis',
    shape: 'concave ST in most leads; PR segment depressed',
    line: 'Most leads, fits no single wall',
    lead: 'II',
    spec: DRAWN.pericarditis,
    map: lmap(['I', 'II', 'III', 'aVF', 'aVL', 'V2', 'V3', 'V4', 'V5', 'V6'], ['aVR']),
  },
  {
    key: 'lvh',
    name: 'Left ventricular hypertrophy',
    shape: 'ST raised after deep S waves in V1 to V3',
    line: 'ST opposite to a very large QRS',
    lead: 'V2',
    spec: DRAWN.lvh,
    map: lmap(['V1', 'V2', 'V3'], ['V5', 'V6', 'I', 'aVL']),
  },
  {
    key: 'lbbb',
    name: 'Left bundle branch block',
    shape: 'wide QRS, ST raised in V1 to V3',
    line: 'ST opposite to a wide QRS',
    lead: 'V1',
    spec: DRAWN.lbbb,
    map: lmap(['V1', 'V2', 'V3'], ['I', 'aVL', 'V5', 'V6']),
  },
  {
    key: 'aneurysm',
    name: 'Aneurysm after an old infarct',
    shape: 'deep Q waves, ST raised, T wave small or inverted',
    line: 'Unchanged for weeks, with Q waves',
    lead: 'V2',
    spec: DRAWN.aneurysm,
    map: lmap(['V1', 'V2', 'V3', 'V4'], []),
  },
  {
    key: 'brugada',
    name: 'Brugada pattern',
    shape: 'ST starts high and slopes down into an inverted T wave',
    line: 'V1 and V2 only',
    lead: 'V1',
    spec: DRAWN.brugadaV1,
    map: lmap(['V1', 'V2'], []),
  },
];
const SYM = { up: '▲', down: '▼', level: '–' };

// The 12 leads in the standard layout, each cell marked up, down or level.
const CELL_W = 42;
const CELL_H = 21;
function leadMap(g, x, y, map, cw = CELL_W) {
  const mg = el('g', { class: 'dgx-lmap' }, g);
  LAYOUT_12.forEach((row, r) =>
    row.forEach((name, c) => {
      const s = map[name];
      const cx = x + c * cw;
      const cy = y + r * CELL_H;
      el('rect', { x: f1(cx + 0.5), y: f1(cy + 0.5), width: cw - 1, height: CELL_H - 1, class: `dgx-cell ${s}`, 'data-lead': name, 'data-st': s }, mg);
      text(mg, cx + cw / 2, cy + 14.5, `${name} ${SYM[s]}`, { size: 11, anchor: 'middle', cls: `dgx-cell-t ${s}` });
    }),
  );
  return { w: 4 * cw, h: 3 * CELL_H };
}

export function stLookalikesDiagram(root) {
  return figure(root, 'dgx-look', {
    label:
      'Seven causes of ST elevation, one per row, each with a drawn beat, a map of the 12 leads marked raised, lowered or level, and ' +
      'the feature that tells it apart. ' +
      LOOKALIKES.map((l) => {
        const up = LAYOUT_12.flat().filter((n) => l.map[n] === MAP_UP);
        const dn = LAYOUT_12.flat().filter((n) => l.map[n] === MAP_DOWN);
        return `${l.name}: ${l.shape}; raised in ${up.join(', ')}${dn.length ? `, lowered in ${dn.join(', ')}` : ', lowered in none'}. ${l.line}.`;
      }).join(' '),
    caption: 'Drawn examples, not from the simulator. ▲ ST raised, ▼ ST lowered, – level.',
    draw(svg, W) {
      const info = { rows: [] };
      let y = 2;
      // The key.
      const kg = el('g', { class: 'dgx-key' }, svg);
      let kx = 2;
      for (const [s, word] of [['up', 'ST raised'], ['down', 'ST lowered'], ['level', 'level']]) {
        const w = 30 + textW(word, FS) + 14;
        if (kx + w > W - 2) {
          kx = 2;
          y += 24;
        }
        el('rect', { x: f1(kx), y: f1(y), width: 24, height: 18, class: `dgx-cell ${s}` }, kg);
        text(kg, kx + 12, y + 13.5, SYM[s], { size: 11, anchor: 'middle', cls: `dgx-cell-t ${s}` });
        text(kg, kx + 30, y + 13.5, word, { cls: 'dgx-key-t' });
        kx += w;
      }
      y += 28;
      // One scale for every beat, so the rows compare: small squares of q px,
      // the tallest beat (deep S waves) about 130 px. Each beat's paper is
      // cropped to its own trace, so short beats take short rows.
      const span = BEAT_MM[1] - BEAT_MM[0];
      const ranges = LOOKALIKES.map((L) => {
        const ys = drawnPts(L.spec).filter((p) => p[0] >= BEAT_MM[0] && p[0] <= BEAT_MM[1]).map((p) => p[1]);
        return [Math.floor(Math.min(...ys) - 0.6), Math.ceil(Math.max(...ys) + 0.6)];
      });
      const tallest = Math.max(...ranges.map(([lo, hi]) => hi - lo));
      const cellW = W < 300 ? 38 : CELL_W;
      const mapW = 4 * cellW;
      const mapH = 3 * CELL_H;
      const gap = W < 300 ? 8 : 14;
      // The beat's width: up to 5.6 px a small square; on a phone, what is
      // left beside the lead map.
      const q = Math.min(5.6, 130 / tallest, (W - 4 - mapW - gap) / span);
      const beatW = q * span;
      // Wide: name and features | beat | map, in one line. Otherwise the
      // words above, the beat and the map side by side under them.
      const wide = W - mapW - beatW - 2 * gap - 4 >= 150;
      const besides = true;
      const textCol = wide ? W - mapW - beatW - 2 * gap - 4 : W - 4;
      const rowGap = wide ? 12 : 16;
      LOOKALIKES.forEach((L, i) => {
        const g = el('g', { class: 'dgx-look-row', 'data-key': L.key }, svg);
        if (i) el('line', { x1: 2, x2: f1(W - 2), y1: f1(y - rowGap / 2 - 1), y2: f1(y - rowGap / 2 - 1), class: 'dgx-divider' }, g);
        const [lo, hi] = ranges[i];
        const bh = (hi - lo) * q;
        const nameL = wrap(`${String.fromCharCode(97 + i)}. ${L.name}`, textCol, 12.5, true);
        const shapeL = wrap(L.shape, textCol, FS);
        const lineL = wrap(L.line, textCol, FS, true);
        const tg = el('g', { class: 'dgx-look-text' }, g);
        let ty = y + 12.5 * 0.85;
        text(tg, 2, ty, nameL, { size: 12.5, bold: true, cls: 'dgx-look-name' });
        ty += blockH(nameL.length, 12.5) + 3;
        text(tg, 2, ty, shapeL, { cls: 'dgx-look-shape' });
        ty += blockH(shapeL.length) + 3;
        text(tg, 2, ty, lineL, { bold: true, cls: 'dgx-look-line' });
        const textH = ty - y + blockH(lineL.length) - FS * 0.85;
        const art = Math.max(bh, mapH);
        let rowH;
        let bx;
        let by;
        let mx;
        if (wide) {
          bx = W - 2 - mapW - gap - beatW;
          mx = W - 2 - mapW;
          by = y;
          rowH = Math.max(textH, art);
        } else {
          bx = 2;
          mx = W - 2 - mapW;
          by = y + textH + 6;
          rowH = textH + 6 + art;
        }
        // Beat and map centred on each other.
        const D = drawnPanel(g, { x: bx, y: by + (art - bh) / 2, q, mx0: BEAT_MM[0], mx1: BEAT_MM[1], my0: lo, my1: hi, spec: L.spec, lead: L.lead });
        leadMap(g, mx, by + (art - mapH) / 2, L.map, cellW);
        info.rows.push({ key: L.key, pts: D.pts, h: bh });
        y += rowH + rowGap;
      });
      return { height: y - rowGap + 2, info: { ...info, wide, besides, q } };
    },
  });
}
