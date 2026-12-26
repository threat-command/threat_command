# Blender (headless): Nomad's rickety rocket pack (docs/plans/2050-originality.md §15, solar.io 2026-10-26: "a rickety rocket pack (visible on the
# model)"), authored geometry (no Tripo), fitted to the back of a built rigged soldier. One mesh, one material with baked 1024 maps, and an
# empty per nozzle; glb_add_part.py --bone merges it into the soldier's built glbs, skinned wholly to the spine bone, so it follows every clip.
#   blender -b --factory-startup -P bl_jetpack.py -- <unit.glb> <out dir> <variant> [key=nomad]
# variant: twin    two mismatched gas bottles on an angle-iron frame, a bell nozzle under one and a taped pipe under the other
#          booster one salvaged rocket booster slung at a tilt, sawn-off fins, a jerrycan of fuel strapped beside it
#          drum    a cut-down oil drum with three small nozzles, stub wings cut from sheet metal, a stovepipe stack over the shoulder
# Reads the unit's rest pose (the built LOD1 is enough): the back of the body by ray casts, the shoulders and the spine from the rig. The unit's
# frame is bl_unit.py's frame F (+X forward, +Y left, +Z up, model units: Nomad stands 3.3), which a glTF import gives back in Blender's world.
# Writes <out dir>/<key>-pack.glb (node PACK and empties NOZZLE01.., +X along the exhaust) and <out dir>/textures/<key>_pack_team.png (the
# team-paint mask its material names, docs/formats/unit-asset-contract.md "Team colour"); prints "PACK <variant> tris <n> nozzles <n>".
# Every orange (#ff8a1f family) strap and band is team paint; everything else keeps its colours.
import bpy, bmesh, sys, math, os, random, struct, zlib
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
UNIT, OUT, VARIANT = argv[0], argv[1], argv[2]
KEY = argv[3] if len(argv) > 3 else 'nomad'
TEX = int(os.environ.get('PACK_TEX', '1024'))
os.makedirs(os.path.join(OUT, 'textures'), exist_ok=True)
rng = random.Random(f'{KEY}-{VARIANT}')

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=UNIT)
arm = next(o for o in sc.objects if o.type == 'ARMATURE')
arm.data.pose_position = 'REST'; bpy.context.view_layer.update()
body = [o for o in sc.objects if o.type == 'MESH' and not o.name.startswith('Icosphere')]


def bone_head(name): return arm.matrix_world @ arm.data.bones[name].head_local


# ── 1. Measure the back ────────────────────────────────────────────────────────────────────────────────────────────
dg = bpy.context.evaluated_depsgraph_get()
verts, faces = [], []
for o in body:
    eo = o.evaluated_get(dg); me = eo.to_mesh(); base = len(verts)
    verts += [eo.matrix_world @ v.co for v in me.vertices]; faces += [[base + i for i in p.vertices] for p in me.polygons]
    eo.to_mesh_clear()
bvh = BVHTree.FromPolygons(verts, faces)
H = max(v.z for v in verts)                      # standing height (Nomad 3.3)
U = H / 3.3                                      # everything below is drawn for a 3.3 soldier and scaled by U
SP = bone_head('Spine02'); SH = (bone_head('L_Clavicle').z + bone_head('R_Clavicle').z) / 2
CY = SP.y
back = []
for z in np.linspace(SP.z - 0.55 * U, SH + 0.05 * U, 9):
    for y in np.linspace(-0.3 * U, 0.3 * U, 7):
        hit = bvh.ray_cast(Vector((-4 * U, CY + y, z)), Vector((1, 0, 0)))
        if hit[0] is not None and hit[0].x < SP.x: back.append(hit[0].x)
X0 = min(back) - 0.01 * U                         # the pack's front face: behind the furthest-back point of the cloak there
print('PACK fit: height', round(H, 3), 'spine02', tuple(round(v, 3) for v in SP), 'shoulders', round(SH, 3), 'back x', round(X0, 3), flush=True)

# ── 2. Geometry ────────────────────────────────────────────────────────────────────────────────────────────────────
# Material classes: name -> (base sRGB hex, rust sRGB hex, rust amount, roughness, metallic, team paint)
CLASSES = {
    'red':    ('#6f3527', '#55361f', 0.62, 0.62, 0.15, 0),   # faded red bottle paint
    'olive':  ('#57583f', '#55361f', 0.58, 0.66, 0.15, 0),   # army olive
    'drum':   ('#7a6440', '#55361f', 0.66, 0.66, 0.15, 0),   # a faded ochre fuel drum
    'frame':  ('#4f3d2e', '#5f3a22', 0.75, 0.80, 0.40, 0),   # rusty angle iron
    'nozzle': ('#35312d', '#4a3426', 0.35, 0.50, 0.75, 0),   # scorched steel
    'copper': ('#9a6342', '#4e5a48', 0.35, 0.42, 0.85, 0),   # copper line, verdigris for rust
    'team':   ('#e8812a', '#8a5a30', 0.20, 0.78, 0.00, 1),   # orange straps and bands: the house colour
    'tape':   ('#7a776e', '#5d584e', 0.30, 0.90, 0.00, 0),   # grey duct tape
    'cloth':  ('#9c8a66', '#6e5f45', 0.40, 0.95, 0.00, 0),   # sand rag, the cloak's cloth
    'sheet':  ('#a59c88', '#61432b', 0.50, 0.60, 0.45, 0),   # sheet metal cut from a sign
    'rubber': ('#262422', '#3a3631', 0.30, 0.85, 0.00, 0),   # hose
}
CLS = {k: i for i, k in enumerate(CLASSES)}
bm = bmesh.new()
UVL = bm.loops.layers.uv.new('UV')
CHART = bm.faces.layers.int.new('chart')   # 0: the face is its own chart (planar); a lathe or a pipe is one unrolled chart
NEXT_CHART = [1]


def new_chart(): NEXT_CHART[0] += 1; return NEXT_CHART[0] - 1


def tag(fs, cls):
    for f in fs: f.material_index = CLS[cls]
    return fs


def frame_for(axis):
    """Two unit vectors square to `axis`."""
    a = axis.normalized(); t = Vector((0, 0, 1)) if abs(a.z) < 0.9 else Vector((1, 0, 0))
    u = a.cross(t).normalized(); return u, a.cross(u).normalized()


def lathe(prof, M, cls, segs=16, closed=False, cap0=False, cap1=False, phase=0.0):
    """A solid of revolution: prof is [(radius, height)] along local +Z, placed by matrix M. closed joins the last ring to the first (a shell)."""
    ang = [phase + 2 * math.pi * k / segs for k in range(segs)]
    rings = [[bm.verts.new(M @ Vector((r * math.cos(a), r * math.sin(a), h))) for a in ang] for r, h in prof]
    fs = []
    pairs = list(zip(range(len(rings) - 1), range(1, len(rings)))) + ([(len(rings) - 1, 0)] if closed else [])
    sv = [0.0]   # unrolled: v runs along the profile, u round each ring at that ring's own circumference
    for i, j in pairs: sv.append(sv[-1] + math.hypot(prof[j][0] - prof[i][0], prof[j][1] - prof[i][1]))
    cid = new_chart(); uu = lambda k, i: (k / segs - 0.5) * 2 * math.pi * prof[i][0]
    for n, (i, j) in enumerate(pairs):
        for k in range(segs):
            k2 = (k + 1) % segs
            f = bm.faces.new((rings[i][k], rings[i][k2], rings[j][k2], rings[j][k])); f[CHART] = cid; fs.append(f)
            for l, uv in zip(f.loops, ((uu(k, i), sv[n]), (uu(k + 1, i), sv[n]), (uu(k + 1, j), sv[n + 1]), (uu(k, j), sv[n + 1]))): l[UVL].uv = uv
    if cap0: fs.append(bm.faces.new(list(reversed(rings[0]))))
    if cap1: fs.append(bm.faces.new(rings[-1]))
    return tag(fs, cls)


def place(at, axis=Vector((0, 0, 1)), roll=0.0):
    """A matrix putting local +Z along `axis` at point `at`."""
    z = axis.normalized(); x, y = frame_for(z)
    R = Matrix((x, y, z)).transposed().to_4x4() @ Matrix.Rotation(roll, 4, 'Z')
    return Matrix.Translation(at) @ R


def box(at, size, cls, rot=Matrix.Identity(3)):
    M = Matrix.Translation(at) @ rot.to_4x4() @ Matrix.Diagonal((*size, 1))
    r = bmesh.ops.create_cube(bm, size=1.0, matrix=M)
    return tag(list({f for v in r['verts'] for f in v.link_faces}), cls)


def tube(points, radius, cls, segs=6):
    """A pipe along a polyline."""
    rings = []
    for i, p in enumerate(points):
        d = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
        u, v = frame_for(d)
        rings.append([bm.verts.new(p + (u * math.cos(2 * math.pi * k / segs) + v * math.sin(2 * math.pi * k / segs)) * radius) for k in range(segs)])
    fs = []; cid = new_chart(); c = 2 * math.pi * radius / segs; v0 = 0.0
    for n, (a, b_) in enumerate(zip(rings, rings[1:])):
        v1 = v0 + (points[n + 1] - points[n]).length
        for k in range(segs):
            f = bm.faces.new((a[k], a[(k + 1) % segs], b_[(k + 1) % segs], b_[k])); f[CHART] = cid; fs.append(f)
            for l, uv in zip(f.loops, ((k * c, v0), ((k + 1) * c, v0), ((k + 1) * c, v1), (k * c, v1))): l[UVL].uv = uv
        v0 = v1
    fs.append(bm.faces.new(list(reversed(rings[0])))); fs.append(bm.faces.new(rings[-1]))
    return tag(fs, cls)


def arc(a, b_, lift, n=8):
    """Points from a to b sagging (lift < 0) or bulging back (lift > 0, towards -X) in the middle."""
    return [a.lerp(b_, t) + Vector((-lift * math.sin(math.pi * t), 0, 0)) for t in (i / n for i in range(n + 1))]


def band(M, r, h0, h1, cls, segs=16, t=0.012):
    """A strap or ring round a cylinder of radius r (local Z), proud by t."""
    return lathe([(r - 0.002, h0), (r + t, h0), (r + t, h1), (r - 0.002, h1)], M, cls, segs, closed=True)


def bell(M, r_throat, r_exit, length, cls='nozzle', segs=16, wall=0.012):
    """A rocket bell opening down local -Z from its throat at the origin, hollow, with a lip."""
    prof = [(r_throat * 0.98, 0.0)]
    for i in range(1, 6):
        t = i / 5; prof.append((r_throat + (r_exit - r_throat) * t ** 1.6, -length * t))
    prof += [(r_exit - wall, -length), (r_throat - wall, -0.02 * U)]
    return lathe(prof, M, cls, segs, closed=True)


def cloth_strip(top, length, width, cls='cloth', twist=0.0):
    """A rag tied on and hanging down: a thin twisted ribbon."""
    n = 5; vs = []
    for i in range(n + 1):
        t = i / n; a = twist * t
        c = top + Vector((-0.02 * U * math.sin(3 * t), 0.015 * U * math.sin(5 * t), -length * t))
        s = Vector((0, math.cos(a), math.sin(a) * 0.3)) * (width * (1 - 0.35 * t) / 2)
        vs.append((bm.verts.new(c - s), bm.verts.new(c + s), bm.verts.new(c - s + Vector((-0.008 * U, 0, 0))), bm.verts.new(c + s + Vector((-0.008 * U, 0, 0)))))
    fs = []
    for (a0, a1, a2, a3), (b0, b1, b2, b3) in zip(vs, vs[1:]):
        fs += [bm.faces.new((a0, a1, b1, b0)), bm.faces.new((a3, a2, b2, b3)), bm.faces.new((a1, a3, b3, b1)), bm.faces.new((a2, a0, b0, b2))]
    return tag(fs, cls)


def jitter(deg): return math.radians(rng.uniform(-deg, deg))


def pivot(at, zmid, R):
    """A matrix for parts whose lathe heights are model heights: R turns them about their own middle (at.x, at.y, zmid), not the ground."""
    return Matrix.Translation(at + Vector((0, 0, zmid))) @ R @ Matrix.Translation((0, 0, -zmid))


NOZZLES = []   # (exit point, exhaust direction)
Z, X, Y = Vector((0, 0, 1)), Vector((1, 0, 0)), Vector((0, 1, 0))


def nozzle_at(p, d=Vector((0, 0, -1))): NOZZLES.append((p.copy(), d.normalized()))


def frame_rails(z0, z1, half_w, xs, bars):
    """Two upright angle-iron rails and cross bars, slightly out of true, against the back."""
    for s in (1, -1):
        box(Vector((xs, CY + s * half_w, (z0 + z1) / 2)), (0.045 * U, 0.045 * U, z1 - z0), 'frame', Matrix.Rotation(jitter(2.5), 3, 'X'))
    for z in bars:
        box(Vector((xs - 0.01 * U, CY, z)), (0.035 * U, 2 * half_w + 0.08 * U, 0.04 * U), 'frame', Matrix.Rotation(jitter(3), 3, 'X'))


if VARIANT == 'twin':
    xs = X0 - 0.03 * U
    frame_rails(SP.z - 0.5 * U, SH + 0.3 * U, 0.16 * U, xs, [SP.z - 0.42 * U, SP.z, SH + 0.2 * U])
    # left (+Y): a tall faded-red bottle (an old oxygen or extinguisher bottle), valve and handwheel on top, a proper bell under it
    rl = 0.17 * U; cl = Vector((xs - 0.03 * U - rl, CY + 0.25 * U, 0))
    zb, zt = SP.z - 0.42 * U, SH + 0.45 * U
    Ml = pivot(cl, (zb + zt) / 2, Matrix.Rotation(math.radians(-4), 4, 'X') @ Matrix.Rotation(jitter(3), 4, 'Y'))   # top leaning out a little
    prof = [(0.0, zb - 0.05 * U), (rl * 0.7, zb - 0.04 * U), (rl, zb)] + [(rl, zt)] + [(rl * math.cos(a), zt + rl * 0.85 * math.sin(a)) for a in (0.5, 0.9, 1.25)] + [(0.04 * U, zt + rl * 0.95), (0.0, zt + rl * 0.95)]
    lathe(prof, Ml, 'red', 18)
    lathe([(0.035 * U, zt + rl * 0.9), (0.035 * U, zt + rl + 0.07 * U), (0.0, zt + rl + 0.07 * U)], Ml, 'copper', 8)             # valve
    lathe([(0.055 * U, zt + rl + 0.075 * U), (0.075 * U, zt + rl + 0.075 * U), (0.075 * U, zt + rl + 0.095 * U), (0.055 * U, zt + rl + 0.095 * U)], Ml, 'red', 12, closed=True)   # handwheel
    for h in (SP.z - 0.25 * U, SH):
        band(Ml, rl, h, h + 0.07 * U, 'team', 18)
    band(Ml, rl, SP.z + 0.05 * U, SP.z + 0.12 * U, 'tape', 18, 0.006 * U)
    lathe([(0.05 * U, zb - 0.04 * U), (0.05 * U, zb - 0.1 * U)], Ml, 'nozzle', 12)
    bell(Ml @ Matrix.Translation((0, 0, zb - 0.1 * U)), 0.05 * U, 0.115 * U, 0.24 * U)
    nozzle_at(Ml @ Vector((0, 0, zb - 0.34 * U)), (Ml.to_3x3() @ Vector((0, 0, -1))))
    # right (-Y): a squat olive gas bottle with a guard collar, a cut-down pipe for a nozzle with a tape wrap and a dented flare
    rr = 0.19 * U; cr = Vector((xs - 0.035 * U - rr, CY - 0.27 * U, 0))
    zb2, zt2 = SP.z - 0.33 * U, SH + 0.22 * U
    Mr = pivot(cr, (zb2 + zt2) / 2, Matrix.Rotation(math.radians(6), 4, 'X') @ Matrix.Rotation(jitter(4), 4, 'Y'))
    prof = [(0.0, zb2 - 0.03 * U), (rr * 0.85, zb2 - 0.03 * U), (rr * 0.9, zb2 + 0.02 * U), (rr, zb2 + 0.06 * U), (rr, zt2), (rr * 0.8, zt2 + 0.09 * U), (0.05 * U, zt2 + 0.13 * U), (0.0, zt2 + 0.13 * U)]
    lathe(prof, Mr, 'olive', 18)
    lathe([(0.08 * U, zt2 + 0.08 * U), (0.095 * U, zt2 + 0.08 * U), (0.095 * U, zt2 + 0.2 * U), (0.08 * U, zt2 + 0.2 * U)], Mr, 'olive', 14, closed=True)   # guard collar
    lathe([(0.03 * U, zt2 + 0.12 * U), (0.03 * U, zt2 + 0.19 * U), (0.0, zt2 + 0.19 * U)], Mr, 'copper', 8)
    band(Mr, rr, zb2 + 0.18 * U, zb2 + 0.26 * U, 'team', 18)
    lathe([(0.055 * U, zb2 - 0.02 * U), (0.055 * U, zb2 - 0.27 * U), (0.07 * U, zb2 - 0.31 * U), (0.085 * U, zb2 - 0.36 * U), (0.07 * U, zb2 - 0.36 * U), (0.045 * U, zb2 - 0.3 * U)], Mr, 'nozzle', 12, closed=True)
    band(Mr, 0.055 * U, zb2 - 0.17 * U, zb2 - 0.11 * U, 'tape', 12, 0.008 * U)
    nozzle_at(Mr @ Vector((0, 0, zb2 - 0.36 * U)), (Mr.to_3x3() @ Vector((0, 0, -1))))
    # copper lines from both valves into a regulator box between the bottle tops, and a pressure gauge on it
    reg = Vector((xs - 0.12 * U, CY, SH + 0.1 * U))
    box(reg, (0.1 * U, 0.12 * U, 0.1 * U), 'frame', Matrix.Rotation(jitter(6), 3, 'Z'))
    lathe([(0.04 * U, 0.0), (0.04 * U, 0.025 * U), (0.0, 0.025 * U)], place(reg + Vector((-0.05 * U, 0, 0.02 * U)), -X), 'copper', 10)
    tube(arc(Ml @ Vector((0, 0, zt + rl + 0.05 * U)), reg + Vector((0, 0.04 * U, 0.03 * U)), 0.06 * U), 0.014 * U, 'copper')
    tube(arc(Mr @ Vector((0, 0, zt2 + 0.17 * U)), reg + Vector((0, -0.04 * U, 0.03 * U)), 0.05 * U), 0.014 * U, 'copper')
    tube(arc(reg + Vector((0, 0, -0.05 * U)), Vector((xs - 0.05 * U, CY + 0.02 * U, SP.z - 0.42 * U)), 0.05 * U), 0.012 * U, 'rubber')
    cloth_strip(Vector((xs - 0.03 * U, CY + 0.13 * U, SP.z - 0.4 * U)), 0.42 * U, 0.07 * U, twist=0.8)
    cloth_strip(Vector((xs - 0.03 * U, CY - 0.13 * U, SH + 0.1 * U)), 0.3 * U, 0.06 * U, twist=-0.6)

elif VARIANT == 'booster':
    xs = X0 - 0.025 * U
    # a dented backplate and an X brace
    box(Vector((xs, CY, SP.z - 0.05 * U)), (0.025 * U, 0.36 * U, 0.78 * U), 'sheet', Matrix.Rotation(jitter(2), 3, 'X'))
    for s in (1, -1):
        box(Vector((xs - 0.025 * U, CY, SP.z - 0.05 * U)), (0.03 * U, 0.04 * U, 0.86 * U), 'frame', Matrix.Rotation(s * math.radians(24), 3, 'X'))
    # the booster: one salvaged motor, top tipped over the left shoulder
    rb = 0.2 * U; L = 1.45 * U; tilt = math.radians(13)
    base = Vector((xs - 0.05 * U - rb, CY - 0.05 * U, SP.z - 0.55 * U))
    Mb = Matrix.Translation(base) @ Matrix.Rotation(-tilt, 4, 'X') @ Matrix.Rotation(jitter(2), 4, 'Y')
    prof = [(0.09 * U, 0.0), (0.12 * U, 0.04 * U), (rb, 0.09 * U), (rb, 0.78 * L)] + [(rb * (1 - 0.6 * t ** 1.4), 0.78 * L + 0.2 * L * t) for t in (0.3, 0.6, 1.0)] + [(0.0, 0.99 * L)]
    lathe(prof, Mb, 'olive', 20)
    band(Mb, rb, 0.52 * L, 0.56 * L, 'frame', 20, 0.015 * U)
    band(Mb, rb, 0.1 * L, 0.15 * L, 'tape', 20, 0.006 * U)
    lathe([(0.03 * U, 0.99 * L), (0.03 * U, 1.04 * L), (0.0, 1.04 * L)], Mb, 'nozzle', 8)   # the old fuze stub, a bolt now
    bell(Mb, 0.09 * U, 0.165 * U, 0.3 * U)
    nozzle_at(Mb @ Vector((0, 0, -0.3 * U)), Mb.to_3x3() @ Vector((0, 0, -1)))
    for k, a in enumerate((math.radians(100), math.radians(210), math.radians(330))):   # sawn-off fin stubs, one shorter
        d = Vector((math.cos(a), math.sin(a), 0)); fl = (0.12 if k != 1 else 0.07) * U
        box(Mb @ ((rb + fl / 2) * d + Vector((0, 0, 0.17 * L))), (fl, 0.014 * U, 0.22 * U), 'olive',
            Mb.to_3x3() @ Matrix.Rotation(a, 3, 'Z'))
    for h in (0.27 * L, 0.7 * L):   # two team-orange straps hold it to the plate
        band(Mb, rb, h, h + 0.06 * U, 'team', 20, 0.01 * U)
    # a jerrycan of fuel on the right, a hose into the motor
    can = Vector((xs - 0.17 * U, CY - 0.33 * U, SP.z - 0.12 * U))
    Rc = Matrix.Rotation(math.radians(-8), 3, 'X') @ Matrix.Rotation(jitter(4), 3, 'Y')
    box(can, (0.28 * U, 0.11 * U, 0.38 * U), 'red', Rc)
    box(can + Rc @ Vector((0, 0, 0.0)), (0.29 * U, 0.115 * U, 0.03 * U), 'red', Rc)   # the rim seam
    for dx in (-0.08, 0.0, 0.08):
        box(can + Rc @ Vector((dx * U, 0, 0.21 * U)), (0.03 * U, 0.03 * U, 0.05 * U), 'red', Rc)
    box(can + Rc @ Vector((0, 0, 0.245 * U)), (0.2 * U, 0.03 * U, 0.025 * U), 'red', Rc)
    spout = can + Rc @ Vector((-0.11 * U, 0, 0.2 * U))
    lathe([(0.025 * U, 0.0), (0.025 * U, 0.05 * U), (0.0, 0.05 * U)], place(spout, Z), 'nozzle', 8)
    tube(arc(spout + Vector((0, 0, 0.05 * U)), Mb @ Vector((-0.6 * rb, -0.75 * rb, 0.45 * L)), 0.08 * U), 0.016 * U, 'rubber')
    cloth_strip(Vector((xs - 0.03 * U, CY + 0.17 * U, SP.z + 0.3 * U)), 0.45 * U, 0.08 * U, twist=0.7)

elif VARIANT == 'drum':
    xs = X0 - 0.02 * U
    frame_rails(SP.z - 0.42 * U, SH + 0.1 * U, 0.12 * U, xs, [SP.z - 0.35 * U, SH])
    rd = 0.25 * U; cd = Vector((xs - 0.04 * U - rd, CY, 0))
    z0, z1 = SP.z - 0.38 * U, SH + 0.08 * U
    Md = pivot(cd, (z0 + z1) / 2, Matrix.Rotation(jitter(3), 4, 'X') @ Matrix.Rotation(jitter(3), 4, 'Y'))
    lathe([(0.0, z0), (rd * 0.96, z0), (rd, z0 + 0.02 * U), (rd, z1 - 0.02 * U), (rd * 0.96, z1), (0.0, z1)], Md, 'drum', 20)
    for h in ((z0 + z1) / 2 - 0.12 * U, (z0 + z1) / 2 + 0.12 * U):   # rolling hoops
        band(Md, rd, h, h + 0.025 * U, 'drum', 20, 0.015 * U)
    band(Md, rd, z1 - 0.15 * U, z1 - 0.08 * U, 'team', 20)
    lathe([(0.04 * U, z1), (0.04 * U, z1 + 0.03 * U), (0.0, z1 + 0.03 * U)], Md @ Matrix.Translation((0.08 * U, 0.09 * U, 0)), 'nozzle', 8)   # bung
    for k, (dx, dy) in enumerate(((0.07, 0.1), (0.07, -0.1), (-0.09, 0.0))):   # three small bells under the drum
        M = Md @ Matrix.Translation((dx * U, dy * U, z0)) @ Matrix.Rotation(math.radians(8) * (1 if dx < 0 else -0.3), 4, 'Y')
        lathe([(0.035 * U, 0.0), (0.035 * U, -0.05 * U)], M, 'nozzle', 10)
        bell(M @ Matrix.Translation((0, 0, -0.05 * U)), 0.035 * U, 0.075 * U, 0.17 * U, segs=12, wall=0.008 * U)
        nozzle_at(M @ Vector((0, 0, -0.22 * U)), M.to_3x3() @ Vector((0, 0, -1)))
    # stub wings cut from sheet metal, swept back, a little dihedral, one with a team-orange tip stripe; bolted through two straps
    zw = SH - 0.12 * U
    for s in (1, -1):
        root_f, root_b = Vector((xs - 0.12 * U, CY + s * rd * 0.8, zw)), Vector((xs - 0.44 * U, CY + s * rd * 0.8, zw))
        span = 0.58 * U; sweep = 0.2 * U; dih = math.radians(9 + rng.uniform(-3, 3))
        tip_f = root_f + Vector((-sweep, s * span * math.cos(dih), span * math.sin(dih)))
        tip_b = tip_f + Vector((-0.17 * U, 0, 0))
        th = Vector((0, 0, 0.008 * U))
        def quad(a, b_, c, d, cls):
            vs = [bm.verts.new(p + th) for p in (a, b_, c, d)] + [bm.verts.new(p - th) for p in (a, b_, c, d)]
            fs = [bm.faces.new((vs[0], vs[1], vs[2], vs[3])), bm.faces.new((vs[7], vs[6], vs[5], vs[4]))]
            for i in range(4): fs.append(bm.faces.new((vs[i], vs[4 + i], vs[4 + (i + 1) % 4], vs[(i + 1) % 4])))
            return tag(fs, cls)
        t = 0.78
        mid_f, mid_b = root_f.lerp(tip_f, t), root_b.lerp(tip_b, t)
        quad(root_f, mid_f, mid_b, root_b, 'sheet')
        quad(mid_f, tip_f, tip_b, mid_b, 'team' if s > 0 else 'sheet')
        box(root_f.lerp(root_b, 0.5) + Vector((0, -s * 0.02 * U, 0)), (0.36 * U, 0.05 * U, 0.05 * U), 'frame')   # the root bracket
    # a stovepipe stack up the right, above the shoulder, with a crooked cap
    st0 = Md @ Vector((-0.05 * U, -0.13 * U, z1)); st1 = st0 + Vector((-0.03 * U, -0.02 * U, 0.55 * U))
    tube([st0, st0.lerp(st1, 0.5) + Vector((0.01 * U, 0, 0)), st1], 0.035 * U, 'nozzle', 10)
    box(st1 + Vector((0, 0, 0.05 * U)), (0.11 * U, 0.11 * U, 0.015 * U), 'sheet', Matrix.Rotation(math.radians(14), 3, 'Y'))
    for dz in (0.015, 0.035):
        box(st1 + Vector((0.035 * U, 0, dz * U)), (0.008 * U, 0.008 * U, 0.03 * U), 'frame')
    band(place(st0, Z), 0.035 * U, 0.2 * U, 0.26 * U, 'tape', 10, 0.008 * U)
    cloth_strip(Vector((xs - 0.03 * U, CY - 0.12 * U, SP.z - 0.36 * U)), 0.4 * U, 0.07 * U, twist=-0.8)
    cloth_strip(Vector((xs - 0.03 * U, CY + 0.12 * U, SH)), 0.34 * U, 0.06 * U, twist=0.6)
else:
    raise SystemExit(f'unknown variant {VARIANT}')

bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5 * U)   # a lathe's r=0 ring is one point, not segs of them
bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6 * U)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


def pack_uvs(margin):
    """Every chart (an unrolled lathe or pipe, else one face projected on its own plane) as a rectangle, shelf-packed into the unit square
    at the largest common scale that fits: one texel density for the whole pack."""
    bm.normal_update(); charts = {}
    for f in bm.faces:
        if f[CHART] == 0:
            t1, t2 = frame_for(f.normal)
            for l in f.loops: l[UVL].uv = (l.vert.co.dot(t1), l.vert.co.dot(t2))
            charts[-1 - f.index] = [f]
        else: charts.setdefault(f[CHART], []).append(f)
    rects = []
    for fs in charts.values():
        us = [l[UVL].uv.x for f in fs for l in f.loops]; vs = [l[UVL].uv.y for f in fs for l in f.loops]
        rects.append((max(vs) - min(vs), max(us) - min(us), min(us), min(vs), fs))
    rects.sort(key=lambda r: -r[0])

    def layout(s):
        x = y = shelf = 0.0; out = []
        for h, w, u0, v0, fs in rects:
            if x + w * s + margin > 1: y += shelf; x = 0.0; shelf = 0.0
            out.append((x + margin / 2, y + margin / 2, u0, v0, fs)); x += w * s + margin; shelf = max(shelf, h * s + margin)
        return out if y + shelf <= 1 else None
    lo, hi = 0.0, 10.0
    for _ in range(40):
        mid = (lo + hi) / 2
        if layout(mid): lo = mid
        else: hi = mid
    for x, y, u0, v0, fs in layout(lo):
        for f in fs:
            for l in f.loops: l[UVL].uv = (x + (l[UVL].uv.x - u0) * lo, y + (l[UVL].uv.y - v0) * lo)
    return lo


bm.faces.index_update()
UV_SCALE = pack_uvs(12.0 / TEX)
me = bpy.data.meshes.new('PACK'); bm.to_mesh(me); bm.free()
pack = bpy.data.objects.new('PACK', me); sc.collection.objects.link(pack)

# ── 3. Materials (procedural, for the bake) and the bake ───────────────────────────────────────────────────────────
def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


ZLOW = min(v.co.z for v in me.vertices)
imgs = {k: bpy.data.images.new(f'{KEY}_pack_{k}', TEX, TEX, alpha=False, float_buffer=True) for k in ('col', 'rough', 'metal', 'team', 'ao')}
for k in ('rough', 'metal', 'team', 'ao'): imgs[k].colorspace_settings.name = 'Non-Color'
OUTS = {}
for name, (base, rust, amount, rough, metal, team) in CLASSES.items():
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; Lk = nt.links.new
    for n in list(N): N.remove(n)
    out = N.new('ShaderNodeOutputMaterial'); em = N.new('ShaderNodeEmission'); Lk(em.outputs[0], out.inputs['Surface'])
    tc = N.new('ShaderNodeTexCoord')
    n1 = N.new('ShaderNodeTexNoise'); n1.inputs['Scale'].default_value = 5.0 / U; n1.inputs['Detail'].default_value = 6; n1.inputs['Roughness'].default_value = 0.62
    Lk(tc.outputs['Object'], n1.inputs['Vector'])
    ramp = N.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position = 0.5; ramp.color_ramp.elements[1].position = 0.5 + 0.18 * (1.0 - amount) + 0.04
    Lk(n1.outputs['Fac'], ramp.inputs['Fac'])
    rustf = N.new('ShaderNodeMath'); rustf.operation = 'MULTIPLY'; rustf.inputs[1].default_value = min(1.0, amount * 1.6); Lk(ramp.outputs['Color'], rustf.inputs[0])
    n2 = N.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 38.0 / U; n2.inputs['Detail'].default_value = 3
    Lk(tc.outputs['Object'], n2.inputs['Vector'])
    col = N.new('ShaderNodeMix'); col.data_type = 'RGBA'; col.inputs[6].default_value = (*srgb(base), 1); col.inputs[7].default_value = (*srgb(rust), 1)
    Lk(rustf.outputs[0], col.inputs['Factor'])
    mott = N.new('ShaderNodeMapRange'); mott.inputs['To Min'].default_value = 0.82; mott.inputs['To Max'].default_value = 1.12; Lk(n2.outputs['Fac'], mott.inputs['Value'])
    mul = N.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1.0
    Lk(col.outputs[2], mul.inputs[6]); Lk(mott.outputs[0], mul.inputs[7])
    # soot from the nozzles: darker towards the bottom of the pack
    geo = N.new('ShaderNodeNewGeometry'); sep = N.new('ShaderNodeSeparateXYZ'); Lk(geo.outputs['Position'], sep.inputs[0])
    soot = N.new('ShaderNodeMapRange'); soot.inputs['From Min'].default_value = ZLOW; soot.inputs['From Max'].default_value = ZLOW + 0.4 * U
    soot.inputs['To Min'].default_value = 0.55 if name != 'team' else 0.3; soot.inputs['To Max'].default_value = 0.0; Lk(sep.outputs['Z'], soot.inputs['Value'])
    # rust runs: streaks down from the rust patches, noise stretched along z
    mps = N.new('ShaderNodeMapping'); mps.inputs['Scale'].default_value = (14.0 / U, 14.0 / U, 1.6 / U); Lk(tc.outputs['Object'], mps.inputs['Vector'])
    n4 = N.new('ShaderNodeTexNoise'); n4.inputs['Detail'].default_value = 4; Lk(mps.outputs['Vector'], n4.inputs['Vector'])
    sr = N.new('ShaderNodeMapRange'); sr.inputs['From Min'].default_value = 0.56; sr.inputs['From Max'].default_value = 0.7; sr.inputs['To Max'].default_value = 0.7 * amount
    Lk(n4.outputs['Fac'], sr.inputs['Value'])
    stk = N.new('ShaderNodeMix'); stk.data_type = 'RGBA'; stk.inputs[7].default_value = (*srgb(rust), 1); Lk(sr.outputs[0], stk.inputs['Factor']); Lk(mul.outputs[2], stk.inputs[6])
    # desert dust settled on the upward faces, the cloak's sand
    nz = N.new('ShaderNodeSeparateXYZ'); Lk(geo.outputs['Normal'], nz.inputs[0])
    n5 = N.new('ShaderNodeTexNoise'); n5.inputs['Scale'].default_value = 11.0 / U; Lk(tc.outputs['Object'], n5.inputs['Vector'])
    up = N.new('ShaderNodeMapRange'); up.inputs['From Min'].default_value = 0.15; up.inputs['From Max'].default_value = 0.85; up.inputs['To Max'].default_value = 0.6; Lk(nz.outputs['Z'], up.inputs['Value'])
    dn = N.new('ShaderNodeMath'); dn.operation = 'MULTIPLY'; Lk(up.outputs[0], dn.inputs[0]); Lk(n5.outputs['Fac'], dn.inputs[1])
    dmin = N.new('ShaderNodeMath'); dmin.operation = 'ADD'; dmin.inputs[1].default_value = 0.12; Lk(dn.outputs[0], dmin.inputs[0])   # a thin film everywhere
    dust = N.new('ShaderNodeMix'); dust.data_type = 'RGBA'; dust.inputs[7].default_value = (*srgb('#9a8866'), 1); Lk(dmin.outputs[0], dust.inputs['Factor']); Lk(stk.outputs[2], dust.inputs[6])
    sm = N.new('ShaderNodeMix'); sm.data_type = 'RGBA'; sm.inputs[7].default_value = (0.03, 0.025, 0.02, 1); Lk(soot.outputs[0], sm.inputs['Factor']); Lk(dust.outputs[2], sm.inputs[6])
    if name == 'nozzle':   # heat bluing and bronze streaks on the bells
        n3 = N.new('ShaderNodeTexNoise'); n3.inputs['Scale'].default_value = 9.0 / U; Lk(tc.outputs['Object'], n3.inputs['Vector'])
        hr = N.new('ShaderNodeValToRGB'); hr.color_ramp.elements[0].color = (0.06, 0.05, 0.09, 1); hr.color_ramp.elements[1].color = (0.18, 0.1, 0.04, 1)
        Lk(n3.outputs['Fac'], hr.inputs['Fac'])
        hm = N.new('ShaderNodeMix'); hm.data_type = 'RGBA'; hm.inputs['Factor'].default_value = 0.45; Lk(sm.outputs[2], hm.inputs[6]); Lk(hr.outputs['Color'], hm.inputs[7])
        final_col = hm.outputs[2]
    else:
        final_col = sm.outputs[2]
    rgh = N.new('ShaderNodeMapRange'); rgh.inputs['To Min'].default_value = rough; rgh.inputs['To Max'].default_value = max(rough, 0.88); Lk(rustf.outputs[0], rgh.inputs['Value'])
    mtl = N.new('ShaderNodeMapRange'); mtl.inputs['To Min'].default_value = metal; mtl.inputs['To Max'].default_value = 0.0; Lk(rustf.outputs[0], mtl.inputs['Value'])
    tv = N.new('ShaderNodeValue'); tv.outputs[0].default_value = float(team)
    OUTS[name] = {'col': final_col, 'rough': rgh.outputs[0], 'metal': mtl.outputs[0], 'team': tv.outputs[0], 'em': em, 'nt': nt}
    img_node = N.new('ShaderNodeTexImage'); img_node.name = 'BAKE'; N.active = img_node
    me.materials.append(m)

pack.select_set(True); bpy.context.view_layer.objects.active = pack
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))

sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.render.bake.margin = 8; sc.render.bake.margin_type = 'EXTEND'
for o in sc.objects: o.select_set(o is pack)
for k in ('col', 'rough', 'metal', 'team'):
    sc.cycles.samples = 1
    for name, o in OUTS.items():
        o['nt'].links.new(o[k], o['em'].inputs['Color']); n = o['nt'].nodes['BAKE']; n.image = imgs[k]; o['nt'].nodes.active = n
    bpy.ops.object.bake(type='EMIT', use_clear=True)
sc.world = bpy.data.worlds.new('w'); sc.world.light_settings.distance = 0.25 * U
sc.cycles.samples = int(os.environ.get('AO_SAMPLES', '48'))
for name, o in OUTS.items():
    n = o['nt'].nodes['BAKE']; n.image = imgs['ao']; o['nt'].nodes.active = n
bpy.ops.object.bake(type='AO', use_clear=True)   # the body is in the scene: the pack's face against the cloak darkens

px = {k: np.empty(TEX * TEX * 4, dtype=np.float32) for k in imgs}
for k, im in imgs.items(): im.pixels.foreach_get(px[k]); px[k] = px[k].reshape(TEX, TEX, 4)
ao = px['ao'][..., 0:1]
lin = np.clip(px['col'][..., :3] * (1 - 0.75 * (1 - ao)), 0, 1)
enc = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)


def byte_image(name, rgb, colorspace):
    im = bpy.data.images.new(name, TEX, TEX, alpha=False); im.colorspace_settings.name = colorspace
    a = np.ones((TEX, TEX, 4), dtype=np.float32); a[..., :3] = rgb
    im.pixels.foreach_set(a.ravel()); im.file_format = 'PNG'; im.pack(); return im


base_img = byte_image(f'{KEY}_pack_base', enc, 'sRGB')
mr = np.zeros((TEX, TEX, 3), dtype=np.float32); mr[..., 0] = 1.0; mr[..., 1] = px['rough'][..., 0]; mr[..., 2] = px['metal'][..., 0]
mr_img = byte_image(f'{KEY}_pack_mr', mr, 'Non-Color')
team = np.clip(px['team'][..., 0], 0, 1)


def write_png_grey(path, a):
    """8-bit greyscale PNG, rows top first (Blender's buffer starts at the bottom row)."""
    a = (np.flipud(a) * 255 + 0.5).astype(np.uint8); h, w = a.shape
    raw = b''.join(b'\x00' + a[y].tobytes() for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 0, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


mask_rel = f'textures/{KEY}_pack_team.png'
write_png_grey(os.path.join(OUT, mask_rel), team)

# ── 4. The one game material, the nozzles, export ──────────────────────────────────────────────────────────────────
fm = bpy.data.materials.new(f'{KEY}_pack'); fm.use_nodes = True; fm.use_backface_culling = False
nt = fm.node_tree; bs = nt.nodes['Principled BSDF']
tb = nt.nodes.new('ShaderNodeTexImage'); tb.image = base_img; nt.links.new(tb.outputs['Color'], bs.inputs['Base Color'])
tm = nt.nodes.new('ShaderNodeTexImage'); tm.image = mr_img; sp = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(tm.outputs['Color'], sp.inputs['Color'])
nt.links.new(sp.outputs['Green'], bs.inputs['Roughness']); nt.links.new(sp.outputs['Blue'], bs.inputs['Metallic'])
fm['gen'] = {'teamColor': 'texture', 'teamMask': mask_rel}
me.materials.clear(); me.materials.append(fm)
for p in me.polygons: p.material_index = 0

for o in [o for o in sc.objects if o is not pack]: bpy.data.objects.remove(o, do_unlink=True)
NOZZLES.sort(key=lambda n: -n[0].y)   # left (+Y) first, as MUZZLE points are ordered
empties = []
for i, (p, d) in enumerate(NOZZLES):
    e = bpy.data.objects.new(f'NOZZLE{i + 1:02d}', None); sc.collection.objects.link(e)
    u, v = frame_for(d)
    e.matrix_world = Matrix.Translation(p) @ Matrix((d, u, d.cross(u))).transposed().to_4x4()   # +X along the exhaust
    e.empty_display_size = 0.05; empties.append(e)
for o in sc.objects: o.select_set(True)
glb = os.path.join(OUT, f'{KEY}-pack.glb')
bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=True, export_extras=True, export_image_format='AUTO')
tris = sum(len(p.vertices) - 2 for p in me.polygons)
print('PACK', VARIANT, 'tris', tris, 'nozzles', len(NOZZLES), 'glb', glb, 'top', round(max(v.co.z for v in me.vertices), 3),
      'bottom', round(ZLOW, 3), 'back', round(min(v.co.x for v in me.vertices), 3), flush=True)
