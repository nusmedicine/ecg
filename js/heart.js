// The heart picture: a four-chamber view from the front, cut open, with the
// conduction system drawn on top. Activation is shown as wavefronts that
// sweep through the muscle (warm), leave it in a quieter "depolarised" tint,
// and are later undone by a repolarisation front (cool).
//
// Everything is drawn in a local frame: the crux (where the four chambers
// meet) at the origin, the long axis vertical, apex down, patient's right on
// the left (-x). The drawing is then tilted so that the apex points down and
// to the patient's left. Vessels and labels are drawn upright.
//
// A wavefront is a growing ellipse centred on a source point, clipped to the
// wall of each region it sweeps. Per frame only a few rx/ry attributes and
// dash offsets change; no paths are rebuilt.
//
// The heart also beats (move): the chambers squeeze and the valves open and
// shut, following mechanicsAt() in engine.js. That too is done mostly with a
// transform on each moving group, so the waves and the wiring, which live
// inside those groups, stay on the walls they belong to. The ventricles do
// not narrow evenly (the valve rings barely narrow), so their outline,
// cavities and the wires near the ring are redrawn instead.

import { el, h } from './widgets.js';

const TILT = -18; // degrees; negative swings the apex to the screen right
const CX = 146; // screen position of the crux
const CY = 150;
const VIEW = '0 0 300 322';

const cosT = Math.cos((TILT * Math.PI) / 180);
const sinT = Math.sin((TILT * Math.PI) / 180);
// Local -> screen.
const S = (x, y) => [CX + x * cosT - y * sinT, CY + x * sinT + y * cosT];

// ---------------------------------------------------------------------------
// Geometry (local frame)
// ---------------------------------------------------------------------------
// The outside of the heart, then the four cavities. Muscle is what lies
// between them. The fibrous ring (y -4 to 6) separates atria from ventricles.
//
// Proportions follow standard four-chamber drawings (NIH BioArt "Human
// Heart", Servier Medical Art heart sections, Wikimedia "Heart normal"): the
// right atrium is the larger atrium and forms the right border, with its
// appendage rising toward the roots of the great arteries; the left atrium
// is smaller and sits high at the back; the right ventricle is a thin-walled
// crescent wrapped round a septum that bulges into it; the left ventricle is
// long, its wall about three times as thick as the right's, and it alone
// forms the apex. The atrial walls are thin.
const OUTLINE =
  'M -30,-88 C -50,-87 -70,-78 -85,-69 C -113.4,-56.5 -114.5,-20.3 -100.7,0.4 L -96.7,4.1 ' + // RA appendage, roof and right border
  'C -107.9,42.8 -110.8,84.7 -93.9,111.7 C -75.3,132.2 -46.9,149.1 -21.6,149.9 ' + // RV free wall to the acute margin, then the under-surface
  'C -9.6,150.3 10.4,174.4 24,177.5 C 39.5,181 69.1,177.1 75.4,165.8 ' + // the apex
  'C 96.9,127.7 104.3,64.6 95.8,3.3 L 91,-1 ' + // LV free wall (left border)
  'C 87,-8.8 88,-18 87,-30.7 C 85.7,-56 62.4,-70.1 37.6,-69 C 26,-69.5 17,-66 13,-61 ' + // left atrium
  'C 9,-54 1,-51 -6,-54 ' + // between the atria, where the great arteries leave
  'C -10,-66 -17,-88 -30,-88 Z'; // back up the appendage
const CAV = {
  ra: 'M -94,-4 C -106,-22 -104,-52 -82,-62 C -66,-70 -46,-79 -30,-80 C -25,-80 -21,-70 -19,-62 C -16,-54 -9,-48 -8,-40 L -8,-4 Z',
  la: 'M 8,-4 L 8,-38 C 10,-50 22,-60 38,-61 C 60,-62 78,-50 79,-30 C 80,-18 79,-10 77,-4 Z',
  rv: 'M -90,6 C -101,44 -103,84 -88,108 C -66,132 -28,150 -4,140 C -18,104 -18,46 -8,6 Z',
  lv: 'M 14,6 C 4,52 8,112 28,148 C 34,163 50,167 58,156 C 76,124 84,64 76,6 Z',
};

// The muscle is split into regions. These shapes only need to be right
// inside the outline; they are clipped to it. The septum bulges into the
// right ventricle: both its faces bow toward -x.
const SEPT = {
  rv: [[-8, 6], [-18, 46], [-18, 104], [-4, 140]], // right-ventricular face, ring to apex end
  lv: [[14, 6], [4, 52], [8, 112], [28, 148]], // left-ventricular face
};
const cmd = (pts) => `C ${pts.map((p) => p.join(',')).join(' ')}`;
const SEPT_RV = cmd(SEPT.rv.slice(1)); // from (-8,6)
const SEPT_LV = cmd(SEPT.lv.slice(1)); // from (14,6)
const SEPT_LV_UP = cmd([SEPT.lv[2], SEPT.lv[1], SEPT.lv[0]]); // the same face, back up to the ring
const RV_END = SEPT.rv[3].join(',');
const LV_END = SEPT.lv[3].join(',');
const PART = {
  ra: 'M -220,1 L 0,1 L 0,-220 L -220,-220 Z',
  la: 'M 0,1 L 220,1 L 220,-220 L 0,-220 Z',
  septum: `M -8,1 L -8,6 ${SEPT_RV} L ${LV_END} ${SEPT_LV_UP} L 14,1 Z`,
  lv: `M 14,1 L 14,6 ${SEPT_LV} L ${RV_END} L 8,230 L 220,230 L 220,1 Z`,
  rv: `M -8,1 L -8,6 ${SEPT_RV} L 8,230 L -220,230 L -220,1 Z`,
};
const REGION_IDS = ['ra', 'la', 'rv', 'septum', 'lv'];

// Where a wave can start. c: centre; k: ellipse aspect (ry/rx); r0: radius
// at which the front first meets the wall (computed if not given);
// regions: the walls it can sweep. Order matters where two waves share a
// region: later sources are drawn on top (so the pre-excitation wave hides
// the normal front where it has already been).
const SA_NODE = [-62, -76]; // where the superior vena cava meets the right atrium
const BAND_END = [-96.6, 98.3]; // where the moderator band meets the RV free wall
const SOURCES = {
  sa: { c: SA_NODE, r0: 0, regions: ['ra', 'la'] },
  low: { c: [-34, -12], r0: 0, regions: ['ra', 'la'] },
  ect: { c: [80, -45], r0: 0, regions: ['ra', 'la'] },
  lvside: { c: [200, 90], regions: ['septum'] }, // far away on the LV side: a nearly straight front
  rvside: { c: [-200, 90], regions: ['septum'] },
  endoL: { c: [42, 112], k: 2.0, regions: ['lv'] }, // inside the cavity: inner wall first, base last
  endoR: { c: BAND_END, r0: 0, regions: ['rv'] },
  septR: { c: [-10, 72], r0: 0, regions: ['rv'] }, // RBBB: from the septum out across the RV
  septL: { c: [7, 72], r0: 0, regions: ['lv'] }, // LBBB: from the septum out across the LV
  focus: { c: [38, 170], r0: 0, regions: ['lv', 'septum', 'rv'] }, // ventricular beat, near the apex
  viaL: { c: [89, 12], r0: 0, regions: ['lv'] }, // accessory pathway insertions
  viaR: { c: [-95, 12], r0: 0, regions: ['rv'] },
};

// Conduction system. Each wire is a tree of pieces; a piece with a parent
// starts where it leaves that parent. kind sets the line weight. The bundle
// branches run just under each face of the septum; the Purkinje fibres run
// just under the inner surface of each free wall (in the middle of the thin
// RV wall), with short twigs into the muscle.
const WIRES = {
  avn: [{ d: 'M -5,-17 C -5,-13 -5,-9 -5,-6', kind: 'node' }], // low in the atrial septum
  his: [{ d: 'M -5,-6 C -2,0 1,8 2,16', kind: 'bundle' }],
  rbb: [
    { d: 'M 2,16 C -6,30 -11,62 -10.5,96', kind: 'bundle' },
    { d: 'M -10.5,96 C -36,98 -66,98 -96.6,98.3', kind: 'bundle', parent: 0 }, // moderator band
    { d: 'M -96.6,98.3 C -105,75.9 -103.5,46 -96.4,16.6', kind: 'purk', parent: 1 },
    { d: 'M -96.6,98.3 C -95.1,102.4 -93.2,106.3 -91,109.9 C -72.2,130.4 -42.6,147.1 -18,146.4', kind: 'purk', parent: 1 },
    { d: 'M -101.7,75.1 L -104.7,75.4', kind: 'twig', parent: 2 },
    { d: 'M -100.8,39.8 L -103.7,39.4', kind: 'twig', parent: 2 },
  ],
  lbb: [
    { d: 'M 2,16 C 4,22 5.6,28 6.2,34.6', kind: 'bundle' },
    { d: 'M 6.2,34.6 C 2.8,73.7 8,116.6 23.1,146.3', kind: 'bundle', parent: 0 },
    { d: 'M 24.3,149.5 C 31,166.3 50.8,172.7 61.2,158.4 C 78.3,128.1 86.4,76 81.9,23.1', kind: 'purk', parent: 1 },
    { d: 'M 41.4,165.6 L 39.3,173.3', kind: 'twig', parent: 2 },
    { d: 'M 69.2,141.3 L 76.6,144.1', kind: 'twig', parent: 2 },
    { d: 'M 79.7,99.1 L 88.6,100.5', kind: 'twig', parent: 2 },
    { d: 'M 83.1,49.4 L 92.1,49.3', kind: 'twig', parent: 2 },
    { d: 'M 13.6,121.8 L 5,124.3', kind: 'twig', parent: 1 },
    { d: 'M 6.3,82.3 L -2.6,83', kind: 'twig', parent: 1 },
  ],
  pathL: [{ d: 'M 84,-16 C 98,-10 102,12 91,24', kind: 'bridge' }],
  pathR: [{ d: 'M -102,-14 C -114,-8 -114,14 -97,24', kind: 'bridge' }],
};

// Where each bundle branch is cut in bundle branch block.
const BLOCK_AT = { right: [-9.7, 68], left: [5.5, 30] };

// Where each kind of pacemaker sits.
const SITES = {
  sa: [SA_NODE],
  atrium: [[80, -45]],
  lowatrium: [[-34, -12]],
  junction: [[-5, -6]],
  ventricle: [[38, 170]],
  af: [
    [-106, -32],
    [-80, -70],
    [-29, -84],
    [28, -66],
    [84, -22],
    [66, -61],
  ],
};

// Papillary muscles: each rises from a ventricular wall (base: two points
// on the cavity's edge) to a tip, from which chordae run to a leaflet of
// the valve above (valve name, leaflet index). An entry without a base is
// not a muscle: its chordae run straight to the wall at tip.
const PAPS = {
  rv: [
    { base: [[-97.7, 78.7], [-95, 91.8]], tip: [-74, 66], valve: 'tricuspid', leaf: 0 }, // anterior, where the moderator band ends
    { tip: [-15.5, 56], valve: 'tricuspid', leaf: 1 }, // the septal leaflet, tied to the septum itself
  ],
  lv: [
    { base: [[20.1, 130.3], [25.1, 142.4]], tip: [36, 100], valve: 'mitral', leaf: 0 }, // posteromedial, low on the septal side
    { base: [[73.3, 112], [76.8, 90.8]], tip: [62, 70], valve: 'mitral', leaf: 1 }, // anterolateral
  ],
};

// The outflow tracts. Each ventricle empties upward through a channel that
// lies in front of the plane of the cut, so they are drawn over it: the right
// ventricle's funnel (infundibulum) rises on the right ventricle's side of
// the septum to the pulmonary valve; the left ventricle's outflow runs up
// beside the septum, under the mitral valve's anterior leaflet, to the aortic
// valve. cav: the channel of blood, an open path (the stretch back to its
// start, inside the ventricle, is filled but not edged); wall: a strip of
// muscle on the side where the channel crosses an atrium, also open (its
// foot, on the ring, is not edged); valve: the centre of the valve and the
// channel's width there. The great arteries leave from the valves. The
// channels' inner edges lie a little into the atrial septum, so that they
// cover the atrial cavities' edges as the atria move.
const OUTFLOW = {
  rv: {
    cav: 'M -36,14 C -32,6 -30,-4 -29.5,-10 L -29,-14 L -27,-48 L -5,-48 L -5,-20 L -5,-10 L -5,-4 L -8,6 C -9,9 -9.5,12 -10,14',
    wall: 'M -35,-4 L -33,-46 L -27.2,-46 L -29.1,-4',
    valve: [-16.4, -36],
    w: 22.6,
  },
  lv: {
    cav: 'M 30,16 C 28.5,10 28,6 28,0 L 28,-4 L 28,-10 L 27,-48 L 5,-48 L 5,-20 L 5,-10 L 5,-4 C 8,-1 12,2 14,6 C 13.5,9 13,12 12.4,16',
    wall: 'M 33,-4 L 32,-46 L 26.8,-46 L 27.6,-4',
    valve: [16.2, -36],
    w: 22.2,
  },
};

// Movement (see mapsFor and move). The apex stays put and the valve plane
// (the fibrous ring) moves down toward it as the ventricles empty; the
// atria hang from their roof, so they are stretched and balloon as it
// descends. The two ventricles move separately, so a late one lags visibly.
//
// The left ventricle empties by squeezing: its cavity narrows toward its own
// point inside a nearly fixed outside, so its thick wall thickens a lot.
// The right ventricle's wall is thin and stays thin: it empties like a
// bellows, its free wall moving in toward the septum (the whole outside of
// the RV closes in) while its base descends, with only a little narrowing
// of the cavity inside the wall.
//
// The valve rings (annuli) narrow only slightly. Just below the ring each
// cavity, and the outside of the RV, follow the ring; further down they take
// on their own motion (taper), so at end-systole each ventricle is a funnel,
// wide at the ring and narrow toward the apex.
const APEX_Y = 176;
const ROOF_Y = -74;
const RING_Y = 6; // the ventricular side of the fibrous ring
const CAV_AT = { ra: [-50, -4], la: [46, -4], rv: [-20, 6], lv: [24, 6] };
const RV_SEPTUM_X = -10; // the outside of the RV closes in toward here
const RING_AT = { rv: -63, lv: 49 }; // the middle of each AV ring
const MOVE = {
  descent: { rv: 0.13, lv: 0.1 }, // valve plane: fraction of the base-apex length it moves at end-systole
  slim: 0.07, // outside of the LV, and of both ventricles at the ring: narrower by this at end-systole
  bellows: 0.4, // outside of the RV below the ring: this fraction of the way in toward the septum
  round: 0.12, // isovolumic contraction: shorter and wider by this per unit of tension
  lv: [0.33, 0.17], // cavity, on top of the outside: narrower, shorter at end-systole
  rv: [0.12, 0.05],
  ring: 0.04, // AV rings: narrower than the outside around them by this (about 10% in all)
  taper: 70, // how far below the ring a cavity takes to go from the ring's motion to its own
  kick: 0.18, // atrial cavity: narrower and shorter at the peak of the kick
  kickSlim: 0.04, // outside of the atria at the kick
  reservoir: [0.06, 0.05], // atria during ventricular systole: outside and cavity wider
};
// The inlet valves: hinge points on the ring (one leaflet from each side of
// the opening) and leaflet length (a little over half the opening, so that
// shut leaflets meet). Angles in degrees, measured from lying across the
// opening; positive swings a leaflet down into the ventricle.
const AV_VALVES = {
  tricuspid: { map: 'rvRing', hinges: [[-86, 5], [-40, 5]], len: 23.6, open: 72, shut: -7 },
  mitral: { map: 'lvRing', hinges: [[28, 5], [70, 5]], len: 21.6, open: 74, shut: -7 },
};

const LABELS = [
  ['RA', -64, -32],
  ['LA', 44, -32],
  ['RV', -58, 48],
  ['LV', 50, 118],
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
  const outline = sample(OUTLINE);
  const all = [...outline, ...Object.values(CAV).flatMap((d) => sample(d))];
  for (const id of REGION_IDS) {
    const part = sample(PART[id]);
    REGION_PTS[id] = [...all.filter((p) => inside(p, part)), ...part.filter((p) => inside(p, outline))];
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
  left: along(WIRE_GEO.lbb.pieces[0].pts, BLOCK_AT.left),
};

// Old-style light({ on, repol }) names a region with no source; use these.
const DEFAULT_SRC = { ra: 'sa', la: 'sa', septum: 'lvside', lv: 'endoL', rv: 'endoR' };

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------
let uid = 0;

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
const about = (sx, sy, x, y) => [sx, 0, 0, sy, x - sx * x, y - sy * y];
const mul = (P, Q) => [
  P[0] * Q[0] + P[2] * Q[1],
  P[1] * Q[0] + P[3] * Q[1],
  P[0] * Q[2] + P[2] * Q[3],
  P[1] * Q[2] + P[3] * Q[3],
  P[0] * Q[4] + P[2] * Q[5] + P[4],
  P[1] * Q[4] + P[3] * Q[5] + P[5],
];
const mix = (P, Q) => P.map((v, i) => (v + Q[i]) / 2);
const matrix = (M) => `matrix(${M.map((v) => +v.toFixed(4)).join(' ')})`;
const apply = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

// From map P at the ring to map Q further down (see MOVE.taper).
const taper = (P, Q) => {
  if (P === Q) return (x, y) => apply(P, x, y);
  return (x, y) => {
    const w = smooth((y - RING_Y) / MOVE.taper);
    const [px, py] = apply(P, x, y);
    const [qx, qy] = apply(Q, x, y);
    return [px + (qx - px) * w, py + (qy - py) * w];
  };
};

// Where everything sits for a given state of the mechanics (null: relaxed).
// Affine maps: A atria; VR, VL the outside of each ventricle below the ring
// (Vm between them); ra, la, rv, lv each cavity; rvRing, lvRing each AV ring
// and its valve; his the septum between the rings; bridgeL/R across the
// ring. Point maps (functions): Crv, Clv each ventricular cavity, following
// its ring at the top and its own map lower down; P any point of the outline
// or a region boundary, blending A into the ventricles across the ring and
// VR into VL across the septum, so the outline bends rather than tears.
function mapsFor(mech) {
  const k = mech ? mech.contraction : { ra: 0, la: 0, rv: 0, lv: 0 };
  const e = mech ? mech.emptied : { rv: 0, lv: 0 };
  const side = (v) => {
    const ep = Math.max(0, e[v]);
    // Isovolumic rounding: shorter and wider at constant area while the
    // muscle tenses, gone by the end of ejection.
    const r = MOVE.round * k[v] * (1 - ep);
    const sy = (1 - MOVE.descent[v] * e[v]) * (1 - r); // the kick lifts the valve plane a little
    const base = about((1 - MOVE.slim * e[v]) * (1 + r), sy, 0, APEX_Y); // a little wider after the kick
    // The RV's outside closes in on the septum (and bulges a little with the
    // atrial kick); the LV's outside barely moves.
    const outer = v === 'rv' ? about((1 - MOVE.bellows * e[v]) * (1 + r), sy, RV_SEPTUM_X, APEX_Y) : base;
    const [nx, ny] = MOVE[v];
    // The atrial kick (e below 0) fills the RV by its outside and widens the
    // LV's cavity.
    const cav = mul(outer, about(1 - nx * (v === 'rv' ? ep : e[v]), 1 - ny * ep, ...CAV_AT[v]));
    const ring = mul(base, about(1 - MOVE.ring * ep, 1, RING_AT[v], RING_Y));
    return { base, outer, cav, ring, ep, wall: taper(base, outer), inner: taper(ring, cav) };
  };
  const R = side('rv');
  const L = side('lv');
  const ringY = (M) => M[3] + M[5]; // where the valve plane (y = 1) has gone
  const ring = (ringY(R.base) + ringY(L.base)) / 2;
  const ep = (R.ep + L.ep) / 2;
  const kA = (k.ra + k.la) / 2;
  const A = about((1 + MOVE.reservoir[0] * ep) * (1 - MOVE.kickSlim * kA), (ring - ROOF_Y) / (1 - ROOF_Y), 0, ROOF_Y);
  const atrium = (v) => mul(A, about((1 - MOVE.kick * k[v]) * (1 + MOVE.reservoir[1] * ep), 1 - MOVE.kick * k[v], ...CAV_AT[v]));
  const M = {
    A,
    VR: R.outer,
    VL: L.outer,
    Vm: mix(R.outer, L.outer),
    ra: atrium('ra'),
    la: atrium('la'),
    rv: R.cav,
    lv: L.cav,
    rvRing: R.ring,
    lvRing: L.ring,
    his: mix(R.ring, L.ring),
    bridgeL: mix(A, L.base),
    bridgeR: mix(A, R.base),
    Crv: R.inner,
    Clv: L.inner,
  };
  M.P = (x, y) => {
    const wV = smooth((y + 4) / 10);
    const wL = smooth((x + 20) / 45);
    const [ax, ay] = apply(A, x, y);
    const [rx, ry] = R.wall(x, y);
    const [lx, ly] = L.wall(x, y);
    const vx = rx + (lx - rx) * wL;
    const vy = ry + (ly - ry) * wL;
    return [ax + (vx - ax) * wV, ay + (vy - ay) * wV];
  };
  // The outflow tracts: with the atria above the ring, with the cavity below.
  const blend = (inner) => (x, y) => {
    const w = smooth((y + 12) / 20);
    const [ax, ay] = apply(A, x, y);
    const [cx, cy] = inner(x, y);
    return [ax + (cx - ax) * w, ay + (cy - ay) * w];
  };
  M.Orv = blend(R.inner);
  M.Olv = blend(L.inner);
  return M;
}

// An affine map that follows a point map over a set of points as closely as
// possible (least squares): for pieces drawn with a transform, such as the
// wires, where they cross from the ring's motion to the cavity's. The points
// are thickened sideways so that a straight piece still fixes the map.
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
    return [ax, ay, cx, cy, ex, ey];
  };
}

// Paths that bend with the heart: commands with a map name for their points,
// any map from mapsFor (affine or point map).
const parse = (d, map = 'P') => {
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
function finer(segs, n = 4) {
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
    for (let i = 0; i < n; i++) {
      const a = i / n;
      const b = (i + 1) / n;
      const h = (b - a) / 3;
      const [pa, qa] = at(a);
      const [da, ea] = slope(a);
      const [pb, qb] = i === n - 1 ? [x3, y3] : at(b);
      const [db, eb] = slope(b);
      out.push(['C', map, pa + h * da, qa + h * ea, pb - h * db, qb - h * eb, pb, qb]);
    }
    cur = [x3, y3];
  }
  return out;
}
// A papillary muscle: a tapering finger from its base on the cavity wall to
// a rounded tip, closed straight across its base (on the wall's edge line).
function papD({ base: [b1, b2], tip }) {
  const n2 = (p) => p.map((v) => +v.toFixed(1)).join(',');
  const mid = [(b1[0] + b2[0]) / 2, (b1[1] + b2[1]) / 2];
  const L = Math.hypot(tip[0] - mid[0], tip[1] - mid[1]);
  const d = [(tip[0] - mid[0]) / L, (tip[1] - mid[1]) / L];
  let n = [-d[1], d[0]];
  if (n[0] * (b1[0] - mid[0]) + n[1] * (b1[1] - mid[1]) < 0) n = [-n[0], -n[1]];
  const at = (p, k, q = [0, 0], m = 0) => [p[0] + d[0] * k + q[0] * m, p[1] + d[1] * k + q[1] * m];
  const T1 = at(tip, 0, n, 2.5);
  const T2 = at(tip, 0, n, -2.5);
  const sides =
    `C ${n2(at(b1, L * 0.4, n, -1.5))} ${n2(at(T1, -L * 0.35))} ${n2(T1)} ` +
    `C ${n2(at(T1, 3))} ${n2(at(T2, 3))} ${n2(T2)} ` +
    `C ${n2(at(T2, -L * 0.35))} ${n2(at(b2, L * 0.4, n, 1.5))} ${n2(b2)}`;
  return `M ${n2(b1)} ${sides} Z`;
}

const [svR, svR1, svR2, svR3] = SEPT.rv;
const [svL, svL1, svL2, svL3] = SEPT.lv;
const BEND = {
  outline: finer(parse(OUTLINE)),
  septum: finer([['M', 'P', svR[0], 1], ['L', 'Crv', ...svR], ['C', 'Crv', ...svR1, ...svR2, ...svR3], ['L', 'Clv', ...svL3], ['C', 'Clv', ...svL2, ...svL1, ...svL], ['L', 'P', svL[0], 1], ['Z']]),
  lv: finer([['M', 'P', svL[0], 1], ['L', 'Clv', ...svL], ['C', 'Clv', ...svL1, ...svL2, ...svL3], ['L', 'Crv', ...svR3], ['L', 'Vm', 8, 230], ['L', 'VL', 220, 230], ['L', 'VL', 220, 1], ['Z']]),
  rv: finer([['M', 'P', svR[0], 1], ['L', 'Crv', ...svR], ['C', 'Crv', ...svR1, ...svR2, ...svR3], ['L', 'Vm', 8, 230], ['L', 'VR', -220, 230], ['L', 'VR', -220, 1], ['Z']]),
  // The papillary muscles, each moving with the cavity it stands in.
  pap: [...finer(parse(PAPS.rv.filter((p) => p.base).map(papD).join(' '), 'Crv')), ...finer(parse(PAPS.lv.filter((p) => p.base).map(papD).join(' '), 'Clv'))],
  // The outflow tracts (see OUTFLOW).
  outflow: [...finer(parse(OUTFLOW.rv.cav, 'Orv')), ...finer(parse(OUTFLOW.lv.cav, 'Olv'))],
  outflowWall: [...parse(OUTFLOW.rv.wall, 'Orv'), ...parse(OUTFLOW.lv.wall, 'Olv')],
  // The ventricular cavities.
  cavrv: finer(parse(CAV.rv, 'Crv')),
  cavlv: finer(parse(CAV.lv, 'Clv')),
  // The fibrous ring, as a band with enough points to follow the bend.
  ring: (() => {
    const xs = [];
    for (let x = -130; x <= 130; x += 13) xs.push(x);
    return [['M', 'P', xs[0], -4], ...xs.slice(1).map((x) => ['L', 'P', x, -4]), ...xs.reverse().map((x) => ['L', 'P', x, 6]), ['Z']];
  })(),
};
function bent(segs, M) {
  let s = '';
  for (const [c, map, ...n] of segs) {
    s += c;
    for (let i = 0; i < n.length; i += 2) {
      const [x, y] = typeof M[map] === 'function' ? M[map](n[i], n[i + 1]) : apply(M[map], n[i], n[i + 1]);
      s += `${i ? ' ' : ''}${x.toFixed(1)},${y.toFixed(1)}`;
    }
  }
  return s;
}

// The outline on the screen (exported for figures that place labels by it).
const OUTLINE_SCREEN = sample(OUTLINE).map(([x, y]) => S(x, y));

// The great vessels, upright, in screen units. Each great artery leaves its
// ventricle's outflow tract at its valve (see OUTFLOW), in front of the cut,
// at first along the tract. The pulmonary trunk leaves on the patient's
// right of the aorta, crosses in front of it toward the patient's left and
// divides under the arch; the right pulmonary artery passes behind the
// ascending aorta and the superior vena cava, the left in front of the
// descending aorta. The aorta rises behind the pulmonary trunk toward the
// patient's right, arches over the division and goes down behind the left
// atrium. The venae cavae enter the right atrium from above and from below;
// two pulmonary veins enter the left atrium from the patient's left. For
// each: d, its centre line; w, its width. For the arteries and venae cavae:
// root, where it meets the heart (for the arteries, the middle of the
// valve); start, where d begins. For the arteries: axis, the unit vector up
// the vessel at its root; the aorta's d stops at the top of its descending
// part, which is dDesc (drawn behind the heart).
const VESSELS = (() => {
  const f = (v) => +v.toFixed(1);
  const pt = ([x, y]) => `${f(x)},${f(y)}`;
  const at = (p, d, k) => [p[0] + d[0] * k, p[1] + d[1] * k];
  const axis = [+sinT.toFixed(4), +(-cosT).toFixed(4)]; // the heart's long axis, upward, on the screen
  const aRoot = S(...OUTFLOW.lv.valve).map(f);
  const pRoot = S(...OUTFLOW.rv.valve).map(f);
  const sRoot = S(-62, -76); // the roof of the right atrium
  const iRoot = S(-84, 8); // the floor of the right atrium, behind the ventricles
  const top = 30; // the arch's centre line at its highest
  const asc = 138; // the ascending aorta, where it straightens
  const desc = 206; // the descending aorta
  const bif = [170, 60]; // where the pulmonary trunk divides
  const v = {
    aorta: { root: aRoot, start: at(aRoot, axis, -4).map(f), axis, w: 24 },
    pulmonary: { root: pRoot, start: at(pRoot, axis, -4).map(f), axis, w: 21 },
    svc: { root: sRoot, start: [sRoot[0], sRoot[1] + 12], w: 22 },
    ivc: { root: iRoot, start: iRoot, w: 24 },
  };
  v.aorta.d =
    `M ${pt(v.aorta.start)} L ${pt(at(aRoot, axis, 12))} C ${pt(at(aRoot, axis, 26))} ${pt([asc, 74])} ${pt([asc, 58])} ` +
    `C ${pt([asc, 40])} ${pt([asc + 16, top])} ${pt([(asc + desc) / 2, top])} ` +
    `C ${pt([desc - 18, top])} ${pt([desc, top + 6])} ${pt([desc, top + 24])}`;
  v.aorta.dDesc = `M ${pt([desc, top + 24])} L ${pt([desc, 112])}`;
  const pUp = at(pRoot, axis, 8);
  v.pulmonary.d = `M ${pt(v.pulmonary.start)} L ${pt(pUp)} C ${pt([pUp[0] - 4, pUp[1] - 26])} ${pt([bif[0] - 36, bif[1] + 3])} ${pt(bif)}`;
  v.lpa = { d: `M ${pt(bif)} C ${pt([bif[0] + 24, bif[1] - 3])} ${pt([bif[0] + 46, bif[1] - 4])} ${pt([bif[0] + 64, bif[1] - 4])}`, w: 19 };
  v.rpa = { d: `M ${pt(bif)} C ${pt([bif[0] - 30, bif[1] + 1])} ${pt([asc - 30, bif[1] + 2])} ${pt([sRoot[0], bif[1] + 2])}`, w: 18 };
  v.lpa.end = [f(bif[0] + 64), f(bif[1] - 4)];
  v.desc = desc;
  v.svc.d = `M ${pt(v.svc.start)} L ${pt([sRoot[0], 22])}`;
  v.ivc.d = `M ${pt(v.ivc.start)} L ${pt([iRoot[0], 318])}`;
  v.pv = { d: [S(71, -42), S(75, -18)].map(([x, y], i) => `M ${pt([x, y])} C ${pt([x + 20, y - 2])} ${pt([x + 34, y - 4 - 2 * i])} ${pt([x + 46, y - 6 - 3 * i])}`).join(' '), w: 13 };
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
  // start, where its tube's path begins; w, the tube's width; d, the path
  // (see VESSELS).
  VESSELS: Object.freeze(Object.fromEntries(Object.entries(VESSELS).map(([k, v]) => [k, typeof v === 'object' ? Object.freeze({ ...v }) : v]))),
  // The outflow tracts in the local frame: for rv (to the pulmonary valve)
  // and lv (to the aortic valve), valve: the valve's centre; w: its width.
  OUTFLOW: Object.freeze(Object.fromEntries(Object.entries(OUTFLOW).map(([k, v]) => [k, Object.freeze({ valve: v.valve, w: v.w })]))),
});

// heartView(parent, { legend, motion })
//   legend  a key to the wave colours under the picture
//   motion  a "Show contraction" checkbox under the picture (on to start with)
// Returns { svg, light(act), move(mech), set({ block, pathway, site }) }.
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

  // Great vessels, upright (see VESSELS). Those behind the heart first; the
  // great arteries' first parts, which lie in front of it, after it.
  const vessels = el('g', { class: 'hv-vessels' }, svg);
  const cusps = {};
  const flows = {}; // a faint flow arrow for each of the four valves
  const tube = (d, cls, w, parent = vessels) => {
    el('path', { d, class: `hv-tube-edge ${cls}`, 'stroke-width': w + 2.5 }, parent);
    el('path', { d, class: `hv-tube ${cls}`, 'stroke-width': w }, parent);
  };
  const f = (v) => v.toFixed(1);
  const V = VESSELS;
  tube(V.rpa.d, 'ven', V.rpa.w);
  tube(V.aorta.dDesc, 'art', V.aorta.w);
  tube(V.pv.d, 'art', V.pv.w);
  tube(V.ivc.d, 'ven', V.ivc.w);
  tube(V.svc.d, 'ven', V.svc.w);
  for (const [s, x, y, anchor] of [
    ['SVC', V.svc.root[0] - V.svc.w / 2 - 3, 36, 'end'],
    ['IVC', V.ivc.root[0] - V.ivc.w / 2 - 3, 300, 'end'],
    ['Ao', V.desc + V.aorta.w / 2 + 2, 30, 'start'],
    ['PA', V.lpa.end[0] + 4, V.lpa.end[1] + 4, 'start'],
  ]) {
    el('text', { x: f(x), y: f(y), class: 'hv-vlabel', 'text-anchor': anchor }, vessels).textContent = s;
  }

  const g = el('g', { transform: `translate(${CX} ${CY}) rotate(${TILT})` }, svg);
  // In front of the heart: the aorta from its valve to the top of its
  // descending part, the left pulmonary artery, then the pulmonary trunk
  // (which crosses in front of the aorta); the outlet valves on top.
  const front = el('g', { class: 'hv-vessels front' }, svg);
  tube(V.aorta.d, 'art', V.aorta.w, front);
  tube(V.pulmonary.d + V.lpa.d.replace(/^M [-\d.]+,[-\d.]+/, ''), 'ven', V.pulmonary.w, front); // the trunk, on into the left pulmonary artery

  // Everything that moves is registered with the map it moves by (see
  // mapsFor): A atria, V outside of the ventricles, ra/la/rv/lv a cavity,
  // rvRing/lvRing a valve ring, his the septum between the rings, bridge
  // across the ring; or with a function giving its map (see fitter).
  const moving = [];
  const mv = (e, map) => {
    moving.push({ e, map });
    return e;
  };

  // Paths rebuilt as the heart bends (see BEND): the outline (its clip and
  // its edge), the ventricular region boundaries and cavities, the ring, and
  // the longer bundle-branch wires near the ring.
  const bending = [];
  const bend = (e, name) => {
    bending.push({ e, segs: BEND[name] });
    return e;
  };

  // Muscle: a rest fill per region, then the wave layers, clipped to the
  // region and to the outline of the heart. The waves in a region move with
  // that region's map; the ventricular boundaries are rebuilt each frame so
  // they stay on the cavity walls.
  const regions = {};
  const outlineClip = clip('outline', OUTLINE);
  bend(clipPaths.outline, 'outline');
  const body = el('g', { 'clip-path': outlineClip, id: `${id}-body` }, g);
  el('rect', { x: -300, y: -300, width: 600, height: 600, class: 'hv-rest' }, body); // fills hairline seams
  const REGION_MAP = { ra: 'A', la: 'A', septum: 'Vm', lv: 'VL', rv: 'VR' };
  for (const rid of REGION_IDS) {
    let rg;
    if (rid === 'ra' || rid === 'la') {
      // Atria: one map for all of it, so the boundary can move with the content.
      rg = el('g', { 'clip-path': clip(rid, PART[rid]), class: `hv-region hv-${rid}` }, mv(el('g', {}, body), 'A'));
    } else {
      const ref = clip(rid, PART[rid]);
      bend(clipPaths[rid], rid);
      rg = mv(el('g', {}, el('g', { 'clip-path': ref, class: `hv-region hv-${rid}` }, body)), REGION_MAP[rid]);
    }
    el('rect', { x: -130, y: -110, width: 260, height: 300, class: 'hv-rest' }, rg);
    regions[rid] = { dep: el('g', {}, rg), rep: el('g', {}, rg) };
  }
  // The fibrous ring between atria and ventricles: it does not conduct.
  bend(el('path', { d: bent(BEND.ring, mapsFor(null)), class: 'hv-ring' }, body), 'ring');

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

  // Cavities (the valves join each atrium to its ventricle), then the outline.
  // The ventricular cavities are redrawn as they move (narrow at the apex
  // end, as wide as the ring at the top).
  for (const [r, d] of Object.entries(CAV)) {
    const c = el('path', { d, class: 'hv-cav' }, g);
    if (r === 'rv' || r === 'lv') bend(c, `cav${r}`);
    else mv(c, r);
  }
  // The openings in the ring: they reach up into the atria so that they
  // still cover the atrial floor when the valve plane has moved down.
  for (const v of Object.values(AV_VALVES)) {
    const [[x0], [x1]] = v.hinges;
    mv(el('rect', { x: x0, y: -11, width: x1 - x0, height: 18, class: 'hv-opening' }, g), v.map);
  }
  // Papillary muscles, standing in each ventricle, and the chordae from
  // their tips to the leaflets: one path, redrawn as the ventricles move and
  // the leaflets swing (see applyMech), drawn as edges only. The muscles are
  // filled with a copy of the muscle and its waves (a <use> of the body,
  // clipped to the path), so they take their ventricle's activation shading
  // with no extra writes: the copy follows the original.
  const papEl = el('path', { d: bent(BEND.pap, mapsFor(null)), class: 'hv-pap', id: `${id}-pap` }, defs);
  {
    const cp = el('clipPath', { id: `${id}-papclip` }, defs);
    el('use', { href: `#${id}-pap` }, cp);
    el('use', { href: `#${id}-body` }, el('g', { 'clip-path': `url(#${id}-papclip)` }, g));
    el('use', { href: `#${id}-pap`, class: 'hv-pap-edge' }, g);
  }
  // The outflow tracts, in front of the cut (see OUTFLOW): the wall strips,
  // then the channels. The conduction system is drawn over them.
  bend(el('path', { d: bent(BEND.outflowWall, mapsFor(null)), class: 'hv-ofwall' }, g), 'outflowWall');
  bend(el('path', { d: bent(BEND.outflow, mapsFor(null)), class: 'hv-of' }, g), 'outflow');
  // Outlet valves, at the tops of the outflow tracts, over the vessels'
  // first parts: two cusps each, hinged on the wall. Shut, they meet in the
  // middle and sag toward the ventricle; open, they fold up against the
  // wall. They stay put with the vessels; the tracts slide a little under
  // them as the base descends.
  {
    const vg = el('g', { transform: `translate(${CX} ${CY}) rotate(${TILT})` }, front);
    for (const [name, k, cls] of [
      ['aortic', 'lv', 'art'],
      ['pulmonary', 'rv', 'ven'],
    ]) {
      const {
        valve: [x, y],
        w,
      } = OUTFLOW[k];
      const hw = w / 2 - 0.5;
      const cg = el('g', { class: `hv-cusps ${cls}` }, vg);
      cusps[name] = [-1, 1].map((side) => {
        const hx = x + side * hw;
        const L = hw + 0.6;
        const d = `M ${f(hx)},${f(y)} q ${f((-side * L) / 2)},2.4 ${f(-side * L)},0`;
        return { e: el('path', { d }, cg), side, hx, hy: y };
      });
      // Blood leaving through the open valve.
      flows[name] = el('path', { d: `M ${f(x)},${f(y + 3)} L ${f(x)},${f(y - 15)} M ${f(x - 4)},${f(y - 10)} L ${f(x)},${f(y - 15)} L ${f(x + 4)},${f(y - 10)}`, class: 'hv-flow' }, vg);
      display(flows[name], false);
    }
  }
  // Inlet valve leaflets, drawn lying across the opening and turned about
  // their hinges (open to start with).
  const leaflets = {};
  for (const [name, v] of Object.entries(AV_VALVES)) {
    const vg = mv(el('g', { class: 'hv-leaflets' }, g), v.map);
    leaflets[name] = v.hinges.map(([x, y], i) => {
      const dir = i ? -1 : 1; // the first leaflet points to +x
      const L = v.len * dir;
      const e = el('path', { d: `M ${x},${y} c ${L * 0.35},2.5 ${L * 0.7},2.5 ${L},0`, class: 'hv-leaflet' }, vg);
      return { e, dir, x, y };
    });
    // Blood flowing in through the open valve: a faint arrow, shown only while it flows.
    const mid = (v.hinges[0][0] + v.hinges[1][0]) / 2;
    flows[name] = el('path', { d: `M ${mid},-8 L ${mid},22 M ${mid - 4.5},16 L ${mid},22 L ${mid + 4.5},16`, class: 'hv-flow' }, vg);
    display(flows[name], false);
  }
  // The outline, in two halves that move with the atria and the ventricles.
  bend(el('path', { d: OUTLINE, class: 'hv-edge' }, g), 'outline');

  // Accessory pathways (shown only with pre-excitation).
  const acc = {};
  for (const side of ['left', 'right']) {
    acc[side] = mv(el('g', { class: 'acc' }, g), side === 'left' ? 'bridgeL' : 'bridgeR');
    display(acc[side], false);
  }

  // Wires: a rest line per piece plus two overlays (depolarised tint, front).
  // Each moves with the wall it runs along. A bundle-branch piece that comes
  // up near the ring, where the cavity is tapered, follows the cavity's point
  // map: a long one is redrawn (its pathLength kept, so the dashes that light
  // it still fit), a short one gets an affine map fitted to it (see fitter).
  const wireHost = { avn: mv(el('g', {}, g), 'A'), his: mv(el('g', {}, g), 'his'), rbb: mv(el('g', {}, g), 'rv'), lbb: mv(el('g', {}, g), 'lv') };
  const CAV_MAP = { rbb: 'Crv', lbb: 'Clv' };
  const unmoved = el('g', {}, g);
  // The moderator band: a strap of muscle that carries the right bundle branch
  // across the cavity to the free wall. Drawn so the bundle is not left hanging.
  const MOD_BAND = WIRES.rbb[1].d;
  el('path', { d: MOD_BAND, class: 'hv-band edge' }, wireHost.rbb);
  el('path', { d: MOD_BAND, class: 'hv-band' }, wireHost.rbb);
  const wires = {};
  for (const [wid, geo] of Object.entries(WIRE_GEO)) {
    const host0 = wid === 'pathL' ? acc.left : wid === 'pathR' ? acc.right : wireHost[wid];
    wires[wid] = geo.pieces.map((p) => {
      const map = CAV_MAP[wid];
      const tapered = map && p.pts.some(([, y]) => y < RING_Y + MOVE.taper);
      const redrawn = tapered && p.len > 40;
      const host = redrawn ? unmoved : tapered ? mv(el('g', {}, g), fitter(p.pts, map)) : host0;
      const segs = redrawn && finer(parse(p.d, map));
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
      const front = path(`hv-w ${p.kind} front`);
      display(tint, false);
      display(front, false);
      return { p, tint, front };
    });
  }
  const sa = el('ellipse', { cx: SA_NODE[0], cy: SA_NODE[1], rx: 5.5, ry: 4, class: 'hv-node' }, mv(el('g', {}, g), 'A'));

  // A cross on each bundle branch, shown when it is blocked.
  const cross = ([x, y], map) => {
    const square = [[x - 5, y - 5], [x + 5, y - 5], [x + 5, y + 5], [x - 5, y + 5]];
    const c = mv(el('g', { class: 'block' }, g), fitter(square, map));
    el('path', { d: `M ${x - 5},${y - 5} L ${x + 5},${y + 5} M ${x - 5},${y + 5} L ${x + 5},${y - 5}` }, c);
    display(c, false);
    return c;
  };
  const blocks = { right: cross(BLOCK_AT.right, 'Crv'), left: cross(BLOCK_AT.left, 'Clv') };
  const foci = mv(el('g', {}, g), 'A');
  const fociEntry = moving[moving.length - 1];
  const FOCUS_MAP = { junction: 'his', ventricle: 'Vm' };

  // Labels are upright (outside the tilted group) but follow their cavity:
  // placed where they sit at rest, then shifted (one write each).
  const labels = LABELS.map(([s, x, y]) => {
    const [sx, sy] = S(x, y);
    const t = el('text', { x: sx.toFixed(1), y: (sy + 4).toFixed(1), class: 'heart-label', 'text-anchor': 'middle' }, svg);
    t.textContent = s;
    return { t, x, y, sx, sy, map: s.toLowerCase() };
  });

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
    const str = {};
    for (const k in M) if (typeof M[k] !== 'function') str[k] = matrix(M[k]);
    for (const { e, map } of moving) put(e, 'transform', typeof map === 'function' ? matrix(map(M)) : str[map]);
    for (const { e, segs } of bending) put(e, 'd', bent(segs, M));
    for (const { t, x, y, sx, sy, map } of labels) {
      const [mx, my] = S(...apply(M[map], x, y));
      put(t, 'transform', `translate(${(mx - sx).toFixed(1)} ${(my - sy).toFixed(1)})`);
    }
    const open = m ? m.opening : { tricuspid: 1, mitral: 1, pulmonary: 0, aortic: 0 };
    let chordD = '';
    for (const [name, v] of Object.entries(AV_VALVES)) {
      const a = v.shut + (v.open - v.shut) * open[name];
      for (const l of leaflets[name]) put(l.e, 'transform', `rotate(${(a * l.dir).toFixed(1)} ${l.x} ${l.y})`);
      // Chordae: from two points near each leaflet's free edge to its papillary muscle.
      const th = (a * Math.PI) / 180;
      for (const [k, pap] of Object.entries(PAPS)) {
        for (const p of pap) {
          if (p.valve !== name) continue;
          const l = leaflets[name][p.leaf];
          const th1 = th * l.dir;
          const [tx, ty] = M[k === 'rv' ? 'Crv' : 'Clv'](...p.tip);
          for (const [u, w] of [[0.77, 1.4], [1, 0]]) {
            const dx = u * v.len * l.dir;
            const [x, y] = apply(M[v.map], l.x + dx * Math.cos(th1) - w * Math.sin(th1), l.y + dx * Math.sin(th1) + w * Math.cos(th1));
            chordD += `M${x.toFixed(1)},${y.toFixed(1)}L${tx.toFixed(1)},${ty.toFixed(1)}`;
          }
        }
      }
    }
    put(papEl, 'd', bent(BEND.pap, M) + chordD);
    for (const [name, list] of Object.entries(cusps)) {
      const a = 25 - 115 * open[name]; // shut: sagging 25 degrees; open: flat against the wall
      for (const c of list) put(c.e, 'transform', `rotate(${(-c.side * a).toFixed(1)} ${c.hx.toFixed(1)} ${c.hy.toFixed(1)})`);
    }
    for (const [name, e] of Object.entries(flows)) {
      const f = m ? m.flow[name] : 0;
      display(e, f > 0.05);
      if (f > 0.05) put(e, 'opacity', (0.15 + 0.45 * f).toFixed(2));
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
      const reach = cut !== false && p.parent != null ? -1 : sDep - p.start;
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
        const f = Math.min(b, 9);
        put(fr, 'stroke-dasharray', `${f.toFixed(2)} 4000`);
        put(fr, 'stroke-dashoffset', (-(b - f)).toFixed(2));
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
        const f = el('g', { class: 'focus' }, foci);
        el('circle', { cx: x, cy: y, r: small ? 3.5 : 5.5, class: 'focus-ring' }, f);
        el('circle', { cx: x, cy: y, r: small ? 3.5 : 5.5, class: 'focus-dot' }, f);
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
