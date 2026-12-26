"""Road-network measures for one square tile.

Pure geometry: input is a list of Edge (polyline in metres, a TIGER MTFCC class, a bridge flag and the two
topological node ids). Nothing here knows where the data came from, so the same functions measure TIGER tiles
and the roads of our generated maps (ours.py).
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Iterable, Sequence

import numpy as np
from shapely import STRtree
from shapely.geometry import LineString, MultiLineString, Point, box
from shapely.ops import linemerge, polygonize, unary_union

# Classes that make the street network (topology measures). Alleys, walkways, parking aisles and bike paths are left out.
NETWORK_CLASSES = ("S1100", "S1200", "S1400", "S1500", "S1630", "S1640", "S1740")
REPORT_CLASSES = ("S1100", "S1200", "S1400", "S1500")  # the four the brief asks the length share of
ORIENT_BINS = 18  # 10 degree bins over bearing mod 180
CUL_DE_SAC_MAX = 250.0  # a dead-end link shorter than this is a cul-de-sac / stub, in metres


@dataclass
class Edge:
    coords: np.ndarray  # (n, 2) metres
    mtfcc: str = "S1400"
    bridge: bool = False
    f: int | None = None  # topological node ids at the first and last vertex
    t: int | None = None


def snap_ids(edges: Sequence[Edge], tol: float = 0.01) -> list[Edge]:
    """Give nodes ids from snapped end coordinates (for geometry that did not come with TNIDs)."""
    ids: dict[tuple[int, int], int] = {}

    def nid(p) -> int:
        k = (round(p[0] / tol), round(p[1] / tol))
        return ids.setdefault(k, len(ids) + 1)

    return [Edge(e.coords, e.mtfcc, e.bridge, nid(e.coords[0]), nid(e.coords[-1])) for e in edges]


# ---------------------------------------------------------------- clipping

@dataclass
class Piece:
    line: LineString
    mtfcc: str
    bridge: bool
    f: int | None  # None where the piece was cut by the box
    t: int | None
    src: int


def _same(a, b, tol=0.05) -> bool:
    return abs(a[0] - b[0]) <= tol and abs(a[1] - b[1]) <= tol


def clip(edges: Iterable[Edge], bx: tuple[float, float, float, float]) -> list[Piece]:
    rect = box(*bx)
    out: list[Piece] = []
    for si, e in enumerate(edges):
        if len(e.coords) < 2:
            continue
        ls = LineString(e.coords)
        if not ls.intersects(rect):
            continue
        g = ls.intersection(rect)
        parts = [g] if isinstance(g, LineString) else list(getattr(g, "geoms", []))
        for p in parts:
            if not isinstance(p, LineString) or p.length < 0.05:
                continue
            c = list(p.coords)
            f = e.f if _same(c[0], e.coords[0]) else (e.t if _same(c[0], e.coords[-1]) else None)
            t = e.t if _same(c[-1], e.coords[-1]) else (e.f if _same(c[-1], e.coords[0]) else None)
            out.append(Piece(p, e.mtfcc, e.bridge, f, t, si))
    return out


# ---------------------------------------------------------------- helpers

def _bearing(dx: float, dy: float) -> float:
    return math.degrees(math.atan2(dx, dy)) % 360.0  # compass-style, only differences matter


def _segments(line: LineString) -> np.ndarray:
    c = np.asarray(line.coords)
    return np.hstack([c[:-1], c[1:]])


def orientation_stats(pieces: Sequence[Piece]) -> dict:
    """Length-weighted bearing histogram: entropy, Boeing's orientation order and the best grid alignment."""
    lens: list[float] = []
    bears: list[float] = []
    for p in pieces:
        s = _segments(p.line)
        if len(s) == 0:
            continue
        dx, dy = s[:, 2] - s[:, 0], s[:, 3] - s[:, 1]
        ln = np.hypot(dx, dy)
        keep = ln > 0.5
        lens.extend(ln[keep]); bears.extend(np.degrees(np.arctan2(dx[keep], dy[keep])) % 180.0)
    if not lens:
        return {"orientation_entropy": None, "orientation_order": None, "grid_alignment": None}
    lens_a, b = np.asarray(lens), np.asarray(bears)
    idx = np.rint(b / (180.0 / ORIENT_BINS)).astype(int) % ORIENT_BINS
    h = np.bincount(idx, weights=lens_a, minlength=ORIENT_BINS)
    pr = h / h.sum()
    nz = pr[pr > 0]
    ent = float(-(nz * np.log(nz)).sum())
    hg, hmax = math.log(2.0), math.log(ORIENT_BINS)
    order = 1.0 - ((ent - hg) / (hmax - hg)) ** 2
    best = 0.0
    for th in np.arange(0.0, 90.0, 2.0):
        d1 = np.abs((b - th + 90.0) % 180.0 - 90.0)  # distance to th (mod 180)
        d2 = np.abs((b - th - 90.0 + 90.0) % 180.0 - 90.0)
        share = float(lens_a[(d1 <= 10.0) | (d2 <= 10.0)].sum() / lens_a.sum())
        best = max(best, share)
    return {"orientation_entropy": ent, "orientation_order": float(max(0.0, min(1.0, order))), "grid_alignment": best}


def _bearing_at_node(line: LineString, at_start: bool, dist: float = 25.0) -> float:
    ln = line.length
    d = min(dist, ln)
    if at_start:
        a, b = line.interpolate(0), line.interpolate(d)
    else:
        a, b = line.interpolate(ln), line.interpolate(ln - d)
    return _bearing(b.x - a.x, b.y - a.y)


def _turning(line: LineString, tol: float = 3.0) -> float:
    s = line.simplify(tol)
    c = np.asarray(s.coords)
    if len(c) < 3:
        return 0.0
    d = np.diff(c, axis=0)
    h = np.arctan2(d[:, 0], d[:, 1])
    dh = np.abs((np.diff(h) + math.pi) % (2 * math.pi) - math.pi)
    return float(np.degrees(dh).sum())


# ---------------------------------------------------------------- graph

def _graph(pieces: Sequence[Piece]):
    """Degree per interior node and links (chains of pieces joined at degree-2 nodes)."""
    deg: dict[int, int] = {}
    inc: dict[int, list[tuple[int, bool]]] = {}  # node -> [(piece index, node is the start)]
    for i, p in enumerate(pieces):
        for nid, start in ((p.f, True), (p.t, False)):
            if nid is None:
                continue
            deg[nid] = deg.get(nid, 0) + 1
            inc.setdefault(nid, []).append((i, start))
    parent = list(range(len(pieces)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for nid, d in deg.items():
        if d == 2:
            (a, _), (b, _) = inc[nid]
            parent[find(a)] = find(b)
    links: dict[int, list[int]] = {}
    for i in range(len(pieces)):
        links.setdefault(find(i), []).append(i)
    return deg, inc, list(links.values())


# ---------------------------------------------------------------- main measure

def tile_metrics(edges: Sequence[Edge], tile: tuple[float, float, float, float], window: float = 1000.0) -> dict:
    """All road measures of the tile box (x0, y0, x1, y1) in metres. `edges` should cover the tile plus `window` around it."""
    x0, y0, x1, y1 = tile
    area_km2 = (x1 - x0) * (y1 - y0) / 1e6
    pieces = clip(edges, tile)
    out: dict = {}
    by_class: dict[str, float] = {}
    for p in pieces:
        by_class[p.mtfcc] = by_class.get(p.mtfcc, 0.0) + p.line.length
    out["road_km_per_km2_by_class"] = {k: v / 1000.0 / area_km2 for k, v in sorted(by_class.items())}
    net = [p for p in pieces if p.mtfcc in NETWORK_CLASSES]
    total = sum(p.line.length for p in net)
    out["network_km_per_km2"] = total / 1000.0 / area_km2
    out["class_share"] = {c: (sum(p.line.length for p in net if p.mtfcc == c) / total if total else 0.0) for c in REPORT_CLASSES}
    out["class_share"]["other"] = (1.0 - sum(out["class_share"].values())) if total else 0.0
    if not net:
        out.update({k: None for k in ("intersections_per_km2", "dead_ends_per_km2", "degree_mix", "dead_end_node_share", "dead_end_length_share",
                                      "cul_de_sac_per_km2", "junction_right_share", "junction_acute_share", "sinuosity_median", "sinuosity_p90",
                                      "curvature_deg_per_km", "orientation_entropy", "orientation_order", "grid_alignment",
                                      "block_ha", "parallel_spacing_m")})
        out["block_ha"] = []
        out["parallel_spacing_m"] = []
        return out

    deg, inc, links = _graph(net)
    n1 = sum(1 for d in deg.values() if d == 1)
    n3 = sum(1 for d in deg.values() if d == 3)
    n4 = sum(1 for d in deg.values() if d == 4)
    n5 = sum(1 for d in deg.values() if d >= 5)
    nodes = n1 + n3 + n4 + n5
    out["intersections_per_km2"] = (n3 + n4 + n5) / area_km2
    out["dead_ends_per_km2"] = n1 / area_km2
    out["degree_mix"] = {"dead_end": n1 / nodes, "T": n3 / nodes, "four_way": n4 / nodes, "five_plus": n5 / nodes} if nodes else None
    out["dead_end_node_share"] = n1 / nodes if nodes else None

    # links: dead-end length share, cul-de-sacs, sinuosity
    dead_len = 0.0
    cds = 0
    sin: list[float] = []
    for members in links:
        ps = [net[i] for i in members]
        ends = [nid for i in members for nid in (net[i].f, net[i].t) if nid is not None and deg.get(nid) != 2]
        ln = sum(p.line.length for p in ps)
        is_dead = any(deg.get(nid) == 1 for nid in ends)
        if is_dead:
            dead_len += ln
            if ln <= CUL_DE_SAC_MAX:
                cds += 1
        m = linemerge([p.line for p in ps]) if len(ps) > 1 else ps[0].line
        if isinstance(m, LineString) and ln >= 50.0:
            c = m.coords
            chord = math.hypot(c[-1][0] - c[0][0], c[-1][1] - c[0][1])
            if chord > 1.0:
                sin.append(ln / chord)
    out["dead_end_length_share"] = dead_len / total
    out["cul_de_sac_per_km2"] = cds / area_km2
    out["sinuosity_median"] = float(np.median(sin)) if sin else None
    out["sinuosity_p90"] = float(np.percentile(sin, 90)) if sin else None
    out["curvature_deg_per_km"] = sum(_turning(p.line) for p in net) / (total / 1000.0)

    # junction angles
    gaps: list[float] = []
    for nid, d in deg.items():
        if d < 3:
            continue
        bs = sorted(_bearing_at_node(net[i].line, st) for i, st in inc[nid])
        for a, b in zip(bs, bs[1:] + [bs[0] + 360.0]):
            gaps.append(b - a)
    if gaps:
        g = np.asarray(gaps)
        out["junction_right_share"] = float(((g >= 75) & (g <= 105)).mean())
        out["junction_acute_share"] = float((g < 60).mean())
    else:
        out["junction_right_share"] = out["junction_acute_share"] = None
    out.update(orientation_stats(net))

    # blocks and parallel spacing use the wider window
    wb = (x0 - window, y0 - window, x1 + window, y1 + window)
    wpieces = [p for p in clip(edges, wb) if p.mtfcc in NETWORK_CLASSES]
    out["block_ha"] = block_areas([p for p in wpieces if not p.bridge], tile, wb)
    out["parallel_spacing_m"] = parallel_spacing(wpieces, tile)
    return out


def block_areas(wpieces: Sequence[Piece], tile, wb) -> list[float]:
    if not wpieces:
        return []
    merged = unary_union([p.line for p in wpieces] + [box(*wb).exterior])
    tbox = box(*tile)
    wedge = box(*wb).exterior
    out = []
    for poly in polygonize(merged):
        if poly.area < 500.0 or poly.intersects(wedge):
            continue
        if tbox.contains(poly.representative_point()):
            out.append(poly.area / 1e4)
    return out


def parallel_spacing(wpieces: Sequence[Piece], tile, step: float = 30.0, reach: float = 600.0, min_d: float = 20.0, tol_deg: float = 20.0) -> list[float]:
    """From points along each road, shoot a ray out each side; the first road it meets counts when it runs within tol of parallel."""
    if len(wpieces) < 2:
        return []
    lines = [p.line for p in wpieces]
    tree = STRtree(lines)
    tbox = box(*tile)
    res: list[float] = []
    for si, ln in enumerate(lines):
        L = ln.length
        k = max(1, int(L // step))
        for j in range(k):
            s = (j + 0.5) * L / k
            pt = ln.interpolate(s)
            if not tbox.contains(pt):
                continue
            a, b = ln.interpolate(max(0.0, s - 5.0)), ln.interpolate(min(L, s + 5.0))
            dx, dy = b.x - a.x, b.y - a.y
            n = math.hypot(dx, dy)
            if n < 1e-6:
                continue
            ux, uy = dx / n, dy / n
            bear = math.degrees(math.atan2(ux, uy)) % 180.0
            for side in (-1.0, 1.0):
                nx, ny = -uy * side, ux * side
                ray = LineString([(pt.x + nx * 1.0, pt.y + ny * 1.0), (pt.x + nx * reach, pt.y + ny * reach)])
                best = None
                for hi in tree.query(ray, predicate="intersects"):
                    if hi == si:
                        continue
                    ip = lines[hi].intersection(ray)
                    if ip.is_empty:
                        continue
                    if not isinstance(ip, Point):
                        ip = min(getattr(ip, "geoms", [ip]), key=lambda g: pt.distance(g)).centroid
                    d = math.hypot(ip.x - pt.x, ip.y - pt.y)
                    if best is None or d < best[0]:
                        best = (d, hi, ip)
                if best is None:
                    continue
                d, hi, ip = best
                tl = lines[hi]
                sp = tl.project(ip)
                p1, p2 = tl.interpolate(max(0.0, sp - 5.0)), tl.interpolate(min(tl.length, sp + 5.0))
                tb = math.degrees(math.atan2(p2.x - p1.x, p2.y - p1.y)) % 180.0
                diff = abs((tb - bear + 90.0) % 180.0 - 90.0)
                if diff <= tol_deg and d >= min_d:
                    res.append(d)
    return res


# ---------------------------------------------------------------- bridges

def bridge_stats(edges: Sequence[Edge], tile, water_mask_fn=None) -> dict:
    """Bridge runs (connected bridge-flagged edges) in the tile, their length, and road length over (or beside) water.

    water_mask_fn(x, y) -> bool array: True where the point is open water.
    """
    pieces = [p for p in clip(edges, tile) if p.mtfcc in NETWORK_CLASSES]
    br = [p for p in pieces if p.bridge]
    parent = list(range(len(br)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    seen: dict[int, int] = {}
    for i, p in enumerate(br):
        for nid in (p.f, p.t):
            if nid is None:
                continue
            if nid in seen:
                parent[find(i)] = find(seen[nid])
            else:
                seen[nid] = i
    comp_len: dict[int, float] = {}
    for i, p in enumerate(br):
        comp_len[find(i)] = comp_len.get(find(i), 0.0) + p.line.length
    runs = len(comp_len)
    wet_len = 0.0
    if water_mask_fn is not None:
        for p in pieces:
            n = max(2, int(p.line.length // 10))
            ds = np.linspace(0, p.line.length, n)
            xs = np.array([p.line.interpolate(d).x for d in ds]); ys = np.array([p.line.interpolate(d).y for d in ds])
            wet_len += float(water_mask_fn(xs, ys).sum()) * p.line.length / n
    return {"bridge_runs": runs, "bridge_lengths_m": sorted(round(v, 1) for v in comp_len.values()), "bridge_km": sum(p.line.length for p in br) / 1000.0, "road_km_over_water": wet_len / 1000.0}


# ---------------------------------------------------------------- grade vs slope

def grade_stats(edges: Sequence[Edge], tile, dem: np.ndarray, x_origin: float, y_origin: float, res: float, step: float = 30.0) -> dict:
    """dem[r, c] holds metres of elevation at x = x_origin + (c + .5) res, y = y_origin - (r + .5) res (north-up).

    Road grade is the rise over `step` metres along the road; terrain slope is the gradient magnitude at the same place.
    """
    from scipy.ndimage import gaussian_filter, map_coordinates

    z = gaussian_filter(dem.astype(float), 1.0)
    gy, gx = np.gradient(z, -res, res)  # d/dy (north), d/dx (east)

    def sample(arr, x, y):
        c = (np.asarray(x) - x_origin) / res - 0.5
        r = (y_origin - np.asarray(y)) / res - 0.5
        return map_coordinates(arr, [r, c], order=1, mode="nearest")

    pieces = [p for p in clip(edges, tile) if p.mtfcc in NETWORK_CLASSES and not p.bridge]
    grades, slopes, coss, wts = [], [], [], []
    for p in pieces:
        L = p.line.length
        if L < step:
            continue
        k = int(L // step)
        ds = np.linspace(0, k * step, k + 1)
        pts = [p.line.interpolate(d) for d in ds]
        xs = np.array([q.x for q in pts]); ys = np.array([q.y for q in pts])
        zs = sample(z, xs, ys)
        mx, my = (xs[:-1] + xs[1:]) / 2, (ys[:-1] + ys[1:]) / 2
        g = np.abs(np.diff(zs)) / step
        sx, sy = sample(gx, mx, my), sample(gy, mx, my)
        sl = np.hypot(sx, sy)
        hx, hy = np.diff(xs) / step, np.diff(ys) / step
        dirn = np.abs(sx * hx + sy * hy)
        cs = np.where(sl > 0.03, dirn / np.maximum(sl, 1e-9), np.nan)
        grades.append(g); slopes.append(sl); coss.append(cs)
    ys_all = np.arange(tile[1] + res / 2, tile[3], res)
    xs_all = np.arange(tile[0] + res / 2, tile[2], res)
    xx, yy = np.meshgrid(xs_all, ys_all)
    t_slope = np.hypot(sample(gx, xx.ravel(), yy.ravel()), sample(gy, xx.ravel(), yy.ravel()))
    out = {"terrain_slope_pct_median": float(np.median(t_slope) * 100), "terrain_slope_pct_p90": float(np.percentile(t_slope, 90) * 100)}
    if not grades:
        out.update({"road_grade_pct_median": None, "road_grade_pct_p90": None, "slope_at_roads_pct_median": None, "grade_over_slope": None,
                    "contour_cos_mean": None, "share_grade_over_8pct": None})
        return out
    g, s, c = np.concatenate(grades), np.concatenate(slopes), np.concatenate(coss)
    out["road_grade_pct_median"] = float(np.median(g) * 100)
    out["road_grade_pct_p90"] = float(np.percentile(g, 90) * 100)
    out["slope_at_roads_pct_median"] = float(np.median(s) * 100)
    out["grade_over_slope"] = float(g.mean() / s.mean()) if s.mean() > 1e-6 else None
    cc = c[~np.isnan(c)]
    out["contour_cos_mean"] = float(cc.mean()) if len(cc) >= 5 else None  # 0.64 when roads ignore the terrain, lower when they follow contours
    out["share_grade_over_8pct"] = float((g > 0.08).mean())
    return out
