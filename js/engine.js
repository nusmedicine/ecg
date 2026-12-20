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
// fades in time. Two shapes: a Gaussian bump {t, sigma, v} and a plateau
// {t0, t1, e0, e1, v} with soft edges (used for ST shifts).
// ---------------------------------------------------------------------------
const G = (t, sigma, v) => ({ t, sigma, v });
const sig = (x) => 1 / (1 + Math.exp(-x));
const weight = (c, t) =>
  't0' in c ? sig((t - c.t0) / c.e0) * sig((c.t1 - t) / c.e1) : Math.exp(-((t - c.t) ** 2) / (2 * c.sigma ** 2));
const span = (c) => ('t0' in c ? [c.t0 - 6 * c.e0, c.t1 + 6 * c.e1] : [c.t - 4 * c.sigma, c.t + 4 * c.sigma]);
const shift = (comps, dt) =>
  comps.map((c) => ('t0' in c ? { ...c, t0: c.t0 + dt, t1: c.t1 + dt } : { ...c, t: c.t + dt }));

// P waves, timed from the start of atrial activation.
export const P_WAVES = {
  sinus: [G(0.05, 0.022, [0.085, 0.12, 0.03])],
  // Atria activated from below (low atrial focus, or backwards from the AV junction).
  low: [G(0.045, 0.02, [-0.03, -0.13, 0.02])],
  // An atrial focus somewhere other than the sinus node.
  // Drawn as an up-then-down P so that it is visibly a different shape in lead II.
  ectopic: [G(0.03, 0.014, [0.1, 0.1, 0]), G(0.065, 0.014, [-0.02, -0.09, 0.03])],
};

// Ventricular complexes, timed from the moment the ventricles start to fire.
const SEPTAL = G(0.015, 0.006, [-0.12, -0.03, 0.12]);
const MAIN = G(0.045, 0.012, [0.75, 0.85, -0.35]);
export const QRS_TYPES = {
  normal: { dur: 0.09, qrs: [SEPTAL, MAIN, G(0.075, 0.008, [-0.15, -0.2, -0.4])], tT: 0.28, T: [0.2, 0.2, 0.12] },
  // Right bundle blocked: normal start, then a late slow arrow toward the right ventricle.
  rbbb: { dur: 0.14, qrs: [SEPTAL, MAIN, G(0.105, 0.02, [-0.25, 0, 0.4])], tT: 0.3, T: [0.2, 0.2, -0.06] },
  // Left bundle blocked: septum fires from the right, then a slow spread through the left ventricle.
  lbbb: {
    dur: 0.15,
    qrs: [G(0.02, 0.01, [0.15, 0.05, 0.05]), G(0.06, 0.022, [0.6, 0.4, -0.5]), G(0.105, 0.022, [0.55, 0.3, -0.45])],
    tT: 0.33,
    T: [-0.25, -0.15, 0.3],
    // Secondary ST shift, opposite to the QRS: up in V1 to V3, down in I and V6.
    st: [-0.06, -0.03, 0.1],
  },
  // A beat that starts in ventricular muscle near the apex.
  vent: {
    dur: 0.16,
    qrs: [G(0.05, 0.025, [0.3, -1.1, -0.6]), G(0.11, 0.025, [0.2, -0.6, -0.4])],
    tT: 0.34,
    sT: 0.05,
    T: [-0.1, 0.4, 0.3],
  },
};

// Direction of the early "delta" arrow: away from where the accessory pathway enters the ventricle.
const WPW_DELTA = { left: [-0.6, 0.3, 0.75], right: [0.8, -0.2, -0.55] };

// Everything the ventricles contribute to one beat. Times are relative to the
// moment the normal pathway (AV node) reaches the ventricles; `onset` is when
// the QRS actually starts, which is earlier if there is pre-excitation.
export function ventricularComplex({ qrs = 'normal', rotate = 0, wpw = null, injury = null } = {}) {
  const Q = QRS_TYPES[qrs];
  let vent = Q.qrs;
  let T = Q.T;
  let onset = 0;
  if (wpw && wpw.degree > 0) {
    const f = wpw.degree;
    const d = WPW_DELTA[wpw.side];
    onset = -0.07 * f;
    vent = vent.map((c) => ({ ...c, v: scale(c.v, 1 - 0.3 * f) }));
    vent = [...vent, G(onset + 0.035, 0.02, scale(d, 0.5 * f))];
    T = add(T, scale(d, -0.25 * f));
  }
  if (rotate) {
    vent = vent.map((c) => ({ ...c, v: rotZ(c.v, rotate) }));
    T = rotZ(T, rotate);
  }
  const comps = vent.map((c) => ({ ...c, part: 'QRS' }));
  if (Q.st) comps.push({ t0: Q.dur - 0.005, t1: Q.tT - 0.02, e0: 0.012, e1: 0.035, v: Q.st, part: 'ST' });
  if (injury) {
    const stage = injury.stage || 'acute';
    if (stage !== 'old') {
      comps.push({
        t0: Q.dur - 0.005,
        t1: Q.tT - 0.02,
        e0: 0.012,
        e1: 0.035,
        v: scale(injury.v, stage === 'acute' ? 1 : 0.5),
        part: 'ST',
      });
    }
    // Dead muscle makes no arrow, so the early QRS points away from it: a Q wave.
    if (stage !== 'acute') comps.push({ ...G(0.018, 0.012, scale(injury.v, -2.2)), part: 'QRS' });
    // Evolving: the normal T mostly gives way to one pointing away from the infarct.
    if (stage === 'evolving') T = scale(T, 0.3);
    T = add(T, scale(injury.v, { acute: 0.6, evolving: -1.4, old: -0.4 }[stage]));
  }
  comps.push({ ...G(Q.tT, Q.sT ?? 0.045, T), part: 'T' });
  return { comps, onset, dur: Q.dur, tT: Q.tT };
}

// One complete beat.
export function buildBeat({ p = 'sinus', pr = 0.16, pOn = 0.06, duration = 0.8, ...vopts } = {}) {
  const qrs = vopts.qrs || 'normal';
  const V = ventricularComplex(vopts);
  const qNode = p ? pOn + pr : 0.2;
  const components = [...(p ? shift(P_WAVES[p], pOn).map((c) => ({ ...c, part: 'P' })) : []), ...shift(V.comps, qNode)];
  const marks = {
    pOn: p ? pOn : null,
    qNode,
    qOn: qNode + V.onset,
    qOff: qNode + V.dur,
    tOn: qNode + V.tT - 0.1,
    tOff: qNode + V.tT + 0.11,
  };

  // Which parts of the heart are active when (for the heart picture).
  const q = qNode;
  const act = [];
  if (p === 'sinus') act.push([pOn, pOn + 0.06, ['sa', 'ra']], [pOn + 0.04, pOn + 0.1, ['la']]);
  else if (p) act.push([pOn, pOn + 0.09, ['ra', 'la']]);
  if (p) act.push([pOn + 0.09, q, ['avn', 'his']]);
  if (vopts.wpw?.degree > 0) {
    const left = vopts.wpw.side === 'left';
    act.push([marks.qOn - 0.01, q + 0.03, [left ? 'pathL' : 'pathR']], [marks.qOn + 0.02, q + 0.03, [left ? 'lv' : 'rv']]);
  }
  act.push(
    ...{
      normal: [
        [q - 0.01, q + 0.03, ['lbb', 'rbb', 'septum']],
        [q + 0.025, q + 0.065, ['rv', 'lv']],
        [q + 0.06, q + 0.09, ['base']],
      ],
      rbbb: [
        [q - 0.01, q + 0.03, ['lbb', 'septum']],
        [q + 0.025, q + 0.07, ['lv']],
        [q + 0.07, q + 0.14, ['rv']],
      ],
      lbbb: [
        [q - 0.01, q + 0.03, ['rbb', 'septum']],
        [q + 0.02, q + 0.06, ['rv']],
        [q + 0.05, q + 0.15, ['lv']],
      ],
      vent: [
        [q, q + 0.09, ['rv']],
        [q + 0.07, q + 0.16, ['lv']],
      ],
    }[qrs],
  );
  act.push([marks.tOn, marks.tOff - 0.02, ['rv', 'lv'], 'repol']);

  return {
    duration,
    components,
    marks,
    activation: act,
    heart: { block: { rbbb: 'right', lbbb: 'left' }[qrs] || null, pathway: vopts.wpw?.degree > 0 ? vopts.wpw.side : null },
  };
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
    if (t < m.pOn) return 'Resting: no arrow';
    // With pre-excitation the QRS can start before the P wave has finished.
    if (t < Math.min(m.pOn + 0.1, m.qOn)) return 'P wave: the atria are depolarising';
    if (t < m.qOn) return 'PR segment: the signal is held up in the AV node, no arrow';
  } else if (t < m.qOn) return 'Resting: no arrow';
  if (t < m.qOff) return 'QRS: the ventricles are depolarising';
  if (t < m.tOn) return 'ST segment: the ventricles are all depolarised';
  if (t < m.tOff) return 'T wave: the ventricles are repolarising';
  return 'Resting: no arrow';
}

// Lit regions of the heart picture at time t: { on: [...], repol: [...] }.
export function activationAt(beat, t) {
  const out = { on: [], repol: [] };
  for (const [a, b, ids, mode] of beat.activation) if (t >= a && t < b) out[mode || 'on'].push(...ids);
  return out;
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
  for (const c of beat.components) if (c.part === 'QRS') out = add(out, scale(c.v, c.sigma));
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
//   tV  : time the ventricles fire (null = none)       qrs : 'normal' | 'vent'
//   link: how the two are related, for the ladder diagram
//         'av' conducted down, 'blocked' atrial beat not conducted,
//         'j' starts in the AV junction, 'v' starts in the ventricle, 'af'
// ---------------------------------------------------------------------------
export function buildStrip(events, duration, { dt = 0.004, fwaves = false, vopts = {} } = {}) {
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
  const conducted = ventricularComplex(vopts).comps;
  const ectopic = ventricularComplex({ qrs: 'vent' }).comps;
  for (const e of events) {
    if (e.tA != null && e.p) put(shift(P_WAVES[e.p], e.tA));
    if (e.tV != null) put(shift(e.qrs === 'vent' ? ectopic : conducted, e.tV));
  }
  if (fwaves) {
    // Fibrillating atria: a fine, irregular wobble instead of P waves.
    const d = [0.02, 0.045, 0.06];
    for (let i = 0; i < n; i++) {
      const w = Math.sin(39.6 * t[i]) + 0.7 * Math.sin(50.9 * t[i] + 1) + 0.5 * Math.sin(31.4 * t[i] + 2);
      v[i] = add(v[i], scale(d, w));
    }
  }
  return { t, v };
}

const every = (start, step, end, fn) => {
  const out = [];
  for (let t = start; t < end; t += step) out.push(fn(+t.toFixed(3)));
  return out;
};
const sinusBeat = (t) => ({ tA: t, p: 'sinus', tV: t + 0.16, link: 'av' });
const AF_GAPS = [0.48, 0.4, 0.66, 0.44, 0.58, 0.72, 0.42, 0.5, 0.62, 0.46, 0.54, 0.4, 0.6, 0.5];

export const RHYTHMS = {
  sinus: {
    label: 'Sinus rhythm',
    site: 'sa',
    origin: 'sinus',
    make: (d) => ({ events: every(0.3, 0.86, d, sinusBeat) }),
    read: ['Present, upright in II, all the same shape.', 'One P before every QRS, with the same PR interval each time.', 'Narrow.'],
  },
  pac: {
    label: 'Sinus rhythm with one early atrial beat',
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
      'Narrow, because the ventricles were still activated through the normal wiring.',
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
      'One P before every QRS, with a PR interval of at least 120 ms.',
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
    label: 'Sinus rhythm with one ventricular beat',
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
      'Normal sinus P waves throughout. The sinus node is not disturbed by the early beat.',
      'The early beat has no P in front of it.',
      'The early beat is wide and looks nothing like the others: it spread through muscle, not wiring.',
    ],
  },
  chb: {
    label: 'Complete heart block, ventricular escape',
    site: 'ventricle',
    origin: 'both',
    make: (d) => ({
      events: [
        ...every(0.2, 0.78, d, (t) => ({ tA: t, p: 'sinus', tV: null, link: 'blocked' })),
        ...every(0.55, 1.55, d, (t) => ({ tA: null, tV: t, qrs: 'vent', link: 'v' })),
      ],
    }),
    read: [
      'Present, upright and regular, at about 75 a minute.',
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
      'None.',
      'Wide, fast (about 170 a minute) and regular.',
    ],
  },
};
