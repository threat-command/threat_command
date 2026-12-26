# Blender (headless): a side-by-side lineup of built unit models at one scale, for judging a new model against the family it joins.
#   blender -b --factory-startup -P bl_lineup.py -- <out.png> <width> <height> <view> <a.glb>[:<scale>] <b.glb>[:<scale>] ...
# view: concept - three-quarter from the front-left, nose to the lower left (the concept renders' framing; DARK=1 for their charcoal studio)
#       game  - three-quarter view from the front-left, 35 degrees down (close to the game's camera)
#       side  - straight from the left, level;  top - straight down;  front - straight from +X
# Each glb is placed left to right in the order given, its own longest side apart, all at the same world scale (models are in metres,
# frame F: +X forward, Z up after the root's turn), facing the camera's right so their noses point the same way. Labels are added after
# (PIL) by the caller; the left edge of each slot is printed as `SLOT <i> <x0> <x1>` in pixel columns.
# Light: a warm key from front-left 40 degrees up, a cool fill, and a white ground, Cycles CPU (SAMPLES, default 24).
import bpy, sys, math, os
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
OUT, W, H, VIEW = argv[0], int(argv[1]), int(argv[2]), argv[3]
ITEMS = argv[4:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = int(os.environ.get('SAMPLES', '24'))
sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = W, H
sc.render.film_transparent = False
sc.view_settings.view_transform = 'Standard'

def bounds(objs):
    mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
    for o in objs:
        if o.type != 'MESH': continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c); mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
    return mn, mx

placed = []; x = 0.0; gap = float(os.environ.get('GAP', '1.0'))
for it in ITEMS:
    path, _, sc_ = it.partition(':'); s = float(sc_) if sc_ else 1.0
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    roots = [o for o in new if o.parent is None]
    holder = bpy.data.objects.new('holder', None); sc.collection.objects.link(holder)
    for r in roots: r.parent = holder
    holder.scale = (s, s, s); bpy.context.view_layer.update()
    mn, mx = bounds(new)
    w = mx.x - mn.x if VIEW != 'front' else mx.y - mn.y
    holder.location = Vector((x - (mn.x if VIEW != 'front' else 0) , -(mn.y + mx.y) / 2 if VIEW != 'front' else x - mn.y, -mn.z))
    bpy.context.view_layer.update()
    mn2, mx2 = bounds(new); placed.append((mn2, mx2))
    x += w + gap

allmn = Vector(map(min, *[p[0] for p in placed])) if len(placed) > 1 else placed[0][0]
allmx = Vector(map(max, *[p[1] for p in placed])) if len(placed) > 1 else placed[0][1]
centre = (allmn + allmx) / 2; span = max(allmx.x - allmn.x, allmx.y - allmn.y, allmx.z - allmn.z)

# ground
bpy.ops.mesh.primitive_plane_add(size=span * 8, location=(centre.x, centre.y, 0))
g = bpy.context.active_object; gm = bpy.data.materials.new('ground'); gm.use_nodes = True
gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.03, 0.033, 0.036, 1) if os.environ.get('DARK') else (0.62, 0.63, 0.62, 1); gm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.9
g.data.materials.append(gm)
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.02, 0.022, 0.026, 1) if os.environ.get('DARK') else (0.55, 0.6, 0.66, 1); world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.55
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
sun.data.energy = 3.2; sun.data.angle = math.radians(3); sun.data.color = (1.0, 0.97, 0.92)
sun.rotation_euler = (Vector((0, 0, 0)) - Vector((0.6, -0.9, 0.85))).to_track_quat('-Z', 'Y').to_euler()

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'
dirs = {'concept': Vector((1.0, 0.85, 0.62)), 'game': Vector((0.25, -1.0, 0.85)), 'side': Vector((0, -1, 0.0001)), 'top': Vector((0.0001, 0, 1)), 'front': Vector((1, 0, 0.0001))}
d = dirs[VIEW].normalized()
cam.location = centre + d * span * 3
cam.rotation_euler = (centre - cam.location).to_track_quat('-Z', 'Y').to_euler()
aspect = W / H
wide = (allmx.x - allmn.x) if VIEW != 'front' else (allmx.y - allmn.y)
cam.data.ortho_scale = max(wide * 1.08, (allmx.z - allmn.z + (allmx.y - allmn.y) * (0.7 if VIEW == 'game' else 0)) * 1.25 * aspect)
if VIEW == 'concept': cam.data.ortho_scale = max(allmx.x - allmn.x, allmx.y - allmn.y) * 1.45
cam.data.clip_end = span * 20
bpy.context.view_layer.update()
from bpy_extras.object_utils import world_to_camera_view
for i, (mn, mx) in enumerate(placed):
    a = world_to_camera_view(sc, cam, Vector((mn.x, centre.y, 0))); b = world_to_camera_view(sc, cam, Vector((mx.x, centre.y, 0)))
    print('SLOT', i, int(a.x * W), int(b.x * W), flush=True)
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print('wrote', OUT)
