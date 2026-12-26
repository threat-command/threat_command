#!/usr/bin/env python3
"""Lightens a unit's weapon and makes its red optic light bigger and brighter, after the build.

    glb_weapon.py <in.glb> <out.glb> <lift> <metal scale> <glow grow px> <glow strength>

Only materials whose name contains "weapon" (bl_unit.py names the rifle's `<key>_weapon[_lod1]`) are touched:
  - base colour: every pixel that is not the red of a light is brightened, rgb = rgb * lift + 14 (a dark gunmetal rifle read as a black stick at game zoom);
  - metal: the metallicRoughnessTexture's blue channel times <metal scale> (a dark metal mirrors the dark sky, so it stays black however light its paint);
  - glow: the emissive map the emissive pass made (glb_emissive.py) is grown by <glow grow px> pixels (a MaxFilter) and its emissiveStrength set to
    <glow strength> (KHR_materials_emissive_strength), so the small red sight is a few pixels bigger and brighter at the game camera.
Everything else is copied byte for byte. Needs PIL and numpy. Used by a batch unit's "weapon_tune": {"lift", "metal", "grow", "glow"} (build_units.py);
the Null Directive Stalker's rifle (solar.io, 2026-10-27: "lighten the rifle's metal so it reads at game zoom, and add a small red sight light").
"""
import io, json, struct, sys
import numpy as np
from PIL import Image, ImageFilter

src, dst = sys.argv[1], sys.argv[2]
lift, mscale, grow, glow = float(sys.argv[3]), float(sys.argv[4]), int(sys.argv[5]), float(sys.argv[6])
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


def load(i):
    return Image.open(io.BytesIO(chunks[j['images'][i]['bufferView']]))


def store(i, im):
    buf = io.BytesIO(); im.save(buf, 'PNG', optimize=True); chunks[j['images'][i]['bufferView']] = buf.getvalue()


def tex_image(t):
    return j['textures'][t['index']]['source']


def is_red(f):
    mx = f.max(axis=2); mn = f.min(axis=2)
    return (f[..., 0] == mx) & ((mx - mn) > 0.35 * np.maximum(mx, 1e-6)) & (mx > 0.4) & (f[..., 1] < 0.6 * f[..., 0]) & (f[..., 2] < 0.6 * f[..., 0])


done = set(); n = 0
for m in j.get('materials', []):
    if 'weapon' not in (m.get('name') or ''): continue
    pbr = m.get('pbrMetallicRoughness') or {}
    if 'baseColorTexture' in pbr and tex_image(pbr['baseColorTexture']) not in done:
        si = tex_image(pbr['baseColorTexture']); done.add(si)
        px = np.array(load(si).convert('RGB')).astype(np.float32) / 255.0
        red = is_red(px)
        lit = np.clip(px * lift + 14 / 255.0, 0, 1)
        store(si, Image.fromarray((np.where(red[..., None], px, lit) * 255).astype(np.uint8)))
    if 'metallicRoughnessTexture' in pbr and tex_image(pbr['metallicRoughnessTexture']) not in done:
        si = tex_image(pbr['metallicRoughnessTexture']); done.add(si)
        px = np.array(load(si).convert('RGB')).astype(np.float32); px[..., 2] *= mscale
        store(si, Image.fromarray(px.clip(0, 255).astype(np.uint8)))
    et = m.get('emissiveTexture')
    if et is not None and tex_image(et) not in done:
        si = tex_image(et); done.add(si)
        im = load(si).convert('RGB')
        if grow > 0: im = im.filter(ImageFilter.MaxFilter(2 * grow + 1))
        store(si, im)
    if et is not None:
        m['emissiveFactor'] = [1.0, 1.0, 1.0]
        m.setdefault('extensions', {})['KHR_materials_emissive_strength'] = {'emissiveStrength': glow}
        ex = j.setdefault('extensionsUsed', [])
        if 'KHR_materials_emissive_strength' not in ex: ex.append('KHR_materials_emissive_strength')
    n += 1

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
print(f'{dst}: {n} weapon material(s) tuned')
