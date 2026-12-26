#!/usr/bin/env python3
"""Merges an authored part into a built glb, in place: the part's scene becomes a node NAME_MESH under a parent node.

    glb_add_part.py <target.glb> <part.glb> <NAME> [parent=HULL] [--bone BONE]
    glb_add_part.py <target.glb> <part.glb> <NAME> [parent=HULL] --spin x|y|z [--turns N] [--anims <clips.glb> <CLIP>]

For a part that was not in the generator's segmentation (a parachute): its meshes, materials, textures and binary data are appended to the
target and its scene roots hang under a node named `<NAME>_MESH`, the name write_unit_pack.py's "partsWhen" hides. The part is authored in
the model's final (glTF) frame; the new node carries the inverse of the parent's world transform, so it stays there whatever rotation the
build gave the parent. A target that already has `<NAME>_MESH` is refused (rebuild from the unmerged glb).
--bone BONE, for a rigged soldier (Nomad's rocket pack, bl_jetpack.py): the part is authored in the soldier's rest pose, and its meshes are
skinned wholly to that joint of the target's skin, the way bl_unit.py skins a held weapon to the hand, as nodes beside the skinned body, so
every clip carries them. The part's empty nodes (NOZZLE01 ...) become children of the joint and follow it too.
--spin AXIS, for a part that turns (the Gnat's pusher propeller, bl_pusher.py): the part is one mesh whose origin is on its axle, and it gets a
node NAME there with the mesh NAME_MESH under it, the pair bl_unit.py makes for a rotor. AXIS is in the unit's frame (x: fore and aft). --anims
puts the turning into the clip file: the node NAME, and its track in the clip CLIP the file already has, N turns (default 2) in a second.
Pure python (runs under -I): no numpy, no Blender."""
import json, math, struct, sys


def read(path):
    with open(path, 'rb') as f: d = f.read()
    assert d[:4] == b'glTF', path
    jl = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + jl])
    if len(d) < 28 + jl: return j, bytearray()   # no BIN chunk: a part that is only empties (the factory's EXIT01)
    bl = struct.unpack('<I', d[20 + jl:24 + jl])[0]
    return j, bytearray(d[28 + jl:28 + jl + bl])


def write(path, j, b):
    while len(b) % 4: b.append(0)
    j['buffers'][0]['byteLength'] = len(b)
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as f:
        f.write(b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(b)))
        f.write(struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(b)) + b'BIN\x00' + bytes(b))


def local(n):
    """A node's 4x4 matrix as rows."""
    if 'matrix' in n: m = n['matrix']; return [[m[c * 4 + r] for c in range(4)] for r in range(4)]
    s = n.get('scale', [1, 1, 1]); x, y, z, w = n.get('rotation', [0, 0, 0, 1]); t = n.get('translation', [0, 0, 0])
    R = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    return [[R[r][c] * s[c] for c in range(3)] + [t[r]] for r in range(3)] + [[0, 0, 0, 1]]


def mul(a, b): return [[sum(a[r][k] * b[k][c] for k in range(4)) for c in range(4)] for r in range(4)]


def inverse(m):
    """Gauss-Jordan inverse of a 4x4."""
    a = [list(map(float, m[r])) + [float(r == c) for c in range(4)] for r in range(4)]
    for c in range(4):
        p = max(range(c, 4), key=lambda r: abs(a[r][c])); a[c], a[p] = a[p], a[c]
        d = a[c][c]; a[c] = [v / d for v in a[c]]
        for r in range(4):
            if r != c: f = a[r][c]; a[r] = [v - f * w for v, w in zip(a[r], a[c])]
    return [row[4:] for row in a]


def world_of(nodes, i):
    """A node's world matrix (rows), through its parents."""
    up = {c: k for k, n in enumerate(nodes) for c in n.get('children', [])}
    m = local(nodes[i])
    while i in up:
        i = up[i]; m = mul(local(nodes[i]), m)
    return m


def decompose(m, tol=1e-4):
    """A rigid-ish 4x4 (rows) as glTF TRS: (translation, rotation xyzw, scale). Axis scale is the column lengths, a mirror goes on x; shear is
    refused, because TRS cannot hold it."""
    cols = [[m[r][c] for r in range(3)] for c in range(3)]
    s = [math.sqrt(sum(v * v for v in c)) for c in cols]
    assert all(v > 1e-9 for v in s), f'degenerate matrix {m}'
    u = [[v / s[i] for v in cols[i]] for i in range(3)]
    for a in range(3):
        for b in range(a + 1, 3):
            assert abs(sum(x * y for x, y in zip(u[a], u[b]))) < tol, f'shear in matrix {m}: TRS cannot hold it'
    det = (u[0][0] * (u[1][1] * u[2][2] - u[2][1] * u[1][2]) - u[1][0] * (u[0][1] * u[2][2] - u[2][1] * u[0][2])
           + u[2][0] * (u[0][1] * u[1][2] - u[1][1] * u[0][2]))
    if det < 0: s[0] = -s[0]; u[0] = [-v for v in u[0]]
    R = [[u[c][r] for c in range(3)] for r in range(3)]
    tr = R[0][0] + R[1][1] + R[2][2]
    if tr > 0:
        k = math.sqrt(tr + 1) * 2; q = [(R[2][1] - R[1][2]) / k, (R[0][2] - R[2][0]) / k, (R[1][0] - R[0][1]) / k, k / 4]
    elif R[0][0] >= R[1][1] and R[0][0] >= R[2][2]:
        k = math.sqrt(1 + R[0][0] - R[1][1] - R[2][2]) * 2; q = [k / 4, (R[0][1] + R[1][0]) / k, (R[0][2] + R[2][0]) / k, (R[2][1] - R[1][2]) / k]
    elif R[1][1] >= R[2][2]:
        k = math.sqrt(1 + R[1][1] - R[0][0] - R[2][2]) * 2; q = [(R[0][1] + R[1][0]) / k, k / 4, (R[1][2] + R[2][1]) / k, (R[0][2] - R[2][0]) / k]
    else:
        k = math.sqrt(1 + R[2][2] - R[0][0] - R[1][1]) * 2; q = [(R[0][2] + R[2][0]) / k, (R[1][2] + R[2][1]) / k, k / 4, (R[1][0] - R[0][1]) / k]
    return [m[r][3] for r in range(3)], q, s


def set_local(n, m):
    """Places node n at the 4x4 `m` as translation/rotation/scale (the content tooling's poses need TRS nodes, never a matrix)."""
    t, q, s = decompose(m)
    for k in ('matrix', 'translation', 'rotation', 'scale'): n.pop(k, None)
    n['translation'] = t; n['rotation'] = q; n['scale'] = s


def flat(m): return [m[r][c] for c in range(4) for r in range(4)]


def shift_indices(o, key, by):
    """Adds `by` to the `index` of every texture reference inside a material."""
    if isinstance(o, dict):
        for k, v in o.items():
            if k == 'index' and isinstance(v, int): o[k] = v + by
            else: shift_indices(v, key, by)


def append(tj, tb, pj, pb):
    """Appends the part's binary data, buffer views, accessors, images, textures, materials, meshes and nodes to the target's; returns the
    index each list started at (the part's node i is the target's node base['nodes'] + i)."""
    while len(tb) % 4: tb.append(0)
    off = len(tb); tb += pb
    keys = ('bufferViews', 'accessors', 'images', 'samplers', 'textures', 'materials', 'meshes', 'nodes')
    for k in keys: tj.setdefault(k, [])
    base = {k: len(tj[k]) for k in keys}
    for bv in pj.get('bufferViews', []): tj['bufferViews'].append(dict(bv, buffer=0, byteOffset=bv.get('byteOffset', 0) + off))
    for a in pj.get('accessors', []):
        tj['accessors'].append(dict(a, **({'bufferView': a['bufferView'] + base['bufferViews']} if 'bufferView' in a else {})))
    for im in pj.get('images', []):
        tj['images'].append(dict(im, **({'bufferView': im['bufferView'] + base['bufferViews']} if 'bufferView' in im else {})))
    tj['samplers'] += pj.get('samplers', [])
    for t in pj.get('textures', []):
        tj['textures'].append(dict(t, source=t['source'] + base['images'], **({'sampler': t['sampler'] + base['samplers']} if 'sampler' in t else {})))
    for m in pj.get('materials', []):
        m = json.loads(json.dumps(m)); shift_indices(m, 'index', base['textures']); tj['materials'].append(m)
    for m in pj.get('meshes', []):
        m = json.loads(json.dumps(m))
        for p in m['primitives']:
            p['attributes'] = {k: v + base['accessors'] for k, v in p['attributes'].items()}
            if 'indices' in p: p['indices'] += base['accessors']
            if 'material' in p: p['material'] += base['materials']
        tj['meshes'].append(m)
    for n in pj['nodes']:
        n = dict(n)
        if 'matrix' in n: set_local(n, local(n))
        if 'mesh' in n: n['mesh'] += base['meshes']
        if 'children' in n: n['children'] = [c + base['nodes'] for c in n['children']]
        tj['nodes'].append(n)
    return base


def add_part(target, part, name, parent='HULL', bone=None, spin=None):
    tj, tb = read(target); pj, pb = read(part)
    node_name = name + '_MESH'
    if any(n.get('name') == node_name for n in tj['nodes']): raise SystemExit(f'{target} already has {node_name}')
    if bone is not None: return add_skinned(target, tj, tb, pj, pb, name, bone)
    if spin is not None and any(n.get('name') == name for n in tj['nodes']): raise SystemExit(f'{target} already has a node {name}')
    pi = next((i for i, n in enumerate(tj['nodes']) if n.get('name') == parent), None)
    if pi is None: raise SystemExit(f'{target} has no node {parent}')
    inv = inverse(world_of(tj['nodes'], pi))
    base = append(tj, tb, pj, pb)
    roots = [r + base['nodes'] for r in pj['scenes'][pj.get('scene', 0)]['nodes']]
    if len(roots) == 1 and 'mesh' in tj['nodes'][roots[0]] and not tj['nodes'][roots[0]].get('children'):
        # the usual case, one mesh: the node itself is NAME_MESH. The game hides by MESH node name (the engine's sub-objects), not by a parent's.
        n = tj['nodes'][roots[0]]; n['name'] = node_name
        set_local(n, mul(inv, local(n)))
        at = roots[0]
        if spin is not None:   # the axle: a node at the mesh's origin, square to the parent, so its own x, y and z are the unit's
            tj['nodes'].append({'name': name, 'children': [roots[0]], 'translation': n['translation']}); n['translation'] = [0, 0, 0]; at = len(tj['nodes']) - 1
        tj['nodes'][pi].setdefault('children', []).append(at)
    elif spin is not None: raise SystemExit(f'{part}: a spinning part must be one mesh node (its origin is the axle)')
    else:   # several nodes: a holder node of that name (hide the part by naming each of its meshes `<NAME>_MESH...` yourself)
        holder = {'name': node_name, 'children': roots}; set_local(holder, inv); tj['nodes'].append(holder)
        tj['nodes'][pi].setdefault('children', []).append(len(tj['nodes']) - 1)
    write(target, tj, tb)


# ── --spin: turning in a clip ───────────────────────────────────────────────────────────────────────────────────────

SPIN_FRAMES = 31   # one second at 30 a second and the frame that closes it, as unit_geom.py spin_keys lays a rotor's two turns


def add_spin(anims, model, name, axis, clip, turns=2):
    """Gives the clip file `anims` the node `name` (already in `model`, made by add_part's spin) and a track turning it `turns` times about its own
    `axis` in the clip `clip`, which the file must have (the idle of the unit's own rotor): the game is told its clips by bl_unit.py's list."""
    if turns != int(turns) or not 0 < turns < SPIN_FRAMES // 2: raise SystemExit(f'turns {turns}: a whole number, so the clip loops, and under half a turn a frame')
    aj, ab = read(anims); mj, _ = read(model); mn = mj['nodes']; nodes = aj['nodes']
    if any(n.get('name') == name for n in nodes): raise SystemExit(f'{anims} already has a node {name}')
    an = next((a for a in aj.get('animations', []) if a.get('name') == clip), None)
    if an is None: raise SystemExit(f'{anims} has no clip {clip}')
    at = world_of(mn, next(i for i, n in enumerate(mn) if n.get('name') == name))
    up = next((i for i, n in enumerate(nodes) if n.get('name') == 'HULL'), aj['scenes'][aj.get('scene', 0)]['nodes'][0])   # bl_unit.py's clip files hang every node from the root
    n = {'name': name}; set_local(n, mul(inverse(world_of(nodes, up)), at)); n['scale'] = [1, 1, 1]
    nodes.append(n); nodes[up].setdefault('children', []).append(len(nodes) - 1)
    q0 = n['rotation']; k = 'xyz'.index(axis); rot = []
    for f in range(SPIN_FRAMES):
        h = math.pi * turns * f / (SPIN_FRAMES - 1); d = [0.0, 0.0, 0.0, math.cos(h)]; d[k] = math.sin(h)
        x, y, z, w = q0; a, b, c, e = d   # q0 * d: about the node's own axis
        rot.append((w * a + x * e + y * c - z * b, w * b - x * c + y * e + z * a, w * c + x * b - y * a + z * e, w * e - x * a - y * b - z * c))
    times = [(f + 1) / 30 for f in range(SPIN_FRAMES)]
    def accessor(vals, kind, fmt, **more):
        while len(ab) % 4: ab.append(0)
        start = len(ab)
        for v in vals: ab.extend(struct.pack(fmt, *v))
        aj.setdefault('bufferViews', []).append({'buffer': 0, 'byteOffset': start, 'byteLength': len(ab) - start})
        aj.setdefault('accessors', []).append(dict({'bufferView': len(aj['bufferViews']) - 1, 'componentType': 5126, 'count': len(vals), 'type': kind}, **more))
        return len(aj['accessors']) - 1
    ti = accessor([(t,) for t in times], 'SCALAR', '<f', min=[times[0]], max=[times[-1]]); ro = accessor(rot, 'VEC4', '<4f')
    an['samplers'].append({'input': ti, 'output': ro, 'interpolation': 'LINEAR'})
    an['channels'].append({'sampler': len(an['samplers']) - 1, 'target': {'node': len(nodes) - 1, 'path': 'rotation'}})
    write(anims, aj, ab)


# ── --bone: skinned to one joint ────────────────────────────────────────────────────────────────────────────────────

def floats(j, b, ai):
    """(byte offset in b, count, components) of a tightly packed float accessor."""
    a = j['accessors'][ai]; bv = j['bufferViews'][a['bufferView']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    if a['componentType'] != 5126 or bv.get('byteStride', 4 * n) != 4 * n: raise SystemExit(f'accessor {ai}: not tightly packed floats')
    return bv.get('byteOffset', 0) + a.get('byteOffset', 0), a['count'], n


def apply(m, v): return [sum(m[r][c] * v[c] for c in range(3)) + m[r][3] for r in range(3)]


def to_bind_space(pj, pb, to_bind, ji):
    """Moves every part mesh from its rest-pose world place into the skin's bind space, in the part's own buffer, and gives each primitive
    JOINTS_0/WEIGHTS_0 putting all of it on joint ji."""
    users = {}
    for i, n in enumerate(pj['nodes']):
        if 'mesh' in n: users.setdefault(n['mesh'], []).append(i)
    for mi, ns in users.items():
        if len(ns) != 1: raise SystemExit(f'part mesh {mi} is used by {len(ns)} nodes')
        m = mul(to_bind, world_of(pj['nodes'], ns[0]))
        it = inverse(m)   # normals go by the inverse transpose: n' = it^T n
        for p in pj['meshes'][mi]['primitives']:
            at = p['attributes']
            off, cnt, _ = floats(pj, pb, at['POSITION']); lo, hi = [1e30] * 3, [-1e30] * 3
            for k in range(cnt):
                v = apply(m, struct.unpack_from('<3f', pb, off + 12 * k)); struct.pack_into('<3f', pb, off + 12 * k, *v)
                lo = [min(a, b) for a, b in zip(lo, v)]; hi = [max(a, b) for a, b in zip(hi, v)]
            pj['accessors'][at['POSITION']].update(min=lo, max=hi)
            if 'NORMAL' in at:
                off, n_, _ = floats(pj, pb, at['NORMAL'])
                for k in range(n_):
                    v = struct.unpack_from('<3f', pb, off + 12 * k); w = [sum(it[c][r] * v[c] for c in range(3)) for r in range(3)]
                    ln = math.sqrt(sum(x * x for x in w)) or 1.0; struct.pack_into('<3f', pb, off + 12 * k, *(x / ln for x in w))
            at.pop('TANGENT', None)   # an authored part carries no normal map
            small = ji < 256
            for attr, fmt, ctype, data in (('JOINTS_0', '<4B' if small else '<4H', 5121 if small else 5123, (ji, 0, 0, 0)),
                                           ('WEIGHTS_0', '<4f', 5126, (1.0, 0.0, 0.0, 0.0))):
                while len(pb) % 4: pb.append(0)
                start = len(pb); pb += struct.pack(fmt, *data) * cnt
                pj['bufferViews'].append({'buffer': 0, 'byteOffset': start, 'byteLength': len(pb) - start, 'target': 34962})
                pj['accessors'].append({'bufferView': len(pj['bufferViews']) - 1, 'componentType': ctype, 'count': cnt, 'type': 'VEC4'})
                at[attr] = len(pj['accessors']) - 1
    pj['buffers'][0]['byteLength'] = len(pb)


def add_skinned(target, tj, tb, pj, pb, name, bone):
    nodes = tj['nodes']
    jn = next((i for i, n in enumerate(nodes) if n.get('name') == bone), None)
    if jn is None: raise SystemExit(f'{target} has no node {bone}')
    si = next((k for k, sk in enumerate(tj.get('skins', [])) if jn in sk['joints']), None)
    if si is None: raise SystemExit(f'{target}: {bone} is not a joint of any skin')
    taken = {n.get('name') for n in nodes}
    clash = sorted(n['name'] for n in pj['nodes'] if 'mesh' not in n and n.get('name') in taken)
    if clash: raise SystemExit(f'{target} already has {clash}')
    sk = tj['skins'][si]; ji = sk['joints'].index(jn)
    jw = world_of(nodes, jn)
    ibm = [[float(r == c) for c in range(4)] for r in range(4)]
    if 'inverseBindMatrices' in sk:
        off, _, _ = floats(tj, tb, sk['inverseBindMatrices'])
        f = struct.unpack_from('<16f', tb, off + 64 * ji); ibm = [[f[c * 4 + r] for c in range(4)] for r in range(4)]
    to_bind = inverse(mul(jw, ibm))   # a rest-pose world point -> the bind-space point the joint carries there
    pw = {i: world_of(pj['nodes'], i) for i in range(len(pj['nodes']))}
    to_bind_space(pj, pb, to_bind, ji)
    body = next((i for i, n in enumerate(nodes) if n.get('skin') == si and 'mesh' in n), None)   # the skinned body: the part goes beside it
    up = {c: k for k, n in enumerate(nodes) for c in n.get('children', [])}
    holder = nodes[up[body]].setdefault('children', []) if body is not None and body in up else tj['scenes'][tj.get('scene', 0)]['nodes']
    base = append(tj, tb, pj, pb)
    meshes = [i for i, n in enumerate(pj['nodes']) if 'mesh' in n]
    inv_jw = inverse(jw)
    for i, n in enumerate(pj['nodes']):
        t = tj['nodes'][base['nodes'] + i]
        for k in ('translation', 'rotation', 'scale', 'matrix', 'children'): t.pop(k, None)   # every part node is placed afresh below
        if 'mesh' in n:   # skinned: no transform of its own (glTF ignores a skinned node's), beside the body
            t['name'] = f'{name}_MESH' if len(meshes) == 1 else f'{name}_MESH{meshes.index(i) + 1:02d}'; t['skin'] = si
            holder.append(base['nodes'] + i)
        else:             # an empty (a nozzle): rides on the joint, where it was at rest
            set_local(t, mul(inv_jw, pw[i]))
            tj['nodes'][jn].setdefault('children', []).append(base['nodes'] + i)
    write(target, tj, tb)


if __name__ == '__main__':
    args = sys.argv[1:]
    def take(flag, n=1):
        """The n values after `flag`, removed from args; None when it is not given."""
        if flag not in args: return None
        k = args.index(flag); v = args[k + 1:k + 1 + n]; del args[k:k + 1 + n]; return v
    bone, spin, turns, clips = take('--bone'), take('--spin'), take('--turns'), take('--anims', 2)
    if spin and spin[0] not in ('x', 'y', 'z'): raise SystemExit(f'--spin {spin[0]}: x, y or z')
    add_part(args[0], args[1], args[2], args[3] if len(args) > 3 else 'HULL', bone and bone[0], spin and spin[0])
    if clips: add_spin(clips[0], args[0], args[2], spin[0], clips[1], int(turns[0]) if turns else 2)
