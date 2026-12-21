// Chapter 1 islands: one arrow and one camera, a moving arrow, twelve cameras.

import { FRONTAL_LEADS, CHEST_LEADS, NORMAL_BEAT, frontalDir, mag, phaseAt, sampleBeat, traceFor } from './engine.js';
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

// ---------------------------------------------------------------------------
// Island 4: where each lead looks from. The reader places the twelve lead
// names on the empty positions of the two circles, then checks them.
// Click (or tap) a name, then a position; Enter and Space do the same from
// the keyboard, and Escape puts down a name that has been picked up.
// ---------------------------------------------------------------------------

// The rule for each lead, in the words of the chapter's table.
const PLACE_RULES = {
  I: "I looks from the patient's left, at 0°.",
  II: "II looks from below and to the patient's left, at +60°.",
  III: "III looks from below and to the patient's right, at +120°.",
  aVR: 'aVR looks from the right shoulder, at −150°.',
  aVL: 'aVL looks from the left shoulder, at −30°.',
  aVF: 'aVF looks from the feet, at +90°.',
  V1: "V1 looks from the front of the chest, just to the patient's right of the breastbone.",
  V2: "V2 looks from the front of the chest, just to the patient's left of the breastbone.",
  V3: 'V3 looks from the front of the chest, between V2 and V4.',
  V4: "V4 looks from the front of the chest, further to the patient's left than V3.",
  V5: 'V5 looks from the left side of the chest, between V4 and V6.',
  V6: "V6 looks from the left side of the chest, the furthest to the patient's left of the chest leads.",
};
const PLACE_ORDER = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const signedDeg = (d) => `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(Math.round(d))}°`;

// Angles pushed apart, in order, until neighbours are at least `sep`
// degrees apart, so that slots for close leads (V3 and V4) do not overlap.
function spreadAngles(angles, sep) {
  const keys = Object.keys(angles).sort((a, b) => angles[a] - angles[b]);
  const pos = keys.map((k) => angles[k]);
  for (let it = 0; it < 200; it++) {
    let moved = false;
    for (let i = 1; i < pos.length; i++) {
      const gap = pos[i] - pos[i - 1];
      if (gap < sep - 1e-6) {
        pos[i - 1] -= (sep - gap) / 2;
        pos[i] += (sep - gap) / 2;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return Object.fromEntries(keys.map((k, i) => [k, pos[i]]));
}

// One circle with an empty slot at each lead position, and above it a tray
// for the names of that plane's leads. The slot for a position is keyed by
// the lead that belongs there; that key is never shown.
function placementPlane(parent, { title, name, trayLabel, leads, labels, sideY, sep, describe, onSlot }) {
  const W = 300;
  const TOP = 48; // the viewBox starts here: nothing is drawn above
  const H = 306;
  const c = 150;
  const R = 78; // the circle
  const RS = 112; // centres of the slots
  const SR = 19; // slot radius: 38 units, 34 px across at the narrowest width
  const fig = h('figure', { className: 'ecg-plane lp-plane' }, parent);
  h('figcaption', { textContent: title }, fig);
  const tray = h('div', { className: 'lp-tray' }, fig);
  tray.setAttribute('role', 'group');
  tray.setAttribute('aria-label', trayLabel);
  const svg = el('svg', { viewBox: `0 ${TOP} ${W} ${H - TOP}`, class: 'ecg-svg lp-svg' }, fig);
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', `${name}: six positions for leads`);
  el('circle', { cx: c, cy: c, r: R, class: 'rim' }, svg);
  const at = [
    [c, TOP + 14, 'middle'],
    [W - 3, sideY, 'end'],
    [c, H - 4, 'middle'],
    [3, sideY, 'start'],
  ];
  labels.forEach((text, i) => {
    const t = el('text', { x: at[i][0], y: at[i][1], class: 'side-label', 'text-anchor': at[i][2] }, svg);
    t.textContent = text;
  });
  const shown = sep ? spreadAngles(leads, sep) : leads;
  const slots = {};
  for (const [key, angle] of Object.entries(leads)) {
    const a = rad(angle);
    const b = rad(shown[key]);
    const rimX = c + R * Math.cos(a);
    const rimY = c + R * Math.sin(a);
    setLine(el('line', { class: 'lp-spoke' }, svg), c, c, rimX, rimY);
    const sx = c + RS * Math.cos(b);
    const sy = c + RS * Math.sin(b);
    // Leader from the true position on the circle to the edge of the slot.
    const d = Math.hypot(sx - rimX, sy - rimY);
    if (d > SR + 2) {
      setLine(el('line', { class: 'lp-leader' }, svg), rimX, rimY, sx - ((sx - rimX) * SR) / d, sy - ((sy - rimY) * SR) / d);
    }
    el('circle', { cx: rimX, cy: rimY, r: 3, class: 'lp-dot' }, svg);
    const g = el('g', { class: 'lp-slot' }, svg);
    el('circle', { cx: sx, cy: sy, r: SR, class: 'lp-ring' }, g);
    const label = el('text', { x: sx, y: sy, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'lp-name' }, g);
    // Right or wrong, after Check: a tick or a cross on the slot's edge.
    const bx = sx + SR * 0.72;
    const by = sy - SR * 0.72;
    const badge = el('g', { class: 'lp-badge' }, g);
    el('circle', { cx: bx, cy: by, r: 8 }, badge);
    const mark = el('text', { x: bx, y: by, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, badge);
    badge.style.display = 'none';
    g.setAttribute('tabindex', 0);
    g.setAttribute('role', 'button');
    g.addEventListener('click', () => onSlot(key));
    g.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        onSlot(key);
      }
    });
    slots[key] = { g, label, badge, mark, where: `${name} position ${describe(angle)}` };
  }
  return { svg, tray, slots };
}

export function leadPlacementIsland(root) {
  root.classList.add('ecg-island', 'lp-island');
  let placed = {}; // slot key -> lead name placed there
  let marks = {}; // slot key -> true (right) or false (wrong), after Check
  let picked = null; // the lead name in hand

  h(
    'p',
    {
      className: 'lp-intro',
      textContent:
        'Choose a lead name, then the position it looks from. To move a placed name, choose it on the circle, ' +
        'then its new position.',
    },
    root,
  );
  const row = h('div', { className: 'ecg-row ecg-planes' }, root);
  const frontal = placementPlane(row, {
    title: 'Frontal plane: facing the patient',
    name: 'Frontal plane',
    trayLabel: 'Limb lead names still to place',
    leads: FRONTAL_LEADS,
    labels: ['head', "patient's left", 'feet', "patient's right"],
    sideY: 192,
    describe: signedDeg,
    onSlot,
  });
  const chest = placementPlane(row, {
    title: 'Horizontal plane: a slice through the chest, seen from above',
    name: 'Horizontal plane',
    trayLabel: 'Chest lead names still to place',
    leads: CHEST_LEADS,
    labels: ['back', "patient's left", 'front of chest', "patient's right"],
    sideY: 110,
    sep: 23,
    describe: (a) => `at ${Math.round(a)}° from the patient's left toward the front`,
    onSlot,
  });
  const slots = { ...frontal.slots, ...chest.slots };
  // Each plane's names sit above its circle, so on a phone, where the circles
  // are stacked, the names are next to the positions they go to. A name can
  // still be placed on either circle.
  const chips = {};
  const trays = [];
  for (const plane of [frontal, chest]) {
    const keys = Object.keys(plane.slots);
    for (const n of PLACE_ORDER.filter((x) => keys.includes(x))) {
      const b = h('button', { type: 'button', className: 'btn btn-sm btn-outline-secondary lp-chip', textContent: n }, plane.tray);
      b.onclick = () => pickChip(n);
      chips[n] = b;
    }
    const done = h('span', { className: 'lp-empty', textContent: 'All six are placed.' }, plane.tray);
    trays.push({ keys, done });
  }

  const actions = h('div', { className: 'ecg-buttons lp-actions' }, root);
  const checkBtn = h('button', { type: 'button', className: 'btn btn-sm btn-primary', textContent: 'Check' }, actions);
  const answersBtn = h('button', { type: 'button', className: 'btn btn-sm btn-outline-secondary', textContent: 'Show answers' }, actions);
  const resetBtn = h('button', { type: 'button', className: 'btn btn-sm btn-outline-secondary', textContent: 'Start again' }, actions);
  const remove = h(
    'button',
    { type: 'button', className: 'btn btn-sm btn-outline-secondary lp-remove', textContent: 'Remove from circle' },
    actions,
  );
  remove.onclick = () => {
    if (!picked) return;
    const from = slotOf(picked);
    if (from) delete placed[from];
    say(`${picked} is back in the list.`);
    picked = null;
    changed();
  };
  const status = h('p', { className: 'ecg-readout lp-status' }, root);
  status.setAttribute('aria-live', 'polite');
  const feedback = h('div', { className: 'lp-feedback' }, root);
  feedback.setAttribute('aria-live', 'polite');

  const slotOf = (lead) => Object.keys(placed).find((k) => placed[k] === lead) || null;
  const say = (s) => (status.textContent = s);

  function pickChip(n) {
    picked = picked === n ? null : n;
    say(picked ? `${n} chosen. Now choose the position it looks from.` : '');
    draw();
  }

  function onSlot(key) {
    const here = placed[key] || null;
    const where = slots[key].where;
    if (!picked) {
      if (!here) return say('Choose a lead name first, then this position.');
      picked = here;
      say(`${here} picked up. Choose its new position, or press Remove from circle.`);
      return draw();
    }
    if (here === picked) {
      say(`${here} stays at the ${where}.`);
      picked = null;
      return draw();
    }
    const from = slotOf(picked);
    if (from) delete placed[from];
    placed[key] = picked;
    let msg = `${picked} placed at the ${where}.`;
    if (here && from) {
      placed[from] = here; // a placed name moved onto another: the two swap
      msg += ` ${here} moved to its old position.`;
    } else if (here) {
      msg += ` ${here} is back in the list.`;
    }
    say(msg);
    picked = null;
    changed();
  }

  // Any change to the placements makes an earlier check out of date.
  function changed() {
    marks = {};
    feedback.replaceChildren();
    draw();
  }

  function draw() {
    for (const [key, s] of Object.entries(slots)) {
      const lead = placed[key] || null;
      const m = key in marks ? marks[key] : null;
      s.label.textContent = lead || '';
      s.g.classList.toggle('filled', !!lead);
      s.g.classList.toggle('picked', !!lead && lead === picked);
      s.g.classList.toggle('ready', !!picked && lead !== picked);
      s.g.classList.toggle('right', m === true);
      s.g.classList.toggle('wrong', m === false);
      s.badge.style.display = m === null ? 'none' : '';
      s.mark.textContent = m === null ? '' : m ? '✓' : '✗';
      const state = lead ? `holds ${lead}` : 'empty';
      const verdict = m === null ? '' : m ? ', right' : ', wrong';
      s.g.setAttribute('aria-label', `${s.where}: ${state}${verdict}`);
    }
    for (const n of PLACE_ORDER) {
      chips[n].hidden = !!slotOf(n);
      chips[n].classList.toggle('active', n === picked);
      chips[n].setAttribute('aria-pressed', n === picked);
    }
    for (const t of trays) t.done.hidden = t.keys.some((n) => !slotOf(n));
    remove.disabled = !(picked && slotOf(picked));
  }

  checkBtn.onclick = () => {
    picked = null;
    marks = {};
    const wrong = [];
    let right = 0;
    for (const key of PLACE_ORDER) {
      const lead = placed[key];
      if (!lead) continue;
      marks[key] = lead === key;
      if (lead === key) right++;
      else wrong.push(lead);
    }
    const empty = PLACE_ORDER.length - Object.keys(placed).length;
    const parts = [`${right} of 12 right.`];
    if (wrong.length) parts.push(`${wrong.length} in the wrong place.`);
    if (empty) parts.push(`${empty} not placed yet.`);
    if (right === 12) parts.push('Every lead is in its place.');
    feedback.replaceChildren();
    h('p', { className: `lp-score${right === 12 ? ' all' : ''}`, textContent: parts.join(' ') }, feedback);
    if (wrong.length) {
      const ul = h('ul', { className: 'lp-rules' }, feedback);
      for (const n of PLACE_ORDER.filter((x) => wrong.includes(x))) h('li', { textContent: PLACE_RULES[n] }, ul);
    }
    say('');
    draw();
  };
  answersBtn.onclick = () => {
    placed = Object.fromEntries(PLACE_ORDER.map((n) => [n, n]));
    picked = null;
    changed();
    say('The answers are shown. Press Start again to try from the beginning.');
  };
  resetBtn.onclick = () => {
    placed = {};
    picked = null;
    changed();
    say('All the names are back in the list.');
  };
  root.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && picked) {
      say(`${picked} put down.`);
      picked = null;
      draw();
    }
  });

  draw();
  return { slots, chips, feedback, status };
}
