# Blender (headless): a wreck model from a built unit model, by procedural damage (no Tripo, no hand work), generic per class:
#   blender -b --factory-startup -P bl_wreck.py -- <unit_lod1.glb> <out_wreck.glb> <KEY> <kind> [size_m]
# kind: aircraft | structure | walker (a machine with LEG_n groups; any other vehicle's slumped wreck stays bl_unit.py's).
#   aircraft   a crashed hulk lying on the ground: rolled onto a wing, nose crushed, belly pressed in, a wing tip (or the tail of a
#              helicopter or a drone with no wings) snapped off and lying beside it, a rotor broken and half buried, the lower hull
#              below ground level (partly buried), a burn mark under it.
#   structure  the ruin of the building's footprint: the walls stand only to a ragged stump (high at the rim, low inside), the rest of the
#              building lies as broken slabs of its own walls and roof piled on the plan, steel beams stick up out of the stumps, a burn mark.
#   walker     a machine whose legs gave way: the body lies on its belly, heeled over to the side of a leg it lost, the gun or arm hanging; every
#              other leg is broken at its thinnest place, the upper part splayed over and the lower one flat on the ground; the lost leg (two, of
#              more than four) lies beside the body. It needs the LEG_n nodes of the game model.
# All keep the unit's own UVs and maps (resized to WRECK_TEX, default 2048): the colour is charred (grey, soot, rust), the metal-roughness is
# rougher and less metallic, the normal map is kept. The unit space is unchanged (Z up, +X forward, ground at z = 0, metres), so the game's
# scale and footprint for the unit hold for its wreck. Nodes: <KEY> > HULL (one mesh, four materials) > SMOKE01, FIRE01.
# env: SEED (default: from KEY), WRECK_TEX, ROLL (aircraft roll degrees, default 24..38 from the seed), PREVIEW=<dir> (renders nothing; see bl_wreck_sheet.py).
#      LEAVE_OUT=<name,name> the parts (node names) the wreck does without: a transport's carried units, which it would else lie on.
#      ROTOR_SINK (aircraft) how deep a broken-off rotor lies in the ground, as a share of the height of the unit (default 0.12; 0.03 for a tall one).
import bpy, bmesh, sys, os, math, json, re, time, zlib
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, DST, KEY, KIND = argv[:4]
SIZE_HINT = float(argv[4]) if len(argv) > 4 else 0.0
SEED = int(os.environ.get('SEED', zlib.crc32(KEY.encode()) % 100000))
TEX = int(os.environ.get('WRECK_TEX', '2048'))
ROTOR_SINK = float(os.environ.get('ROTOR_SINK', '0.12'))
rng = np.random.default_rng(SEED)
T0 = time.time()
def log(*a): print('WRECK', *a, flush=True)

# ── helpers ─────────────────────────────────────────────────────────────────────────────────────────────────────
_K = rng.normal(size=(7, 3)); _K /= np.linalg.norm(_K, axis=1, keepdims=True); _F = rng.uniform(0.7, 2.4, 7); _P = rng.uniform(0, 6.28, 7)
def noise(P, scale):
    """Smooth 3D noise in about [-1, 1] at a feature size of `scale` (sum of seven plane waves; deterministic for the seed)."""
    s = np.zeros(len(P))
    for k in range(7): s += np.sin((P @ _K[k]) * _F[k] * (6.2832 / scale) + _P[k])
    return np.clip(s / 2.6, -1, 1)

def rot(axis, ang):
    a = np.asarray(axis, float); a = a / np.linalg.norm(a); c, s = math.cos(ang), math.sin(ang); x, y, z = a
    return np.array([[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
                     [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
                     [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]])

class Soup:
    """Triangles as shared vertices (V n x 3), faces (F t x 3), per-corner uvs (U t x 3 x 2), a material index per face (M t)."""
    def __init__(s, V, F, U, M): s.V, s.F, s.U, s.M = V, F, U, M
    def pick(s, mask):   # the faces in `mask` as their own soup (vertices renumbered)
        idx = np.where(mask)[0]; used, inv = np.unique(s.F[idx], return_inverse=True)
        return Soup(s.V[used].copy(), inv.reshape(-1, 3), s.U[idx].copy(), s.M[idx].copy())
    def centres(s): return s.V[s.F].mean(1)
    def transformed(s, fn): return Soup(fn(s.V.copy()), s.F, s.U, s.M)
    @staticmethod
    def join(parts):
        V, F, U, M, off = [], [], [], [], 0
        for p in parts:
            V.append(p.V); F.append(p.F + off); U.append(p.U); M.append(p.M); off += len(p.V)
        return Soup(np.concatenate(V), np.concatenate(F), np.concatenate(U), np.concatenate(M))

def lay_flat(p, yaw, at, lift=0.0):
    """A piece turned so its thinnest axis is vertical, then yawed, centred at xy `at`, its lowest point at z = lift."""
    c = p.V.mean(0); X = p.V - c; w, v = np.linalg.eigh(np.cov(X.T)); thin = v[:, 0]
    ax = np.cross(thin, [0, 0, 1]); R1 = rot(ax, math.acos(float(np.clip(thin[2], -1, 1)))) if np.linalg.norm(ax) > 1e-6 else np.eye(3)
    X = X @ R1.T @ rot([0, 0, 1], yaw).T
    X[:, 0] += at[0]; X[:, 1] += at[1]; X[:, 2] += lift - X[:, 2].min()
    return Soup(X, p.F, p.U, p.M)

# ── 1. import ───────────────────────────────────────────────────────────────────────────────────────────────────
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for n in filter(None, os.environ.get('LEAVE_OUT', '').split(',')):
    gone = [o for o in meshes if o.name in (n, n + '_MESH')]
    if not gone: raise RuntimeError(f'{KEY}: LEAVE_OUT names {n}, which is no part of it: {sorted(o.name for o in meshes)}')
    for o in gone: meshes.remove(o); bpy.data.objects.remove(o, do_unlink=True)
pivot = {o.name: np.array(o.matrix_world.translation) for o in bpy.data.objects}; parent = {o.name: o.parent.name if o.parent else None for o in bpy.data.objects}   # the rig, before it is baked away
for o in meshes:   # bake every transform into the data: world (unit) space, Z up
    o.data.transform(o.matrix_world); o.parent = None; o.matrix_world = Matrix.Identity(4)
rotor_objs = [o for o in meshes if o.name.upper().startswith(('ROTOR', 'PROP', 'BLADE'))]
hull_objs = [o for o in meshes if o not in rotor_objs]
mat0 = hull_objs[0].data.materials[0]

def soup_of(o):
    me = o.data; me.calc_loop_triangles()
    n = len(me.vertices); V = np.empty(n * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3).astype(np.float64)
    tl = me.loop_triangles; T = len(tl)
    F = np.empty(T * 3, np.int64); tl.foreach_get('vertices', F); F = F.reshape(-1, 3)
    L = np.empty(T * 3, np.int64); tl.foreach_get('loops', L); L = L.reshape(-1, 3)
    uv = me.uv_layers.active
    if uv is None: U = np.zeros((T, 3, 2))
    else:
        a = np.empty(len(me.loops) * 2); uv.data.foreach_get('uv', a); a = a.reshape(-1, 2); U = a[L]
    return Soup(V, F, U.astype(np.float64), np.zeros(T, np.int64))
hulls = Soup.join([soup_of(o) for o in hull_objs])
rotors = [soup_of(o) for o in rotor_objs]
lo, hi = hulls.V.min(0), hulls.V.max(0); ext = hi - lo
SIZE = float(max(ext[0], ext[1]))
log('imported', KEY, KIND, 'tris', len(hulls.F), 'rotors', len(rotors), 'extent', ext.round(2).tolist(), 'seed', SEED)

# ── 2. geometry ─────────────────────────────────────────────────────────────────────────────────────────────────
extras = []   # soups already in place
def aircraft():
    global hulls
    V = hulls.V; C = hulls.centres(); xr = (V[:, 0].max() - V[:, 0].min()) / 2; a = np.abs(V[:, 1]).max(); H = ext[2]
    side = 1 if rng.random() < 0.5 else -1
    winged = a > 0.55 * xr
    n = noise(C, SIZE * 0.25)
    u = side * C[:, 1] if winged else -C[:, 0]
    lim = (0.62 * a if winged else 0.5 * xr) + (0.10 * (a if winged else xr)) * n
    brk = u > lim
    if brk.sum() < 40: brk = u > np.percentile(u, 90)
    piece = hulls.pick(brk); main = hulls.pick(~brk)
    # the main hulk
    V = main.V; x, y, z = V[:, 0], V[:, 1], V[:, 2]
    t = np.clip((x - 0.30 * xr) / (0.70 * xr), 0, 1)        # nose: crushed back and down
    x2 = x - 0.20 * xr * t ** 1.6; z2 = z - 0.12 * H * t ** 2
    w = np.clip((np.abs(y) - 0.28 * a) / (0.72 * a), 0, 1)   # what is left of the wings droops, the low one more
    droop = (0.16 + 0.14 * (np.sign(y) == side)) * H * w ** 1.4
    z2 = z2 - droop
    y2 = y + 0.015 * SIZE * noise(V, SIZE * 0.35)
    z2 = z2 * 0.85 + 0.012 * SIZE * noise(V + 3, SIZE * 0.2)
    x2 = x2 + 0.010 * SIZE * noise(V + 7, SIZE * 0.18)
    V2 = np.stack([x2, y2, z2], 1)
    roll = math.radians(float(os.environ.get('ROLL', rng.uniform(24, 38)))) * side * (1 if winged else 0.6)
    R = rot([0, 0, 1], math.radians(rng.uniform(-12, 12))) @ rot([0, 1, 0], math.radians(rng.uniform(5, 11))) @ rot([1, 0, 0], roll)
    c = np.array([0, 0, H * 0.4]); V2 = (V2 - c) @ R.T + c
    V2[:, 2] -= np.percentile(V2[:, 2], 7) - 0.02 * H   # the hulk rests on its belly: the lowest few percent of it are below the ground
    main = Soup(V2, main.F, main.U, main.M)
    parts = [main]
    ang = rng.uniform(0, 6.28)
    # the snapped-off piece, flat on the ground, away from the hulk
    d = 0.62 * SIZE; parts.append(lay_flat(piece, rng.uniform(0, 6.28), (d * math.cos(ang), d * math.sin(ang)), lift=-0.02 * H))
    # a rotor broken off: half the blades, lying tilted, half sunk
    for i, r in enumerate(rotors[:2]):
        rc = r.centres(); cen = r.V.mean(0); th = np.arctan2(rc[:, 1] - cen[1], rc[:, 0] - cen[0])
        keep = ~((th > -0.4 + i) & (th < 2.2 + i))
        rr = r.pick(keep) if keep.sum() > 10 else r
        a2 = ang + 1.9 + 2.3 * i; d2 = (0.42 + 0.15 * i) * SIZE
        p = lay_flat(rr, rng.uniform(0, 6.28), (d2 * math.cos(a2), d2 * math.sin(a2)), lift=-ROTOR_SINK * H)
        p.V[:, 2] += (np.hypot(p.V[:, 0] - p.V[:, 0].mean(), p.V[:, 1] - p.V[:, 1].mean()) ** 2) * 0.01   # blades curl up a little
        parts.append(p)
    hulls = Soup.join(parts)
    return dict(burn=float(np.hypot(main.V[:, 0], main.V[:, 1]).max()), radius=float(np.hypot(hulls.V[:, 0], hulls.V[:, 1]).max()), top=float(hulls.V[:, 2].max()), rx=0.75 * xr, ry=max(0.75 * a, 0.55 * xr))

def structure():
    global hulls
    V = hulls.V; C = hulls.centres(); H = ext[2]; hx = max(abs(V[:, 0].min()), V[:, 0].max()); hy = max(abs(V[:, 1].min()), V[:, 1].max())
    r = np.clip(np.maximum(np.abs(C[:, 0]) / hx, np.abs(C[:, 1]) / hy), 0, 1)
    n = noise(C, SIZE * 0.22)
    hcut = H * (0.06 + 0.27 * r ** 3 + 0.075 * n).clip(0.03, 0.5)
    stub = C[:, 2] < hcut
    base = hulls.pick(stub); up = hulls.pick(~stub)
    # ragged stumps: the vertices near the break are pushed about, the walls lean a little
    bz = base.V[:, 2]; near = np.clip(1 - np.abs(bz - (H * (0.06 + 0.27 * (np.clip(np.maximum(np.abs(base.V[:, 0]) / hx, np.abs(base.V[:, 1]) / hy), 0, 1)) ** 3))) / (0.05 * H), 0, 1)
    off = np.stack([noise(base.V + k, SIZE * 0.05) for k in (1, 2, 3)], 1) * 0.02 * SIZE * near[:, None]
    bV = base.V + off + np.stack([0.012 * SIZE * noise(base.V + 9, SIZE * 0.5) * (bz / H), 0.012 * SIZE * noise(base.V + 5, SIZE * 0.5) * (bz / H), -0.01 * H * np.ones(len(bz))], 1)
    parts = [Soup(bV, base.F, base.U, base.M)]
    # the rest of the building, broken into slabs along a grid, thrown onto the plan
    g = 0.085 * max(2 * hx, 2 * hy); UC = up.centres(); key = np.floor(UC / g).astype(np.int64)
    _, gid = np.unique(key, axis=0, return_inverse=True); gid = gid.ravel(); cnt = np.bincount(gid)
    order = [i for i in np.argsort(-cnt) if cnt[i] >= 5]
    keepn = min(len(order), 170); sel = rng.permutation(order)[:max(keepn, 0)] if len(order) > keepn else np.array(order)
    for gi in sel:
        if rng.random() < 0.18: continue   # carried off as dust
        ch = up.pick(gid == gi); cen = ch.V.mean(0)
        rr = float(np.clip(max(abs(cen[0]) / hx, abs(cen[1]) / hy), 0, 1))
        dest = np.array([cen[0] * rng.uniform(0.45, 1.0) + rng.normal(0, 0.03 * SIZE), cen[1] * rng.uniform(0.45, 1.0) + rng.normal(0, 0.03 * SIZE), 0])
        dest[0] = float(np.clip(dest[0], -1.04 * hx, 1.04 * hx)); dest[1] = float(np.clip(dest[1], -1.04 * hy, 1.04 * hy))
        dest[2] = H * (0.015 + 0.17 * (1 - rr) ** 1.3 * rng.uniform(0.35, 1.0))
        w_, v_ = np.linalg.eigh(np.cov((ch.V - cen).T)); thin = v_[:, 0]; ax_ = np.cross(thin, [0, 0, 1])
        Ra = rot(ax_, math.acos(float(np.clip(thin[2], -1, 1)))) if np.linalg.norm(ax_) > 1e-6 else np.eye(3)   # lie flat on its thin side
        ta = rng.uniform(0, 6.28); R = rot([math.cos(ta), math.sin(ta), 0], rng.uniform(0.0, 0.75)) @ rot([0, 0, 1], rng.uniform(0, 6.28)) @ Ra
        X = (ch.V - cen) * rng.uniform(0.75, 1.0) @ R.T + dest
        X[:, 2] = np.maximum(X[:, 2], 0.0) if X[:, 2].min() < -0.02 * H else X[:, 2]
        parts.append(Soup(X, ch.F, ch.U, ch.M))
    # steel beams out of the stumps, a few across the heap
    sel_b = np.where(r[stub] > 0.45)[0] if (stub.sum() and (r[stub] > 0.45).any()) else np.arange(stub.sum())
    bC = base.centres()
    nb = int(np.clip(SIZE / 3.0, 4, 12))
    BV, BF = [], []
    for i in range(nb):
        k = rng.choice(sel_b) if len(sel_b) else 0
        p0 = bC[k] + np.array([0, 0, 0.01 * H])
        d = rot([0, 0, 1], rng.uniform(0, 6.28)) @ np.array([math.sin(rng.uniform(0.25, 1.0)), 0, 0]); d = np.array([d[0], d[1], math.cos(rng.uniform(0.25, 0.9))]); d /= np.linalg.norm(d)
        if i % 4 == 3: d = np.array([rng.normal(), rng.normal(), 0.18]); d /= np.linalg.norm(d); p0 = np.array([rng.uniform(-0.7, 0.7) * hx, rng.uniform(-0.7, 0.7) * hy, 0.09 * H])
        L = rng.uniform(0.05, 0.15) * SIZE; w = 0.0055 * SIZE
        a1 = np.cross(d, [0, 0, 1]); a1 = a1 / np.linalg.norm(a1) if np.linalg.norm(a1) > 1e-6 else np.array([1, 0, 0]); a2 = np.cross(d, a1)
        corners = [p0 + s1 * a1 * w + s2 * a2 * w + t * d * L for t in (0, 1) for s1, s2 in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        b = len(BV); BV += corners
        for q in ((0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
            BF += [(b + q[0], b + q[1], b + q[2]), (b + q[0], b + q[2], b + q[3])]
    if BF: parts.append(Soup(np.array(BV), np.array(BF), np.zeros((len(BF), 3, 2)), np.full(len(BF), 1)))
    hulls = Soup.join(parts)
    return dict(radius=float(np.hypot(hulls.V[:, 0], hulls.V[:, 1]).max()), top=float(hulls.V[:, 2].max()), rx=1.06 * hx, ry=1.06 * hy)

def flat_piece(p, start, az, sink):
    """A long piece laid on the ground: its end at `start` (a point of the piece) stays over `start`'s place, the rest points along the azimuth `az`."""
    c, at = p.V.mean(0) - start[0], start[1]; d = c / max(np.linalg.norm(c), 1e-9); w = np.array([math.cos(az), math.sin(az), 0.0]); ax = np.cross(d, w); s = np.linalg.norm(ax)
    R = rot(ax, math.atan2(s, float(d @ w))) if s > 1e-6 else np.eye(3)
    best = None
    for k in range(24):   # turned about its own length until it lies on its flattest side
        X = (p.V - start[0]) @ R.T @ rot(w, k * math.pi / 12).T; h = np.percentile(X[:, 2], 98) - np.percentile(X[:, 2], 2)
        if best is None or h < best[0]: best = (h, X)
    X = best[1] + [at[0], at[1], 0]; X[:, 2] += -sink - np.percentile(X[:, 2], 3); return Soup(X, p.F, p.U, p.M)

def walker():
    global hulls
    legs, groups, core = {}, {}, []
    for o in hull_objs:
        m = re.match(r'LEG_(\d+)', o.name, re.I)
        if m: legs.setdefault(int(m[1]), []).append(o); continue
        top = o.name   # the part right under the hull that carries this mesh: the turret of a barrel, an arm
        while parent.get(top) and parent.get(parent[top]) and not re.match(r'HULL$', parent[top], re.I): top = parent[top]
        if re.match(r'(HULL|node)', o.name, re.I) or not parent.get(top) or not re.match(r'HULL$', parent[top], re.I) or re.match(r'HULL', top, re.I): core.append(o)
        else: groups.setdefault(top, []).append(o)
    if len(legs) < 2 or not core: raise RuntimeError(f'{KEY}: a walker needs a HULL and two or more LEG_n parts; found {sorted(o.name for o in hull_objs)}')
    body = Soup.join([soup_of(o) for o in core]); lo_, hi_ = body.V.min(0), body.V.max(0); L, W, B = hi_ - lo_; mid = (lo_ + hi_) / 2
    soups = {n: Soup.join([soup_of(o) for o in v]) for n, v in legs.items()}
    hip = {n: pivot.get(f'LEG_{n}_THIGH', pivot.get(f'LEG_{n}', pivot[v[0].name])) for n, v in legs.items()}; out = {}   # a jointed leg's LEG_n is its foot
    for n, l in soups.items():
        d = l.V.mean(0)[:2] - mid[:2]; d = d if np.linalg.norm(d) > 1e-3 else np.array([0, hip[n][1] - mid[1] or 1.0]); out[n] = math.atan2(d[1], d[0])
    # which legs are lost: one from the side it falls to, and of more than four one from the other side, not its opposite number
    side = 1 if rng.random() < 0.5 else -1; near = [n for n in legs if math.sin(out[n]) * side > 0] or list(legs); lost = [int(rng.choice(near))]
    if len(legs) > 4: far = [n for n in legs if n not in near]; far.sort(key=lambda n: -abs(hip[n][0] - hip[lost[0]][0])); lost += far[:1]
    # the body goes down on its belly and heels over; a tall narrow one falls much further, or it would still look as if it stood
    l_, w_, b_ = np.percentile(body.V, 90, axis=0) - np.percentile(body.V, 10, axis=0); tall = float(np.clip((b_ / max(math.sqrt(l_ * w_), 1e-6) - 0.95) / 0.55, 0, 1)); roll = side * math.radians(rng.uniform(13, 18) + 55 * tall); pitch = math.radians(rng.uniform(3, 7) + 10 * tall)
    R = rot([0, 0, 1], math.radians(rng.uniform(-9, 9))) @ rot([0, 1, 0], pitch) @ rot([1, 0, 0], -roll)   # +Y down for side 1
    c = np.array([mid[0], mid[1], lo_[2]]); dent = lambda V: V + 0.008 * SIZE * np.stack([noise(V + 3 * k, SIZE * 0.22) for k in (1, 2, 3)], 1)
    P = (dent(body.V) - c) @ R.T; drop = np.percentile(P[:, 2], 4) + 0.03 * B; place = lambda V: (V - c) @ R.T + [mid[0], mid[1], -drop]
    parts, hang = [Soup(place(dent(body.V)), body.F, body.U, body.M)], []
    for name, g in groups.items():   # the gun, the turret or the arm: knocked round and hanging, but not through the ground
        g_ = Soup.join([soup_of(o) for o in g]); p = pivot[name]; swing = rot([0, 0, 1], math.radians(rng.uniform(14, 26)) * (1 if rng.random() < 0.5 else -1))
        far_ = np.hypot(*(g_.V - p)[:, :2].T); end = far_ > 0.6 * far_.max()   # its long end: that is what may not go through the ground, its foot is inside the body
        for down in range(34, -31, -2):
            X = place((g_.V - p) @ (swing @ rot([0, 1, 0], math.radians(down))).T + p)
            if X[end, 2].min() > -0.03 * B: break
        hang.append(down); parts.append(Soup(X, g_.F, g_.U, g_.M))
    reach = float(np.hypot(*(parts[0].V[:, :2] - mid[:2]).T).max()); half = lambda az: float(np.percentile((parts[0].V[:, :2] - mid[:2]) @ [math.cos(az), math.sin(az)], 97))
    for n in sorted(legs):
        l = soups[n]; z0, z1 = l.V[:, 2].min(), l.V[:, 2].max(); H = z1 - z0; best = None
        for f in np.linspace(0.30, 0.62, 17):   # the break: the thinnest place in the middle of the leg, which is a joint
            v = l.V[np.abs(l.V[:, 2] - z0 - f * H) < 0.02 * H]
            if len(v) < 6: continue
            a = math.sqrt(max(np.linalg.det(np.cov(v[:, :2].T)), 1e-9)) * (1 + 0.8 * abs(f - 0.46))
            if best is None or a < best[0]: best = (a, f, v.mean(0), float(np.ptp(v[:, :2], axis=0).min()))
        _, f, knee, thick = best if best else (0, 0.46, l.V.mean(0), 0.1 * H); low = l.centres()[:, 2] + 0.03 * H * noise(l.centres(), 0.15 * H) < z0 + f * H
        up, dn = l.pick(~low), l.pick(low); az = out[n] + math.radians(rng.uniform(-10, 10)); fore = 1 if math.cos(out[n]) >= 0 else -1; turn = fore * (-1 if math.sin(out[n]) > 0 else 1)   # front legs fall forwards, rear ones back
        if n in lost:   # torn off: lying beside the body, still bent at the break
            bend = rot(np.cross([0, 0, 1], [math.cos(out[n]), math.sin(out[n]), 0]), math.radians(rng.uniform(35, 60))); dn = Soup((dn.V - knee) @ bend.T + knee, dn.F, dn.U, dn.M); whole = Soup.join([up, dn])
            d = max(half(az), 0.3 * reach) + 0.42 * H; whole = lay_flat(whole, 0, (0, 0)); X = whole.V; w_, v_ = np.linalg.eigh(np.cov(X[:, :2].T)); now = math.atan2(v_[1, 1], v_[0, 1]); X = X @ rot([0, 0, 1], az + math.pi / 2 + math.radians(rng.uniform(-28, 28)) - now).T
            X[:, 0] += mid[0] + d * math.cos(az); X[:, 1] += mid[1] + d * math.sin(az); X[:, 2] -= np.percentile(X[:, 2], 3) + 0.01 * H; parts.append(Soup(X, whole.F, whole.U, whole.M)); continue
        h, k = place(hip[n][None])[0], place(knee[None])[0]; o_ = np.array([math.cos(az), math.sin(az), 0]); ax = np.cross(o_, [0, 0, 1]); U = place(up.V) - h; k = k - h
        want = 0.45 * thick; swing = min(np.radians(np.arange(-40, 121, 2)), key=lambda t: abs((rot(ax, t) @ k)[2] + h[2] - want) + 0.004 * H * abs(t)); A = rot(ax, swing); U, k = U @ A.T, A @ k   # out until the break lies on the ground
        axis = k / max(np.linalg.norm(k), 1e-9); over = math.radians(rng.uniform(55, 80)); ahead = lambda T: turn * float(np.cross(o_, (U @ T.T).mean(0))[2]); T = max((rot(axis, over), rot(axis, -over)), key=ahead)   # and over on its side
        X = U @ T.T + h; X[:, 2] -= min(np.percentile(X[:, 2], 2) + 0.03 * H, 0); k = k + h; parts.append(Soup(X, up.F, up.U, up.M))
        parts.append(flat_piece(dn, (knee, k), az + turn * math.radians(rng.uniform(50, 105)), 0.012 * H))
    hulls = Soup.join(parts); far = np.hypot(hulls.V[:, 0], hulls.V[:, 1])
    return dict(burn=float(np.percentile(far, 90)) * 1.1, radius=float(far.max()), top=float(np.percentile(parts[0].V[:, 2], 98)), body=float(parts[0].V[:, 2].max()), legs=len(legs), lost=len(lost), roll=math.degrees(roll), hang=max(hang, default=0))

info = {'aircraft': aircraft, 'structure': structure, 'walker': walker}[KIND]()
# a burn mark under it (material 2, a quad with alpha): square for a building, round for a machine
if KIND == 'structure': sx, sy = info['rx'] * 1.18, info['ry'] * 1.18
else: sx = sy = info['burn'] * 1.0
z0 = 0.09 * (1 + SIZE / 20)
QV = np.array([[-sx, -sy, z0], [sx, -sy, z0], [sx, sy, z0], [-sx, sy, z0]]); QF = np.array([[0, 1, 2], [0, 2, 3]]); QU = np.array([[[0, 0], [1, 0], [1, 1]], [[0, 0], [1, 1], [0, 1]]], float)
hulls = Soup.join([hulls, Soup(QV, QF, QU, np.full(2, 2))])
log('geometry', len(hulls.F), 'tris', 'seconds', round(time.time() - T0, 1))

# ── 3. textures ─────────────────────────────────────────────────────────────────────────────────────────────────
def vnoise(h, w, cells, seed):
    r = np.random.default_rng(seed); g = r.random((cells + 2, cells + 2)).astype(np.float32)
    ys = np.linspace(0, cells, h, endpoint=False, dtype=np.float32); xs = np.linspace(0, cells, w, endpoint=False, dtype=np.float32)
    y0 = ys.astype(int); x0 = xs.astype(int); fy = (ys - y0)[:, None]; fx = (xs - x0)[None, :]
    fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
    a = g[y0][:, x0]; b = g[y0][:, x0 + 1]; c = g[y0 + 1][:, x0]; d = g[y0 + 1][:, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

def scaled(img, name, color):
    c = img.copy(); c.scale(TEX, TEX)
    px = np.empty(TEX * TEX * 4, np.float32); c.pixels.foreach_get(px); bpy.data.images.remove(c)
    return px.reshape(TEX, TEX, 4)
def store(px, name, color):
    im = bpy.data.images.new(name, TEX, TEX, alpha=True)
    if not color: im.colorspace_settings.name = 'Non-Color'
    im.file_format = 'JPEG' if color else 'PNG'; im.pixels.foreach_set(px.ravel().astype(np.float32)); im.pack(); return im

soot = np.clip((vnoise(TEX, TEX, 6, SEED) * 0.55 + vnoise(TEX, TEX, 23, SEED + 1) * 0.3 + vnoise(TEX, TEX, 90, SEED + 2) * 0.15 - 0.22) * 2.4, 0, 1)
rust = np.clip((vnoise(TEX, TEX, 9, SEED + 3) - 0.62) * 5, 0, 1) * (1 - soot * 0.6)
fine = vnoise(TEX, TEX, 200, SEED + 4)
role = {}
nt = mat0.node_tree
if KIND == 'walker':   # its lights are out, and it is no one's any more
    if len({n.image.name for m in {o.data.materials[0] for o in hull_objs} for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and any(l.to_socket.name == 'Base Color' for l in n.outputs[0].links)}) > 1: raise RuntimeError(f'{KEY}: its parts do not share one atlas')
    for l in [l for l in nt.links if l.to_socket.name.startswith('Emission')]: nd = l.from_node; nt.links.remove(l); nt.nodes.remove(nd)
    for n in nt.nodes:
        if n.type == 'BSDF_PRINCIPLED': n.inputs['Emission Strength'].default_value = 0.0; n.inputs['Emission Color'].default_value = (0, 0, 0, 1)
    if 'gen' in mat0: del mat0['gen']
for nd in nt.nodes:
    if nd.type != 'TEX_IMAGE' or nd.image is None: continue
    tgt = [l.to_node.type for l in nd.outputs[0].links]
    role[nd.name] = ('normal' if 'NORMAL_MAP' in tgt else 'orm' if any(t in ('SEPARATE_COLOR', 'SEPARATE_RGB') for t in tgt) else 'base')
log('images', {n: (nt.nodes[n].image.name, r) for n, r in role.items()})
for nd in nt.nodes:
    if nd.name not in role: continue
    px = scaled(nd.image, nd.image.name, True); r = role[nd.name]
    if r == 'base':
        rgb = px[..., :3]; lum = rgb.mean(2, keepdims=True)
        if KIND == 'walker': rgb = np.clip(rgb * 1.5, 0, 1); lum = rgb.mean(2, keepdims=True)   # its shell is dark already: charred as it is, nothing of its shape would show
        rgb = lum + (rgb - lum) * (0.40 if KIND == 'structure' else 0.28)                                   # the paint has gone grey
        rgb = rgb * (1 - (0.75 if KIND in ('structure', 'walker') else 0.9) * soot[..., None]) * ((0.75 if KIND == 'walker' else 0.55) + 0.2 * fine[..., None]) + 0.01   # soot, and dark
        rgb = rgb + rust[..., None] * np.array([0.14, 0.05, 0.014], np.float32) * (1.8 if KIND == 'walker' else 1) * (0.4 + fine[..., None])   # rust bleeding through
        px[..., :3] = np.clip(rgb, 0, 1)
    elif r == 'orm':
        px[..., 1] = np.clip(px[..., 1] * 0.35 + 0.62 + 0.2 * soot, 0, 1)   # rougher
        px[..., 2] = np.clip(px[..., 2] * 0.4, 0, 1)                         # less metal
    nd.image = store(px, f'{KEY.lower()}_wreck_{r}', r == 'base')
# the burn mark's picture: a soft dark patch with ragged edges (alpha), and the flat dark steel of the beams
S = 256; yy, xx = np.mgrid[0:S, 0:S].astype(np.float32); xx = xx / (S - 1) * 2 - 1; yy = yy / (S - 1) * 2 - 1
d = (np.abs(xx) ** 4 + np.abs(yy) ** 4) ** 0.25 if KIND == 'structure' else np.hypot(xx, yy)
rag = vnoise(S, S, 7, SEED + 5) * 0.5 + vnoise(S, S, 25, SEED + 6) * 0.25
alpha = np.clip((0.93 - d - 0.35 * rag + 0.15) * 3.2, 0, 1) ** 1.3 * 0.7
bp = np.zeros((S, S, 4), np.float32); bp[..., 0] = 0.028 + 0.02 * rag; bp[..., 1] = 0.024 + 0.016 * rag; bp[..., 2] = 0.02 + 0.012 * rag; bp[..., 3] = alpha
burn_img = bpy.data.images.new(f'{KEY.lower()}_burn', S, S, alpha=True); burn_img.file_format = 'PNG'; burn_img.pixels.foreach_set(bp.ravel()); burn_img.pack()

def flat_material(name, col, rough, metal):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; return m
mat_steel = flat_material(f'{KEY.lower()}_ruin_steel', (0.030, 0.026, 0.024), 0.8, 0.6)
mat_burn = bpy.data.materials.new(f'{KEY.lower()}_burn'); mat_burn.use_nodes = True
nb = mat_burn.node_tree; bsdf = next(n for n in nb.nodes if n.type == 'BSDF_PRINCIPLED'); ti = nb.nodes.new('ShaderNodeTexImage'); ti.image = burn_img
nb.links.new(ti.outputs['Color'], bsdf.inputs['Base Color']); nb.links.new(ti.outputs['Alpha'], bsdf.inputs['Alpha']); bsdf.inputs['Roughness'].default_value = 1.0; bsdf.inputs['Metallic'].default_value = 0.0
mat_burn.surface_render_method = 'BLENDED'
mat0.use_backface_culling = False; mat_steel.use_backface_culling = False   # a broken shell is seen from inside

# ── 4. the mesh and the nodes ───────────────────────────────────────────────────────────────────────────────────
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
me = bpy.data.meshes.new('HULL'); S_ = hulls
me.from_pydata([tuple(v) for v in S_.V], [], [tuple(f) for f in S_.F]); me.update()
me.uv_layers.new(name='UVMap'); me.uv_layers.active.data.foreach_set('uv', S_.U.reshape(-1).astype(np.float32))
for m in (mat0, mat_steel, mat_burn): me.materials.append(m)
me.polygons.foreach_set('material_index', S_.M.astype(np.int32))
me.update()
scene = bpy.context.scene
hull = bpy.data.objects.new('HULL', me); scene.collection.objects.link(hull)
bpy.context.view_layer.objects.active = hull; hull.select_set(True)
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
root = bpy.data.objects.new(KEY, None); scene.collection.objects.link(root); hull.parent = root
def empty(name, loc):
    e = bpy.data.objects.new(name, None); scene.collection.objects.link(e); e.parent = hull; e.location = loc; return e
empty('SMOKE01', (0.0, 0.0, 0.55 * info['top'])); empty('FIRE01', (0.0, 0.0, 0.35 * info['top']))
FRAME_F = (math.sqrt(0.5), -math.sqrt(0.5), 0.0, 0.0)
root.rotation_mode = 'QUATERNION'; root.rotation_quaternion = FRAME_F
bpy.ops.object.select_all(action='SELECT')
os.makedirs(os.path.dirname(os.path.abspath(DST)), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=DST, export_format='GLB', use_selection=True, export_extras=True, export_yup=False, export_apply=False, export_image_format='AUTO', export_jpeg_quality=88)
log('done', os.path.getsize(DST) // 1024, 'KB', round(time.time() - T0, 1), 's', json.dumps({k: round(v, 2) for k, v in info.items()}))
