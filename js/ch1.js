// Chapter 1 islands: one arrow and one camera, a moving arrow, twelve cameras.

import { FRONTAL_LEADS, NORMAL_BEAT, frontalDir, mag, phaseAt, sampleBeat, traceFor } from './engine.js';
import {
  el,
  h,
  rad,
  deg,
  normDeg,
  setLine,
  arrow,
  onDrag,
  camera,
  compressor,
  sampleIndex,
  makeTrace,
  makePlayer,
} from './widgets.js';
import { beatExplorer } from './explorer.js';

const fmtDeg = (d) => `${d > 0 ? '+' : ''}${Math.round(d)}°`;

// Name of the frontal lead at this angle, or the angle itself.
function frontalName(angle) {
  for (const [name, a] of Object.entries(FRONTAL_LEADS)) {
    if (Math.abs(normDeg(angle - a)) < 3) return name;
  }
  return fmtDeg(angle);
}

function slider(parent, label, value, onInput) {
  const wrap = h('label', { className: 'ecg-slider' }, parent);
  h('span', { textContent: label }, wrap);
  const input = h('input', { type: 'range', min: -180, max: 180, step: 1, value }, wrap);
  input.oninput = () => onInput(+input.value);
  return input;
}

// ---------------------------------------------------------------------------
// Island 1: a fixed arrow, a movable camera, and the shadow between them.
// ---------------------------------------------------------------------------
export function projectionIsland(root) {
  const S = 360;
  const c = S / 2;
  const R = 118;
  const L = R * 0.85; // arrow length
  const st = { vec: 60, lead: 0 };

  root.classList.add('ecg-island');
  const row = h('div', { className: 'ecg-row' }, root);
  const svg = el('svg', { viewBox: `0 0 ${S} ${S}`, class: 'ecg-svg ecg-drag' }, row);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'The cardiac vector (orange arrow) and a movable lead on a circle');
  el('circle', { cx: c, cy: c, r: R, class: 'rim' }, svg);
  const axis = el('line', { class: 'lead-axis' }, svg);
  const drop = el('line', { class: 'drop' }, svg);
  const shadow = el('line', { class: 'shadow' }, svg);
  const vec = arrow(svg, 'vec');
  const cam = camera(svg);
  el('circle', { cx: c, cy: c, r: 3, class: 'origin' }, svg);

  const side = h('div', { className: 'ecg-side' }, row);
  const MW = 150;
  const MH = 210;
  const meter = el('svg', { viewBox: `0 0 ${MW} ${MH}`, class: 'ecg-svg ecg-meter' }, side);
  setLine(el('line', { class: 'grid base' }, meter), 10, MH / 2, MW - 10, MH / 2);
  const bar = el('rect', { x: MW / 2 - 16, width: 32 }, meter);
  const up = el('text', { x: MW / 2, y: 14, 'text-anchor': 'middle', class: 'trace-label' }, meter);
  up.textContent = 'pen moves up';
  const down = el('text', { x: MW / 2, y: MH - 5, 'text-anchor': 'middle', class: 'trace-label' }, meter);
  down.textContent = 'pen moves down';
  const readout = h('p', { className: 'ecg-readout' }, side);
  readout.setAttribute('aria-live', 'polite');

  const controls = h('div', { className: 'ecg-controls' }, root);
  const leadIn = slider(controls, 'Lead angle', st.lead, (v) => ((st.lead = v), draw()));
  const vecIn = slider(controls, 'Vector angle', st.vec, (v) => ((st.vec = v), draw()));

  function draw() {
    const a = rad(st.lead);
    const b = rad(st.vec);
    const p = Math.cos(b - a); // fraction of the arrow the camera sees
    const tip = [c + L * Math.cos(b), c + L * Math.sin(b)];
    const foot = [c + L * p * Math.cos(a), c + L * p * Math.sin(a)];
    setLine(axis, c - R * Math.cos(a), c - R * Math.sin(a), c + R * Math.cos(a), c + R * Math.sin(a));
    vec.set(c, c, tip[0], tip[1]);
    setLine(shadow, c, c, foot[0], foot[1]);
    setLine(drop, tip[0], tip[1], foot[0], foot[1]);
    const sign = Math.abs(p) < 0.05 ? 'flat' : p > 0 ? 'pos' : 'neg';
    shadow.setAttribute('class', `shadow ${sign}`);
    cam.set(c, R + 16, st.lead, frontalName(st.lead));

    const half = MH / 2 - 24;
    bar.setAttribute('class', `bar ${sign}`);
    bar.setAttribute('y', p > 0 ? MH / 2 - p * half : MH / 2);
    bar.setAttribute('height', Math.abs(p) * half);

    const between = Math.round(Math.abs(normDeg(st.vec - st.lead)));
    const verdict = { pos: 'an upward deflection', neg: 'a downward deflection', flat: 'an almost flat line' }[sign];
    readout.innerHTML =
      `Angle between vector and lead: <strong>${between}°</strong>.<br>` +
      `The lead records <strong>${Math.round(p * 100)}%</strong> of the vector: ${verdict}.`;
    leadIn.value = st.lead;
    vecIn.value = st.vec;
  }

  let grabbed = 'lead';
  onDrag(svg, (phase, x, y) => {
    const angle = Math.round(normDeg(deg(Math.atan2(y - c, x - c))));
    if (phase === 'start') {
      // Grab whichever handle is nearer: the arrow tip or the camera.
      const d = (r, ang) => Math.hypot(x - (c + r * Math.cos(rad(ang))), y - (c + r * Math.sin(rad(ang))));
      grabbed = d(L, st.vec) < d(R + 16, st.lead) ? 'vec' : 'lead';
    }
    st[grabbed] = angle;
    draw();
  });
  draw();
}

// ---------------------------------------------------------------------------
// Island 2: the arrow moves through one beat; one movable camera records it.
// ---------------------------------------------------------------------------
export function movingArrowIsland(root) {
  const beat = NORMAL_BEAT;
  const smp = sampleBeat(beat);
  const S = 360;
  const c = S / 2;
  const R = 118;
  const squash = compressor(Math.max(...smp.v.map(mag)), R * 0.95);
  const st = { lead: 60, i: 0 };

  root.classList.add('ecg-island');
  const row = h('div', { className: 'ecg-row' }, root);
  const svg = el('svg', { viewBox: `0 0 ${S} ${S}`, class: 'ecg-svg ecg-drag' }, row);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'The cardiac vector moving through one beat, seen from the front');
  el('circle', { cx: c, cy: c, r: R, class: 'rim' }, svg);
  const loop = el('path', { class: 'loop' }, svg);
  loop.setAttribute(
    'd',
    smp.v.map((v, i) => `${i ? 'L' : 'M'}${squash(v[0], v[1]).map((n, k) => (c + n).toFixed(1)).join(',')}`).join(''),
  );
  const axis = el('line', { class: 'lead-axis' }, svg);
  const drop = el('line', { class: 'drop' }, svg);
  const shadow = el('line', { class: 'shadow' }, svg);
  const vec = arrow(svg, 'vec');
  const cam = camera(svg);
  el('circle', { cx: c, cy: c, r: 3, class: 'origin' }, svg);

  const side = h('div', { className: 'ecg-side ecg-wide' }, row);
  const buttons = h('div', { className: 'ecg-buttons' }, side);
  for (const name of ['I', 'II', 'III', 'aVR', 'aVL', 'aVF']) {
    const b = h('button', { type: 'button', textContent: name, className: 'btn btn-sm btn-outline-secondary' }, buttons);
    b.onclick = () => setLead(FRONTAL_LEADS[name]);
  }
  const trace = makeTrace(side, { w: 520, h: 190 });
  const phase = h('p', { className: 'ecg-readout' }, side);
  phase.setAttribute('aria-live', 'off');

  function drawArrow() {
    const a = rad(st.lead);
    const v = smp.v[st.i];
    const [dx, dy] = squash(v[0], v[1]);
    const p = dx * Math.cos(a) + dy * Math.sin(a);
    vec.set(c, c, c + dx, c + dy);
    setLine(shadow, c, c, c + p * Math.cos(a), c + p * Math.sin(a));
    setLine(drop, c + dx, c + dy, c + p * Math.cos(a), c + p * Math.sin(a));
    shadow.setAttribute('class', `shadow ${Math.abs(p) < 1.5 ? 'flat' : p > 0 ? 'pos' : 'neg'}`);
  }

  function setLead(angle) {
    st.lead = angle;
    const a = rad(angle);
    setLine(axis, c - R * Math.cos(a), c - R * Math.sin(a), c + R * Math.cos(a), c + R * Math.sin(a));
    const name = frontalName(angle);
    cam.set(c, R + 16, angle, name);
    trace.setLabel(`Lead ${name}`);
    trace.setData(smp.t, traceFor(smp, frontalDir(angle)));
    trace.setTime(smp.t[st.i]);
    drawArrow();
  }

  onDrag(svg, (_, x, y) => setLead(Math.round(normDeg(deg(Math.atan2(y - c, x - c))))));
  setLead(st.lead);
  makePlayer(side, {
    duration: beat.duration,
    start: beat.marks.qNode + 0.045,
    onTime(t) {
      st.i = sampleIndex(smp, t);
      trace.setTime(t);
      phase.textContent = phaseAt(beat, t);
      drawArrow();
    },
  });
}

// ---------------------------------------------------------------------------
// Island 3: two planes, twelve cameras, twelve traces.
// ---------------------------------------------------------------------------
export function twelveLeadIsland(root) {
  return beatExplorer(root, { beat: NORMAL_BEAT });
}
