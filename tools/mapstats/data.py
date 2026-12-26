"""Public-domain data access: Census TIGER/Line edges, NLCD 2021 (MRLC WCS), USGS 3DEP 1/3 arc-second and NAIP (Microsoft Planetary Computer STAC).

Everything is cached under REALDATA (default <repo>/.scratch/realdata, gitignored). All coordinates are EPSG:5070 (NAD83 / CONUS Albers, metres).
"""
from __future__ import annotations

import io
import os
import zipfile

import numpy as np
import requests

from metrics import Edge

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
REALDATA = os.environ.get("MAPSTATS_DATA", os.path.join(REPO, ".scratch", "realdata"))
TIGER_YEAR = 2023
NLCD_WCS = "https://www.mrlc.gov/geoserver/mrlc_download/NLCD_2021_Land_Cover_L48/wcs"
NLCD_ID = "mrlc_download__NLCD_2021_Land_Cover_L48"
STAC = "https://planetarycomputer.microsoft.com/api/stac/v1"
CRS = "EPSG:5070"
BYTES_DOWNLOADED = {"tiger": 0, "nlcd": 0, "dem": 0, "naip": 0}


def _path(*p: str) -> str:
    d = os.path.join(REALDATA, *p[:-1])
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, p[-1])


def tiger_edges(fips: str) -> list[Edge]:
    """Road edges (MTFCC S*) of a county in EPSG:5070."""
    import shapefile
    from pyproj import Transformer

    path = _path("tiger", f"tl_{TIGER_YEAR}_{fips}_edges.zip")
    if not os.path.exists(path):
        r = requests.get(f"https://www2.census.gov/geo/tiger/TIGER{TIGER_YEAR}/EDGES/tl_{TIGER_YEAR}_{fips}_edges.zip", timeout=300)
        r.raise_for_status()
        open(path, "wb").write(r.content)
        BYTES_DOWNLOADED["tiger"] += len(r.content)
    z = zipfile.ZipFile(path)
    names = {n.rsplit(".", 1)[1]: n for n in z.namelist() if n.startswith("tl_")}
    rd = shapefile.Reader(shp=io.BytesIO(z.read(names["shp"])), dbf=io.BytesIO(z.read(names["dbf"])), shx=io.BytesIO(z.read(names["shx"])))
    fields = [f[0] for f in rd.fields[1:]]
    ix = {k: fields.index(k) for k in ("MTFCC", "PASSFLG", "TNIDF", "TNIDT")}
    parts, meta = [], []
    for sr in rd.iterShapeRecords():
        rec = sr.record
        mt = rec[ix["MTFCC"]]
        pts = sr.shape.points
        if not mt or not mt.startswith("S"):
            continue
        if len(pts) < 2 or len(sr.shape.parts) != 1:
            continue
        parts.append(np.asarray(pts, dtype=float))
        meta.append((mt, (rec[ix["PASSFLG"]] or "").strip() == "B", int(rec[ix["TNIDF"]]), int(rec[ix["TNIDT"]])))
    if not parts:
        return []
    allp = np.vstack(parts)
    tr = Transformer.from_crs(4269, 5070, always_xy=True)
    x, y = tr.transform(allp[:, 0], allp[:, 1])
    xy = np.column_stack([x, y])
    out, i = [], 0
    for p, (mt, br, f, t) in zip(parts, meta):
        out.append(Edge(xy[i:i + len(p)], mt, br, f, t))
        i += len(p)
    return out


def bounds_of(edges) -> tuple[float, float, float, float]:
    xs = np.concatenate([e.coords[:, 0] for e in edges]); ys = np.concatenate([e.coords[:, 1] for e in edges])
    return float(xs.min()), float(ys.min()), float(xs.max()), float(ys.max())


def nlcd(bbox: tuple[float, float, float, float]):
    """NLCD 2021 land cover over a 5070 bbox as (uint8 array, x_left, y_top); 30 m pixels on the product's own grid."""
    import rasterio

    x0, y0, x1, y1 = bbox
    key = f"nlcd_{int(x0)}_{int(y0)}_{int(x1)}_{int(y1)}.tif"
    path = _path("nlcd", key)
    if not os.path.exists(path):
        url = f"{NLCD_WCS}?service=WCS&version=2.0.1&request=GetCoverage&coverageId={NLCD_ID}&subset=X({x0},{x1})&subset=Y({y0},{y1})&format=image/tiff"
        r = requests.get(url, timeout=300)
        if r.status_code != 200 or r.headers.get("content-type", "").startswith("application/xml"):
            raise RuntimeError(f"NLCD WCS failed {r.status_code}: {r.text[:200]}")
        open(path, "wb").write(r.content)
        BYTES_DOWNLOADED["nlcd"] += len(r.content)
    with rasterio.open(path) as d:
        a = d.read(1)
        return a, d.transform.c, d.transform.f


def nlcd_big(bbox, chunk: float = 24000.0):
    """NLCD over a larger bbox, fetched in chunks and stitched on the 30 m grid."""
    x0, y0, x1, y1 = bbox
    canvas = np.zeros((int((y1 - y0) // 30) + 4, int((x1 - x0) // 30) + 4), dtype=np.uint8)
    ox, oy = x0, y1  # canvas top-left (approximate; pixel offsets are taken from each chunk's own transform)
    placed = []
    gx = np.arange(x0, x1, chunk); gy = np.arange(y0, y1, chunk)
    for yy in gy:
        for xx in gx:
            a, left, top = nlcd((float(xx), float(yy), float(min(xx + chunk, x1)), float(min(yy + chunk, y1))))
            placed.append((a, left, top))
    left0 = min(p[1] for p in placed); top0 = max(p[2] for p in placed)
    right = max(p[1] + p[0].shape[1] * 30 for p in placed); bottom = min(p[2] - p[0].shape[0] * 30 for p in placed)
    canvas = np.zeros((int(round((top0 - bottom) / 30)), int(round((right - left0) / 30))), dtype=np.uint8)
    for a, left, top in placed:
        c = int(round((left - left0) / 30)); r = int(round((top0 - top) / 30))
        canvas[r:r + a.shape[0], c:c + a.shape[1]] = np.where(a > 0, a, canvas[r:r + a.shape[0], c:c + a.shape[1]])
    return canvas, left0, top0


def _stac():
    import planetary_computer as pc
    import pystac_client

    return pystac_client.Client.open(STAC, modifier=pc.sign_inplace)


def _bbox_4326(b):
    from pyproj import Transformer

    tr = Transformer.from_crs(5070, 4326, always_xy=True)
    xs = [b[0], b[2], b[0], b[2]]; ys = [b[1], b[1], b[3], b[3]]
    lon, lat = tr.transform(xs, ys)
    return [min(lon), min(lat), max(lon), max(lat)]



def _read_into(vrt, bands, bbox, w, h, fill):
    """Read the part of bbox the VRT covers into a (bands, h, w) canvas (a WarpedVRT does not allow boundless reads)."""
    from rasterio.enums import Resampling
    from rasterio.windows import from_bounds

    x0, y0, x1, y1 = bbox
    b = vrt.bounds
    ix0, iy0, ix1, iy1 = max(x0, b.left), max(y0, b.bottom), min(x1, b.right), min(y1, b.top)
    canvas = np.full((len(bands), h, w), fill, dtype=np.float32)
    if ix1 <= ix0 or iy1 <= iy0:
        return canvas
    c0, c1 = int(round((ix0 - x0) / (x1 - x0) * w)), int(round((ix1 - x0) / (x1 - x0) * w))
    r0, r1 = int(round((y1 - iy1) / (y1 - y0) * h)), int(round((y1 - iy0) / (y1 - y0) * h))
    if c1 <= c0 or r1 <= r0:
        return canvas
    a = vrt.read(bands, window=from_bounds(ix0, iy0, ix1, iy1, vrt.transform), out_shape=(len(bands), r1 - r0, c1 - c0), resampling=Resampling.bilinear)
    canvas[:, r0:r1, c0:c1] = a
    return canvas

def dem(bbox: tuple[float, float, float, float], res: float = 10.0):
    """USGS 3DEP 1/3 arc-second seamless DEM over a 5070 bbox, resampled to `res` m: (float32 array, x_left, y_top). Cached per bbox."""
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.vrt import WarpedVRT
    from rasterio.windows import from_bounds

    x0, y0, x1, y1 = [float(v) for v in bbox]
    path = _path("dem", f"dem_{int(x0)}_{int(y0)}_{int(x1)}_{int(y1)}.npy")
    if os.path.exists(path):
        return np.load(path), x0, y1
    w, h = int(round((x1 - x0) / res)), int(round((y1 - y0) / res))
    out = np.full((h, w), np.nan, dtype=np.float32)
    items = [i for i in _stac().search(collections=["3dep-seamless"], bbox=_bbox_4326(bbox)).items() if i.properties.get("gsd") == 10]
    for it in items:
        with rasterio.open(it.assets["data"].href) as src:
            with WarpedVRT(src, crs=CRS, resampling=Resampling.bilinear, nodata=-999999) as vrt:
                a = _read_into(vrt, [1], (x0, y0, x1, y1), w, h, -999999)[0]
                BYTES_DOWNLOADED["dem"] += a.nbytes // 6
        a[a < -9000] = np.nan
        out = np.where(np.isnan(out), a, out)
    np.save(path, out)
    return out, x0, y1


def naip_rgb(bbox: tuple[float, float, float, float], px: int = 1000):
    """NAIP aerial photo over a 5070 bbox as (px, px, 3) uint8 plus the capture year. Newest imagery first, gaps filled from older."""
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.vrt import WarpedVRT
    from rasterio.windows import from_bounds

    x0, y0, x1, y1 = [float(v) for v in bbox]
    items = sorted(_stac().search(collections=["naip"], bbox=_bbox_4326(bbox)).items(), key=lambda i: i.datetime, reverse=True)
    img = np.zeros((px, px, 3), dtype=np.uint8)
    year = None
    for it in items:
        with rasterio.open(it.assets["image"].href) as src:
            with WarpedVRT(src, crs=CRS, resampling=Resampling.bilinear, nodata=0) as vrt:
                a = _read_into(vrt, [1, 2, 3], (x0, y0, x1, y1), px, px, 0)
        a = np.moveaxis(np.clip(a, 0, 255).astype(np.uint8), 0, -1)
        empty = img.sum(axis=2) == 0
        if empty.all():
            year = it.datetime.year
        img[empty] = a[empty]
        if not (img.sum(axis=2) == 0).any():
            break
    return img, year


def county_polygon(fips: str):
    """Census cartographic-boundary polygon of a county (1:500k, generalised) in EPSG:5070."""
    import shapefile
    from pyproj import Transformer
    from shapely.geometry import shape
    from shapely.ops import transform

    path = _path("tiger", "cb_2023_us_county_500k.zip")
    if not os.path.exists(path):
        r = requests.get("https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_county_500k.zip", timeout=300)
        r.raise_for_status()
        open(path, "wb").write(r.content)
        BYTES_DOWNLOADED["tiger"] += len(r.content)
    z = zipfile.ZipFile(path)
    names = {n.rsplit(".", 1)[1]: n for n in z.namelist() if n.startswith("cb_")}
    rd = shapefile.Reader(shp=io.BytesIO(z.read(names["shp"])), dbf=io.BytesIO(z.read(names["dbf"])), shx=io.BytesIO(z.read(names["shx"])))
    fields = [f[0] for f in rd.fields[1:]]
    gi = fields.index("GEOID")
    for sr in rd.iterShapeRecords():
        if sr.record[gi] == fips:
            tr = Transformer.from_crs(4269, 5070, always_xy=True)
            return transform(tr.transform, shape(sr.shape.__geo_interface__))
    raise KeyError(fips)
