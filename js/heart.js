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
const OUTLINE =
  'M -50,-72 C -80,-74 -104,-52 -103,-20 C -103,-10 -100,-4 -96,1 C -102,10 -106,30 -104,48 ' +
  'C -100,96 -76,130 -36,156 C -10,172 18,182 38,174 C 70,150 98,96 100,50 ' +
  'C 101,30 98,12 92,3 C 96,-6 98,-14 96,-24 C 92,-50 74,-66 50,-68 ' +
  'C 30,-70 14,-66 2,-62 C -12,-70 -30,-74 -50,-72 Z';
const CAV = {
  ra: 'M -92,-4 C -96,-36 -82,-62 -54,-63 C -34,-64 -14,-56 -8,-44 L -8,-4 Z',
  la: 'M 8,-4 L 8,-46 C 16,-56 34,-60 52,-58 C 74,-54 87,-34 83,-4 Z',
  rv: 'M -91,6 C -104,48 -90,108 -44,140 C -28,150 -12,148 -5,136 C -12,100 -14,50 -8,6 Z',
  lv: 'M 14,6 C 8,56 12,110 26,140 C 31,151 42,153 49,143 C 70,114 80,60 76,6 Z',
};

// The muscle is split into regions. These shapes only need to be right
// inside the outline; they are clipped to it.
const SEPT_RV = 'C -14,50 -12,100 -5,136'; // right-ventricular face of the septum, from (-8,6)
const SEPT_LV = 'C 8,56 12,110 26,140'; // left-ventricular face, from (14,6)
const PART = {
  ra: 'M -220,1 L 0,1 L 0,-220 L -220,-220 Z',
  la: 'M 0,1 L 220,1 L 220,-220 L 0,-220 Z',
  septum: `M -8,1 L -8,6 ${SEPT_RV} L 26,140 C 12,110 8,56 14,6 L 14,1 Z`,
  lv: `M 14,1 L 14,6 ${SEPT_LV} L -5,136 L 8,230 L 220,230 L 220,1 Z`,
  rv: `M -8,1 L -8,6 ${SEPT_RV} L 8,230 L -220,230 L -220,1 Z`,
};
const REGION_IDS = ['ra', 'la', 'rv', 'septum', 'lv'];

// Where a wave can start. c: centre; k: ellipse aspect (ry/rx); r0: radius
// at which the front first meets the wall (computed if not given);
// regions: the walls it can sweep. Order matters where two waves share a
// region: later sources are drawn on top (so the pre-excitation wave hides
// the normal front where it has already been).
const SA_NODE = [-62, -66];
const SOURCES = {
  sa: { c: SA_NODE, r0: 0, regions: ['ra', 'la'] },
  low: { c: [-36, -12], r0: 0, regions: ['ra', 'la'] },
  ect: { c: [73, -51], r0: 0, regions: ['ra', 'la'] },
  lvside: { c: [200, 90], regions: ['septum'] }, // far away on the LV side: a nearly straight front
  rvside: { c: [-200, 90], regions: ['septum'] },
  endoL: { c: [40, 112], k: 2.0, regions: ['lv'] }, // inside the cavity: inner wall first, base last
  endoR: { c: [-66, 110], r0: 0, regions: ['rv'] }, // where the moderator band meets the free wall
  septR: { c: [-12, 72], r0: 0, regions: ['rv'] }, // RBBB: from the septum out across the RV
  septL: { c: [10, 72], r0: 0, regions: ['lv'] }, // LBBB: from the septum out across the LV
  focus: { c: [34, 164], r0: 0, regions: ['lv', 'septum', 'rv'] }, // ventricular beat
  viaL: { c: [92, 10], r0: 0, regions: ['lv'] }, // accessory pathway insertions
  viaR: { c: [-102, 10], r0: 0, regions: ['rv'] },
};

// Conduction system. Each wire is a tree of pieces; a piece with a parent
// starts where it leaves that parent. kind sets the line weight.
const WIRES = {
  avn: [{ d: 'M -15,-10 C -12,-9 -8,-8 -5,-6', kind: 'node' }],
  his: [{ d: 'M -5,-6 C -2,0 1,8 2,16', kind: 'bundle' }],
  rbb: [
    { d: 'M 2,16 C -6,34 -10,64 -6,96', kind: 'bundle' },
    { d: 'M -6,96 C -22,100 -44,105 -67,110', kind: 'bundle', parent: 0 }, // moderator band
    { d: 'M -67,110 C -82,96 -93,66 -95,18', kind: 'purk', parent: 1 },
    { d: 'M -67,110 C -54,124 -38,136 -20,143', kind: 'purk', parent: 1 },
    { d: 'M -83,92 L -88,94', kind: 'twig', parent: 2 },
    { d: 'M -93,52 L -98,52', kind: 'twig', parent: 2 },
  ],
  lbb: [
    { d: 'M 2,16 C 7,24 9,32 9,42', kind: 'bundle' },
    { d: 'M 9,42 C 6,74 11,110 30,142', kind: 'bundle', parent: 0 },
    { d: 'M 30,142 C 36,156 50,158 57,146 C 76,116 84,62 79,20', kind: 'purk', parent: 1 },
    { d: 'M 42,155 L 42,163', kind: 'twig', parent: 2 },
    { d: 'M 67,125 L 73,128', kind: 'twig', parent: 2 },
    { d: 'M 78,86 L 87,86', kind: 'twig', parent: 2 },
    { d: 'M 80,48 L 89,47', kind: 'twig', parent: 2 },
    { d: 'M 18,122 L 7,125', kind: 'twig', parent: 1 },
    { d: 'M 8,78 L -2,79', kind: 'twig', parent: 1 },
  ],
  pathL: [{ d: 'M 86,-18 C 100,-10 102,14 90,26', kind: 'bridge' }],
  pathR: [{ d: 'M -96,-18 C -110,-10 -112,14 -100,26', kind: 'bridge' }],
};

// Where each bundle branch is cut in bundle branch block.
const BLOCK_AT = { right: [-8.5, 68], left: [8.5, 34] };

// Where each kind of pacemaker sits.
const SITES = {
  sa: [SA_NODE],
  atrium: [[73, -51]],
  lowatrium: [[-36, -12]],
  junction: [[-5, -6]],
  ventricle: [[34, 164]],
  af: [
    [-98, -32],
    [-80, -66],
    [-26, -66],
    [26, -64],
    [90, -26],
    [70, -60],
  ],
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
const ROOF_Y = -72;
const RING_Y = 6; // the ventricular side of the fibrous ring
const CAV_AT = { ra: [-50, -4], la: [46, -4], rv: [-20, 6], lv: [24, 6] };
const RV_SEPTUM_X = -10; // the outside of the RV closes in toward here
const RING_AT = { rv: -50, lv: 45 }; // the middle of each AV ring
const MOVE = {
  descent: { rv: 0.13, lv: 0.1 }, // valve plane: fraction of the base-apex length it moves at end-systole
  slim: 0.07, // outside of the LV, and of both ventricles at the ring: narrower by this at end-systole
  bellows: 0.4, // outside of the RV below the ring: this fraction of the way in toward the septum
  round: 0.12, // isovolumic contraction: shorter and wider by this per unit of tension
  lv: [0.33, 0.17], // cavity, on top of the outside: narrower, shorter at end-systole
  rv: [0.16, 0.05],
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
  tricuspid: { map: 'rvRing', hinges: [[-82, 5], [-18, 5]], len: 32.6, open: 72, shut: -7 },
  mitral: { map: 'lvRing', hinges: [[22, 5], [68, 5]], len: 23.6, open: 74, shut: -7 },
};

const LABELS = [
  ['RA', -48, -30],
  ['LA', 46, -28],
  ['RV', -54, 60],
  ['LV', 40, 74],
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
const BEND = {
  outline: finer(parse(OUTLINE)),
  septum: finer([['M', 'P', -8, 1], ['L', 'Crv', -8, 6], ['C', 'Crv', -14, 50, -12, 100, -5, 136], ['L', 'Clv', 26, 140], ['C', 'Clv', 12, 110, 8, 56, 14, 6], ['L', 'P', 14, 1], ['Z']]),
  lv: finer([['M', 'P', 14, 1], ['L', 'Clv', 14, 6], ['C', 'Clv', 8, 56, 12, 110, 26, 140], ['L', 'Crv', -5, 136], ['L', 'Vm', 8, 230], ['L', 'VL', 220, 230], ['L', 'VL', 220, 1], ['Z']]),
  rv: finer([['M', 'P', -8, 1], ['L', 'Crv', -8, 6], ['C', 'Crv', -14, 50, -12, 100, -5, 136], ['L', 'Vm', 8, 230], ['L', 'VR', -220, 230], ['L', 'VR', -220, 1], ['Z']]),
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

// Screen height of the top of the heart above a screen x (the outlet valves
// are drawn just above it, where their vessels come into view).
const OUTLINE_SCREEN = sample(OUTLINE).map(([x, y]) => S(x, y));
const topAt = (sx) => Math.min(...OUTLINE_SCREEN.filter(([x]) => Math.abs(x - sx) < 3).map(([, y]) => y));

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

  // Great vessels, upright, behind the heart: superior vena cava into the
  // right atrium, the aorta arching over the pulmonary trunk.
  const vessels = el('g', { class: 'hv-vessels' }, svg);
  const cusps = {};
  const flows = {}; // a faint flow arrow for each of the four valves
  const tube =(d, cls, w) => {
    el('path', { d, class: `hv-tube-edge ${cls}`, 'stroke-width': w + 2.5 }, vessels);
    el('path', { d, class: `hv-tube ${cls}`, 'stroke-width': w }, vessels);
  };
  {
    const f = (v) => v.toFixed(1);
    const [ax, ay] = S(-4, -58); // aortic root, behind the atria
    const [px, py] = S(16, -56); // pulmonary trunk
    const [sx, sy] = S(-60, -72); // where the SVC enters the right atrium
    const top = ay - 64; // top of the arch
    // Ascending aorta, arch, and the descending aorta going down behind the left atrium.
    tube(
      `M ${f(ax)},${f(ay + 10)} L ${f(ax)},${f(top + 26)} C ${f(ax)},${f(top - 4)} ${f(ax + 60)},${f(top - 6)} ${f(ax + 64)},${f(top + 26)} L ${f(ax + 66)},${f(ay + 4)}`,
      'art',
      19,
    );
    tube(`M ${f(px)},${f(py + 10)} C ${f(px)},${f(py - 16)} ${f(px + 4)},${f(py - 32)} ${f(px + 20)},${f(py - 42)}`, 'ven', 18);
    tube(`M ${f(sx)},${f(sy + 10)} L ${f(sx)},${f(sy - 38)}`, 'ven', 17);
    for (const [s, x, y] of [
      ['SVC', sx, sy - 43],
      ['Ao', ax - 18, top + 22],
      ['PA', px + 34, py - 40],
    ]) {
      el('text', { x: f(x), y: f(y), class: 'hv-vlabel', 'text-anchor': 'middle' }, vessels).textContent = s;
    }
    // Outlet valves: two cusps each, hinged on the vessel wall. Shut, they
    // meet in the middle and sag toward the ventricle; open, they fold up
    // against the wall.
    for (const [name, x, w, cls] of [
      ['aortic', ax, 19, 'art'],
      ['pulmonary', px, 18, 'ven'],
    ]) {
      const y = topAt(x) - 7;
      const hw = w / 2 - 1;
      const g = el('g', { class: `hv-cusps ${cls}` }, vessels);
      cusps[name] = [-1, 1].map((side) => {
        const hx = x + side * hw;
        const L = hw + 0.6;
        const d = `M ${f(hx)},${f(y)} q ${f((-side * L) / 2)},2.4 ${f(-side * L)},0`;
        return { e: el('path', { d }, g), side, hx, hy: y };
      });
      // Blood leaving through the open valve.
      flows[name] = el('path', { d: `M ${f(x)},${f(y + 3)} L ${f(x)},${f(y - 15)} M ${f(x - 4)},${f(y - 10)} L ${f(x)},${f(y - 15)} L ${f(x + 4)},${f(y - 10)}`, class: 'hv-flow' }, vessels);
      display(flows[name], false);
    }
  }

  const g = el('g', { transform: `translate(${CX} ${CY}) rotate(${TILT})` }, svg);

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
  const body = el('g', { 'clip-path': outlineClip }, g);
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
  mv(el('rect', { x: -82, y: -11, width: 64, height: 18, class: 'hv-opening' }, g), 'rvRing');
  mv(el('rect', { x: 22, y: -11, width: 46, height: 18, class: 'hv-opening' }, g), 'lvRing');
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

  // Labels are upright (outside the tilted group) but follow their cavity.
  const labels = LABELS.map(([s, x, y]) => {
    const t = el('text', { class: 'heart-label', 'text-anchor': 'middle' }, svg);
    t.textContent = s;
    return { t, x, y, map: s.toLowerCase() };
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
    for (const { t, x, y, map } of labels) {
      const [sx, sy] = S(...apply(M[map], x, y));
      put(t, 'x', sx.toFixed(1));
      put(t, 'y', (sy + 4).toFixed(1));
    }
    const open = m ? m.opening : { tricuspid: 1, mitral: 1, pulmonary: 0, aortic: 0 };
    for (const [name, v] of Object.entries(AV_VALVES)) {
      const a = v.shut + (v.open - v.shut) * open[name];
      for (const l of leaflets[name]) put(l.e, 'transform', `rotate(${(a * l.dir).toFixed(1)} ${l.x} ${l.y})`);
    }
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
