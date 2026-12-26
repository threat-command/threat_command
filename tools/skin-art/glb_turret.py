#!/usr/bin/env python3
"""Re-rigs a built tank's turret so it turns as one piece about its own ring, without changing how the model looks at rest.

    glb_turret.py fit   <model.glb> [plot.png]                         # where the turret ring is (a circle fitted to the turret's base), as JSON
    glb_turret.py apply <in.glb> <out.glb> <key> [spec.json]           # one model file (out may equal in)
    glb_turret.py pack  <pack dir> [spec.json] [--only key,key]        # every model of each key in a unit pack, in place: models/<key>.glb, _lod1, _damaged, anims/<key>.glb

The spec (default turret-fixes.json beside this file), per model key:
  "ring": [x, y]        the turret ring's centre in the model frame (W3D: +X forward, +Y left, +Z up, metres), measured once with `fit` on the LOD1 model.
                        `TURRET` moves there (its height stays); its children move back by the same amount, so nothing moves at rest.
  "strays": {"minZ": z, "margin": m}
                        HULL pieces that belong to the turret: every connected piece of the hull mesh lying wholly inside the turret's plan outline (its
                        convex hull, grown by m) and wholly above height z. They move, with their own material and UVs, to the node `TURRET_PARTS` under
                        TURRET, placed so they stay where they were at rest. z sits above the hull deck under the turret, so the deck stays on the hull.
  "mounts": [{"name": "LASER", "at": [x, y, z], "points": {"LASER01": [x, y, z]}, "take": {"min": [x, y, z], "max": [x, y, z]}}]
                        A second pivot under TURRET at `at` (a roof laser that aims by itself), with named points at fixed places on it. `take` moves the
                        turret's pieces wholly inside that box (from TURRET_MESH and TURRET_PARTS) onto it as `<name>_MESH`.
The wreck is left alone: it does not aim, and its turret is already knocked askew by bl_wreck.py.

Safe to repeat: a turret already on its ring does not move, and pieces already moved are no longer on the hull. Images, materials, UVs, normals and
every other node are copied as they are; only node translations, index lists and new nodes and meshes change. Not run under -I: it needs numpy.
"""
import json, os, struct, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = os.path.join(HERE, 'turret-fixes.json')
COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
PARTS = 'TURRET_PARTS'


# ── glb in and out ────────────────────────────────────────────────────────────────────────────────────────────────

def read(path):
    with open(path, 'rb') as f: d = f.read()
    assert d[:4] == b'glTF', path
    jl = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + jl]); bl = struct.unpack('<I', d[20 + jl:24 + jl])[0]
    return j, bytearray(d[28 + jl:28 + jl + bl])


def write(path, j, b):
    while len(b) % 4: b.append(0)
    j['buffers'][0]['byteLength'] = len(b)
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    tmp = path + '.tmp'
    with open(tmp, 'wb') as f:
        f.write(b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(b)))
        f.write(struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(b)) + b'BIN\x00' + bytes(b))
    os.replace(tmp, path)


def accessor(j, b, ai):
    a = j['accessors'][ai]; bv = j['bufferViews'][a['bufferView']]
    n = NCOMP[a['type']]; dt = np.dtype(COMP[a['componentType']])
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride') or n * dt.itemsize
    raw = np.frombuffer(bytes(b[off:off + stride * (a['count'] - 1) + n * dt.itemsize]), np.uint8)
    if stride == n * dt.itemsize: arr = raw.view(dt)
    else: arr = np.lib.stride_tricks.as_strided(raw, (a['count'], n * dt.itemsize), (stride, 1)).copy().reshape(-1).view(dt)
    return arr.reshape(a['count'], n) if n > 1 else arr.copy()


def add_indices(j, b, idx):
    """A new uint32 index accessor (its own buffer view, 4-byte aligned) at the end of the buffer."""
    while len(b) % 4: b.append(0)
    data = np.ascontiguousarray(idx, np.uint32).tobytes()
    j['bufferViews'].append({'buffer': 0, 'byteOffset': len(b), 'byteLength': len(data), 'target': 34963})
    b.extend(data)
    j['accessors'].append({'bufferView': len(j['bufferViews']) - 1, 'componentType': 5125, 'count': int(len(idx)), 'type': 'SCALAR'})
    return len(j['accessors']) - 1


# ── node frames ───────────────────────────────────────────────────────────────────────────────────────────────────

def find(j, name):
    for i, n in enumerate(j['nodes']):
        if n.get('name') == name: return i
    return None


def parent_of(j, i):
    for p, n in enumerate(j['nodes']):
        if i in n.get('children', []): return p
    return None


def plain(n):
    """True when a node is a pure translation: the contract keeps pivot nodes (TURRET, BARREL) and HULL at identity rotation and unit scale."""
    r = n.get('rotation', [0, 0, 0, 1]); s = n.get('scale', [1, 1, 1])
    return 'matrix' not in n and max(abs(r[0]), abs(r[1]), abs(r[2]), abs(abs(r[3]) - 1)) < 1e-6 and max(abs(v - 1) for v in s) < 1e-6


def offset(j, i, stop):
    """Translation from node `stop`'s frame to node i's, through pure-translation nodes (asserted)."""
    t = np.zeros(3)
    while i is not None and i != stop:
        n = j['nodes'][i]; assert plain(n), f"{n.get('name')} is not a pure translation"
        t += n.get('translation', [0, 0, 0]); i = parent_of(j, i)
    assert i == stop, 'not under that node'
    return t


def subtree(j, i):
    out = [i]
    for c in j['nodes'][i].get('children', []): out += subtree(j, c)
    return out


def mesh_points(j, b, node, frame):
    """Every vertex of the meshes in node's subtree, in `frame`'s frame (pure translations only)."""
    pts = []
    for k in subtree(j, node):
        n = j['nodes'][k]
        if 'mesh' not in n: continue
        t = offset(j, k, frame)
        for p in j['meshes'][n['mesh']]['primitives']: pts.append(accessor(j, b, p['attributes']['POSITION']).astype(np.float64) + t)
    return np.concatenate(pts) if pts else np.zeros((0, 3))


def turret_body(j, b):
    """The turret's own vertices (not the barrel's), in HULL's frame."""
    hull, tur, bar = find(j, 'HULL'), find(j, 'TURRET'), find(j, 'BARREL')
    keep = [c for c in j['nodes'][tur].get('children', []) if c != bar]
    return np.concatenate([mesh_points(j, b, c, hull) for c in keep] + [np.zeros((0, 3))])


# ── the ring ──────────────────────────────────────────────────────────────────────────────────────────────────────

def circle3(p):
    (x1, y1), (x2, y2), (x3, y3) = p
    d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2))
    if abs(d) < 1e-9: return None
    s1, s2, s3 = x1 * x1 + y1 * y1, x2 * x2 + y2 * y2, x3 * x3 + y3 * y3
    ux = (s1 * (y2 - y3) + s2 * (y3 - y1) + s3 * (y1 - y2)) / d; uy = (s1 * (x3 - x2) + s2 * (x1 - x3) + s3 * (x2 - x1)) / d
    return ux, uy, float(np.hypot(x1 - ux, y1 - uy))


def fit_ring(body, slab=0.12, tol=0.03, tries=4000, seed=7):
    """The turret ring: a circle fitted (RANSAC, then least squares on its inliers) to the plan of the turret's lowest `slab` of height. A Tripo turret
    has a round base or a round skirt under its armour; its centre is where the turret meets the hull. The radius must be between 30% and 55% of the
    slab's longer side, which rules out a hatch or a sight. Returns centre, radius, the share of slab points on the circle and the slab's box centre."""
    z0, z1 = body[:, 2].min(), body[:, 2].max()
    s = body[body[:, 2] <= z0 + slab * (z1 - z0)][:, :2]
    s = np.unique(np.round(s, 4), axis=0)
    span = s.max(0) - s.min(0); lo, hi = 0.30 * span.max(), 0.55 * span.max()
    rng = np.random.default_rng(seed); best = (0, None)
    for _ in range(tries):
        c = circle3(s[rng.choice(len(s), 3, replace=False)])
        if c is None or not lo <= c[2] <= hi: continue
        n = int((np.abs(np.hypot(s[:, 0] - c[0], s[:, 1] - c[1]) - c[2]) < tol).sum())
        if n > best[0]: best = (n, c)
    if best[1] is None: raise RuntimeError('no ring found')
    cx, cy, r = best[1]
    for _ in range(30):   # algebraic least squares on the points near the circle (x^2 + y^2 = 2ax + 2by + c), twice the RANSAC band so a ring's inner and outer edges both count
        inl = s[np.abs(np.hypot(s[:, 0] - cx, s[:, 1] - cy) - r) < 2 * tol]
        A = np.c_[2 * inl, np.ones(len(inl))]; sol = np.linalg.lstsq(A, (inl ** 2).sum(1), rcond=None)[0]
        moved = np.hypot(sol[0] - cx, sol[1] - cy)
        cx, cy = sol[0], sol[1]; r = float(np.sqrt(sol[2] + cx * cx + cy * cy))
        if moved < 1e-5: break
    inl = np.abs(np.hypot(s[:, 0] - cx, s[:, 1] - cy) - r) < tol
    return {'centre': [round(float(cx), 4), round(float(cy), 4)], 'radius': round(r, 4), 'inliers': round(float(inl.mean()), 3), 'slabPoints': int(len(s)),
            'slabBoxCentre': [round(float((s[:, 0].min() + s[:, 0].max()) / 2), 4), round(float((s[:, 1].min() + s[:, 1].max()) / 2), 4)], 'slab': s, 'onRing': s[inl]}


# ── the edits ─────────────────────────────────────────────────────────────────────────────────────────────────────

def move_pivot(j, node, to_xy, log):
    """Moves a pure-translation pivot in its parent's plane to to_xy; its children move back, so nothing moves at rest."""
    n = j['nodes'][node]; t = np.array(n.get('translation', [0, 0, 0]), float)
    d = np.array([to_xy[0] - t[0], to_xy[1] - t[1], 0.0])
    if np.abs(d).max() < 1e-4: return 0.0
    n['translation'] = (t + d).tolist()
    for c in n.get('children', []):
        cn = j['nodes'][c]; assert 'matrix' not in cn
        cn['translation'] = (np.array(cn.get('translation', [0, 0, 0]), float) - d).tolist()
    log(f"{n['name']} moved {np.round(d[:2], 4).tolist()} m to {np.round(t[:2] + d[:2], 4).tolist()}")
    return float(np.hypot(d[0], d[1]))


def convex(points):
    p = sorted(set(map(tuple, np.round(points, 4))))
    if len(p) < 3: return np.array(p)
    def half(seq):
        h = []
        for q in seq:
            while len(h) >= 2 and (h[-1][0] - h[-2][0]) * (q[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (q[0] - h[-2][0]) <= 0: h.pop()
            h.append(q)
        return h
    lo, up = half(p), half(reversed(p))
    return np.array(lo[:-1] + up[:-1])


def inside(poly, pts, margin):
    """Points inside a counter-clockwise convex polygon grown by `margin`."""
    ok = np.ones(len(pts), bool)
    for a, c in zip(poly, np.roll(poly, -1, axis=0)):
        e = c - a; nrm = np.array([e[1], -e[0]]) / max(np.hypot(*e), 1e-12)   # outward normal of a CCW edge
        ok &= (pts - a) @ nrm <= margin
    return ok


def components(pos, tri):
    """Connected pieces of a triangle list, joining vertices at the same place (a UV seam splits vertices, not the surface)."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    _, weld = np.unique(np.round(pos / 1e-4).astype(np.int64), axis=0, return_inverse=True); weld = weld.ravel()
    t = weld[tri]; n = int(weld.max()) + 1
    g = coo_matrix((np.ones(3 * len(t)), (np.r_[t[:, 0], t[:, 1], t[:, 2]], np.r_[t[:, 1], t[:, 2], t[:, 0]])), shape=(n, n))
    return connected_components(g, directed=False)[1][t[:, 0]]


def take_pieces(j, b, src_node, frame, dst_node, select, log, label):
    """Moves the connected pieces of src_node's mesh that `select(points in frame)` accepts to dst_node's mesh, keeping their place at rest.
    Each source primitive keeps its attributes and material; the moved triangles become a primitive of the destination mesh sharing those attributes."""
    src = j['nodes'][src_node]
    if 'mesh' not in src: return 0
    t_src = offset(j, src_node, frame); t_dst = offset(j, dst_node, frame)
    moved = []
    for p in j['meshes'][src['mesh']]['primitives']:
        if p.get('mode', 4) != 4 or 'indices' not in p: continue
        pos = accessor(j, b, p['attributes']['POSITION']).astype(np.float64)
        tri = accessor(j, b, p['indices']).astype(np.int64).reshape(-1, 3)
        if len(tri) == 0: continue
        lab = components(pos, tri)
        w = pos + t_src
        take = np.zeros(len(tri), bool)
        order = np.argsort(lab, kind='stable'); cuts = np.flatnonzero(np.diff(lab[order])) + 1
        for faces in np.split(order, cuts):
            if select(w[np.unique(tri[faces])]): take[faces] = True
        if not take.any(): continue
        p['indices'] = add_indices(j, b, tri[~take].ravel())
        moved.append({**{k: v for k, v in p.items() if k != 'indices'}, 'indices': add_indices(j, b, tri[take].ravel())})
        log(f"{label}: {int(take.sum())} of {len(tri)} triangles of {src.get('name')} moved")
    if not moved: return 0
    # the destination mesh hangs on a child node carrying t_src - t_dst, so the shared vertices (in the source node's frame) land where they were
    rel = (t_src - t_dst).tolist()
    holder = None
    for c in j['nodes'][dst_node].get('children', []):
        cn = j['nodes'][c]
        if 'mesh' in cn and np.allclose(cn.get('translation', [0, 0, 0]), rel, atol=1e-6) and cn.get('name', '').startswith(label): holder = c
    if holder is None:
        j['meshes'].append({'name': label, 'primitives': []})
        j['nodes'].append({'name': label, 'mesh': len(j['meshes']) - 1, **({'translation': rel} if np.abs(rel).max() > 0 else {})})
        holder = len(j['nodes']) - 1
        j['nodes'][dst_node].setdefault('children', []).append(holder)
    j['meshes'][j['nodes'][holder]['mesh']]['primitives'].extend(moved)
    return sum(len(accessor(j, b, m['indices'])) // 3 for m in moved)


def apply_one(j, b, spec, log=print):
    """Edits one parsed model in place. Returns a summary."""
    hull, tur = find(j, 'HULL'), find(j, 'TURRET')
    if tur is None: raise RuntimeError('no TURRET node')
    out = {'pivotMoved_m': 0.0, 'strayTriangles': 0, 'mounts': []}
    if spec.get('ring'): out['pivotMoved_m'] = round(move_pivot(j, tur, spec['ring'], log), 4)
    if hull is None:   # a clip file (anims/<key>.glb): its TURRET hangs on the root, whose frame is HULL's; only the pivot moves
        return out
    has_mesh = any('mesh' in j['nodes'][k] for k in subtree(j, hull))
    st = spec.get('strays')
    if st and has_mesh:
        body = turret_body(j, b)
        poly = convex(body[:, :2])
        if len(poly) >= 3:
            sel = lambda P: bool(P[:, 2].min() >= st['minZ'] and inside(poly, P[:, :2], st.get('margin', 0.05)).all())
            out['strayTriangles'] = take_pieces(j, b, hull, hull, tur, sel, log, PARTS)
    for m in spec.get('mounts', []):
        node = find(j, m['name'])
        if node is None:
            at = np.array(m['at'], float) - offset(j, tur, hull)
            j['nodes'].append({'name': m['name'], 'translation': at.tolist()})
            node = len(j['nodes']) - 1; j['nodes'][tur].setdefault('children', []).append(node)
            log(f"{m['name']} added under TURRET at {m['at']}")
        for pname, pat in m.get('points', {}).items():
            if find(j, pname) is None:
                j['nodes'].append({'name': pname, 'translation': (np.array(pat, float) - offset(j, node, hull)).tolist()})
                j['nodes'][node].setdefault('children', []).append(len(j['nodes']) - 1)
                log(f"{pname} added under {m['name']} at {pat}")
        moved = 0
        if m.get('take') and has_mesh:
            lo, hi = np.array(m['take']['min'], float), np.array(m['take']['max'], float)
            sel = lambda P: bool((P >= lo).all() and (P <= hi).all())
            for src in [c for c in j['nodes'][tur].get('children', []) if j['nodes'][c].get('name') in ('TURRET_MESH', PARTS)]:
                moved += take_pieces(j, b, src, hull, node, sel, log, m['name'] + '_MESH')
        out['mounts'].append({'name': m['name'], 'triangles': moved})
    return out


def apply_file(src, dst, spec, log=print):
    j, b = read(src)
    r = apply_one(j, b, spec, log)
    write(dst, j, b)
    return r


def load_spec(path=None):
    with open(path or SPEC) as f: return {k: v for k, v in json.load(f).items() if not k.startswith('_')}


def main(argv):
    if not argv: print(__doc__); return 2
    cmd = argv[0]
    if cmd == 'fit':
        j, b = read(argv[1]); body = turret_body(j, b)
        r = fit_ring(body)
        pivot = offset(j, find(j, 'TURRET'), find(j, 'HULL'))
        print(json.dumps({'file': os.path.basename(argv[1]), 'pivot': np.round(pivot, 4).tolist(), **{k: v for k, v in r.items() if k not in ('slab', 'onRing')},
                          'pivotToRing_m': round(float(np.hypot(pivot[0] - r['centre'][0], pivot[1] - r['centre'][1])), 4)}))
        if len(argv) > 2:
            import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
            fig, ax = plt.subplots(figsize=(6, 7))
            ax.scatter(-body[:, 1], body[:, 0], s=0.2, c='#e8a060'); ax.scatter(-r['slab'][:, 1], r['slab'][:, 0], s=0.6, c='#7a3e00'); ax.scatter(-r['onRing'][:, 1], r['onRing'][:, 0], s=1.5, c='#1a9850')
            a = np.linspace(0, 2 * np.pi, 200); ax.plot(-(r['centre'][1] + r['radius'] * np.sin(a)), r['centre'][0] + r['radius'] * np.cos(a), 'g-', lw=1)
            ax.plot([-pivot[1]], [pivot[0]], 'k+', ms=16, mew=3); ax.plot([-r['centre'][1]], [r['centre'][0]], 'g+', ms=16, mew=3)
            ax.set_aspect('equal'); ax.set_title(f"{os.path.basename(argv[1])}: turret plan, base slab (brown), ring (green), pivot (black +)", fontsize=8)
            fig.savefig(argv[2], dpi=110, bbox_inches='tight')
        return 0
    if cmd == 'apply':
        spec = load_spec(argv[4] if len(argv) > 4 else None)[argv[3]]
        print(json.dumps(apply_file(argv[1], argv[2], spec))); return 0
    if cmd == 'pack':
        pack = argv[1]; rest = argv[2:]
        only = None
        if '--only' in rest: i = rest.index('--only'); only = rest[i + 1].split(','); rest = rest[:i] + rest[i + 2:]
        spec = load_spec(rest[0] if rest else None)
        for key, s in spec.items():
            if only and key not in only: continue
            for f in [f'models/{key}.glb', f'models/{key}_lod1.glb', f'models/{key}_damaged.glb', f'anims/{key}.glb']:
                p = os.path.join(pack, f)
                if os.path.exists(p): print(f, json.dumps(apply_file(p, p, s, log=lambda m, f=f: print(f'  {f}: {m}'))))
        return 0
    print(__doc__); return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
