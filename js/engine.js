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
  normal: { dur: 0.09, qrs: [SEPTAL, MAIN, G(0.075, 0.008, [-0.15, -0.2, -0.1])], tT: 0.28, T: [0.2, 0.2, 0.12] },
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

  return {
    duration,
    components,
    marks,
    activation: heartWaves(p, qrs, vopts.wpw, marks),
    heart: { block: { rbbb: 'right', lbbb: 'left' }[qrs] || null, pathway: vopts.wpw?.degree > 0 ? vopts.wpw.side : null },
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
//   below: with 'blocked', the impulse is stopped below the AV node (in
//         the bundle of His or the bundle branches), as in Mobitz type II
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
};
