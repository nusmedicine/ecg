// Shared heart-vector engine.
//
// Model: the heart's electrical activity at each instant is one 3D arrow
// (a dipole) at the centre of the chest. A lead's trace is the projection of
// that arrow onto the lead's axis.
//
// Coordinates (patient's own frame):
//   x = toward the patient's left
//   y = toward the feet
//   z = toward the front of the chest

const rad = (d) => (d * Math.PI) / 180;

// Limb leads lie in the frontal plane. Angles use the usual hexaxial
// convention: 0° = patient's left (lead I), positive = clockwise toward feet.
export const FRONTAL_LEADS = { I: 0, II: 60, III: 120, aVR: -150, aVL: -30, aVF: 90 };

// Chest leads lie (approximately) in the horizontal plane. Angle is measured
// from the patient's left (V6 = 0°) round toward the front of the chest.
export const CHEST_LEADS = { V1: 115, V2: 94, V3: 58, V4: 47, V5: 22, V6: 0 };

// Standard printed layout, row by row.
export const LEADS_12 = ['I', 'aVR', 'V1', 'V4', 'II', 'aVL', 'V2', 'V5', 'III', 'aVF', 'V3', 'V6'];
export const LIMB_LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'];

export const frontalDir = (deg) => [Math.cos(rad(deg)), Math.sin(rad(deg)), 0];
export const horizontalDir = (deg) => [Math.cos(rad(deg)), 0, Math.sin(rad(deg))];

export function leadDir(name) {
  if (name in FRONTAL_LEADS) return frontalDir(FRONTAL_LEADS[name]);
  if (name in CHEST_LEADS) return horizontalDir(CHEST_LEADS[name]);
  throw new Error(`Unknown lead: ${name}`);
}

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const mag = (a) => Math.hypot(a[0], a[1], a[2]);
const scale = (v, k) => [v[0] * k, v[1] * k, v[2] * k];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

// Rotate in the frontal plane. Positive = clockwise as drawn (toward the feet).
function rotZ(v, deg) {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
}

// A direction given as a frontal angle plus a tilt toward the front (+) or
// back (-) of the chest.
export function direction(frontalDeg, tiltDeg) {
  const k = Math.cos(rad(tiltDeg));
  return [k * Math.cos(rad(frontalDeg)), k * Math.sin(rad(frontalDeg)), Math.sin(rad(tiltDeg))];
}

// ---------------------------------------------------------------------------
// Components. A waveform is a sum of arrows (mV), each of which swells and
// fades in time. Three shapes: a Gaussian bump {t, sigma, v}; a lopsided
// bump {t, s1, s2, v} that rises with spread s1 and falls with spread s2
// (the T wave, which rises slowly and falls quickly); and a plateau
// {t0, t1, e0, e1, v} with soft edges (ST shifts).
// ---------------------------------------------------------------------------
const G = (t, sigma, v) => ({ t, sigma, v });
const A = (t, s1, s2, v) => ({ t, s1, s2, v });
const sig = (x) => 1 / (1 + Math.exp(-x));
const weight = (c, t) => {
  if ('t0' in c) return sig((t - c.t0) / c.e0) * sig((c.t1 - t) / c.e1);
  const s = 's1' in c ? (t < c.t ? c.s1 : c.s2) : c.sigma;
  return Math.exp(-((t - c.t) ** 2) / (2 * s * s));
};
const span = (c) =>
  't0' in c
    ? [c.t0 - 6 * c.e0, c.t1 + 6 * c.e1]
    : 's1' in c
      ? [c.t - 4 * c.s1, c.t + 4 * c.s2]
      : [c.t - 4 * c.sigma, c.t + 4 * c.sigma];
const shift = (comps, dt) =>
  comps.map((c) => ('t0' in c ? { ...c, t0: c.t0 + dt, t1: c.t1 + dt } : { ...c, t: c.t + dt }));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const unit = (v) => scale(v, 1 / (mag(v) || 1));

// P waves, timed from the start of atrial activation.
export const P_WAVES = {
  sinus: [G(0.05, 0.022, [0.085, 0.12, 0.03])],
  // Atria activated from below (low atrial focus, or backwards from the AV junction).
  low: [G(0.045, 0.02, [-0.03, -0.13, 0.02])],
  // An atrial focus somewhere other than the sinus node.
  // Drawn as an up-then-down P so that it is visibly a different shape in lead II.
  ectopic: [G(0.03, 0.014, [0.1, 0.1, 0]), G(0.065, 0.014, [-0.02, -0.09, 0.03])],
  // Backwards from the AV junction during re-entry (SVT): short and sharp,
  // about 0.13 mV down in II and III, 0.15 mV in aVF and 0.11 mV up in V1. Its tip
  // comes 24 ms after the event's tA.
  retro: [G(0.024, 0.012, [0, -0.15, 0.12])],
};

// T wave timing. A T wave is a lopsided bump that rises over T_RISE of its
// width and falls over the rest (about 1.75 : 1). Its start and end are
// taken where it has fallen to about 7% of its peak (about 0.02 mV in lead
// II for the normal T), T_K spreads either side of the peak.
const T_K = 2.29;
const T_RISE = 0.64;
const T_WIDTH = 0.17; // s
// The normal QT, measured from the start of the QRS at 75 a minute.
export const QT_NORMAL = 0.365;
// A T wave that ends `end` s after the ventricles fire and is `width` s wide.
function tBump(end, width, v, rise) {
  const up = width * rise;
  const down = width - up;
  return { ...A(end - down, up / T_K, down / T_K, v), part: 'T' };
}

// Ventricular complexes, timed from the moment the ventricles start to fire.
// tEnd: end of the T wave (so the QT, from this moment); tW: T wave width.
// A wider QRS lengthens the QT by the extra width.
const SEPTAL = G(0.015, 0.006, [-0.12, -0.03, 0.12]);
const MAIN = G(0.045, 0.012, [0.75, 0.85, -0.35]);
export const QRS_TYPES = {
  normal: { dur: 0.09, qrs: [SEPTAL, MAIN, G(0.075, 0.008, [-0.15, -0.2, -0.1])], tEnd: QT_NORMAL, T: [0.2, 0.2, 0.12] },
  // Right bundle blocked: normal start, then a late slow arrow toward the right ventricle.
  rbbb: { dur: 0.14, qrs: [SEPTAL, MAIN, G(0.105, 0.02, [-0.25, 0, 0.4])], tEnd: QT_NORMAL + 0.05, T: [0.2, 0.2, -0.06] },
  // Left bundle blocked: septum fires from the right, then a slow spread through the left ventricle.
  lbbb: {
    dur: 0.15,
    qrs: [G(0.02, 0.01, [0.15, 0.05, 0.05]), G(0.06, 0.022, [0.6, 0.4, -0.5]), G(0.105, 0.022, [0.55, 0.3, -0.45])],
    tEnd: QT_NORMAL + 0.06,
    T: [-0.25, -0.15, 0.3],
    // Secondary ST shift, opposite to the QRS: up in V1 to V3, down in I and V6.
    st: [-0.06, -0.03, 0.1],
  },
  // A beat that starts in ventricular muscle near the apex.
  vent: {
    dur: 0.16,
    qrs: [G(0.05, 0.025, [0.3, -1.1, -0.6]), G(0.11, 0.025, [0.2, -0.6, -0.4])],
    tEnd: QT_NORMAL + 0.07,
    tW: 0.19,
    T: [-0.1, 0.4, 0.3],
  },
};
// A paced beat: the pacing wire sits at the apex of the right ventricle, so
// the right ventricle fires first and the left late, through muscle: a wide
// QRS shaped like left bundle branch block, with its axis turned up and to
// the patient's left. The spike is the pacemaker's own impulse.
const PACE_TURN = -95;
QRS_TYPES.paced = {
  dur: 0.15,
  qrs: QRS_TYPES.lbbb.qrs.map((c) => ({ ...c, v: rotZ(c.v, PACE_TURN) })),
  tEnd: QT_NORMAL + 0.06,
  T: rotZ(QRS_TYPES.lbbb.T, PACE_TURN),
  st: rotZ(QRS_TYPES.lbbb.st, PACE_TURN),
};
const SPIKE = { ...G(-0.004, 0.0025, [0.15, 0.9, 0.25]), part: 'spike' };

// Direction of the early "delta" arrow: away from where the accessory pathway enters the ventricle.
const WPW_DELTA = { left: [-0.6, 0.3, 0.75], right: [0.8, -0.2, -0.55] };

// Turn an arrow about the vertical axis: + turns the patient's left toward the back.
function rotBack(v, deg) {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}
// Stretch the timing of a list of bumps by k (from the moment the ventricles fire).
const stretch = (comps, k, amp = 1) => comps.map((c) => ({ ...c, t: c.t * k, sigma: c.sigma * k, v: scale(c.v, amp) }));

// Everything the ventricles contribute to one beat. Times are relative to the
// moment the normal pathway (AV node) reaches the ventricles; `onset` is when
// the QRS actually starts, which is earlier if there is pre-excitation.
// Options (all off by default):
//   qrs        'normal' | 'rbbb' | 'lbbb' | 'vent'
//   rotate     turn the whole complex in the frontal plane (degrees, + toward the feet)
//   wpw        { side: 'left' | 'right', degree: 0..1 } pre-excitation
//   injury     { v: ST vector (mV), stage: 'acute' | 'evolving' | 'old' }
//   potassium  0..4, a high blood potassium: 1 tall, narrow, pointed,
//              symmetric T waves (about 2.2 times the normal height), QT not
//              long; 2 also a flat, wide P and (in buildBeat) a PR of 240 ms;
//              3 also a QRS about 160 ms wide and the P nearly gone; 4 a sine
//              wave (QRS and T merged into wide, blunt, lopsided swings, no
//              P; buildBeat makes the beat 1.35 s long, about 45 a minute)
//   lowPotassium  true: flat or slightly inverted T, a U wave after it
//              (largest in V2 and V3) and slight ST depression
//   qt         the QT in seconds (e.g. 0.56): the T wave is moved and widened
//              so that it ends this long after the QRS starts
//   lvh        0..1 left ventricular hypertrophy: the QRS arrow grows and
//              turns to the patient's left and back (S in V1 plus R in V5 or
//              V6 over 3.5 mV from about 0.6); from 0.6 the "strain" pattern
//              as well (ST depression and an asymmetric inverted T in I,
//              aVL, V5, V6, slight ST elevation in V1 to V3); QRS up to 110 ms
//   rvStrain   true: right heart strain: axis to the right, deep S in I, Q
//              and inverted T in III, inverted T in V1 to V4 (the rate is
//              the caller's, through the beat's duration)
//   paced      true: a pacing spike and a wide QRS shaped like left bundle
//              branch block (buildBeat leaves out the P wave unless one is asked for)
//   tScale     multiply the T wave by this (e.g. 0.2: a low T, as drawn in
//              flutter so that it does not add bumps among the flutter waves)
//   sine       { amp, width, lobe2 }: the beat-to-beat variation of the
//              potassium 4 sine wave (all 1 by default)
//   lafb       true: block in the front division of the left bundle branch
//              (left anterior fascicular block): left axis deviation, QRS
//              still narrow; with qrs 'rbbb', two of the three routes blocked
// (buildBeat also takes atrialPaced: true, a pacing spike before the P wave.)
// The sine wave of a very high potassium level: QRS and T merged into one
// wide, slow swing. Blunt, lopsided lobes: a broad upswing with a rounded,
// flattened top (two overlapping bumps), a broader and lower downswing, and
// a small late return. amp, width and lobe2 (the downswing's size) vary a
// little from beat to beat in a strip. (The arrow is turned a little forward
// so the wave shows in V3 as well.)
const SINE_DIR = [0.55, 0.8, 0.35];
function sineLobes({ amp = 1, width = 1, lobe2 = 1 }) {
  const w = width;
  const v = (k) => scale(SINE_DIR, k * amp);
  return [
    A(0.08 * w, 0.045 * w, 0.06 * w, v(0.45)),
    A(0.15 * w, 0.045 * w, 0.07 * w, v(0.45)),
    A(0.43 * w, 0.11 * w, 0.15 * w, v(-0.48 * lobe2)),
    A(0.75 * w, 0.08 * w, 0.11 * w, v(0.1)),
  ];
}

export function ventricularComplex({
  qrs = 'normal',
  rotate = 0,
  wpw = null,
  injury = null,
  potassium = 0,
  lowPotassium = false,
  qt = null,
  lvh = 0,
  rvStrain = false,
  paced = false,
  lafb = false,
  tScale = 1,
  sine = null,
} = {}) {
  const Q = QRS_TYPES[paced ? 'paced' : qrs];
  let vent = Q.qrs;
  let T = Q.T;
  let st = Q.st || null;
  let dur = Q.dur;
  let tEnd = Q.tEnd;
  let tW = Q.tW ?? T_WIDTH;
  let rise = Q.tRise ?? T_RISE;
  let peaked = false;
  let onset = 0;
  let noT = false;
  const extra = [];

  if (lvh > 0) {
    // Thicker left ventricle: a bigger arrow, turned left and back, with a
    // little extra time to get through the wall.
    const k = 1 + 0.15 * lvh;
    vent = stretch(vent, k, 1 + 0.6 * lvh).map((c) => ({ ...c, v: rotBack(rotZ(c.v, -8 * lvh), 10 * lvh) }));
    vent.push(G(0.05 * k, 0.014 * k, scale([1.1, 0, -1.3], lvh)));
    dur *= k;
    tEnd += dur - Q.dur;
    // Strain: repolarisation reversed, so ST and T point away from the QRS.
    const s = clamp((lvh - 0.45) / 0.25, 0, 1);
    if (s > 0) {
      const away = scale(unit(add(MAIN.v, scale([1.1, 0, -1.3], lvh))), -1);
      T = add(scale(T, 1 - s), scale(away, 0.45 * s));
      st = add(st || [0, 0, 0], scale(away, 0.12 * s));
    }
  }
  if (lafb) {
    // Front division of the left bundle blocked: the lower part of the left
    // ventricle fires first (a small arrow down and to the right), and the
    // front and upper part last, so the main arrow turns up and to the left.
    vent = vent.flatMap((c) =>
      c === MAIN ? [G(0.025, 0.009, [-0.08, 0.32, 0]), G(0.055, 0.014, [0.62, -0.72, -0.3])] : [c],
    );
  }
  if (rvStrain) {
    // Right heart strain: the arrow swings to the right, a late arrow to the
    // right gives the deep S in I, an early one away from III its small Q,
    // and repolarisation points left and back (T inverted in III and V1 to V4).
    vent = vent.map((c) => ({ ...c, v: rotZ(c.v, 50) }));
    vent.push(G(0.012, 0.006, [0.12, -0.22, 0]), G(0.072, 0.012, [-0.4, -0.05, 0.4]));
    T = [0.2, -0.05, -0.28];
  }
  if (wpw && wpw.degree > 0) {
    // The pathway lets the impulse into the ventricle early, and it spreads
    // slowly through muscle from there: an arrow that grows slowly from the
    // early start and is still there when the normal wave arrives, so the
    // QRS starts with a slurred upstroke (the delta wave) that runs straight
    // into the R wave. The septum is no longer activated first.
    const f = wpw.degree;
    const d = WPW_DELTA[wpw.side];
    onset = -0.07 * f;
    vent = vent.map((c) => ({ ...c, v: scale(c.v, (c === SEPTAL ? 1 - f : 1 - 0.3 * f)) }));
    const peak = 0.04;
    vent = [...vent, A(peak, (peak - onset) / 2.3, 0.022, scale(d, 0.45 * f))];
    T = add(T, scale(d, -0.25 * f));
  }
  if (potassium >= 1) {
    // Tall, narrow, pointed, symmetric T, ending a little early. Part of
    // the height sits in a sharp spike at the peak, so the T looks tented.
    T = scale(T, potassium >= 3 ? 1.9 : 2.2);
    tW = 0.13;
    rise = 0.5;
    tEnd -= 0.01;
    peaked = true;
  }
  if (potassium >= 3) {
    // Slow conduction through the muscle: a wide QRS with a slurred, blunt
    // R wave and a broad S, the T pushed back.
    const m = MAIN.v;
    vent = [
      G(0.03, 0.014, scale(SEPTAL.v, 0.5)),
      G(0.06, 0.026, scale(m, 0.55)),
      G(0.1, 0.03, scale(m, 0.32)),
      G(0.14, 0.022, [-0.18, -0.26, -0.22]),
    ];
    tEnd += 0.8 * dur;
    dur *= 1.8;
  }
  if (potassium >= 4) {
    vent = sineLobes(sine || {});
    dur = 0.25;
    tEnd = 0.88;
    tW = 0.6;
    noT = true;
    st = null;
  }
  if (tScale !== 1) T = scale(T, tScale);
  if (lowPotassium) {
    T = scale(T, -0.12);
    st = add(st || [0, 0, 0], [-0.04, -0.05, -0.02]);
  }
  if (qt != null) {
    tW = Math.max(0.12, T_WIDTH + 0.5 * (qt - QT_NORMAL));
    tEnd = qt + 0.005;
  }
  if (rotate) {
    vent = vent.map((c) => ({ ...c, v: rotZ(c.v, rotate) }));
    T = rotZ(T, rotate);
    if (st) st = rotZ(st, rotate);
  }
  const tPeak = tEnd - tW * (1 - rise);
  const comps = vent.map((c) => ({ ...c, part: 'QRS' }));
  // An ST shift lasts until the T wave is well under way (0.105 s before its end).
  const plateau = (v) => ({ t0: dur - 0.005, t1: tEnd - 0.105, e0: 0.012, e1: 0.035, v, part: 'ST' });
  if (st) comps.push(plateau(st));
  if (injury) {
    const stage = injury.stage || 'acute';
    if (stage !== 'old') comps.push(plateau(scale(injury.v, stage === 'acute' ? 1 : 0.5)));
    // Dead muscle makes no arrow, so the early QRS points away from it: a Q wave.
    if (stage !== 'acute') comps.push({ ...G(0.018, 0.012, scale(injury.v, -2.2)), part: 'QRS' });
    // Evolving: the normal T mostly gives way to one pointing away from the infarct.
    if (stage === 'evolving') T = scale(T, 0.3);
    T = add(T, scale(injury.v, { acute: 0.6, evolving: -1.4, old: -0.4 }[stage]));
  }
  if (!noT && peaked) {
    comps.push(tBump(tEnd, tW, scale(T, 0.55), rise));
    comps.push({ ...G(tPeak, 0.011, scale(T, 0.45)), part: 'T' });
  } else if (!noT) comps.push(tBump(tEnd, tW, T, rise));
  // Low potassium: a U wave after the T, pointing forward (largest in V2, V3).
  if (lowPotassium) comps.push({ ...G(tEnd + 0.075, 0.035, [0.04, 0.06, 0.16]), part: 'U' });
  if (paced) comps.push({ ...SPIKE });
  return { comps, onset, dur, tT: tPeak, tOn: tEnd - tW, tOff: tEnd, spike: paced ? SPIKE.t : null };
}

// The P wave for a beat: with a high potassium it flattens and widens (2),
// then almost disappears (3).
function pWave(p, potassium) {
  const base = P_WAVES[p];
  if (potassium < 2) return base;
  const amp = potassium >= 3 ? 0.04 : 0.45;
  return base.map((c) => ({ ...c, t: c.t * 1.45, sigma: c.sigma * 1.45, v: scale(c.v, amp) }));
}

// One complete beat. Besides the options of ventricularComplex:
//   p         P wave type ('sinus', 'low', 'ectopic') or null for none; by
//             default sinus, or none for a paced beat or potassium 4
//   pr        PR interval (s); 0.16 by default, 0.24 with potassium 2 and 3
//   pOn       start of the P wave (s)
//   duration  length of the beat (s): 0.8 (75 a minute), 1.35 with potassium 4
//   atrialPaced  true: a pacing spike just before the P wave (a wire in the
//             right atrium); the QRS is normal
// marks: pOn, qNode (ventricles fire), qOn, qOff, tOn, tPeak, tOff, and
// spike (the pacing spike) for a paced beat.
export function buildBeat(opts = {}) {
  const { p: pOpt, pr: prOpt, pOn = 0.06, duration: dOpt, ...vopts } = opts;
  const k = vopts.potassium || 0;
  const p = pOpt !== undefined ? pOpt : vopts.paced || k >= 4 ? null : 'sinus';
  const pr = prOpt ?? (k >= 2 && k < 4 ? 0.24 : 0.16);
  const duration = dOpt ?? (k >= 4 ? 1.35 : 0.8);
  const qrs = vopts.paced ? 'vent' : vopts.qrs || 'normal';
  const V = ventricularComplex(vopts);
  // (The sine wave is so wide that it starts earlier, to fit in a 1 s beat.)
  const qNode = p ? pOn + pr : k >= 4 ? 0.1 : 0.2;
  const { atrialPaced = false } = vopts;
  const components = [
    ...(p && atrialPaced ? [{ ...SPIKE, t: pOn - 0.006 }] : []),
    ...(p ? shift(pWave(p, k), pOn).map((c) => ({ ...c, part: 'P' })) : []),
    ...shift(V.comps, qNode),
  ];
  const r4 = (x) => +x.toFixed(4);
  const marks = {
    pOn: p ? pOn : null,
    qNode,
    qOn: r4(qNode + V.onset),
    qOff: r4(qNode + V.dur),
    tOn: r4(qNode + V.tOn),
    tPeak: r4(qNode + V.tT),
    tOff: r4(qNode + V.tOff),
  };
  if (V.spike != null) marks.spike = r4(qNode + V.spike);
  if (p && atrialPaced) marks.spike = r4(pOn - 0.006);

  return {
    duration,
    components,
    marks,
    activation: heartWaves(p, qrs, vopts.wpw, marks),
    heart: {
      block: vopts.paced ? null : { rbbb: 'right', lbbb: 'left' }[qrs] || null,
      pathway: vopts.wpw?.degree > 0 ? vopts.wpw.side : null,
    },
  };
}

// ---------------------------------------------------------------------------
// The order of activation, for the heart picture. Each entry is one
// wavefront:
//   src      where it starts: a point the picture knows (see js/heart.js)
//   regions  what it sweeps through. Muscle: ra, la, septum, rv, lv.
//            Conducting tissue (src is the region itself): sa, avn, his,
//            rbb, lbb, pathL, pathR (the accessory pathways).
//   t0, t1   when it sets off and when it has covered all of its regions
//   kind     'dep' (depolarisation) or 'rep' (repolarisation)
//   back     rep only: true if it runs back toward the source (outside in)
//   until    optional: the front meets another wave here and stops
// ---------------------------------------------------------------------------
function heartWaves(p, qrs, wpw, m) {
  const q = m.qNode;
  const { pOn, tOn, tOff } = m;
  const out = [];
  const dep = (src, regions, t0, t1, extra) => out.push({ src, regions, t0, t1, kind: 'dep', ...extra });
  const rep = (src, regions, t0, t1, back = false) => out.push({ src, regions, t0, t1, kind: 'rep', back });
  const wires = (ids, t0, t1) => ids.forEach((id) => rep(id, [id], t0, t1));

  // Atria: from the sinus node, from a focus low in the atria, or from a
  // focus elsewhere in the atria. Atrial repolarisation is hidden in the QRS.
  const atrial = { sinus: 'sa', low: 'low', ectopic: 'ect' }[p];
  if (atrial) {
    if (p === 'sinus') dep('sa', ['sa'], pOn - 0.008, pOn + 0.004);
    dep(atrial, ['ra', 'la'], pOn, pOn + 0.1);
    dep('avn', ['avn'], pOn + (p === 'sinus' ? 0.045 : 0.03), q - 0.022);
    rep(atrial, ['ra', 'la'], q - 0.01, q + 0.09);
    if (p === 'sinus') rep('sa', ['sa'], q - 0.01, q);
  }
  // His bundle and bundle branches. A blocked branch conducts only a short
  // way (the picture stops it at the block mark).
  if (qrs !== 'vent') {
    dep('his', ['his'], q - 0.022, q - 0.006);
    dep('rbb', ['rbb'], q - 0.007, q + 0.016, qrs === 'rbbb' ? { until: q - 0.002 } : undefined);
    dep('lbb', ['lbb'], q - 0.007, q + 0.014, qrs === 'lbbb' ? { until: q - 0.002 } : undefined);
    wires(['avn', 'his', 'rbb', 'lbb'], tOff - 0.06, tOff - 0.03);
  }

  // Ventricular muscle.
  if (qrs === 'normal') {
    dep('lvside', ['septum'], q, q + 0.035); // septum, left side to right
    dep('endoL', ['lv'], q + 0.014, q + 0.088); // inner wall outward, base last
    dep('endoR', ['rv'], q + 0.02, q + 0.058);
    rep('endoL', ['lv'], tOn, tOff - 0.02, true); // outer wall inward
    rep('endoR', ['rv'], tOn + 0.01, tOff - 0.05, true);
    rep('lvside', ['septum'], tOn + 0.02, tOff - 0.03, true);
  } else if (qrs === 'rbbb') {
    dep('lvside', ['septum'], q, q + 0.035);
    dep('endoL', ['lv'], q + 0.014, q + 0.08);
    dep('septR', ['rv'], q + 0.045, q + 0.14); // late, slow, from the septum outward
    rep('endoL', ['lv'], tOn, tOff - 0.04, true);
    rep('lvside', ['septum'], tOn + 0.01, tOff - 0.05, true);
    rep('septR', ['rv'], tOn + 0.04, tOff); // follows the abnormal route
  } else if (qrs === 'lbbb') {
    dep('rvside', ['septum'], q, q + 0.045); // septum, right side to left
    dep('endoR', ['rv'], q + 0.015, q + 0.06);
    dep('septL', ['lv'], q + 0.035, q + 0.15); // slow, from the septum outward
    rep('rvside', ['septum'], tOn, tOn + 0.12);
    rep('endoR', ['rv'], tOn, tOn + 0.13, true);
    rep('septL', ['lv'], tOn + 0.03, tOff);
  } else if (qrs === 'vent') {
    dep('focus', ['lv', 'septum', 'rv'], q, q + 0.16); // spreads out from the focus near the apex
    rep('focus', ['lv', 'septum', 'rv'], tOn, tOff);
  }

  // Pre-excitation: the accessory pathway, then slow spread from where it
  // enters the ventricle until the normal wave arrives through the wiring.
  if (wpw?.degree > 0) {
    const left = wpw.side === 'left';
    const path = left ? 'pathL' : 'pathR';
    dep(path, [path], m.qOn - 0.012, m.qOn);
    dep(left ? 'viaL' : 'viaR', [left ? 'lv' : 'rv'], m.qOn, m.qOn + 0.11, { until: q + 0.03 });
    wires([path], tOff - 0.06, tOff - 0.03);
  }
  return out;
}

export const NORMAL_BEAT = buildBeat();

export function vectorAt(beat, t) {
  let out = [0, 0, 0];
  for (const c of beat.components) out = add(out, scale(c.v, weight(c, t)));
  return out;
}

export function phaseAt(beat, t) {
  const m = beat.marks;
  if (m.pOn !== null) {
    if (t < m.pOn) return 'Resting: no vector';
    // With pre-excitation the QRS can start before the P wave has finished.
    if (t < Math.min(m.pOn + 0.1, m.qOn)) return 'P wave: the atria are depolarising';
    if (t < m.qOn) return 'PR segment: the signal is held up in the AV node, no vector';
  } else if (t < m.qOn) return 'Resting: no vector';
  if (t < m.qOff) return 'QRS: the ventricles are depolarising';
  if (t < m.tOn) return 'ST segment: the ventricles are all depolarised';
  if (t < m.tOff) return 'T wave: the ventricles are repolarising';
  return 'Resting: no vector';
}

// The heart picture at time t:
//   waves    every wavefront that has set off and not yet been undone:
//            { src, regions, kind, back, p (0 to 1, how far it has got), front (still moving) }
//   state    each region that is not at rest: 'depolarising' | 'depolarised' | 'repolarising'
//   progress each region's depolarisation, 0 to 1 (the furthest wave in it)
//   on, repol  the regions with a depolarising or repolarising front in them now
export function activationAt(beat, t) {
  const live = [];
  const recovered = new Set();
  for (const w of beat.activation) {
    if (t < w.t0) continue;
    const end = w.until ?? Infinity;
    const p = Math.min(1, (Math.min(t, end) - w.t0) / (w.t1 - w.t0));
    if (w.kind === 'rep' && p >= 1) {
      w.regions.forEach((r) => recovered.add(r));
      continue;
    }
    live.push({ src: w.src, regions: w.regions, kind: w.kind, back: !!w.back, p, front: p < 1 && t < end });
  }
  const waves = live.filter((w) => !w.regions.every((r) => recovered.has(r)));
  const state = {};
  const progress = {};
  for (const w of waves) {
    for (const r of w.regions) {
      if (recovered.has(r)) continue;
      if (w.kind === 'rep') state[r] = 'repolarising';
      else {
        progress[r] = Math.max(progress[r] || 0, w.p);
        if (state[r] !== 'repolarising' && (w.front || !state[r])) state[r] = w.front ? 'depolarising' : 'depolarised';
      }
    }
  }
  const pick = (s) => Object.keys(state).filter((r) => state[r] === s);
  return { waves, state, progress, on: pick('depolarising'), repol: pick('repolarising') };
}

// ---------------------------------------------------------------------------
// Mechanics: the squeeze and the valves, worked out from the activation
// waves so that an abnormal beat moves abnormally by itself. Each chamber
// starts to shorten a short delay after the depolarisation wave reaches it
// and lets go after the repolarisation wave has been through it. The valves
// follow from the ventricles: the inlet (tricuspid, mitral) shuts as soon as
// its ventricle starts to squeeze, the outlet (pulmonary, aortic) opens a
// little later once the pressure has built up, and shuts again when the
// muscle lets go; the inlet reopens a little after that.
// ---------------------------------------------------------------------------
const EMD_ATRIUM = 0.04; // electromechanical delay: wave arrives -> muscle shortens
const EMD_VENT = 0.045;
const IVR = 0.06; // isovolumic relaxation, s
const TOPUP = 0.2; // extra filling from the atrial kick, as a fraction of the stroke
const SIDES = {
  right: { vent: 'rv', atrium: 'ra', inlet: 'tricuspid', outlet: 'pulmonary' },
  left: { vent: 'lv', atrium: 'la', inlet: 'mitral', outlet: 'aortic' },
};
export const MECH_PHASES = ['Filling', 'Atrial contraction', 'Isovolumic contraction', 'Ejection', 'Isovolumic relaxation'];

const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const ramp = (t, a, b) => smooth((t - a) / (b - a));

// When waves of one kind have first covered fraction x of a region (null if
// none do). A wave stopped early by `until` only counts up to that point.
function reach(waves, kind, r, x) {
  let best = null;
  for (const w of waves) {
    if (w.kind !== kind || !w.regions.includes(r)) continue;
    const at = w.t0 + x * (w.t1 - w.t0);
    if (w.until != null && at > w.until) continue;
    if (best === null || at < best) best = at;
  }
  return best;
}

// The timetable of one beat's mechanics (worked out once per beat).
const MECH = new WeakMap();
function mechTimes(beat) {
  let m = MECH.get(beat);
  if (m) return m;
  const W = beat.activation;
  const dur = beat.duration;
  m = { atria: {}, sides: {} };
  for (const r of ['ra', 'la']) {
    const d0 = reach(W, 'dep', r, 0.02);
    if (d0 === null) {
      m.atria[r] = null;
      continue;
    }
    const d1 = reach(W, 'dep', r, 0.98) ?? d0 + 0.08;
    const up0 = d0 + EMD_ATRIUM;
    const up1 = d1 + EMD_ATRIUM + 0.03;
    const r0 = reach(W, 'rep', r, 0.02) ?? up1;
    const down0 = Math.max(up1, r0 + 0.02);
    m.atria[r] = { up0, up1, down0, down1: down0 + 0.09 };
  }
  for (const [side, S] of Object.entries(SIDES)) {
    const r = S.vent;
    const d0 = reach(W, 'dep', r, 0.02);
    const d1 = reach(W, 'dep', r, 0.98) ?? Math.max(...W.filter((w) => w.kind === 'dep' && w.regions.includes(r)).map((w) => w.until ?? w.t1));
    const r0 = reach(W, 'rep', r, 0.02);
    const r1 = Math.max(reach(W, 'rep', r, 0.98), reach(W, 'rep', 'septum', 0.98) ?? 0);
    const inletShut = d0 + EMD_VENT; // the squeeze starts
    const outletOpen = inletShut + 0.03 + 0.3 * (d1 - d0); // pressure built up (longer if activation is slow)
    const outletShut = Math.max(r1 + 0.015, outletOpen + 0.12); // the muscle lets go: end of the T wave
    const inletOpen = outletShut + IVR;
    m.sides[side] = {
      ...S,
      inletShut,
      outletOpen,
      outletShut,
      inletOpen,
      fillEnd: Math.min(inletOpen + 0.12, Math.max(inletOpen + 0.03, dur - 0.005)),
      up1: Math.max(d1 + EMD_VENT + 0.04, outletOpen + 0.02),
      down0: Math.max(d1 + EMD_VENT + 0.04, r0 + 0.04),
    };
  }
  MECH.set(beat, m);
  return m;
}

const atrialSqueeze = (a, t) => (a ? ramp(t, a.up0, a.up1) * (1 - ramp(t, a.down0, a.down1)) : 0);

// How much of the stroke one ventricle has pumped out at time t: topped up
// by the atrial kick while the inlet is open, then pumped out quickly at
// first and more slowly later, held while all the valves are shut, then
// refilled quickly once the inlet reopens (and level until the next kick).
function emptiedAt(s, a, t) {
  if (t < s.outletShut) {
    const top = a ? TOPUP * ramp(Math.min(t, s.inletShut), a.up0, a.up1) : 0;
    const u = Math.max(0, (t - s.outletOpen) / (s.outletShut - s.outletOpen));
    const ej = u > 0 ? (1 - (1 - u) ** 4) * smooth(Math.min(1, u / 0.08)) : 0;
    return -top + (1 + top) * ej;
  }
  if (t < s.inletOpen) return 1;
  return 1 - (1 - (1 - Math.min(1, (t - s.inletOpen) / (s.fillEnd - s.inletOpen))) ** 2.5);
}

// The heart's mechanics at time t:
//   contraction  ra, la, rv, lv: how hard each chamber is squeezing, 0 (relaxed) to 1
//   emptied      rv, lv: how much of the stroke has been pumped out, 0 (relaxed and
//                full) to 1 (end of ejection); slightly negative after the atrial kick
//   valves       tricuspid, mitral, pulmonary, aortic: 'open' or 'closed'
//   opening      the same valves, 0 (shut) to 1 (open), with quick snaps between
//   flow         the same valves, 0 to 1: how fast blood is going through
//   sides        right, left: the phase each ventricle is in
//   phase        one name for the whole heart (the busier side wins), from
//                MECH_PHASES
export function mechanicsAt(beat, t) {
  const m = mechTimes(beat);
  const contraction = {};
  const emptied = {};
  const valves = {};
  const opening = {};
  const flow = {};
  const sides = {};
  for (const r of ['ra', 'la']) contraction[r] = atrialSqueeze(m.atria[r], t);
  for (const [side, s] of Object.entries(m.sides)) {
    const a = m.atria[s.atrium];
    contraction[s.vent] = ramp(t, s.inletShut, s.up1) * (1 - ramp(t, s.down0, s.inletOpen));
    const e = emptiedAt(s, a, t);
    emptied[s.vent] = e;
    // Flow through each valve, 0 to 1, from how fast the volume is changing.
    const rate = (e - emptiedAt(s, a, Math.max(0, t - 0.005))) / 0.005;
    const inShut = t >= s.inletShut && t < s.inletOpen;
    const outOpen = t >= s.outletOpen && t < s.outletShut;
    valves[s.inlet] = inShut ? 'closed' : 'open';
    valves[s.outlet] = outOpen ? 'open' : 'closed';
    opening[s.inlet] = t < s.inletOpen ? 1 - ramp(t, s.inletShut - 0.004, s.inletShut + 0.008) : ramp(t, s.inletOpen, s.inletOpen + 0.03);
    opening[s.outlet] = t < s.outletShut ? ramp(t, s.outletOpen, s.outletOpen + 0.015) : 1 - ramp(t, s.outletShut - 0.008, s.outletShut + 0.004);
    flow[s.inlet] = opening[s.inlet] * Math.min(1, Math.max(0, -rate / 4));
    flow[s.outlet] = opening[s.outlet] * Math.min(1, Math.max(0, rate / 6));
    sides[side] = outOpen
      ? 'Ejection'
      : inShut
        ? t < s.outletOpen
          ? 'Isovolumic contraction'
          : 'Isovolumic relaxation'
        : t < s.inletShut && contraction[s.atrium] > 0.05
          ? 'Atrial contraction'
          : 'Filling';
  }
  const busy = ['Ejection', 'Isovolumic contraction', 'Isovolumic relaxation', 'Atrial contraction', 'Filling'];
  const phase = busy.find((p) => p === sides.left || p === sides.right);
  return { contraction, emptied, valves, opening, flow, sides, phase };
}

// Sample one beat. Returns { t: number[], v: [x,y,z][], marks }. The marks
// travel with the samples so a figure that is handed only samples can still
// find the P wave, QRS and T wave (the enlarged lead uses them to zoom).
export function sampleBeat(beat, dt = 0.002) {
  const t = [];
  const v = [];
  for (let s = 0; s <= beat.duration + 1e-9; s += dt) {
    t.push(s);
    v.push(vectorAt(beat, s));
  }
  return { t, v, marks: beat.marks };
}

// What one camera sees.
export const traceFor = (samples, dir) => samples.v.map((v) => dot(v, dir));

// Net QRS arrow (area under each component), used for the axis.
export function qrsNet(beat) {
  let out = [0, 0, 0];
  for (const c of beat.components) if (c.part === 'QRS') out = add(out, scale(c.v, 's1' in c ? (c.s1 + c.s2) / 2 : c.sigma));
  return out;
}
export function frontalAxis(beat) {
  const n = qrsNet(beat);
  return (Math.atan2(n[1], n[0]) * 180) / Math.PI;
}
export function classifyAxis(d) {
  if (d >= -30 && d <= 90) return 'normal';
  if (d >= -90 && d < -30) return 'left';
  if (d > 90) return 'right';
  return 'extreme';
}

// ---------------------------------------------------------------------------
// Rhythm strips. An event is one atrial and/or one ventricular activation:
//   tA  : start of atrial activation (null = none)     p   : P wave type
//   tV  : time the ventricles fire (null = none)       qrs : 'normal' | 'vent' | 'paced'
//   link: how the two are related, for the ladder diagram
//         'av' conducted down, 'blocked' atrial beat not conducted,
//         'j' starts in the AV junction, 'v' starts in the ventricle, 'af'
//   below: with 'blocked', the impulse is stopped below the AV node (in
//         the bundle of His or the bundle branches), as in Mobitz type II
//   vopts: options for this beat's ventricularComplex (instead of the strip's)
//   comps: this beat's own components, timed from tV (used as they are)
//   adapt: false to keep this beat's QT whatever the rate
//   pace : 'atrial' for a pacing spike just before the P wave
// The P wave follows the potassium option of the beat (flat with 2, gone with 3).
//
// The QT follows the rate: the time from the QRS to the end of the T wave
// is scaled by sqrt(RR / 0.8), held between 0.75 and 1.15, where RR is the
// gap from the QRS before (or, for the first QRS, to the one after); see
// rateAdapt below.
//
// Strip-wide options: fwaves (fibrillating atria), flutter ({ start, cycle,
// amp }: a continuous sawtooth), vf ({ seed }: ventricular fibrillation).
// Returns { t, v }, plus `spikes` (times of pacing spikes) if there are any.
// ---------------------------------------------------------------------------
export const qtFactor = (rr) => clamp(Math.sqrt(rr / 0.8), 0.75, 1.15);

// The end of the T wave moves to f times its time; the T wave itself
// narrows only by sqrt(f), so most of the change falls on the ST segment
// (as it does in life). The ST shift and the U wave move with the T's end.
function rateAdapt(comps, f) {
  if (f === 1) return comps;
  const g = Math.sqrt(f);
  const T = comps.find((c) => c.part === 'T' && 's1' in c);
  if (!T) return comps;
  const end = T.t + T_K * T.s2;
  const peak = f * end - T_K * T.s2 * g; // new peak, so that the T ends at f * end
  const dPeak = peak - T.t;
  const dEnd = (f - 1) * end;
  return comps.map((c) => {
    if (c.part === 'ST' && 't0' in c) return { ...c, t1: Math.max(c.t0 + 0.02, c.t1 + dEnd), e1: c.e1 * g };
    if (c.part === 'T' && 's1' in c) return { ...c, t: peak, s1: c.s1 * g, s2: c.s2 * g };
    if (c.part === 'T') return { ...c, t: c.t + dPeak, sigma: c.sigma * g };
    if (c.part === 'U') return { ...c, t: c.t + dEnd, sigma: c.sigma * g };
    return c;
  });
}

// A small seeded random number generator (mulberry32), so that "random"
// strips are the same every time.
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Atrial flutter: one turn of the circuit per cycle. In lead II the wave
// drifts down, drops more steeply and comes back up quickly, with no flat
// baseline anywhere (a negative sawtooth). Unit height, mean zero.
const FLUTTER_SHAPE = [
  [0, 0.35],
  [0.6, -0.15],
  [0.76, -1],
  [1, 0.35],
];
const FLUTTER_MEAN = (() => {
  let s = 0;
  for (let i = 0; i < 1000; i++) s += flutterRaw(i / 1000);
  return s / 1000;
})();
function flutterRaw(u) {
  for (let i = 1; i < FLUTTER_SHAPE.length; i++) {
    const [u1, y1] = FLUTTER_SHAPE[i];
    const [u0, y0] = FLUTTER_SHAPE[i - 1];
    if (u <= u1) {
      const f = (u - u0) / (u1 - u0);
      return y0 + (y1 - y0) * (f * f * (3 - 2 * f)); // smooth at the corners
    }
  }
  return FLUTTER_SHAPE[0][1];
}
// Positive along this arrow is upward in II, III and aVF and downward in V1.
const FLUTTER_DIR = scale([0.03, 1, -0.3], 1 / 0.881);

// Ventricular fibrillation: an irregular wobble, 4 to 8 a second, whose size
// and direction drift. Built from a few slow random curves, so it is the
// same for the same seed.
function vfWave(t, seed) {
  const rnd = seeded(seed);
  const slow = (n) => {
    const parts = Array.from({ length: n }, () => [0.15 + 0.7 * rnd(), 2 * Math.PI * rnd()]);
    return (s) => parts.reduce((a, [f, ph]) => a + Math.sin(2 * Math.PI * f * s + ph), 0) / n;
  };
  const freq = slow(3);
  const size = slow(3);
  const turn = slow(2);
  const tilt = slow(2);
  const ph2 = 2 * Math.PI * rnd();
  let phase = 0;
  return t.map((s, i) => {
    const dt = i ? s - t[i - 1] : 0;
    phase += 2 * Math.PI * (6 + 2.2 * freq(s)) * dt; // 4 to 8 a second
    const a = 0.26 + 0.16 * size(s);
    const w = Math.sin(phase) + 0.25 * Math.sin(2 * phase + ph2);
    const th = 1.2 + 1.3 * turn(s);
    return scale([Math.cos(th), Math.sin(th), 0.6 * tilt(s)], a * w);
  });
}

// Fibrillation waves: one wave whose rate wanders between about 5.5 and 9
// a second and whose size swells and shrinks, plus a small faster ripple,
// so no two waves are quite alike. FIB_DIR: largest toward V1, then II, III
// and aVF.
const FIB_DIR = [0.005, 0.03, 0.04];
function fibWave(t) {
  const phase = 2 * Math.PI * 7.2 * t + 1.6 * Math.sin(2 * Math.PI * 0.83 * t) + 0.9 * Math.sin(2 * Math.PI * 1.9 * t + 1);
  const size = 0.75 + 0.15 * Math.sin(2 * Math.PI * 0.47 * t + 0.4) + 0.1 * Math.sin(2 * Math.PI * 1.3 * t + 2.2);
  return 1.9 * (size * Math.sin(phase) + 0.25 * Math.sin(2 * Math.PI * 9.1 * t + 2));
}

export function buildStrip(events, duration, { dt = 0.004, fwaves = false, vopts = {}, flutter = null, vf = null } = {}) {
  const n = Math.round(duration / dt) + 1;
  const t = Array.from({ length: n }, (_, i) => i * dt);
  const v = t.map(() => [0, 0, 0]);
  const put = (comps) => {
    for (const c of comps) {
      const [a, b] = span(c);
      for (let i = Math.max(0, Math.ceil(a / dt)); i < n && i * dt <= b; i++) {
        const w = weight(c, i * dt);
        v[i][0] += w * c.v[0];
        v[i][1] += w * c.v[1];
        v[i][2] += w * c.v[2];
      }
    }
  };
  const tVs = events
    .filter((e) => e.tV != null)
    .map((e) => e.tV)
    .sort((a, b) => a - b);
  const rrOf = (tv) => {
    const i = tVs.indexOf(tv);
    if (i > 0) return tv - tVs[i - 1];
    return tVs.length > 1 ? tVs[1] - tVs[0] : 0.8;
  };
  const cache = new Map();
  const factor = (e) => (e.adapt === false ? 1 : +qtFactor(rrOf(e.tV)).toFixed(3));
  const complex = (e) => {
    const o = e.vopts ? { ...vopts, ...e.vopts } : e.qrs === 'vent' ? { qrs: 'vent' } : e.qrs === 'paced' ? { paced: true } : vopts;
    const f = factor(e);
    const key = `${JSON.stringify(o)}|${f}`;
    if (!cache.has(key)) cache.set(key, rateAdapt(ventricularComplex(o).comps, f));
    return cache.get(key);
  };
  const spikes = [];
  for (const e of events) {
    if (e.tA != null && e.p) {
      put(shift(pWave(e.p, ({ ...vopts, ...e.vopts }).potassium || 0), e.tA));
      if (e.pace === 'atrial') {
        put([{ ...SPIKE, t: e.tA - 0.006 }]);
        spikes.push(+(e.tA - 0.006).toFixed(4));
      }
    }
    if (e.tV == null) continue;
    const comps = e.comps ? rateAdapt(e.comps, factor(e)) : complex(e);
    put(shift(comps, e.tV));
    for (const c of comps) if (c.part === 'spike') spikes.push(+(e.tV + c.t).toFixed(4));
  }
  if (fwaves) {
    // Fibrillating atria: a fine, irregular wobble instead of P waves, 6 to 9
    // waves a second whose size and spacing keep changing. About 0.03 to
    // 0.07 mV in II, a little more in V1: well under the T wave, and with no
    // regular saw-tooth.
    for (let i = 0; i < n; i++) v[i] = add(v[i], scale(FIB_DIR, fibWave(t[i])));
  }
  if (flutter) {
    const { start = 0, cycle = 0.2, amp = 0.15 } = flutter;
    for (let i = 0; i < n; i++) {
      const u = ((((t[i] - start) / cycle) % 1) + 1) % 1;
      v[i] = add(v[i], scale(FLUTTER_DIR, amp * (flutterRaw(u) - FLUTTER_MEAN)));
    }
  }
  if (vf) {
    const w = vfWave(t, vf.seed ?? 7);
    for (let i = 0; i < n; i++) v[i] = add(v[i], w[i]);
  }
  const out = { t, v };
  if (spikes.length) out.spikes = spikes.sort((a, b) => a - b);
  return out;
}

const every = (start, step, end, fn) => {
  const out = [];
  for (let t = start; t < end; t += step) out.push(fn(+t.toFixed(3)));
  return out;
};
const sinusBeat = (t) => ({ tA: t, p: 'sinus', tV: t + 0.16, link: 'av' });
const AF_GAPS = [0.48, 0.4, 0.66, 0.44, 0.58, 0.72, 0.42, 0.5, 0.62, 0.46, 0.54, 0.4, 0.6, 0.5];

// AV block timings (s).
const AV1_PR = 0.28; // first-degree: long and constant
const AV2_CYCLE = 0.8; // atrial (sinus) cycle in second-degree block, 75 a minute
const WENCKEBACH_PR = [0.16, 0.26, 0.31]; // lengthens by less each time, then a P is dropped
// Second-degree block in groups of four P waves: three conducted with the
// given PR intervals, then one not conducted. In Mobitz type II the block is
// usually below the AV node (`below` tells the ladder diagram to draw it there).
function avGroups(d, prs, below) {
  const out = [];
  for (let i = 0, t = 0.15; t < d; i++, t = +(t + AV2_CYCLE).toFixed(3)) {
    const k = i % (prs.length + 1);
    if (k < prs.length) out.push({ tA: t, p: 'sinus', tV: +(t + prs[k]).toFixed(3), link: 'av' });
    else out.push({ tA: t, p: 'sinus', tV: null, link: 'blocked', ...(below ? { below: true } : {}) });
  }
  return out;
}

export const RHYTHMS = {
  sinus: {
    label: 'Sinus rhythm',
    site: 'sa',
    origin: 'sinus',
    make: (d) => ({ events: every(0.3, 0.86, d, sinusBeat) }),
    read: ['Present, upright in II, all the same shape.', 'One P before every QRS, with the same PR interval each time.', 'Narrow.'],
  },
  pac: {
    label: 'Sinus rhythm with one premature atrial beat',
    site: 'atrium',
    origin: 'sinus',
    make: (d) => ({
      events: [
        ...[0.3, 1.16, 2.02].map(sinusBeat),
        { tA: 2.57, p: 'ectopic', tV: 2.72, link: 'av' },
        ...every(3.43, 0.86, d, sinusBeat),
      ],
    }),
    read: [
      'The fourth P comes early and has a different shape: it started somewhere else in the atria.',
      'It is still followed by a QRS, so it was conducted normally.',
      'Narrow, because the ventricles were still activated through the normal conduction system.',
    ],
  },
  lowAtrial: {
    label: 'Low atrial rhythm',
    site: 'lowatrium',
    origin: 'atrial',
    // Same rate and PR as sinus rhythm, so that only the P wave differs.
    make: (d) => ({ events: every(0.3, 0.86, d, (t) => ({ tA: t, p: 'low', tV: t + 0.16, link: 'av' })) }),
    read: [
      'Present but upside down in II: the atria are being activated from the bottom up.',
      'One P before every QRS, with a PR interval of at least 120 ms (by convention, the cut-off between low atrial and junctional).',
      'Narrow.',
    ],
  },
  af: {
    label: 'Atrial fibrillation',
    site: 'af',
    origin: 'atrial',
    make: (d) => {
      const events = [];
      let t = 0.3;
      for (let i = 0; t < d; i++) {
        events.push({ tA: null, tV: t, link: 'af' });
        t += AF_GAPS[i % AF_GAPS.length];
      }
      return { events, fwaves: true };
    },
    read: [
      'None. The baseline wobbles finely instead.',
      'There is no P to relate to. The QRS complexes come at completely irregular intervals.',
      'Narrow.',
    ],
  },
  juncHidden: {
    label: 'Junctional rhythm, P hidden',
    site: 'junction',
    origin: 'junction',
    make: (d) => ({ events: every(0.5, 1.15, d, (t) => ({ tA: t, p: 'low', tV: t, link: 'j' })) }),
    read: [
      'None visible. The atria fire at the same moment as the ventricles, so the P is buried in the QRS.',
      'No P before the QRS. The rhythm is regular and slow (about 50 a minute).',
      'Narrow.',
    ],
  },
  juncAfter: {
    label: 'Junctional rhythm, P after the QRS',
    site: 'junction',
    origin: 'junction',
    make: (d) => ({ events: every(0.5, 1.15, d, (t) => ({ tA: t + 0.11, p: 'low', tV: t, link: 'j' })) }),
    read: [
      'Present, but upside down in II and sitting just after each QRS.',
      'The P follows the QRS instead of leading it: the impulse reached the ventricles first.',
      'Narrow.',
    ],
  },
  pvc: {
    label: 'Sinus rhythm with one premature ventricular beat',
    site: 'ventricle',
    origin: 'sinus',
    make: (d) => ({
      events: [
        ...[0.3, 1.16, 2.02].map(sinusBeat),
        // Timed so the next sinus P lands just after the wide QRS, where it can be seen.
        { tA: null, tV: 2.72, qrs: 'vent', link: 'v' },
        { tA: 2.88, p: 'sinus', tV: null, link: 'blocked' },
        ...every(3.74, 0.86, d, sinusBeat),
      ],
    }),
    read: [
      'Normal sinus P waves throughout. The sinus node is not disturbed by the premature beat.',
      'The premature beat has no P in front of it.',
      'The premature beat is wide and looks nothing like the others: it spread through muscle, not the conduction system.',
    ],
  },
  // AV block. The atria keep sinus time throughout; only the route through
  // the AV junction changes. PR = tV - tA (the QRS starts as the impulse
  // reaches the ventricles).
  firstDegree: {
    label: 'First-degree AV block',
    site: 'sa',
    origin: 'sinus',
    make: (d) => ({ events: every(0.2, 0.86, d, (t) => ({ tA: t, p: 'sinus', tV: t + AV1_PR, link: 'av' })) }),
    read: [
      'Present, upright in II, all the same shape.',
      'One P before every QRS, and a QRS after every P. The PR interval is the same every beat but long: 280 ms, seven small squares.',
      'Narrow.',
    ],
  },
  mobitz1: {
    label: 'Second-degree AV block, Mobitz type I',
    site: 'sa',
    origin: 'sinus',
    make: (d) => ({ events: avGroups(d, WENCKEBACH_PR, false) }),
    read: [
      'Present, upright in II, and regular.',
      'The PR interval lengthens beat by beat (160, 260, then 310 ms) until a P wave is not followed by a QRS complex. After the gap the PR is short again and the cycle repeats.',
      'Narrow.',
    ],
  },
  mobitz2: {
    label: 'Second-degree AV block, Mobitz type II',
    site: 'sa',
    origin: 'sinus',
    make: (d) => ({ events: avGroups(d, [0.16, 0.16, 0.16], true) }),
    read: [
      'Present, upright in II, and regular.',
      'The PR interval is the same every beat (160 ms), but now and then a P wave is suddenly not followed by a QRS complex.',
      'Narrow here. In practice Mobitz type II often comes with a wide QRS complex from bundle branch block, because the block is below the AV node.',
    ],
  },
  chb: {
    label: 'Complete heart block with ventricular escape',
    site: 'ventricle',
    origin: 'both',
    make: (d) => ({
      events: [
        // Atrial and ventricular rates chosen far from 2:1, so the P-to-QRS
        // distance visibly changes from beat to beat (it is not 2:1 block).
        ...every(0.2, 0.7, d, (t) => ({ tA: t, p: 'sinus', tV: null, link: 'blocked' })),
        ...every(0.55, 1.55, d, (t) => ({ tA: null, tV: t, qrs: 'vent', link: 'v' })),
      ],
    }),
    read: [
      'Present, upright and regular, at about 85 a minute.',
      'None. The P waves march through at their own rate and the QRS complexes at theirs. The PR interval is different every beat.',
      'Wide, and slow (about 40 a minute): the ventricles are running on their own backup pacemaker.',
    ],
  },
  vt: {
    label: 'Ventricular tachycardia',
    site: 'ventricle',
    origin: 'ventricle',
    make: (d) => ({
      events: [
        ...every(0.3, 0.8, d, (t) => ({ tA: t, p: 'sinus', tV: null, link: 'blocked' })),
        ...every(0.2, 0.36, d - 0.2, (t) => ({ tA: null, tV: t, qrs: 'vent', link: 'v' })),
      ],
    }),
    read: [
      'Not reliably visible. They are still there but lost among the big complexes.',
      'None. Where a P wave can be made out, it keeps its own slower time, unrelated to the QRS complexes.',
      'Wide, fast (about 170 a minute) and regular. A regular, fast, wide-QRS rhythm is treated as ventricular tachycardia until proven otherwise.',
    ],
  },
  // Atrial flutter: a circuit in the right atrium, about 300 turns a minute.
  // The AV node passes every second (or fourth) one. tA marks each turn for
  // the ladder diagram; the waves themselves are the strip's `flutter`.
  flutter: {
    label: 'Atrial flutter',
    site: 'atrium',
    origin: 'atrial',
    make: (d) => flutterEvents(d, 2),
    read: [
      'No separate P waves. The baseline is a continuous sawtooth of flutter waves, about 300 a minute, best seen in II, III and aVF, where they point downward.',
      'Every second flutter wave is conducted, so the ventricles are regular at about 150 a minute. A regular narrow rhythm at 150 a minute should make you look for flutter waves.',
      'Narrow.',
    ],
  },
  flutter4: {
    label: 'Atrial flutter with 4:1 conduction',
    site: 'atrium',
    origin: 'atrial',
    make: (d) => flutterEvents(d, 4),
    read: [
      'No separate P waves. The baseline is a continuous sawtooth of flutter waves, about 300 a minute, pointing downward in II, with no flat stretch between them.',
      'Every fourth flutter wave is conducted, so the ventricles are regular at about 75 a minute, with three or four flutter waves between QRS complexes.',
      'Narrow.',
    ],
  },
  // A re-entry circuit in or next to the AV node: each turn sends the
  // impulse down to the ventricles and back up to the atria at once.
  svt: {
    label: 'Regular narrow tachycardia (SVT)',
    site: 'junction',
    origin: 'junction',
    // The retrograde P's tip falls 78 ms after the QRS starts, at the very end
    // of the QRS: a small extra S wave in II, III and aVF and a small extra
    // r wave in V1.
    make: (d) => ({ events: every(0.25, 1 / 3, d, (t) => ({ tA: +(t + 0.054).toFixed(3), p: 'retro', tV: t, link: 'j' })) }),
    read: [
      'No P wave in front of the QRS. A small inverted P wave sits at the very end of each QRS: a notch that looks like a small S wave in II, III and aVF (and a small extra r wave in V1). The atria are activated backwards, from the AV junction.',
      'Each P follows its QRS at the same short distance. The rhythm is fast (about 180 a minute) and perfectly regular.',
      'Narrow: the ventricles are activated through the normal conduction system.',
    ],
  },
  // Ventricular fibrillation: no organised activity, so no events and no ladder.
  vf: {
    label: 'Ventricular fibrillation',
    site: 'ventricle',
    origin: 'ventricle',
    make: () => ({ events: [], vf: { seed: 11 }, organised: false }),
    read: [
      'None.',
      'There are no QRS complexes either: only an irregular wavering line that changes in size and speed from moment to moment.',
      'No QRS complexes. The ventricles are quivering, not contracting, and there is no pulse: this is cardiac arrest.',
    ],
  },
  torsades: {
    label: 'Torsades de pointes',
    site: 'ventricle',
    origin: 'ventricle',
    make: (d) => torsadesEvents(d),
    read: [
      'Present before the run: sinus P waves, each followed by a QRS with a very long QT (about 580 ms).',
      'A premature ventricular beat lands on the T wave of the last sinus beat and sets off the run, which has no P waves.',
      'Wide and fast (about 220 a minute). Their size swells and shrinks and they twist from pointing up to pointing down around the baseline every few beats.',
    ],
  },
  // Used by other chapters; not in the chapter 4 menu.
  afWpw: {
    label: 'Atrial fibrillation with an accessory pathway',
    site: 'af',
    origin: 'atrial',
    menu: false,
    make: (d) => preexcitedAfEvents(d),
    read: [
      'None. The baseline wobbles finely, but it is hard to see between such fast beats.',
      'No P to relate to. The QRS complexes are very fast (about 220 a minute on average, some less than 250 ms apart) and completely irregular.',
      'Wide, and the width and the slurred start (the delta wave) change from beat to beat: each impulse gets to the ventricles partly through the accessory pathway, which does not slow it down.',
    ],
  },
  // The sine wave of a very high potassium level: slow, wide, blunt swings
  // with no P waves, each a little different from the last.
  sineWave: {
    label: 'Sine wave (very high potassium)',
    site: 'ventricle',
    origin: 'ventricle',
    menu: false,
    make: (d) => sineWaveEvents(d),
    read: [
      'None.',
      'Slow (about 45 a minute) and nearly regular; the spacing, height and width of the swings change slightly from beat to beat.',
      'No separate QRS complex and T wave: each beat is one wide, blunt, lopsided swing up and a broader one down. Cardiac arrest is close.',
    ],
  },
  pacedAtrial: {
    label: 'Atrial paced rhythm',
    site: 'atrium',
    origin: 'atrial',
    menu: false,
    make: (d) => ({ events: every(0.25, 60 / 70, d, (t) => ({ tA: t, p: 'sinus', tV: +(t + 0.18).toFixed(3), link: 'av', pace: 'atrial' })) }),
    read: [
      'Present: each one follows a narrow pacing spike at once.',
      'Every P wave is followed by a normal QRS complex after the same PR interval. The rhythm is regular at 70 a minute, the rate the pacemaker is set to.',
      'Narrow: the impulse goes down the normal conduction system from the atria.',
    ],
  },
  paced: {
    label: 'Paced rhythm',
    site: 'ventricle',
    origin: 'ventricle',
    menu: false,
    make: (d) => ({ events: every(0.3, 60 / 70, d, (t) => ({ tA: null, tV: t, qrs: 'paced', link: 'v' })) }),
    read: [
      'None in front of the beats: each beat starts with a narrow pacing spike instead.',
      'Every QRS follows a spike at once. The rhythm is regular at 70 a minute, the rate the pacemaker is set to.',
      'Wide, shaped like left bundle branch block: the pacing wire is in the right ventricle, which fires first, and the left ventricle is activated late, through muscle.',
    ],
  },
};

// Sine wave: beats about 1.33 s apart (1.25 to 1.42), each with its own
// small changes of height, width and downswing.
function sineWaveEvents(d) {
  const rnd = seeded(3);
  const events = [];
  for (let t = 0.1; t < d; ) {
    const sine = { amp: +(0.9 + 0.2 * rnd()).toFixed(3), width: +(0.93 + 0.14 * rnd()).toFixed(3), lobe2: +(0.85 + 0.3 * rnd()).toFixed(3) };
    events.push({ tA: null, tV: +t.toFixed(3), link: 'v', vopts: { potassium: 4, sine }, adapt: false });
    t += 1.25 + 0.17 * rnd();
  }
  return { events };
}

// Atrial flutter at 300 a minute with n:1 conduction (n = 2 or 4).
function flutterEvents(d, n) {
  const cycle = 0.2;
  const start = 0.1;
  const events = [];
  for (let i = 0, t = start; t < d; i++, t = +(start + i * cycle).toFixed(3)) {
    // The T wave is drawn low, so that it does not add bumps among the
    // flutter waves (in life it is mostly lost in them).
    if (i % n === 0) events.push({ tA: t, tV: +(t + 0.22).toFixed(3), link: 'av', vopts: { tScale: 0.2 } });
    else events.push({ tA: t, tV: null, link: 'blocked' });
  }
  return { events, flutter: { start, cycle, amp: 0.25 } };
}

// Torsades de pointes: three sinus beats with a very long QT, a premature
// ventricular beat on the last T wave, then a run of wide beats at about
// 220 a minute whose arrow turns slowly, so that in any one lead they swell,
// shrink, pass through the baseline and come back the other way up.
const TDP_QT = 0.58;
function torsadesComplex(k) {
  const th = (Math.PI * (k + 0.5)) / 7;
  const v = add(scale([0.35, 1.0, 0.25], 1.1 * Math.cos(th)), scale([0.9, -0.3, -0.5], 0.5 * Math.sin(th)));
  return [
    { ...G(0.06, 0.03, v), part: 'QRS' },
    { ...G(0.17, 0.035, scale(v, -0.7)), part: 'QRS' },
  ];
}
function torsadesEvents(d) {
  const events = [0.2, 1.2, 2.2].map((t) => ({ tA: t, p: 'sinus', tV: +(t + 0.16).toFixed(3), link: 'av', vopts: { qt: TDP_QT }, adapt: false }));
  const last = events[events.length - 1].tV;
  const pvc = +(last + 0.47).toFixed(3); // on the T wave of the last sinus beat
  events.push({ tA: null, tV: pvc, qrs: 'vent', link: 'v' });
  for (let k = 0, t = pvc + 0.3; t < d; k++, t = +(pvc + 0.3 + k * (60 / 220)).toFixed(3)) {
    events.push({ tA: null, tV: t, link: 'v', comps: torsadesComplex(k) });
  }
  return { events };
}

// Atrial fibrillation with an accessory pathway: impulses reach the
// ventricles very fast and irregularly, each partly through the pathway, so
// the width and the delta wave vary from beat to beat. preexcitedComplex
// gives one such beat (degree 0..1, how much goes through the pathway).
export function preexcitedComplex(degree) {
  // Spread cell to cell through muscle: later, broader and lower.
  const later = 1 + 0.1 * degree;
  const broader = 1 + 1.6 * degree;
  return ventricularComplex({ wpw: { side: 'left', degree } }).comps.map((c) =>
    c.part !== 'QRS'
      ? c
      : 's1' in c
        ? { ...c, t: c.t * later, s1: c.s1 * broader, s2: c.s2 * broader, v: scale(c.v, 1 / (1 + 0.5 * degree)) }
        : { ...c, t: c.t * later, sigma: c.sigma * broader, v: scale(c.v, 1 / (1 + 0.5 * degree)) },
  );
}
function preexcitedAfEvents(d) {
  const rnd = seeded(5);
  const events = [];
  for (let t = 0.3; t < d; ) {
    const degree = +(0.35 + 0.55 * rnd()).toFixed(2);
    events.push({ tA: null, tV: +t.toFixed(3), link: 'af', degree, comps: preexcitedComplex(degree) });
    t += 0.18 + 0.19 * rnd();
  }
  return { events, fwaves: true };
}

// The order of the chapter 4 rhythm menu: the slow and conduction rhythms,
// then the fast ones together. Rhythms with `menu: false` are left out.
export const RHYTHM_MENU = [
  'sinus',
  'pac',
  'lowAtrial',
  'juncHidden',
  'juncAfter',
  'pvc',
  'firstDegree',
  'mobitz1',
  'mobitz2',
  'chb',
  'af',
  'flutter',
  'flutter4',
  'svt',
  'vt',
  'torsades',
  'vf',
].filter((k) => RHYTHMS[k] && RHYTHMS[k].menu !== false);

// Any rhythm by key, ready to draw:
//   { key, label, events, fwaves, organised, samples }
// `organised` is false when there is nothing for a ladder diagram to show
// (ventricular fibrillation). samples is buildStrip's result.
export function buildRhythm(key, duration = 6, { dt = 0.004 } = {}) {
  const R = RHYTHMS[key];
  if (!R) throw new Error(`Unknown rhythm: ${key}`);
  const made = R.make(duration);
  const { events, fwaves = false, flutter = null, vf = null, organised = true } = made;
  const samples = buildStrip(events, duration, { dt, fwaves, flutter, vf });
  return { key, label: R.label, events, fwaves, organised, samples };
}
