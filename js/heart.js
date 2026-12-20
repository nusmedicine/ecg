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

const LABELS = [
  ['RA', -48, -30],
  ['LA', 46, -28],
  ['RV', -54, 60],
  ['LV', 44, 74],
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

export function heartView(parent, { legend = false } = {}) {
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
  const clip = (name, d) => {
    const cp = el('clipPath', { id: `${id}-${name}` }, defs);
    el('path', { d }, cp);
    return `url(#${id}-${name})`;
  };

  // Great vessels, upright, behind the heart: superior vena cava into the
  // right atrium, the aorta arching over the pulmonary trunk.
  const vessels = el('g', { class: 'hv-vessels' }, svg);
  const tube = (d, cls, w) => {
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
  }

  const g = el('g', { transform: `translate(${CX} ${CY}) rotate(${TILT})` }, svg);

  // Muscle: a rest fill per region, then the wave layers, clipped to the
  // region and to the outline of the heart.
  const regions = {};
  const body = el('g', { 'clip-path': clip('outline', OUTLINE) }, g);
  el('path', { d: OUTLINE, class: 'hv-rest' }, body); // fills hairline seams between regions
  for (const rid of REGION_IDS) {
    const rg = el('g', { 'clip-path': clip(rid, PART[rid]), class: `hv-region hv-${rid}` }, body);
    el('rect', { x: -130, y: -110, width: 260, height: 300, class: 'hv-rest' }, rg);
    regions[rid] = { dep: el('g', {}, rg), rep: el('g', {}, rg) };
  }
  // The fibrous ring between atria and ventricles: it does not conduct.
  el('rect', { x: -130, y: -4, width: 260, height: 10, class: 'hv-ring' }, body);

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
  for (const d of Object.values(CAV)) el('path', { d, class: 'hv-cav' }, g);
  el('rect', { x: -82, y: -5, width: 64, height: 12, class: 'hv-opening' }, g);
  el('rect', { x: 22, y: -5, width: 46, height: 12, class: 'hv-opening' }, g);
  el('path', { d: 'M -82,5 C -79,13 -76,20 -70,25 M -18,5 C -21,13 -24,20 -30,25', class: 'hv-leaflet' }, g);
  el('path', { d: 'M 22,5 C 25,13 28,19 33,23 M 68,5 C 65,13 62,19 57,23', class: 'hv-leaflet' }, g);
  el('path', { d: OUTLINE, class: 'hv-edge' }, g);

  // Accessory pathways (shown only with pre-excitation).
  const acc = {};
  for (const side of ['left', 'right']) {
    acc[side] = el('g', { class: 'acc' }, g);
    display(acc[side], false);
  }

  // Wires: a rest line per piece plus two overlays (depolarised tint, front).
  const wires = {};
  for (const [wid, geo] of Object.entries(WIRE_GEO)) {
    const host = wid === 'pathL' ? acc.left : wid === 'pathR' ? acc.right : g;
    wires[wid] = geo.pieces.map((p) => {
      el('path', { d: p.d, class: `hv-w ${p.kind}` }, host);
      const tint = el('path', { d: p.d, class: `hv-w ${p.kind} tint` }, host);
      const front = el('path', { d: p.d, class: `hv-w ${p.kind} front` }, host);
      display(tint, false);
      display(front, false);
      return { p, tint, front };
    });
  }
  const sa = el('ellipse', { cx: SA_NODE[0], cy: SA_NODE[1], rx: 5.5, ry: 4, class: 'hv-node' }, g);

  // A cross on each bundle branch, shown when it is blocked.
  const cross = ([x, y]) => {
    const c = el('g', { class: 'block' }, g);
    el('path', { d: `M ${x - 5},${y - 5} L ${x + 5},${y + 5} M ${x - 5},${y + 5} L ${x + 5},${y - 5}` }, c);
    display(c, false);
    return c;
  };
  const blocks = { right: cross(BLOCK_AT.right), left: cross(BLOCK_AT.left) };
  const foci = el('g', {}, g);

  for (const [s, x, y] of LABELS) {
    const [sx, sy] = S(x, y);
    el('text', { x: sx, y: sy + 4, class: 'heart-label', 'text-anchor': 'middle' }, svg).textContent = s;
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
    set({ block: b = null, pathway = null, site = null } = {}) {
      block = b;
      display(blocks.right, b === 'right');
      display(blocks.left, b === 'left');
      display(acc.left, pathway === 'left');
      display(acc.right, pathway === 'right');
      foci.replaceChildren();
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
