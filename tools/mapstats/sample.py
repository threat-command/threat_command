"""Sample 1 km tiles per type from TIGER counties, measure them, cache per county.

    python tools/mapstats/sample.py [fips ...]       # default: every county in COUNTIES
Per-county results go to <realdata>/results/<fips>.json (not committed); aggregate.py folds them into road-patterns.json.
"""
from __future__ import annotations

import json
import os
import sys
import time

import numpy as np
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import LineString, box

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import classify as C  # noqa: E402
import data as D  # noqa: E402
import metrics as M  # noqa: E402

TILE = 1000.0
# state, county FIPS, name. Quota per type per county is QUOTA; the rural / urban mix of each county decides what it can supply.
COUNTIES = [
    ("IA", "19153", "Polk"), ("IA", "19169", "Story"), ("IA", "19013", "Black Hawk"), ("IA", "19015", "Boone"),
    ("PA", "42003", "Allegheny"), ("PA", "42071", "Lancaster"), ("PA", "42035", "Clinton"), ("PA", "42101", "Philadelphia"),
    ("GA", "13121", "Fulton"), ("GA", "13135", "Gwinnett"), ("GA", "13221", "Oglethorpe"), ("GA", "13033", "Burke"), ("GA", "13297", "Walton"), ("GA", "13157", "Jackson"),
    ("TX", "48113", "Dallas"), ("TX", "48085", "Collin"), ("TX", "48231", "Hunt"), ("TX", "48225", "Houston"),
    ("OR", "41051", "Multnomah"), ("OR", "41067", "Washington"), ("OR", "41053", "Polk"), ("OR", "41041", "Lincoln"),
    ("OH", "39049", "Franklin"), ("OH", "39041", "Delaware"), ("OH", "39073", "Hocking"), ("OH", "39097", "Madison"),
]
QUOTA = {"rural_farmland": 3, "rural_forest": 3, "small_town": 3, "suburb": 3, "city_core": 3}
BRIDGE_QUOTA = 3
TO_LL = Transformer.from_crs(5070, 4326, always_xy=True)


def tile_boxes(bounds):
    ix0, iy0 = int(bounds[0] // TILE) + 1, int(bounds[1] // TILE) + 1
    ix1, iy1 = int(bounds[2] // TILE) - 1, int(bounds[3] // TILE) - 1
    return [(ix, iy) for ix in range(ix0, ix1 + 1) for iy in range(iy0, iy1 + 1)]


def tile_pixels(canvas, left, top, ix, iy):
    c0 = int(round((ix * TILE - left) / 30.0)); c1 = int(round(((ix + 1) * TILE - left) / 30.0))
    r0 = int(round((top - (iy + 1) * TILE) / 30.0)); r1 = int(round((top - iy * TILE) / 30.0))
    if c0 < 0 or r0 < 0 or r1 > canvas.shape[0] or c1 > canvas.shape[1]:
        return None
    return canvas[r0:r1, c0:c1]


def run_county(state: str, fips: str, name: str, seed: int = 7, quota=None, exclude=frozenset(), bridge_quota=BRIDGE_QUOTA) -> dict:
    quota = QUOTA if quota is None else quota
    t0 = time.time()
    edges = D.tiger_edges(fips)
    from shapely.prepared import prep
    inner = prep(D.county_polygon(fips).buffer(-400))
    bnds = D.bounds_of(edges)
    canvas, left, top = D.nlcd_big(bnds)
    tree = STRtree([LineString(e.coords) for e in edges])
    wet = canvas == C.WATER
    from scipy.ndimage import binary_dilation
    wet_d = binary_dilation(wet, iterations=1)

    def water_fn(xs, ys):
        c = np.clip(((xs - left) / 30.0).astype(int), 0, canvas.shape[1] - 1)
        r = np.clip(((top - ys) / 30.0).astype(int), 0, canvas.shape[0] - 1)
        return wet_d[r, c]

    comps: dict = {}
    for ix, iy in tile_boxes(bnds):
        px = tile_pixels(canvas, left, top, ix, iy)
        if px is not None and (px > 0).mean() > 0.95:
            comps[(ix, iy)] = C.composition(px)
    types: dict = {}
    wet_types: dict = {}
    for (ix, iy), comp in comps.items():
        if not inner.contains(box((ix - 1) * TILE, (iy - 1) * TILE, (ix + 2) * TILE, (iy + 2) * TILE)):
            continue  # the 3 x 3 km around the tile must lie inside the county, or a neighbour county's roads are missing
        ring_px = [tile_pixels(canvas, left, top, ix + dx, iy + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if (dx, dy) != (0, 0)]
        if any(p is None for p in ring_px):
            continue
        ring = C.composition(np.concatenate([p.ravel() for p in ring_px]))
        t = C.classify(comp, ring)
        if t is None:
            continue
        w = comp.get("water", 0.0)
        if w <= C.MAX_WATER_MAIN:
            types.setdefault(t, []).append((ix, iy))
        elif C.BRIDGE_WATER[0] <= w <= C.BRIDGE_WATER[1]:
            wet_types.setdefault(t, []).append((ix, iy))
    rng = np.random.default_rng(seed + int(fips))

    def net_len(ix, iy):
        b = (ix * TILE, iy * TILE, (ix + 1) * TILE, (iy + 1) * TILE)
        idx = tree.query(box(*b))
        return sum(p.line.length for p in M.clip([edges[i] for i in idx], b) if p.mtfcc in M.NETWORK_CLASSES)

    def pick(cands, quota, minlen):
        order = rng.permutation(len(cands))
        chosen = []
        for k in order:
            ix, iy = cands[k]
            if f"{fips}_{ix}_{iy}" in exclude:
                continue
            if any(max(abs(ix - a), abs(iy - b)) < 2 for a, b in chosen):
                continue
            if net_len(ix, iy) < minlen:
                continue
            chosen.append((ix, iy))
            if len(chosen) >= quota:
                break
        return chosen

    empty = {}
    for t in ("rural_farmland", "rural_forest"):
        c = types.get(t, [])
        if c:
            sub = [c[k] for k in rng.permutation(len(c))[:150]]
            empty[t] = [sum(1 for x in sub if net_len(*x) < C.MIN_ROAD_M[t]), len(sub)]
    out = {"state": state, "fips": fips, "county": name, "eligible": {t: len(v) for t, v in types.items()}, "empty_check": empty, "tiles": [], "bridge_tiles": []}

    def tile_edges(ix, iy, buf):
        b = (ix * TILE - buf, iy * TILE - buf, (ix + 1) * TILE + buf, (iy + 1) * TILE + buf)
        return [edges[i] for i in tree.query(box(*b))]

    def base(ix, iy, t):
        lon, lat = TO_LL.transform((ix + 0.5) * TILE, (iy + 0.5) * TILE)
        comp = comps[(ix, iy)]
        return {"id": f"{fips}_{ix}_{iy}", "state": state, "county": name, "fips": fips, "type": t, "x": ix * TILE, "y": iy * TILE, "lon": round(lon, 5), "lat": round(lat, 5), "water": round(comp.get("water", 0.0), 4),
                "nlcd": {str(k): round(v, 4) for k, v in comp.items() if k != "water"}}

    for t, q_t in quota.items():
        for ix, iy in pick(types.get(t, []), q_t, C.MIN_ROAD_M[t]):
            rec = base(ix, iy, t)
            tile = (ix * TILE, iy * TILE, (ix + 1) * TILE, (iy + 1) * TILE)
            te = tile_edges(ix, iy, 1100)
            m = M.tile_metrics(te, tile)
            m["bridges"] = M.bridge_stats(te, tile, water_fn)
            try:
                dem, dx, dy = D.dem((tile[0] - 100, tile[1] - 100, tile[2] + 100, tile[3] + 100))
                if np.isnan(dem).mean() < 0.02:
                    dem = np.where(np.isnan(dem), np.nanmean(dem), dem)
                    m["grade"] = M.grade_stats(te, tile, dem, dx, dy, 10.0)
            except Exception as ex:  # a DEM fetch that fails leaves the tile without grade numbers, noted in the record
                m["grade_error"] = str(ex)[:120]
            rec["metrics"] = m
            out["tiles"].append(rec)
    for t in set(wet_types):
        for ix, iy in pick(wet_types[t], bridge_quota, C.MIN_ROAD_M[t]):
            rec = base(ix, iy, t)
            tile = (ix * TILE, iy * TILE, (ix + 1) * TILE, (iy + 1) * TILE)
            rec["bridges"] = M.bridge_stats(tile_edges(ix, iy, 0), tile, water_fn)
            rec["network_km"] = net_len(ix, iy) / 1000.0
            out["bridge_tiles"].append(rec)
    out["seconds"] = round(time.time() - t0, 1)
    return out


def extra(argv):
    """Top up: `sample.py --extra small_town=6,rural_forest=4 [fips ...]` adds tiles (never the ones already measured) to <fips>_extra.json."""
    quota = {k: int(v) for k, v in (p.split("=") for p in argv[0].split(","))}
    want = set(argv[1:])
    for state, fips, name in COUNTIES:
        if want and fips not in want:
            continue
        main_path = os.path.join(D.REALDATA, "results", f"{fips}.json")
        if not os.path.exists(main_path):
            continue
        have = {t["id"] for t in json.load(open(main_path))["tiles"]}
        r = run_county(state, fips, name, seed=1007, quota=quota, exclude=have, bridge_quota=0)
        json.dump(r, open(os.path.join(D.REALDATA, "results", f"{fips}_extra.json"), "w"), default=float)
        print(f"{state} {name}: +{len(r['tiles'])} {[t['type'] for t in r['tiles']]}", flush=True)


def main(argv):
    if argv and argv[0] == "--extra":
        return extra(argv[1:])
    want = set(argv)
    for state, fips, name in COUNTIES:
        if want and fips not in want:
            continue
        path = os.path.join(D.REALDATA, "results", f"{fips}.json")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        if os.path.exists(path) and not want:
            continue
        try:
            r = run_county(state, fips, name)
        except Exception as ex:
            print(f"{state} {name}: FAILED {ex!r}", flush=True)
            continue
        json.dump(r, open(path, "w"), default=float)
        print(f"{state} {name}: eligible={r['eligible']} tiles={len(r['tiles'])} bridge_tiles={len(r['bridge_tiles'])} {r['seconds']}s", flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
