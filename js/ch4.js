// Chapter 4 islands: a rhythm explorer (heart, three questions, ladder,
// strips) and a practice set on rhythm strips: where a rhythm starts, the
// out-of-place beat, how the P waves relate to the QRS complexes (AV block),
// escape rhythms, rate and regularity, and naming fast and arrest rhythms.

import { RHYTHMS, RHYTHM_MENU, P_WAVES, buildBeat, buildRhythm, traceFor, leadDir } from './engine.js';
import { h, makeTrace, ladder, heartView, practiceSet } from './widgets.js';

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
  firstDegree: 'Marker: the sinus node, where every beat starts. Every impulse gets through the AV node, but slowly.',
  mobitz1: 'Marker: the sinus node, where every beat starts. The AV node takes longer with each beat until one impulse does not get through.',
  mobitz2:
    'Marker: the sinus node, where every beat starts. Now and then an impulse is blocked, usually below the AV node, in the bundle of His or the bundle branches.',
  chb: 'Marker: the ventricular escape pacemaker. The sinus node still drives the atria, but nothing gets through to the ventricles.',
  vt: 'Marker: a focus in the ventricles driving every beat.',
  flutter:
    'Marker: the right atrium, where the impulse goes round a circuit about 300 times a minute. The AV node lets every second turn through.',
  flutter4:
    'Marker: the right atrium, where the impulse goes round a circuit about 300 times a minute. The AV node lets every fourth turn through.',
  svt: 'Marker: the AV junction. The impulse circles in or next to the AV node, going down to the ventricles and back up to the atria on every turn.',
  vf: 'Marker: the ventricles. Many small areas fire at random, so there is no single starting point and no organised beat.',
  torsades:
    'Marker: the ventricles. After a few sinus beats with a long QT, a premature beat from the ventricles starts a fast twisting run.',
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
  vt:
    'Fast (about 170 a minute), regular and wide. The P waves that can be made out keep their own slower time and are unrelated to the QRS complexes, so the beats are not coming from above: the ventricles. ' +
    'A fast, regular, wide rhythm is treated as ventricular tachycardia until proven otherwise.',
};

// Quiz answers, from each rhythm's `origin`.
const ORIGIN_OPTIONS = [
  ['sinus', 'Sinus node'],
  ['atria', 'Elsewhere in the atria'],
  ['junction', 'AV junction'],
  ['ventricles', 'Ventricles'],
];
const ORIGIN_ANSWER = { sinus: 'sinus', atrial: 'atria', junction: 'junction', ventricle: 'ventricles' };
const ORIGIN_POOL = ['sinus', 'lowAtrial', 'af', 'juncHidden', 'juncAfter', 'vt'];

function rhythmData(key) {
  const { events, fwaves, organised, samples } = buildRhythm(key, DUR);
  return { events, fwaves, organised, samples };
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
  if (!r && !events.length) return 'No QRS complexes, so there is no ventricular rate and no pulse.';
  if (!r) return '';
  return (
    `Ventricular rate: about <strong>${Math.round(r.rate)} a minute</strong> ` +
    `(average gap between QRS complexes ${r.gap.toFixed(2)} s). ` +
    `Each large square is 0.2 s; the strip is ${DUR} s long.`
  );
}

// ---------------------------------------------------------------------------
// Island 1: pick a rhythm; see where it starts, the route, and the strips.
// Options (all optional; with none, every rhythm of the menu):
//   rhythms: RHYTHMS keys to offer, in this order (keys left out of the
//            full menu, menu: false, are allowed). With exactly one key
//            there is no menu: the rhythm's name is shown as a heading.
//   start  : the rhythm shown first (default the first of `rhythms`).
// ---------------------------------------------------------------------------
export function rhythmIsland(root, { rhythms = null, start = null } = {}) {
  root.classList.add('ecg-island', 'ch4-rhythm');
  const menu = rhythms ? [...rhythms] : RHYTHM_MENU;
  for (const k of [...menu, ...(start ? [start] : [])]) if (!RHYTHMS[k]) throw new Error(`rhythmIsland: unknown rhythm ${k}`);
  if (!menu.length) throw new Error('rhythmIsland: no rhythms');

  const controls = h('div', { className: 'ecg-controls' }, root);
  let sel = null;
  let title = null;
  if (menu.length > 1) {
    const pick = h('label', { className: 'ch4-picker' }, controls);
    h('span', { textContent: 'Rhythm' }, pick);
    sel = h('select', { className: 'form-select form-select-sm' }, pick);
    for (const key of menu) h('option', { value: key, textContent: RHYTHMS[key].label }, sel);
  } else {
    title = h('p', { className: 'ecg-island-title', textContent: RHYTHMS[menu[0]].label }, controls);
    title.setAttribute('role', 'heading');
    title.setAttribute('aria-level', '3');
  }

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

  let key = start || menu[0];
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
    const { events, fwaves, organised, samples } = rhythmData(k);
    if (sel) sel.value = k;
    if (title) title.textContent = R.label;
    heart.set({ site: R.site });
    siteNote.textContent = SITE_NOTE[k] || '';
    lad.set(events, { fwaves, organised });
    lad.svg.setAttribute('aria-label', `Ladder diagram for ${R.label}: atria, AV junction and ventricles`);
    setStrip(tII, samples, 'II', R.label);
    setStrip(tV1, samples, 'V1', R.label);
    rate.innerHTML = rateText(events);
    showAnswers(false);
  }

  if (sel) sel.addEventListener('change', () => setRhythm(sel.value));
  setRhythm(key);
  return { setRhythm, menu: [...menu], current: () => key };
}

// ---------------------------------------------------------------------------
// Island 2: practice. A random strip and one question about it, with two
// questions from earlier chapters mixed into each pass through the set.
// Every number quoted in an explanation is measured from the strip's events
// (QRS onset = tV, P onset = tA), so the text cannot drift from the trace.
// ---------------------------------------------------------------------------
const ms = (s) => Math.round(s * 1000);
const r10 = (x) => Math.round(x / 10) * 10;
// Large squares (0.2 s each), to two decimal places at most: 4.3, 5.75.
const squares = (s) => String(Math.round((s / 0.2) * 100) / 100);
const lower = (s) => s[0].toLowerCase() + s.slice(1);
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const words = (n) => WORDS[n] ?? String(n);

// QRS onsets with the whole complex on the strip, in time order.
function qrsTimes(events) {
  return events
    .filter((e) => e.tV != null && e.tV + 0.12 <= DUR)
    .map((e) => e.tV)
    .sort((a, b) => a - b);
}
const gapsOf = (ts) => ts.slice(1).map((t, i) => +(t - ts[i]).toFixed(3));
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

// 'regular', 'occasional' (regular apart from one or two gaps around a beat
// out of place) or 'irregular', from the gaps between QRS complexes.
export function regularity(gaps) {
  const m = median(gaps);
  const odd = gaps.filter((g) => Math.abs(g - m) / m > 0.08).length;
  if (odd === 0) return 'regular';
  if (odd <= 2 && gaps.length - odd >= 3) return 'occasional';
  return 'irregular';
}

// Atrial rate per minute from regularly spaced P waves (null if none).
function atrialRate(events) {
  const tA = events
    .filter((e) => e.tA != null && e.p === 'sinus')
    .map((e) => e.tA)
    .sort((a, b) => a - b);
  if (tA.length < 3) return null;
  return 60 / median(gapsOf(tA));
}

const RATE_OPTIONS_N = 4;
function rateQuestion(key, events) {
  const tv = qrsTimes(events);
  const gaps = gapsOf(tv);
  const regular = regularity(gaps) === 'regular';
  let rate;
  let how;
  if (regular) {
    const gap = (tv[tv.length - 1] - tv[0]) / (tv.length - 1);
    rate = 60 / gap;
    how =
      `The R waves are ${squares(gap)} large squares apart (${gap.toFixed(2)} s). ` +
      `300 ÷ ${squares(gap)} is about ${Math.round(rate)} a minute.`;
  } else {
    const count = events.filter((e) => e.tV != null && e.tV < DUR).length;
    rate = count * 10;
    how =
      'The gaps between the R waves vary, so the 300 rule does not work. ' +
      `Count the QRS complexes on the 6-second strip: ${count}. Times ten is about ${rate} a minute.`;
  }
  const answer = r10(rate);
  const verdict = rate < 60 ? 'Under 60 is a bradycardia.' : rate > 100 ? 'Over 100 is a tachycardia.' : 'Between 60 and 100 is normal.';
  const atria = atrialRate(events);
  const extra =
    atria && atria > rate + 10
      ? ` Count the QRS complexes, not the P waves: the P waves come faster, at about ${Math.round(atria)} a minute, but they are not conducted.`
      : key === 'flutter'
        ? ' Count the QRS complexes, not the flutter waves: those run at about 300 a minute, but only every second one is conducted.'
        : '';
  // Distractors: the P-wave rate (the commonest slip), then double, half and
  // other multiples, all at least 20 a minute from the answer and each other.
  const opts = [answer];
  for (const c of [atria, rate * 2, rate / 2, rate * 1.5, rate * 0.75, rate + 30, rate - 30, rate + 60]) {
    if (opts.length >= RATE_OPTIONS_N || c == null) continue;
    const x = r10(c);
    if (x >= 20 && x <= 300 && opts.every((o) => Math.abs(o - x) >= 20)) opts.push(x);
  }
  opts.sort((a, b) => a - b);
  return {
    question: 'What is the ventricular rate?',
    options: opts.map((x) => [String(x), `About ${x} a minute`]),
    answer: String(answer),
    explain: `${how} ${verdict}${extra} This strip is ${lower(RHYTHMS[key].label)}.`,
  };
}

const REGULARITY_OPTIONS = [
  ['regular', 'Regular'],
  ['occasional', 'Regular, with an occasional beat out of place'],
  ['irregular', 'Irregular throughout'],
];
function regularQuestion(key, events) {
  const tv = qrsTimes(events);
  const gaps = gapsOf(tv);
  const kind = regularity(gaps);
  const m = median(gaps);
  let why;
  if (kind === 'regular') {
    why = `The QRS complexes are evenly spaced, every ${m.toFixed(2)} s (${squares(m)} large squares).`;
    if (key === 'chb') why += ' The P waves are regular too, but at their own faster rate.';
  } else if (kind === 'occasional') {
    const i = gaps.findIndex((g) => Math.abs(g - m) / m > 0.08);
    const after = gaps[i + 1];
    why =
      `Most QRS complexes are ${m.toFixed(2)} s apart, but beat ${i + 2} comes early, only ${gaps[i].toFixed(2)} s after the one before` +
      (after != null && Math.abs(after - m) / m > 0.08 ? `, and the gap after it is longer (${after.toFixed(2)} s).` : '.') +
      ' Apart from that one beat the rhythm is regular.';
  } else {
    why =
      `The gaps between QRS complexes range from ${Math.min(...gaps).toFixed(2)} to ${Math.max(...gaps).toFixed(2)} s with no pattern: ` +
      'irregular throughout. An irregular rhythm with no P waves is atrial fibrillation until shown otherwise.';
  }
  return {
    question: 'Is the rhythm regular?',
    options: REGULARITY_OPTIONS,
    answer: kind,
    explain: `${why} This strip is ${lower(RHYTHMS[key].label)}.`,
  };
}

const RELATION_OPTIONS = [
  ['constant', 'A P wave before every QRS complex, PR interval constant and normal'],
  ['long', 'A P wave before every QRS complex, PR interval constant but long'],
  ['wenckebach', 'PR interval lengthens until a P wave is not followed by a QRS complex'],
  ['mobitz2', 'PR interval constant, but now and then a P wave is not followed by a QRS complex'],
  ['none', 'No relation: the P waves and QRS complexes keep separate time'],
];
const RELATION_ANSWER = { sinus: 'constant', firstDegree: 'long', mobitz1: 'wenckebach', mobitz2: 'mobitz2', chb: 'none' };

// PR intervals (ms) of the conducted beats, in time order.
const prList = (events) =>
  events
    .filter((e) => e.link === 'av' && e.tA != null && e.tV != null)
    .sort((a, b) => a.tA - b.tA)
    .map((e) => ms(e.tV - e.tA));

function relationQuestion(key, events) {
  const prs = prList(events);
  const dropped = events.filter((e) => e.link === 'blocked').length;
  const pr = prs[0];
  let why;
  if (key === 'sinus') {
    why =
      `Every P wave is followed by a QRS complex after the same PR interval, ${pr} ms (${words(pr / 40)} small squares). ` +
      'Every impulse is conducted from the atria to the ventricles, at the normal speed.';
  } else if (key === 'firstDegree') {
    why =
      `Every P wave is followed by a QRS complex, so no impulse is blocked. But the PR interval is ${pr} ms ` +
      `(${words(pr / 40)} small squares), longer than 200 ms, and the same every beat: every impulse is conducted, slowly. ` +
      'This is first-degree AV block.';
  } else if (key === 'mobitz1') {
    const run = prs.slice(0, prs.indexOf(prs[0], 1) > 0 ? prs.indexOf(prs[0], 1) : prs.length);
    why =
      `The PR interval grows from ${run.join(' to ')} ms, then a P wave has no QRS complex after it, and the next PR is short again. ` +
      'A PR that lengthens before a dropped beat is second-degree AV block, Mobitz type I (Wenckebach). The block is in the AV node.';
  } else if (key === 'mobitz2') {
    why =
      `The PR interval is ${pr} ms every time, yet ${words(dropped)} P waves have no QRS complex after them. ` +
      'A constant PR with sudden dropped beats is second-degree AV block, Mobitz type II. The block is usually below the AV node, and it is more likely to progress to complete block. In practice Mobitz type II often comes with a wide QRS complex from bundle branch block, because the block is below the AV node.';
  } else {
    const atria = atrialRate(events);
    const tv = qrsTimes(events);
    const vent = 60 / ((tv[tv.length - 1] - tv[0]) / (tv.length - 1));
    why =
      `The P waves keep regular time at about ${Math.round(atria)} a minute and the wide QRS complexes keep their own, ` +
      `slower time at about ${Math.round(vent)} a minute, so the distance from P to QRS is different every beat. ` +
      'No impulse gets through: third-degree (complete) heart block, with a ventricular escape rhythm.';
  }
  return {
    question: 'How are the P waves related to the QRS complexes?',
    options: RELATION_OPTIONS,
    answer: RELATION_ANSWER[key],
    explain: why,
  };
}

const ECTOPIC_OPTIONS = [
  ['pac', 'A premature atrial beat'],
  ['pvc', 'A premature ventricular beat'],
  ['escape', 'A junctional escape beat'],
  ['dropped', 'A P wave that was not conducted'],
];
function ectopicQuestion(key, events) {
  const tv = qrsTimes(events);
  const gaps = gapsOf(tv);
  const m = median(gaps);
  const i = gaps.findIndex((g) => Math.abs(g - m) / m > 0.08);
  const early = ms(m - gaps[i]);
  const why =
    key === 'pac'
      ? `Beat ${i + 2} comes ${early} ms early. It has a P wave in front of it, but of a different shape from the sinus P waves, ` +
        'and its QRS complex is narrow: it started elsewhere in the atria and came down the normal conduction system. That is a premature atrial beat.'
      : `Beat ${i + 2} comes ${early} ms early, is wide and has no P wave in front of it, so it did not come from above. ` +
        'The sinus P wave just after it finds the ventricles still recovering and is not conducted, which leaves a long pause. That is a premature ventricular beat.';
  return { question: 'What is the out-of-place beat?', options: ECTOPIC_OPTIONS, answer: key, explain: why };
}

const ESCAPE_OPTIONS = [
  ['sinusBrady', 'Sinus bradycardia'],
  ['junctional', 'Junctional escape rhythm'],
  ['ventricular', 'Ventricular escape rhythm'],
  ['chb', 'Complete heart block'],
];
function escapeQuestion(key, events) {
  const tv = qrsTimes(events);
  const rate = Math.round(60 / ((tv[tv.length - 1] - tv[0]) / (tv.length - 1)));
  return {
    question: 'A slow, regular rhythm. What is it?',
    options: ESCAPE_OPTIONS,
    answer: 'junctional',
    explain:
      `The rate is about ${rate} a minute and regular, with no P wave in front of any QRS complex, so it is not sinus. ` +
      'The QRS is narrow, so the beats came down the conduction system from the AV junction, which takes over at 40 to 60 a minute when the sinus node fails. ' +
      'A ventricular escape rhythm would be slower and wide.',
  };
}

function originQuestion(key) {
  const R = RHYTHMS[key];
  return {
    question: 'Where does this rhythm start?',
    options: ORIGIN_OPTIONS,
    answer: ORIGIN_ANSWER[R.origin],
    explain:
      `This is <strong>${esc(lower(R.label))}</strong>.<br>` +
      QUESTIONS.map((q, i) => `<strong>${i + 1}. ${esc(q)}</strong> ${esc(R.read[i])}`).join('<br>') +
      `<br>${esc(CONCLUDE[key] || '')}`,
  };
}

// Name the rhythm: fast, regular, narrow rhythms and the arrest rhythms, each
// with the rhythms it is most often mistaken for.
const IDENTIFY_OPTIONS = {
  flutter: [
    ['sinusTachy', 'Sinus tachycardia'],
    ['flutter', 'Atrial flutter with 2:1 conduction'],
    ['svt', 'Supraventricular tachycardia (SVT)'],
    ['af', 'Atrial fibrillation'],
  ],
  flutter4: [
    ['sinus', 'Sinus rhythm'],
    ['flutter4', 'Atrial flutter with 4:1 conduction'],
    ['af', 'Atrial fibrillation'],
    ['chb', 'Complete heart block'],
  ],
  svt: [
    ['sinusTachy', 'Sinus tachycardia'],
    ['flutter', 'Atrial flutter with 2:1 conduction'],
    ['svt', 'Supraventricular tachycardia (SVT)'],
    ['vt', 'Ventricular tachycardia'],
  ],
  vf: [
    ['vf', 'Ventricular fibrillation'],
    ['vt', 'Ventricular tachycardia'],
    ['af', 'Atrial fibrillation'],
    ['torsades', 'Torsades de pointes'],
  ],
  torsades: [
    ['vt', 'Ventricular tachycardia with QRS complexes all the same shape'],
    ['torsades', 'Torsades de pointes'],
    ['vf', 'Ventricular fibrillation'],
    ['af', 'Atrial fibrillation'],
  ],
};
const perMin = (gap) => Math.round(60 / gap);
function identifyQuestion(key, events) {
  const tv = qrsTimes(events);
  const gap = tv.length > 1 ? median(gapsOf(tv)) : null;
  let why;
  if (key === 'flutter' || key === 'flutter4') {
    const fl = events.filter((e) => e.tA != null).map((e) => e.tA).sort((a, b) => a - b);
    const cycle = median(gapsOf(fl));
    const n = Math.round(gap / cycle);
    why =
      `The QRS complexes are narrow and regular at about ${perMin(gap)} a minute. Between them the baseline is never flat: ` +
      `it is a saw-tooth of flutter waves at about ${perMin(cycle)} a minute, ${words(n)} for each QRS complex` +
      (n === 2
        ? ', one between the QRS complexes and the other hidden in the QRS complex and T wave. A regular narrow rhythm at about 150 a minute is atrial flutter until shown to be something else. '
        : '. ') +
      (key === 'flutter'
        ? 'Sinus tachycardia has an upright P wave before every QRS complex and a flat line between; SVT has no P wave in front of the QRS complex; atrial fibrillation is irregular.'
        : 'Atrial fibrillation is irregular, and in complete heart block the P waves are separate, rounded and upright, with a flat line between them.');
  } else if (key === 'svt') {
    // The tip of the retrograde P wave, from the start of the QRS complex.
    const tip = ms(median(events.filter((e) => e.tA != null && e.tV != null).map((e) => e.tA - e.tV)) + P_WAVES.retro[0].t);
    why =
      `The QRS complexes are narrow and regular at about ${perMin(gap)} a minute. There is no P wave in front of them. A small inverted P wave sits at the very end of each one, its tip about ${tip} ms after the QRS complex starts: ` +
      'in II, III and aVF it looks like a small S wave, and in V1 like a small extra r wave. ' +
      'The impulse is circling through the AV node, reaching the ventricles and the atria at nearly the same time: supraventricular tachycardia. ' +
      'Sinus tachycardia has an upright P wave in front, flutter has a saw-tooth baseline, and ventricular tachycardia is wide.';
  } else if (key === 'vf') {
    why =
      'There are no QRS complexes and no P waves, only an irregular wavering line that changes in height and speed: ventricular fibrillation. ' +
      'There is no ventricular rate and no pulse. Check the patient before the trace: a loose electrode or a shivering patient can produce a similar line in someone who is awake and talking. ' +
      'If the patient is unresponsive with no pulse, this is cardiac arrest: start chest compressions and defibrillate.';
  } else {
    const sinus = events.filter((e) => e.vopts && e.vopts.qt != null);
    const qt = ms(buildBeat(sinus[0].vopts).marks.tOff - buildBeat(sinus[0].vopts).marks.qOn);
    const sGap = sinus[1].tV - sinus[0].tV;
    const fast = events.filter((e) => e.comps).map((e) => e.tV);
    const fGap = median(gapsOf(fast));
    why =
      `The first beats are sinus beats at about ${perMin(sGap)} a minute with a long QT interval, about ${qt} ms. ` +
      `A premature ventricular beat falls on the T wave and starts a fast, wide rhythm at about ${perMin(fGap)} a minute whose QRS complexes grow, shrink and reverse direction over several beats: ` +
      'torsades de pointes. In ordinary ventricular tachycardia the QRS complexes all look the same; in ventricular fibrillation there are no QRS complexes at all.';
  }
  return { question: 'What is this rhythm?', options: IDENTIFY_OPTIONS[key], answer: key, explain: why };
}

const ASK = {
  identify: identifyQuestion,
  origin: (key) => originQuestion(key),
  ectopic: ectopicQuestion,
  relation: relationQuestion,
  escape: escapeQuestion,
  rate: rateQuestion,
  regular: regularQuestion,
};

// The chapter's own items: [kind, rhythm keys].
const ITEMS = [
  ['origin', ORIGIN_POOL],
  ['ectopic', ['pac', 'pvc']],
  ['relation', ['sinus', 'firstDegree', 'mobitz1', 'mobitz2', 'chb']],
  ['escape', ['juncHidden']],
  ['rate', ['sinus', 'juncAfter', 'af', 'chb', 'vt', 'flutter', 'svt']],
  ['identify', ['flutter', 'flutter4', 'svt', 'vf', 'torsades']],
  ['regular', ['sinus', 'pac', 'pvc', 'af', 'chb']],
].flatMap(([kind, keys]) => keys.map((key) => ({ id: `${kind}:${key}`, kind, key })));

// The question for one item, measured from its strip (exported for tests).
export function rhythmQuestion(item) {
  const { events } = RHYTHMS[item.key].make(DUR);
  return ASK[item.kind](item.key, events);
}
export const RHYTHM_QUIZ_ITEMS = ITEMS;

export function rhythmQuizIsland(root, { random = Math.random } = {}) {
  root.classList.add('ecg-island', 'ch4-quiz');

  const bar = h('div', { className: 'ch4-quiz-bar' }, root);
  const next = h('button', { type: 'button', className: 'btn btn-sm btn-primary', textContent: 'Next question' }, bar);
  const score = h('span', { className: 'ch4-score' }, bar);
  score.setAttribute('aria-live', 'polite');

  const figure = h('div', { className: 'ch4-quiz-figure' }, root);
  const stack = stripStack(figure);
  const tII = strip(stack, 'II');
  const ladWrap = h('div', { className: 'ch4-ladder-wrap' }, stack);
  const lad = ladder(ladWrap, { w: W, duration: DUR });
  const host = h('div', { className: 'ch4-quiz-host' }, root);

  const set = practiceSet({
    items: ITEMS,
    chapter: 4,
    random,
    next,
    score,
    host,
    scoreText: (right, total) => (total ? `${right} of ${total} correct` : 'No questions answered yet'),
    draw(item) {
      const R = RHYTHMS[item.key];
      const { events, fwaves, organised, samples } = rhythmData(item.key);
      figure.hidden = false;
      setStrip(tII, samples, 'II', 'unknown rhythm');
      lad.set(events, { fwaves, organised });
      lad.svg.setAttribute('aria-label', `Ladder diagram for ${R.label}: atria, AV junction and ventricles`);
      ladWrap.hidden = true;
      const q = ASK[item.kind](item.key, events);
      return { ...q, explain: `${q.explain} The ladder diagram is now shown under the strip.` };
    },
    earlier() {
      figure.hidden = true;
    },
    reveal() {
      ladWrap.hidden = false;
    },
  });

  const newStrip = () => set.show().item;
  newStrip();
  return { newStrip, current: set.current };
}
