# Blender (headless): the Drop Pad crate's parachute, authored geometry (no Tripo). One mesh, one small texture, exported as a glb that
# glb_add_part.py merges into the crate's built glbs as the part CHUTE (partsWhen: shown while `parachuting`).
#   blender -b --factory-startup -P bl_chute.py -- <out.glb> [crate_w=4.8] [crate_h=3.92]
# Coordinates are the crate's own (Blender Z up, origin at the middle of the crate's base); the glTF export turns them to Y up like the crate.
# A slightly flattened inflated canopy of GORES gores in alternating desaturated orange and off-white panels, a vent hole at the top, and
# RISERS cords down to the crate's top corners. Canopy about 2.7x the crate's width, apex about 2 crate heights above the crate top.
import bpy, bmesh, sys, math, os
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]; CW = float(argv[1]) if len(argv) > 1 else 4.8; CH = float(argv[2]) if len(argv) > 2 else 3.92
GORES, RINGS, RISERS = 16, 9, 8
R = CW * 2.7 / 2                  # canopy radius at the rim
RISE = CH * 2.0                   # apex above the crate top
FLAT = 0.62                       # the dome's height against a hemisphere's (flattened)
RIM_Z = CH + RISE - R * FLAT      # the rim's height: the dome sits on it
VENT = 0.09 * R                   # vent hole radius
CORD = 0.07                       # riser radius

bpy.ops.wm.read_factory_settings(use_empty=True)

# palette atlas 4x1 swatches: orange, off-white, cord grey, vent trim
PAL = [(0.62, 0.30, 0.10), (0.78, 0.74, 0.64), (0.13, 0.13, 0.14), (0.40, 0.20, 0.08)]
img = bpy.data.images.new('drop-pad-chute', 64, 16, alpha=False)
px = []
for y in range(16):
    for x in range(64):
        c = PAL[x // 16]; px += [c[0], c[1], c[2], 1.0]
img.pixels = px; img.pack(); img.file_format = 'PNG'
def uv_of(i): return ((i * 16 + 8) / 64, 0.5)

bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UV')
def ring_pt(ring, g):
    """Point on the canopy: ring 0 is the rim, RINGS the vent edge; g in gore-segment units (gores bulge outward between seams)."""
    t = ring / RINGS
    ang = g / GORES * 2 * math.pi
    # elevation from the rim (0) to the top: ellipsoid, cut at the vent
    el = t * (math.pi / 2 - math.asin(min(0.99, VENT / R)))
    frac = g - math.floor(g)
    bulge = 1 + 0.05 * math.sin(math.pi * frac) * math.cos(el)    # each gore is a little pillow between its seams
    rad = R * math.cos(el) * bulge
    z = RIM_Z + R * FLAT * math.sin(el) * (1.0 + 0.04 * math.sin(math.pi * frac))
    return Vector((rad * math.cos(ang), rad * math.sin(ang), z))

SUB = 2   # points per gore along the rim
grid = [[bm.verts.new(ring_pt(r, s / SUB)) for s in range(GORES * SUB)] for r in range(RINGS + 1)]
for r in range(RINGS):
    for s in range(GORES * SUB):
        s2 = (s + 1) % (GORES * SUB)
        f = bm.faces.new((grid[r][s], grid[r][s2], grid[r + 1][s2], grid[r + 1][s]))
        gore = s // SUB
        for l in f.loops: l[uvl].uv = uv_of(0 if gore % 2 == 0 else 1)
# a thin trim band round the vent: the top ring row in the dark orange
for s in range(GORES * SUB):
    for l in [f for f in grid[RINGS][s].link_faces if f in grid[RINGS][(s + 1) % (GORES * SUB)].link_faces][0].loops: l[uvl].uv = uv_of(3)

def tube(a, b, radius, sides=4):
    d = (b - a).normalized(); up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
    u = d.cross(up).normalized(); v = d.cross(u).normalized()
    ring = lambda p: [bm.verts.new(p + (u * math.cos(2 * math.pi * k / sides) + v * math.sin(2 * math.pi * k / sides)) * radius) for k in range(sides)]
    ra, rb = ring(a), ring(b)
    for k in range(sides):
        f = bm.faces.new((ra[k], ra[(k + 1) % sides], rb[(k + 1) % sides], rb[k]))
        for l in f.loops: l[uvl].uv = uv_of(2)

# risers: from RISERS evenly spaced seams on the rim to the crate's top corners (two cords to each corner)
tx = CW / 2 - 0.35
corners = [Vector((sx * tx, sy * tx, CH)) for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
for k in range(RISERS):
    ang = (k + 0.5) / RISERS * 2 * math.pi
    top = Vector((R * math.cos(ang), R * math.sin(ang), RIM_Z))
    low = min(corners, key=lambda c: (c - top).length)
    tube(low, top, CORD)

bm.normal_update()
me = bpy.data.meshes.new('CHUTE'); bm.to_mesh(me); bm.free()
for p in me.polygons: p.use_smooth = True   # the dome reads round, not faceted
ob = bpy.data.objects.new('CHUTE', me); bpy.context.scene.collection.objects.link(ob)
mat = bpy.data.materials.new('drop-pad-chute'); mat.use_nodes = True; mat.use_backface_culling = False
bs = mat.node_tree.nodes['Principled BSDF']; tx_ = mat.node_tree.nodes.new('ShaderNodeTexImage'); tx_.image = img; tx_.interpolation = 'Closest'
mat.node_tree.links.new(tx_.outputs['Color'], bs.inputs['Base Color']); bs.inputs['Roughness'].default_value = 0.85
me.materials.append(mat)
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
tris = sum(len(p.vertices) - 2 for p in me.polygons)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_image_format='AUTO')
print('CHUTE', OUT, 'tris', tris, 'radius', R, 'apex', RIM_Z + R * FLAT, flush=True)
