// Experimental: one rotatable 3D torso with the heart arrow and all twelve
// cameras. Uses three.js from a CDN, loaded only when the figure comes near
// the screen. If it cannot load, the figure shows a short message instead.
//
// Engine coordinates (x = patient's left, y = toward the feet, z = toward the
// front) map to three.js as X = x, Y = -y, Z = z, so a camera in front of the
// patient sees the patient's left on screen right, as in the 2D figures.

import { CHEST_LEADS, LEADS_12, NORMAL_BEAT, horizontalDir, leadDir, mag, phaseAt, sampleBeat, traceFor } from './engine.js';
import { h, choice, compressor, makePlayer, makeTrace, sampleIndex } from './widgets.js';
import { INJURY_PRESETS, injuryFindings, injuryVector } from './ch6.js';

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/+esm';
const ORBIT_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/controls/OrbitControls.js/+esm';
const CUBES_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/objects/MarchingCubes.js/+esm';

// Colours from styles.css (.ecg-island custom properties).
const COL = { vec: '#b45309', inj: '#a21caf', lead: '#1d4ed8', pos: '#0f766e', neg: '#b91c1c', flat: '#94a3b8' };

// Scene sizes, in scene units (the heart is at the origin).
const RING = 2.1; // limb-lead cameras sit on a ring of this radius in the frontal plane
const ARROW_MAX = 1.7; // longest heart arrow (after compression)
const INJ_SCALE = (0.85 * RING) / 0.3; // 0.30 mV of injury arrow reaches 85% of the ring, as in chapter 6
const TH = 0.05; // mV: smallest ST shift counted as elevation or depression (as in chapter 6)
const LEAD_ORDER = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const CHEST_NAMES = Object.keys(CHEST_LEADS);

// Where each camera dot sits, in engine coordinates: limb leads on the ring,
// chest leads on the skin at heart level (fitted to the body below).
export function leadPos(name) {
  if (name in CHEST_LEADS) {
    const [x, , z] = horizontalDir(CHEST_LEADS[name]);
    const t = skinAt(x, z) + 0.025;
    return [x * t, 0, z * t];
  }
  return leadDir(name).map((c) => c * RING);
}

// How one dot shows an ST shift (mV): teal and bigger for elevation, red and
// bigger for depression, small and grey when level.
export function stDotStyle(st) {
  const cls = st >= TH ? 'pos' : st <= -TH ? 'neg' : 'flat';
  return { cls, r: cls === 'flat' ? 0.05 : 0.07 + 0.35 * Math.min(Math.abs(st), 0.4) };
}

const VIEWS = {
  front: { phi: Math.PI / 2, theta: 0, fit: [2.75, 2.85] },
  above: { phi: 1e-4, theta: 0, fit: [2.75, 1.95] },
  side: { phi: Math.PI / 2 - 0.2, theta: Math.PI / 2 - 0.2, fit: [2.1, 2.85] },
};
const VIEW_OPTIONS = [
  ['front', 'Front'],
  ['above', 'Above'],
  ['side', 'Left side'],
];

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------
let lib = null;
function loadThree() {
  lib ||= Promise.all([import(THREE_URL), import(ORBIT_URL), import(CUBES_URL)]).then(([THREE, o, m]) => ({
    THREE,
    OrbitControls: o.OrbitControls,
    MarchingCubes: m.MarchingCubes,
  }));
  return lib;
}

function whenNear(el, fn) {
  if (typeof IntersectionObserver === 'undefined') return fn();
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        fn();
      }
    },
    { rootMargin: '400px 0px' },
  );
  io.observe(el);
}

// Builds the scene inside `stage` once three.js is loaded and the figure is
// near the screen, then calls onReady(scene). On failure the whole figure is
// replaced by a short message. Returns { ready, setView }: `ready` resolves to
// the scene (or null on failure); setView(name) presses a view button.
function mountScene(root, stage, views, opts, onReady) {
  const note = h('p', { className: 't3d-msg', textContent: 'Loading the 3D figure…' }, stage);
  let scene = null;
  views.onChange((v) => scene && scene.setView(v));
  const ready = new Promise((resolve) => {
    whenNear(stage, () => {
      loadThree()
        .then((L) => {
          scene = torsoScene(L, stage, { ...opts, onViewChange: (v) => views.ctl.set(v) });
          note.remove();
          onReady(scene);
          resolve(scene);
        })
        .catch((err) => {
          console.warn('3D torso figure unavailable:', err);
          root.replaceChildren(
            h('p', {
              className: 't3d-msg t3d-failed',
              textContent: 'The 3D figure could not be loaded in this browser. The two flat circles above show the same thing.',
            }),
          );
          resolve(null);
        });
    });
  });
  const setView = (v, animate = true) => {
    views.ctl.set(v);
    if (scene) scene.setView(v, animate);
  };
  return { ready, setView };
}

// ---------------------------------------------------------------------------
// The body: an upper body from the hips to a neck stub, with arm stubs cut
// off above the elbow. It is defined as a signed distance (negative inside)
// in scene coordinates (X = patient's left, Y = head, Z = front), built from a
// trunk whose cross-section varies with height plus rounded cones for the
// shoulders, neck and arms. Plain JS, so the chest electrodes can be fitted to
// the skin without three.js; MarchingCubes turns it into a mesh on load.
// ---------------------------------------------------------------------------
const clamp01 = (u) => Math.min(1, Math.max(0, u));
const sstep = (a, b, x) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
// Smooth union: joins two shapes with a fillet of size k.
const smin = (a, b, k) => {
  const q = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - q * q * k * 0.25;
};
// A smooth curve through [[y, value], ...]: a natural cubic spline, so its
// curvature changes continuously too (no bands in the skin's shading), and
// straight beyond the end knots.
function curve(knots) {
  const n = knots.length;
  const ys = knots.map((k) => k[0]);
  const vs = knots.map((k) => k[1]);
  // Second derivatives M (zero at both ends) by the tridiagonal algorithm.
  const M = new Array(n).fill(0);
  const c = new Array(n).fill(0);
  const d = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const h0 = ys[i] - ys[i - 1];
    const h1 = ys[i + 1] - ys[i];
    const r = 6 * ((vs[i + 1] - vs[i]) / h1 - (vs[i] - vs[i - 1]) / h0);
    const m = 2 * (h0 + h1) - h0 * c[i - 1];
    c[i] = h1 / m;
    d[i] = (r - h0 * d[i - 1]) / m;
  }
  for (let i = n - 2; i > 0; i--) M[i] = d[i] - c[i] * M[i + 1];
  const slope = (i, j) => (vs[j] - vs[i]) / (ys[j] - ys[i]);
  const s0 = slope(0, 1) - ((ys[1] - ys[0]) * M[1]) / 6;
  const s1 = slope(n - 2, n - 1) + ((ys[n - 1] - ys[n - 2]) * M[n - 2]) / 6;
  return (y) => {
    if (y <= ys[0]) return vs[0] + s0 * (y - ys[0]);
    if (y >= ys[n - 1]) return vs[n - 1] + s1 * (y - ys[n - 1]);
    let i = 0;
    while (ys[i + 1] < y) i++;
    const h = ys[i + 1] - ys[i];
    const a = ys[i + 1] - y;
    const b = y - ys[i];
    return (M[i] * a * a * a + M[i + 1] * b * b * b) / (6 * h) + (vs[i] / h - (M[i] * h) / 6) * a + (vs[i + 1] / h - (M[i + 1] * h) / 6) * b;
  };
}
// Smooth intersection: rounds the edge where two shapes are cut by each other.
const smax = (a, b, k) => -smin(-a, -b, k);

// Trunk half-width, and half-depth in front and behind, by height. From the
// front: widest across the upper chest, narrowing a little to the waist. From
// the side: the chest is fullest at heart level and slopes back up to the
// collarbones; the abdomen is almost flat; the back is gently rounded over the
// shoulder blades with a shallow hollow at the small of the back. The knots
// run past both cuts so the profile has no kink inside the body.
const TRUNK_W = curve([[-3.2, 1.3], [-2.3, 1.24], [-1.2, 1.33], [0, 1.47], [0.8, 1.52], [1.4, 1.5], [2.1, 1.42]]);
const TRUNK_F = curve([[-3.2, 0.87], [-2.2, 0.85], [-1.2, 0.87], [-0.3, 0.96], [0.35, 1.0], [0.95, 0.93], [1.5, 0.7], [2.1, 0.44]]);
const TRUNK_B = curve([[-3.2, 0.8], [-1.9, 0.73], [-0.8, 0.78], [0.2, 0.86], [0.9, 0.88], [1.5, 0.74], [2.1, 0.5]]);
// The top of the trunk: high beside the neck, falling to the shoulders.
const shoulderLine = (ax) => 2.02 - 0.27 * Math.sqrt(ax * ax + 0.09);
const CUT = { waist: -2.65, neck: 2.2, arm: -1.45 }; // clean cuts: hips, neck, just above the elbows
const NECK = [[0, 1.4, -0.1], [0, 3, -0.05], 0.4, 0.37];
const SHOULDER = [[0.75, 1.6, -0.06], [1.78, 1.18, -0.03], 0.34, 0.39]; // collarbone to shoulder: the bulk the arm hangs from
const ARM = [[1.86, 1.1, -0.02], [2.08, -1.95, 0.04], 0.385, 0.29]; // upper arm, hanging slightly out from the side

function roundCone(px, py, pz, [a, b, ra, rb]) {
  const bx = b[0] - a[0];
  const by = b[1] - a[1];
  const bz = b[2] - a[2];
  const qx = px - a[0];
  const qy = py - a[1];
  const qz = pz - a[2];
  const t = clamp01((qx * bx + qy * by + qz * bz) / (bx * bx + by * by + bz * bz));
  const dx = qx - t * bx;
  const dy = qy - t * by;
  const dz = qz - t * bz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * t);
}

const profile = (y) => [TRUNK_W(y), TRUNK_F(y), TRUNK_B(y)];

// Distances to the body without arms, to the nearer arm, and to the core
// (the body without the shoulders' overhang). `row` caches profile(y). The
// trunk's cross-section is two half-ellipses (front and back) meeting at the
// sides with the same tangent, so there is no seam.
function bodyParts(x, y, z, row = profile(y)) {
  const [w, f, b] = row;
  const u = x / w;
  const v = z / (z > 0 ? f : b);
  let core = (Math.sqrt(u * u + v * v) - 1) * Math.min(w, 0.5 * (f + b));
  const ax = Math.abs(x); // left and right are mirror images
  core = smax(core, y - shoulderLine(ax), 0.6); // round over the shoulders
  core = smin(core, roundCone(x, y, z, NECK), 0.35);
  let body = smin(core, roundCone(ax, y, z, SHOULDER), 0.45);
  body = Math.max(body, CUT.waist - y, y - CUT.neck);
  const arm = Math.max(roundCone(ax, y, z, ARM), CUT.arm - y);
  return [body, arm, core];
}
// The whole body. The arm joins the shoulder in a wide fillet but stays
// separate from the chest wall lower down, leaving the armpit.
export function bodySD(x, y, z, row) {
  const [body, arm] = bodyParts(x, y, z, row);
  return smin(body, arm, 0.03 + 0.3 * sstep(0.45, 1.1, y));
}

// Distance from the heart to the skin at heart level, along a horizontal
// direction (engine x, z); `arms` = false ignores the arms.
function skinAt(dx, dz, arms = true) {
  const f = (r) => (arms ? bodySD(dx * r, 0, dz * r) : bodyParts(dx * r, 0, dz * r)[0]);
  let r = 0.3;
  while (f(r) < 0 && r < 3) r += 0.02;
  let lo = r - 0.02;
  let hi = r;
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (f(m) < 0) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

// The mesh: sample the distance on a grid and run three.js's MarchingCubes,
// then tidy what it returns. Its triangles come as a soup with normals taken
// from grid differences; here the corners shared between triangles are
// merged, each vertex is pulled onto the exact surface (one Newton step) and
// given the true surface normal, so the skin shades smoothly with no facets.
// Each vertex also gets `arm`: how much it belongs to an arm (0 to 1), signed
// by side (+ patient's left), so the shader can make the arms fainter; and
// `limb`: the same for the arm together with the shoulder above it, which
// fades with the arm in a side view.
// Built once per figure: at `res` 104 (about 43,000 vertices) this takes about
// 130 ms on a laptop, at 88 about 85 ms.
export function bodyGeometry(THREE, MarchingCubes, res = 104) {
  const C = [0, -0.22, 0]; // centre and half-size of the sampled box
  const H = [2.6, 2.62, 1.2];
  const half = res / 2;
  const at = (i, k) => C[k] + ((i - half) / half) * H[k];
  const mc = new MarchingCubes(res, new THREE.MeshBasicMaterial(), false, false, Math.round(10 * res * res));
  mc.isolation = 0;
  const xs = Array.from({ length: res }, (_, i) => at(i, 0));
  const rows = Array.from({ length: res }, (_, j) => profile(at(j, 1)));
  for (let k = 0; k < res; k++) {
    const z = at(k, 2);
    for (let j = 0; j < res; j++) {
      const y = at(j, 1);
      const row = rows[j];
      const off = k * res * res + j * res;
      for (let i = 0; i < res; i++) mc.field[off + i] = -bodySD(xs[i], y, z, row);
    }
  }
  mc.update();

  // Merge corners: MarchingCubes gives a shared corner bit-identical
  // coordinates in each triangle that uses it.
  const n = mc.count;
  const src = mc.positionArray;
  const index = new Uint32Array(n);
  const seen = new Map();
  const raw = [];
  for (let v = 0; v < n; v++) {
    // With the inside of our field positive, MarchingCubes already winds
    // its triangles anticlockwise seen from outside: the outside is the
    // front face, matching the outward normals.
    const s = 3 * v;
    const key = (Math.round((src[s] + 1.5) * 1e4) * 40000 + Math.round((src[s + 1] + 1.5) * 1e4)) * 40000 + Math.round((src[s + 2] + 1.5) * 1e4);
    let id = seen.get(key);
    if (id === undefined) {
      id = raw.length / 3;
      seen.set(key, id);
      raw.push(src[s], src[s + 1], src[s + 2]);
    }
    index[v] = id;
  }
  const count = raw.length / 3;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const arm = new Float32Array(count);
  const limb = new Float32Array(count);
  const e = 1e-4;
  const cell = (2 * H[2]) / res; // the smallest cell side
  const grad = (x, y, z, d0) => {
    const gx = (bodySD(x + e, y, z) - d0) / e;
    const gy = (bodySD(x, y + e, z) - d0) / e;
    const gz = (bodySD(x, y, z + e) - d0) / e;
    return [gx, gy, gz, gx * gx + gy * gy + gz * gz || 1];
  };
  for (let v = 0; v < count; v++) {
    let x = C[0] + raw[3 * v] * H[0];
    let y = C[1] + raw[3 * v + 1] * H[1];
    let z = C[2] + raw[3 * v + 2] * H[2];
    let d = bodySD(x, y, z);
    let [gx, gy, gz, g2] = grad(x, y, z, d);
    // Not at the sharp rims of the cuts, where the gradient jumps between
    // the cut face and the skin (and the shader fades the skin out anyway).
    const rim = Math.min(Math.abs(y - CUT.neck), Math.abs(y - CUT.waist), Math.abs(y - CUT.arm)) < 2 * cell;
    if (!rim) {
      const step = Math.max(-cell, Math.min(cell, d / g2)); // never more than a cell
      x -= gx * step;
      y -= gy * step;
      z -= gz * step;
      d = bodySD(x, y, z);
      [gx, gy, gz, g2] = grad(x, y, z, d);
    }
    const k = 1 / Math.sqrt(g2);
    pos.set([x, y, z], 3 * v);
    nor.set([gx * k, gy * k, gz * k], 3 * v);
    const [b, a, c] = bodyParts(x, y, z);
    arm[v] = clamp01((b - a) / 0.12 + 0.5) * Math.sign(x);
    limb[v] = Math.max(Math.abs(arm[v]), clamp01(c / 0.04)) * Math.sign(x);
  }
  // Drop the slivers that merging collapsed to a line or a point.
  const tris = [];
  for (let t = 0; t < n; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    if (a !== b && b !== c && a !== c) tris.push(a, b, c);
  }
  mc.geometry.dispose();
  mc.material.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('arm', new THREE.BufferAttribute(arm, 1));
  g.setAttribute('limb', new THREE.BufferAttribute(limb, 1));
  g.setIndex(new THREE.BufferAttribute(count > 65535 ? new Uint32Array(tris) : new Uint16Array(tris), 1));
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------
function torsoScene({ THREE, OrbitControls, MarchingCubes }, stage, { arrowColor = COL.vec, onPick, onViewChange } = {}) {
  const V = (a) => new THREE.Vector3(a[0], -a[1], a[2]);
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const canvas = renderer.domElement;
  canvas.className = 't3d-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute(
    'aria-label',
    'A see-through upper body with the heart at the centre, the heart arrow, the six limb-lead cameras on a ring in the frontal plane and V1 to V6 on the chest. Drag to turn it.',
  );
  stage.appendChild(canvas);
  const labelLayer = h('div', { className: 't3d-labels' }, stage);
  labelLayer.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(22, 1.6, 0.1, 100);
  scene.add(camera);
  scene.add(new THREE.AmbientLight(0xffffff, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-3, 4, 6); // relative to the camera: light comes from the viewer's upper left
  camera.add(sun);

  const disposables = [];
  const keep = (x) => (disposables.push(x), x);
  const solid = (color, extra = {}) => keep(new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0, ...extra }));

  // --- body: see-through skin with a stronger edge, slightly cooler at the
  // back. The arms are fainter than the trunk, and the arm nearest the camera
  // fades further in a side view so it does not hide V5 and V6. The cut ends
  // soften. Seen from above, everything above heart level fades away
  // (`cut`), leaving the slice of the book's horizontal circle.
  const f2 = (x) => x.toFixed(2);
  const torsoMat = keep(
    new THREE.ShaderMaterial({
      uniforms: {
        front: { value: new THREE.Color('#e9b796') },
        back: { value: new THREE.Color('#c09a86') },
        cut: { value: 0 },
        camDir: { value: new THREE.Vector3(0, 0, 1) },
      },
      vertexShader: `
        attribute float arm; attribute float limb;
        varying vec3 vN; varying vec3 vV; varying float vFront; varying float vY; varying float vArm; varying float vLimb;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          vFront = normal.z;
          vY = position.y;
          vArm = arm;
          vLimb = limb;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 front; uniform vec3 back; uniform float cut; uniform vec3 camDir;
        varying vec3 vN; varying vec3 vV; varying float vFront; varying float vY; varying float vArm; varying float vLimb;
        void main() {
          float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float armW = abs(vArm);
          float limbW = abs(vLimb);
          // From the side both arms fade (the near one hides V5 and V6), and
          // seen square from the side their shoulders fade too (the folds of
          // shoulder and armpit muddle the outline), leaving the smooth
          // outline of chest, back and neck. From above the arms fade with
          // the upper body.
          float side = abs(camDir.x);
          float near = max(max(armW * smoothstep(0.45, 0.85, side), limbW * smoothstep(0.75, 0.95, side)), armW * cut);
          float ends = smoothstep(${f2(CUT.waist)}, ${f2(CUT.waist + 0.35)}, vY)
            * (1.0 - smoothstep(${f2(CUT.neck - 0.25)}, ${f2(CUT.neck)}, vY))
            * (1.0 - armW * (1.0 - smoothstep(${f2(CUT.arm)}, ${f2(CUT.arm + 0.3)}, vY)))
            * (1.0 - armW * 0.18 - 0.82 * near)
            * (1.0 - cut * smoothstep(0.05, 0.5, vY))
            * (1.0 - cut * (0.85 * (1.0 - smoothstep(-0.25, 0.05, vY)) + armW));
          float a = clamp((0.085 + 0.45 * f * f) * ends, 0.0, 1.0);
          vec3 c = mix(back, front, smoothstep(-0.4, 0.4, vFront));
          gl_FragColor = vec4(c * (1.0 - 0.38 * f), a);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      // Only the far wall of the skin is drawn: it lies behind the heart,
      // arrow and dots, so they stay crisp, and its strong edge still
      // outlines the whole body.
      side: THREE.BackSide,
    }),
  );
  // A coarser grid on narrow (phone) screens: fewer pixels, slower processors.
  const torso = new THREE.Mesh(keep(bodyGeometry(THREE, MarchingCubes, stage.clientWidth < 520 ? 88 : 104)), torsoMat);
  torso.renderOrder = 3;
  scene.add(torso);

  // --- the two planes of the book's two circles
  const discMat = (color) =>
    keep(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
  const rimMat = keep(new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.8 }));
  const circle = (rx, rz) => {
    const pts = [];
    for (let i = 0; i < 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      pts.push(new THREE.Vector3(rx * Math.cos(a), rz * Math.sin(a), 0));
    }
    return keep(new THREE.BufferGeometry().setFromPoints(pts));
  };
  const frontalDisc = new THREE.Mesh(keep(new THREE.CircleGeometry(RING, 96)), discMat(0x3b82f6));
  frontalDisc.add(new THREE.LineLoop(circle(RING, RING), rimMat));
  frontalDisc.renderOrder = 1;
  scene.add(frontalDisc);
  // The horizontal plane is the chest's own cross-section at heart level, just
  // outside the skin, so V1 to V6 sit on its rim.
  const section = [];
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    const r = skinAt(Math.cos(a), Math.sin(a), false) + 0.025;
    section.push(new THREE.Vector2(r * Math.cos(a), r * Math.sin(a)));
  }
  const horizDisc = new THREE.Mesh(keep(new THREE.ShapeGeometry(new THREE.Shape(section), 1)), discMat(0x0d9488));
  horizDisc.rotation.x = Math.PI / 2; // lies flat; its local y becomes +z (front)
  horizDisc.add(new THREE.LineLoop(keep(new THREE.BufferGeometry().setFromPoints(section.map((p) => new THREE.Vector3(p.x, p.y, 0)))), rimMat));
  horizDisc.renderOrder = 1;
  scene.add(horizDisc);

  // --- the heart: a rounded cone, apex down, forward and to the patient's left
  const heartPts = [];
  for (let i = 0; i <= 40; i++) {
    const s = i / 40;
    const r = s < 0.6 ? 0.36 * Math.pow(s / 0.6, 0.85) : 0.36 * Math.sqrt(Math.max(0, 1 - ((s - 0.6) / 0.4) ** 2));
    heartPts.push(new THREE.Vector2(r, (s - 0.58) * 0.95));
  }
  const heart = new THREE.Mesh(
    keep(new THREE.LatheGeometry(heartPts, 40)),
    solid(0xd46a6a, { transparent: true, opacity: 0.5, depthWrite: false }),
  );
  heart.scale.set(1, 1, 0.8);
  const apex = V([0.55, 0.66, 0.5]).normalize();
  heart.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), apex);
  heart.renderOrder = 2;
  scene.add(heart);
  scene.add(new THREE.Mesh(keep(new THREE.SphereGeometry(0.035, 12, 8)), solid(0x1f2937)));

  // --- arrows and segments
  const unitY = new THREE.Vector3(0, 1, 0);
  const cylGeo = keep(new THREE.CylinderGeometry(1, 1, 1, 18).translate(0, 0.5, 0)); // base at 0, top at 1
  const coneGeo = keep(new THREE.ConeGeometry(1, 1, 24).translate(0, -0.5, 0)); // tip at 0
  function makeArrow(color, radius) {
    const g = new THREE.Group();
    const mat = solid(color);
    const shaft = new THREE.Mesh(cylGeo, mat);
    const head = new THREE.Mesh(coneGeo, mat);
    g.add(shaft, head);
    scene.add(g);
    return {
      g,
      set(v) {
        const L = v.length();
        g.visible = L > 0.03;
        if (!g.visible) return;
        const hl = Math.min(0.26, L * 0.5);
        shaft.scale.set(radius, Math.max(1e-3, L - hl * 0.85), radius);
        head.scale.set(hl * 0.42, hl, hl * 0.42);
        head.position.set(0, L, 0);
        g.quaternion.setFromUnitVectors(unitY, v.clone().divideScalar(L));
      },
    };
  }
  // A plain rod from the origin along v.
  function makeRod(mat, radius) {
    const m = new THREE.Mesh(cylGeo, mat);
    scene.add(m);
    return {
      m,
      set(v, from = null) {
        const L = v.length();
        m.visible = L > 0.01;
        if (!m.visible) return;
        m.scale.set(radius, L, radius);
        m.position.copy(from || new THREE.Vector3());
        m.quaternion.setFromUnitVectors(unitY, v.clone().divideScalar(L));
      },
    };
  }

  const arrow = makeArrow(arrowColor, 0.045);
  const axisMat = solid(COL.lead, { transparent: true, opacity: 0.55 });
  const axisRod = makeRod(axisMat, 0.012);
  // The shadow is wider than the arrow and see-through, so an arrow lying
  // along the axis still shows inside it (as in the 2D figures).
  const shade = (c) => solid(c, { transparent: true, opacity: 0.5, depthWrite: false });
  const shadowMats = { pos: shade(COL.pos), neg: shade(COL.neg), flat: shade(COL.flat) };
  const shadowRod = makeRod(shadowMats.pos, 0.08);
  shadowRod.m.renderOrder = 4;
  const dropMat = keep(new THREE.LineDashedMaterial({ color: 0x64748b, dashSize: 0.06, gapSize: 0.06 }));
  const dropGeo = keep(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
  const drop = new THREE.Line(dropGeo, dropMat);
  scene.add(drop);
  let loop = null;

  // --- camera dots and labels
  const SVGNS = 'http://www.w3.org/2000/svg';
  const leaders = document.createElementNS(SVGNS, 'svg');
  leaders.setAttribute('class', 't3d-leaders');
  labelLayer.appendChild(leaders);
  const dotGeo = keep(new THREE.SphereGeometry(1, 24, 16));
  const dots = {};
  for (const name of LEAD_ORDER) {
    const mat = solid(COL.lead);
    const mesh = new THREE.Mesh(dotGeo, mat);
    mesh.position.copy(V(leadPos(name)));
    mesh.scale.setScalar(0.07);
    scene.add(mesh);
    const label = h('span', { className: 't3d-label', textContent: name }, labelLayer);
    const chest = name in CHEST_LEADS;
    let leader = null;
    if (chest) {
      leader = document.createElementNS(SVGNS, 'line');
      leaders.appendChild(leader);
    }
    dots[name] = { mesh, mat, label, leader, chest, sx: 0, sy: 0, lx: 0, ly: 0 };
  }

  // --- orientation compass (an SVG in the corner)
  const gizmo = document.createElementNS(SVGNS, 'svg');
  gizmo.setAttribute('class', 't3d-gizmo');
  gizmo.setAttribute('viewBox', '-60 -52 120 104');
  gizmo.setAttribute('aria-hidden', 'true');
  stage.appendChild(gizmo);
  const GIZ = [
    ['head', [0, 1, 0]],
    ['feet', [0, -1, 0]],
    ['left', [1, 0, 0]],
    ['right', [-1, 0, 0]],
    ['front', [0, 0, 1]],
    ['back', [0, 0, -1]],
  ].map(([text, d]) => {
    const g = document.createElementNS(SVGNS, 'g');
    const line = document.createElementNS(SVGNS, 'line');
    const t = document.createElementNS(SVGNS, 'text');
    t.textContent = text;
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('dominant-baseline', 'central');
    g.append(line, t);
    gizmo.appendChild(g);
    return { g, line, t, d: new THREE.Vector3(...d) };
  });
  const gizDot = document.createElementNS(SVGNS, 'circle');
  gizDot.setAttribute('r', 2.5);
  gizmo.appendChild(gizDot);

  // --- state
  let selected = null;
  let vec = new THREE.Vector3();
  let W = 600;
  let H = 400;

  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableZoom = false; // the wheel scrolls the page, as everywhere else in the book
  controls.enableDamping = false;
  controls.rotateSpeed = 0.8;
  // On touch, a vertical swipe scrolls the page and a pinch zooms the page; a
  // sideways drag turns the body. (OrbitControls sets 'none', which would
  // trap the page's scrolling under the figure.)
  canvas.style.touchAction = 'pan-y pinch-zoom';

  function fitDistance([hw, hh]) {
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    return Math.max(hh / t, hw / (t * camera.aspect));
  }

  const smooth = (a, b, x) => {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const tmp = new THREE.Vector3();
  function toScreen(p) {
    tmp.copy(p).project(camera);
    return [((tmp.x + 1) / 2) * W, ((1 - tmp.y) / 2) * H];
  }

  function render() {
    const view = camera.position.clone().normalize();
    torsoMat.uniforms.cut.value = smooth(0.6, 0.92, view.y);
    torsoMat.uniforms.camDir.value.copy(view);
    renderer.render(scene, camera);
    const [cx, cy] = toScreen(new THREE.Vector3());
    // A plane seen edge-on squashes its cameras into a line: fade their names.
    const facing = { frontal: smooth(0.22, 0.42, Math.abs(view.z)), chest: smooth(0.22, 0.42, Math.abs(view.y)) };
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const pxRadius = (d) => (d.mesh.scale.x * H) / (2 * tanHalf * camera.position.distanceTo(d.mesh.position));
    // From the side, V1 to V6 bunch together: their names move to a row
    // below them, spread out, each joined to its dot by a leader line.
    const sideways = (1 - facing.chest) * smooth(0.55, 0.85, Math.abs(view.x));
    let row = null;
    if (sideways > 0.01) {
      const pts = CHEST_NAMES.map((n) => {
        const [sx, sy] = toScreen(dots[n].mesh.position);
        return { n, sx, sy, r: pxRadius(dots[n]) };
      }).sort((a, b) => a.sx - b.sx);
      const xs = [];
      pts.forEach((p, i) => xs.push(i ? Math.max(p.sx, xs[i - 1] + 30) : p.sx));
      let shift = pts.reduce((s, p, i) => s + p.sx - xs[i], 0) / pts.length;
      const yRow = Math.max(...pts.map((p) => p.sy + p.r)) + 34;
      // On a narrow stage the row can reach the compass: keep it to its right.
      const g = gizmo.getBoundingClientRect?.();
      const s = stage.getBoundingClientRect?.();
      if (g && s && g.width && yRow + 10 > g.top - s.top) shift = Math.max(shift, g.right - s.left + 16 - xs[0]);
      row = Object.fromEntries(pts.map((p, i) => [p.n, [xs[i] + shift, yRow]]));
    }
    // Each name sits just outside its dot, away from the centre of the screen;
    // if it would overlap a name already placed, it moves further out.
    const placed = [];
    const names = selected ? [selected, ...LEAD_ORDER.filter((n) => n !== selected)] : LEAD_ORDER;
    for (const name of names) {
      const d = dots[name];
      const [sx, sy] = toScreen(d.mesh.position);
      let ox = sx - cx;
      let oy = sy - cy;
      const n = Math.hypot(ox, oy);
      if (n < 8) [ox, oy] = [0, -1];
      else [ox, oy] = [ox / n, oy / n];
      const inRow = row && d.chest ? sideways : 0;
      let a = name === selected ? 1 : facing[d.chest ? 'chest' : 'frontal'];
      a = Math.max(a, inRow);
      d.w ||= d.label.offsetWidth || 20;
      const hw = d.w / 2 + 1;
      const hh = 8;
      const r = pxRadius(d);
      let off = r + 10; // clear of the dot, whatever its size
      for (let k = 0; k < 5 && a > 0.2 && inRow < 0.5; k++) {
        const x = sx + ox * off;
        const y = sy + oy * off;
        if (!placed.some((p) => Math.abs(p[0] - x) < p[2] + hw && Math.abs(p[1] - y) < hh * 2)) break;
        off += 8;
      }
      d.sx = sx;
      d.sy = sy;
      d.lx = sx + ox * off;
      d.ly = sy + oy * off;
      if (inRow) {
        d.lx += (row[name][0] - d.lx) * inRow;
        d.ly += (row[name][1] - d.ly) * inRow;
      }
      if (a > 0.2) placed.push([d.lx, d.ly, hw]);
      d.label.style.transform = `translate(${d.lx.toFixed(1)}px, ${d.ly.toFixed(1)}px) translate(-50%, -50%)`;
      d.label.style.opacity = a.toFixed(2);
      if (d.leader) {
        const show = inRow > 0.01;
        d.leader.style.opacity = show ? (inRow * 0.8).toFixed(2) : '0';
        if (show) {
          const dx = d.lx - sx;
          const dy = d.ly - 8 - sy;
          const L = Math.hypot(dx, dy) || 1;
          d.leader.setAttribute('x1', (sx + (dx / L) * (r + 2)).toFixed(1));
          d.leader.setAttribute('y1', (sy + (dy / L) * (r + 2)).toFixed(1));
          d.leader.setAttribute('x2', d.lx.toFixed(1));
          d.leader.setAttribute('y2', (d.ly - 8).toFixed(1));
        }
      }
    }
    // Compass: each axis as it currently points on screen.
    const inv = camera.matrixWorldInverse;
    const order = GIZ.map((g) => {
      const v = g.d.clone().transformDirection(inv);
      return { g, v };
    }).sort((a, b) => a.v.z - b.v.z);
    for (const { g, v } of order) {
      const x = v.x * 30;
      const y = -v.y * 30;
      g.line.setAttribute('x1', 0);
      g.line.setAttribute('y1', 0);
      g.line.setAttribute('x2', x.toFixed(1));
      g.line.setAttribute('y2', y.toFixed(1));
      g.t.setAttribute('x', (v.x * 44).toFixed(1));
      g.t.setAttribute('y', (-v.y * 40).toFixed(1));
      g.g.style.opacity = smooth(0.35, 0.7, Math.hypot(v.x, v.y)).toFixed(2);
      gizmo.appendChild(g.g);
    }
    gizmo.appendChild(gizDot);
  }
  let pending = false;
  function requestRender() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      render();
    });
  }

  // --- selection, arrow and shadow
  function updateShadow() {
    if (!selected) {
      axisRod.m.visible = shadowRod.m.visible = drop.visible = false;
      return;
    }
    const dir = V(leadDir(selected));
    const reach = Math.max(ARROW_MAX + 0.15, dots[selected].mesh.position.length());
    axisRod.set(dir.clone().multiplyScalar(2 * reach), dir.clone().multiplyScalar(-reach));
    const p = vec.dot(dir);
    const cls = Math.abs(p) < 0.03 ? 'flat' : p > 0 ? 'pos' : 'neg';
    shadowRod.m.material = shadowMats[cls];
    shadowRod.set(dir.clone().multiplyScalar(p));
    const foot = dir.clone().multiplyScalar(p);
    drop.visible = arrow.g.visible && vec.distanceTo(foot) > 0.05;
    dropGeo.setFromPoints([vec.clone(), foot]);
    drop.computeLineDistances();
  }

  function select(name) {
    selected = name;
    for (const [n, d] of Object.entries(dots)) d.label.classList.toggle('sel', n === name);
    updateShadow();
    requestRender();
  }

  // --- camera views
  let tween = 0;
  let current = 'front';
  let placing = false; // true while the code (not the reader) moves the camera
  function place(phi, theta, r) {
    camera.position.setFromSphericalCoords(r, phi, theta);
    camera.lookAt(0, 0, 0);
    placing = true;
    controls.update();
    placing = false;
  }
  function setView(name, animate = true) {
    current = name;
    const to = VIEWS[name];
    const r1 = fitDistance(to.fit);
    const s = new THREE.Spherical().setFromVector3(camera.position);
    cancelAnimationFrame(tween);
    if (!animate || reduced) {
      place(to.phi, to.theta, r1);
      requestRender();
      return;
    }
    let dTheta = to.theta - s.theta;
    dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
    const t0 = performance.now();
    const ms = 650;
    const step = (now) => {
      const u = Math.min(1, (now - t0) / ms);
      const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
      place(s.phi + (to.phi - s.phi) * e, s.theta + dTheta * e, s.radius + (r1 - s.radius) * e);
      render();
      if (u < 1) tween = requestAnimationFrame(step);
      else tween = 0;
    };
    tween = requestAnimationFrame(step);
  }

  // --- input: drag turns (OrbitControls), a click or tap picks the nearest
  // camera. On touch screens a vertical swipe scrolls the page and a pinch
  // zooms the page (touch-action in css/torso3d.css): the browser then
  // cancels the gesture, and any turn it had begun is undone. Two fingers
  // that the browser leaves to us turn the body by their midpoint (zoom is
  // off), without the jump OrbitControls would otherwise make.
  controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
  let gesture = null; // { pos, view, turned } from the start of a drag
  let down = null; // where a pointer went down, to tell a tap from a drag
  controls.addEventListener('start', () => {
    gesture ||= { pos: camera.position.clone(), view: current, turned: false };
  });
  controls.addEventListener('change', () => {
    if (!placing && gesture) {
      // The reader is turning the body: stop any view animation.
      gesture.turned = true;
      cancelAnimationFrame(tween);
      tween = 0;
      if (current) {
        current = null;
        if (onViewChange) onViewChange(null);
      }
    }
    requestRender();
  });
  // Put the camera back where the gesture found it.
  function undoTurn(g) {
    if (!g || !g.turned) return;
    if (g.view) {
      setView(g.view, false);
      if (onViewChange) onViewChange(g.view);
    } else {
      camera.position.copy(g.pos);
      camera.lookAt(0, 0, 0);
      placing = true;
      controls.update();
      placing = false;
      requestRender();
    }
  }
  // A gesture is over when the last pointer lifts. If the browser took it
  // over (pointercancel), or it ended where it began (a pinch, a jittery
  // tap), the turn is undone and a pressed view button stays pressed.
  const pointers = new Set();
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      // The first finger (or the mouse) starts a new gesture. Runs before
      // OrbitControls' own handler, which announces 'start'.
      if (e.isPrimary) {
        pointers.clear();
        gesture = null;
      }
      pointers.add(e.pointerId);
    },
    true,
  );
  const lift = (e) => {
    pointers.delete(e.pointerId);
    if (e.type === 'pointercancel') down = null;
    const g = gesture;
    if (!g || (pointers.size && e.type === 'pointerup')) return;
    gesture = null;
    if (e.type === 'pointercancel' || camera.position.angleTo(g.pos) < 0.03) undoTurn(g);
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  function nearest(e) {
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    let best = null;
    let bd = 18;
    for (const [n, d] of Object.entries(dots)) {
      const dd = Math.min(Math.hypot(d.sx - x, d.sy - y), Math.hypot(d.lx - x, d.ly - y));
      if (dd < bd) [best, bd] = [n, dd];
    }
    return best;
  }
  canvas.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    down = null;
    const n = nearest(e);
    if (n && onPick) onPick(n);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons) return;
    canvas.style.cursor = nearest(e) ? 'pointer' : 'grab';
  });

  // --- size
  // The canvas fills the stage's width at up to two device pixels per CSS
  // pixel (sharp on phones without the cost of 3x). Browser zoom and moving
  // to another screen change devicePixelRatio, so it is read each time.
  let lastW = 0;
  let lastPR = 0;
  function resize() {
    const w = stage.clientWidth || 600;
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === lastW && pr === lastPR) return;
    lastW = w;
    lastPR = pr;
    const ht = Math.round(Math.min(480, Math.max(300, w * 0.64)));
    stage.style.height = `${ht}px`;
    W = w;
    H = ht;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, ht);
    camera.aspect = w / ht;
    camera.updateProjectionMatrix();
    if (current) setView(current, false);
    else render();
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(stage);
  else window.addEventListener('resize', resize);
  // A new devicePixelRatio alone (e.g. the window moved to another screen)
  // does not resize the stage, so listen for it too.
  let dprQuery = null;
  function watchPixelRatio() {
    if (dprQuery) dprQuery.removeEventListener('change', onPixelRatio);
    dprQuery = typeof matchMedia === 'function' ? matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`) : null;
    if (dprQuery && dprQuery.addEventListener) dprQuery.addEventListener('change', onPixelRatio);
    else dprQuery = null;
  }
  function onPixelRatio() {
    resize();
    watchPixelRatio();
  }
  watchPixelRatio();
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    stage.replaceChildren(h('p', { className: 't3d-msg', textContent: 'The 3D view was lost. Reload the page to see it again.' }));
  });

  camera.position.set(0, 0, 10);
  resize();
  setView('front', false);

  return {
    // v: arrow in engine coordinates, already in scene units.
    setArrow(v) {
      vec = V(v);
      arrow.set(vec);
      updateShadow();
      requestRender();
    },
    select,
    setView,
    // Any direction, in degrees from the head (phi) and round from the front (theta).
    look(phiDeg, thetaDeg) {
      current = null;
      cancelAnimationFrame(tween);
      place(THREE.MathUtils.degToRad(phiDeg), THREE.MathUtils.degToRad(thetaDeg), fitDistance(VIEWS.front.fit));
      requestRender();
    },
    // The path traced by the arrow tip (engine coordinates, scene units).
    setLoop(points) {
      if (loop) scene.remove(loop);
      const geo = keep(new THREE.BufferGeometry().setFromPoints(points.map(V)));
      loop = new THREE.Line(geo, keep(new THREE.LineBasicMaterial({ color: arrowColor, transparent: true, opacity: 0.45 })));
      scene.add(loop);
      requestRender();
    },
    // styles: { lead: { cls: 'pos' | 'neg' | 'flat', r } }, or null for plain lead-blue dots.
    setDots(styles) {
      for (const [n, d] of Object.entries(dots)) {
        const s = styles ? styles[n] : null;
        d.mat.color.set(s ? COL[s.cls] : COL.lead);
        d.mesh.scale.setScalar(s ? s.r : 0.07);
        d.label.classList.remove('pos', 'neg', 'flat');
        if (s) d.label.classList.add(s.cls);
      }
      requestRender();
    },
    render,
    dispose() {
      cancelAnimationFrame(tween);
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', resize);
      if (dprQuery) dprQuery.removeEventListener('change', onPixelRatio);
      controls.dispose();
      for (const x of disposables) x.dispose();
      renderer.dispose();
      stage.replaceChildren();
    },
  };
}

// The bar above the scene: view buttons plus a hint.
function viewBar(root) {
  const bar = h('div', { className: 'ecg-controls t3d-bar' }, root);
  let handler = null;
  const ctl = choice(bar, 'View', VIEW_OPTIONS, 'front', (v) => handler && handler(v));
  h('span', { className: 't3d-hint', textContent: "Drag to turn. Left and right are the patient's." }, bar);
  return { ctl, onChange: (fn) => (handler = fn) };
}

const leadOptions = (extra = []) => [...extra, ...LEAD_ORDER.map((n) => [n, n])];

// ---------------------------------------------------------------------------
// Figure 1: the normal beat in 3D
// ---------------------------------------------------------------------------
export function torsoBeatIsland(root) {
  root.classList.add('ecg-island', 't3d');
  const beat = NORMAL_BEAT;
  const smp = sampleBeat(beat);
  const squash = compressor(Math.max(...smp.v.map(mag)), ARROW_MAX);
  const show = (v) => {
    const m = mag(v);
    if (m < 1e-6) return [0, 0, 0];
    const k = squash(m, 0)[0] / m;
    return v.map((c) => c * k);
  };
  const st = { lead: 'II', t: beat.marks.qNode + 0.045 };
  let scene = null;

  const views = viewBar(root);
  const stage = h('div', { className: 't3d-stage' }, root);
  const leadCtl = choice(h('div', { className: 'ecg-controls t3d-leads' }, root), 'Lead', leadOptions(), st.lead, setLead);
  const trace = makeTrace(root, { w: 640, h: 150, tmax: beat.duration });
  const phase = h('p', { className: 'ecg-readout' }, root);

  function setLead(name) {
    st.lead = name;
    leadCtl.set(name);
    trace.setLabel(`Lead ${name}`);
    trace.setData(smp.t, traceFor(smp, leadDir(name)));
    trace.setTime(st.t);
    if (scene) scene.select(name);
  }
  function draw() {
    trace.setTime(st.t);
    phase.textContent = phaseAt(beat, st.t);
    if (scene) scene.setArrow(show(smp.v[sampleIndex(smp, st.t)]));
  }

  setLead(st.lead);
  const player = makePlayer(root, {
    duration: beat.duration,
    start: st.t,
    onTime(t) {
      st.t = t;
      draw();
    },
  });

  const { ready, setView } = mountScene(root, stage, views, { arrowColor: COL.vec, onPick: setLead }, (s) => {
    scene = s;
    s.setLoop(smp.v.map(show));
    s.select(st.lead);
    draw();
  });
  return { setLead, setTime: (t) => player.set(t), setView, ready };
}

// ---------------------------------------------------------------------------
// Figure 2: the injury arrow in 3D
// ---------------------------------------------------------------------------
const PRESET_KEYS = Object.keys(INJURY_PRESETS);
const minus = (s) => String(s).replace('-', '−');
const showFrontal = (v) => `${v > 0 ? '+' : ''}${minus(v)}°`;
const showTilt = (v) => (v > 0 ? `+${v}° front` : v < 0 ? `${minus(v)}° back` : '0°');

// A labelled range slider with its value shown beside it (as in chapter 6).
function slider(parent, label, { min, max, value, show }, onInput) {
  const wrap = h('label', { className: 'ecg-slider' }, parent);
  h('span', { textContent: label }, wrap);
  const input = h('input', { type: 'range', min, max, step: 1, value }, wrap);
  const out = h('output', { className: 'ch56-out' }, wrap);
  input.oninput = () => {
    out.textContent = show(+input.value);
    onInput(+input.value);
  };
  out.textContent = show(value);
  return {
    set(v) {
      input.value = v;
      out.textContent = show(v);
    },
  };
}

// ST shift per lead for an injury arrow, and how each dot should look.
export function injuryDots(v) {
  const f = injuryFindings(v, 'acute');
  const styles = Object.fromEntries(LEADS_12.map((n) => [n, stDotStyle(f.st[n])]));
  return { f, styles };
}

export function torsoInjuryIsland(root) {
  root.classList.add('ecg-island', 't3d');
  const first = INJURY_PRESETS.inferior;
  const st = { preset: 'inferior', frontal: first.frontal, tilt: first.tilt, mag: first.mag, lead: null };
  let scene = null;

  const controls = h('div', { className: 'ecg-controls' }, root);
  const presetCtl = choice(
    controls,
    'Injury',
    PRESET_KEYS.map((k) => [k, INJURY_PRESETS[k].label]),
    st.preset,
    usePreset,
  );
  const frontalCtl = slider(controls, 'Frontal direction', { min: -180, max: 180, value: st.frontal, show: showFrontal }, (v) => {
    st.frontal = v;
    freeMove();
  });
  const tiltCtl = slider(controls, 'Front to back', { min: -90, max: 90, value: st.tilt, show: showTilt }, (v) => {
    st.tilt = v;
    freeMove();
  });
  const views = viewBar(root);
  const stage = h('div', { className: 't3d-stage' }, root);
  const readout = h('p', { className: 'ecg-readout t3d-readout' }, root);
  readout.setAttribute('aria-live', 'polite');
  const leadCtl = choice(
    h('div', { className: 'ecg-controls t3d-leads' }, root),
    'Show a lead’s view',
    leadOptions([[null, 'None']]),
    null,
    setLead,
  );

  function setLead(name) {
    st.lead = name;
    leadCtl.set(name);
    if (scene) scene.select(name);
  }
  function usePreset(key) {
    const p = INJURY_PRESETS[key];
    Object.assign(st, { preset: key, frontal: p.frontal, tilt: p.tilt, mag: p.mag });
    presetCtl.set(key);
    frontalCtl.set(p.frontal);
    tiltCtl.set(p.tilt);
    draw();
  }
  function freeMove() {
    if (st.preset) {
      st.preset = null;
      presetCtl.set(null);
    }
    draw();
  }
  function draw() {
    const v = injuryVector(st.frontal, st.tilt, st.mag);
    const { f, styles } = injuryDots(v);
    const list = (a) => (a.length ? a.join(', ') : 'none');
    readout.innerHTML = `<strong>ST elevation:</strong> ${list(f.elev)}. <strong>ST depression:</strong> ${list(f.dep)}.`;
    if (scene) {
      scene.setArrow(v.map((c) => c * INJ_SCALE));
      scene.setDots(styles);
    }
  }

  draw();
  const { ready, setView } = mountScene(root, stage, views, { arrowColor: COL.inj, onPick: setLead }, (s) => {
    scene = s;
    s.select(st.lead);
    draw();
  });
  return { usePreset, setLead, setView, ready };
}
