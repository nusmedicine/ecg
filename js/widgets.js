// Small SVG/DOM helpers and shared figures used by all islands.

import { FRONTAL_LEADS, CHEST_LEADS, LEADS_12, leadDir, traceFor } from './engine.js';

const NS = 'http://www.w3.org/2000/svg';

export function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

export function h(tag, props = {}, parent) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  if (parent) parent.appendChild(e);
  return e;
}

export const rad = (d) => (d * Math.PI) / 180;
export const deg = (r) => (r * 180) / Math.PI;
export const normDeg = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

const show = (e, on) => (e.style.display = on ? '' : 'none');
const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

// Make an SVG element behave like a button for mouse and keyboard.
function clickable(e, label, fn) {
  e.setAttribute('tabindex', 0);
  e.setAttribute('role', 'button');
  e.setAttribute('aria-label', label);
  e.addEventListener('click', fn);
  e.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      fn();
    }
  });
}

export function setLine(line, x1, y1, x2, y2) {
  line.setAttribute('x1', x1);
  line.setAttribute('y1', y1);
  line.setAttribute('x2', x2);
  line.setAttribute('y2', y2);
}

// An arrow whose head is drawn by hand, so no shared <marker> ids are needed.
export function arrow(parent, cls) {
  const g = el('g', { class: cls }, parent);
  const line = el('line', {}, g);
  const head = el('polygon', {}, g);
  return {
    g,
    set(x1, y1, x2, y2) {
      const L = Math.hypot(x2 - x1, y2 - y1);
      const a = Math.atan2(y2 - y1, x2 - x1);
      const s = Math.min(10, L);
      setLine(line, x1, y1, x2 - s * 0.6 * Math.cos(a), y2 - s * 0.6 * Math.sin(a));
      const p = (da) => `${x2 - s * Math.cos(a + da)},${y2 - s * Math.sin(a + da)}`;
      head.setAttribute('points', `${x2},${y2} ${p(-0.42)} ${p(0.42)}`);
      g.style.display = L < 1.5 ? 'none' : '';
    },
  };
}

// Arrow lengths are compressed for display so the small P and T arrows stay
// visible next to the QRS. Directions are untouched.
export function compressor(maxMag, R) {
  return (x, y) => {
    const m = Math.hypot(x, y);
    if (m < 1e-6) return [0, 0];
    const k = (R * (m / maxMag) ** 0.6) / m;
    return [x * k, y * k];
  };
}

// Index of the sample nearest time t. Samples are evenly spaced from t = 0.
export function sampleIndex(samples, t) {
  const dt = samples.t[1] - samples.t[0] || 1;
  return Math.min(samples.t.length - 1, Math.max(0, Math.round(t / dt)));
}

// Pointer position in the SVG's own viewBox units.
export function svgPoint(svg, e) {
  const r = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal;
  return [((e.clientX - r.left) / r.width) * vb.width, ((e.clientY - r.top) / r.height) * vb.height];
}

// Calls cb('start' | 'move', x, y) while the pointer is dragged over the SVG.
export function onDrag(svg, cb) {
  let active = false;
  svg.addEventListener('pointerdown', (e) => {
    active = true;
    svg.setPointerCapture(e.pointerId);
    cb('start', ...svgPoint(svg, e));
    e.preventDefault();
  });
  svg.addEventListener('pointermove', (e) => {
    if (active) cb('move', ...svgPoint(svg, e));
  });
  const stop = () => (active = false);
  svg.addEventListener('pointerup', stop);
  svg.addEventListener('pointercancel', stop);
}

// A camera marker: a "+" badge with a label beside it.
export function camera(parent) {
  const g = el('g', { class: 'cam' }, parent);
  const dotEl = el('circle', { r: 11 }, g);
  const plus = el('text', { class: 'cam-plus', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, g);
  plus.textContent = '+';
  const label = el('text', { class: 'cam-label', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, g);
  return {
    g,
    set(c, r, angleDeg, text) {
      const a = rad(angleDeg);
      const x = c + r * Math.cos(a);
      const y = c + r * Math.sin(a);
      dotEl.setAttribute('cx', x);
      dotEl.setAttribute('cy', y);
      plus.setAttribute('x', x);
      plus.setAttribute('y', y);
      label.setAttribute('x', c + (r + 26) * Math.cos(a));
      label.setAttribute('y', c + (r + 22) * Math.sin(a));
      label.textContent = text;
    },
  };
}

// ---------------------------------------------------------------------------
// Comparing a trace with the normal beat. The area between the two curves is
// shaded: one colour where the trace is above normal, another where it is
// below. All geometry is in data units (s, mV) so the small strips and the
// enlarged lead share it and only map it to their own pixels.
// ---------------------------------------------------------------------------

// Differences smaller than this (mV) are not worth drawing the eye to.
export const MIN_DIFF = 0.02;

const setPath = (p, d) => (d ? p.setAttribute('d', d) : p.removeAttribute('d'));

// Number of entries of the sorted array ts that are <= t.
function countUpTo(ts, t) {
  let lo = 0;
  let hi = ts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ts[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// The reference resampled at the trace's sample times. Usually both come
// from sampleBeat with the same step, and the reference is used as it is.
export function alignRef(t, refT, refV) {
  const n = refT.length;
  if (n === t.length && refT[0] === t[0] && refT[n - 1] === t[t.length - 1]) return refV;
  return t.map((s) => {
    const j = Math.min(n - 1, Math.max(1, countUpTo(refT, s)));
    const f = Math.min(1, Math.max(0, (s - refT[j - 1]) / (refT[j] - refT[j - 1] || 1)));
    return refV[j - 1] + f * (refV[j] - refV[j - 1]);
  });
}

// Closed polygons, in (s, mV), covering the area between trace v and
// reference ref: `above` where v > ref, `below` where v < ref. Each polygon
// runs along the trace left to right and back along the reference, and
// starts and ends where the two curves cross (found by linear interpolation
// between samples), so its area is exactly the integral of the (piecewise
// linear) difference over that stretch. A stretch whose largest difference is under minDiff is
// dropped as a whole: cutting a polygon at the threshold would leave a
// visible vertical edge, and these slivers are invisible anyway.
export function differenceRegions(t, v, ref, minDiff = MIN_DIFF) {
  const out = { above: [], below: [] };
  const n = Math.min(t.length, v.length, ref.length);
  let sign = 0; // sign of the stretch being built; 0 = none open
  let top = []; // along the trace
  let bot = []; // along the reference
  let peak = 0;
  const close = () => {
    if (sign && peak >= minDiff && top.length > 1) out[sign > 0 ? 'above' : 'below'].push([...top, ...bot.reverse()]);
    sign = 0;
    top = [];
    bot = [];
    peak = 0;
  };
  const open = (s, start) => {
    sign = s;
    top = start ? [start] : [];
    bot = start ? [start] : [];
  };
  for (let i = 0; i < n; i++) {
    const d = v[i] - ref[i];
    const s = d > 0 ? 1 : d < 0 ? -1 : 0;
    if (!s && !sign) continue; // the curves coincide and nothing is open
    if (s !== sign) {
      if (s === 0) {
        // The curves touch exactly at this sample: it ends the stretch.
        top.push([t[i], v[i]]);
        bot.push([t[i], ref[i]]);
        close();
        continue;
      }
      if (sign) {
        // Opposite signs: the curves cross between samples i - 1 and i.
        const d0 = v[i - 1] - ref[i - 1];
        const f = d0 / (d0 - d);
        const cross = [t[i - 1] + f * (t[i] - t[i - 1]), v[i - 1] + f * (v[i] - v[i - 1])];
        top.push(cross);
        bot.push(cross);
        close();
        open(s, cross);
      } else {
        // Leaving a touching point (or the very first sample).
        open(s, i > 0 ? [t[i - 1], v[i - 1]] : null);
      }
    }
    top.push([t[i], v[i]]);
    bot.push([t[i], ref[i]]);
    peak = Math.max(peak, Math.abs(d));
  }
  close();
  return out;
}

// SVG path data for a list of polygons, mapped through X and Y.
export function regionsPath(polys, X, Y) {
  let d = '';
  for (const poly of polys) {
    d += 'M' + poly.map(([t, v]) => `${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join('L') + 'Z';
  }
  return d;
}

// Fill the two shading paths for a trace against its reference (or clear
// them). Called only when the data change, never per animation frame.
function drawShading(above, below, t, v, ref, X, Y) {
  const r = ref ? differenceRegions(t, v, ref) : { above: [], below: [] };
  setPath(above, regionsPath(r.above, X, Y));
  setPath(below, regionsPath(r.below, X, Y));
}

// Pre-formatted "x,y" points, so that revealing the trace up to the cursor
// on every animation frame is a join rather than a recomputation.
const points = (t, v, X, Y, from = 0, to = t.length) => {
  const out = [];
  for (let i = from; i < to; i++) out.push(`${X(t[i]).toFixed(1)},${Y(v[i]).toFixed(1)}`);
  return out;
};
const joinPoints = (pts, n = pts.length) => (n > 0 ? 'M' + pts.slice(0, n).join('L') : '');

// ---------------------------------------------------------------------------
// One ECG strip. setData() supplies the whole beat; setTime() reveals it up
// to the cursor (the rest stays as a faint ghost). With `fixed` the whole
// trace is always shown, as on a printed ECG. setRef() adds the "normal"
// trace behind it as a thin grey line, and shades the difference.
// ---------------------------------------------------------------------------
export function makeTrace(parent, { w = 520, h: ht = 150, tmax = 0.8, mv = 1.4, label = '', fixed = false } = {}) {
  const X = (t) => (t / tmax) * w;
  const Y = (v) => ht / 2 - (v / mv) * (ht / 2 - 4);
  const svg = el('svg', { viewBox: `0 0 ${w} ${ht}`, class: `ecg-svg ecg-trace${fixed ? ' fixed' : ''}` }, parent);
  for (let t = 0; t <= tmax + 1e-9; t += 0.2) el('line', { x1: X(t), x2: X(t), y1: 0, y2: ht, class: 'grid' }, svg);
  for (let m = -Math.floor(mv / 0.5) * 0.5; m <= mv; m += 0.5) {
    el('line', { x1: 0, x2: w, y1: Y(m), y2: Y(m), class: m === 0 ? 'grid base' : 'grid' }, svg);
  }
  // Shading under the lines, so both curves stay crisp on top of it.
  const above = el('path', { class: 'shade above' }, svg);
  const below = el('path', { class: 'shade below' }, svg);
  const ref = el('path', { class: 'ref' }, svg);
  const ghost = el('path', { class: 'ghost' }, svg);
  const live = el('path', { class: 'live' }, svg);
  const cursor = el('line', { class: 'cursor', y1: 0, y2: ht }, svg);
  const pen = el('circle', { class: 'pen', r: 3.5 }, svg);
  if (fixed) {
    show(cursor, false);
    show(pen, false);
  }
  const text = el('text', { x: 6, y: 15, class: 'trace-label' }, svg);
  text.textContent = label;

  let ts = [];
  let vals = [];
  let pts = [];
  let refT = null;
  let refV = null;
  const shade = () => drawShading(above, below, ts, vals, ts.length && refV ? alignRef(ts, refT, refV) : null, X, Y);
  return {
    svg,
    setLabel(s) {
      text.textContent = s;
    },
    setData(t, v) {
      ts = t;
      vals = v;
      pts = points(ts, vals, X, Y);
      setPath(fixed ? live : ghost, joinPoints(pts));
      shade();
    },
    setRef(t, v) {
      refT = t || null;
      refV = t ? v : null;
      setPath(ref, t ? joinPoints(points(t, v, X, Y)) : '');
      svg.classList.toggle('has-ref', !!t);
      shade();
    },
    setTime(t) {
      if (fixed) return;
      const n = countUpTo(ts, t);
      setPath(live, joinPoints(pts, n));
      const i = Math.max(0, n - 1);
      cursor.setAttribute('x1', X(t));
      cursor.setAttribute('x2', X(t));
      pen.setAttribute('cx', X(t));
      pen.setAttribute('cy', Y(vals[i] ?? 0));
    },
  };
}

// Play/pause button plus a scrubber. Loops in slow motion.
export function makePlayer(parent, { duration, speed = 0.12, start = 0, onTime }) {
  const bar = h('div', { className: 'ecg-player' }, parent);
  const btn = h('button', { type: 'button', textContent: '▶ Play', className: 'btn btn-sm btn-primary' }, bar);
  const rng = h('input', { type: 'range', min: 0, max: duration, step: 0.002 }, bar);
  rng.setAttribute('aria-label', 'Time within the beat');
  const out = h('span', { className: 'ecg-time' }, bar);
  let t = start;
  let playing = false;
  let last = 0;
  const set = (v) => {
    t = v;
    rng.value = v;
    out.textContent = `${Math.round(v * 1000)} ms`;
    onTime(v);
  };
  const frame = (now) => {
    if (!playing) return;
    t += ((now - last) / 1000) * speed;
    last = now;
    if (t >= duration) t = 0;
    set(t);
    requestAnimationFrame(frame);
  };
  btn.onclick = () => {
    playing = !playing;
    btn.textContent = playing ? '❚❚ Pause' : '▶ Play';
    if (playing) {
      last = performance.now();
      requestAnimationFrame(frame);
    }
  };
  rng.oninput = () => set(+rng.value);
  set(start);
  return { set };
}

// ---------------------------------------------------------------------------
// A plane of cameras: the frontal (limb lead) circle or the horizontal (chest
// lead) circle, with the heart arrow drawn from the centre.
// ---------------------------------------------------------------------------
export const FRONTAL_PLANE = {
  title: 'Frontal plane: facing the patient',
  leads: FRONTAL_LEADS,
  labels: ['head', "patient's left", 'feet', "patient's right"],
};
export const CHEST_PLANE = {
  title: 'Horizontal plane: a slice through the chest, seen from above',
  leads: CHEST_LEADS,
  labels: ['back', "patient's left", 'front of chest', "patient's right"],
};

export function planeView(parent, { title, leads, labels, pick }) {
  const S = 300;
  const c = S / 2;
  const R = 96;
  const fig = h('figure', { className: 'ecg-plane' }, parent);
  h('figcaption', { textContent: title }, fig);
  const svg = el('svg', { viewBox: `0 0 ${S} ${S}`, class: 'ecg-svg' }, fig);
  el('circle', { cx: c, cy: c, r: R, class: 'rim' }, svg);
  const at = [
    [c, 12],
    [S - 4, c - 24],
    [c, S - 5],
    [4, c - 24],
  ];
  labels.forEach((text, i) => {
    const anchor = i === 1 ? 'end' : i === 3 ? 'start' : 'middle';
    const t = el('text', { x: at[i][0], y: at[i][1], class: 'side-label', 'text-anchor': anchor }, svg);
    t.textContent = text;
  });
  // Marks sit under the axes so the lead names stay readable.
  const markLayer = el('g', { class: 'marks' }, svg);
  const axes = {};
  const marks = {};
  for (const [name, angle] of Object.entries(leads)) {
    const a = rad(angle);
    const g = el('g', { class: pick ? 'axis12 pickable' : 'axis12' }, svg);
    setLine(el('line', {}, g), c, c, c + R * Math.cos(a), c + R * Math.sin(a));
    const t = el(
      'text',
      {
        x: c + (R + 15) * Math.cos(a),
        y: c + (R + 13) * Math.sin(a),
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
      },
      g,
    );
    t.textContent = name;
    if (pick) clickable(g, `Highlight lead ${name}`, () => pick(name));
    axes[name] = g;
    marks[name] = el('circle', { cx: c + R * Math.cos(a), cy: c + R * Math.sin(a), r: 0, class: 'mark' }, markLayer);
    show(marks[name], false);
  }
  const vec2 = arrow(svg, 'inj');
  show(vec2.g, false);
  const vec = arrow(svg, 'vec');
  el('circle', { cx: c, cy: c, r: 3, class: 'origin' }, svg);

  return {
    svg,
    c,
    R,
    axes,
    vec,
    vec2,
    // Highlight one lead (and un-highlight the rest of this plane).
    highlight(name) {
      for (const [n, g] of Object.entries(axes)) g.classList.toggle('hl', n === name);
    },
    // A dot on the rim at each lead, sized by the value (mV) that lead sees.
    setMarks(map) {
      for (const [name, m] of Object.entries(marks)) {
        const v = map ? map[name] : null;
        const ok = v != null && Math.abs(v) >= 0.02;
        show(m, ok);
        if (!ok) continue;
        m.setAttribute('r', Math.min(16, 3 + 40 * Math.abs(v)));
        m.setAttribute('class', `mark ${v > 0 ? 'pos' : 'neg'}`);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// A schematic heart seen from the front (patient's right on screen left).
// Regions are lit to show which parts are depolarising or repolarising.
// ---------------------------------------------------------------------------

// Where each kind of pacemaker sits on the picture.
const HEART_SITES = {
  sa: [[86, 74]],
  atrium: [[212, 76]],
  lowatrium: [[128, 116]],
  junction: [[150, 114]],
  ventricle: [[182, 238]],
  af: [
    [78, 96],
    [112, 70],
    [124, 104],
    [172, 66],
    [214, 88],
    [198, 106],
  ],
};

export function heartView(parent) {
  const fig = h('figure', { className: 'ecg-plane ecg-heart' }, parent);
  h('figcaption', { textContent: 'The heart from the front (schematic)' }, fig);
  const svg = el('svg', { viewBox: '0 0 300 290', class: 'ecg-svg' }, fig);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Schematic heart showing which parts are active');

  const parts = {};
  const part = (id, tag, attrs, kind) => (parts[id] = el(tag, { ...attrs, class: `hp ${kind}` }, svg));
  // Back to front: atria, ventricles, then the wiring on top.
  part('la', 'ellipse', { cx: 190, cy: 84, rx: 44, ry: 32 }, 'chamber');
  part('ra', 'ellipse', { cx: 105, cy: 92, rx: 44, ry: 36 }, 'chamber');
  part('rv', 'path', { d: 'M68,128 Q110,112 150,116 L176,256 Q168,264 160,255 Q82,200 68,128 Z' }, 'chamber');
  part('lv', 'path', { d: 'M150,116 Q195,108 236,120 Q252,190 192,254 Q184,262 176,256 Z' }, 'chamber');
  part('base', 'path', { d: 'M72,128 Q150,104 234,121' }, 'band');
  part('septum', 'line', { x1: 150, y1: 118, x2: 175, y2: 250 }, 'septum');
  part('pathL', 'path', { d: 'M228,100 C244,106 246,120 238,134' }, 'acc');
  part('pathR', 'path', { d: 'M66,104 C54,112 56,126 70,136' }, 'acc');
  part('his', 'polyline', { points: '150,120 158,165' }, 'wire');
  part('rbb', 'polyline', { points: '158,165 140,215 112,190' }, 'wire');
  part('lbb', 'polyline', { points: '158,165 178,225 212,190' }, 'wire');
  part('sa', 'circle', { cx: 86, cy: 74, r: 5 }, 'node');
  part('avn', 'circle', { cx: 150, cy: 114, r: 5 }, 'node');
  show(parts.pathL, false);
  show(parts.pathR, false);

  for (const [s, x, y] of [
    ['RA', 100, 100],
    ['LA', 192, 90],
    ['RV', 106, 160],
    ['LV', 210, 162],
  ]) {
    el('text', { x, y, class: 'heart-label', 'text-anchor': 'middle' }, svg).textContent = s;
  }

  // A cross over the middle of each bundle branch.
  const cross = (x, y) => {
    const g = el('g', { class: 'block' }, svg);
    setLine(el('line', {}, g), x - 7, y - 7, x + 7, y + 7);
    setLine(el('line', {}, g), x - 7, y + 7, x + 7, y - 7);
    show(g, false);
    return g;
  };
  const blocks = { right: cross(149, 190), left: cross(168, 195) };
  const foci = el('g', {}, svg);

  return {
    svg,
    light({ on = [], repol = [] } = {}) {
      for (const [id, p] of Object.entries(parts)) {
        const isOn = on.includes(id);
        p.classList.toggle('on', isOn);
        p.classList.toggle('repol', !isOn && repol.includes(id));
      }
    },
    set({ block = null, pathway = null, site = null } = {}) {
      show(blocks.right, block === 'right');
      show(blocks.left, block === 'left');
      show(parts.pathL, pathway === 'left');
      show(parts.pathR, pathway === 'right');
      foci.replaceChildren();
      const small = site === 'af';
      for (const [x, y] of HEART_SITES[site] || []) {
        const g = el('g', { class: 'focus' }, foci);
        el('circle', { cx: x, cy: y, r: small ? 3.5 : 5.5, class: 'focus-ring' }, g);
        el('circle', { cx: x, cy: y, r: small ? 3.5 : 5.5, class: 'focus-dot' }, g);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Key to the comparison with the normal beat. Each swatch is drawn with the
// same classes as the figure, so it cannot drift out of step with the CSS.
// ---------------------------------------------------------------------------
export function refKey(parent) {
  const key = h('div', { className: 'ecg-key' }, parent);
  const item = (text, draw) => {
    const span = h('span', { className: 'ecg-key-item' }, key);
    const svg = el('svg', { viewBox: '0 0 22 12', class: 'ecg-key-sw', 'aria-hidden': 'true' }, span);
    draw(svg);
    h('span', { textContent: text }, span);
  };
  const swatch = (cls) => (svg) => el('rect', { x: 0.5, y: 0.5, width: 21, height: 11, class: cls }, svg);
  item('above normal', swatch('shade above'));
  item('below normal', swatch('shade below'));
  item('normal beat', (svg) => el('line', { x1: 0, y1: 6, x2: 22, y2: 6, class: 'zoom-ref' }, svg));
  return key;
}

// ---------------------------------------------------------------------------
// The enlarged lead: one lead of a leadGrid drawn several times larger, with
// a time axis in ms and an amplitude grid in mV, zoomed in time to the part
// of the beat that matters. Built by leadGrid({ zoom: true }).
// ---------------------------------------------------------------------------
export const ZOOM_WINDOWS = [
  ['beat', 'Whole beat'],
  ['qrs', 'QRS and ST'],
];

// Time window [from, to] (s) for a zoom mode, from the marks of the beat and
// of its reference (either may be missing): the window must hold both, or
// the comparison is cut off. Without marks (rhythm strips) it is everything.
export function zoomWindow(mode, marksList, duration) {
  const ms = marksList.filter(Boolean);
  if (!ms.length) return [0, duration];
  const earliest = (k) => Math.min(...ms.map((m) => m[k] ?? m.qOn)); // no P wave: start from the QRS
  const latest = (k) => Math.max(...ms.map((m) => m[k]));
  const [a, b] =
    mode === 'qrs' ? [earliest('qOn') - 0.04, latest('qOff') + 0.2] : [earliest('pOn') - 0.04, latest('tOff') + 0.04];
  return [Math.max(0, a), Math.min(duration, b)];
}

// Layout of the enlarged lead in its own viewBox units. The margins hold the
// tick labels; the plot itself is a nested <svg>, which clips the curves to
// the window without needing a clipPath id.
const ZOOM = { w: 640, h: 292, left: 56, right: 14, top: 8, bottom: 32 };
const PLOT_W = ZOOM.w - ZOOM.left - ZOOM.right;
const PLOT_H = ZOOM.h - ZOOM.top - ZOOM.bottom;
// Squares as on ECG paper: small 40 ms by 0.1 mV, large 200 ms by 0.5 mV.
const SMALL_T = 0.04;
const fmtMv = (k) => (k === 0 ? '0' : (k / 10).toFixed(1).replace('-', '−'));

function leadZoom(parent, { leads, mv, fixed, lead: first, frame, onSelect }) {
  let data = null;
  let ref = null;
  let lead = first;
  let mode = 'beat';
  let win = [0, 1];
  let now = 0;
  let ts = []; // sample times of the shown beat
  let vals = []; // the shown lead
  let pts = []; // formatted points inside the window, from sample index `from`
  let from = 0;

  const xl = (t) => ((t - win[0]) / (win[1] - win[0])) * PLOT_W;
  const yl = (v) => PLOT_H / 2 - (v / mv) * (PLOT_H / 2);

  const box = h('div', { className: 'ecg-zoom' }, parent);
  const head = h('div', { className: 'ecg-zoom-head' }, box);
  const pickWrap = h('label', { className: 'ecg-zoom-pick' }, head);
  h('span', { textContent: 'Enlarged lead' }, pickWrap);
  const select = h('select', { className: 'form-select form-select-sm' }, pickWrap);
  for (const n of leads) h('option', { value: n, textContent: n }, select);
  select.onchange = () => onSelect(select.value);
  const modeCtl = choice(head, 'Show', ZOOM_WINDOWS, mode, (m) => {
    mode = m;
    redraw();
  });
  const key = refKey(head);

  const svg = el('svg', { viewBox: `0 0 ${ZOOM.w} ${ZOOM.h}`, class: 'ecg-svg ecg-zoom-svg' }, box);
  svg.setAttribute('role', 'img');
  el('rect', { x: ZOOM.left, y: ZOOM.top, width: PLOT_W, height: PLOT_H, class: 'zoom-paper' }, svg);
  const plot = el('svg', { x: ZOOM.left, y: ZOOM.top, width: PLOT_W, height: PLOT_H, class: 'zoom-plot' }, svg);
  const tGrid = el('g', {}, plot);
  const steps = Math.floor(mv * 10 + 1e-9);
  for (let k = -steps; k <= steps; k++) {
    const y = yl(k / 10);
    el('line', { x1: 0, x2: PLOT_W, y1: y, y2: y, class: `zgrid${k === 0 ? ' base' : k % 5 ? '' : ' major'}` }, plot);
    if (k % 5) continue;
    const t = el('text', { x: ZOOM.left - 7, y: ZOOM.top + y + 4, 'text-anchor': 'end', class: 'zoom-tick' }, svg);
    t.textContent = fmtMv(k);
  }
  const above = el('path', { class: 'shade above' }, plot);
  const below = el('path', { class: 'shade below' }, plot);
  const refLine = el('path', { class: 'zoom-ref' }, plot);
  const ghost = el('path', { class: 'zoom-ghost' }, plot);
  const live = el('path', { class: 'zoom-live' }, plot);
  const cursor = el('line', { class: 'zoom-cursor', y1: 0, y2: PLOT_H }, plot);
  const pen = el('circle', { class: 'zoom-pen', r: 4.5 }, plot);
  show(cursor, false);
  show(pen, false);
  const tLabels = el('g', {}, svg);
  const unit = (text, y) => {
    el('text', { x: ZOOM.left - 7, y, 'text-anchor': 'end', class: 'zoom-unit' }, svg).textContent = text;
  };
  unit('mV', ZOOM.top + 12);
  unit('ms', ZOOM.top + PLOT_H + 20);
  const title = el('text', { x: ZOOM.left + 8, y: ZOOM.top + 20, class: 'zoom-title' }, svg);

  // Grid lines every 40 ms and a label under each. Labels at odd multiples
  // of 40 ms carry `odd`, so a narrow screen can drop every other one.
  function drawTimeAxis() {
    tGrid.replaceChildren();
    tLabels.replaceChildren();
    for (let k = Math.ceil(win[0] / SMALL_T - 1e-6); k * SMALL_T <= win[1] + 1e-6; k++) {
      const x = xl(k * SMALL_T);
      el('line', { x1: x, x2: x, y1: 0, y2: PLOT_H, class: k % 5 ? 'zgrid' : 'zgrid major' }, tGrid);
      const cls = k % 2 ? 'zoom-tick odd' : 'zoom-tick';
      const t = el('text', { x: ZOOM.left + x, y: ZOOM.top + PLOT_H + 20, 'text-anchor': 'middle', class: cls }, tLabels);
      t.textContent = String(k * 40);
    }
  }

  function describe() {
    const span = `${Math.round(win[0] * 1000)} to ${Math.round(win[1] * 1000)} ms`;
    const cmp = ref ? ', drawn over the normal beat, with the differences shaded' : '';
    svg.setAttribute('aria-label', `Lead ${lead} enlarged, ${span}${cmp}`);
  }

  // Everything that depends on the data, the lead or the window. Not called
  // per animation frame: setTime only reveals the pre-formatted points.
  function redraw() {
    select.value = lead;
    title.textContent = `Lead ${lead}`;
    key.hidden = !ref;
    svg.classList.toggle('has-ref', !!ref);
    if (!data) return describe();
    const dir = leadDir(lead);
    ts = data.t;
    vals = traceFor(data, dir);
    const refVals = ref ? alignRef(ts, ref.t, traceFor(ref, dir)) : null;
    win = zoomWindow(mode, frame || [data.marks, ref && ref.marks], ts[ts.length - 1]);
    drawTimeAxis();
    // Only the samples in the window, plus one either side so the lines run to the edges.
    from = Math.max(0, countUpTo(ts, win[0]) - 1);
    const to = Math.min(ts.length, countUpTo(ts, win[1]) + 1);
    pts = points(ts, vals, xl, yl, from, to);
    setPath(fixed ? live : ghost, joinPoints(pts));
    setPath(refLine, refVals ? joinPoints(points(ts, refVals, xl, yl, from, to)) : '');
    drawShading(above, below, ts, vals, refVals, xl, yl);
    describe();
    setTime(now);
  }

  function setTime(t) {
    now = t;
    if (fixed || !data) return;
    const n = countUpTo(ts, t);
    setPath(live, joinPoints(pts, n - from));
    const x = xl(t);
    const inside = x >= 0 && x <= PLOT_W;
    show(cursor, inside);
    show(pen, inside);
    if (!inside) return;
    setLine(cursor, x, 0, x, PLOT_H);
    pen.setAttribute('cx', x);
    pen.setAttribute('cy', yl(vals[Math.max(0, n - 1)] ?? 0));
  }

  redraw();
  return {
    el: box,
    svg,
    show(name) {
      if (name === lead && data) return;
      lead = name;
      redraw();
    },
    setData(samples) {
      data = samples;
      redraw();
    },
    setRef(samples) {
      ref = samples || null;
      redraw();
    },
    setMode(m) {
      mode = m;
      modeCtl.set(m);
      redraw();
    },
    setTime,
    // What is on show, for chapters (and tests) that need to know.
    state: () => ({ lead, mode, window: [...win] }),
  };
}

// ---------------------------------------------------------------------------
// A grid of strips, one per lead, each the projection of the same arrow.
// With `zoom` an enlarged view of the highlighted lead sits under the grid,
// with a key whenever a reference beat is set. `zoom` is true or an object:
//   lead : the lead shown first (default II)
//   frame: a list of beat marks that fixes the time windows, whatever the
//          data. Quizzes need it: windows fitted to each case would give
//          away its intervals in the axis labels.
// Picking a strip, or a lead in the enlarged view's menu, calls
// onPick(name) (which should end in highlight(name)) or, if there is no
// onPick, highlights the lead directly.
// ---------------------------------------------------------------------------
export function leadGrid(
  parent,
  { leads = LEADS_12, cols = 4, w = 200, h: ht = 110, tmax = 0.8, mv = 1.4, fixed = false, onPick, zoom = false } = {},
) {
  const grid = h('div', { className: 'ecg-grid12' }, parent);
  grid.style.setProperty('--cols', cols);
  // On a phone, grids wider than two columns fold to two.
  if (cols <= 2) grid.classList.add('keep-cols');
  const pickLead = (name) => (onPick ? onPick(name) : highlight(name));
  const traces = {};
  for (const name of leads) {
    const t = makeTrace(grid, { w, h: ht, tmax, mv, label: name, fixed });
    if (onPick) {
      t.svg.classList.add('pickable');
      clickable(t.svg, `Highlight lead ${name}`, () => onPick(name));
    } else if (zoom) {
      // Pointer only: without onPick the strips are plain pictures to
      // assistive technology, and the enlarged view's menu is the keyboard route.
      t.svg.classList.add('pickable');
      t.svg.addEventListener('click', () => pickLead(name));
    }
    traces[name] = t;
  }
  const firstLead = zoom?.lead || (leads.includes('II') ? 'II' : leads[0]);
  const big = zoom
    ? leadZoom(parent, { leads, mv, fixed, lead: firstLead, frame: zoom.frame || null, onSelect: pickLead })
    : null;

  function highlight(name) {
    for (const [n, t] of Object.entries(traces)) t.svg.classList.toggle('hl', n === name);
    if (big && leads.includes(name)) big.show(name);
  }
  if (big) highlight(firstLead);

  return {
    el: grid,
    traces,
    zoom: big,
    set(samples) {
      for (const name of leads) traces[name].setData(samples.t, traceFor(samples, leadDir(name)));
      if (big) big.setData(samples);
    },
    setRef(samples) {
      for (const name of leads) {
        if (samples) traces[name].setRef(samples.t, traceFor(samples, leadDir(name)));
        else traces[name].setRef(null);
      }
      if (big) big.setRef(samples);
    },
    setTime(t) {
      for (const name of leads) traces[name].setTime(t);
      if (big) big.setTime(t);
    },
    highlight,
  };
}

// ---------------------------------------------------------------------------
// Ladder (Lewis) diagram. Same width and time scale as a makeTrace of the
// same w and tmax, so it lines up under the strip.
// ---------------------------------------------------------------------------
export function ladder(parent, { w = 900, duration = 6 } = {}) {
  const A = 22; // A / AV boundary
  const V = 58; // AV / V boundary
  const B = 80; // bottom
  const X = (t) => (t / duration) * w;
  const svg = el('svg', { viewBox: `0 0 ${w} ${B}`, class: 'ecg-svg ecg-ladder' }, parent);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Ladder diagram: atria, AV node and ventricles');
  el('rect', { x: 0, y: A, width: w, height: V - A, class: 'tier-av' }, svg);
  for (const y of [A, V]) el('line', { x1: 0, x2: w, y1: y, y2: y, class: 'tier' }, svg);
  for (const [s, y] of [
    ['A', 15],
    ['AV', 44],
    ['V', 74],
  ]) {
    el('text', { x: 4, y, class: 'ladder-label' }, svg).textContent = s;
  }
  const fw = el('polyline', { class: 'fwave' }, svg);
  const layer = el('g', { class: 'ladder-events' }, svg);

  const seg = (x1, y1, x2, y2, cls) => {
    const l = el('line', {}, layer);
    setLine(l, x1, y1, x2, y2);
    if (cls) l.setAttribute('class', cls);
  };
  const stop = (x, y) => seg(x - 5, y, x + 5, y, 'stop');
  const origin = (x, y) => el('circle', { cx: x, cy: y, r: 3, class: 'origin-dot' }, layer);
  const vTick = (tV) => seg(X(tV), V, X(tV + 0.05), B);

  function draw(e) {
    const xA = e.tA != null ? X(e.tA + 0.04) : null;
    if (xA != null) {
      seg(xA, 0, xA, A);
      if (e.link === 'av' || e.link === 'blocked') origin(xA, 3);
    }
    if (e.link === 'av' && xA != null && e.tV != null) {
      seg(xA, A, X(e.tV), V);
      vTick(e.tV);
    } else if (e.link === 'blocked' && xA != null) {
      // Gets halfway through the AV node and stops.
      const x = X(e.tA + 0.1);
      seg(xA, A, x, 40);
      stop(x, 40);
    } else if (e.link === 'j' && e.tV != null) {
      const x = X(e.tV - 0.05);
      seg(x, 40, X(e.tV), V);
      if (xA != null) seg(x, 40, xA, A);
      origin(x, 40);
      vTick(e.tV);
    } else if (e.link === 'v' && e.tV != null) {
      // Climbs back up the ventricles and dies out in the AV node.
      const x = X(e.tV + (0.05 * (B - 48)) / (B - V));
      seg(X(e.tV), B, x, 48);
      stop(x, 48);
      origin(X(e.tV), B - 3);
    } else if (e.link === 'af' && e.tV != null) {
      seg(X(e.tV - 0.12), A, X(e.tV), V);
      vTick(e.tV);
    }
  }

  return {
    svg,
    set(events, { fwaves = false } = {}) {
      layer.replaceChildren();
      for (const e of events) draw(e);
      if (!fwaves) return fw.removeAttribute('points');
      // A fine irregular zigzag: the atria are fibrillating.
      const pts = [];
      for (let x = 0, i = 0; x <= w; x += 5, i++) {
        const j = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
        pts.push(`${x},${i % 2 ? 6 + 3 * j : 16 - 3 * j}`);
      }
      fw.setAttribute('points', pts.join(' '));
    },
  };
}

// ---------------------------------------------------------------------------
// Controls and questions.
// ---------------------------------------------------------------------------

// A labelled row of mutually exclusive buttons. onChange(value) fires when
// the user picks a different option; set(value) updates silently.
export function choice(parent, label, options, value, onChange) {
  const wrap = h('div', { className: 'ecg-choice' }, parent);
  h('span', { className: 'ecg-choice-label', textContent: label }, wrap);
  const group = h('div', { className: 'btn-group btn-group-sm' }, wrap);
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  let current = value;
  const buttons = options.map(([v, text]) => {
    const b = h('button', { type: 'button', className: 'btn btn-outline-secondary', textContent: text }, group);
    b.onclick = () => {
      if (v === current) return;
      mark(v);
      if (onChange) onChange(v);
    };
    return [v, b];
  });
  function mark(v) {
    current = v;
    for (const [bv, b] of buttons) {
      b.classList.toggle('active', bv === v);
      b.setAttribute('aria-pressed', bv === v);
    }
  }
  mark(value);
  return { set: mark };
}

// A one-shot multiple-choice question with feedback.
export function quiz(parent, { question, options, answer, explain = '', onDone }) {
  const box = h('div', { className: 'ecg-quiz' }, parent);
  h('p', { className: 'ecg-quiz-q', innerHTML: question }, box);
  const row = h('div', { className: 'ecg-buttons' }, box);
  const fb = h('p', { className: 'ecg-quiz-fb' }, box);
  fb.setAttribute('aria-live', 'polite');
  let done = false;
  const buttons = options.map(([v, text]) => {
    const b = h('button', { type: 'button', className: 'btn btn-sm btn-outline-secondary', textContent: text }, row);
    b.onclick = () => choose(v, b);
    return [v, b];
  });
  function choose(v, b) {
    if (done) return;
    done = true;
    const ok = v === answer;
    for (const [bv, bb] of buttons) {
      bb.disabled = true;
      if (bv === answer) bb.classList.add('right');
    }
    if (!ok) b.classList.add('wrong');
    const right = options.find(([bv]) => bv === answer);
    const head = ok ? 'Correct.' : `Not quite. The answer is <strong>${escapeHtml(right ? right[1] : answer)}</strong>.`;
    fb.innerHTML = `${head} ${explain}`;
    if (onDone) onDone(ok);
  }
  return { el: box };
}
