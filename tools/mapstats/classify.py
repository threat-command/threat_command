"""Tile type from the NLCD composition. The rules are stated in docs/research/road-patterns.md and are exactly these.

Fractions are of LAND pixels (open water, NLCD 11, and no-data are left out), so a lakeside tile is judged by its land.
D = developed (21-24); ag = cultivated crops and pasture/hay (81, 82); forest = 41, 42, 43.
"""
from __future__ import annotations

import numpy as np

TYPES = ("rural_farmland", "rural_forest", "small_town", "suburb", "city_core")
WATER = 11
MAX_WATER_MAIN = 0.05  # a tile in the main sample is at most 5% open water
BRIDGE_WATER = (0.03, 0.50)  # the bridge sample takes tiles with 3-50% open water
MIN_ROAD_M = {"rural_farmland": 300.0, "rural_forest": 300.0, "small_town": 1000.0, "suburb": 1000.0, "city_core": 1000.0}


def composition(px: np.ndarray) -> dict:
    """Fractions of every NLCD class over all valid pixels, plus `land` fractions keyed 'L<code>' over land pixels."""
    px = px[px > 0]
    n = len(px)
    if n == 0:
        return {}
    codes, counts = np.unique(px, return_counts=True)
    out = {int(c): float(k) / n for c, k in zip(codes, counts)}
    out["water"] = out.get(WATER, 0.0)
    return out


def land(comp: dict) -> dict:
    w = comp.get("water", 0.0)
    if w >= 1.0:
        return {}
    return {c: v / (1.0 - w) for c, v in comp.items() if isinstance(c, int) and c != WATER}


def _sum(l: dict, codes) -> float:
    return sum(l.get(c, 0.0) for c in codes)


def classify(comp: dict, ring: dict | None = None) -> str | None:
    """Type of a tile, or None. `ring` is the composition of the 8 surrounding tiles pooled (needed for small_town)."""
    l = land(comp)
    if not l:
        return None
    dev = _sum(l, (21, 22, 23, 24))
    ag = _sum(l, (81, 82))
    forest = _sum(l, (41, 42, 43))
    if _sum(l, (23, 24)) >= 0.70 and l.get(24, 0.0) >= 0.15:
        return "city_core"
    if _sum(l, (22, 23)) >= 0.60 and dev >= 0.80 and l.get(24, 0.0) < 0.15:
        return "suburb"
    if ring is not None and 0.30 <= _sum(l, (21, 22, 23)) <= 0.70 and l.get(24, 0.0) < 0.05 and _sum(l, (71, 81, 82)) >= 0.15:
        rl = land(ring)
        if rl and _sum(rl, (81, 82)) >= 0.50 and _sum(rl, (21, 22, 23, 24)) <= 0.25:
            return "small_town"
    if ag >= 0.70 and dev <= 0.10:
        return "rural_farmland"
    if forest >= 0.70 and dev <= 0.10:
        return "rural_forest"
    return None
