#!/usr/bin/env python3
"""Moves whole pieces of a built model without a rebuild: a longer gun barrel, a linkage posed another way. Vertices move and nothing else does: the
maps, the UVs, the triangles and the skeleton's names stay, so it works the same on every LOD, the damaged model and the slumped wreck.

    glb_reshape.py apply <key> <in.glb> <out.glb>      # the entry <key> of shape-fixes.json

shape-fixes.json, per model key (metres, in the mesh node's own frame: +X forward, +Y left, +Z up):
  "lengthen": [{"mesh": "BARREL_MESH", "from": x0, "to": x1, "add": d}]
        the stretch x0..x1 of a tube of one thickness becomes d longer; everything ahead of it moves forward by d, and so do the nodes ahead of it
        (MUZZLE01) under the same joint. Pick a plain stretch: its texture stretches with it.
  "aside": [{"mesh": "HULL", "from": x0, "to": x1, "add": d}]
        a tail the generator set to one side of the keel, brought back: nothing moves at x0, everything at x1 and beyond it moves d sideways (+Y left), and
        the skin between bends over smoothly. Marker nodes stay (give an exhaust where the tail ends up). Done before "pieces".
  "pieces": [{"mesh": "HULL", "name": "...", "side": [y0, y1], "in": [[x, z], ...], "moves": [...]}]
        the vertices whose |y| is in `side` (so both sides of the machine) and whose (x, z) is inside the polygon `in` make the moves, in order:
        {"turn": degrees, "about": [x, z], "from": r0, "full": r1}  a turn about the Y axis, nose up for a positive angle; with `from` and `full`
                                                              it grows from nothing at r0 from the pin to all of it at r1, so the root stays joined
        {"slide": [dx, dz]}, with "along": [[x0, z0], [x1, z1]] growing from nothing at the first point to all of it at the second: a hose whose one end
                                                              stays on its bracket while the other goes with the part it feeds
        {"flatten": x}                                        everything ahead of x comes back to it: a prong the model should not have, pressed into its mount
        Every move works on where the vertex is by then, `along` too. A vertex belongs to the first piece that holds it.
  "points": [{"name": "MUZZLE01", "under": "ARM", "at": [x, y, z], "aim": [x, y, z]}]
        a marker node in its parent's frame, its +X along `aim` (default forward), added or put there: the generator gives none to a gun that is no BARREL.
build_units.py runs it after a build for every key in shape-fixes.json. Safe to repeat: the file remembers what was done to it, and a changed entry
needs a rebuilt model."""
import hashlib, json, math, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path: sys.path.insert(0, HERE)
from glb_add_part import read, write

SPEC = os.path.join(HERE, 'shape-fixes.json')


def load_spec(): return {k: v for k, v in json.load(open(SPEC)).items() if not k.startswith('_')}


def inside(poly, x, z):
    """Which points (x, z) are inside the polygon (even-odd rule)."""
    hit = np.zeros(len(x), bool); p = np.asarray(poly, float)
    for (x0, z0), (x1, z1) in zip(p, np.roll(p, -1, 0)):
        if z0 == z1: continue
        hit ^= ((z0 > z) != (z1 > z)) & (x < (x1 - x0) * (z - z0) / (z1 - z0) + x0)
    return hit


def lengthen(P, op):
    """The points after `op`: spread over from..to, moved by `add` ahead of it."""
    P = P.copy(); P[:, 0] += op['add'] * np.clip((P[:, 0] - op['from']) / (op['to'] - op['from']), 0, 1); return P


def aside(P, N, op):
    """(points, normals) after `op`: moved sideways by a smooth step of x, `add` at `to` and beyond."""
    P = P.astype(np.float64).copy(); run = op['to'] - op['from']; t = np.clip((P[:, 0] - op['from']) / run, 0, 1); P[:, 1] += op['add'] * t * t * (3 - 2 * t)
    if N is not None:
        N = N.astype(np.float64).copy(); N[:, 0] -= op['add'] * 6 * t * (1 - t) / run * N[:, 1]; N /= np.linalg.norm(N, axis=1, keepdims=True)
    return P, N


def move_pieces(P, N, pieces):
    """(points, normals, how many vertices each piece took) after the pieces' moves."""
    P, N = P.astype(np.float64).copy(), None if N is None else N.astype(np.float64).copy(); free = np.ones(len(P), bool); counts = []
    side, x, z = np.abs(P[:, 1]), P[:, 0].copy(), P[:, 2].copy()
    for p in pieces:
        k = np.where(free & (side >= p['side'][0]) & (side < p['side'][1]) & inside(p['in'], x, z))[0]; free[k] = False; counts.append(len(k))
        for m in p['moves']:
            if 'flatten' in m: P[k, 0] = np.minimum(P[k, 0], m['flatten']); continue
            if 'slide' in m:
                w = 1.0
                if 'along' in m:
                    a, b_ = (np.asarray(q, float) for q in m['along']); w = np.clip(((P[k][:, [0, 2]] - a) @ (b_ - a)) / ((b_ - a) @ (b_ - a)), 0, 1); w = w * w * (3 - 2 * w)
                P[k, 0] += m['slide'][0] * w; P[k, 2] += m['slide'][1] * w; continue
            dx, dz = P[k, 0] - m['about'][0], P[k, 2] - m['about'][1]; a = np.full(len(k), math.radians(m['turn']))
            if 'full' in m: a *= np.clip((np.hypot(dx, dz) - m.get('from', 0)) / (m['full'] - m.get('from', 0)), 0, 1)
            c, s = np.cos(a), np.sin(a); P[k, 0] = m['about'][0] + c * dx - s * dz; P[k, 2] = m['about'][1] + s * dx + c * dz
            if N is not None: nx, nz = N[k, 0].copy(), N[k, 2].copy(); N[k, 0] = c * nx - s * nz; N[k, 2] = s * nx + c * nz
    return P, N, counts


def apply(j, b, spec):
    """Reshapes the document `j` with its binary chunk `b` (a bytearray) in place; returns log lines. A file without a mesh the entry names (a clip
    file) only has its nodes moved."""
    if not (spec.get('lengthen') or spec.get('aside') or spec.get('pieces') or spec.get('points')): return ['nothing to do']
    stamp = hashlib.sha256(json.dumps(spec, sort_keys=True).encode()).hexdigest()[:12]; was = j['asset'].get('extras', {}).get('shape')
    if was == stamp: return ['already done']
    if was: raise RuntimeError('this model was reshaped by another version of its entry: rebuild it first')
    nodes = j['nodes']; at = {n.get('name'): i for i, n in enumerate(nodes)}; lines = []

    def array(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        if a['componentType'] != 5126 or a['type'] != 'VEC3' or v.get('byteStride', 12) != 12: raise RuntimeError('positions and normals must be packed floats')
        return np.frombuffer(b, np.float32, a['count'] * 3, o).reshape(-1, 3).copy(), a, o

    def edit(name, change):
        if name not in at or 'mesh' not in nodes[at[name]]: return
        for prim in j['meshes'][nodes[at[name]]['mesh']]['primitives']:
            if 'TANGENT' in prim['attributes']: raise RuntimeError('tangents would be left behind')
            P, a, o = array(prim['attributes']['POSITION']); n = prim['attributes'].get('NORMAL'); N, _, on = array(n) if n is not None else (None, None, 0)
            P2, N2 = change(P, N); P2 = P2.astype(np.float32); b[o:o + P2.nbytes] = P2.tobytes(); a['min'], a['max'] = P2.min(0).tolist(), P2.max(0).tolist()
            if N2 is not None: N2 = N2.astype(np.float32); b[on:on + N2.nbytes] = N2.tobytes()

    for op in spec.get('lengthen', []):
        joint = op['mesh'].removesuffix('_MESH')
        if joint not in at: raise RuntimeError(f'no node {joint}')
        edit(op['mesh'], lambda P, N: (lengthen(P, op), None)); ahead = []
        for c in nodes[at[joint]].get('children', []):
            t = nodes[c].get('translation')
            if t and t[0] >= op['to'] and nodes[c]['name'] != op['mesh']: t[0] += op['add']; ahead.append(nodes[c]['name'])
        lines.append(f"{op['mesh']} {op['add']} m longer, with {', '.join(ahead) or 'no node'}")
    for op in spec.get('aside', []):
        edit(op['mesh'], lambda P, N: aside(P, N, op)); lines.append(f"{op['mesh']} {op['add']} m aside from {op['from']} to {op['to']}")
    for name in dict.fromkeys(p['mesh'] for p in spec.get('pieces', [])):
        mine = [p for p in spec['pieces'] if p['mesh'] == name]
        def change(P, N):
            P2, N2, counts = move_pieces(P, N, mine)
            for p, n in zip(mine, counts):
                if not n: raise RuntimeError(f"no vertex of {name} is in the piece {p['name']}")
            lines.append(f"{name}: " + ', '.join(f"{p['name']} {n}" for p, n in zip(mine, counts))); return P2, N2
        edit(name, change)
    for p in spec.get('points', []):
        d = np.asarray(p.get('aim', [1, 0, 0]), float); d = d / np.linalg.norm(d); q = np.array([0.0, -d[2], d[1], 1 + d[0]]) if d[0] > -0.999999 else np.array([0.0, 0, 1, 0]); q = q / np.linalg.norm(q)   # the shortest turn from +X
        if p['under'] not in at: raise RuntimeError(f"no node {p['under']} for {p['name']}")
        if p['name'] not in at: nodes.append({'name': p['name']}); at[p['name']] = len(nodes) - 1; nodes[at[p['under']]].setdefault('children', []).append(at[p['name']])
        nodes[at[p['name']]].update(translation=[float(v) for v in p['at']], rotation=[round(float(v), 8) for v in q]); lines.append(f"{p['name']} on {p['under']} at {p['at']}")
    j['asset'].setdefault('extras', {})['shape'] = stamp
    return lines


def apply_file(src, dst, spec):
    j, b = read(src); b = bytearray(b); lines = apply(j, b, spec); write(dst, j, b); return lines


if __name__ == '__main__':
    if len(sys.argv) != 5 or sys.argv[1] != 'apply': sys.exit(__doc__)
    print('\n'.join(apply_file(sys.argv[3], sys.argv[4], load_spec()[sys.argv[2]])))
