# Blender (headless) build of assets/torso.glb from BodyParts3D parts.
# blender --background --factory-startup --python build.py -- <raw obj dir> <work dir> <out.glb> [preview]
import bpy, bmesh, sys, os, json, subprocess
import numpy as np
from mathutils import Matrix, Vector
TOOLS = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, TOOLS)
from objio import load_obj
argv = sys.argv[sys.argv.index('--') + 1:]
RAW, WORK, OUT = argv[0], argv[1], argv[2]
PREVIEW = len(argv) > 3 and argv[3] == 'preview'
S = 105.0          # mm per scene unit
Z_LO = 960.0       # crop of internal parts (mm), as the shell

for o in list(bpy.data.objects): bpy.data.objects.remove(o)
INDEX = {}
for l in open(os.path.join(TOOLS, 'index.tsv'), encoding='utf-8'):
    f = l.rstrip('\n').split('\t'); INDEX[f[0]] = f[2]

def mesh_obj(name, arrays):
    Vs, Fs, off = [], [], 0
    for V, F in arrays:
        Vs.append(V); Fs.append(F + off); off += len(V)
    V = np.vstack(Vs); F = np.vstack(Fs)
    me = bpy.data.meshes.new(name)
    me.from_pydata(V.tolist(), [], F.tolist())
    me.validate(); me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.01)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    return ob

def parts(fjs):
    return [load_obj(os.path.join(RAW, fj + '.obj')) for fj in fjs]

def apply_mods(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data; ob.modifiers.clear(); ob.data = me; bpy.data.meshes.remove(old)

def tris(ob): return sum(len(p.vertices) - 2 for p in ob.data.polygons)

def decimate(ob, target):
    n = tris(ob)
    if n <= target: return
    m = ob.modifiers.new('dec', 'DECIMATE'); m.ratio = target / n
    m.use_collapse_triangulate = True
    apply_mods(ob)

def inflate(ob, d, voxel=1.0, smooth=6):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bm.normal_update()
    for v in bm.verts: v.co += v.normal * d
    bm.to_mesh(ob.data); bm.free()
    m = ob.modifiers.new('rem', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = voxel
    s = ob.modifiers.new('sm', 'SMOOTH'); s.factor = 0.6; s.iterations = smooth
    apply_mods(ob)

def crop_below(ob, z):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, z), plane_no=(0, 0, 1), clear_inner=True)
    bm.to_mesh(ob.data); bm.free()

def remesh_smooth(ob, voxel, smooth=2):
    m = ob.modifiers.new('rem', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = voxel
    if smooth:
        s = ob.modifiers.new('sm', 'SMOOTH'); s.factor = 0.5; s.iterations = smooth
    apply_mods(ob)

def material(name, rgba):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = rgba
    b.inputs['Roughness'].default_value = 0.6
    m.diffuse_color = rgba
    return m

RIBS = 'FJ3228 FJ3229 FJ3230 FJ3231 FJ3232 FJ3233 FJ3234 FJ3235 FJ3236 FJ3225 FJ3226 FJ3227 FJ3334 FJ3336 FJ3338 FJ3340 FJ3342 FJ3344 FJ3346 FJ3347 FJ3348 FJ3330 FJ3331 FJ3332'.split()
CART = 'FJ3239 FJ3242 FJ3245 FJ3248 FJ3251 FJ3254 FJ3255 FJ3333 FJ3335 FJ3337 FJ3339 FJ3341 FJ3343 FJ3345'.split()
STERNUM = 'FJ3290 FJ3178 FJ3153'.split()
CLAV = 'FJ3237 FJ3362'.split()
SPINE = 'FJ3158 FJ3160 FJ3163 FJ3166 FJ3169 FJ3171 FJ3173 FJ3174 FJ3175 FJ3154 FJ3155 FJ3156'.split()
COR = [k for k, n in INDEX.items() if ('coronary artery' in n.lower() or n == 'Right conus artery')]
BONE = (0.91, 0.87, 0.78, 1); CART_C = (0.80, 0.86, 0.88, 1)

objs = {}
# skin: the rebuilt shell (mm)
objs['skin'] = mesh_obj('skin', [load_obj(os.path.join(WORK, 'shell.obj'))])
# skeleton: each rib decimated on its own so none is starved
def group(name, fjs, per, mat, **kw):
    pieces = []
    for fj in fjs:
        ob = mesh_obj(name + '_' + fj, parts([fj]))
        if kw.get('remesh'): remesh_smooth(ob, kw['remesh'], kw.get('smooth', 1))
        decimate(ob, per)
        pieces.append(ob)
    # join
    bm = bmesh.new()
    for ob in pieces:
        tmp = ob.data.copy(); bm.from_mesh(tmp); bpy.data.meshes.remove(tmp)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for ob in pieces:
        m = ob.data; bpy.data.objects.remove(ob); bpy.data.meshes.remove(m)
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    ob.data.materials.append(mat)
    objs[name] = ob
    return ob
group('ribs', RIBS, 1100, material('bone', BONE))
group('costal_cartilage', CART, 260, material('cartilage', CART_C))
group('sternum', STERNUM, 900, material('bone', BONE))
group('clavicles', CLAV, 600, material('bone', BONE))
group('spine', SPINE, 500, material('bone', BONE))
# heart: ventricles exist only as cavities in BodyParts3D, so their outer surface is approximated by
# inflating each cavity by a typical wall thickness; the atria have real wall meshes.
lv = mesh_obj('heart_lv', parts(['FJ2422'])); inflate(lv, 9.0); decimate(lv, 3500)
rv = mesh_obj('heart_rv', parts(['FJ2423'])); inflate(rv, 3.5); decimate(rv, 3500)
la = mesh_obj('heart_la', parts(['FJ2438'])); remesh_smooth(la, 1.2, 3); decimate(la, 2500)
ra = mesh_obj('heart_ra', parts(['FJ2439'])); remesh_smooth(ra, 1.2, 3); decimate(ra, 2500)
for ob, c in ((lv, (0.75, 0.22, 0.2, 1)), (rv, (0.85, 0.42, 0.38, 1)), (la, (0.86, 0.55, 0.5, 1)), (ra, (0.88, 0.6, 0.55, 1))):
    ob.data.materials.append(material(ob.name, c)); objs[ob.name] = ob
group('coronary_arteries', COR, 160, material('coronary', (0.8, 0.1, 0.1, 1)))
ao = mesh_obj('aorta', parts(['FJ3413', 'FJ3411', 'FJ3427'])); crop_below(ao, Z_LO); remesh_smooth(ao, 1.5, 2); decimate(ao, 2500)
pa = mesh_obj('pulmonary_trunk', parts(['FJ2966', 'FJ3019', 'FJ2924'])); remesh_smooth(pa, 1.5, 2); decimate(pa, 2000)
sv = mesh_obj('superior_vena_cava', parts(['FJ3645'])); decimate(sv, 500)
iv = mesh_obj('inferior_vena_cava', parts(['FJ3441'])); crop_below(iv, 1150.0); decimate(iv, 400)
for ob, c in ((ao, (0.78, 0.2, 0.2, 1)), (pa, (0.4, 0.5, 0.78, 1)), (sv, (0.38, 0.45, 0.72, 1)), (iv, (0.38, 0.45, 0.72, 1))):
    ob.data.materials.append(material(ob.name, c)); objs[ob.name] = ob
objs['skin'].data.materials.append(material('skin', (0.91, 0.72, 0.59, 1)))

# heart centre: centre of the bounding box of the four chambers (mm)
pts = np.vstack([np.array([v.co[:] for v in o.data.vertices]) for o in (lv, rv, la, ra)])
C = (pts.min(0) + pts.max(0)) / 2
print('HEART CENTRE mm', C.round(2), 'extent', (pts.max(0) - pts.min(0)).round(1))
subprocess.run([sys.executable if 'python' in os.path.basename(sys.executable).lower() else 'python', '-I',
                os.path.join(TOOLS, 'electrodes.py'), RAW, WORK, *map(str, C), str(S)], check=True)
lm = json.load(open(os.path.join(WORK, 'landmarks.json')))

M = Matrix.Scale(1 / S, 4) @ Matrix.Translation(Vector(-C))
total = 0
for name, ob in objs.items():
    ob.data.transform(M)
    ob.data.name = name
    ob.data.shade_smooth()
    ob.data.update()
    n = tris(ob); total += n
    print('%-22s %6d tris' % (name, n))
print('TOTAL TRIS', total)
bpy.context.scene['ecg'] = json.dumps({'electrodes': {k: {'pos': v['pos'], 'normal': v['normal']} for k, v in lm['electrodes'].items()},
                                       'section': lm['section'], 'mmPerUnit': S,
                                       'credit': 'BodyParts3D, (c) The Database Center for Life Science, CC BY 4.0'})

if PREVIEW:
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'MATERIAL'
    sc.display.shading.show_xray = True; sc.display.shading.xray_alpha = 0.6
    sc.render.resolution_x = 900; sc.render.resolution_y = 1000
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 5.4
    for tag, loc, rot in (('front', (0, -10, -0.3), (np.pi/2, 0, 0)), ('side', (10, 0, -0.3), (np.pi/2, 0, np.pi/2))):
        cam.location = loc; cam.rotation_euler = rot
        sc.render.filepath = os.path.join(WORK, 'preview_%s.png' % tag)
        bpy.ops.render.render(write_still=True)
    # skeleton-only views
    objs['skin'].hide_render = True
    for tag, loc, rot in (('front_inner', (0, -10, -0.3), (np.pi/2, 0, 0)), ('side_inner', (10, 0, -0.3), (np.pi/2, 0, np.pi/2))):
        cam.location = loc; cam.rotation_euler = rot
        sc.render.filepath = os.path.join(WORK, 'preview_%s.png' % tag)
        bpy.ops.render.render(write_still=True)
    objs['skin'].hide_render = False
    # electrode check: spheres at the sites, heart and vessels hidden
    for n, e in lm['electrodes'].items():
        x, y, z = e['pos']
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.045, location=(x, -z, y))
        bpy.context.active_object.data.materials.append(material('electrode', (0.1, 0.2, 0.9, 1)))
        bpy.context.active_object.name = 'electrode_' + n
    for k, o in objs.items():
        if k.startswith('heart') or k in ('aorta', 'pulmonary_trunk', 'superior_vena_cava', 'inferior_vena_cava', 'coronary_arteries', 'skin', 'spine'): o.hide_render = True
    sc.display.shading.show_xray = False
    cam.data.ortho_scale = 2.2
    for tag, loc, rot in (('electrodes_front', (0.3, -10, -0.35), (np.pi/2, 0, 0)), ('electrodes_oblique', (7, -7, -0.35), (np.pi/2, 0, np.pi/4))):
        cam.location = loc; cam.rotation_euler = rot
        sc.render.filepath = os.path.join(WORK, 'preview_%s.png' % tag)
        bpy.ops.render.render(write_still=True)
    for o in list(bpy.data.objects):
        if o.name.startswith('electrode_'): bpy.data.objects.remove(o)
    for o in objs.values(): o.hide_render = False

bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=True,
                          export_extras=True, export_normals=True, export_texcoords=False,
                          export_materials='EXPORT', use_selection=False, export_cameras=False, export_lights=False)
print('WROTE', OUT, os.path.getsize(OUT))
