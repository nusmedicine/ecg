# Index BodyParts3D OBJ headers: file, concept, name, bounds, nverts, nfaces -> TSV
import sys, os, re
src, out = sys.argv[1], sys.argv[2]
rows = []
for fn in sorted(os.listdir(src)):
    if not fn.endswith('.obj'): continue
    meta = {}; nv = nf = 0
    with open(os.path.join(src, fn), encoding='utf-8', errors='replace') as f:
        for line in f:
            if line.startswith('#'):
                m = re.match(r'#\s*([^:]+?)\s*:\s*(.*)', line)
                if m: meta[m.group(1)] = m.group(2).strip()
            elif line.startswith('v '): nv += 1
            elif line.startswith('f '): nf += 1
    rows.append((fn[:-4], meta.get('Concept ID',''), meta.get('English name',''), meta.get('Bounds(mm)',''), nv, nf))
with open(out, 'w', encoding='utf-8') as f:
    for r in rows: f.write('\t'.join(map(str, r)) + '\n')
print(len(rows))
