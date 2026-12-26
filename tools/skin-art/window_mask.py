"""Window masks for the village atlas pages (docs/plans/window-lighting.md). numpy and Pillow only, no Blender, so the tests import it.

The art has one mesh per building and no separate glass: the windows are painted texels, and the bake's UV islands are hundreds of tiny pieces, so a window is
spread over many of them. A window therefore cannot be found in texture space. This tool finds the windows in 3D (it lays every wall out flat, 2 cells to the unit),
and writes them back into texture space as a mask the game shader reads (apps/game/src/render/propTint.ts), so nothing but a real window can glow.

    windows, layouts = find_windows(mesh, page_rgb)        # one mesh (positions, triangles, UVs) and its page's colour, per wall plane
    masks = bake_page(meshes, page_rgb, ...)               # the RGBA mask of a page, 1024 for a 2048 page

The mask (RGBA8, linear, the page's own UVs, row 0 the top):
    R  glass coverage 0..1 (softened about one texel)
    G  the window's rank: constant over the window, spread evenly over a building's windows, so a share s of them lights exactly round(s * n) windows
    B  height in the window: 0 at the sill, 1 at the top
    A  position across the window 0..1

What a window is: a patch of the wall that is not wall paint (it is darker than the wall: glass, frame, shutters, the reveal), window-sized, roughly rectangular and ringed
by wall paint. Cracks, grime and roof edges are not blobs of that size; the chimney, an air-conditioning unit on a roof and the sky between gables have no wall round them; a door
starts at the ground.
"""
import hashlib, json, os, struct, sys
import numpy as np
import scipy.ndimage as ndi
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from team_mask import label_regions, pad_into_margin

CELL = 0.5                  # model units per layout cell
UP_MAX = 0.3                # a triangle is wall when |normal.y| is below this (the glb is Y up)
FACE_MIN = 0.8              # ... and a wall face when its normal is this much along one horizontal axis
WIN_W = (1.5, 22.0)         # a window's width and height, units
WIN_H = (2.0, 22.0)
MIN_FILL = 0.5              # the share of its box a window blob fills
DOOR_BOTTOM = 2.2           # a blob under 8 units wide that starts this near the ground is a door
# rel: a cell is not wall when its luminance is under this share of the wall's median; surround: the share of the cells 2 to 5 cells round a blob that must be wall;
# recess: how much shallower than the wall round it a cell is when it is part of a window (0 turns the test off); contrast: the most a window's mean luminance may be of the wall's round it; close: closing iterations (joins the panes of one window)
DEFAULTS = dict(cell=CELL, rel=0.62, surround=0.4, contrast=0.6, recess=0.3, close=1, ref_pct=70, ref_size=15)


def to_linear(srgb):
    c = np.asarray(srgb, dtype=np.float64) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def page_size(img):
    """(width, height) of a page image or mask array (rows first): the last page of a family can be narrower than it is tall (1024 x 2048)."""
    return img.shape[1], img.shape[0]


def rasterize(pos, tris, uv, size):
    """Every texel of a page image whose centre is inside a triangle of the mesh, with its model-space position. `size` is the page's side, or (width, height) for a page
    that is not square; uv in 0..1, column = u * width, row = v * height. Returns (x, y, position (n, 3), triangle number (n,)). A texel two triangles share goes to the later one."""
    W, H = (size, size) if np.isscalar(size) else size
    p = np.asarray(uv, dtype=np.float64) * (W, H)
    xs, ys, ps, ts = [], [], [], []
    for t, tri in enumerate(tris):
        q = p[tri]
        x0, y0 = np.floor(q.min(0)).astype(int); x1, y1 = np.ceil(q.max(0)).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, W), min(y1, H)
        if x1 <= x0 or y1 <= y0: continue
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        (ax, ay), (bx, by), (cx, cy) = q
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12: continue
        l1 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) / den
        l2 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / den
        l3 = 1 - l1 - l2
        ins = (l1 >= -0.002) & (l2 >= -0.002) & (l3 >= -0.002)
        if not ins.any(): continue
        a, b, c = l1[ins], l2[ins], l3[ins]
        pa, pb, pc = pos[tri]
        ps.append(a[:, None] * pa + b[:, None] * pb + c[:, None] * pc)
        xs.append(gx[ins].astype(np.int64)); ys.append(gy[ins].astype(np.int64)); ts.append(np.full(len(a), t, dtype=np.int64))
    if not xs: return np.zeros(0, np.int64), np.zeros(0, np.int64), np.zeros((0, 3)), np.zeros(0, np.int64)
    return np.concatenate(xs), np.concatenate(ys), np.concatenate(ps), np.concatenate(ts)


def face_normals(pos, tris):
    n = np.cross(pos[tris[:, 1]] - pos[tris[:, 0]], pos[tris[:, 2]] - pos[tris[:, 0]])
    return n / np.maximum(np.linalg.norm(n, axis=1)[:, None], 1e-12)


# ---- the flat view of a wall ----------------------------------------------------------------------------------------------------------

FACES = ('+x', '-x', '+z', '-z')


def face_of(n):
    """0..3 for a wall triangle's normal (+x, -x, +z, -z), or -1 when it faces no axis well enough or is not a wall."""
    hor = np.hypot(n[:, 0], n[:, 2])
    ok = (np.abs(n[:, 1]) < UP_MAX) & (hor > 1e-6)
    ax = np.abs(n[:, 0]) > np.abs(n[:, 2])
    along = np.where(ax, n[:, 0], n[:, 2]) / np.maximum(hor, 1e-6)
    f = np.where(ax, np.where(n[:, 0] > 0, 0, 1), np.where(n[:, 2] > 0, 2, 3))
    return np.where(ok & (np.abs(along) >= FACE_MIN), f, -1)


def wall_coords(pos, face):
    """(along, up, depth) of positions on one face: along runs to the viewer's right looking at the wall from outside."""
    if face == 0: return -pos[:, 2], pos[:, 1], pos[:, 0]
    if face == 1: return pos[:, 2], pos[:, 1], -pos[:, 0]
    if face == 2: return pos[:, 0], pos[:, 1], pos[:, 2]
    return -pos[:, 0], pos[:, 1], -pos[:, 2]


class Layout:
    """One wall face laid flat, `cell` units a cell, row 0 the top: per cell the texel count and the mean sRGB colour."""
    def __init__(self, face, depth, a0, y0, w, h):
        self.face, self.depth, self.a0, self.y0, self.w, self.h = face, depth, a0, y0, w, h
        self.n = np.zeros((h, w)); self.dmap = np.zeros((h, w)); self.rgb = np.zeros((h, w, 3))


def thin_known(known):
    """Cells without texels that have painted cells on both sides along a row, a column or a diagonal: the seams between the bake's patches, one cell wide. (A window's reveal, which
    no wall triangle covers, is wider and stays empty, which is what stops a pane's blob at its frame.)"""
    p = np.pad(known, 1)
    def at(dy, dx): return p[1 + dy:p.shape[0] - 1 + dy, 1 + dx:p.shape[1] - 1 + dx]
    both = (at(0, -1) & at(0, 1)) | (at(-1, 0) & at(1, 0)) | (at(-1, -1) & at(1, 1)) | (at(-1, 1) & at(1, -1))
    return ~known & both


def fill_thin(L, known):
    """The cells' colour with the one-cell seams filled by the mean of their painted neighbours."""
    thin = thin_known(known)
    k = known.astype(float)
    def mean_of(v):
        num = np.zeros_like(v); den = np.zeros(known.shape)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                num += np.roll(np.roll(v * (k[..., None] if v.ndim == 3 else k), dy, 0), dx, 1); den += np.roll(np.roll(k, dy, 0), dx, 1)
        return num / np.maximum(den, 1e-9)[..., None] if v.ndim == 3 else num / np.maximum(den, 1e-9)
    rgb = np.where(thin[..., None], mean_of(L.rgb), L.rgb)
    return rgb


def cell_lum_sat(rgb):
    lin = to_linear(rgb)
    lum = lin @ np.array([0.2126, 0.7152, 0.0722])
    hi = lin.max(2); lo = lin.min(2)
    return lum, np.where(hi > 1e-4, (hi - lo) / np.maximum(hi, 1e-4), 0.0)


def build_layouts(pos, tris, uv, page_rgb, raster=None):
    """Rasterizes the mesh into the page and lays each wall face flat. Returns (layouts, texels); texels = dict(x, y, pos, tri, face (-1: not a wall), layout, cx, cy)
    for every texel of every triangle. `raster` is a rasterize() result to reuse."""
    f = face_of(face_normals(pos, tris))
    x, y, p, t = raster if raster is not None else rasterize(pos, tris, uv, page_size(page_rgb))
    face = f[t]
    tex = dict(x=x, y=y, pos=p, tri=t, face=face, layout=np.full(len(x), -1), cx=np.zeros(len(x), np.int64), cy=np.zeros(len(x), np.int64))
    layouts = []
    cell = DEFAULTS['cell']
    rgb_all = page_rgb[y, x]
    for fc in range(4):
        m = np.flatnonzero(face == fc)
        if len(m) < 40: continue
        a, up, d = wall_coords(p[m], fc)
        a0, y0 = np.floor(a.min() / cell) * cell, np.floor(up.min() / cell) * cell
        cx = ((a - a0) / cell).astype(int); cy = ((up - y0) / cell).astype(int)
        W, H = cx.max() + 1, cy.max() + 1
        L = Layout(fc, float(np.median(d)), a0, y0, W, H)
        row = H - 1 - cy
        flat = row * W + cx
        cnt = np.bincount(flat, minlength=W * H).astype(float)
        L.n = cnt.reshape(H, W)
        rgb = rgb_all[m]
        L.dmap = (np.bincount(flat, weights=d, minlength=W * H) / np.maximum(cnt, 1)).reshape(H, W)
        for c in range(3):
            L.rgb[..., c] = (np.bincount(flat, weights=rgb[:, c].astype(float), minlength=W * H) / np.maximum(cnt, 1)).reshape(H, W)
        L.n = L.n.copy()
        tex['layout'][m] = len(layouts); tex['cx'][m] = cx; tex['cy'][m] = row
        layouts.append(L)
    return layouts, tex


# ---- finding the windows ----------------------------------------------------------------------------------------------------------------

def find_windows(pos, tris, uv, page_rgb, raster=None, **kw):
    """The windows of one mesh. Returns (windows, rejected, layouts, texels); a window is a dict(layout, box (x0, y0, x1, y1 in cells, y0 the top row), mask (its cells), w, h, ...).
    `rejected` has the blobs that were close to windows and failed a test, with the reason in `why`.

    A window is a patch of the wall that is not wall paint: darker than the wall by `rel` (glass, frame, shutters, the reveal where no texel exists), roughly rectangular,
    window-sized, ringed by wall paint on all sides, and not a door."""
    layouts, tex = build_layouts(pos, tris, uv, page_rgb, raster)
    cfg = dict(DEFAULTS, **kw)
    cell = cfg['cell']
    windows, rejected = [], []
    box3 = np.ones((3, 3), bool)
    for li, L in enumerate(layouts):
        known = L.n > 0
        rgb = fill_thin(L, known)
        lum, _ = cell_lum_sat(rgb)
        have = known | thin_known(known)
        # the wall's paint here: a high percentile of the luminance round each cell (a window is a minority of its neighbourhood, so brick, clapboard and wood each set their own bar)
        ref = ndi.percentile_filter(np.where(have, lum, np.nan_to_num(float(np.median(lum[known])))), cfg['ref_pct'], size=cfg['ref_size'], mode='nearest')
        thr = np.clip(cfg['rel'] * ref, 0.03, 0.3)
        wall = have & (lum >= thr)
        # a window is also set back from the wall: the cells whose depth is less than the wall's here (a high percentile round the cell) by `recess`
        dfill = np.where(known, L.dmap, float(np.median(L.dmap[known])))
        dref = ndi.percentile_filter(dfill, cfg['ref_pct'], size=cfg['ref_size'], mode='nearest')
        recessed = known & (dref - L.dmap >= cfg['recess']) & (dref - L.dmap <= 3.0)
        kept_here = []
        for by_depth, opening in ((False, ~wall), (True, recessed)):
            if by_depth and cfg['recess'] <= 0: continue
            if cfg['close']: opening = ndi.binary_closing(opening, box3, iterations=cfg['close'], border_value=1)
            lab, nlab = ndi.label(opening)
            for k in range(1, nlab + 1):
                blob_m = lab == k
                area = int(blob_m.sum())
                if area < 4: continue
                ys, xs = np.nonzero(blob_m)
                x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
                w, h = (x1 - x0) * cell, (y1 - y0) * cell
                if x0 == 0 or y0 == 0 or x1 == L.w or y1 == L.h or w > WIN_W[1] * 2 or h > WIN_H[1] * 2:      # the sky around the building
                    if 12 <= area <= 900 and not by_depth: rejected.append(dict(layout=li, box=(int(x0), int(y0), int(x1), int(y1)), area=area, w=w, h=h, why='edge'))
                    continue
                blob_m = ndi.binary_fill_holes(blob_m)
                area = int(blob_m.sum())
                box = (int(x0), int(y0), int(x1), int(y1))
                blob = dict(layout=li, box=box, area=area, w=w, h=h, mask=blob_m, by_depth=by_depth)
                ring = ndi.binary_dilation(blob_m, box3, iterations=5) & ~ndi.binary_dilation(blob_m, box3, iterations=2)
                below = have[y1:, x0:x1].any(1)                 # rows of wall under the blob, down to the plinth
                bottom = (int(np.flatnonzero(below).max()) + 1 if below.any() else 0) * cell
                surround = float(wall[ring].mean()) if ring.any() else 0.0
                kn = blob_m & known
                blob['surround'] = surround; blob['bottom'] = bottom
                blob['recess'] = float(recessed[blob_m].mean())
                blob['contrast'] = float(lum[kn].mean() / max(float(ref[ring].mean()) if ring.any() else 1.0, 1e-6)) if kn.any() else 0.0
                reason = None
                if not (WIN_W[0] <= w <= WIN_W[1] and WIN_H[0] <= h <= WIN_H[1]): reason = 'size'
                elif area / float((x1 - x0) * (y1 - y0)) < MIN_FILL: reason = 'shape'
                elif surround < cfg['surround']: reason = 'surround'
                elif blob['contrast'] > cfg['contrast'] or (blob['contrast'] > 0.35 and blob['recess'] < 0.6): reason = 'pale'
                elif bottom < DOOR_BOTTOM and w < 8.0: reason = 'door'
                elif by_depth and any((blob_m & q).sum() > 0.3 * area for q in kept_here): reason = 'dup'
                if reason is None: windows.append(blob); kept_here.append(blob_m)
                elif reason == 'dup': pass
                elif reason != 'size' or (w >= 0.75 and h >= 0.75): blob['why'] = reason; rejected.append(blob)
    return windows, rejected, layouts, tex


# ---- the review sheet -------------------------------------------------------------------------------------------------------------------

def review_image(layouts, windows, rejected, scale=4, title=''):
    """Every wall plane flat (the texels' own colours; cells without texels dark magenta), kept windows boxed green, rejected blobs red."""
    tiles = []
    for li, L in enumerate(layouts):
        img = np.zeros((L.h, L.w, 3), np.uint8); img[:] = (60, 0, 60)
        k = L.n > 0
        img[k] = np.clip(L.rgb[k], 0, 255).astype(np.uint8)
        im = Image.fromarray(img).resize((L.w * scale, L.h * scale), Image.NEAREST)
        d = ImageDraw.Draw(im)
        for blobs, colour in ((rejected, (255, 40, 40)), (windows, (40, 255, 40))):
            for b in blobs:
                if b['layout'] != li: continue
                x0, y0, x1, y1 = b['box']
                d.rectangle([x0 * scale, y0 * scale, x1 * scale - 1, y1 * scale - 1], outline=colour, width=2)
                if 'why' in b: d.text((x0 * scale + 2, y0 * scale + 1), b['why'], fill=colour)
                elif 'contrast' in b: d.text((x0 * scale + 2, y0 * scale + 1), '%.2f/%.1f' % (b['contrast'], b['recess']), fill=(255, 255, 0))
        d.text((2, 2), f'{FACES[L.face]}', fill=(255, 255, 0))
        tiles.append(im)
    if not tiles: return Image.new('RGB', (8, 8))
    H = max(t.height for t in tiles) + 14; W = sum(t.width for t in tiles) + 6 * (len(tiles) + 1)
    sheet = Image.new('RGB', (W, H), (20, 20, 20)); x = 6
    ImageDraw.Draw(sheet).text((6, 1), title, fill=(255, 255, 255))
    for t in tiles: sheet.paste(t, (x, 12)); x += t.width + 6
    return sheet


# ---- from windows to the mask -------------------------------------------------------------------------------------------------------------

FAR_DEPTH = 1.6      # a texel joins a window when it is this close to the window's wall plane (units)


def window_records(windows, layouts, overrides=None):
    """The kept windows as 3D rectangles, in a fixed order (face, then height low to high, then along the wall): dict(face, a_lo, a_hi, y_lo, y_hi, depth, cells), where `cells`
    is (layout number, glass cells) for a found window and None for one added by hand. `overrides` is the file's entry of window-overrides.json:
    `{"drop": [[face, a_lo, a_hi, y_lo, y_hi]], "add": [[...]]}` in model units, face 0..3 = +x -x +z -z; a window whose centre is inside a drop rectangle goes, an add rectangle becomes one."""
    cell = DEFAULTS['cell']
    recs = []
    for w in windows:
        L = layouts[w['layout']]
        x0, y0, x1, y1 = w['box']
        recs.append(dict(face=L.face, a_lo=L.a0 + x0 * cell, a_hi=L.a0 + x1 * cell, y_lo=L.y0 + (L.h - y1) * cell, y_hi=L.y0 + (L.h - y0) * cell, depth=L.depth, cells=(w['layout'], w['mask'])))
    for d in (overrides or {}).get('drop', []):
        recs = [r for r in recs if not (r['face'] == d[0] and d[1] <= (r['a_lo'] + r['a_hi']) / 2 <= d[2] and d[3] <= (r['y_lo'] + r['y_hi']) / 2 <= d[4])]
    for ad in (overrides or {}).get('add', []):
        depth = next((L.depth for L in layouts if L.face == ad[0]), 0.0)
        recs.append(dict(face=int(ad[0]), a_lo=ad[1], a_hi=ad[2], y_lo=ad[3], y_hi=ad[4], depth=depth, cells=None))
    recs.sort(key=lambda r: (r['face'], r['y_lo'], r['a_lo']))
    return recs


def rank_bytes(n, seed):
    """A rank byte per window: a seeded shuffle of n evenly spaced values, so a share s of a building's windows lights round(s * n) of them (the shader lights the windows whose
    rank, shifted by the building's own offset, falls below s)."""
    perm = np.random.default_rng(int(hashlib.sha1(seed.encode()).hexdigest()[:8], 16)).permutation(n)
    return np.clip(np.round((perm + 0.5) / max(n, 1) * 255), 0, 255).astype(int)


def _write(out, x, y, r, a, up):
    out[y, x, 0] = 1.0
    out[y, x, 1] = r['rank'] / 255.0
    out[y, x, 2] = np.clip((up - r['y_lo']) / max(r['y_hi'] - r['y_lo'], 1e-6), 0, 1)
    out[y, x, 3] = np.clip((a - r['a_lo']) / max(r['a_hi'] - r['a_lo'], 1e-6), 0, 1)


def paint(tex, recs, out, far=False):
    """Writes the windows into `out` (height, width, 4 floats 0..1, row 0 the top): R = 1, G = rank, B = height, A = position on the glass texels only (the frame stays 0).
    A near mesh's glass is the cells the finder found (`far=False`); a far version's glass is whatever wall texel lies inside a near window's rectangle on the same face, so a
    window lit close up is lit at the same place far away (the far sheet is too coarse to find windows in itself)."""
    for r in recs:
        sel = np.flatnonzero(tex['face'] == r['face'])
        if len(sel) == 0: continue
        a, up, d = wall_coords(tex['pos'][sel], r['face'])
        inside = (a >= r['a_lo']) & (a <= r['a_hi']) & (up >= r['y_lo']) & (up <= r['y_hi']) & (np.abs(d - r['depth']) <= FAR_DEPTH)
        if not far and r['cells'] is not None:
            li, m = r['cells']
            idx = sel[inside]
            ok = tex['layout'][idx] == li
            glass = np.zeros(len(idx), bool)
            glass[ok] = m[tex['cy'][idx][ok], tex['cx'][idx][ok]]
            inside[np.flatnonzero(inside)] = glass
        i2 = sel[inside]
        _write(out, tex['x'][i2], tex['y'][i2], r, a[inside], up[inside])


def downsample(full, covered, pad=3):
    """The page's full-size mask to half size: R the mean of the covered texels of each 2 x 2 block, G, B and A those of the block's most glassy texel (never an average of two
    windows); then `pad` texels spread into the margin beyond the islands, so the filter never fades a window at a UV seam."""
    W, H = page_size(full); h, w = H // 2, W // 2
    cv = covered.reshape(h, 2, w, 2).astype(float)
    cnt = cv.sum((1, 3))
    blk = full.reshape(h, 2, w, 2, 4)
    mean_r = (blk[..., 0] * cv).sum((1, 3)) / np.maximum(cnt, 1)
    flat = blk.transpose(0, 2, 1, 3, 4).reshape(h, w, 4, 4)           # (row, column, the block's 4 texels, 4 channels)
    best = np.argmax(flat[..., 0], axis=2)
    out = np.take_along_axis(flat, best[..., None, None], axis=2)[:, :, 0, :]
    out[..., 0] = mean_r
    cov = cnt > 0
    out[~cov] = 0
    for c in range(4): out[..., c] = pad_into_margin(out[..., c], cov, pad)
    return out


def write_rgba(path, arr):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray(np.clip(np.round(arr * 255), 0, 255).astype(np.uint8), 'RGBA').save(path, format='PNG', optimize=False, compress_level=9)


def read_glb_json(path):
    with open(path, 'rb') as f: d = f.read()
    jl = struct.unpack('<I', d[12:16])[0]
    return json.loads(d[20:20 + jl])


def set_window_mask(glb_path, mask_path):
    """Adds extras.gen.windowMask = mask_path to every material of a glb (the JSON chunk only; the binary chunk is untouched)."""
    with open(glb_path, 'rb') as f: d = f.read()
    jl = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + jl])
    for m in j.get('materials', []):
        m.setdefault('extras', {}).setdefault('gen', {})['windowMask'] = mask_path
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    rest = d[20 + jl:]
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + len(rest)) + struct.pack('<II', len(js), 0x4E4F534A) + js + rest
    with open(glb_path, 'wb') as f: f.write(out)


def mask_name(page):
    """The path a page's mask ships at: `village` -> textures/prop/village_windows.png, `village#1` -> textures/prop/village-1_windows.png (a `#` is not welcome in a path)."""
    return f'textures/prop/{page.replace("#", "-")}_windows.png'


# ---- the batch --------------------------------------------------------------------------------------------------------------------------------

# Hand corrections per built file (window-overrides.json, e.g. {"CivHouse_0": {"drop": [[2, -3, 3, 5, 9]], "add": [[2, 1, 4, 10, 14]], "params": {"rel": 0.5}}}): `drop` and `add` as in window_records,
# `params` the finder's settings (DEFAULTS) for that file.
OVERRIDES = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'window-overrides.json')

# The templates whose walls have lit windows: the same list as WINDOWED in apps/game/src/render/liveTown.ts.
WINDOWED_TEMPLATES = ('CivCottage', 'CivHouse', 'CivShop', 'CivBlock', 'TownHouse', 'SuburbRanch', 'SuburbHouse', 'RowShop', 'Farmhouse')


def template_of(file):
    return os.path.basename(file).split('_')[0]


def bake(b, log=print, review_dir=None, only=None):
    """Bakes the window masks of a batch's final glbs (build/final, after `atlas`): finds the windows of every windowed template's near versions, hands them to the far versions,
    writes build/final/textures/prop/<page>_windows.png and adds extras.gen.windowMask to every glb of those pages. Returns {file: window count}."""
    from glbread import Glb
    final = os.path.join(b['build'], 'final')
    rep = json.load(open(os.path.join(final, 'atlas.json')))
    overrides = json.load(open(OVERRIDES)) if os.path.exists(OVERRIDES) else {}
    pages = {}
    for f, v in rep['files'].items(): pages.setdefault(v['page'], []).append(f)
    page_rgb = {}
    def page_image(page):
        if page not in page_rgb: page_rgb[page] = np.asarray(Image.open(os.path.join(final, 'atlas', page, 'color.png')).convert('RGB'))
        return page_rgb[page]
    near = sorted(f for f in rep['files'] if template_of(f) in WINDOWED_TEMPLATES and not f.endswith('_far.glb') and (only is None or template_of(f) in only))
    found = {}
    counts = {}
    painted = {}                                  # page -> (full, covered)
    def canvas(page):
        W, H = page_size(page_image(page))
        if page not in painted: painted[page] = (np.zeros((H, W, 4)), np.zeros((H, W), bool))
        return painted[page]
    for f in near:
        page = rep['files'][f]['page']
        g = Glb(os.path.join(final, f)); P, T, U, _ = g.mesh(0)
        rgb = page_image(page)
        ras = rasterize(P, T, U, page_size(rgb))
        stem = os.path.splitext(os.path.basename(f))[0]
        wins, rej, lays, tex = find_windows(P, T, U, rgb, raster=ras, **(overrides.get(stem) or {}).get('params', {}))
        recs = window_records(wins, lays, overrides.get(stem))
        for r, rank in zip(recs, rank_bytes(len(recs), stem)): r['rank'] = int(rank)
        full, cov = canvas(page)
        paint(tex, recs, full)
        cov[tex['y'], tex['x']] = True
        found[f] = recs; counts[f] = len(recs)
        log(f'windows {f}: {len(recs)} kept, {len(rej)} rejected')
        if review_dir:
            os.makedirs(review_dir, exist_ok=True)
            review_image(lays, wins, rej, title=f'{stem}: {len(recs)} windows ({page})').save(os.path.join(review_dir, f'{stem}.png'))
    for f in near:
        far = f[:-4] + '_far.glb'
        if far not in rep['files']: continue
        page = rep['files'][far]['page']
        g = Glb(os.path.join(final, far)); P, T, U, _ = g.mesh(0)
        full, cov = canvas(page)
        x, y, p, t = rasterize(P, T, U, page_size(full))
        tex = dict(x=x, y=y, pos=p, face=face_of(face_normals(P, T))[t])
        paint(tex, found[f], full, far=True)
        cov[y, x] = True
        counts[far] = len(found[f])
    for page, (full, cov) in sorted(painted.items()):
        name = mask_name(page)
        write_rgba(os.path.join(final, name), downsample(full, cov))
        for f in pages[page]: set_window_mask(os.path.join(final, f), name)
        log(f'mask {page}: {name}, {sum(counts.get(f, 0) for f in pages[page] if not f.endswith("_far.glb"))} windows on {len([f for f in pages[page] if f in counts and not f.endswith("_far.glb")])} near meshes')
    return counts


def main():
    import argparse
    from glbread import Glb
    ap = argparse.ArgumentParser(description='Find the windows of one glb and draw its review sheet.')
    ap.add_argument('glb'); ap.add_argument('page_png'); ap.add_argument('out_png')
    a = ap.parse_args()
    P, T, U, _ = Glb(a.glb).mesh(0)
    page = np.asarray(Image.open(a.page_png).convert('RGB'))
    wins, rej, lays, _ = find_windows(P, T, U, page)
    print(len(wins), 'windows', len(rej), 'rejected')
    review_image(lays, wins, rej, title=os.path.basename(a.glb)).save(a.out_png)


if __name__ == '__main__':
    main()
