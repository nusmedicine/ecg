// The heart picture: a four-chamber view from the front, cut open, with the
// conduction system drawn on top. Activation is shown as wavefronts that
// sweep through the muscle (warm), leave it in a quieter "depolarised" tint,
// and are later undone by a repolarisation front (cool).
//
// The drawing is Wapcaplet's "Diagram of the human heart" (Wikimedia
// Commons, CC BY-SA 3.0): its shapes, carried into this file's frame, are in
// heart-shapes.js. Everything is drawn in a local frame: the crux (where the
// four chambers meet) at the origin, apex down, patient's right on the left
// (-x). The local frame is tilted on the screen (TILT) so that the drawing
// stands as the original does; labels are drawn upright.
//
// A wavefront is a growing ellipse centred on a source point, clipped to the
// wall of each region it sweeps. Per frame only a few rx/ry attributes and
// dash offsets change; no paths are rebuilt.
//
// The heart also beats (move): the chambers squeeze and the valves open and
// shut, following mechanicsAt() in engine.js. The muscle, its edges and the
// cavities are redrawn from three point maps (the outside of the heart, the
// inside of the right heart, the inside of the left; see mapsFor); smaller
// pieces (wires, valves, labels) are moved by a transform fitted to the map
// where they lie.

import { el, h } from './widgets.js';
import * as SH from './heart-shapes.js';

const TILT = -35.3; // degrees; negative swings the apex to the screen right
const CX = 148.29; // screen position of the crux
const CY = 201.5;
const VIEW = '0 0 300 322';

const cosT = Math.cos((TILT * Math.PI) / 180);
const sinT = Math.sin((TILT * Math.PI) / 180);
// Local -> screen.
const S = (x, y) => [CX + x * cosT - y * sinT, CY + x * sinT + y * cosT];

// ---------------------------------------------------------------------------
// Geometry (local frame)
// ---------------------------------------------------------------------------
// The muscle (SH.MYO) is one band: its outer edge runs from the top of the
// left atrium round the left ventricle, the apex and the right ventricle up
// to the top of the right atrium; its inner edge comes back through the
// right atrium and ventricle, up and down the septum (atrial and
// ventricular, one strip), and through the left ventricle and atrium. The
// cavities (SH.CAV) lie under it, cut from its inner edge along each AV ring
// (the line through the ring's two hinges). The great vessels cover the gap
// between the tops of the atria.
const OUTLINE = SH.OUTLINE;
const CAV = SH.CAV;
const MYO = SH.MYO;

// Small path helpers.
const f1 = (v) => +v.toFixed(1);
const cubicAt = ([p0, c1, c2, p1], t) => {
  const u = 1 - t;
  return [0, 1].map((j) => u * u * u * p0[j] + 3 * u * u * t * c1[j] + 3 * u * t * t * c2[j] + t * t * t * p1[j]);
};
// The muscle's segments as cubics [p0, c1, c2, p1], by index (MYO[i + 1]).
const MYO_SEG = (() => {
  const out = [];
  let cur = null;
  for (const s of MYO) {
    if (s[0] === 'M') cur = [s[2], s[3]];
    else if (s[0] === 'L') {
      out.push([cur, cur, [s[2], s[3]], [s[2], s[3]]]);
      cur = [s[2], s[3]];
    } else if (s[0] === 'C') {
      out.push([cur, [s[2], s[3]], [s[4], s[5]], [s[6], s[7]]]);
      cur = [s[6], s[7]];
    }
  }
  return out;
})();
// x where a cubic (monotonic in y) reaches height y.
const xAtY = (seg, y) => {
  let lo = 0;
  let hi = 1;
  const up = seg[3][1] > seg[0][1];
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (cubicAt(seg, m)[1] < y === up) lo = m;
    else hi = m;
  }
  return cubicAt(seg, (lo + hi) / 2)[0];
};

// The AV rings: o, the middle of the line through the hinges; u along it
// (lateral to septal); n square to it, toward the apex. depth(fr, x, y):
// how far below the ring line a point lies.
const ringFrame = ([a, b]) => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  let n = [-u[1], u[0]];
  if (n[1] < 0) n = [-n[0], -n[1]];
  return { o: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], u, n, len: l };
};
const RING = { rv: ringFrame(SH.HINGES.tricuspid), lv: ringFrame(SH.HINGES.mitral) };
const depth = (fr, x, y) => (x - fr.o[0]) * fr.n[0] + (y - fr.o[1]) * fr.n[1];
const lineY = (fr, x) => fr.o[1] + ((x - fr.o[0]) * fr.u[1]) / fr.u[0];
// Where the two ring lines meet, in the septum.
const J = (() => {
  const [a, b] = [RING.rv, RING.lv];
  const ka = a.u[1] / a.u[0];
  const kb = b.u[1] / b.u[0];
  const x = (b.o[1] - a.o[1] + ka * a.o[0] - kb * b.o[0]) / (ka - kb);
  return [f1(x), f1(lineY(a, x))];
})();
// The middle of the atrial septum (between its right-atrial face, segment
// 36, and its left-atrial face, segment 38), from J up to the top.
const AS_MID = [-40, -60, -80].map((y) => [f1((xAtY(MYO_SEG[36], y) + xAtY(MYO_SEG[38], y)) / 2), y]);
// The septal faces of the ventricles, from the ring down (see heart-shapes.js).
const SEPT = SH.SEPT;
const sepEnd = (s) => s.segs[s.segs.length - 1].slice(4);
const RV_END = sepEnd(SEPT.rv); // the bottom of the right ventricle's cavity, at the septum
const LV_END = sepEnd(SEPT.lv);
// The same face, backward (as path segments ending at its start).
const backward = (s, map) => {
  const out = [];
  for (let i = s.segs.length - 1; i >= 0; i--) {
    const [a, b, c, d] = s.segs[i];
    const to = i ? s.segs[i - 1].slice(4) : s.from;
    out.push(['C', map, c, d, a, b, ...to]);
  }
  return out;
};
const forward = (s, map) => s.segs.map((c) => ['C', map, ...c]);

// The muscle is split into regions (clipped to the muscle). The ring lines
// part the atria from the ventricles; the atria are parted at the middle of
// the atrial septum; the septum lies between its two faces. Below the
// cavities the left ventricle's region is parted from the others along a
// seam (SEAM): across the foot of the septum, then curving down through the
// apical wall to the outside just short of the true apex. Each region has its
// own wave, so the seam is not drawn as a line: the left ventricle's region
// overlaps the others by SEAM_E on each side and fades out across the middle
// SEAM_H of that (a mask; see heartView), so the two waves blend there.
const FAR = 125;
const TOP = -135;
const LOW = 175;
const SEAM_H = 7; // half-width of the blend
const SEAM_E = 11; // half-width of the overlap (a margin for the bending)
// The seam, from inside the LV cavity down to its lowest point, across the
// foot of the septum to the RV cavity's lowest point, then down to beyond the
// outside. Each point with the map that bends the region edges near it.
const SEAM = (() => {
  return [
    { p: [LV_END[0] + 2, LV_END[1] - 12], map: 'IL' },
    { p: LV_END, map: 'IL' },
    { p: RV_END, map: 'S' },
    { p: [-2, 128], map: 'S' },
    { p: [3, 136], map: 'P' },
    { p: [9, 143], map: 'P' },
    { p: [17, 154], map: 'P' },
  ];
})();
// The seam moved t to the left ventricle's side (a mitred offset).
function seamAt(t) {
  const P = SEAM.map((s) => s.p);
  const nrm = (a, b) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; // the direction of travel turned to the LV's side
  };
  return P.map((p, i) => {
    const n0 = nrm(P[Math.max(0, i - 1)], P[Math.max(1, i)]);
    const n1 = nrm(P[Math.min(P.length - 2, i)], P[Math.min(P.length - 1, i + 1)]);
    const m = [n0[0] + n1[0], n0[1] + n1[1]];
    const k = t / ((m[0] * n0[0] + m[1] * n0[1]) || 1);
    return [p[0] + m[0] * k, p[1] + m[1] * k];
  });
}
const seamSegs = (t, from, to) => {
  const q = seamAt(t);
  const out = [];
  for (let i = from; from <= to ? i <= to : i >= to; i += from <= to ? 1 : -1) out.push(['L', SEAM[i].map, ...q[i]]);
  return out;
};
const PART_SEGS = {
  ra: [['M', 'P', -FAR, lineY(RING.rv, -FAR)], ['L', 'P', ...J], ...AS_MID.map((p) => ['L', 'P', ...p]), ['L', 'P', AS_MID[2][0], TOP], ['L', 'P', -FAR, TOP], ['Z']],
  la: [['M', 'P', ...J], ['L', 'P', FAR, lineY(RING.lv, FAR)], ['L', 'P', FAR, TOP], ['L', 'P', AS_MID[2][0], TOP], ...AS_MID.slice().reverse().map((p) => ['L', 'P', ...p]), ['Z']],
  // Down to SEAM_E past the foot of the septum and round the tip of the LV
  // cavity (under the LV's region, which fades out there).
  septum: [['M', 'IR', ...SEPT.rv.from], ...forward(SEPT.rv, 'IR'), ...seamSegs(SEAM_E, 2, 0), ['L', 'IL', ...LV_END], ...backward(SEPT.lv, 'IL'), ['L', 'P', ...J], ['Z']],
  lv: [['M', 'IL', ...SEPT.lv.from], ...forward(SEPT.lv, 'IL'), ...seamSegs(-SEAM_E, 1, SEAM.length - 1), ['L', 'P', FAR, LOW], ['L', 'P', FAR, lineY(RING.lv, FAR)], ['Z']],
  // Right to SEAM_E past the seam through the apex.
  rv: [['M', 'P', -FAR, lineY(RING.rv, -FAR)], ['L', 'IR', ...SEPT.rv.from], ...forward(SEPT.rv, 'IR'), ...seamSegs(SEAM_E, 2, SEAM.length - 1), ['L', 'P', -FAR, LOW], ['Z']],
};
const REGION_IDS = ['ra', 'la', 'rv', 'septum', 'lv'];
const dOf = (segs) => segs.map(([c, , ...n]) => c + (n.length ? ' ' + n.map(f1).join(',').replace(/,([^,]*),/g, ',$1 ') : '')).join(' ');
const PART = Object.fromEntries(Object.entries(PART_SEGS).map(([k, segs]) => [k, dOf(segs)]));

// Where a wave can start. c: centre; k: ellipse aspect (ry/rx); r0: radius
// at which the front first meets the wall (computed if not given);
// regions: the walls it can sweep. Order matters where two waves share a
// region: later sources are drawn on top (so the pre-excitation wave hides
// the normal front where it has already been).
const SA_NODE = [-43, -100]; // where the superior vena cava meets the right atrium
const BAND_END = [-40, 88]; // where the moderator band meets the RV free wall (its papillary muscle)
const SOURCES = {
  sa: { c: SA_NODE, r0: 0, regions: ['ra', 'la'] },
  low: { c: [2, -50], r0: 0, regions: ['ra', 'la'] },
  ect: { c: [98, -56], r0: 0, regions: ['ra', 'la'] },
  lvside: { c: [200, 90], regions: ['septum'] }, // far away on the LV side: a nearly straight front
  rvside: { c: [-200, 90], regions: ['septum'] },
  endoL: { c: [48, 96], k: 2.0, regions: ['lv'] }, // inside the cavity: inner wall first, base last
  endoR: { c: BAND_END, r0: 0, regions: ['rv'] },
  septR: { c: [-4, 72], r0: 0, regions: ['rv'] }, // RBBB: from the septum out across the RV
  septL: { c: [12, 72], r0: 0, regions: ['lv'] }, // LBBB: from the septum out across the LV
  focus: { c: [42, 136], r0: 0, regions: ['lv', 'septum', 'rv'] }, // ventricular beat, near the apex
  viaL: { c: [101, 24], r0: 0, regions: ['lv'] }, // accessory pathway insertions
  viaR: { c: [-94, 27], r0: 0, regions: ['rv'] },
};

// Conduction system. Each wire is a tree of pieces; a piece with a parent
// starts where it leaves that parent. kind sets the line weight. The AV node
// lies low in the atrial septum; the His bundle runs down through it to the
// top of the ventricular septum; the bundle branches run just under each face
// of the septum, the right one crossing to the free wall in the moderator
// band; the Purkinje fibres run just under the inner surface of each free
// wall, with short twigs into the muscle. (The septum's top lies behind the
// pulmonary trunk and its valve; the trunk is drawn see-through there; see
// WINDOW.)
const WIRES = {
  avn: [{ d: 'M 4.3,-40 C 4.8,-35 5.4,-30 6,-25', kind: 'node' }],
  his: [{ d: 'M 6,-25 C 7,-14 8.4,-3 9,8', kind: 'bundle' }],
  rbb: [
    { d: 'M 9,8 C 7.5,14 -0.5,30 -2.3,39.1 C -4.2,48.1 -3.5,62.4 -3.8,72', kind: 'bundle' },
    { d: 'M -3.8,72 C -15,76 -28,82 -40,88', kind: 'bundle', parent: 0 }, // moderator band
    { d: 'M -40,88 C -46,87.5 -52,85 -55.5,81.5 C -61,75 -67,68.4 -72,60.8 C -77,53.2 -82.2,44.9 -85.1,36.2 C -88,27.6 -88.7,13.5 -89.4,9', kind: 'purk', parent: 1 },
    { d: 'M -40,88 C -36,95 -32,103 -28,107.5 C -26.3,108.8 -21,113.4 -17.6,115.5 C -14.1,117.5 -9.1,119.2 -7.4,119.9', kind: 'purk', parent: 1 },
    { d: 'M -68.9,65.2 L -71.8,68', kind: 'twig', parent: 2 },
    { d: 'M -86.6,30.5 L -90.6,30.4', kind: 'twig', parent: 2 },
  ],
  lbb: [
    { d: 'M 9,8 C 10.4,14 11.6,20 12.2,26', kind: 'bundle' },
    { d: 'M 12.2,26 C 12.9,37 13.2,51 12.9,62 C 12.6,73 11.3,89.5 11,95 C 11.5,105 15,114 19,119', kind: 'bundle', parent: 0 },
    { d: 'M 19,119 C 20,121 21,125 24.4,125.2 C 28,125.2 36,121 40.5,119 C 46,115 53,109 57.6,103.8 C 60.1,99.1 67.8,85.6 72.3,76 C 76.9,66.4 81.6,56.4 84.9,46.2 C 88.2,36 91.1,20 92.3,14.8', kind: 'purk', parent: 1 },
    { d: 'M 22.1,124.3 L 20.2,128.9', kind: 'twig', parent: 2 },
    { d: 'M 45.3,115.3 L 49.2,118.5', kind: 'twig', parent: 2 },
    { d: 'M 65.9,88.6 L 70.5,90.6', kind: 'twig', parent: 2 },
    { d: 'M 84.1,48.5 L 89,49.5', kind: 'twig', parent: 2 },
    { d: 'M 12.8,63.7 L 7.9,64.1', kind: 'twig', parent: 1 },
    { d: 'M 11.1,94.1 L 6.1,95', kind: 'twig', parent: 1 },
  ],
  pathL: [{ d: 'M 99,-17 C 112,-10 113,14 101,24', kind: 'bridge' }],
  pathR: [{ d: 'M -98,-15 C -111,-7 -110,17 -94,27', kind: 'bridge' }],
};
// Which map moves each wire (see mapsFor): S the septum, IR/IL the inside of
// each ventricle, P the outside.
const WIRE_MAP = { avn: 'S', his: 'S', rbb: 'IR', lbb: 'IL', pathL: 'P', pathR: 'P' };

// Where each bundle branch is cut in bundle branch block.
const BLOCK_AT = { right: [-1.5, 36], left: [12.8, 40] };

// Where each kind of pacemaker sits.
const SITES = {
  sa: [SA_NODE],
  atrium: [[98, -56]],
  lowatrium: [[2, -50]],
  junction: [[6, -25]],
  ventricle: [[42, 136]],
  af: [
    [-96, -38],
    [-76, -76],
    [-52, -98],
    [70, -70],
    [105, -28],
    [92, -58],
  ],
};

// The inlet valves (the original's leaflets, drawn open). Shut, each pair
// turns about its hinges until a point on each, at the fraction meet of the
// way from hinge to free end, comes together below the ring.
const AV_VALVES = {
  tricuspid: { map: 'rvRing', meet: 0.9, leaflets: SH.LEAFLETS.tricuspid, patches: SH.PATCHES.tricuspid },
  mitral: { map: 'lvRing', meet: 0.76, leaflets: SH.LEAFLETS.mitral, patches: SH.PATCHES.mitral },
};
for (const v of Object.values(AV_VALVES)) {
  const [A, B] = v.leaflets;
  const ra = Math.hypot(A.tip[0] - A.hinge[0], A.tip[1] - A.hinge[1]) * v.meet;
  const rb = Math.hypot(B.tip[0] - B.hinge[0], B.tip[1] - B.hinge[1]) * v.meet;
  const dx = B.hinge[0] - A.hinge[0];
  const dy = B.hinge[1] - A.hinge[1];
  const d = Math.hypot(dx, dy);
  const a = (ra * ra - rb * rb + d * d) / (2 * d);
  const hh = Math.sqrt(Math.max(0, ra * ra - a * a));
  const m = [A.hinge[0] + (a * dx) / d, A.hinge[1] + (a * dy) / d];
  const c1 = [m[0] - (hh * dy) / d, m[1] + (hh * dx) / d];
  const c2 = [m[0] + (hh * dy) / d, m[1] - (hh * dx) / d];
  const C = c1[1] > c2[1] ? c1 : c2; // the meeting point below the ring
  v.shut = v.leaflets.map((l) => {
    const ang = (p) => (Math.atan2(p[1] - l.hinge[1], p[0] - l.hinge[0]) * 180) / Math.PI;
    let da = ang(C) - ang(l.tip);
    if (da > 180) da -= 360;
    if (da < -180) da += 360;
    return da;
  });
  // The point that meets, on each leaflet as drawn.
  v.meetAt = v.leaflets.map((l) => [l.hinge[0] + (l.tip[0] - l.hinge[0]) * v.meet, l.hinge[1] + (l.tip[1] - l.hinge[1]) * v.meet]);
}

// The window in the pulmonary trunk (see heartView): a capsule along the AV
// node and the bundle of His, where they lie behind the trunk and its ring.
const WINDOW = (() => {
  const A = [3.8, -47];
  const B = [8.6, 1];
  const r = 8;
  const l = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const n = [(B[1] - A[1]) / l, -(B[0] - A[0]) / l];
  const P = (p, k) => `${f1(p[0] + n[0] * r * k)},${f1(p[1] + n[1] * r * k)}`;
  return `M ${P(A, 1)} L ${P(B, 1)} A ${r},${r} 0 0 1 ${P(B, -1)} L ${P(A, -1)} A ${r},${r} 0 0 1 ${P(A, 1)} Z`;
})();

// The outlet valves: at the original's valve rings. c: the ring's centre,
// w: its width; axis: the unit vector up the vessel. Two cusps across the
// ring, hinged at its edge: shut, they meet in the middle and sag toward the
// ventricle; open, they fold up against the wall.
const OUTFLOW = {
  rv: { valve: SH.OUTLET.pulmonary.c, w: SH.OUTLET.pulmonary.w, axis: [0.685, -0.728] },
  lv: { valve: SH.OUTLET.aortic.c, w: SH.OUTLET.aortic.w, axis: [0.257, -0.966] },
};

// Movement (see mapsFor). The apex stays put and each valve ring moves down
// toward it as its ventricle empties; the atria hang from their roofs, so
// they are stretched and balloon as the rings descend. The two ventricles
// move separately, so a late one lags visibly.
//
// The left ventricle empties by squeezing: its cavity narrows toward its own
// long axis inside a nearly fixed outside, so its thick wall thickens a lot.
// The right ventricle's wall is thin and stays thin: it empties like a
// bellows, its free wall moving in toward the septum (whose face hardly
// moves) while its base descends a little, with only a little narrowing
// inside the wall; its outflow tract, under the pulmonary valve, narrows
// right up to the top. The atrial kick fills it by its outside.
//
// The AV rings narrow only slightly. Just below the ring each cavity, and
// the outside of the ventricle, follow the ring; further down they take on
// their own motion, gradually (taper), so the outline stays a smooth curve
// at every moment.
const APEX_Y = Math.max(...MYO_SEG.slice(1, 12).flatMap((s) => [0, 0.25, 0.5, 0.75, 1].map((t) => cubicAt(s, t)[1])));
const ROOF = { rv: -106, lv: -72 }; // the tops of the atria
const SEPT_X = { rv: 4, lv: 8 }; // the atria widen and narrow about the septum
const ATRIUM_Y = { rv: -53, lv: -40 }; // the middle of each atrial cavity
// Each ventricle narrows toward a line: the right toward the face of the
// septum, the left toward its own long axis.
const AXIS = { rv: [[9, 0], [0, 122]], lv: [[48, -5], [32, 140]] };
for (const [k, [a, b]] of Object.entries(AXIS)) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  AXIS[k] = { a, u: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] };
}
const MOVE = {
  descent: { rv: 0.18, lv: 0.09 }, // valve ring: fraction of its distance from the apex it moves at end-systole
  slim: 0.06, // outside of the LV: narrower by this at end-systole
  bellows: 0.6, // outside of the RV below the ring: this fraction of the way in toward its axis (AXIS.rv, by the septum)
  round: 0.12, // isovolumic contraction: shorter and wider by this per unit of tension
  lv: [0.46, 0.14], // cavity, on top of the outside: narrower, shorter at end-systole
  rv: [0.06, 0.08], // RV cavity, likewise (its thin wall thickens little)
  ring: { rv: 0.03, lv: 0.04 }, // AV rings: narrower by this at end-systole
  taper: { rv: 40, lv: 45 }, // how far below the ring a ventricle takes to go from the ring's motion to its own
  blend: 16, // half-width of the band about the ring where the atria's motion gives way to the ventricles'
  kick: 0.18, // atrial cavity: narrower and shorter at the peak of the kick
  kickSlim: 0.04, // outside of the atria at the kick
  reservoir: [0.05, 0.08], // atria during ventricular systole: outside and cavity wider
};

// The chamber names, each at the clearest part of its cavity at rest (away
// from the valves, chordae, papillary muscles, wiring and vessels).
const LABELS = [
  ['RA', -48, -61],
  ['LA', 63, -33],
  ['RV', -66, 28],
  ['LV', 32, 28],
];

// ---------------------------------------------------------------------------
// Geometry helpers (run once, when the module loads)
// ---------------------------------------------------------------------------

// Sample a path made of absolute M, L, C and Z commands into points.
function sample(d, step = 2.5) {
  const tok = d.match(/[MLCZ]|-?\d*\.?\d+/g);
  const pts = [];
  let i = 0;
  let cmd = 'M';
  let cur = [0, 0];
  let start = cur;
  const num = () => +tok[i++];
  const seg = (ctrl) => {
    const poly = [cur, ...ctrl];
    let len = 0;
    for (let j = 1; j < poly.length; j++) len += Math.hypot(poly[j][0] - poly[j - 1][0], poly[j][1] - poly[j - 1][1]);
    const n = Math.max(1, Math.ceil(len / step));
    for (let s = 1; s <= n; s++) {
      const t = s / n;
      if (ctrl.length === 1) {
        pts.push([cur[0] + (ctrl[0][0] - cur[0]) * t, cur[1] + (ctrl[0][1] - cur[1]) * t]);
      } else {
        const u = 1 - t;
        const [a, b, c] = ctrl;
        pts.push([
          u * u * u * cur[0] + 3 * u * u * t * a[0] + 3 * u * t * t * b[0] + t * t * t * c[0],
          u * u * u * cur[1] + 3 * u * u * t * a[1] + 3 * u * t * t * b[1] + t * t * t * c[1],
        ]);
      }
    }
    cur = ctrl[ctrl.length - 1];
  };
  while (i < tok.length) {
    if (/[MLCZ]/.test(tok[i])) cmd = tok[i++];
    if (cmd === 'M') {
      cur = start = [num(), num()];
      pts.push(cur);
      cmd = 'L';
    } else if (cmd === 'L') seg([[num(), num()]]);
    else if (cmd === 'C') seg([[num(), num()], [num(), num()], [num(), num()]]);
    else if (cmd === 'Z') seg([start]);
  }
  return pts;
}

function inside(pt, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

// Boundary points of each muscle region: enough to find the nearest and
// farthest wall from any source.
const REGION_PTS = {};
{
  const myo = sample(dOf(MYO));
  const outline = sample(OUTLINE);
  for (const id of REGION_IDS) {
    const part = sample(PART[id]);
    REGION_PTS[id] = [...myo.filter((p) => inside(p, part)), ...part.filter((p) => inside(p, outline))];
  }
}

// Radius scale for each source: front starts at r0 and has covered every
// region it can reach at r1.
for (const s of Object.values(SOURCES)) {
  const k = s.k || 1;
  const ds = s.regions.flatMap((r) => REGION_PTS[r]).map(([x, y]) => Math.hypot(x - s.c[0], (y - s.c[1]) / k));
  s.r1 = Math.max(...ds) + 2;
  if (s.r0 == null) s.r0 = Math.max(0, Math.min(...ds) - 1);
}

// Wire pieces: length and where along the tree each piece starts.
const pathLen = (pts) => {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
};
// Distance along pts to the point nearest q.
function along(pts, q) {
  let best = Infinity;
  let at = 0;
  let L = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const dd = Math.hypot(pts[i][0] - q[0], pts[i][1] - q[1]);
    if (dd < best) {
      best = dd;
      at = L;
    }
  }
  return at;
}
const WIRE_GEO = {};
for (const [id, pieces] of Object.entries(WIRES)) {
  const geo = pieces.map((p) => ({ ...p, pts: sample(p.d, 1) }));
  for (const g of geo) {
    g.len = pathLen(g.pts);
    g.start = g.parent == null ? 0 : geo[g.parent].start + along(geo[g.parent].pts, g.pts[0]);
  }
  WIRE_GEO[id] = { pieces: geo, total: Math.max(...geo.map((g) => g.start + g.len)) };
}
// Distance along each bundle branch to its block mark.
const BLOCK_DIST = {
  right: along(WIRE_GEO.rbb.pieces[0].pts, BLOCK_AT.right),
  left: along(WIRE_GEO.lbb.pieces[1].pts, BLOCK_AT.left) + WIRE_GEO.lbb.pieces[1].start,
};

// Old-style light({ on, repol }) names a region with no source; use these.
const DEFAULT_SRC = { ra: 'sa', la: 'sa', septum: 'lvside', lv: 'endoL', rv: 'endoR' };

// ---------------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------------

// setAttribute, skipped when the value has not changed (light runs every frame).
function put(e, k, v) {
  const c = (e._last ||= {});
  if (c[k] === v) return;
  c[k] = v;
  e.setAttribute(k, v);
}
function display(e, on) {
  const v = on ? '' : 'none';
  if (e.style.display !== v) e.style.display = v;
}

// 2D affine maps as [a, b, c, d, e, f] (SVG matrix order).
const matrix = (M) => `matrix(${M.map((v) => +v.toFixed(4)).join(' ')})`;
const apply = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

// Where everything sits for a given state of the mechanics (null: relaxed).
// Point maps (functions of x, y): P the outside of the heart (and the
// region boundaries), IR and IL the inside of the right and left heart, S
// the middle of the septum. Each is the ventricle's motion below its ring
// and the atrium's above it, blended across a narrow band at the ring, so
// that atrium and ventricle never part. The outside follows the right heart
// on the patient's right and the left heart on the left. Affine maps
// (fitted to the point maps where needed, see fitter) are added in move.
function mapsFor(mech) {
  const k = mech ? mech.contraction : { ra: 0, la: 0, rv: 0, lv: 0 };
  const e = mech ? mech.emptied : { rv: 0, lv: 0 };
  const sides = {};
  for (const v of ['rv', 'lv']) {
    const ep = Math.max(0, e[v]);
    // Isovolumic rounding: shorter and wider at constant area while the
    // muscle tenses, gone by the end of ejection.
    const r = MOVE.round * k[v] * (1 - ep);
    const sy = (1 - MOVE.descent[v] * e[v]) * (1 - r); // the kick (e below 0) lifts the ring a little
    const fRing = (1 - MOVE.ring[v] * ep) * (1 + r);
    // The atrial kick (e below 0) fills the RV by its outside and widens the
    // LV's cavity.
    const fOut = (1 - (v === 'rv' ? MOVE.bellows * e[v] : MOVE.slim * ep)) * (1 + r);
    const [nx, ny] = MOVE[v];
    const fIn = fOut * (1 - nx * (v === 'rv' ? ep : e[v]));
    const ringY = RING[v].o[1];
    const ringY1 = APEX_Y + (ringY - APEX_Y) * sy;
    const kA = k[v === 'rv' ? 'ra' : 'la'];
    const stretch = (ringY1 - ROOF[v]) / (ringY - ROOF[v]);
    sides[v] = {
      ep,
      sy,
      fRing,
      fOut,
      fIn,
      li: ny * ep,
      ringY1,
      stretch,
      aOut: (1 + MOVE.reservoir[0] * ep) * (1 - MOVE.kickSlim * kA),
      aIn: (1 + MOVE.reservoir[1] * ep) * (1 - MOVE.kick * kA),
      aInY: 1 - MOVE.kick * kA,
    };
  }
  // The atria widen and narrow fully from a little above the ring (the
  // ring itself barely changes), and are stretched from their roof.
  const atrium = (v, inner, x, y, w) => {
    const s = sides[v];
    const y1 = ROOF[v] + (y - ROOF[v]) * s.stretch;
    const cy = ROOF[v] + (ATRIUM_Y[v] - ROOF[v]) * s.stretch;
    const q = smooth(-w / 20);
    const fx = 1 + ((inner ? s.aIn : s.aOut) - 1) * q;
    const fy = inner ? 1 + (s.aInY - 1) * q : 1;
    return [SEPT_X[v] + (x - SEPT_X[v]) * fx, cy + (y1 - cy) * fy];
  };
  const ventricle = (v, inner, x, y, w) => {
    const s = sides[v];
    let g = smooth(w / MOVE.taper[v]);
    if (v === 'rv') {
      // Beyond the tricuspid ring's septal hinge the cavity is the outflow
      // tract, under the pulmonary valve: it narrows right up to the top.
      const fr = RING.rv;
      const along = (x - fr.o[0]) * fr.u[0] + (y - fr.o[1]) * fr.u[1];
      g = Math.max(g, smooth((along - fr.len / 2 + 2) / 16));
    }
    const f = s.fRing + ((inner ? s.fIn : s.fOut) - s.fRing) * g;
    // Square to the axis, then down toward the apex.
    const { a, u } = AXIS[v];
    const t = (x - a[0]) * u[0] + (y - a[1]) * u[1];
    const px = a[0] + t * u[0];
    const py = a[1] + t * u[1];
    const x1 = px + (x - px) * f;
    let y1 = APEX_Y + (py + (y - py) * f - APEX_Y) * s.sy;
    if (inner) y1 = s.ringY1 + (y1 - s.ringY1) * (1 - s.li * g);
    return [x1, y1];
  };
  const side = (v, inner) => (x, y) => {
    const w = depth(RING[v], x, y);
    const b = smooth((w + MOVE.blend) / (2 * MOVE.blend));
    if (b <= 0) return atrium(v, inner, x, y, w);
    if (b >= 1) return ventricle(v, inner, x, y, w);
    const [ax, ay] = atrium(v, inner, x, y, w);
    const [vx, vy] = ventricle(v, inner, x, y, w);
    return [ax + (vx - ax) * b, ay + (vy - ay) * b];
  };
  const oR = side('rv', false);
  const oL = side('lv', false);
  const IR = side('rv', true);
  const IL = side('lv', true);
  const M = {
    IR,
    IL,
    P: (x, y) => {
      const wL = smooth((x + 10) / 40);
      if (wL <= 0) return oR(x, y);
      if (wL >= 1) return oL(x, y);
      const [rx, ry] = oR(x, y);
      const [lx, ly] = oL(x, y);
      return [rx + (lx - rx) * wL, ry + (ly - ry) * wL];
    },
    S: (x, y) => {
      const [rx, ry] = IR(x, y);
      const [lx, ly] = IL(x, y);
      return [(rx + lx) / 2, (ry + ly) / 2];
    },
  };
  return M;
}

// An affine map that follows a point map over a set of points as closely as
// possible (least squares): for pieces drawn with a transform, such as the
// wires. The points are thickened sideways so that a straight piece still
// fixes the map.
function fitter(pts, name) {
  const src = [];
  const step = pts.length > 12 ? 3 : 1;
  for (let i = 0; i < pts.length; i += step) {
    const [x, y] = pts[i];
    const [x1, y1] = pts[Math.min(pts.length - 1, i + 1)];
    const [x0, y0] = pts[Math.max(0, i - 1)];
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = (-(y1 - y0) / len) * 3;
    const ny = ((x1 - x0) / len) * 3;
    src.push([x, y], [x + nx, y + ny], [x - nx, y - ny]);
  }
  // Normal equations: (X'X) [a c e] = X' x', the same for y'.
  const S = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const [x, y] of src) {
    const r = [x, y, 1];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i * 3 + j] += r[i] * r[j];
  }
  const [a, b, c, d, f, g, h2, i2, j2] = S;
  const det = a * (f * j2 - g * i2) - b * (d * j2 - g * h2) + c * (d * i2 - f * h2);
  const inv = [f * j2 - g * i2, c * i2 - b * j2, b * g - c * f, g * h2 - d * j2, a * j2 - c * h2, c * d - a * g, d * i2 - f * h2, b * h2 - a * i2, a * f - b * d].map((v) => v / det);
  return (M) => {
    const bx = [0, 0, 0];
    const by = [0, 0, 0];
    for (const [x, y] of src) {
      const [tx, ty] = M[name](x, y);
      bx[0] += x * tx;
      bx[1] += y * tx;
      bx[2] += tx;
      by[0] += x * ty;
      by[1] += y * ty;
      by[2] += ty;
    }
    const solve = (v) => [0, 1, 2].map((r) => inv[r * 3] * v[0] + inv[r * 3 + 1] * v[1] + inv[r * 3 + 2] * v[2]);
    const [ax, cx, ex] = solve(bx);
    const [ay, cy, ey] = solve(by);
    // Snap a map that does nothing to the identity, so the relaxed picture is exact.
    const out = [ax, ay, cx, cy, ex, ey];
    return out.every((v, i) => Math.abs(v - [1, 0, 0, 1, 0, 0][i]) < 1e-9) ? [1, 0, 0, 1, 0, 0] : out;
  };
}

// A path of absolute M, L, C and Z commands as bend segments, all moved by one map.
const parseD = (d, map) => {
  const tok = d.match(/[MLCZ]|-?\d*\.?\d+/g);
  const out = [];
  let i = 0;
  while (i < tok.length) {
    const c = tok[i++];
    const n = { M: 2, L: 2, C: 6, Z: 0 }[c];
    out.push([c, map, ...tok.slice(i, i + n).map(Number)]);
    i += n;
  }
  return out;
};
// Each curve split into n, so that its control points stay close to it and a
// point map (which moves only the points given) bends it faithfully.
function finer(segs, n = 3) {
  const out = [];
  let cur = [0, 0];
  let start = cur;
  for (const s of segs) {
    const [c, map, ...v] = s;
    if (c !== 'C') {
      out.push(s);
      if (c === 'M') start = cur = v;
      else if (c === 'L') cur = v;
      else cur = start;
      continue;
    }
    const [x0, y0] = cur;
    const [x1, y1, x2, y2, x3, y3] = v;
    const at = (t) => {
      const u = 1 - t;
      return [u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3];
    };
    const slope = (t) => {
      const u = 1 - t;
      return [3 * u * u * (x1 - x0) + 6 * u * t * (x2 - x1) + 3 * t * t * (x3 - x2), 3 * u * u * (y1 - y0) + 6 * u * t * (y2 - y1) + 3 * t * t * (y3 - y2)];
    };
    const len = Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2);
    const m = len < 12 ? 1 : n;
    for (let i = 0; i < m; i++) {
      const a = i / m;
      const b = (i + 1) / m;
      const h = (b - a) / 3;
      const [pa, qa] = at(a);
      const [da, ea] = slope(a);
      const [pb, qb] = i === m - 1 ? [x3, y3] : at(b);
      const [db, eb] = slope(b);
      out.push(['C', map, pa + h * da, qa + h * ea, pb - h * db, qb - h * eb, pb, qb]);
    }
    cur = [x3, y3];
  }
  return out;
}

// The muscle's edges: the outside (from the top of the left atrium round to
// the top of the right atrium, open across the top) and the inside.
const EDGE_OUT = [['M', 'P', ...MYO[1].slice(2)], ...MYO.slice(2, 14)];
const EDGE_IN = [['M', 'P', ...MYO[13].slice(-2)], ...MYO.slice(14, MYO.length - 1), MYO[1]];
// A straight band (width 4) along both ring lines, meeting at J: the fibrous
// ring, which does not conduct.
const RING_SEGS = (() => {
  const pts = (fr, x0, x1, off) => {
    const out = [];
    const n = Math.ceil(Math.abs(x1 - x0) / 12);
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      out.push([x + fr.n[0] * off, lineY(fr, x) + fr.n[1] * off]);
    }
    return out;
  };
  const top = [...pts(RING.rv, -FAR + 10, J[0], -2), ...pts(RING.lv, J[0], FAR - 10, -2).slice(1)];
  const bot = [...pts(RING.lv, FAR - 10, J[0], 2), ...pts(RING.rv, J[0], -FAR + 10, 2).slice(1)];
  return [['M', 'P', ...top[0]], ...top.slice(1).map((p) => ['L', 'P', ...p]), ...bot.map((p) => ['L', 'P', ...p]), ['Z']];
})();
const BEND = {
  myo: finer(MYO),
  edgeOut: finer(EDGE_OUT),
  edgeIn: finer(EDGE_IN),
  ring: RING_SEGS,
  ...Object.fromEntries(Object.entries(PART_SEGS).map(([k, s]) => [k, finer(s)])),
  ...Object.fromEntries(Object.entries(SH.CAV_SEGS).map(([k, s]) => [`cav${k}`, finer(s)])),
};
// The ventricles' free walls, for checks: the first and last drawing
// commands (after the M, counted from 0) of each cavity path that run along
// the free wall's inner surface (right: the muscle's segments 18 to 20; left:
// 54 to 59, up to where the wall thins at the AV groove).
const FREE_WALL = (() => {
  const out = {};
  for (const [r, from, to] of [
    ['rv', MYO_SEG[17][3], MYO_SEG[20][3]],
    ['lv', MYO_SEG[53][3], MYO_SEG[59][3]],
  ]) {
    const ends = BEND[`cav${r}`].slice(1).map(([, , ...n]) => n.slice(-2));
    const at = (p) => ends.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.05);
    out[r] = [at(from) + 1, at(to)];
  }
  return out;
})();
// A curve's handles are not moved as points: each is carried along by the
// map's slope at its end point (a central difference along the handle), so
// that where two curves meet smoothly they still do once bent, however
// quickly the motion changes along the path.
function bent(segs, M) {
  let s = '';
  let cur = [0, 0];
  let start = cur;
  const pt = (x, y) => `${x.toFixed(1)},${y.toFixed(1)}`;
  const handle = (m, [ax, ay], [hx, hy]) => {
    const dx = hx - ax;
    const dy = hy - ay;
    const l = Math.hypot(dx, dy);
    const [px, py] = m(ax, ay);
    if (l < 1e-6) return [px, py];
    const e = 0.5 / l;
    const [x1, y1] = m(ax + dx * e, ay + dy * e);
    const [x0, y0] = m(ax - dx * e, ay - dy * e);
    return [px + (x1 - x0) / (2 * e), py + (y1 - y0) / (2 * e)];
  };
  for (const [c, map, ...n] of segs) {
    s += c;
    const m = M[map];
    if (c === 'C') {
      const end = [n[4], n[5]];
      const h1 = handle(m, cur, [n[0], n[1]]);
      const h2 = handle(m, end, [n[2], n[3]]);
      const [x, y] = m(...end);
      s += `${pt(...h1)} ${pt(...h2)} ${pt(x, y)}`;
      cur = end;
      continue;
    }
    for (let i = 0; i < n.length; i += 2) {
      const [x, y] = m(n[i], n[i + 1]);
      s += `${i ? ' ' : ''}${pt(x, y)}`;
    }
    if (c === 'M') start = cur = [n[0], n[1]];
    else if (c === 'L') cur = [n[0], n[1]];
    else if (c === 'Z') cur = start;
  }
  return s;
}

// Affine maps fitted to the point maps, for the pieces moved by a transform.
const ringPts = (v) => {
  const [a, b] = SH.HINGES[v === 'rv' ? 'tricuspid' : 'mitral'];
  return Array.from({ length: 9 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8]);
};
const square = ([x, y], r = 5) => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]];
const FIT = {
  rvRing: fitter(ringPts('rv'), 'IR'),
  lvRing: fitter(ringPts('lv'), 'IL'),
  A: fitter([...sample(CAV.ra, 8), ...sample(CAV.la, 8)], 'P'),
  his: fitter(sample(WIRES.his[0].d, 2), 'S'),
  sa: fitter(square(SA_NODE), 'P'),
  ra: fitter(sample(CAV.ra, 6), 'IR'),
  la: fitter(sample(CAV.la, 6), 'IL'),
  apex: fitter(square(SITES.ventricle[0], 8), 'P'),
};

// The outline on the screen (exported for figures that place labels by it).
const OUTLINE_SCREEN = sample(OUTLINE).map(([x, y]) => S(x, y));

// The great vessels in screen units: the original's shapes are drawn as
// they are (see heartView); these are their centre lines and widths, for
// figures that label them. For each: d, the centre line; w, the width. For
// the arteries and venae cavae: root, where it meets the heart (for the
// arteries, the middle of the valve); start, where d begins. For the
// arteries: axis, the unit vector up the vessel at its root.
const VESSELS = (() => {
  const pt = ([x, y]) => `${f1(x)},${f1(y)}`;
  const up = ([x, y]) => [f1(x * cosT - y * sinT), f1(x * sinT + y * cosT)];
  const aRoot = S(...OUTFLOW.lv.valve).map(f1);
  const pRoot = S(...OUTFLOW.rv.valve).map(f1);
  const v = {
    aorta: { root: aRoot, start: aRoot, axis: up(OUTFLOW.lv.axis), w: 30 },
    pulmonary: { root: pRoot, start: pRoot, axis: up(OUTFLOW.rv.axis), w: 26 },
    svc: { root: [77, 137], start: [77, 137], w: 36 },
    ivc: { root: [64, 232], start: [64, 232], w: 26 },
  };
  v.aorta.d = `M ${pt(aRoot)} C 164,158 128,128 122,96 C 116,62 118,22 150,17 C 176,13 190,30 190,58`;
  v.aorta.dDesc = 'M 190,58 L 190,108';
  v.pulmonary.d = `M ${pt(pRoot)} C 137,160 140,114 149,93 C 154,84 162,80 170,80`;
  v.lpa = { d: 'M 170,80 C 198,78 222,75 246,75', w: 18, end: [246, 75] };
  v.rpa = { d: 'M 170,80 C 125,80 75,82 32,82', w: 16 };
  v.branches = [
    { d: 'M 112,40 C 100,30 88,20 78,12', w: 14 },
    { d: 'M 150,18 L 150,6', w: 11 },
    { d: 'M 172,22 C 178,14 184,8 190,4', w: 12 },
  ];
  v.desc = 190;
  v.svc.d = 'M 77,137 L 77,25';
  v.ivc.d = 'M 64,232 L 64,322';
  v.pv = { d: 'M 214,104 L 254,101 M 214,129 L 254,133', w: 14 };
  return v;
})();

// Geometry for figures that label the relaxed picture (js/diagrams-heart.js).
// toScreen maps the local frame to the picture's viewBox; TILT and CX/CY give
// the transform for drawing in the local frame. Read-only: do not mutate.
export const HEART_GEO = Object.freeze({
  VIEW,
  TILT,
  CX,
  CY,
  toScreen: S,
  sample,
  OUTLINE,
  OUTLINE_SCREEN,
  CAV,
  SA_NODE,
  WIRES,
  LABELS,
  // The great vessels in screen units: for each outlet artery (aorta,
  // pulmonary) and vena cava (svc, ivc): root, where it meets the heart;
  // start, where its centre line begins; w, its width; d, the centre line
  // (see VESSELS).
  VESSELS: Object.freeze(Object.fromEntries(Object.entries(VESSELS).map(([k, v]) => [k, typeof v === 'object' ? Object.freeze({ ...v }) : v]))),
  // The outlet valves in the local frame: for rv (the pulmonary valve) and
  // lv (the aortic valve), valve: the valve's centre; w: its width.
  OUTFLOW: Object.freeze(Object.fromEntries(Object.entries(OUTFLOW).map(([k, v]) => [k, Object.freeze({ valve: v.valve, w: v.w })]))),
});

// heartView(parent, { legend, motion })
//   legend  a key to the wave colours under the picture
//   motion  a "Show contraction" checkbox under the picture (on to start with)
// Returns { svg, light(act), move(mech), set({ block, pathway, site }) }.
let uid = 0;
export function heartView(parent, { legend = false, motion = false } = {}) {
  const id = `hv${++uid}`;
  const fig = h('figure', { className: 'ecg-plane ecg-heart' }, parent);
  h('figcaption', { textContent: 'The heart from the front, cut open' }, fig);
  const svg = el('svg', { viewBox: VIEW, class: 'ecg-svg' }, fig);
  svg.setAttribute('role', 'img');
  svg.setAttribute(
    'aria-label',
    'The heart seen from the front and cut open: right and left atria above, right and left ventricles below, ' +
      'with the conduction system. A wave of activation sweeps through it as the beat plays.',
  );

  const defs = el('defs', {}, svg);
  const clipPaths = {};
  const clip = (name, d) => {
    const cp = el('clipPath', { id: `${id}-${name}` }, defs);
    clipPaths[name] = el('path', { d }, cp);
    return `url(#${id}-${name})`;
  };
  const LOCAL = `translate(${CX} ${CY}) rotate(${TILT})`;
  const f = (v) => v.toFixed(1);
  // The left ventricle's region fades out across the seam (see SEAM): white
  // beyond it, black on the far side, grey steps between.
  const seamMask = () => {
    const m = el('mask', { id: `${id}-seam`, maskUnits: 'userSpaceOnUse', x: -300, y: -300, width: 600, height: 600 }, defs);
    const pts = (list) => list.map((p) => p.map(f).join(',')).join(' ');
    el('rect', { x: -300, y: -300, width: 600, height: 600, fill: '#fff' }, m);
    // Black on the far side: closed round through the right ventricle and
    // down the septum's right face, stopping short of its foot so that the
    // outline does not cross itself (and never reaches the left ventricle's
    // own muscle beside the septum).
    const far = seamAt(-SEAM_H);
    const septR = [SEPT.rv.from, ...SEPT.rv.segs.slice(0, -1).map((c) => [c[4], c[5]])];
    el('polygon', { points: pts([...far, [-300, 300], [-300, -300], [SEPT.rv.from[0], -300], ...septR]), fill: '#000' }, m);
    const K = 10;
    for (let i = 0; i < K; i++) {
      const a = seamAt(-SEAM_H + (2 * SEAM_H * i) / K);
      const b = seamAt(-SEAM_H + (2 * SEAM_H * (i + 1)) / K);
      const v = Math.round((255 * (i + 0.5)) / K);
      // (A hair wider than its step, so no gap shows between steps.)
      const b2 = seamAt(-SEAM_H + (2 * SEAM_H * (i + 1.05)) / K);
      el('polygon', { points: pts([...a, ...(i === K - 1 ? b : b2).slice().reverse()]), fill: `rgb(${v},${v},${v})` }, m);
    }
    return `url(#${id}-seam)`;
  };
  const g = el('g', { transform: LOCAL }, svg);

  // Everything that moves is registered with the map it moves by: a name
  // in the maps of the moment, or a function giving an affine map.
  const moving = [];
  const mv = (e, map, hidden) => {
    moving.push({ e, map, hidden });
    return e;
  };
  // Paths rebuilt as the heart bends (see BEND).
  const bending = [];
  const bend = (e, name) => {
    bending.push({ e, segs: BEND[name] });
    return e;
  };
  const REST = mapsFor(null);
  const restD = (name) => bent(BEND[name], REST);
  // The original's other shapes, drawn as they are.
  const VCLASS = {
    inferior_vena_cava: 'ven',
    pulmonary_vein_2: 'art',
    pulmonary_vein_1: 'art',
    pulmonary_artery_2: 'ven',
    aorta: 'art',
    superior_vena_cava: 'ven',
    pulmonary_artery_1: 'ven',
  };
  const shapes = (list, parentG, cls) => {
    for (const [name, d] of list) el('path', { d, class: cls || `hv-vessel ${VCLASS[name] || ''}`.trim(), 'data-part': name }, parentG);
  };

  // Behind the heart: the inferior vena cava and the pulmonary veins. (The
  // original's piece of descending aorta below the heart is left out: it is
  // joined to nothing else in view, so it would float loose as the heart
  // draws in. What the heart uncovers of the others stays joined to them.)
  shapes(SH.BACK.filter(([name]) => name !== 'rect4838'), el('g', { class: 'hv-vessels' }, g));
  // The cavities, under the muscle (each atrium and its ventricle overlap a
  // little along the ring line, so no seam shows).
  for (const r of ['ra', 'la', 'rv', 'lv']) {
    const c = bend(el('path', { d: restD(`cav${r}`), class: 'hv-cav' }, g), `cav${r}`);
    if (FREE_WALL[r]) c.setAttribute('data-wall', FREE_WALL[r].join(','));
  }
  // The openings of the AV valves (a lighter patch), moving with the ring.
  const ringG = {};
  for (const [name, v] of Object.entries(AV_VALVES)) {
    ringG[name] = { patch: mv(el('g', {}, g), v.map) };
    shapes(v.patches, ringG[name].patch, 'hv-opening');
  }
  // Between the cavities and the muscle: the right pulmonary artery, the
  // aorta, the superior vena cava.
  shapes(SH.MID, el('g', { class: 'hv-vessels mid' }, g));

  // Muscle: a rest fill, then a group per region with its wave layers, all
  // clipped to the muscle; the region boundaries are redrawn as it bends.
  const regions = {};
  const bodyClip = clip('body', restD('myo'));
  bend(clipPaths.body, 'myo');
  const body = el('g', { 'clip-path': bodyClip, id: `${id}-body` }, g);
  el('rect', { x: -300, y: -300, width: 600, height: 600, class: 'hv-rest' }, body); // fills hairline seams
  for (const rid of REGION_IDS) {
    const ref = clip(rid, restD(rid));
    // The atria's boundaries stay put (the atria are at rest while the
    // ventricles move them); the ventricles' are redrawn.
    if (rid !== 'ra' && rid !== 'la') bend(clipPaths[rid], rid);
    const rg = el('g', { 'clip-path': ref, class: `hv-region hv-${rid}` }, body);
    if (rid === 'lv') rg.setAttribute('mask', seamMask());
    el('rect', { x: -150, y: -150, width: 300, height: 320, class: 'hv-rest' }, rg);
    regions[rid] = { dep: el('g', {}, rg), rep: el('g', {}, rg) };
  }
  // The fibrous ring between atria and ventricles: it does not conduct.
  bend(el('path', { d: restD('ring'), class: 'hv-ring' }, body), 'ring');

  // Wave slots, one per source and region, created hidden.
  const slots = {};
  for (const [src, s] of Object.entries(SOURCES)) {
    for (const rid of s.regions) {
      const k = s.k || 1;
      const at = { cx: s.c[0], cy: s.c[1] };
      const mk = (parentG, tag, cls, extra = {}) => {
        const e = el(tag, { ...at, ...extra, class: cls }, parentG);
        display(e, false);
        return e;
      };
      const R = regions[rid];
      const ell = (parentG, cls) => mk(parentG, 'ellipse', cls, { rx: 0, ry: 0 });
      // Depolarisation: tint inside the front.
      slots[`dep:${src}:${rid}`] = { s, k, fill: ell(R.dep, 'hv-tint'), front: ell(R.dep, 'hv-front') };
      // Repolarisation growing from the source: rest colour inside the front.
      slots[`rep:${src}:${rid}`] = { s, k, fill: ell(R.rep, 'hv-rest'), front: ell(R.rep, 'hv-rfront') };
      // Repolarisation closing in on the source: rest colour outside the front.
      // A unit hole in a huge square, scaled to the front.
      slots[`back:${src}:${rid}`] = {
        s,
        k,
        out: mk(R.rep, 'path', 'hv-rest', {
          d: 'M -2000,-2000 H 2000 V 2000 H -2000 Z M 1,0 A 1,1 0 1,0 -1,0 A 1,1 0 1,0 1,0 Z',
          'fill-rule': 'evenodd',
        }),
        front: ell(R.rep, 'hv-rfront'),
      };
    }
  }
  // The muscle's edges: outside first, then inside.
  bend(el('path', { d: restD('edgeOut'), class: 'hv-edge' }, g), 'edgeOut');
  bend(el('path', { d: restD('edgeIn'), class: 'hv-edge in' }, g), 'edgeIn');
  // The openings of the venae cavae into the right atrium and of the
  // pulmonary veins into the left, moving with their atrium.
  shapes(SH.RA_DECO, mv(el('g', { class: 'hv-deco ven' }, g), FIT.ra), 'hv-inlet');
  shapes(SH.LA_DECO, mv(el('g', { class: 'hv-deco art' }, g), FIT.la), 'hv-inlet');

  // In front of the cut: the pulmonary trunk and the left pulmonary artery,
  // then the outlet valves' rings. They stay put.
  const front = el('g', { class: 'hv-vessels front' }, g);
  shapes(SH.FRONT, front);
  shapes(SH.PULM_RING, el('g', { class: 'hv-root ven' }, front), 'hv-root-part');
  shapes(SH.AORT_RING, el('g', { class: 'hv-root art' }, front), 'hv-root-part');
  // Outlet valves: two cusps each, hinged at the ring (see OUTFLOW).
  const cusps = {};
  const flows = {}; // a faint flow arrow for each of the four valves
  for (const [name, k, cls] of [
    ['aortic', 'lv', 'art'],
    ['pulmonary', 'rv', 'ven'],
  ]) {
    const { valve: [x, y], w, axis } = OUTFLOW[k];
    const phi = (Math.atan2(axis[0], -axis[1]) * 180) / Math.PI; // the ring's frame: x across, y toward the ventricle
    const vg = el('g', { transform: `translate(${f(x)} ${f(y)}) rotate(${f(phi)})` }, front);
    const hw = w / 2 - 2;
    const cg = el('g', { class: `hv-cusps ${cls}` }, vg);
    cusps[name] = [-1, 1].map((side) => {
      const hx = side * hw;
      const L = hw + 0.6;
      const d = `M ${f(hx)},0 q ${f((-side * L) / 2)},2.4 ${f(-side * L)},0`;
      return { e: el('path', { d }, cg), side, hx, hy: 0 };
    });
    // Blood leaving through the open valve.
    flows[name] = el('path', { d: 'M 0,3 L 0,-15 M -4,-10 L 0,-15 L 4,-10', class: 'hv-flow' }, vg);
    display(flows[name], false);
  }
  // A window in the pulmonary trunk and its valve ring, where they lie in
  // front of the top of the septum: there they are drawn see-through, with a
  // dashed edge, so the AV node and the bundle of His are seen behind them.
  {
    const m = el('mask', { id: `${id}-window`, maskUnits: 'userSpaceOnUse', x: -300, y: -300, width: 600, height: 600 }, defs);
    el('rect', { x: -300, y: -300, width: 600, height: 600, fill: '#fff' }, m);
    el('path', { d: WINDOW, fill: '#4a4a4a' }, m);
    front.setAttribute('mask', `url(#${id}-window)`);
    const cp = el('clipPath', { id: `${id}-trunk` }, defs);
    shapes([...SH.FRONT, ...SH.PULM_RING], cp, 'hv-clip');
    el('path', { d: WINDOW, class: 'hv-window', 'clip-path': `url(#${id}-trunk)` }, g);
  }

  // Inlet valve leaflets (as drawn: open), turned about their hinges to
  // shut; the chordae from their free edges to the papillary muscles.
  const leaflets = {};
  for (const [name, v] of Object.entries(AV_VALVES)) {
    const vg = mv(el('g', { class: 'hv-leaflets' }, g), v.map);
    ringG[name].leaf = vg;
    leaflets[name] = v.leaflets.map((l, i) => {
      const e = el('path', { d: l.d, class: 'hv-leaflet', 'data-tip': v.meetAt[i].map(f1).join(',') }, vg);
      return { e, hinge: l.hinge, shut: v.shut[i] };
    });
    // Blood flowing in through the open valve: a faint arrow down the ring's
    // normal, shown only while it flows.
    const fr = RING[name === 'tricuspid' ? 'rv' : 'lv'];
    const [ox, oy] = fr.o;
    const P = (a, b) => `${f(ox + fr.n[0] * a + fr.u[0] * b)},${f(oy + fr.n[1] * a + fr.u[1] * b)}`;
    flows[name] = el('path', { d: `M ${P(-8, 0)} L ${P(22, 0)} M ${P(16, -4.5)} L ${P(22, 0)} L ${P(16, 4.5)}`, class: 'hv-flow' }, vg);
    display(flows[name], false);
  }
  const chords = el('path', { class: 'hv-chord' }, g);

  // Accessory pathways (shown only with pre-excitation).
  const acc = {};
  // Wires: a rest line per piece plus two overlays (depolarised tint, front).
  // Each piece moves by an affine map fitted to the wall it runs in; a twig
  // moves with the piece it leaves.
  const wires = {};
  const hosts = {};
  const unmoved = el('g', {}, g);
  for (const [wid, geo] of Object.entries(WIRE_GEO)) {
    const outer = wid === 'pathL' || wid === 'pathR' ? el('g', { class: 'acc' }, g) : g;
    if (outer !== g) {
      acc[wid === 'pathL' ? 'left' : 'right'] = outer;
      display(outer, false);
    }
    wires[wid] = geo.pieces.map((p, i) => {
      // A long piece is redrawn from the point map each frame (its
      // pathLength kept, so the dashes that light it still fit); a short one
      // moves by an affine map fitted to it, a twig with its parent's when
      // that is not redrawn.
      const redrawn = p.len > 60;
      const own = p.kind !== 'twig' || geo.pieces[p.parent].len > 60;
      const key = `${wid}${own ? i : p.parent}`;
      const hidden = outer === g ? undefined : () => outer.style.display === 'none';
      const host = redrawn ? (outer === g ? unmoved : outer) : (hosts[key] ||= mv(el('g', {}, outer), fitter(p.kind === 'twig' && !own ? geo.pieces[p.parent].pts : p.pts, WIRE_MAP[wid]), hidden));
      const segs = redrawn && finer(parseD(p.d, WIRE_MAP[wid]));
      if (wid === 'rbb' && i === 1) {
        // The moderator band: a strap of muscle that carries the right bundle
        // branch across the cavity to the papillary muscle on the free wall.
        el('path', { d: p.d, class: 'hv-band edge' }, host);
        el('path', { d: p.d, class: 'hv-band' }, host);
      }
      const path = (cls) => {
        const e = el('path', { d: p.d, class: cls }, host);
        if (redrawn) {
          e.setAttribute('pathLength', p.len.toFixed(2));
          bending.push({ e, segs });
        }
        return e;
      };
      path(`hv-w ${p.kind}`);
      const tint = path(`hv-w ${p.kind} tint`);
      const front2 = path(`hv-w ${p.kind} front`);
      display(tint, false);
      display(front2, false);
      return { p, tint, front: front2 };
    });
  }
  const sa = el('ellipse', { cx: SA_NODE[0], cy: SA_NODE[1], rx: 5.5, ry: 4, class: 'hv-node' }, mv(el('g', {}, g), FIT.sa));

  // A cross on each bundle branch, shown when it is blocked.
  const cross = ([x, y], map) => {
    const c = el('g', { class: 'block' }, g);
    mv(c, fitter(square([x, y]), map), () => c.style.display === 'none');
    el('path', { d: `M ${x - 5},${y - 5} L ${x + 5},${y + 5} M ${x - 5},${y + 5} L ${x + 5},${y - 5}` }, c);
    display(c, false);
    return c;
  };
  const blocks = { right: cross(BLOCK_AT.right, 'IR'), left: cross(BLOCK_AT.left, 'IL') };
  const foci = mv(el('g', {}, g), 'A');
  const fociEntry = moving[moving.length - 1];
  const FOCUS_MAP = { junction: 'his', ventricle: 'apex' };

  // Labels are upright (outside the tilted group) but follow their cavity:
  // placed where they sit at rest, then shifted (one write each).
  const labels = LABELS.map(([s, x, y]) => {
    const [sx, sy] = S(x, y);
    const t = el('text', { x: sx.toFixed(1), y: (sy + 4).toFixed(1), class: 'heart-label', 'text-anchor': 'middle' }, svg);
    t.textContent = s;
    return { t, x, y, sx, sy, map: s === 'RA' || s === 'RV' ? 'IR' : 'IL' };
  });
  // The vessels' short names, beside them (screen units).
  const V = VESSELS;
  const vlab = el('g', { class: 'hv-vlabels' }, svg);
  for (const [s, x, y, anchor] of [
    ['SVC', 31, 62, 'end'],
    ['IVC', V.ivc.root[0] - V.ivc.w / 2 - 3, 300, 'end'],
    ['Ao', V.desc + 15, 40, 'start'],
    ['PA', V.lpa.end[0] + 4, V.lpa.end[1] + 4, 'start'],
  ]) {
    el('text', { x: f(x), y: f(y), class: 'hv-vlabel', 'text-anchor': anchor }, vlab).textContent = s;
  }
  // Keep the names legible when the picture is drawn small: below about
  // 270 px wide they grow (in the picture's units) so that they stay at least
  // 11.5 px (chambers) and 9.5 px (vessels) on screen.
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      const w = svg.getBoundingClientRect().width;
      const vb = svg.viewBox && svg.viewBox.baseVal;
      if (!w || !vb || !vb.width) return;
      const unit = w / vb.width; // px per unit
      svg.style.setProperty('--hv-lab', `${Math.min(18, Math.max(13, 11.5 / unit)).toFixed(1)}px`);
      svg.style.setProperty('--hv-vlab', `${Math.min(15, Math.max(10, 9.5 / unit)).toFixed(1)}px`);
    }).observe(svg);
  }

  if (legend) {
    const key = h('div', { className: 'heart-key' }, fig);
    for (const [cls, text] of [
      ['dep', 'depolarising'],
      ['done', 'depolarised'],
      ['rep', 'repolarising'],
    ]) {
      const item = h('span', { className: `heart-key-item ${cls}` }, key);
      h('i', {}, item);
      h('span', { textContent: text }, item);
    }
  }

  // Contraction. The picture follows the beat's mechanics (move) unless the
  // reader turns it off, when it stays relaxed.
  let lastMech = null;
  let moveOn = true;
  if (motion) {
    const lab = h('label', { className: 'heart-motion' }, fig);
    const box = h('input', { type: 'checkbox', checked: true }, lab);
    h('span', { textContent: 'Show contraction' }, lab);
    box.onchange = () => {
      moveOn = box.checked;
      applyMech(lastMech);
    };
  }

  function applyMech(mech) {
    const m = moveOn ? mech : null;
    const M = mapsFor(m);
    for (const [k, fit] of Object.entries(FIT)) M[k] = fit(M);
    // (A piece that is hidden, such as an accessory pathway or a block mark,
    // is left relaxed, and moved when it is next shown.)
    for (const { e, map, hidden } of moving) put(e, 'transform', hidden && hidden() ? 'matrix(1 0 0 1 0 0)' : matrix(typeof map === 'function' ? map(M) : M[map]));
    for (const { e, segs } of bending) put(e, 'd', bent(segs, M));
    for (const { t, x, y, sx, sy, map } of labels) {
      const [mx, my] = S(...M[map](x, y));
      put(t, 'transform', `translate(${(mx - sx).toFixed(1)} ${(my - sy).toFixed(1)})`);
    }
    const open = m ? m.opening : { tricuspid: 1, mitral: 1, pulmonary: 0, aortic: 0 };
    // Leaflets: shut by their angle, scaled down as the valve opens.
    const leafM = {};
    for (const [name, v] of Object.entries(AV_VALVES)) {
      const R = M[v.map];
      leafM[name] = leaflets[name].map((l) => {
        const a = l.shut * (1 - open[name]);
        put(l.e, 'transform', `rotate(${a.toFixed(1)} ${l.hinge[0]} ${l.hinge[1]})`);
        const th = (a * Math.PI) / 180;
        const c = Math.cos(th);
        const s = Math.sin(th);
        const [hx, hy] = l.hinge;
        return (x, y) => apply(R, hx + (x - hx) * c - (y - hy) * s, hy + (x - hx) * s + (y - hy) * c);
      });
    }
    // Chordae: each point on a leaflet moves with it; the rest with the wall.
    let cd = '';
    for (const c of SH.CORDS) {
      const onLeaf = leafM[c.v][c.leaf];
      const wall = M[c.v === 'tricuspid' ? 'IR' : 'IL'];
      let s = '';
      c.pts.forEach(([x, y, on], i) => {
        const [px, py] = on ? onLeaf(x, y) : wall(x, y);
        s += `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`;
      });
      cd += s;
    }
    put(chords, 'd', cd);
    for (const [name, list] of Object.entries(cusps)) {
      const a = 25 - 115 * open[name]; // shut: sagging 25 degrees; open: flat against the wall
      for (const c of list) put(c.e, 'transform', `rotate(${(-c.side * a).toFixed(1)} ${c.hx.toFixed(1)} ${c.hy.toFixed(1)})`);
    }
    for (const [name, e] of Object.entries(flows)) {
      const fl = m ? m.flow[name] : 0;
      display(e, fl > 0.05);
      if (fl > 0.05) put(e, 'opacity', (0.15 + 0.45 * fl).toFixed(2));
    }
  }
  applyMech(null);

  let block = null;
  let shown = new Set();

  function drawWire(wid, dep, rep, front) {
    const geo = WIRE_GEO[wid];
    let sDep = dep * geo.total;
    let showFront = front;
    const cut = wid === 'rbb' ? block === 'right' && BLOCK_DIST.right : wid === 'lbb' ? block === 'left' && BLOCK_DIST.left : false;
    if (cut !== false && sDep >= cut) {
      sDep = cut;
      showFront = false;
    }
    const sRep = rep * geo.total;
    for (const { p, tint, front: fr } of wires[wid]) {
      // A blocked branch: only the stem before the cross conducts.
      const reach = cut !== false && p.start + 0.01 >= cut ? -1 : sDep - p.start;
      const a = Math.max(0, Math.min(p.len, sRep - p.start));
      const b = Math.max(0, Math.min(p.len, reach));
      const on = b > a + 0.01;
      display(tint, on);
      if (on) {
        put(tint, 'stroke-dasharray', `${(b - a).toFixed(2)} 4000`);
        put(tint, 'stroke-dashoffset', (-a).toFixed(2));
      }
      const fOn = showFront && reach > 0 && reach < p.len + 6;
      display(fr, fOn);
      if (fOn) {
        const fl = Math.min(b, 9);
        put(fr, 'stroke-dasharray', `${fl.toFixed(2)} 4000`);
        put(fr, 'stroke-dashoffset', (-(b - fl)).toFixed(2));
      }
    }
  }

  return {
    svg,
    // act: the result of activationAt(beat, t). The older { on, repol }
    // lists of region ids are still accepted.
    light(act = {}) {
      const waves = act.waves || legacyWaves(act);
      const used = new Set();
      const wireState = {};
      for (const w of waves) {
        for (const rid of w.regions) {
          if (rid in WIRES || rid === 'sa') {
            const st = (wireState[rid] ||= { dep: 0, rep: 0, front: false });
            if (w.kind === 'rep') st.rep = Math.max(st.rep, w.p);
            else {
              st.dep = Math.max(st.dep, w.p);
              st.front = st.front || w.front;
            }
            continue;
          }
          const key = `${w.kind === 'rep' ? (w.back ? 'back' : 'rep') : 'dep'}:${w.src}:${rid}`;
          const slot = slots[key];
          if (!slot) continue;
          used.add(key);
          const { s, k } = slot;
          const r = w.kind === 'rep' && w.back ? s.r1 - w.p * (s.r1 - s.r0) : s.r0 + w.p * (s.r1 - s.r0);
          const rx = Math.max(0.01, r).toFixed(2);
          const ry = Math.max(0.01, r * k).toFixed(2);
          if (slot.out) {
            display(slot.out, true);
            put(slot.out, 'transform', `translate(${s.c[0]} ${s.c[1]}) scale(${rx} ${ry})`);
          } else {
            display(slot.fill, true);
            put(slot.fill, 'rx', rx);
            put(slot.fill, 'ry', ry);
          }
          display(slot.front, !!w.front);
          if (w.front) {
            put(slot.front, 'rx', rx);
            put(slot.front, 'ry', ry);
          }
        }
      }
      for (const key of shown) {
        if (used.has(key)) continue;
        const slot = slots[key];
        display(slot.out || slot.fill, false);
        display(slot.front, false);
      }
      shown = used;
      for (const wid of Object.keys(WIRES)) {
        const st = wireState[wid];
        drawWire(wid, st ? st.dep : 0, st ? st.rep : 0, st ? st.front : false);
      }
      const n = wireState.sa;
      const live = n && n.dep > 0 && n.rep < 1;
      sa.classList.toggle('on', !!(live && n.front));
      sa.classList.toggle('done', !!(live && !n.front));
    },
    // mech: the result of mechanicsAt(beat, t), or null for the relaxed heart.
    move(mech = null) {
      lastMech = mech;
      applyMech(mech);
    },
    set({ block: b = null, pathway = null, site = null } = {}) {
      block = b;
      display(blocks.right, b === 'right');
      display(blocks.left, b === 'left');
      display(acc.left, pathway === 'left');
      display(acc.right, pathway === 'right');
      foci.replaceChildren();
      fociEntry.map = FOCUS_MAP[site] || 'A';
      applyMech(lastMech);
      const small = site === 'af';
      for (const [x, y] of SITES[site] || []) {
        const fc = el('g', { class: 'focus' }, foci);
        el('circle', { cx: x, cy: y, r: small ? 3.5 : 5.5, class: 'focus-ring' }, fc);
        el('circle', { cx: x, cy: y, r: small ? 3.5 : 5.5, class: 'focus-dot' }, fc);
      }
    },
  };
}

// Translate the old { on: [...ids], repol: [...ids] } form into waves.
function legacyWaves({ on = [], repol = [] } = {}) {
  const out = [];
  const add = (ids, kind) => {
    for (const rid of ids) {
      const list = rid === 'base' ? ['lv', 'rv'] : [rid];
      for (const r of list) {
        if (r in WIRES || r === 'sa') out.push({ src: r, regions: [r], kind, p: kind === 'dep' ? 1 : 0, front: kind === 'dep' });
        else if (DEFAULT_SRC[r]) {
          if (kind === 'rep') out.push({ src: DEFAULT_SRC[r], regions: [r], kind: 'dep', p: 1, front: false });
          out.push({ src: DEFAULT_SRC[r], regions: [r], kind, back: kind === 'rep', p: 0.5, front: true });
        }
      }
    }
  };
  add(on, 'dep');
  add(repol, 'rep');
  return out;
}
