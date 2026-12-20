// Chapter 2 island: the normal beat, stepped through one stage at a time.

import { NORMAL_BEAT } from './engine.js';
import { beatExplorer } from './explorer.js';

// Each step jumps the player to a moment in the beat. Times are taken from
// the beat's own marks, so they stay right if the normal beat is retuned.
const STEPS = [
  {
    label: 'Atria',
    at: (m) => m.pOn + 0.05,
    text:
      'The <strong>SA node</strong>, high in the right atrium, has fired, and the wave is spreading through both atria, ' +
      "right first and then left. It travels down and to the patient's left, so the arrow points toward lead II: " +
      'the P wave is upright in II and inverted in aVR. The arrow is small because the atria have little muscle.',
  },
  {
    label: 'AV node',
    at: (m) => m.pOn + 0.125,
    text:
      'The signal has reached the <strong>AV node</strong> and is held there for about 0.1 s before it runs on ' +
      'down the bundle of His. The atria have finished and the node and bundle are too small to make an arrow, ' +
      'so there is no arrow and every lead shows a flat PR segment. The delay gives the ventricles time to fill ' +
      'before they contract.',
  },
  {
    label: 'Septum',
    at: (m) => m.qNode + 0.013,
    text:
      'The bundle branches have delivered the signal, and the left bundle fires the <strong>septum</strong> first, ' +
      "so it depolarises from its left side to its right. The small arrow points to the patient's right and forward. " +
      'V1 shows a small upward r; I, aVL, V5 and V6 show a small downward q.',
  },
  {
    label: 'Main mass',
    at: (m) => m.qNode + 0.045,
    text:
      'Both <strong>ventricles</strong> now depolarise, from the inside wall outward. The thick left ventricle ' +
      "outweighs the right, so the arrow is large and points to the patient's left, down and slightly backward. " +
      'This makes the tall R in II, V5 and V6, the deep S in V1 and V2, and the negative QRS in aVR.',
  },
  {
    label: 'Base',
    at: (m) => m.qNode + 0.078,
    text:
      'The last muscle to depolarise is near the <strong>base</strong> of the ventricles, at the top of the heart. ' +
      "The small arrow points up and backward (and a little to the patient's right). It adds a small s at the end " +
      'of the QRS in I, II, V5 and V6.',
  },
  {
    label: 'ST segment',
    at: (m) => m.qNode + 0.15,
    text:
      'All the ventricular muscle is now depolarised and sits at the same voltage. In the picture both ventricles ' +
      'are in the pale "depolarised" colour, but no wavefront is moving through them. With no difference between ' +
      'one region and another there is no arrow. Every lead is flat and level with the baseline: this is the ' +
      '<strong>ST segment</strong>.',
  },
  {
    label: 'T wave',
    at: (m) => m.qNode + 0.28,
    text:
      'The ventricles <strong>repolarise</strong>, in roughly the reverse order to the one they depolarised in. ' +
      'Repolarisation is the electrical opposite of depolarisation, so the two reversals cancel and the arrow points ' +
      'about the same way as the main QRS arrow. The T wave is upright wherever the QRS is upright (I, II, V5, V6) ' +
      'and inverted in aVR.',
  },
];

export function normalBeatIsland(root) {
  return beatExplorer(root, { beat: NORMAL_BEAT, heart: true, steps: STEPS });
}
