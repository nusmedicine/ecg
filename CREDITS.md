# Credits

## 3D body model

The anatomical body in the 3D torso figures (chapters 1 and 6, file
`assets/torso.glb`) is adapted from BodyParts3D:

> BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International

- Source: BodyParts3D (version 4.0), Database Center for Life Science (DBCLS),
  <https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html>, PART-OF
  tree, polygon mesh with 99% polygon reduction (`partof_BP3D_4.0_obj_99.zip`).
- Licence: Creative Commons Attribution 4.0 International,
  <https://creativecommons.org/licenses/by/4.0/>; terms of use at
  <https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html>.
- Changes made: the skin was rebuilt as a single smooth surface from the
  hips to the neck with the arms removed and the shoulders and the side of
  the chest under the arms reshaped; the ventricles, which BodyParts3D
  provides only as their cavities, were given an approximate wall by
  enlarging each cavity (left by 9 mm, right by 3.5 mm); all parts were
  simplified, merged into named groups, moved so the heart's centre is at
  the origin, scaled, and compressed. The chest electrode sites were
  computed from the model's ribs, costal cartilages, sternum and clavicles.

Parts used (FMA concept names): skin; first to twelfth ribs and first to
seventh costal cartilages, both sides; manubrium, body of sternum and
xiphoid process; both clavicles; first to twelfth thoracic vertebrae;
cavities of the left and right ventricles; walls of the left and right
atria; the right and left coronary arteries and their branches; ascending
aorta, arch of aorta and descending aorta; pulmonary trunk and right and
left pulmonary arteries; superior vena cava and the upper part of the
inferior vena cava.

## Cut-open heart drawing

The cut-open heart in the two-dimensional figures (file `js/heart-shapes.js`)
is adapted from "Diagram of the human heart (cropped)" by Wapcaplet, Wikimedia
Commons
(<https://commons.wikimedia.org/wiki/File:Diagram_of_the_human_heart_(cropped).svg>),
licensed under CC BY-SA 3.0 (<https://creativecommons.org/licenses/by-sa/3.0/>).

- Adaptation: Kenneth Ban, NUS Medicine. The adapted drawing is available
  under the same licence.
- Changes made: the outlines were kept and recoloured; the labels, arrows,
  pericardium, shading and coronary openings were left out; the wall of the
  right ventricle was thinned; the cusps of the aortic and pulmonary valves
  were redrawn; the conduction system, the activation shading and the beating
  motion were added.
- The scripts and the unchanged source file are in `tools/heart-shapes/`.

## Software

- three.js (r160), including GLTFLoader, OrbitControls, MarchingCubes and
  BufferGeometryUtils, © three.js authors, MIT License
  (`js/vendor/three/LICENSE`).
- meshoptimizer decoder (`js/vendor/three/meshopt_decoder.module.js`),
  © Arseny Kapoulkine, MIT License.
