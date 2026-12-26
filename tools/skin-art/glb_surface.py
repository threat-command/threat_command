#!/usr/bin/env python3
"""Re-tunes the surface of a .glb after the build: rougher and less metallic, without touching Tripo or rebuilding.

    glb_surface.py <in.glb> <out.glb> <rough scale> <rough offset> <metal scale> ['{"tint": [r, g, b], "sat": [lo, hi]}']

Every material with a metallicRoughnessTexture (glTF: G roughness, B metal) gets that image rewritten: G = clip(G * scale + offset),
B = B * metal scale. A material of the 'mesh' team-colour kind has no such texture and is left alone, as is a material with a
metallicRoughnessTexture shared by none (each image is rewritten once). Everything else (nodes, animations, other images, extras) is copied byte
for byte. Used by a batch unit's "surface": {"rough": [scale, offset], "metal": scale} (build_units.py `surface`): the Null Directive Mite's
dome read as chrome in the game, and solar.io asked for dark satin metal (2026-10-27).

The last argument (a batch unit's "surface": {"paint": {...}}) also tints the plain paint of every base-colour image: a pixel's colour is multiplied by
`tint` where its saturation is under `lo`, fading to nothing at `hi`, so team paint, hazard stripes and vents stay as painted. For Tripo H3.5's cold
neutral greys, which the game's blue sky light turns violet beside a warm olive unit (the Crucible, 2026-12-21). `gamma` (with `tint`) under 1 lifts paint that came out too
dark: the Stoker's plates had two thirds of the Breaker's brightness at the median but the same highlights. `tint` may be left out for `patches`:
[{"box": {"x": [lo, hi], ...}, "hue": [lo, hi], "to": [r, g, b]}, ...] gives a stray colour the generator painted at one place on the unit (uv_box.py, metres) the
colour `to` and keeps its light and shade (the Mirage's cab came out with green patches inside its doors); {"box": ..., "tint": [r, g, b], "sat": [lo, hi]} tints the plain
paint of that place alone (its dish came out chalk white). Needs PIL and numpy.
"""
import io, json, os, struct, sys
import numpy as np
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
rs, ro, ms = float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5])
PAINT = json.loads(sys.argv[6]) if len(sys.argv) > 6 else None
Image.MAX_IMAGE_PIXELS = None
d = open(src, 'rb').read()
assert d[:4] == b'glTF'
jlen = struct.unpack('<I', d[12:16])[0]
j = json.loads(d[20:20 + jlen])
boff = 20 + jlen + 8
blen = struct.unpack('<I', d[20 + jlen:24 + jlen])[0]
binary = d[boff:boff + blen]
views = j['bufferViews']
chunks = [binary[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in views]

seen = set()
for m in j.get('materials', []):
    t = (m.get('pbrMetallicRoughness') or {}).get('metallicRoughnessTexture')
    if t is None: continue
    si = j['textures'][t['index']]['source']
    if si in seen: continue
    seen.add(si)
    im = j['images'][si]
    img = Image.open(io.BytesIO(chunks[im['bufferView']]))
    fmt = 'PNG' if im.get('mimeType') == 'image/png' else 'JPEG'
    px = np.array(img.convert('RGB')).astype(np.float32)
    px[..., 1] = np.clip(px[..., 1] * rs + ro * 255.0, 0, 255)
    px[..., 2] = np.clip(px[..., 2] * ms, 0, 255)
    buf = io.BytesIO(); Image.fromarray(px.astype(np.uint8)).save(buf, fmt, **({'optimize': True} if fmt == 'PNG' else {'quality': 95}))
    chunks[im['bufferView']] = buf.getvalue()


def tint_paint(px, tint, lo, hi, gamma=1.0):
    """px float (H, W, 3) 0..255: the near-grey pixels multiplied by `tint`, the coloured ones left alone. `gamma` under 1 lifts their brightness first, the darks most."""
    mx = px.max(-1); sat = np.where(mx > 0, (mx - px.min(-1)) / np.maximum(mx, 1e-6), 0)
    w = np.clip((hi - sat) / (hi - lo), 0, 1)[..., None]
    if gamma != 1: px = px * (1 + ((np.maximum(mx, 1.0) / 255) ** (gamma - 1) - 1)[..., None] * w)
    return np.clip(px * (1 + (np.array(tint, np.float32) - 1) * w), 0, 255)


def patch(px, where, hue, to):
    """The pixels in `where` (bool H, W) whose hue is in `hue` (degrees) take the colour `to` (0..1) at their own brightness; faint colour fades over."""
    mx = px.max(-1); dl = mx - px.min(-1); r, g, b = px[..., 0], px[..., 1], px[..., 2]; d1 = np.maximum(dl, 1e-6)
    h = np.where(mx == r, ((g - b) / d1) % 6, np.where(mx == g, (b - r) / d1 + 2, (r - g) / d1 + 4)) * 60
    w = (where * ((h >= hue[0]) & (h <= hue[1])) * np.clip((dl / np.maximum(mx, 1e-6) - 0.12) / 0.13, 0, 1))[..., None].astype(np.float32)
    return px * (1 - w) + np.array(to, np.float32) * mx[..., None] * w


painted = set()
for m in j.get('materials', []) if PAINT else []:
    if (m.get('extras') or {}).get('gen', {}).get('teamColor') == 'mesh': continue
    t = (m.get('pbrMetallicRoughness') or {}).get('baseColorTexture')
    if t is None or j['textures'][t['index']]['source'] in painted: continue
    si = j['textures'][t['index']]['source']; painted.add(si); im = j['images'][si]
    img = Image.open(io.BytesIO(chunks[im['bufferView']])); fmt = 'PNG' if im.get('mimeType') == 'image/png' else 'JPEG'
    px = np.array(img.convert('RGB')).astype(np.float32)
    for q in PAINT.get('patches', []):
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from uv_box import texels_in
        at = texels_in(src, [q['box']], si, px.shape[1::-1])
        px = np.where(at[..., None], tint_paint(px, q['tint'], *q['sat']), px) if 'tint' in q else patch(px, at, q['hue'], q['to'])
    if 'tint' in PAINT: px = tint_paint(px, PAINT['tint'], *PAINT['sat'], PAINT.get('gamma', 1.0))
    out_img = Image.fromarray(np.rint(px).astype(np.uint8))
    if 'A' in img.getbands(): out_img.putalpha(img.getchannel('A'))
    buf = io.BytesIO(); out_img.save(buf, fmt, **({} if fmt == 'PNG' else {'quality': 95})); chunks[im['bufferView']] = buf.getvalue()

new = bytearray()
for vi, b in enumerate(chunks):
    while len(new) % 4: new.append(0)
    views[vi]['byteOffset'] = len(new); views[vi]['byteLength'] = len(b); new.extend(b)
while len(new) % 4: new.append(0)
j['buffers'][0]['byteLength'] = len(new)
js = json.dumps(j, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
out = b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(new)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(new)) + b'BIN\x00' + bytes(new)
open(dst, 'wb').write(out)
print(f'{dst}: {len(seen)} metallic-roughness image(s) retuned, rough x{rs} + {ro}, metal x{ms}; {len(painted)} base-colour image(s) tinted')
