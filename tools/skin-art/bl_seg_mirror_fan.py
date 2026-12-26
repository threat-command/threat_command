# Blender: move the Stratos's second ducted fan out of the hull part of its Tripo segmentation into a part of its own.
# The segmentation gave the near fan as part 3 and fused the far fan into part 0 (the hull). The far fan sits point-symmetric
# to part 3 about the disc's centre line; every part-0 face inside part 3's circle mirrored there, and above the bottom of
# part 3, becomes the new part NEW. No new Tripo task (a parts pass, not a model).
#   NEW=25 blender -b --factory-startup -P tools/skin-art/bl_seg_mirror_fan.py -- <seg-model.glb> <out.glb>
# Used for the Stratos (2026-12-12): back up the unit's seg-model.glb, put the output in its place, name the new part in the
# approved groups (ROTOR01 {"parts": [3, 4, 19, 20, 21, 23], "spin": "z", "radius": 0.97}, ROTOR02 {"parts": [25], ...}),
# remove "build" from the unit's done stages and `build_units.py run` again. Part numbers are the Stratos's; another unit needs its own.
import bpy, sys, os
import numpy as np
src, out = sys.argv[sys.argv.index('--') + 1:][:2]
NEW = int(os.environ.get('NEW', '25'))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
parts = {}
for o in bpy.data.objects:
    if o.type != 'MESH': continue
    t = o.name.split('_')[-1].split('.')[0]
    if t.isdigit(): parts[int(t)] = o
def centres(o):
    c = np.empty(len(o.data.polygons) * 3); o.data.polygons.foreach_get('center', c); c = c.reshape(-1, 3)
    m = np.array(o.matrix_world); return c @ m[:3, :3].T + m[:3, 3]
near = centres(parts[3])
lo, hi = near.min(0), near.max(0)
ctr = (lo + hi) / 2; R = float(max(hi[:2] - lo[:2]) / 2)
far = np.array([-ctr[0], -ctr[1]])
hull = parts[0]; hc = centres(hull)
r = np.hypot(hc[:, 0] - far[0], hc[:, 1] - far[1])
mask = (r < R * 1.02) & (hc[:, 2] > lo[2] - 0.01)
print('SPLIT near fan centre', np.round(ctr, 3).tolist(), 'radius', round(R, 3), 'far centre', np.round(far, 3).tolist(), 'faces moved', int(mask.sum()), 'of', len(hc))
bpy.ops.object.select_all(action='DESELECT'); hull.select_set(True); bpy.context.view_layer.objects.active = hull
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
hull.data.polygons.foreach_set('select', mask)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
new = [o for o in bpy.context.selected_objects if o != hull][0]
new.name = f"{hull.name.rsplit('_', 1)[0]}_{NEW}"
nc = centres(new); print('SPLIT new part', new.name, 'centre', np.round((nc.min(0) + nc.max(0)) / 2, 3).tolist(), 'size', np.round(nc.max(0) - nc.min(0), 3).tolist())
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_materials='NONE')
print('SPLIT wrote', out)
