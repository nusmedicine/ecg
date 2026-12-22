# Chest electrode sites from the ribs, costal cartilages, sternum and clavicles; projected onto the shell.
# usage: python -I electrodes.py <raw obj dir> <work dir> cx cy cz scale
import sys, os, json, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from objio import load_obj
raw, work = sys.argv[1], sys.argv[2]
C = np.array([float(x) for x in sys.argv[3:6]]); S = float(sys.argv[6])
L = lambda f: load_obj(raw + '/%s.obj' % f)[0]
RIB_L = 'FJ3228 FJ3229 FJ3230 FJ3231 FJ3232 FJ3233 FJ3234 FJ3235 FJ3236'.split()
RIB_R = 'FJ3334 FJ3336 FJ3338 FJ3340 FJ3342 FJ3344 FJ3346 FJ3347 FJ3348'.split()
CC_L = 'FJ3239 FJ3242 FJ3245 FJ3248 FJ3251 FJ3254 FJ3255'.split()
CC_R = 'FJ3333 FJ3335 FJ3337 FJ3339 FJ3341 FJ3343 FJ3345'.split()
lev_L = [np.vstack([L(RIB_L[k])] + ([L(CC_L[k])] if k < 7 else [])) for k in range(9)]
lev_R = [np.vstack([L(RIB_R[k])] + ([L(CC_R[k])] if k < 7 else [])) for k in range(9)]
stern = L('FJ3178'); clavL = L('FJ3237'); clavR = L('FJ3362')
sh = np.load(work + '/shell.npz'); zs, r, yc, th = sh['zs'], sh['r'], sh['yc'], sh['th']
NT = len(th)
def row(z):
    i = np.clip(np.searchsorted(zs, z) - 1, 0, len(zs) - 2); u = (z - zs[i]) / (zs[i+1] - zs[i])
    return (1-u)*r[i] + u*r[i+1], (1-u)*yc[i] + u*yc[i+1]
def sect(z):
    rr, y0 = row(z); return np.stack([rr*np.cos(th), y0 + rr*np.sin(th)], 1)
def front_at_x(x, z):
    P = sect(z)
    best = None
    for j in range(NT):
        a, b = P[j], P[(j+1) % NT]
        if (a[0]-x)*(b[0]-x) <= 0 and a[0] != b[0]:
            t = (x-a[0])/(b[0]-a[0]); y = a[1]+t*(b[1]-a[1])
            if best is None or y < best: best = y
    return np.array([x, best, z])
def normal_at(p):
    # outward normal from the shell rows (finite differences)
    e = 1.0
    P0 = sect(p[2]); j = np.argmin(np.hypot(P0[:,0]-p[0], P0[:,1]-p[1]))
    t = P0[(j+1) % NT] - P0[(j-1) % NT]
    n2 = np.array([t[1], -t[0]]); n2 /= np.linalg.norm(n2)
    # vertical slope
    def rad_at(z):
        rr, y0 = row(z); ang = np.arctan2(p[1]-y0, p[0]); jj = (ang % (2*np.pi)) / (2*np.pi) * NT
        k = int(jj) % NT; u = jj - int(jj); return (1-u)*rr[k] + u*rr[(k+1) % NT]
    dr = (rad_at(p[2]+3) - rad_at(p[2]-3)) / 6
    n = np.array([n2[0], n2[1], -dr]); return n / np.linalg.norm(n)
def zrange(level, x0, side):
    v = level[(np.abs(level[:, 0] - x0) < 4) & (level[:, 1] < -120)]
    return v[:, 2].min(), v[:, 2].max()
def ics(levels, k, x0):
    """z of intercostal space below rib/cartilage k (1-based) at x0"""
    lo_k, _ = zrange(levels[k-1], x0, 0); _, hi_n = zrange(levels[k], x0, 0)
    return (lo_k + hi_n) / 2, lo_k - hi_n
out = {}
# sternal edges at the 4th space
z = 1205
for _ in range(3):
    sv = stern[np.abs(stern[:, 2] - z) < 6]
    eL = sv[:, 0].max(); eR = sv[:, 0].min()
    zL, gL = ics(lev_L, 4, eL + 6); zR, gR = ics(lev_R, 4, eR - 6)
    z = (zL + zR) / 2
print('sternal edges %.1f %.1f  4th ICS z L %.1f (gap %.1f) R %.1f (gap %.1f)' % (eL, eR, zL, gL, zR, gR))
out['V1'] = front_at_x(eR - 4, zR)
out['V2'] = front_at_x(eL + 4, zL)
mclL = (clavL[:, 0].min() + clavL[:, 0].max()) / 2
z4, g4 = ics(lev_L, 5, mclL)
print('MCL x %.1f, 5th ICS z %.1f (gap %.1f)' % (mclL, z4, g4))
out['V4'] = front_at_x(mclL, z4)
P = sect(z4)
left = np.where(P[:, 0] > 0)[0]
j6 = left[np.argmax(P[left, 0])]
out['V6'] = np.array([P[j6, 0], P[j6, 1], z4])
# V5: midway along the skin between V4 and V6
j4 = np.argmin(np.hypot(P[:, 0]-out['V4'][0], P[:, 1]-out['V4'][1]))
step = 1 if (j6 - j4) % NT < NT/2 else -1
path = [j4]
while path[-1] != j6: path.append((path[-1] + step) % NT)
seg = np.hypot(*np.diff(P[path], axis=0).T); cum = np.concatenate([[0], np.cumsum(seg)])
k = np.searchsorted(cum, cum[-1] / 2); out['V5'] = np.array([P[path[k], 0], P[path[k], 1], z4])
m = (out['V2'] + out['V4']) / 2
out['V3'] = front_at_x(m[0], m[2])
res = {}
for n in ['V1', 'V2', 'V3', 'V4', 'V5', 'V6']:
    p = out[n]; nn = normal_at(p)
    q = (p - C) / S   # scene units, BP3D axes
    scene = [q[0], q[2], -q[1]]   # three.js: X left, Y up, Z front
    ns = [nn[0], nn[2], -nn[1]]
    ang = np.degrees(np.arctan2(scene[2], scene[0]))
    res[n] = {'mm': p.round(1).tolist(), 'pos': np.round(scene, 4).tolist(), 'normal': np.round(ns, 4).tolist()}
    print('%s mm %s scene %s horiz-angle %.0f deg, dist %.2f' % (n, p.round(1), np.round(scene, 3), ang, np.hypot(scene[0], scene[2])))
# horizontal section at heart level (scene y = 0), as radii from the heart axis at 96 angles (engine angle: x left, z front)
P = sect(C[2])
sec = []
for k in range(96):
    a = 2*np.pi*k/96; d = np.array([np.cos(a), -np.sin(a)])  # engine z(front) = -bp y
    o = C[:2]; best = None
    for j in range(NT):
        A, B = P[j], P[(j+1) % NT]; e = B - A
        den = d[0]*e[1]-d[1]*e[0]
        if abs(den) < 1e-12: continue
        w = A - o; t = (w[0]*e[1]-w[1]*e[0])/den; u = (w[0]*d[1]-w[1]*d[0])/den
        if t > 0 and 0 <= u <= 1: best = t if best is None else min(best, t)
    sec.append(round(best / S, 4))
json.dump({'electrodes': res, 'section': sec, 'centre_mm': C.tolist(), 'mm_per_unit': S}, open(work + '/landmarks.json', 'w'), indent=1)
