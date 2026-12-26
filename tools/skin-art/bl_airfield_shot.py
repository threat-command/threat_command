# Blender (headless): a review picture of a cut-down airfield as the game draws it, from the shipped-style model files: the airfield at its
# binding scale with an aircraft set on each PAD0n point READ FROM THE MODEL (so the picture checks the points, not a plan), a tank beside
# it, and optionally the old airfield beside that, everything at its binding scale (engine world units), one camera.
#   blender -b --factory-startup -P bl_airfield_shot.py -- <out.png> <spec.json>
# spec: {"airfield": {"glb", "scale"}, "aircraft": [{"glb", "scale", "yaw"?}, x4], "tank": {"glb", "scale"}, "old": {"glb", "scale"}?,
#        "camera": {"pitch": deg, "yaw": deg, "dist": u, "lens": mm}?, "size": [w, h]?, "closeup": bool?}
# Prints SHOT lines with every PAD point (world units) and where each aircraft's lowest point ended up against the deck.
import bpy, sys, os, json, math
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
OUT, SPEC = argv[0], json.load(open(argv[1]))
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def load(path, scale, at=(0, 0, 0), yaw=0.0):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=path); new = [o for o in bpy.data.objects if o not in before]
    roots = [o for o in new if o.parent is None]
    holder = bpy.data.objects.new('HOLD_' + os.path.basename(path), None); scene.collection.objects.link(holder)
    for r in roots: r.parent = holder
    holder.scale = (scale,) * 3; holder.rotation_euler = (0, 0, math.radians(yaw)); holder.location = at
    bpy.context.view_layer.update()
    return holder, new

def lowest(objs):
    zs = []
    for o in objs:
        if o.type != 'MESH': continue
        m = o.matrix_world; zs += [(m @ v.co).z for v in o.data.vertices]
    return min(zs)

af, af_objs = load(SPEC['airfield']['glb'], SPEC['airfield']['scale'])
pads = sorted([o for o in af_objs if o.name.startswith('PAD')], key=lambda o: o.name)
print('SHOT pads', [(o.name, [round(c, 2) for c in o.matrix_world.translation]) for o in pads], flush=True)
for o, a in zip(pads, SPEC['aircraft']):
    p = o.matrix_world.translation.copy()
    h, objs = load(a['glb'], a['scale'], (p.x, p.y, p.z), a.get('yaw', 0))
    print('SHOT aircraft', os.path.basename(a['glb']), 'on', o.name, 'at', [round(c, 2) for c in p], 'lowest point', round(lowest(objs), 3), 'deck', round(p.z, 3), flush=True)
lo = np.array([min((o.matrix_world @ v.co).x for v in o.data.vertices) for o in af_objs if o.type == 'MESH']).min()
hiy = max(max((o.matrix_world @ v.co).y for v in o.data.vertices) for o in af_objs if o.type == 'MESH')
if SPEC.get('tank'):
    load(SPEC['tank']['glb'], SPEC['tank']['scale'], (SPEC['tank'].get('x', 0), hiy + SPEC['tank'].get('gap', 22), 0), SPEC['tank'].get('yaw', 0))
if SPEC.get('old'):
    load(SPEC['old']['glb'], SPEC['old']['scale'], SPEC['old']['at'])

# ground, sun and sky like the game's daylight
bpy.ops.mesh.primitive_plane_add(size=4000); g = bpy.context.active_object
gm = bpy.data.materials.new('ground'); gm.use_nodes = True; gb = gm.node_tree.nodes['Principled BSDF']
gb.inputs['Base Color'].default_value = (0.20, 0.19, 0.16, 1); gb.inputs['Roughness'].default_value = 1; g.data.materials.append(gm)
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); scene.collection.objects.link(sun)
sun.data.energy = 4.0; sun.rotation_euler = (math.radians(40), math.radians(12), math.radians(35)); sun.data.angle = math.radians(2)
w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.62, 0.72, 1)
w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.9
scene.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE_NEXT'
W, H = SPEC.get('size', [1600, 900]); scene.render.resolution_x, scene.render.resolution_y = W, H
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
c = SPEC.get('camera', {}); pitch, yaw, dist = math.radians(c.get('pitch', 50)), math.radians(c.get('yaw', -35)), c.get('dist', 330)
target = Vector(c.get('target', (0, 0, 6)))
cam.location = target + Vector((-math.cos(pitch) * math.cos(yaw), -math.cos(pitch) * math.sin(yaw), math.sin(pitch))) * dist
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = c.get('lens', 50); cam.data.clip_end = 5000
scene.render.filepath = OUT; bpy.ops.render.render(write_still=True)
print('SHOT wrote', OUT, flush=True)
