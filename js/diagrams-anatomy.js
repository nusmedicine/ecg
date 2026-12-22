// Static teaching diagrams for chapters 3 and 6: the axis zones, why leads
// I, aVF and II sort the axis, the territories of the left ventricle, injury
// limited to the inner layer, and why dead muscle makes a Q wave.
//
// Every figure is a fixed picture with no controls. Lead positions come from
// the engine (FRONTAL_LEADS, CHEST_LEADS) and are never retyped here. Screen
// conventions are the book's: in the frontal plane the patient's left is on
// the right of the screen and +90° (the feet) is down; the horizontal slice
// is seen from above, with the back at the top and the front at the bottom.
// Both map an angle a to the screen direction (cos a, sin a).

import { FRONTAL_LEADS, CHEST_LEADS, NORMAL_BEAT, leadDir, sampleBeat, traceFor } from './engine.js';
import { el, h, rad } from './widgets.js';
import { INJURY_PRESETS, injuryVector, injuryFindings } from './ch6.js';

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const f1 = (x) => Math.round(x * 10) / 10;
const pol = (cx, cy, r, a) => [cx + r * Math.cos(rad(a)), cy + r * Math.sin(rad(a))];
export const fmtDeg = (d) => (Math.abs(d) === 180 ? '±180°' : `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)}°`);

// Text, one line or several (an array). y is the baseline of the first line
// unless `mid` is set, in which case the block is centred on y.
function text(parent, x, y, s, cls = '', anchor = 'middle', mid = false) {
  const lines = Array.isArray(s) ? s : [s];
  const lh = 1.18;
  const t = el('text', { x: f1(x), y: f1(y), 'text-anchor': anchor, class: cls }, parent);
  if (mid) {
    t.setAttribute('dominant-baseline', 'central');
    if (lines.length > 1) t.setAttribute('dy', `${f1((-(lines.length - 1) * lh) / 2)}em`);
  }
  if (lines.length === 1) {
    t.textContent = lines[0];
    return t;
  }
  lines.forEach((line, i) => {
    const sp = el('tspan', { x: f1(x), dy: i ? `${lh}em` : 0 }, t);
    sp.textContent = line;
  });
  return t;
}

// Wedge from the centre, clockwise on screen from angle a0 to a1 (a1 > a0).
function sector(cx, cy, r, a0, a1) {
  const [x0, y0] = pol(cx, cy, r, a0);
  const [x1, y1] = pol(cx, cy, r, a1);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${f1(cx)},${f1(cy)} L${f1(x0)},${f1(y0)} A${r},${r} 0 ${large} 1 ${f1(x1)},${f1(y1)} Z`;
}

// Ring segment between radii r0 < r1, clockwise from a0 to a1.
function ringSegment(cx, cy, r0, r1, a0, a1) {
  const large = a1 - a0 > 180 ? 1 : 0;
  const [ax, ay] = pol(cx, cy, r1, a0);
  const [bx, by] = pol(cx, cy, r1, a1);
  const [px, py] = pol(cx, cy, r0, a1);
  const [qx, qy] = pol(cx, cy, r0, a0);
  return (
    `M${f1(ax)},${f1(ay)} A${r1},${r1} 0 ${large} 1 ${f1(bx)},${f1(by)} ` +
    `L${f1(px)},${f1(py)} A${r0},${r0} 0 ${large} 0 ${f1(qx)},${f1(qy)} Z`
  );
}

const line = (parent, [x1, y1], [x2, y2], cls) =>
  el('line', { x1: f1(x1), y1: f1(y1), x2: f1(x2), y2: f1(y2), class: cls }, parent);

// An arrow with a hand-drawn head (no shared <marker> ids).
function arrowLine(parent, [x1, y1], [x2, y2], cls, head = 9) {
  const g = el('g', { class: cls }, parent);
  const L = Math.hypot(x2 - x1, y2 - y1);
  const a = Math.atan2(y2 - y1, x2 - x1);
  const s = Math.min(head, L * 0.7);
  line(g, [x1, y1], [x2 - s * 0.6 * Math.cos(a), y2 - s * 0.6 * Math.sin(a)]);
  const p = (da) => `${f1(x2 - s * Math.cos(a + da))},${f1(y2 - s * Math.sin(a + da))}`;
  el('polygon', { points: `${f1(x2)},${f1(y2)} ${p(-0.45)} ${p(0.45)}` }, g);
  return g;
}

// The island, a figure with its panels, and a caption under them. `before`
// builds anything that belongs between the panels and the caption.
let uid = 0;
function figure(root, cls, caption, before) {
  root.classList.add('ecg-island', 'dga', cls);
  const fig = h('figure', { className: 'dga-figure' }, root);
  const panels = h('div', { className: 'dga-panels' }, fig);
  return {
    panels,
    finish() {
      if (before) before(fig);
      h('figcaption', { className: 'dga-caption', textContent: caption }, fig);
    },
  };
}

function panel(panels, { title = '', w, ht, label, cls = '' }) {
  const box = h('div', { className: `dga-panel ${cls}`.trim() }, panels);
  if (title) h('div', { className: 'dga-panel-title', textContent: title }, box);
  const svg = el('svg', { viewBox: `0 0 ${w} ${ht}`, class: 'ecg-svg dga-svg', role: 'img', 'aria-label': label }, box);
  return { box, svg };
}

const note = (box, s) => h('p', { className: 'dga-note', textContent: s }, box);

// A camera: the book's blue "+" badge, with a name and an optional finding.
function cameraMark(parent, [x, y], name, { finding = '', tone = '', at = 'below', dx = 0, dy = 0 } = {}) {
  const g = el('g', { class: `cam dga-cam ${tone}`.trim(), 'data-lead': name }, parent);
  el('circle', { cx: f1(x), cy: f1(y), r: 10 }, g);
  text(g, x, y, '+', 'cam-plus', 'middle', true);
  const lines = finding ? [name, finding] : [name];
  const pos = {
    below: [x, y + 25, 'middle'],
    above: [x, y - 18 - (lines.length - 1) * 14, 'middle'],
    right: [x + 16, y + 4 - (lines.length - 1) * 7, 'start'],
    left: [x - 16, y + 4 - (lines.length - 1) * 7, 'end'],
  }[at];
  const t = text(g, pos[0] + dx, pos[1] + dy, lines, 'dga-cam-label', pos[2]);
  if (finding) t.children[1].setAttribute('class', 'dga-finding');
  return g;
}

// Orientation words for a frontal panel, in the corners and at top and bottom.
function frontalOrientation(svg, w, ht, { head = null, feet = null } = {}) {
  text(svg, 6, 15, "← patient's right", 'dga-side', 'start');
  text(svg, w - 6, 15, "patient's left →", 'dga-side', 'end');
  if (head) text(svg, head[0], head[1], 'head', 'dga-side');
  if (feet) text(svg, feet[0], feet[1], 'feet', 'dga-side');
}

// ---------------------------------------------------------------------------
// 1. Chapter 3, "The compass": the four axis zones.
// ---------------------------------------------------------------------------
export const AXIS_ZONES = [
  { key: 'normal', name: 'Normal', from: -30, to: 90, lines: ['Normal'], at: [32, 0.56] },
  { key: 'left', name: 'Left axis deviation', from: -90, to: -30, lines: ['Left axis', 'deviation'], at: [-62, 0.64] },
  { key: 'right', name: 'Right axis deviation', from: 90, to: 180, lines: ['Right axis', 'deviation'], at: [135, 0.6] },
  { key: 'extreme', name: 'Extreme axis deviation', from: -180, to: -90, lines: ['Extreme axis', 'deviation'], at: [-135, 0.6] },
];
// Where one zone meets the next (+180 and −180 are the same direction).
export const AXIS_BOUNDARIES = [-30, 90, 180, -90];

// Lead axes through the centre: solid to the positive end, dashed behind.
function frontalLeadAxes(svg, cx, cy, R, { only = null, labelR = R + 13, cls = '' } = {}) {
  for (const [name, a] of Object.entries(FRONTAL_LEADS)) {
    if (only && !only.includes(name)) continue;
    const g = el('g', { class: `dga-lead ${cls}`.trim(), 'data-lead': name, 'data-angle': a }, svg);
    line(g, [cx, cy], pol(cx, cy, R, a + 180), 'neg-half');
    line(g, [cx, cy], pol(cx, cy, R, a), 'pos-half');
    const [tx, ty] = pol(cx, cy, labelR, a);
    text(g, tx, ty, name, 'dga-lead-name', 'middle', true);
  }
}

export function axisZonesDiagram(root) {
  const { panels, finish } = figure(
    root,
    'dga-zones',
    "The four axis zones. Angles are measured from lead I (0°, the patient's left), positive toward the feet. The normal zone runs from −30° to +90°.",
  );
  const W = 360;
  const H = 338;
  const cx = 180;
  const cy = 174;
  const R = 116;
  const { svg } = panel(panels, {
    w: W,
    ht: H,
    label:
      'Frontal circle divided into four axis zones: normal from −30° to +90°, left axis deviation from −30° to −90°, ' +
      'right axis deviation from +90° to +180°, extreme axis deviation from −90° to −180°.',
  });
  el('circle', { cx, cy, r: R, class: 'dga-rim' }, svg);
  for (const z of AXIS_ZONES) {
    el('path', { d: sector(cx, cy, R, z.from, z.to), class: `dga-zone ${z.key}`, 'data-zone': z.key, 'data-from': z.from, 'data-to': z.to }, svg);
  }
  el('circle', { cx, cy, r: R, class: 'dga-rim-line' }, svg);
  frontalLeadAxes(svg, cx, cy, R);
  for (const b of AXIS_BOUNDARIES) line(svg, [cx, cy], pol(cx, cy, R, b), 'dga-boundary').setAttribute('data-angle', b);
  el('circle', { cx, cy, r: 3, class: 'origin' }, svg);

  for (const z of AXIS_ZONES) {
    const [x, y] = pol(cx, cy, z.at[1] * R, z.at[0]);
    text(svg, x, y, z.lines, `dga-zone-label ${z.key}`, 'middle', true);
  }
  // Degree marks just inside the rim, beside their lines.
  const degLabel = (s, x, y, anchor, angle) => text(svg, x, y, s, 'dga-deg', anchor).setAttribute('data-angle', angle);
  degLabel('0°', cx + R - 6, cy - 6, 'end', 0);
  degLabel(fmtDeg(-30), ...pol(cx, cy, R - 8, -16), 'end', -30);
  degLabel(fmtDeg(90), cx + 5, cy + R - 8, 'start', 90);
  degLabel(fmtDeg(180), cx - R + 6, cy - 6, 'start', 180);
  degLabel(fmtDeg(-90), cx + 5, cy - R + 15, 'start', -90);

  frontalOrientation(svg, W, H, { head: [cx, cy - R - 9], feet: [cx, cy + R + 33] });
  finish();
}

// ---------------------------------------------------------------------------
// 2. Chapter 3, "The quick method": leads I, aVF and II.
// ---------------------------------------------------------------------------
// The chapter's table, row for row. from/to: the arc of the circle the row
// covers (clockwise on screen); zone: classifyAxis's name for it.
export const QUICK_ROWS = [
  { I: 'Positive', aVF: 'Positive', II: '', axis: 'Normal', zone: 'normal', from: 0, to: 90, label: ['Normal'] },
  {
    I: 'Positive',
    aVF: 'Negative',
    II: 'Positive',
    axis: 'Normal (between 0° and −30°)',
    zone: 'normal',
    from: -30,
    to: 0,
    label: ['Normal (0° to −30°):', 'II positive'],
  },
  {
    I: 'Positive',
    aVF: 'Negative',
    II: 'Negative',
    axis: 'Left axis deviation',
    zone: 'left',
    from: -90,
    to: -30,
    label: ['Left axis', 'deviation:', 'II negative'],
  },
  { I: 'Negative', aVF: 'Positive', II: '', axis: 'Right axis deviation', zone: 'right', from: 90, to: 180, label: ['Right axis', 'deviation'] },
  { I: 'Negative', aVF: 'Negative', II: '', axis: 'Extreme axis deviation', zone: 'extreme', from: -180, to: -90, label: ['Extreme axis', 'deviation'] },
];

// The angle at which lead II changes sign in the upper-left quadrant.
const II_SPLIT = FRONTAL_LEADS.II - 90; // −30°

function halfCircle(panels, { lead, title, note: s, extra }) {
  const W = 230;
  const H = 222;
  const cx = 115;
  const cy = 118;
  const R = 78;
  const a = FRONTAL_LEADS[lead];
  const { box, svg } = panel(panels, {
    title,
    w: W,
    ht: H,
    cls: 'dga-small',
    label: `Frontal circle: lead ${lead} is positive wherever the QRS vector points into the shaded half, from ${fmtDeg(a - 90)} to ${fmtDeg(a + 90)}.`,
  });
  el('circle', { cx, cy, r: R, class: 'dga-rim' }, svg);
  el('path', { d: sector(cx, cy, R, a - 90, a + 90), class: 'dga-poshalf', 'data-from': a - 90, 'data-to': a + 90 }, svg);
  el('circle', { cx, cy, r: R, class: 'dga-rim-line' }, svg);
  line(svg, pol(cx, cy, R + 4, a - 90), pol(cx, cy, R + 4, a + 90), 'dga-divider');
  frontalLeadAxes(svg, cx, cy, R, { only: [lead], cls: 'strong' });
  el('circle', { cx, cy, r: 2.5, class: 'origin' }, svg);
  // Halfway between the lead's line and the dividing line, clear of both.
  const [px, py] = pol(cx, cy, R * 0.58, a + 45);
  text(svg, px, py, [lead, 'positive'], 'dga-sign pos', 'middle', true);
  const [nx, ny] = pol(cx, cy, R * 0.58, a + 225);
  text(svg, nx, ny, [lead, 'negative'], 'dga-sign neg', 'middle', true);
  text(svg, W - 4, 14, "patient's left →", 'dga-side', 'end');
  if (extra) extra(svg, { cx, cy, R });
  note(box, s);
}

export function quickMethodDiagram(root) {
  const { panels, finish } = figure(
    root,
    'dga-quick',
    "Each lead is positive when the QRS vector points into its half of the circle. Leads I and aVF pick the quadrant; lead II splits the patient's upper-left quadrant at −30°.",
  );
  const row = h('div', { className: 'dga-subrow' }, panels);
  halfCircle(row, {
    lead: 'I',
    title: '(a) Lead I',
    note: "Positive anywhere in the patient's left half. The dividing line runs head to feet.",
  });
  halfCircle(row, {
    lead: 'aVF',
    title: '(b) aVF',
    note: 'Positive anywhere in the lower half. The dividing line runs across, from ±180° to 0°.',
  });
  halfCircle(row, {
    lead: 'II',
    title: '(c) Lead II',
    note: "The dividing line runs from −30° to +150°: it splits the patient's upper-left quadrant at −30°.",
    extra(svg, { cx, cy, R }) {
      const [x0, y0] = pol(cx, cy, R + 15, II_SPLIT);
      text(svg, x0 + 4, y0, fmtDeg(II_SPLIT), 'dga-deg strong', 'middle', true);
      const [x1, y1] = pol(cx, cy, R + 17, II_SPLIT + 180);
      text(svg, x1 - 4, y1, fmtDeg(II_SPLIT + 180), 'dga-deg strong', 'middle', true);
    },
  });

  // (d) All three together.
  const W = 360;
  const H = 384;
  const cx = 180;
  const cy = 206;
  const R = 116;
  const { box, svg } = panel(panels, {
    title: '(d) All three together',
    w: W,
    ht: H,
    cls: 'dga-big',
    label:
      'Frontal circle in four quadrants. Lead I positive and aVF positive: normal. Lead I positive and aVF negative: ' +
      'split at −30° by lead II, normal (0° to −30°) if II is positive, left axis deviation if II is negative. ' +
      'Lead I negative and aVF positive: right axis deviation. Lead I negative and aVF negative: extreme axis deviation.',
  });
  el('circle', { cx, cy, r: R, class: 'dga-rim' }, svg);
  for (const r of QUICK_ROWS) {
    el(
      'path',
      { d: sector(cx, cy, R, r.from, r.to), class: `dga-zone ${r.zone}`, 'data-zone': r.zone, 'data-from': r.from, 'data-to': r.to },
      svg,
    );
  }
  el('circle', { cx, cy, r: R, class: 'dga-rim-line' }, svg);
  // Quadrant borders: lead I's dividing line (head to feet) and aVF's (across).
  line(svg, pol(cx, cy, R, -90), pol(cx, cy, R, 90), 'dga-boundary');
  line(svg, pol(cx, cy, R, 180), pol(cx, cy, R, 0), 'dga-boundary');
  // Lead II's dividing line, in the one quadrant where it matters.
  line(svg, [cx, cy], pol(cx, cy, R, II_SPLIT), 'dga-divider ii').setAttribute('data-angle', II_SPLIT);
  frontalLeadAxes(svg, cx, cy, R, { only: ['I', 'aVF', 'II'], cls: 'faint' });
  el('circle', { cx, cy, r: 3, class: 'origin' }, svg);
  const [dx, dy] = pol(cx, cy, R + 13, II_SPLIT - 8);
  text(svg, dx, dy, fmtDeg(II_SPLIT), 'dga-deg strong', 'middle', true);

  // Sign pairs in the corners, one for each quadrant.
  const pair = (r) => `I ${r.I === 'Positive' ? '+' : '−'}, aVF ${r.aVF === 'Positive' ? '+' : '−'}`;
  // Corner by sign: lead I + is the patient's left (screen right), aVF + is down.
  const done = new Set();
  for (const r of QUICK_ROWS) {
    const p = pair(r);
    if (done.has(p)) continue;
    done.add(p);
    const right = r.I === 'Positive';
    const down = r.aVF === 'Positive';
    const [x, y, anchor] = [right ? W - 6 : 6, down ? H - 8 : 34, right ? 'end' : 'start'];
    text(svg, x, y, p, 'dga-pair', anchor).setAttribute('data-pair', p);
  }
  // Zone names. The thin 0° to −30° wedge is labelled outside, with a leader.
  // The left axis label (three lines, hanging down from its point) sits high
  // in its narrow wedge, clear of lead II's dividing line and of the vertical.
  const inside = { normal: [45, 0.56], right: [135, 0.6], extreme: [-135, 0.6], left: [-65, 0.78] };
  for (const r of QUICK_ROWS) {
    if (r.from === II_SPLIT) {
      const [tx, ty] = [W - 6, 56];
      text(svg, tx, ty, r.label, `dga-zone-label ${r.zone} callout`, 'end');
      const dot = pol(cx, cy, R * 0.8, (r.from + r.to) / 2);
      line(svg, [tx - 16, ty + 21], dot, 'dga-leader');
      el('circle', { cx: f1(dot[0]), cy: f1(dot[1]), r: 2.2, class: 'dga-leader-dot' }, svg);
      continue;
    }
    const [a, k] = inside[r.zone];
    const [x, y] = pol(cx, cy, k * R, a);
    text(svg, x, y, r.label, `dga-zone-label ${r.zone}`, 'middle', true);
  }
  note(box, 'The sign pairs (I, aVF) name the quadrant. Only the I +, aVF − quadrant needs lead II.');
  finish();
}

// ---------------------------------------------------------------------------
// 3. Chapter 6, "Territories".
// ---------------------------------------------------------------------------
// The chapter's table. ring: the arc of the left ventricle (horizontal-plane
// angles, clockwise on screen) given to the wall in panel (a).
export const TERRITORIES = {
  anterior: {
    name: 'Anterior',
    leads: ['V1', 'V2', 'V3', 'V4'],
    leadText: 'V1 to V4',
    artery: 'Left anterior descending',
    ring: [35, 210],
  },
  lateral: {
    name: 'Lateral',
    leads: ['I', 'aVL', 'V5', 'V6'],
    leadText: 'I, aVL, V5, V6',
    artery: 'Circumflex, or a branch of the left anterior descending',
    ring: [-40, 35],
  },
  inferior: {
    name: 'Inferior',
    leads: ['II', 'III', 'aVF'],
    leadText: 'II, III, aVF',
    artery: 'Right coronary, sometimes circumflex',
  },
  posterior: {
    name: 'Posterior',
    leads: [],
    leadText: 'None on a standard ECG; extra leads V7 to V9 on the back',
    artery: 'Right coronary or circumflex',
    ring: [210, 320],
  },
};
// Extra back leads, drawn faintly. They are not part of the engine; the
// angles are schematic (posterior axillary line, scapula, beside the spine).
export const EXTRA_BACK_LEADS = { V7: -45, V8: -65, V9: -85 };

export const territoryOf = (lead) => Object.keys(TERRITORIES).find((k) => TERRITORIES[k].leads.includes(lead)) || null;

// Where a ray from (ox, oy) at angle a meets the ellipse centred (ex, ey).
function rayEllipse(ox, oy, a, ex, ey, rx, ry) {
  const dx = Math.cos(rad(a));
  const dy = Math.sin(rad(a));
  const px = ox - ex;
  const py = oy - ey;
  const A = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
  const B = 2 * ((px * dx) / (rx * rx) + (py * dy) / (ry * ry));
  const C = (px * px) / (rx * rx) + (py * py) / (ry * ry) - 1;
  const t = (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A);
  return [ox + t * dx, oy + t * dy];
}

export function territoriesDiagram(root) {
  const hover = [];
  const tag = (node, key) => {
    node.setAttribute('data-terr', key);
    hover.push(node);
    return node;
  };
  // Legend: wall, leads, usual artery (as in the chapter's table).
  const legendTable = (fig) => {
    const legend = h('table', { className: 'dga-legend' }, fig);
    const head = h('tr', {}, h('thead', {}, legend));
    for (const s of ['Wall', 'Leads that face it', 'Usual artery']) h('th', { textContent: s, scope: 'col' }, head);
    const body = h('tbody', {}, legend);
    for (const [key, t] of Object.entries(TERRITORIES)) {
      const tr = tag(h('tr', { className: `dga-legend-row ${key}` }, body), key);
      const th = h('th', { scope: 'row' }, tr);
      h('span', { className: `dga-swatch ${key}` }, th);
      h('span', { textContent: t.name }, th);
      h('td', { textContent: t.leadText }, tr);
      h('td', { textContent: t.artery, className: 'dga-artery' }, tr);
    }
  };
  const { panels, finish } = figure(
    root,
    'dga-terr',
    'Each wall of the left ventricle faces its own group of leads, shown in the same colour. No standard lead faces the back wall.',
    legendTable,
  );

  // (a) Horizontal slice ----------------------------------------------------
  {
    const W = 360;
    const H = 334;
    const ex = 180;
    const ey = 176;
    const rx = 150;
    const ry = 112;
    const O = [208, 190]; // centre of the left ventricle: left of the midline, toward the front
    const rOut = 48;
    const rIn = 25;
    const rvDir = 135; // the right ventricle lies in front and to the patient's right
    const rvOff = 36;
    const RV = pol(O[0], O[1], rvOff, rvDir);
    const rvOut = 54;
    const rvCav = 47;
    const { box, svg } = panel(panels, {
      title: '(a) Slice through the chest, seen from above',
      w: W,
      ht: H,
      label:
        'Horizontal slice through the chest at heart level, back at the top and front at the bottom. The right ventricle lies in front and to the ' +
        "patient's right, the left ventricle to the left and behind, with the septum between them. The anterior wall and septum face V1 to V4, " +
        'the lateral wall faces V5 and V6, and no standard lead faces the posterior wall.',
    });
    el('ellipse', { cx: ex, cy: ey, rx, ry, class: 'dga-chest' }, svg);
    // Spine at the back, sternum at the front.
    el('path', { d: `M${ex - 7},${ey - ry + 6} L${ex},${ey - ry - 5} L${ex + 7},${ey - ry + 6} Z`, class: 'dga-bone' }, svg);
    el('circle', { cx: ex, cy: ey - ry + 22, r: 15, class: 'dga-bone' }, svg);
    el('rect', { x: ex - 15, y: ey + ry - 15, width: 30, height: 9, rx: 3, class: 'dga-bone' }, svg);
    text(svg, ex, ey - ry + 26, 'spine', 'dga-small-label');

    // Rays from the heart to each electrode (behind the heart).
    const electrodes = [];
    for (const [name, a] of Object.entries(CHEST_LEADS)) {
      const p = rayEllipse(O[0], O[1], a, ex, ey, rx, ry);
      electrodes.push({ name, a, p, key: territoryOf(name), extra: false });
    }
    for (const [name, a] of Object.entries(EXTRA_BACK_LEADS)) {
      electrodes.push({ name, a, p: rayEllipse(O[0], O[1], a, ex, ey, rx, ry), key: 'posterior', extra: true });
    }
    for (const e of electrodes) {
      const g = el('g', { class: `dga-ray ${e.extra ? 'extra' : ''}`.trim() }, svg);
      if (e.key) tag(g, e.key);
      line(g, O, e.p);
    }

    // Right ventricle (drawn first; the left ventricle covers its back half).
    el('circle', { cx: f1(RV[0]), cy: f1(RV[1]), r: rvOut, class: 'dga-muscle' }, svg);
    el('circle', { cx: f1(RV[0]), cy: f1(RV[1]), r: rvCav, class: 'dga-cavity' }, svg);
    // Left ventricle: the ring is coloured wall by wall.
    el('circle', { cx: O[0], cy: O[1], r: rOut, class: 'dga-muscle' }, svg);
    for (const key of ['anterior', 'lateral', 'posterior']) {
      const [a0, a1] = TERRITORIES[key].ring;
      tag(el('path', { d: ringSegment(O[0], O[1], rIn, rOut, a0, a1), class: `dga-wall ${key}`, 'data-from': a0, 'data-to': a1 }, svg), key);
    }
    el('circle', { cx: O[0], cy: O[1], r: rIn, class: 'dga-cavity' }, svg);
    el('circle', { cx: O[0], cy: O[1], r: rOut, class: 'dga-edge' }, svg);
    // Wall names written along the ring, so they need no leader lines. Arcs
    // across the bottom run anticlockwise so that the text reads left to right.
    const rm = (rIn + rOut) / 2;
    const defs = el('defs', {}, svg);
    for (const key of ['anterior', 'lateral', 'posterior']) {
      const [a0, a1] = TERRITORIES[key].ring;
      const ccw = Math.sin(rad((a0 + a1) / 2)) > 0.5;
      const [p0, p1] = ccw ? [pol(O[0], O[1], rm, a1), pol(O[0], O[1], rm, a0)] : [pol(O[0], O[1], rm, a0), pol(O[0], O[1], rm, a1)];
      const pid = `dga-arc-${++uid}`;
      el('path', { id: pid, d: `M${f1(p0[0])},${f1(p0[1])} A${rm},${rm} 0 0 ${ccw ? 0 : 1} ${f1(p1[0])},${f1(p1[1])}` }, defs);
      const t = tag(el('text', { class: `dga-ring-name ${key}`, 'dominant-baseline': 'central' }, svg), key);
      // Anterior: name the front of the wall rather than the septum, which is labelled separately.
      const at = key === 'anterior' ? 80 : (a0 + a1) / 2;
      const off = Math.round((100 * (ccw ? a1 - at : at - a0)) / (a1 - a0));
      const tp = el('textPath', { href: `#${pid}`, startOffset: `${off}%`, 'text-anchor': 'middle' }, t);
      tp.textContent = key;
    }
    text(svg, O[0], O[1], ['left', 'ventricle'], 'dga-chamber', 'middle', true);
    const rvText = pol(O[0], O[1], (rOut + rvOff + rvCav) / 2, rvDir);
    text(svg, rvText[0], rvText[1], ['right', 'ventricle'], 'dga-chamber', 'middle', true);
    // The septum: the part of the left ventricular wall that faces the right ventricle.
    const sp = pol(O[0], O[1], rm, 160);
    line(svg, sp, [122, 160], 'dga-leader');
    text(svg, 119, 163, 'septum', 'dga-small-label', 'end');

    // Electrodes and their names.
    for (const e of electrodes) {
      const g = el('g', { class: `dga-electrode ${e.key || ''} ${e.extra ? 'extra' : ''}`.trim(), 'data-lead': e.name, 'data-angle': e.a }, svg);
      if (e.key) tag(g, e.key);
      el('circle', { cx: f1(e.p[0]), cy: f1(e.p[1]), r: e.extra ? 4 : 5.5 }, g);
      const [tx, ty] = pol(e.p[0], e.p[1], 14, e.a);
      text(g, tx, ty, e.name, 'dga-electrode-name', 'middle', true);
    }

    // Wall names.
    const wallLabel = (key, lines, [x, y], anchor, to) => {
      const g = tag(el('g', { class: `dga-wall-label ${key}` }, svg), key);
      text(g, x, y, lines, 'dga-wall-name', anchor);
      if (to) line(g, to[0], to[1], 'dga-leader');
    };
    wallLabel('posterior', ['Posterior wall:', 'no standard', 'lead faces it'], [48, 104], 'start', [
      [128, 118],
      pol(O[0], O[1], rOut - 2, -140),
    ]);
    text(svg, W - 6, 50, ['V7 to V9:', 'extra leads'], 'dga-extra-label', 'end');

    text(svg, ex, 13, 'back', 'dga-side');
    text(svg, 34, H - 6, 'front of chest', 'dga-side', 'start');
    text(svg, 6, 30, "← patient's right", 'dga-side', 'start');
    text(svg, W - 6, 30, "patient's left →", 'dga-side', 'end');
    note(box, 'V1 and V2 look at the septum, V3 and V4 at the front wall, V5 and V6 at the side wall.');
  }

  // (b) Frontal view ---------------------------------------------------------
  {
    const W = 340;
    const H = 334;
    const cx = 170;
    const cy = 162;
    const R = 120;
    const { box, svg } = panel(panels, {
      title: '(b) Facing the patient',
      w: W,
      ht: H,
      cls: 'dga-frontal',
      label:
        "Heart seen from the front, with the limb leads around it. The inferior wall rests on the diaphragm and faces II, III and aVF. " +
        "The lateral wall, on the patient's left, faces I and aVL.",
    });
    const id = `dga-heart-${(++uid)}`;
    el('circle', { cx, cy, r: R, class: 'dga-rim' }, svg);
    for (const [name, a] of Object.entries(FRONTAL_LEADS)) {
      const key = territoryOf(name);
      const g = el('g', { class: `dga-ray limb ${key || 'none'}`, 'data-lead': name, 'data-angle': a }, svg);
      if (key) tag(g, key);
      line(g, [cx, cy], pol(cx, cy, R, a));
    }
    // The heart from the front, not cut open: right border formed by the right
    // atrium, inferior border along the diaphragm (mostly right ventricle, left
    // ventricle toward the apex), apex down and to the patient's left, left
    // border formed by the left ventricle with the left atrial appendage above
    // it, and stubs of the great vessels on top. Same tints as js/heart.js.
    // Drawn in local units, scaled by k about a point (hx, hy) from the centre
    // of the lead circle: the heart is about two thirds of the circle's width,
    // which leaves a ring for the labels that do not fit on the heart itself.
    const k = 0.98;
    const hx = -6;
    const hy = 8;
    const X = (x) => cx + hx + k * x;
    const Y = (y) => cy + hy + k * y;
    const T = (x, y) => `${f1(X(x))},${f1(Y(y))}`;
    const outline =
      `M${T(-34, -58)} C${T(-56, -58)} ${T(-70, -34)} ${T(-69, -6)} C${T(-68, 20)} ${T(-58, 40)} ${T(-40, 48)} ` + // right atrium
      `C${T(-8, 57)} ${T(34, 64)} ${T(68, 70)} ` + // under-surface, on the diaphragm
      `C${T(82, 73)} ${T(94, 66)} ${T(91, 52)} ` + // apex
      `C${T(87, 26)} ${T(76, 2)} ${T(62, -16)} ` + // left ventricle
      `C${T(70, -24)} ${T(66, -40)} ${T(52, -40)} ` + // left atrial appendage
      `C${T(44, -40)} ${T(38, -48)} ${T(30, -54)} C${T(14, -62)} ${T(-14, -62)} ${T(-34, -58)} Z`;
    // Diaphragm under it, running out past the rim on the patient's right,
    // where it is named, and stopping at the rim on the left.
    const dia =
      `M${T(-160, 52)} C${T(-110, 48)} ${T(-70, 50)} ${T(-40, 54)} C${T(-8, 62)} ${T(34, 70)} ${T(68, 76)} ` +
      `C${T(78, 78)} ${T(86, 80)} ${T(92, 80)}`;
    el('path', { d: dia, class: 'dga-diaphragm' }, svg);
    text(svg, 4, cy + 71, 'diaphragm', 'dga-small-label', 'start');
    // Great vessels (as in the coronary-arteries figure and js/heart.js):
    // open tubes (side walls, no line across the cut end). Behind the heart,
    // drawn first so it covers their roots: the superior vena cava, running up
    // beside the ascending aorta almost to the rim, and the aorta, rising from
    // behind the pulmonary trunk toward the patient's right, arching (kept low,
    // so that the heart itself can be large) and going down behind the heart.
    // The pulmonary trunk is drawn after the heart (below): it leaves the top
    // of the right ventricle in front of the aortic root, rises toward the
    // patient's left and divides under the arch; its left branch passes in
    // front of the descending aorta.
    const tube = (d, kind, w) => {
      el('path', { d, class: `dga-tube-edge ${kind}`, 'stroke-width': f1(k * w + 2.5) }, svg);
      el('path', { d, class: `dga-tube ${kind}`, 'stroke-width': f1(k * w) }, svg);
    };
    tube(`M${T(-47, -106)} L${T(-47, -50)}`, 'ven', 16); // superior vena cava
    tube(`M${T(-6, -50)} C${T(-12, -78)} ${T(-2, -92)} ${T(19, -92)} C${T(36, -92)} ${T(46, -82)} ${T(46, -66)} L${T(46, -52)}`, 'art', 17.5); // aorta
    // Vessel names: the vena cava just outside the rim at the top of its stub
    // (inside, the aVR axis leaves no room beside it), the aorta over its arch.
    text(svg, cx - 68, cy - 106, 'vena cava', 'dga-vessel', 'end');
    line(svg, [cx - 66, cy - 105], [X(-47) - 8.5, Y(-102)], 'dga-leader');
    text(svg, X(19), Y(-92) - 14, 'aorta', 'dga-vessel', 'middle');
    const defs = el('defs', {}, svg);
    el('path', { d: outline }, el('clipPath', { id }, defs));
    el('path', { d: outline, class: 'dga-muscle' }, svg);
    const clip = el('g', { 'clip-path': `url(#${id})` }, svg);
    // Walls, clipped to the outline so only their inner half shows. Inferior:
    // the under-surface that rests on the diaphragm. Lateral: the left
    // ventricle's free wall on the left border, from below the left atrial
    // appendage down toward the apex. The apex itself is left out of both,
    // which leaves a gap for the left ventricle's leader.
    tag(el('path', { d: `M${T(-34, 50)} C${T(-8, 57)} ${T(34, 64)} ${T(68, 70)}`, class: 'dga-band inferior' }, clip), 'inferior');
    tag(el('path', { d: `M${T(90, 40)} C${T(87, 24)} ${T(77, 4)} ${T(63, -15)}`, class: 'dga-band lateral' }, clip), 'lateral');
    // Grooves on the front surface: right atrium | right ventricle, and right | left ventricle.
    el('path', { d: `M${T(-30, -58)} C${T(-46, -30)} ${T(-48, 14)} ${T(-40, 49)}`, class: 'dga-groove' }, clip);
    el('path', { d: `M${T(24, -56)} C${T(30, -16)} ${T(46, 34)} ${T(62, 69)}`, class: 'dga-groove' }, clip);
    el('path', { d: outline, class: 'dga-edge' }, svg);
    // On the front of the heart: the right atrial appendage, an ear of the
    // right atrium lying over the root of the aorta; the outflow of the right
    // ventricle, rising to the pulmonary trunk (filled, edged only along its
    // sides); then the trunk and its left branch, in front of the aorta.
    el('path', { d: `M${T(-44, -50)} C${T(-42, -62)} ${T(-32, -70)} ${T(-17, -68)} C${T(-19, -62)} ${T(-22, -57)} ${T(-22, -50)} C${T(-30, -46)} ${T(-38, -46)} ${T(-44, -50)} Z`, class: 'dga-appendage' }, svg);
    el('path', { d: `M${T(2, -44)} C${T(5, -52)} ${T(7, -58)} ${T(8, -63)} L${T(24, -63)} C${T(24, -56)} ${T(26, -50)} ${T(30, -44)}`, class: 'dga-conus' }, svg);
    tube(`M${T(16, -61)} C${T(17, -72)} ${T(24, -80)} ${T(36, -82)} C${T(50, -84)} ${T(62, -84)} ${T(74, -83)}`, 'ven', 15); // pulmonary trunk and left branch
    // Chamber names. Only the right ventricle has room for its name; the
    // right atrium is named beside it, and the left ventricle (a strip on the
    // left border, mostly under the lateral band) outside the circle, pointing
    // at the apex, which neither band covers.
    text(svg, X(-4), Y(4), ['right', 'ventricle'], 'dga-chamber', 'middle', true);
    const pointer = (from, to) => {
      line(svg, from, to, 'dga-leader');
      el('circle', { cx: f1(to[0]), cy: f1(to[1]), r: 2.2, class: 'dga-leader-dot' }, svg);
    };
    text(svg, cx - 98, cy + 2, ['right', 'atrium'], 'dga-small-label', 'middle', true);
    pointer([cx - 78, cy + 2], [X(-58), Y(-4)]);
    text(svg, cx + 91, cy + 97, ['left', 'ventricle'], 'dga-chamber', 'start', true);
    pointer([cx + 90, cy + 88], [X(84), Y(57)]);

    // Electrodes, each name pushed out along its lead's direction just far
    // enough to clear the dot (names are wider than they are tall).
    for (const [name, a] of Object.entries(FRONTAL_LEADS)) {
      const key = territoryOf(name);
      const g = el('g', { class: `dga-electrode ${key || 'none'}`, 'data-lead': name, 'data-angle': a }, svg);
      if (key) tag(g, key);
      const p = pol(cx, cy, R, a);
      el('circle', { cx: f1(p[0]), cy: f1(p[1]), r: 5.5 }, g);
      const half = Math.abs(Math.cos(rad(a))) * 3.3 * name.length + Math.abs(Math.sin(rad(a))) * 6;
      const [tx, ty] = pol(cx, cy, R + 9.5 + half, a);
      text(g, tx, ty, name, 'dga-electrode-name', 'middle', true);
    }
    const lab = (key, lines, [x, y], anchor, to) => {
      const g = tag(el('g', { class: `dga-wall-label ${key}` }, svg), key);
      text(g, x, y, lines, 'dga-wall-name', anchor);
      line(g, to[0], to[1], 'dga-leader');
    };
    // Wall names, each a short leader from its band: the inferior wall just
    // under the diaphragm (between the III and II axes), the lateral wall
    // outside the rim between I and II, next to the band's lower end.
    lab('inferior', ['Inferior wall'], [cx, cy + 91], 'middle', [
      [cx - 14, cy + 81],
      [cx - 14, cy + 58],
    ]);
    lab('lateral', ['Lateral', 'wall'], [cx + 109, cy + 65], 'start', [
      [cx + 107, cy + 59],
      [X(86), Y(38)],
    ]);
    frontalOrientation(svg, W, H, { head: [cx, cy - R - 8] });
    note(box, 'II, III and aVF look up from below at the inferior wall, the under-surface that rests on the diaphragm; I and aVL look at the lateral wall from the left.');
  }

  finish();

  // Hovering over a wall, a lead or a legend row brings that territory forward.
  const focus = (key) => {
    root.classList.toggle('dga-focus', !!key);
    for (const n of hover) n.classList.toggle('dga-on', n.getAttribute('data-terr') === key);
  };
  for (const n of hover) {
    n.addEventListener('mouseenter', () => focus(n.getAttribute('data-terr')));
    n.addEventListener('mouseleave', () => focus(null));
  }
}

// ---------------------------------------------------------------------------
// The left ventricle in long-axis section: a thick-walled cup, open at the
// base, apex pointing at frontal angle `apex`. Local coordinates: v along the
// long axis toward the apex, u across it; u > 0 is the side facing apex + 90°.
// A point of the wall is (s, f): s runs round the wall from the base on the
// u > 0 side (s = 0) through the apex (s = 0.5) to the base on the other side
// (s = 1); f runs through the wall from the inner surface (0) to the outer (1).
// ---------------------------------------------------------------------------
// A realistic long axis: the apex points down and to the patient's left at
// about +52°, so the open base faces up and to the patient's right (−128°),
// toward the right shoulder that aVR looks from (aVR itself is at −150°).
export const APEX_DIR = 52;

// Where along the wall (s, 0 to 0.5 on the u > 0 side) the outward normal is
// nearest to a given frontal angle.
function wallFacing(angle, apex = APEX_DIR) {
  const cup = cupGeometry(0, 0, apex);
  let best = 0;
  for (let s = 0; s <= 0.5; s += 0.005) {
    if (Math.abs(cup.normal(s) - angle) < Math.abs(cup.normal(best) - angle)) best = s;
  }
  return best;
}

export function cupGeometry(cx, cy, apex = APEX_DIR, { A = 48, B = 112, a = 28, b = 90, base = 16 } = {}) {
  const ca = Math.cos(rad(apex));
  const sa = Math.sin(rad(apex));
  const P = (u, v) => [cx + v * ca - u * sa, cy + v * sa + u * ca];
  const local = (s, f) => {
    const AA = a + f * (A - a);
    const BB = b + f * (B - b);
    const t0 = Math.asin(-base / BB);
    const t = t0 + s * (Math.PI - 2 * t0);
    return [AA * Math.cos(t), BB * Math.sin(t)];
  };
  const at = (s, f) => P(...local(s, f));
  const N = 48;
  const curve = (s0, s1, f) => {
    const pts = [];
    for (let i = 0; i <= N; i++) pts.push(at(s0 + ((s1 - s0) * i) / N, f));
    return pts;
  };
  const toPath = (pts) => 'M' + pts.map(([x, y]) => `${f1(x)},${f1(y)}`).join('L');
  // Wall region between s0 and s1, f0 and f1.
  const region = (s0, s1, f0 = 0, f1_ = 1) => `${toPath([...curve(s0, s1, f1_), ...curve(s1, s0, f0)])}Z`;
  // Outward direction through the wall at s (screen angle, degrees).
  const normal = (s) => {
    // Gradient of the mid-wall ellipse, turned into screen axes.
    const AA = (a + A) / 2;
    const BB = (b + B) / 2;
    const [u, v] = local(s, 0.5);
    const [nu, nv] = [u / (AA * AA), v / (BB * BB)];
    const [x, y] = [nv * ca - nu * sa, nv * sa + nu * ca];
    return (Math.atan2(y, x) * 180) / Math.PI;
  };
  return {
    P,
    at,
    region,
    normal,
    wall: region(0, 1),
    cavity: `${toPath(curve(0, 1, 0))}Z`,
    outer: toPath(curve(0, 1, 1)),
    inner: toPath(curve(0, 1, 0)),
    apex,
    base,
  };
}

function drawCup(svg, cup) {
  el('path', { d: cup.wall, class: 'dga-muscle' }, svg);
  const shade = el('g', {}, svg);
  el('path', { d: cup.cavity, class: 'dga-cavity open' }, svg);
  el('path', { d: cup.outer, class: 'dga-edge' }, svg);
  el('path', { d: cup.inner, class: 'dga-edge' }, svg);
  return shade;
}

// Arrow through the wall at s, from fraction f0 to f1 of the thickness.
function wallArrow(parent, cup, s, f0, f1_, cls) {
  arrowLine(parent, cup.at(s, f0), cup.at(s, f1_), cls, 7);
  const [x0, y0] = cup.at(s, f0);
  const [x1, y1] = cup.at(s, f1_);
  return [x1 - x0, y1 - y0];
}

// Middle of the cup (between the open base and the apex): the heart's centre
// for the cameras.
const CUP_MID = 48;

// ---------------------------------------------------------------------------
// 4. Chapter 6, "Injury limited to the inner layer".
// ---------------------------------------------------------------------------
export const INNER_ARROWS_AT = [0.08, 0.22, 0.36, 0.5, 0.64, 0.78, 0.92];
// The full-thickness example: the stretch of the lower (inferior) wall whose
// outward direction is nearest to lead III.
const S_III = wallFacing(FRONTAL_LEADS.III);
export const FULL_SEGMENT = [S_III - 0.11, S_III + 0.11].map((x) => Math.round(x * 1000) / 1000);

export function innerLayerDiagram(root) {
  const { panels, finish } = figure(
    root,
    'dga-inner',
    'Long-axis section of the left ventricle, apex down and to the patient\'s left. Injured muscle is shaded; the purple arrows are ST vectors.',
  );
  const W = 340;
  const H = 318;
  const mid = [170, 168];
  const Rc = 124;
  const make = (title, label) => {
    const p = panel(panels, { title, w: W, ht: H, label });
    const c0 = [mid[0] - CUP_MID * Math.cos(rad(APEX_DIR)), mid[1] - CUP_MID * Math.sin(rad(APEX_DIR))];
    const cup = cupGeometry(c0[0], c0[1]);
    el('circle', { cx: mid[0], cy: mid[1], r: Rc, class: 'dga-rim faint' }, p.svg);
    return { ...p, cup };
  };
  const cam = (svg, name, opts) => {
    const a = FRONTAL_LEADS[name];
    cameraMark(svg, pol(mid[0], mid[1], Rc, a), name, opts).setAttribute('data-angle', a);
  };

  // (a) Full thickness, one region.
  {
    const { box, svg, cup } = make(
      '(a) Transmural (full-thickness), one region',
      'Left ventricle with one region of its wall injured through its full thickness (transmural injury). The ST vector points out of that region, toward lead III, ' +
        'which sees ST elevation. aVL, on the opposite side, sees ST depression.',
    );
    const shade = drawCup(svg, cup);
    el('path', { d: cup.region(...FULL_SEGMENT), class: 'dga-injured full' }, shade);
    const sMid = (FULL_SEGMENT[0] + FULL_SEGMENT[1]) / 2;
    const dir = cup.normal(sMid);
    const start = cup.at(sMid, 0.5);
    arrowLine(svg, start, pol(start[0], start[1], 62, dir), 'inj dga-inj-arrow', 11).setAttribute('data-angle', f1(dir));
    text(svg, ...pol(start[0], start[1], 46, dir - 62), ['ST', 'vector'], 'dga-inj-label', 'middle', true);
    cam(svg, 'III', { finding: 'ST elevation', tone: 'elev', at: 'right', dy: 6 });
    cam(svg, 'aVL', { finding: 'ST depression', tone: 'dep', at: 'below', dx: -8 });
    text(svg, 6, 15, "← patient's right", 'dga-side', 'start');
    text(svg, W - 6, 15, "patient's left →", 'dga-side', 'end');
    text(svg, ...cup.P(0, -cup.base - 14), 'base', 'dga-small-label', 'middle');
    text(svg, ...cup.P(0, 128), 'apex', 'dga-small-label', 'middle');
    note(box, 'The ST vector points at the injured region. The lead facing it sees ST elevation; the lead opposite sees ST depression.');
  }

  // (b) Inner layer, all round.
  {
    const { box, svg, cup } = make(
      '(b) Subendocardial (inner-layer), all round',
      'Left ventricle with the inner layer of the whole wall injured (subendocardial injury). Small ST vectors in each part of the wall point inward, toward the cavity. ' +
        "The sideways parts cancel and the sum points out of the open base, up and to the patient's right, toward the right shoulder where aVR looks from; aVR sees ST elevation. " +
        'Leads I and II, outside the wall, see ST depression.',
    );
    const shade = drawCup(svg, cup);
    el('path', { d: cup.region(0, 1, 0, 0.42), class: 'dga-injured inner' }, shade);
    let sx = 0;
    let sy = 0;
    for (const s of INNER_ARROWS_AT) {
      const [dx, dy] = wallArrow(svg, cup, s, 0.97, 0.08, 'inj dga-small-arrow');
      sx += dx;
      sy += dy;
    }
    const sumDir = (Math.atan2(sy, sx) * 180) / Math.PI;
    const from = cup.P(0, 52);
    const sum = arrowLine(svg, from, pol(from[0], from[1], 100, sumDir), 'inj dga-sum-arrow', 12);
    sum.setAttribute('data-angle', f1(sumDir));
    const lp = pol(...pol(from[0], from[1], 82, sumDir), 16, sumDir - 90);
    text(svg, lp[0], lp[1], 'sum', 'dga-inj-label', 'middle', true);
    cam(svg, 'aVR', { finding: 'ST elevation', tone: 'elev', at: 'above', dx: 14 });
    cam(svg, 'II', { finding: 'ST depression', tone: 'dep', at: 'below' });
    cam(svg, 'I', { finding: 'ST depression', tone: 'dep', at: 'below', dx: -14 });
    text(svg, W - 6, 15, "patient's left →", 'dga-side', 'end');
    note(
      box,
      "The vectors on the two sides cancel; the rest add up and point out of the open base, up and to the patient's right: toward the right shoulder, where aVR looks from. Leads outside the wall see ST depression.",
    );
  }
  finish();
}

// ---------------------------------------------------------------------------
// 5. Chapter 6, "Why dead muscle makes a Q wave".
// ---------------------------------------------------------------------------
// In opposite pairs on the two side walls (s and 1 − s face opposite ways),
// each drawn straight across the wall, so a pair cancels exactly. The cup is
// open at the base, so an arrow at the apex would have nothing facing it;
// the chapter's argument is about opposite walls.
export const DEP_ARROWS_AT = [0.14, 0.24, 0.34, 0.66, 0.76, 0.86];

// Depolarisation arrow across a side wall at s, from inside to outside.
function acrossWall(parent, cup, s, cls, len = 18) {
  const [x, y] = cup.at(s, 0.5);
  const a = cup.apex + (s < 0.5 ? 90 : -90);
  const [dx, dy] = [Math.cos(rad(a)) * len, Math.sin(rad(a)) * len];
  arrowLine(parent, [x - dx / 2, y - dy / 2], [x + dx / 2, y + dy / 2], cls, 7);
  return [dx, dy];
}
// Dead patch on the lower (inferior) wall, centred where it faces III and
// covering every arrow on that side.
export const DEAD_SEGMENT = [0.1, 0.44];

// Lead III for the inset traces: an old inferior infarct from the simulator,
// and the normal beat.
export function qWaveTraces() {
  const p = INJURY_PRESETS.inferior;
  const f = injuryFindings(injuryVector(p.frontal, p.tilt, p.mag), 'old');
  const normal = sampleBeat(NORMAL_BEAT);
  return {
    t: f.samples.t,
    old: traceFor(f.samples, leadDir('III')),
    normal: traceFor(normal, leadDir('III')),
    marks: f.samples.marks,
    qWave: f.qWave,
  };
}

function insetTrace(svg, [x, y], { w = 104, ht = 58, t, v, ref, marks, label, qMark = false }) {
  const t0 = marks.qOn - 0.03;
  const t1 = marks.qOn + 0.15;
  const idx = t.map((s, i) => [s, i]).filter(([s]) => s >= t0 && s <= t1).map(([, i]) => i);
  const vals = idx.flatMap((i) => [v[i], ref ? ref[i] : 0]);
  const top = Math.max(0.3, ...vals);
  const bot = Math.min(-0.3, ...vals);
  const X = (s) => x + ((s - t0) / (t1 - t0)) * w;
  const Y = (mv) => y + 6 + ((top - mv) / (top - bot)) * (ht - 12);
  const g = el('g', { class: 'dga-inset' }, svg);
  el('rect', { x: f1(x), y: f1(y), width: w, height: ht, rx: 3, class: 'dga-paper' }, g);
  line(g, [x, Y(0)], [x + w, Y(0)], 'dga-baseline');
  const path = (arr, cls) =>
    el('path', { d: 'M' + idx.map((i) => `${f1(X(t[i]))},${f1(Y(arr[i]))}`).join('L'), class: cls }, g);
  if (ref) path(ref, 'dga-ref');
  path(v, 'dga-trace');
  text(g, x + 1, y - 4, label, 'dga-inset-label', 'start');
  if (qMark) {
    // The deepest point in the first 30 ms of the QRS.
    let k = idx[0];
    for (const i of idx) if (t[i] <= marks.qOn + 0.03 && v[i] < v[k]) k = i;
    text(g, X(t[k]) - 5, Y(v[k]) + 2, 'Q', 'dga-q', 'end', true);
  }
  return g;
}

export function qWaveDiagram(root) {
  const { panels, finish } = figure(
    root,
    'dga-qwave',
    'The ventricle at the very start of the QRS. Amber arrows: depolarisation spreading from the inner wall outward. The traces are lead III from the simulator.',
  );
  const W = 340;
  const H = 330;
  const mid = [176, 158];
  const Rc = 118;
  const tr = qWaveTraces();
  const make = (title, label) => {
    const p = panel(panels, { title, w: W, ht: H, label });
    const c0 = [mid[0] - CUP_MID * Math.cos(rad(APEX_DIR)), mid[1] - CUP_MID * Math.sin(rad(APEX_DIR))];
    const cup = cupGeometry(c0[0], c0[1]);
    el('circle', { cx: mid[0], cy: mid[1], r: Rc, class: 'dga-rim faint' }, p.svg);
    return { ...p, cup };
  };
  const camIII = (svg, finding) => {
    const a = FRONTAL_LEADS.III;
    const pos = pol(mid[0], mid[1], Rc, a);
    cameraMark(svg, pos, 'III', { at: 'left' }).setAttribute('data-angle', a);
    return pos;
  };
  const sumOf = (arrows) => arrows.reduce(([x, y], [dx, dy]) => [x + dx, y + dy], [0, 0]);

  // (a) Normal.
  {
    const { box, svg, cup } = make(
      '(a) Normal',
      'Left ventricle at the start of the QRS. Small depolarisation vectors in every part of the wall point outward, and opposite walls largely cancel each other. ' +
        'Lead III, below, records a QRS that starts upward.',
    );
    drawCup(svg, cup);
    const arrows = DEP_ARROWS_AT.map((s) => acrossWall(svg, cup, s, 'vec dga-dep-arrow'));
    const [sx, sy] = sumOf(arrows);
    svg.setAttribute('data-net', f1(Math.hypot(sx, sy))); // zero: the pairs cancel
    // Outside the open base, where there is room for the words.
    const c = cup.P(0, -cup.base - 22);
    text(svg, c[0] - 12, c[1], 'largely cancel', 'dga-net-label', 'middle', true);
    const pos = camIII(svg);
    insetTrace(svg, [pos[0] + 22, pos[1] - 10], { t: tr.t, v: tr.normal, marks: NORMAL_BEAT.marks, label: 'III, normal' });
    text(svg, 6, 15, "← patient's right", 'dga-side', 'start');
    text(svg, W - 6, 15, "patient's left →", 'dga-side', 'end');
    note(box, 'Every wall depolarises from the inside out. Vectors in opposite walls point in opposite directions, so each wall cancels much of the wall facing it.');
  }

  // (b) With dead muscle.
  {
    const { box, svg, cup } = make(
      '(b) Dead muscle in one wall',
      'Left ventricle with a patch of dead muscle, shown grey, in the wall facing lead III. The dead muscle makes no vector, so the vector from the ' +
        'opposite wall is unopposed and the net initial vector points away from the dead patch. Lead III, facing the patch, records a QRS that starts ' +
        'downward: a Q wave.',
    );
    const shade = drawCup(svg, cup);
    el('path', { d: cup.region(...DEAD_SEGMENT), class: 'dga-dead' }, shade);
    const live = DEP_ARROWS_AT.filter((s) => s < DEAD_SEGMENT[0] || s > DEAD_SEGMENT[1]);
    const arrows = live.map((s) => acrossWall(svg, cup, s, 'vec dga-dep-arrow'));
    const [sx, sy] = sumOf(arrows);
    const netDir = (Math.atan2(sy, sx) * 180) / Math.PI;
    const c = cup.P(0, 40);
    const tip = pol(c[0], c[1], 72, netDir);
    arrowLine(svg, c, tip, 'vec dga-net-arrow', 12).setAttribute('data-angle', f1(netDir));
    el('circle', { cx: f1(c[0]), cy: f1(c[1]), r: 3, class: 'origin' }, svg);
    text(svg, tip[0] + 6, tip[1] - 14, ['net initial', 'vector'], 'dga-net-label', 'start');
    const sMid = (DEAD_SEGMENT[0] + DEAD_SEGMENT[1]) / 2;
    const dp = cup.at(sMid, 0.5);
    line(svg, [dp[0] - 36, dp[1] + 26], dp, 'dga-leader');
    text(svg, dp[0] - 38, dp[1] + 34, ['dead muscle:', 'no vector'], 'dga-dead-label', 'end');
    const pos = camIII(svg);
    insetTrace(svg, [pos[0] + 22, pos[1] - 10], {
      t: tr.t,
      v: tr.old,
      ref: tr.normal,
      marks: tr.marks,
      label: 'III, old infarct',
      qMark: true,
    });
    text(svg, W - 6, 15, "patient's left →", 'dga-side', 'end');
    note(
      box,
      'The dead patch makes no vector, so the opposite wall is unopposed: the net initial vector points away from the dead muscle. III faces the patch and sees the QRS start downward, a Q wave. (Grey line: the normal beat.)',
    );
  }
  finish();
}
