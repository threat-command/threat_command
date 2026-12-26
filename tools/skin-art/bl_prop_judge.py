# Blender (headless): judging renders of built props at the game's camera (docs/handoff/assets-2026-10-25.md: "judge models in Blender at
# the game angle and size before judging them in game"), each prop beside a 2050 unit for scale.
#   blender -b --factory-startup -P bl_prop_judge.py -- <out.png> <width> <height> <view> <ground.png> <unit.glb>:<scale>:<x>:<y>:<yawdeg> <prop.glb>:<x>:<y>:<yawdeg>[:<tint hex>[:<z>[:<scale>]]] ...
# view: top   - straight down (TOP_H above the ground, default 170), north up
#       game  - EA's camera: 37.5 degrees above the horizon, 50 degree horizontal field of view, 232 above the ground (the default zoom)
#       close - the same pitch at 95 above the ground; side - a low three-quarter view
# Positions are world units in the game's map plane (x east, y north, z up): a glb's +Z front is turned to the yaw (0 = facing south, towards
# the camera). A prop's vertex colour does what the game's shader does: albedo x mix(1, tint, R) x G.
# Light: the 2050 sun (render/light2050.ts): 40 degrees up, from behind-right of the camera, with a weak fill.
import bpy, sys, math, os
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
OUT, W, H, VIEW, GROUND = argv[0], int(argv[1]), int(argv[2]), argv[3], argv[4]
UNIT = argv[5]; PROPS = argv[6:]

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = int(os.environ.get('SAMPLES', '48'))
sc.render.resolution_x, sc.render.resolution_y = W, H
sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
sc.world = bpy.data.worlds.new('w'); sc.world.use_nodes = True
bg = sc.world.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.55, 0.62, 0.72, 1); bg.inputs[1].default_value = 0.55


def place(objs, x, y, yaw_deg, scale=1.0, z=0.0):
    """glTF objects (imported Y-up -> Blender Z-up, front +Z -> -Y) placed at map (x, y) with the front turned to yaw."""
    root = bpy.data.objects.new('root', None); sc.collection.objects.link(root)
    for o in objs:
        if o.parent is None: o.parent = root
    # glTF front (+Z) arrives as Blender -Y; turn it so 0 faces the camera (-Y in the map, the camera looks north)
    root.rotation_euler = (0, 0, math.radians(yaw_deg)); root.location = (x, y, z); root.scale = (scale, scale, scale)
    return root


def import_glb(path):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def tint_materials(objs, tint):
    """The game's prop shading: base colour x mix(1, tint, vertex R) x vertex G."""
    for o in objs:
        if o.type != 'MESH' or not o.data.color_attributes: continue
        for slot in o.material_slots:
            m = slot.material
            if m is None or m.get('_tinted'): continue
            m = m.copy(); slot.material = m; m['_tinted'] = 1
            nt = m.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
            # the importer multiplies COLOR_0 into the base colour (the glTF rule); the game reads it as a mask instead, so start from the texture itself
            tex = next((n for n in nt.nodes if n.type == 'TEX_IMAGE' and n.image and n.image.name.split('.')[0].endswith('_color')), None)
            src = tex.outputs['Color'] if tex is not None else (bsdf.inputs['Base Color'].links[0].from_socket if bsdf.inputs['Base Color'].links else None)
            if src is None: continue
            ca = nt.nodes.new('ShaderNodeVertexColor'); ca.layer_name = o.data.color_attributes[0].name
            sep = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(ca.outputs['Color'], sep.inputs['Color'])
            mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.inputs[6].default_value = (1, 1, 1, 1)
            mix.inputs[7].default_value = (*tint, 1); nt.links.new(sep.outputs['Red'], mix.inputs['Factor'])
            mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1
            nt.links.new(src, mul.inputs[6]); nt.links.new(mix.outputs[2], mul.inputs[7])
            shade = nt.nodes.new('ShaderNodeMix'); shade.data_type = 'RGBA'; shade.blend_type = 'MULTIPLY'; shade.inputs['Factor'].default_value = 1
            nt.links.new(mul.outputs[2], shade.inputs[6]); nt.links.new(sep.outputs['Green'], shade.inputs[7])
            nt.links.new(shade.outputs[2], bsdf.inputs['Base Color'])


# ground: the 2050 grass, 80 world units a tile (types.json tilesAcross 8)
if os.environ.get('WATER_Z'):   # a river under a bridge: the bank lowered, a water plane 2.75 below the deck (map-props-art.md 3)
    bpy.ops.mesh.primitive_plane_add(size=4000, location=(0, 0, float(os.environ['WATER_Z']))); wp = bpy.context.active_object
    wm = bpy.data.materials.new('water'); wm.use_nodes = True; wb = wm.node_tree.nodes['Principled BSDF']
    wb.inputs['Base Color'].default_value = (0.05, 0.09, 0.08, 1); wb.inputs['Roughness'].default_value = 0.08; wp.data.materials.append(wm)
bpy.ops.mesh.primitive_plane_add(size=4000, location=(0, 0, float(os.environ.get('GROUND_Z', '0')))); g = bpy.context.active_object
gm = bpy.data.materials.new('ground'); gm.use_nodes = True; nt = gm.node_tree; bs = nt.nodes['Principled BSDF']
tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = bpy.data.images.load(GROUND)
tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1 / 80, 1 / 80, 1)
nt.links.new(tc.outputs['Object'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], tx.inputs['Vector']); nt.links.new(tx.outputs['Color'], bs.inputs['Base Color'])
bs.inputs['Roughness'].default_value = 0.95; g.data.materials.append(gm)

unit_path, uscale, ux, uy, uyaw = UNIT.split(':')
uo = import_glb(unit_path)
if os.environ.get('ANIM'):   # ANIM="<anims.glb>:<clip>:<frame>": a rigged unit shown mid-clip (the clip file carries the same rig)
    ap, clip, frame = os.environ['ANIM'].rsplit(':', 2)
    arm_ = next(o for o in uo if o.type == 'ARMATURE')
    before = set(bpy.data.objects); acts_before = set(bpy.data.actions); bpy.ops.import_scene.gltf(filepath=ap)
    new_acts = [a for a in bpy.data.actions if a not in acts_before]
    act = next((a for a in new_acts if a.name == clip or a.name.endswith('|' + clip) or a.name.endswith(clip)), None)
    for o in [o for o in bpy.data.objects if o not in before]: bpy.data.objects.remove(o, do_unlink=True)
    arm_.animation_data_create(); arm_.animation_data.action = act
    try: arm_.animation_data.action_slot = act.slots[0]
    except Exception: pass
    arm_.data.pose_position = 'POSE'; sc.frame_set(int(frame)); bpy.context.view_layer.update()
    print('ANIM', clip, act.name if act else None, act.frame_range[:] if act else None, flush=True)
place([o for o in uo if o.parent is None], float(ux), float(uy), float(uyaw) - 90, float(uscale))   # units face +X; turned to face the yaw like a prop

for spec in PROPS:
    f = spec.split(':'); path, x, y, yaw = f[0], float(f[1]), float(f[2]), float(f[3])
    tint = tuple(int(f[4][i:i + 2], 16) / 255 for i in (0, 2, 4)) if len(f) > 4 and f[4] else (1, 1, 1)
    objs = import_glb(path); tint_materials(objs, tint)
    place([o for o in objs if o.parent is None], x, y, yaw, z=float(f[5]) if len(f) > 5 and f[5] else 0.0, scale=float(f[6]) if len(f) > 6 and f[6] else 1.0)   # a bridge floats 0.25 (BRIDGE_FLOAT_AMT)

# FOOT="x:y:hx:hy[;...]": a footprint box (half extents, map x/y) drawn as a red frame on the ground at each place, for squareness checks (docs/tools/map-props.md)
for f in [f for f in os.environ.get('FOOT', '').split(';') if f]:
    fx, fy, hx, hy = (float(v) for v in f.split(':')); t = 0.7
    for (cx_, cy_, sx_, sy_) in ((fx, fy - hy, hx + t, t), (fx, fy + hy, hx + t, t), (fx - hx, fy, t, hy + t), (fx + hx, fy, t, hy + t)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(cx_, cy_, 0.4)); b = bpy.context.active_object; b.scale = (sx_ * 2, sy_ * 2, 0.8)
        bm = bpy.data.materials.new('foot'); bm.use_nodes = True; bn = bm.node_tree.nodes['Principled BSDF']
        bn.inputs['Base Color'].default_value = (1, 0.05, 0.05, 1); bn.inputs['Emission Color'].default_value = (1, 0.05, 0.05, 1); bn.inputs['Emission Strength'].default_value = 1.0
        b.data.materials.append(bm)

# the 2050 sun: 40 degrees up; bearing 155 from the camera's view direction (north): from behind-right of the camera
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
sun.data.energy = 4.2; sun.data.angle = math.radians(1.5)
el, br = math.radians(40), math.radians(155)
d = Vector((-math.sin(br) * math.cos(el), -math.cos(br) * math.cos(el), -math.sin(el)))   # direction the light travels (camera looks +Y)
sun.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

xs = [float(s.split(':')[1]) for s in PROPS] + [float(ux)]; ys = [float(s.split(':')[2]) for s in PROPS] + [float(uy)]
cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.sensor_fit = 'HORIZONTAL'; cam.data.angle = math.radians(50); cam.data.clip_end = 20000
pitch = math.radians(float(os.environ.get('PITCH', '37.5')))
if VIEW == 'top': pitch = math.radians(89.9)   # straight down, north up
height = {'top': float(os.environ.get('TOP_H', '170')), 'game': 232.0, 'close': float(os.environ.get('CLOSE_H', '95')), 'side': 30.0}[VIEW]
if VIEW == 'side': pitch = math.radians(14)
dist = height / math.sin(pitch)
target = Vector((cx, cy, 6 if VIEW not in ('game', 'top') else 0))
eye = target + Vector((0, -math.cos(pitch) * dist, math.sin(pitch) * dist))
cam.location = eye; cam.rotation_euler = (target - eye).to_track_quat('-Z', 'Y').to_euler()
sc.render.filepath = OUT; bpy.ops.render.render(write_still=True)
print('JUDGE', OUT, flush=True)
