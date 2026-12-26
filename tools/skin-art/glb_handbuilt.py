#!/usr/bin/env python3
"""The files a game unit needs, from a hand-built model: no decimation, no rebake, so the model keeps the look it was approved with.

    glb_handbuilt.py <spec.json> <source.glb> <out dir> [--only lod0,lod1,damaged,wreck,anims]

bl_unit.py is made for generated meshes: it cuts them down and bakes them onto new UVs. A hand-built model (the Cinder and the Decree, 2026-12-21) comes
already light enough for the game (under bl_unit.py's 80,000 triangles at game zoom), with named nodes, clean UVs and its own maps, so here the geometry,
the normals and the UVs are carried over as they are and only what the game needs is made (docs/formats/unit-asset-contract.md):

    models/<key>.glb            the close-up model: the source's maps, their gutters filled so mips never pull the atlas background into an edge
    models/<key>_lod1.glb       the game-zoom model: the same mesh, maps at `lod1Texture` (2048)
    models/<key>_damaged.glb    that model with burns laid over its surface in model space, so a burn runs across panels and not per UV island
    models/<key>_wreck.glb      an aircraft: bl_wreck.py on the game-zoom model (Blender); a walker: collapsed on its folded legs, charred (made here)
    textures/<key>_hull[_lod1]_team.png  the team-paint masks (team_mask.py, `mask` in the spec narrows the hue)
    anims/<key>.glb             a walker's <key>.walk (`walk` in the spec): both feet planted on the ground through their stance, solved by leg IK

The source is glTF Y-up with +X forward; the output is frame F (the root <KEY> carries -90 degrees about X; +X forward, +Y left, +Z up below it).

Spec (tools/skin-art/handbuilt/<key>.json):
    key, kind ("aircraft" | "walker"), sha256 (of the source), shift [x, y, z] (puts the origin under the middle of the footprint), parent {node: new parent}, merge {node: [static nodes joined into it]},
    rename {old: new}, points {name: {"at": [x, y, z] | "<node>", "along": [x, y, z], "in": node}}   unit space, frame F axes, metres
    axis {node: child}: turns the node so its +X runs from it to that child (a gun mount: the engine recoils a barrel along its parent's X)
    nozzles: see lit_nozzles; finish: see finished; mask: team_mask options; emissiveStrength; lod1Texture; damage {"seed", "spots": [[x, y, z, radius], ...]}; walk: see walk_clip; wreck: see walker_wreck
"""
import hashlib, io, json, math, os, struct, subprocess, sys, time
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import team_mask as tmk
from glbread import Glb

Image.MAX_IMAGE_PIXELS = None
BLENDER = os.environ.get('BLENDER', '/Applications/Blender.app/Contents/MacOS/Blender')
UP = np.array([[1.0, 0, 0], [0, 0, -1], [0, 1, 0]])   # glTF Y-up to frame F axes: (x, y, z) -> (x, -z, y)
FRAME_F = [-0.70710678, 0.0, 0.0, 0.70710678]


# ── quaternions, [x, y, z, w] ──────────────────────────────────────────────────────────────────────────────────────
def q_axis(axis, ang):
    a = np.asarray(axis, float); a = a / np.linalg.norm(a); s = math.sin(ang / 2)
    return np.array([a[0] * s, a[1] * s, a[2] * s, math.cos(ang / 2)])

def q_mul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return np.array([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz])

def q_inv(q): return np.array([-q[0], -q[1], -q[2], q[3]])

def q_mat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])

def q_from_x(d):
    """The shortest turn that takes +X onto `d`."""
    d = np.asarray(d, float); d = d / np.linalg.norm(d); c = float(d[0])
    if c < -0.999999: return np.array([0.0, 0.0, 1.0, 0.0])
    axis = np.cross([1.0, 0, 0], d); q = np.array([axis[0], axis[1], axis[2], 1 + c]); return q / np.linalg.norm(q)


# ── the model ──────────────────────────────────────────────────────────────────────────────────────────────────────
class Node:
    """A node in frame F axes: t and q are local, mesh is None or a dict of arrays (pos, nor, tan, uv, idx) in the node's own space."""
    def __init__(s, name, parent=None, t=(0, 0, 0), q=(0, 0, 0, 1), mesh=None):
        s.name, s.parent, s.t, s.q, s.mesh = name, parent, np.asarray(t, float), np.asarray(q, float), mesh

class Model:
    def __init__(s, key): s.key, s.nodes = key, {}
    def add(s, n): s.nodes[n.name] = n; return n
    def world(s, name):
        """(rotation 3x3, translation) of a node in unit space (the root's own frame-F turn left out)."""
        R, t = np.eye(3), np.zeros(3)
        while name is not None and name in s.nodes:
            n = s.nodes[name]; M = q_mat(n.q); t = M @ t + n.t; R = M @ R; name = n.parent
        return R, t
    def corners(s, name):
        n = s.nodes[name]; R, t = s.world(name); return n.mesh['pos'] @ R.T + t
    def all_corners(s): return np.concatenate([s.corners(k) for k, n in s.nodes.items() if n.mesh])

def read_source(path, key):
    g = Glb(path); m = Model(key); root = g.node(key.upper())
    for i, n in enumerate(g.nodes):
        if i == root: continue
        p = g.parent.get(i); q = np.array(n.get('rotation', [0, 0, 0, 1]), float); v = UP @ q[:3]
        mesh = None
        if 'mesh' in n:
            pr = g.json['meshes'][n['mesh']]['primitives']; assert len(pr) == 1, f'{n["name"]}: one primitive a mesh is expected'
            at = pr[0]['attributes']; mesh = {k: g.accessor(at[a]).astype(np.float64) for k, a in (('pos', 'POSITION'), ('nor', 'NORMAL'), ('tan', 'TANGENT'), ('uv', 'TEXCOORD_0'))}
            mesh['idx'] = g.accessor(pr[0]['indices']).astype(np.int64)
            for k in ('pos', 'nor'): mesh[k] = mesh[k] @ UP.T
            mesh['tan'] = np.concatenate([mesh['tan'][:, :3] @ UP.T, mesh['tan'][:, 3:]], 1)
        m.add(Node(n['name'], None if p == root or p is None else g.nodes[p]['name'], UP @ np.array(n.get('translation', [0, 0, 0]), float), [*v, q[3]], mesh))
    j = g.json; mat = j['materials'][0]; images = {}
    def img(ref):
        im = j['images'][j['textures'][ref['index']]['source']]; bv = j['bufferViews'][im['bufferView']]; o = bv.get('byteOffset', 0)
        return Image.open(io.BytesIO(bytes(g.bin[o:o + bv['byteLength']]))).convert('RGB')
    pbr = mat['pbrMetallicRoughness']
    images['base'] = img(pbr['baseColorTexture']); images['orm'] = img(pbr['metallicRoughnessTexture']); images['normal'] = img(mat['normalTexture'])
    if 'emissiveTexture' in mat: images['emissive'] = img(mat['emissiveTexture'])
    strength = mat.get('extensions', {}).get('KHR_materials_emissive_strength', {}).get('emissiveStrength', 1.0)
    return m, images, {'emissiveStrength': strength, 'occlusion': 'occlusionTexture' in mat}

def moved(mesh, R, t):
    out = dict(mesh); out['pos'] = mesh['pos'] @ R.T + t; out['nor'] = mesh['nor'] @ R.T
    out['tan'] = np.concatenate([mesh['tan'][:, :3] @ R.T, mesh['tan'][:, 3:]], 1); return out

def joined(meshes):
    off, idx = 0, []
    for m in meshes: idx.append(m['idx'] + off); off += len(m['pos'])
    return {**{k: np.concatenate([m[k] for m in meshes]) for k in ('pos', 'nor', 'tan', 'uv')}, 'idx': np.concatenate(idx)}

def subdivided(mesh, longest):
    """The mesh with every edge over `longest` metres halved until none is left. An edge is cut the same way in both triangles that share it, so no crack opens;
    a hand-built panel is two triangles, and a wreck's bends and ragged breaks need points to happen at."""
    V = np.concatenate([mesh[k] for k in ('pos', 'nor', 'tan', 'uv')], 1); F = mesh['idx'].reshape(-1, 3)
    while True:
        P = V[:, :3]; cut = np.stack([np.linalg.norm(P[F[:, (k + 1) % 3]] - P[F[:, k]], axis=1) > longest for k in range(3)], 1); n = cut.sum(1)
        if not n.any(): break
        done = [F[n == 0]]; E = np.sort(np.concatenate([F[:, [k, (k + 1) % 3]][cut[:, k]] for k in range(3)]), 1)
        U = np.unique(E, axis=0); base = len(V); V = np.concatenate([V, (V[U[:, 0]] + V[U[:, 1]]) / 2]); code = U[:, 0] * base + U[:, 1]
        mid = lambda a, b: base + np.searchsorted(code, np.minimum(a, b) * base + np.maximum(a, b))
        for k in range(3):   # turned so the cut edges come first
            a, b, c = F[:, k], F[:, (k + 1) % 3], F[:, (k + 2) % 3]; c0, c1, c2 = cut[:, k], cut[:, (k + 1) % 3], cut[:, (k + 2) % 3]
            one = (n == 1) & c0; m = mid(a[one], b[one]); done += [np.stack([a[one], m, c[one]], 1), np.stack([m, b[one], c[one]], 1)]
            two = (n == 2) & c0 & c1; m, q = mid(a[two], b[two]), mid(b[two], c[two]); done += [np.stack([m, b[two], q], 1), np.stack([a[two], m, q], 1), np.stack([a[two], q, c[two]], 1)]
        t = n == 3; a, b, c = F[t].T; ab, bc, ca = mid(a, b), mid(b, c), mid(c, a); done += [np.stack(x, 1) for x in ((a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca))]
        F = np.concatenate(done)
    for lo_, hi_ in ((3, 6), (6, 9)): V[:, lo_:hi_] /= np.maximum(np.linalg.norm(V[:, lo_:hi_], axis=1, keepdims=True), 1e-9)
    return {'pos': V[:, :3], 'nor': V[:, 3:6], 'tan': V[:, 6:10], 'uv': V[:, 10:12], 'idx': F.ravel()}

def reparent(model, name, parent):
    """Moves a node (with its subtree) under another one without moving it in the unit."""
    R, t = model.world(name); Rp, tp = model.world(parent) if parent else (np.eye(3), np.zeros(3))
    n = model.nodes[name]; n.parent = parent; n.t = Rp.T @ (t - tp); n.q = q_of(Rp.T @ R)

def q_of(M):
    w = math.sqrt(max(0.0, 1 + M[0, 0] + M[1, 1] + M[2, 2])) / 2
    if w > 1e-4: return np.array([(M[2, 1] - M[1, 2]) / (4 * w), (M[0, 2] - M[2, 0]) / (4 * w), (M[1, 0] - M[0, 1]) / (4 * w), w])
    e, v = np.linalg.eigh((M + M.T) / 2); a = v[:, 2]; return np.array([*a, 0.0])

def rig(model, spec):
    """The spec's node changes: parents, joined static parts, axes, names and points."""
    for n in model.nodes.values():
        if n.parent is None: n.t = n.t + np.array(spec.get('shift', [0, 0, 0]), float)
    for name, parent in spec.get('parent', {}).items(): reparent(model, name, parent)
    for into, names in spec.get('merge', {}).items():
        Ri, ti = model.world(into); parts = [model.nodes[into].mesh] if model.nodes[into].mesh else []
        for n in names:
            R, t = model.world(n); parts.append(moved(model.nodes[n].mesh, Ri.T @ R, Ri.T @ (t - ti))); model.nodes[n].mesh = None
            if not any(k.parent == n for k in model.nodes.values()): del model.nodes[n]   # a node with children stays as their pivot
        model.nodes[into].mesh = joined(parts)
    for name, child in spec.get('axis', {}).items():
        R, t = model.world(name); d = R.T @ (model.world(child)[1] - t); turn = q_from_x(d); M = q_mat(turn)
        n = model.nodes[name]; n.q = q_mul(n.q, turn)
        if n.mesh: n.mesh = moved(n.mesh, M.T, np.zeros(3))
        for k in model.nodes.values():
            if k.parent == name: k.t = M.T @ k.t; k.q = q_mul(q_inv(turn), k.q)
    for old, new in spec.get('rename', {}).items():
        n = model.nodes.pop(old); n.name = new; model.nodes[new] = n
        for k in model.nodes.values():
            if k.parent == old: k.parent = new
    pts = model.all_corners(); z = pts[:, 2]
    points = {'SMOKE01': {'at': [0.0, 0.0, float(np.percentile(z, 95))]}, 'FIRE01': {'at': [float(pts[:, 0].mean()), 0.0, float(np.percentile(z, 70))]}, **spec.get('points', {})}
    for name, p in points.items():
        at = model.world(p['at'])[1] if isinstance(p.get('at'), str) else model.world(name)[1] if 'at' not in p else np.array(p['at'], float)
        parent = p.get('in', model.nodes[name].parent if name in model.nodes else 'HULL') or 'HULL'
        R, t = model.world(parent); q = q_from_x(R.T @ np.array(p['along'], float)) if 'along' in p else np.array([0, 0, 0, 1.0])
        model.nodes.pop(name, None); model.add(Node(name, parent, R.T @ (at - t), q))


# ── maps ───────────────────────────────────────────────────────────────────────────────────────────────────────────
def surface_map(model, size):
    """Where each texel lies on the unit: (size, size, 3) positions in unit space and the texels an island covers. Row 0 is the image's top (glTF v = 0)."""
    pos = np.zeros((size, size, 3), np.float32); cov = np.zeros((size, size), bool)
    for name, n in model.nodes.items():
        if not n.mesh: continue
        P = model.corners(name)[n.mesh['idx']].reshape(-1, 3, 3); U = n.mesh['uv'][n.mesh['idx']].reshape(-1, 3, 2) * size
        for tri, p in zip(U, P):
            x0, y0 = np.maximum(np.floor(tri.min(0)).astype(int) - 1, 0); x1, y1 = np.minimum(np.ceil(tri.max(0)).astype(int) + 1, size)
            if x1 <= x0 or y1 <= y0: continue
            (ax, ay), (bx, by), (cx, cy) = tri; den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(den) < 1e-9: continue
            gx = np.arange(x0, x1) + 0.5; gy = (np.arange(y0, y1) + 0.5)[:, None]
            l1 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) / den; l2 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / den; l3 = 1 - l1 - l2
            hit = (l1 >= -0.02) & (l2 >= -0.02) & (l3 >= -0.02)
            if not hit.any(): continue
            cov[y0:y1, x0:x1] |= hit
            pos[y0:y1, x0:x1][hit] = (l1[..., None] * p[0] + l2[..., None] * p[1] + l3[..., None] * p[2])[hit]
    return pos, cov

def halved(a, w):
    """Half the size, each texel the weighted mean of its four (a: H, W, C; w: H, W)."""
    h, k = w.shape[0] // 2, w.shape[1] // 2; W = w.reshape(h, 2, k, 2).sum((1, 3))
    A = (a * w[..., None]).reshape(h, 2, k, 2, -1).sum((1, 3)); return A / np.maximum(W, 1e-6)[..., None], W / 4

def filled(a, cov):
    """The gutters between the islands take the colour of the nearest islands (push-pull), so no mip level pulls the atlas background into an edge."""
    levels = [(a.astype(np.float32), cov.astype(np.float32))]
    while levels[-1][1].shape[0] > 1: levels.append(halved(*levels[-1]))
    up = levels[-1][0]
    for x, w in reversed(levels[:-1]):
        b = np.repeat(np.repeat(up, 2, 0), 2, 1); k = np.clip(w, 0, 1)[..., None]; up = x * k + b * (1 - k)
    return up

def resized(a, cov, size):
    w = cov.astype(np.float32); a = a.astype(np.float32)
    while a.shape[0] > size: a, w = halved(a, w)
    return filled(a, w)

def as_float(im): return np.asarray(im, np.float32) / 255
def as_image(a): return Image.fromarray(np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8), 'RGB')

def noise3(p, scale, seed):
    """Smooth value noise in 0..1 over positions (N, 3) with cells of `scale` metres."""
    r = np.random.default_rng(seed); n = 32; g = r.random((n, n, n)).astype(np.float32); q = p / scale + 1000.0
    i = np.floor(q).astype(np.int64); f = (q - i).astype(np.float32); f = f * f * (3 - 2 * f); out = np.zeros(len(p), np.float32)
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = np.abs(1 - dx - f[:, 0]) * np.abs(1 - dy - f[:, 1]) * np.abs(1 - dz - f[:, 2])
                out += w * g[(i[:, 0] + dx) % n, (i[:, 1] + dy) % n, (i[:, 2] + dz) % n]
    return out

def fbm(p, scale, seed, octaves=4):
    s, a, out = 0.0, 1.0, 0.0
    for k in range(octaves): out = out + a * noise3(p, scale / 2 ** k, seed + k); s += a; a *= 0.55
    return out / s

def step(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t)

def lit_nozzles(maps, pos, cov, model, d):
    """A burning jet nozzle: a hot ring round the plug, dying to dark red at the liner, cut by the flame holder's spokes. A flat glowing disc round a black plug reads as an eye from
    the game's camera. `d`: {"at": [exhaust points], "radius": of the hot disc, "depth": [near, far] metres inside the point, "plug": its share of the radius, "spokes": how many}."""
    for name in d['at']:
        R, t = model.world(name); q = (pos - t) @ R; r = np.hypot(q[..., 1], q[..., 2]) / d['radius']; near, far = d['depth']
        hit = cov & (r < 1) & (-q[..., 0] > near) & (-q[..., 0] < far); u = r[hit]; ang = np.arctan2(q[..., 2], q[..., 1])[hit]
        ring = step(u, d.get('plug', 0.3) * 0.8, 0.5) * (1 - step(u, 0.5, 0.98)); spoke = 1 - 0.75 * (1 - step(np.abs(np.sin(ang * d.get('spokes', 10) / 2)), 0.10, 0.34)) * step(u, 0.2, 0.4)
        heat = (ring * spoke)[:, None]; low, mid, hot = np.array([0.30, 0.05, 0.01]), np.array([0.95, 0.42, 0.03]), np.array([1.0, 0.76, 0.22])
        maps['emissive'][hit] = np.where(heat < 0.5, low + (mid - low) * heat * 2, mid + (hot - mid) * (heat * 2 - 1)); maps['base'][hit] = 0.06

def finished(maps, mask, d):
    """The paint made duller or darker, so a wide flat plate does not flash white when it lies square to the game's sun (a studio render has no such sun): `d` multiplies the maps by "roughness",
    "metal" and "base" (one factor or three, on linear light); the team paint (`mask`, 0..1) takes the factor "team" instead of "base", so it still stands out. The emissive map is left alone."""
    out = dict(maps); o = maps['orm'].copy(); o[..., 1] = np.clip(o[..., 1] * d.get('roughness', 1), 0, 1); o[..., 2] = np.clip(o[..., 2] * d.get('metal', 1), 0, 1); out['orm'] = o
    k = np.ones(3, np.float32) * np.array(d.get('base', 1), np.float32); c = maps['base']; lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    lin = lin * (k + (d.get('team', 1) - k) * np.clip(mask, 0, 1)[..., None]); out['base'] = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.maximum(lin, 1e-9) ** (1 / 2.4) - 0.055).astype(np.float32)
    return out

def burnt(maps, pos, cov, d, extent):
    """The damaged look on the unit's surface: hits (soot around a burnt core, bare metal at its rim), smoke stains between them, a dulled finish and part of the
    lights out. `d`: {"seed", "spots": [[x, y, z, radius], ...], "trail": the way the smoke blew,
    "embers": 0..1, "lights": the share of the light left on}."""
    P = pos[cov]; seed = d.get('seed', 7); L = float(max(extent)); big = fbm(P, 0.16 * L, seed); mid = fbm(P, 0.07 * L, seed + 5); fine = fbm(P, 0.03 * L, seed + 11)
    heat = np.zeros(len(P), np.float32); stain = np.zeros(len(P), np.float32); trail = np.array(d.get('trail', [-1, 0, 0]), float)
    for x, y, z, r in d['spots']:
        v = P - np.array([x, y, z]); dist = np.linalg.norm(v, axis=1) / r
        heat = np.maximum(heat, 1 - step(dist + 1.3 * (mid - 0.5) + 0.6 * (fine - 0.5), 0.25, 1.05))
        t = (v @ trail) / (3.2 * r); side = np.linalg.norm(v - np.outer(v @ trail, trail), axis=1) / (r * (0.45 + 0.75 * np.clip(t, 0, 1)))   # the smoke it trailed
        stain = np.maximum(stain, step(t, -0.05, 0.10) * (1 - step(t, 0.25, 1.0)) * (1 - step(side + 0.9 * (mid - 0.5), 0.35, 1.0)))
    soot = np.clip(0.95 * step(heat, 0.10, 0.75) + 0.70 * stain + 0.45 * step(big, 0.52, 0.80), 0, 1); core = step(heat, 0.62, 0.95)
    rim = np.clip(step(heat, 0.18, 0.34) * (1 - step(heat, 0.42, 0.62)), 0, 1) * step(fine, 0.46, 0.60)
    out = {k: v.copy() for k, v in maps.items()}
    c = maps['base'][cov]; lum = c.mean(1, keepdims=True); c = lum + (c - lum) * (1 - 0.55 * soot[:, None])
    c = c * (1 - 0.80 * soot[:, None]) + 0.012; c = c * (1 - rim[:, None]) + rim[:, None] * (np.array([0.42, 0.33, 0.26]) * (0.6 + 0.8 * fine[:, None]))
    out['base'][cov] = np.clip(c, 0, 1)
    o = maps['orm'][cov].copy(); o[:, 1] = np.clip(o[:, 1] + 0.35 * soot - 0.10 * rim, 0, 1); o[:, 2] = np.clip(o[:, 2] * (1 - 0.7 * soot) + 0.5 * rim, 0, 1); out['orm'][cov] = o
    if 'emissive' in maps:
        e = maps['emissive'][cov] * (1 - step(soot, 0.35, 0.7))[:, None]
        keep = noise3(P, 0.05 * L, seed + 31) < d.get('lights', 0.6); e = e * np.where(keep, 1.0, 0.04)[:, None]
        vein = 1 - np.clip(np.abs(fbm(P, 0.035 * L, seed + 41, 3) - 0.5) * 26, 0, 1)
        e = e + (core * vein * d.get('embers', 0.3))[:, None] * np.array([1.0, 0.27, 0.04]); out['emissive'][cov] = np.clip(e, 0, 1)
    return {k: filled(v, cov) for k, v in out.items()}

def charred(maps, pos, cov, extent, seed):
    """The wreck's finish: grey paint, soot, rust bleeding through, no light."""
    P = pos[cov]; L = float(max(extent)); soot = np.clip((fbm(P, 0.22 * L, seed) - 0.30) * 2.4, 0, 1); fine = fbm(P, 0.03 * L, seed + 9); rust = step(fbm(P, 0.12 * L, seed + 19), 0.56, 0.72) * (1 - 0.6 * soot)
    out = {k: v.copy() for k, v in maps.items() if k != 'emissive'}
    c = maps['base'][cov]; lum = c.mean(1, keepdims=True); c = lum + (c - lum) * 0.28; c = c * (1 - 0.88 * soot[:, None]) * (0.55 + 0.35 * fine[:, None]) + 0.012
    out['base'][cov] = np.clip(c + rust[:, None] * np.array([0.15, 0.055, 0.016]) * (0.4 + fine[:, None]), 0, 1)
    o = maps['orm'][cov].copy(); o[:, 1] = np.clip(o[:, 1] * 0.35 + 0.62 + 0.2 * soot, 0, 1); o[:, 2] *= 0.4; out['orm'][cov] = o
    return {k: filled(v, cov) for k, v in out.items()}


# ── walkers ────────────────────────────────────────────────────────────────────────────────────────────────────────
def r_x(a): c, s = math.cos(a), math.sin(a); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def r_y(a): c, s = math.cos(a), math.sin(a); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def r_z(a): c, s = math.cos(a), math.sin(a); return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])

class Leg:
    """Hip, knee, hock and ankle of a two-jointed leg at rest, in unit space: `chain` names their nodes from the hip down. The knee and the hock fold together and by the
    same angle, so the shin stays parallel to where the thigh has turned it and one number sets the leg's length."""
    def __init__(s, model, chain):
        s.chain = chain; at = [model.world(n)[1] for n in chain]; s.hip, s.a, s.b, s.c = at[0], at[1] - at[0], at[2] - at[1], at[3] - at[2]; s.ankle = at[3]
        s.sole = model.corners(chain[3]) - at[3]; s.rest = [model.world(n)[0] for n in chain]
        span = np.radians(np.linspace(-75, 75, 1501)); d = np.array([np.linalg.norm(s.reach(f)[[0, 2]]) for f in span]); i = len(span) // 2; lo = hi = i   # the stretch round the rest pose where it only grows or only shrinks
        up = d[i + 1] > d[i - 1]
        while lo > 0 and (d[lo - 1] < d[lo]) == up: lo -= 1
        while hi < len(d) - 1 and (d[hi + 1] > d[hi]) == up: hi += 1
        s.fold, s.len = (span[lo:hi + 1], d[lo:hi + 1]) if up else (span[lo:hi + 1][::-1], d[lo:hi + 1][::-1])
    def reach(s, f): return s.a + r_y(f) @ s.b + s.c
    def solve(s, v):
        """The turns of thigh, knee, hock (3 x 3, in the hull's axes) that put the ankle `v` from the hip."""
        side = float((s.a + s.b + s.c)[1]); r = math.hypot(v[1], v[2]); z = -math.sqrt(max(r * r - side * side, 1e-9)); roll = math.atan2(v[2], v[1]) - math.atan2(z, side)
        far = math.hypot(v[0], z)
        if not s.len[0] <= far <= s.len[-1]: raise SystemExit(f'{s.chain[0]}: the gait asks for a leg {far:.2f} m long; it can be {s.len[0]:.2f} to {s.len[-1]:.2f}')
        f = float(np.interp(far, s.len, s.fold)); u = s.reach(f); thigh = r_x(roll) @ r_y(math.atan2(u[0], -u[2]) - math.atan2(v[0], -z)); return thigh, thigh @ r_y(f), thigh

def gait(w, legs, t):
    """The hull's turn and shift and every ankle's place and foot turn at `t` (0..1 of the cycle). Through `duty` of its cycle a foot is flat on the ground and goes back at one speed;
    the engine reads that speed off the clip and plays the walk at the rate that makes it the unit's own, so a planted foot does not slide."""
    duty, S = w['duty'], w['stride']; out = []; lead = legs[0][1] + duty / 2   # the middle of the first leg's stance
    wave = lambda k, at: math.cos(2 * math.pi * k * (t - at)); side = 1 if legs[0][0].hip[1] > 0 else -1; rad = math.radians
    H = r_z(-side * rad(w.get('yaw', 0)) * wave(1, legs[0][1])) @ r_x(-side * rad(w.get('roll', 0)) * wave(1, lead)) @ r_y(rad(w.get('nod', 0)) * wave(2, legs[0][1]))
    shift = np.array([0, side * w.get('sway', 0) * wave(1, lead), -w.get('sink', 0) + w.get('bob', 0) * wave(2, lead)])
    for leg, phase in legs:
        u = (t - phase) % 1.0; at = leg.ankle.copy(); mid = at[0] + w.get('centre', 0); F = np.eye(3)
        if u < duty: at[0] = mid + S / 2 - S * u / duty
        else:
            k = (u - duty) / (1 - duty); m = -S * (1 - duty) / duty; k2, k3 = k * k, k ** 3
            at[0] = mid + (2 * k3 - 3 * k2 + 1) * -S / 2 + (k3 - 2 * k2 + k) * m + (3 * k2 - 2 * k3) * S / 2 + (k3 - k2) * m   # leaves and lands at the ground's speed
            tip = lambda a, b: math.sin(math.pi * min(max((k - a) / (b - a), 0), 1)) ** 2
            F = r_y(rad(w.get('toeOff', 0)) * tip(0, 0.7) - rad(w.get('toeUp', 0)) * tip(0.5, 1))
            at[2] = -float((leg.sole @ F.T)[:, 2].min()) + w['lift'] * math.sin(math.pi * k) ** 2   # the lowest corner of the tipped foot clears the ground by the lift
        out.append((at, F))
    return H, shift, out

def walk_pose(model, w, legs, t):
    """Local (translation, rotation) of the moving nodes at `t`: {node: (t, 3 x 3)}."""
    body = w.get('body', 'HULL'); R0, t0 = model.world(body); H, shift, feet = gait(w, legs, t); pose = {}; done = {}
    parent = model.nodes[body].parent; Rp, tp = model.world(parent) if parent else (np.eye(3), np.zeros(3)); pose[body] = (Rp.T @ (t0 + shift - tp), Rp.T @ H @ R0)
    for (leg, _), (ankle, F) in zip(legs, feet):
        hip = H @ (leg.hip - t0) + t0 + shift; turns = leg.solve(H.T @ (ankle - hip))
        for k, name in enumerate(leg.chain):
            W = (H @ turns[k] if k < 3 else F) @ leg.rest[k]; up = model.nodes[name].parent; P = done.get(up); P = H @ model.world(up)[0] if P is None else P; done[name] = W; pose[name] = (model.nodes[name].t, P.T @ W)
    return pose

def walk_legs(model, w): return [(Leg(model, l['chain']), l['phase']) for l in w['legs']]

def walk_clip(path, model, w):
    """anims/<key>.glb: the walk as rotations of the thigh, knee, hock and foot nodes and the hull's sway. `w`: {"legs": [{"chain": [thigh, knee, hock, foot nodes], "phase"}], "seconds",
    "frames", "duty", "stride" and "lift" in metres, and the hull's "sink", "bob", "sway" (metres), "roll", "yaw", "nod", the foot's "toeOff", "toeUp" (degrees)}. The feet are named
    L_FOOT and R_FOOT, and no node named LEG_n may move: those are the names the engine measures the walk's speed on (apps/game/src/render/skin.ts isFootNode)."""
    legs = walk_legs(model, w); n = w.get('frames', 32); T = w['seconds']; times = np.linspace(0, T, n + 1); poses = [walk_pose(model, w, legs, i / n) for i in range(n + 1)]
    wr = Writer(model.key); ids = wr.nodes(model, meshes=False); clock = wr.accessor(times, 'SCALAR', bounds=True); samplers, channels = [], []; body = w.get('body', 'HULL')
    def track(node, path_, a, kind): samplers.append({'input': clock, 'output': wr.accessor(np.array(a), kind), 'interpolation': 'LINEAR'}); channels.append({'sampler': len(samplers) - 1, 'target': {'node': ids[node], 'path': path_}})
    track(body, 'translation', [p[body][0] for p in poses], 'VEC3')
    for name in poses[0]:
        q = [q_of(p[name][1]) for p in poses]
        for i in range(1, len(q)):
            if np.dot(q[i], q[i - 1]) < 0: q[i] = -q[i]
        track(name, 'rotation', q, 'VEC4')
    wr.j['animations'] = [{'name': f'{model.key}.walk', 'samplers': samplers, 'channels': channels}]; wr.save(path)
    log('walk', f'{T} s, stride {w["stride"]} m, planted feet at {w["stride"] / w["duty"] / T:.2f} m/s'); return [f'{model.key}.walk']

def dented(mesh, amount, scale, seed):
    """The mesh pushed about by a smooth random field (metres): panels buckle, and corners that shared a place still do. The normals follow the field's slope."""
    P = mesh['pos']; field = lambda q: np.stack([(noise3(q, scale, seed + k) - 0.5) * 2 * amount for k in range(3)], 1).astype(np.float64); d = field(P); e = 0.05 * scale
    J = np.stack([(field(P + np.eye(3)[k] * e) - d) / e for k in range(3)], 2) + np.eye(3); n = np.einsum('nij,nj->ni', np.linalg.inv(J).transpose(0, 2, 1), mesh['nor'])
    return {**mesh, 'pos': P + d, 'nor': n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)}

def burn_mark(radius, seed, z=0.12, size=256):
    """The round burn under a machine's wreck, as bl_wreck.py draws it: (a quad, its material, its picture with alpha)."""
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / (size - 1) * 2 - 1; q = np.stack([xx.ravel(), yy.ravel(), np.zeros(size * size)], 1); rag = (0.5 * noise3(q, 0.28, seed) + 0.25 * noise3(q, 0.08, seed + 1)).reshape(size, size)
    a = np.clip((1.08 - np.hypot(xx, yy) - 0.35 * rag) * 3.2, 0, 1) ** 1.3 * 0.7; px = np.stack([0.028 + 0.02 * rag, 0.024 + 0.016 * rag, 0.02 + 0.012 * rag, a], 2)
    r = radius; quad = {'pos': np.array([[-r, -r, z], [r, -r, z], [r, r, z], [-r, r, z]]), 'nor': np.tile([0.0, 0, 1], (4, 1)), 'uv': np.array([[0.0, 1], [1, 1], [1, 0], [0, 0]]), 'idx': np.array([0, 1, 2, 0, 2, 3]), 'material': 1}
    return quad, Image.fromarray(np.clip(px * 255 + 0.5, 0, 255).astype(np.uint8), 'RGBA')

def walker_wreck(path, model, maps, spec, name, occlusion):
    """A walker that went down: the spec's `wreck` poses it ("turn": {node: [roll, pitch, yaw] degrees about its joint}, "place": {node: [x, y, z]} for a part torn off, its joint in unit
    space), then the hull settles `bury` metres into the ground and every torn-off part on it, the plates buckle (`dent`), and it lies on a burn mark `burn` metres across its radius. One mesh, one material."""
    w = spec['wreck']; m = Model(model.key)
    for n in model.nodes.values(): m.add(Node(n.name, n.parent, n.t, n.q, n.mesh))
    for node, at in w.get('place', {}).items(): R, _ = m.world(node); n = m.nodes[node]; n.parent, n.t, n.q = None, np.array(at, float), q_of(R)
    turn = {node: r_z(math.radians(a[2])) @ r_y(math.radians(a[1])) @ r_x(math.radians(a[0])) for node, a in w.get('turn', {}).items()}
    for node, M in turn.items(): R, _ = m.world(node); n = m.nodes[node]; n.q = q_of(q_mat(n.q) @ R.T @ M @ R)
    def top(k):
        while m.nodes[k].parent: k = m.nodes[k].parent
        return k
    groups = {}
    for k, n in m.nodes.items():
        if n.mesh: groups.setdefault(top(k), []).append(moved(subdivided(n.mesh, w.get('edge', 0.7)), *m.world(k)))
    parts = []; r = np.random.default_rng(spec['damage'].get('seed', 7))
    for k, g in groups.items():
        g = dented(joined(g), w.get('dent', 0.12), w.get('dentScale', 1.3), int(r.integers(1 << 30))); g['pos'][:, 2] -= g['pos'][:, 2].min() + (w.get('bury', 0.2) if k == 'HULL' else w.get('buryPart', 0.1)); parts.append(g)
    hull = joined(parts); quad, picture = burn_mark(w.get('burn', float(np.hypot(hull['pos'][:, 0], hull['pos'][:, 1]).max())), 5); hull['extra'] = [quad]
    out = Model(model.key); out.add(Node('HULL', None, mesh=hull)); z = hull['pos'][:, 2]
    out.add(Node('SMOKE01', 'HULL', (0, 0, float(np.percentile(z, 90))))); out.add(Node('FIRE01', 'HULL', (w.get('fireX', 0.0), 0, float(np.percentile(z, 60)))))
    mat = {'name': f'{model.key}_burn', 'alphaMode': 'BLEND', 'pbrMetallicRoughness': {'metallicFactor': 0, 'roughnessFactor': 1}}
    write_model(path, out, maps, name, occlusion=occlusion, png_normal=True, extra_materials=[(mat, picture)]); log('wreck', len(hull['idx']) // 3, 'triangles, top', round(float(z.max()), 2), 'm')


# ── writing ────────────────────────────────────────────────────────────────────────────────────────────────────────
class Writer:
    def __init__(s, key): s.key, s.j, s.bin = key, {'asset': {'version': '2.0', 'generator': 'tools/skin-art/glb_handbuilt.py'}, 'accessors': [], 'bufferViews': []}, bytearray()
    def view(s, data, target=None):
        while len(s.bin) % 4: s.bin.append(0)
        s.j['bufferViews'].append({'buffer': 0, 'byteOffset': len(s.bin), 'byteLength': len(data), **({'target': target} if target else {})}); s.bin += data
        return len(s.j['bufferViews']) - 1
    def accessor(s, a, kind, comp=5126, target=None, bounds=False):
        a = np.ascontiguousarray(a, {5126: np.float32, 5125: np.uint32, 5123: np.uint16}[comp])
        s.j['accessors'].append({'bufferView': s.view(a.tobytes(), target), 'componentType': comp, 'count': len(a), 'type': kind,
                                 **({'min': a.reshape(len(a), -1).min(0).tolist(), 'max': a.reshape(len(a), -1).max(0).tolist()} if bounds else {})})
        return len(s.j['accessors']) - 1
    def texture(s, im, name, png=False):
        b = io.BytesIO(); im.save(b, 'PNG') if png else im.save(b, 'JPEG', quality=95, subsampling=0)
        s.j.setdefault('images', []).append({'name': name, 'mimeType': 'image/png' if png else 'image/jpeg', 'bufferView': s.view(b.getvalue())})
        s.j.setdefault('samplers', [{'magFilter': 9729, 'minFilter': 9987}]); s.j.setdefault('textures', []).append({'sampler': 0, 'source': len(s.j['images']) - 1})
        return {'index': len(s.j['textures']) - 1}
    def nodes(s, model, meshes=True):
        order = [model.key.upper(), *model.nodes]; ids = {n: i for i, n in enumerate(order)}; out = [{'name': order[0], 'rotation': FRAME_F}]
        for name in order[1:]:
            n = model.nodes[name]; e = {'name': name}
            if np.abs(n.t).max() > 1e-9: e['translation'] = [round(float(x), 7) for x in n.t]
            if abs(abs(n.q[3]) - 1) > 1e-9: e['rotation'] = [round(float(x), 8) for x in n.q]
            if meshes and n.mesh: e['mesh'] = s.mesh(name, n.mesh)
            out.append(e)
        for name in order[1:]: out[ids[model.nodes[name].parent or order[0]]].setdefault('children', []).append(ids[name])
        s.j.update(nodes=out, scenes=[{'nodes': [0]}], scene=0); return ids
    def mesh(s, name, m):
        at = {'POSITION': s.accessor(m['pos'], 'VEC3', target=34962, bounds=True), 'NORMAL': s.accessor(m['nor'], 'VEC3', target=34962),
              'TANGENT': s.accessor(m['tan'], 'VEC4', target=34962), 'TEXCOORD_0': s.accessor(m['uv'], 'VEC2', target=34962)}
        prims = [{'attributes': at, 'indices': s.accessor(m['idx'], 'SCALAR', 5125, 34963), 'material': 0}]
        for extra in m.get('extra', []):
            prims.append({'attributes': {'POSITION': s.accessor(extra['pos'], 'VEC3', target=34962, bounds=True), 'NORMAL': s.accessor(extra['nor'], 'VEC3', target=34962), 'TEXCOORD_0': s.accessor(extra['uv'], 'VEC2', target=34962)},
                          'indices': s.accessor(extra['idx'], 'SCALAR', 5125, 34963), 'material': extra['material']})
        s.j.setdefault('meshes', []).append({'name': name, 'primitives': prims}); return len(s.j['meshes']) - 1
    def save(s, path):
        while len(s.bin) % 4: s.bin.append(0)
        s.j['buffers'] = [{'byteLength': len(s.bin)}]; js = json.dumps(s.j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as f: f.write(b'glTF' + struct.pack('<II', 2, 28 + len(js) + len(s.bin)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(s.bin)) + b'BIN\0' + bytes(s.bin))

def write_model(path, model, maps, name, strength=1.0, occlusion=True, team=None, png_normal=False, extra_materials=()):
    w = Writer(model.key); tex = {k: w.texture(as_image(v), f'{name}_{k}', png=png_normal and k == 'normal') for k, v in maps.items()}
    mat = {'name': name, 'doubleSided': True, 'pbrMetallicRoughness': {'baseColorTexture': tex['base'], 'metallicRoughnessTexture': tex['orm']}, 'normalTexture': tex['normal'],
           **({'occlusionTexture': tex['orm']} if occlusion else {}), **({'extras': {'gen': {'teamColor': 'texture', 'teamMask': team}}} if team else {})}
    if 'emissive' in tex:
        mat.update(emissiveTexture=tex['emissive'], emissiveFactor=[1, 1, 1])
        if strength != 1: mat['extensions'] = {'KHR_materials_emissive_strength': {'emissiveStrength': strength}}; w.j['extensionsUsed'] = ['KHR_materials_emissive_strength']
    w.j['materials'] = [mat]
    for m, im in extra_materials: m = dict(m); m['pbrMetallicRoughness'] = {**m['pbrMetallicRoughness'], 'baseColorTexture': w.texture(im, m['name'], png=True)}; w.j['materials'].append(m)
    w.nodes(model); w.save(path)


# ── build ──────────────────────────────────────────────────────────────────────────────────────────────────────────
def log(*a): print('HANDBUILT', *a, flush=True)

def build(spec, source, out, only=None):
    t0 = time.time(); key = spec['key']; want = lambda k: only is None or k in only
    sha = hashlib.sha256(open(source, 'rb').read()).hexdigest()
    if spec.get('sha256') and spec['sha256'] != sha: raise SystemExit(f'{source} is not the model this spec was written for (sha256 {sha}, the spec says {spec["sha256"]})')
    model, images, src = read_source(source, key); rig(model, spec)
    pts = model.all_corners(); lo, hi = pts.min(0), pts.max(0); tris = sum(len(n.mesh['idx']) // 3 for n in model.nodes.values() if n.mesh)
    centre = (lo + hi) / 2; log(key, tris, 'triangles, size', np.round(hi - lo, 2).tolist(), 'lowest', round(float(lo[2]), 3))
    if abs(lo[2]) > 0.05: raise SystemExit(f'{key} does not stand on z = 0 (lowest vertex {lo[2]:.3f})')
    size = images['base'].size[0]; small = spec.get('lod1Texture', 2048); strength = spec.get('emissiveStrength', src['emissiveStrength'])
    maps = {k: as_float(v if v.size[0] == size else v.resize((size, size), Image.BICUBIC)) for k, v in images.items()}
    pos, cov = surface_map(model, size)
    if 'nozzles' in spec: lit_nozzles(maps, pos, cov, model, spec['nozzles'])
    opts = {k: tuple(v) if isinstance(v, list) else v for k, v in spec.get('mask', {}).items()}
    mask = tmk.team_mask(maps['base'], **opts)
    if 'emissive' in maps: mask = mask * (1 - step(maps['emissive'].max(2), 0.25, 0.5))   # a hot nozzle is orange too, and stays orange whoever flies it
    paint = maps['base']
    if 'finish' in spec: maps = finished(maps, mask, spec['finish'])   # after the mask, which is found by the source's own colours
    team0, team1 = f'textures/{key}_hull_team.png', f'textures/{key}_hull_lod1_team.png'; os.makedirs(os.path.join(out, 'textures'), exist_ok=True)
    for path, sz in ((team0, size), (team1, small)):
        tmk.write_png_gray(os.path.join(out, path), tmk.to_u8(resized(mask[..., None], cov, sz)[..., 0]))
    log('team paint', round(float((mask[cov] >= 0.5).mean() * 100), 2), '% of the surface maps', round(time.time() - t0, 1), 's')
    kw = dict(strength=strength, occlusion=src['occlusion'])
    if want('lod0'): write_model(os.path.join(out, f'models/{key}.glb'), model, {k: filled(v, cov) for k, v in maps.items()}, f'{key}_hull', team=team0, **kw)
    low = {k: resized(v, cov, small) for k, v in maps.items()}
    if want('lod1'): write_model(os.path.join(out, f'models/{key}_lod1.glb'), model, low, f'{key}_hull_lod1', team=team1, png_normal=True, **kw)
    pos1, cov1 = surface_map(model, small)
    if want('damaged'): write_model(os.path.join(out, f'models/{key}_damaged.glb'), model, burnt(low, pos1, cov1, spec['damage'], hi - lo), f'{key}_hull_damaged', team=team1, png_normal=True, **kw)
    if want('wreck'):
        low['base'] = resized(paint, cov, small)   # charring darkens the paint by itself: over the finish it would come out black
        path = os.path.join(out, f'models/{key}_wreck.glb')
        if spec['kind'] == 'aircraft':   # bl_wreck.py breaks the airframe up; it gets the mesh cut finer, so wings droop and break raggedly instead of by whole panels
            tmp = os.path.join(out, f'{key}-wreck-source.glb'); fine = Model(key)
            for n in model.nodes.values(): fine.add(Node(n.name, n.parent, n.t, n.q, subdivided(n.mesh, spec.get('wreckEdge', 0.7)) if n.mesh else None))
            write_model(tmp, fine, {k: v for k, v in low.items() if k != 'emissive'}, f'{key}_hull_lod1', occlusion=src['occlusion'], png_normal=True)
            subprocess.run(['nice', '-n', '15', BLENDER, '-b', '--factory-startup', '-P', os.path.join(HERE, 'bl_wreck.py'), '--', tmp, path, key.upper(), 'aircraft'], check=True, env={**os.environ, **{k: str(v) for k, v in spec.get('wreck', {}).items()}})
            os.remove(tmp)
        else: walker_wreck(path, model, charred(low, pos1, cov1, hi - lo, spec['damage'].get('seed', 7) + 50), spec, f'{key}_wreck', src['occlusion'])
    clips = []
    if want('anims') and spec.get('walk'): clips = walk_clip(os.path.join(out, f'anims/{key}.glb'), model, spec['walk'])
    info = {'key': key, 'source_sha256': sha, 'tris': tris, 'size_m': np.round(hi - lo, 3).tolist(), 'centre': np.round(centre, 3).tolist(), 'clips': clips,
            'points': {k: np.round(model.world(k)[1], 3).tolist() for k, n in model.nodes.items() if not n.mesh}}
    json.dump(info, open(os.path.join(out, f'{key}-build.json'), 'w'), indent=1); log('done', round(time.time() - t0, 1), 's', json.dumps(info['points']))

def main(argv):
    only = None
    if '--only' in argv: i = argv.index('--only'); only = set(argv[i + 1].split(',')); argv = argv[:i] + argv[i + 2:]
    if len(argv) != 3: raise SystemExit(__doc__)
    build(json.load(open(argv[0])), argv[1], argv[2], only)

if __name__ == '__main__': main(sys.argv[1:])
