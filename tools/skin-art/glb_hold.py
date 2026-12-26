#!/usr/bin/env python3
"""Gives a rigged soldier a weapon to hold: moves its arm joints to where the arms bend, fixes a pack, its hoses and a mask to one bone each, and
poses both hands on the weapon in every clip.

    glb_hold.py <rigged model with clips.glb> <out.glb> <key in soldier-holds.json | spec.json>

Why: the generator's rig and clips are for a bare person. On the Stoker (a flamethrower man in a thick coat) its hand joints lay at the elbows, the
tank on his back was skinned to his head, waist and thighs, and the clips wave two empty hands. bl_unit.py's own fitting puts a weapon into one hand
at one moment of one clip, so the other hand never holds it. Here the clip keeps moving the legs, the hips and the spine; the weapon rides on the
chest, and the arms reach for it (two-bone IK). Writes the model, and next to it <out>.weapon.json {"bone", "matrix"}: where the weapon belongs in
the rest pose, which bl_unit.py takes as WEAPON_HELD. A batch unit asks for it with "hold": true (build_units.py).

The spec (soldier-holds.json). Everything is in the body's frame: metres of the raw model, x forward, y left, z up. The left side is given, the
right one is its mirror image.
  "arm": {"shoulder", "elbow", "wrist", "knuckle", "finger": points; "palm": the middle of the palm; "out": out of the palm; "pole": where the elbow
        points; "zone": {"z", "x", "arm", "trunk", "waist"}: below the height z, what lies outside the line "arm" ([y, z, y, z], seen from the front)
        and in front of x is arm, what lies inside "trunk" is not (above "waist" it goes to the chest, below it to the hips), between them the generator decides}
  "rigid": [{"bone", "box": {"x","y","z"} | "cylinder": {"from","to","r"} | "side": {"xz": [[x, z], ...], "y"}, "soft": 0.015}]
        what is inside follows that bone alone; over "soft" metres outside it the generator's weights take over again. "with": {"bone", "share"}: a second bone
        moves it too ("limp": true: a hose, which holds nobody up, so it may go into the ground), by the same share everywhere, so a hard shoulder plate goes half way with the arm in one piece where the generator's weights crease it like cloth
  "weapon": {"len": length on the raw body, "up", "muzzle": axes of the weapon file; "grip", "support": points of the file (length 1), "grip_up": along
        the pistol grip, "grip_side", "support_drop": from those points to the middle of the palm, metres; "support_turn": [roll, slant] degrees}
  "curl": [knuckle, finger] degrees the fingers close
  "clips": {name: {"grip": the grip relative to the chest joint, "yaw", "pitch": the weapon's (left and up positive), "chest": how far the upper body
        turns, "level": 0..1 how little the weapon tilts with the chest, "head": 0..1 how much of the clip's head movement stays ("follow": true: on the chest and not on the world, for a fall),
        "spine": 0..1 how much the trunk bends over the hips as the clip has it, "ground": "clip" (the soles on the ground on average) | "frame" (his lowest point on it in every frame),
        "stand": {"yaw", "lean", "sweep": degrees, "shake": metres, "seconds": 1.5 or 3} a new firing clip on planted feet instead of the generator's}}"""
import json, math, os, struct, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glbread

SPEC = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'soldier-holds.json'); FPS = 30
BODY = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], float); GLTF = np.linalg.inv(BODY)   # glTF (y up) to the body's frame and back
FINGERS = [f + n for f in ('Pinky', 'Ring', 'Mid', 'Index', 'Thumb') for n in '123']
ARM = ['Upperarm', 'UpperarmTwist01', 'UpperarmTwist02', 'Forearm', 'ForearmTwist01', 'ForearmTwist02', 'ElbowShareBone', 'Hand', *FINGERS]


def unit(v): v = np.asarray(v, float); return v / np.linalg.norm(v)
def smooth(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)


def turn(axis, deg):
    """Rotation matrix about an axis."""
    x, y, z = unit(axis); a = math.radians(deg); c, s = math.cos(a), math.sin(a); K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + s * K + (1 - c) * K @ K


def swing(a, b):
    """The shortest rotation that takes direction a to b."""
    a, b = unit(a), unit(b); v = np.cross(a, b); s, c = np.linalg.norm(v), float(a @ b)
    return np.eye(3) if s < 1e-9 else turn(v, math.degrees(math.atan2(s, c)))


def quat(R):
    """Quaternion x, y, z, w of a rotation matrix."""
    w = math.sqrt(max(0, 1 + R[0, 0] + R[1, 1] + R[2, 2])) / 2; x = math.sqrt(max(0, 1 + R[0, 0] - R[1, 1] - R[2, 2])) / 2
    y = math.sqrt(max(0, 1 - R[0, 0] + R[1, 1] - R[2, 2])) / 2; z = math.sqrt(max(0, 1 - R[0, 0] - R[1, 1] + R[2, 2])) / 2
    q = np.array([math.copysign(x, R[2, 1] - R[1, 2]), math.copysign(y, R[0, 2] - R[2, 0]), math.copysign(z, R[1, 0] - R[0, 1]), w])
    return q / np.linalg.norm(q)


def matrix(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def between(A, B, t):
    """The rotation a share t of the way from A to B."""
    a, b = quat(A), quat(B); d = float(a @ b)
    if d < 0: b, d = -b, -d
    if d > 0.9995: q = a + t * (b - a)
    else: th = math.acos(d); q = (math.sin((1 - t) * th) * a + math.sin(t * th) * b) / math.sin(th)
    return matrix(q / np.linalg.norm(q))


def place(R, p): M = np.eye(4); M[:3, :3] = R; M[:3, 3] = p; return M
def about(R, p): p = np.asarray(p, float); return place(R, p - R @ p)          # a rotation about a point
def at(M, p): return M[:3, :3] @ np.asarray(p, float) + M[:3, 3]
def heading(R): f = R @ np.array([1.0, 0, 0]); return math.degrees(math.atan2(f[1], f[0]))


def elbow(shoulder, wrist, l1, l2, pole):
    """Where the elbow is, bent towards `pole`; and how much of the arm's length the reach takes (over 1: the wrist is out of reach)."""
    d = wrist - shoulder; r = np.linalg.norm(d); u = d / r; use = min(r, 0.999 * (l1 + l2)); a = (l1 * l1 - l2 * l2 + use * use) / (2 * use)
    side = pole - (pole @ u) * u; return shoulder + u * a + unit(side) * math.sqrt(max(0.0, l1 * l1 - a * a)), r / (l1 + l2)


def depth(P, z):
    """How far each point is outside a rigid zone, metres (0 inside it)."""
    if 'box' in z:
        out = np.zeros(len(P))
        for k, i in (('x', 0), ('y', 1), ('z', 2)):
            if k in z['box']: lo, hi = z['box'][k]; out = np.maximum(out, np.maximum(lo - P[:, i], P[:, i] - hi))
        return np.maximum(out, 0)
    if 'cylinder' in z:
        a, b = np.array(z['cylinder']['from'], float), np.array(z['cylinder']['to'], float); u = unit(b - a); h = (P - a) @ u; r = np.linalg.norm(P - a - h[:, None] * u, axis=1)
        return np.maximum(0, np.maximum(r - z['cylinder']['r'], np.maximum(-h, h - np.linalg.norm(b - a))))
    poly = z['side']['xz']; inside = np.zeros(len(P), bool); x, y = P[:, 0], P[:, 2]
    for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]):
        if y0 != y1: inside ^= ((y0 > y) != (y1 > y)) & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
    lo, hi = z['side']['y']; return np.where(inside & (P[:, 1] > lo) & (P[:, 1] < hi), 0.0, 1.0)


def reweight(P, J, W, names, spec):
    """New joints and weights (4 a vertex): the arms by their own length, the rigid zones to their bones."""
    ix = {n: i for i, n in enumerate(names)}; n = len(P); zones = spec.get('rigid', []); D = np.zeros((n, 10 + 2 * len(zones)), np.float32); K = np.zeros(D.shape, np.int64); K[:, :4] = J; D[:, :4] = W; a, z = spec['arm'], spec['arm']['zone']
    K[:, 4] = np.where(P[:, 2] < z['waist'], ix['Pelvis'], ix['Spine02'])
    for side, s in (('L', 1), ('R', -1)):
        q = P * [1, s, 1]; S, E, H, N, F = (np.array(a[k], float) for k in ('shoulder', 'elbow', 'wrist', 'knuckle', 'finger')); low = q[:, 2] < z['z']
        def beyond(line): y0, z0, y1, z1 = line; return low & (q[:, 1] > y0 + (y1 - y0) * (z0 - q[:, 2]) / (z0 - z1)) & (q[:, 0] > z['x'])
        inside, trunk = beyond(z['arm']), low & ~beyond(z['trunk'])
        on = np.isin(K[:, :4], [ix[f'{side}_{b}'] for b in ARM if f'{side}_{b}' in ix]); share = (D[:, :4] * on).sum(1); D[:, :4][on] = 0; D[inside, :5] = 0
        stray = trunk | (q[:, 1] < 0.05); D[:, 4] += np.where(stray, share, 0); share = np.where(inside, 1.0, np.where(stray, 0.0, share))   # an arm's weight on the trunk is the trunk's
        def past(joint, before, after, width): return smooth(((q - joint) @ unit(unit(joint - before) + unit(after - joint))) / width + 0.5)   # 0 before the joint, 1 after it, across the plane that halves the bend
        e = np.where(low, past(E, S, H, a.get('bend', 0.05)), 0); h = past(H, E, N, 0.03) * e; k = past(N, H, F, 0.014) * h; f = past(F, N, 2 * F - N, 0.012) * k; mine = share > 0
        for c, (b, w) in enumerate((('Upperarm', 1 - e), ('Forearm', e - h), ('Hand', h - k), ('Mid1', k - f), ('Mid2', f))): K[mine, 5 + c] = ix[f'{side}_{b}']; D[mine, 5 + c] = (share * w)[mine]
    for c, r in enumerate(zones):
        w = 1 - smooth(depth(P, r) / max(r.get('soft', 0.015), 1e-6)); D *= (1 - w)[:, None].astype(np.float32); two = r.get('with', {'bone': r['bone'], 'share': 0})
        for k, b, share in ((10 + 2 * c, r['bone'], 1 - two['share']), (11 + 2 * c, two['bone'], two['share'])): K[:, k] = ix[b]; D[:, k] = w * share
    for a_ in range(D.shape[1]):   # one weight a joint: Blender keeps only the last of two
        for b_ in range(a_ + 1, D.shape[1]): m = (K[:, a_] == K[:, b_]) & (D[:, b_] > 0); D[m, a_] += D[m, b_]; D[m, b_] = 0
    top = np.argsort(-D, axis=1, kind='stable')[:, :4]; J2 = np.take_along_axis(K, top, 1); W2 = np.take_along_axis(D, top, 1); W2 /= np.maximum(W2.sum(1, keepdims=True), 1e-9); J2[W2 == 0] = 0
    return J2, W2


class Clip:
    """The generator's clips as skinning transforms (rest to posed, body frame) of its own skeleton."""
    def __init__(s, g):
        s.g = g; j = g.json; s.joints = j['skins'][0]['joints']; s.names = [j['nodes'][i]['name'] for i in s.joints]
        I = g.accessor(j['skins'][0]['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float); s.inv = {i: m for i, m in zip(s.joints, I)}; s.tracks = {}
        for a in j['animations']:
            t = {}
            for c in a['channels']:
                sm = a['samplers'][c['sampler']]; t[(c['target']['node'], c['target']['path'])] = (g.accessor(sm['input']).astype(float), g.accessor(sm['output']).astype(float), sm.get('interpolation', 'LINEAR'))
            s.tracks[a['name'].split('|')[-1].split('.')[-1]] = t

    def times(s, name): t = [v[0] for v in s.tracks[name].values()]; lo, hi = min(x[0] for x in t), max(x[-1] for x in t); return lo + np.arange(int(round((hi - lo) * FPS)) + 1) / FPS

    def pose(s, name, t):
        """{joint name: 4x4} at a time of a clip."""
        out, world = {}, {}
        def value(i, path, default):
            v = s.tracks[name].get((i, path))
            if v is None: return np.array(s.g.nodes[i].get(path, default), float)
            T, V, how = v; k = int(np.clip(np.searchsorted(T, t, 'right') - 1, 0, len(T) - 1)); m = min(k + 1, len(T) - 1)
            if how == 'STEP' or m == k: return V[k]
            f = float(np.clip((t - T[k]) / (T[m] - T[k]), 0, 1)); b = -V[m] if path == 'rotation' and V[k] @ V[m] < 0 else V[m]; r = V[k] + f * (b - V[k])
            return r / np.linalg.norm(r) if path == 'rotation' else r
        def of(i):
            if i not in world:
                L = np.eye(4) if 'matrix' not in s.g.nodes[i] else s.g.local(i)
                if 'matrix' not in s.g.nodes[i]: L[:3, :3] = matrix(value(i, 'rotation', [0, 0, 0, 1])) * value(i, 'scale', [1, 1, 1]); L[:3, 3] = value(i, 'translation', [0, 0, 0])
                world[i] = of(s.g.parent[i]) @ L if i in s.g.parent else L
            return world[i]
        for i, n in zip(s.joints, s.names):
            M = BODY @ of(i) @ s.inv[i] @ GLTF; u, _, v = np.linalg.svd(M[:3, :3]); M[:3, :3] = u @ v; out[n] = M   # rigid: a clip's tiny scales go
        return out


class Holder:
    """Poses one frame: the clip's body, the weapon on the chest, both hands on the weapon."""
    def __init__(s, spec, pts):
        s.spec, s.pts, s.chest = spec, pts, np.asarray(pts['Spine02'], float); a, w = spec['arm'], spec['weapon']; mir = np.array([1.0, -1, 1]); s.arm = {}
        for side, m in (('L', np.ones(3)), ('R', mir)):
            p = {k: np.array(a[k], float) * m for k in ('shoulder', 'elbow', 'wrist', 'knuckle', 'finger', 'palm')}; out = unit(np.array(a['out'], float) * m); f = unit(p['finger'] - p['wrist']); f = unit(f - (f @ out) * out)
            p['frame'] = place(np.stack([f, np.cross(out, f) * (1 if side == 'L' else -1), out], 1) if side == 'L' else np.stack([f, -np.cross(out, f), out], 1), p['palm']); p['out'] = out
            p['l1'], p['l2'] = np.linalg.norm(p['elbow'] - p['shoulder']), np.linalg.norm(p['wrist'] - p['elbow']); s.arm[side] = p
        k = w['len']; X, Z = unit(w['muzzle']), unit(w['up']); Y = np.cross(Z, X); g = np.array(w['grip'], float); s.file = np.eye(4); s.file[:3, :3] = k * np.stack([X, Y, Z]); s.file[:3, 3] = -k * np.stack([X, Y, Z]) @ g
        up = np.stack([X, Y, Z]) @ unit(w['grip_up']); up = unit(up * [1, 0, 1]); fwd = np.cross(np.array([0.0, 1, 0]), up); s.hand = {}
        s.hand['R'] = place(np.stack([fwd, up, [0, 1, 0]], 1), [0, -w['grip_side'], 0])   # fingers forward, index up, the palm against its right side
        roll, slant = w.get('support_turn', [0, 0]); r, n = math.radians(roll), None
        out = np.array([0, -math.sin(r), math.cos(r)]); f = np.array([0, -math.cos(r), -math.sin(r)]); f = turn(out, slant) @ f
        s.hand['L'] = place(np.stack([f, np.cross(out, f), out], 1), at(s.file, w['support']) - out * w['support_drop'])   # the palm under it, the fingers across to the far side
        s.rest = s.arm['R']['frame'] @ np.linalg.inv(s.hand['R']) @ s.file; s.reach = {'L': [], 'R': []}

    def frame(s, body, c):
        """body: the clip's transforms, c: the clip's spec. Returns every joint's transform."""
        S = {k: v.copy() for k, v in body.items()}; chest = S['Spine02']; twist = c.get('chest', 0); bend = c.get('spine', 1)
        if bend < 1:   # a stiff coat under a heavy pack: the trunk bends less over the hips than the clip has it
            below = S['Hip']
            for n in ('Waist', 'Spine01', 'Spine02'): R = between(S['Hip'][:3, :3], body[n][:3, :3], bend); S[n] = below = place(R, at(below, s.pts[n]) - R @ s.pts[n])
            chest = S['Spine02']
        if twist:
            z = chest[:3, :3] @ np.array([0, 0, 1.0]); p = at(chest, s.chest)
            for n, k in (('Spine02', 1), ('Spine01', 0.5), ('Waist', 0.2)): S[n] = about(turn(z, k * twist), p) @ S[n]
            chest = S['Spine02']
        C = chest[:3, :3]; S['L_Clavicle'] = chest.copy(); S['R_Clavicle'] = chest.copy()
        H = between(C if c.get('follow') else np.eye(3), body['Head'][:3, :3], c.get('head', 0.35))   # the eyes stay ahead; in a fall they go with the chest
        neck = s.spec.get('neck', [0.056, 0.0, 0.791])
        S['Head'] = place(H, at(chest, neck) - H @ np.array(neck)); M = between(C, H, 0.5)
        for n in ('NeckTwist01', 'NeckTwist02'): S[n] = place(M, at(chest, neck) - M @ np.array(neck))
        for n in ('FacialBone', 'L_Eye', 'R_Eye'): S[n] = S['Head'].copy()
        # the weapon: from the chest, but it tilts less than the chest does
        rel = turn([0, 0, 1], c['yaw'] - twist) @ turn([0, 1, 0], -c['pitch']); flat = turn([0, 0, 1], heading(C)); R = between(C, flat, c.get('level', 0.6)) @ rel
        L = place(R, at(chest, s.chest + np.array(c['grip'], float)))
        if 'sway' in c: L = L @ c['sway']
        left, sh = L @ s.hand['L'], at(chest, s.arm['L']['shoulder']); a = s.arm['L']; reach = 0.97 * (a['l1'] + a['l2']); W = np.linalg.inv(a['frame']); near = min(0.0, at(s.hand['L'], [0, 0, 0])[0] * -0.6)
        for x in np.linspace(0, near, 25):   # out of reach: the hand slides back along the weapon as far as it must
            left = L @ place(np.eye(3), [x, 0, 0]) @ s.hand['L']
            if np.linalg.norm(at(left @ W, a['wrist']) - sh) <= reach: break
        curl = s.spec['curl']
        for side, H_ in (('R', L @ s.hand['R']), ('L', left)):
            p = s.arm[side]; m = 1 if side == 'L' else -1; T = H_ @ np.linalg.inv(p['frame']); wrist = at(T, p['wrist']); sh = at(chest, p['shoulder'])
            pole = C @ (np.array(s.spec['arm'].get('pole', [-0.5, 0.6, -0.8]), float) * [1, m, 1]); e, used = elbow(sh, wrist, p['l1'], p['l2'], pole); s.reach[side].append(used)
            U = swing(C @ (p['elbow'] - p['shoulder']), e - sh) @ C; line = unit(wrist - e); Fo = swing(U @ (p['wrist'] - p['elbow']), line) @ U
            D = T[:3, :3] @ Fo.T; q = quat(D); tw = 2 * math.degrees(math.atan2(q[:3] @ line, q[3])); tw = (tw + 180) % 360 - 180; Fo = turn(line, 0.6 * tw) @ Fo   # the forearm takes most of the hand's roll
            for b in ('Upperarm', 'UpperarmTwist01', 'UpperarmTwist02'): S[f'{side}_{b}'] = place(U, sh - U @ p['shoulder'])
            for b in ('Forearm', 'ForearmTwist01', 'ForearmTwist02', 'ElbowShareBone'): S[f'{side}_{b}'] = place(Fo, e - Fo @ p['elbow'])
            S[f'{side}_Hand'] = T; ax = p['frame'][:3, 1] * m   # curl about the line through the knuckles
            one = T @ about(turn(ax, -curl[0]), p['knuckle']); two = one @ about(turn(ax, -curl[1]), p['finger'])
            for b in FINGERS: S[f'{side}_{b}'] = one if b[-1] == '1' else two
            for b in ('Thumb1', 'Thumb2', 'Thumb3'): S[f'{side}_{b}'] = T
        return S


class Probe:
    """The skinned surface of the new rig, to see where a pose puts it."""
    def __init__(s, g, j, names, limp=()):
        s.names, s.parts, s.limp = names, [], limp
        for m in j['meshes']:
            for p in m['primitives']: s.parts.append((p, g.accessor(p['attributes']['POSITION']).astype(float) @ BODY[:3, :3].T, *s.skin[id(p)]))

    skin = {}   # id(primitive) -> (joints, weights), left here by hold()

    def move(s, f, P, J, W):
        A = np.stack([f[n] for n in s.names])[:, :3].astype(np.float32); out = np.zeros((len(P), 3), np.float32); H = np.c_[P, np.ones(len(P))].astype(np.float32)
        for k in range(4): out += W[:, k:k + 1] * np.einsum('vij,vj->vi', A[J[:, k]], H)
        return out

    def lowest(s, f):
        z = []
        for _, P, J, W in s.parts:
            d = max(1, len(P) // 20000); P, J, W = P[::d], J[::d], W[::d]; firm = np.all([depth(P, q) > 0 for q in s.limp], axis=0) if s.limp else np.ones(len(P), bool)
            if firm.any(): z.append(float(np.percentile(s.move(f, P[firm], J[firm], W[firm])[:, 2], 0.05)))
        return min(z)


def rest_points(spec, names, rest):
    """Where every joint is in the new rest pose: the generator's place, but the arms' own."""
    out = dict(rest); a = spec['arm']
    for side, m in (('L', 1), ('R', -1)):
        p = {k: np.array(a[k], float) * [1, m, 1] for k in ('shoulder', 'elbow', 'wrist', 'knuckle', 'finger')}
        put = {'Upperarm': p['shoulder'], 'UpperarmTwist01': (p['shoulder'] + p['elbow']) / 2, 'UpperarmTwist02': p['elbow'], 'Forearm': p['elbow'], 'ElbowShareBone': p['elbow'],
               'ForearmTwist01': (p['elbow'] + p['wrist']) / 2, 'ForearmTwist02': p['wrist'], 'Hand': p['wrist']}
        for b in FINGERS: put[b] = p['wrist'] if b[:5] == 'Thumb' else p['knuckle'] if b[-1] == '1' else p['finger']
        for b, v in put.items():
            if f'{side}_{b}' in out: out[f'{side}_{b}'] = v
    return out


def stand(d, hip):
    """A clip on planted feet: the whole body turned, braced, the trunk shaken by the weapon. Per frame (time, the legs, the waist, the trunk, how the
    weapon sways in the hands), every motion a whole number of times in 1.5 s: the game loops a 1.5 s piece of a firing clip (content `fireWindow`)."""
    n, shake = int(round(d['seconds'] * FPS)), d.get('shake', 0.0); B = place(turn([0, 0, 1], d['yaw']), [0, 0, 0]); low = at(B, hip)
    if abs(d['seconds'] / 1.5 - round(d['seconds'] / 1.5)) > 1e-6: raise ValueError('a stand must last a multiple of 1.5 seconds')
    for i in range(n + 1):
        a = 2 * math.pi * i / FPS / 1.5; push = np.array([shake * math.sin(a), 0, 0]); lean = turn([0, 1, 0], d.get('lean', 0) + 60 * shake * math.sin(3 * a))
        top = place(np.eye(3), push / 2) @ about(lean, low) @ B; mid = place(np.eye(3), push / 4) @ about(between(np.eye(3), lean, 0.5), low) @ B
        up = shake * math.cos(2 * a); yield i / FPS, B, mid, top, place(turn([0, 0, 1], d.get('sweep', 0) * math.sin(a)) @ turn([0, 1, 0], 40 * up), [0, 0, 0.3 * up])


def hold(src, dst, spec):
    g = glbread.Glb(src); clip = Clip(g); j = g.json; names = clip.names; ix = {n: i for i, n in enumerate(names)}
    rest = {n: (BODY @ np.linalg.inv(clip.inv[i]))[:3, 3] for i, n in zip(clip.joints, names)}; pts = rest_points(spec, names, rest); h = Holder(spec, rest)
    parent = {n: next((names[clip.joints.index(p)] for p in [g.parent.get(i)] if p in clip.joints), None) for i, n in zip(clip.joints, names)}
    blob = bytearray(g.bin[:j['buffers'][0]['byteLength']]); views, acc = j['bufferViews'], j['accessors']
    def add(arr, kind, ctype, target=None, bounds=False):
        while len(blob) % 4: blob.append(0)
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': arr.nbytes, **({'target': target} if target else {})}); blob.extend(arr.tobytes())
        acc.append({'bufferView': len(views) - 1, 'componentType': ctype, 'count': len(arr), 'type': kind, **({'min': np.atleast_1d(arr.min(0)).tolist(), 'max': np.atleast_1d(arr.max(0)).tolist()} if bounds else {})}); return len(acc) - 1
    for m in j['meshes']:
        for p in m['primitives']:
            a = p['attributes']; P = g.accessor(a['POSITION']).astype(float) @ BODY[:3, :3].T; W = g.accessor(a['WEIGHTS_0']); W = W.astype(np.float32) if W.dtype == np.float32 else W.astype(np.float32) / np.iinfo(W.dtype).max
            J2, W2 = reweight(P, g.accessor(a['JOINTS_0']).astype(np.int64), W, names, spec); Probe.skin[id(p)] = (J2, W2.astype(np.float32)); a['JOINTS_0'] = add(J2.astype(np.uint8), 'VEC4', 5121, 34962); a['WEIGHTS_0'] = add(W2.astype(np.float32), 'VEC4', 5126, 34962)
    # the new rest pose: no turned axes and no scales, so a joint's transform is a turn about its point
    B3 = GLTF[:3, :3]; at_rest = {n: B3 @ pts[n] for n in names}; inv = np.stack([place(np.eye(3), -at_rest[n]).T for n in names]).astype(np.float32); j['skins'][0]['inverseBindMatrices'] = add(inv.reshape(-1, 16), 'MAT4', 5126)
    for i, n in zip(clip.joints, names):
        nd = j['nodes'][i]; [nd.pop(k, None) for k in ('rotation', 'scale', 'matrix')]; nd['translation'] = (at_rest[n] - (at_rest[parent[n]] if parent[n] else 0)).tolist()
    j['animations'] = []; report = {}; probe = Probe(g, j, names, [z for z in spec.get('rigid', []) if z.get('limp')])
    for name, c in spec['clips'].items():
        c = dict(c); frames = []; h.reach = {'L': [], 'R': []}
        if 'stand' in c:
            T, legs = [], ('Thigh', 'Calf', 'Knee', 'Foot', 'Toe', 'Hip', 'Pelvis', 'BoneRoot')
            for t, B, mid, top, sway in stand(c['stand'], rest['Hip']):
                T.append(t); c['sway'] = sway; frames.append(h.frame({n: (mid if n == 'Waist' else B if any(k in n for k in legs) else top).copy() for n in names}, c))
        else:
            T = clip.times(name)
            for t in T: frames.append(h.frame(clip.pose(name, t), c))
            T = T - T[0]
        low = np.array([probe.lowest(f) for f in frames]); how = c.get('ground', 'clip')   # the generator's clips sink the soles into the ground
        lift = np.full(len(low), -float(np.mean(low))) if how == 'clip' else -low
        if how == 'frame': k = 2; lift = np.array([lift[max(0, i - k):i + k + 1].max() for i in range(len(lift))]); lift = np.array([lift[max(0, i - k):i + k + 1].mean() for i in range(len(lift))])   # laid on it, frame by frame, with no jolt
        for f, up in zip(frames, lift):
            for n in names: f[n] = place(np.eye(3), [0, 0, up]) @ f[n]
        times = add(np.asarray(T, np.float32), 'SCALAR', 5126, bounds=True); ch, sm = [], []; Mb = GLTF; W = [{n: Mb @ f[n] @ BODY @ place(np.eye(3), at_rest[n]) for n in names} for f in frames]
        for i, n in zip(clip.joints, names):
            local = [np.linalg.inv(w[parent[n]]) @ w[n] if parent[n] else w[n] for w in W]; q = np.stack([quat(m[:3, :3]) for m in local])
            for k in range(1, len(q)):
                if q[k] @ q[k - 1] < 0: q[k] = -q[k]
            for path, arr, kind in (('translation', np.stack([m[:3, 3] for m in local]), 'VEC3'), ('rotation', q, 'VEC4')):
                sm.append({'input': times, 'output': add(arr.astype(np.float32), kind, 5126), 'interpolation': 'LINEAR'}); ch.append({'sampler': len(sm) - 1, 'target': {'node': i, 'path': path}})
        j['animations'].append({'name': name, 'channels': ch, 'samplers': sm}); report[name] = {'frames': len(T), 'reach': {k: round(float(np.max(v)), 3) for k, v in h.reach.items()}}
    while len(blob) % 4: blob.append(0)
    j['buffers'] = [{'byteLength': len(blob)}]; js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
    with open(dst, 'wb') as f: f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(blob)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(blob), b'BIN\0')); f.write(blob)
    held = {'bone': 'R_Hand', 'matrix': h.rest.round(6).tolist()}; json.dump(held, open(dst + '.weapon.json', 'w')); return report


def main():
    src, dst, key = sys.argv[1:4]; spec = json.load(open(key)) if key.endswith('.json') else json.load(open(SPEC))[key]
    for name, r in hold(src, dst, spec).items(): print('HOLD', name, r['frames'], 'frames, reach (share of the arm)', r['reach'])


if __name__ == '__main__': main()
