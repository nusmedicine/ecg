// Chapter 4 islands: a rhythm explorer (heart, three questions, ladder,
// strips) and a practice quiz on where a rhythm starts.

import { RHYTHMS, buildStrip, traceFor, leadDir } from './engine.js';
import { h, makeTrace, ladder, heartView, quiz } from './widgets.js';

const DUR = 6; // seconds of strip
const W = 900; // viewBox width shared by the ladder and the strips
const QUESTIONS = ['P waves?', 'P and QRS?', 'QRS width?'];

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

// What the marker on the heart picture shows, rhythm by rhythm.
const SITE_NOTE = {
  sinus: 'Marker: the sinus node, where every beat starts.',
  pac: 'Marker: where the premature beat started, elsewhere in the atria. The other beats start in the sinus node.',
  lowAtrial: 'Marker: a focus low in the atria. It takes over from the sinus node.',
  af: 'Markers: many points in the atria firing chaotically. There is no single starting point.',
  juncHidden: 'Marker: the AV junction. The impulse travels up to the atria and down to the ventricles at once.',
  juncAfter: 'Marker: the AV junction. The impulse travels up to the atria and down to the ventricles at once.',
  pvc: 'Marker: where the premature beat started, in the ventricles. The other beats start in the sinus node.',
  chb: 'Marker: the ventricular escape pacemaker. The sinus node still drives the atria, but nothing gets through to the ventricles.',
  vt: 'Marker: a focus in the ventricles driving every beat.',
};

// One-line conclusion for each rhythm in the practice pool.
const CONCLUDE = {
  sinus: 'An upright P before every narrow QRS, with the same PR interval each time: the sinus node.',
  lowAtrial:
    'An inverted P before every narrow QRS, with a PR interval of at least 120 ms (by convention, an atrial rather than junctional origin): the atria are activated from below by a focus in the atria, not the sinus node.',
  af: 'No P waves, a wobbling baseline and an irregular narrow QRS: the atria are fibrillating.',
  juncHidden:
    'A slow, regular, narrow rhythm with no P in front of the QRS: the AV junction, which reached the atria at the same moment as the ventricles.',
  juncAfter:
    'An inverted P just after each narrow QRS: the AV junction. The impulse reached the ventricles before it reached the atria.',
  vt: 'Fast, regular and wide, and any P waves are not linked to the QRS complexes, so the beats are not coming from above: the ventricles.',
};

// Quiz answers, from each rhythm's `origin`.
const ORIGIN_OPTIONS = [
  ['sinus', 'Sinus node'],
  ['atria', 'Elsewhere in the atria'],
  ['junction', 'AV junction'],
  ['ventricles', 'Ventricles'],
];
const ORIGIN_ANSWER = { sinus: 'sinus', atrial: 'atria', junction: 'junction', ventricle: 'ventricles' };
const QUIZ_POOL = ['sinus', 'lowAtrial', 'af', 'juncHidden', 'juncAfter', 'vt'];

function rhythmData(key) {
  const { events, fwaves = false } = RHYTHMS[key].make(DUR);
  return { events, fwaves, samples: buildStrip(events, DUR, { fwaves }) };
}

// Ventricular rate per minute: mean gap between consecutive QRS complexes.
function ventricularRate(events) {
  const tV = events
    .filter((e) => e.tV != null && e.tV < DUR)
    .map((e) => e.tV)
    .sort((a, b) => a - b);
  if (tV.length < 2) return null;
  const gap = (tV[tV.length - 1] - tV[0]) / (tV.length - 1);
  return { rate: 60 / gap, gap };
}

// A horizontally scrollable stack (on a phone) holding the ladder and the
// strips. All share the same viewBox width and border, so time lines up.
function stripStack(parent) {
  const scroll = h('div', { className: 'ch4-scroll' }, parent);
  const stack = h('div', { className: 'ch4-strips' }, scroll);
  h('p', { className: 'ch4-scroll-hint', textContent: 'Scroll sideways to see the whole strip.' }, parent);
  return stack;
}

function strip(parent, label) {
  const tr = makeTrace(parent, { w: W, tmax: DUR, fixed: true, label });
  tr.svg.setAttribute('role', 'img');
  return tr;
}

function setStrip(tr, samples, lead, description) {
  tr.setData(samples.t, traceFor(samples, leadDir(lead)));
  tr.svg.setAttribute('aria-label', `Lead ${lead} rhythm strip, ${DUR} seconds${description ? `: ${description}` : ''}`);
}

function rateText(events) {
  const r = ventricularRate(events);
  if (!r) return '';
  return (
    `Ventricular rate: about <strong>${Math.round(r.rate)} a minute</strong> ` +
    `(average gap between QRS complexes ${r.gap.toFixed(2)} s). ` +
    `Each large square is 0.2 s; the strip is ${DUR} s long.`
  );
}

// ---------------------------------------------------------------------------
// Island 1: pick a rhythm; see where it starts, the route, and the strips.
// ---------------------------------------------------------------------------
export function rhythmIsland(root) {
  root.classList.add('ecg-island', 'ch4-rhythm');

  const controls = h('div', { className: 'ecg-controls' }, root);
  const pick = h('label', { className: 'ch4-picker' }, controls);
  h('span', { textContent: 'Rhythm' }, pick);
  const sel = h('select', { className: 'form-select form-select-sm' }, pick);
  for (const [key, r] of Object.entries(RHYTHMS)) h('option', { value: key, textContent: r.label }, sel);

  const row = h('div', { className: 'ecg-row ch4-top' }, root);
  const heart = heartView(row);
  const siteNote = h('p', { className: 'ch4-site-note' }, heart.svg.parentNode);

  const panel = h('div', { className: 'ch4-questions' }, row);
  h('p', { className: 'ch4-q-title', textContent: 'The three questions' }, panel);
  const list = h('ol', { className: 'ch4-q-list' }, panel);
  list.setAttribute('aria-live', 'polite');
  const answers = QUESTIONS.map((q) => {
    const li = h('li', {}, list);
    h('span', { className: 'ch4-q', textContent: q }, li);
    return h('span', { className: 'ch4-a' }, li);
  });
  const toggle = h('button', { type: 'button', className: 'btn btn-sm btn-outline-secondary' }, panel);

  const stack = stripStack(root);
  const lad = ladder(stack, { w: W, duration: DUR });
  const tII = strip(stack, 'II');
  const tV1 = strip(stack, 'V1');
  const rate = h('p', { className: 'ecg-readout ch4-rate' }, root);

  let key = Object.keys(RHYTHMS)[0];
  let shown = false;

  function showAnswers(on) {
    shown = on;
    const read = RHYTHMS[key].read;
    answers.forEach((a, i) => (a.textContent = on ? read[i] : ''));
    list.classList.toggle('revealed', on);
    toggle.textContent = on ? 'Hide answers' : 'Show answers';
    toggle.setAttribute('aria-expanded', on);
  }
  toggle.onclick = () => showAnswers(!shown);

  function setRhythm(k) {
    key = k;
    const R = RHYTHMS[k];
    const { events, fwaves, samples } = rhythmData(k);
    sel.value = k;
    heart.set({ site: R.site });
    siteNote.textContent = SITE_NOTE[k] || '';
    lad.set(events, { fwaves });
    lad.svg.setAttribute('aria-label', `Ladder diagram for ${R.label}: atria, AV junction and ventricles`);
    setStrip(tII, samples, 'II', R.label);
    setStrip(tV1, samples, 'V1', R.label);
    rate.innerHTML = rateText(events);
    showAnswers(false);
  }

  sel.addEventListener('change', () => setRhythm(sel.value));
  setRhythm(key);
  return { setRhythm };
}

// ---------------------------------------------------------------------------
// Island 2: practice. A random strip; where does it start?
// ---------------------------------------------------------------------------
export function rhythmQuizIsland(root, { random = Math.random } = {}) {
  root.classList.add('ecg-island', 'ch4-quiz');

  const bar = h('div', { className: 'ch4-quiz-bar' }, root);
  const next = h('button', { type: 'button', className: 'btn btn-sm btn-primary', textContent: 'New strip' }, bar);
  const score = h('span', { className: 'ch4-score' }, bar);
  score.setAttribute('aria-live', 'polite');

  const stack = stripStack(root);
  const tII = strip(stack, 'II');
  const ladWrap = h('div', { className: 'ch4-ladder-wrap' }, stack);
  const lad = ladder(ladWrap, { w: W, duration: DUR });
  const host = h('div', { className: 'ch4-quiz-host' }, root);

  let last = null;
  let right = 0;
  let total = 0;

  function newStrip() {
    const pool = QUIZ_POOL.filter((k) => k !== last);
    const key = pool[Math.floor(random() * pool.length) % pool.length];
    last = key;
    const R = RHYTHMS[key];
    const { events, fwaves, samples } = rhythmData(key);
    setStrip(tII, samples, 'II', 'unknown rhythm');
    lad.set(events, { fwaves });
    lad.svg.setAttribute('aria-label', `Ladder diagram for ${R.label}: atria, AV junction and ventricles`);
    ladWrap.hidden = true;

    const explain =
      `This is <strong>${esc(R.label[0].toLowerCase() + R.label.slice(1))}</strong>.<br>` +
      QUESTIONS.map((q, i) => `<strong>${i + 1}. ${esc(q)}</strong> ${esc(R.read[i])}`).join('<br>') +
      `<br>${esc(CONCLUDE[key] || '')} The ladder diagram is now shown under the strip.`;
    host.replaceChildren();
    quiz(host, {
      question: 'Where does this rhythm start?',
      options: ORIGIN_OPTIONS,
      answer: ORIGIN_ANSWER[R.origin],
      explain,
      onDone(ok) {
        total += 1;
        if (ok) right += 1;
        score.textContent = `${right} of ${total} correct`;
        ladWrap.hidden = false;
      },
    });
    return key;
  }

  next.onclick = newStrip;
  newStrip();
  return { newStrip };
}
