# Blender (headless): the Gnat's pusher propeller, authored geometry (no Tripo). The generator drew the engine drum's fan grille and left the propeller as
# two dead stubs beside the tail boom, so the real one is built here: a three-blade propeller on a chain-drive housing bolted to the drum's rear face,
# its axle raised above the drum's own so the blades clear the boom.
#   blender -b --factory-startup -P bl_pusher.py -- <out dir> <key> '<json>'
# json, in the built unit's frame (bl_unit.py's: metres, +X forward, +Y left, +Z up): {"drum": [x, y, z], "axle": [x, y, z], "radius": R, "drumRadius": r}
#   drum: the centre of the drum's rear face; axle: the middle of the propeller, behind and above it.
# Writes <key>-pusher.glb (one mesh, its origin on the axle: build_units.py extraParts {"spin": "x"}) and <key>-pushermount.glb (the housing, still), each with
# one material and a painted 512 colour and roughness map: scuffed dark steel, bare metal along the edges that cut, rust at the roots, hazard-yellow tips.
# No house colour on either. Prints "PUSHER <file> tris <n>".
import bpy, bmesh, sys, os, math, json, random
import numpy as np
from mathutils import Vector, Matrix

OUT, KEY, SPEC = sys.argv[sys.argv.index('--') + 1:][:3]
SPEC = json.loads(SPEC); os.makedirs(OUT, exist_ok=True)
DRUM, AXLE, R, RD = Vector(SPEC['drum']), Vector(SPEC['axle']), float(SPEC['radius']), float(SPEC['drumRadius'])
BLADES, TEX = 3, 512
rng = np.random.default_rng(7)

# ── The map ─────────────────────────────────────────────────────────────────────────────────────────────────────────
# Columns of one square: the blade (u along the span over the left 5/8, front face in the lower half, back face in the upper), then hub steel and rust.
BLADE_U, HUB_U, RUST_U = (0.01, 0.60), (0.64, 0.80), (0.84, 0.99)


def grain(cells, seed):
    """Smooth value noise 0-1, TEX square."""
    r = np.random.default_rng(seed).random((cells + 1, cells + 1)); t = np.linspace(0, cells, TEX, endpoint=False); i = t.astype(int); f = t - i; f = f * f * (3 - 2 * f)
    a = r[i][:, i] * (1 - f)[None, :] + r[i][:, i + 1] * f[None, :]; b = r[i + 1][:, i] * (1 - f)[None, :] + r[i + 1][:, i + 1] * f[None, :]
    return a * (1 - f)[:, None] + b * f[:, None]


def paint():
    """(colour, roughness, metal) of the map, as TEX x TEX arrays with v up; sRGB 0-1."""
    fine = 0.5 * grain(24, 1) + 0.3 * grain(64, 2) + 0.2 * grain(160, 3); broad = 0.6 * grain(7, 4) + 0.4 * grain(18, 5)
    v, u = np.mgrid[0:TEX, 0:TEX] / TEX; mix = lambda a, b, t: a + (np.array(b) - a) * np.clip(t, 0, 1)[..., None]
    col = np.zeros((TEX, TEX, 3)) + np.array([0.25, 0.24, 0.235]); rough = np.full((TEX, TEX), 0.52); metal = np.full((TEX, TEX), 0.55)
    s = (u - BLADE_U[0]) / (BLADE_U[1] - BLADE_U[0]); chord = (v * 2) % 1; blade = u < 0.62   # chord 0: the leading edge, 1: the trailing one
    rust = np.clip((broad - 0.52) * 5, 0, 1) * 0.5 + np.clip(1 - s * 3.2, 0, 1) * np.clip(broad * 2.2 - 0.5, 0, 1)
    tip = np.clip((s - 0.80 + 0.012 * (fine - 0.5)) * 90, 0, 1); chip = np.clip((fine - 0.60) * 14, 0, 1)
    bare = np.clip(1 - (chord - 0.02 - 0.07 * fine * (0.4 + s)) * 30, 0, 1) + np.clip((chord - 0.985) * 70, 0, 1)
    col = np.where(blade[..., None], mix(col, [0.40, 0.235, 0.15], rust * 0.75), col); rough = np.where(blade, rough + 0.28 * rust, rough); metal = np.where(blade, metal * (1 - 0.8 * rust), metal)
    yel = tip * (1 - 0.85 * chip) * blade
    col = mix(col, [0.80, 0.60, 0.13], yel); rough = rough + (0.62 - rough) * yel; metal = metal * (1 - yel)
    col = mix(col, [0.60, 0.585, 0.56], bare * blade * 0.9); rough = np.where(blade, rough + (0.34 - rough) * np.clip(bare, 0, 1), rough); metal = np.where(blade, metal + (0.9 - metal) * np.clip(bare, 0, 1), metal)
    hub = (u >= 0.62) & (u < 0.82); col = np.where(hub[..., None], mix(np.zeros_like(col) + [0.38, 0.365, 0.355], [0.40, 0.25, 0.17], np.clip((broad - 0.5) * 4, 0, 1)), col)
    old = u >= 0.82; col = np.where(old[..., None], mix(np.zeros_like(col) + [0.37, 0.345, 0.33], [0.36, 0.235, 0.165], np.clip((broad - 0.50) * 4, 0, 1)), col)
    rough = np.where(old, 0.66, rough); metal = np.where(old, 0.35, metal)
    col = col * (0.84 + 0.32 * fine)[..., None]
    return np.clip(col, 0, 1), np.clip(rough + 0.12 * (fine - 0.5), 0.05, 1), np.clip(metal, 0, 1)


def image(name, rgb, colour):
    im = bpy.data.images.new(name, TEX, TEX, alpha=False); im.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    im.pixels.foreach_set(np.dstack([rgb, np.ones((TEX, TEX))]).astype(np.float32).ravel()); im.pack(); return im


def material(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; p = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    a, b = nt.nodes.new('ShaderNodeTexImage'), nt.nodes.new('ShaderNodeTexImage'); a.image, b.image = MAPS; sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(a.outputs['Color'], p.inputs['Base Color']); nt.links.new(b.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], p.inputs['Roughness']); nt.links.new(sep.outputs['Blue'], p.inputs['Metallic']); return m


# ── Geometry: every mesh is drawn about its own origin, x along the axle (back is -x) ───────────────────────────────

class Part:
    def __init__(s): s.bm = bmesh.new(); s.uv = s.bm.loops.layers.uv.new('UV')
    def face(s, vs, uvs, smooth=True):
        f = s.bm.faces.new(vs); f.smooth = smooth
        for l, q in zip(f.loops, uvs): l[s.uv].uv = q
        return f
    def lathe(s, prof, at=Vector((0, 0, 0)), segs=20, col=HUB_U, axis='x', flat=()):
        """Turned about a line through `at` along `axis` ('x', or a Vector): prof is [(radius, place along it)], closed with a point where a radius is 0."""
        ax = Vector((1, 0, 0)) if axis == 'x' else axis.normalized(); a = ax.orthogonal().normalized(); b = ax.cross(a); rings = []
        for r, h in prof:
            rings.append([s.bm.verts.new(at + ax * h + (a * math.cos(2 * math.pi * k / segs) + b * math.sin(2 * math.pi * k / segs)) * r) for k in range(segs)] if r > 0 else [s.bm.verts.new(at + ax * h)])
        L = [0.0]
        for (r0, h0), (r1, h1) in zip(prof, prof[1:]): L.append(L[-1] + math.hypot(r1 - r0, h1 - h0))
        u = lambda i: col[0] + (col[1] - col[0]) * (0.05 + 0.9 * L[i] / L[-1]); w = lambda k: 0.02 + 0.96 * k / segs
        for i, (p, q) in enumerate(zip(rings, rings[1:])):
            for k in range(segs):
                k2 = (k + 1) % segs
                if len(p) == 1: s.face((p[0], q[k], q[k2]), ((u(i), w(k + .5)), (u(i + 1), w(k)), (u(i + 1), w(k + 1))))
                elif len(q) == 1: s.face((p[k], q[0], p[k2]), ((u(i), w(k)), (u(i + 1), w(k + .5)), (u(i), w(k + 1))))
                else: s.face((p[k], q[k], q[k2], p[k2]), ((u(i), w(k)), (u(i + 1), w(k)), (u(i + 1), w(k + 1)), (u(i), w(k + 1))))
    def loft(s, rings, uvs, caps=True):
        """Closed rings of points (each a list of Vectors, uvs alike) joined in order."""
        V = [[s.bm.verts.new(p) for p in r] for r in rings]; n = len(rings[0])
        for i in range(len(V) - 1):
            for k in range(n):
                k2 = (k + 1) % n; a, b = uvs[i], uvs[i + 1]; ka, kb = k, k + 1
                s.face((V[i][k], V[i + 1][k], V[i + 1][k2], V[i][k2]), (a[ka], b[ka], b[kb], a[kb]))
        if caps: s.face(list(reversed(V[0])), list(reversed(uvs[0][:n])), False); s.face(V[-1], uvs[-1][:n], False)
    def export(s, name, at, mat):
        bmesh.ops.recalc_face_normals(s.bm, faces=s.bm.faces); me = bpy.data.meshes.new(name); s.bm.to_mesh(me); me.materials.append(mat)
        try: me.set_sharp_from_angle(angle=math.radians(38))
        except AttributeError: pass
        ob = bpy.data.objects.new(name, me); ob.location = at; bpy.context.scene.collection.objects.link(ob)
        for o in bpy.context.scene.objects: o.select_set(o is ob)
        path = os.path.join(OUT, f'{KEY}-{name}.glb')
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_animations=False, export_image_format='AUTO')
        me.calc_loop_triangles(); print('PUSHER', path, 'tris', len(me.loop_triangles), flush=True)


def blade(p, turn):
    """One blade standing on the hub along the direction `turn` (radians about the axle): wide and square-tipped, twisted, hand cut from plate."""
    S, C = 12, 5; rings, uvs = [], []; rot = Matrix.Rotation(turn, 3, 'X')
    for i in range(S + 1):
        t = i / S; r = R * (0.13 + 0.87 * t)
        chord = R * (0.14 + 0.25 * min(1, t / 0.35) ** 0.8 - 0.05 * max(0, t - 0.35) / 0.65) * (0.90 if i == S else 1)
        twist = math.radians(58 - 36 * t ** 0.7); thick = R * (0.055 - 0.032 * t); pts, uv = [], []
        u = BLADE_U[0] + (BLADE_U[1] - BLADE_U[0]) * t
        def at(c, h):   # c 0..1 leading to trailing, h the height off the chord line: the blade sweeps the air back
            y = (0.38 - c) * chord; return rot @ Vector((h * math.cos(twist) + y * math.sin(twist), y * math.cos(twist) - h * math.sin(twist), r))
        up = [(c / C) for c in range(C + 1)]
        for c in up: pts.append(at(c, thick * 1.5 * math.sqrt(c + 0.015) * (1.03 - c))); uv.append((u, 0.02 + 0.46 * c))
        for c in reversed(up): pts.append(at(c, -thick * 0.5 * math.sqrt(c + 0.015) * (1.03 - c) - 0.0008)); uv.append((u, 0.52 + 0.46 * c))
        uv.append((u, 0.02)); rings.append(pts); uvs.append(uv)
    p.loft(rings, uvs)
    # the clamp round its root: a split collar and two bolts through it
    d = rot @ Vector((0, 0, 1)); side = rot @ Vector((0, 1, 0))
    p.lathe([(0, 0.05 * R), (0.085 * R, 0.05 * R), (0.092 * R, 0.07 * R), (0.092 * R, 0.17 * R), (0.078 * R, 0.195 * R), (0, 0.2 * R)], segs=10, axis=d, col=HUB_U)
    for h in (0.095, 0.145): p.lathe([(0, -0.115 * R), (0.020 * R, -0.115 * R), (0.020 * R, 0.115 * R), (0, 0.115 * R)], at=d * h * R, segs=6, axis=side, col=RUST_U)


def propeller():
    p = Part()
    for k in range(BLADES): blade(p, 2 * math.pi * k / BLADES + 0.35)
    # hub plate, spinner nut and the flange the blades are bolted to
    p.lathe([(0, 0.11 * R), (0.10 * R, 0.11 * R), (0.17 * R, 0.085 * R), (0.17 * R, 0.055 * R), (0.11 * R, 0.05 * R), (0.11 * R, -0.055 * R), (0.165 * R, -0.06 * R), (0.165 * R, -0.085 * R),
             (0.09 * R, -0.095 * R), (0.075 * R, -0.16 * R), (0.035 * R, -0.20 * R), (0, -0.205 * R)], segs=20)
    for k in range(6):
        a = 2 * math.pi * (k + 0.5) / 6; p.lathe([(0, -0.115 * R), (0.018 * R, -0.115 * R), (0.018 * R, -0.08 * R), (0, -0.08 * R)], at=Vector((0, math.cos(a), math.sin(a))) * 0.132 * R, segs=6, col=RUST_U)
    return p


def mount():
    """The drive: a pressed-steel housing from the drum's shaft up to the axle, a bearing boss at each end, bolts round its edge, two stays to the drum's rim."""
    p = Part(); lift = AXLE - DRUM; top = Vector((0, lift.y, lift.z)); back = lift.x + 0.13 * R; r0, r1 = 0.50 * RD, 0.21 * R
    def rim(x, grow):   # the plate's outline: round the shaft below, round the axle above, straight between
        n = 9; d = math.hypot(top.y, top.z); tilt = math.asin(max(-1, min(1, (r0 - r1) / d))) if d > abs(r0 - r1) else 0; base = math.atan2(top.z, top.y); pts = []
        for c, r, a0, a1 in ((Vector((0, 0, 0)), r0, base + math.pi / 2 - tilt, base + 1.5 * math.pi + tilt), (top, r1, base - math.pi / 2 + tilt, base + math.pi / 2 - tilt)):
            for k in range(n): a = a0 + (a1 - a0) * k / (n - 1); pts.append(Vector((x, c.y + math.cos(a) * (r + grow), c.z + math.sin(a) * (r + grow))))
        return pts
    xs = [(0.01 * R, 0.0), (back * 0.72, 0.0), (back * 0.72, 0.022 * R), (back * 0.86, 0.022 * R), (back * 0.86, 0.0), (back, -0.025 * R)]
    rings = [rim(x, g) for x, g in xs]; m = len(rings[0])
    uvs = [[(RUST_U[0] + 0.15 * (0.1 + 0.8 * i / (len(xs) - 1)), 0.02 + 0.96 * k / m) for k in range(m + 1)] for i in range(len(xs))]
    p.loft(rings, uvs, caps=False)
    ys = [q.y for q in rings[-1]]; zs = [q.z for q in rings[-1]]; w = max(max(ys) - min(ys), max(zs) - min(zs))
    last = [p.bm.verts.new(q) for q in rings[-1]]; p.face(last, [(HUB_U[0] + 0.15 * (q.y - min(ys)) / w, 0.05 + 0.9 * (q.z - min(zs)) / w) for q in rings[-1]], False)
    p.lathe([(0, back - 0.05 * R), (0.13 * R, back - 0.05 * R), (0.11 * R, back - 0.045 * R - 0.0), (0.09 * R, lift.x + 0.06 * R), (0, lift.x + 0.055 * R)], at=top, segs=14)            # the axle's bearing
    p.lathe([(0.24 * RD, back + 0.0), (0.24 * RD, back - 0.05 * R), (0.17 * RD, back - 0.07 * R), (0, back - 0.075 * R)], segs=14)                                               # the lower shaft's cover
    edge = rim(back * 0.80, 0.0)
    for k in range(1, m, 3): q = edge[k]; c = Vector((0, 0, 0)) if k < 9 else top; o = Vector((0, q.y - c.y, q.z - c.z)).normalized(); p.lathe([(0, back * 1.02), (0.022 * R, back * 1.02), (0.022 * R, back * 0.70), (0, back * 0.70)], at=Vector((0, q.y, q.z)) + o * 0.028 * R, segs=6)
    for a in (math.radians(28), math.radians(152)):   # stays from the housing's shoulders to the drum's rim
        foot = Vector((-0.004, math.cos(a), math.sin(a) * 0.55)) * (0.86 * RD); foot.x = 0.01 * R; head = Vector((back * 0.5, math.cos(a) * r1 * 0.8, top.z * 0.72)); d = head - foot
        p.lathe([(0.03 * R, 0), (0.03 * R, d.length)], at=foot, segs=7, axis=d, col=HUB_U); p.lathe([(0, -0.03 * R), (0.05 * R, -0.02 * R), (0.05 * R, 0.03 * R), (0, 0.04 * R)], at=foot, segs=7, axis=d, col=RUST_U)
    return p


bpy.ops.wm.read_factory_settings(use_empty=True)
_c, _r, _m = paint(); MAPS = (image(f'{KEY}_pusher', _c, True), image(f'{KEY}_pusher_mr', np.dstack([np.ones_like(_r), _r, _m]), False))
MAT = material(f'{KEY}_pusher')
propeller().export('pusher', AXLE, MAT); mount().export('pushermount', DRUM, MAT)
