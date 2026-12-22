// Chapter 6 islands: the injury arrow, and a practice set: where is the
// injury (or is there none, or is the ST change secondary to left bundle
// branch block), what stage is the infarct, and what will one lead show.

import { LEADS_12, LIMB_LEADS, NORMAL_BEAT, buildBeat, direction, dot, leadDir, sampleBeat, traceFor, vectorAt } from './engine.js';
import { h, planeView, leadGrid, choice, practiceSet, FRONTAL_PLANE, CHEST_PLANE } from './widgets.js';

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
const T0 = NORMAL_BEAT.marks.tPeak; // peak of the T wave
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
// The injury arrow explorer. Options (all optional; with none, every pattern):
//   patterns: INJURY_PRESETS keys to offer, in this order ('anterior',
//             'lateral', 'inferior', 'posterior', 'inner' = subendocardial).
//             With one key there is no selector: its name is a heading.
//   start   : the pattern shown first (default the first of `patterns`).
// ---------------------------------------------------------------------------
// A lead that faces each pattern, highlighted when the figure opens on it.
const FIRST_LEAD = { anterior: 'V2', lateral: 'V5', inferior: 'II', posterior: 'V2', inner: 'V5' };

export function injuryIsland(root, { patterns = null, start = null } = {}) {
  root.classList.add('ecg-island');
  const keys = patterns ? [...patterns] : PRESET_KEYS;
  for (const k of [...keys, ...(start ? [start] : [])]) if (!INJURY_PRESETS[k]) throw new Error(`injuryIsland: unknown pattern ${k}`);
  if (!keys.length) throw new Error('injuryIsland: no patterns');
  const startKey = start || keys[0];
  const first = INJURY_PRESETS[startKey];
  const st = { preset: startKey, stage: 'acute', frontal: first.frontal, tilt: first.tilt, mag: first.mag };
  const only = keys.length === 1 ? keys[0] : null;

  const controls = h('div', { className: 'ecg-controls' }, root);
  let presetCtl = { set() {} };
  let title = null;
  let resetBtn = null;
  if (only) {
    // One pattern: its name as a heading, and a way back to it after the
    // sliders have moved the arrow.
    const head = h('div', { className: 'ch56-title-row' }, controls);
    title = h('p', { className: 'ecg-island-title', textContent: INJURY_PRESETS[only].label }, head);
    title.setAttribute('role', 'heading');
    title.setAttribute('aria-level', '3');
    resetBtn = h('button', { type: 'button', className: 'btn btn-sm btn-outline-secondary', textContent: `Back to ${INJURY_PRESETS[only].label.toLowerCase()}` }, head);
    resetBtn.onclick = () => usePreset(only);
  } else {
    presetCtl = choice(
      controls,
      'Injury',
      keys.map((key) => [key, INJURY_PRESETS[key].label]),
      st.preset,
      usePreset,
    );
  }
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
  // Subendocardial alone: the stage never applies, so the control is left out.
  if (only === 'inner') stageWrap.style.display = 'none';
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
    if (title) title.textContent = INJURY_PRESETS[key].label;
    if (resetBtn) resetBtn.hidden = true;
    draw();
  }

  // A slider was moved: the arrow is no longer one of the presets.
  function freeMove() {
    if (st.preset) {
      st.preset = null;
      presetCtl.set(null);
      setStageEnabled(only !== 'inner');
      if (title) title.textContent = `${INJURY_PRESETS[only].label}, arrow moved by hand`;
      if (resetBtn) resetBtn.hidden = false;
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
    if (st.preset === 'inner')
      parts.push(`Subendocardial (inner-layer) injury does not make Q waves${only === 'inner' ? '' : ', so the stage control is off'}.`);
    if (st.stage !== 'old') parts.push('<span class="ch56-note">(ST shifts in mV.)</span>');
    readout.innerHTML = parts.join(' ');
  }

  usePreset(startKey);
  pick(FIRST_LEAD[startKey]); // start on a lead that faces the injury
  return { controls, planes, grid, patterns: [...keys], state: () => ({ ...st }) };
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

// ST level in every lead at the middle of the ST segment (mV), for beats
// that are not built from one injury arrow (normal, left bundle branch block).
export function stLevels(beat) {
  const m = beat.marks;
  const v = vectorAt(beat, (m.qOff + m.tOn) / 2);
  return Object.fromEntries(LEADS_12.map((n) => [n, dot(v, leadDir(n))]));
}

const PLACE_OPTIONS = [
  ['anterior', 'Anterior'],
  ['lateral', 'Lateral'],
  ['inferior', 'Inferior'],
  ['posterior', 'Posterior'],
  ['inner', 'Subendocardial (inner layer, widespread)'],
  ['normal', 'No ST vector: normal'],
  ['lbbb', 'ST changes are secondary to left bundle branch block'],
];
const STAGE_OPTIONS = [
  ['acute', 'Acute'],
  ['evolving', 'Evolving'],
  ['old', 'Old'],
];
const SHOW_OPTIONS = [
  ['elev', 'ST elevation'],
  ['dep', 'ST depression'],
  ['level', 'A level ST segment'],
];
const LBBB_BEAT = buildBeat({ qrs: 'lbbb' });

// "Predict a lead": the injury, the lead, and why it shows what it shows.
const PREDICT = {
  inferior: {
    lead: 'aVL',
    ask: 'Inferior infarct: what will aVL show?',
    why: 'aVL looks from the left shoulder, on the far side of the heart from the feet, so it sees the ST vector pointing away. This reciprocal change makes an inferior infarct more likely.',
  },
  lateral: {
    lead: 'III',
    ask: 'Lateral infarct: what will lead III show?',
    why: "Lead III looks from below and to the patient's right, roughly opposite the lateral wall, so it sees the ST vector pointing away.",
  },
  posterior: {
    lead: 'V2',
    ask: 'Posterior infarct: what will V2 show?',
    why: 'No chest lead faces the back of the heart. V2 is on the front, directly opposite, so it records the vector pointing away. Leads V7 to V9 on the back would show the elevation.',
  },
  inner: {
    lead: 'aVR',
    ask: 'Subendocardial injury around much of the ventricle: what will aVR show?',
    why: 'The ST vector points into the cavity, up and to the right, toward the base of the heart. aVR is the one lead that looks into the cavity from the right shoulder, so it sees the vector coming toward it.',
  },
};
const STAGE_WALLS = ['anterior', 'lateral', 'inferior'];
const showAnswer = (x) => (x >= TH ? 'elev' : x <= -TH ? 'dep' : 'level');

// The chapter's own items.
export const TERRITORY_QUIZ_ITEMS = [
  ...PRESET_KEYS.map((key) => ({ id: `place:${key}`, kind: 'place', key })),
  { id: 'place:normal', kind: 'place', key: 'normal' },
  { id: 'place:lbbb', kind: 'place', key: 'lbbb' },
  ...STAGE_OPTIONS.map(([stage]) => ({ id: `stage:${stage}`, kind: 'stage', stage })),
  ...Object.keys(PREDICT).map((key) => ({ id: `predict:${key}`, kind: 'predict', key })),
];

const WALL_WORD = { anterior: 'an anterior', lateral: 'a lateral', inferior: 'an inferior' };
// 'I, aVL, V5 and V6'
const andList = (ls) => andJoin(READ_ORDER.filter((n) => ls.includes(n)));
const andJoin = (leads) => (leads.length > 1 ? `${leads.slice(0, -1).join(', ')} and ${leads.at(-1)}` : leads[0] || 'none');

// Build one item: what to draw, the question, and the planes' arrow.
// Exported so the tests can check every item against its own trace.
export function territoryCase(item, random = Math.random) {
  const jitter = () => (random() * 2 - 1) * 8;
  const clampTilt = (t) => Math.max(-90, Math.min(90, t));
  if (item.kind === 'place' && item.key === 'normal') {
    const st = stLevels(NORMAL_BEAT);
    const most = Math.max(...LEADS_12.map((n) => Math.abs(st[n])));
    return {
      samples: NORMAL_S,
      arrow: [0, 0, 0],
      st: null,
      question: 'Where is the injury?',
      options: PLACE_OPTIONS,
      answer: 'normal',
      explain:
        `Every ST segment is level with the baseline (all within ${fmt(Math.max(most, 0.01))} mV of it), so there is no ST vector, ` +
        'and the QRS is narrow with no pathological Q waves. This is a normal ECG. A normal ECG does not exclude an infarct: if the story fits, repeat it and compare it with an earlier one.',
    };
  }
  if (item.kind === 'place' && item.key === 'lbbb') {
    const st = stLevels(LBBB_BEAT);
    const up = LEADS_12.filter((n) => st[n] >= TH);
    const down = LEADS_12.filter((n) => st[n] <= -TH);
    const qrs = Math.round((LBBB_BEAT.marks.qOff - LBBB_BEAT.marks.qOn) * 1000);
    return {
      samples: sampleBeat(LBBB_BEAT),
      arrow: null,
      st: null,
      question: 'Where is the injury?',
      options: PLACE_OPTIONS,
      answer: 'lbbb',
      explain:
        `The QRS is wide (${qrs} ms), with a deep S in V1 and a broad R with no septal q in I and V6: left bundle branch block. ` +
        `The ST segments point opposite to the QRS: raised in <strong>${list(up)}</strong>, where the QRS is downward, and lowered in ` +
        `<strong>${list(down)}</strong>, where it is upright. These are secondary changes. ST change in the same direction as the QRS ` +
        'would suggest infarction, and chest pain with left bundle branch block needs urgent senior review whatever the ST segment shows.',
    };
  }
  if (item.kind === 'place') {
    const key = item.key;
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
    return {
      samples: f.samples,
      arrow: v,
      st: f.st,
      question: 'Where is the injury?',
      options: PLACE_OPTIONS,
      answer: key,
      explain:
        `${f.elev.length ? `ST elevation in <strong>${list(f.elev)}</strong>` : 'No ST elevation in any lead'}; ` +
        `${f.dep.length ? `ST depression in <strong>${list(f.dep)}</strong>` : 'no ST depression'}. ` +
        `${f.elev.length && f.dep.length ? 'Both fit' : 'This fits'} one ST vector pointing ${p.points}. ${WHY[key]}`,
    };
  }
  if (item.kind === 'stage') {
    const wall = STAGE_WALLS[Math.floor(random() * STAGE_WALLS.length) % STAGE_WALLS.length];
    const p = INJURY_PRESETS[wall];
    const v = injuryVector(p.frontal, p.tilt, p.mag);
    const f = injuryFindings(v, item.stage);
    const acute = injuryFindings(v, 'acute');
    const lead = acute.elev[0];
    const q = andList(f.qWave);
    const why = {
      acute:
        `ST elevation in <strong>${andList(f.elev)}</strong>, with no Q waves: the muscle is injured but not yet dead. ` +
        'Acute: minutes to hours. Q waves can appear within an hour or two, and their presence would not mean it is too late to treat.',
      evolving:
        `Q waves have appeared in <strong>${q}</strong>, the ST elevation is smaller than at the start (${fmt(f.st[lead])} mV in ${lead}, half the acute ${fmt(acute.st[lead])}), ` +
        `and the T waves are inverted in <strong>${andList(f.tInv)}</strong>. Muscle has died and the injury is settling: evolving, hours to days.`,
      old:
        `Q waves in <strong>${q}</strong> but every ST segment is level: the dead muscle is now scar, which makes no ST vector. ` +
        `Old: weeks onward.${f.tInv.length ? ` The T waves in ${andList(f.tInv)} are still inverted; they may recover.` : ' The T waves have largely recovered.'}`,
    }[item.stage];
    return {
      samples: f.samples,
      arrow: item.stage === 'old' ? null : v.map((x) => x * ST_SHARE[item.stage]),
      st: item.stage === 'old' ? null : f.st,
      wall,
      question: `This is ${WALL_WORD[wall]} infarct. Is it acute, evolving or old?`,
      options: STAGE_OPTIONS,
      answer: item.stage,
      explain: why,
    };
  }
  // predict
  const P = PREDICT[item.key];
  const p = INJURY_PRESETS[item.key];
  const v = injuryVector(p.frontal, p.tilt, p.mag);
  const f = injuryFindings(v, 'acute');
  const x = f.st[P.lead];
  const ans = showAnswer(x);
  const word = { elev: 'ST elevation', dep: 'ST depression', level: 'a level ST segment' }[ans];
  return {
    samples: f.samples,
    arrow: v,
    st: f.st,
    lead: P.lead,
    hideFirst: true,
    question: `${P.ask} Decide before you see the ECG.`,
    options: SHOW_OPTIONS,
    answer: ans,
    explain: `${P.why} So ${P.lead} shows ${word} (${fmt(Math.abs(x))} mV here). The twelve leads are now shown, with ${P.lead} enlarged.`,
  };
}

export function territoryQuizIsland(root, { random = Math.random } = {}) {
  root.classList.add('ecg-island');
  const bar = h('div', { className: 'ch56-quiz-bar' }, root);
  const next = h('button', { type: 'button', className: 'btn btn-sm btn-primary', textContent: 'Next question' }, bar);
  const score = h('span', { className: 'ch56-score' }, bar);
  score.setAttribute('aria-live', 'polite');
  // No normal beat behind the traces: with a normal case in the set, the
  // case with no shading would give the answer away. The time windows are
  // fitted to the normal beat and the left bundle branch block beat at once,
  // so they never vary with the case.
  const figure = h('div', { className: 'ch56-quiz-figure' }, root);
  const grid = leadGrid(figure, { fixed: true, zoom: { frame: [NORMAL_BEAT.marks, LBBB_BEAT.marks] } });
  // Give the enlarged lead data from the start, so its fixed window is in
  // place even when the first question comes from an earlier chapter (the
  // figure is hidden then, and draw() has not run).
  grid.set(sampleBeat(NORMAL_BEAT));
  labelTraces(grid);
  const host = h('div', { className: 'ch56-quiz-host' }, root);
  const planes = injuryPlanes(root, null);
  planes.row.hidden = true;
  let shown = null;

  const set = practiceSet({
    items: TERRITORY_QUIZ_ITEMS,
    chapter: 6,
    random,
    next,
    score,
    host,
    scoreText: (right, total) => `Score: ${right} / ${total}`,
    draw(item) {
      const c = territoryCase(item, random);
      shown = c;
      grid.set(c.samples);
      if (c.lead) grid.highlight(c.lead);
      figure.hidden = !!c.hideFirst;
      planes.row.hidden = true;
      planes.set(c.arrow || [0, 0, 0], c.st, !c.arrow);
      return c;
    },
    earlier() {
      figure.hidden = true;
      planes.row.hidden = true;
    },
    reveal() {
      figure.hidden = false;
      if (shown && shown.lead) planes.highlight(shown.lead);
      planes.row.hidden = !shown || (!shown.arrow && !shown.st);
    },
  });
  set.show();
  return { next: () => set.show(), current: set.current };
}
