"""Team-paint mask for authored units (decision T, docs/plans/skin2050-model-gaps.md section 2). numpy only, no Blender, so the tests import it.

    mask = team_mask(rgb)                      # float 0..1, one value per texel, from the part's base map (sRGB values 0..1)
    mask = pad_into_margin(mask, covered, 8)   # push the mask into the bake margin outside the UV islands
    write_png_gray(path, to_u8(mask))          # 8-bit greyscale PNG, row 0 = top

The score is a soft version of the concept orange (#ff8a1f, hue 28 degrees): hue 12-42 full, 6 and 50 zero; saturation 0.35 to 0.50;
value 0.18 to 0.30. Small regions (rust, specks) are dropped, one-pixel holes inside paint are closed.
"""
import struct, zlib
import numpy as np


def ramp(x, lo, hi):
    """0 at lo and below, 1 at hi and above, linear between (lo < hi), or the mirror when lo > hi."""
    return np.clip((x - lo) / (hi - lo), 0.0, 1.0)


def rgb_to_hsv(rgb):
    """rgb (..., 3) in 0..1 -> hue degrees [0, 360), saturation, value."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = rgb.max(-1); mn = rgb.min(-1); d = mx - mn
    safe = np.where(d > 0, d, 1.0)
    h = np.where(mx == r, (g - b) / safe, np.where(mx == g, 2.0 + (b - r) / safe, 4.0 + (r - g) / safe))
    h = np.where(d > 0, (h * 60.0) % 360.0, 0.0)
    s = np.where(mx > 0, d / np.where(mx > 0, mx, 1.0), 0.0)
    return h, s, mx


def soft_score(rgb, hue_hi=(42, 50), value=(0.18, 0.30), hue_lo=(6, 12), sat=(0.35, 0.50)):
    """Per-texel team-paint score in 0..1 (no clean-up). hue_hi / value narrow the paint for a unit whose other parts
    (copper, hazard stripes) sit close to the orange: a batch unit's "team_mask" (bl_unit.py TEAM_MASK). hue_lo / sat widen it
    for a model whose orange came out pale (the neutral drone's salmon top: hue about 13, saturation about 0.18)."""
    h, s, v = rgb_to_hsv(rgb)
    hue = ramp(h, *hue_lo) * (1.0 - ramp(h, *hue_hi))
    return hue * ramp(s, *sat) * ramp(v, *value)


def label_regions(mask):
    """8-connected components of a boolean image: (labels with 0 = background, sizes by label). Run-length union-find, fast on sparse paint."""
    h, w = mask.shape
    labels = np.zeros((h, w), dtype=np.int64)
    parent = [0]
    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]; a = parent[a]
        return a
    prev = []   # (start, end, id) of the row above
    for y in range(h):
        row = mask[y]
        if not row.any():
            prev = []; continue
        d = np.diff(np.concatenate(([0], row.astype(np.int8), [0])))
        starts = np.flatnonzero(d == 1); ends = np.flatnonzero(d == -1)   # [start, end)
        cur = []; j = 0
        for s, e in zip(starts.tolist(), ends.tolist()):
            ident = len(parent); parent.append(ident)
            while j < len(prev) and prev[j][1] < s: j += 1     # previous runs wholly left of s - 1 can no longer touch
            k = j
            while k < len(prev) and prev[k][0] <= e:           # touches when [ps, pe) meets [s - 1, e + 1)
                ra, rb = find(prev[k][2]), find(ident)
                if ra != rb: parent[rb] = ra
                k += 1
            labels[y, s:e] = ident; cur.append((s, e, ident))
        prev = cur
    roots = np.array([find(i) for i in range(len(parent))], dtype=np.int64)
    out = roots[labels]; out[~mask] = 0
    sizes = np.bincount(out.ravel(), minlength=len(parent))
    return out, sizes


def team_mask(rgb, min_region=None, hue_hi=(42, 50), value=(0.18, 0.30), floor=0.0, hue_lo=(6, 12), sat=(0.35, 0.50)):
    """The clean mask for a part's base map: rgb (H, W, 3) floats 0..1, sRGB values. Returns floats 0..1.
    min_region: paint regions under that many texels are dropped (default 12 at 4096, 6 at 2048). floor: scores under it are zeroed,
    so a weak copper tint does not recolour faintly."""
    h, w = rgb.shape[:2]
    m = soft_score(rgb, hue_hi, value, hue_lo, sat)
    # drop regions under 12 px at 4096 (6 at 2048): rust and specks
    if min_region is None: min_region = max(2, int(round(12 * w / 4096)))
    core = m >= 0.5
    if core.any():
        labels, sizes = label_regions(core)
        small = (sizes < min_region) & (np.arange(len(sizes)) > 0)
        gone = small[labels]
        if gone.any():
            near = gone.copy()                                 # their anti-aliased fringe goes with them
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1): near |= np.roll(np.roll(gone, dy, 0), dx, 1)
            m = np.where(near, 0.0, m)
    # also: weak scores that never reach a core region are fringe of nothing
    # close 1-px holes inside paint
    core = m >= 0.5
    up, dn = np.roll(core, 1, 0), np.roll(core, -1, 0); lf, rt = np.roll(core, 1, 1), np.roll(core, -1, 1)
    hole = ~core & ((up & dn) | (lf & rt))
    if hole.any():
        nb = (np.roll(m, 1, 0) + np.roll(m, -1, 0) + np.roll(m, 1, 1) + np.roll(m, -1, 1)) / 4
        m = np.where(hole, np.maximum(m, nb), m)
    m = np.where(m < floor, 0.0, m)
    return np.clip(m, 0.0, 1.0)


def island_coverage(uv_tris, size):
    """Boolean (size, size) image of the texels covered by UV triangles. uv_tris (N, 3, 2) in 0..1 with v up (Blender); row 0 of the result is v = 0."""
    cov = np.zeros((size, size), dtype=bool)
    p = np.asarray(uv_tris, dtype=np.float64) * size
    for tri in p:
        x0, y0 = np.floor(tri.min(0)).astype(int); x1, y1 = np.ceil(tri.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, size), min(y1, size)
        if x1 <= x0 or y1 <= y0: continue
        xs = np.arange(x0, x1) + 0.5; ys = np.arange(y0, y1) + 0.5
        gx, gy = np.meshgrid(xs, ys)
        (ax, ay), (bx, by), (cx, cy) = tri
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12:
            continue
        l1 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) / den
        l2 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / den
        l3 = 1 - l1 - l2
        inside = (l1 >= -0.02) & (l2 >= -0.02) & (l3 >= -0.02)    # a texel whose centre is within a hair of the edge counts
        cov[y0:y1, x0:x1] |= inside
    return cov


def pad_into_margin(mask, covered, margin=8):
    """Copies the mask outward from the covered texels into the `margin` texels beyond them (nearest covered neighbour wins, larger value on ties),
    so mip levels do not fade the paint at UV seams. Texels beyond the margin stay as they are."""
    out = mask.copy(); known = covered.copy()
    for _ in range(margin):
        best = np.full(mask.shape, -1.0); got = np.zeros(mask.shape, dtype=bool)
        for axis, sh in ((0, 1), (0, -1), (1, 1), (1, -1)):
            k = np.roll(known, sh, axis); v = np.roll(out, sh, axis)
            take = k & (v > best); best = np.where(take, v, best); got |= k
        grow = got & ~known
        if not grow.any(): break
        out = np.where(grow, best, out); known = known | grow
    return out


def to_u8(mask):
    return np.clip(np.round(mask * 255.0), 0, 255).astype(np.uint8)


def write_png_gray(path, arr):
    """8-bit greyscale PNG of a uint8 (H, W) array, row 0 at the top."""
    arr = np.ascontiguousarray(arr, dtype=np.uint8); h, w = arr.shape
    raw = b''.join(b'\x00' + arr[y].tobytes() for y in range(h))
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    with open(path, 'wb') as f: f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 0, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def read_png_gray(path):
    """Reads back a PNG written by write_png_gray (8-bit grey, filter 0 only): for the tests."""
    with open(path, 'rb') as f: d = f.read()
    assert d[:8] == b'\x89PNG\r\n\x1a\n'
    pos = 8; idat = b''; w = h = 0
    while pos < len(d):
        n = struct.unpack('>I', d[pos:pos + 4])[0]; t = d[pos + 4:pos + 8]; body = d[pos + 8:pos + 8 + n]
        if t == b'IHDR': w, h = struct.unpack('>II', body[:8])
        elif t == b'IDAT': idat += body
        pos += 12 + n
    raw = zlib.decompress(idat); rows = [np.frombuffer(raw, np.uint8, w, y * (w + 1) + 1) for y in range(h)]
    return np.stack(rows)
