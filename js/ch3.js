// Chapter 3 island: the frontal-plane compass. Drag the QRS axis and watch
// the six limb leads; or hide it and work out the zone from the leads.

import { FRONTAL_LEADS, LIMB_LEADS, buildBeat, classifyAxis, dot, frontalAxis, leadDir, qrsNet, sampleBeat } from './engine.js';
import { el, h, rad, deg, normDeg, setLine, arrow, onDrag, leadGrid, quiz } from './widgets.js';

const BASE_AXIS = frontalAxis(buildBeat());

const ZONES = {
  normal: { name: 'Normal', range: [-30, 90] },
  left: { name: 'Left axis deviation', range: [-90, -30] },
  right: { name: 'Right axis deviation', range: [90, 180] },
  extreme: { name: 'Extreme axis deviation', range: [-180, -90] },
};
const ZONE_OPTIONS = Object.entries(ZONES).map(([k, z]) => [k, z.name]);
// Angles where one zone meets the next (180 and -180 are the same direction).
const BOUNDARIES = [-30, 90, 180, -90];

// Below this fraction of the full net QRS a lead counts as "about equal"
// (within about 5° of a right angle to the axis).
const EVEN = 0.09;

const fmtDeg = (d) => {
  const r = Math.round(d);
  if (Math.abs(r) === 180) return '±180°';
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)}°`;
};

// The beat with its QRS axis turned to exactly `angle`.
const beatAt = (angle) => buildBeat({ rotate: angle - BASE_AXIS });

// Net QRS in each limb lead, as a fraction of the whole frontal net QRS.
function netByLead(beat) {
  const n = qrsNet(beat);
  const size = Math.hypot(n[0], n[1]) || 1;
  const out = {};
  for (const name of LIMB_LEADS) out[name] = dot(n, leadDir(name)) / size;
  return out;
}
const signOf = (x) => (Math.abs(x) < EVEN ? 'about equal' : x > 0 ? 'positive' : 'negative');

// Zone of an angle; when it sits exactly on a border, say so.
function zoneText(angle) {
  const a = Math.round(angle);
  const zone = classifyAxis(a);
  const on = BOUNDARIES.find((b) => Math.abs(normDeg(a - b)) < 0.5);
  if (on === undefined) return { zone, text: ZONES[zone].name.toLowerCase() };
  const pair = { '-30': 'normal and left axis deviation', 90: 'normal and right axis deviation', '-90': 'left and extreme axis deviation', 180: 'right and extreme axis deviation' };
  return { zone, text: `exactly on the border between ${pair[on]}` };
}

// Smallest lead and the angle between its line and the axis (0–90°).
function smallest(net, angle) {
  let best = LIMB_LEADS[0];
  for (const name of LIMB_LEADS) if (Math.abs(net[name]) < Math.abs(net[best])) best = name;
  let between = Math.abs(normDeg(angle - FRONTAL_LEADS[best]));
  if (between > 90) between = 180 - between;
  return { name: best, between: Math.round(between) };
}

// A random axis for mystery mode: pick a zone, then an angle in it that is
// at least 8° from any border. Also at least 8° from 0°, where aVF changes
// sign, so all three quick-method leads are clearly positive or negative.
function mysteryAngle(avoid) {
  const keys = Object.keys(ZONES);
  for (;;) {
    const z = ZONES[keys[Math.floor(Math.random() * keys.length)]];
    const a = Math.round(z.range[0] + Math.random() * (z.range[1] - z.range[0]));
    const far = (b) => Math.abs(normDeg(a - b)) >= 8;
    if (BOUNDARIES.every(far) && far(0) && a !== avoid) return normDeg(a);
  }
}

// Why the answer is what it is, from the signs this beat actually shows.
function explain(angle, net) {
  const sI = signOf(net.I);
  const sF = signOf(net.aVF);
  const sII = signOf(net.II);
  const zone = classifyAxis(angle);
  const leads = `Lead I is <strong>${sI}</strong> and aVF is <strong>${sF}</strong>`;
  let why;
  if (sI === 'positive' && sF === 'positive') {
    why = `${leads}, so the vector points into the lower left quadrant, which is entirely normal.`;
  } else if (sI === 'positive' && sF === 'negative') {
    why =
      `${leads}, so the vector is in the upper left quadrant, which is split at −30°. ` +
      `Lead II is <strong>${sII}</strong>, so the axis is ` +
      (sII === 'positive' ? 'on the normal side of −30°.' : 'beyond −30°: left axis deviation.');
  } else if (sI === 'negative' && sF === 'positive') {
    why = `${leads}, so the vector points into the lower right quadrant: right axis deviation.`;
  } else if (sI === 'negative' && sF === 'negative') {
    why = `${leads}, so the vector points into the upper right quadrant: extreme axis deviation.`;
  } else {
    // Not produced by mysteryAngle, but kept honest for any angle.
    why = `${leads}, and lead II is <strong>${sII}</strong>.`;
  }
  return `${why} The axis is ${fmtDeg(angle)} (${ZONES[zone].name.toLowerCase()}).`;
}

// Options: practice
//   undefined: as always: drag the axis freely, or try a hidden axis
//   false    : free dragging only, no hidden-axis practice
//   'only'   : practice only: every axis starts hidden, with the answer
//              choices, a Next button and a running score; the vector (and
//              dragging) appear only once the question is answered
export function axisIsland(root, { practice } = {}) {
  const only = practice === 'only';
  const S = 340;
  const c = S / 2;
  const R = 118;
  const pt = (r, a) => [c + r * Math.cos(rad(a)), c + r * Math.sin(rad(a))];
  const st = { angle: 60, mode: 'free', answered: false, right: 0, total: 0 };

  root.classList.add('ecg-island', 'ecg-axis');
  const row = h('div', { className: 'ecg-row' }, root);

  // --- Compass ------------------------------------------------------------
  const svg = el('svg', { viewBox: `0 0 ${S} ${S}`, class: 'ecg-svg ecg-drag ecg-compass' }, row);
  svg.setAttribute('role', 'img');
  el('circle', { cx: c, cy: c, r: R, class: 'rim' }, svg);

  // Shaded zones, drawn clockwise from a0 to a1.
  const sector = (a0, a1, cls) => {
    const [x0, y0] = pt(R, a0);
    const [x1, y1] = pt(R, a1);
    const large = a1 - a0 > 180 ? 1 : 0;
    el('path', { d: `M${c},${c} L${x0},${y0} A${R},${R} 0 ${large} 1 ${x1},${y1} Z`, class: `axis-zone ${cls}` }, svg);
  };
  sector(-30, 90, 'normal');
  sector(-90, -30, 'left');
  sector(90, 180, 'right');
  sector(-180, -90, 'extreme');
  el('circle', { cx: c, cy: c, r: R, class: 'rim-line' }, svg);

  // Zone names inside their sectors.
  for (const [lines, a, r] of [
    [['Normal'], 30, 70],
    [['Left axis', 'deviation'], -60, 74],
    [['Right axis', 'deviation'], 135, 70],
    [['Extreme'], -135, 66],
  ]) {
    const [x, y] = pt(r, a);
    const t = el('text', { x, y: y - (lines.length - 1) * 6.5, class: 'zone-label', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, svg);
    lines.forEach((s, i) => {
      const span = el('tspan', { x, dy: i ? 13 : 0 }, t);
      span.textContent = s;
    });
  }

  // Lead axes: solid toward the positive end, faint dashes behind.
  const axes = {};
  for (const name of LIMB_LEADS) {
    const a = FRONTAL_LEADS[name];
    const g = el('g', { class: 'axis12 compass-lead' }, svg);
    const [xn, yn] = pt(R, a + 180);
    const [xp, yp] = pt(R, a);
    setLine(el('line', { class: 'neg-half' }, g), c, c, xn, yn);
    setLine(el('line', {}, g), c, c, xp, yp);
    const [tx, ty] = pt(R + 15, a);
    el('text', { x: tx, y: ty, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, g).textContent = name;
    axes[name] = g;
  }

  // Degree labels just inside the rim, beside the axis lines.
  for (const [s, x, y, anchor] of [
    ['0°', c + R - 5, c - 6, 'end'],
    ['+90°', c + 5, c + R - 7, 'start'],
    ['±180°', c - R + 5, c - 6, 'start'],
    ['−90°', c + 5, c - R + 14, 'start'],
  ]) {
    el('text', { x, y, class: 'deg-label', 'text-anchor': anchor }, svg).textContent = s;
  }

  const arrowWrap = el('g', {}, svg);
  const vec = arrow(arrowWrap, 'vec axis-arrow');
  el('circle', { cx: c, cy: c, r: 3.5, class: 'origin' }, svg);
  const hiddenMark = el('text', { x: c, y: c - 12, class: 'mystery-mark', 'text-anchor': 'middle' }, svg);
  hiddenMark.textContent = '?';

  // --- Readout and mystery panel -----------------------------------------
  const side = h('div', { className: 'ecg-side' }, row);
  const readout = h('p', { className: 'ecg-readout axis-readout' }, side);
  readout.setAttribute('aria-live', 'polite');
  const quizHost = h('div', { className: 'axis-quiz' }, side);

  const controls = h('div', { className: 'ecg-controls' }, root);
  const sliderWrap = h('label', { className: 'ecg-slider' }, controls);
  h('span', { textContent: 'QRS axis' }, sliderWrap);
  const slider = h('input', { type: 'range', min: -180, max: 180, step: 1, value: st.angle }, sliderWrap);
  const btns = h('div', { className: 'ecg-buttons' }, controls);
  const mysteryBtn = h('button', { type: 'button', className: `btn btn-sm ${only ? 'btn-primary' : 'btn-outline-secondary'}`, textContent: 'Hidden axis' }, btns);
  const backBtn = h('button', { type: 'button', className: 'btn btn-sm btn-outline-secondary', textContent: 'Show the vector again' }, btns);
  const score = only ? h('span', { className: 'axis-score' }, btns) : null;
  if (score) score.setAttribute('aria-live', 'polite');
  if (practice === false) btns.style.display = 'none';

  const grid = leadGrid(root, { leads: LIMB_LEADS, cols: 3, fixed: true });

  const show = (e, on) => (e.style.display = on ? '' : 'none');
  const highlight = (name) => {
    grid.highlight(name);
    for (const [n, g] of Object.entries(axes)) g.classList.toggle('hl', n === name);
  };

  function draw() {
    const angle = st.angle;
    const beat = beatAt(angle);
    const shown = frontalAxis(beat); // equals `angle`, to rounding error
    grid.set(sampleBeat(beat));
    const [x, y] = pt(R * 0.9, shown);
    vec.set(c, c, x, y);

    const hidden = st.mode === 'mystery' && !st.answered;
    show(arrowWrap, !hidden);
    show(hiddenMark, hidden);
    // Practice only: the slider (and dragging) once the answer is shown.
    show(sliderWrap, st.mode === 'free' || (only && st.answered));
    show(backBtn, st.mode === 'mystery' && !only);
    show(quizHost, st.mode === 'mystery');
    show(readout, !hidden);
    mysteryBtn.textContent = only ? 'Next axis' : st.mode === 'mystery' ? 'Another hidden axis' : 'Hidden axis';
    show(mysteryBtn, !only || st.answered);
    // Draggable (and so not scrollable by touch) only when dragging works.
    if (only) svg.classList.toggle('ecg-drag', st.answered);
    if (score) score.textContent = st.total ? `${st.right} of ${st.total} correct` : 'No axes answered yet';
    slider.value = angle;
    slider.setAttribute('aria-valuetext', fmtDeg(angle));

    if (hidden) {
      svg.setAttribute('aria-label', 'Frontal-plane axis circle. The QRS axis vector is hidden.');
      highlight(null);
      return;
    }
    const net = netByLead(beat);
    const z = zoneText(angle);
    const small = smallest(net, angle);
    svg.setAttribute('aria-label', `Frontal-plane axis circle with the QRS axis vector at ${fmtDeg(angle)}, ${ZONES[z.zone].name.toLowerCase()}`);
    highlight(small.name);
    readout.innerHTML =
      `Axis <strong>${fmtDeg(angle)}</strong>: ${z.text}.<br>` +
      `Net QRS: lead I <strong>${signOf(net.I)}</strong>, aVF <strong>${signOf(net.aVF)}</strong>, ` +
      `lead II <strong>${signOf(net.II)}</strong>.<br>` +
      `Smallest net QRS: <strong>${small.name}</strong>. The axis is at right angles to it ` +
      `(here ${small.between}°; the limb leads are 30° apart, so it is always within 15° of a right angle).`;
  }

  function setAngle(a) {
    st.angle = normDeg(Math.round(a));
    // Keep +180 as +180 when it came from the slider's right-hand end.
    if (Math.round(a) === 180) st.angle = 180;
    draw();
  }

  function startMystery() {
    st.mode = 'mystery';
    st.answered = false;
    st.angle = mysteryAngle(st.angle);
    const beat = beatAt(st.angle);
    const net = netByLead(beat);
    quizHost.replaceChildren();
    quiz(quizHost, {
      question: 'Which zone is the axis in?',
      options: ZONE_OPTIONS,
      answer: classifyAxis(st.angle),
      explain: explain(st.angle, net),
      onDone(ok) {
        st.answered = true;
        st.total++;
        if (ok) st.right++;
        draw();
      },
    });
    draw();
  }

  function freeMode() {
    st.mode = 'free';
    st.answered = false;
    quizHost.replaceChildren();
    draw();
  }

  slider.oninput = () => setAngle(+slider.value);
  mysteryBtn.onclick = startMystery;
  backBtn.onclick = freeMode;
  onDrag(svg, (_, x, y) => {
    if (st.mode !== 'free' && !(only && st.answered)) return;
    if (Math.hypot(x - c, y - c) < 6) return; // too close to the centre to give a direction
    setAngle(deg(Math.atan2(y - c, x - c)));
  });

  if (only) {
    startMystery();
  } else draw();
  return { setAngle, startMystery, freeMode: only ? () => {} : freeMode, state: st };
}
