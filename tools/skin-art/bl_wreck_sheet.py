# Blender (headless): a judging render of models at the game's camera (EA's: 37.5 degrees above the horizon, 50 degree field of view), on tan ground,
# under the 2050 sun (render/light2050.ts: 40 degrees up, from behind-right of the camera). The live model and its wreck side by side.
#   blender -b --factory-startup -P bl_wreck_sheet.py -- <out.png> <width> <height> <dist_m> <glb:x:y:yawdeg[:scale]> ...
# x east, y north (the camera looks north), metres. env SAMPLES (default 32), PITCH.
import bpy, sys, os, math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
OUT, W, H, DIST = argv[0], int(argv[1]), int(argv[2]), float(argv[3])
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = int(os.environ.get('SAMPLES', '32')); sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = W, H; sc.render.filepath = OUT; sc.render.image_settings.file_format = 'PNG'
sc.world = bpy.data.worlds.new('w'); sc.world.use_nodes = True
bg = sc.world.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.55, 0.62, 0.72, 1); bg.inputs[1].default_value = 0.55
sc.view_settings.view_transform = 'Standard'

cx = 0.0
for spec in argv[4:]:
    p = spec.split(':'); path, x, y, yaw = p[0], float(p[1]), float(p[2]), float(p[3]); k = float(p[4]) if len(p) > 4 else 1.0
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    holder = bpy.data.objects.new('h', None); sc.collection.objects.link(holder)
    holder.location = (x, y, 0); holder.rotation_euler = (0, 0, math.radians(yaw)); holder.scale = (k, k, k)
    for o in new:
        if o.parent is None: o.parent = holder
        if o.type == 'EMPTY' and o.name[:5] in ('SMOKE', 'FIRE0', 'EXHAU', 'MUZZL'): o.hide_render = True
    cx += x

# ground: tan with some noise
bpy.ops.mesh.primitive_plane_add(size=600, location=(0, 0, -0.01)); g = bpy.context.active_object
gm = bpy.data.materials.new('g'); gm.use_nodes = True; b = next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
b.inputs['Base Color'].default_value = (0.30, 0.19, 0.10, 1); b.inputs['Roughness'].default_value = 0.95
nz = gm.node_tree.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 0.5; nz.inputs['Detail'].default_value = 8
mx = gm.node_tree.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs['Factor'].default_value = 0.35
mx.inputs[6].default_value = (0.30, 0.19, 0.10, 1); mx.inputs[7].default_value = (0.20, 0.12, 0.06, 1)
gm.node_tree.links.new(nz.outputs['Fac'], mx.inputs['Factor']); gm.node_tree.links.new(mx.outputs[2], b.inputs['Base Color'])
g.data.materials.append(gm)

sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
sun.data.energy = 4.2; sun.data.angle = math.radians(1.5)
el = math.radians(40); br = math.radians(155)
d = Vector((-math.sin(br) * math.cos(el), -math.cos(br) * math.cos(el), -math.sin(el)))
sun.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.angle = math.radians(50)
pitch = math.radians(float(os.environ.get('PITCH', '37.5')))
mid = Vector((cx / max(1, len(argv) - 4), 0, 1.0))
cam.location = mid + Vector((0, -math.cos(pitch), math.sin(pitch))) * DIST
cam.rotation_euler = (mid - cam.location).to_track_quat('-Z', 'Y').to_euler()
bpy.ops.render.render(write_still=True)
print('SHEET', OUT)
