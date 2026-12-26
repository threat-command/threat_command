# Blender (headless): a clip sheet for judging a unit's animations, one row per clip, frames spread evenly over the clip, seen from the side
# (knees and legs read in profile), plus an optional three-quarter row from above at the game camera's pitch.
#   blender -b --factory-startup -P bl_clipsheet.py -- <unit.glb> <out dir> <clip>[,<clip>...] [frames per row, default 6] [yaw degrees of the three-quarter camera, default 35] [anims glb with the clips]
# Writes <out dir>/clip-<clip>-side.png and -game.png (a strip of the frames, left to right) and prints "CLIPS <clip> <first> <last>".
# A clip is an action of the glb (a rigged soldier's `walk`, a leg walker's `mite.walk`: the match is a suffix test on the action name).
import bpy, sys, os, math, subprocess
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
GLB, OUT, CLIPS = argv[0], argv[1], argv[2].split(',')
N = int(argv[3]) if len(argv) > 3 else 6
QYAW = float(argv[4]) if len(argv) > 4 else 35.0
ANIMS = argv[5] if len(argv) > 5 else None
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
sc = bpy.context.scene
ANIMATED = set()
if ANIMS:   # the clips live in the pack's anims/<unit>.glb (nodes only): import it, remember which objects it animates (by name), drop its objects
    before = set(sc.objects); bpy.ops.import_scene.gltf(filepath=ANIMS)
    for o in [o for o in sc.objects if o not in before]:
        if o.animation_data is not None and (o.animation_data.action or o.animation_data.nla_tracks): ANIMATED.add(o.name.split('.0')[0])
        bpy.data.objects.remove(o)
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = int(os.environ.get('SAMPLES', '24'))
sc.render.resolution_x = sc.render.resolution_y = int(os.environ.get('RES', '480'))
sc.view_settings.view_transform = 'Standard'
sc.world = bpy.data.worlds.new('w'); sc.world.use_nodes = True
bg = sc.world.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.5, 0.56, 0.66, 1); bg.inputs[1].default_value = 0.6
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
sun.data.energy = 4.0; sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(-35))
bpy.ops.mesh.primitive_plane_add(size=60); gp = bpy.context.active_object
gm = bpy.data.materials.new('g'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.2, 0.32, 0.14, 1); gp.data.materials.append(gm)
meshes = [o for o in sc.objects if o.type == 'MESH' and o is not gp]
roots = [o for o in sc.objects if o.parent is None and o is not gp and o is not sun]


def set_clip(clip):
    """Points every animated object of the unit at its action for `clip`; returns (objects moved, first frame, last frame)."""
    hit = 0; lo, hi = 1e9, -1e9
    act = bpy.data.actions.get(clip)
    if act is None: return 0, 0, 0
    for o in sc.objects:
        if o.name not in ANIMATED: continue
        if o.animation_data is None: o.animation_data_create()
        ad = o.animation_data
        for t in list(ad.nla_tracks): ad.nla_tracks.remove(t)
        ad.action = act
        if hasattr(ad, 'action_suitable_slots') and ad.action_suitable_slots: ad.action_slot = ad.action_suitable_slots[0]
        hit += 1
    return hit, act.frame_range[0], act.frame_range[1]


def bounds():
    pts = []
    for o in meshes:
        pts += [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn = Vector([min(p[i] for p in pts) for i in range(3)]); mx = Vector([max(p[i] for p in pts) for i in range(3)])
    return mn, mx


cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.angle = math.radians(35)
sc.frame_set(1); bpy.context.view_layer.update()
mn, mx = bounds(); size = max(mx - mn); ctr = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, (mn.z + mx.z) / 2))
gp.location.z = 0.0
dist = size * 2.2


def aim(kind):
    if kind == 'side':   # profile: the camera on the unit's right (-Y in Blender), the unit faces +X
        eye = ctr + Vector((0, -dist, size * 0.1))
    else:                # three-quarter from the front-right and above, 37.5 degrees like the game
        yaw = math.radians(QYAW); pitch = math.radians(37.5)
        eye = ctr + Vector((math.cos(yaw) * math.cos(pitch), -math.sin(yaw) * math.cos(pitch), math.sin(pitch))) * dist
    cam.location = eye; cam.rotation_euler = (ctr - eye).to_track_quat('-Z', 'Y').to_euler()


for clip in CLIPS:
    hit, lo, hi = set_clip(clip)
    print('CLIPS', clip, hit, lo, hi, flush=True)
    if hit == 0: continue
    for kind in ('side', 'game'):
        aim(kind); shots = []
        for i in range(N):
            f = lo + (hi - lo) * i / N      # N frames of a loop (the last equals the first)
            sc.frame_set(int(round(f)), subframe=f - int(round(f))); bpy.context.view_layer.update()
            p = os.path.join(OUT, f'f-{clip}-{kind}-{i}.png'); sc.render.filepath = p; bpy.ops.render.render(write_still=True); shots.append(p)
        subprocess.run(['magick', *shots, '+append', os.path.join(OUT, f'clip-{clip}-{kind}.png')], check=True)
        for p in shots: os.remove(p)
print('CLIPSHEET done', flush=True)
