# Heart shapes generator

Scripts that built `js/heart-shapes.js`, the outlines of the cut-open heart,
from the Wikimedia Commons diagram kept in this folder. They are kept for
rebuilding the shapes and are not used by the book.

## Source

`Diagram_of_the_human_heart_(cropped).svg` by Wapcaplet, Wikimedia Commons
(<https://commons.wikimedia.org/wiki/File:Diagram_of_the_human_heart_(cropped).svg>),
licensed under CC BY-SA 3.0
(<https://creativecommons.org/licenses/by-sa/3.0/>). The file here is an
unchanged copy. `js/heart-shapes.js` is an adaptation of it by Kenneth Ban, NUS Medicine,
and is available under the same licence; see `credits.qmd` for the list of changes.

## Rebuilding

Run both steps from this folder, with Python 3 (standard library only):

```
python extract.py "Diagram_of_the_human_heart_(cropped).svg"
python gen.py ../../js/heart-shapes.js
```

- `extract.py` reads every path of the diagram, applies its transforms and
  writes `wap.json` (an intermediate file, not tracked in git).
- `gen.py` carries the paths into the coordinate frame of `js/heart.js`,
  thins the wall of the right ventricle, and writes the shapes file.
- `frame.py` holds the scale, tilt and shift between the diagram and
  `js/heart.js`; `svgp.py` parses and transforms SVG path data.

Do not edit `js/heart-shapes.js` by hand; change `gen.py` and rerun.
