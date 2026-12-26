#!/usr/bin/env python3
"""Rewrites a .glb with its base-colour textures re-graded: the recipe's colour grade (build_units.py GRADE).

    glb_saturate.py <in.glb> <out.glb> <saturation percent, 100 = unchanged> [brightness percent, default 100] [contrast, default 0]

Saturation is ImageMagick `-modulate 100,<percent>`. Brightness is a gamma lift that scales the texture's own mid-tone
(the mean of its non-black pixels) by that percent while keeping black and white; it is NOT `-modulate`'s HSL lightness,
which tinted light warm greys pink when darkening (grade v3, unit-pilots.md). contrast > 0 applies ImageMagick's
sigmoidal contrast of that strength around mid-grey (3 is moderate).

Only images used as a baseColorTexture are changed, and not those of 'mesh' team-colour materials (extras.gen.teamColor == 'mesh'):
their grey detail is tinted at runtime. A 'texture' material (extras.gen.teamMask) is graded like any other: its base map holds the
team paint, and the mask is an external file this script never touches. Other images, nodes, animations and extras are copied byte for byte.
"""
import json, math, struct, subprocess, sys

src, dst, sat = sys.argv[1], sys.argv[2], sys.argv[3]
bright = sys.argv[4] if len(sys.argv) > 4 else '100'
contrast = float(sys.argv[5]) if len(sys.argv) > 5 else 0.0
d = open(src, 'rb').read()
assert d[:4] == b'glTF'
jlen = struct.unpack('<I', d[12:16])[0]
j = json.loads(d[20:20 + jlen])
boff = 20 + jlen + 8
blen = struct.unpack('<I', d[20 + jlen:24 + jlen])[0]
binary = d[boff:boff + blen]

targets = set()
for m in j.get('materials', []):
    if (m.get('extras') or {}).get('gen', {}).get('teamColor') == 'mesh': continue
    t = (m.get('pbrMetallicRoughness') or {}).get('baseColorTexture')
    if t is not None: targets.add(j['textures'][t['index']]['source'])

views = j['bufferViews']
chunks = []   # (view index, bytes) in buffer order
for vi, v in enumerate(views):
    chunks.append((vi, binary[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]))
changed = 0
for ii, im in enumerate(j.get('images', [])):
    if ii not in targets or 'bufferView' not in im: continue
    vi = im['bufferView']; raw = chunks[vi][1]
    fmt = 'png' if im.get('mimeType') == 'image/png' else 'jpg'
    extra = []
    f = float(bright) / 100
    # `-alpha off` matters: fx:mean averages every channel, so on an RGBA PNG (the infantry recipe's base maps) the opaque alpha
    # lifted the measured mid-tone from ~0.25 to ~0.7, the derived gamma blew up and the unit went white.
    if f != 1:   # gamma g with mid ** (1 / g) == f * mid, from the mean of the non-black pixels (atlases have black gaps)
        stat = lambda *op: float(subprocess.run(['magick', f'{fmt}:-', '-resize', '256x256', '-alpha', 'off', '-colorspace', 'gray', *op, '-format', '%[fx:mean]', 'info:'],
                                                input=raw, capture_output=True, check=True).stdout)
        mid = min(0.9, max(0.05, stat() / max(stat('-threshold', '1%'), 1e-3)))
        extra += ['-gamma', f'{1 / (1 + math.log(f) / math.log(mid)):.4f}']
    if contrast > 0: extra += ['-sigmoidal-contrast', f'{contrast},50%']
    # png32: ImageMagick would otherwise palettise a map with few colours
    out = subprocess.run(['magick', f'{fmt}:-', '-modulate', f'100,{sat}', *extra, '-quality', '92', ('png32' if fmt == 'png' else fmt) + ':-'],
                         input=raw, capture_output=True, check=True).stdout
    chunks[vi] = (vi, out); changed += 1

new = bytearray();
for vi, b in chunks:
    while len(new) % 4: new.append(0)
    views[vi]['byteOffset'] = len(new); views[vi]['byteLength'] = len(b); new.extend(b)
while len(new) % 4: new.append(0)
j['buffers'][0]['byteLength'] = len(new)
js = json.dumps(j, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
out = b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(new)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(new)) + b'BIN\x00' + bytes(new)
open(dst, 'wb').write(out)
print(f'{dst}: {changed} base-colour image(s) at saturation {sat}%, brightness {bright}%, contrast {contrast}')
