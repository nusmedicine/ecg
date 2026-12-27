# Generate js/heart-shapes.js from the Wapcaplet diagram (CC BY-SA 3.0):
# every path converted into heart.js's local frame by one similarity
# transform (scale, rotation, translation), curves kept, coordinates rounded
# to 0.1. One edit: the RV free wall's inner surface moved outward (smoothly)
# so that the wall is about a third as thick as the LV's.
import json, sys, math, re
sys.path.insert(0, '.')
from svgp import tf
from frame import local, S, K, TILT, CX, CY
W = json.load(open('wap.json'))
OUT = sys.argv[1]
R = lambda v: round(v + 0.0, 1)
def P(p): return f'{R(p[0]):g},{R(p[1]):g}'
def L(name): return tf(W[name]['subs'], local)

# --- curve helpers -------------------------------------------------------
def tocubic(s):
    if s[0] == 'C': return s
    a, b = s[1], s[2]
    return ('C', a, (a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3), (a[0] + 2 * (b[0] - a[0]) / 3, a[1] + 2 * (b[1] - a[1]) / 3), b)
def bez(s, t):
    p0, c1, c2, p1 = s[1:]; u = 1 - t
    return tuple(u**3 * p0[j] + 3 * u * u * t * c1[j] + 3 * u * t * t * c2[j] + t**3 * p1[j] for j in (0, 1))
def split(s, t):
    p0, c1, c2, p1 = s[1:]
    lerp = lambda a, b: (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
    a, b, c = lerp(p0, c1), lerp(c1, c2), lerp(c2, p1)
    d, e = lerp(a, b), lerp(b, c); f = lerp(d, e)
    return ('C', p0, a, d, f), ('C', f, e, c, p1)
def samp(s, n=40):
    s = tocubic(s); return [bez(s, k / n) for k in range(n + 1)]

# --- frames of the two AV rings ------------------------------------------
HINGE = {
    'tricuspid': (L('tricuspid_valve_1')[0][0][0][1], L('tricuspid_valve_2')[0][0][0][1]),  # lateral, septal
    'mitral': (L('mitral_valve_2')[0][0][0][1], L('mitral_valve_1')[0][0][0][1]),
}
def ring_frame(a, b):
    # u along the ring (from the lateral hinge toward the septum for the
    # tricuspid; for the mitral too), w toward the ventricle; origin at the
    # middle of the ring.
    ux, uy = b[0] - a[0], b[1] - a[1]; l = math.hypot(ux, uy); ux, uy = ux / l, uy / l
    wx, wy = -uy, ux
    if wy < 0: wx, wy = -wx, -wy  # w points down (toward the apex)
    o = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    return {'o': o, 'u': (ux, uy), 'w': (wx, wy), 'len': l}
FR = {k: ring_frame(*v) for k, v in HINGE.items()}
def wof(fr, p): return (p[0] - fr['o'][0]) * fr['w'][0] + (p[1] - fr['o'][1]) * fr['w'][1]
def uof(fr, p): return (p[0] - fr['o'][0]) * fr['u'][0] + (p[1] - fr['o'][1]) * fr['u'][1]
def fpt(fr, u, w): return (fr['o'][0] + u * fr['u'][0] + w * fr['w'][0], fr['o'][1] + u * fr['u'][1] + w * fr['w'][1])

# --- the myocardium ------------------------------------------------------
heart = L('heart')[0][0]
start = heart[0][1]
segs = [tocubic(s) if s[0] == 'C' else s for s in heart]
# The RV free wall: move its inner surface (segments 18 to 21, and the start
# of 22) outward, by up to 7 units, ramping in below the ring.
outer_pts = [p for i in range(1, 13) for p in samp(segs[i])]
def outward(p):
    q = min(outer_pts, key=lambda q: math.hypot(q[0] - p[0], q[1] - p[1]))
    d = math.hypot(q[0] - p[0], q[1] - p[1]) or 1
    return ((q[0] - p[0]) / d, (q[1] - p[1]) / d)
def ramp(y):
    u = max(0.0, min(1.0, (y - 9) / 20)); return u * u * (3 - 2 * u)
THIN = 7.0
def shift(p, k=1.0):
    n = outward(p); a = THIN * ramp(p[1]) * k
    return (p[0] + n[0] * a, p[1] + n[1] * a)
new = list(segs)
for i in (17, 18, 19, 20, 21):
    s = new[i]
    c1 = shift(s[2]) if i > 17 else s[2]
    new[i] = ('C', s[1], c1, shift(s[3]), shift(s[4]))
    if i + 1 <= 21: pass
# keep joins continuous: each segment starts where the last ended
for i in range(18, 23):
    s = new[i]
    new[i] = (s[0], new[i - 1][-1]) + tuple(s[2:])
s22 = new[22]
new[22] = ('C', new[21][-1], shift(s22[2], 0.6), s22[3], s22[4])
segs = new
# Tags: which map moves each segment's points (see heart.js): P the outside,
# IR the inside of the right heart, IL the inside of the left.
TAG = ['P'] * 13 + ['IR'] * 24 + ['IL'] * (len(segs) - 37)
assert len(TAG) == len(segs)

def segs_js(lst, first=None):
    # list of [cmd, tag, ...nums]
    out = []
    for cmd, tag, s in lst:
        if cmd == 'M': out.append(f"['M','{tag}',{P(s)}]")
        elif cmd == 'L': out.append(f"['L','{tag}',{P(s[2])}]")
        elif cmd == 'C': out.append(f"['C','{tag}',{P(s[2])},{P(s[3])},{P(s[4])}]")
        elif cmd == 'Z': out.append("['Z']")
    return '[' + ','.join(out) + ']'

myo = [('M', 'IL', start)] + [(s[0], TAG[i], s) for i, s in enumerate(segs) if not (s[0] == 'L' and math.hypot(s[1][0] - s[2][0], s[1][1] - s[2][1]) < 0.05)] + [('Z', '', None)]
edge_out = [('M', 'IL', start)] + [(segs[i][0], TAG[i], segs[i]) for i in range(0, 14)]
edge_in = [('M', 'IR', segs[13][2])] + [(segs[i][0], TAG[i], segs[i]) for i in range(14, len(segs)) if not (segs[i][0] == 'L' and math.hypot(segs[i][1][0] - segs[i][2][0], segs[i][1][1] - segs[i][2][1]) < 0.05)]

# The silhouette: the outside, closed across the top (under the vessels).
top_a = segs[12][-1]; top_b = segs[0][2]
outline_d = 'M ' + P(segs[0][2]) + ' ' + ' '.join('C ' + ' '.join(P(q) for q in segs[i][2:]) for i in range(1, 13)) + \
    f' C {P((top_a[0] + 14, top_a[1] + 4))} {P((-6, -86))} {P((2, -82))} C {P((14, -76))} {P((44, -70))} {P(top_b)} Z'

# --- cavities: the inside of each half, split at its ring -----------------
GAP = -1.0  # negative: each cavity reaches 1 unit past the ring line, so they overlap
def cut_chain(chain, fr, w0, side):
    # Split a chain of cubic segments where it crosses w = w0 (ring frame);
    # return the pieces as lists of segments, alternating above/below.
    pieces = [[]]
    for s in chain:
        s = tocubic(s)
        f = lambda t: wof(fr, bez(s, t)) - w0
        ts = []
        n = 60
        prev = f(0)
        for k in range(1, n + 1):
            cur = f(k / n)
            if (prev < 0) != (cur < 0):
                lo, hi = (k - 1) / n, k / n
                for _ in range(40):
                    mid = (lo + hi) / 2
                    if (f(lo) < 0) == (f(mid) < 0): lo = mid
                    else: hi = mid
                ts.append((lo + hi) / 2)
            prev = cur
        rest = s; t0 = 0.0
        for t in ts:
            a, b = split(rest, (t - t0) / (1 - t0))
            pieces[-1].append(a); pieces.append([]); rest = b; t0 = t
        pieces[-1].append(rest)
    return pieces

right = segs[14:37]  # RA wall top, down the lateral wall, RV, septum up to its top
left = segs[38:]     # from the septum top down its left face, LV, up the lateral wall, LA
if left[-1][0] == 'L': left = left[:-1]
def side_cav(chain, fr, top_close, name):
    up = cut_chain(chain, fr, -GAP, 1)    # pieces above / below w = -GAP
    dn = cut_chain(chain, fr, GAP, 1)
    return up, dn
fT, fM = FR['tricuspid'], FR['mitral']
upR = cut_chain(right, fT, -GAP, 1); dnR = cut_chain(right, fT, GAP, 1)
upL = cut_chain(left, fM, -GAP, 1); dnL = cut_chain(left, fM, GAP, 1)
print('pieces', [len(p) for p in upR], [len(p) for p in dnR], [len(p) for p in upL], [len(p) for p in dnL], file=sys.stderr)
def chain_js(pieces_list, tag, close_pts=None):
    out = []
    first = pieces_list[0][0][1]
    out.append(('M', tag, first))
    for pc in pieces_list:
        for s in pc:
            if out and math.hypot(s[1][0] - (out[-1][2][-1] if out[-1][0] == 'C' else (out[-1][2] if out[-1][0] == 'M' else out[-1][2][-1]))[0], 0) > 1e9: pass
            out.append(('C', tag, s))
    return out
def cubic_line(a, b): return ('C', a, (a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3), (a[0] + 2 * (b[0] - a[0]) / 3, a[1] + 2 * (b[1] - a[1]) / 3), b)
def assemble(pieces, tag, closers):
    # pieces: list of lists of segments, joined in order by the closers
    # (cubic segments) between them; closed at the end.
    out = [('M', tag, pieces[0][0][1])]
    for k, pc in enumerate(pieces):
        for s in pc: out.append(('C', tag, s))
        if k < len(closers) and closers[k] is not None:
            for s in closers[k]: out.append(('C', tag, s))
    out.append(('Z', '', None))
    return out
def line_join(a, b, n=3):
    # a straight run split in n so that a point map bends it
    pts_ = [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n + 1)]
    return [cubic_line(pts_[k], pts_[k + 1]) for k in range(n)]
# Right: upR = [RA top .. lateral crossing], [RV..septum crossing (below -GAP)], [septum above]
assert len(upR) == 3 and len(dnR) == 3, (len(upR), len(dnR))
ra_top_close = None
A0 = upR[2][0][1]          # on the septum, at w = -GAP
A1 = upR[2][-1][-1]        # septum top
A2 = upR[0][0][1]          # RA wall top
A3 = upR[0][-1][-1]        # lateral wall at w = -GAP
ra = assemble([upR[2], upR[0]], 'IR', [[('C', A1, (A1[0] - 10, A1[1] - 8), (A2[0] + 12, A2[1] + 2), A2)], line_join(A3, A0, 4)])
B0 = dnR[1][0][1]          # lateral wall at w = +GAP
B1 = dnR[1][-1][-1]        # septum at w = +GAP
rv = assemble([dnR[1]], 'IR', [line_join(B1, B0, 4)])
assert len(upL) == 3 and len(dnL) == 3, (len(upL), len(dnL))
C0 = upL[0][0][1]; C1 = upL[0][-1][-1]   # septum top, down to w = -GAP on the septum
C2 = upL[2][0][1]; C3 = upL[2][-1][-1]   # lateral at w = -GAP, up to the LA wall top
la = assemble([upL[0], upL[2]], 'IL', [line_join(C1, C2, 4), [('C', C3, (C3[0] - 16, C3[1] - 6), (C0[0] + 14, C0[1] + 4), C0)]])
D0 = dnL[1][0][1]; D1 = dnL[1][-1][-1]
lv = assemble([dnL[1]], 'IL', [line_join(D1, D0, 4)])

def d_of(lst):
    o = []
    for cmd, tag, s in lst:
        if cmd == 'M': o.append('M ' + P(s))
        elif cmd == 'L': o.append('L ' + P(s[2]))
        elif cmd == 'C': o.append('C ' + ' '.join(P(q) for q in s[2:]))
        else: o.append('Z')
    return ' '.join(o)

# The septum's faces, for the region boundaries: from the ring down to the
# bottom of each ventricle, papillary muscles skipped (closed straight).
def faces():
    rvf = [segs[i] for i in (28, 29)] # placeholder
    return None
# RV face: from the septal ring crossing (B1) down the septum: the reverse of
# dnR[1]'s end: segments 33,34,35 (part) and 32, then 29 (skipping the pap 30-31),
# to the bottom 28.
def rev(s): return ('C', s[4], s[3], s[2], s[1])
# find, within dnR[1], the segments belonging to the septal face
def match(seg, i): return math.hypot(seg[-1][0] - segs[i][-1][0], seg[-1][1] - segs[i][-1][1]) < 0.05
rv_tail = dnR[1]
# the last piece of dnR[1] ends at B1 on the septum (part of segment 35 or 36)
k33 = next(k for k, s in enumerate(rv_tail) if match(s, 32))
sep_rv_up = rv_tail[k33 + 1:]           # from the end of seg 32 up to B1
sep_rv = [rev(s) for s in reversed(sep_rv_up)]  # B1 down to seg 32's end
P29 = segs[28][-1]                       # end of 28: the RV's bottom, where the septum starts (29 begins here)
P32 = segs[31][-1]                       # the septal papillary muscle's upper base
sep_rv += [rev(segs[32])] if False else []
# from seg 32's end (P32b) straight to seg 29's start (bottom of RV)
P32b = segs[32][-1]
sep_rv += line_join(P32b, segs[29][1], 2)   # skip the papillary muscle (29..32)
sep_rv += [rev(segs[28])][:0]
# LV face: from D... the start of dnL[1] (septum at w=+GAP) down 39, 40, 41, skip pap 42-44, then 45, 46, 47
lv_head = dnL[1]
k41 = next(k for k, s in enumerate(lv_head) if match(s, 41))
sep_lv = lv_head[:k41 + 1] + line_join(segs[41][-1], segs[44][-1], 2) + [segs[45], segs[46], segs[47]]
SEP_RV_BOTTOM = segs[29][1]; SEP_LV_BOTTOM = segs[47][-1]
print('septum', P(sep_rv[0][1]), P(sep_rv[-1][-1]), P(sep_lv[0][1]), P(sep_lv[-1][-1]), file=sys.stderr)
def cur_js(lst): return '[' + ','.join('[' + ','.join(f'{R(v):g}' for q in s[2:] for v in q) + ']' for s in lst) + ']'

# --- leaflets, cords ------------------------------------------------------
def path_d(name):
    subs = L(name); o = []
    for segs_, closed in subs:
        o.append('M ' + P(segs_[0][1]))
        for s in segs_:
            o.append(('L ' + P(s[2])) if s[0] == 'L' else ('C ' + ' '.join(P(q) for q in s[2:])))
        if closed: o.append('Z')
    return ' '.join(o)
LEAF = {
    'tricuspid': [('tricuspid_valve_1', (280.5, 443.9)), ('tricuspid_valve_2', (283.8, 438.4))],
    'mitral': [('mitral_valve_2', (440.0, 346.7)), ('mitral_valve_1', (434.4, 348.6))],
}
leaf_js = {}
leaf_shapes = {}
for v, lst in LEAF.items():
    arr = []
    for name, tip in lst:
        d = path_d(name)
        h0 = L(name)[0][0][0][1]
        arr.append(f"{{ d: '{d}', hinge: [{P(h0)}], tip: [{P(local(tip))}] }}")
        leaf_shapes[name] = [q for s in L(name)[0][0] for q in samp(s, 10)]
    leaf_js[v] = '[' + ', '.join(arr) + ']'
# Cords: each point tied to the nearest leaflet (moves with it) or to the wall.
cords = []
leaf_index = {'tricuspid_valve_1': ('tricuspid', 0), 'tricuspid_valve_2': ('tricuspid', 1), 'mitral_valve_2': ('mitral', 0), 'mitral_valve_1': ('mitral', 1)}
for k, v in W.items():
    if not v['layer'].startswith('Tendinous'): continue
    sub = tf(v['subs'], local)[0][0]
    ptsl = [sub[0][1]] + [s[-1] for s in sub]
    # which valve: nearest leaflet overall
    best = min(leaf_shapes, key=lambda n: min(math.hypot(p[0] - q[0], p[1] - q[1]) for p in ptsl for q in leaf_shapes[n]))
    valve, li = leaf_index[best]
    out = []
    for p in ptsl:
        dl = min(math.hypot(p[0] - q[0], p[1] - q[1]) for q in leaf_shapes[best])
        out.append(f"[{P(p)},{1 if dl < 4 else 0}]")
    w = re.search(r'stroke-width:([\d.]+)', v['style']); w = float(w.group(1)) * K if w else 0.78
    cords.append(f"{{ v: '{valve}', leaf: {li}, w: {w:.2f}, pts: [{','.join(out)}] }}")

# --- other parts, drawn as they are ---------------------------------------
def art(names): return '[' + ', '.join(f"['{n}', '{path_d(n)}']" for n in names) + ']'
BACK = ['rect4838', 'inferior_vena_cava', 'pulmonary_vein_2', 'pulmonary_vein_1']
MID = ['pulmonary_artery_2', 'aorta', 'superior_vena_cava']
FRONT = ['pulmonary_artery_1']
PULM = ['path1875', 'path1858', 'path1850', 'path4737']
AORT = ['path1945', 'path1947', 'path1953', 'rect4690-7-3']
CUSP = {'pulmonary': ['pulmonary_valve_1', 'pulmonary_valve_2'], 'aortic': ['aortic_valve_1', 'aortic_valve_2']}
PATCH = {'tricuspid': ['rect4690'], 'mitral': ['rect4690-7']}
RA_DECO = ['ellipse4116', 'vena_cava_in_1', 'path1762', 'ellipse4590', 'vena_cava_in_1-0', 'path1780']
LA_DECO = ['path604']
cusp_js = {}
for v, names in CUSP.items():
    arr = []
    for n in names:
        sub = L(n)[0][0]
        h0 = sub[0][1]
        arr.append(f"{{ d: '{path_d(n)}', hinge: [{P(h0)}] }}")
    cusp_js[v] = '[' + ', '.join(arr) + ']'
def centre(names):
    ps = [q for n in names for s in L(n)[0][0] for q in samp(s, 8)]
    xs = [p[0] for p in ps]; ys = [p[1] for p in ps]
    return ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2), (max(xs) - min(xs))
pc, pw = centre(['path1875']); ac, aw = centre(['path1945'])

js = f"""// The heart picture's shapes, adapted from "Diagram of the human heart
// (cropped)" by Wapcaplet, Wikimedia Commons, CC BY-SA 3.0
// (https://commons.wikimedia.org/wiki/File:Diagram_of_the_human_heart_(cropped).svg).
// Each path is the original's, carried into heart.js's local frame (crux at
// the origin, apex down) by one scaling, rotation and shift, its curves kept
// and its coordinates rounded to 0.1. Changes: colours (set in styles.css);
// labels, arrows, shading and the pericardium left out; the inner surface of
// the right ventricle's free wall moved outward so that the wall is about a
// third as thick as the left's; the cavities and the septum's faces are cut
// from the inner edge of the muscle. Generated; do not edit by hand.

// The muscle: segments [command, map, ...points]; map P (the outside), IR
// (the inside of the right heart), IL (the inside of the left).
export const MYO = {segs_js(myo)};
// Its outer edge (from the top of the left atrial wall round to the top of
// the right atrial wall) and its inner edge (the rest).
export const EDGE_OUT = {segs_js(edge_out)};
export const EDGE_IN = {segs_js(edge_in)};
// The outline, closed across the top (where the great vessels hide it).
export const OUTLINE = '{outline_d}';
// The four cavities, cut from the muscle's inner edge along each AV ring line
// (the line through its hinges), each reaching 1 unit past it so that they overlap.
export const CAV_SEGS = {{ ra: {segs_js(ra)}, la: {segs_js(la)}, rv: {segs_js(rv)}, lv: {segs_js(lv)} }};
export const CAV = {{ ra: '{d_of(ra)}', la: '{d_of(la)}', rv: '{d_of(rv)}', lv: '{d_of(lv)}' }};
// Each septal face, from the ring down to the bottom of its ventricle
// (cubic segments, each [c1x,c1y,c2x,c2y,x,y]) and where it starts.
export const SEPT = {{
  rv: {{ from: [{P(sep_rv[0][1])}], segs: {cur_js(sep_rv)} }},
  lv: {{ from: [{P(sep_lv[0][1])}], segs: {cur_js(sep_lv)} }},
}};
// The AV rings: hinge points (lateral, septal).
export const HINGES = {{ tricuspid: [[{P(HINGE['tricuspid'][0])}], [{P(HINGE['tricuspid'][1])}]], mitral: [[{P(HINGE['mitral'][0])}], [{P(HINGE['mitral'][1])}]] }};
// Leaflets (lateral first), as drawn: open. hinge: where each turns; tip: its free end.
export const LEAFLETS = {{ tricuspid: {leaf_js['tricuspid']}, mitral: {leaf_js['mitral']} }};
// Chordae: polylines; each point [x, y, 1 if it is on the leaflet (it moves with it) else 0].
export const CORDS = [{', '.join(cords)}];
// The white patches marking each valve's opening.
export const PATCHES = {{ tricuspid: {art(PATCH['tricuspid'])}, mitral: {art(PATCH['mitral'])} }};
// Vessels and valves, [name, d]: behind the cavities; between the cavities
// and the muscle; in front.
export const BACK = {art(BACK)};
export const MID = {art(MID)};
export const FRONT = {art(FRONT)};
export const PULM_RING = {art(PULM)};
export const AORT_RING = {art(AORT)};
export const CUSPS = {{ pulmonary: {cusp_js['pulmonary']}, aortic: {cusp_js['aortic']} }};
export const OUTLET = {{ pulmonary: {{ c: [{P(pc)}], w: {R(pw):g} }}, aortic: {{ c: [{P(ac)}], w: {R(aw):g} }} }};
// The openings of the venae cavae (right atrium) and pulmonary veins (left atrium).
export const RA_DECO = {art(RA_DECO)};
export const LA_DECO = {art(LA_DECO)};
"""
open(OUT, 'w', encoding='utf-8').write(js)
print('frame', K, TILT, round(CX, 2), round(CY, 2), file=sys.stderr)
print('rings', {k: (P(v['o']), round(math.degrees(math.atan2(v['u'][1], v['u'][0])), 1), round(v['len'], 1)) for k, v in FR.items()}, file=sys.stderr)
print('outlets', P(pc), R(pw), P(ac), R(aw), file=sys.stderr)
