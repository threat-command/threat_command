#!/usr/bin/env python3
"""Rewrites the team-paint masks of a built .glb from its own base-colour and emissive maps.

    glb_teammask.py <model.glb> <folder its teamMask paths start from> '{"hue_hi": [30, 36], "hue_lo": [4, 10], "pale": {"sat": [0.17, 0.25], "value": [0.68, 0.78]}, "glow_gap": 28}'

The build's mask (team_mask.py, in bl_unit.py) takes anything orange. On a generated model that is not enough and too much at once: paint in the light comes out
salmon and stays orange beside a blue stripe, while the amber spill between glowing slats and the yellow hazard stripes turn blue (the Crucible, 2026-12-21).
`hue_hi`, `hue_lo`, `value`, `sat` and `min_region` are team_mask.py's own; `pale` is a second set of them, added to the first, for the washed-out paint;
`glow_gap`: no paint within that many texels of a 4096 map from a glowing one. `keep_out`: boxes on the unit, in metres, that hold no team paint whatever their
colour (uv_box.py: the Caravan's orange tail lamps). `places`: [{"box": {...}, <more of team_mask.py's own>}, ...] judges the paint in one box by looser numbers
than the rest, added to the mask: the Buzzard's sun-bleached rotor tips have the hue and strength of its tan roof. {"box": {...}, "all": true}: every texel there is team paint (the Gnat's
rotor tips, one of them bleached white). The .glb is only read. A batch unit's "team_remask" (build_units.py `emissive`).
"""
import io, json, os, sys
import numpy as np
from PIL import Image, ImageFilter
import team_mask as tmk
from glb_add_part import read
from uv_box import texels_in

Image.MAX_IMAGE_PIXELS = None


def grow(mask, reach):
    """mask (H, W) bool, spread `reach` texels every way (square), worked out at quarter size."""
    small = Image.fromarray(mask.astype(np.uint8) * 255).resize((max(1, mask.shape[1] // 4), max(1, mask.shape[0] // 4)), Image.BOX).point(lambda v: 255 if v > 40 else 0)
    return np.asarray(small.filter(ImageFilter.MaxFilter(2 * max(1, round(reach / 4)) + 1)).resize((mask.shape[1], mask.shape[0]), Image.NEAREST)) > 0


def remask(rgb, glow, opt):
    """rgb and glow (H, W, 3) 0..1 (glow may be None) -> the mask, 0..1."""
    opt = dict(opt); pale = opt.pop('pale', None); gap = opt.pop('glow_gap', 0) * rgb.shape[1] / 4096
    m = tmk.team_mask(rgb, **opt)
    if pale: m = np.maximum(m, tmk.team_mask(rgb, **{**opt, **pale}))
    return np.where(grow(glow.max(-1) > 0.3, gap), 0.0, m) if gap and glow is not None else m


if __name__ == '__main__':
    path, root, opt = sys.argv[1], sys.argv[2], json.loads(sys.argv[3]); out = opt.pop('keep_out', None); places = opt.pop('places', [])
    j, blob = read(path); made = {}
    def image(t):
        v = j['bufferViews'][j['images'][j['textures'][t['index']]['source']]['bufferView']]; o = v.get('byteOffset', 0)
        return np.asarray(Image.open(io.BytesIO(bytes(blob[o:o + v['byteLength']]))).convert('RGB')).astype(np.float32) / 255
    for m in j['materials']:
        gen = (m.get('extras') or {}).get('gen', {})
        if gen.get('teamColor') != 'texture': continue
        base = m['pbrMetallicRoughness']['baseColorTexture']; key = (base['index'], (m.get('emissiveTexture') or {}).get('index'))
        if key not in made:
            made[key] = remask(image(base), image(m['emissiveTexture']) if key[1] is not None else None, opt)
            for q in places:
                at = texels_in(path, [q['box']], j['textures'][base['index']]['source'], made[key].shape[::-1])
                if q.get('all'): made[key] = np.where(at, 1.0, made[key]); continue
                own = {**{k: v for k, v in opt.items() if k not in ('pale', 'glow_gap')}, **{k: v for k, v in q.items() if k != 'box'}}
                made[key] = np.maximum(made[key], np.where(at, tmk.team_mask(image(base), **own), 0.0))
            if out: made[key] = np.where(texels_in(path, out, j['textures'][base['index']]['source'], made[key].shape[::-1]), 0.0, made[key])
        tmk.write_png_gray(os.path.join(root, gen['teamMask']), tmk.to_u8(made[key]))
        print(f'{gen["teamMask"]}: {(made[key] >= 0.5).mean() * 100:.2f}% team paint')
