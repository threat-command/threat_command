# Blender (headless): a review sheet for a Tripo segmentation, so a person or agent can say which parts move.
#   blender -b --factory-startup -P bl_partsheet.py -- <seg.glb> <out.png>
# Prints one "PARTS <n> faces <count> centre <x y z> size <x y z>" line per part (Tripo's frame; Z up in Blender), largest
# first, and writes a sheet of the 12 largest parts, each shown red on the grey model and labelled with its number.
import bpy, sys, os, subprocess, tempfile
from mathutils import Vector

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
parts = []
for o in sc.objects:
    if o.type != 'MESH': continue
    w = [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn = Vector([min(v[i] for v in w) for i in range(3)]); mx = Vector([max(v[i] for v in w) for i in range(3)])
    n = int(o.name.split('_')[-1].split('.')[0]) if o.name.split('_')[-1].split('.')[0].isdigit() else -1
    parts.append((len(o.data.polygons), n, o, (mn + mx) / 2, mx - mn))
parts.sort(key=lambda p: -p[0])
for faces, n, o, c, s in parts:
    print(f'PARTS {n} faces {faces} centre {c.x:.3f} {c.y:.3f} {c.z:.3f} size {s.x:.3f} {s.y:.3f} {s.z:.3f}', flush=True)

sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.color_type = 'OBJECT'; sc.display.shading.light = 'STUDIO'
sc.render.resolution_x = sc.render.resolution_y = 420
allv = [p[2].matrix_world @ Vector(c) for p in parts for c in p[2].bound_box]
mn = Vector([min(v[i] for v in allv) for i in range(3)]); mx = Vector([max(v[i] for v in allv) for i in range(3)])
ctr = (mn + mx) / 2; size = max(mx - mn)
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
cam.location = ctr + Vector((size * 1.3, -size * 1.0, size * 0.9)); cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
tmp = tempfile.mkdtemp(); shots = []
FONT = os.environ.get('SHEET_FONT', '/System/Library/Fonts/Supplemental/Arial.ttf')
for faces, n, o, c, s in parts[:12]:
    for _, _, x, _, _ in parts: x.color = (0.62, 0.62, 0.62, 1)
    o.color = (0.92, 0.15, 0.12, 1)
    f = os.path.join(tmp, f'p{n}.png'); sc.render.filepath = f; bpy.ops.render.render(write_still=True)
    lab = f + '.l.png'
    subprocess.run(['magick', f, '-gravity', 'north', '-background', '#22252b', '-fill', 'white', '-font', FONT, '-pointsize', '22',
                    '-splice', '0x30', '-annotate', '+0+4', f'part {n}  ({faces:,} faces)', lab], check=True)
    shots.append(lab)
subprocess.run(['magick', 'montage', '-font', FONT, *shots, '-tile', '4x', '-geometry', '+4+4', '-background', '#22252b', out], check=True)
print('PARTS sheet', out, flush=True)
