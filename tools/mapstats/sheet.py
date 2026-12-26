"""Build docs/research/road-patterns-sheet.webp: per type, real NAIP tiles with TIGER roads (left) and our generated maps with their roads drawn the same way (right).

    python tools/mapstats/sheet.py [--ours-dir .scratch/ours-u]
Needs road-patterns.json (aggregate.py). Aerial photos: USDA NAIP (public domain); roads: US Census TIGER/Line.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import data as D  # noqa: E402
import metrics as M  # noqa: E402

PANEL = 420
SS = 2
LABEL_W = 250
GAP = 14
COLORS = {"S1100": (255, 70, 70), "S1200": (255, 150, 30), "S1400": (255, 240, 60), "S1500": (80, 220, 255)}
OTHER = (230, 230, 230)
BRIDGE = (255, 60, 255)
WIDTH = {"S1100": 6, "S1200": 5, "S1400": 3, "S1500": 3}
TYPE_LABEL = {"rural_farmland": "Rural farmland", "rural_forest": "Rural forest", "small_town": "Small town", "suburb": "Suburb", "city_core": "City core"}
REPRESENTATIVE_KEYS = ("network_km_per_km2", "intersections_per_km2", "orientation_order", "deg_dead_end")


def font(size, bold=False):
    for p in ("/System/Library/Fonts/Helvetica.ttc", "/System/Library/Fonts/Supplemental/Arial.ttf"):
        if os.path.exists(p):
            return ImageFont.truetype(p, size, index=1 if bold and p.endswith(".ttc") else 0)
    return ImageFont.load_default(size)


def pick_real(doc, t, n=3):
    tiles = [x for x in doc["tiles"] if x["type"] == t]
    keys = REPRESENTATIVE_KEYS
    med = np.array([doc["types"][t]["summary"][k]["median"] or 0.0 for k in keys])
    sd = np.array([max(1e-6, np.std([x["metrics"].get(k) or 0.0 for x in tiles])) for k in keys])
    scored = sorted(tiles, key=lambda x: float((((np.array([x["metrics"].get(k) or 0.0 for k in keys]) - med) / sd) ** 2).sum()))
    chosen: list = []
    for x in scored:  # closest to the type's median first, preferring a new county each time
        if all(x["fips"] != c["fips"] for c in chosen):
            chosen.append(x)
        if len(chosen) == n:
            break
    for x in scored:
        if len(chosen) == n:
            break
        if x not in chosen:
            chosen.append(x)
    return chosen


def draw_panel(base: Image.Image, lines, px_per_m: float, flip_y_from: float):
    """base is square; lines = [(coords (n,2) metres in tile frame, mtfcc, bridge)]. Returns a PANEL x PANEL image."""
    big = base.convert("RGB").resize((PANEL * SS, PANEL * SS), Image.LANCZOS)
    d = ImageDraw.Draw(big)
    k = px_per_m * SS
    for coords, mt, br in sorted(lines, key=lambda l: (l[1] in COLORS, l[1] == "S1100")):
        pts = [(float(x) * k, (flip_y_from - float(y)) * k) for x, y in coords]
        col = BRIDGE if br else COLORS.get(mt, OTHER)
        w = (WIDTH.get(mt, 2) + (2 if br else 0)) * SS // 2
        d.line(pts, fill=col, width=max(2, w), joint="curve")
    return big.resize((PANEL, PANEL), Image.LANCZOS)


def real_panel(rec, edges_by_fips):
    path = os.path.join(D.REALDATA, "naip", f"{rec['id']}.png")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if os.path.exists(path):
        img = Image.open(path)
    else:
        bbox = (rec["x"], rec["y"], rec["x"] + 1000.0, rec["y"] + 1000.0)
        arr, year = D.naip_rgb(bbox, 1000)
        img = Image.fromarray(arr)
        img.save(path)
    edges = edges_by_fips.setdefault(rec["fips"], D.tiger_edges(rec["fips"]))
    pieces = M.clip([e for e in edges if np.all(np.abs(e.coords.mean(axis=0) - [rec["x"] + 500, rec["y"] + 500]) < 1800)], (rec["x"], rec["y"], rec["x"] + 1000.0, rec["y"] + 1000.0))
    lines = [(np.asarray(p.line.coords) - [rec["x"], rec["y"]], p.mtfcc, p.bridge) for p in pieces if p.mtfcc.startswith("S") and p.mtfcc not in ("S1780",)]
    return draw_panel(img, lines, PANEL / 1000.0, 1000.0)


def our_panel(name, ours_dir, meta):
    import ours as O

    folder = os.path.join(ours_dir, name)
    out = os.path.join(D.REPO, ".scratch", "ours-compiled", name)
    m = json.load(open(os.path.join(folder, "map.json")))
    prev = os.path.join(out, "maps", m["meta"]["id"], "preview.png")
    if not os.path.exists(prev):
        subprocess.run(["npm", "run", "-s", "map", "--", "compile", folder, "--palette", "u2050", "--out", out], cwd=D.REPO, check=True, capture_output=True)
    img = Image.open(prev).convert("RGB")
    w_m = meta["width_m"]
    mpp = w_m / img.width  # metres per preview pixel
    margin = (w_m - 1000.0) / 2.0
    c0 = int(round(margin / mpp))
    crop = img.crop((c0, c0, img.width - c0, img.height - c0))
    roads = [[(p[0] / O.UNITS_PER_M - margin, p[1] / O.UNITS_PER_M - margin) for p in r["points"]] for r in m["roads"]]
    lines = [(np.asarray(r), "S1400", False) for r in roads if len(r) >= 2]
    # bridges as a heavy segment between their abutments
    for b in m.get("bridges", []):
        lines.append((np.array([[b["from"][0] / O.UNITS_PER_M - margin, b["from"][1] / O.UNITS_PER_M - margin], [b["to"][0] / O.UNITS_PER_M - margin, b["to"][1] / O.UNITS_PER_M - margin]]), "S1400", True))
    return draw_panel(crop, lines, PANEL / 1000.0, 1000.0)


def caption(d, xy, mt: dict, head: str, f_small, f_b):
    x, y = xy
    d.text((x, y), head, fill=(20, 20, 20), font=f_b)
    g = lambda k, fmt: (fmt % mt[k]) if mt.get(k) is not None else "-"
    d.text((x, y + 17), f"{g('network_km_per_km2', '%.1f')} km/km2   {g('intersections_per_km2', '%.0f')} junctions/km2", fill=(40, 40, 40), font=f_small)
    d.text((x, y + 32), f"dead ends {g('deg_dead_end', '%.0f%%') if mt.get('deg_dead_end') is None else '%.0f%%' % (100 * mt['deg_dead_end'])}   4-way {'-' if mt.get('deg_four_way') is None else '%.0f%%' % (100 * mt['deg_four_way'])}   order {g('orientation_order', '%.2f')}", fill=(40, 40, 40), font=f_small)
    bh = mt.get("block_ha_median")
    d.text((x, y + 47), f"block {'-' if bh is None else '%.1f ha' % bh}   spacing {g('parallel_spacing_median', '%.0f')} m", fill=(40, 40, 40), font=f_small)


def main():
    ours_dir = os.path.join(D.REPO, ".scratch", "ours-u")
    if "--ours-dir" in sys.argv:
        ours_dir = sys.argv[sys.argv.index("--ours-dir") + 1]
    doc = json.load(open(os.path.join(HERE, "road-patterns.json")))
    maps = doc["ours"]["maps"]
    xl_many = [m for m in maps if m["size"] == "XL" and m["roads_setting"] == "many"]
    types = ("rural_farmland", "rural_forest", "small_town", "suburb", "city_core")
    row_h = PANEL + 74
    head_h = 96
    foot_h = 40 + 24 * 9
    W = LABEL_W + 3 * (PANEL + GAP) + 30 + 2 * (PANEL + GAP)
    H = head_h + row_h * len(types) + foot_h
    sheet = Image.new("RGB", (W, H), (246, 244, 238))
    d = ImageDraw.Draw(sheet)
    f_h1, f_h2, f_b, f_s = font(30, True), font(15), font(14, True), font(13)
    d.text((24, 18), "Roads in real places and in our generated maps (1 km squares, same scale)", fill=(15, 15, 15), font=f_h1)
    d.text((24, 58), "Left: USDA NAIP aerial photo with US Census TIGER/Line roads. Right: generator 1.3.0 maps (roads=many, XL), cropped to the central 1 km, roads drawn the same way, measured by the same tool.", fill=(60, 60, 60), font=f_h2)
    d.text((24, 76), "Road colours: red S1100 primary, orange S1200 secondary, yellow S1400 local, cyan S1500 track, magenta bridge. Each tile is picked as the one nearest its type's median.", fill=(60, 60, 60), font=f_h2)
    edges_by_fips: dict = {}
    used: set = set()
    for r, t in enumerate(types):
        y0 = head_h + r * row_h
        s = doc["types"][t]["summary"]
        d.text((20, y0 + 6), TYPE_LABEL[t], fill=(15, 15, 15), font=font(24, True))
        d.text((20, y0 + 40), f"{doc['types'][t]['n_tiles']} tiles measured", fill=(70, 70, 70), font=f_s)
        yy = y0 + 62
        for line in (f"{s['network_km_per_km2']['median']:.1f} km of road / km2", f"{s['intersections_per_km2']['median']:.0f} junctions / km2",
                     f"dead ends {100 * s['deg_dead_end']['median']:.0f}%, 4-way {100 * s['deg_four_way']['median']:.0f}%", f"orientation order {s['orientation_order']['median']:.2f}",
                     "block " + ("-" if s["block_ha_median"]["median"] is None else f"{s['block_ha_median']['median']:.1f} ha"), f"parallel roads {s['parallel_spacing_median']['median']:.0f} m apart"):
            d.text((20, yy), line, fill=(30, 30, 30), font=f_s)
            yy += 18
        d.text((20, yy + 6), "(type medians)", fill=(110, 110, 110), font=f_s)
        for i, rec in enumerate(pick_real(doc, t)):
            x = LABEL_W + i * (PANEL + GAP)
            sheet.paste(real_panel(rec, edges_by_fips), (x, y0))
            caption(d, (x, y0 + PANEL + 4), rec["metrics"], f"{rec['state']} {rec['county']} ({rec['lat']:.3f}, {rec['lon']:.3f})", f_s, f_b)
        med = s["network_km_per_km2"]["median"]
        ranked = sorted([m for m in xl_many if m["name"] not in used], key=lambda m: abs(np.log((m["metrics"].get("network_km_per_km2") or 0.01) / med)))
        for i, mp in enumerate(ranked[:2]):
            used.add(mp["name"])
            x = LABEL_W + 3 * (PANEL + GAP) + 30 + i * (PANEL + GAP)
            sheet.paste(our_panel(mp["name"], ours_dir, mp), (x, y0))
            caption(d, (x, y0 + PANEL + 4), mp["metrics"], f"ours: {mp['name']}", f_s, f_b)
    # table of medians
    y = head_h + row_h * len(types) + 10
    cols = [("km/km2", "network_km_per_km2", "%.1f"), ("junctions/km2", "intersections_per_km2", "%.0f"), ("dead-end share", "deg_dead_end", "%.0f%%*"), ("4-way share", "deg_four_way", "%.0f%%*"), ("orientation order", "orientation_order", "%.2f"),
            ("block ha", "block_ha_median", "%.1f"), ("parallel gap m", "parallel_spacing_median", "%.0f"), ("S1100+S1200 share", None, "%.0f%%*"), ("bridges per tile/map", None, "%.2f")]
    d.text((20, y), "Medians: real type (tool run on TIGER tiles) vs ours (same tool run on our maps)", fill=(15, 15, 15), font=f_b)
    xs = [20, 250] + [250 + 170 * k for k in range(1, len(cols) + 1)]
    for k, (hdr, _, _) in enumerate(cols):
        d.text((xs[k + 1] - 0, y + 22), hdr, fill=(60, 60, 60), font=f_s)
    rows = [(TYPE_LABEL[t], doc["types"][t]["summary"], doc["types"][t]["bridges"]) for t in types]
    g = doc["ours"]["groups"]
    rows += [("OURS roads=some (all maps)", g["roads_some"]["summary"], None), ("OURS roads=many (all maps)", g["roads_many"]["summary"], None)]
    for i, (nm, s, br) in enumerate(rows):
        yy = y + 42 + i * 24
        d.text((20, yy), nm, fill=(15, 15, 15) if not nm.startswith("OURS") else (160, 30, 30), font=f_b)
        for k, (hdr, key, fmt) in enumerate(cols):
            if key is None and hdr.startswith("S1100"):
                v = (s["share_S1100"]["median"] or 0) + (s["share_S1200"]["median"] or 0)
                v = 100 * v
            elif key is None:
                v = None if br is None else br["bridge_runs"] / max(1, br["tiles_used"])
                if br is None:
                    v = g["roads_many"]["summary"].get("bridges_per_map", {}).get("median") if nm.endswith("(all maps)") and "many" in nm else g["roads_some"]["summary"].get("bridges_per_map", {}).get("median")
            else:
                v = s[key]["median"]
                if v is not None and "%%" in fmt:
                    v *= 100
            d.text((xs[k + 1], yy), "-" if v is None else fmt.replace("*", "") % v, fill=(30, 30, 30), font=f_s)
    d.text((20, H - 26), "Sources: USDA NAIP imagery (public domain). US Census Bureau TIGER/Line 2023 roads. USGS NLCD 2021. USGS 3DEP elevation. Tool: tools/mapstats.", fill=(90, 90, 90), font=f_s)
    out = os.path.join(D.REPO, "docs", "research", "road-patterns-sheet.webp")
    for q in (82, 74, 66, 58):
        sheet.save(out, "WEBP", quality=q, method=6)
        if os.path.getsize(out) < 1_950_000:
            break
    print(out, sheet.size, os.path.getsize(out), "bytes, quality", q)


if __name__ == "__main__":
    main()
