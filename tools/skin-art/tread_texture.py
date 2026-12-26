"""A tileable track-link texture and its normal map (W7, docs/plans/skin2050-model-gaps.md section 3). numpy only.

Tripo's baked belt pixels are neither tileable nor aligned to the loop, so each tread gets this instead, tinted to the median colour of
the original belt. The pattern is a function of U alone (computed at texel centres), so the left and right edges meet exactly and
shifting the texture by a whole tile is the identity. There is an odd number of links per tile, so half a tile is not.

    base, normal = tread_maps(tint)       # (128, 512, 3) floats 0..1, row 0 = top (V = 1)
    to_u8(base)
"""
import numpy as np

W, H, LINKS = 512, 128, 1          # one link per 60 cm tile: about 2.3 world units on a Mason, big enough to see move at RTS zoom (at 7 a link was
                                   # under a pixel and the belt read as flat grey whether it scrolled or not; solar.io, 2026-10-22: "the treads on the mason don't move")


def _height(w=W, h=H, links=LINKS):
    u = (np.arange(w) + 0.5) / w; v = (np.arange(h) + 0.5) / h
    phase = (u * links) % 1.0                                   # position inside a link, 0..1
    plate = np.clip(1.0 - np.abs(phase - 0.5) * 2 / 0.78, 0, 1) ** 0.5     # a raised plate with a narrow gap between links
    pin = np.exp(-((phase - 0.5) / 0.05) ** 2) * 0.35                       # the pin boss in the middle of each link
    guide = np.exp(-((v - 0.5) / 0.09) ** 2)                                # a centre guide ridge across the belt
    rib = 0.5 + 0.5 * np.cos(2 * np.pi * (v * 3))                           # cleats across the width
    ht = plate[None, :] * (0.55 + 0.25 * rib[:, None]) + pin[None, :] + 0.2 * guide[:, None] * plate[None, :]
    return ht / ht.max()


def tread_maps(tint=(0.22, 0.22, 0.20), w=W, h=H, links=LINKS):
    """(base colour, tangent-space normal map), floats 0..1. The base averages to `tint`; the normal map is OpenGL-style (+Y up), as glTF wants."""
    ht = _height(w, h, links)
    shade = 0.45 + 0.9 * ht
    shade = shade / shade.mean()
    base = np.clip(shade[..., None] * np.array(tint)[None, None, :], 0, 1)
    dx = (np.roll(ht, -1, 1) - np.roll(ht, 1, 1)) * w * 0.012      # periodic differences: no seam
    dy = (np.roll(ht, -1, 0) - np.roll(ht, 1, 0)) * h * 0.012
    n = np.stack([-dx, dy, np.ones_like(ht)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return base, n * 0.5 + 0.5


def to_u8(a):
    return np.clip(np.round(a * 255), 0, 255).astype(np.uint8)


def shift_difference(img_u8, tiles):
    """Largest per-channel difference (0..255) between the texture and itself sampled `tiles` of a tile further along U (repeat wrap):
    the render of a belt at U offset `tiles` against offset 0."""
    w = img_u8.shape[1]; k = tiles * w
    lo = int(np.floor(k)); f = k - lo
    a = np.roll(img_u8.astype(np.float64), -lo, axis=1); b = np.roll(img_u8.astype(np.float64), -lo - 1, axis=1)
    shifted = a * (1 - f) + b * f
    return float(np.abs(shifted - img_u8).max())
