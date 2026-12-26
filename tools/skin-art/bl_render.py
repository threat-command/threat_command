import bpy, sys, math, os
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:]
glb, outprefix = argv[0], argv[1]
RES = int(argv[2]) if len(argv) > 2 else 512; DIST = float(argv[3]) if len(argv) > 3 else 2.6   # pixels, camera distance in model sizes
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
mn = Vector((1e9,)*3); mx = Vector((-1e9,)*3)
for o in objs:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c); mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
centre = (mn + mx) / 2; size = max(mx - mn)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.samples = 24; scene.cycles.device = 'CPU'
scene.render.resolution_x = scene.render.resolution_y = RES
scene.render.film_transparent = False
world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.11, 0.12, 0.14, 1); world.node_tree.nodes['Background'].inputs[1].default_value = 1.0
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.5; so = bpy.data.objects.new('sun', sun); scene.collection.objects.link(so); so.rotation_euler = (math.radians(50), math.radians(-20), math.radians(-40))
fill = bpy.data.lights.new('fill', 'SUN'); fill.energy = 1.2; fo = bpy.data.objects.new('fill', fill); scene.collection.objects.link(fo); fo.rotation_euler = (math.radians(60), 0, math.radians(140))
cam = bpy.data.cameras.new('c'); cam.lens = 50; co = bpy.data.objects.new('c', cam); scene.collection.objects.link(co); scene.camera = co
views = [(-35, 35), (145, 30), (0, 2), (0, 89)]  # azimuth, elevation (deg)
for i, (az, el) in enumerate(views):
    d = size * DIST
    a, e = math.radians(az - 90), math.radians(el)
    co.location = centre + Vector((d * math.cos(e) * math.cos(a), d * math.cos(e) * math.sin(a), d * math.sin(e)))
    co.rotation_euler = (centre - co.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = f'{outprefix}-v{i}.png'
    bpy.ops.render.render(write_still=True)
