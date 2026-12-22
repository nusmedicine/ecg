// Static teaching diagrams for the background chapter, so that the book can
// teach what it would otherwise assume:
//
//   heartAnatomyDiagram(root)        the heart from the front, cut open, named
//   cellVoltageDiagram(root)         one cell's voltage over a beat, lined up with the ECG
//   electrodePlacementDiagram(root)  where the ten electrodes go
//   coronaryArteriesDiagram(root)    the three main coronary arteries and what they supply
//
// Every figure is a fixed picture with no controls. The heart picture is the
// book's own (heart.js), relaxed and with its wiring hidden; the ECG is the
// engine's normal beat in lead II. Screen conventions are the book's: the
// patient faces us, so the patient's left is on the right of the screen.
//
// Text sizes are set on each text element (style font-size), so that the
// checks can see them. The fixed pictures have viewBoxes about 300 units wide,
// so that 11 to 12 px text stays at least 9.5 px on a 273 px phone column.

import { el, h } from './widgets.js';
import { heartView, HEART_GEO as G } from './heart.js';
import { NORMAL_BEAT, sampleBeat, traceFor, leadDir } from './engine.js';

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const f1 = (v) => Math.round(v * 10) / 10;
const LH = 1.22; // line height, em
// Rough width of a line of text (generous, so real fonts fit inside).
const textW = (s, size) => s.length * size * 0.56;

// Text, one line or several (an array). y is the baseline of the first line.
function label(parent, x, y, s, { size = 12, cls = '', anchor = 'start', lh = LH } = {}) {
  const lines = Array.isArray(s) ? s : [s];
  const t = el('text', { x: f1(x), y: f1(y), 'text-anchor': anchor, class: `dgb-t ${cls}`.trim(), style: `font-size:${size}px` }, parent);
  lines.forEach((line, i) => {
    const sp = el('tspan', { x: f1(x), y: f1(y + i * size * lh) }, t);
    sp.textContent = line;
  });
  return t;
}

// Split text into lines no wider than maxW.
function wrap(s, maxW, size) {
  const out = [];
  let line = '';
  for (const word of s.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && textW(next, size) > maxW) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

// As wrap, but with the lines as even in length as the same number of lines allows.
function wrapEven(s, maxW, size) {
  const lines = wrap(s, maxW, size);
  if (lines.length < 2) return lines;
  for (let w = textW(s, size) / lines.length; w < maxW; w += 4) {
    const even = wrap(s, w, size);
    if (even.length === lines.length && even.every((l) => textW(l, size) <= maxW)) return even;
  }
  return lines;
}

const pathD = (pts) => 'M' + pts.map(([x, y]) => `${f1(x)},${f1(y)}`).join('L');
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// A short straight leader from a label to the point it names, with a dot there.
function leader(parent, from, to, cls = '') {
  const g = el('g', { class: `dgb-leader ${cls}`.trim() }, parent);
  el('line', { x1: f1(from[0]), y1: f1(from[1]), x2: f1(to[0]), y2: f1(to[1]) }, g);
  el('circle', { cx: f1(to[0]), cy: f1(to[1]), r: 1.9, class: 'dgb-tip' }, g);
  return g;
}

// A numbered badge at p, with (if it is not on its structure) a short stub
// from its edge to the point `to`.
function badge(parent, p, n, { r = 7.6, to = null, size = 10.5, cls = '' } = {}) {
  if (to && dist(p, to) - r > 2.5) {
    const k = r / dist(p, to);
    leader(parent, [p[0] + (to[0] - p[0]) * k, p[1] + (to[1] - p[1]) * k], to).setAttribute('data-for', n);
  }
  const g = el('g', { class: `dgb-badge ${cls}`.trim(), 'data-n': n }, parent);
  el('circle', { cx: f1(p[0]), cy: f1(p[1]), r }, g);
  // Baseline a third of the size below the centre: the digit sits in the middle.
  label(g, p[0], p[1] + size * 0.36, String(n), { size, anchor: 'middle', cls: 'dgb-badge-num' });
  return g;
}

// The island, its figure, and a caption under everything.
function shell(root, cls, extra = '') {
  root.classList.add('ecg-island', 'dgb', cls);
  return h('figure', { className: `dgb-figure ${extra}`.trim() }, root);
}
const caption = (fig, s) => h('figcaption', { className: 'dgb-caption', textContent: s }, fig);

// An HTML list of numbered (or dotted) items: { n, title, text, cls }.
function itemList(parent, items, cls = '') {
  const ul = h('ul', { className: `dgb-list ${cls}`.trim() }, parent);
  for (const it of items) {
    const li = h('li', {}, ul);
    h('span', { className: `dgb-num ${it.cls || ''}`.trim(), textContent: it.n ?? '' }, li);
    const body = h('span', {}, li);
    if (it.title) h('strong', { textContent: it.title }, body);
    if (it.text) h('span', { textContent: it.title ? `: ${it.text}` : it.text }, body);
  }
  return ul;
}

// Hide parts of a heart picture by class (the wiring, its own short labels).
function hideParts(node, classes) {
  for (const c of node.children || []) {
    const cl = ((c.getAttribute && c.getAttribute('class')) || '').split(/\s+/);
    if (cl.some((k) => classes.includes(k))) c.setAttribute('display', 'none');
    else hideParts(c, classes);
  }
}

// Every descendant of node for which test(n) is true.
function findAll(node, test, out = []) {
  for (const c of node.children || []) {
    if (test(c)) out.push(c);
    findAll(c, test, out);
  }
  return out;
}
const hasClass = (n, c) => ((n.getAttribute && n.getAttribute('class')) || '').split(/\s+/).includes(c);

// The points along a path made of absolute M, L and C commands.
function pathPoints(d, steps = 48) {
  const nums = (d.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number);
  const cmds = d.match(/[MLC]/g) || [];
  const pts = [];
  let i = 0;
  for (const c of cmds) {
    if (c === 'M' || c === 'L') {
      const p = [nums[i], nums[i + 1]];
      i += 2;
      if (c === 'L') {
        const a = pts[pts.length - 1];
        for (let k = 1; k <= steps; k++) pts.push([a[0] + ((p[0] - a[0]) * k) / steps, a[1] + ((p[1] - a[1]) * k) / steps]);
      } else pts.push(p);
    } else {
      const a = pts[pts.length - 1];
      const [b, c2, e] = [0, 2, 4].map((j) => [nums[i + j], nums[i + j + 1]]);
      i += 6;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        pts.push([0, 1].map((j) => u * u * u * a[j] + 3 * u * u * t * b[j] + 3 * u * t * t * c2[j] + t * t * t * e[j]));
      }
    }
  }
  return pts;
}

// Orientation words at the top of a front view.
function sides(svg, x0, x1, y = 14, size = 11) {
  label(svg, x0 + 4, y, "← patient's right", { size, cls: 'dgb-orient' });
  label(svg, x1 - 4, y, "patient's left →", { size, cls: 'dgb-orient', anchor: 'end' });
}

// ---------------------------------------------------------------------------
// 1. The heart, from the front, cut open
// ---------------------------------------------------------------------------
const S = G.toScreen;
const LOCAL = `translate(${G.CX} ${G.CY}) rotate(${G.TILT})`;
const OUT_LOCAL = G.sample(G.OUTLINE, 0.5);
// Where a horizontal line (local frame) at height y meets a closed path, on one side.
function across(pts, y, side) {
  const near = pts.filter((p) => Math.abs(p[1] - y) < 1.2);
  const xs = near.map((p) => p[0]);
  return side > 0 ? Math.max(...xs) : Math.min(...xs);
}

const ANAT_VB = [0, 0, 300, 344];

const ANAT_VESSELS = [
  { n: 1, title: 'Superior vena cava', text: 'brings blood back from the upper body into the right atrium' },
  { n: 2, title: 'Aorta', text: 'carries blood from the left ventricle to the body' },
  { n: 3, title: 'Pulmonary artery', text: 'carries blood from the right ventricle to the lungs' },
];
const ANAT_VALVES = [
  { n: 4, title: 'Tricuspid valve', text: 'between the right atrium and the right ventricle' },
  { n: 5, title: 'Mitral valve', text: 'between the left atrium and the left ventricle' },
  { n: 6, title: 'Pulmonary valve', text: 'where the right ventricle empties into the pulmonary artery' },
  { n: 7, title: 'Aortic valve', text: 'where the left ventricle empties into the aorta' },
];
const ANAT_WORDS = [
  { title: 'Septum', text: 'the wall between the ventricles' },
  { title: 'Apex', text: "the tip, pointing down and to the patient's left" },
  { title: 'Base', text: 'the top, where the vessels attach' },
  { title: 'Inferior vena cava', text: 'brings blood back from the lower body into the right atrium' },
  { title: 'Pulmonary veins', text: 'bring blood back from the lungs into the left atrium' },
];

const ANAT_LABEL =
  "The heart seen from the front and cut open; the patient's left is on the viewer's right. Above are the right atrium " +
  "(on the patient's right) and the left atrium; below them the right ventricle and the left ventricle, with the septum, " +
  "the wall between the ventricles, running down the middle. The apex, the tip, points down and to the patient's left; " +
  'the base, at the top, is where the vessels attach. The superior vena cava enters the right atrium from above; the ' +
  "inferior vena cava enters it from below, and the pulmonary veins enter the left atrium from the patient's left. Each " +
  'ventricle empties upward through a channel at the top of the septum: the right ventricle into the pulmonary artery, ' +
  'which crosses in front of the aorta, and the left ventricle into the aorta. The tricuspid valve lies between the right atrium and right ' +
  'ventricle, the mitral valve between the left atrium and left ventricle, and the pulmonary and aortic valves at the ' +
  'roots of their arteries. The wall of the left ventricle is visibly thicker than the wall of the right ventricle.';

export function heartAnatomyDiagram(root) {
  const fig = shell(root, 'dgb-anat', 'ecg-heart');
  const row = h('div', { className: 'dgb-row' }, fig);
  const pic = h('div', { className: 'dgb-pic' }, row);

  // The book's heart picture, relaxed, without its wiring or its short labels.
  const hv = heartView(h('div'), {});
  const svg = hv.svg;
  svg.setAttribute('viewBox', ANAT_VB.join(' '));
  svg.setAttribute('class', 'ecg-svg dgb-svg');
  svg.setAttribute('aria-label', ANAT_LABEL);
  pic.appendChild(svg);
  hideParts(svg, ['hv-w', 'hv-node', 'hv-band', 'heart-label', 'hv-vlabel', 'hv-cusps']);

  // Wall thickness: a calliper across each ventricle's free wall, at the same
  // height, from the cavity to the outside (drawn in the heart's own frame).
  const loc = el('g', { transform: LOCAL, class: 'dgb-callipers' }, svg);
  const CAV_LV = G.sample(G.CAV.lv, 0.5);
  const CAV_RV = G.sample(G.CAV.rv, 0.5);
  const wallY = 70;
  const calliper = (xa, xb, tag) => {
    const g = el('g', { class: 'dgb-calliper', 'data-wall': tag, 'data-thickness': f1(Math.abs(xb - xa)) }, loc);
    el('path', { d: `M${f1(xa)},${wallY - 4}V${wallY + 4}M${f1(xa)},${wallY}H${f1(xb)}M${f1(xb)},${wallY - 4}V${wallY + 4}` }, g);
  };
  calliper(across(CAV_LV, wallY, 1), across(OUT_LOCAL, wallY, 1), 'lv');
  calliper(across(CAV_RV, wallY, -1), across(OUT_LOCAL, wallY, -1), 'rv');

  const cuspG = el('g', { class: 'dgb-cusps' }, svg); // the outlet valves, under the labels
  const g = el('g', { class: 'dgb-labels' }, svg);
  sides(g, ANAT_VB[0], ANAT_VB[0] + ANAT_VB[2]);

  // Chamber names, in their cavities.
  const chamber = (lines, lx, ly) => {
    const [x, y] = S(lx, ly);
    label(g, x, y - 2, lines, { size: 11.5, anchor: 'middle', cls: 'dgb-chamber' });
  };
  chamber(['right', 'atrium'], -62, -18);
  chamber(['left', 'atrium'], 54, -42);
  chamber(['right', 'ventricle'], -58, 90);
  chamber(['left', 'ventricle'], 44, 124);

  // Septum: named from inside the right ventricle, with a short leader to
  // the middle of the septum.
  {
    const y = 124;
    const sR = across(CAV_RV, y, 1);
    const sL = across(CAV_LV, y, -1);
    const to = S((sR + sL) / 2, y);
    const at = S(sR - 12, y + 12);
    label(g, at[0] - 2, at[1] + 4, 'septum', { size: 11.5, anchor: 'end', cls: 'dgb-word' });
    leader(g, [at[0] + 1, at[1]], to);
  }
  // Apex: the far end of the long axis.
  const tipL = OUT_LOCAL.reduce((a, b) => (b[1] > a[1] ? b : a));
  const tip = S(...tipL);
  label(g, tip[0] + 17, tip[1] + 4, 'apex', { size: 11.5, cls: 'dgb-word' });
  leader(g, [tip[0] + 15, tip[1]], [tip[0] + 1.5, tip[1] - 1]);
  // Base: the top, where the vessels attach; named on the roof of the left
  // atrium, between the left pulmonary artery and the upper pulmonary vein.
  {
    const to = G.OUTLINE_SCREEN.filter(([x]) => Math.abs(x - 209) < 1.5).reduce((a, b) => (b[1] < a[1] ? b : a));
    label(g, 250, to[1] - 4, 'base', { size: 11.5, cls: 'dgb-word' });
    leader(g, [248, to[1] - 7], to);
  }

  // Vessels (badges on the tubes) and valves.
  const V = G.VESSELS;
  const [sx, sy] = V.svc.root;
  badge(g, [sx, sy - 26], 1);
  badge(g, S(-63, 14), 4, { cls: 'valve' });
  badge(g, S(49, 14), 5, { cls: 'valve' });
  // The two veins without numbers, named small beside them.
  label(g, V.ivc.root[0] + V.ivc.w / 2 + 4, 318, 'inferior vena cava', { size: 10.5, cls: 'dgb-word' });
  label(g, 298, 121, ['pulmonary', 'veins'], { size: 10.5, cls: 'dgb-word', anchor: 'end' });
  // The outlet valves, drawn here more boldly than heart.js draws them (its
  // own small cusps are hidden): two cusps across each vessel, square to it,
  // at its root, the top of its ventricle's outflow tract. The vessels'
  // centre lines are read from the tubes heartView drew, so the cusps follow
  // them. Shut, as there, the cusps meet in the middle and sag toward the
  // ventricle. Each badge's stub ends on the middle of its outer cusp.
  const tubes = findAll(svg, (n) => n.tagName === 'path' && hasClass(n, 'hv-tube'));
  const tubeFrom = ([x, y]) =>
    pathPoints(tubes.map((n) => n.getAttribute('d')).find((d) => {
      const p = pathPoints(d, 1)[0];
      return Math.abs(p[0] - x) < 0.6 && Math.abs(p[1] - y) < 0.6;
    }));
  const outlet = (name, line, w, side, root) => {
    const hw = w / 2 - 1; // hinges on the inside of the vessel wall
    // At the point of the centre line nearest the root.
    const i = Math.min(line.length - 2, Math.max(1, line.reduce((b, p, k) => (dist(p, root) < dist(line[b], root) ? k : b), 1)));
    const [x, y] = line[i];
    const tx = line[i + 1][0] - line[i - 1][0];
    const ty = line[i + 1][1] - line[i - 1][1];
    const tl = Math.hypot(tx, ty);
    const n = [-ty / tl, tx / tl]; // across the vessel, to the viewer's right
    const dn = [tx / tl, ty / tl]; // up the vessel; the ventricle is the other way
    const P = (u, v) => [x + u * n[0] - v * dn[0], y + u * n[1] - v * dn[1]]; // v: toward the ventricle
    const vg = el('g', { class: 'dgb-valve', 'data-valve': name, 'data-cx': f1(x), 'data-cy': f1(y) }, cuspG);
    const rims = [-1, 1].map((sd) => {
      const a = P(sd * hw, 0); // hinge on the wall
      const k = P(sd * hw * 0.5, 9); // the pocket's belly, toward the ventricle
      const c = P(sd * 0.3, 0); // where the two cusps meet, in the middle
      el('path', { d: `M${f1(a[0])},${f1(a[1])} Q${f1(k[0])},${f1(k[1])} ${f1(c[0])},${f1(c[1])}Z`, class: 'dgb-cusp' }, vg);
      // Points along the pocket's curved edge.
      return Array.from({ length: 21 }, (_, m) => {
        const t = m / 20;
        return [0, 1].map((j) => (1 - t) ** 2 * a[j] + 2 * t * (1 - t) * k[j] + t * t * c[j]);
      });
    });
    const rim = rims[side > 0 ? 1 : 0];
    return { at: [x, y], belly: rim[10], rim };
  };
  const vA = outlet('aortic', tubeFrom(V.aorta.start), V.aorta.w, 1, V.aorta.root);
  const vP = outlet('pulmonary', tubeFrom(V.pulmonary.start), V.pulmonary.w, -1, V.pulmonary.root);
  // The pulmonary artery's badge, on its left branch, short of the aorta
  // that it crosses in front of.
  const b3 = pathPoints(V.lpa.d).reduce((b, p) => (Math.abs(p[0] - (V.desc - 25)) < Math.abs(b[0] - (V.desc - 25)) ? p : b));
  badge(g, b3, 3);
  // The aorta's badge on the arch: at its top, or a little back toward the
  // ascending aorta if that is too near the pulmonary artery's badge.
  const aLine = tubeFrom(V.aorta.start);
  let i2 = aLine.reduce((b, p, i) => (p[1] < aLine[b][1] ? i : b), 0);
  while (i2 > 0 && dist(aLine[i2], b3) < 2 * 7.6 + 8) i2--;
  badge(g, [aLine[i2][0], aLine[i2][1] + 1], 2);
  // Each valve's badge beside its outer cusp; the stub ends on the nearest
  // point of that cusp's curved edge.
  const onRim = (rim, p) => rim.slice(6, 15).reduce((b, q) => (dist(q, p) < dist(b, p) ? q : b));
  const b6 = [vP.belly[0] - 19, vP.belly[1] - 2]; // in the right atrium
  const b7 = [vA.belly[0] + 20, vA.belly[1] + 2]; // in the left atrium
  badge(g, b6, 6, { cls: 'valve', to: onRim(vP.rim, b6) });
  badge(g, b7, 7, { cls: 'valve', to: onRim(vA.rim, b7) });

  // The note about the walls, under the heart, in the callipers' colour.
  label(g, 150, ANAT_VB[3] - 7, 'The left ventricle has the thicker wall', { size: 11, anchor: 'middle', cls: 'dgb-wallnote' });

  const side = h('div', { className: 'dgb-side' }, row);
  h('p', { className: 'dgb-head', textContent: 'Vessels' }, side);
  itemList(side, ANAT_VESSELS);
  h('p', { className: 'dgb-head', textContent: 'Valves' }, side);
  itemList(side, ANAT_VALVES, 'valves');
  h('p', { className: 'dgb-head', textContent: 'Also named on the picture' }, side);
  itemList(side, ANAT_WORDS, 'words');

  caption(fig, "The heart seen from the front, cut open to show its four chambers. The patient's left is on your right.");
  return { figure: fig, svg };
}

// ---------------------------------------------------------------------------
// 2. One cell's voltage, lined up with the ECG
// ---------------------------------------------------------------------------
// The action potential of one ventricular muscle cell (mV) at time t (s) in
// the beat. Resting at -90; upstroke in the middle of the QRS; a brief notch,
// then a plateau that sinks slowly through the ST segment; repolarisation
// from the start of the T wave to its end. The times come from the engine's
// marks for the normal beat, so they follow any change to its timings.
export const AP = (() => {
  const m = NORMAL_BEAT.marks;
  const up0 = +(m.qOn + 0.3 * (m.qOff - m.qOn)).toFixed(4);
  return { up0, up1: up0 + 0.006, notch: up0 + 0.02, fall: m.tOn, end: m.tOff, rest: -90, peak: 20 };
})();
// The plateau sinks from +5 to -10 mV; the fall starts at the plateau's own
// slope (a cubic Hermite curve), so there is no corner where it begins.
const PLAT_DROP = 15;
export function apVoltage(t) {
  const { up0, up1, notch, fall, end, rest, peak } = AP;
  if (t < up0 || t >= end) return rest;
  if (t < up1) return rest + (peak - rest) * ((t - up0) / (up1 - up0));
  if (t < notch) {
    const u = (t - up1) / (notch - up1);
    return peak - 15 * (1 - (1 - u) ** 2); // +20 down to +5
  }
  if (t < fall) {
    const u = (t - notch) / (fall - notch);
    return 5 - PLAT_DROP * u * u; // +5 sinking slowly to -10
  }
  const u = (t - fall) / (end - fall);
  const drop = -10 - rest; // 80 mV
  const s0 = ((2 * PLAT_DROP) / (fall - notch)) * ((end - fall) / drop); // the plateau's slope at its end, in units of the fall
  const g = s0 * (u ** 3 - 2 * u ** 2 + u) + 3 * u ** 2 - 2 * u ** 3;
  return -10 - drop * g;
}
// The time at which the fall reaches v (mV).
const fallAt = (v) => {
  let t = AP.fall;
  while (t < AP.end && apVoltage(t) > v) t += 0.0005;
  return t;
};

const CV_T1 = 0.72; // the time shown (s): 18 small squares
const CV_SQ_MAX = 26.5; // px per small square, at most (the figure is then about 520 px wide)
const CV_MIN_W = 260;
const CV_MAX_W = 760;
const CV_V = { top: 30, bottom: -112 }; // mV shown in the cell's panel
const CV_E = { v0: -0.3, v1: 1.2 }; // mV shown on the ECG paper

const CV_LABEL =
  'Two panels on one time axis. Top: the voltage inside one ventricular muscle cell over one beat. It rests at about ' +
  'minus 90 mV, shoots up to about plus 20 mV (depolarisation), stays near 0 for about ' +
  `${Math.round((fallAt(-20) - AP.up1) * 20) * 50} ms (the plateau, when the ` +
  'cell stays depolarised and contracts), then falls back to minus 90 mV (repolarisation) and rests. Bottom: one beat ' +
  'of the ECG in lead II on ECG paper. Shaded bands link the two: the QRS complex lines up with the upstroke, the ST ' +
  'segment with the plateau, and the T wave with repolarisation.';

export function cellVoltageDiagram(root) {
  root.classList.add('ecg-island', 'dgb', 'dgb-cell');
  const host = h('div', { className: 'dgb-host' }, root);
  caption(root, 'The QRS complex is the ventricular cells depolarising, the ST segment is the plateau, and the T wave is repolarisation.');
  const s = sampleBeat(NORMAL_BEAT, 0.001);
  const ecg = { v: traceFor(s, leadDir('II')), dt: s.t[1] - s.t[0] };
  const m = NORMAL_BEAT.marks;
  const api = { svg: null, width: 0, info: null };
  api.render = (avail) => {
    const W = Math.round(Math.min(CV_MAX_W, Math.max(CV_MIN_W, avail || 700)));
    if (W === api.width) return api;
    const svg = el('svg', { class: 'ecg-svg dgb-svg dgb-cv', role: 'img', 'aria-label': CV_LABEL });
    const info = drawCell(svg, W, ecg, m);
    svg.setAttribute('viewBox', `0 0 ${W} ${Math.ceil(info.height)}`);
    host.replaceChildren(svg);
    Object.assign(api, { svg, width: W, info });
    return api;
  };
  api.render(host.clientWidth);
  if (typeof ResizeObserver === 'function') {
    let pending = false;
    new ResizeObserver(() => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        api.render(host.clientWidth);
      });
    }).observe(host);
  }
  return api;
}

// Geometry for placing labels: boxes { x0, y0, x1, y1 }.
function segHits(x1, y1, x2, y2, r) {
  // Does segment (x1,y1)-(x2,y2) touch rectangle r? (Liang-Barsky clipping.)
  let a = 0;
  let b = 1;
  const p = [x1 - x2, x2 - x1, y1 - y2, y2 - y1];
  const q = [x1 - r.x0, r.x1 - x1, y1 - r.y0, r.y1 - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const u = q[i] / p[i];
      if (p[i] < 0) {
        if (u > b) return false;
        if (u > a) a = u;
      } else {
        if (u < a) return false;
        if (u < b) b = u;
      }
    }
  }
  return true;
}
// Do segments a-b and c-d cross?
function segCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}
const polyHits = (pts, r) => pts.some((p, i) => i > 0 && segHits(pts[i - 1][0], pts[i - 1][1], p[0], p[1], r));
const grow = (b, d) => ({ x0: b.x0 - d, y0: b.y0 - d, x1: b.x1 + d, y1: b.y1 + d });
const meet = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
// The box of a text block: first baseline at y.
function tbox(x, y, lines, size, anchor) {
  const w = Math.max(...lines.map((l) => textW(l, size)));
  const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  return { x0, x1: x0 + w, y0: y - 0.8 * size, y1: y + (lines.length - 1) * size * LH + 0.25 * size };
}
// A text block whose box bottom is at y1.
const baseFor = (y1, n, size) => y1 - (n - 1) * size * LH - 0.25 * size;

function drawCell(svg, W, ecg, m) {
  const FS = 12;
  const ml = 40; // room for the mV labels
  const mr = 6;
  const q = Math.min(CV_SQ_MAX, (W - ml - mr) / (CV_T1 / 0.04)); // px per small square, both ways
  const pxs = q / 0.04;
  const pw = CV_T1 * pxs;
  const x0 = ml + Math.max(0, (W - ml - mr - pw) / 2);
  const x1 = x0 + pw;
  const X = (t) => x0 + t * pxs;
  const xL = x0 - ml + 2; // left edge of the drawing
  const ky = Math.min(1.6, Math.max(1, pw / 250)); // px per mV

  // --- Placing the cell's labels, in a frame where 26 mV is at y = 0 ------
  // Each phase label sits beside the part of the curve it names, or near it
  // with a short leader that ends on it. A few arrangements are tried in
  // turn, best first; the first in which every label finds a clear place wins.
  const Y0 = (v) => (26 - v) * ky;
  const apPts = [];
  for (let t = 0; t <= CV_T1 + 1e-9; t += 0.001) apPts.push([X(t), Y0(apVoltage(t))]);
  const spec = (x, y, lines, anchor, cls, extra = {}) => ({ x, y, lines, anchor, cls, box: tbox(x, y, lines, FS, anchor), ...extra });
  const axisX = x0 - 7;
  // Things every label keeps clear of: the axis, its labels, and "resting"
  // under the resting line, before and after.
  const rest = [
    spec(x0 + 3, Y0(-90) + 14, ['resting'], 'start', 'rest', { phase: 'rest' }),
    spec(x1 - 3, Y0(-90) + 14, ['resting'], 'end', 'rest', { phase: 'rest' }),
  ];
  const fixed = [
    { box: { x0: axisX - 1, x1: axisX + 1, y0: Y0(CV_V.top), y1: Y0(CV_V.bottom) } },
    { box: tbox(axisX - 6, Y0(CV_V.top) + 9, ['mV'], 11, 'end') },
    { box: tbox(axisX - 6, Y0(0) + 4, ['0'], 11, 'end') },
    { box: tbox(axisX - 6, Y0(-90) + 4, ['−90'], 11, 'end') },
    ...rest,
  ];
  // The parts of the curve the labels name. A label without a leader must be
  // nearer its own part than any other.
  const part = (t0, t1) => apPts.filter(([x]) => x >= X(t0) - 1e-6 && x <= X(t1) + 1e-6);
  const parts = { dep: part(AP.up0, AP.up1), plat: part(AP.notch, AP.fall), rep: part(fallAt(-20), AP.end) };
  const gap = (b, pts) => Math.min(...pts.map(([x, y]) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1))));
  const nearest = (c) => {
    const own = gap(c.box, parts[c.phase]);
    return own <= 10 && Object.keys(parts).every((k) => k === c.phase || gap(c.box, parts[k]) > own + 1);
  };
  const crossesCurve = (a, b) => apPts.some((p, i) => i > 0 && segCross(a, b, apPts[i - 1], p));
  const fits = (c, placed) => {
    const b = c.box;
    if (b.x0 < xL || b.x1 > W - 2 || polyHits(apPts, grow(b, 2)) || placed.some((o) => meet(grow(b, 3), o.box))) return false;
    if (!c.leader) return nearest(c);
    // A leader touches the curve only at its own end, and crosses no label.
    const [a, z] = c.leader;
    const L = dist(a, z);
    const e = [a[0] + ((z[0] - a[0]) * (L - 4)) / L, a[1] + ((z[1] - a[1]) * (L - 4)) / L];
    return L > 4 && !crossesCurve(a, e) && !polyHits([a, e], grow(b, -1.5)) && !placed.some((o) => segHits(a[0], a[1], e[0], e[1], grow(o.box, 1)));
  };
  const W_DEP = textW('depolarisation', FS);
  const W_REP = textW('repolarisation', FS);

  // Depolarisation: left of the upstroke; else right of it; else over its peak.
  const depLeft = [-40, -55, -25, -70].map((v) => spec(X(AP.up0) - 5, Y0(v) + 4, ['depolarisation'], 'end', 'qrs'));
  const depRight = [-35, -55, -75].map((v) => spec(X(AP.up1) + 6, Y0(v) + 4, ['depolarisation'], 'start', 'qrs'));
  const depTop = [spec(Math.max(X(AP.up1) + 3, x0 + 2 + W_DEP), baseFor(Y0(23), 1, FS), ['depolarisation'], 'end', 'qrs')];
  // Repolarisation: right of the falling limb (in the T band or just past
  // it); else above it, with a leader down onto the limb from the right side,
  // where the curve has already passed.
  const repRight = [-45, -55, -35, -65, -25, -75].map((v) => spec(X(fallAt(v)) + 6, Y0(v) + 4, ['repolarisation'], 'start', 't'));
  const repAbove = [];
  for (let k = 0; k < 6; k++) {
    for (const vt of [-28, -40, -55, -70]) {
      const lx = X(fallAt(vt));
      for (const s of [lx - 12, lx - W_REP / 2, lx - W_REP + 12]) {
        const xs = Math.min(W - 2 - W_REP, Math.max(xL, s));
        const c = spec(xs, baseFor(Y0(9) - k * 15, 1, FS), ['repolarisation'], 'start', 't');
        c.leader = [[Math.min(c.box.x1 - 4, Math.max(c.box.x0 + 4, lx)), c.box.y1 + 1.5], [lx, Y0(vt)]];
        repAbove.push(c);
      }
    }
  }
  // The plateau: directly above it, on one line if that is not much wider
  // than the plateau, else on two; just clear of the curve if it can start
  // right of the upstroke's peak, else higher, with a leader down onto it.
  const platText = 'plateau: the cell stays depolarised and contracts';
  const platPx = X(AP.fall) - X(AP.notch);
  const platLines = textW(platText, FS) <= 1.6 * platPx ? [platText] : wrapEven(platText, textW(platText, FS) / 2 + 30, FS);
  const platW = Math.max(...platLines.map((l) => textW(l, FS)));
  const platMid = (AP.notch + AP.fall) / 2;
  const platOn = [0, 1, 2].map((i) => {
    const xc = Math.max(X(platMid) + i * 12, X(AP.up1) + 6 + platW / 2);
    return spec(xc, baseFor(Y0(9), platLines.length, FS), platLines, 'middle', 'st');
  });
  const platAbove = [];
  for (let k = 0; k < 8; k++) {
    for (const dx of [0, -20, 20, -40, 40]) {
      const xc = Math.min(W - 2 - platW / 2, Math.max(xL + platW / 2, X(platMid) + dx));
      const c = spec(xc, baseFor(Y0(24) - k * 15, platLines.length, FS), platLines, 'middle', 'st');
      for (let j = 0; j <= 12; j++) {
        // Leader x: from the middle of the plateau outward, inside the label.
        const lx = X(platMid) + (j % 2 ? 1 : -1) * Math.ceil(j / 2) * 5;
        if (lx < X(AP.notch) + 3 || lx > X(AP.fall) - 3 || lx < c.box.x0 + 4 || lx > c.box.x1 - 4) continue;
        platAbove.push({ ...c, leader: [[lx, c.box.y1 + 1.5], [lx, Y0(apVoltage((lx - x0) / pxs)) - 2.5]] });
      }
    }
  }

  const tag = (list, phase) => list.map((c) => ({ ...c, phase }));
  const dep = { left: tag(depLeft, 'dep'), right: tag(depRight, 'dep'), top: tag(depTop, 'dep') };
  const rep = { right: tag(repRight, 'rep'), above: tag(repAbove, 'rep') };
  const plat = { on: tag(platOn, 'plat'), above: tag(platAbove, 'plat') };
  const plans = [
    [[...dep.left, ...dep.right], plat.on, rep.right],
    [[...dep.left, ...dep.right], plat.on, rep.above],
    [[...dep.left, ...dep.right, ...dep.top], rep.right, [...plat.on, ...plat.above]],
    [[...dep.left, ...dep.right, ...dep.top], [...rep.right, ...rep.above], [...plat.on, ...plat.above]],
  ];
  let placed = null;
  let plan = -1;
  for (let i = 0; i < plans.length && !placed; i++) {
    const got = [...fixed];
    for (const cands of plans[i]) {
      const c = cands.find((cc) => fits(cc, got));
      if (!c) break;
      got.push(c);
    }
    if (got.length === fixed.length + 3) {
      placed = [...rest, ...got.slice(fixed.length)];
      plan = i;
    }
  }
  if (!placed) placed = [...rest, dep.top[0], rep.above[0], plat.above[0]]; // never reached at 260 to 760 px

  // --- Vertical layout -------------------------------------------------------
  const FH = 12.5;
  const head = wrapEven('Voltage inside one ventricular muscle cell', W - xL - 4, FH);
  const headH = head.length * FH * LH;
  const top = Math.min(...placed.map((o) => o.box.y0), Y0(CV_V.top));
  const off = 2 + headH + 6 - top; // frame y -> svg y
  const Y = (v) => Y0(v) + off;

  const bandG = el('g', { class: 'dgb-bands' }, svg); // drawn first, under everything
  const layer = el('g', {}, svg);
  label(layer, xL, 2 + FH * 0.93, head, { size: FH, cls: 'dgb-head-t' });

  // The axis: -90 and 0 mV, with a faint line at 0.
  const ax = x0 - 7;
  el('line', { x1: ax, x2: ax, y1: f1(Y(CV_V.top)), y2: f1(Y(CV_V.bottom)), class: 'dgb-axis' }, layer);
  for (const v of [0, -90]) {
    el('line', { x1: ax - 4, x2: ax, y1: f1(Y(v)), y2: f1(Y(v)), class: 'dgb-axis' }, layer);
    label(layer, ax - 6, Y(v) + 4, v === 0 ? '0' : '−90', { size: 11, anchor: 'end', cls: 'dgb-tick' });
  }
  label(layer, ax - 6, Y(CV_V.top) + 9, 'mV', { size: 11, anchor: 'end', cls: 'dgb-tick' });
  el('line', { x1: f1(x0), x2: f1(x1), y1: f1(Y(0)), y2: f1(Y(0)), class: 'dgb-zero' }, layer);
  el('path', { d: pathD(apPts.map(([x, y]) => [x, y + off])), class: 'dgb-ap' }, layer);
  for (const o of placed) {
    const pg = el('g', { class: 'dgb-phase', 'data-phase': o.phase }, layer);
    if (o.leader) {
      const [a, b] = o.leader;
      const g = el('g', { class: 'dgb-leader' }, pg);
      el('line', { x1: f1(a[0]), y1: f1(a[1] + off), x2: f1(b[0]), y2: f1(b[1] + off) }, g);
      el('circle', { cx: f1(b[0]), cy: f1(b[1] + off), r: 1.9, class: 'dgb-tip' }, g);
    }
    label(pg, o.x, o.y + off, o.lines, { size: FS, anchor: o.anchor, cls: `dgb-ph ${o.cls}` });
  }
  const apBottom = Y(CV_V.bottom);

  // Phases of the ECG, by its marks. Their names sit between the two panels,
  // in two rows so that neighbours never meet.
  const bands = [
    { key: 'qrs', a: m.qOn, b: m.qOff, name: 'QRS complex', row: 0 },
    { key: 'st', a: m.qOff, b: m.tOn, name: 'ST segment', row: 1 },
    { key: 't', a: m.tOn, b: m.tOff, name: 'T wave', row: 0 },
  ];
  const rowY = [apBottom + 4 + FS * 0.93, apBottom + 4 + FS * (0.93 + LH)];
  for (const b of bands) label(layer, X((b.a + b.b) / 2), rowY[b.row], b.name, { size: FS, anchor: 'middle', cls: `dgb-band-name ${b.key}` });
  const paperTop = apBottom + 4 + 2 * FS * LH + 4;

  // ECG paper: small squares 40 ms by 0.1 mV, as everywhere in the book.
  const pxmv = q / 0.1;
  const ph = (CV_E.v1 - CV_E.v0) * pxmv;
  const EY = (v) => paperTop + (CV_E.v1 - v) * pxmv;
  const paper = el('g', { class: 'dgb-paper' }, layer);
  el('rect', { x: f1(x0), y: f1(paperTop), width: f1(pw), height: f1(ph), class: 'dgb-sheet' }, paper);
  const lines = [];
  for (let k = 0; k * 0.04 <= CV_T1 + 1e-6; k++) lines.push([k % 5 ? 'minor' : 'major', X(k * 0.04), paperTop, X(k * 0.04), paperTop + ph]);
  for (let k = Math.ceil(CV_E.v0 / 0.1 - 1e-6); k * 0.1 <= CV_E.v1 + 1e-6; k++) {
    lines.push([k === 0 ? 'base' : k % 5 ? 'minor' : 'major', x0, EY(k * 0.1), x1, EY(k * 0.1)]);
  }
  const order = { minor: 0, major: 1, base: 2 };
  lines.sort((a, b) => order[a[0]] - order[b[0]]);
  for (const [cls, ax1, ay1, ax2, ay2] of lines) el('line', { x1: f1(ax1), y1: f1(ay1), x2: f1(ax2), y2: f1(ay2), class: cls }, paper);
  const tr = [];
  for (let i = 0; i * ecg.dt <= CV_T1 + 1e-9 && i < ecg.v.length; i++) tr.push([X(i * ecg.dt), EY(ecg.v[i])]);
  el('path', { d: pathD(tr), class: 'dgb-ecg' }, layer);
  // The lead's name, top right of the paper, where the trace is low.
  label(layer, x1 - 5, paperTop + 4 + FS * 0.93, 'ECG, lead II', { size: FS, anchor: 'end', cls: 'dgb-lead' });

  // Time, under the paper: 0 to 600 ms on the heavy lines.
  const tickY = paperTop + ph;
  for (let k = 0; k * 0.2 <= CV_T1 + 1e-9; k++) {
    const x = X(k * 0.2);
    el('line', { x1: f1(x), x2: f1(x), y1: f1(tickY), y2: f1(tickY + 4), class: 'dgb-axis' }, layer);
    const last = (k + 1) * 0.2 > CV_T1 + 1e-9;
    label(layer, x, tickY + 4 + 11, last ? `${k * 200} ms` : String(k * 200), { size: 11, anchor: last ? 'start' : 'middle', cls: 'dgb-tick' });
  }
  const bottom = tickY + 4 + 11 * LH + 2;

  // The bands, from the top of the cell's panel to the foot of the paper.
  const bandTop = Y(CV_V.top);
  for (const b of bands) {
    el('rect', { x: f1(X(b.a)), y: f1(bandTop), width: f1(X(b.b) - X(b.a)), height: f1(tickY - bandTop), class: `dgb-band ${b.key}`, 'data-t0': b.a, 'data-t1': b.b }, bandG);
  }

  return { height: bottom, X, Y, EY, q, pw, x0, bands, ap: { ...AP }, plan };
}

// ---------------------------------------------------------------------------
// 3. Where the ten electrodes go
// ---------------------------------------------------------------------------
const EP_VB = [0, 0, 300, 352];
const MX = (x) => 300 - x; // mirror across the midline (x = 150)

// The patient's right half of the outline (screen left), from the neck down;
// the other half is its mirror image.
const BODY_HALF = [
  ['M', 134, 0],
  ['L', 134, 30],
  ['C', 118, 40, 80, 42, 58, 48], // neck to shoulder
  ['C', 34, 54, 18, 70, 16, 94], // round the shoulder
  ['C', 13, 140, 11, 200, 13, 244], // outside of the upper arm
  ['C', 14, 262, 42, 264, 44, 246], // the arm stops above the elbow
  ['C', 45, 200, 46, 150, 48, 122], // inside of the arm
  ['C', 49, 114, 54, 112, 56, 120], // armpit
  ['C', 56, 170, 62, 230, 66, 262], // side of the chest to the waist
  ['C', 68, 284, 66, 300, 70, 318], // hip
  ['L', 72, 352],
];
const halfD = (mirror) =>
  BODY_HALF.map(([c, ...v]) => c + v.map((n, i) => (i % 2 === 0 && mirror ? MX(n) : n)).join(',')).join(' ');
// One closed shape for the fill (mirror half reversed).
function bodyFill() {
  const pts = BODY_HALF;
  let d = halfD(false);
  d += ` L${MX(72)},352`;
  for (let i = pts.length - 1; i > 0; i--) {
    const cur = pts[i];
    const prev = pts[i - 1];
    const end = prev.slice(-2);
    if (cur[0] === 'C') d += ` C${MX(cur[3])},${cur[4]} ${MX(cur[1])},${cur[2]} ${MX(end[0])},${end[1]}`;
    else d += ` L${MX(end[0])},${end[1]}`;
  }
  return `${d} Z`;
}

// Ribs at the sternum (levels of ribs 1 to 7) and the spaces between them.
const RIB_Y = [70, 89, 108, 127, 146, 165, 183];
const SPACE_Y = (n) => (RIB_Y[n - 1] + RIB_Y[n]) / 2; // the nth intercostal space, at the sternum
const STERNUM = { x0: 143, x1: 157 };
// A rib on the patient's left, from the sternum outward and down.
const ribD = (y, mirror) => {
  const p = [
    [STERNUM.x1 + 1, y],
    [185, y - 1],
    [215, y + 6],
    [236, y + 20],
  ].map(([x, yy]) => [mirror ? MX(x) : x, yy]);
  return `M${p[0]} C${p[1]} ${p[2]} ${p[3]}`;
};
const ribAt = (y, x) => {
  // The rib's height at screen x (patient's left), by sampling the curve.
  const P = [
    [STERNUM.x1 + 1, y],
    [185, y - 1],
    [215, y + 6],
    [236, y + 20],
  ];
  let best = P[0];
  for (let i = 0; i <= 200; i++) {
    const t = i / 200;
    const a = (1 - t) ** 3;
    const b = 3 * (1 - t) ** 2 * t;
    const c = 3 * (1 - t) * t * t;
    const d = t ** 3;
    const q = [a * P[0][0] + b * P[1][0] + c * P[2][0] + d * P[3][0], a * P[0][1] + b * P[1][1] + c * P[2][1] + d * P[3][1]];
    if (Math.abs(q[0] - x) < Math.abs(best[0] - x)) best = q;
  }
  return best[1];
};

const MCL_X = 196; // middle of the left clavicle
const AAL_X = 220; // front fold of the armpit
const MAL_X = 240; // mid-axillary line, at the side of the chest

export function chestElectrodes() {
  const v4y = (ribAt(RIB_Y[4], MCL_X) + ribAt(RIB_Y[5], MCL_X)) / 2; // fifth space, mid-clavicular line
  const V = {
    V1: [STERNUM.x0 - 8, SPACE_Y(4)],
    V2: [STERNUM.x1 + 8, SPACE_Y(4)],
    V4: [MCL_X, v4y],
    V5: [AAL_X, v4y],
    V6: [MAL_X, v4y],
  };
  V.V3 = [(V.V2[0] + V.V4[0]) / 2, (V.V2[1] + V.V4[1]) / 2];
  return V;
}

export const CHEST_PLACES = [
  ['V1', 'fourth space between the ribs, just right of the sternum'],
  ['V2', 'fourth space, just left of the sternum'],
  ['V3', 'midway between V2 and V4'],
  ['V4', 'fifth space, in the mid-clavicular line'],
  ['V5', 'level with V4, at the front fold of the armpit (anterior axillary line)'],
  ['V6', 'level with V4, in the mid-axillary line, at the side of the chest'],
];

const EP_LABEL =
  "The front of the upper body, with the patient's right on the viewer's left. Limb electrodes on the right arm, the left arm, " +
  'the left leg and the right leg (the earth). Chest electrodes: V1 in the fourth space between the ribs just right of the ' +
  'sternum, V2 in the fourth space just left of it, V4 in the fifth space in the mid-clavicular line, V3 midway between V2 ' +
  'and V4, V5 level with V4 at the front fold of the armpit, and V6 level with V4 in the mid-axillary line.';

export function electrodePlacementDiagram(root) {
  const fig = shell(root, 'dgb-elec');
  const pic = h('div', { className: 'dgb-pic' }, fig);
  const svg = el('svg', { viewBox: EP_VB.join(' '), class: 'ecg-svg dgb-svg', role: 'img', 'aria-label': EP_LABEL }, pic);

  // Body, then the bones as light lines.
  el('path', { d: bodyFill(), class: 'dgb-body' }, svg);
  el('path', { d: `${halfD(false)} ${halfD(true)} M146,352 C147,340 149,330 150,326 C151,330 153,340 154,352`, class: 'dgb-body-edge' }, svg);
  const bones = el('g', { class: 'dgb-bones' }, svg);
  for (const mirror of [false, true]) {
    RIB_Y.forEach((y) => el('path', { d: ribD(y, mirror), class: 'dgb-rib' }, bones));
  }
  el('path', { d: `M${STERNUM.x0},62 L${STERNUM.x1},62 L${STERNUM.x1 - 1},186 L150,198 L${STERNUM.x0 + 1},186 Z`, class: 'dgb-sternum' }, bones);
  for (const mirror of [false, true]) {
    const p = [[146, 60], [128, 66], [98, 50], [64, 55]].map(([x, y]) => [mirror ? MX(x) : x, y]);
    el('path', { d: `M${p[0]} C${p[1]} ${p[2]} ${p[3]}`, class: 'dgb-clavicle' }, bones);
  }

  // The mid-clavicular line on the patient's left, where V4 goes.
  el('line', { x1: MCL_X, x2: MCL_X, y1: 52, y2: 194, class: 'dgb-guide' }, svg);
  const g = el('g', { class: 'dgb-labels' }, svg);
  label(g, MCL_X, 207, ['mid-clavicular', 'line'], { size: 10.5, anchor: 'middle', cls: 'dgb-small' });
  label(g, 104, 50, 'clavicle', { size: 10.5, anchor: 'middle', cls: 'dgb-small' });
  label(g, STERNUM.x0 - 4, 182, 'sternum', { size: 10.5, anchor: 'end', cls: 'dgb-small' });
  label(g, STERNUM.x0 - 18, SPACE_Y(4) + 4, '4th space', { size: 10.5, anchor: 'end', cls: 'dgb-small' });
  label(g, STERNUM.x0 - 4, SPACE_Y(5) + 4 + 6, '5th space', { size: 10.5, anchor: 'end', cls: 'dgb-small' });
  sides(g, EP_VB[0], EP_VB[2]);

  // Limb electrodes.
  const limb = (p, text, at, anchor, lead) => {
    const e = el('g', { class: 'dgb-electrode limb', 'data-electrode': text }, svg);
    el('circle', { cx: p[0], cy: p[1], r: 7 }, e);
    if (lead) leader(g, lead, [p[0] + (lead[0] < p[0] ? -7 : 7), p[1]]);
    label(g, at[0], at[1], text.split('|'), { size: 11.5, anchor, cls: 'dgb-limb' });
  };
  limb([28, 232], 'right arm', [28, 280], 'middle');
  limb([MX(28), 232], 'left arm', [MX(28), 280], 'middle');
  limb([108, 334], 'right leg|(earth)', [64, 331], 'end', [66, 334]);
  limb([MX(108), 334], 'left leg', [MX(64), 338], 'start', [MX(66), 334]);

  // Chest electrodes, numbered.
  const V = chestElectrodes();
  for (const [name, [x, y]] of Object.entries(V)) {
    const e = el('g', { class: 'dgb-electrode chest', 'data-electrode': name, 'data-x': f1(x), 'data-y': f1(y) }, svg);
    el('circle', { cx: f1(x), cy: f1(y), r: 7.5 }, e);
    label(e, x, y + 3.8, name.slice(1), { size: 10.5, anchor: 'middle', cls: 'dgb-badge-num' });
  }

  // The legend, under the picture.
  const legend = h('div', { className: 'dgb-elec-legend' }, fig);
  itemList(
    legend,
    CHEST_PLACES.map(([n, text]) => ({ n: n.slice(1), title: n, text, cls: 'chest' })),
    'chest',
  );
  itemList(legend, [{ n: '', title: 'Limb electrodes', text: 'right arm, left arm and left leg; the right leg electrode is the earth', cls: 'limb' }], 'limbs');
  caption(fig, 'Ten electrodes give twelve leads.');
  return { figure: fig, svg, electrodes: V };
}

// ---------------------------------------------------------------------------
// 4. The coronary arteries
// ---------------------------------------------------------------------------
const CA_VB = [0, 0, 330, 286];
const CA = { cx: 150, cy: 132, k: 1.2 };
const CX_ = (x) => CA.cx + CA.k * x;
const CY_ = (y) => CA.cy + CA.k * y;
const T = (x, y) => `${f1(CX_(x))},${f1(CY_(y))}`;
const P = (x, y) => [CX_(x), CY_(y)];

// The heart from the front, not cut open: right atrium on the patient's right,
// the right ventricle filling most of the front, the left ventricle forming
// the left border and the apex, the left atrial appendage above it.
const CA_OUTLINE =
  `M${T(-36, -58)} C${T(-58, -58)} ${T(-72, -34)} ${T(-71, -6)} C${T(-70, 20)} ${T(-60, 40)} ${T(-42, 48)} ` +
  `C${T(-10, 58)} ${T(34, 66)} ${T(70, 72)} ` +
  `C${T(84, 75)} ${T(96, 68)} ${T(93, 54)} ` +
  `C${T(89, 28)} ${T(78, 4)} ${T(64, -14)} ` +
  `C${T(72, -22)} ${T(68, -40)} ${T(54, -41)} ` +
  `C${T(46, -41)} ${T(40, -49)} ${T(32, -55)} C${T(16, -63)} ${T(-14, -63)} ${T(-36, -58)} Z`;

// The arteries, in local units. Solid on the front; dashed where they run
// behind the heart or on its under-surface.
const ARTERIES = {
  rca: {
    front: `M${T(-11, -60)} C${T(-20, -60)} ${T(-29, -57)} ${T(-34, -50)} C${T(-47, -28)} ${T(-50, 14)} ${T(-42, 46)} C${T(-36, 52)} ${T(-26, 55)} ${T(-16, 57)}`,
    behind: `M${T(-16, 57)} C${T(-4, 59)} ${T(8, 61)} ${T(22, 62)}`,
  },
  lm: { front: `M${T(4, -56)} C${T(14, -56)} ${T(26, -53)} ${T(34, -46)}` },
  lad: { front: `M${T(34, -46)} C${T(37, -14)} ${T(48, 32)} ${T(64, 66)} C${T(68, 72)} ${T(74, 74)} ${T(80, 72)}` },
  cx: {
    front: `M${T(34, -46)} C${T(44, -40)} ${T(56, -28)} ${T(64, -15)}`,
    // Round the left border in the groove between atrium and ventricle, then
    // down the back toward the under-surface.
    behind: `M${T(64, -15)} C${T(68, 0)} ${T(66, 16)} ${T(58, 30)}`,
  },
};

export const SUPPLY = [
  { key: 'lad', wall: 'anterior', name: 'Left anterior descending', text: 'front wall and most of the septum' },
  { key: 'cx', wall: 'lateral', name: 'Circumflex', text: 'left side and back wall' },
  { key: 'rca', wall: 'inferior', name: 'Right coronary', text: 'under-surface, often the back wall, and the right ventricle' },
];

const CA_LABEL =
  "The heart from the front, with the patient's left on the viewer's right, and the three main coronary arteries on its " +
  "surface. The right coronary artery leaves the aorta, runs down the groove on the patient's right and round onto the " +
  'under-surface. The left main artery divides into the left anterior descending artery, which runs down the front between ' +
  'the ventricles to the apex, and the circumflex artery, which runs round the left side to the back. The walls are tinted ' +
  'by their usual supply: the front wall and most of the septum by the left anterior descending, the left side and back ' +
  'wall by the circumflex, the under-surface and the right ventricle by the right coronary.';

let caUid = 0;
export function coronaryArteriesDiagram(root) {
  const fig = shell(root, 'dgb-cor');
  const row = h('div', { className: 'dgb-row' }, fig);
  const pic = h('div', { className: 'dgb-pic' }, row);
  const svg = el('svg', { viewBox: CA_VB.join(' '), class: 'ecg-svg dgb-svg', role: 'img', 'aria-label': CA_LABEL }, pic);
  const id = `dgb-cor-${++caUid}`;

  // Great vessels first, so the heart covers their roots: open tubes.
  const tube = (d, kind, w) => {
    el('path', { d, class: `dgb-tube-edge ${kind}`, 'stroke-width': f1(CA.k * w + 2.5) }, svg);
    el('path', { d, class: `dgb-tube ${kind}`, 'stroke-width': f1(CA.k * w) }, svg);
  };
  tube(`M${T(-56, -94)} L${T(-56, -50)}`, 'ven', 15); // superior vena cava
  tube(`M${T(-6, -50)} C${T(-10, -80)} ${T(0, -96)} ${T(20, -96)} C${T(38, -96)} ${T(48, -84)} ${T(48, -68)} L${T(48, -52)}`, 'art', 17); // aorta

  const defs = el('defs', {}, svg);
  el('path', { d: CA_OUTLINE }, el('clipPath', { id }, defs));
  el('path', { d: CA_OUTLINE, class: 'dgb-muscle' }, svg);
  const clip = el('g', { 'clip-path': `url(#${id})` }, svg);
  // Wall tints, by usual supply. The right ventricle, which fills most of the
  // front, is tinted lightly with the right coronary's colour.
  el('path', { d: `M${T(-34, -58)} C${T(-47, -28)} ${T(-50, 14)} ${T(-42, 47)} L${T(64, 70)} C${T(48, 34)} ${T(37, -14)} ${T(34, -48)} L${T(34, -72)} L${T(-34, -72)} Z`, class: 'dgb-wall rv', 'data-wall': 'rv' }, clip);
  el('path', { d: `M${T(-44, 50)} C${T(-10, 58)} ${T(34, 66)} ${T(70, 72)}`, class: 'dgb-band inferior', 'data-wall': 'inferior' }, clip);
  el('path', { d: `M${T(37, -40)} C${T(41, -10)} ${T(52, 32)} ${T(72, 64)}`, class: 'dgb-band anterior', 'data-wall': 'anterior' }, clip);
  el('path', { d: `M${T(93, 50)} C${T(89, 28)} ${T(78, 4)} ${T(62, -16)}`, class: 'dgb-band lateral', 'data-wall': 'lateral' }, clip);
  // The groove between the right atrium and the right ventricle, and the
  // atrial border, as faint lines.
  el('path', { d: `M${T(-34, -58)} C${T(-47, -28)} ${T(-50, 14)} ${T(-42, 47)}`, class: 'dgb-groove' }, clip);
  el('path', { d: CA_OUTLINE, class: 'dgb-edge' }, svg);
  // The pulmonary trunk, in front of the aortic root (the left main runs behind it).
  const art = el('g', { class: 'dgb-arteries' }, svg);
  const vessel = (key, part, d) => {
    el('path', { d, class: `dgb-artery-case ${part}` }, art);
    el('path', { d, class: `dgb-artery ${key} ${part}`, 'data-artery': key, 'data-part': part }, art);
  };
  for (const [key, a] of Object.entries(ARTERIES)) if (a.behind) vessel(key, 'behind', a.behind);
  vessel('lm', 'front', ARTERIES.lm.front);
  // The pulmonary trunk rises under the arch and divides; its left branch
  // passes in front of the descending aorta.
  tube(`M${T(16, -54)} C${T(17, -66)} ${T(24, -74)} ${T(36, -76)} C${T(50, -78)} ${T(62, -78)} ${T(74, -77)}`, 'ven', 15);
  for (const key of ['rca', 'lad', 'cx']) vessel(key, 'front', ARTERIES[key].front);

  const g = el('g', { class: 'dgb-labels' }, svg);
  sides(g, CA_VB[0], CA_VB[2], 14, 11.5);
  // Orientation: the aorta (on its arch), the pulmonary artery (beside the
  // end of its left branch), and the two ventricles.
  label(g, CX_(20), CY_(-96) + 4, 'aorta', { size: 11.5, anchor: 'middle', cls: 'dgb-small' });
  label(g, CX_(74) + 4, 34, ['pulmonary', 'artery'], { size: 11.5, cls: 'dgb-small' });
  label(g, CX_(-8), CY_(4), ['right', 'ventricle'], { size: 11.5, anchor: 'middle', cls: 'dgb-chamber faint' });
  // The left ventricle shows only as a strip along the left border: named outside.
  label(g, CX_(99), CY_(34), ['left', 'ventricle'], { size: 11.5, cls: 'dgb-chamber faint' });
  leader(g, [CX_(98), CY_(31)], P(82, 26), 'faint');
  // Artery names, each with a short leader.
  const name = (key, lines, at, anchor, from, to) => {
    const gg = el('g', { class: `dgb-artery-label ${key}` }, g);
    label(gg, at[0], at[1], lines, { size: 12, anchor, cls: 'dgb-artery-name' });
    leader(gg, from, to);
  };
  name('rca', ['right coronary', 'artery'], [64, 236], 'middle', [74, 224], P(-44, 43));
  name('lm', ['left main'], [CX_(60), CY_(-58)], 'start', [CX_(59), CY_(-61)], P(28, -51.5));
  name('cx', ['circumflex'], [CX_(80), CY_(-21)], 'start', [CX_(79), CY_(-24)], P(60, -21));
  name('lad', ['left anterior', 'descending'], [CX_(76), CY_(98)], 'middle', [CX_(70), CY_(87)], P(66, 68));

  // The legend: artery colour, wall tint, what it supplies.
  const side = h('div', { className: 'dgb-side' }, row);
  const key = h('ul', { className: 'dgb-supply' }, side);
  for (const s of SUPPLY) {
    const li = h('li', { className: s.key }, key);
    h('i', { className: `dgb-sw-art ${s.key}` }, li);
    h('i', { className: `dgb-sw-wall ${s.wall}` }, li);
    const t = h('span', {}, li);
    h('strong', { textContent: s.name }, t);
    h('span', { textContent: `: ${s.text}` }, t);
  }
  const more = h('ul', { className: 'dgb-supply minor' }, side);
  const extra = [
    ['lm', 'Left main', 'a short trunk that divides into the left anterior descending and the circumflex'],
    ['behind', 'Dashed', 'running behind the heart or on its under-surface'],
  ];
  for (const [k, title, text] of extra) {
    const li = h('li', { className: k }, more);
    h('i', { className: `dgb-sw-art ${k}` }, li);
    const t = h('span', {}, li);
    h('strong', { textContent: title }, t);
    h('span', { textContent: `: ${text}` }, t);
  }
  caption(fig, 'The supply varies between people.');
  return { figure: fig, svg };
}
