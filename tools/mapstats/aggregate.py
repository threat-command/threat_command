"""Fold per-county results and our generated maps into tools/mapstats/road-patterns.json.

    python tools/mapstats/aggregate.py [--ours-dir .scratch/ours]
"""
from __future__ import annotations

import datetime
import glob
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import classify as C  # noqa: E402
import data as D  # noqa: E402

CLASSES = ("S1100", "S1200", "S1400", "S1500")
NLCD_CODES = ("21", "22", "23", "24", "31", "41", "42", "43", "52", "71", "81", "82", "90", "95")


def flat(m: dict) -> dict:
    """The scalar measures of one tile (or one of our maps), by name."""
    f: dict = {"network_km_per_km2": m.get("network_km_per_km2")}
    byc = m.get("road_km_per_km2_by_class", {})
    for c in CLASSES:
        f[f"km2_{c}"] = byc.get(c, 0.0)
    f["km2_other_network"] = sum(v for k, v in byc.items() if k in ("S1630", "S1640", "S1740"))
    for c in (*CLASSES, "other"):
        f[f"share_{c}"] = (m.get("class_share") or {}).get(c)
    for k in ("intersections_per_km2", "dead_ends_per_km2", "dead_end_length_share", "cul_de_sac_per_km2", "junction_right_share", "junction_acute_share",
              "orientation_order", "orientation_entropy", "grid_alignment", "sinuosity_median", "sinuosity_p90", "curvature_deg_per_km"):
        f[k] = m.get(k)
    dm = m.get("degree_mix") or {}
    for k in ("dead_end", "T", "four_way", "five_plus"):
        f[f"deg_{k}"] = dm.get(k)
    bl, ps = m.get("block_ha") or [], m.get("parallel_spacing_m") or []
    f["n_blocks"] = len(bl)
    f["block_ha_median"] = float(np.median(bl)) if bl else None
    f["parallel_spacing_median"] = float(np.median(ps)) if ps else None
    for k, v in (m.get("grade") or {}).items():
        f[k] = v
    if "bridges" in m and isinstance(m["bridges"], dict):
        f["bridge_runs"] = m["bridges"]["bridge_runs"]
    return f


def r3(d: dict) -> dict:
    """3 significant digits, no nulls: keeps the committed file small."""
    return {k: (float(f"{v:.3g}") if isinstance(v, float) else v) for k, v in d.items() if v is not None}


def q(vals):
    v = np.array([x for x in vals if x is not None and not (isinstance(x, float) and np.isnan(x))], dtype=float)
    if len(v) == 0:
        return {"median": None, "q1": None, "q3": None, "n": 0}
    return {"median": round(float(np.median(v)), 4), "q1": round(float(np.percentile(v, 25)), 4), "q3": round(float(np.percentile(v, 75)), 4), "n": int(len(v))}


def pct(vals):
    v = np.asarray(vals, dtype=float)
    if len(v) == 0:
        return None
    return {k: round(float(np.percentile(v, p)), 3) for k, p in (("p10", 10), ("p25", 25), ("median", 50), ("p75", 75), ("p90", 90))} | {"n": int(len(v))}


def summarize(records: list[dict]) -> dict:
    """records: dicts with a 'flat' entry and optional raw lists."""
    keys: list[str] = []
    for r in records:
        for k in r["flat"]:
            if k not in keys:
                keys.append(k)
    s = {k: q([r["flat"].get(k) for r in records]) for k in keys}
    for c in NLCD_CODES:
        s[f"nlcd_{c}"] = q([r.get("nlcd", {}).get(c, 0.0) for r in records]) if records and "nlcd" in records[0] else None
    if records and "nlcd" not in records[0]:
        for c in NLCD_CODES:
            s.pop(f"nlcd_{c}")
    return s


def main():
    ours_dir = os.path.join(D.REPO, ".scratch", "ours-u")
    if "--ours-dir" in sys.argv:
        ours_dir = sys.argv[sys.argv.index("--ours-dir") + 1]
    results = [json.load(open(p)) for p in sorted(glob.glob(os.path.join(D.REALDATA, "results", "*.json")))]
    tiles, btiles, eligible, empty = [], [], {}, {}
    for r in results:
        for t, n in r["eligible"].items():
            eligible[t] = eligible.get(t, 0) + n
        for t, (e, n) in r["empty_check"].items():
            a = empty.setdefault(t, [0, 0]); a[0] += e; a[1] += n
        tiles += r["tiles"]
        btiles += r["bridge_tiles"]
    out_tiles, types = [], {}
    for t in C.TYPES:
        recs = []
        for tl in [x for x in tiles if x["type"] == t]:
            m = tl["metrics"]
            fl = flat(m)
            recs.append({"flat": fl, "nlcd": tl["nlcd"], "m": m, "tile": tl})
            out_tiles.append({k: tl[k] for k in ("id", "type", "state", "county", "fips", "x", "y", "lon", "lat")} | {"nlcd": tl["nlcd"], "metrics": r3(fl)})
        blocks = [b for r in recs for b in r["m"]["block_ha"]]
        spacing = [b for r in recs for b in r["m"]["parallel_spacing_m"]]
        bt = [x for x in btiles if x["type"] == t] + [r["tile"] for r in recs]
        bd = [(x["bridges"] if "bridges" in x else x["metrics"]["bridges"]) for x in bt]
        runs = sum(b["bridge_runs"] for b in bd)
        wet_km = sum(b["road_km_over_water"] for b in bd)
        lens = [v for b in bd for v in b.get("bridge_lengths_m", [])]
        water_km2 = sum(x.get("water", 0.0) for x in bt)
        wet_bt = [(x, b) for x, b in zip(bt, bd) if x.get("water", 0.0) >= C.BRIDGE_WATER[0]]
        types[t] = {
            "n_tiles": len(recs),
            "states": sorted({r["tile"]["state"] for r in recs}),
            "counties": sorted({f'{r["tile"]["state"]} {r["tile"]["county"]}' for r in recs}),
            "eligible_tiles_in_sampled_counties": eligible.get(t, 0),
            "share_of_eligible_with_under_300m_road": (round(empty[t][0] / empty[t][1], 3) if t in empty and empty[t][1] else None),
            "summary": summarize(recs),
            "pooled": {"block_ha": pct(blocks), "parallel_spacing_m": pct(spacing)},
            "bridges": {"tiles_used": len(bt), "bridge_runs": runs, "tiles_with_bridges": sum(1 for b in bd if b["bridge_runs"] > 0),
                        "road_km_over_water": round(wet_km, 3), "bridges_per_km_of_water_crossing": (round(runs / wet_km, 3) if wet_km > 0 else None),
                        "water_km2": round(water_km2, 3), "bridges_per_km2_of_water": (round(runs / water_km2, 3) if water_km2 > 0 else None),
                        "wet_tiles": len(wet_bt), "wet_tiles_with_a_bridge_share": (round(sum(1 for _, b in wet_bt if b["bridge_runs"] > 0) / len(wet_bt), 3) if wet_bt else None),
                        "bridge_length_m": pct(lens)},
        }
        if t == "city_core":
            dense = [r for r in recs if (r["flat"]["intersections_per_km2"] or 0) >= 50]
            sparse = [r for r in recs if (r["flat"]["intersections_per_km2"] or 0) < 50]
            for nm, sel, rule in (("city_core_gridded", dense, ">= 50 intersections per km2"), ("city_core_commercial", sparse, "< 50 intersections per km2")):
                types[nm] = {"n_tiles": len(sel), "rule": "city_core tiles with " + rule, "summary": summarize(sel),
                             "pooled": {"block_ha": pct([b for r in sel for b in r["m"]["block_ha"]]), "parallel_spacing_m": pct([b for r in sel for b in r["m"]["parallel_spacing_m"]])}}
    ours = []
    for d in sorted(glob.glob(os.path.join(ours_dir, "*", "map.json"))):
        import ours as O
        m = O.measure(os.path.dirname(d))
        mp = m["map"]
        ours.append({"name": os.path.basename(os.path.dirname(d)), "map": mp, "flat": flat(m) | {"buildings_per_km2": mp["buildings"] / mp["area_km2"], "trees_per_km2": mp["trees"] / mp["area_km2"], "bridges_per_map": mp["bridges"]}, "block_ha": m["block_ha"], "parallel_spacing_m": m["parallel_spacing_m"]})
    ours_out = {"maps": [{"name": o["name"], **o["map"], "metrics": r3(o["flat"])} for o in ours], "groups": {}}
    for name, pick in (("all", lambda o: True), ("roads_some", lambda o: o["map"]["roads_setting"] == "some"), ("roads_many", lambda o: o["map"]["roads_setting"] == "many"),
                       ("xl_roads_many_2p", lambda o: o["map"]["size"] == "XL" and o["map"]["roads_setting"] == "many" and "4p" not in o["name"])):
        sel = [o for o in ours if pick(o)]
        if sel:
            ours_out["groups"][name] = {"n_maps": len(sel), "summary": summarize([{"flat": o["flat"]} for o in sel]),
                                        "pooled": {"block_ha": pct([b for o in sel for b in o["block_ha"]]), "parallel_spacing_m": pct([b for o in sel for b in o["parallel_spacing_m"]])}}
    for lay in sorted({o["map"]["layout"] for o in ours if o["map"]["layout"]}):
        sel = [o for o in ours if o["map"]["layout"] == lay and o["map"]["roads_setting"] == "many" and o["map"]["size"] == "XL"]
        if sel:
            ours_out["groups"][f"layout_{lay}_xl_many"] = {"n_maps": len(sel), "summary": summarize([{"flat": o["flat"]} for o in sel])}
    doc = {
        "schema": "gen.road-patterns/0",
        "generated": datetime.date.today().isoformat(),
        "sources": {"roads": f"US Census Bureau TIGER/Line {D.TIGER_YEAR} Edges (public domain)", "land_cover": "NLCD 2021 Land Cover L48 via MRLC WCS (USGS, public domain)",
                    "elevation": "USGS 3DEP 1/3 arc-second via Microsoft Planetary Computer (public domain)", "imagery": "USDA NAIP via Microsoft Planetary Computer (public domain)"},
        "tile": {"size_m": 1000, "crs": "EPSG:5070", "grid": "tile (ix, iy) covers x in [ix*1000, (ix+1)*1000) metres, same for y; x,y in tiles[] are the south-west corner"},
        "rules": {"water_max_main": C.MAX_WATER_MAIN, "min_road_m": C.MIN_ROAD_M, "network_classes": ["S1100", "S1200", "S1400", "S1500", "S1630", "S1640", "S1740"]},
        "types": types,
        "ours": ours_out,
        "tiles": out_tiles,
        "bridge_tiles": [{k: x[k] for k in ("id", "type", "state", "county", "x", "y", "water", "bridges")} for x in btiles],
    }
    path = os.path.join(HERE, "road-patterns.json")
    tl, bt_ = doc.pop("tiles"), doc.pop("bridge_tiles")
    body = json.dumps(doc, indent=1, default=float)[:-2]  # drop the closing brace so the two lists go in one record a line
    lines = lambda xs: "[\n" + ",\n".join(" " + json.dumps(x, default=float, separators=(",", ":")) for x in xs) + "\n ]"
    open(path, "w").write(body + ',\n "tiles": ' + lines(tl) + ',\n "bridge_tiles": ' + lines(bt_) + "\n}\n")
    print(path, os.path.getsize(path), "bytes;", {t: v["n_tiles"] for t, v in types.items()}, f"ours maps: {len(ours)}")


if __name__ == "__main__":
    main()
