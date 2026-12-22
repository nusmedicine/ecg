import numpy as np
def load_obj(fn):
    V=[]; F=[]
    with open(fn, encoding='utf-8', errors='replace') as f:
        for l in f:
            if l.startswith('v '): V.append([float(t) for t in l.split()[1:4]])
            elif l.startswith('f '):
                idx=[int(t.split('/')[0]) for t in l.split()[1:]]
                for k in range(1,len(idx)-1): F.append([idx[0],idx[k],idx[k+1]])
    V=np.array(V); F=np.array(F)-1
    return V,F
def save_obj(fn,V,F):
    with open(fn,'w') as f:
        for v in V: f.write('v %.4f %.4f %.4f\n'%tuple(v))
        for t in F: f.write('f %d %d %d\n'%tuple(t+1))
def section(V,F,z):
    """Segments (n,2,2) of the plane z cut through triangle mesh."""
    P=V[F]; d=P[:,:,2]-z
    s=np.sign(d); s[s==0]=1
    m=~((s[:,0]==s[:,1])&(s[:,1]==s[:,2]))
    P=P[m]; d=d[m]; out=[]
    for a,b in ((0,1),(1,2),(2,0)):
        da,db=d[:,a],d[:,b]
        c=(np.sign(da)!=np.sign(db))&(da!=db)
        t=np.where(c, da/np.where(c,da-db,1),0)
        pt=P[:,a,:2]+t[:,None]*(P[:,b,:2]-P[:,a,:2])
        out.append((c,pt))
    segs=[]
    cs=np.stack([o[0] for o in out],1); pts=np.stack([o[1] for o in out],1)
    for i in range(len(P)):
        q=pts[i][cs[i]]
        if len(q)>=2: segs.append(q[:2])
    return np.array(segs).reshape(-1,2,2)
def ray_hits(segs,o,d):
    """distances t>0 along ray o+t d hitting segments"""
    A=segs[:,0]; B=segs[:,1]; e=B-A
    den=d[0]*e[:,1]-d[1]*e[:,0]
    ok=np.abs(den)>1e-12
    w=A-o
    t=(w[:,0]*e[:,1]-w[:,1]*e[:,0])/np.where(ok,den,1)
    u=(w[:,0]*d[1]-w[:,1]*d[0])/np.where(ok,den,1)
    m=ok&(t>0)&(u>=0)&(u<=1)
    return np.sort(t[m])
