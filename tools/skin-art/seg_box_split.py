#!/usr/bin/env python3
"""Moves the triangles of one Tripo segmentation part that lie inside a box into a new part of their own (numpy, no Blender, no Tripo task).

For a part the segmentation fused into the hull (the Rookery's two front deck hatches and its gun pod, 2026-12-13): every triangle of
part FROM whose centroid lies inside the box becomes part NEW. Coordinates are Blender's frame after glTF import (Z up: x, -z_gltf, y_gltf),
the frame bl_partsheet.py's parts.txt prints, in the segmentation's own model units.

    seg_box_split.py <seg-model.glb> <out.glb> --box NEW:x0,x1,y0,y1,z0,z1 [--box NEW:cx,cy,r,z0,z1 (a disc)] [--from 0] [--probe]
    seg_box_split.py <seg-model.glb> <out.glb> --plan leg-cuts.json:<key> [--probe]

--probe prints, per box, how many triangles fall inside and their centroid range, and writes nothing.
--plan cuts parts as seen from the side, for a leg the segmentation left in one piece that has to bend at its knee, hock and ankle:
    {"<key>": [{"from": 1, "plane": "yz", "steps": [{"to": 21, "disc": [u, v, radius]}, {"disc": [u, v, r]}, {"to": 22, "poly": [[u, v], ...]}]}]}
A triangle goes to the first step its centroid lies in; a step without "to" keeps it in the part, and so does no step at all. Cut a joint as a disc
round its pin: the edge is then a circle about the axis it turns on, and no gap opens when it bends.
The output keeps every part as node tripo_part_<n> (positions and triangles only, world transforms applied): bl_unit.py reads only
the part boundaries from a segmentation, never its placeholder textures.
"""
import argparse, json, struct, sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glbread import Glb


def parts_of(g):
    """{part number: (positions (N,3) in Blender's frame, triangles (T,3))}."""
    out = {}
    for i, n in enumerate(g.nodes):
        if 'mesh' not in n: continue
        t = n.get('name', '').split('_')[-1].split('.')[0]
        if not t.isdigit(): continue
        P, T, _, _ = g.mesh(i)
        W = np.c_[P, np.ones(len(P))] @ g.world(i).T
        out[int(t)] = (np.c_[W[:, 0], -W[:, 2], W[:, 1]], T)
    return out


def split(parts, src, new, box):
    """box: x0, x1, y0, y1, z0, z1; or a disc (an upright cylinder, a fan in a wing): cx, cy, r, z0, z1."""
    P, T = parts[src]
    c = P[T].mean(1)
    if len(box) == 5:
        cx, cy, r, z0, z1 = box
        m = (np.hypot(c[:, 0] - cx, c[:, 1] - cy) <= r) & (c[:, 2] >= z0) & (c[:, 2] <= z1)
    else:
        x0, x1, y0, y1, z0, z1 = box
        m = (c[:, 0] >= x0) & (c[:, 0] <= x1) & (c[:, 1] >= y0) & (c[:, 1] <= y1) & (c[:, 2] >= z0) & (c[:, 2] <= z1)
    parts[src] = (P, T[~m]); parts[new] = (P, T[m])
    return int(m.sum()), (c[m].min(0).round(3).tolist(), c[m].max(0).round(3).tolist()) if m.any() else None


def plan_labels(c, cut):
    """The part number each centroid (N,3) of part `from` ends up in, by the first step of `cut` that holds it."""
    i, k = ('xyz'.index(a) for a in cut.get('plane', 'yz')); u, v = c[:, i], c[:, k]
    lab = np.full(len(c), cut['from'], np.int64); free = np.ones(len(c), bool)
    for s in cut['steps']:
        if 'disc' in s: hit = np.hypot(u - s['disc'][0], v - s['disc'][1]) <= s['disc'][2]
        else:   # even-odd rule
            hit = np.zeros(len(c), bool); p = np.asarray(s['poly'], float)
            for (u0, v0), (u1, v1) in zip(p, np.roll(p, -1, 0)):
                if v0 != v1: hit ^= ((v0 > v) != (v1 > v)) & (u < (u1 - u0) * (v - v0) / (v1 - v0) + u0)
        hit &= free; lab[hit] = s.get('to', cut['from']); free &= ~hit
    return lab


def cut_plan(parts, cuts):
    """Makes every cut of a plan; returns {new part: how many triangles it got}."""
    made = {}
    for cut in cuts:
        P, T = parts[cut['from']]; lab = plan_labels(P[T].mean(1), cut)
        for n in {s['to'] for s in cut['steps'] if 'to' in s}:
            if n in parts: raise SystemExit(f'part {n} already exists')
            if not (lab == n).any(): raise SystemExit(f"no triangle of part {cut['from']} is in the steps for part {n}")
        for n in np.unique(lab).tolist(): parts[n] = (P, T[lab == n]); made[n] = int((lab == n).sum())
    return made


def write(parts, path):
    js = {'asset': {'version': '2.0', 'generator': 'seg_box_split.py'}, 'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [],
          'accessors': [], 'bufferViews': [], 'buffers': []}
    blob = bytearray()
    def add(arr, target, kind, ctype):
        off = len(blob); blob.extend(arr.tobytes())
        while len(blob) % 4: blob.append(0)
        js['bufferViews'].append({'buffer': 0, 'byteOffset': off, 'byteLength': arr.nbytes, 'target': target})
        a = {'bufferView': len(js['bufferViews']) - 1, 'componentType': ctype, 'count': len(arr), 'type': kind}
        if kind == 'VEC3': a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        js['accessors'].append(a); return len(js['accessors']) - 1
    for k in sorted(parts):
        P, T = parts[k]
        if len(T) == 0: continue
        used = np.unique(T); remap = np.full(len(P), -1, np.int64); remap[used] = np.arange(len(used))
        G = P[used]; G = np.c_[G[:, 0], G[:, 2], -G[:, 1]].astype(np.float32)   # back to glTF's Y-up
        pa = add(G, 34962, 'VEC3', 5126); ia = add(remap[T].astype(np.uint32).reshape(-1), 34963, 'SCALAR', 5125)
        js['meshes'].append({'name': f'tripo_mesh_{k}', 'primitives': [{'attributes': {'POSITION': pa}, 'indices': ia}]})
        js['nodes'].append({'name': f'tripo_part_{k}', 'mesh': len(js['meshes']) - 1}); js['scenes'][0]['nodes'].append(len(js['nodes']) - 1)
    js['buffers'].append({'byteLength': len(blob)})
    j = json.dumps(js, separators=(',', ':')).encode()
    while len(j) % 4: j += b' '
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(blob)))
        f.write(struct.pack('<II', len(j), 0x4E4F534A)); f.write(j)
        f.write(struct.pack('<II', len(blob), 0x004E4942)); f.write(bytes(blob))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('src'); ap.add_argument('out')
    ap.add_argument('--plan', help='<plan.json>:<key>, see above')
    ap.add_argument('--box', action='append', default=[], help='NEW:x0,x1,y0,y1,z0,z1, or NEW:cx,cy,r,z0,z1 for a disc')
    ap.add_argument('--from', dest='src_part', type=int, default=0)
    ap.add_argument('--probe', action='store_true')
    a = ap.parse_args()
    if not a.box and not a.plan: ap.error('give --box or --plan')
    parts = parts_of(Glb(a.src))
    if a.plan:
        f, key = a.plan.rsplit(':', 1)
        for n, k in cut_plan(parts, json.load(open(f))[key]).items(): print(f'SPLIT part {n}: {k} triangles')
    for b in a.box:
        new, coords = b.split(':'); new = int(new); box = [float(v) for v in coords.split(',')]
        if new in parts: sys.exit(f'part {new} already exists')
        n, rng = split(parts, a.src_part, new, box)
        print(f'SPLIT part {new}: {n} triangles of part {a.src_part}, centroids {rng}')
    if not a.probe: write(parts, a.out); print('SPLIT wrote', a.out)


if __name__ == '__main__':
    main()
