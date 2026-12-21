// Chapter 5 islands: bundle branch block, pre-excitation, and a practice set.

import { LEADS_12, NORMAL_BEAT, buildBeat, sampleBeat } from './engine.js';
import { h, choice, leadGrid, quiz } from './widgets.js';
import { beatExplorer } from './explorer.js';

const ms = (s) => Math.round(s * 1000);
const qrsMs = (b) => ms(b.marks.qOff - b.marks.qOn);
const prMs = (b) => ms(b.marks.qOn - b.marks.pOn);

// A labelled range slider with its value shown beside it.
function slider(parent, label, { min, max, step = 1, value, fmt }, onInput) {
  const wrap = h('label', { className: 'ecg-slider' }, parent);
  h('span', { textContent: label }, wrap);
  const input = h('input', { type: 'range', min, max, step, value }, wrap);
  const out = h('output', { className: 'ch56-out' }, wrap);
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

// ---------------------------------------------------------------------------
// Bundle branch block explorer
// ---------------------------------------------------------------------------
const BBB_STEPS = {
  normal: [
    {
      label: 'Main QRS',
      at: (m) => m.qNode + 0.045,
      text:
        'Both bundle branches deliver the signal at once, so the bulk of both ventricles depolarises together. ' +
        "The vector points down and to the patient's left, a little backward. " +
        'Leads I, II, V5 and V6 see it coming and record tall R waves; V1 sees it leave and records a deep S.',
    },
  ],
  rbbb: [
    {
      label: 'Normal start',
      at: (m) => m.qNode + 0.03,
      text:
        'The left bundle still works, so the septum and the left ventricle fire normally. ' +
        "The vector points left and down, just as in the normal beat. " +
        'The first part of the QRS matches the grey normal trace in every lead, so it is not shaded.',
    },
    {
      label: 'Late right ventricle',
      at: (m) => m.qNode + 0.105,
      text:
        'The right ventricle is activated late and slowly, cell to cell through muscle from the left side. ' +
        "The late vector points to the patient's right and forward, toward the right ventricle. " +
        'V1 sees it coming and records a second upright wave, R′ (rSR′). Leads I and V6 see it leave and record a wide, slurred S wave.',
    },
    {
      label: 'ST and T',
      at: (m) => m.qNode + 0.3,
      text:
        'Repolarisation follows the abnormal route too, so the T wave points opposite to the last part of the QRS. ' +
        'In V1, where the QRS ends upright, the T wave is inverted; in I and V6, where it ends with an S, the T wave is upright. ' +
        'These secondary changes are expected in bundle branch block. Right bundle branch block does not move the ST segment, so ST elevation is read in the usual way.',
    },
  ],
  lbbb: [
    {
      label: 'Septum reversed',
      at: (m) => m.qNode + 0.02,
      text:
        "With the left bundle blocked, the septum is activated from the right side, so its vector points to the patient's left instead of the right. " +
        'Leads I and V6 see it coming: the small septal q wave is gone and the QRS starts upward. ' +
        'V1 sees it leave: the small r is lost and the QRS starts downward.',
    },
    {
      label: 'Slow left ventricle',
      at: (m) => m.qNode + 0.085,
      text:
        'The left ventricle is activated slowly, cell to cell through muscle. ' +
        'It is the bulk of the heart, so for a long time there is one broad vector pointing left and backward. ' +
        'Leads I, aVL, V5 and V6 record a broad R wave with a flat, slurred top; V1 records a deep, wide S wave.',
    },
    {
      label: 'ST and T',
      at: (m) => m.qNode + 0.33,
      text:
        'Repolarisation follows the abnormal route too, so the ST segment and T wave point opposite to the QRS. ' +
        'They point upward in V1 to V3, where the QRS is mostly downward, and downward in I, aVL, V5 and V6. ' +
        'These secondary changes are expected in left bundle branch block. ST change in the same direction as the QRS is not expected and suggests infarction.',
    },
  ],
};

export function bbbIsland(root) {
  const ex = beatExplorer(root, { beat: NORMAL_BEAT, heart: true, steps: BBB_STEPS.normal });
  const out = h('span', { className: 'ch56-stat' });
  out.setAttribute('aria-live', 'polite');
  function set(qrs) {
    const b = qrs === 'normal' ? NORMAL_BEAT : buildBeat({ qrs });
    ex.setBeat(b, qrs === 'normal' ? null : NORMAL_BEAT);
    ex.setSteps(BBB_STEPS[qrs]);
    const d = qrsMs(b);
    out.innerHTML = `QRS duration: <strong>${d} ms</strong> (${d >= 120 ? 'wide: 120 ms or more' : 'narrow'})`;
  }
  choice(
    ex.controls,
    'Conduction',
    [
      ['normal', 'Normal'],
      ['rbbb', 'Right bundle branch block'],
      ['lbbb', 'Left bundle branch block'],
    ],
    'normal',
    set,
  );
  ex.controls.appendChild(out);
  set('normal');
  return ex;
}

// ---------------------------------------------------------------------------
// Pre-excitation explorer
// ---------------------------------------------------------------------------
export function wpwIsland(root) {
  const st = { side: 'left', degree: 0 };
  const ex = beatExplorer(root, { beat: NORMAL_BEAT, heart: true });
  const out = h('p', { className: 'ecg-readout ch56-stat' });
  out.setAttribute('aria-live', 'polite');

  function update() {
    const b = st.degree > 0 ? buildBeat({ wpw: { degree: st.degree, side: st.side } }) : buildBeat();
    ex.setBeat(b, NORMAL_BEAT); // keeps the time cursor where it is
    const pr = prMs(b);
    const qrs = qrsMs(b);
    out.innerHTML =
      `PR interval: <strong>${pr} ms</strong>${pr < 120 ? ' (short)' : ''} · ` +
      `QRS duration: <strong>${qrs} ms</strong>${qrs >= 120 ? ' (wide)' : ''} · ` +
      `P start to QRS end: <strong>${ms(b.marks.qOff - b.marks.pOn)} ms</strong>`;
  }

  choice(
    ex.controls,
    'Pathway',
    [
      ['left', 'Left-sided'],
      ['right', 'Right-sided'],
    ],
    st.side,
    (v) => {
      st.side = v;
      update();
    },
  );
  slider(ex.controls, 'Pre-excitation', { min: 0, max: 100, value: 0, fmt: (v) => `${v}%` }, (v) => {
    st.degree = v / 100;
    update();
  });
  ex.controls.appendChild(out);
  update();
  ex.setTime(NORMAL_BEAT.marks.qOn);
  return ex;
}

// ---------------------------------------------------------------------------
// Practice: name the conduction abnormality
// ---------------------------------------------------------------------------
const CASES = [
  {
    answer: 'normal',
    opts: {},
    v1: () =>
      'V1 shows a small r and a deep S, the normal pattern, and I and V6 start with a small septal q. Conduction is normal.',
  },
  {
    answer: 'rbbb',
    opts: { qrs: 'rbbb' },
    v1: () =>
      'In V1 the QRS ends upright, with a second R wave (rSR′), and I and V6 end with a wide S. ' +
      'The late vector points right and forward, toward the right ventricle: right bundle branch block.',
  },
  {
    answer: 'lbbb',
    opts: { qrs: 'lbbb' },
    v1: () =>
      'V1 shows a deep, wide S wave with almost no r in front of it, and I and V6 show a broad R with no septal q. ' +
      'The late vector points left and backward: left bundle branch block.',
  },
  {
    answer: 'wpw',
    opts: { wpw: { degree: 0.9, side: 'left' } },
    v1: () =>
      'The QRS starts early with a slurred delta wave. It is upright in V1 and downward in I and aVL, ' +
      'so the delta vector points right and forward and the pathway is on the left.',
  },
  {
    answer: 'wpw',
    opts: { wpw: { degree: 0.9, side: 'right' } },
    v1: () =>
      'The QRS starts early with a slurred delta wave. It is downward in V1 and upright in I and aVL, ' +
      'so the delta vector points left and backward and the pathway is on the right.',
  },
];
const CONDUCTION_OPTIONS = [
  ['normal', 'Normal'],
  ['rbbb', 'Right bundle branch block'],
  ['lbbb', 'Left bundle branch block'],
  ['wpw', 'Pre-excitation (WPW)'],
];

function explainConduction(c, b) {
  const pr = prMs(b);
  const qrs = qrsMs(b);
  const prText =
    pr < 120
      ? `<strong>PR interval</strong> ${pr} ms: short, so the ventricles started early.`
      : `<strong>PR interval</strong> ${pr} ms: normal.`;
  const qrsText =
    qrs >= 120
      ? `<strong>QRS</strong> ${qrs} ms: wide, so part of the ventricles was activated through muscle.`
      : `<strong>QRS</strong> ${qrs} ms: narrow.`;
  return `${prText} ${qrsText} <strong>V1:</strong> ${c.v1()}`;
}

export function conductionQuizIsland(root) {
  root.classList.add('ecg-island');
  const bar = h('div', { className: 'ch56-quiz-bar' }, root);
  const next = h('button', { type: 'button', className: 'btn btn-sm btn-primary', textContent: 'New ECG' }, bar);
  const score = h('span', { className: 'ch56-score' }, bar);
  score.setAttribute('aria-live', 'polite');
  // No normal beat behind these traces: a normal case would then be the one
  // with no shading, which would give the answer away. For the same reason
  // the enlarged lead's time windows are fitted to all the cases at once,
  // not to the one on show.
  const frame = CASES.map((c) => buildBeat(c.opts).marks);
  const grid = leadGrid(root, { fixed: true, zoom: { frame } });
  for (const name of LEADS_12) {
    grid.traces[name].svg.setAttribute('role', 'img');
    grid.traces[name].svg.setAttribute('aria-label', `Lead ${name}`);
  }
  const host = h('div', { className: 'ch56-quiz-host' }, root);

  let right = 0;
  let total = 0;
  let last = -1;
  const showScore = () => (score.textContent = total ? `Score: ${right} / ${total}` : 'Score: 0 / 0');

  function newCase() {
    let i;
    do i = Math.floor(Math.random() * CASES.length);
    while (i === last);
    last = i;
    const c = CASES[i];
    const b = buildBeat(c.opts);
    grid.set(sampleBeat(b));
    host.replaceChildren();
    quiz(host, {
      question: 'What is the conduction abnormality?',
      options: CONDUCTION_OPTIONS,
      answer: c.answer,
      explain: explainConduction(c, b),
      onDone(ok) {
        total++;
        if (ok) right++;
        showScore();
      },
    });
  }
  next.onclick = newCase;
  showScore();
  newCase();
}
