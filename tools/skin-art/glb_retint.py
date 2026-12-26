#!/usr/bin/env python3
"""Repaints parts of a structure's base-colour images, in place (2050-objectives-build.md).

    glb_retint.py graphite <glb>     the solar tower's photovoltaic panels: dark graphite with a faint blue sheen
    glb_retint.py hazard <glb>       the orange paint (where the holder's colour goes): hazard yellow, so an unowned structure, drawn with
                                     no house colour, shows yellow and black and no orange. The team masks are made from the textures
                                     before this and are not changed, so a held structure takes the holder's colour over the same areas.

graphite:
Every embedded base-colour image (name ending _base) is changed where it is blue (hue 195-245 degrees, saturated): value pulled down to
graphite, saturation to a trace, hue kept, so the panels stay faintly blue and read the same whoever holds the tower (blue is outside the
team mask). The weight ramps at the edges of the hue and saturation windows, so there is no hard seam. Needs numpy and PIL."""
import io, sys
import numpy as np
from PIL import Image
from glb_add_part import read, write
from glb_stretch import compact


def ramp(x, a, b): return np.clip((x - a) / (b - a), 0.0, 1.0)


def graphite(rgb):
    """rgb floats 0..1 (H, W, 3) -> repainted copy and the weight used."""
    mx = rgb.max(-1); mn = rgb.min(-1); d = mx - mn
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0.0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    h = np.where(mx == r, (g - b) / np.maximum(d, 1e-6) % 6, np.where(mx == g, (b - r) / np.maximum(d, 1e-6) + 2, (r - g) / np.maximum(d, 1e-6) + 4)) * 60.0
    w = ramp(h, 195, 205) * (1 - ramp(h, 238, 248)) * ramp(s, 0.22, 0.34)
    v2 = 0.07 + 0.22 * mx                       # dark graphite; the cell lines stay a touch lighter
    s2 = 0.16                                   # the faint blue sheen
    c = v2 * s2; m = v2 - c
    hp = h / 60.0; x = c * (1 - np.abs(hp % 2 - 1))
    z = np.zeros_like(c)
    sel = [(hp < 1), (hp < 2), (hp < 3), (hp < 4), (hp < 5), (hp >= 5)]
    rgbs = [(c, x, z), (x, c, z), (z, c, x), (z, x, c), (x, z, c), (c, z, x)]
    out = np.zeros_like(rgb)
    done = np.zeros(h.shape, bool)
    for k, (cr, cg, cb) in zip(sel, rgbs):
        k = k & ~done; done |= k
        out[k] = np.stack([cr[k], cg[k], cb[k]], -1)
    out += m[..., None]
    return rgb * (1 - w[..., None]) + out * w[..., None], w


def hsv(rgb):
    mx = rgb.max(-1); mn = rgb.min(-1); d = mx - mn
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0.0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]; dd = np.maximum(d, 1e-6)
    h = np.where(mx == r, (g - b) / dd % 6, np.where(mx == g, (b - r) / dd + 2, (r - g) / dd + 4)) * 60.0
    return h, s, mx


def hazard(rgb):
    """Orange (hue 6-40, saturated, not dark: the team mask's own window, team_mask.soft_score) turned to hazard yellow (hue 46), its
    saturation and value kept, so the held recolour (hue and saturation from the house colour, value kept) reads exactly as before."""
    h, s, v = hsv(rgb)
    w = ramp(h, 6, 12) * (1 - ramp(h, 32, 40)) * ramp(s, 0.35, 0.50) * ramp(v, 0.18, 0.30)
    h2 = np.full_like(h, 46.0) / 60.0; c = v * s; x = c * (1 - np.abs(h2 % 2 - 1)); m = v - c
    out = np.stack([c + m, x + m, m], -1)          # hue 46 lies in the red-to-yellow sextant: (c, x, 0)
    return rgb * (1 - w[..., None]) + out * w[..., None], w


def retint(path, mode='graphite'):
    j, b = read(path)
    for im in j.get('images', []):
        if not im.get('name', '').endswith('_base') or 'bufferView' not in im: continue
        bv = j['bufferViews'][im['bufferView']]; o = bv.get('byteOffset', 0)
        src = Image.open(io.BytesIO(bytes(b[o:o + bv['byteLength']])))
        imode = src.mode; arr = np.asarray(src.convert('RGBA')).astype(np.float32) / 255.0
        rgb, w = (graphite if mode == 'graphite' else hazard)(arr[..., :3])
        arr[..., :3] = rgb
        res = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')
        if imode != "RGBA": res = res.convert("RGB")
        buf = io.BytesIO(); res.save(buf, 'PNG'); data = buf.getvalue()
        while len(b) % 4: b.append(0)
        j['bufferViews'].append({'buffer': 0, 'byteOffset': len(b), 'byteLength': len(data)}); b.extend(data)
        im['bufferView'] = len(j['bufferViews']) - 1
        print(f"{im['name']}: {float((w > 0.5).mean()) * 100:.1f}% of texels repainted")
    write(path, *compact(j, b))


if __name__ == '__main__':
    assert sys.argv[1] in ('graphite', 'hazard')
    retint(sys.argv[2], sys.argv[1])
