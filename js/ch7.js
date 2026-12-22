// Chapter 8 island (the file keeps its old name): practice cases for the
// seven-step systematic read.
//
// Every number quoted in the explanations below was measured from the
// simulator (rate from the mean R-R interval, axis from frontalAxis, PR and
// QRS from the beat marks, ST levels and Q waves from the lead traces), not
// assumed. If the engine's waveforms change, re-measure before editing text.

import { RHYTHMS, buildStrip, leadDir, traceFor } from './engine.js';
import { h, leadGrid, makeTrace } from './widgets.js';
import { INJURY_PRESETS, injuryVector } from './ch6.js';

const DURATION = 6; // rhythm strip, seconds
const WINDOW = 3; // twelve-lead, seconds

// ---------------------------------------------------------------------------
// The seven steps. Options are [value, button label, short label for the log].
// ---------------------------------------------------------------------------
export const STEPS = [
  {
    name: 'Rate',
    short: 'Rate',
    look:
      'Count the large squares between two neighbouring R waves and divide 300 by that number. ' +
      'Check whether the R waves are evenly spaced. If the rhythm is irregular, count the QRS complexes on the ' +
      '6-second strip and multiply by ten.',
    question: 'What is the ventricular rate?',
    options: [
      ['slow', 'Slow (under 60)', 'Slow'],
      ['normal', 'Normal (60 to 100)', 'Normal'],
      ['fast', 'Fast (over 100)', 'Fast'],
    ],
  },
  {
    name: 'Rhythm',
    short: 'Rhythm',
    look:
      'If the rhythm is fast, regular and narrow at about 150 a minute, look for the saw-tooth of atrial flutter. ' +
      'Are there P waves, upright in II? Is there one P before every QRS, with a constant PR interval? ' +
      'Is the QRS narrow or wide? Is there a QRS complex after every P wave? Is there a pacing spike before each beat?',
    question: 'Where do the beats start?',
    options: [
      ['sinus', 'Sinus node', 'Sinus node'],
      ['af', 'Atria, fibrillating', 'Atria, fibrillating'],
      ['flutter', 'Atria, flutter waves', 'Atria, flutter waves'],
      ['junction', 'AV junction', 'AV junction'],
      ['ventricle', 'Ventricles', 'Ventricles'],
      ['chb', 'Atria and ventricles independently: complete (third-degree) heart block', 'Atria and ventricles independently'],
      ['paced', 'A pacemaker', 'A pacemaker'],
    ],
  },
  {
    name: 'Axis',
    short: 'Axis',
    look: 'Look at leads I and aVF. If lead I is positive and aVF is negative, look at lead II.',
    question: 'Which zone is the QRS axis in?',
    options: [
      ['normal', 'Normal', 'Normal'],
      ['left', 'Left', 'Left axis deviation'],
      ['right', 'Right', 'Right axis deviation'],
      ['extreme', 'Extreme', 'Extreme axis deviation'],
    ],
  },
  {
    name: 'PR interval',
    short: 'PR',
    look:
      'Measure from the start of the P wave to the start of the QRS. Normal is 120 to 200 ms: ' +
      'three to five small squares, or from just over half a large square to one large square.',
    question: 'How long is the PR interval?',
    options: [
      ['short', 'Short (under 120 ms)', 'Short'],
      ['normal', 'Normal (120 to 200 ms)', 'Normal'],
      ['long', 'Long (over 200 ms)', 'Long'],
      ['none', 'Varying or absent', 'Varying or absent'],
    ],
  },
  {
    name: 'QRS width and shape',
    short: 'QRS',
    look:
      'Under 120 ms (three small squares) is narrow. If it is wide, ask which part is abnormal: ' +
      'the start, the end, or all of it, and look for a pacing spike in front and for tall, pointed T waves. ' +
      'If it is narrow, look at its height: very tall R waves in V5 and V6 with deep S waves in V1 and V2? ' +
      'Then look for pathological Q waves.',
    question: 'Width and shape?',
    options: [
      ['normal', 'Narrow and normal', 'Narrow and normal'],
      ['q', 'Narrow with pathological Q waves', 'Narrow with pathological Q waves'],
      ['rbbb', 'Wide: right bundle branch block', 'Right bundle branch block'],
      ['lbbb', 'Wide: left bundle branch block', 'Left bundle branch block'],
      ['delta', 'Wide with delta wave', 'Wide with delta wave'],
      ['vent', 'Wide: ventricular origin', 'Wide, ventricular origin'],
      ['paced', 'Wide after a pacing spike', 'Wide after a pacing spike'],
      ['potassium', 'Wide, with tall pointed T waves', 'Wide, with tall pointed T waves'],
      ['tall', 'Narrow but very tall', 'Narrow but very tall'],
    ],
  },
  {
    name: 'ST segment and T wave',
    short: 'ST and T',
    look:
      'Compare the ST segment with the baseline in every lead. List the leads with elevation and the ' +
      'leads with depression. In left bundle branch block, paced and ventricular rhythms the ST segment and T wave normally ' +
      'point opposite to the main QRS. Right bundle branch block does not move the ST segment. Then check the T waves: ' +
      'normally upright in I, II and V3 to V6. Last, check that each T wave ends before the halfway point between two R waves.',
    question: 'What do the ST segment and T wave show?',
    options: [
      ['level', 'Level', 'Level'],
      ['inferior', 'Elevation inferior (II, III, aVF)', 'Inferior elevation'],
      ['anterior', 'Elevation anterior (V1 to V4)', 'Anterior elevation'],
      ['lateral', 'Elevation lateral (I, aVL, V5, V6)', 'Lateral elevation'],
      ['inner', 'Widespread depression, elevation in aVR', 'Widespread depression, aVR elevated'],
      ['posterior', 'Depression in V1 to V3 only (posterior)', 'Depression in V1 to V3'],
      ['secondary', 'Changes secondary to the wide QRS', 'Secondary to the wide QRS'],
      ['strain', 'ST and T opposite to a tall QRS', 'ST and T opposite to a tall QRS'],
      ['peaked', 'Tall pointed T waves', 'Tall pointed T waves'],
      ['longqt', 'Long QT interval', 'Long QT interval'],
    ],
  },
  {
    name: 'Synthesis',
    short: 'Synthesis',
    look:
      'State the findings in one or two sentences, in the order you found them. ' +
      'Then look for the one explanation that accounts for all of them.',
  },
];
const QUESTIONS = STEPS.length - 1;

// ---------------------------------------------------------------------------
// Explanations shared by several cases.
// ---------------------------------------------------------------------------
// The same ST vectors as the chapter 6 figures, so the book is consistent.
const injury = (key, stage = 'acute') => {
  const p = INJURY_PRESETS[key];
  return { v: injuryVector(p.frontal, p.tilt, p.mag), stage };
};

const RATE_70 =
  'The R waves are a little over four large squares apart (0.86 s). 300 ÷ 4.3 is about 70 a minute: normal.';
const SINUS =
  'Every QRS has an upright P wave in II in front of it, the same distance away each time, and every P wave is ' +
  'followed by a QRS. The QRS is narrow. The beats start in the sinus node.';
const SINUS_WIDE =
  'Every QRS has an upright P wave in II in front of it, the same distance away each time, and every P wave is ' +
  'followed by a QRS. The QRS is wide, but a P before every one shows the impulse came from above: this is still sinus rhythm.';
const AXIS_50 =
  'The QRS is mainly upright in both lead I and aVF, so the vector points into the lower left quadrant. ' +
  'Normal axis, about +50°.';
const PR_160 =
  'From the start of the P wave to the start of the QRS is 160 ms: four small squares, a little under one large square. Normal.';
const QRS_NORMAL =
  'The QRS lasts about 90 ms, under half a large square: narrow. The small q waves in I, aVL, V5 and V6 are normal ' +
  'septal q waves, less than a small square wide and less than 0.1 mV deep.';
const QRS_ACUTE =
  'The QRS lasts about 90 ms, under half a large square: narrow, with no pathological Q waves. ' +
  'Q waves have not formed yet; they can appear within an hour or two of the start of an infarct.';
const VENT = {
  axis:
    'Lead I is upright and aVF is downward, so look at lead II: it is downward too, a deep QS. The vector points up ' +
    'and to the left, beyond −30°. Left axis deviation, about −74°.',
  qrs:
    'The QRS lasts about 160 ms, nearly a large square: wide. It is abnormal from start to finish and there is no ' +
    'P wave in front of it that could have conducted it. That fits a beat that started in the ventricles.',
};

// ---------------------------------------------------------------------------
// The cases. answers: [rate, rhythm, axis, pr, qrs, st]. brief: a few words
// for the running list. also: extra answers accepted for a borderline step.
// ---------------------------------------------------------------------------
export const CASES = [
  {
    rhythm: 'sinus',
    vopts: {},
    answers: ['normal', 'sinus', 'normal', 'normal', 'normal', 'level'],
    brief: ['about 70 a minute', '', 'about +50°', '160 ms', '90 ms', ''],
    notes: [
      RATE_70,
      SINUS,
      AXIS_50,
      PR_160,
      QRS_NORMAL,
      'The ST segment sits on the baseline in all twelve leads. The T waves are upright in I, II and V3 to V6, and ' +
        'inverted in aVR, as they should be.',
    ],
    report: 'Sinus rhythm at 70 a minute, normal axis, normal PR and QRS. No ST segment or T wave changes. This is a normal ECG.',
    diagnosis: 'Normal ECG',
  },
  {
    rhythm: 'sinus',
    vopts: { injury: injury('inferior') },
    answers: ['normal', 'sinus', 'normal', 'normal', 'normal', 'inferior'],
    brief: ['about 70 a minute', '', 'about +50°', '160 ms', '90 ms', 'up in II, III, aVF; down in aVL, aVR'],
    notes: [
      RATE_70,
      SINUS,
      AXIS_50,
      PR_160,
      QRS_ACUTE,
      'ST elevation in II (0.22 mV), III (0.27) and aVF (0.29), the three leads looking up from the feet. ST ' +
        'depression in aVL (0.19) and aVR (0.10) is the reciprocal view. One ST vector pointing toward the feet ' +
        'explains both lists.',
    ],
    report:
      'Sinus rhythm at 70 a minute, normal axis, normal PR and QRS. ST elevation in II, III and aVF with ST ' +
      'depression in aVL and aVR. This is an acute inferior infarct.',
    diagnosis: 'Acute inferior infarct',
  },
  {
    rhythm: 'sinus',
    vopts: { injury: injury('anterior') },
    answers: ['normal', 'sinus', 'normal', 'normal', 'normal', 'anterior'],
    brief: ['about 70 a minute', '', 'about +50°', '160 ms', '90 ms', 'up in V1 to V4; slightly down in II, III, aVF'],
    notes: [
      RATE_70,
      SINUS,
      AXIS_50,
      PR_160,
      QRS_ACUTE,
      'ST elevation in V1 (0.25 mV), V2 (0.27), V3 (0.23) and V4 (0.20); V5 only just reaches 0.1. II, III and aVF ' +
        'show slight reciprocal depression (about 0.08 mV). I and V6 are level. The ST vector points forward: ' +
        'anterior.',
    ],
    report:
      'Sinus rhythm at 70 a minute, normal axis, normal PR and QRS. ST elevation in V1 to V4 with slight ST ' +
      'depression in II, III and aVF. This is an acute anterior infarct.',
    diagnosis: 'Acute anterior infarct',
  },
  {
    rhythm: 'sinus',
    vopts: { injury: injury('lateral') },
    answers: ['normal', 'sinus', 'normal', 'normal', 'normal', 'lateral'],
    brief: ['about 70 a minute', '', 'about +50°', '160 ms', '90 ms', 'up in I, aVL, V5, V6; down in III, aVF, aVR, V1, V2'],
    notes: [
      RATE_70,
      SINUS,
      AXIS_50,
      PR_160,
      QRS_ACUTE,
      'ST elevation in I (0.22 mV), aVL (0.25), V5 (0.15) and V6 (0.22); V3 and V4 are level. ST depression in III ' +
        '(0.22), aVF (0.12) and aVR (0.13) is the reciprocal view. V1 (0.22) and V2 (0.16) are depressed too, ' +
        "because the vector also tilts toward the back. The ST vector points to the patient's left: lateral.",
    ],
    report:
      'Sinus rhythm at 70 a minute, normal axis, normal PR and QRS. ST elevation in I, aVL, V5 and V6 with ST ' +
      'depression in III, aVF, aVR, V1 and V2. This is an acute lateral infarct.',
    diagnosis: 'Acute lateral infarct',
  },
  {
    rhythm: 'sinus',
    vopts: { qrs: 'lbbb' },
    answers: ['normal', 'sinus', 'normal', 'normal', 'lbbb', 'secondary'],
    brief: ['about 70 a minute', '', 'about +30°', '160 ms', '150 ms', 'ST up in V1, V2; ST and T opposite to the QRS'],
    notes: [
      RATE_70,
      SINUS_WIDE,
      'The QRS is upright in lead I and in aVF, so the axis is normal, about +30°. A bundle branch block does not ' +
        'have to move the axis.',
      PR_160,
      'The QRS lasts about 150 ms, three-quarters of a large square: wide. A P comes before each one, so look at V1: ' +
        'the QRS is a deep, wide S with almost no r in front of it. I and V6 show a broad R with no septal q. Left bundle ' +
        'branch block.',
      'The QRS is wide, so read this step differently. The ST segment and T wave point opposite to the QRS. In V1 ' +
        'and V2, where the QRS is deep, the ST is raised (about 0.1 mV) and the T is upright. In I and V6, where the ' +
        'QRS is tall, the ST dips slightly (about 0.06 mV), and the T is inverted in I, aVL, V5 and V6. These are ' +
        'the expected secondary changes of left bundle branch block. ST change in the same direction as the QRS ' +
        'would not be expected and would suggest infarction.',
    ],
    report:
      'Sinus rhythm at 70 a minute, normal axis, normal PR. Wide QRS (150 ms) with a deep S in V1 and a broad R ' +
      'without a q in I and V6. ST segments and T waves opposite to the QRS, with ST elevation in V1 and V2. ' +
      'This is left bundle branch block.',
    diagnosis: 'Left bundle branch block',
  },
  {
    rhythm: 'sinus',
    vopts: { qrs: 'rbbb' },
    answers: ['normal', 'sinus', 'normal', 'normal', 'rbbb', 'secondary'],
    brief: ['about 70 a minute', '', 'about +70°', '160 ms', '140 ms', 'T inverted in V1, V2'],
    notes: [
      RATE_70,
      SINUS_WIDE,
      'Lead I is upright overall in spite of its wide S wave, and aVF is upright. Normal axis, about +70°.',
      PR_160,
      'The QRS lasts about 140 ms: wide. A P comes before each one and the start of the QRS is normal, so look at ' +
        'V1: it ends upright, rSR′. I and V6 end in a wide, slurred S wave. Right bundle branch block.',
      'The QRS is wide, so read this step differently. The T waves in V1 and V2 are inverted, opposite to the late ' +
        'upright R′. These are secondary changes. The ST segment itself is level: right bundle branch block does not ' +
        'move the ST segment, so ST elevation here would be read in the usual way.',
    ],
    report:
      'Sinus rhythm at 70 a minute, normal axis, normal PR. Wide QRS (140 ms) with rSR′ in V1 and a wide S in I and ' +
      'V6, and inverted T waves in V1 and V2. This is right bundle branch block.',
    diagnosis: 'Right bundle branch block',
  },
  {
    rhythm: 'sinus',
    vopts: { wpw: { degree: 0.9, side: 'left' } },
    answers: ['normal', 'sinus', 'right', 'short', 'delta', 'level'],
    // The axis is about +105°, but lead I looks upright by height: accept normal too.
    // Step 6: the ST is level, but the QRS is wide, so "secondary" is a fair answer too.
    also: { 2: ['normal'], 5: ['secondary'] },
    brief: ['about 70 a minute', '', 'about +105°', 'about 100 ms', 'about 150 ms', 'ST level; T inverted in V1'],
    notes: [
      RATE_70,
      'Every QRS has an upright P wave in II in front of it, the same distance away each time. The beats start in ' +
        'the sinus node. The P is unusually close to the QRS, but that is a question for step 4.',
      'aVF is clearly upright. Lead I is the hard one: its R wave is taller than its downward delta wave is deep, but ' +
        'the delta wave lasts much longer, so overall lead I is slightly negative. The vector points down and a little ' +
        'to the right: about +105°, right axis deviation. Judged by height alone lead I looks upright, so "Normal" is ' +
        'accepted too.',
      'From the start of the P wave to the start of the QRS is only about 100 ms, half a large square: short. The ' +
        'ventricles start early, through a pathway with no delay.',
      'The QRS lasts about 150 ms: wide. The abnormal part is the start, a slow, slurred upstroke: the delta wave. ' +
        'It is upright in V1 and downward in I and aVL, where it looks like a Q wave. With a short PR, this is ' +
        'pre-excitation.',
      'Both answers are accepted here. The ST segment sits on the baseline in every lead (within 0.05 mV), so ' +
        '"Level" is a fair reading. But the QRS is wide, so step 6 expects secondary changes, and the T wave in V1 is ' +
        'turned over (−0.19 mV) as one. Either way, nothing here points to ischaemia, and the downward delta wave in ' +
        'aVL is not a Q wave: the short PR gives it away.',
    ],
    report:
      'Sinus rhythm at 70 a minute, axis about +105°, short PR (about 100 ms). Wide QRS (about 150 ms) with a ' +
      'slurred start, upright in V1 and downward in I and aVL. ST segments level. This is pre-excitation through a ' +
      'left-sided accessory pathway.',
    diagnosis: 'Wolff-Parkinson-White pattern: pre-excitation through a left-sided pathway',
  },
  {
    rhythm: 'af',
    vopts: {},
    answers: ['fast', 'af', 'normal', 'none', 'normal', 'level'],
    brief: ['about 110 a minute, irregular', '', 'about +50°', 'no P waves', '90 ms', ''],
    notes: [
      'The gaps between R waves vary from two to three and a half large squares, so the 300 rule will not work. ' +
        'Count the QRS complexes on the 6-second strip: 11. Times ten is about 110 a minute: fast.',
      'There are no P waves. The baseline wobbles finely instead, best seen in II, aVF and V1, and the QRS complexes ' +
        'come at completely irregular intervals. The atria are fibrillating.',
      AXIS_50,
      'There are no P waves, so there is no PR interval to measure.',
      'The QRS lasts about 90 ms, under half a large square: narrow and normal. The beats came down through the AV ' +
        'node and the bundle branches.',
      'The ST segment is level in every lead. The fine wobble of the fibrillating atria runs through it, under ' +
        '0.1 mV either way (about 0.06 mV in II), but it stays centred on the baseline.',
    ],
    report:
      'Atrial fibrillation with an irregular ventricular rate of about 110 a minute, normal axis, narrow QRS. ' +
      'No ST segment changes. This is atrial fibrillation with a fast ventricular rate.',
    diagnosis: 'Atrial fibrillation with a fast ventricular rate',
  },
  {
    rhythm: 'juncAfter',
    vopts: {},
    answers: ['slow', 'junction', 'normal', 'none', 'normal', 'level'],
    brief: ['about 50 a minute', '', 'about +50°', 'P after the QRS', '90 ms', ''],
    notes: [
      'The R waves are almost six large squares apart (1.15 s). 300 ÷ 5.75 is about 52 a minute: slow.',
      'There is no P wave in front of the QRS. Instead an inverted P sits just after each QRS in II, III and aVF. ' +
        'The rhythm is regular, slow and narrow. The beats start in the AV junction.',
      AXIS_50,
      'The P wave comes after the QRS, so there is no PR interval at all. That fits a beat that starts in the AV ' +
        'junction and reaches the ventricles before the atria.',
      'The QRS lasts about 90 ms, under half a large square: narrow and normal. The impulse came down the bundle ' +
        'branches.',
      'The ST segment is level. The small downward bump just after each QRS in II, III and aVF is the inverted P ' +
        'wave, not ST depression: it is the shape of a P wave and sits at exactly the same point after every beat.',
    ],
    report:
      'Regular rhythm at about 50 a minute with an inverted P wave just after each QRS, normal axis, narrow QRS. ' +
      'No ST segment changes. This is a junctional rhythm.',
    diagnosis: 'Junctional rhythm',
  },
  {
    rhythm: 'chb',
    vopts: {},
    answers: ['slow', 'chb', 'left', 'none', 'vent', 'secondary'],
    brief: ['about 40 a minute', '', 'about −74°', 'varies', '160 ms', 'T opposite to the QRS'],
    notes: [
      'The R waves are nearly eight large squares apart (1.55 s). 300 ÷ 7.75 is about 39 a minute: slow. Count the ' +
        'QRS complexes, not the P waves: the P waves come faster.',
      'The P waves are upright and keep perfect time, every three and a half large squares (86 a minute). Is there a ' +
        'QRS after every P wave? No: most P waves have none. The wide QRS complexes keep their own, slower time. The ' +
        'two are unrelated: the atria and ventricles are beating independently.',
      VENT.axis,
      'The P wave just before each QRS sits at a different distance from it every time: 350, 500, 650, then 100 ms. ' +
        'The PR interval varies: no P wave is being conducted.',
      VENT.qrs,
      'The QRS is wide and comes from a ventricular escape rhythm, so read this step differently: in ventricular ' +
        'rhythms the ST segment and T wave normally point opposite to the main QRS. The T waves are upright in II, ' +
        'III, aVF and V1 to V3, where the QRS is deep, and inverted in I and aVL, where it is upright. These are the ' +
        'expected secondary changes.',
    ],
    report:
      'Ventricular rate about 40 a minute, with P waves at about 86 a minute that bear no relation to the QRS. Wide ' +
      'QRS (160 ms), axis about −74°, T waves opposite to the QRS. This is complete (third-degree) heart block with ' +
      'a ventricular escape rhythm.',
    diagnosis: 'Complete (third-degree) heart block with a ventricular escape rhythm',
  },
  {
    rhythm: 'vt',
    vopts: {},
    answers: ['fast', 'ventricle', 'left', 'none', 'vent', 'secondary'],
    brief: ['about 170 a minute', '', 'about −74°', 'no P in front', '160 ms', ''],
    notes: [
      'The R waves are less than two large squares apart (1.8 squares, 0.36 s). 300 ÷ 1.8 is about 167, roughly 170 ' +
        'a minute: fast. Counting agrees: 16 complexes on the 6-second strip, about 160 a minute.',
      'There is no P wave in front of the QRS complexes, which are wide, fast and regular. The P waves are mostly ' +
        'lost among them; where one can be made out, it keeps its own slower time, unrelated to the QRS complexes. A ' +
        'regular, fast, wide-QRS rhythm is treated as ventricular tachycardia until proven otherwise.',
      VENT.axis,
      'There is no P wave in front of the QRS complexes, so the PR interval is absent.',
      VENT.qrs,
      'The QRS is wide and abnormal throughout. In ventricular rhythms the ST segment and T wave normally point ' +
        'opposite to the main QRS, so this step cannot be read in the usual way. At this rate each T wave ends only ' +
        'just before the next QRS, so there is almost no flat line between beats.',
    ],
    report:
      'Regular wide-complex rhythm at about 170 a minute with no P waves in front of the QRS. QRS 160 ms, axis about ' +
      '−74°. A regular, fast, wide-QRS rhythm is treated as ventricular tachycardia until proven otherwise.',
    diagnosis: 'Ventricular tachycardia',
  },
  {
    rhythm: 'sinus',
    vopts: { injury: injury('inferior', 'old') },
    answers: ['normal', 'sinus', 'normal', 'normal', 'q', 'level'],
    brief: ['about 70 a minute', '', 'about 0°', '160 ms', 'about 100 ms, Q in II, III, aVF', ''],
    notes: [
      RATE_70,
      SINUS,
      'Lead I is upright. aVF is almost evenly split, a deep Q wave followed by an R wave of similar size. If you ' +
        'call aVF negative, lead II is still upright, so either way the axis is normal, about 0°. The Q waves have ' +
        'pulled the vector up, away from the feet.',
      PR_160,
      'The QRS is narrow, about 100 ms. II, III and aVF start with Q waves more than a small square wide (about ' +
        '50 ms) and 0.5 to 0.6 mV deep, at least half the height of the R wave after them. These are pathological ' +
        'Q waves: dead inferior muscle.',
      'The ST segment is level in every lead: there is no ST vector any more. The T waves in III and aVF are flat, ' +
        'a leftover of the infarct.',
    ],
    report:
      'Sinus rhythm at 70 a minute, normal axis, normal PR. Narrow QRS with pathological Q waves in II, III and aVF. ' +
      'ST segments level. This is an old inferior infarct.',
    diagnosis: 'Old inferior infarct',
  },
  {
    rhythm: 'sinus',
    vopts: { injury: injury('inner') },
    answers: ['normal', 'sinus', 'normal', 'normal', 'normal', 'inner'],
    brief: ['about 70 a minute', '', 'about +50°', '160 ms', '90 ms', 'down in most leads; up in aVR'],
    notes: [
      RATE_70,
      SINUS,
      AXIS_50,
      PR_160,
      'The QRS lasts about 90 ms, under half a large square: narrow, with no pathological Q waves.',
      'ST depression in I (0.17 mV), II (0.17) and V3 to V6 (0.15 to 0.19), smaller in aVL and aVF (0.10), with ST ' +
        'elevation in aVR (0.20). No territory fits. The ST vector points up and to the right, toward the cavity, as ' +
        'it does in subendocardial (inner-layer) injury around much of the ventricle.',
    ],
    report:
      'Sinus rhythm at 70 a minute, normal axis, normal PR and QRS. ST depression in I, II, aVL, aVF and V3 to V6, ' +
      'with ST elevation in aVR. This is subendocardial injury around much of the ventricle.',
    diagnosis: 'Widespread subendocardial ischaemia (as in left main or multi-vessel disease, or any severe mismatch between supply and demand)',
  },
  {
    rhythm: 'firstDegree',
    vopts: {},
    answers: ['normal', 'sinus', 'normal', 'long', 'normal', 'level'],
    brief: ['about 70 a minute', '', 'about +50°', '280 ms, constant', '90 ms', ''],
    notes: [
      RATE_70,
      'Every QRS has an upright P wave in II in front of it, and every P wave is followed by a QRS. The QRS is narrow. ' +
        'The beats start in the sinus node. The P is a long way in front of the QRS, but that is a question for step 4.',
      AXIS_50,
      'From the start of the P wave to the start of the QRS is 280 ms: seven small squares, more than one large ' +
        'square. Long. It is the same every beat and no P wave goes unanswered, so every impulse is conducted, ' +
        'slowly: first-degree AV block.',
      QRS_NORMAL,
      'The ST segment sits on the baseline in all twelve leads. The T waves are upright in I, II and V3 to V6, and ' +
        'inverted in aVR, as they should be.',
    ],
    report:
      'Sinus rhythm at 70 a minute, normal axis. PR interval 280 ms, the same every beat, with a QRS after every P ' +
      'wave. Narrow QRS. No ST segment or T wave changes. This is sinus rhythm with first-degree AV block.',
    diagnosis: 'Sinus rhythm with first-degree AV block',
  },
  {
    rhythm: 'sinus',
    // Evolving: the dead back wall gives the tall R in V1 to V3 (its Q wave seen from the front) and the
    // upright T; the ST vector, half its acute size, still points backward.
    vopts: { injury: injury('posterior', 'evolving') },
    answers: ['normal', 'sinus', 'normal', 'normal', 'normal', 'posterior'],
    // The tall R in V1 to V3 is the back wall's Q wave seen from the front, so "Q waves" is a fair answer too.
    also: { 4: ['q'] },
    brief: ['about 70 a minute', '', 'about +50°', '160 ms', '90 ms; tall R in V1 to V3', 'down in V1 to V4; T upright in V1 to V3'],
    notes: [
      RATE_70,
      SINUS,
      'The QRS is mainly upright in both lead I and aVF, so the vector points into the lower left quadrant. ' +
        'Normal axis, about +50°.',
      PR_160,
      'Both answers are accepted. The QRS lasts about 90 ms: narrow, and no lead shows a pathological Q wave. But the ' +
        'R waves in V1 to V3 are much taller than usual (about 0.7 mV, where 0.1 is normal), at least as tall as the S ' +
        'after them. Dead muscle in the back wall leaves the early vector pointing forward, so V1 to V3 record its Q wave ' +
        'upside down, as a tall R.',
      'ST depression in V1 (0.13 mV), V2 (0.14), V3 (0.12) and V4 (0.10), and no ST elevation anywhere. The T waves ' +
        'in V1 to V3 are upright and tall, and those in the limb leads are flat. No standard lead faces the back of ' +
        'the heart: V1 to V3 sit opposite it and record the posterior ST vector pointing away. With the tall R waves, ' +
        'this is a posterior infarct seen from the front.',
    ],
    report:
      'Sinus rhythm at 70 a minute, normal axis, normal PR and QRS width. Tall R waves in V1 to V3 with ST ' +
      'depression in V1 to V4 and upright T waves in V1 to V3. No ST elevation. This is a posterior infarct; record ' +
      'V7 to V9 to see the elevation directly.',
    diagnosis: 'Posterior infarct; record V7 to V9',
  },
  {
    rhythm: 'flutter',
    vopts: {},
    answers: ['fast', 'flutter', 'normal', 'none', 'normal', 'level'],
    brief: ['about 150 a minute', 'flutter waves at 300 a minute', 'about +50°', 'flutter waves, no P waves', '90 ms', ''],
    notes: [
      'The R waves are two large squares apart (0.40 s). 300 ÷ 2 is 150 a minute: fast. They are evenly spaced.',
      'A regular, narrow rhythm at about 150 a minute: look for flutter. In II the line between the QRS complexes is ' +
        'never flat. It is a saw-tooth of flutter waves one large square apart, 300 a minute. One shows between the QRS ' +
        'complexes and the other is hidden in the QRS complex and T wave, so only every second one is conducted.',
      AXIS_50,
      'There are no P waves, only flutter waves, so there is no PR interval to measure.',
      'The QRS lasts about 90 ms, under half a large square: narrow and normal. The impulses that get through come ' +
        'down the normal conduction system.',
      'The ST segment is level. The flutter waves run through it and make it look uneven, but they rise and fall ' +
        'about the baseline at the same pace as everywhere else on the strip.',
    ],
    report:
      'Regular narrow rhythm at 150 a minute with flutter waves at 300 a minute, two for each QRS complex. Normal ' +
      'axis, narrow QRS, no ST segment changes. This is atrial flutter with 2:1 conduction.',
    diagnosis: 'Atrial flutter with 2:1 conduction',
  },
  {
    rhythm: 'sinus',
    vopts: { potassium: 3 },
    answers: ['normal', 'sinus', 'normal', 'none', 'potassium', 'peaked'],
    // No P wave can be seen, so where the beats start cannot be told from the trace.
    // With no P wave in front, a wide QRS read as ventricular is fair too.
    also: { 1: ['junction', 'ventricle'], 4: ['vent'] },
    brief: ['about 70 a minute', 'no P waves seen', 'about +50°', 'no P waves', 'about 160 ms, slurred', 'T waves tall, narrow, pointed'],
    notes: [
      RATE_70,
      'No P wave can be seen anywhere, yet the rhythm is regular and the QRS complexes are all the same. From this ' +
        'trace alone you cannot tell where the beats start, so all three answers are accepted. In fact the sinus node ' +
        'is still firing: a high potassium level has flattened the P waves until they cannot be seen.',
      AXIS_50,
      'No P wave can be seen, so there is no PR interval to measure.',
      'Both answers are accepted. The QRS lasts about 160 ms, eight-tenths of a large square: wide, and slurred ' +
        'throughout, with a blunt R wave and a broad S wave. With no P wave in front, a ventricular rhythm is possible. ' +
        'But look ahead at the T waves: a wide QRS complex with tall, pointed T waves suggests a high potassium level.',
      'The ST segment is level, but the T waves are tall, narrow and pointed: 0.52 mV in II and about 0.4 mV in V3 ' +
        'to V6. In V3 and V4 they are much taller than the R wave. With a wide QRS complex and no visible P waves, ' +
        'this is a high potassium level at a dangerous stage.',
    ],
    report:
      'Regular rhythm at 70 a minute with no visible P waves, normal axis. Wide, slurred QRS (about 160 ms). Tall, ' +
      'narrow, pointed T waves. This is a high potassium level, stage 3. It needs help at once: a blood potassium ' +
      'level and treatment within minutes.',
    diagnosis: 'High potassium level (wide QRS, tall pointed T waves): needs help at once',
  },
  {
    rhythm: 'sinus',
    vopts: { lvh: 0.85 },
    // Very tall complexes: the rhythm strip is drawn taller (same scale).
    tall: true,
    answers: ['normal', 'sinus', 'normal', 'normal', 'tall', 'strain'],
    brief: ['about 70 a minute', '', 'about +25°', '160 ms', 'about 100 ms; S in V1 + R in V6 = 46 mm', 'ST down, T inverted in I, II, aVL, V5, V6'],
    notes: [
      RATE_70,
      SINUS,
      'The QRS is mainly upright in both lead I and aVF, so the vector points into the lower left quadrant. ' +
        'Normal axis, about +25°.',
      PR_160,
      'The QRS lasts about 100 ms, half a large square: narrow. But it is very tall: drawn at the usual scale, the ' +
        'complexes run on into the leads above and below, as they do on a real tracing. The S wave in V1 is 25 mm deep and the ' +
        'R wave in V6 is 21 mm tall (V5 13 mm). S in V1 plus the taller R in V5 or V6 is 46 mm, more than 35 mm: a ' +
        'thick left ventricle.',
      'Where the QRS is tall (I, II, aVL, V5 and V6) the ST segment is slightly depressed (0.05 to 0.08 mV) and the ' +
        'T wave is inverted (−0.34 mV in I and V6). In V1 and V2, where the S wave is deep, the ST segment is slightly ' +
        'raised (0.10 and 0.08 mV) and the T wave upright. The ST segment and T wave point opposite to the QRS, as they ' +
        'do when the thickening is marked. The ST elevation in V1 and V2 is expected and is not an infarct.',
    ],
    report:
      'Sinus rhythm at 70 a minute, normal axis, normal PR. Narrow but very tall QRS: S in V1 plus R in V6 is 46 mm. ' +
      'ST depression and T-wave inversion in I, II, aVL, V5 and V6, slight ST elevation in V1 and V2. This is a thick ' +
      'left ventricle with repolarisation changes.',
    diagnosis: 'Left ventricular hypertrophy with ST and T changes (strain)',
  },
  {
    rhythm: 'sinus',
    vopts: { qt: 0.52 },
    // The QT stays long whatever the rate.
    adapt: false,
    answers: ['normal', 'sinus', 'normal', 'normal', 'normal', 'longqt'],
    brief: ['about 70 a minute', '', 'about +50°', '160 ms', '90 ms', 'QT 525 ms, QTc about 565 ms'],
    notes: [
      RATE_70,
      SINUS,
      AXIS_50,
      PR_160,
      QRS_NORMAL,
      'The ST segment is level and the T waves point the right way, but they come late. The QT interval is about ' +
        '525 ms, more than two and a half large squares. The R waves are 860 ms apart, so the QTc is 525 ÷ √0.86, ' +
        'about 565 ms: long, and above 500. Each T wave ends well past the halfway point between two R waves (430 ms ' +
        'after the QRS starts). A QTc above 500 ms carries a risk of torsades de pointes: check the drugs and the ' +
        'potassium and magnesium levels.',
    ],
    report:
      'Sinus rhythm at 70 a minute, normal axis, normal PR and QRS. No ST segment changes. QT interval 525 ms, QTc ' +
      'about 565 ms. This is a long QT interval.',
    diagnosis: 'Long QT interval (QTc about 565 ms)',
  },
  {
    rhythm: 'paced',
    vopts: { paced: true },
    answers: ['normal', 'paced', 'left', 'none', 'paced', 'secondary'],
    brief: ['70 a minute', 'pacing spike before every QRS', 'about −65°', 'no P waves', '150 ms', 'ST and T opposite to the QRS'],
    notes: [
      'The R waves are a little over four large squares apart (0.86 s). 300 ÷ 4.3 is about 70 a minute: normal, and ' +
        'exactly regular.',
      'There are no P waves. A thin vertical spike comes just before every QRS complex: a pacemaker is firing each ' +
        'beat, through a wire in the right ventricle. It is set to 70 a minute.',
      'Lead I is upright and aVF is downward, so look at lead II: it is mostly downward too. The vector points up and ' +
        'to the left, beyond −30°. Left axis deviation, about −65°. The wire sits low in the right ventricle, so the ' +
        'impulse spreads upward.',
      'There are no P waves, so there is no PR interval.',
      'The QRS lasts about 150 ms: wide, and each one starts straight after a pacing spike. The impulse spreads from ' +
        'the wire through muscle, right to left, so the QRS looks like left bundle branch block: deep and wide in V1 ' +
        'to V3, upright in I, aVL and V6.',
      'The QRS is wide, so read this step differently. The ST segment and T wave point opposite to the QRS: in V1 and ' +
        'V2 the ST is raised (about 0.1 mV) and the T wave upright; in I, aVL and V6 the T wave is inverted. These are ' +
        'the expected changes of a paced beat, and the ST elevation in V1 to V3 is expected.',
    ],
    report:
      'Paced rhythm at 70 a minute: a pacing spike before every QRS complex, no P waves. Left axis deviation (about ' +
      '−65°). Wide QRS (150 ms) shaped like left bundle branch block, with the ST segment and T wave opposite to it. ' +
      'This is ventricular pacing.',
    diagnosis: 'Ventricular paced rhythm',
  },
];

// ---------------------------------------------------------------------------

const label = (step, v, i = 1) => STEPS[step].options.find(([k]) => k === v)?.[i] ?? v;

function shuffled(n, notFirst) {
  const a = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  // Do not show the same case twice in a row across a reshuffle.
  if (n > 1 && a[0] === notFirst) [a[0], a[1]] = [a[1], a[0]];
  return a;
}

export function stripFor(c) {
  const made = RHYTHMS[c.rhythm].make(DURATION);
  const events = c.adapt === false ? made.events.map((e) => ({ ...e, adapt: false })) : made.events;
  return buildStrip(events, DURATION, { fwaves: !!made.fwaves, flutter: made.flutter || null, vf: made.vf || null, vopts: c.vopts });
}

export function caseTrainerIsland(root) {
  root.classList.add('ecg-island', 'ecg-trainer');

  // Header: case number, step progress, session score, next case.
  const head = h('div', { className: 'trainer-head' }, root);
  const caseLabel = h('p', { className: 'trainer-case' }, head);
  caseLabel.setAttribute('tabindex', '-1');
  const progress = h('ol', { className: 'trainer-progress' }, head);
  progress.setAttribute('aria-label', 'Steps for this case');
  const progItems = STEPS.map((s, i) => {
    const li = h('li', {}, progress);
    h('span', { className: 'trainer-num', textContent: String(i + 1) }, li);
    h('span', { className: 'trainer-name', textContent: ` ${s.short}` }, li);
    const sr = h('span', { className: 'trainer-sr' }, li);
    return { li, sr };
  });
  const tally = h('p', { className: 'trainer-tally' }, head);
  const nextCaseTop = h('button', { type: 'button', className: 'btn btn-sm btn-outline-primary', textContent: 'Next case' }, head);

  // The ECG: twelve leads (first 3 s) and a 6 s lead II strip, from one simulation.
  const ecg = h('div', { className: 'trainer-ecg' }, root);
  ecg.setAttribute('role', 'group');
  ecg.setAttribute('aria-label', 'Twelve-lead ECG and lead II rhythm strip');
  // One twelve-lead at the usual scale (10 mm to 1 mV) for every case: very
  // tall complexes run on into the leads above and below, as on a real
  // tracing. The rhythm strip has a taller version, at the same scale, for
  // a case marked `tall`.
  const grid = leadGrid(ecg, { cols: 4, w: 220, h: 110, tmax: WINDOW, fixed: true, overlap: true });
  for (const [name, t] of Object.entries(grid.traces)) {
    t.svg.setAttribute('role', 'img');
    t.svg.setAttribute('aria-label', `Lead ${name}, first ${WINDOW} seconds`);
  }
  const stripBox = h('div', { className: 'trainer-strip' }, ecg);
  const strips = new Map();
  // Same millivolts per unit of height: (h / 2 - 4) / mv is the same for both.
  for (const [tall, mv, ht] of [[false, 1.4, 130], [true, 2.4, 217]]) {
    const st = makeTrace(stripBox, { w: 900, h: ht, tmax: DURATION, mv, fixed: true, label: 'II rhythm strip' });
    st.svg.setAttribute('role', 'img');
    st.svg.setAttribute('aria-label', `Lead II rhythm strip, ${DURATION} seconds`);
    st.svg.style.display = tall ? 'none' : '';
    strips.set(tall, st);
  }
  h(
    'p',
    {
      className: 'trainer-key',
      textContent:
        'Vertical grid lines are one large square (0.2 s) apart; horizontal lines are 0.5 mV apart. ' +
        `The twelve leads show the first ${WINDOW} seconds, recorded at the same moment.`,
    },
    ecg,
  );

  // Answered steps, then the current step.
  const log = h('ol', { className: 'trainer-log' }, root);
  log.setAttribute('aria-label', 'Steps answered so far');
  const panel = h('div', { className: 'ecg-quiz trainer-step' }, root);

  const data = new Map();
  const session = { right: 0, answered: 0, cases: 0 };
  let order = shuffled(CASES.length);
  let pos = 0;
  let step = 0;
  let results = [];

  const current = () => CASES[order[pos]];

  function updateHeader() {
    caseLabel.textContent = `Case ${pos + 1} of ${CASES.length}`;
    progItems.forEach(({ li, sr }, i) => {
      const r = results[i];
      li.className = [i === step ? 'current' : '', r ? (r.ok ? 'ok' : 'bad') : ''].filter(Boolean).join(' ');
      if (i === step) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
      sr.textContent = r ? (r.ok ? ', right' : ', wrong') : i === step ? ', current' : '';
    });
    tally.textContent = session.answered
      ? `Session: ${session.right} of ${session.answered} steps right`
      : 'Session: no steps answered yet';
  }

  function showCase(focus) {
    const idx = order[pos];
    if (!data.has(idx)) data.set(idx, stripFor(CASES[idx]));
    const s = data.get(idx);
    const n = Math.min(s.t.length, Math.round(WINDOW / (s.t[1] - s.t[0])) + 1);
    const tall = !!CASES[idx].tall;
    grid.set({ t: s.t.slice(0, n), v: s.v.slice(0, n) });
    for (const [k, st] of strips) st.svg.style.display = k === tall ? '' : 'none';
    strips.get(tall).setData(s.t, traceFor(s, leadDir('II')));
    step = 0;
    results = [];
    log.replaceChildren();
    renderStep();
    if (focus) caseLabel.focus();
  }

  function nextCase() {
    pos++;
    if (pos >= order.length) {
      order = shuffled(CASES.length, order[order.length - 1]);
      pos = 0;
    }
    showCase(true);
  }

  function addLog(i) {
    const c = current();
    const r = results[i];
    const li = h('li', { className: r.ok ? 'ok' : 'bad' }, log);
    const brief = c.brief[i];
    h('span', { className: 'trainer-log-step', textContent: `${i + 1}. ${STEPS[i].name}: ` }, li);
    h('span', { textContent: label(i, c.answers[i], 2) + (brief ? ` (${brief})` : '') }, li);
    const mark = h('span', { className: 'trainer-mark', textContent: r.ok ? ' ✓' : ' ✗' }, li);
    mark.setAttribute('aria-hidden', 'true');
    h('span', { className: 'trainer-sr', textContent: r.ok ? ' Right.' : ' Wrong.' }, li);
    if (!r.ok || r.v !== c.answers[i]) h('span', { className: 'trainer-chose', textContent: ` (you chose ${label(i, r.v, 2)})` }, li);
  }

  function title(i) {
    const t = h('p', { className: 'trainer-step-title', textContent: `Step ${i + 1} of ${STEPS.length}: ${STEPS[i].name}` }, panel);
    t.setAttribute('tabindex', '-1');
    h('p', { className: 'trainer-look', textContent: STEPS[i].look }, panel);
    return t;
  }

  function renderStep(focus) {
    panel.replaceChildren();
    updateHeader();
    const t = step < QUESTIONS ? renderQuestion() : renderSynthesis();
    if (focus) t.focus();
  }

  function renderQuestion() {
    const i = step;
    const S = STEPS[i];
    const c = current();
    const accepted = [c.answers[i], ...((c.also && c.also[i]) || [])];
    const t = title(i);
    h('p', { className: 'ecg-quiz-q', textContent: S.question }, panel);
    const row = h('div', { className: 'ecg-buttons' }, panel);
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', S.question);
    const fb = h('p', { className: 'ecg-quiz-fb' }, panel);
    fb.setAttribute('aria-live', 'polite');
    let done = false;
    const buttons = S.options.map(([v, text]) => {
      const b = h('button', { type: 'button', className: 'btn btn-sm btn-outline-secondary', textContent: text }, row);
      b.onclick = () => choose(v, b);
      return [v, b];
    });

    function choose(v, b) {
      if (done) return;
      done = true;
      const ok = accepted.includes(v);
      for (const [bv, bb] of buttons) {
        bb.disabled = true;
        if (accepted.includes(bv)) bb.classList.add('right');
      }
      if (!ok) b.classList.add('wrong');
      b.setAttribute('aria-pressed', 'true');
      results[i] = { v, ok };
      session.answered++;
      if (ok) session.right++;
      updateHeader();

      const names = accepted.map((a) => `<strong>${label(i, a)}</strong>`).join(' or ');
      const lead = ok
        ? accepted.length > 1
          ? 'Accepted.'
          : 'Correct.'
        : `Not quite. The answer is ${names}.`;
      fb.innerHTML = `${lead} ${c.notes[i]}`;

      const next = h('button', { type: 'button', className: 'btn btn-sm btn-primary trainer-next', textContent: 'Next step' }, panel);
      next.onclick = () => {
        addLog(i);
        step++;
        renderStep(true);
      };
      next.focus();
    }
    return t;
  }

  function renderSynthesis() {
    const c = current();
    session.cases++;
    const t = title(QUESTIONS);
    h('blockquote', { className: 'trainer-report', textContent: c.report }, panel);
    const d = h('p', { className: 'trainer-diagnosis' }, panel);
    h('span', { textContent: 'Diagnosis: ' }, d);
    h('strong', { textContent: c.diagnosis }, d);
    const right = results.filter((r) => r && r.ok).length;
    h('p', { className: 'trainer-score', textContent: `${right} of ${QUESTIONS} steps right on this case.` }, panel);
    h(
      'p',
      {
        className: 'trainer-session',
        textContent: `This session: ${session.right} of ${session.answered} steps right, ${session.cases} ${session.cases === 1 ? 'case' : 'cases'} finished.`,
      },
      panel,
    );
    const b = h('button', { type: 'button', className: 'btn btn-sm btn-primary trainer-next', textContent: 'Next case' }, panel);
    b.onclick = nextCase;
    return t;
  }

  nextCaseTop.onclick = nextCase;
  showCase(false);
}

