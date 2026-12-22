// Chapter 2 island: the normal beat, stepped through one stage at a time.

import { NORMAL_BEAT } from './engine.js';
import { beatExplorer } from './explorer.js';

// The heart starts still ("Show contraction" unticked) so the reader first
// follows the electrical wave; the steps that mention the valves say so.
// Each step jumps the player to a moment in the beat. Times are taken from
// the beat's own marks, so they stay right if the normal beat is retuned.
// `text` is for the figure with the tick box; `still` (electrical only, no
// box) and `moving` (contraction always shown) replace it where the words
// about the box would be wrong.
const STEPS = [
  {
    label: 'Atria',
    at: (m) => m.pOn + 0.05,
    text:
      'The <strong>SA node</strong>, high in the right atrium, has fired, and the wave is spreading through both atria, ' +
      "right first and then left. It travels down and to the patient's left, so the vector points toward lead II: " +
      'the P wave is upright in II and inverted in aVR. The vector is small because the atria have little muscle.',
  },
  {
    label: 'AV node',
    at: (m) => m.pOn + 0.125,
    text:
      'The signal has reached the <strong>AV node</strong> and is held there for about 0.1 s before it runs on ' +
      'down the bundle of His. The atria have finished and the node and bundle are too small to make a vector, ' +
      'so there is no vector and every lead shows a flat PR segment. Meanwhile the atria, activated a moment ago, ' +
      'are contracting and push a last top-up of blood through the open tricuspid and mitral valves (tick ' +
      '<strong>Show contraction</strong> to see them squeeze). The pause lets the ventricles take it in before ' +
      'they contract.',
    still:
      'The signal has reached the <strong>AV node</strong> and is held there for about 0.1 s before it runs on ' +
      'down the bundle of His. The atria have finished and the node and bundle are too small to make a vector, ' +
      'so there is no vector and every lead shows a flat PR segment.',
    moving:
      'The signal has reached the <strong>AV node</strong> and is held there for about 0.1 s before it runs on ' +
      'down the bundle of His. The atria have finished and the node and bundle are too small to make a vector, ' +
      'so there is no vector and every lead shows a flat PR segment. Meanwhile the atria, activated a moment ago, ' +
      'are contracting: in the picture they squeeze and push a last top-up of blood through the open tricuspid ' +
      'and mitral valves. The pause lets the ventricles take it in before they contract.',
  },
  {
    label: 'Septum',
    at: (m) => m.qNode + 0.013,
    text:
      'The bundle branches have delivered the signal, and the left bundle fires the <strong>septum</strong> first, ' +
      "so it depolarises from its left side to its right. The small vector points to the patient's right and forward. " +
      'V1 shows a small upward r; I, aVL, V5 and V6 show a small downward q.',
  },
  {
    label: 'Main mass',
    at: (m) => m.qNode + 0.045,
    text:
      'Both <strong>ventricles</strong> now depolarise, from the inside wall outward. The thick left ventricle ' +
      "outweighs the right, so the vector is large and points to the patient's left, down and slightly backward. " +
      'This makes the tall R in II, V5 and V6, the deep S in V1 and V2, and the negative QRS in aVR.',
  },
  {
    label: 'Base',
    at: (m) => m.qNode + 0.078,
    text:
      'The last muscle to depolarise is near the <strong>base</strong> of the ventricles, at the top of the heart. ' +
      "The small vector points up and backward (and a little to the patient's right). It adds a small s at the end " +
      'of the QRS in I, II, V5 and V6. Muscle starts to shorten a few hundredths of a second after the wave ' +
      'reaches it, so the ventricles are only now beginning to squeeze: the tricuspid and mitral valves have just ' +
      'snapped shut, and for a moment all four valves are closed. Tick <strong>Show contraction</strong> to see ' +
      'the valves.',
    still:
      'The last muscle to depolarise is near the <strong>base</strong> of the ventricles, at the top of the heart. ' +
      "The small vector points up and backward (and a little to the patient's right). It adds a small s at the end " +
      'of the QRS in I, II, V5 and V6.',
    moving:
      'The last muscle to depolarise is near the <strong>base</strong> of the ventricles, at the top of the heart. ' +
      "The small vector points up and backward (and a little to the patient's right). It adds a small s at the end " +
      'of the QRS in I, II, V5 and V6. Muscle starts to shorten a few hundredths of a second after the wave ' +
      'reaches it, so the ventricles are only now beginning to squeeze: the tricuspid and mitral valves have just ' +
      'snapped shut, and for a moment all four valves are closed.',
  },
  {
    label: 'ST segment',
    at: (m) => m.qNode + 0.15,
    text:
      'All the ventricular muscle is now depolarised and sits at the same voltage. In the picture both ventricles ' +
      'are in the pale "depolarised" colour, but no wavefront is moving through them. With no difference between ' +
      'one region and another there is no vector. Every lead is flat and level with the baseline: this is the ' +
      '<strong>ST segment</strong>. Mechanically this is the busy part of the beat: the ventricles are contracted, ' +
      'the pulmonary and aortic valves are open, and blood is being ejected (tick <strong>Show contraction</strong> ' +
      'to see it).',
    still:
      'All the ventricular muscle is now depolarised and sits at the same voltage. In the picture both ventricles ' +
      'are in the pale "depolarised" colour, but no wavefront is moving through them. With no difference between ' +
      'one region and another there is no vector. Every lead is flat and level with the baseline: this is the ' +
      '<strong>ST segment</strong>.',
    moving:
      'All the ventricular muscle is now depolarised and sits at the same voltage. In the picture both ventricles ' +
      'are in the pale "depolarised" colour, but no wavefront is moving through them. With no difference between ' +
      'one region and another there is no vector. Every lead is flat and level with the baseline: this is the ' +
      '<strong>ST segment</strong>. Mechanically this is the busy part of the beat: the ventricles are contracted, ' +
      'the pulmonary and aortic valves are open, and blood is being ejected.',
  },
  {
    label: 'T wave',
    at: (m) => m.tPeak,
    text:
      'The ventricles <strong>repolarise</strong>, in roughly the reverse order to the one they depolarised in. ' +
      'Repolarisation is the electrical opposite of depolarisation, so the two reversals cancel and the vector points ' +
      'about the same way as the main QRS vector. In this model the T wave is upright wherever the QRS is upright ' +
      '(I, II, V5, V6) and inverted in aVR; real ECGs differ in a few leads. Blood is still being ejected through ' +
      'most of the T wave. The muscle relaxes as the blue front passes through it, and by the end of the T wave the ' +
      'pulmonary and aortic valves have shut; shortly after, the tricuspid and mitral valves open and the ' +
      'ventricles refill. With <strong>Show contraction</strong> ticked, the picture shows this.',
    still:
      'The ventricles <strong>repolarise</strong>, in roughly the reverse order to the one they depolarised in. ' +
      'Repolarisation is the electrical opposite of depolarisation, so the two reversals cancel and the vector points ' +
      'about the same way as the main QRS vector. In this model the T wave is upright wherever the QRS is upright ' +
      '(I, II, V5, V6) and inverted in aVR; real ECGs differ in a few leads.',
    moving:
      'The ventricles <strong>repolarise</strong>, in roughly the reverse order to the one they depolarised in. ' +
      'Repolarisation is the electrical opposite of depolarisation, so the two reversals cancel and the vector points ' +
      'about the same way as the main QRS vector. In this model the T wave is upright wherever the QRS is upright ' +
      '(I, II, V5, V6) and inverted in aVR; real ECGs differ in a few leads. Blood is still being ejected through ' +
      'most of the T wave. The muscle relaxes as the blue front passes through it, and by the end of the T wave the ' +
      'pulmonary and aortic valves have shut; shortly after, the tricuspid and mitral valves open and the ' +
      'ventricles refill.',
  },
];

// Options: contraction
//   undefined: as always, a "Show contraction" box, unticked at first
//   false    : electrical only: no box, the heart stays still, no pump line
//   true     : contraction always shown: no box, the pump line always there
export function normalBeatIsland(root, { contraction } = {}) {
  const fixed = contraction === true || contraction === false;
  const steps = fixed ? STEPS.map((s) => ({ ...s, text: (contraction ? s.moving : s.still) ?? s.text })) : STEPS;
  const api = beatExplorer(root, { beat: NORMAL_BEAT, heart: true, steps, contraction: !!contraction });
  if (fixed) {
    // The box belongs to the explorer: hide it (display: none also takes it
    // out of the accessibility tree) and leave its state as set.
    const box = findBy(root, (n) => n.classList && n.classList.contains('heart-motion'));
    if (box) {
      box.hidden = true;
      box.style.display = 'none';
    }
  }
  return api;
}

function findBy(node, test) {
  for (const c of node.children || []) {
    if (test(c)) return c;
    const f = findBy(c, test);
    if (f) return f;
  }
  return null;
}
