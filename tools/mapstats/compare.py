"""Real places against generator 1.4.0 and 1.5.0, with the same measures (docs/research/road-patterns.md).

    python tools/mapstats/compare.py --old .scratch/ours-14 --new .scratch/ours-15 [--md out.md] [--json out.json]

Each directory holds generated map folders (`npm run map -- generate ... --out DIR/<name>`; 1.5.0 folders also hold `landuse.json`, the land-use plan the CLI writes beside the source).
Two tables are printed:

  1. the whole map (an XL map is 1.07 km on a side, about one tile) for the maps with `roads = many`, next to the real types it falls between;
  2. each kind of place of a 1.5.0 map, measured inside its own rectangle (as one tile of that type) against the real tiles of that type.

Only medians and the middle half (q1 to q3) are used. The real figures are read from tools/mapstats/road-patterns.json.
"""
from __future__ import annotations

import argparse
import glob
import json
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import metrics as M  # noqa: E402
import ours as O  # noqa: E402

UPM = O.UNITS_PER_M
REAL = json.load(open(os.path.join(HERE, "road-patterns.json")))["types"]
KIND_TYPE = {"town": "small_town", "suburb": "suburb", "core": "city_core_gridded", "farm": "rural_farmland", "forest": "rural_forest"}
ROWS = [  # (label, key in a flat measure, format)
    ("road km per km2", "network_km_per_km2", "{:.1f}"),
    ("junctions per km2", "intersections_per_km2", "{:.0f}"),
    ("dead ends per km2", "dead_ends_per_km2", "{:.1f}"),
    ("node mix: dead end", "deg_dead_end", "{:.0%}"),
    ("node mix: T", "deg_T", "{:.0%}"),
    ("node mix: 4-way", "deg_four_way", "{:.0%}"),
    ("cul-de-sacs per km2", "cul_de_sac_per_km2", "{:.1f}"),
    ("junction angles near 90", "junction_right_share", "{:.0%}"),
    ("orientation order", "orientation_order", "{:.2f}"),
    ("link sinuosity median", "sinuosity_median", "{:.2f}"),
    ("curvature deg per km", "curvature_deg_per_km", "{:.0f}"),
    ("complete blocks", "n_blocks", "{:.0f}"),
    ("block size ha", "block_ha_median", "{:.1f}"),
    ("gap between parallel roads m", "parallel_spacing_median", "{:.0f}"),
    ("road grade p90 %", "road_grade_pct_p90", "{:.1f}"),
    ("road grade / ground slope", "grade_over_slope", "{:.2f}"),
]


def flat(m: dict) -> dict:
    f = {"network_km_per_km2": m.get("network_km_per_km2"), "intersections_per_km2": m.get("intersections_per_km2"), "dead_ends_per_km2": m.get("dead_ends_per_km2"),
         "cul_de_sac_per_km2": m.get("cul_de_sac_per_km2"), "junction_right_share": m.get("junction_right_share"), "orientation_order": m.get("orientation_order"),
         "sinuosity_median": m.get("sinuosity_median"), "curvature_deg_per_km": m.get("curvature_deg_per_km")}
    dm = m.get("degree_mix") or {}
    f["deg_dead_end"], f["deg_T"], f["deg_four_way"] = dm.get("dead_end"), dm.get("T"), dm.get("four_way")
    bl, ps = m.get("block_ha") or [], m.get("parallel_spacing_m") or []
    f["n_blocks"] = len(bl)
    f["block_ha_median"] = float(np.median(bl)) if bl else None
    f["parallel_spacing_median"] = float(np.median(ps)) if ps else None
    g = m.get("grade") or {}
    f["road_grade_pct_p90"], f["grade_over_slope"] = g.get("road_grade_pct_p90"), g.get("grade_over_slope")
    return f


def med(vals):
    v = [x for x in vals if x is not None and not (isinstance(x, float) and math.isnan(x))]
    return (float(np.median(v)), float(np.percentile(v, 25)), float(np.percentile(v, 75)), len(v)) if v else None


def fmt(stat, f, iqr=True):
    if stat is None:
        return "-"
    m, a, b, n = stat
    s = f.format(m)
    return f"{s} ({f.format(a)}-{f.format(b)})" if iqr else s


def real(t, key):
    s = REAL[t]["summary"].get(key)
    return None if not s or s["median"] is None else (s["median"], s["q1"], s["q3"], s["n"])


def map_level(dirs):
    out = []
    for d in sorted(glob.glob(os.path.join(dirs, "*", "map.json"))):
        folder = os.path.dirname(d)
        m = O.measure(folder)
        if m["map"].get("roads_setting") != "many":
            continue
        out.append((folder, m, flat(m)))
    return out


def patch_level(folder, lu, m):
    """Metrics of each place image of a map, inside its rectangle (a forest: the square inscribed in 0.7 of its radius)."""
    doc = json.load(open(os.path.join(folder, "map.json")))
    roads = [[(p[0] / UPM, p[1] / UPM) for p in r["points"]] for r in doc["roads"]]
    edges = O.noded_edges(roads)
    res = []
    for im in lu["images"]:
        rep = lu["reps"][im["rep"]]
        cx, cy = im["c"][0] / UPM, im["c"][1] / UPM
        ux, uy = im["u"]
        hu, hv = (0.7 * rep["r"], 0.7 * rep["r"]) if rep["kind"] == "forest" else (rep["hu"], rep["hv"])
        loc = []
        for e in edges:
            x, y = e.coords[:, 0] - cx, e.coords[:, 1] - cy
            loc.append(M.Edge(np.stack([x * ux + y * uy, -x * uy + y * ux], axis=1), e.mtfcc, e.bridge, e.f, e.t))
        tile = (-hu / UPM, -hv / UPM, hu / UPM, hv / UPM)
        t = M.tile_metrics(loc, tile, window=60.0)
        if t.get("network_km_per_km2") is None:
            continue
        f = flat(t)
        f["area_km2"] = (tile[2] - tile[0]) * (tile[3] - tile[1]) / 1e6
        res.append((rep["kind"], f))
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--old", required=True)
    ap.add_argument("--new", required=True)
    ap.add_argument("--md")
    ap.add_argument("--json")
    a = ap.parse_args()
    old, new = map_level(a.old), map_level(a.new)
    lines = []
    P = lines.append
    P(f"### Whole map, `roads = many`: real places, generator 1.4.0 ({len(old)} maps) and 1.5.0 ({len(new)} maps)\n")
    P("Median (middle half). A map is about one 1 km tile; the real columns are the types the map falls between.\n")
    P("| Measure | Real farmland | Real small town | Real suburb | 1.4.0 | 1.5.0 |")
    P("|---|---|---|---|---|---|")
    for label, key, f in ROWS:
        P(f"| {label} | {fmt(real('rural_farmland', key), f)} | {fmt(real('small_town', key), f)} | {fmt(real('suburb', key), f)} | {fmt(med([x[2].get(key) for x in old]), f)} | {fmt(med([x[2].get(key) for x in new]), f)} |")
    # bridges, buildings, trees per map
    for label, k in (("bridges per map", "bridges"), ("buildings per km2", "buildings"), ("trees per km2", "trees"), ("road polylines per map", "road_polylines")):
        def v(rows):
            return med([(x[1]["map"][k] / x[1]["map"]["area_km2"] if "per km2" in label else x[1]["map"][k]) for x in rows])
        P(f"| {label} | - | - | - | {fmt(v(old), '{:.0f}')} | {fmt(v(new), '{:.0f}')} |")
    P("")
    kinds: dict[str, list[dict]] = {}
    for folder, m, _ in new:
        lp = os.path.join(folder, "landuse.json")
        if not os.path.exists(lp):
            continue
        for kind, f in patch_level(folder, json.load(open(lp)), m):
            kinds.setdefault(kind, []).append(f)
    P("### Each kind of place of a 1.5.0 map, measured inside its own rectangle, against the real tiles of its type\n")
    for kind, t in KIND_TYPE.items():
        rows = kinds.get(kind, [])
        if not rows:
            continue
        P(f"**{kind}** ({len(rows)} places in {len(new)} maps; real type `{t}`, {REAL[t]['n_tiles']} tiles)\n")
        P("| Measure | Real | Ours (inside the place) |")
        P("|---|---|---|")
        for label, key, f in ROWS:
            if key in ("road_grade_pct_p90", "grade_over_slope"):
                continue
            P(f"| {label} | {fmt(real(t, key), f)} | {fmt(med([r.get(key) for r in rows]), f)} |")
        P(f"| area of a place km2 | - | {fmt(med([r['area_km2'] for r in rows]), '{:.2f}')} |")
        P("")
    text = "\n".join(lines)
    print(text)
    if a.md:
        open(a.md, "w").write(text + "\n")
    if a.json:
        json.dump({"old": [x[2] for x in old], "new": [x[2] for x in new], "kinds": kinds}, open(a.json, "w"), default=float)


if __name__ == "__main__":
    main()
