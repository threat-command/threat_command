"""Which texels of a model's colour map lie on the part of the model inside a box: a place on the unit named in metres, not in the texture.

    boxes = [{"x": [-4.6, -4.3], "y": [0.9, 1.6], "z": [0.7, 1.2]}, ...]     # unit space: +X forward, +Y left, +Z up; an axis left out is not limited
    mask = texels_in(path, boxes, image, (width, height))                    # bool (height, width), row 0 at the top: the triangles of the materials that use
                                                                            # colour image `image` whose centre is in a box, grown by `margin` texels of a 4096 map; a soldier is measured as his file stands, arms out

For the colour tests that cannot tell two things apart: a bus's amber tail lamps are the team paint's orange, and a cab whose hidden inside the generator painted
the lamps' green. "keep_out" in a batch unit's "team_remask" (glb_teammask.py) and "emissive_pale" (glb_emissive.py). lamplight() below says how strongly lamps standing on the unit light
each texel, for a room inside a hull ("lit" in "emissive_pale"). numpy and PIL only."""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from glbread import Glb


def in_boxes(c, boxes):
    """Which points (N,3) of unit space are in at least one box."""
    hit = np.zeros(len(c), bool)
    for b in boxes:
        unknown = set(b) - set('xyz')
        if unknown: raise ValueError(f'box {b}: an axis is x, y or z')
        k = np.ones(len(c), bool)
        for a, (lo, hi) in b.items(): v = c[:, 'xyz'.index(a)]; k &= (v >= lo) & (v <= hi)
        hit |= k
    return hit


def stood(g, i, prim):
    """(N,3) glTF world positions of node i's primitive as the file stands: a soldier's skinned mesh is posed by its joints (its own node's transform does not count)."""
    P = np.c_[g.accessor(prim['attributes']['POSITION']).astype(np.float64), np.ones(len(g.accessor(prim['attributes']['POSITION'])))]; n = g.nodes[i]
    if 'skin' not in n: return (P @ g.world(i).T)[:, :3]
    s = g.json['skins'][n['skin']]; M = np.stack([g.world(k) for k in s['joints']]) @ g.accessor(s['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)
    J, W = g.accessor(prim['attributes']['JOINTS_0']).astype(np.int64), g.accessor(prim['attributes']['WEIGHTS_0']).astype(np.float64)
    return np.einsum('nk,nkij,nj->ni', W / np.maximum(W.sum(1), 1e-12)[:, None], M[J], P)[:, :3]


def texels_in(path, boxes, image, size, margin=6):
    g = path if isinstance(path, Glb) else Glb(path); j = g.json; w, h = size; im = Image.new('L', (w, h)); dr = ImageDraw.Draw(im)
    def source(mi):
        t = (j['materials'][mi].get('pbrMetallicRoughness') or {}).get('baseColorTexture') if mi is not None else None
        return None if t is None else j['textures'][t['index']]['source']
    for i, n in enumerate(g.nodes):
        if 'mesh' not in n: continue
        for p in j['meshes'][n['mesh']]['primitives']:
            if source(p.get('material')) != image or 'TEXCOORD_0' not in p['attributes']: continue
            Y = stood(g, i, p); uv = g.accessor(p['attributes']['TEXCOORD_0']).astype(np.float64)
            T = g.accessor(p['indices']).astype(np.int64).reshape(-1, 3) if 'indices' in p else np.arange(len(Y)).reshape(-1, 3)
            c = np.c_[Y[:, 0], -Y[:, 2], Y[:, 1]][T].mean(1)   # glTF's Y up to the unit's Z up
            for t in uv[T[in_boxes(c, boxes)]] * (w, h): dr.polygon([tuple(q) for q in t], fill=255)
    m = max(0, round(margin * w / 4096))
    return np.asarray(im.filter(ImageFilter.MaxFilter(2 * m + 1)) if m else im) > 0


def lamplight(path, boxes, image, size, lamps, margin=6):
    """float (height, width): how strongly small lamps at `lamps` [[x, y, z], ...] (unit space, metres) light each texel of the surfaces inside `boxes`: the cosine
    to each lamp over 1 + distance squared, added up. A surface that faces no lamp gets nothing, so a hull's outer skin stays dark when a box holds the room behind it. No shadows."""
    g = path if isinstance(path, Glb) else Glb(path); j = g.json; w, h = size; out = np.zeros((h, w), np.float32)
    turn = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)   # glTF's Y up to the unit's Z up
    for i, n in enumerate(g.nodes):
        if 'mesh' not in n or 'skin' in n: continue
        R = turn @ g.world(i)[:3, :3]; at = turn @ g.world(i)[:3, 3]
        for p in j['meshes'][n['mesh']]['primitives']:
            t = (j['materials'][p['material']].get('pbrMetallicRoughness') or {}).get('baseColorTexture') if p.get('material') is not None else None
            if t is None or j['textures'][t['index']]['source'] != image or 'TEXCOORD_0' not in p['attributes']: continue
            P = g.accessor(p['attributes']['POSITION']).astype(np.float64) @ R.T + at; uv = g.accessor(p['attributes']['TEXCOORD_0']).astype(np.float64) * (w, h)
            T = g.accessor(p['indices']).astype(np.int64).reshape(-1, 3) if 'indices' in p else np.arange(len(P)).reshape(-1, 3)
            T = T[in_boxes(P[T].mean(1), boxes)]; flat = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
            N = np.zeros_like(P); [np.add.at(N, T[:, c], flat) for c in range(3)]   # smooth normals: a flat one per triangle would show every facet
            N = g.accessor(p['attributes']['NORMAL']).astype(np.float64) @ R.T if 'NORMAL' in p['attributes'] else N
            N /= np.maximum(np.linalg.norm(N, axis=1), 1e-12)[:, None]; L = np.zeros(len(P))
            for lamp in lamps: d = np.array(lamp, float) - P; q = np.linalg.norm(d, axis=1); L += np.maximum((N * d).sum(1) / np.maximum(q, 1e-6), 0) / (1 + q * q)
            for t in T:   # each triangle's texels, with the light at its corners blended across it
                a, b, c = uv[t]; x0, y0 = np.maximum(np.floor(uv[t].min(0) - 0.5).astype(int), 0); x1, y1 = np.minimum(np.ceil(uv[t].max(0) + 0.5).astype(int), (w - 1, h - 1))
                e, f = b - a, c - a; area = e[0] * f[1] - e[1] * f[0]
                if abs(area) < 1e-9 or x1 < x0 or y1 < y0: continue
                X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5 - a[0], np.arange(y0, y1 + 1) + 0.5 - a[1])
                u, v = (X * f[1] - Y * f[0]) / area, (e[0] * Y - e[1] * X) / area; edge = 0.75 / max(1.0, abs(area) ** 0.5)
                inside = (u >= -edge) & (v >= -edge) & (u + v <= 1 + edge); view = out[y0:y1 + 1, x0:x1 + 1]
                view[inside] = np.maximum(view[inside], np.clip(L[t[0]] * (1 - u - v) + L[t[1]] * u + L[t[2]] * v, 0, None)[inside])
    m = max(0, round(margin * w / 4096)); grown = out
    for _ in range(m):   # past the seams of the paint, one texel at a time, so a filtered texture does not fade there
        q = np.pad(grown, 1); near = np.max([q[1 + dy:h + 1 + dy, 1 + dx:w + 1 + dx] for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1))], axis=0); grown = np.where(grown > 0, grown, near)
    return grown
