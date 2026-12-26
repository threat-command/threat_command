#!/usr/bin/env python3
"""Lengthens a model's stem by repeating a slice of it, in place, without scaling the model (the solar tower: 2050-objectives-build.md).

    glb_stretch.py probe <glb> [MESH_NODE=HULL]
    glb_stretch.py stretch <glb> <za> <zb> <copies> [MESH_NODE=HULL]

Works in the mesh node's own frame, whose +Z is up (the built model's frame-F root carries the -90 degree X turn). The triangles that start
inside the slice [za, zb) are copied `copies` times, each one slice higher; every triangle that starts at or above zb, and every child node
of the mesh node (ARRAY, FIRE01, SMOKE01 ...), moves up by copies * (zb - za). Nothing below za moves, so the pad and its ground plane stay
exactly as built. Pick a slice where the stem's section is the same at both ends (`probe` prints the radius by height). The copied
triangles keep their UVs, so the stem's texture repeats rather than stretching. Needs numpy."""
import json, sys
import numpy as np
from glb_add_part import read, write

DT = {5126: np.float32, 5123: np.uint16, 5125: np.uint32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def get(j, b, i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]; dt = np.dtype(DT[a['componentType']]); n = NC[a['type']]
    o = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride', 0)
    assert stride in (0, n * dt.itemsize), 'interleaved buffers are not handled'
    return np.frombuffer(bytes(b[o:o + a['count'] * n * dt.itemsize]), dt).reshape(a['count'], n).copy()


def put(j, b, arr, ctype, atype, target, minmax=False):
    """Appends arr as a new bufferView + accessor; returns the accessor index."""
    while len(b) % 4: b.append(0)
    data = np.ascontiguousarray(arr.astype(DT[ctype])).tobytes()
    j['bufferViews'].append({'buffer': 0, 'byteOffset': len(b), 'byteLength': len(data), 'target': target}); b.extend(data)
    acc = {'bufferView': len(j['bufferViews']) - 1, 'componentType': ctype, 'count': int(arr.shape[0]), 'type': atype}
    if minmax: acc['min'] = [float(x) for x in arr.min(0)]; acc['max'] = [float(x) for x in arr.max(0)]
    j['accessors'].append(acc)
    return len(j['accessors']) - 1


def node(j, name):
    return next(n for n in j['nodes'] if n.get('name') == name)


def probe(path, name='HULL'):
    j, b = read(path); n = node(j, name)
    for prim in j['meshes'][n['mesh']]['primitives']:
        P = get(j, b, prim['attributes']['POSITION']); z = P[:, 2]; r = np.hypot(P[:, 0], P[:, 1])
        print('z', round(float(z.min()), 3), round(float(z.max()), 3), 'verts', len(P))
        for z0 in np.arange(z.min(), z.max(), 0.25):
            s = (z >= z0) & (z < z0 + 0.25)
            if s.any(): print(f'{z0:6.2f} {int(s.sum()):6d}  r50 {np.percentile(r[s], 50):5.2f}  r95 {np.percentile(r[s], 95):5.2f}')


def stretch(path, za, zb, copies, name='HULL'):
    j, b = read(path); n = node(j, name); L = zb - za; dz = copies * L
    for prim in j['meshes'][n['mesh']]['primitives']:
        att = prim['attributes']; P = get(j, b, att['POSITION']); idx = get(j, b, prim['indices']).reshape(-1, 3)
        tmin = P[idx, 2].min(1)
        base, mid, top = idx[tmin < za], idx[(tmin >= za) & (tmin < zb)], idx[tmin >= zb]
        names = sorted(att)
        cols = {k: get(j, b, att[k]) for k in names}
        out = {k: [] for k in names}; tris = []; count = 0

        def emit(t, shift):
            nonlocal count
            used = np.unique(t); remap = np.full(len(P), -1, np.int64); remap[used] = np.arange(len(used)) + count
            for k in names:
                v = cols[k][used].copy()
                if k == 'POSITION': v[:, 2] += shift
                out[k].append(v)
            tris.append(remap[t]); count += len(used)
        emit(np.concatenate([base, mid]), 0.0)
        for c in range(1, copies + 1): emit(mid, c * L)
        emit(top, dz)
        for k in names:
            a = j['accessors'][att[k]]
            att[k] = put(j, b, np.concatenate(out[k]), a['componentType'], a['type'], 34962, minmax=(k == 'POSITION'))
        I = np.concatenate(tris).reshape(-1)
        prim['indices'] = put(j, b, I, 5125 if count > 65535 else 5123, 'SCALAR', 34963)
        print(f'{name}: {len(idx)} -> {len(I) // 3} triangles; slice {za}..{zb} x{copies}; top up {dz:.3f}')
    for c in n.get('children', []):
        t = j['nodes'][c].setdefault('translation', [0, 0, 0]); t[2] += dz
    write(path, *compact(j, b))


def compact(j, b):
    """Drops the buffer views nothing uses any more, so a rewritten file does not carry the old data."""
    used ={a['bufferView'] for a in j['accessors']} | {i['bufferView'] for i in j.get('images', []) if 'bufferView' in i}
    keep = [i for i in range(len(j['bufferViews'])) if i in used]; remap = {o: k for k, o in enumerate(keep)}
    nb = bytearray(); views = []
    for i in keep:
        v = dict(j['bufferViews'][i]); o = v.get('byteOffset', 0)
        while len(nb) % 4: nb.append(0)
        chunk = b[o:o + v['byteLength']]; v['byteOffset'] = len(nb); nb.extend(chunk); views.append(v)
    j['bufferViews'] = views
    for a in j['accessors']: a['bufferView'] = remap[a['bufferView']]
    for im in j.get('images', []):
        if 'bufferView' in im: im['bufferView'] = remap[im['bufferView']]
    return j, nb


if __name__ == '__main__':
    a = sys.argv[1:]
    if a[0] == 'probe': probe(a[1], *(a[2:3] or ['HULL']))
    else: stretch(a[1], float(a[2]), float(a[3]), int(a[4]), *(a[5:6] or ['HULL']))
