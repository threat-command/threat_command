# Blender (headless): how bright a built unit's textures read, for the grade's per-unit lift (build_units.py).
#   blender -b --factory-startup -P bl_albedo.py -- <unit.glb> <out.png>
# Renders the model flat-lit (texture colour only, no shading) from the front (+X, a little above), as the concept's
# front view is framed, and prints "UNIT albedo <mean grey 0-255 over the model's pixels>".
import bpy, sys
import numpy as np
from mathutils import Vector

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'FLAT'; sc.display.shading.color_type = 'TEXTURE'
sc.view_settings.view_transform = 'Standard'; sc.render.film_transparent = True
sc.render.resolution_x = sc.render.resolution_y = 400
ws = [o.matrix_world @ Vector(c) for o in sc.objects if o.type == 'MESH' for c in o.bound_box]
mn = Vector([min(v[i] for v in ws) for i in range(3)]); mx = Vector([max(v[i] for v in ws) for i in range(3)])
c = (mn + mx) / 2; s = max(mx - mn)
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
cam.location = c + Vector((s * 1.6, 0, s * 0.9)); cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.filepath = out; bpy.ops.render.render(write_still=True)
px = np.array(bpy.data.images.load(out).pixels[:], dtype=np.float32).reshape(-1, 4)
a = px[:, 3]; grey = px[:, :3] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)   # the PNG is sRGB-encoded
print(f'UNIT albedo {255 * float((grey * a).sum() / max(a.sum(), 1e-6)):.1f}', flush=True)
