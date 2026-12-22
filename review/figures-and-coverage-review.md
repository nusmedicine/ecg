# Review: diagrams, image sources and essential omissions

Nothing in the book has been changed. This file proposes changes, with
mock-ups, for you to accept or reject. Part 2 (image sources) is at the end.

## Part 1. Sections that would gain from a diagram

I counted words, table rows and figures in every section. A section is listed
here if it runs long without a figure, or if a table holds something that is
really a picture. Each has a verdict.

| # | Chapter and section | Now | Proposed figure | Verdict |
|---|---|---|---|---|
| D1 | 4, P wave, P–QRS relation and QRS width | 421 words, five-row table, no figure | Five origins side by side: a small heart with the starting point marked, and the lead II beat it produces | **Do.** This is your second difficulty, and the table asks the reader to imagine five traces |
| D2 | 4, AV block | 307 words, table, figure only by choosing rhythms one at a time | The four blocks stacked on one time axis with their ladder diagrams, PR intervals bracketed, dropped P waves marked | **Do.** The forms differ only by comparison, and the selector shows one at a time |
| D3 | 5, ST segment and T wave in bundle branch block | 148 words, no figure | Three beats: left bundle branch block as expected, left bundle branch block with ST in the same direction as the QRS, right bundle branch block | **Do.** "Opposite to the main direction of the QRS" is hard to hold in words |
| D4 | 7, the whole chapter | 1,230 words, one table, no figure before the trainer | One twelve-lead ECG with seven numbered callouts showing where each step looks, and a small decision tree for a wide QRS | **Do.** The method chapter is the only one with no explanatory figure |
| D5 | 6, How much elevation counts | 110 words of numbers, no figure | One enlarged beat with the baseline, the end of the QRS, and a 1 mm calliper; thresholds for V2–V3 as a small bar | **Do.** It is a measuring instruction |
| D6 | 1, The cardiac vector | 138 words, no figure | A strip of muscle half depolarised, with the vector drawn from the depolarised part to the rest; then the same on a heart | **Do.** The book's central definition has no picture of its own |
| D7 | 5, Tachycardia in WPW (last paragraph) | The dangerous rhythm is described in words only | A strip of atrial fibrillation conducted down the pathway beside ordinary atrial fibrillation | **Do**, with part 3 |
| D8 | 2, How the ECG relates to contraction | 321 words, six-row table | A timing chart: ECG on top, bars for each valve open or shut, ventricular pressure below | **Worth doing, lower priority.** The interactive already shows it; the chart shows the whole beat at once |
| D9 | 4, Escape rhythms | Three-row table | The conduction system figure from chapter 2 with the three rates written on it | **Small, do if cheap.** Reuses an existing figure |
| D10 | 6, The posterior infarct | 118 words | V1–V3 as recorded, and the same traces flipped to show what V7–V9 see | **Optional.** The 3D figure already makes the point |
| D11 | 3, What axis deviation means | 147 words | Three small hearts: thick wall, late wall, dead wall, each with the axis shifted | **Optional** |
| D12 | 2, What each wave is | 493 words, seven-row table | A row of seven hearts with vectors | **Skip.** The step-through figure directly above already does this |
| D13 | Background, direction words; 1, twelve leads table; 3, quick method table | Short tables | none | **Skip.** They are look-up tables and each sits beside a figure |

### Mock-ups

**D1. Where the beat starts, and what lead II shows** (replaces nothing; sits above the table)

```
  Sinus node      Low atrium     Atria, fibrillating   AV junction      Ventricle
  [heart, dot     [heart, dot    [heart, many dots     [heart, dot      [heart, dot
   top right       low in         in atria]             at AV node]      in ventricle]
   atrium]         atrium]

   _/\_|\_/\_     _\/_|\_/\_     ~~~~|\_/\~~~~~        ____|\_/\_       _____/\  __
       |              |              |                     |                 /  \/
   P upright      P inverted     no P, wavering        P hidden or      wide QRS,
   PR normal      PR >= 120      baseline; irregular   just before/     no P in front
   narrow QRS     narrow QRS     narrow QRS            after; narrow
```

Each heart is the small cutaway already used in chapter 4, with arrows showing
which way the atria and ventricles are activated. Selecting a column highlights
its row in the table.

**D2. The four AV blocks on one time axis**

```
First-degree     P--QRS    P--QRS    P--QRS    P--QRS      |--| PR long, the same each beat
  ladder          \_ \      \_ \      \_ \      \_ \
Mobitz type I    P-QRS   P--QRS   P---QRS   P  .     P-QRS   |-| |--| |---|  then one P alone
  ladder          \ \     \_ \     \__ \     \x       \ \
Mobitz type II   P-QRS   P-QRS    P  .      P-QRS   P-QRS    |-| |-| same PR, then one P alone
  ladder          \ \     \ \      \x        \ \     \ \
Complete         P   P QRS  P    P   QRS P    P   P QRS      P and QRS each regular, unrelated
  ladder          \x  \x     \x   \x      \x   \x  \x  ^ escape beat starts below
```

Blocked P waves are circled; PR intervals are drawn as brackets so the
lengthening in type I can be seen without measuring.

**D3. ST direction in bundle branch block**

```
  LBBB, expected            LBBB, not expected         RBBB
  (V1: QRS down, ST up)     (V5: QRS up, ST up)        (V1: rSR', T down, ST level)

        __                        /\ ___                   /\
   \   /                         /  \                    _/  \   __
    \_/     ST opposite         /         ST same       /\    \_/   ST on the
            to QRS: secondary                side as              baseline: read
                                QRS: suggests infarct              ST as usual
```

**D4. Where each step looks** (chapter 7, after the steps table)

```
 +-------------------------------------------------------------+
 | I      aVR      V1 (5)     V4          (1) rate: R to R      |
 | II (2) aVL      V2         V5          (2) rhythm: P in II   |
 | III    aVF (3)  V3  (6)    V6          (3) axis: I and aVF   |
 | II rhythm strip ___(1)__(4)_________   (4) PR  (5) QRS width |
 +-------------------------------------------------------------+  (6) ST and T in every lead
                                                                  (7) one explanation

 Wide QRS (step 5)
   short PR, slurred start ............ pre-excitation
   P in front, abnormal end ........... bundle branch block -> look at V1
   no P in front ....................... ventricular origin; if fast, treat as VT
```

**D5. Measuring ST elevation**

```
        R
        /\
       /  \        ________ ST    } 2 mm above the baseline
 _P___/    \      /
            \    /  <- measure here, where the QRS ends
 baseline ---\--/-----------------  (the line before the P wave)
              S
 Counts if: 1 mm in two neighbouring leads; V2-V3 need more (table of three thresholds)
```

**D6. The cardiac vector**

```
  depolarised   |  not yet depolarised        whole heart at one instant
  ############  |  ..................          [heart: shaded region spreading,
  ############ ===>  ................           one arrow = sum of all the fronts]
  ############  |  ..................
   wavefront; vector points the way it travels
```

## Part 3. What the book leaves out, and what should not be left out

The test I applied: could a reader who has finished the book look at a
life-threatening ECG and not know it is abnormal? Where the answer is yes, the
topic is listed as essential.

| Topic | In the book now | Why it matters | Verdict | Where |
|---|---|---|---|---|
| Ventricular fibrillation | **Not mentioned anywhere** | The rhythm of cardiac arrest | **Essential** | Chapter 4, after ventricular tachycardia |
| Hyperkalaemia | One sentence in chapter 7 | Kills; the ECG is often the first clue; follows a fixed sequence | **Essential** | New chapter |
| Long QT and torsades de pointes | QTc limits in chapter 2; no reason given | Causes sudden death; often drug-induced and preventable | **Essential** | New chapter; torsades strip in chapter 4 |
| Pre-excited atrial fibrillation | Text in chapter 5, no trace | Wrong drug can kill | **Essential: add the trace** (D7) | Chapter 5 |
| T-wave signs of a blocked artery without ST elevation (tall early T waves; deep T inversion in V2–V3 after pain has settled) | Left out | These patients are sent home if only ST elevation is looked for | **Essential** | Chapter 6, new short section |
| Causes of ST elevation other than infarction (early repolarisation, hypertrophy, pericarditis, old aneurysm, Brugada) | Pericarditis only | Step 6 of the method cannot be used safely without them | **Essential, as a comparison** | Chapter 6, replacing "When the ST rule does not apply" with a figure and table |
| Brugada pattern | Named in the preface only | Sudden death in young adults; more common in South-East Asia | **Essential, short** | New chapter |
| Atrial flutter and regular narrow tachycardia (SVT) | Left out | Common; a reader who knows atrial fibrillation will meet these next | **Should include** | Chapter 4; the re-entry loop from chapter 5 already explains them |
| Left ventricular hypertrophy | Left out | Very common; changes the ST segment; follows directly from the vector idea (more muscle, longer vector) | **Should include** | New chapter |
| Right heart strain and pulmonary embolism | One clause in chapter 3 | The ECG is usually unhelpful, and the reader should know that | **Short note** | New chapter |
| Paced rhythm | Left out | Common on wards; looks like left bundle branch block | **Short note** | New chapter |
| Block in two of the three fascicles | Left out | With fainting, it warns of complete block | **Short note** | Chapter 5 |
| Low potassium, calcium, digoxin, hypothermia, tricyclic overdose | Left out | Less often decisive | **One table, no more** | New chapter |
| Atrial enlargement, ECGs in children, rules for VT against SVT with a blocked branch | Left out | Not life-threatening to miss at this level | **Leave out** | |

### Where to put it: three options

**Option A. Fold everything into chapters 4 to 6.** No new chapter. Chapters 4
and 6 are already the two longest and would grow by about a third.
Hyperkalaemia, long QT and hypertrophy have no natural home.

**Option B. One new chapter holding all of it.** Keeps the existing chapters as
they are. But ventricular fibrillation would be taught away from ventricular
tachycardia, and the ST look-alikes away from ST elevation.

**Option C (recommended). Put each topic where its mechanism is taught, and add
one new chapter for the rest.**

- Chapter 4 gains atrial flutter, regular narrow tachycardia, ventricular
  fibrillation and torsades de pointes.
- Chapter 5 gains the pre-excited atrial fibrillation trace and a note on
  two-fascicle block.
- Chapter 6 gains the T-wave signs and the ST look-alike comparison.
- A new chapter 7, "Other patterns to recognise", covers potassium, the QT
  interval, hypertrophy and strain, Brugada pattern and pacing. The reading
  method becomes chapter 8 and can then test all of it.
- Chapter 8 gains a table of findings that need help at once.

### Mock-up: new chapter 7 outline

```
7  Other patterns to recognise
   7.1 Potassium
       High potassium: tall narrow T -> flat P, long PR -> wide QRS -> sine wave   [figure: four stages]
       Low potassium: flat T, U wave                                                [one trace]
   7.2 The QT interval
       What lengthens it (drugs, low potassium, inherited); torsades de pointes     [figure: QT measured; link to ch 4 strip]
   7.3 Thick ventricles
       Left: tall R in V5-V6, deep S in V1, ST and T opposite to QRS                [simulator: wall-thickness slider]
       Right ventricle under strain; what the ECG does and does not show in
       pulmonary embolism
   7.4 Brugada pattern                                                              [drawn V1-V2 traces]
   7.5 Paced rhythm                                                                 [strip with spikes]
   7.6 Other effects in one table (calcium, digoxin, cold, tricyclic overdose)
   7.7 Practice questions
   Summary
```

### Mock-up: sample text, section 7.1

> ## Potassium
>
> The resting voltage of a heart cell depends on potassium. When the potassium
> level in the blood rises, cells repolarise faster and conduct more slowly.
> The ECG changes in a fixed order as the level climbs.
>
> | Stage | What you see | Why |
> |---|---|---|
> | 1 | Tall, narrow, pointed T waves | Repolarisation is faster |
> | 2 | P waves flatten and the PR interval lengthens | The atria conduct poorly |
> | 3 | The QRS complex widens | The ventricles conduct poorly |
> | 4 | QRS and T merge into a smooth wave | Conduction is failing; cardiac arrest is close |
>
> A wide QRS complex with tall, pointed T waves is high potassium until a blood
> test shows otherwise. It needs help at once.

### Mock-up: chapter 4 addition after ventricular tachycardia

> ## Ventricular fibrillation
>
> In ventricular fibrillation the ventricles are activated chaotically, as the
> atria are in atrial fibrillation. There are no QRS complexes, only an
> irregular wavering line. The ventricles do not pump, and the patient has no
> pulse. This is cardiac arrest. Check the patient first: a loose electrode
> produces a similar trace in someone who is awake and talking.

### Mock-up: chapter 8 table of findings that need help at once

| Finding | Possible meaning | Chapter |
|---|---|---|
| No QRS complexes, wavering line, no pulse | Ventricular fibrillation | 4 |
| Fast, regular, wide | Ventricular tachycardia | 4 |
| Fast, irregular, wide, shape varying | Atrial fibrillation with an accessory pathway | 5 |
| P waves and QRS complexes unrelated, slow | Complete heart block | 4 |
| ST elevation in the leads of one wall | Acute infarct | 6 |
| ST depression in V1–V3 with tall R waves | Posterior infarct | 6 |
| Wide QRS with tall pointed T waves | High potassium | 7 |
| Very long QT interval | Risk of torsades de pointes | 7 |

### What the simulator can and cannot draw

The simulator uses one vector for the whole heart. It can produce high
potassium (T height, QRS width), a long QT interval, thick ventricles (a longer
vector), atrial flutter, regular narrow tachycardia, ventricular fibrillation
and torsades. It cannot produce shapes that appear in only one or two chest
leads, so Brugada pattern and the V2–V3 T-wave signs would be drawn traces, like
the QRS naming figure, and labelled as drawings.

## Part 2. Standard image libraries and 3D models as templates

Licences were read on each source's own page on 22 December 2026 unless marked
"not verified".

### What our figures are, and what limits the choice

The heart in this book is one piece of geometry (`js/heart.js`). It beats,
shades as it activates, and is reused by the wiring, territories, anatomy and
coronary figures. A library picture cannot be dropped in, because it would not
move. A library picture can be used as a reference for redrawing our outline
with better proportions. The 3D torso is built from formulae, with no ribs and
a simplified heart, so a real model could replace it directly.

### 2D sources

| Source | Useful cardiac art | Licence | Usable here? |
|---|---|---|---|
| NIH BioArt Source | "Human Heart" (entry 228), vector, with valves and coronary arteries | Public domain for that entry; licence varies by entry | **Yes.** No conditions. Best reference for the heart outline |
| Servier Medical Art | Large heart and vessel set, cutaways | CC BY 4.0 | **Yes**, with one credit line. Vectors come inside PowerPoint files |
| Wikimedia Commons, Häggström chest leads | Torso with V1–V6 | CC0 | **Yes.** Best check for our electrode figure |
| Wikimedia Commons, heart cutaway (Wapcaplet), conduction system (Madhero88), coronary arteries (Lynch) | True SVG files | CC BY-SA | As reference only. A traced copy would have to carry the same share-alike licence |
| OpenStax Anatomy and Physiology | Conduction system, lead placement | First edition CC BY 3.0 (on Commons); second edition is now non-commercial share-alike | First-edition copies only |
| Blausen gallery | Rendered cutaway heart | CC BY 3.0 | Reference only; not vector |
| BioRender | Large icon set | Free plan forbids publication; paid academic plan allows it but forbids using icons outside its editor | **No.** Not suitable as a template for a public book |
| SciDraw, Bioicons, Reactome, TogoTV | Little or no cardiac anatomy found | Mostly CC BY; three not verified | Not useful here |

### 3D sources

| Source | What it has | Licence | Usable here? |
|---|---|---|---|
| BodyParts3D (DBCLS archive download) | Whole body as separate labelled parts: heart, great vessels, ribs, sternum, skin. 62 MB of OBJ files | CC BY 4.0 | **Yes.** Needs clean-up and reduction |
| Z-Anatomy | The same anatomy, already cleaned and named, as one Blender file (about 200 MB) | CC BY-SA 4.0 | Yes, but our exported model would have to be share-alike |
| Sketchfab "Normal Heart" (Chair_Digital_Anatomy, 64,000 triangles) and "Realistic Human Heart" (neshallads, 23,000) | A web-sized heart | CC BY 4.0 | Yes; needs a free account to download. Separate chambers not confirmed |
| NIH 3D | Scattered hearts for printing | Varies, several non-commercial | Not as good |
| Visible Human | Raw scans only | Public | Not a ready model |

No source has an openly licensed 3D conduction system. Ours would stay drawn
by hand.

### Options

**2D**

- **A. Leave the figures as they are.**
- **B (recommended). Redraw the heart outline in `heart.js` against the NIH
  BioArt public-domain heart**, as a proportion reference, not a tracing: a
  rounder right atrium, a clearer aortic arch and pulmonary trunk, real
  coronary courses. One change improves every heart figure. Check the
  electrode figure against the CC0 chest-leads drawing.
- **C. Use Servier pictures directly for the still figures** (anatomy,
  coronary arteries). Quicker, but those two would then look different from
  the animated heart beside them.

**3D**

- **A. Leave the formula torso.**
- **B (recommended, on an experimental branch). Build a model from
  BodyParts3D**: skin, ribs, sternum and heart, reduced to about 150,000
  triangles and 1–3 MB, loaded by the three.js already in the book. Ribs would
  let the reader see why V1 sits in the fourth space. It needs a 62 MB
  download and Blender or a command-line mesh tool on this computer. The
  current torso stays as the fallback.
- **C. Z-Anatomy.** Less clean-up, but share-alike.

Credits for anything used would go on a new "Image credits" page.
