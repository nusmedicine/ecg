// Chapter 6: a transmural infarct evolving, shown in all twelve leads.
// The beat for each wall and stage is built by ch6.js (the same presets and
// the same engine call as the stage control in the injury explorer).

import { LEADS_12, NORMAL_BEAT, sampleBeat } from './engine.js';
import { el, h, leadGrid, choice } from './widgets.js';
import { INJURY_PRESETS, injuryVector, injuryFindings } from './ch6.js';

const WALLS = ['anterior', 'lateral', 'inferior', 'posterior'];
const STAGES = [
  ['acute', 'Acute'],
  ['evolving', 'Evolving'],
  ['old', 'Old'],
];

// The leads that face each wall (the chapter's territory table). No
// standard lead faces the back wall; V1 to V3 see it from the far side.
const FACING = {
  anterior: ['V1', 'V2', 'V3', 'V4'],
  lateral: ['I', 'aVL', 'V5', 'V6'],
  inferior: ['II', 'III', 'aVF'],
  posterior: [],
};
const FAR_SIDE = { posterior: ['V1', 'V2', 'V3'] };
// The lead shown enlarged when a wall is chosen.
const SHOW_FIRST = { anterior: 'V2', lateral: 'aVL', inferior: 'III', posterior: 'V2' };

// One sentence per stage, as in the chapter's table.
const STAGE_TEXT = {
  acute: 'Acute (minutes to hours): ST elevation and a tall T wave in the leads facing the infarct.',
  evolving:
    'Evolving (hours to days): a Q wave appears, the ST elevation settles and the T wave inverts in the leads facing the infarct.',
  old: 'Old (weeks onward): the Q wave remains, the ST segment is level and the T wave may recover.',
};
// The back wall is seen only from the far side, so every change is upside down.
const POSTERIOR_TEXT = {
  acute: 'Acute (minutes to hours): V1 to V3 see the back wall from the far side, so they show ST depression.',
  evolving:
    'Evolving (hours to days): seen from the far side, the new Q wave shows in V1 to V3 as a taller R wave and the inverted T wave as a taller upright T wave, while the ST depression settles.',
  old: 'Old (weeks onward): the ST segment is level, and the taller R wave in V1 to V3 (the Q wave seen from the far side) remains.',
};

const listLeads = (leads) => (leads.length > 1 ? `${leads.slice(0, -1).join(', ')} and ${leads[leads.length - 1]}` : leads[0]);

export function infarctStagesIsland(root) {
  root.classList.add('ecg-island');
  const st = { wall: 'anterior', stage: 'acute' };

  const controls = h('div', { className: 'ecg-controls' }, root);
  choice(
    controls,
    'Wall',
    WALLS.map((k) => [k, INJURY_PRESETS[k].label]),
    st.wall,
    (v) => {
      st.wall = v;
      draw();
      grid.highlight(SHOW_FIRST[v]);
    },
  );
  choice(controls, 'Stage', STAGES, st.stage, (v) => {
    st.stage = v;
    draw();
  });

  const readout = h('p', { className: 'ecg-readout ch6s-text' }, root);
  readout.setAttribute('aria-live', 'polite');
  const facing = h('p', { className: 'ch6s-facing' }, root);

  const grid = leadGrid(root, { fixed: true, onPick: (n) => grid.highlight(n), zoom: { lead: SHOW_FIRST[st.wall] } });
  grid.setRef(sampleBeat(NORMAL_BEAT));
  // A word in the corner of each strip that faces the wall (or, for the back
  // wall, sees it from the far side), so the marking is not colour alone.
  const tags = {};
  for (const n of LEADS_12) {
    tags[n] = el('text', { x: 194, y: 15, 'text-anchor': 'end', class: 'ch6s-tag' }, grid.traces[n].svg);
  }

  const cache = {};
  function findings(wall, stage) {
    const key = `${wall}:${stage}`;
    if (!cache[key]) {
      const p = INJURY_PRESETS[wall];
      cache[key] = injuryFindings(injuryVector(p.frontal, p.tilt, p.mag), stage);
    }
    return cache[key];
  }

  function draw() {
    const f = findings(st.wall, st.stage);
    grid.set(f.samples);
    const face = FACING[st.wall];
    const far = FAR_SIDE[st.wall] || [];
    const wallName = INJURY_PRESETS[st.wall].label.toLowerCase();
    for (const n of LEADS_12) {
      const svg = grid.traces[n].svg;
      const isFace = face.includes(n);
      const isFar = far.includes(n);
      svg.classList.toggle('ch6s-face', isFace);
      svg.classList.toggle('ch6s-far', isFar);
      tags[n].textContent = isFace ? 'faces' : isFar ? 'far side' : '';
      const note = isFace ? `, faces the ${wallName} wall` : isFar ? `, sees the ${wallName} wall from the far side` : '';
      svg.setAttribute('aria-label', `Highlight lead ${n}${note}`);
    }
    readout.textContent = (st.wall === 'posterior' ? POSTERIOR_TEXT : STAGE_TEXT)[st.stage];
    facing.textContent = face.length
      ? `Leads facing the ${wallName} wall (marked “faces”): ${listLeads(face)}.`
      : `No standard lead faces the ${wallName} wall. ${listLeads(far)} (marked “far side”) see it from the opposite side.`;
  }

  draw();
  return { controls, grid, state: () => ({ ...st }) };
}
