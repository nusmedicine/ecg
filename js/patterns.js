// Chapter 7 islands: other patterns to recognise. High and low potassium,
// the QT interval and its correction for rate, thick ventricles, paced
// rhythms, and a practice set. Each figure is the simulator with one thing
// changed (see the beat options in engine.js).

import {
  LEADS_12,
  NORMAL_BEAT,
  QT_NORMAL,
  activationAt,
  buildBeat,
  buildRhythm,
  buildStrip,
  leadDir,
  sampleBeat,
  traceFor,
  vectorAt,
  mag,
} from './engine.js';
import {
  el,
  h,
  arrow,
  choice,
  leadGrid,
  makeTrace,
  heartView,
  planeView,
  practiceSet,
  FRONTAL_PLANE,
  CHEST_PLANE,
} from './widgets.js';

const ms = (s) => Math.round(s * 1000);
const r10 = (s) => Math.round(s * 100) * 10; // seconds to ms, to the nearest 10
const mm = (mv) => Math.round(mv * 10); // 10 mm to 1 mV
const fmtMv = (v) => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2).replace('-', '−');
const shown = (e, on) => (e.style.display = on ? '' : 'none');

// Phone widths. Figures with a long time axis are rebuilt for a narrow
// island with a shorter time window and larger text, instead of scrolling
// sideways. onWidth calls build(narrow) now and whenever the island crosses
// NARROW px; with no width to go on (not laid out) it is wide.
const NARROW = 600;
function onWidth(root, build) {
  let last = null;
  const check = () => {
    const w = root.clientWidth || 0;
    const narrow = w > 0 && w < NARROW;
    if (narrow === last) return;
    last = narrow;
    build(narrow);
  };
  check();
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(check).observe(root);
}

// A labelled range input with its value shown beside it.
function slider(parent, label, { min, max, step = 1, value, fmt }, onInput) {
  const wrap = h('label', { className: 'ecg-slider pat-slider' }, parent);
  h('span', { textContent: label }, wrap);
  const input = h('input', { type: 'range', min, max, step, value }, wrap);
  const out = h('output', { className: 'pat-out' }, wrap);
  const show = (v) => (out.textContent = fmt(v));
  input.oninput = () => {
    show(+input.value);
    onInput(+input.value);
  };
  show(value);
  return {
    input,
    set(v) {
      input.value = v;
      show(v);
    },
  };
}

// The value of one lead over a time window: highest, lowest, and when.
function extremes(samples, lead, t0, t1) {
  const dir = leadDir(lead);
  const dt = samples.t[1] - samples.t[0];
  let hi = { v: -Infinity, t: t0 };
  let lo = { v: Infinity, t: t0 };
  for (let i = Math.max(0, Math.round(t0 / dt)); i < samples.t.length && i * dt <= t1; i++) {
    const v = samples.v[i][0] * dir[0] + samples.v[i][1] * dir[1] + samples.v[i][2] * dir[2];
    if (v > hi.v) hi = { v, t: i * dt };
    if (v < lo.v) lo = { v, t: i * dt };
  }
  return { hi, lo };
}

// ---------------------------------------------------------------------------
// A large single-lead plot on ECG paper (small squares 40 ms by 0.1 mV) with
// a layer for brackets and labels. Used by the potassium and QT figures.
// ---------------------------------------------------------------------------
// tick: the gap between time labels (s). bar: the size of the bracket ends.
function paperPlot(parent, { w = 600, h: ht = 280, tmax, top = 1.2, bottom = -0.8, pad = 24, tick = 0.2, bar = 7, className = '' }) {
  const plotH = ht - pad;
  const X = (t) => (t / tmax) * w;
  const Y = (v) => ((top - v) / (top - bottom)) * plotH;
  const svg = el('svg', { viewBox: `0 0 ${w} ${ht}`, class: `ecg-svg pat-paper ${className}` }, parent);
  el('rect', { x: 0, y: 0, width: w, height: plotH, class: 'pat-sheet' }, svg);
  for (let k = 0; k * 0.04 <= tmax + 1e-9; k++) {
    el('line', { x1: X(k * 0.04), x2: X(k * 0.04), y1: 0, y2: plotH, class: k % 5 ? 'pat-grid' : 'pat-grid major' }, svg);
  }
  for (let k = Math.ceil(bottom * 10 - 1e-9); k <= top * 10 + 1e-9; k++) {
    el('line', { x1: 0, x2: w, y1: Y(k / 10), y2: Y(k / 10), class: k === 0 ? 'pat-grid base' : k % 5 ? 'pat-grid' : 'pat-grid major' }, svg);
  }
  const ref = el('path', { class: 'pat-ref' }, svg);
  const live = el('path', { class: 'pat-live' }, svg);
  const layer = el('g', { class: 'pat-marks' }, svg);
  const title = el('text', { x: 8, y: 22, class: 'pat-title' }, svg);
  const path = (t, v) => {
    let d = '';
    for (let i = 0; i < t.length; i++) {
      if (t[i] > tmax + 1e-9) break;
      d += `${i ? 'L' : 'M'}${X(t[i]).toFixed(1)},${Y(Math.max(bottom, Math.min(top, v[i]))).toFixed(1)}`;
    }
    return d;
  };
  // Brackets and labels, rebuilt on every change.
  const marks = {
    clear: () => layer.replaceChildren(),
    // A horizontal bracket from t0 to t1 at height y (mV), labelled.
    span(t0, t1, y, text, cls = '') {
      const g = el('g', { class: `pat-bracket ${cls}` }, layer);
      const yy = Y(y);
      el('line', { x1: X(t0), x2: X(t1), y1: yy, y2: yy }, g);
      el('line', { x1: X(t0), x2: X(t0), y1: yy - bar, y2: yy + bar }, g);
      el('line', { x1: X(t1), x2: X(t1), y1: yy - bar, y2: yy + bar }, g);
      const mid = (X(t0) + X(t1)) / 2;
      const t = el('text', { x: mid, y: yy - bar - 3, 'text-anchor': 'middle' }, g);
      t.textContent = text;
      return g;
    },
    // A vertical bar from the baseline to v at time t, labelled.
    height(t, v, text, cls = '') {
      const g = el('g', { class: `pat-height ${cls}` }, layer);
      const x = X(t);
      el('line', { x1: x, x2: x, y1: Y(0), y2: Y(v) }, g);
      el('line', { x1: x - 6, x2: x + 6, y1: Y(v), y2: Y(v) }, g);
      const tx = el('text', { x: x + 9, y: Y(v) + (v >= 0 ? 6 : 14) }, g);
      tx.textContent = text;
      return g;
    },
    // A dashed vertical line at time t, labelled at the top.
    line(t, text, cls = '') {
      const g = el('g', { class: `pat-vline ${cls}` }, layer);
      el('line', { x1: X(t), x2: X(t), y1: 30, y2: plotH }, g);
      const tx = el('text', { x: X(t) + 5, y: 44, 'text-anchor': 'start' }, g);
      tx.textContent = text;
      return g;
    },
  };
  // Time labels (ms) under the paper, every 200 ms unless told otherwise.
  for (let k = 0; k * tick <= tmax + 1e-9; k++) {
    const at = k * tick;
    const t = el('text', { x: Math.min(w - 4, Math.max(4, X(at))), y: ht - 6, 'text-anchor': k ? (at > tmax - 0.05 ? 'end' : 'middle') : 'start', class: 'pat-tick' }, svg);
    t.textContent = `${Math.round(at * 1000)}`;
  }
  return {
    svg,
    X,
    Y,
    marks,
    setTitle: (s) => (title.textContent = s),
    set(t, v) {
      live.setAttribute('d', path(t, v));
    },
    setRef(t, v) {
      if (t) ref.setAttribute('d', path(t, v));
      else ref.removeAttribute('d');
    },
  };
}

// ---------------------------------------------------------------------------
// Potassium: the stages of a high level, and a low level.
// ---------------------------------------------------------------------------
const K_LEVELS = [
  ['0', 'Normal'],
  ['1', 'Stage 1'],
  ['2', 'Stage 2'],
  ['3', 'Stage 3'],
  ['4', 'Stage 4'],
  ['low', 'Low potassium'],
];
export const K_TEXT = {
  0: 'Normal potassium (3.5 to 5.0 mmol/L): the normal beat.',
  1: 'Stage 1: tall, narrow, pointed T waves, clearest in V2 to V4. Repolarisation is faster.',
  2: 'Stage 2: the P wave flattens and the PR interval lengthens. The atria conduct poorly.',
  3: 'Stage 3: the QRS complex widens and the P wave disappears. The ventricles conduct poorly.',
  4: 'Stage 4: the QRS complex and T wave merge into one wide, blunt, lopsided wave, with no P wave. Conduction is failing, and cardiac arrest is close.',
  low: 'Low potassium: the T wave flattens, the ST segment sags slightly, and a U wave follows the T wave.',
};
const K_DUR = 1.0;
export const potassiumBeat = (level) =>
  level === 'low' ? buildBeat({ lowPotassium: true, duration: K_DUR }) : buildBeat({ potassium: +level, duration: K_DUR });

// The numbers the enlarged lead shows, for one beat and one lead.
export function potassiumReadings(level, lead) {
  const b = potassiumBeat(level);
  const s = sampleBeat(b, 0.001);
  const m = b.marks;
  const k = level === 'low' ? 0 : +level;
  const out = { level, lead, beat: b, samples: s };
  out.pr = m.pOn != null && k < 3 ? r10(m.qOn - m.pOn) : null;
  out.p = m.pOn == null ? 'none' : k >= 3 ? 'gone' : 'seen';
  out.merged = k >= 4;
  if (!out.merged) {
    out.qrs = r10(m.qOff - m.qOn);
    const q = extremes(s, lead, m.qOn, m.qOff);
    const t = extremes(s, lead, m.tOn, m.tOff);
    out.r = q.hi.v > 0 ? q.hi : { v: 0, t: m.qOn + 0.04 };
    out.t = Math.abs(t.hi.v) >= Math.abs(t.lo.v) ? t.hi : t.lo;
    out.tBase = r10(m.tOff - m.tOn);
    if (level === 'low') out.u = extremes(s, lead, m.tOff, m.tOff + 0.2).hi;
  }
  return out;
}

// Options: mode
//   undefined: every level (normal, the four stages of a high level, low)
//   'high'   : normal and the four stages of a high level
//   'low'    : normal and a low level
const K_MODES = { high: ['0', '1', '2', '3', '4'], low: ['0', 'low'] };
export function potassiumIsland(root, { mode } = {}) {
  if (mode != null && !K_MODES[mode]) throw new Error(`potassiumIsland: unknown mode ${mode}`);
  const levels = mode ? K_LEVELS.filter(([k]) => K_MODES[mode].includes(k)) : K_LEVELS;
  root.classList.add('ecg-island', 'pat-k');
  const st = { level: '0', lead: mode === 'low' ? 'V2' : 'V3' };
  const controls = h('div', { className: 'ecg-controls' }, root);
  const levelCtl = choice(controls, 'Potassium', levels, st.level, (v) => {
    st.level = v;
    draw();
  });
  const desc = h('p', { className: 'ecg-readout pat-desc' }, root);
  desc.setAttribute('aria-live', 'polite');

  const normal = sampleBeat(buildBeat({ duration: K_DUR }));
  const grid = leadGrid(root, { fixed: true, tmax: K_DUR, w: 200, h: 110, onPick: (n) => pick(n) });
  grid.setRef(normal);
  h('p', { className: 'pat-note', textContent: 'Grey line: the normal beat. Choose a lead to enlarge it.' }, root);

  // The enlarged lead with its callipers.
  const zoomBox = h('div', { className: 'pat-zoom' }, root);
  const head = h('div', { className: 'pat-zoom-head' }, zoomBox);
  const pickWrap = h('label', { className: 'ecg-zoom-pick' }, head);
  h('span', { textContent: 'Enlarged lead' }, pickWrap);
  const select = h('select', { className: 'form-select form-select-sm' }, pickWrap);
  for (const n of LEADS_12) h('option', { value: n, textContent: n }, select);
  select.onchange = () => pick(select.value);
  // On a narrow screen the enlarged lead is drawn with fewer units across,
  // so that its text and brackets stay readable without scrolling.
  const bigBox = h('div', { className: 'pat-zoom-plot' }, zoomBox);
  let big = null;
  let narrow = false;
  const read = h('ul', { className: 'pat-readings' }, zoomBox);
  read.setAttribute('aria-live', 'polite');

  function pick(n) {
    st.lead = n;
    grid.highlight(n);
    drawZoom();
  }

  let R = null;
  onWidth(root, (n) => {
    narrow = n;
    bigBox.replaceChildren();
    big = paperPlot(
      bigBox,
      n
        ? { w: 380, h: 330, tmax: K_DUR, top: 1.2, bottom: -0.9, bar: 9, className: 'narrow' }
        : { tmax: K_DUR, top: 1.2, bottom: -0.8 },
    );
    big.svg.setAttribute('role', 'img');
    if (R) drawZoom();
  });
  function draw() {
    const b = potassiumBeat(st.level);
    grid.set(sampleBeat(b));
    desc.textContent = K_TEXT[st.level];
    drawZoom();
  }

  function drawZoom() {
    select.value = st.lead;
    R = potassiumReadings(st.level, st.lead);
    const dir = leadDir(st.lead);
    big.set(R.samples.t, traceFor(R.samples, dir));
    big.setRef(normal.t, traceFor(normal, dir));
    big.setTitle(`Lead ${st.lead}`);
    const m = R.beat.marks;
    big.marks.clear();
    const items = [];
    // Two rows of brackets under the trace, further apart when the text is larger.
    const low = narrow ? -0.5 : -0.55;
    const gap = narrow ? 0.26 : 0.15;
    if (R.pr != null) {
      big.marks.span(m.pOn, m.qOn, low, `PR ${R.pr}`, R.pr > 200 ? 'warn' : '');
      items.push(`PR interval <strong>${R.pr} ms</strong>${R.pr > 200 ? ' (long: over 200 ms)' : ''}`);
    } else if (R.p === 'gone') items.push('No P wave can be seen in front of the QRS complex.');
    else items.push('No P wave.');
    if (R.merged) {
      big.marks.span(m.qOn, m.tOff, low - gap, 'QRS and T together', 'warn');
      items.push('The QRS complex and T wave run into each other: there is no point where one ends and the other begins.');
    } else {
      big.marks.span(m.qOn, m.qOff, low - gap, `QRS ${R.qrs}`, R.qrs >= 120 ? 'warn' : '');
      items.push(`QRS complex <strong>${R.qrs} ms</strong>${R.qrs >= 120 ? ' (wide: 120 ms or more)' : ' (narrow)'}`);
      big.marks.height(R.r.t, R.r.v, `R ${fmtMv(R.r.v)}`, 'r');
      big.marks.height(R.t.t, R.t.v, `T ${fmtMv(R.t.v)}`, 't');
      big.marks.span(m.tOn, m.tOff, low, `T base ${R.tBase}`, 't');
      const ratio = R.r.v > 0.02 ? R.t.v / R.r.v : Infinity;
      const cmp =
        Math.abs(R.t.v) < 0.05
          ? 'the T wave is flat'
          : ratio >= 1
            ? 'the T wave is taller than the R wave'
            : ratio >= 0.7
              ? 'the T wave is nearly as tall as the R wave'
              : 'the T wave is smaller than the R wave';
      items.push(`In ${st.lead}: R wave <strong>${fmtMv(R.r.v)} mV</strong>, T wave <strong>${fmtMv(R.t.v)} mV</strong>: ${cmp}.`);
      items.push(`Base of the T wave <strong>${R.tBase} ms</strong> (normal beat ${r10(NORMAL_BEAT.marks.tOff - NORMAL_BEAT.marks.tOn)} ms).`);
      if (R.u) {
        big.marks.height(R.u.t, R.u.v, `U ${fmtMv(R.u.v)}`, 'u');
        items.push(`A U wave of <strong>${fmtMv(R.u.v)} mV</strong> follows the T wave.`);
      }
    }
    read.innerHTML = items.map((s) => `<li>${s}</li>`).join('');
    big.svg.setAttribute('aria-label', `Lead ${st.lead} enlarged. ${read.textContent || items.join(' ').replace(/<[^>]+>/g, '')}`);
  }

  draw();
  grid.highlight(st.lead);
  return {
    levels: levels.map(([k]) => k),
    set(level) {
      st.level = level;
      levelCtl.set(level);
      draw();
    },
    pick,
    readings: () => R,
    grid,
  };
}

// ---------------------------------------------------------------------------
// The QT interval and the heart rate.
// ---------------------------------------------------------------------------
const QT_STRIP = 3.6; // s
// On a phone: a shorter strip, starting sooner, measured on its first beat.
const QT_NARROW = { dur: 2.0, start: 0.1, beat: 0 };
const QT_WIDE = { dur: QT_STRIP, start: 0.2, beat: 1 };
// The QT interval a healthy heart has at this R-R interval (s): it shortens
// with rate so that the corrected QT stays the same.
export const expectedQt = (rr) => QT_NORMAL * Math.sqrt(rr / 0.8);
export const qtcOf = (qt, rr) => qt / Math.sqrt(rr);
// qtc in seconds.
export function qtVerdict(qtc) {
  if (qtc > 0.5) return { cls: 'high', word: 'high risk' };
  if (qtc > 0.45) return { cls: 'long', word: 'long' };
  return { cls: 'ok', word: 'normal' };
}

// Beats, strip and numbers for one setting of the two sliders.
// layout: QT_WIDE (default) or QT_NARROW.
export function qtSetting(rate, extraMs, { dur, start } = QT_WIDE) {
  const rr = 60 / rate;
  // Kept short of the next beat at the fastest rates.
  const qt = Math.min(expectedQt(rr) + extraMs / 1000, rr - 0.1);
  const vopts = { qt };
  const beat = buildBeat({ ...vopts, duration: rr });
  const events = [];
  for (let k = 0, t = start; t < dur; k++, t = start + k * rr) {
    events.push({ tA: +t.toFixed(4), p: 'sinus', tV: +(t + 0.16).toFixed(4), link: 'av', vopts, adapt: false });
  }
  const samples = buildStrip(events, dur, { dt: 0.002 });
  const QT = beat.marks.tOff - beat.marks.qOn;
  const m = beat.marks;
  const rAt = extremes(sampleBeat(beat, 0.001), 'II', m.qOn, m.qOff).hi.t - m.qNode;
  return { rate, rr, extraMs, beat, events, samples, qt: QT, qtc: qtcOf(QT, rr), rAt };
}

export function qtIsland(root) {
  root.classList.add('ecg-island', 'pat-qt');
  const st = { rate: 60, extra: 0 };
  const controls = h('div', { className: 'ecg-controls' }, root);
  slider(controls, 'Heart rate', { min: 50, max: 120, value: st.rate, fmt: (v) => `${v} a minute` }, (v) => {
    st.rate = v;
    draw();
  });
  slider(controls, 'QT interval', { min: 0, max: 250, step: 10, value: st.extra, fmt: (v) => (v ? `+${v} ms over the expected value` : 'the expected value for the rate') }, (v) => {
    st.extra = v;
    draw();
  });
  const box = h('div', { className: 'pat-strip-box' }, root);
  const out = h('p', { className: 'ecg-readout pat-qt-read' }, root);
  out.setAttribute('aria-live', 'polite');
  let S = null;
  let plot = null;
  let L = QT_WIDE;
  onWidth(root, (narrow) => {
    L = narrow ? QT_NARROW : QT_WIDE;
    box.replaceChildren();
    plot = paperPlot(
      box,
      narrow
        ? { w: 360, h: 220, tmax: L.dur, top: 1.5, bottom: -0.5, tick: 0.4, bar: 8, className: 'pat-qt-strip narrow' }
        : { w: 900, h: 250, tmax: L.dur, top: 1.3, bottom: -0.5, className: 'pat-qt-strip' },
    );
    plot.svg.setAttribute('role', 'img');
    plot.setTitle('II');
    if (S) draw();
  });

  function draw() {
    S = qtSetting(st.rate, st.extra, L);
    plot.set(S.samples.t, traceFor(S.samples, leadDir('II')));
    plot.marks.clear();
    // Measure on the second beat: the QT interval and half the R-R
    // interval, both from the start of its QRS complex, so that "QT less
    // than half the R-R" can be read straight off the two brackets.
    const e = S.events[L.beat];
    const qOn = e.tV;
    const tEnd = qOn + S.qt;
    const half = qOn + S.rr / 2;
    plot.marks.span(qOn, tEnd, -0.3, `QT ${ms(S.qt)} ms`, S.qtc > 0.45 ? 'warn' : '');
    plot.marks.span(qOn, half, 1.12, `half the R-R`, 'half');
    plot.marks.line(half, 'halfway', 'half');
    const v = qtVerdict(S.qtc);
    const by = ms(Math.abs(tEnd - half));
    const past = tEnd > half;
    const where = by < 15 ? 'at about' : past ? `<strong>${by} ms after</strong>` : `${by} ms before`;
    out.innerHTML =
      `R-R interval <strong>${ms(S.rr)} ms</strong> · QT <strong>${ms(S.qt)} ms</strong> · ` +
      `QTc = QT ÷ √(R-R in s) = <strong class="pat-qtc ${v.cls}">${Math.round(S.qtc * 1000)} ms</strong>` +
      (v.cls === 'ok' ? '' : ` <span class="pat-qtc-word ${v.cls}">(${v.word})</span>`) +
      `<br>The T wave ends ${where} the halfway point between two R waves.` +
      (st.rate > 90 ? ' Above about 90 a minute this quick check no longer works: use the QTc.' : '');
    plot.svg.setAttribute(
      'aria-label',
      `Lead II strip, ${L.dur} seconds, at ${st.rate} a minute. QT ${ms(S.qt)} ms, QTc ${Math.round(S.qtc * 1000)} ms. The T wave ends ${where.replace(/<[^>]+>/g, '')} the halfway point.`,
    );
  }
  draw();
  return {
    set(rate, extra) {
      st.rate = rate;
      st.extra = extra;
      draw();
    },
    setting: () => S,
  };
}

// ---------------------------------------------------------------------------
// Thick ventricles.
// ---------------------------------------------------------------------------
export function lvhSum(samples, marks) {
  const sV1 = -extremes(samples, 'V1', marks.qOn, marks.qOff).lo.v;
  const rV5 = extremes(samples, 'V5', marks.qOn, marks.qOff).hi.v;
  const rV6 = extremes(samples, 'V6', marks.qOn, marks.qOff).hi.v;
  const r = Math.max(rV5, rV6);
  return { sV1: mm(sV1), rV5: mm(rV5), rV6: mm(rV6), r: mm(r), lead: rV6 > rV5 ? 'V6' : 'V5', total: mm(sV1) + mm(r) };
}
const thickWord = (v) => (v === 0 ? 'normal' : v < 35 ? 'slightly thick' : v < 65 ? 'thick' : 'markedly thick');

// The main QRS arrow: the largest vector during the QRS.
function mainArrow(beat) {
  const m = beat.marks;
  let best = [0, 0, 0];
  for (let t = m.qOn; t <= m.qOff; t += 0.002) {
    const v = vectorAt(beat, t);
    if (mag(v) > mag(best)) best = v;
  }
  return best;
}

// Options: side
//   undefined: the left ventricle thickness slider and the right ventricle button
//   'left'   : the thickness slider only
//   'right'  : a choice between the normal heart and a right ventricle under strain
export function hypertrophyIsland(root, { side } = {}) {
  if (side != null && side !== 'left' && side !== 'right') throw new Error(`hypertrophyIsland: unknown side ${side}`);
  root.classList.add('ecg-island', 'pat-hyp');
  const st = { lvh: 0, rv: false };
  const controls = h('div', { className: 'ecg-controls' }, root);
  const sl =
    side === 'right'
      ? { set() {} }
      : slider(controls, 'Left ventricle wall thickness', { min: 0, max: 100, step: 5, value: 0, fmt: thickWord }, (v) => {
          st.lvh = v / 100;
          st.rv = false;
          draw();
        });
  const rvBtn = h('button', { type: 'button', className: 'btn btn-sm btn-outline-secondary pat-rv', textContent: 'Right ventricle under strain' }, side ? null : controls);
  rvBtn.onclick = () => {
    st.rv = !st.rv;
    st.lvh = 0;
    sl.set(0);
    draw();
  };
  const rvCtl =
    side === 'right'
      ? choice(
          controls,
          'Heart',
          [
            ['normal', 'Normal'],
            ['rv', 'Right ventricle under strain'],
          ],
          'normal',
          (v) => {
            st.rv = v === 'rv';
            draw();
          },
        )
      : null;

  const row = h('div', { className: 'ecg-row pat-hyp-row' }, root);
  const heart = heartView(row);
  const frontal = planeView(row, FRONTAL_PLANE);
  const chest = planeView(row, CHEST_PLANE);
  const normalArrows = [arrow(frontal.svg, 'pat-vec-normal'), arrow(chest.svg, 'pat-vec-normal')];
  // The arrows of the planes are drawn behind the current one.
  for (const [p, a] of [[frontal, normalArrows[0]], [chest, normalArrows[1]]]) p.svg.insertBefore?.(a.g, p.vec.g);
  const MAX = 3.2; // mV at the rim
  const setArrows = (v, arrows) => {
    const k = (frontal.R * 0.95) / MAX;
    arrows[0].set(frontal.c, frontal.c, frontal.c + k * v[0], frontal.c + k * v[1]);
    arrows[1].set(chest.c, chest.c, chest.c + k * v[0], chest.c + k * v[2]);
  };
  setArrows(mainArrow(NORMAL_BEAT), normalArrows);
  const vecNote = h('p', { className: 'pat-note', textContent: 'Grey arrow: the main QRS vector of the normal heart. Brown arrow: this heart.' }, row);

  const sum = h('div', { className: 'pat-sum' }, root);
  const sumText = h('p', { className: 'ecg-readout pat-sum-text' }, sum);
  sumText.setAttribute('aria-live', 'polite');
  const BAR = { w: 600, h: 44, max: 60 };
  const bar = el('svg', { viewBox: `0 0 ${BAR.w} ${BAR.h}`, class: 'ecg-svg pat-sum-bar' }, sum);
  bar.setAttribute('aria-hidden', 'true');
  const bx = (v) => 10 + (Math.min(v, BAR.max) / BAR.max) * (BAR.w - 20);
  el('rect', { x: 10, y: 8, width: BAR.w - 20, height: 14, class: 'pat-bar-bg' }, bar);
  const fill = el('rect', { x: 10, y: 8, width: 0, height: 14, class: 'pat-bar-fill' }, bar);
  el('line', { x1: bx(35), x2: bx(35), y1: 2, y2: 28, class: 'pat-bar-line' }, bar);
  el('text', { x: bx(35), y: 41, 'text-anchor': 'middle', class: 'pat-bar-label' }, bar).textContent = '35 mm';
  el('text', { x: 10, y: 41, class: 'pat-bar-label' }, bar).textContent = '0';
  el('text', { x: BAR.w - 10, y: 41, 'text-anchor': 'end', class: 'pat-bar-label' }, bar).textContent = `${BAR.max} mm`;

  const normal = sampleBeat(NORMAL_BEAT);
  // The usual scale (10 mm to 1 mV), so the tall complexes run on into the
  // neighbouring leads, as on a real tracing. The enlarged lead has room for them.
  const grid = leadGrid(root, { fixed: true, overlap: true, onPick: (n) => grid.highlight(n), zoom: { lead: 'V1', mv: side === 'right' ? 1.4 : 3 } });
  grid.setRef(normal);
  const desc = h('p', { className: 'ecg-readout pat-desc' }, root);
  desc.setAttribute('aria-live', 'polite');
  let last = null;

  function draw() {
    const b = st.rv ? buildBeat({ rvStrain: true }) : st.lvh > 0 ? buildBeat({ lvh: st.lvh }) : NORMAL_BEAT;
    const s = sampleBeat(b);
    grid.set(s);
    rvBtn.classList.toggle('active', st.rv);
    rvBtn.setAttribute('aria-pressed', st.rv);
    const v = mainArrow(b);
    setArrows(v, [frontal.vec, chest.vec]);
    try {
      heart.light(activationAt(b, b.marks.qNode + 0.045));
    } catch {
      /* the heart picture is optional here */
    }
    const L = lvhSum(sampleBeat(b, 0.001), b.marks);
    last = { beat: b, sum: L, arrow: v };
    fill.setAttribute('width', bx(L.total) - 10);
    fill.classList.toggle('over', L.total > 35);
    shown(bar, !st.rv && side !== 'right');
    if (st.rv || side === 'right') {
      const v1 = extremes(sampleBeat(b, 0.001), 'V1', b.marks.qOn, b.marks.qOff);
      sumText.innerHTML = `In V1: R wave <strong>${mm(v1.hi.v)} mm</strong>, S wave <strong>${mm(-v1.lo.v)} mm</strong>. The R wave is ${mm(v1.hi.v) >= mm(-v1.lo.v) ? 'as tall as the S wave or taller' : 'smaller than the S wave'}.`;
    } else
      sumText.innerHTML =
      `S in V1 ${L.sV1} mm · R in V5 ${L.rV5} mm · R in V6 ${L.rV6} mm<br>` +
      `S in V1 + R in V5 or V6 (the taller) = ${L.sV1} + ${L.r} = <strong class="pat-sum-n${L.total > 35 ? ' over' : ''}">${L.total} mm</strong>` +
      (L.total > 35 ? ': more than 35 mm, which suggests a thick left ventricle.' : ': not more than 35 mm.');
    desc.textContent = st.rv
      ? 'Right ventricle under strain: the vector is pulled to the right and forward. The axis moves to the right, the R wave in V1 is taller than the S wave, and the T waves are inverted in V1 to V4.'
      : st.lvh >= 0.65
        ? 'Marked thickening: the ST segment and T wave now point opposite to the QRS complex. ST depression and T-wave inversion in I, aVL, V5 and V6; slight ST elevation in V1 to V3.'
        : st.lvh > 0
          ? 'The vector is longer. The R waves facing it (I, aVL, V5, V6) grow, and the S waves on the far side (V1, V2) deepen.'
          : 'The normal heart.';
  }
  draw();
  return {
    setThickness(v) {
      sl.set(v);
      st.lvh = v / 100;
      st.rv = false;
      draw();
    },
    toggleRv() {
      if (rvCtl) {
        st.rv = !st.rv;
        rvCtl.set(st.rv ? 'rv' : 'normal');
        draw();
      } else rvBtn.onclick();
    },
    state: () => ({ ...st, ...last }),
    grid,
    vecNote,
  };
}

// ---------------------------------------------------------------------------
// Paced rhythms.
// ---------------------------------------------------------------------------
const PACED = {
  ventricle: {
    rhythm: 'paced',
    beat: { paced: true },
    text:
      'Ventricular pacing: each spike is followed at once by a wide QRS complex, shaped like left bundle branch block. ' +
      'The ST segment and T wave point opposite to the QRS complex: up in V1 to V3, down in I, aVL and V6.',
  },
  atrium: {
    rhythm: 'pacedAtrial',
    beat: { atrialPaced: true },
    text: 'Atrial pacing: each spike is followed by a P wave, and the P wave by a normal, narrow QRS complex.',
  },
};
const PACE_DUR = 6;

export function pacedIsland(root) {
  root.classList.add('ecg-island', 'pat-paced');
  const st = { wire: 'ventricle' };
  const controls = h('div', { className: 'ecg-controls' }, root);
  choice(
    controls,
    'Pacing wire',
    [
      ['ventricle', 'Ventricular pacing'],
      ['atrium', 'Atrial pacing'],
    ],
    st.wire,
    (v) => {
      st.wire = v;
      draw();
    },
  );
  const desc = h('p', { className: 'ecg-readout pat-desc' }, root);
  desc.setAttribute('aria-live', 'polite');
  const box = h('div', { className: 'pat-strip-box' }, root);
  // On a phone: 3 seconds (about four beats), drawn with fewer units across.
  let L = null;
  let strip = null;
  let spikeLayer = null;
  const grid = leadGrid(root, { fixed: true, onPick: (n) => grid.highlight(n), zoom: { lead: 'V1' } });
  grid.setRef(sampleBeat(NORMAL_BEAT));
  let spikes = [];
  onWidth(root, (narrow) => {
    L = narrow ? { w: 330, h: 140, dur: 3, cls: 'narrow' } : { w: 900, h: 150, dur: PACE_DUR, cls: '' };
    box.replaceChildren();
    strip = makeTrace(box, { w: L.w, h: L.h, tmax: L.dur, mv: 1.4, fixed: true, label: 'II' });
    strip.svg.classList.add('pat-paced-strip');
    if (L.cls) strip.svg.classList.add(L.cls);
    strip.svg.setAttribute('role', 'img');
    spikeLayer = el('g', { class: 'pat-spikes' }, strip.svg);
    if (spikes.length) draw();
  });

  function draw() {
    const P = PACED[st.wire];
    const r = buildRhythm(P.rhythm, L.dur);
    strip.setData(r.samples.t, traceFor(r.samples, leadDir('II')));
    spikes = r.samples.spikes || [];
    spikeLayer.replaceChildren();
    const big = L.cls === 'narrow';
    spikes.forEach((t, i) => {
      const x = (t / L.dur) * L.w;
      const [a, b] = big ? [6, 16] : [5, 8];
      el('polygon', { points: `${x - a},14 ${x + a},14 ${x},${14 + b}`, class: 'pat-spike-mark' }, spikeLayer);
      if (i === 0) {
        const tx = el('text', { x: x + a + 3, y: big ? 26 : 20, class: 'pat-spike-label' }, spikeLayer);
        tx.textContent = 'spike';
      }
    });
    strip.svg.setAttribute('aria-label', `Lead II strip, ${L.dur} seconds: ${r.label.toLowerCase()}, a pacing spike before every beat (marked with triangles).`);
    grid.set(sampleBeat(buildBeat(P.beat)));
    desc.textContent = P.text;
  }
  draw();
  return {
    set(v) {
      st.wire = v;
      draw();
    },
    spikes: () => spikes,
    grid,
  };
}

// ---------------------------------------------------------------------------
// Practice. Each item draws a twelve-lead ECG or a lead II strip, or no
// figure for a question about descriptions. Numbers in the explanations are
// measured from the figure.
// ---------------------------------------------------------------------------
const PATTERN = {
  normal: 'Normal',
  highK: 'High potassium',
  lowK: 'Low potassium',
  longQT: 'Long QT interval',
  lvh: 'Thick left ventricle',
  rv: 'Right ventricle under strain',
  paced: 'Paced rhythm',
  lbbb: 'Left bundle branch block',
  vent: 'Ventricular rhythm',
  vf: 'Ventricular fibrillation',
  vt: 'Ventricular tachycardia',
  infarct: 'Acute infarct',
};
const opts = (...keys) => keys.map((k) => [k, PATTERN[k]]);
const STRIP_DUR = 6;

function stripOf(rhythmKey, vopts = {}) {
  const R = buildRhythm(rhythmKey, STRIP_DUR);
  if (!Object.keys(vopts).length) return R.samples;
  return buildStrip(R.events, STRIP_DUR, { vopts, fwaves: R.fwaves });
}
// A sinus strip at a given rate with a set QT interval (s).
function qtStrip(rate, qt) {
  const rr = 60 / rate;
  const events = [];
  for (let k = 0, t = 0.25; t < STRIP_DUR; k++, t = 0.25 + k * rr) {
    events.push({ tA: +t.toFixed(4), p: 'sinus', tV: +(t + 0.16).toFixed(4), link: 'av', vopts: { qt }, adapt: false });
  }
  return buildStrip(events, STRIP_DUR);
}
const qtOfOption = (qt) => buildBeat({ qt }).marks;

export const PATTERN_ITEMS = [
  {
    id: 'k1',
    figure: 'twelve',
    beat: { potassium: 1 },
    question: 'What does this ECG show?',
    options: opts('normal', 'highK', 'lowK', 'infarct'),
    answer: 'highK',
    explain: (b, s) => {
      const t = extremes(s, 'V3', b.marks.tOn, b.marks.tOff).hi.v;
      const r = extremes(s, 'V3', b.marks.qOn, b.marks.qOff).hi.v;
      return (
        `The T waves are tall, narrow and pointed, clearest in V2 to V4: in V3 the T wave is ${fmtMv(t)} mV against an R wave of ${fmtMv(r)} mV, ` +
        `and its base is only ${r10(b.marks.tOff - b.marks.tOn)} ms wide. The QRS complex and PR interval are normal. This is the first stage of a high potassium level. ` +
        'A tall T wave with a broad base during chest pain would point to an early infarct instead.'
      );
    },
  },
  {
    id: 'k3',
    figure: 'twelve',
    beat: { potassium: 3 },
    question: 'What does this ECG show?',
    options: opts('highK', 'lbbb', 'vent', 'paced'),
    answer: 'highK',
    explain: (b) =>
      `The QRS complex is wide (about ${r10(b.marks.qOff - b.marks.qOn)} ms) and slurred, no P wave can be seen, and the T waves are tall and pointed. ` +
      'A wide QRS complex with tall, pointed T waves is high potassium until a blood test shows otherwise. It needs help at once. ' +
      'Left bundle branch block has a P wave in front and T waves opposite to the QRS complex; a paced beat has a spike in front.',
  },
  {
    id: 'k4',
    figure: 'strip',
    strip: () => buildRhythm('sineWave', STRIP_DUR).samples,
    question: 'This lead II strip is from a drowsy patient with kidney failure. What does it show?',
    options: opts('highK', 'vf', 'vt', 'paced'),
    answer: 'highK',
    explain: () =>
      `A slow, wide wave, about ${sineRate()} a minute, with no P waves and no point where a QRS complex ends and a T wave begins. ` +
      'Each beat is one blunt swing up and a broader, lower swing down, and no two beats are quite the same: a sine wave. ' +
      'This is the last stage of a high potassium level, and cardiac arrest is close. Ventricular fibrillation is fast and chaotic, with no repeating beat at all, and ventricular tachycardia is fast.',
  },
  {
    id: 'lowK',
    figure: 'twelve',
    beat: { lowPotassium: true },
    question: 'What does this ECG show?',
    options: opts('normal', 'highK', 'lowK', 'longQT'),
    answer: 'lowK',
    explain: (b, s) => {
      const u = extremes(s, 'V2', b.marks.tOff, b.marks.tOff + 0.2).hi.v;
      return (
        `The T waves are flat, the ST segment sags slightly, and a second small wave follows the T wave, largest in V2 and V3 (${fmtMv(u)} mV in V2). ` +
        'That is a U wave. Together these point to a low potassium level, which also lengthens repolarisation.'
      );
    },
  },
  {
    id: 'longQT',
    figure: 'strip',
    strip: () => qtStrip(60, 0.58),
    question: 'This lead II strip is at 60 a minute. What does it show?',
    options: opts('normal', 'longQT', 'highK', 'lowK'),
    answer: 'longQT',
    explain: () => {
      const m = qtOfOption(0.58);
      const qt = ms(m.tOff - m.qOn);
      return (
        `The QT interval is about ${qt} ms. At 60 a minute the R waves are 1000 ms apart, so the QTc is also about ${qt} ms, well above 500. ` +
        'The T wave ends well past the halfway point between two R waves. A QTc above 500 ms carries a risk of torsades de pointes: check the drugs and the potassium and magnesium levels.'
      );
    },
  },
  {
    id: 'lvh',
    figure: 'twelve',
    beat: { lvh: 0.85 },
    question: 'What does this ECG show?',
    options: opts('normal', 'lvh', 'lbbb', 'infarct'),
    answer: 'lvh',
    explain: (b, s) => {
      const L = lvhSum(s, b.marks);
      return (
        `The QRS complex is narrow (about ${r10(b.marks.qOff - b.marks.qOn)} ms) but very tall: S in V1 (${L.sV1} mm) plus R in ${L.lead} (${L.r} mm) is ${L.total} mm, more than 35. ` +
        'The ST segment and T wave point opposite to the QRS complex: ST depression and T-wave inversion in I, aVL, V5 and V6, slight ST elevation in V1 to V3. ' +
        'This is a thick left ventricle with the repolarisation changes of marked thickening. The ST elevation in V1 to V3 is expected and is not an infarct.'
      );
    },
  },
  {
    id: 'rv',
    figure: 'twelve',
    beat: { rvStrain: true },
    question: 'What does this ECG show?',
    options: opts('normal', 'rv', 'lvh', 'infarct'),
    answer: 'rv',
    explain: () =>
      "The axis is to the right (lead I mostly downward, aVF upright), the R wave in V1 is taller than the S wave, and the T waves are inverted in V1 to V4. " +
      "The QRS vector is pulled toward the patient's right and forward: a right ventricle under strain.",
  },
  {
    id: 'paced',
    figure: 'strip',
    strip: () => stripOf('paced'),
    question: 'What does this lead II strip show?',
    options: opts('vt', 'lbbb', 'paced', 'vent'),
    answer: 'paced',
    explain: () =>
      'A thin vertical line comes just before every wide QRS complex: a pacing spike. The rate is regular at 70 a minute, the rate the pacemaker is set to. ' +
      'A paced ventricular beat is wide and is read like left bundle branch block.',
  },
  {
    id: 'normal',
    figure: 'twelve',
    beat: {},
    question: 'What does this ECG show?',
    options: opts('normal', 'highK', 'lvh', 'lowK'),
    answer: 'normal',
    explain: () =>
      'The PR interval (160 ms) and QRS complex (90 ms) are normal, the QRS complexes are not unusually tall, and the T waves are upright in I, II and V3 to V6 and of normal size. ' +
      'This is a normal ECG.',
  },
  {
    id: 'urgent',
    figure: 'none',
    question: 'Which of these findings needs help at once?',
    options: [
      ['wideK', 'A wide QRS complex with tall, pointed T waves'],
      ['tall', 'Tall R waves in V5 and V6 with deep S waves in V1'],
      ['spike', 'A pacing spike before every wide QRS complex'],
      ['u', 'A small U wave after a flat T wave'],
    ],
    answer: 'wideK',
    explain: () =>
      'A wide QRS complex with tall, pointed T waves is high potassium until a blood test shows otherwise. It needs help at once, because the heart can stop and treatment works within minutes. ' +
      'The others are worth reporting but are not emergencies on their own.',
  },
  {
    id: 'qtc1',
    figure: 'strip',
    strip: () => qtStrip(75, 0.48),
    question: () => {
      const m = qtOfOption(0.48);
      return `On this strip the R waves are 800 ms apart and the QT interval measures ${ms(m.tOff - m.qOn)} ms. What is the corrected QT interval?`;
    },
    options: [
      ['ok', 'Normal (450 ms or less)'],
      ['long', 'Long (over 450 ms)'],
      ['high', 'Over 500 ms: a risk of torsades de pointes'],
    ],
    answer: () => qtVerdict(qtcOf(qtOfOption(0.48).tOff - qtOfOption(0.48).qOn, 0.8)).cls,
    explain: () => {
      const qt = qtOfOption(0.48).tOff - qtOfOption(0.48).qOn;
      return (
        `The QTc is the QT interval divided by the square root of the R-R interval in seconds: ${ms(qt)} ÷ √0.8 = ${ms(qt)} ÷ 0.89 = about ${Math.round(qtcOf(qt, 0.8) * 1000)} ms. ` +
        'That is above 500 ms. The T wave also ends past the halfway point between two R waves.'
      );
    },
  },
  {
    id: 'qtc2',
    figure: 'strip',
    strip: () => qtStrip(100, 0.37),
    question: () => {
      const m = qtOfOption(0.37);
      return `On this strip the R waves are 600 ms apart and the QT interval measures ${ms(m.tOff - m.qOn)} ms. What is the corrected QT interval?`;
    },
    options: [
      ['ok', 'Normal (450 ms or less)'],
      ['long', 'Long (over 450 ms)'],
      ['high', 'Over 500 ms: a risk of torsades de pointes'],
    ],
    answer: () => qtVerdict(qtcOf(qtOfOption(0.37).tOff - qtOfOption(0.37).qOn, 0.6)).cls,
    explain: () => {
      const qt = qtOfOption(0.37).tOff - qtOfOption(0.37).qOn;
      return (
        `${ms(qt)} ÷ √0.6 = ${ms(qt)} ÷ 0.77 = about ${Math.round(qtcOf(qt, 0.6) * 1000)} ms: long, though not above 500. ` +
        'At a fast rate a QT interval that looks acceptable can be long once it is corrected.'
      );
    },
  },
  {
    id: 'sum1',
    figure: 'twelve',
    beat: { lvh: 0.7 },
    question: (b, s) => {
      const L = lvhSum(s, b.marks);
      return `In this ECG the S wave in V1 is ${L.sV1} mm deep and the R wave in ${L.lead} is ${L.r} mm tall. What does that suggest?`;
    },
    options: [
      ['under', 'Nothing: the sum is not more than 35 mm'],
      ['over', 'A thick left ventricle: the sum is more than 35 mm'],
      ['rv', 'A thick right ventricle'],
    ],
    answer: (b, s) => (lvhSum(s, b.marks).total > 35 ? 'over' : 'under'),
    explain: (b, s) => {
      const L = lvhSum(s, b.marks);
      return `${L.sV1} + ${L.r} = ${L.total} mm, ${L.total > 35 ? 'more' : 'not more'} than 35 mm (3.5 mV). ${L.total > 35 ? 'That suggests a thick left ventricle. An ultrasound scan of the heart measures the wall thickness.' : ''}`;
    },
  },
  {
    id: 'sum2',
    figure: 'twelve',
    beat: { lvh: 0.3 },
    question: (b, s) => {
      const L = lvhSum(s, b.marks);
      return `In this ECG the S wave in V1 is ${L.sV1} mm deep and the R wave in ${L.lead} is ${L.r} mm tall. What does that suggest?`;
    },
    options: [
      ['under', 'Nothing: the sum is not more than 35 mm'],
      ['over', 'A thick left ventricle: the sum is more than 35 mm'],
      ['rv', 'A thick right ventricle'],
    ],
    answer: (b, s) => (lvhSum(s, b.marks).total > 35 ? 'over' : 'under'),
    explain: (b, s) => {
      const L = lvhSum(s, b.marks);
      return `${L.sV1} + ${L.r} = ${L.total} mm, not more than 35 mm (3.5 mV), so the voltage does not suggest a thick left ventricle. Tall QRS complexes alone are not reliable either way.`;
    },
  },
];

// The mean rate of the sine wave strip, a minute.
function sineRate() {
  const tv = buildRhythm('sineWave', STRIP_DUR).events.map((e) => e.tV);
  return Math.round((60 * (tv.length - 1)) / (tv[tv.length - 1] - tv[0]) / 5) * 5;
}

// The question for one item, with its figure data (exported for tests).
export function patternQuestion(item) {
  const b = item.beat ? buildBeat(item.beat) : null;
  const s = b ? sampleBeat(b, 0.001) : null;
  const val = (x) => (typeof x === 'function' ? x(b, s) : x);
  return {
    question: val(item.question),
    options: item.options,
    answer: val(item.answer),
    explain: val(item.explain),
    beat: b,
    samples: s,
    strip: item.strip ? item.strip() : null,
  };
}

export function patternsQuizIsland(root, { random = Math.random } = {}) {
  root.classList.add('ecg-island', 'pat-quiz');
  const bar = h('div', { className: 'pat-quiz-bar' }, root);
  const next = h('button', { type: 'button', className: 'btn btn-sm btn-primary', textContent: 'Next question' }, bar);
  const score = h('span', { className: 'pat-score' }, bar);
  score.setAttribute('aria-live', 'polite');
  const figure = h('div', { className: 'pat-quiz-figure' }, root);
  // One twelve-lead grid at the usual scale for every item. Very tall
  // complexes (a thick left ventricle) run on into the neighbouring leads,
  // as on a real tracing.
  const twelve = h('div', { className: 'pat-quiz-twelve' }, figure);
  const grid = leadGrid(twelve, { fixed: true, overlap: true });
  for (const name of LEADS_12) {
    grid.traces[name].svg.setAttribute('role', 'img');
    grid.traces[name].svg.setAttribute('aria-label', `Lead ${name}`);
  }
  const stripBox = h('div', { className: 'pat-scroll pat-quiz-strip' }, figure);
  const strip = makeTrace(stripBox, { w: 900, h: 150, tmax: STRIP_DUR, mv: 1.6, fixed: true, label: 'II' });
  strip.svg.setAttribute('role', 'img');
  strip.svg.setAttribute('aria-label', `Lead II rhythm strip, ${STRIP_DUR} seconds`);
  const host = h('div', { className: 'pat-quiz-host' }, root);

  const set = practiceSet({
    items: PATTERN_ITEMS,
    chapter: 7,
    random,
    next,
    score,
    host,
    scoreText: (right, total) => (total ? `${right} of ${total} correct` : 'No questions answered yet'),
    draw(item) {
      const q = patternQuestion(item);
      figure.hidden = item.figure === 'none';
      shown(twelve, item.figure === 'twelve');
      shown(stripBox, item.figure === 'strip');
      if (item.figure === 'twelve') grid.set(sampleBeat(q.beat));
      if (item.figure === 'strip') strip.setData(q.strip.t, traceFor(q.strip, leadDir('II')));
      return q;
    },
    earlier() {
      figure.hidden = true;
    },
  });
  set.show();
  return { next: () => set.show(), current: set.current, figure, twelve, stripBox };
}
