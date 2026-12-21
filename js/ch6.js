// Chapter 6 islands: the injury arrow, and a territory practice set.

import { LEADS_12, LIMB_LEADS, NORMAL_BEAT, buildBeat, direction, dot, leadDir, sampleBeat, traceFor } from './engine.js';
import { h, planeView, leadGrid, choice, quiz, FRONTAL_PLANE, CHEST_PLANE } from './widgets.js';

// Injury presets: frontal angle (0° = lead I, + toward the feet), tilt
// (+ toward the front of the chest) and size of the injury arrow in mV.
// Tuned so each one reproduces the territory table in chapter 6.
export const INJURY_PRESETS = {
  anterior: { label: 'Anterior', frontal: -90, tilt: 72, mag: 0.3, points: 'forward, toward the front of the chest' },
  lateral: { label: 'Lateral', frontal: -30, tilt: -30, mag: 0.3, points: "to the patient's left" },
  inferior: { label: 'Inferior', frontal: 100, tilt: 0, mag: 0.3, points: 'down, toward the feet' },
  posterior: { label: 'Posterior', frontal: 90, tilt: -85, mag: 0.3, points: 'backward, toward the back of the chest' },
  inner: {
    label: 'Subendocardial',
    frontal: -150,
    tilt: -20,
    mag: 0.22,
    points: "up and to the patient's right, from the outer wall into the cavity",
  },
};
const PRESET_KEYS = Object.keys(INJURY_PRESETS);

// How much of the injury arrow is still there during the ST segment
// (matches ventricularComplex in engine.js).
const ST_SHARE = { acute: 1, evolving: 0.5, old: 0 };
const TH = 0.05; // mV: smallest ST shift counted as elevation or depression
const DT = 0.002;
const fmt = (x) => x.toFixed(2);
const minus = (s) => String(s).replace('-', '−');

const NORMAL_S = sampleBeat(NORMAL_BEAT);
const Q0 = NORMAL_BEAT.marks.qNode;
const T0 = NORMAL_BEAT.marks.tOn + 0.1; // peak of the T wave
const idx = (t) => Math.round(t / DT);
// Most negative value in the first ~20 ms of the QRS (before the main
// normal arrow builds up and gives V1 and aVR their normal deep S).
const earlyMin = (tr) => Math.min(...tr.slice(idx(Q0 - 0.004), idx(Q0 + 0.02) + 1));
// Limb leads, then V1 to V6: the order lists of leads are read in.
const READ_ORDER = [...LIMB_LEADS, 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const NORMAL_TR = Object.fromEntries(LEADS_12.map((n) => [n, traceFor(NORMAL_S, leadDir(n))]));

export const injuryVector = (frontal, tilt, mag) => direction(frontal, tilt).map((x) => x * mag);

// Everything the figures need to know about one injury arrow at one stage.
export function injuryFindings(v, stage = 'acute') {
  const beat = buildBeat({ injury: { v, stage } });
  const samples = sampleBeat(beat);
  const k = ST_SHARE[stage];
  const st = {};
  const qWave = [];
  const tInv = [];
  for (const n of READ_ORDER) {
    st[n] = k * dot(v, leadDir(n));
    const tr = traceFor(samples, leadDir(n));
    const q = earlyMin(tr);
    // A Q wave: at least 0.1 mV deep and clearly deeper than the normal beat's.
    if (q <= -0.1 && q < earlyMin(NORMAL_TR[n]) - 0.12) qWave.push(n);
    const t = tr[idx(T0)];
    if (t <= -0.05 && NORMAL_TR[n][idx(T0)] > -0.05) tInv.push(n);
  }
  const elev = LEADS_12.filter((n) => st[n] >= TH).sort((a, b) => st[b] - st[a]);
  const dep = LEADS_12.filter((n) => st[n] <= -TH).sort((a, b) => st[a] - st[b]);
  return { beat, samples, st, elev, dep, qWave: stage === 'acute' ? [] : qWave, tInv: stage === 'acute' ? [] : tInv };
}

const list = (leads, st) =>
  leads.length ? leads.map((n) => (st ? `${n} (${fmt(Math.abs(st[n]))})` : n)).join(', ') : 'none';

// A labelled range slider with its value shown beside it.
function slider(parent, label, { min, max, value, show }, onInput) {
  const wrap = h('label', { className: 'ecg-slider' }, parent);
  h('span', { textContent: label }, wrap);
  const input = h('input', { type: 'range', min, max, step: 1, value }, wrap);
  const out = h('output', { className: 'ch56-out' }, wrap);
  input.oninput = () => {
    out.textContent = show(+input.value);
    onInput(+input.value);
  };
  out.textContent = show(value);
  return {
    set(v) {
      input.value = v;
      out.textContent = show(v);
    },
  };
}
const showFrontal = (v) => `${v > 0 ? '+' : ''}${minus(v)}°`;
const showTilt = (v) => (v > 0 ? `+${v}° front` : v < 0 ? `${minus(v)}° back` : '0°');

// Two planes that show only the purple injury arrow and the ST marks.
function injuryPlanes(parent, pick) {
  const row = h('div', { className: 'ecg-row ecg-planes' }, parent);
  const frontal = planeView(row, { ...FRONTAL_PLANE, pick });
  const chest = planeView(row, { ...CHEST_PLANE, pick });
  for (const [p, name] of [
    [frontal, 'Frontal plane'],
    [chest, 'Horizontal plane'],
  ]) {
    p.vec.g.style.display = 'none'; // no heart arrow here
    p.svg.setAttribute('role', 'group');
    p.svg.setAttribute('aria-label', `${name}: the ST vector, and a dot at each lead sized by its ST shift`);
  }
  const k = (0.85 * frontal.R) / 0.3; // 0.30 mV reaches 85% of the radius
  return {
    row,
    frontal,
    chest,
    // v: arrow to draw; st: ST shift per lead (null = none); faded: arrow is not making an ST shift.
    set(v, st, faded = false) {
      const c = frontal.c;
      frontal.vec2.set(c, c, c + k * v[0], c + k * v[1]);
      chest.vec2.set(c, c, c + k * v[0], c + k * v[2]);
      for (const p of [frontal, chest]) {
        p.vec2.g.classList.toggle('ch56-faded', faded);
        p.setMarks(st);
      }
    },
    highlight(name) {
      frontal.highlight(name);
      chest.highlight(name);
    },
  };
}

// Traces in a grid nobody can click are plain pictures.
function labelTraces(grid) {
  for (const n of LEADS_12) {
    grid.traces[n].svg.setAttribute('role', 'img');
    grid.traces[n].svg.setAttribute('aria-label', `Lead ${n}`);
  }
}

// ---------------------------------------------------------------------------
// The injury arrow explorer
// ---------------------------------------------------------------------------
export function injuryIsland(root) {
  root.classList.add('ecg-island');
  const first = INJURY_PRESETS.anterior;
  const st = { preset: 'anterior', stage: 'acute', frontal: first.frontal, tilt: first.tilt, mag: first.mag };

  const controls = h('div', { className: 'ecg-controls' }, root);
  const presetCtl = choice(
    controls,
    'Injury',
    PRESET_KEYS.map((key) => [key, INJURY_PRESETS[key].label]),
    st.preset,
    usePreset,
  );
  const stageCtl = choice(
    controls,
    'Stage',
    [
      ['acute', 'Acute'],
      ['evolving', 'Evolving'],
      ['old', 'Old'],
    ],
    st.stage,
    (v) => {
      st.stage = v;
      draw();
    },
  );
  const stageWrap = controls.children[controls.children.length - 1];
  const stageBtns = Array.from(stageWrap.children[stageWrap.children.length - 1].children);
  const frontalCtl = slider(controls, 'Frontal direction', { min: -180, max: 180, value: st.frontal, show: showFrontal }, (v) => {
    st.frontal = v;
    freeMove();
  });
  const tiltCtl = slider(controls, 'Front to back', { min: -90, max: 90, value: st.tilt, show: showTilt }, (v) => {
    st.tilt = v;
    freeMove();
  });

  const pick = (name) => {
    planes.highlight(name);
    grid.highlight(name);
  };
  const planes = injuryPlanes(root, pick);
  const readout = h('p', { className: 'ecg-readout ch56-findings' }, root);
  readout.setAttribute('aria-live', 'polite');
  const grid = leadGrid(root, { fixed: true, onPick: pick, zoom: true });
  grid.setRef(NORMAL_S);

  function setStageEnabled(on) {
    for (const b of stageBtns) b.disabled = !on;
  }

  function usePreset(key) {
    const p = INJURY_PRESETS[key];
    Object.assign(st, { preset: key, frontal: p.frontal, tilt: p.tilt, mag: p.mag });
    frontalCtl.set(p.frontal);
    tiltCtl.set(p.tilt);
    if (key === 'inner') {
      st.stage = 'acute';
      stageCtl.set('acute');
    }
    setStageEnabled(key !== 'inner');
    draw();
  }

  // A slider was moved: the arrow is no longer one of the presets.
  function freeMove() {
    if (st.preset) {
      st.preset = null;
      presetCtl.set(null);
      setStageEnabled(true);
    }
    draw();
  }

  function draw() {
    const v = injuryVector(st.frontal, st.tilt, st.mag);
    const f = injuryFindings(v, st.stage);
    grid.set(f.samples);
    const k = ST_SHARE[st.stage];
    planes.set(k ? v.map((x) => x * k) : v, k ? f.st : null, !k);

    const parts = [];
    if (st.stage === 'old') {
      parts.push(
        'Old infarct: the dead muscle is now scar, which makes no ST vector (shown faded), so every ST segment is level.',
      );
    } else {
      if (st.stage === 'evolving') parts.push('Evolving: the ST vector has shrunk to half its acute size.');
      parts.push(`<strong>ST elevation:</strong> ${list(f.elev, f.st)}.`);
      parts.push(`<strong>ST depression:</strong> ${list(f.dep, f.st)}.`);
    }
    if (st.stage !== 'acute') {
      parts.push(`<strong>Q waves:</strong> ${list(f.qWave)}.`);
      parts.push(`<strong>T wave inverted:</strong> ${list(f.tInv)}.`);
    }
    if (st.preset === 'inner') parts.push('Subendocardial (inner-layer) injury does not make Q waves, so the stage control is off.');
    if (st.stage !== 'old') parts.push('<span class="ch56-note">(ST shifts in mV.)</span>');
    readout.innerHTML = parts.join(' ');
  }

  usePreset('anterior');
  pick('V2'); // the first preset is anterior: start on a lead that faces it
  return { controls, planes, grid };
}

// ---------------------------------------------------------------------------
// Practice: where is the injury?
// ---------------------------------------------------------------------------

// The core of each territory's pattern, used to make sure a jittered case
// still looks like the textbook one.
const CORE = {
  anterior: (f) => ['V1', 'V2', 'V3', 'V4'].every((n) => f.elev.includes(n)) && ['III', 'aVF'].every((n) => f.dep.includes(n)),
  lateral: (f) =>
    ['I', 'aVL', 'V5', 'V6'].every((n) => f.elev.includes(n)) &&
    ['III', 'aVF'].every((n) => f.dep.includes(n)) &&
    !['V1', 'V2', 'V3', 'V4'].some((n) => f.elev.includes(n)),
  inferior: (f) => f.elev.length === 3 && ['II', 'III', 'aVF'].every((n) => f.elev.includes(n)) && f.dep.includes('aVL'),
  posterior: (f) => f.elev.length === 0 && ['V1', 'V2', 'V3'].every((n) => f.dep.includes(n)),
  inner: (f) => f.elev.every((n) => n === 'aVR' || n === 'V1') && f.elev.includes('aVR') && f.dep.length >= 6,
};

const WHY = {
  anterior: 'V1 to V4 face it, and II, III and aVF sit on the far side.',
  lateral: 'I, aVL, V5 and V6 face it, and III and aVF sit on the far side.',
  inferior: 'II, III and aVF face it, and aVL sits on the far side.',
  posterior:
    'No standard lead faces the back of the heart. V1 to V3 sit on the far side and see the vector going away. ST depression in V1 to V3 is the main sign on a standard ECG; a tall R wave in the same leads supports it.',
  inner:
    'Nearly every lead sits outside the wall and sees the vector going away; only aVR looks into the cavity. This pattern does not point to one territory.',
};

export function territoryQuizIsland(root) {
  root.classList.add('ecg-island');
  const bar = h('div', { className: 'ch56-quiz-bar' }, root);
  const next = h('button', { type: 'button', className: 'btn btn-sm btn-primary', textContent: 'New ECG' }, bar);
  const score = h('span', { className: 'ch56-score' }, bar);
  score.setAttribute('aria-live', 'polite');
  // Every case is abnormal, so the shading and the enlarged lead show only
  // what the grid already shows; they do not give the answer away. The time
  // windows are pinned to the normal beat so they never vary with the case.
  const grid = leadGrid(root, { fixed: true, zoom: { frame: [NORMAL_BEAT.marks] } });
  labelTraces(grid);
  grid.setRef(NORMAL_S);
  const host = h('div', { className: 'ch56-quiz-host' }, root);
  const planes = injuryPlanes(root, null);
  planes.row.hidden = true;

  let right = 0;
  let total = 0;
  let last = null;
  const showScore = () => (score.textContent = `Score: ${right} / ${total}`);
  const jitter = () => (Math.random() * 2 - 1) * 8;
  const clampTilt = (t) => Math.max(-90, Math.min(90, t));

  function newCase() {
    const keys = PRESET_KEYS.filter((k) => k !== last);
    const key = keys[Math.floor(Math.random() * keys.length)];
    last = key;
    const p = INJURY_PRESETS[key];
    let v = injuryVector(p.frontal, p.tilt, p.mag);
    let f = injuryFindings(v, 'acute');
    for (let i = 0; i < 20; i++) {
      const vj = injuryVector(p.frontal + jitter(), clampTilt(p.tilt + jitter()), p.mag);
      const fj = injuryFindings(vj, 'acute');
      if (CORE[key](fj)) {
        v = vj;
        f = fj;
        break;
      }
    }
    grid.set(f.samples);
    planes.row.hidden = true;
    planes.set(v, f.st);
    host.replaceChildren();
    quiz(host, {
      question: 'Where is the injury?',
      options: [
        ['anterior', 'Anterior'],
        ['lateral', 'Lateral'],
        ['inferior', 'Inferior'],
        ['posterior', 'Posterior'],
        ['inner', 'Subendocardial (inner layer, widespread)'],
      ],
      answer: key,
      explain:
        `${f.elev.length ? `ST elevation in <strong>${list(f.elev)}</strong>` : 'No ST elevation in any lead'}; ` +
        `${f.dep.length ? `ST depression in <strong>${list(f.dep)}</strong>` : 'no ST depression'}. ` +
        `${f.elev.length && f.dep.length ? 'Both fit' : 'This fits'} one ST vector pointing ${p.points}. ${WHY[key]}`,
      onDone(ok) {
        total++;
        if (ok) right++;
        showScore();
        planes.row.hidden = false;
      },
    });
  }
  next.onclick = newCase;
  showScore();
  newCase();
}
