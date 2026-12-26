"""Measure the roads of a generated map (a map-src folder) with the same functions as the TIGER tiles.

    python tools/mapstats/ours.py <map dir> [<map dir> ...] > out.json

The map is measured whole (an XL map is ~1.07 km across at 4.5 world units a metre); roads are one class (S1400) because the generator has one road type.
"""
from __future__ import annotations

import json
import math
import os
import re
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import metrics as M  # noqa: E402

UNITS_PER_M = 4.5
JOIN_UNITS = 2.0  # the compiler's own rule: an end within 2 units of another road joins it


def noded_edges(roads, join_m: float = JOIN_UNITS / UNITS_PER_M) -> list[M.Edge]:
    """Polylines (metres) -> edges split where another polyline's end touches them, ids from snapped coordinates."""
    lines = [np.asarray(r, dtype=float) for r in roads if len(r) >= 2]
    splits: list[list[tuple[int, np.ndarray]]] = [[] for _ in lines]  # per line: (segment index, point to insert)
    for i, a in enumerate(lines):
        for end in (0, -1):
            p = a[end]
            best = None
            for j, b in enumerate(lines):
                if i == j:
                    continue
                for k in range(len(b) - 1):
                    s, e = b[k], b[k + 1]
                    d = e - s
                    L2 = float(d @ d)
                    t = 0.0 if L2 == 0 else float(np.clip(((p - s) @ d) / L2, 0, 1))
                    q = s + t * d
                    dist = float(np.hypot(*(p - q)))
                    if dist <= join_m and (best is None or dist < best[0]):
                        best = (dist, j, k, q)
            if best is not None:
                _, j, k, q = best
                lines[i] = lines[i].copy()
                lines[i][end] = q
                splits[j].append((k, q))
    edges: list[M.Edge] = []
    for i, a in enumerate(lines):
        pts = [a[0]]
        sp = sorted(splits[i], key=lambda s: (s[0], float(np.hypot(*(s[1] - a[s[0]])))))
        cuts = []  # indices into the new vertex list where the line is cut
        si = 0
        for k in range(len(a) - 1):
            while si < len(sp) and sp[si][0] == k:
                pts.append(sp[si][1]); cuts.append(len(pts) - 1); si += 1
            pts.append(a[k + 1])
        arr = np.asarray(pts)
        bounds = [0] + cuts + [len(arr) - 1]
        for s, e in zip(bounds[:-1], bounds[1:]):
            if e > s and np.hypot(*(arr[e] - arr[s])) + 1e-9 > 0:
                edges.append(M.Edge(arr[s:e + 1], "S1400"))
    return M.snap_ids(edges, tol=0.3)


def measure(folder: str) -> dict:
    from PIL import Image

    m = json.load(open(os.path.join(folder, "map.json")))
    g = m["grid"]
    sx, sy, bd = g["samplesX"], g["samplesY"], g["border"]
    w_u, h_u = (sx - 1 - 2 * bd) * 10.0, (sy - 1 - 2 * bd) * 10.0
    roads = [[(p[0] / UNITS_PER_M, p[1] / UNITS_PER_M) for p in r["points"]] for r in m["roads"]]
    edges = noded_edges(roads)
    tile = (0.0, 0.0, w_u / UNITS_PER_M, h_u / UNITS_PER_M)
    out = M.tile_metrics(edges, tile, window=0.0)
    out["map"] = {"id": m["meta"]["id"], "size": m["meta"].get("sizeClass"), "width_m": tile[2], "height_m": tile[3], "area_km2": (tile[2] * tile[3]) / 1e6,
                  "layout": m["meta"]["lineage"]["generator"]["settings"].get("layout") if m["meta"].get("lineage", {}).get("generator") else None,
                  "roads_setting": m["meta"]["lineage"]["generator"]["settings"].get("roads") if m["meta"].get("lineage", {}).get("generator") else None,
                  "road_polylines": len(m["roads"]), "bridges": len(m.get("bridges", [])), "objects": len(m.get("objects", [])),
                  "buildings": sum(1 for o in m.get("objects", []) if re.search(r"\.prop\.(Civ|TownHouse|SuburbRanch|SuburbHouse|RowShop|Farmhouse|Barn)", o["template"])), "trees": sum(1 for o in m.get("objects", []) if ".prop.Tree" in o["template"])}
    # terrain: height.png is 16-bit, north-first, world units = value / 256 * 0.625
    h = np.asarray(Image.open(os.path.join(folder, "height.png")), dtype=float) / 256.0 * 0.625 / UNITS_PER_M  # metres
    step_m = 10.0 / UNITS_PER_M
    crop = h[bd:sy - bd, bd:sx - bd]
    n = int(tile[2] // 10.0)
    dem = np.asarray(Image.fromarray(crop.astype(np.float32), mode="F").resize((n, int(tile[3] // 10.0)), Image.BILINEAR))
    res = tile[2] / n
    out["grade"] = M.grade_stats(edges, (0.0, 0.0, n * res, dem.shape[0] * res), dem, 0.0, dem.shape[0] * res, res)
    return out


if __name__ == "__main__":
    print(json.dumps([measure(d) for d in sys.argv[1:]], default=float))
