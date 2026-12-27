# Minimal SVG path parser: returns list of subpaths, each a list of segments
# ('L', p0, p1) or ('C', p0, c1, c2, p1), absolute coordinates.
import re, math
TOK = re.compile(r'[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?')
def parse(d):
    toks = TOK.findall(d)
    i = 0; cmd = None; cur = (0.0, 0.0); start = cur; subs = []; segs = None; lastc = None
    def num():
        nonlocal i
        v = float(toks[i]); i += 1; return v
    while i < len(toks):
        t = toks[i]
        if re.match(r'[A-Za-z]', t):
            cmd = t; i += 1
            if cmd in 'Zz':
                if segs is not None and (cur != start):
                    segs.append(('L', cur, start))
                cur = start
                if segs: subs.append((segs, True)); segs = None
                lastc = None
                continue
        rel = cmd.islower(); C = cmd.upper()
        ox, oy = cur if rel else (0.0, 0.0)
        if C == 'M':
            x, y = num() + ox, num() + oy
            if segs: subs.append((segs, False))
            segs = []; cur = start = (x, y); cmd = 'l' if rel else 'L'; lastc = None
        elif C == 'L':
            x, y = num() + ox, num() + oy; segs.append(('L', cur, (x, y))); cur = (x, y); lastc = None
        elif C == 'H':
            x = num() + (cur[0] if rel else 0); segs.append(('L', cur, (x, cur[1]))); cur = (x, cur[1]); lastc = None
        elif C == 'V':
            y = num() + (cur[1] if rel else 0); segs.append(('L', cur, (cur[0], y))); cur = (cur[0], y); lastc = None
        elif C == 'C':
            c1 = (num() + ox, num() + oy); c2 = (num() + ox, num() + oy); p = (num() + ox, num() + oy)
            segs.append(('C', cur, c1, c2, p)); cur = p; lastc = c2
        elif C == 'S':
            c1 = (2 * cur[0] - lastc[0], 2 * cur[1] - lastc[1]) if lastc else cur
            c2 = (num() + ox, num() + oy); p = (num() + ox, num() + oy)
            segs.append(('C', cur, c1, c2, p)); cur = p; lastc = c2
        elif C == 'Q':
            q = (num() + ox, num() + oy); p = (num() + ox, num() + oy)
            c1 = (cur[0] + 2 / 3 * (q[0] - cur[0]), cur[1] + 2 / 3 * (q[1] - cur[1])); c2 = (p[0] + 2 / 3 * (q[0] - p[0]), p[1] + 2 / 3 * (q[1] - p[1]))
            segs.append(('C', cur, c1, c2, p)); cur = p; lastc = None
        elif C == 'A':
            rx, ry, rot, la, sw = num(), num(), num(), num(), num(); p = (num() + ox, num() + oy)
            segs.append(('L', cur, p)); cur = p; lastc = None  # arcs approximated (rare)
        else:
            raise ValueError(C)
    if segs: subs.append((segs, False))
    return subs

def tf(subs, f):
    out = []
    for segs, closed in subs:
        ns = []
        for s in segs:
            ns.append((s[0],) + tuple(f(p) for p in s[1:]))
        out.append((ns, closed))
    return out

def to_d(subs, nd=1, lines_as_c=False):
    fmt = lambda p: f"{round(p[0], nd):g},{round(p[1], nd):g}"
    parts = []
    for segs, closed in subs:
        parts.append('M ' + fmt(segs[0][1]))
        for s in segs:
            if s[0] == 'L':
                if lines_as_c:
                    a, b = s[1], s[2]
                    parts.append('C ' + fmt((a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3)) + ' ' + fmt((a[0] + 2 * (b[0] - a[0]) / 3, a[1] + 2 * (b[1] - a[1]) / 3)) + ' ' + fmt(b))
                else:
                    parts.append('L ' + fmt(s[2]))
            else:
                parts.append('C ' + ' '.join(fmt(p) for p in s[2:]))
        if closed: parts.append('Z')
    return ' '.join(parts)

def pts(subs, n=12):
    out = []
    for segs, closed in subs:
        for s in segs:
            for k in range(n):
                t = k / n
                if s[0] == 'L':
                    a, b = s[1], s[2]; out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
                else:
                    p0, c1, c2, p1 = s[1:]; u = 1 - t
                    out.append(tuple(u**3 * p0[j] + 3 * u * u * t * c1[j] + 3 * u * t * t * c2[j] + t**3 * p1[j] for j in (0, 1)))
    return out

def matrix(tr):
    # parse a transform attribute into (a,b,c,d,e,f)
    import re as _re
    M = (1, 0, 0, 1, 0, 0)
    def mul(A, B):
        a, b, c, d, e, f = A; A2, B2, C2, D2, E2, F2 = B
        return (a * A2 + c * B2, b * A2 + d * B2, a * C2 + c * D2, b * C2 + d * D2, a * E2 + c * F2 + e, b * E2 + d * F2 + f)
    for name, args in _re.findall(r'(\w+)\(([^)]*)\)', tr or ''):
        v = [float(x) for x in _re.findall(r'-?[\d.]+(?:e-?\d+)?', args)]
        if name == 'translate': T = (1, 0, 0, 1, v[0], v[1] if len(v) > 1 else 0)
        elif name == 'scale': T = (v[0], 0, 0, v[1] if len(v) > 1 else v[0], 0, 0)
        elif name == 'matrix': T = tuple(v)
        elif name == 'rotate':
            a = math.radians(v[0]); cs, sn = math.cos(a), math.sin(a)
            if len(v) == 3:
                cx, cy = v[1], v[2]
                T = (cs, sn, -sn, cs, cx - cs * cx + sn * cy, cy - sn * cx - cs * cy)
            else: T = (cs, sn, -sn, cs, 0, 0)
        M = mul(M, T)
    return M
def apply(M, p):
    a, b, c, d, e, f = M
    return (a * p[0] + c * p[1] + e, b * p[0] + d * p[1] + f)
