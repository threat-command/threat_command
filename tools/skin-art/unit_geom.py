"""Geometry rules for authored units (docs/plans/skin2050-model-gaps.md, sections 3 and 4). numpy only, no Blender, so the tests import it.

Frame: the unit is built in W3D's frame, +X forward, +Y left, +Z up, metres (bl_unit.py works in Blender's Z-up space, which is that frame).
All points are (N, 3) arrays in that frame unless a function says otherwise.
"""
import math
import numpy as np


# ── circles ─────────────────────────────────────────────────────────────────────────────────────────────────────────

def circle_lsq(pts):
    """Least-squares (Kasa) circle through 2-D points: (centre (2,), radius)."""
    pts = np.asarray(pts, dtype=np.float64)
    A = np.c_[2 * pts, np.ones(len(pts))]; b = (pts ** 2).sum(1)
    sol = np.linalg.lstsq(A, b, rcond=None)[0]
    c = sol[:2]; return c, float(math.sqrt(max(sol[2] + c @ c, 0.0)))


def fit_circle(pts, seed=5, iters=400, tol_frac=0.01, max_r_frac=0.75):
    """RANSAC circle through 2-D points (the duct fit in bl_unit.py, shared). tol = tol_frac of the points' largest span;
    radii above max_r_frac of that span are rejected. Returns (centre, radius, inliers) refined by least squares on the inliers, or None."""
    pts = np.asarray(pts, dtype=np.float64)
    if len(pts) < 8: return None
    rng = np.random.default_rng(seed)
    size = float(np.ptp(pts, axis=0).max()); tol = tol_frac * size
    best = (0, None)
    for _ in range(iters):
        p1, p2, p3 = pts[rng.choice(len(pts), 3, replace=False)]
        A = np.array([[p2[0] - p1[0], p2[1] - p1[1]], [p3[0] - p1[0], p3[1] - p1[1]]]) * 2
        if abs(np.linalg.det(A)) < 1e-9: continue
        cc = np.linalg.solve(A, np.array([p2 @ p2 - p1 @ p1, p3 @ p3 - p1 @ p1])); R = float(np.hypot(*(p1 - cc)))
        if R > max_r_frac * size: continue
        n_in = int((np.abs(np.hypot(*(pts - cc).T) - R) < tol).sum())
        if n_in > best[0]: best = (n_in, (cc, R))
    if best[1] is None: return None
    cc, R = best[1]
    inl = np.abs(np.hypot(*(pts - cc).T) - R) < tol
    if inl.sum() >= 8: cc, R = circle_lsq(pts[inl])
    return cc, R, inl


# ── muzzles (W4) ────────────────────────────────────────────────────────────────────────────────────────────────────

def split_yz(pts, depth=3):
    """Index arrays of the clusters in 2-D points. Recursive 2-means; a split stands when the two centroids are farther apart than
    3x their radius (the larger rms distance of a cluster's points from its centroid)."""
    pts = np.asarray(pts, dtype=np.float64)
    idx = np.arange(len(pts))
    if depth == 0 or len(pts) < 4: return [idx]
    a = pts[np.argmin(pts[:, 0])]; b = pts[np.argmax(((pts - a) ** 2).sum(1))]
    ca, cb = a.copy(), b.copy()
    for _ in range(12):
        near_a = ((pts - ca) ** 2).sum(1) <= ((pts - cb) ** 2).sum(1)
        if near_a.all() or (~near_a).all(): return [idx]
        ca, cb = pts[near_a].mean(0), pts[~near_a].mean(0)
    rms = lambda m, c: float(math.sqrt(((pts[m] - c) ** 2).sum(1).mean()))
    if float(np.hypot(*(ca - cb))) <= 3 * max(rms(near_a, ca), rms(~near_a, cb)): return [idx]
    return [idx[near_a][i] for i in split_yz(pts[near_a], depth - 1)] + [idx[~near_a][i] for i in split_yz(pts[~near_a], depth - 1)]


def barrel_muzzles(v, slab_frac=0.03):
    """Muzzle points of a barrel group's vertices v (N, 3), forward +X. Returns [(position, direction)] ordered +Y (left) first.
    The front half of the group is clustered in the YZ plane (a twin gun, or a main gun with a secondary one, gives two clusters even when
    the barrels are of different lengths). Each barrel is the group's vertices nearest its cluster; its tip is the centre of its own front
    slab (the last 3% of its length) carried along the barrel's own principal axis to the barrel's maximum X. A single barrel's tip is at
    the group's maximum X, at the front slab's mean Y and Z."""
    v = np.asarray(v, dtype=np.float64)
    xr, xf = float(v[:, 0].min()), float(v[:, 0].max()); L = xf - xr
    front = v[v[:, 0] > xf - 0.5 * L]
    groups = split_yz(front[:, 1:3])
    cents = np.array([front[g][:, 1:3].mean(0) for g in groups])
    owner = np.argmin(((v[:, None, 1:3] - cents[None]) ** 2).sum(2), axis=1) if len(groups) > 1 else np.zeros(len(v), dtype=int)
    out = []
    for k in range(len(groups)):
        mine = v[owner == k]
        if len(mine) < 4: continue
        xmax = float(mine[:, 0].max()); own_len = xmax - float(mine[:, 0].min())
        sl = mine[mine[:, 0] > xmax - slab_frac * own_len]; c = sl.mean(0)
        ev, evec = np.linalg.eigh(np.cov((mine - mine.mean(0)).T)); ax = evec[:, 2]
        if ax[0] < 0: ax = -ax
        if ax[0] < 0.7: ax = np.array([1.0, 0.0, 0.0])    # not a barrel-like axis (a stubby part): fire along +X
        out.append((c + ax * ((xmax - c[0]) / ax[0]), ax / np.linalg.norm(ax)))
    out.sort(key=lambda pd: -pd[0][1])
    return out


def barrel_ends(v, back=False):
    """(pivot, muzzles) of a barrel group: barrel_pivot and barrel_muzzles, or with back=True for a gun that points to the rear (-X; the
    Rookery's deck gun): its trunnion at the front end and its muzzles at the rear tips, firing backwards."""
    v = np.asarray(v, dtype=np.float64)
    if not back: return barrel_pivot(v), barrel_muzzles(v)
    flip = np.array([-1.0, 1.0, 1.0]); f = v * flip
    return barrel_pivot(f) * flip, [(p * flip, d * flip) for p, d in barrel_muzzles(f)]


def barrel_pivot(v, lateral=None):
    """Trunnion of a barrel group: the rear end's X and Z (the mean of the rear 5%), and the group's own centre line for Y (the midpoint of
    the 10th and 90th percentile of all its vertices' Y: like the median it ignores a side fitting, and unlike the median a twin gun
    lands between its barrels instead of inside whichever barrel holds the middle vertex)."""
    v = np.asarray(v, dtype=np.float64)
    xr, xf = float(v[:, 0].min()), float(v[:, 0].max()); r = v[v[:, 0] < xr + 0.05 * (xf - xr)]
    return np.array([xr, float((np.percentile(v[:, 1], 10) + np.percentile(v[:, 1], 90)) / 2), float(r[:, 2].mean())])


# ── exhausts (W5) ───────────────────────────────────────────────────────────────────────────────────────────────────

GROUND_TILT = math.radians(20)


def ground_exhausts(lo, hi, cast):
    """Exhaust points for a ground unit's hull. lo, hi: the hull's bounding box corners. cast(x, y) -> z of the hull's top surface at that
    point, or None. Rear 15% of the length (five rays across it, the highest hit wins), at y = +-25% of the width (a single one on the centre line when
    the hull is narrower than 2 m); the point sits 5 cm above the hit and points up, tilted 20 degrees backward. Returns [(position, direction)], +Y first."""
    L = hi[0] - lo[0]; W = hi[1] - lo[1]; ymid = (hi[1] + lo[1]) / 2
    ys = [ymid] if W < 2.0 else [ymid + 0.25 * W, ymid - 0.25 * W]
    d = np.array([-math.sin(GROUND_TILT), 0.0, math.cos(GROUND_TILT)])
    out = []
    for y in ys:
        hits = [(cast(lo[0] + f * L, y), f) for f in (0.03, 0.06, 0.09, 0.12, 0.15)]
        hits = [(z, f) for z, f in hits if z is not None]
        if hits:   # the highest top surface in the rear 15%: an open bed's floor is not an exhaust site
            z, f = max(hits); out.append((np.array([lo[0] + f * L, y, z + 0.05]), d))
    return out


def cluster_points(pts, weights, eps):
    """Greedy proximity clusters of 2-D points (heaviest first). Returns a list of index arrays."""
    order = np.argsort(-np.asarray(weights)); cents = []; members = []
    for i in order:
        p = pts[i]
        for k, c in enumerate(cents):
            if np.hypot(*(p - c)) < eps:
                members[k].append(i); cents[k] = pts[members[k]].mean(0); break
        else: cents.append(p.copy()); members.append([i])
    return [np.array(m) for m in members]


def aircraft_exhausts(centres, normals, areas, lo, hi):
    """Exhaust points for an aircraft: faces looking backward (normal . -X > 0.7) in the rear 25%, clustered in YZ; each cluster's
    area-weighted centroid points -X. Clusters under 5% of the largest cluster's area are noise. Returns [(position, direction)], +Y first."""
    L = hi[0] - lo[0]
    sel = (normals @ np.array([-1.0, 0, 0]) > 0.7) & (centres[:, 0] < lo[0] + 0.25 * L)
    if not sel.any(): return []
    c, a = centres[sel], areas[sel]
    span = max(hi[1] - lo[1], hi[2] - lo[2], 1.0)
    groups = cluster_points(c[:, 1:3], a, 0.08 * span)
    tot = [a[g].sum() for g in groups]; big = max(tot)
    out = []
    for g, t in zip(groups, tot):
        if t < 0.05 * big: continue
        pos = (c[g] * a[g][:, None]).sum(0) / a[g].sum()
        out.append((pos, np.array([-1.0, 0.0, 0.0])))
    out.sort(key=lambda pd: -pd[0][1])
    return out


# ── wheels (W6) ─────────────────────────────────────────────────────────────────────────────────────────────────────

AXLE_ROLES = {2: ['F', 'R'], 3: ['F', 'MM', 'R'], 4: ['F', 'MF', 'MR', 'R'], 5: ['F', 'MF', 'MM', 'MR', 'R']}


def axle_roles(n):
    """Role letters (front to back) for n axles; None when there are more than 5 (the extra axles stay on the hull). One axle is 'F'."""
    return ['F'] if n == 1 else AXLE_ROLES.get(n)


def split_axles(x, radius, gap_frac=0.3):
    """Groups of indices of x (face-centre X positions of one side's wheels) separated by gaps wider than gap_frac * radius, front (+X) first."""
    x = np.asarray(x); order = np.argsort(-x); xs = x[order]
    cut = np.flatnonzero(np.diff(xs) < -gap_frac * radius) + 1
    return [order[a:b] for a, b in zip(np.r_[0, cut], np.r_[cut, len(x)])]


def wheel_fit(centres, normals):
    """Axle of a wheel part: (cx, cz, R) from a RANSAC circle through its rim faces (normals mostly in the side plane), or None."""
    rim = np.abs(normals[:, 1]) < 0.4
    pts = centres[rim][:, [0, 2]] if rim.sum() >= 8 else centres[:, [0, 2]]
    f = fit_circle(pts)
    return None if f is None else (float(f[0][0]), float(f[0][1]), float(f[1]))


# ── treads (W7) ─────────────────────────────────────────────────────────────────────────────────────────────────────

def convex_hull_2d(pts):
    """Convex hull (Andrew's monotone chain), counter-clockwise, no repeated first point."""
    p = sorted(map(tuple, np.asarray(pts, dtype=np.float64)))
    if len(p) < 3: return np.array(p)
    cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo = []
    for q in p:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], q) <= 0: lo.pop()
        lo.append(q)
    up = []
    for q in reversed(p):
        while len(up) >= 2 and cross(up[-2], up[-1], q) <= 0: up.pop()
        up.append(q)
    return np.array(lo[:-1] + up[:-1])


def simplify_closed(poly, n=64):
    """A convex closed polygon with its vertex count cut to about n by dropping the vertices whose removal changes the area least."""
    poly = [tuple(p) for p in poly]
    def tri(i):
        a, b, c = poly[i - 1], poly[i], poly[(i + 1) % len(poly)]
        return abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
    while len(poly) > n:
        poly.pop(min(range(len(poly)), key=tri))
    return np.array(poly)


def clockwise(poly):
    """The polygon ordered clockwise in (X right, Z up) and starting at the rearmost point of the top run (its first vertex after the
    topmost-rear corner), so that arc length runs forward along the top, down the front, back along the bottom, up the rear."""
    p = np.asarray(poly, dtype=np.float64)
    area = 0.5 * float(np.sum(p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1]))
    if area > 0: p = p[::-1]                         # counter-clockwise -> clockwise
    top = p[:, 1].max(); tops = np.flatnonzero(p[:, 1] > top - 0.02 * np.ptp(p[:, 1]))
    start = tops[np.argmin(p[tops, 0])]              # the rearmost of the topmost vertices
    return np.roll(p, -start, axis=0)


def loop_length(poly):
    p = np.asarray(poly, dtype=np.float64)
    return float(np.hypot(*(np.roll(p, -1, 0) - p).T).sum())


def tile_length(length, target=0.6):
    """A tile length near `target` that fits the loop a whole number of times."""
    return length / max(1, round(length / target))


def nearest_arclen(poly, pts):
    """Arc length along the closed polygon (starting at its first vertex) of the point nearest each of pts (M, 2); also the distance to it."""
    p = np.asarray(poly, dtype=np.float64); q = np.roll(p, -1, 0); seg = q - p
    sl = np.hypot(*seg.T); cum = np.r_[0.0, np.cumsum(sl)[:-1]]
    pts = np.asarray(pts, dtype=np.float64)
    best = np.full(len(pts), np.inf); arc = np.zeros(len(pts))
    for i in range(len(p)):
        if sl[i] < 1e-12: continue
        t = np.clip(((pts - p[i]) @ seg[i]) / (sl[i] ** 2), 0, 1)
        d = np.hypot(*(pts - (p[i] + t[:, None] * seg[i])).T)
        better = d < best; best = np.where(better, d, best); arc = np.where(better, cum[i] + t * sl[i], arc)
    return arc, best


def tread_uv(points, poly, tile):
    """(U, V) for belt points (M, 3): U is the arc length along the outline over the tile length, V is Y across the belt width (0..1)."""
    arc, _ = nearest_arclen(poly, points[:, [0, 2]])
    y = points[:, 1]; v = (y - y.min()) / max(float(np.ptp(y)), 1e-9)
    return arc / tile, v


def fix_seam(u_corners, n_tiles):
    """u_corners (T, 3): U at each triangle's corners. A triangle that straddles the seam (spread over half the loop) gets the whole
    loop added to its low corners, so U stays continuous inside every triangle and wraps only between triangles at the one seam."""
    u = np.array(u_corners, dtype=np.float64)
    spread = u.max(1) - u.min(1); bad = spread > n_tiles / 2
    ub = u[bad]; ub[ub < n_tiles / 2] += n_tiles; u[bad] = ub
    return u


def belt_faces(centres, normals, poly, height):
    """Which faces of a tread part are belt: normals in the side plane (|n_y| < 0.5) within the outer band, 12% of the track height from the outline."""
    _, d = nearest_arclen(poly, centres[:, [0, 2]])
    return (np.abs(normals[:, 1]) < 0.5) & (d < 0.12 * height)


# ── rotors and joints ───────────────────────────────────────────────────────────────────────────────────────────────

def rotor_hub(v, tip_frac=0.8, axis=None, dense=False):
    """A rotor's spin axis and hub from its vertices (blades and spinner). The axis is the normal of the blade disc: the
    direction of least spread (PCA). The hub is the centre of the circle through the blade tips (the points beyond
    `tip_frac` of the largest distance from the centroid, fitted in the disc plane), at the disc's own height. The bounding-
    box centre is wrong for both: three blades in one pose are not symmetric about it, so the rotor orbited off its nacelle,
    and a tilted disc spun about the vertical swept a cone (solar.io, 2026-10-22: the Ferry's rotors "aren't attached to the
    wings" and "have an odd spin"). `axis` fixes the spin axis instead (a group's "axis": "spin"), for blades modelled
    pitched, whose own plane is not the disc; `dense` (a group's "hub": "dense") takes the spinner, the densest spot seen along
    the axis, for a rotor that lost a blade to the segmentation (the Ferry's left one). Returns (hub (3,), axis (3,), radius); the axis points up (+Z) when it can."""
    v = np.asarray(v, float); c = v.mean(0)
    w, vec = np.linalg.eigh(np.cov((v - c).T))
    fixed = axis is not None   # a given axis (the nacelle's up): Tripo modelled the Ferry's blades pitched, so their own plane spun as a tilted disc
    axis = np.asarray(axis, float) / np.linalg.norm(axis) if fixed else vec[:, 0] / np.linalg.norm(vec[:, 0])
    if not fixed and (axis[2] < 0 or (abs(axis[2]) < 1e-9 and axis[0] < 0)): axis = -axis
    u = vec[:, 2] - axis * (vec[:, 2] @ axis)
    if np.linalg.norm(u) < 1e-6: u = vec[:, 1] - axis * (vec[:, 1] @ axis)
    u /= np.linalg.norm(u); vv = np.cross(axis, u)
    p2 = np.c_[(v - c) @ u, (v - c) @ vv]
    r = np.hypot(p2[:, 0], p2[:, 1])
    tips = p2[r >= tip_frac * r.max()]
    ctr2 = circle_lsq(tips)[0] if len(tips) >= 3 else np.zeros(2)
    # a blade that Tripo cut short leaves the tips of only two blades, and the circle through them can sit anywhere: the
    # Ferry's left hub landed beyond its blade ends, 0.19 of the radius from any point of the rotor, so it orbited off the
    # wing (solar.io, 2026-10-22). A hub in empty space falls back to the densest spot of the disc, where the blades meet the spinner.
    R = float(np.hypot(*(p2 - ctr2).T).max())
    if dense or np.hypot(*(p2 - ctr2).T).min() > EMPTY_HUB * R:
        ctr2 = densest_point(p2)
        R = float(np.hypot(*(p2 - ctr2).T).max())
    hub = c + u * ctr2[0] + vv * ctr2[1]
    return hub, axis, R


EMPTY_HUB = 0.1   # a fitted hub farther than this (of the radius) from every rotor point is not on the rotor; good fits measured <= 0.054


def densest_point(p2, frac=0.06, sample=3000, seed=1):
    """The centre of the densest patch of 2-D points (a Gaussian kernel `frac` of the extent wide, then the mean of the points near its peak)."""
    p2 = np.asarray(p2, float); bw = frac * float(np.ptp(p2, 0).max())
    rng = np.random.default_rng(seed)
    s = p2[rng.choice(len(p2), min(len(p2), sample), replace=False)]
    dens = np.zeros(len(s))
    for i in range(0, len(s), 500):   # in slices, so a big rotor does not build a huge matrix
        d2 = ((s[i:i + 500, None, :] - p2[None, :, :]) ** 2).sum(-1); dens[i:i + 500] = np.exp(-d2 / (2 * bw * bw)).sum(1)
    pk = s[dens.argmax()]
    return p2[((p2 - pk) ** 2).sum(1) < (2 * bw) ** 2].mean(0)


def joint_point(child, parent, near_frac=0.02, sample=4000, seed=7):
    """Where a child part meets its parent: the centroid of the child's points within `near_frac` of the child's size of
    any parent point (a hinge, such as a boom on its turntable). Falls back to the child point nearest the parent."""
    rng = np.random.default_rng(seed)
    a = np.asarray(child, float); b = np.asarray(parent, float)
    if len(a) > sample: a = a[rng.choice(len(a), sample, replace=False)]
    if len(b) > sample: b = b[rng.choice(len(b), sample, replace=False)]
    d = np.sqrt(((a[:, None, :] - b[None, :, :]) ** 2).sum(-1)).min(1)
    tol = near_frac * float(np.ptp(a, 0).max())
    near = a[d <= max(tol, d.min() * 1.5)]
    return near.mean(0)


# ── a legged walker's gait ──────────────────────────────────────────────────────────────────────────────────────────

WALK_FRAMES = 16   # one cycle in 15 frames at 30 fps (0.5 s) and the closing frame, equal to the first so the clip loops without a hitch


def gait_phase(pivot, gait='trot'):
    """Phase (radians) of a leg hinged at `pivot` (x forward, y left). A trot moves diagonal legs together (front-left with rear-right), a
    walk goes round the legs in turn; any leg on the centre line (x or y near 0) takes phase 0."""
    x, y = float(pivot[0]), float(pivot[1])
    if abs(x) < 1e-6 or abs(y) < 1e-6: return 0.0
    if gait == 'trot': return 0.0 if x * y > 0 else math.pi
    # walk: left-front, right-rear, right-front, left-rear a quarter cycle apart
    return {(1, 1): 0.0, (-1, -1): math.pi / 2, (1, -1): math.pi, (-1, 1): 3 * math.pi / 2}[(1 if x > 0 else -1, 1 if y > 0 else -1)]


def walk_pose(frame, pivot, deg=20.0, lift=12.0, gait='trot'):
    """A leg's rotation at `frame` (1-based, WALK_FRAMES of them): (pitch, roll) in radians. Pitch swings the leg about its hip's lateral axis
    (Y), `deg` each way; roll lifts the foot outward about X by up to `lift` degrees while the leg swings forward, on the side the hip is on, so a
    foot clears the ground on the way forward and stays down on the way back. A leg hangs down, so a positive turn about Y carries its foot BACK:
    it swings forward on the pitch's falling half. (Until 2026-12-22 the lift was on the rising half: every walker built so moonwalked. A game
    walker's clip is now made by glb_stride.py from whole-leg-walks.json, which plants the feet; this swing is what the build starts from.)"""
    t = 2 * math.pi * (frame - 1) / (WALK_FRAMES - 1) + gait_phase(pivot, gait)
    side = 1.0 if float(pivot[1]) >= 0 else -1.0
    return math.radians(deg) * math.sin(t), side * math.radians(lift) * max(0.0, -math.cos(t))


# ── a spinning group: a rotor or a slow sensor ring ─────────────────────────────────────────────────────────────────

def spin_keys(period=None):
    """The idle clip's keys of a group with "spin": [(frame, radians)], frames 1-based at 30 fps. No `period`: a rotor, two turns over 31 frames.
    A `period` of S seconds: one turn in S seconds (round(S * 30) + 1 frames, the last a whole turn so the clip loops without a jump)."""
    n = round(period * 30) + 1 if period else 31
    turns = 1 if period else 2
    return [(f, math.radians(360 * turns * (f - 1) / (n - 1))) for f in range(1, n + 1)]


def walk_turn_keys(deg):
    """The walk clip's keys of a spinning group with "walkTurn": D: [(frame, radians)] over WALK_FRAMES, D degrees per walk cycle. A ring of n alike
    parts with D = 360 / n loops without a visible jump."""
    return [(f, math.radians(deg * (f - 1) / (WALK_FRAMES - 1))) for f in range(1, WALK_FRAMES + 1)]


# ── a builder's work clip for a rigged soldier ──────────────────────────────────────────────────────────────────────

WORK_FRAMES = 61   # two seconds at 30 fps and the closing frame (equal to the first: the clip loops)
# The clip is written as each bone's whole rotation in the unit's own frame (x forward, y left, z up), about the bone's head, as a list of
# (axis, degrees) applied in order; a bone not listed turns with its parent. Forward is a positive turn about Y for anything standing up (its
# top tips forward) and a negative one for anything hanging down (its end swings forward). Tripo's biped rigs name their bones alike
# (Spine01, R_Upperarm, ...), so one pose serves every soldier built that way.
WORK_BONES = ('Spine01', 'Spine02', 'Head', 'L_Thigh', 'R_Thigh', 'L_Calf', 'R_Calf', 'L_Foot', 'R_Foot',
              'R_Upperarm', 'R_Forearm', 'L_Upperarm', 'L_Forearm')
WORK_DROP = 0.05   # the hips sink by this fraction of the soldier's height: the knees bend and the feet stay down


def work_pose(frame):
    """Every bone of WORK_BONES' rotation at `frame` (1-based, WORK_FRAMES of them), as {bone: [(axis, degrees), ...]}: a crouch with the head down, the
    right hand working a torch along a small arc (its forearm bobbing twice a cycle, its arm sweeping once), the left hand braced under it."""
    t = 2 * math.pi * (frame - 1) / (WORK_FRAMES - 1)
    sway, bob = math.sin(t), math.sin(2 * t)
    return {
        'Spine01': [('y', 8.0)],
        'Spine02': [('y', 16.0), ('z', 5.0 * sway)],
        'Head': [('y', 28.0), ('z', -3.0 * sway)],
        'L_Thigh': [('y', -26.0)], 'R_Thigh': [('y', -16.0)],
        'L_Calf': [('y', 22.0)], 'R_Calf': [('y', 22.0)],
        'L_Foot': [], 'R_Foot': [],
        'R_Upperarm': [('x', 30.0), ('y', -48.0 + 7.0 * bob), ('z', 12.0 * sway)],
        'R_Forearm': [('x', 30.0), ('y', -82.0 + 6.0 * bob), ('z', 12.0 * sway)],
        'L_Upperarm': [('x', -30.0), ('y', -34.0 - 3.0 * bob), ('z', 5.0 * sway)],
        'L_Forearm': [('x', -30.0), ('y', -66.0), ('z', 5.0 * sway)],
    }
