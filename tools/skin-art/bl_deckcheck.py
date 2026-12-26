# Blender (headless): measures a built airfield model against its pad plan (airfields.json), so the deck height and the clear pads are
# read off the model, not guessed:
#   blender -b --factory-startup -P bl_deckcheck.py -- <airfields.json> <object id> <built.glb> [scale=1]
# Prints, in the MODEL frame (x along the length, z across it, y up; model units times `scale`):
#   DECK hull half-extents (x, z), height; the deck top under the pads (percentiles of the upward faces' heights inside the pad circles);
#   per pad: the highest point of the model inside its clear circle (r = padRadius) and how far it stands above `deck`.
# A pad is clear when nothing of the model rises more than TOL (default 0.6) above the deck inside its circle; the paint and lights
# (DECK_MESH, from bl_airfield.py) are left out of the measure.
import bpy, sys, os, json, math
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
SPEC, OID, GLB = argv[:3]; SC = float(argv[3]) if len(argv) > 3 else 1.0
TOL = float(os.environ.get('TOL', '0.6'))
A = json.load(open(SPEC))['objects'][OID]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
def under_deck(o):
    while o is not None:
        if o.name.startswith('DECK'): return True
        o = o.parent
    return False
skip = {o for o in bpy.data.objects if under_deck(o)}
V, N, C, Ar = [], [], [], []
for o in bpy.data.objects:
    if o.type != 'MESH' or o in skip: continue
    me = o.data; m = np.array(o.matrix_world)
    v = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', v); v = v.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
    V.append(v)
    c = np.empty(len(me.polygons) * 3); me.polygons.foreach_get('center', c); c = c.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
    n = np.empty(len(me.polygons) * 3); me.polygons.foreach_get('normal', n); n = n.reshape(-1, 3) @ np.linalg.inv(m[:3, :3])
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    a = np.empty(len(me.polygons)); me.polygons.foreach_get('area', a)
    C.append(c); N.append(n); Ar.append(a)
V = np.concatenate(V) * SC; C = np.concatenate(C) * SC; N = np.concatenate(N); Ar = np.concatenate(Ar)
# Blender (x fwd, y left, z up) -> model frame (x, z = -y, height)
mx, mz, mh = V[:, 0], -V[:, 1], V[:, 2]
print('DECK hull half-extents x %.2f z %.2f (min/max x %.2f %.2f, z %.2f %.2f) height %.2f' % (max(-mx.min(), mx.max()), max(-mz.min(), mz.max()), mx.min(), mx.max(), mz.min(), mz.max(), mh.max()))
cx, cz, ch = C[:, 0], -C[:, 1], C[:, 2]
up = N[:, 2] > 0.9
R = float(A['padRadius'])
inpad = np.zeros(len(C), bool)
for px, pz in A['pads']: inpad |= np.hypot(cx - px, cz - pz) < R
sel = up & inpad
if sel.any():
    order = np.argsort(ch[sel]); w = np.cumsum(Ar[sel][order]); w /= w[-1]
    q = lambda p: float(ch[sel][order][np.searchsorted(w, p)])
    print('DECK top under the pads (area-weighted heights of upward faces): p10 %.2f p50 %.2f p90 %.2f p98 %.2f' % (q(0.1), q(0.5), q(0.9), q(0.98)))
    # the area of upward faces per 0.25-unit height bin: the deck is the biggest one
    hb = np.round(ch[sel] / 0.25) * 0.25; bins = {}
    for h, a in zip(hb, Ar[sel]): bins[h] = bins.get(h, 0) + a
    top = sorted(bins.items(), key=lambda t: -t[1])[:5]
    print('DECK biggest flat levels under the pads:', ', '.join('%.2f (%.0f u2)' % t for t in top))
    # where the generator put its own pads: per quadrant, the upward faces at that biggest level (a raised disc's top), area-weighted
    lvl = top[0][0]; at = up & (np.abs(ch - lvl) < 0.35)
    for sx in (-1, 1):
        for sz in (-1, 1):
            q_ = at & (np.sign(cx) == sx) & (np.sign(cz) == sz) & (np.hypot(cx, cz) > 8)
            if q_.sum() < 3: continue
            w_ = Ar[q_]; print('PADFIT quadrant x%+d z%+d: centre (%.2f, %.2f), area %.0f (radius if a disc %.2f)' % (
                sx, sz, float((cx[q_] * w_).sum() / w_.sum()), float((cz[q_] * w_).sum() / w_.sum()), w_.sum(), math.sqrt(w_.sum() / math.pi)))
deck = float(A['deck'])
for i, (px, pz) in enumerate(A['pads']):
    m = np.hypot(mx - px, mz - pz) < R
    hi = float(mh[m].max()) if m.any() else float('nan')
    over = m & (mh > deck + TOL)
    print('PAD%02d (%.1f, %.1f): highest %.2f, %+.2f over deck %.2f; %d vertices more than %.1f over%s' % (
        i + 1, px, pz, hi, hi - deck, deck, int(over.sum()), TOL,
        '' if not over.any() else ' at x %.1f..%.1f z %.1f..%.1f' % (mx[over].min(), mx[over].max(), mz[over].min(), mz[over].max())))
print('DECK clear' if all(not (np.hypot(mx - px, mz - pz) < R)[mh > deck + TOL].any() for px, pz in A['pads']) else 'DECK NOT CLEAR')

# TOP=<png>: a top-down orthographic render with the plan's clear circles (r = padRadius) drawn over the model in red; +x (the front) points
# up the picture and model +z to the right.
if os.environ.get('TOP'):
    import bmesh
    sc = bpy.context.scene
    mt = bpy.data.materials.new('plan'); mt.diffuse_color = (1, 0.1, 0.1, 1)
    for px, pz in A['pads']:
        bm_ = bmesh.new(); h = float(mh.max()) / SC + 1
        out_ = [bm_.verts.new(((px + R * math.cos(t)) / SC, -(pz + R * math.sin(t)) / SC, h)) for t in np.linspace(0, 2 * math.pi, 64, endpoint=False)]
        in_ = [bm_.verts.new(((px + (R - 0.6) * math.cos(t)) / SC, -(pz + (R - 0.6) * math.sin(t)) / SC, h)) for t in np.linspace(0, 2 * math.pi, 64, endpoint=False)]
        for k in range(64): bm_.faces.new((out_[k], out_[(k + 1) % 64], in_[(k + 1) % 64], in_[k]))
        me_ = bpy.data.meshes.new('plan'); bm_.to_mesh(me_); me_.materials.append(mt)
        sc.collection.objects.link(bpy.data.objects.new('plan', me_))
    sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'FLAT'; sc.display.shading.color_type = 'TEXTURE'
    sc.render.resolution_x = sc.render.resolution_y = 1200
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2 * float(max(np.abs(V[:, 0]).max(), np.abs(V[:, 1]).max())) * 1.05 / SC
    cam.location = (0, 0, 500); cam.rotation_euler = (0, 0, math.pi / 2); cam.data.clip_end = 1000
    sc.render.filepath = os.environ['TOP']; bpy.ops.render.render(write_still=True); print('DECK top view', os.environ['TOP'])
