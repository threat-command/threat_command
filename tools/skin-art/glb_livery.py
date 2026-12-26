#!/usr/bin/env python3
"""Paints a panel of a built .glb in team colour, with straight edges: the paint is cut per texel, not per triangle.

    glb_livery.py <model.glb> <out folder of the unit> '[{"box": {"x": [lo, hi], ...}, "ring": {"at": [x, y, z], "axis": [x, y, z], "r": [lo, hi], "h": [lo, hi]}, "tint": [r, g, b], "sat": [lo, hi]}, ...]'

Unit space, metres: +X forward, +Y left, +Z up. A texel is painted when its own point on the unit is in `box` and, if given, in `ring` (between two radii round the line through `at` along `axis`, `h` metres along it). Plain
paint is multiplied by `tint`, fading out between the saturations of `sat`, so shade, dirt and seams stay. The team mask of every material that uses the image gets
the same weight. Run after the surface, glow and mask passes; a later mask pass finds the paint by its orange. Not idempotent."""
import io, json, os, struct, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glbread import Glb
from uv_box import stood
import team_mask as tmk
Image.MAX_IMAGE_PIXELS = None


def inside(P, q):
    k = np.ones(P.shape[:-1], bool)
    for a, (lo, hi) in q['box'].items(): v = P[..., 'xyz'.index(a)]; k &= (v >= lo) & (v <= hi)
    if 'ring' in q:
        r = q['ring']; n = np.array(r['axis'], float); n /= np.linalg.norm(n); D = P - np.array(r['at'], float); t = D @ n; d = np.sqrt(np.maximum((D * D).sum(-1) - t * t, 0)); k &= (d >= r['r'][0]) & (d <= r['r'][1]) & (t >= r['h'][0]) & (t <= r['h'][1])
    return k


def place(tris, uvs, q, w, h, ss=2):
    """Coverage (h, w) 0..1 of the shape, two samples a texel each way."""
    lo = np.array([q['box'].get(a, [-1e9, 1e9])[0] for a in 'xyz']); hi = np.array([q['box'].get(a, [-1e9, 1e9])[1] for a in 'xyz'])
    near = ((tris.max(1) >= lo) & (tris.min(1) <= hi)).all(1); W, H = w * ss, h * ss; m = np.zeros((H, W), np.uint8)
    for T, uv in zip(tris[near], uvs[near] * (W, H)):
        a, b, c = uv; e, f = b - a, c - a; area = e[0] * f[1] - e[1] * f[0]
        x0, y0 = np.maximum(np.floor(uv.min(0) - 1).astype(int), 0); x1, y1 = np.minimum(np.ceil(uv.max(0) + 1).astype(int), (W - 1, H - 1))
        if abs(area) < 1e-9 or x1 < x0 or y1 < y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5 - a[0], np.arange(y0, y1 + 1) + 0.5 - a[1]); u = (X * f[1] - Y * f[0]) / area; v = (Y * e[0] - X * e[1]) / area
        slack = 1.0 / max(np.sqrt(abs(area)), 1e-6); on = (u >= -slack) & (v >= -slack) & (u + v <= 1 + slack)
        P = T[0] + u[..., None] * (T[1] - T[0]) + v[..., None] * (T[2] - T[0]); m[y0:y1 + 1, x0:x1 + 1] |= (on & inside(P, q)).astype(np.uint8)
    return np.asarray(Image.fromarray(m * 255).resize((w, h), Image.BOX)).astype(np.float32) / 255


path, root, panels = sys.argv[1], sys.argv[2], json.loads(sys.argv[3]); g = Glb(path); j = g.json; d = open(path, 'rb').read(); jl = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20 + jl]); blob = d[28 + jl:]
chunks = [blob[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in j['bufferViews']]
src = lambda m: j['textures'][m['pbrMetallicRoughness']['baseColorTexture']['index']]['source']; team = [m for m in j['materials'] if (m.get('extras') or {}).get('gen', {}).get('teamColor') == 'texture']
for si in sorted({src(m) for m in team}):
    im = j['images'][si]; img = Image.open(io.BytesIO(chunks[im['bufferView']])).convert('RGB'); px = np.asarray(img).astype(np.float32); h, w = px.shape[:2]; tris, uvs, cover = [], [], Image.new('L', (w, h)); dr = ImageDraw.Draw(cover)
    for i, n in enumerate(g.nodes):
        for p in j['meshes'][n['mesh']]['primitives'] if 'mesh' in n else []:
            m = j['materials'][p['material']]
            if 'baseColorTexture' not in m.get('pbrMetallicRoughness', {}) or src(m) != si: continue
            P = stood(g, i, p); P = np.c_[P[:, 0], -P[:, 2], P[:, 1]]; T = g.accessor(p['indices']).astype(np.int64).reshape(-1, 3); tris.append(P[T]); uvs.append(g.accessor(p['attributes']['TEXCOORD_0']).astype(np.float64)[T])
    tris, uvs = np.concatenate(tris), np.concatenate(uvs)
    for t in uvs * (w, h): dr.polygon([tuple(q) for q in t], fill=255)
    bare = np.asarray(cover) == 0; paint = np.zeros((h, w), np.float32)
    for q in panels:
        m = place(tris, uvs, q, w, h); pad = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9))).astype(np.float32) / 255; m = np.where(bare, pad, m)
        mx = px.max(-1); sat = np.where(mx > 0, (mx - px.min(-1)) / np.maximum(mx, 1e-6), 0); lo, hi = q['sat']; k = m * np.clip((hi - sat) / (hi - lo), 0, 1); px = np.clip(px * (1 + (np.array(q['tint'], np.float32) - 1) * k[..., None]), 0, 255); paint = np.maximum(paint, k)
    b = io.BytesIO(); Image.fromarray(np.rint(px).astype(np.uint8)).save(b, 'PNG', compress_level=4); assert im['mimeType'] == 'image/png'; chunks[im['bufferView']] = b.getvalue()
    for f in sorted({m['extras']['gen']['teamMask'] for m in team if src(m) == si}):
        o = os.path.join(root, f); old = np.asarray(Image.open(o).convert('L')).astype(np.float32) / 255; tmk.write_png_gray(o, tmk.to_u8(np.maximum(old, paint)))
    print(f'{os.path.basename(path)}: {(paint > 0.5).mean() * 100:.2f}% of the map painted')
new = bytearray()
for v, c in zip(j['bufferViews'], chunks):
    new.extend(b'\0' * (-len(new) % 4)); v['byteOffset'] = len(new); v['byteLength'] = len(c); new.extend(c)
new.extend(b'\0' * (-len(new) % 4)); j['buffers'][0]['byteLength'] = len(new); js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
open(path + '.tmp', 'wb').write(b'glTF' + struct.pack('<II', 2, 28 + len(js) + len(new)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(new)) + b'BIN\0' + bytes(new)); os.replace(path + '.tmp', path)
