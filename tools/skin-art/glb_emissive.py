#!/usr/bin/env python3
"""Adds an emissive map to a .glb: the saturated red of its base-colour texture (optics, indicator lights) glows by itself.

    glb_emissive.py <in.glb> <out.glb> [strength, default 1.0] [crimson reach in degrees, default 8] [centre hue, default 0] [reach above it, default 8] ['{"sat": [lo, hi], "value": lo, "tint": [r, g, b], "core": [r, g, b]}']

Used for the Null Directive (docs/skins/2050/null-directive.md "Visual language": crimson optics that must read at game zoom). The mask is
the base-colour pixels whose hue is red (not the orange team paint, hue about 25 degrees), saturated and bright, feathered at its edges;
the emissive map is the base colour times that mask, so a lens keeps its own shading. Every material with a baseColorTexture that is not
a 'mesh' team-colour material gets an emissiveTexture (a new image, texture and buffer view) and emissiveFactor [strength]*3; the base
colour, other images, nodes, animations and extras are copied byte for byte. A material whose texture has no red gets nothing.
A centre hue other than 0 picks another colour the same way: 189 with reaches 15 and 15 is Argent's cyan (the Stratos emitter ring, the
Canopy dome); the two reaches are then the degrees below and above that hue.
The last argument is for a pale light, which the saturation test above would miss (the Crucible's vents: hue 45 to 70, saturation 0.15 to 0.45, value
over 0.85): only pixels with a saturation inside `sat` and a value over `value` glow, and `tint` (0..1 each) colours the glow, since a near-white one reads as paint.
With `core` the glow has its own colours instead of the paint's: `tint` at the dim edge, rising to `core` where the paint is brightest, so a slat is white-hot in
the middle and amber at its rim. `keep_out` (with or without the others): boxes on the unit, in metres, where nothing glows (uv_box.py). `lit` (also with or without them): places
on the unit that shine with a light of their own colour, whatever the red test says of their paint: [{"box": {...} or a list of them, "tint": [r, g, b], "floor": 0.1, "paint": 1.5}, ...] glows floor + paint x
the paint's brightness; with "hue": true only where the paint has the glow's hue (a dim red window, not its frame), with "hue": [lo, hi] a hue of its own (the Stoker's amber gaps between grey fins); with "lamps": [[x, y, z], ...] it is a room those lamps light from
inside (uv_box.lamplight: the Batch's open rear bay and the spill down its ramp). A run on a model that already has this script's glow replaces it, so new settings need no rebuild; any other emissive map stays.
"""
import io, json, os, struct, sys
import numpy as np
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
strength = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
NEG = float(sys.argv[4]) if len(sys.argv) > 4 else 8.0   # how far the red may lean towards magenta (hue below 0): a reactor's core is crimson (hue about 340), not pure red
CENTRE = float(sys.argv[5]) if len(sys.argv) > 5 else 0.0   # the hue that glows (0 red; 189 Argent cyan)
POS = float(sys.argv[6]) if len(sys.argv) > 6 else 8.0      # how far it may lean to higher hues (red: towards the orange team paint)
PALE = json.loads(sys.argv[7]) if len(sys.argv) > 7 else {}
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


def red_mask(rgb, dim=False, centre=CENTRE, neg=NEG, pos=POS):
    """0..1 per pixel: the CENTRE hue (red: up to POS degrees towards orange, up to NEG towards magenta), saturation over 0.55, value over 0.45, feathered.
    `dim` asks for the hue only, in paint with some colour to it: however dark."""
    f = rgb.astype(np.float32) / 255.0
    mx = f.max(axis=2); mn = f.min(axis=2); dl = mx - mn
    s = np.where(mx > 0, dl / np.maximum(mx, 1e-6), 0)
    r, g, b = f[..., 0], f[..., 1], f[..., 2]
    hue = np.where(dl > 1e-6, np.where(mx == r, ((g - b) / np.maximum(dl, 1e-6)) % 6, np.where(mx == g, (b - r) / np.maximum(dl, 1e-6) + 2, (r - g) / np.maximum(dl, 1e-6) + 4)), 0) * 60
    sh = (hue - centre + 180) % 360 - 180                                 # signed degrees from the centre hue (red: orange is positive, crimson negative)
    smooth = lambda x, a, b_: np.clip((x - a) / (b_ - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b_ - a), 0, 1))
    if 'sat' in PALE: sat = smooth(s, PALE['sat'][0] - 0.05, PALE['sat'][0]) * (1 - smooth(s, PALE['sat'][1], PALE['sat'][1] + 0.05))
    else: sat = smooth(s, 0.45, 0.65)
    val = smooth(mx, PALE['value'] - 0.08, PALE['value']) if 'value' in PALE else smooth(mx, 0.35, 0.55)
    if dim: sat, val = smooth(s, 0.3, 0.5), 1.0
    return (1 - smooth(np.maximum(sh, 0), pos, pos + 8)) * (1 - smooth(np.maximum(-sh, 0), neg, neg + 8)) * sat * val


def glow(rgb, mask):
    """The emissive map: the paint times the mask and `tint`, or `tint` to `core` by the paint's brightness."""
    if 'core' not in PALE: return rgb.astype(np.float32) * mask[..., None] * np.array(PALE.get('tint', [1, 1, 1]), dtype=np.float32)
    v = rgb.max(axis=2).astype(np.float32) / 255.0; k = np.clip((v - PALE['value'] - 0.1) / (0.88 - PALE['value']), 0, 1)[..., None]
    return 255.0 * np.minimum(1, v * 1.05)[..., None] * mask[..., None] * (np.array(PALE['tint'], np.float32) * (1 - k) + np.array(PALE['core'], np.float32) * k)


def own_glow(m, si):
    """The image index of the glow an earlier run gave this material, or None."""
    if 'emissiveTexture' not in m: return None
    ei = j['textures'][m['emissiveTexture']['index']]['source']
    return ei if j['images'][ei].get('name') == f'emissive{si}' else None


def lit(rgb, si):
    """The glow (0..255 per channel) of the places named in `lit`."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from uv_box import texels_in, lamplight
    size = rgb.shape[1::-1]; v = rgb.max(axis=2).astype(np.float32) / 255.0; out = np.zeros(rgb.shape, np.float32)
    for q in PALE['lit']:
        unknown = set(q) - {'box', 'tint', 'floor', 'paint', 'hue', 'lamps'}
        if unknown: raise SystemExit(f'lit: unknown {sorted(unknown)}')
        e = q.get('floor', 0.0) + q.get('paint', 1.0) * v; boxes = q['box'] if isinstance(q['box'], list) else [q['box']]
        e = e * lamplight(src, boxes, si, size, q['lamps']) if 'lamps' in q else np.where(texels_in(src, boxes, si, size), e, 0.0)
        if isinstance(q.get('hue'), list): lo, hi = q['hue']; e = e * red_mask(rgb, True, (lo + hi) / 2, (hi - lo) / 2, (hi - lo) / 2)
        elif q.get('hue'): e = e * red_mask(rgb, dim=True)
        out = np.maximum(out, 255.0 * np.clip(e, 0, 1)[..., None] * np.array(q['tint'], np.float32))
    return out


done = {}   # source image index -> new texture index (or None: no red)
added = 0
for m in j.get('materials', []):
    if (m.get('extras') or {}).get('gen', {}).get('teamColor') == 'mesh': continue
    t = (m.get('pbrMetallicRoughness') or {}).get('baseColorTexture')
    if t is None: continue
    si = j['textures'][t['index']]['source']; own = own_glow(m, si)
    if 'emissiveTexture' in m and own is None: continue
    if si not in done:
        im = j['images'][si]
        rgb = np.array(Image.open(io.BytesIO(chunks[im['bufferView']])).convert('RGB'))
        mask = red_mask(rgb)
        if 'keep_out' in PALE:
            sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from uv_box import texels_in
            mask = np.where(texels_in(src, PALE['keep_out'], si, rgb.shape[1::-1]), 0.0, mask)
        places = lit(rgb, si) if 'lit' in PALE else None
        if (mask.max() < 0.5 or (mask > 0.5).mean() < 1e-6) and (places is None or places.max() < 1): done[si] = None
        else:
            em = glow(rgb, mask).clip(0, 255)
            if places is not None: em = np.maximum(em, places)
            em = em.astype(np.uint8)
            buf = io.BytesIO(); Image.fromarray(em).save(buf, 'PNG', optimize=True)
            if own is not None: chunks[j['images'][own]['bufferView']] = buf.getvalue(); done[si] = m['emissiveTexture']['index']
            else:
                chunks.append(buf.getvalue()); views.append({'buffer': 0, 'byteOffset': 0, 'byteLength': len(chunks[-1])})
                j['images'].append({'bufferView': len(views) - 1, 'mimeType': 'image/png', 'name': f'emissive{si}'})
                tex = {'source': len(j['images']) - 1}
                if 'sampler' in j['textures'][t['index']]: tex['sampler'] = j['textures'][t['index']]['sampler']
                j['textures'].append(tex); done[si] = len(j['textures']) - 1
            print(f'image {si}: {(mask > 0.5).mean() * 100:.3f}% of texels glow')
    if done[si] is not None:
        m['emissiveTexture'] = {'index': done[si], **({'texCoord': t['texCoord']} if 'texCoord' in t else {})}
        m['emissiveFactor'] = [min(1.0, strength)] * 3
        if strength > 1:
            m.setdefault('extensions', {})['KHR_materials_emissive_strength'] = {'emissiveStrength': strength}
            ex = j.setdefault('extensionsUsed', [])
            if 'KHR_materials_emissive_strength' not in ex: ex.append('KHR_materials_emissive_strength')
        added += 1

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
print(f'{dst}: {added} material(s) given an emissive map, strength {strength}')
