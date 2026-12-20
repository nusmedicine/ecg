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

// Colours from styles.css (.ecg-island custom properties).
const COL = { vec: '#b45309', inj: '#a21caf', lead: '#1d4ed8', pos: '#0f766e', neg: '#b91c1c', flat: '#94a3b8' };

// Scene sizes, in scene units (the heart is at the origin).
const RING = 2.1; // limb-lead cameras sit on a ring of this radius in the frontal plane
const CHEST_A = 1.5; // half-width of the chest at heart level
const CHEST_C = 0.99; // half-depth of the chest at heart level
const ARROW_MAX = 1.7; // longest heart arrow (after compression)
const INJ_SCALE = (0.85 * RING) / 0.3; // 0.30 mV of injury arrow reaches 85% of the ring, as in chapter 6
const TH = 0.05; // mV: smallest ST shift counted as elevation or depression (as in chapter 6)
const LEAD_ORDER = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];

// Where each camera dot sits, in engine coordinates.
function leadPos(name) {
  if (name in CHEST_LEADS) {
    const [x, , z] = horizontalDir(CHEST_LEADS[name]);
    const t = 1.03 / Math.hypot(x / CHEST_A, z / CHEST_C); // just outside the chest wall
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
  lib ||= Promise.all([import(THREE_URL), import(ORBIT_URL)]).then(([THREE, o]) => ({ THREE, OrbitControls: o.OrbitControls }));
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
          scene = torsoScene(L, stage, { ...opts, onUserTurn: () => views.ctl.set(null) });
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

// The torso: at each height an ellipse with half-width w and half-depth d.
// At heart level (y = 0) it matches CHEST_A x CHEST_C, where V1 to V6 sit.
const TORSO_Y0 = -2.7;
const TORSO_Y1 = 2.2;
const TORSO_W = [[-2.7, 1.25], [-1.8, 1.33], [-0.9, 1.42], [0, 1.5], [0.6, 1.6], [1.0, 1.74], [1.22, 1.66], [1.42, 1.08], [1.58, 0.52], [1.75, 0.36], [2.2, 0.34]];
const TORSO_D = [[-2.7, 0.8], [-1.5, 0.88], [0, 0.99], [0.7, 0.98], [1.15, 0.9], [1.36, 0.8], [1.5, 0.52], [1.62, 0.36], [1.8, 0.33], [2.2, 0.33]];

function torsoGeometry(THREE) {
  // Smooth each profile with a spline, then read it at any height.
  const profile = (knots) => {
    const pts = new THREE.SplineCurve(knots.map(([y, v]) => new THREE.Vector2(y, v))).getPoints(400);
    return (y) => {
      let i = 1;
      while (i < pts.length - 1 && pts[i].x < y) i++;
      const a = pts[i - 1];
      const b = pts[i];
      return a.y + ((b.y - a.y) * (y - a.x)) / (b.x - a.x || 1);
    };
  };
  const w = profile(TORSO_W);
  const d = profile(TORSO_D);
  const rows = 90;
  const cols = 72;
  const pos = [];
  const idx = [];
  for (let i = 0; i <= rows; i++) {
    const y = TORSO_Y0 + ((TORSO_Y1 - TORSO_Y0) * i) / rows;
    const wy = w(y);
    const dy = d(y);
    for (let j = 0; j <= cols; j++) {
      const a = (j / cols) * Math.PI * 2;
      pos.push(wy * Math.cos(a), y, dy * Math.sin(a));
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const p = i * (cols + 1) + j;
      const q = p + cols + 1;
      idx.push(p, q, p + 1, p + 1, q, q + 1); // counter-clockwise from outside
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------
function torsoScene({ THREE, OrbitControls }, stage, { arrowColor = COL.vec, onPick, onUserTurn } = {}) {
  const V = (a) => new THREE.Vector3(a[0], -a[1], a[2]);
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const canvas = renderer.domElement;
  canvas.className = 't3d-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute(
    'aria-label',
    'A see-through torso with the heart at the centre, the heart arrow, the six limb-lead cameras on a ring in the frontal plane and V1 to V6 on the chest. Drag to turn it.',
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

  // --- torso: see-through, with a stronger edge; warm in front, cool at the back.
  // Open at both ends, and the ends fade out. Seen from above, everything above
  // heart level fades away too (`cut`), leaving the slice of the book's
  // horizontal circle.
  const torsoMat = keep(
    new THREE.ShaderMaterial({
      uniforms: {
        front: { value: new THREE.Color('#e8b896') },
        back: { value: new THREE.Color('#7f95ad') },
        cut: { value: 0 },
      },
      vertexShader: `
        varying vec3 vN; varying vec3 vV; varying float vFront; varying float vY;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          vFront = normal.z;
          vY = position.y;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 front; uniform vec3 back; uniform float cut;
        varying vec3 vN; varying vec3 vV; varying float vFront; varying float vY;
        void main() {
          float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float ends = smoothstep(${TORSO_Y0.toFixed(2)}, ${(TORSO_Y0 + 0.9).toFixed(2)}, vY)
            * (1.0 - smoothstep(${(TORSO_Y1 - 0.45).toFixed(2)}, ${TORSO_Y1.toFixed(2)}, vY))
            * (1.0 - cut * smoothstep(0.05, 0.5, vY));
          float a = (0.05 + 0.55 * pow(f, 2.2)) * ends;
          vec3 c = mix(back, front, smoothstep(-0.35, 0.35, vFront));
          gl_FragColor = vec4(c * (1.0 - 0.3 * f), a);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    }),
  );
  const torso = new THREE.Mesh(keep(torsoGeometry(THREE)), torsoMat);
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
  const HA = CHEST_A * 1.03;
  const HC = CHEST_C * 1.03;
  const horizDisc = new THREE.Mesh(keep(new THREE.CircleGeometry(1, 96)), discMat(0x0d9488));
  horizDisc.scale.set(HA, HC, 1);
  horizDisc.rotation.x = Math.PI / 2; // lies flat; its local y becomes +z (front)
  horizDisc.add(new THREE.LineLoop(circle(1, 1), rimMat));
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
  const dotGeo = keep(new THREE.SphereGeometry(1, 24, 16));
  const dots = {};
  for (const name of LEAD_ORDER) {
    const mat = solid(COL.lead);
    const mesh = new THREE.Mesh(dotGeo, mat);
    mesh.position.copy(V(leadPos(name)));
    mesh.scale.setScalar(0.07);
    scene.add(mesh);
    const label = h('span', { className: 't3d-label', textContent: name }, labelLayer);
    dots[name] = { mesh, mat, label, chest: name in CHEST_LEADS, cls: null, sx: 0, sy: 0, lx: 0, ly: 0 };
  }

  // --- orientation compass (an SVG in the corner)
  const SVGNS = 'http://www.w3.org/2000/svg';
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
  controls.enableDamping = false;
  controls.rotateSpeed = 0.8;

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
    renderer.render(scene, camera);
    const [cx, cy] = toScreen(new THREE.Vector3());
    // A plane seen edge-on squashes its cameras into a line: fade their names.
    const facing = { frontal: smooth(0.22, 0.42, Math.abs(view.z)), chest: smooth(0.22, 0.42, Math.abs(view.y)) };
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
      const a = name === selected ? 1 : facing[d.chest ? 'chest' : 'frontal'];
      d.w ||= d.label.offsetWidth || 20;
      const hw = d.w / 2 + 1;
      const hh = 8;
      const pxPerUnit = H / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.distanceTo(d.mesh.position));
      let off = d.mesh.scale.x * pxPerUnit + 10; // clear of the dot, whatever its size
      for (let k = 0; k < 5 && a > 0.2; k++) {
        const x = sx + ox * off;
        const y = sy + oy * off;
        if (!placed.some((p) => Math.abs(p[0] - x) < p[2] + hw && Math.abs(p[1] - y) < hh * 2)) break;
        off += 8;
      }
      d.sx = sx;
      d.sy = sy;
      d.lx = sx + ox * off;
      d.ly = sy + oy * off;
      if (a > 0.2) placed.push([d.lx, d.ly, hw]);
      d.label.style.transform = `translate(${d.lx.toFixed(1)}px, ${d.ly.toFixed(1)}px) translate(-50%, -50%)`;
      d.label.style.opacity = a.toFixed(2);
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
  function place(phi, theta, r) {
    camera.position.setFromSphericalCoords(r, phi, theta);
    camera.lookAt(0, 0, 0);
    controls.update();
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

  // --- input: drag turns (OrbitControls), a click picks the nearest camera
  let dragging = false;
  controls.addEventListener('start', () => {
    dragging = true;
    cancelAnimationFrame(tween);
  });
  controls.addEventListener('end', () => (dragging = false));
  controls.addEventListener('change', () => {
    if (dragging && current) {
      current = null;
      if (onUserTurn) onUserTurn();
    }
    requestRender();
  });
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
  let down = null;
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
  let lastW = 0;
  function resize() {
    const w = stage.clientWidth || 600;
    if (w === lastW) return;
    lastW = w;
    const ht = Math.round(Math.min(480, Math.max(300, w * 0.64)));
    stage.style.height = `${ht}px`;
    W = w;
    H = ht;
    renderer.setSize(w, ht);
    camera.aspect = w / ht;
    camera.updateProjectionMatrix();
    const base = fitDistance(VIEWS.front.fit);
    controls.minDistance = Math.min(base, fitDistance(VIEWS.above.fit)) * 0.8;
    controls.maxDistance = base * 1.3;
    if (current) setView(current, false);
    else render();
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(stage);
  else window.addEventListener('resize', resize);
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
