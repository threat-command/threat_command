# Blender (headless): renders a built unit from four sides with a sphere on every MUZZLE (red), EXHAUST (orange), TIRE (green) and TREADS (blue) node,
# for the review sheet build_units.py writes after a build (review-markers.png).
#   blender -b --factory-startup -P bl_markers.py -- <model.glb> <outdir>      writes <outdir>/m-front|right|back|top.png
import bpy, sys, os
from mathutils import Vector

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=src)
COLOURS = (('MUZZLE', (1, 0.1, 0.1)), ('EXHAUST', (1, 0.5, 0)), ('TIRE', (0.1, 0.9, 0.1)), ('TREADS', (0.2, 0.4, 1)))
meshes = [o for o in scene.objects if o.type == 'MESH']
pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))); hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
size = max((hi - lo)); r = 0.02 * size
for o in list(scene.objects):
    if o.type != 'EMPTY': continue
    for prefix, col in COLOURS:
        if o.name.startswith(prefix):
            if prefix == 'TREADS':   # the node sits at the part's centre; mark it larger
                rad = 3 * r
            elif prefix == 'TIRE': rad = 2 * r
            else: rad = r
            bpy.ops.mesh.primitive_uv_sphere_add(radius=rad, location=o.matrix_world.translation)
            ball = bpy.context.active_object; m = bpy.data.materials.new(o.name); m.diffuse_color = (*col, 1)
            ball.data.materials.append(m); ball.show_in_front = True
scene.render.engine = 'BLENDER_WORKBENCH'; scene.display.shading.light = 'STUDIO'; scene.display.shading.color_type = 'MATERIAL'
scene.render.resolution_x = scene.render.resolution_y = 700
for o in meshes:
    if not o.data.materials: continue
    for m in o.data.materials: m.diffuse_color = (0.6, 0.6, 0.6, 1)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
c = (lo + hi) / 2
for name, d in (('front', (1, 0.0001, 0.3)), ('right', (0.0001, -1, 0.3)), ('back', (-1, 0.0001, 0.3)), ('top', (0.0001, 0.0001, 1))):
    cam.location = c + Vector(d).normalized() * size * 2.2
    cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(out, f'm-{name}.png'); bpy.ops.render.render(write_still=True)
print('UNIT markers rendered')
