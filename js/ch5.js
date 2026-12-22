// Chapter 5 islands: bundle branch block, pre-excitation, and a practice set.

import { LEADS_12, NORMAL_BEAT, buildBeat, buildRhythm, frontalAxis, leadDir, sampleBeat, traceFor } from './engine.js';
import { h, choice, leadGrid, makeTrace, practiceSet } from './widgets.js';
import { beatExplorer } from './explorer.js';

const ms = (s) => Math.round(s * 1000);
const qrsMs = (b) => ms(b.marks.qOff - b.marks.qOn);
const prMs = (b) => (b.marks.pOn == null ? null : ms(b.marks.qOn - b.marks.pOn));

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
      at: (m) => m.tPeak,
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
      at: (m) => m.tPeak,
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
// Practice: what does this ECG show? The discrimination that matters for a
// wide QRS: a P wave in front with a normal PR interval means the beat came
// from above (bundle branch block); a short PR and a slurred start mean
// pre-excitation; no P wave in front means it started in the ventricles.
// Two questions from earlier chapters are mixed into each pass.
// ---------------------------------------------------------------------------
export const CASES = [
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
  {
    answer: 'vent',
    opts: { p: null, qrs: 'vent' },
    v1: () =>
      'The shape in V1 does not decide this one: the missing P wave does. The QRS is abnormal from start to finish and the T wave points ' +
      'opposite to it, as in a beat that spread through muscle from a focus in the ventricles. A run of these at a fast, regular rate is ' +
      'treated as ventricular tachycardia until proven otherwise.',
  },
  {
    answer: 'vent',
    // A focus higher in the ventricles: the same beat turned to point down.
    opts: { p: null, qrs: 'vent', rotate: 150 },
    v1: () =>
      'The shape in V1 does not decide this one: the missing P wave does. This beat points down (upright in II, III and aVF), so its focus ' +
      'is high in the ventricles, but it is still wide and abnormal throughout, with the T wave opposite to it: a ventricular beat.',
  },
];
const CONDUCTION_OPTIONS = [
  ['normal', 'Normal'],
  ['rbbb', 'Right bundle branch block'],
  ['lbbb', 'Left bundle branch block'],
  ['wpw', 'Pre-excitation (WPW pattern)'],
  ['vent', 'Ventricular beat'],
];

export function explainConduction(c, b) {
  const pr = prMs(b);
  const qrs = qrsMs(b);
  const prText =
    pr == null
      ? '<strong>PR interval</strong> none: there is no P wave in front of the QRS, so the impulse did not come down from the atria.'
      : pr < 120
        ? `<strong>PR interval</strong> ${pr} ms: short, so the ventricles started early.`
        : `<strong>PR interval</strong> ${pr} ms: normal.`;
  const qrsText =
    qrs >= 120
      ? `<strong>QRS</strong> ${qrs} ms: wide, so part of the ventricles was activated through muscle.` +
        (pr != null && pr >= 120 ? ' A P wave with a normal PR interval comes before it, so the impulse came from above.' : '')
      : `<strong>QRS</strong> ${qrs} ms: narrow.`;
  return `${prText} ${qrsText} <strong>V1:</strong> ${c.v1()}`;
}

// Two questions beyond naming the pattern: right bundle branch block with
// left axis deviation, and atrial fibrillation with an accessory pathway.
const STRIP_DUR = 6;
export const EXTRA_ITEMS = [
  {
    id: 'rbbb-lad',
    figure: 'twelve',
    opts: { qrs: 'rbbb', lafb: true },
    question: 'This ECG shows right bundle branch block. Now look at the axis. What does the combination mean?',
    options: [
      ['one', 'Only the right bundle branch is blocked'],
      ['two', 'Two of the three routes into the ventricles are blocked'],
      ['three', 'All three routes are blocked: complete heart block'],
      ['lbbb', 'Left bundle branch block as well'],
    ],
    answer: 'two',
    explain: (b) =>
      `The QRS complex is ${qrsMs(b)} ms wide and V1 ends upright with a second R wave: right bundle branch block. ` +
      `Lead I is upright, but II, III and aVF are mostly downward, so the axis is about ${String(Math.round(frontalAxis(b) / 5) * 5).replace('-', '−')}°: left axis deviation. ` +
      'The front division of the left bundle branch is blocked as well, so two of the three routes are blocked and only the back division of the left bundle still conducts. ' +
      'Every P wave is still followed by a QRS complex, so this is not complete heart block. If such a patient has fainted, the third route may be failing at times, and the patient needs senior review. ' +
      'Left bundle branch block would give a deep S wave in V1, not a second R wave.',
  },
  {
    id: 'af-pathway',
    figure: 'strip',
    question:
      'This lead II strip is from a patient known to have an accessory pathway, now with palpitations. Which of these must <strong>not</strong> be given?',
    options: [
      ['avnode', 'Drugs that slow the AV node, such as adenosine, verapamil or digoxin'],
      ['shock', 'An electric shock (cardioversion) if the patient is unwell'],
      ['help', 'Urgent senior help'],
      ['oxygen', 'Oxygen if the oxygen level is low'],
    ],
    answer: 'avnode',
    explain: (events) => {
      const tv = events.filter((e) => e.tV != null && e.tV + 0.15 <= STRIP_DUR).map((e) => e.tV);
      const gaps = tv.slice(1).map((t, i) => t - tv[i]);
      const mean = (tv[tv.length - 1] - tv[0]) / (tv.length - 1);
      return (
        `The rhythm is fast and completely irregular (about ${Math.round(60 / mean / 10) * 10} a minute on average, the closest beats only ${ms(Math.min(...gaps))} ms apart), ` +
        'and the QRS complexes are wide and change shape from beat to beat: atrial fibrillation conducted down the accessory pathway. ' +
        'The pathway does not slow the impulses the way the AV node does. Drugs that slow the AV node leave the pathway as the only route and can make the rate even faster, even turning it into ventricular fibrillation, so they must not be given. ' +
        'It needs urgent senior help, and an electric shock if the patient is unwell.'
      );
    },
  },
];

export function conductionQuizIsland(root, { random = Math.random } = {}) {
  root.classList.add('ecg-island');
  const bar = h('div', { className: 'ch56-quiz-bar' }, root);
  const next = h('button', { type: 'button', className: 'btn btn-sm btn-primary', textContent: 'Next question' }, bar);
  const score = h('span', { className: 'ch56-score' }, bar);
  score.setAttribute('aria-live', 'polite');
  // No normal beat behind these traces: a normal case would then be the one
  // with no shading, which would give the answer away. For the same reason
  // the enlarged lead's time windows are fitted to all the cases at once,
  // not to the one on show.
  const frame = CASES.map((c) => buildBeat(c.opts).marks);
  const figure = h('div', { className: 'ch56-quiz-figure' }, root);
  const grid = leadGrid(figure, { fixed: true, zoom: { frame } });
  // Data from the start, so the enlarged lead is drawn in its fixed window
  // even before the first twelve-lead question (an earlier-chapter or strip
  // question may come first; the figure is hidden then).
  grid.set(sampleBeat(NORMAL_BEAT));
  for (const name of LEADS_12) {
    grid.traces[name].svg.setAttribute('role', 'img');
    grid.traces[name].svg.setAttribute('aria-label', `Lead ${name}`);
  }
  const stripBox = h('div', { className: 'ch56-quiz-strip' }, root);
  const strip = makeTrace(stripBox, { w: 900, h: 150, tmax: STRIP_DUR, mv: 1.6, fixed: true, label: 'II' });
  strip.svg.setAttribute('role', 'img');
  strip.svg.setAttribute('aria-label', `Lead II rhythm strip, ${STRIP_DUR} seconds`);
  stripBox.hidden = true;
  const host = h('div', { className: 'ch56-quiz-host' }, root);

  const set = practiceSet({
    items: [...CASES.map((c, i) => ({ id: `case:${i}`, index: i })), ...EXTRA_ITEMS],
    chapter: 5,
    random,
    next,
    score,
    host,
    scoreText: (right, total) => `Score: ${right} / ${total}`,
    draw(item) {
      if (item.figure === 'strip') {
        const R = buildRhythm('afWpw', STRIP_DUR);
        figure.hidden = true;
        stripBox.hidden = false;
        strip.setData(R.samples.t, traceFor(R.samples, leadDir('II')));
        return { question: item.question, options: item.options, answer: item.answer, explain: item.explain(R.events) };
      }
      stripBox.hidden = true;
      if (item.figure === 'twelve') {
        const b = buildBeat(item.opts);
        figure.hidden = false;
        grid.set(sampleBeat(b));
        return { question: item.question, options: item.options, answer: item.answer, explain: item.explain(b) };
      }
      const c = CASES[item.index];
      const b = buildBeat(c.opts);
      figure.hidden = false;
      grid.set(sampleBeat(b));
      return {
        question: 'What does this ECG show?',
        options: CONDUCTION_OPTIONS,
        answer: c.answer,
        explain: explainConduction(c, b),
      };
    },
    earlier() {
      figure.hidden = true;
      stripBox.hidden = true;
    },
  });
  set.show();
  return { next: () => set.show(), current: set.current, stripBox };
}
