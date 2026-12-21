// "One beat, twelve leads": the heart arrow in both planes, all twelve
// traces, and (optionally) the heart picture, all driven by one player.
// Chapters add their own controls to `controls` and swap beats with setBeat.

import { NORMAL_BEAT, sampleBeat, mag, phaseAt, activationAt, mechanicsAt } from './engine.js';
import {
  h,
  compressor,
  sampleIndex,
  planeView,
  heartView,
  leadGrid,
  makePlayer,
  FRONTAL_PLANE,
  CHEST_PLANE,
} from './widgets.js';

// Arrows are scaled against at least the normal beat, so a small abnormal
// beat looks small rather than being blown up to fill the circle.
const NORMAL_MAX = Math.max(...sampleBeat(NORMAL_BEAT).v.map(mag));

// What the heart is doing mechanically, for the readout under the traces.
const PUMP = {
  Filling: 'the ventricles are filling through the open tricuspid and mitral valves',
  'Atrial contraction': 'the atria squeeze and top up the ventricles',
  'Isovolumic contraction': 'the ventricles squeeze with all four valves shut',
  Ejection: 'the pulmonary and aortic valves are open and blood is pumped out',
  'Isovolumic relaxation': 'the ventricles relax with all four valves shut',
};
const PUMP_SIDE = {
  Filling: 'filling',
  'Atrial contraction': 'being topped up by its atrium',
  'Isovolumic contraction': 'squeezing with its valves shut',
  Ejection: 'ejecting',
  'Isovolumic relaxation': 'relaxing with its valves shut',
};
function pumpText({ phase, sides }) {
  if (sides.left === sides.right) return `Pump: ${phase.toLowerCase()} (${PUMP[phase]})`;
  return `Pump: the right ventricle is ${PUMP_SIDE[sides.right]}, the left is ${PUMP_SIDE[sides.left]}`;
}

// Beats passed to setBeat should share the first beat's duration: the
// player and the traces keep the time scale they were built with.
// `zoom` adds the enlarged view of the highlighted lead under the grid (on
// by default; pass false for a compact figure).
// `contraction` sets whether the heart picture's "Show contraction" box
// starts ticked (default true). With it unticked the heart stays still and
// relaxed, and the pump line under the traces is hidden, so the reader can
// follow the electrical wave on its own.
export function beatExplorer(root, { beat, heart = false, steps = null, zoom = true, contraction = true } = {}) {
  root.classList.add('ecg-island');
  const controls = h('div', { className: 'ecg-controls' }, root);

  const row = h('div', { className: `ecg-row ecg-planes${heart ? ' three' : ''}` }, root);
  const pick = (name) => {
    grid.highlight(name);
    frontal.highlight(name);
    chest.highlight(name);
  };
  // The explorer owns the "Show contraction" box (rather than heartView's
  // own), so that it can choose how it starts.
  const heartPic = heart ? heartView(row, { legend: true }) : null;
  let moving = !!contraction;
  if (heartPic) {
    const lab = h('label', { className: 'heart-motion' }, heartPic.svg.parentNode);
    const box = h('input', { type: 'checkbox', checked: moving }, lab);
    h('span', { textContent: 'Show contraction' }, lab);
    box.onchange = () => {
      moving = box.checked;
      draw(now);
    };
  }
  const frontal = planeView(row, { ...FRONTAL_PLANE, pick });
  const chest = planeView(row, { ...CHEST_PLANE, pick });

  const stepBox = h('div', { className: 'ecg-steps' }, root);
  const stepBtns = h('div', { className: 'ecg-buttons' }, stepBox);
  const stepText = h('p', { className: 'ecg-readout' }, stepBox);
  stepText.setAttribute('aria-live', 'polite');

  const grid = leadGrid(root, { tmax: beat.duration, onPick: pick, zoom });
  const phase = h('p', { className: 'ecg-readout' }, root);
  const elec = h('span', {}, phase);
  const pump = heart ? h('span', { className: 'ecg-pump' }, phase) : null;

  let cur = beat;
  let smp = null;
  let squash = null;
  let now = beat.marks.qNode + 0.045;

  function draw(t) {
    now = t;
    const v = smp.v[sampleIndex(smp, t)];
    const f = squash(v[0], v[1]);
    const z = squash(v[0], v[2]); // horizontal plane: screen y = front of chest
    frontal.vec.set(frontal.c, frontal.c, frontal.c + f[0], frontal.c + f[1]);
    chest.vec.set(chest.c, chest.c, chest.c + z[0], chest.c + z[1]);
    grid.setTime(t);
    elec.textContent = phaseAt(cur, t);
    if (heartPic) {
      heartPic.light(activationAt(cur, t));
      const mech = mechanicsAt(cur, t);
      heartPic.move(moving ? mech : null);
      pump.textContent = pumpText(mech);
      pump.hidden = !moving;
    }
  }

  function setBeat(b, refBeat) {
    cur = b;
    smp = sampleBeat(b);
    squash = compressor(Math.max(NORMAL_MAX, ...smp.v.map(mag)), frontal.R * 0.95);
    grid.set(smp);
    grid.setRef(refBeat ? sampleBeat(refBeat) : null);
    if (heartPic) heartPic.set(b.heart);
    draw(now);
  }

  function setSteps(list) {
    stepBtns.replaceChildren();
    stepText.textContent = '';
    stepBox.hidden = !(list && list.length);
    for (const s of list || []) {
      const b = h('button', { type: 'button', className: 'btn btn-sm btn-outline-secondary', textContent: s.label }, stepBtns);
      b.setAttribute('aria-pressed', false);
      b.onclick = () => {
        for (const o of stepBtns.children) {
          o.classList.toggle('active', o === b);
          o.setAttribute('aria-pressed', o === b);
        }
        stepText.innerHTML = s.text;
        player.set(Math.min(cur.duration, Math.max(0, s.at(cur.marks))));
      };
    }
  }

  setBeat(beat);
  setSteps(steps);
  pick('II');
  const player = makePlayer(root, { duration: beat.duration, start: now, onTime: draw });

  return {
    controls,
    heart: heartPic,
    setBeat,
    setSteps,
    setTime: (t) => player.set(t),
    // Not part of the core contract, but handy for chapters that need them.
    frontal,
    chest,
    grid,
  };
}
