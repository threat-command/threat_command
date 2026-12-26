# Blender (headless): clears the pads of a generated airfield deck by editing its Tripo model before the build, so every built model (both
# LODs, damaged, wreck) comes from the edited mesh:
#   blender -b --factory-startup -P bl_deckedit.py -- <airfields.json> <object id> <raw.glb> <out.glb> <yaw deg> <size>
# The edit is written in the BUILT frame (the MODEL frame of airfields.json: x along the length, z across, height above the ground) and
# mapped onto the raw model with the same yaw, scale and centring bl_unit.py applies (Face +X, scale the longest side to `size`, centre,
# ground), then mapped back, so the raw file keeps its own frame. airfields.json `deckEdit`:
#   "move":    [{"box": [x0, x1, z0, z1], "above": h, "scale": k, "to": [x, z]}]  every vertex in the box higher than h shrinks by k about
#              the box's centre (heights about h) and moves so the box's centre lands on `to`: a control tower set back into a corner;
#   "flatten": {"above": h, "to": h2, "margin": m}  then every vertex inside a pad's clear circle (padRadius + m) higher than h drops to h2:
#              crates and curbs inside the circles become flat panels on the deck (their top texture stays, seen from above).
# Prints EDIT lines with how many vertices each step moved.
import bpy, sys, json, math
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
SPEC, OID, SRC, OUT, YAW, SIZE = argv[0], argv[1], argv[2], argv[3], float(argv[4]), float(argv[5])
A = json.load(open(SPEC))['objects'][OID]; E = A['deckEdit']
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']

def verts(o):
    v = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', v); m = np.array(o.matrix_world)
    return v.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
c_, s_ = math.cos(math.radians(YAW)), math.sin(math.radians(YAW))
Rz = np.array([[c_, -s_, 0], [s_, c_, 0], [0, 0, 1]])
W = [verts(o) for o in meshes]; allw = np.concatenate(W) @ Rz.T
ext = allw.max(0) - allw.min(0); s = SIZE / max(ext[0], ext[1]); allw *= s
off = np.array([-(allw[:, 0].min() + allw[:, 0].max()) / 2, -(allw[:, 1].min() + allw[:, 1].max()) / 2, -allw[:, 2].min()])
def to_built(w): return (w @ Rz.T) * s + off
def from_built(b): return ((b - off) / s) @ Rz                  # Rz is orthonormal: inverse = transpose
R = float(A['padRadius'])
for o, w in zip(meshes, W):
    b = to_built(w); x, z, h = b[:, 0], -b[:, 1], b[:, 2]          # Blender y is left: model z = -y
    for mv in E.get('move', []):
        x0, x1, z0, z1 = mv['box']; k = float(mv['scale']); hb = float(mv['above'])
        sel = (x >= x0) & (x <= x1) & (z >= z0) & (z <= z1) & (h > hb)
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2; tx, tz = mv['to']
        nx = tx + (x[sel] - cx) * k; nz = tz + (z[sel] - cz) * k; nh = hb + (h[sel] - hb) * k
        b[sel, 0] = nx; b[sel, 1] = -nz; b[sel, 2] = nh
        print('EDIT', o.name, 'moved', int(sel.sum()), 'vertices from box', mv['box'], 'to', mv['to'], 'scale', k, flush=True)
        x, z, h = b[:, 0], -b[:, 1], b[:, 2]
    fl = E.get('flatten')
    if fl:
        inc = np.zeros(len(b), bool)
        for px, pz in A['pads']: inc |= np.hypot(x - px, z - pz) < R + float(fl.get('margin', 0))
        sel = inc & (h > float(fl['above'])); b[sel, 2] = float(fl['to'])
        print('EDIT', o.name, 'flattened', int(sel.sum()), 'vertices inside the clear circles to', fl['to'], flush=True)
    m = np.array(o.matrix_world); loc = (from_built(b) - m[:3, 3]) @ np.linalg.inv(m[:3, :3]).T
    o.data.vertices.foreach_set('co', loc.ravel()); o.data.update()
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_image_format='AUTO')
print('EDIT wrote', OUT, 'scale', round(s, 5), flush=True)
