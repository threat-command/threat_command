# Blender (headless): a running-gear review sheet, to name a unit's tyres and tread belts (TIRE_*, TREADSL/R groups).
#   YAW=<deg> blender -b --factory-startup -P bl_gearsheet.py -- <seg.glb> <out.png>
# Renders the segmentation from the left (+Y) and the right (-Y), front (+X after YAW) to the left of the left view,
# orthographic, with every part in the lower 45% of the model in its own colour and its number printed on it; the
# rest (and the largest part, the hull) is grey. Each view labels only its own side's parts. Prints "GEAR <n> x y z sx sy sz" per coloured part (after YAW).
import bpy, sys, os, math, subprocess, colorsys
from mathutils import Vector, Matrix
from bpy_extras.object_utils import world_to_camera_view

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
YAW = float(os.environ.get('YAW', '0'))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
obs = [o for o in sc.objects if o.type == 'MESH']
R = Matrix.Rotation(math.radians(YAW), 4, 'Z')
for o in obs: o.matrix_world = R @ o.matrix_world
bpy.context.view_layer.update()
def bbox(o):
    w = [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn = Vector([min(v[i] for v in w) for i in range(3)]); mx = Vector([max(v[i] for v in w) for i in range(3)]); return mn, mx
allb = [bbox(o) for o in obs]
mn = Vector([min(b[0][i] for b in allb) for i in range(3)]); mx = Vector([max(b[1][i] for b in allb) for i in range(3)])
H = mx.z - mn.z; ctr = (mn + mx) / 2; size = max(mx - mn)
hull = max(obs, key=lambda o: len(o.data.polygons))
num = lambda o: int(o.name.split('_')[-1].split('.')[0]) if o.name.split('_')[-1].split('.')[0].isdigit() else -1
low = []
for o, (a, b) in zip(obs, allb):
    c = (a + b) / 2
    s = b - a
    if c.z - mn.z < 0.45 * H and o != hull:   # the hull itself stays grey
        low.append((o, c))
        print(f'GEAR {num(o)} {c.x:.3f} {c.y:.3f} {c.z:.3f} {s.x:.3f} {s.y:.3f} {s.z:.3f}', flush=True)
sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.color_type = 'OBJECT'; sc.display.shading.light = 'STUDIO'
sc.render.resolution_x, sc.render.resolution_y = 1000, 560
for o in obs: o.color = (0.6, 0.6, 0.6, 1)
import json
GROUPS = json.loads(os.environ.get('GROUPS', '{}'))   # optional proposal: name -> parts, each drawn in one colour and labelled
named = {p: g for g, spec in GROUPS.items() for p in spec}
gcol = {g: colorsys.hsv_to_rgb((i * 0.618) % 1, 0.8, 0.95) for i, g in enumerate(GROUPS)}
for i, (o, c) in enumerate(low):
    r, g, b = gcol[named[num(o)]] if num(o) in named else ((0.45, 0.45, 0.5) if GROUPS else colorsys.hsv_to_rgb((i * 0.618) % 1, 0.75, 0.95)); o.color = (r, g, b, 1)
for o in obs:
    if num(o) in named and o not in [x for x, _ in low]: o.color = (*gcol[named[num(o)]], 1)
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = max(mx.x - mn.x, (mx.z - mn.z) / 0.56) * 1.08
shots = []
for side, sgn in (('left', 1), ('right', -1)):
    cam.location = ctr + Vector((0, sgn * size * 3, 0)); cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.view_layer.update()
    f = out + f'.{side}.png'; sc.render.filepath = f; bpy.ops.render.render(write_still=True)
    ann = []
    for o, c in low:
        p = world_to_camera_view(sc, cam, c)
        if 0 <= p.x <= 1 and 0 <= p.y <= 1 and sgn * (c.y - ctr.y) > -0.05 * size:   # label only this side's parts
            ann += ['-annotate', f'+{int(p.x * 1000) - 10}+{int((1 - p.y) * 560) - 10}', named.get(num(o), str(num(o))) if GROUPS else str(num(o))]
    lab = f + '.l.png'
    subprocess.run(['magick', f, '-fill', 'black', '-stroke', 'white', '-strokewidth', '1', '-font', '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
                    '-pointsize', '22', *ann, '-gravity', 'north', '-stroke', 'none', '-annotate', '+0+4', f'{side} side (front {"left" if sgn > 0 else "right"})', lab], check=True)
    shots.append(lab)
subprocess.run(['magick', *shots, '-append', out], check=True)
print('GEAR sheet', out, flush=True)
