# Blender (headless) assembly of a turreted vehicle from separately generated hull and turret meshes,
# following docs/formats/unit-asset-contract.md.
#   blender -b --factory-startup -P bl_assemble.py -- <hull.glb> <turret.glb> <full_ref.glb> <outdir> <KEY> <length_m>
# Parts mode (PARTS_GLB=<segmentation.glb> TURRET_PARTS=13,15 BARREL_PARTS=14): the turret and barrel are the faces nearest
# those parts of a segmentation of the same model (Tripo mesh_segmentation), instead of a cut by a measured height map.
import bpy, bmesh, sys, math, os, json, time
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
HULL_GLB, TURRET_GLB, REF_GLB, OUT, KEY, LENGTH = argv[0], argv[1], argv[2], argv[3], argv[4], float(argv[5])
key = KEY.lower()
BUDGET = {'HULL': 5000, 'TURRET': 2000, 'BARREL': 700}
BUDGET0 = {'HULL': 40000, 'TURRET': 15000, 'BARREL': 5000}   # LOD0 (contract: 60,000 for a tank)
PARTS_GLB = os.environ.get('PARTS_GLB')
SHARP = float(os.environ.get('SHARP', '0'))   # degrees; edges sharper than this shade hard on baked LODs. Off: on the Sabre it blurred the bake (more, smaller UV islands)
BAKE = os.environ.get('BAKE', '1') == '1'
LOD0 = os.environ.get('LOD0', '0') == '1'
SUFFIX = os.environ.get('SUFFIX', '')
TEX = 2048
os.makedirs(OUT, exist_ok=True)
T0 = time.time(); stats = {}

def log(*a): print('ASSEMBLE', *a, flush=True)

def import_joined(path, name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw; o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o != ob and o.name in bpy.data.objects: bpy.data.objects.remove(o, do_unlink=True)
    ob.name = name
    return ob

def verts(ob):
    a = np.empty(len(ob.data.vertices) * 3); ob.data.vertices.foreach_get('co', a); a = a.reshape(-1, 3)
    m = np.array(ob.matrix_world); return a @ m[:3, :3].T + m[:3, 3]

def surface_points(ob, n=300000):
    me = ob.data; me.calc_loop_triangles()
    tri = np.empty(len(me.loop_triangles) * 3, dtype=np.int64); me.loop_triangles.foreach_get('vertices', tri); tri = tri.reshape(-1, 3)
    v = verts(ob); a, b, c = v[tri[:, 0]], v[tri[:, 1]], v[tri[:, 2]]
    area = 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1); pick = np.random.default_rng(1).choice(len(tri), n, p=area / area.sum())
    r1 = np.sqrt(np.random.default_rng(2).random(n))[:, None]; r2 = np.random.default_rng(3).random(n)[:, None]
    return a[pick] * (1 - r1) + b[pick] * (r1 * (1 - r2)) + c[pick] * (r1 * r2)

def fresh(img, size, name, noncolor=False):
    """A new packed image holding `img` resized to size x size (packing a resized copy re-packs the original bytes)."""
    c = img.copy(); c.scale(size, size)
    px = np.empty(size * size * 4, dtype=np.float32); c.pixels.foreach_get(px)
    n = bpy.data.images.new(name, size, size, alpha=True)
    if noncolor: n.colorspace_settings.name = 'Non-Color'
    n.pixels.foreach_set(px); n.pack(); bpy.data.images.remove(c)
    return n

def transform(ob, M):
    ob.data.transform(M); ob.data.update()

def barrel_angle(v):
    c = v[:, :2].mean(0); d = v[:, :2] - c; i = np.argmax((d ** 2).sum(1))
    return math.atan2(d[i, 1], d[i, 0])

def rot_to_minus_y(angle):  # rotate so a direction at `angle` points to -Y (glTF +Z forward)
    return Matrix.Rotation(-math.pi / 2 - angle, 4, 'Z')

def pct(a, p): return float(np.percentile(a, p))

bpy.ops.wm.read_factory_settings(use_empty=True)

# 1-3. Whole-model split: one model generated from the concept render keeps the design; the turret and barrel are
# cut off it here. FULL_GLB replaces the separate hull and turret inputs (argv[0]; argv[1] and argv[2] are ignored).
R = {}
full = import_joined(HULL_GLB, 'FULL_HI')
if PARTS_GLB:
    # Label every face by the nearest face of the segmentation (same generator frame): 0 hull, 1 turret, 2 barrel.
    from mathutils.kdtree import KDTree
    group = {int(x): 1 for x in os.environ['TURRET_PARTS'].split(',')}
    group.update({int(x): 2 for x in os.environ['BARREL_PARTS'].split(',')})
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=PARTS_GLB)
    seg = [o for o in bpy.data.objects if o not in before]
    cs, gs = [], []
    for o in seg:
        if o.type != 'MESH': continue
        c = np.empty(len(o.data.polygons) * 3); o.data.polygons.foreach_get('center', c); c = c.reshape(-1, 3)
        m = np.array(o.matrix_world); cs.append(c @ m[:3, :3].T + m[:3, 3])
        gs.append(np.full(len(c), group.get(int(o.name.split('_')[-1].split('.')[0]), 0)))
    cs = np.concatenate(cs); gs = np.concatenate(gs)
    kd = KDTree(len(cs))
    for i, c in enumerate(cs): kd.insert(c, i)
    kd.balance()
    fc = np.empty(len(full.data.polygons) * 3); full.data.polygons.foreach_get('center', fc); fc = fc.reshape(-1, 3)
    lab = np.array([gs[kd.find(c)[1]] for c in fc], dtype=np.int32)
    full.data.attributes.new('part', 'INT', 'FACE').data.foreach_set('value', lab)
    for o in seg: bpy.data.objects.remove(o, do_unlink=True)
    log('labelled faces: hull', int((lab == 0).sum()), 'turret', int((lab == 1).sum()), 'barrel', int((lab == 2).sum()),
        'bbox full', np.round(fc.min(0), 3).tolist(), np.round(fc.max(0), 3).tolist(), 'bbox parts', np.round(cs.min(0), 3).tolist(), np.round(cs.max(0), 3).tolist())
v = surface_points(full)
# Level the model: some generators (Pixal3D) output in the input image's camera frame, so the tank is tilted.
# A tank is flatter than it is wide or long: the smallest principal axis is up. The top is the narrower end (turret).
cen = v.mean(0); w3, e3 = np.linalg.eigh(np.cov((v - cen).T)); up = e3[:, 0]
t = (v - cen) @ up; lo_end, hi_end = v[t < np.percentile(t, 10)], v[t > np.percentile(t, 90)]
def spread(pts): q = pts - pts.mean(0); q = q - np.outer(q @ up, up); return float(np.sqrt(np.linalg.eigvalsh(np.cov(q.T))[1:].prod()))
if spread(hi_end) > spread(lo_end): up = -up
rot = Vector(up.tolist()).rotation_difference(Vector((0, 0, 1))).to_matrix().to_4x4()
transform(full, Matrix.Translation(Vector(cen.tolist())) @ rot @ Matrix.Translation(-Vector(cen.tolist())))
for _ in range(3):
    v = surface_points(full); zr = v[:, 2] - v[:, 2].min()
    bot = v[zr < 0.06 * zr.max()]
    bc = bot.mean(0); nrm = np.linalg.svd(bot - bc)[2][2]
    if nrm[2] < 0: nrm = -nrm
    r2 = Vector(nrm.tolist()).rotation_difference(Vector((0, 0, 1))).to_matrix().to_4x4()
    transform(full, Matrix.Translation(Vector(bc.tolist())) @ r2 @ Matrix.Translation(-Vector(bc.tolist())))
log('levelled: up axis', [round(float(x), 3) for x in up], 'track-plane normal', [round(float(x), 3) for x in nrm])
v = surface_points(full)
c2 = v[:, :2].mean(0); d = v[:, :2] - c2; k = np.argmax((d ** 2).sum(1))
transform(full, rot_to_minus_y(math.atan2(d[k, 1], d[k, 0])))                  # barrel tip -> -Y (glTF +Z)
v = surface_points(full); zlo, zhi = v[:, 2].min(), pct(v[:, 2], 99)
low = v[v[:, 2] < zlo + 0.45 * (zhi - zlo)]
s_ = LENGTH / (pct(low[:, 1], 99.5) - pct(low[:, 1], 0.5)); transform(full, Matrix.Scale(s_, 4))
v = surface_points(full); low = v[v[:, 2] < v[:, 2].min() + 0.45 * (pct(v[:, 2], 99) - v[:, 2].min())]
transform(full, Matrix.Translation((-(pct(low[:, 0], 99.5) + pct(low[:, 0], 0.5)) / 2, -(pct(low[:, 1], 99.5) + pct(low[:, 1], 0.5)) / 2, -v[:, 2].min())))
def components(m):
    lab = np.zeros(m.shape, int); comps = []
    for i in range(m.shape[0]):
        for j in range(m.shape[1]):
            if m[i, j] and not lab[i, j]:
                lab[i, j] = len(comps) + 1; st = [(i, j)]; cs = []
                while st:
                    a_, b_ = st.pop(); cs.append((a_, b_))
                    for da, db in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        u, w_ = a_ + da, b_ + db
                        if 0 <= u < m.shape[0] and 0 <= w_ < m.shape[1] and m[u, w_] and not lab[u, w_]:
                            lab[u, w_] = len(comps) + 1; st.append((u, w_))
                comps.append(np.array(cs))
    return comps
def in_mask(x, y, m):
    i = int((x - x0) / cell); j = int((y - y0) / cell)
    return 0 <= i < nx and 0 <= j < ny and bool(m[i, j])

def bisect(ob, co, no):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no)
    bm.to_mesh(ob.data); bm.free(); ob.data.update()

def separate(ob, pred, name):
    bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
    n = 0
    for p in ob.data.polygons:
        p.select = bool(pred(p.center)); n += p.select
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
    new = [o for o in bpy.context.selected_objects if o != ob][0]; new.name = name
    return new, n

def cap_holes(ob, planes):
    """Close only the cut: boundary edges lying on one of `planes` [(axis, value)], filled with flat faces mapped to the
    darkest texel so they read as a dark turret ring. Other gaps in the generated mesh are left alone."""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    on = lambda v: any(abs(v.co[ax] - val) < 0.01 for ax, val in planes)
    edges = [e for e in bm.edges if e.is_boundary and on(e.verts[0]) and on(e.verts[1])]
    res = bmesh.ops.holes_fill(bm, edges=edges, sides=0)
    newf = set(res['faces']); uvl = bm.loops.layers.uv.active
    mat = ob.data.materials[0]
    img = next((n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and n.image.colorspace_settings.name != 'Non-Color'), None)
    if img is not None and newf and uvl is not None:
        w, h = img.size; px = np.empty(w * h * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(h, w, 4)
        lum = px[..., :3].mean(-1)
        lum = np.where(lum < 0.02, 9.0, lum)   # skip empty atlas space
        yy, xx = np.unravel_index(np.argmin(lum), lum.shape)
        for f in newf:
            for l in f.loops: l[uvl].uv = ((xx + 0.5) / w, (yy + 0.5) / h)
    bm.to_mesh(ob.data); bm.free(); ob.data.update()
    return len(newf)

def convex_hull(pts):
    pts = sorted(map(tuple, pts))
    def half(seq):
        out = []
        for p_ in seq:
            while len(out) >= 2 and (out[-1][0] - out[-2][0]) * (p_[1] - out[-2][1]) - (out[-1][1] - out[-2][1]) * (p_[0] - out[-2][0]) <= 0: out.pop()
            out.append(p_)
        return out
    lo_, hi_ = half(pts), half(reversed(pts)); return lo_[:-1] + hi_[:-1]

def add_plate(ob, outline, z):
    """A flat plate under the turret (closes the hull's opening), mapped to the darkest texel."""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    vs = [bm.verts.new((x, y, z)) for x, y in outline]
    f = bm.faces.new(vs); f.normal_update()
    if f.normal.z < 0: f.normal_flip()
    tris = bmesh.ops.triangulate(bm, faces=[f])['faces']
    uvl = bm.loops.layers.uv.active
    mat = ob.data.materials[0]
    img = next((n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and n.image.colorspace_settings.name != 'Non-Color'), None)
    if img is not None and uvl is not None:
        w, h = img.size; px = np.empty(w * h * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(h, w, 4)
        lum = px[..., :3].mean(-1); lum = np.where(lum < 0.02, 9.0, lum)
        yy, xx = np.unravel_index(np.argmin(lum), lum.shape)
        for t in tris:
            for l in t.loops: l[uvl].uv = ((xx + 0.5) / w, (yy + 0.5) / h)
    bm.to_mesh(ob.data); bm.free(); ob.data.update()
    return len(tris)
if not PARTS_GLB:   # cut the turret off by a measured height map
    v = surface_points(full, 600000); low = v[v[:, 2] < 0.45 * pct(v[:, 2], 99)]
    HW = pct(low[:, 0], 99) - pct(low[:, 0], 1)
    # top-down height map over the hull footprint
    cell = 0.06
    x0, x1, y0, y1 = pct(low[:, 0], 0.5), pct(low[:, 0], 99.5), float(v[:, 1].min()) - cell, pct(low[:, 1], 99.5)
    hull_y0 = pct(low[:, 1], 0.5)
    nx, ny = int((x1 - x0) / cell) + 1, int((y1 - y0) / cell) + 1
    ix = ((v[:, 0] - x0) / cell).astype(int); iy = ((v[:, 1] - y0) / cell).astype(int)
    ok = (ix >= 0) & (ix < nx) & (iy >= 0) & (iy < ny)
    top = np.full((nx, ny), -1.0); np.maximum.at(top, (ix[ok], iy[ok]), v[ok, 2])
    filled = top[top > 0]
    # deck = the most common top height among the upper half of the hull's cells
    hist, edges = np.histogram(filled, bins=60); hi_half = edges[:-1] > pct(filled, 30)
    deck = float(edges[np.argmax(np.where(hi_half, hist, 0))] + (edges[1] - edges[0]) / 2)
    prof = [round(float(np.max(top[int(nx * 0.3):int(nx * 0.7), j])), 2) for j in range(0, ny, max(1, ny // 25))]
    log('centre-line top profile front->rear', prof, 'histogram deck', round(deck, 2))
    # Deck = the hull's top surface ahead of and behind the turret: the highest common level in the front and rear quarters.
    # Sample strips either side of the centre line (the barrel runs along it) in the front quarter and the rear fifth.
    # Deck = the hull top at the very rear of the centre band (the barrel runs forward, the turret sits mid-hull).
    jh0 = int((hull_y0 - y0) / cell); jr = jh0 + int((ny - jh0) * 0.92)
    rear = top[int(nx * 0.35):int(nx * 0.65), jr:].ravel(); rear = rear[rear > 0]
    deck = float(np.median(rear))
    mask = top > deck + float(os.environ.get('TURRET_RISE', '0.3'))
    if os.environ.get('DUMP_MAP'):
        step = 4
        rows = []
        for j in range(0, ny, step):
            rows.append(f"{y0 + (j + 0.5) * cell:6.2f} | " + ' '.join(f"{max(top[i, j], 0):4.1f}" for i in range(0, nx, step)))
        log('height map (rows = y, front first; cols = x from ' + f"{x0:.2f} step {cell * step:.2f})\n" + '\n'.join(rows))
    if os.environ.get('DECK'): deck = float(os.environ['DECK'])
    if os.environ.get('TURRET_BOX'):   # xmin,xmax,ymin,ymax in metres: the turret body's footprint
        bxa, bxb, bya, byb = map(float, os.environ['TURRET_BOX'].split(','))
        gx = x0 + (np.arange(nx) + 0.5) * cell; gy = y0 + (np.arange(ny) + 0.5) * cell
        mask = (gx[:, None] >= bxa) & (gx[:, None] <= bxb) & (gy[None, :] >= bya) & (gy[None, :] <= byb)
        log('manual turret box', [bxa, bxb, bya, byb], 'deck', deck)   # turret body stands well above the deck; barrel and deck ridges do not
    op = mask.copy()
    for _ in range(3): op = op & np.roll(op, 1, 0) & np.roll(op, -1, 0) & np.roll(op, 1, 1) & np.roll(op, -1, 1)
    for _ in range(3): op = op | np.roll(op, 1, 0) | np.roll(op, -1, 0) | np.roll(op, 1, 1) | np.roll(op, -1, 1)
    op &= mask
    comps = components(op)
    body = max(comps, key=len)
    tmask = np.zeros_like(mask); tmask[body[:, 0], body[:, 1]] = True
    # erode to drop the thin barrel when finding the turret's centre
    er = tmask.copy()
    for _ in range(4): er = er & np.roll(er, 1, 0) & np.roll(er, -1, 0) & np.roll(er, 1, 1) & np.roll(er, -1, 1)
    ec = np.argwhere(er) if er.any() else body
    pivot_xy = (x0 + (ec[:, 0].mean() + 0.5) * cell, y0 + (ec[:, 1].mean() + 0.5) * cell)
    ring_r = 0.8 * math.sqrt(len(ec) * cell * cell / math.pi)
    # dilate the footprint so the cut takes the turret's sloped skirts
    dm = tmask.copy()
    for _ in range(2): dm = dm | np.roll(dm, 1, 0) | np.roll(dm, -1, 0) | np.roll(dm, 1, 1) | np.roll(dm, -1, 1)
    zcut = deck + 0.04
    log('deck', round(deck, 2), 'mask y range', round(y0 + body[:, 1].min() * cell, 2), round(y0 + body[:, 1].max() * cell, 2), 'x range', round(x0 + body[:, 0].min() * cell, 2), round(x0 + body[:, 0].max() * cell, 2), 'turret footprint cells', int(tmask.sum()), 'pivot', [round(x, 2) for x in pivot_xy], 'ring r', round(ring_r, 2))

    bodym = tmask.copy()
    for _ in range(6): bodym = bodym | np.roll(bodym, 1, 0) | np.roll(bodym, -1, 0) | np.roll(bodym, 1, 1) | np.roll(bodym, -1, 1)
    bisect(full, (0, 0, zcut), (0, 0, 1))
    # Under the turret body take everything above the cut; along the barrel's path only what is clearly above the deck.
    yf_body = y0 + body[:, 1].min() * cell - 0.1   # front edge of the turret body
    bx = pivot_xy[0]
    # The turret body (under its footprint, above the cut, from its front edge back) plus, ahead of it, only the barrel:
    # the thin part close to the centre line and clearly above the deck. Deck pieces in front of the turret stay with the hull.
    tur, nt_ = separate(full, lambda c: (in_mask(c.x, c.y, bodym) and c.z > zcut and c.y >= yf_body)
                        or (abs(c.x - bx) < 0.45 and c.z > deck + float(os.environ.get('BARREL_RISE', '0.15')) and c.y < yf_body + 0.3), 'TURRET_HI')
    log('turret body front y', round(yf_body, 2))
    hull = full; hull.name = 'HULL_HI'
    # barrel: the thin part ahead of the turret body's front face
    tv = surface_points(tur); TWm = pct(tv[:, 0], 98) - pct(tv[:, 0], 2)
    ymin, ymax = tv[:, 1].min(), tv[:, 1].max(); bins = np.linspace(ymin, ymax, 80); yf = float(ymin + 0.3 * (ymax - ymin))
    for i in range(len(bins) - 1):
        sl = tv[(tv[:, 1] >= bins[i]) & (tv[:, 1] < bins[i + 1])]
        if len(sl) > 20 and (pct(sl[:, 0], 95) - pct(sl[:, 0], 5)) > 0.45 * TWm: yf = float(bins[i]); break
    bisect(tur, (0, yf, 0), (0, 1, 0))
    bar, nb_ = separate(tur, lambda c: c.y < yf - 1e-4, 'BARREL_HI')
    # Plate outline: the turret body only (the eroded footprint, which drops the thin barrel), grown back to the body's edge.
    fp = np.argwhere(bodym)
    outline = [(x0 + (i + 0.5) * cell, y0 + (j + 0.5) * cell) for i, j in convex_hull(fp)]
    caps = {'HULL': add_plate(hull, outline, deck - 0.5)}
    bv = verts(bar)
    near = bv[bv[:, 1] > yf - 0.05 * (yf - bv[:, 1].min())]
    trunnion = Vector((float(near[:, 0].mean()), yf + 0.35, float(near[:, 2].mean())))
    tipv = bv[bv[:, 1] < bv[:, 1].min() + 0.03 * (yf - bv[:, 1].min())]
    muzzle = Vector((float(tipv[:, 0].mean()), float(bv[:, 1].min()), float(tipv[:, 2].mean())))
    pivot = Vector((pivot_xy[0], pivot_xy[1], zcut))
else:
    def split_by(ob, g, name):
        bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = ob; ob.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
        a = np.empty(len(ob.data.polygons), dtype=np.int32); ob.data.attributes['part'].data.foreach_get('value', a)
        ob.data.polygons.foreach_set('select', a == g)
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
        new = [o for o in bpy.context.selected_objects if o != ob][0]; new.name = name
        return new, int((a == g).sum())
    v = surface_points(full, 600000); low = v[v[:, 2] < 0.45 * pct(v[:, 2], 99)]
    HW = pct(low[:, 0], 99) - pct(low[:, 0], 1)
    hull = full; hull.name = 'HULL_HI'
    tur, nt_ = split_by(full, 1, 'TURRET_HI'); bar, nb_ = split_by(full, 2, 'BARREL_HI')
    tv, bv = verts(tur), verts(bar)
    TWm = pct(tv[:, 0], 95) - pct(tv[:, 0], 5)
    # Turret ring: the centre of the turret's lowest tenth, at its lowest level. Barrel: front is -Y here.
    base = tv[tv[:, 2] < pct(tv[:, 2], 10)]
    pivot = Vector((float(base[:, 0].mean()), float(base[:, 1].mean()), pct(tv[:, 2], 1)))
    yf, yt = float(bv[:, 1].max()), float(bv[:, 1].min())
    rear = bv[bv[:, 1] > yf - 0.05 * (yf - yt)]; tip = bv[bv[:, 1] < yt + 0.03 * (yf - yt)]
    trunnion = Vector((float(rear[:, 0].mean()), yf, float(rear[:, 2].mean())))
    muzzle = Vector((float(tip[:, 0].mean()), yt, float(tip[:, 2].mean())))
    # Close the hull under the turret with a dark plate, just inside the turret's footprint.
    fp = convex_hull(np.round(base[:, :2], 3))
    outline = [(pivot.x + 0.95 * (x - pivot.x), pivot.y + 0.95 * (y - pivot.y)) for x, y in fp]
    caps = {'HULL': add_plate(hull, outline, pivot.z - 0.05)}
# Face the engine's forward axis, +X (Zero Hour's convention, milestone-4.md: yaw counter-clockwise from +x).
# Everything above was built with the front at -Y; turn it a quarter turn about Z (-Y -> +X).
QT = Matrix.Rotation(math.pi / 2, 4, 'Z')
for o in (hull, tur, bar): transform(o, QT)
pivot = QT @ pivot; trunnion = QT @ trunnion; muzzle = QT @ muzzle
log('turret faces', nt_, 'barrel faces', nb_, 'caps', caps, 'barrel length', round(yf - bv[:, 1].min(), 2), 'turret width', round(TWm, 2), 'hull width', round(HW, 2))

# 4. Low-poly copies: decimate, unwrap fresh UVs, bake colour, roughness and normals from the high-poly part.
scene = bpy.context.scene; scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 4
scene.render.bake.use_pass_direct = False; scene.render.bake.use_pass_indirect = False; scene.render.bake.use_pass_color = True
BT = 4096 if LOD0 else TEX   # baked LOD0 gets the contract's 4096 (barrel half that)
TEXSIZE = {'HULL': BT, 'TURRET': BT, 'BARREL': BT // 2}
lows = {}
_shared = {}
def shared(img, size, name, noncolor=False):   # one copy per source image and size, so parts cut from one model share it
    k = (img.name, size)
    if k not in _shared: _shared[k] = fresh(img, size, name, noncolor)
    return _shared[k]
def bake(kind, lo, hi, node, nt):
    for n in nt.nodes: n.select = False
    node.select = True; nt.nodes.active = node
    bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active = lo
    kw = dict(type=kind, use_selected_to_active=True, cage_extrusion=0.12, max_ray_distance=0.6, margin=8)
    if kind == 'DIFFUSE': kw['pass_filter'] = {'COLOR'}
    bpy.ops.object.bake(**kw)
for name, hi in (('HULL', hull), ('TURRET', tur), ('BARREL', bar)):
    lo = hi.copy(); lo.data = hi.data.copy(); lo.name = 'HULL' if name == 'HULL' else name + '_MESH'; scene.collection.objects.link(lo)
    tris = sum(len(p.vertices) - 2 for p in lo.data.polygons)
    if BAKE:   # weld the generator's UV-seam splits first, or heavy decimation opens every seam into a hole (fresh UVs follow)
        bm = bmesh.new(); bm.from_mesh(lo.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002); bm.to_mesh(lo.data); bm.free(); lo.data.update()
    m = lo.modifiers.new('dec', 'DECIMATE')
    m.ratio = min(1.0, (BUDGET0 if LOD0 else BUDGET)[name] / max(tris, 1))
    bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = lo; lo.select_set(True)
    bpy.ops.object.modifier_apply(modifier='dec')
    if not BAKE:   # keep the generator's UVs and textures, resized to the budget
        size = TEXSIZE[name]
        def first_image(ob, socket_name):
            for mt in ob.data.materials:
                if not mt or not mt.use_nodes: continue
                bs = next((n for n in mt.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
                if not bs: continue
                link = bs.inputs[socket_name].links
                while link:
                    n = link[0].from_node
                    if n.type == 'TEX_IMAGE': return n.image
                    ins = [i for i in n.inputs if i.links]; link = ins[0].links if ins else None
            return None
        base = first_image(hi, 'Base Color'); mrs = first_image(hi, 'Roughness') or first_image(hi, 'Metallic'); nrm = first_image(hi, 'Normal')
        if LOD0: size = min(4096, base.size[0])
        lo.data.materials.clear()
        mat = bpy.data.materials.new(f'{key}_{name.lower()}'); mat.use_nodes = True; nt = mat.node_tree; bsdf = nt.nodes['Principled BSDF']
        tb = nt.nodes.new('ShaderNodeTexImage'); tb.image = shared(base, size, f'{key}_{name.lower()}_base')
        nt.links.new(tb.outputs['Color'], bsdf.inputs['Base Color'])
        if mrs:
            tm = nt.nodes.new('ShaderNodeTexImage'); tm.image = shared(mrs, size, f'{key}_{name.lower()}_mr', True)
            sep = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(tm.outputs['Color'], sep.inputs['Color'])
            nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness']); nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
        if nrm:
            tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = shared(nrm, size, f'{key}_{name.lower()}_normal', True)
            nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
        lo.data.materials.append(mat); lows[name] = lo
        stats[name + '_tris_hi'] = tris; stats[name + '_tris'] = sum(len(p.vertices) - 2 for p in lo.data.polygons)
        continue
    while lo.data.uv_layers: lo.data.uv_layers.remove(lo.data.uv_layers[0])
    lo.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    if SHARP:   # panel corners shade hard, so the baked normal map carries only detail (smooth shading across them smudges flat panels)
        bpy.ops.object.mode_set(mode='OBJECT'); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(SHARP))
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    # UV islands split at the hard edges too: a hard edge inside an island leaves a visible seam in the baked normals.
    bpy.ops.uv.smart_project(angle_limit=math.radians(SHARP) if SHARP else 1.15, island_margin=0.004); bpy.ops.object.mode_set(mode='OBJECT')
    lo.data.materials.clear()
    size = TEXSIZE[name]
    mat = bpy.data.materials.new(f'{key}_{name.lower()}'); mat.use_nodes = True; nt = mat.node_tree; bsdf = nt.nodes['Principled BSDF']
    def img(suffix, noncolor):
        i = bpy.data.images.new(f'{key}_{name.lower()}_{suffix}', size, size)
        if noncolor: i.colorspace_settings.name = 'Non-Color'
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = i; return n
    tb, tr, tn = img('base', False), img('rough', True), img('normal', True)
    lo.data.materials.append(mat)
    t = time.time()
    bake('DIFFUSE', lo, hi, tb, nt); bake('ROUGHNESS', lo, hi, tr, nt); bake('NORMAL', lo, hi, tn, nt)
    # metallic-roughness image (G = roughness, B = metallic) for glTF
    rp = np.empty(size * size * 4, dtype=np.float32); tr.image.pixels.foreach_get(rp); rp = rp.reshape(-1, 4)
    mrp = np.zeros_like(rp); mrp[:, 1] = rp[:, 0]; mrp[:, 2] = 0.35; mrp[:, 3] = 1
    mr = bpy.data.images.new(f'{key}_{name.lower()}_mr', size, size); mr.colorspace_settings.name = 'Non-Color'; mr.pixels.foreach_set(mrp.ravel()); mr.pack()
    tr.image = mr
    sep = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(tr.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness']); nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    nt.links.new(tb.outputs['Color'], bsdf.inputs['Base Color'])
    nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    tb.image.pack(); tn.image.pack()
    lows[name] = lo
    stats[name + '_tris_hi'] = tris; stats[name + '_tris'] = sum(len(p.vertices) - 2 for p in lo.data.polygons)
    log('baked', name, size, round(time.time() - t, 1), 's')

# Re-ground: decimation moves the lowest vertices, so drop everything until the hull touches y = 0 again.
for lo in lows.values():   # drop vertices and edges no face uses (decimation leaves some; the exporter skips them)
    bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = lo; lo.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.delete_loose(); bpy.ops.object.mode_set(mode='OBJECT')
dz = float(verts(lows['HULL'])[:, 2].min())
for lo in lows.values(): transform(lo, Matrix.Translation((0, 0, -dz)))
pivot.z -= dz; trunnion.z -= dz; muzzle.z -= dz
log('re-grounded by', round(dz, 3))

_resized = {}
def resized(img, size, name):   # the parts share one texture atlas, so share its copies too
    k = (img.name, size)
    if k not in _resized: _resized[k] = fresh(img, size, name)
    return _resized[k]

# 5. Team colour: faces whose base colour is the concept art's orange get the team material (desaturated, tinted at runtime).
def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32); img.pixels.foreach_get(a); return a.reshape(img.size[1], img.size[0], 4)
def is_orange(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = np.max(rgb[..., :3], -1); mn = np.min(rgb[..., :3], -1); sat = (mx - mn) / np.maximum(mx, 1e-6)
    return (r > g) & (g > b) & (sat > 0.45) & (mx > 0.25) & ((g - b) / np.maximum(r - b, 1e-6) > 0.15) & ((g - b) / np.maximum(r - b, 1e-6) < 0.75)
team_faces = 0
for name, lo in lows.items():
    mat = lo.data.materials[0]; base = next(n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image.name.endswith('_base')).image
    px = pixels(base); H, W = px.shape[:2]
    uv = lo.data.uv_layers.active.data
    sel = []
    for p in lo.data.polygons:
        samples = [uv[li].uv for li in p.loop_indices]
        u = sum(s.x for s in samples) / len(samples); vv = sum(s.y for s in samples) / len(samples)
        pts = [(u, vv)] + [((u + s.x) / 2, (vv + s.y) / 2) for s in samples]
        hits = 0
        for (pu, pv) in pts:
            x = min(W - 1, max(0, int((pu % 1.0) * W))); y = min(H - 1, max(0, int((pv % 1.0) * H)))
            hits += bool(is_orange(px[y, x][None, :])[0])
        sel.append(hits * 2 > len(pts))
    if not any(sel): continue
    tm = mat.copy(); tm.name = f'{key}_{name.lower()}_team'; tm['gen'] = {'teamColor': 'mesh'}
    tb = next(n for n in tm.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image.name.endswith('_base'))
    g = resized(base, base.size[0] if LOD0 else min(2048, base.size[0]), f'{key}_{name.lower()}_team')
    if not g.get('greyed'):   # a shared copy is greyed once
        gp = pixels(g)
        lum = (0.2126 * gp[..., 0] + 0.7152 * gp[..., 1] + 0.0722 * gp[..., 2])
        lum = np.clip(lum / max(np.percentile(lum[is_orange(gp)], 90) if is_orange(gp).any() else 1.0, 1e-3) * 0.9, 0, 1)
        gp[..., 0] = gp[..., 1] = gp[..., 2] = lum
        g.pixels.foreach_set(gp.ravel()); g.pack(); g['greyed'] = True
    tb.image = g
    # Untinted, the team surfaces keep the design's orange: grey detail texture x orange base-colour factor.
    # The viewer's tint replaces that factor with the player's colour (decision D5).
    nt2 = tm.node_tree; bsdf2 = next(n for n in nt2.nodes if n.type == 'BSDF_PRINCIPLED')
    mix = nt2.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs['Factor'].default_value = 1.0
    nt2.links.new(tb.outputs['Color'], mix.inputs['A']); mix.inputs['B'].default_value = (1.0, 0.254, 0.0137, 1.0)  # #ff8a1f in linear
    nt2.links.new(mix.outputs['Result'], bsdf2.inputs['Base Color'])
    lo.data.materials.append(tm)
    for p, s in zip(lo.data.polygons, sel):
        if s: p.material_index = 1
    team_faces += sum(sel)
stats['team_faces'] = team_faces
log('team faces', team_faces)

# 6. Hierarchy and attachment points.
for o in (hull, tur, bar): bpy.data.objects.remove(o, do_unlink=True)
def wloc(o):
    return o.matrix_world.translation.copy() if o else Vector((0, 0, 0))
def empty(name, loc, parent):
    e = bpy.data.objects.new(name, None); e.empty_display_size = 0.3; scene.collection.objects.link(e)
    e.parent = parent; e.location = Vector(loc) - wloc(parent); bpy.context.view_layer.update()
    return e
def parent_keep(ob, parent):  # mesh data is in world space; move it into the parent's space
    off = wloc(parent); ob.parent = parent; ob.location = (0, 0, 0); ob.data.transform(Matrix.Translation(-off)); ob.data.update()
    bpy.context.view_layer.update()
root = empty(KEY, (0, 0, 0), None)
H = lows['HULL']; parent_keep(H, root)
T = empty('TURRET', pivot, H); parent_keep(lows['TURRET'], T)
B = empty('BARREL', trunnion, T); parent_keep(lows['BARREL'], B)
empty('MUZZLE01', muzzle, B)
hv = verts(H)
empty('EXHAUST01', (pct(hv[:, 0], 2), 0.0, pct(hv[:, 2], 90)), H)
empty('SMOKE01', (0.0, 0.0, pct(hv[:, 2], 95)), H)
empty('FIRE01', (-0.8, 0.4, pct(hv[:, 2], 90)), H)
bpy.context.view_layer.update()

def export(path, anim=False, objs=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in (objs or scene.objects): o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_extras=True, export_yup=True,
                              export_apply=False, export_animations=anim, export_image_format='JPEG', export_jpeg_quality=90)
export(os.path.join(OUT, f'models/{key}{SUFFIX}.glb'))
stats['glb_kb'] = os.path.getsize(os.path.join(OUT, f'models/{key}{SUFFIX}.glb')) // 1024
if SUFFIX:
    log('done', json.dumps(stats)); sys.exit(0)

# 7. Damaged and wreck variants: same nodes, scorched textures; wreck also knocks the turret askew.
rng = np.random.default_rng(7)
def burn(img, amount, soot):
    p = pixels(img); h, w = p.shape[:2]
    m = rng.random((16, 16)); m = np.kron(m, np.ones((h // 16, w // 16)))[:h, :w]
    for _ in range(3): m = (m + np.roll(m, 37, 0) + np.roll(m, 53, 1) + np.roll(m, -41, 0) + np.roll(m, -29, 1)) / 5
    m = np.clip((m - (1 - amount)) / max(amount, 1e-3), 0, 1)[..., None]
    p[..., :3] = p[..., :3] * (1 - 0.75 * m) * (1 - soot) + soot * 0.05
    img.pixels.foreach_set(p.ravel()); img.pack()
originals = {}
for im in bpy.data.images:
    if im.name.endswith(('_base', '_team')): originals[im.name] = pixels(im).copy()
for im in bpy.data.images:
    if im.name in originals: burn(im, 0.55, 0.15)
export(os.path.join(OUT, f'models/{key}_damaged.glb'))
for im in bpy.data.images:
    if im.name in originals: burn(im, 0.9, 0.55)
T.rotation_euler = (math.radians(6), math.radians(-4), math.radians(28)); B.rotation_euler = (0, math.radians(11), 0)   # barrel droops (pitch is about Y when facing +X)
T.location.z -= 0.08
export(os.path.join(OUT, f'models/{key}_wreck.glb'))
for im in bpy.data.images:
    if im.name in originals: im.pixels.foreach_set(originals[im.name].ravel()); im.pack()
T.rotation_euler = (0, 0, 0); B.rotation_euler = (0, 0, 0); T.location.z += 0.08

# 8. Showcase clip: turret scans left and right, barrel lifts (anims/<key>.glb, clip '<key>.turretscan').
scene.render.fps = 30
for f, yaw in ((1, 0), (46, 50), (136, -50), (181, 0)):
    T.rotation_euler = (0, 0, math.radians(yaw)); T.keyframe_insert('rotation_euler', frame=f)
for f, pitch in ((1, 0), (91, 7), (181, 0)):
    B.rotation_euler = (0, math.radians(-pitch), 0); B.keyframe_insert('rotation_euler', frame=f)
T.animation_data.action.name = f'{key}.turretscan'; B.animation_data.action.name = f'{key}.turretscan.barrel'
for o in (T, B):
    tr = o.animation_data.nla_tracks.new(); tr.name = f'{key}.turretscan'; tr.strips.new(f'{key}.turretscan', 1, o.animation_data.action); o.animation_data.action = None
empties = [o for o in scene.objects if o.type == 'EMPTY']
bpy.ops.object.select_all(action='DESELECT')
for o in empties: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f'anims/{key}.glb'), export_format='GLB', use_selection=True, export_yup=True,
                          export_animations=True, export_animation_mode='NLA_TRACKS', export_extras=True)
stats['seconds'] = round(time.time() - T0, 1)
json.dump({'stats': stats, 'ratios': R, 'pivot': list(pivot), 'trunnion': list(trunnion), 'muzzle': list(muzzle)}, open(os.path.join(OUT, f'{key}-build.json'), 'w'), indent=1)
log('done', json.dumps(stats))
