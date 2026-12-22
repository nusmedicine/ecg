# Build a smooth torso shell (arms removed, single outer surface) from the BodyParts3D skin.
# usage: python -I shell.py <raw obj dir> <out dir> [z_lo z_hi z_sh]
import sys, os, json, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from objio import load_obj, save_obj, section, ray_hits
from scipy.ndimage import gaussian_filter1d
raw, out = sys.argv[1], sys.argv[2]
z_lo, z_hi, z_sh = [float(x) for x in (sys.argv[3:6] if len(sys.argv) > 5 else (960, 1402, 1300))]
NT, DZ = 240, 3.0
V, F = load_obj(raw + '/FJ2810.obj')
RIBS = 'FJ3225 FJ3226 FJ3227 FJ3228 FJ3229 FJ3230 FJ3231 FJ3232 FJ3233 FJ3234 FJ3235 FJ3236 FJ3330 FJ3331 FJ3332 FJ3334 FJ3336 FJ3338 FJ3340 FJ3342 FJ3344 FJ3346 FJ3347 FJ3348'.split()
R = np.vstack([load_obj(raw + '/%s.obj' % f)[0] for f in RIBS])
zs = np.arange(z_lo - 30, z_hi + 30 + 1e-6, DZ)   # pad for smoothing
th = np.arange(NT) * 2 * np.pi / NT
D = np.stack([np.cos(th), np.sin(th)], 1)
# centre per slice from the outer front/back skin at x=0
yc = []
secs = []
for z in zs:
    s = section(V, F, z); secs.append(s)
    up = ray_hits(s, np.array([0., -100.]), np.array([0., -1.]))
    dn = ray_hits(s, np.array([0., -100.]), np.array([0., 1.]))
    f = -100 - (up[1] if len(up) > 1 else up[0]); b = -100 + (dn[1] if len(dn) > 1 else dn[0])
    yc.append((f + b) / 2)
yc = gaussian_filter1d(np.array(yc), 6, mode='nearest')
r = np.zeros((len(zs), NT))
for i, z in enumerate(zs):
    o = np.array([0., yc[i]])
    for j in range(NT):
        t = ray_hits(secs[i], o, D[j])
        if len(t) == 0: r[i, j] = np.nan; continue
        # outer wall of the first shell: the crossing after the first, if within 6 mm
        r[i, j] = t[1] if len(t) > 1 and t[1] - t[0] < 6 else t[0]
# fused-arm detection, marching up from the waist
valid = np.isfinite(r)
last = r[0].copy(); lastz = np.full(NT, zs[0])
for i, z in enumerate(zs):
    if z >= z_sh: break
    lim = last + 6 + 0.35 * (z - lastz)
    bad = ~(r[i] <= lim)
    valid[i] &= ~bad
    last = np.where(valid[i], r[i], last); lastz = np.where(valid[i], z, lastz)
# bridge invalid angular runs by periodic cubic Hermite in theta
def bridge(row, ok):
    if ok.all(): return row
    n = len(row); out = row.copy(); idx = np.where(ok)[0]
    for j in np.where(~ok)[0]:
        a = idx[idx < j].max() if (idx < j).any() else idx.max() - n
        b = idx[idx > j].min() if (idx > j).any() else idx.min() + n
        ra, rb = row[a % n], row[b % n]
        ma = (row[a % n] - row[(a - 2) % n]) / 2; mb = (row[(b + 2) % n] - row[b % n]) / 2
        L = b - a; u = (j - a) / L
        h00 = 2*u**3 - 3*u**2 + 1; h10 = u**3 - 2*u**2 + u; h01 = -2*u**3 + 3*u**2; h11 = u**3 - u**2
        out[j] = h00*ra + h10*L*ma + h01*rb + h11*L*mb
    return out
for i in range(len(zs)):
    r[i] = bridge(r[i], valid[i])
# rib clearance (lower bound) where bridged
for i, z in enumerate(zs):
    rz = R[np.abs(R[:, 2] - z) < 8]
    if not len(rz) or valid[i].all(): continue
    rel = rz[:, :2] - np.array([0., yc[i]])
    ang = np.mod(np.arctan2(rel[:, 1], rel[:, 0]), 2*np.pi); rad = np.hypot(rel[:, 0], rel[:, 1])
    rmax = np.zeros(NT)
    np.maximum.at(rmax, (ang / (2*np.pi) * NT).astype(int) % NT, rad)
    rmax = np.maximum(rmax, np.maximum(np.roll(rmax, 1), np.roll(rmax, -1)))
    need = rmax + 22
    r[i] = np.where(~valid[i], np.maximum(r[i], need), r[i])
# blend the shoulder ledge, then smooth
lat = (~valid).any(0)                       # columns that were bridged somewhere
lat = gaussian_filter1d(lat.astype(float), 3, mode='wrap')
wz = np.exp(-((zs - z_sh + 10) / 28.0) ** 2)
r_big = gaussian_filter1d(r, 6, axis=0, mode='nearest')     # ~18 mm in z
r = r + (wz[:, None] * lat[None, :]) * (r_big - r)
r = gaussian_filter1d(r, 2.2, axis=0, mode='nearest')      # ~6.6 mm in z
r = gaussian_filter1d(r, 1.5, axis=1, mode='wrap')         # ~2.2 deg in theta
keep = (zs >= z_lo - 1e-6) & (zs <= z_hi + 1e-6)
zs, r, ycz = zs[keep], r[keep], yc[keep]
nz = len(zs)
P = np.zeros((nz, NT, 3))
P[:, :, 0] = r * D[None, :, 0]; P[:, :, 1] = ycz[:, None] + r * D[None, :, 1]; P[:, :, 2] = zs[:, None]
Vs = P.reshape(-1, 3)
Fs = []
for i in range(nz - 1):
    for j in range(NT):
        a = i*NT + j; b = i*NT + (j+1) % NT; c = (i+1)*NT + j; d = (i+1)*NT + (j+1) % NT
        Fs += [[a, b, d], [a, d, c]]   # outward with z up, theta ccw seen from above
save_obj(out + '/shell.obj', Vs, np.array(Fs))
np.savez(out + '/shell.npz', zs=zs, r=r, yc=ycz, th=th)
print('shell', Vs.shape, len(Fs), 'fused rows', int((~valid).any(1).sum()))
