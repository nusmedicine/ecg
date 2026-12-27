import sys, json, xml.etree.ElementTree as ET
sys.path.insert(0, '.')
from svgp import parse, tf, matrix, apply, pts
NS = '{http://www.w3.org/2000/svg}'
src = sys.argv[1]
root = ET.parse(src).getroot()
out = {}
def mul(A, B):
    a, b, c, d, e, f = A; A2, B2, C2, D2, E2, F2 = B
    return (a * A2 + c * B2, b * A2 + d * B2, a * C2 + c * D2, b * C2 + d * D2, a * E2 + c * F2 + e, b * E2 + d * F2 + f)
def walk(n, M, layer):
    M = mul(M, matrix(n.get('transform')))
    lab = n.get('{http://www.inkscape.org/namespaces/inkscape}label') or layer
    tag = n.tag.replace(NS, '')
    if tag == 'path' and n.get('d'):
        subs = tf(parse(n.get('d')), lambda p: apply(M, p))
        st = n.get('style') or ''
        out[n.get('id')] = {'layer': lab, 'style': st, 'subs': subs}
    if tag in ('defs', 'metadata', 'text'): return
    for c in n: walk(c, M, lab if tag == 'g' else layer)
walk(root, (1, 0, 0, 1, 0, 0), '')
json.dump(out, open('wap.json', 'w'))
for k, v in out.items():
    P = pts(v['subs'], 4)
    xs = [p[0] for p in P]; ys = [p[1] for p in P]
    print(f"{k:24s} {v['layer'][:10]:10s} x {min(xs):6.0f}..{max(xs):6.0f} y {min(ys):6.0f}..{max(ys):6.0f} nsub {len(v['subs'])}")
