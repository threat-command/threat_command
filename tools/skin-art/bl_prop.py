# Blender (headless): the 2050 map props (docs/plans/map-props-art.md), run by build_props.py.
#   blender -b --factory-startup -P bl_prop.py -- orient <batch.json> <Name> <outdir> <model.glb>
#   blender -b --factory-startup -P bl_prop.py -- build  <batch.json> <Name> <outdir> [<model.glb>]
#
# `build` writes, for one prop, everything the family atlas step (props_atlas.py) needs:
#   <outdir>/sheet_color.png, sheet_normal.png, sheet_orm.png   the prop's own texture sheet (colour with alpha, tangent-space normal, ORM)
#   <outdir>/sheet.json                                           its size, and which parts are alpha-tested
#   <outdir>/mesh/<File>.npz                                      one per glb the prop ships: parts with positions, normals, sheet UVs, colours, triangles
# Mesh space is the art contract's: glTF axes (+Y up, +Z front, right-handed), 1 unit = 1 world unit, pivot at the ground centre of the footprint.
# Sheet UVs are glTF's (origin top-left). Vertex colour: R = tint weight (1 where the instance tint applies), G = shade (a darkening the
# provider multiplies in: a tree's inner cards), B = 1.
# Blender works Z up; a Blender point (x, y, z) is the glTF point (x, z, -y), so the art's front (+Z) is Blender's -Y.
import bpy, bmesh, sys, os, json, math, time
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
MODE, BATCH_PATH, NAME, OUT = argv[0], argv[1], argv[2], argv[3]
EXTRA = argv[4:]
BATCH = json.load(open(BATCH_PATH))
BATCH_DIR = os.path.dirname(os.path.abspath(BATCH_PATH))
WORK = os.path.abspath(os.path.join(BATCH_DIR, BATCH['work']))
PROP = next((p for p in BATCH['props'] if (p['name'] if not p.get('variant') else f"{p['name']}#{p['variant']}") == NAME), None)
VARIANT = int((PROP or {}).get('variant', 0))
STATE = json.load(open(os.environ['PROP_STATE'])) if os.environ.get('PROP_STATE') and os.path.exists(os.environ['PROP_STATE']) else {}
T0 = time.time()
os.makedirs(OUT, exist_ok=True)


def log(*a): print('PROP', *a, flush=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
    if sc.world is None: sc.world = bpy.data.worlds.new('world')
    return sc


def download(key):
    """The local file of a batch download (build_props.py fetched it)."""
    inp = STATE.get('inputs', {}).get(key)
    if inp: return inp['main']
    d = os.path.join(WORK, '_downloads', key)
    name = BATCH['downloads'][key]['url'].rsplit('/', 1)[1]
    return os.path.join(d, name)


def load_image(path, noncolor=True):
    """Every image is read as raw values (Non-Color): colour maps keep their sRGB encoding end to end, renders use the Raw view."""
    im = bpy.data.images.load(path, check_existing=True)
    im.colorspace_settings.name = 'Non-Color'
    return im


def img_np(im):
    """An image's pixels as float32 (h, w, 4), row 0 at the TOP (PNG order)."""
    w, h = im.size; a = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(a)
    return np.flipud(a.reshape(h, w, 4)).copy()


def save_np(arr, path, noncolor=True):
    """Writes (h, w, 3|4) float [0, 1], row 0 at the top, as an 8-bit PNG (16-bit for normals)."""
    h, w = arr.shape[:2]
    if arr.shape[2] == 3: arr = np.concatenate([arr, np.ones((h, w, 1), np.float32)], 2)
    im = bpy.data.images.new(os.path.basename(path), w, h, alpha=True, float_buffer=False)
    im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.flipud(np.clip(arr, 0, 1)).astype(np.float32).ravel())
    im.filepath_raw = path; im.file_format = 'PNG'
    bpy.context.scene.render.image_settings.color_depth = '8'
    im.save()
    bpy.data.images.remove(im)


def resize_np(arr, w, h):
    """Box/bilinear resize of a float image (h, w, c) with Blender's scaler."""
    hh, ww, c = arr.shape
    im = bpy.data.images.new('tmp_resize', ww, hh, alpha=True, float_buffer=True)
    a4 = np.ones((hh, ww, 4), np.float32); a4[..., :c] = arr
    im.pixels.foreach_set(np.flipud(a4).astype(np.float32).ravel()); im.scale(w, h)
    out = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(out); bpy.data.images.remove(im)
    return np.flipud(out.reshape(h, w, 4))[:, :, :c].copy()


def push_pull(rgb, alpha, levels=8):
    """Fills colour into transparent texels from the nearest covered ones (a mip pyramid), so mips never bleed the backdrop into the edges."""
    h, w = alpha.shape
    pyr = [(rgb * alpha[..., None], alpha.copy())]
    for _ in range(levels):
        c, a = pyr[-1]
        if c.shape[0] < 2 or c.shape[1] < 2: break
        hh, ww = c.shape[0] // 2 * 2, c.shape[1] // 2 * 2; c = c[:hh, :ww]; a = a[:hh, :ww]
        c2 = c.reshape(hh // 2, 2, ww // 2, 2, -1).sum((1, 3)); a2 = a.reshape(hh // 2, 2, ww // 2, 2).sum((1, 3))
        pyr.append((c2, a2))
    filled = None
    for c, a in reversed(pyr):
        col = np.where(a[..., None] > 1e-6, c / np.maximum(a[..., None], 1e-6), 0)
        if filled is not None:
            up = np.repeat(np.repeat(filled, 2, 0), 2, 1)
            up = np.pad(up, ((0, max(0, col.shape[0] - up.shape[0])), (0, max(0, col.shape[1] - up.shape[1])), (0, 0)), mode='edge')[:col.shape[0], :col.shape[1]]
            col = np.where(a[..., None] > 1e-6, col, up)
        filled = col
    out = filled[:h, :w]
    if out.shape[:2] != (h, w): out = np.pad(out, ((0, h - out.shape[0]), (0, w - out.shape[1]), (0, 0)), mode='edge')
    return np.where(alpha[..., None] >= 0.999, rgb, out * (1 - alpha[..., None]) + rgb * alpha[..., None])


# ── mesh output ─────────────────────────────────────────────────────────────────────────────────────────────────────

class Part:
    """One part of a variant, in glTF space: positions (n,3), normals (n,3), uv (n,2, sheet space, origin top-left), colors (n,3), tris (m,3)."""
    def __init__(self, name, alpha=False):
        self.name, self.alpha = name, alpha
        self.pos, self.nrm, self.uv, self.col, self.tri = [], [], [], [], []
        self.n = 0

    def add(self, pos, nrm, uv, col, tri):
        self.pos.append(np.asarray(pos, np.float32)); self.nrm.append(np.asarray(nrm, np.float32)); self.uv.append(np.asarray(uv, np.float32))
        self.col.append(np.asarray(col, np.float32)); self.tri.append(np.asarray(tri, np.int64).reshape(-1, 3) + self.n); self.n += len(pos)

    def arrays(self):
        cat = lambda xs, k: np.concatenate(xs, 0) if xs else np.zeros((0, k), np.float32)
        nrm = cat(self.nrm, 3); nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
        return cat(self.pos, 3), nrm, cat(self.uv, 2), cat(self.col, 3), cat(self.tri, 3).astype(np.uint32)


def write_mesh(file, parts):
    d = os.path.join(OUT, 'mesh'); os.makedirs(d, exist_ok=True)
    arrs = {}; meta = []
    tris = 0; lo = np.full(3, np.inf); hi = np.full(3, -np.inf)
    for i, p in enumerate(parts):
        pos, nrm, uv, col, tri = p.arrays()
        if len(tri) == 0: continue
        k = len(meta)
        arrs.update({f'p{k}_pos': pos, f'p{k}_nrm': nrm, f'p{k}_uv': uv, f'p{k}_col': col, f'p{k}_idx': tri})
        meta.append({'name': p.name, 'alpha': p.alpha, 'tris': int(len(tri)), 'verts': int(len(pos))})
        tris += len(tri); lo = np.minimum(lo, pos.min(0)); hi = np.maximum(hi, pos.max(0))
    arrs['meta'] = np.frombuffer(json.dumps({'parts': meta}).encode(), dtype=np.uint8)
    np.savez_compressed(os.path.join(d, f'{file}.npz'), **arrs)
    log('mesh', file, 'tris', tris, 'bounds', [round(float(x), 2) for x in lo], [round(float(x), 2) for x in hi])
    return {'file': file, 'tris': int(tris), 'min': lo.tolist(), 'max': hi.tolist(), 'parts': meta}


def write_sheet(color, normal, orm, info):
    save_np(color, os.path.join(OUT, 'sheet_color.png'), noncolor=False)
    save_np(normal, os.path.join(OUT, 'sheet_normal.png'))
    save_np(orm, os.path.join(OUT, 'sheet_orm.png'))
    info = dict(info, size=[int(color.shape[1]), int(color.shape[0])])
    json.dump(info, open(os.path.join(OUT, 'sheet.json'), 'w'), indent=1)
    log('sheet', info['size'])


# ── orient: four sides of a raw model ───────────────────────────────────────────────────────────────────────────────

def import_joined(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
    for o in meshes:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    for o in [o for o in bpy.data.objects if o not in before and o.type != 'MESH']: bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


def studio(sc, target, dist, size=900, ortho=None):
    """A camera and a sun aimed at `target`; returns the camera."""
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    if ortho: cam.data.type = 'ORTHO'; cam.data.ortho_scale = ortho
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
    sun.data.energy = 3.5; sun.rotation_euler = (math.radians(50), 0, math.radians(-35))
    sc.world.use_nodes = True; sc.world.node_tree.nodes['Background'].inputs[1].default_value = 0.6
    sc.render.resolution_x = sc.render.resolution_y = size; sc.render.film_transparent = False
    sc.cycles.samples = 24; sc.view_settings.view_transform = 'Standard'
    return cam


def look_at(cam, eye, target):
    cam.location = eye
    cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler()


def mode_orient():
    sc = reset(); ob = import_joined(EXTRA[0])
    v = np.array([ob.matrix_world @ x.co for x in ob.data.vertices]); c = (v.min(0) + v.max(0)) / 2; ext = float((v.max(0) - v.min(0)).max())
    cam = studio(sc, c, ext, 700)
    for tag, d in (('+X', (1, 0, 0)), ('+Y', (0, 1, 0)), ('-X', (-1, 0, 0)), ('-Y', (0, -1, 0))):
        look_at(cam, Vector(c) + Vector(d) * ext * 2.2 + Vector((0, 0, ext * 0.6)), c)
        sc.render.filepath = os.path.join(OUT, f'from{tag}.png'); bpy.ops.render.render(write_still=True)
    log('orient', 'extent', [round(float(x), 3) for x in (v.max(0) - v.min(0))])
    log('orient', 'square', square_yaw(v))


def square_yaw(v):
    """The turn (degrees about up, -45..45) that puts a model's walls on the axes: the least-area rectangle round its plan below 70% of its height
    (a roof overhang or a chimney does not set it). Tripo's models come out turned 10 to 45 degrees from their views, and the fit then stretches each
    axis on its own, so a building approved at a quarter turn alone stood skewed in its footprint (CivHouse 30 degrees). Approve yaw = the quarter
    turn that faces the front to +Z plus this."""
    v = np.asarray(v, np.float64); z0, z1 = v[:, 2].min(), v[:, 2].max()
    xy = v[v[:, 2] < z0 + 0.7 * (z1 - z0)][:, :2]
    best = None
    for k in range(-900, 901):
        t = math.radians(k / 20); c, s = math.cos(t), math.sin(t)
        q = xy @ np.array([[c, s], [-s, c]]); e = q.max(0) - q.min(0)
        if best is None or e[0] * e[1] < best[0]: best = (e[0] * e[1], k / 20)
    return best[1]


# ── trees and bushes: leaf cards rendered from CC0 scans, crowns built in code ─────────────────────────────────────────
# One builder ("tree") for every species of the trees+bushes family; the batch entry's "species" picks the card kind and the crown:
#   conifer  TreePine: Poly Haven fir sprigs on branch cards in whorls around a tapering trunk
#   oak      TreeOak: ambientCG oak leaves on twig cards, clumped into a broad lumpy crown on a short thick trunk with limbs
#   birch    TreeBirch: small triangular leaves on drooping twig cards in a narrow crown on a tall slim white trunk
#   dead     TreeDead: bare twig cards on a branching grey trunk (no leaves)
#   bush     BushLow, BushTall: a mound of leaf cards, some crossed upright so a low view still reads
#   dry      BushDry (desert): the bush's own crown and cards, graded to a grey sage with a warm tint (the same leaf scan, no new input)
# Each species renders its own sheet (cards + bark), so the family atlas packs one rectangle per template. Cards are two-sided and alpha-tested;
# half of every crown's cards are crossed (turned near-upright about their own axis) so a side-on view keeps the crown's mass. Vertex green is a
# shade: dark at the heart of the crown, light at its rim, which a bake would have given.

def island_rects(alpha, keep=12, skip_bottom=0.0, min_px=60, aspect=(0.25, 4.0)):
    """Bounding boxes (x0, y0, x1, y1 in 0..1, origin top-left) of the separate islands of an alpha sheet (sprigs, leaves): the biggest `keep`,
    and a 256 x 256 mask of those islands (a box can take in a corner of something else on the sheet; clean_alpha() keeps only the islands)."""
    a = resize_np(alpha[..., None].repeat(4, 2), 256, 256)[..., 0] > 0.5
    if skip_bottom: a[int(256 * (1 - skip_bottom)):] = False   # the fir sheet's bottom band holds stems and bark strips, not sprigs
    lab = np.zeros(a.shape, np.int32); n = 0; boxes = []
    for y0 in range(256):
        for x0 in range(256):
            if not a[y0, x0] or lab[y0, x0]: continue
            n += 1; st = [(y0, x0)]; lab[y0, x0] = n; ys = []; xs = []
            while st:
                y, x = st.pop(); ys.append(y); xs.append(x)
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < 256 and 0 <= xx < 256 and a[yy, xx] and not lab[yy, xx]: lab[yy, xx] = n; st.append((yy, xx))
            bw, bh = max(xs) + 1 - min(xs), max(ys) + 1 - min(ys)
            # an island away from the sheet's edges (the edge strips of a twig sheet are bark and stems)
            if len(ys) > min_px and min(xs) > 2 and max(xs) < 253 and aspect[0] < bw / bh < aspect[1]:
                boxes.append((len(ys), n, (min(xs) / 256, min(ys) / 256, (max(xs) + 1) / 256, (max(ys) + 1) / 256)))
    boxes.sort(reverse=True)
    kept = boxes[:keep]
    return [b for _, _, b in kept], np.isin(lab, [k for _, k, _ in kept])


def clean_alpha(alpha_img, mask):
    """A copy of an alpha image with everything outside the kept islands cleared (the mask grown by half a cell, so island edges stay whole)."""
    a = img_np(alpha_img)
    h, w = a.shape[:2]
    m = resize_np(mask.astype(np.float32)[..., None].repeat(3, 2), w, h)[..., 0] > 0.01
    a[..., :3] *= m[..., None]
    im = bpy.data.images.new(alpha_img.name + '_clean', w, h, alpha=True, float_buffer=True)
    im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.flipud(a).astype(np.float32).ravel())
    return im


def sprig_rects(alpha, keep=7):
    return island_rects(alpha, keep, skip_bottom=0.2, aspect=(0.3, 3.0))


class CardBuilder:
    """Quads of sprigs or leaves (and stems) in the card plane (XY, the stem along +Y from 0 to L), each quad textured with one island of the scan."""
    def __init__(self, W, L):
        self.W, self.L = W, L
        self.me = bpy.data.meshes.new('leaves'); self.bm = bmesh.new(); self.uvl = self.bm.loops.layers.uv.new('UVMap')
        self.stems = []

    def quad(self, base, ang, length, rect, lift, flip=False):
        """A leaf or sprig from `base` pointing at angle `ang` (0 = +Y), `length` long, its width from the island's aspect; its stalk end at `base`."""
        x0, y0, x1, y1 = rect; aspect = (x1 - x0) / max(y1 - y0, 1e-6)
        d = Vector((math.sin(ang), math.cos(ang), 0)); s = Vector((d.y, -d.x, 0))
        # a sprig that would leave the card's frame is shortened to reach its edge (cut by the edge, it would show a straight line)
        reach = abs(base.x) + length * abs(d.x) + length * aspect * abs(s.x) / 2
        if reach > self.W * 0.485: length *= max(0.35, (self.W * 0.485 - abs(base.x)) / max(reach - abs(base.x), 1e-6))
        top = base.y + length * max(d.y, 0.0) + length * aspect * abs(s.y) / 2
        if top > self.L * 0.985: length *= max(0.35, (self.L * 0.985 - base.y) / max(top - base.y, 1e-6))
        wid = length * aspect
        p = [base - s * wid / 2, base + s * wid / 2, base + s * wid / 2 + d * length, base - s * wid / 2 + d * length]
        vs = [self.bm.verts.new((q.x, q.y, q.z + lift * (0.4 if i < 2 else 1.0))) for i, q in enumerate(p)]
        f = self.bm.faces.new(vs)
        uvs = ((x0, y1), (x1, y1), (x1, y0), (x0, y0)) if not flip else ((x1, y1), (x0, y1), (x0, y0), (x1, y0))
        for lp, (u, v) in zip(f.loops, uvs): lp[self.uvl].uv = (u, 1 - v)

    def stem(self, a, b, r0, r1):
        self.stems.append((Vector(a), Vector(b), r0, r1))

    def finish(self):
        # everything scaled about the stem's base until it fits the card's frame: a sprig cut by the frame's edge shows a straight line
        xs = [abs(v.co.x) for v in self.bm.verts] + [abs(p[0]) + r for a, b, r0, r1 in self.stems for p, r in ((a, r0), (b, r1))]
        ys = [v.co.y for v in self.bm.verts] + [p[1] + r for a, b, r0, r1 in self.stems for p, r in ((a, r0), (b, r1))]
        k = min(1.0, self.W * 0.485 / max(max(xs, default=0), 1e-6), self.L * 0.99 / max(max(ys, default=0), 1e-6))
        if k < 1.0:
            for v in self.bm.verts: v.co.x *= k; v.co.y *= k; v.co.z *= k
            self.stems = [(a * k, b * k, r0 * k, r1 * k) for a, b, r0, r1 in self.stems]
        log('card fit', round(k, 3))
        self.bm.to_mesh(self.me); self.bm.free(); ob = bpy.data.objects.new('leaves', self.me); bpy.context.scene.collection.objects.link(ob)
        self.me.materials.append(bpy.data.materials['sprig'])
        for a, b, r0, r1 in self.stems:   # tapered stems, bark material
            d = b - a; L = d.length
            bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=r0, radius2=r1, depth=L, location=(a + b) / 2)
            ob = bpy.context.active_object; ob.rotation_mode = 'QUATERNION'; ob.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()); ob.data.materials.append(bpy.data.materials['stem'])


def card_scene(rects, design, rng, kind='conifer', W=5.0, L=10.0):
    """The card for a species: `design` 0 a long side branch (or twig), 1 a denser rounder cluster for the crown's top and heart."""
    cb = CardBuilder(W, L)
    if kind == 'conifer':
        n = 24 if design == 0 else 32
        for i in range(n):
            t = (i + 0.5) / n; side = -1 if i % 2 else 1
            y = 0.3 + t * (L - 1.6 if design == 0 else L - 1.2)
            reach = (1.0 - 0.5 * t) if design == 0 else (0.85 - 0.25 * t)
            ang = side * math.radians(rng.uniform(34, 62))
            cb.quad(Vector((rng.uniform(-0.05, 0.05), y, 0)), ang, W * 0.6 * reach * rng.uniform(0.85, 1.1), rects[rng.integers(len(rects))], rng.uniform(-0.25, 0.35))
        for i in range(10 if design == 0 else 16):   # filler along the stem, pointing forward: the card's heart is solid, its rim feathery
            y = rng.uniform(0.6, L - 1.5)
            cb.quad(Vector((rng.uniform(-0.35, 0.35), y, 0.1)), rng.uniform(-0.45, 0.45), rng.uniform(1.8, 2.8), rects[rng.integers(len(rects))], rng.uniform(0.0, 0.4))
        cb.quad(Vector((0, L - 2.4, 0.2)), 0.0, 2.3, rects[0], 0.2)
        cb.stem((0, 0.1, -0.05), (0, L - 0.7, -0.05), 0.08, 0.03)
    elif kind in ('oak', 'birch', 'bush'):
        # a twig: a stem and side twigs, leaves along them pointing out and forward, a cluster at the tip
        leaf = {'oak': (0.75, 1.05), 'birch': (0.5, 0.72), 'bush': (0.6, 0.85)}[kind]   # leaves small on the twig: the card reads as a mass of leaves, not a few big ones
        twigs = [((0, 0.2), (0, L - 0.8))]
        nt = 7 if design == 0 else 9
        for i in range(nt):
            t = 0.15 + 0.75 * (i + rng.uniform(0, 0.6)) / nt; y = t * (L - 0.8); side = -1 if i % 2 else 1
            reach = W * rng.uniform(0.32, 0.46) * (1 - 0.4 * t if design == 0 else 1)
            twigs.append(((0, y), (side * reach, y + reach * rng.uniform(0.6, 1.1))))
        for (ax, ay), (bx, by) in twigs: cb.stem((ax, ay, -0.04), (bx, by, -0.04), 0.06 if (ax, ay) == (0, 0.2) else 0.035, 0.015)
        per = {'oak': 15, 'birch': 20, 'bush': 17}[kind] + (5 if design else 0)
        for (ax, ay), (bx, by) in twigs:
            tl = math.hypot(bx - ax, by - ay); twd = math.atan2(bx - ax, by - ay)
            for j in range(per):
                f = (j + 0.5) / per
                base = Vector((ax + (bx - ax) * f, ay + (by - ay) * f, 0))
                side = -1 if j % 2 else 1
                ang = twd + side * math.radians(rng.uniform(25, 75)) * (1 if kind != 'birch' else 0.8) + (math.radians(rng.uniform(-15, 25)) if kind == 'birch' else 0)
                ln = rng.uniform(*leaf) * (1.0 - 0.25 * f if tl > 3 else 1.0)
                cb.quad(base, ang, ln, rects[rng.integers(len(rects))], rng.uniform(-0.2, 0.35), flip=bool(rng.integers(2)))
            for j in range(3 if design == 0 else 5):   # the tip cluster
                cb.quad(Vector((bx, by, 0.1)), twd + rng.uniform(-0.9, 0.9), rng.uniform(*leaf), rects[rng.integers(len(rects))], rng.uniform(0, 0.3), flip=bool(rng.integers(2)))
        if design == 1:   # a dense centre so the crown's heart is not see-through
            for j in range(80 if kind != 'bush' else 90):
                cb.quad(Vector((rng.uniform(-W * 0.3, W * 0.3), rng.uniform(1.0, L - 1.5), rng.uniform(-0.2, 0.2))), rng.uniform(-math.pi, math.pi), rng.uniform(*leaf),
                        rects[rng.integers(len(rects))], rng.uniform(-0.2, 0.3), flip=bool(rng.integers(2)))
    elif kind == 'bare':
        # a bare twig: a stem and forking side twigs, no leaves (the dead tree's fine branches)
        def fork(a, ang, ln, r, depth):
            ang = max(-1.1, min(1.1, ang))   # twigs grow up and out, never back down
            # a twig that would leave the card is shortened to reach its edge (or its top)
            room = [(W * 0.46 - abs(a[0])) / max(abs(math.sin(ang)), 1e-6), (L * 0.97 - a[1]) / max(math.cos(ang), 1e-6)]
            ln = max(0.2, min(ln, *room))
            b = (a[0] + math.sin(ang) * ln, a[1] + math.cos(ang) * ln)
            cb.stem((a[0], a[1], 0), (b[0], b[1], 0), r, r * 0.6)
            if depth == 0: return
            nk = 5 if depth == 4 else (3 if depth > 1 else 2)
            for k in range(nk):
                f = 0.18 + 0.78 * (k + rng.uniform(0.15, 0.85)) / nk   # side twigs spread along the parent
                p = (a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)
                fork(p, ang * 0.5 + (1 if k % 2 else -1) * rng.uniform(0.22, 0.5), ln * rng.uniform(0.38, 0.55), r * 0.55, depth - 1)
        fork((0, 0.2), rng.uniform(-0.1, 0.1), L * 0.9, 0.12, 4)
    cb.finish()
    return W, L


def card_materials(diff, alpha, nrm, bark_diff):
    """`sprig` and `stem` materials with an output switch: 0 albedo (emission), 1 world normal (emission), 2 AO (emission)."""
    for m in [m for m in bpy.data.materials if m.name in ('sprig', 'stem')]: bpy.data.materials.remove(m)
    for name, base, al, nm in (('sprig', diff, alpha, nrm), ('stem', bark_diff, None, None)):
        m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial'); tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = base
        em = nt.nodes.new('ShaderNodeEmission'); tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mix = nt.nodes.new('ShaderNodeMixShader')
        nmn = None
        if nm is not None:
            tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nm; nmn = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tn.outputs['Color'], nmn.inputs['Color'])
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        vmath = nt.nodes.new('ShaderNodeVectorMath'); vmath.operation = 'MULTIPLY_ADD'
        vmath.inputs[1].default_value = (0.5, 0.5, 0.5); vmath.inputs[2].default_value = (0.5, 0.5, 0.5)
        nt.links.new((nmn.outputs['Normal'] if nmn else geo.outputs['Normal']), vmath.inputs[0])
        ao = nt.nodes.new('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = 0.6
        sw = nt.nodes.new('ShaderNodeValue'); sw.name = 'SWITCH'
        m1 = nt.nodes.new('ShaderNodeMix'); m1.data_type = 'RGBA'; m2 = nt.nodes.new('ShaderNodeMix'); m2.data_type = 'RGBA'
        c1 = nt.nodes.new('ShaderNodeMath'); c1.operation = 'COMPARE'; c1.inputs[1].default_value = 1.0; c1.inputs[2].default_value = 0.1
        c2 = nt.nodes.new('ShaderNodeMath'); c2.operation = 'COMPARE'; c2.inputs[1].default_value = 2.0; c2.inputs[2].default_value = 0.1
        nt.links.new(sw.outputs[0], c1.inputs[0]); nt.links.new(sw.outputs[0], c2.inputs[0])
        nt.links.new(c1.outputs[0], m1.inputs['Factor']); nt.links.new(tex.outputs['Color'], m1.inputs[6]); nt.links.new(vmath.outputs[0], m1.inputs[7])
        nt.links.new(c2.outputs[0], m2.inputs['Factor']); nt.links.new(m1.outputs[2], m2.inputs[6]); nt.links.new(ao.outputs['AO'], m2.inputs[7])
        nt.links.new(m2.outputs[2], em.inputs['Color'])
        if al is not None:
            ta = nt.nodes.new('ShaderNodeTexImage'); ta.image = al
            nt.links.new(ta.outputs['Color'], mix.inputs['Fac'])
        else: mix.inputs['Fac'].default_value = 1.0
        nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(em.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], out.inputs['Surface'])


def render_card(sc, W, L, px_w, px_h, switch):
    for m in bpy.data.materials:
        if m.node_tree and 'SWITCH' in m.node_tree.nodes: m.node_tree.nodes['SWITCH'].outputs[0].default_value = switch
    sc.render.resolution_x, sc.render.resolution_y = px_w, px_h
    sc.render.filepath = os.path.join(OUT, f'_card_{switch}.png')
    sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.color_depth = '16'
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(sc.render.filepath); im.colorspace_settings.name = 'Non-Color'
    a = img_np(im); bpy.data.images.remove(im); os.remove(sc.render.filepath)
    return a


def thicken(a, times=2, k=0.85):
    """Coverage grown by a 3x3 max `times` times at strength k: fine needles and leaf edges survive the mip chain and the alpha test."""
    d = a.copy()
    for _ in range(times):
        pad = np.pad(d, 1, mode='edge')
        d = np.max(np.stack([pad[y:y + d.shape[0], x:x + d.shape[1]] for y in range(3) for x in range(3)]), 0)
    return np.maximum(a, k * d)


def grade(rgb, value, sat, tint=(1.0, 1.0, 1.0)):
    lum = (rgb * np.array([0.2126, 0.7152, 0.0722], np.float32)).sum(2, keepdims=True)
    return np.clip((lum + (rgb - lum) * sat) * value * np.array(tint, np.float32), 0, 1)


def make_card(design, rects, px_w, px_h, seed, kind='conifer', look=None):
    """One card: (rgba albedo, normal, ao) arrays, px_h tall, the stem's base at the bottom edge. `look`: value, saturation, tint, and the darkening
    towards the stem (0..1) that stands for the shade inside a branch."""
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    sc = bpy.context.scene; rng = np.random.default_rng(seed)
    L = 10.0; W = L * px_w / px_h
    W, L = card_scene(rects, design, rng, kind, W, L)
    cam = bpy.data.objects.new('cardcam', bpy.data.cameras.new('cardcam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = L; cam.location = (0, L / 2, 20); cam.rotation_euler = (0, 0, 0)
    sc.render.film_transparent = True; sc.cycles.samples = 32; sc.cycles.max_bounces = 4; sc.cycles.transparent_max_bounces = 64
    sc.view_settings.view_transform = 'Raw'   # every image is raw values in and out (see load_image)
    sc.cycles.filter_width = 1.0
    sc.world.use_nodes = True; sc.world.node_tree.nodes['Background'].inputs[1].default_value = 0.0
    alb = render_card(sc, W, L, px_w, px_h, 0); nrm = render_card(sc, W, L, px_w, px_h, 1); ao = render_card(sc, W, L, px_w, px_h, 2)
    look = look or {}
    a = thicken(alb[..., 3], look.get('thicken', 2))
    alb_rgb = push_pull(alb[..., :3], np.where(alb[..., 3] > 0.02, alb[..., 3], 0))
    alb_rgb = grade(alb_rgb, look.get('value', 0.8), look.get('sat', 1.2), look.get('tint', (0.96, 1.0, 1.04)))
    # darker towards the stem and the card's middle: the inside of a branch is in its own shade
    h, w = a.shape; yy, xx = np.mgrid[0:h, 0:w]
    centre = 1 - np.clip(np.abs(xx / w - 0.5) * 2, 0, 1)
    along = 1 - yy / h   # 0 at the top (tip), 1 at the bottom (stem)
    dark = look.get('inner', 0.3) * (0.55 * centre + 0.45 * along)
    alb_rgb = alb_rgb * (1 - dark[..., None])
    nrm_rgb = push_pull(nrm[..., :3], a)
    nrm_rgb = np.where(a[..., None] > 0.02, nrm_rgb, nrm_rgb * 0 + np.array([0.5, 0.5, 1.0], np.float32))
    ao1 = push_pull(ao[..., :1].repeat(3, 2), a)[..., :1]
    return np.concatenate([alb_rgb, a[..., None]], 2), nrm_rgb, ao1[..., 0]


def tile_np(arr, w, h, tiles_x, tiles_y):
    one = resize_np(arr, max(1, int(round(w / tiles_x))), max(1, int(round(h / tiles_y))))
    rep = np.tile(one, (int(math.ceil(tiles_y)) + 1, int(math.ceil(tiles_x)) + 1, 1))
    return rep[:h, :w].copy()


def leaf_inputs(key):
    """The colour, alpha and normal images of a leaf source: a Poly Haven twig sheet (three downloads) or an ambientCG leaf-set archive."""
    path = download(key)
    if path.endswith('.zip'):
        d = os.path.dirname(path); base = os.path.basename(path)[:-4]
        f = lambda suf: load_image(os.path.join(d, f'{base}_{suf}.png'))
        return f('Color'), f('Opacity'), f('NormalGL')
    return None


def bark_maps(spec, w, h, tiles):
    """A bark strip (w x h): colour, normal, roughness from a download key or {'birch': key} (white bark drawn over that texture's relief)."""
    if isinstance(spec, dict) and 'birch' in spec:
        d, n, r = bark_maps(spec['birch'], w, h, tiles)
        rng = np.random.default_rng(7)
        base = 0.86 - 0.18 * (1 - grade(d, 1.0, 0.0)[..., :1])   # light grey-white, keeping a little of the relief's tone
        col = np.concatenate([base * 0.98, base * 0.97, base * 0.92], 2)
        for _ in range(int(w * h / 900)):   # dark lenticels: short horizontal dashes, denser low on the trunk
            y = int(h * (rng.random() ** 0.7)); x = rng.integers(0, w); ln = rng.integers(w // 10, w // 3); th = rng.integers(1, 4)
            xs = (np.arange(ln) + x) % w; col[max(0, h - y - th):h - y, xs] *= rng.uniform(0.15, 0.4)
        col[int(h * 0.9):] *= 0.55   # the base of a birch is dark and furrowed
        return np.clip(col, 0, 1), n, np.clip(r * 0.9, 0.4, 0.95)
    if isinstance(spec, dict) and 'grey' in spec:   # weathered dead wood: the bark's relief, its colour drained to a light silver-grey
        d, n, r = bark_maps(spec['grey'], w, h, tiles)
        g = grade(d, 1.0, 0.18) * 0.75 + 0.16
        return np.clip(g * np.array([0.98, 0.97, 0.95], np.float32), 0, 1), n, np.clip(r, 0.7, 1.0)
    d, nm, ro = spec
    return (tile_np(img_np(load_image(download(d)))[..., :3], w, h, 1, tiles), tile_np(img_np(load_image(download(nm)))[..., :3], w, h, 1, tiles),
            tile_np(img_np(load_image(download(ro)))[..., :1], w, h, 1, tiles)[..., 0])


SPECIES_SHEETS = {
    # card size, card kinds, look of the cards, bark tiles up the trunk
    'conifer': dict(card=(448, 1024), kinds=('conifer', 'conifer'), look=dict(value=0.84, sat=1.2, tint=(0.94, 1.0, 1.03), inner=0.22), tiles=6),
    'oak': dict(card=(448, 1024), kinds=('oak', 'oak'), look=dict(value=0.62, sat=1.15, tint=(0.95, 1.0, 0.92), inner=0.34), tiles=4, bark=dict(value=0.85, sat=0.55)),
    'birch': dict(card=(448, 1024), kinds=('birch', 'birch'), look=dict(value=0.78, sat=1.1, tint=(0.98, 1.0, 0.9), inner=0.28), tiles=4),
    'dead': dict(card=(384, 1024), kinds=('bare',), look=dict(value=1.05, sat=0.2, tint=(1.0, 0.99, 0.97), inner=0.12, thicken=1), tiles=4),
    'bush': dict(card=(256, 512), kinds=('bush', 'bush'), look=dict(value=0.74, sat=1.15, tint=(0.95, 1.0, 0.92), inner=0.34), tiles=0),
    'dry': dict(card=(256, 512), kinds=('bush', 'bush'), look=dict(value=0.9, sat=0.28, tint=(1.22, 1.04, 0.72), inner=0.3), tiles=0),
}


def tree_sheet():
    """A species' sheet: its cards side by side and a bark strip (none for bushes). Returns ({region name: (x, y, w, h)}, (sheet w, sheet h))."""
    sp = PROP['species']; cfg = SPECIES_SHEETS[sp]; ins = PROP['inputs']
    CW, CH = cfg['card']
    if sp == 'conifer':
        diff = load_image(download(ins['leaf'][0])); alpha = load_image(download(ins['leaf'][1])); nrm = load_image(download(ins['leaf'][2]))
        rects, mask = sprig_rects(img_np(alpha)[..., 0]); alpha = clean_alpha(alpha, mask)
    elif sp == 'dead':
        diff = alpha = nrm = None; rects = []
    else:
        diff, alpha, nrm = leaf_inputs(ins['leaf'])
        rects, mask = island_rects(img_np(alpha)[..., 0], keep=12, min_px=40); alpha = clean_alpha(alpha, mask)
    log(sp, 'islands', len(rects))
    bark = ins.get('bark')
    bark_img = load_image(download(next(iter(bark.values()))[0] if isinstance(bark, dict) else bark[0])) if bark else None
    if bark_img is None:   # a bush has no bark strip: its twigs are a plain dark brown
        bark_img = bpy.data.images.new('twig', 4, 4, alpha=True); bark_img.colorspace_settings.name = 'Non-Color'
        bark_img.pixels.foreach_set(np.tile(np.array([0.26, 0.2, 0.13, 1.0], np.float32), 16))
    if diff is None:   # bare twigs: the stem material only; a transparent dummy for the leaves
        diff = alpha = bpy.data.images.new('none', 4, 4, alpha=True); diff.pixels.foreach_set(np.zeros(64, np.float32))
        nrm = diff
    card_materials(diff, alpha, nrm, bark_img)
    cards = [make_card(k, rects, CW, CH, 101 + k * 7 + sum(map(ord, PROP["name"])) % 97, kind, cfg['look']) for k, kind in enumerate(cfg['kinds'])]
    BW = 128 if bark else 0
    W = CW * len(cards) + BW
    color = np.zeros((CH, W, 4), np.float32); normal = np.zeros((CH, W, 3), np.float32); orm = np.zeros((CH, W, 3), np.float32)
    regions = {}
    for k, (c, n, ao) in enumerate(cards):
        x = k * CW; color[:, x:x + CW] = c; normal[:, x:x + CW] = n
        orm[:, x:x + CW, 0] = 0.4 + 0.6 * ao; orm[:, x:x + CW, 1] = 0.95; orm[:, x:x + CW, 2] = 0.0   # leaves are matte: a glossy card reads pale at a low sun
        regions[f'card{k}'] = (x, 0, CW, CH)
    if bark:
        bd, bn, br = bark_maps(bark, BW, CH, cfg['tiles'])
        if cfg.get('bark'): bd = grade(bd, cfg['bark'].get('value', 1.0), cfg['bark'].get('sat', 1.0))   # the oak scan's bark reads red-brown in the game's light
        x = CW * len(cards)
        color[:, x:, :3] = bd; color[:, x:, 3] = 1.0; normal[:, x:] = bn
        orm[:, x:, 0] = 1.0; orm[:, x:, 1] = np.clip(br * 1.1, 0.6, 1.0); orm[:, x:, 2] = 0.0
        regions['bark'] = (x, 0, BW, CH)
    write_sheet(color, normal, orm, {'alpha': True, 'regions': {k: list(v) for k, v in regions.items()}})
    return regions, (W, CH)


def region_uv(region, sheet, u, v):
    """Sheet UV (origin top-left) of (u, v) in a region, u across and v UP the region (0 at its bottom edge)."""
    x, y, w, h = region; SW, SH = sheet
    inset = 1.5   # half a texel and a little more, so bilinear never reads the neighbour
    uu = (x + inset + u * (w - 2 * inset)) / SW; vv = (y + inset + (1 - v) * (h - 2 * inset)) / SH
    return uu, vv


UP = np.array([0, 1, 0], np.float32)


class Crown:
    """Trunk, limbs and cards of one tree in glTF space (+Y up); the shading frame is an ellipsoid crown (centre, radii)."""
    def __init__(self, regions, sheet, centre, radii):
        self.trunk = Part('TRUNK'); self.cards = Part('CARDS', alpha=True)
        self.regions, self.sheet = regions, sheet
        self.c = np.asarray(centre, np.float32); self.r = np.asarray(radii, np.float32)

    def tube(self, a, b, r0, r1, sides, v0=0.0, v1=1.0, shade=1.0):
        """A tapered bark cylinder from a to b."""
        a = np.asarray(a, np.float32); b = np.asarray(b, np.float32); d = b - a; L = float(np.linalg.norm(d)); d /= max(L, 1e-6)
        ref = np.array([1, 0, 0], np.float32) if abs(d[0]) < 0.9 else np.array([0, 0, 1], np.float32)
        u = np.cross(d, ref); u /= np.linalg.norm(u); w = np.cross(d, u)
        pts, nrm, uvs = [], [], []
        for j, (p, r, v) in enumerate(((a, r0, v0), (b, r1, v1))):
            for i in range(sides + 1):
                t = 2 * math.pi * i / sides; n = u * math.cos(t) + w * math.sin(t)
                pts.append(p + n * r); nrm.append(n + d * 0.1); uvs.append(region_uv(self.regions['bark'], self.sheet, i / sides, v))
        tri = []
        for i in range(sides):
            tri += [(i, i + 1, sides + 1 + i), (i + 1, sides + 2 + i, sides + 1 + i)]   # counter-clockwise from outside: the ring runs from u towards w about d
        self.trunk.add(pts, nrm, uvs, [(0, shade, 1)] * len(pts), tri)

    def shade_at(self, p, rim=1.0, core=0.62):
        """The baked shade at a point: its depth inside the crown ellipsoid (0 at the surface, 1 at the centre)."""
        q = (np.asarray(p) - self.c) / self.r; depth = max(0.0, 1.0 - float(np.linalg.norm(q)))
        lift = max(0.0, min(1.0, (p[1] - (self.c[1] - self.r[1])) / (2 * self.r[1])))   # lower in the crown is darker too
        return float(min(1.0, (core + (rim - core) * (1 - depth) ** 1.3) * (0.86 + 0.14 * lift)))

    def card(self, base, d, roll, length, width, curl, region, segs_l, segs_w, fold=0.18, normal_bias=0.65):
        """A bent card from `base` along `d` (its stem), turned `roll` about its own axis; normals lean towards the crown's outward normal."""
        d = np.asarray(d, np.float32); d = d / np.linalg.norm(d)
        side = np.cross(UP, d); sl = np.linalg.norm(side)
        side = side / sl if sl > 1e-4 else np.array([1, 0, 0], np.float32)
        n0 = np.cross(d, side); n0 /= np.linalg.norm(n0)
        c, s = math.cos(roll), math.sin(roll)
        side_r = side * c + n0 * s; nrm_r = n0 * c - side * s
        pts, nrms, uvs, cols = [], [], [], []
        for a in range(segs_l + 1):
            fl = a / segs_l
            for b in range(segs_w + 1):
                fw = b / segs_w - 0.5
                p = base + d * (fl * length) - UP * (curl * length * fl * fl) + side_r * (fw * width) + nrm_r * (abs(fw) * width * fold)
                pts.append(p)
                out = (p - self.c) / (self.r * self.r); ol = np.linalg.norm(out); out = out / ol if ol > 1e-6 else UP
                n = (1 - normal_bias) * nrm_r + normal_bias * (out * 0.8 + UP * 0.35)
                nrms.append(n)
                uvs.append(region_uv(self.regions[region], self.sheet, b / segs_w, fl))
                cols.append((1.0, self.shade_at(p), 1.0))
        t = []
        for a in range(segs_l):
            for b in range(segs_w):
                i0 = a * (segs_w + 1) + b; i1 = i0 + 1; i2 = i0 + segs_w + 1; i3 = i2 + 1
                t += [(i0, i2, i1), (i1, i2, i3)]
        self.cards.add(pts, nrms, uvs, cols, t)

    def fit(self, half, floor=-1.0):
        """Keeps the cards within the contract's visual bounds (half the width) and no more than 1 unit into the ground."""
        if not self.cards.pos: return
        pos = np.concatenate(self.cards.pos, 0); rmax = float(np.hypot(pos[:, 0], pos[:, 2]).max())
        k = min(1.0, half / max(rmax, 1e-6))
        for a in self.cards.pos: a[:, 0] *= k; a[:, 2] *= k; np.maximum(a[:, 1], floor, out=a[:, 1])


def roll_of(rng, crossed):
    """A card's roll: most lie near flat (a spray seen from above); `crossed` ones stand near upright so a side view keeps the mass."""
    return math.radians(rng.uniform(55, 88)) * (1 if rng.random() < 0.5 else -1) if crossed else math.radians(rng.uniform(-25, 25))


def conifer_tree(var, regions, sheet, far=False):
    """TreePine: a bark trunk and branch cards in whorls; the crown a cone of radius var.radius. Every third card is crossed (near upright)."""
    rng = np.random.default_rng(var['seed'] + (1000 if far else 0))
    H = float(var['height']); R = float(var['radius'])
    y0 = H * 0.12; y1 = H * 0.94
    cr = Crown(regions, sheet, (0, H * 0.45, 0), (R * 0.9, H * 0.55, R * 0.9))
    r0 = 0.06 * R + 0.4; top = H * 0.97
    rings = 3 if far else 6
    for j in range(rings - 1):
        t0, t1 = j / (rings - 1), (j + 1) / (rings - 1)
        ya, yb = -0.6 + (top + 0.6) * t0 ** 1.15, -0.6 + (top + 0.6) * t1 ** 1.15
        cr.tube((0, ya, 0), (0, yb, 0), r0 * (1 - 0.92 * t0) * (1.3 if j == 0 else 1), r0 * (1 - 0.92 * t1), 5 if far else 8, (ya + 0.6) / (H + 0.6), (yb + 0.6) / (H + 0.6), 0.85)
    nwh = 10 if far else 24
    crown_r = lambda y: R * max(0.0, (H * 0.995 - y) / (H * 0.995 - y0)) ** 0.9
    golden = math.pi * (3 - math.sqrt(5)); k = 0
    for w in range(nwh):
        f = w / (nwh - 1)
        y = y0 + (y1 - y0) * f ** 0.95 + rng.uniform(-0.4, 0.4)
        crad = crown_r(y)
        if crad < 0.8: continue
        per = int(round((6 if far else 9) - (2 if far else 3) * f))
        layers = (1,) if far else (1, 0.8, 0.58)
        for li, lf in enumerate(layers):
            for i in range(per):
                az = k * golden + rng.uniform(-0.3, 0.3); k += 1
                crossed = (k % 3 == 0)
                droop = math.radians(rng.uniform(6, 22) + 16 * (1 - f)) * (1.25 if li else 1)
                reach = crad * lf * 1.1 + 0.5
                droop = min(droop, math.asin(max(0.0, min(0.95, (y - 1.5) / reach))) * 0.8)
                d = np.array([math.cos(az) * math.cos(droop), -math.sin(droop) + 0.08, math.sin(az) * math.cos(droop)], np.float32)
                length = crad * lf * rng.uniform(0.95, 1.12) + 0.6
                width = length * (0.72 if far else 0.62) * (1.15 if li else 1)
                rt = r0 * (1 - 0.92 * y / top)
                base = np.array([math.cos(az) * rt * 0.6, y + (0.0 if li == 0 else rng.uniform(0.4, 1.2)), math.sin(az) * rt * 0.6], np.float32)
                design = 1 if (f > 0.75 or li == 2) else 0
                cr.card(base, d, roll_of(rng, crossed), length, width * (0.75 if crossed else 1.0), rng.uniform(0.06, 0.16), 'card0' if crossed else f'card{design}', 3, 1 if (far or crossed) else 2)
    tip_h = H * 0.14
    for i in range(2 if far else 4):   # the leader: crossed upright cards above the last whorl
        az = i * math.pi / (2 if far else 4) + rng.uniform(0, 0.3)
        cr.card(np.array([0, H - tip_h - 0.3, 0], np.float32), np.array([0, 1, 0], np.float32), az, tip_h, tip_h * 0.55, 0.0, 'card1', 1, 1, 0.0, 0.4)
    cr.fit(PROP['bounds'][0] / 2)
    return [cr.trunk, cr.cards]


def broadleaf_tree(var, regions, sheet, far=False, kind='oak'):
    """TreeOak and TreeBirch: a trunk with limbs to clumps of leaf cards in an ellipsoid crown (oak: broad and low; birch: narrow and drooping)."""
    rng = np.random.default_rng(var['seed'] + (1000 if far else 0))
    H = float(var['height']); R = float(var['radius'])
    oak = kind == 'oak'
    cy, ry = (H * 0.6, H * 0.36) if oak else (H * 0.6, H * 0.38)
    cr = Crown(regions, sheet, (0, cy, 0), (R * 0.82, ry, R * 0.82))
    sides = 4 if far else (8 if oak else 6)
    r0 = (0.07 * R + 0.4) if oak else (0.05 * R + 0.35)
    split = H * (0.34 if oak else 0.86)
    lean = np.array([rng.uniform(-0.04, 0.04), 1, rng.uniform(-0.04, 0.04)], np.float32)
    top_pt = lean / np.linalg.norm(lean) * split
    cr.tube((0, -0.6, 0), top_pt, r0 * 1.25, r0 * (0.8 if oak else 0.6), sides, 0.0, split / H, 0.8)
    if not oak:   # the birch trunk runs on, thin, to the crown's top
        cr.tube(top_pt, (top_pt[0] * 1.5, H * 0.96, top_pt[2] * 1.5), r0 * 0.6, r0 * 0.15, sides, split / H, 1.0, 0.85)
    # clumps on the crown: the oak's spread round a broad dome, the birch's hung along its upper trunk
    nclump = (8 if far else 14) if oak else (6 if far else 14)
    clumps = []
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(nclump):
        f = (i + 0.5) / nclump; az = i * golden + rng.uniform(-0.3, 0.3)
        if oak:
            el = math.asin(-0.35 + 1.1 * f) if f < 0.95 else math.pi / 2
            p = np.array([math.cos(az) * math.cos(el) * R * 0.62, cy + math.sin(el) * ry * 0.62, math.sin(az) * math.cos(el) * R * 0.62], np.float32)
            rad = R * rng.uniform(0.34, 0.44)
        else:
            y = H * (0.32 + 0.6 * f); rr = R * 0.55 * math.sin(math.pi * min(1.0, 0.15 + f * 0.9))
            p = np.array([math.cos(az) * rr, y, math.sin(az) * rr], np.float32); rad = R * rng.uniform(0.36, 0.48) * (1.1 - 0.4 * f)
        clumps.append((p, rad))
        if not far or oak:   # limbs from the trunk to each clump
            start = top_pt * (rng.uniform(0.8, 1.0) if oak else 1.0) if oak else np.array([top_pt[0] * (p[1] / H), p[1] - rad * 0.6, top_pt[2] * (p[1] / H)], np.float32)
            cr.tube(start, p * np.array([0.85, 0.97, 0.85], np.float32), r0 * (0.45 if oak else 0.18), r0 * 0.12, 4 if far else 5, 0.4, 0.9, 0.7)
    # cards: each clump a shell of twig cards pointing outwards, a third of them crossed; the crown's heart filled with dense cards
    per = (5 if far else 26) if oak else (5 if far else 26)
    for p, rad in clumps:
        for j in range(per):
            u = rng.normal(size=3); u[1] = abs(u[1]) * 0.6 + (0.2 if oak else -0.25); u /= np.linalg.norm(u)
            out = (p - cr.c) / cr.r; out = out / max(np.linalg.norm(out), 1e-6)
            d = u + out * 0.6 + (np.array([0, -0.55, 0], np.float32) if not oak else 0); d = d / np.linalg.norm(d)
            base = p - d * rad * rng.uniform(0.35, 0.6)
            ln = rad * rng.uniform(1.0, 1.35) * (1.4 if far else 1.0)
            crossed = rng.random() < 0.35
            cr.card(base, d, roll_of(rng, crossed), ln, ln * (0.62 if far else 0.56), rng.uniform(0.05, 0.14) if oak else rng.uniform(0.15, 0.3),
                    'card1' if (j % 3 == 0) else 'card0', 2 if far else 3, 1 if far else 2)
    if not far:
        for j in range(26 if oak else 16):   # the heart of the crown
            q = rng.normal(size=3) * np.array([0.45, 0.4, 0.45]); p = cr.c + q * cr.r
            d = rng.normal(size=3); d[1] = abs(d[1]); d /= np.linalg.norm(d)
            ln = R * rng.uniform(0.32, 0.45)
            cr.card(p - d * ln * 0.5, d, roll_of(rng, rng.random() < 0.5), ln, ln * 0.5, 0.05, 'card1', 2, 1)
    cr.fit(PROP['bounds'][0] / 2)
    return [cr.trunk, cr.cards]


def dead_tree(var, regions, sheet, far=False):
    """TreeDead: a grey trunk forking into bare branches, bare twig cards at their ends (no leaves, no shadow in the contract)."""
    rng = np.random.default_rng(var['seed'])
    H = float(var['height']); R = PROP['bounds'][0] / 2
    cr = Crown(regions, sheet, (0, H * 0.6, 0), (R, H * 0.45, R))
    r0 = 0.55 + 0.03 * H
    def branch(a, d, ln, r, depth):
        d = d / np.linalg.norm(d); b = a + d * ln
        cr.tube(a, b, r, r * 0.62, 6 if depth > 1 else 4, 0.0, 1.0, 1.0)
        if depth == 0 or r < 0.12:
            for k in range(2):   # twig cards at the tip
                tw = d + rng.normal(size=3) * 0.5; tw[1] = abs(tw[1]) * 0.6 + 0.2; tw /= np.linalg.norm(tw)
                cr.card(b - tw * 0.3, tw, roll_of(rng, k == 1), ln * 1.1 + 2.5, (ln * 1.1 + 2.5) * 0.375, 0.04, 'card0', 1, 1, 0.0, 0.3)
            return
        n = 2 if depth > 1 else 3
        for k in range(n):
            nd = d + rng.normal(size=3) * 0.55; nd[1] = abs(nd[1]) * 0.8 + 0.15
            branch(b, nd, ln * rng.uniform(0.55, 0.75), r * 0.6, depth - 1)
    trunk_top = np.array([rng.uniform(-0.6, 0.6), H * 0.42, rng.uniform(-0.6, 0.6)], np.float32)
    cr.tube((0, -0.6, 0), trunk_top, r0 * 1.3, r0 * 0.75, 7, 0.0, 0.45, 1.0)
    for k in range(3):
        az = 2 * math.pi * k / 3 + rng.uniform(-0.4, 0.4)
        d = np.array([math.cos(az) * 0.6, 1.0, math.sin(az) * 0.6], np.float32)
        branch(trunk_top, d, H * 0.3, r0 * 0.55, 3)
    for c in cr.cards.col: c[:, 0] = 0.0   # bare grey wood takes no green tint
    # the branches may reach past the template's bounds: the whole tree (wood and twigs) is drawn in to them, centred on the trunk
    allp = np.concatenate(cr.trunk.pos + cr.cards.pos, 0)
    k = min(1.0, R / max(float(np.hypot(allp[:, 0], allp[:, 2]).max()), 1e-6))
    top = float(allp[:, 1].max()); ky = min(1.0, H / top) if top > H * 1.05 else 1.0
    for a in cr.trunk.pos + cr.cards.pos: a[:, 0] *= k; a[:, 2] *= k; a[:, 1] *= ky
    return [cr.trunk, cr.cards]


def bush(var, regions, sheet, far=False):
    """BushLow, BushTall and BushDry: a mound of leaf cards round a short stem cluster, half of them crossed upright, darkening to the middle."""
    rng = np.random.default_rng(var['seed'])
    H = float(var['height']); R = float(var['radius'])
    cr = Crown(regions, sheet, (0, H * 0.45, 0), (R * 0.9, H * 0.6, R * 0.9))
    n = int(var.get('cards', 70))
    for j in range(n):
        az = rng.uniform(0, 2 * math.pi); el = math.radians(rng.uniform(10, 80))
        d = np.array([math.cos(az) * math.cos(el), math.sin(el), math.sin(az) * math.cos(el)], np.float32)
        base = np.array([rng.normal() * R * 0.15, rng.uniform(-0.3, H * 0.25), rng.normal() * R * 0.15], np.float32)
        ln = math.hypot(R * math.cos(el), H * math.sin(el)) * rng.uniform(0.8, 1.05)
        cr.card(base, d, roll_of(rng, j % 2 == 0), ln, ln * 0.55, 0.12, 'card1' if j % 3 == 0 else 'card0', 2, 1, 0.12, 0.7)
    cr.fit(PROP['bounds'][0] / 2, floor=-0.5)
    allp = np.concatenate(cr.cards.pos, 0); top = float(allp[:, 1].max())
    if top > H * 1.08:
        for a in cr.cards.pos: a[:, 1] *= H / top
    return [cr.cards]


TREES = {'conifer': conifer_tree, 'oak': lambda v, r, s, far=False: broadleaf_tree(v, r, s, far, 'oak'),
         'birch': lambda v, r, s, far=False: broadleaf_tree(v, r, s, far, 'birch'), 'dead': dead_tree, 'bush': bush, 'dry': bush}


def build_tree():
    regions, sheet = tree_sheet()
    make = TREES[PROP['species']]
    out = []
    for n, var in enumerate(PROP['variants']):
        out.append(write_mesh(f'{PROP["name"]}_{n}', make(var, regions, sheet)))
        if PROP.get('far'): out.append(write_mesh(f'{PROP["name"]}_{n}_far', make(var, regions, sheet, far=True)))
    return out


build_conifer = build_tree   # the pilot batch's builder name


# ── reduce and re-bake: scans and generated models ──────────────────────────────────────────────────────────────────
# bl_unit.py's steps, cut down for props: weld, collapse to the budget, sharp-edge normals, fresh UVs, then colour, normal, roughness and metal
# and ambient occlusion baked from the full model into a region-sized sheet. AO goes into the ORM's red and, at AO_STRENGTH, into the colour
# (the game's sun does not see the ORM occlusion, which only darkens the sky light). ROUGH_COMP raises a generated model's roughness as bl_unit does.
AO_STRENGTH = float(os.environ.get('AO_STRENGTH', '0.6'))


def select_only(*obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def tri_count(ob): return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def world_np(ob):
    a = np.empty(len(ob.data.vertices) * 3); ob.data.vertices.foreach_get('co', a); a = a.reshape(-1, 3)
    m = np.array(ob.matrix_world); return a @ m[:3, :3].T + m[:3, 3]


def deviation(lo, hi):
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get(); tree = BVHTree.FromObject(lo, dg)
    hv = world_np(hi); pick = np.random.default_rng(3).choice(len(hv), min(30000, len(hv)), replace=False)
    d = np.array([(tree.find_nearest(Vector(hv[i].tolist()))[3] or 0.0) for i in pick])
    return float(np.percentile(d, 99))


def reduce(hi, target, sharp_deg, weld, margin=0.004, remesh=0.0):
    """A reduced copy of `hi` (applied transforms) with `target` triangles, sharp-edge normals and fresh packed UVs (`margin` between islands, as a
    fraction of the sheet: a small sheet needs a wider one, or its islands bleed into each other in the mips). `remesh` > 0 first rebuilds the
    copy as one closed voxel shell (voxel size `remesh` x the largest extent): a Tripo model is hundreds of loose shells (frames, gutters, sills)
    that a collapse cannot remove, so a far level of detail stopped at 900 to 1,200 triangles of its 450 without it."""
    lo = hi.copy(); lo.data = hi.data.copy(); lo.name = 'LO'; bpy.context.scene.collection.objects.link(lo)
    ext = float((world_np(hi).max(0) - world_np(hi).min(0)).max())
    if remesh > 0:
        m = lo.modifiers.new('vox', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = remesh * ext; m.adaptivity = 0.0
        select_only(lo); bpy.ops.object.modifier_apply(modifier='vox')
    bm = bmesh.new(); bm.from_mesh(lo.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld * ext); bm.to_mesh(lo.data); bm.free(); lo.data.update()
    for th in (0.0, 0.002, 0.005):
        if tri_count(lo) <= 1.08 * target: break
        if th:
            bm = bmesh.new(); bm.from_mesh(lo.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=th * ext)
            bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=th * ext * 0.5); bm.to_mesh(lo.data); bm.free(); lo.data.update()
        m = lo.modifiers.new('dec', 'DECIMATE'); m.ratio = min(1.0, target / max(tri_count(lo), 1)); m.use_collapse_triangulate = True
        select_only(lo); bpy.ops.object.modifier_apply(modifier='dec')
    select_only(lo); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(sharp_deg))
    while lo.data.uv_layers: lo.data.uv_layers.remove(lo.data.uv_layers[0])
    lo.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin)
    bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(rotate=True, margin=margin); bpy.ops.object.mode_set(mode='OBJECT')
    lo.data.materials.clear()
    log('reduced', hi.name, tri_count(hi), '->', tri_count(lo))
    return lo


def bake_sheet(lo, hi, px, rough_comp=(1.0, 0.0), metal_default=0.0):
    """Colour, normal, ORM baked from `hi` into `lo`'s UVs at px x px. Returns (rgba, normal, orm) arrays (row 0 at the top)."""
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 8
    sc.render.bake.use_pass_direct = False; sc.render.bake.use_pass_indirect = False; sc.render.bake.use_pass_color = True
    sc.world.light_settings.distance = float(os.environ.get('AO_DIST', '0')) or 0.06 * float((world_np(lo).max(0) - world_np(lo).min(0)).max())
    dist = deviation(lo, hi); cage = max(dist * 1.2, 0.002 * float((world_np(lo).max(0) - world_np(lo).min(0)).max()))
    mat = bpy.data.materials.new('bake'); mat.use_nodes = True; nt = mat.node_tree; lo.data.materials.append(mat)
    def target(name):
        im = bpy.data.images.new(name, px, px, alpha=True, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = im
        for x in nt.nodes: x.select = False
        n.select = True; nt.nodes.active = n
        return im
    def run(kind, **extra):
        select_only(lo, hi); lo.select_set(True); hi.select_set(True); bpy.context.view_layer.objects.active = lo
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=cage, max_ray_distance=cage * 2.5, margin=12, **extra)
    out = {}
    im = target('b_color'); run('DIFFUSE', pass_filter={'COLOR'}); out['color'] = img_np(im)
    im = target('b_normal'); run('NORMAL'); out['normal'] = img_np(im)
    im = target('b_ao'); run('AO'); out['ao'] = img_np(im)
    # roughness and metal: the full model's own inputs, as emission (Cycles' ROUGHNESS bake misreads generated models, see bl_unit.bake_mr)
    saved = []
    for m in {s.material for s in hi.material_slots if s.material}:
        mnt = m.node_tree; bs = next((n for n in mnt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        outn = next(n for n in mnt.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output)
        old = outn.inputs['Surface'].links[0].from_socket if outn.inputs['Surface'].links else None
        comb = mnt.nodes.new('ShaderNodeCombineColor'); em = mnt.nodes.new('ShaderNodeEmission')
        for ch, sock, dflt in (('Green', 'Roughness', 0.7), ('Blue', 'Metallic', metal_default)):
            if bs is not None and bs.inputs[sock].links: mnt.links.new(bs.inputs[sock].links[0].from_socket, comb.inputs[ch])
            else: comb.inputs[ch].default_value = bs.inputs[sock].default_value if bs is not None else dflt
        mnt.links.new(comb.outputs['Color'], em.inputs['Color']); mnt.links.new(em.outputs['Emission'], outn.inputs['Surface'])
        saved.append((mnt, outn, old, comb, em))
    im = target('b_mr'); run('EMIT'); mr = img_np(im)
    for mnt, outn, old, comb, em in saved:
        if old is not None: mnt.links.new(old, outn.inputs['Surface'])
        mnt.nodes.remove(comb); mnt.nodes.remove(em)
    # colour bakes as linear; the sheet keeps sRGB-encoded colour like every texture of the game
    lin = np.clip(out['color'][..., :3], 0, 1)
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
    ao = np.clip(out['ao'][..., 0], 0, 1)
    hit = mr[..., 1] > 0.02
    rough = np.where(hit, np.clip(mr[..., 1] * rough_comp[0] + rough_comp[1], 0.05, 1.0), float(np.median(mr[hit, 1])) if hit.any() else 0.7)
    color = np.concatenate([np.clip(srgb * (1 - AO_STRENGTH + AO_STRENGTH * ao[..., None]), 0, 1), np.ones(ao.shape + (1,), np.float32)], 2)
    orm = np.stack([ao, rough, np.clip(mr[..., 2], 0, 1)], 2)
    return color.astype(np.float32), out['normal'][..., :3].astype(np.float32), orm.astype(np.float32)


def face_colors(lo, color):
    """The baked colour (sRGB) at each face of `lo`: the mean of three points inside each triangle's UVs."""
    me = lo.data; me.calc_loop_triangles(); uvl = me.uv_layers.active.data
    h, w = color.shape[:2]; out = np.zeros((len(me.polygons), 3)); cnt = np.zeros(len(me.polygons))
    for t in me.loop_triangles:
        uv = [uvl[l].uv for l in t.loops]
        for a, b, c in ((0.6, 0.2, 0.2), (0.2, 0.6, 0.2), (0.2, 0.2, 0.6)):
            u = a * uv[0].x + b * uv[1].x + c * uv[2].x; v = a * uv[0].y + b * uv[1].y + c * uv[2].y
            px = min(w - 1, max(0, int(u * w))); py = min(h - 1, max(0, int((1 - v) * h)))
            out[t.polygon_index] += color[py, px, :3]; cnt[t.polygon_index] += 1
    return out / np.maximum(cnt[:, None], 1)


def tint_mask(lo, color, rule):
    """Per-face tint weight (docs/plans/map-props-art.md 0): 1 on walls and roof (`walls`) or painted body (`body`), 0 on glass, frames,
    tyres and trim; `none` is 0 everywhere (wrecks)."""
    n = len(lo.data.polygons)
    if rule in (None, 'none'): return np.zeros(n)
    if rule == 'all': return np.ones(n)
    fc = face_colors(lo, color); lum = fc @ np.array([0.2126, 0.7152, 0.0722]); sat = fc.max(1) - fc.min(1)
    nz = np.array([abs(p.normal.z) for p in lo.data.polygons])
    if rule == 'walls': return np.where((lum < 0.22) & (nz < 0.5), 0.0, 1.0)   # dark glass, frames and doors on walls; roofs keep the tint
    if rule == 'body': return np.where((lum > 0.42) & (sat < 0.2), 1.0, 0.0)   # the white paint; glass, tyres, wheels and trim do not
    raise ValueError(rule)


def to_part(lo, name, region, sheet, mask, shade=None, alpha=False):
    """`lo` (Blender, Z up) as a Part in glTF space; UVs land in `region` of the sheet; per-face mask -> vertex R, shade -> G."""
    me = lo.data; me.calc_loop_triangles()
    cn = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', cn) if hasattr(me, 'corner_normals') else None
    cn = cn.reshape(-1, 3)
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    uvl = np.empty(len(me.loops) * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', uvl); uvl = uvl.reshape(-1, 2)
    lv = np.empty(len(me.loops), np.int64); me.loops.foreach_get('vertex_index', lv)
    lt = np.empty(len(me.loop_triangles) * 3, np.int64); me.loop_triangles.foreach_get('loops', lt); lt = lt.reshape(-1, 3)
    tp = np.empty(len(me.loop_triangles), np.int64); me.loop_triangles.foreach_get('polygon_index', tp)
    x, y, w, h = region; SW, SH = sheet
    corner = lt.ravel(); face = np.repeat(tp, 3)
    pos = co[lv[corner]]; nrm = cn[corner]; uv = uvl[corner]
    key = np.concatenate([np.round(pos, 4), np.round(nrm, 3), np.round(uv, 5), mask[face][:, None], (shade[face][:, None] if shade is not None else np.ones((len(face), 1)))], 1)
    uniq, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.ravel()
    P = uniq[:, 0:3]; N = uniq[:, 3:6]; UV = uniq[:, 6:8]; M = uniq[:, 8]; S = uniq[:, 9]
    part = Part(name, alpha)
    gl_pos = np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1); gl_nrm = np.stack([N[:, 0], N[:, 2], -N[:, 1]], 1)
    gl_uv = np.stack([(x + UV[:, 0] * w) / SW, (y + (1 - UV[:, 1]) * h) / SH], 1)
    part.add(gl_pos, gl_nrm, gl_uv, np.stack([M, S, np.ones_like(M)], 1), inv.reshape(-1, 3))
    return part


def fit(ob, size_xyz, mode='uniform', sink=0.0, fill=1.0):
    """Scales `ob` (applied) to size_xyz = (x, depth along the front, height), centres its footprint on the origin and puts its lowest point
    at -sink. 'uniform' keeps proportions inside the box; 'squash' then also lowers a height that is too big; 'height' sets the height,
    stretching at most 1.6 times (a scanned rock still reads as rock). `fill` > 1 lets the footprint fill the box, each horizontal axis
    scaled on its own by at most that ratio to the other, and the height follows the larger (a generated building whose plan came out
    squarer than its concept and its footprint)."""
    v = world_np(ob); lo, hi = v.min(0), v.max(0); ext = hi - lo
    sx, sy = size_xyz[0] / ext[0], size_xyz[1] / ext[1]
    s = min(sx, sy)
    if fill > 1.0:
        sx, sy = min(sx, s * fill), min(sy, s * fill)
    else:
        sx = sy = s
    sh = max(sx, sy)
    if mode == 'uniform': sz = min(sh, size_xyz[2] / ext[2]); f = sz / sh; sx, sy = sx * f, sy * f
    elif mode == 'squash': sz = min(sh, size_xyz[2] / ext[2])
    else: sz = min(1.6 * sh, size_xyz[2] / ext[2])
    c = (lo + hi) / 2
    ob.matrix_world = Matrix.Translation((0, 0, -sink)) @ Matrix.Diagonal((sx, sy, sz, 1)) @ Matrix.Translation((-c[0], -c[1], -lo[2]))
    select_only(ob); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    v = world_np(ob); log('fit', ob.name, 'extent', [round(float(x), 2) for x in (v.max(0) - v.min(0))], 'scale', [round(x, 4) for x in (sx, sy, sz)])


def import_model(path, yaw_deg=0.0):
    ob = import_joined(path); ob.name = 'HI'
    if yaw_deg:
        ob.matrix_world = Matrix.Rotation(math.radians(yaw_deg), 4, 'Z') @ ob.matrix_world
        select_only(ob); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


def bounds_xyz(p):
    """The contract's visual bounds as Blender (x, y depth along the front, z height): batch bounds are [x, z(front), height]."""
    b = p['bounds']; return (b[0], b[1], b[2])


def fit_generated(hi, p):
    """The fit a Tripo prop's model gets (build_generated), shared with its far level of detail (build_farset) so both land on the same shape.
    'squash' (wrecks, and a building whose model came out taller than its footprint allows: CivShop) fills the footprint and lowers the height."""
    cls = p['class']
    fit(hi, bounds_xyz(p), p.get('fit_mode', 'squash' if cls == 'wreck' else 'uniform'), sink=0.4 if cls in ('building', 'wreck') else 0.0, fill=p.get('fill', 1.0))


def build_generated():
    """A Tripo model (house, car, wreck): yaw, fit, reduce, re-bake into the prop's sheet, tint mask by colour."""
    yaw = STATE.get('approved', {}).get('orient', {}).get('yaw', 0.0)
    hi = import_model(EXTRA[0], yaw)
    fit_generated(hi, PROP)
    # `remesh` (the 1.5.0 settlement buildings): one closed voxel shell before the collapse, or a 3k model tears where Tripo's loose shells (porch roofs,
    # gutters, door frames) collapse into holes
    lo = reduce(hi, PROP.get('target', 8000), 30, 0.0002, remesh=float(PROP.get('remesh', 0.0)))
    px = PROP['region'][0]
    color, normal, orm = bake_sheet(lo, hi, px, rough_comp=(1.5, 0.1))
    mask = tint_mask(lo, color, PROP.get('tint', 'none'))
    log('tint faces', int(mask.sum()), 'of', len(mask))
    write_sheet(color, normal, orm, {'alpha': False, 'regions': {'all': [0, 0, px, px]}})
    part = to_part(lo, 'BODY', (0, 0, px, px), (px, px), mask)
    return [write_mesh(f'{PROP["name"]}_{VARIANT}', [part])]


def build_farset():
    """Far levels of detail of a family's Tripo buildings (map-props-art.md 1: about 300 to 600 triangles each), all in one shared sheet: each prop
    named in `of` is imported, turned and fitted exactly as its own build does (its approved yaw, fit_generated), reduced to `far.target` and baked
    into its own `cell` of this sheet. One small texture serves every far mesh of the family, and a building that is already built keeps its sheet
    and its glb byte for byte. Each mesh is `<Name>_<n>_far` and names the template it belongs to (`template`), so the atlas ships it as that
    template's file."""
    far = PROP['far']; cell = int(PROP['cell']); cols = int(PROP.get('cols', 4))
    key = lambda p: p['name'] if not p.get('variant') else f"{p['name']}#{p['variant']}"
    srcs = [next(p for p in BATCH['props'] if key(p) == k) for k in PROP['of']]
    rows = -(-len(srcs) // cols); SW, SH = cols * cell, rows * cell
    color = np.zeros((SH, SW, 4), np.float32); normal = np.zeros((SH, SW, 3), np.float32); orm = np.zeros((SH, SW, 3), np.float32)
    normal[...] = (0.5, 0.5, 1.0); orm[...] = (1.0, 0.8, 0.0)
    out = []; regions = {}
    for i, src in enumerate(srcs):
        slug = src['name'].replace('.', '-').lower() + ('' if not src.get('variant') else f"-{src['variant']}")
        sd = os.path.join(WORK, slug)
        st = json.load(open(os.path.join(sd, 'state.json')))
        glb = next((f for f in (os.path.join(sd, 'model-model.glb'), os.path.join(sd, 'model-pbr_model.glb')) if os.path.exists(f)), None)
        if glb is None or 'orient' not in st.get('done', {}): raise RuntimeError(f'{key(src)}: no oriented Tripo model in {sd}')
        hi = import_model(glb, st.get('approved', {}).get('orient', {}).get('yaw', 0.0))
        fit_generated(hi, src)
        lo = reduce(hi, int(far['target']), 30, 0.0002, margin=float(far.get('margin', 0.02)), remesh=float(far.get('remesh', 0.01)))
        c, n, o = bake_sheet(lo, hi, cell, rough_comp=(1.5, 0.1))
        x, y = (i % cols) * cell, (i // cols) * cell
        color[y:y + cell, x:x + cell] = c; normal[y:y + cell, x:x + cell] = n; orm[y:y + cell, x:x + cell] = o
        mask = tint_mask(lo, c, src.get('tint', 'none'))
        name = f"{src['name']}_{int(src.get('variant', 0))}_far"
        m = write_mesh(name, [to_part(lo, 'BODY', (x, y, cell, cell), (SW, SH), mask)])
        m['template'] = f"u2050.prop.{src['name']}"
        out.append(m); regions[name] = [x, y, cell, cell]
        for ob in (lo, hi): bpy.data.objects.remove(ob, do_unlink=True)
        bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
    write_sheet(color, normal, orm, {'alpha': False, 'regions': regions})
    return out


def build_scan():
    """Poly Haven scans (RockMedium): one loose piece of the scan per variant, fitted, reduced and re-baked side by side into one sheet."""
    path = download(PROP['inputs'][0])
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
    pieces = []
    for o in meshes:   # every rock of the set is its own node (a loose-part split would cut scan shells apart)
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw; select_only(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in [o for o in bpy.data.objects if o.type != 'MESH']: bpy.data.objects.remove(o, do_unlink=True)
    pieces = [o for o in bpy.data.objects if o.type == 'MESH']
    ext = {o.name: (world_np(o).max(0) - world_np(o).min(0)) for o in pieces}
    big = max(float(e[0] * e[1]) for e in ext.values())
    # the pieces to choose from, by footprint against the biggest piece's (`select`, default: the bigger pieces, at least 0.35 of it), the
    # tallest for its width first (the contract's rocks are 0.3 to 0.7 as tall as wide; these scans' rocks are flatter, so the tallest need the
    # least stretch). RockSmall takes the set's smaller pieces, so it never repeats a RockMedium.
    lo_f, hi_f = PROP.get('select', [0.35, 1.0])
    pieces = [o for o in pieces if lo_f * big <= float(ext[o.name][0] * ext[o.name][1]) <= hi_f * big]
    pieces.sort(key=lambda o: float(ext[o.name][2] / max(ext[o.name][0], ext[o.name][1])), reverse=True)
    log('scan pieces', len(pieces), [[round(float(x), 3) for x in (world_np(o).max(0) - world_np(o).min(0))] for o in pieces[:6]])
    px = PROP['region'][0]; nvar = len(PROP['variants']); SW, SH = px * nvar, px
    color = np.zeros((SH, SW, 4), np.float32); normal = np.zeros((SH, SW, 3), np.float32); orm = np.zeros((SH, SW, 3), np.float32)
    out = []; parts = []
    for n, var in enumerate(PROP['variants']):
        hi = pieces[var['pick']]; hi.name = f'HI{n}'
        b = bounds_xyz(PROP)
        fit(hi, (b[0], b[1], var['height']), 'height', sink=0.15 * var['height'])
        others = [o for o in bpy.data.objects if o.type == 'MESH' and o is not hi]
        for o in others: o.hide_render = True
        lo = reduce(hi, PROP.get('target', 2400), 75, 0.0001)
        c, nm, om = bake_sheet(lo, hi, px)
        if PROP.get('grade'):   # a scan set warmer than its neighbours (rock_moss_set_01 beside the grey RockMedium) drawn towards their grey
            g = PROP['grade']; c[..., :3] = grade(c[..., :3], g.get('value', 1.0), g.get('sat', 1.0), g.get('tint', (1.0, 1.0, 1.0)))
        color[:, n * px:(n + 1) * px] = c; normal[:, n * px:(n + 1) * px] = nm; orm[:, n * px:(n + 1) * px] = om
        parts.append(to_part(lo, 'ROCK', (n * px, 0, px, px), (SW, SH), np.ones(len(lo.data.polygons))))
        bpy.data.objects.remove(lo, do_unlink=True)
        for o in others: o.hide_render = False
        hi.hide_render = True
    write_sheet(color, normal, orm, {'alpha': False, 'regions': {f'v{n}': [n * px, 0, px, px] for n in range(nvar)}})
    for n, part in enumerate(parts): out.append(write_mesh(f'{PROP["name"]}_{n}', [part]))
    return out


# ── the bridge kit (u2050.bridge.Span): exact dimensions, modelled here; CC0 ambientCG surfaces painted into a trim sheet ──────────────
# docs/plans/map-props-art.md 3. Pieces run along +Z with the pivot on the centre line at the road surface (the deck top, y = 0), centred on
# their own length: AbutmentFrom (25, its bank face at z = -12.5), Segment (50, two variants: plain, a lamp pair) and AbutmentTo (the mirror
# of AbutmentFrom). 60 wide: a 36-wide road (u2050.road.Asphalt), kerbs and footpaths, a concrete upstand with a steel railing 8 high, all
# inside the outer 4 units of each side (|x| 26..30) the sim leaves unwalkable; deck 4 thick. Faces map into the trim sheet (no bake), so
# every piece shares one texture set; vertex G carries the shading a bake would have given (under the deck, against the upstand).
BR = {'half': 30.0, 'road': 18.0, 'kerb': 19.0, 'walk': 26.5, 'upstand': 28.5, 'cornice_y': 0.8, 'deck': 4.0, 'up_y': 3.0, 'rail': 27.5, 'rail_top': 8.2}
BRIDGE_SHEET = (2048, 1024)
BRIDGE_REGIONS = {'deck': (0, 0, 1024, 1024), 'conc': (1024, 0, 512, 512), 'old': (1536, 0, 512, 512), 'metal': (1024, 512, 256, 256),
                  'lamp': (1280, 512, 256, 256), 'rail': (1024, 896, 1024, 128)}


class Kit:
    """Faces of one bridge piece, with planar UVs into the trim sheet."""
    def __init__(self):
        self.solid = Part('DECK'); self.rail = Part('RAIL', alpha=True)

    def quad(self, pts, normal, region, uvs, shade=1.0, part=None):
        part = part or self.solid
        pts = [np.asarray(p, np.float32) for p in pts]; n = np.asarray(normal, np.float32); n /= np.linalg.norm(n)
        if np.dot(np.cross(pts[1] - pts[0], pts[2] - pts[0]), n) < 0: pts = pts[::-1]; uvs = uvs[::-1]
        uv = [region_uv(BRIDGE_REGIONS[region], BRIDGE_SHEET, min(1, max(0, u)), min(1, max(0, v))) for u, v in uvs]
        part.add(pts, [n] * 4, uv, [(0.0, shade, 1.0)] * 4, [(0, 1, 2), (0, 2, 3)])

    def box(self, x0, x1, y0, y1, z0, z1, region, scale, shade=1.0, faces='xXyYzZ'):
        """An axis-aligned box; each face maps its own two axes into the region at `scale` world units per region."""
        c = lambda a: min(1.0, max(0.0, a / scale))
        if 'x' in faces: self.quad([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], (-1, 0, 0), region, [(c(z0 + 25), c(y0 + 25)), (c(z1 + 25), c(y0 + 25)), (c(z1 + 25), c(y1 + 25)), (c(z0 + 25), c(y1 + 25))], shade)
        if 'X' in faces: self.quad([(x1, y0, z0), (x1, y0, z1), (x1, y1, z1), (x1, y1, z0)], (1, 0, 0), region, [(c(z0 + 25), c(y0 + 25)), (c(z1 + 25), c(y0 + 25)), (c(z1 + 25), c(y1 + 25)), (c(z0 + 25), c(y1 + 25))], shade)
        if 'y' in faces: self.quad([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], (0, -1, 0), region, [(c(x0 + 30), c(z0 + 25)), (c(x1 + 30), c(z0 + 25)), (c(x1 + 30), c(z1 + 25)), (c(x0 + 30), c(z1 + 25))], shade * 0.6)
        if 'Y' in faces: self.quad([(x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)], (0, 1, 0), region, [(c(x0 + 30), c(z0 + 25)), (c(x1 + 30), c(z0 + 25)), (c(x1 + 30), c(z1 + 25)), (c(x0 + 30), c(z1 + 25))], shade)
        if 'z' in faces: self.quad([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)], (0, 0, -1), region, [(c(x0 + 30), c(y0 + 25)), (c(x1 + 30), c(y0 + 25)), (c(x1 + 30), c(y1 + 25)), (c(x0 + 30), c(y1 + 25))], shade)
        if 'Z' in faces: self.quad([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], (0, 0, 1), region, [(c(x0 + 30), c(y0 + 25)), (c(x1 + 30), c(y0 + 25)), (c(x1 + 30), c(y1 + 25)), (c(x0 + 30), c(y1 + 25))], shade)

    def deck(self, z0, z1, rail_z0=None):
        """The cross-section over z0..z1: road, kerbs, footpaths, upstands, cornice, fascia, underside, railing (from rail_z0)."""
        b = BR; du = lambda x: (x + b['walk']) / (2 * b['walk']); dv = lambda z: (z + 25) / 50
        self.quad([(-b['road'], 0, z0), (b['road'], 0, z0), (b['road'], 0, z1), (-b['road'], 0, z1)], (0, 1, 0), 'deck', [(du(-b['road']), dv(z0)), (du(b['road']), dv(z0)), (du(b['road']), dv(z1)), (du(-b['road']), dv(z1))])
        for s in (-1, 1):
            xr, xk = s * b['road'], s * b['walk']
            self.quad([(xr, 0, z0), (xr, 0.5, z0), (xr, 0.5, z1), (xr, 0, z1)], (-s, 0, 0), 'deck', [(du(xr + s * 0.5), dv(z0))] * 2 + [(du(xr + s * 0.5), dv(z1))] * 2, 0.9)
            self.quad([(xr, 0.5, z0), (xk, 0.5, z0), (xk, 0.5, z1), (xr, 0.5, z1)], (0, 1, 0), 'deck', [(du(xr), dv(z0)), (du(xk), dv(z0)), (du(xk), dv(z1)), (du(xr), dv(z1))], 0.97)
            xu = s * b['upstand']; xh = s * b['half']
            lo_x, hi_x = min(xk, xu), max(xk, xu)
            self.box(lo_x, hi_x, 0.5, b['up_y'], z0, z1, 'conc', 60, 0.88, faces=('x' if s > 0 else 'X') + 'Y')
            self.quad([(xu, b['cornice_y'], z0), (xu, b['up_y'], z0), (xu, b['up_y'], z1), (xu, b['cornice_y'], z1)], (s, 0, 0), 'conc', [((z0 + 25) / 60, 28.8 / 60), ((z0 + 25) / 60, 31 / 60), ((z1 + 25) / 60, 31 / 60), ((z1 + 25) / 60, 28.8 / 60)], 0.95)
            self.quad([(xu, b['cornice_y'], z0), (xh, b['cornice_y'], z0), (xh, b['cornice_y'], z1), (xu, b['cornice_y'], z1)], (0, 1, 0), 'conc', [((xu + 30) / 60, (z0 + 25) / 60), ((xh + 30) / 60, (z0 + 25) / 60), ((xh + 30) / 60, (z1 + 25) / 60), ((xu + 30) / 60, (z1 + 25) / 60)], 0.95)
            self.quad([(xh, -b['deck'], z0), (xh, b['cornice_y'], z0), (xh, b['cornice_y'], z1), (xh, -b['deck'], z1)], (s, 0, 0), 'conc', [((z0 + 25) / 60, 20 / 60), ((z0 + 25) / 60, 26.8 / 60), ((z1 + 25) / 60, 26.8 / 60), ((z1 + 25) / 60, 20 / 60)], 0.85)
            # the railing: posts every 5, a top rail and a mid rail, and the bar infill (alpha-tested, both sides)
            rz0 = z0 if rail_z0 is None else rail_z0
            xr2 = s * b['rail']
            zs = [z for z in np.arange(-22.5, 25, 5.0) if rz0 + 0.3 <= z <= z1 - 0.3]
            for z in zs: self.box(xr2 - 0.25, xr2 + 0.25, b['up_y'], b['rail_top'], z - 0.25, z + 0.25, 'metal', 8, 1.0, faces='xXzZY')
            self.box(xr2 - 0.3, xr2 + 0.3, b['rail_top'] - 0.6, b['rail_top'], rz0, z1, 'metal', 60, 1.0, faces='xXY')
            self.box(xr2 - 0.2, xr2 + 0.2, 5.4, 5.8, rz0, z1, 'metal', 60, 1.0, faces='xXY')
            rv = lambda y: (y - b['up_y']) / (b['rail_top'] - 0.6 - b['up_y'])
            self.quad([(xr2, b['up_y'], rz0), (xr2, b['rail_top'] - 0.6, rz0), (xr2, b['rail_top'] - 0.6, z1), (xr2, b['up_y'], z1)], (s, 0, 0), 'rail',
                      [((rz0 + 25) / 50, 0), ((rz0 + 25) / 50, 1), ((z1 + 25) / 50, 1), ((z1 + 25) / 50, 0)], 1.0, part=self.rail)
        self.quad([(-BR['half'], -BR['deck'], z0), (BR['half'], -BR['deck'], z0), (BR['half'], -BR['deck'], z1), (-BR['half'], -BR['deck'], z1)], (0, -1, 0), 'conc', [(0, (z0 + 25) / 60), (1, (z0 + 25) / 60), (1, (z1 + 25) / 60), (0, (z1 + 25) / 60)], 0.5)

    def lamp(self, s, z):
        """A street lamp on the upstand at (side s, z): base, a tapered pole, an arm over the road and the head."""
        b = BR; x = s * b['rail']
        self.box(x - 0.7, x + 0.7, b['up_y'], b['up_y'] + 1.0, z - 0.7, z + 0.7, 'metal', 8, 0.9, faces='xXzZY')
        sides = 8; y0, y1 = b['up_y'] + 1.0, 25.0
        for i in range(sides):
            a0, a1 = 2 * math.pi * i / sides, 2 * math.pi * (i + 1) / sides
            p = [(x + math.cos(a0) * 0.45, y0, z + math.sin(a0) * 0.45), (x + math.cos(a1) * 0.45, y0, z + math.sin(a1) * 0.45),
                 (x + math.cos(a1) * 0.3, y1, z + math.sin(a1) * 0.3), (x + math.cos(a0) * 0.3, y1, z + math.sin(a0) * 0.3)]
            am = (a0 + a1) / 2
            self.quad(p, (math.cos(am), 0.02, math.sin(am)), 'metal', [(i / sides, 0), ((i + 1) / sides, 0), ((i + 1) / sides, 1), (i / sides, 1)])
        xa = s * (b['road'] + 3.5)
        self.box(min(x, xa), max(x, xa), y1 - 0.6, y1, z - 0.25, z + 0.25, 'metal', 60, 1.0, faces='yYzZ')
        xh0, xh1 = s * (b['road'] + 0.5), s * (b['road'] + 4.0)
        lo_x, hi_x = min(xh0, xh1), max(xh0, xh1)
        for nrm, pts, uv in (((0, -1, 0), [(lo_x, y1 - 1.0, z - 0.9), (hi_x, y1 - 1.0, z - 0.9), (hi_x, y1 - 1.0, z + 0.9), (lo_x, y1 - 1.0, z + 0.9)], [(0.1, 0.1), (0.9, 0.1), (0.9, 0.45), (0.1, 0.45)]),
                             ((0, 1, 0), [(lo_x, y1 - 0.2, z - 0.9), (hi_x, y1 - 0.2, z - 0.9), (hi_x, y1 - 0.2, z + 0.9), (lo_x, y1 - 0.2, z + 0.9)], [(0.1, 0.6), (0.9, 0.6), (0.9, 0.9), (0.1, 0.9)])):
            self.quad(pts, nrm, 'lamp', uv)
        for zz, nz in ((z - 0.9, -1), (z + 0.9, 1)):
            self.quad([(lo_x, y1 - 1.0, zz), (hi_x, y1 - 1.0, zz), (hi_x, y1 - 0.2, zz), (lo_x, y1 - 0.2, zz)], (0, 0, nz), 'lamp', [(0.1, 0.6), (0.9, 0.6), (0.9, 0.7), (0.1, 0.7)])
        for xx, nx in ((lo_x, -1), (hi_x, 1)):
            self.quad([(xx, y1 - 1.0, z - 0.9), (xx, y1 - 1.0, z + 0.9), (xx, y1 - 0.2, z + 0.9), (xx, y1 - 0.2, z - 0.9)], (nx, 0, 0), 'lamp', [(0.1, 0.6), (0.9, 0.6), (0.9, 0.7), (0.1, 0.7)])

    def abutment(self):
        """AbutmentFrom: the deck over z -12.5..12.5, an end pillar at each upstand's bank end, the block under the deck and flared wing walls."""
        b = BR
        self.deck(-12.5, 12.5, rail_z0=-9.5)
        for s in (-1, 1):
            x0, x1 = sorted((s * 26.0, s * 29.5))
            self.box(x0, x1, 0.5, 9.5, -12.5, -9.5, 'conc', 60, 0.92, faces='xXzZY')
        # the bank face of the deck (mostly in the ground) and the block under the deck to the bearing shelf
        self.quad([(-b['half'], -b['deck'], -12.5), (b['half'], -b['deck'], -12.5), (b['half'], 0.5, -12.5), (-b['half'], 0.5, -12.5)], (0, 0, -1), 'conc', [(0, 0.3), (1, 0.3), (1, 0.38), (0, 0.38)], 0.9)
        self.box(-b['half'], b['half'], -22.0, -b['deck'], -12.5, 10.0, 'old', 64, 0.8, faces='xXZ')
        for s in (-1, 1):   # wing walls: from the river face (x 30, z 10) flaring to x 36 at the bank end, the top sinking from 0.8 to -9
            pa, pb = np.array([s * 30.0, 10.0]), np.array([s * 36.0, -12.5]); t = 1.5
            d = (pb - pa) / np.linalg.norm(pb - pa); nrm = np.array([d[1], -d[0]]) * s
            if nrm[0] * s < 0: nrm = -nrm
            ya, yb, ybot = 0.8, -9.0, -22.0
            L = float(np.linalg.norm(pb - pa))
            for off, sgn in ((0.0, -1), (t, 1)):
                qa, qb = pa + nrm * off, pb + nrm * off
                n3 = (nrm[0] * sgn, 0, nrm[1] * sgn)
                self.quad([(qa[0], ybot, qa[1]), (qb[0], ybot, qb[1]), (qb[0], yb, qb[1]), (qa[0], ya, qa[1])], n3, 'old', [(0, 0), (L / 64, 0), (L / 64, (yb - ybot) / 64), (0, (ya - ybot) / 64)], 0.85)
            qa2, qb2 = pa + nrm * t, pb + nrm * t
            up = np.cross(np.array([qb[0] - pa[0], yb - ya, qb[1] - pa[1]]), np.array([nrm[0], 0, nrm[1]]))
            self.quad([(pa[0], ya, pa[1]), (pb[0], yb, pb[1]), (qb2[0], yb, qb2[1]), (qa2[0], ya, qa2[1])], tuple(up * (1 if up[1] > 0 else -1)), 'old', [(0, 0.5), (L / 64, 0.5), (L / 64, 0.53), (0, 0.53)], 0.95)
            self.quad([(pa[0], ybot, pa[1]), (qa2[0], ybot, qa2[1]), (qa2[0], ya, qa2[1]), (pa[0], ya, pa[1])], (0, 0, 1), 'old', [(0, 0), (0.03, 0), (0.03, 0.35), (0, 0.35)], 0.85)


def mirror_z(part):
    """AbutmentTo from AbutmentFrom: z -> -z, winding reversed so the faces still face out."""
    out = Part(part.name, part.alpha); base = 0
    for pos, nrm, uv, col, tri in zip(part.pos, part.nrm, part.uv, part.col, part.tri):
        p = pos.copy(); p[:, 2] *= -1; n = nrm.copy(); n[:, 2] *= -1
        out.add(p, n, uv, col, (tri - base)[:, ::-1]); base += len(pos)
    return out


def bridge_sheet():
    """The trim sheet: deck (asphalt road, kerbs, paved footpaths, steel joints, drains), concrete, old concrete, metal, lamp, rail bars."""
    ins = PROP['inputs']
    def maps(key):
        d = os.path.dirname(download(key)); base = os.path.basename(download(key))[:-4]
        rd = lambda suf, nc: img_np(load_image(os.path.join(d, f'{base}_{suf}.png')))
        return rd('Color', False)[..., :3], rd('NormalGL', True)[..., :3], rd('Roughness', True)[..., 0]
    conc, conc_n, conc_r = maps(ins[0]); old, old_n, old_r = maps(ins[1]); asph, asph_n, asph_r = maps(ins[2]); met, met_n, met_r = maps(ins[3])
    SW, SH = BRIDGE_SHEET
    color = np.zeros((SH, SW, 4), np.float32); color[..., 3] = 1; normal = np.zeros((SH, SW, 3), np.float32); normal[...] = (0.5, 0.5, 1); orm = np.zeros((SH, SW, 3), np.float32); orm[..., 0] = 1
    def put(region, c, n, r, m=0.0, ao=None):
        x, y, w, h = BRIDGE_REGIONS[region]
        color[y:y + h, x:x + w, :3] = c; normal[y:y + h, x:x + w] = n; orm[y:y + h, x:x + w, 1] = r; orm[y:y + h, x:x + w, 2] = m
        if ao is not None: orm[y:y + h, x:x + w, 0] = ao
    # the deck: 53 units across (x -26.5..26.5) by 50 along (z -25..25), image row 0 at z = +25 (region_uv: v up)
    D = 1024; ppu_x = D / 53.0; ppu_z = D / 50.0
    # the map road's asphalt tint (tools/world/build-world.ts), a little darker: under the game's sun the deck read as pale concrete beside the kerbs
    road_tint = np.array([0.62, 0.62, 0.64], np.float32) / 0.62 * 0.48
    a_c = tile_np(asph, D, D, 53 / 18, 50 / 18) * road_tint; a_n = tile_np(asph_n, D, D, 53 / 18, 50 / 18); a_r = tile_np(asph_r[..., None], D, D, 53 / 18, 50 / 18)[..., 0]
    c_c = tile_np(conc, D, D, 53 / 10, 50 / 10); c_n = tile_np(conc_n, D, D, 53 / 10, 50 / 10); c_r = tile_np(conc_r[..., None], D, D, 53 / 10, 50 / 10)[..., 0]
    xs = (np.arange(D) + 0.5) / ppu_x - 26.5; zs = 25 - (np.arange(D) + 0.5) / ppu_z
    X, Z = np.meshgrid(xs, zs)
    road = np.abs(X) < BR['road']; kerb = (np.abs(X) >= BR['road']) & (np.abs(X) < BR['kerb'])
    dc = np.where(road[..., None], a_c, c_c * np.where(kerb[..., None], 1.08, 0.95)); dn = np.where(road[..., None], a_n, c_n); dr = np.where(road, a_r, c_r)
    walk = np.abs(X) >= BR['kerb']
    slab = walk & ((np.abs(np.mod(Z + 25, 2.5)) < 0.08) | (np.abs(np.abs(X) - 22.75) < 0.06))   # paving joints
    dc = np.where(slab[..., None], dc * 0.62, dc)
    ao = np.ones((D, D), np.float32)
    ao = np.where(road, 1 - 0.18 * np.clip(1 - (BR['road'] - np.abs(X)) / 1.2, 0, 1), ao)   # gutter by the kerb
    ao = np.where(walk, 1 - 0.25 * np.clip(1 - (BR['walk'] - np.abs(X)) / 1.5, 0, 1), ao)   # against the upstand
    dc = dc * (0.55 + 0.45 * ao[..., None])
    joint = np.abs(np.abs(Z) - 25) < 0.32
    dc = np.where(joint[..., None], np.array([0.23, 0.23, 0.24], np.float32) * (0.9 + 0.2 * (np.mod(X * 3, 1) < 0.5))[..., None], dc)
    drain = (np.abs(np.abs(X) - 17.5) < 0.45) & np.any([np.abs(Z - z) < 0.9 for z in (-20, 0, 20)], 0)
    dc = np.where(drain[..., None], np.array([0.09, 0.09, 0.09], np.float32) * (0.6 + 0.8 * (np.mod(Z * 4, 1) < 0.5))[..., None], dc)
    metal = (joint | drain).astype(np.float32) * 0.85
    dr = np.where(joint | drain, 0.45, dr)
    put('deck', np.clip(dc, 0, 1), dn, dr, metal, ao)
    # concrete faces: 60 units a region (Concrete034, 13 units a tile) with rain streaks under the cornice
    R = 512
    cc = tile_np(conc, R, R, 60 / 13, 60 / 13); rng = np.random.default_rng(5)
    streak = np.ones((R, R), np.float32)
    for col in rng.integers(0, R, 90):
        w = rng.integers(2, 6); ln = rng.integers(R // 8, R // 3); top = rng.integers(0, R - ln)
        streak[top:top + ln, col:col + w] *= np.linspace(0.82, 1.0, ln)[:, None]
    put('conc', np.clip(cc * streak[..., None] * 0.92, 0, 1), tile_np(conc_n, R, R, 60 / 13, 60 / 13), tile_np(conc_r[..., None], R, R, 60 / 13, 60 / 13)[..., 0])
    oc = tile_np(old, R, R, 64 / 13, 64 / 13)
    wet = np.clip((np.arange(R)[:, None] - R * 0.45) / (R * 0.3), 0, 1)   # darker and greener towards the bottom (v 0 at the image's bottom)
    oc = oc * (1 - 0.35 * wet[..., None]) * (1 - 0.15 * wet[..., None] * np.array([1.0, 0.4, 1.0], np.float32))
    put('old', np.clip(oc, 0, 1), tile_np(old_n, R, R, 64 / 13, 64 / 13), tile_np(old_r[..., None], R, R, 64 / 13, 64 / 13)[..., 0])
    M = 256
    put('metal', np.clip(resize_np(met, M, M) * 0.85, 0, 1), resize_np(met_n, M, M), np.clip(resize_np(met_r[..., None], M, M)[..., 0] * 0.7 + 0.25, 0, 1), 0.7)
    lc = np.zeros((M, M, 3), np.float32); lc[...] = 0.16; lc[int(M * 0.55):int(M * 0.9)] = (0.88, 0.86, 0.78)   # housing above, lens below
    put('lamp', lc, np.tile(np.array([0.5, 0.5, 1], np.float32), (M, M, 1)), 0.35, 0.3)
    # the railing infill: vertical bars every 0.6 units (50 units along, the full height across), alpha-tested
    x, y, w, h = BRIDGE_REGIONS['rail']
    u = (np.arange(w) + 0.5) / w * 50
    bars = (np.mod(u, 0.6) < 0.16).astype(np.float32)
    color[y:y + h, x:x + w, :3] = met.mean((0, 1)) * 0.85; color[y:y + h, x:x + w, 3] = bars[None, :]
    color[y:y + 4, x:x + w, 3] = 1; color[y + h - 4:y + h, x:x + w, 3] = 1
    orm[y:y + h, x:x + w, 1] = 0.45; orm[y:y + h, x:x + w, 2] = 0.7
    write_sheet(color, normal, orm, {'alpha': True, 'regions': {k: list(v) for k, v in BRIDGE_REGIONS.items()}})


def build_bridge():
    bridge_sheet()
    name = 'Span'
    out = []
    seg = Kit(); seg.deck(-25, 25); out.append(write_mesh(f'{name}_Segment_0', [seg.solid, seg.rail]))
    lit = Kit(); lit.deck(-25, 25); lit.lamp(-1, 0.0); lit.lamp(1, 0.0); out.append(write_mesh(f'{name}_Segment_1', [lit.solid, lit.rail]))
    ab = Kit(); ab.abutment(); out.append(write_mesh(f'{name}_AbutmentFrom_0', [ab.solid, ab.rail]))
    out.append(write_mesh(f'{name}_AbutmentTo_0', [mirror_z(ab.solid), mirror_z(ab.rail)]))
    return out


# ── fences (u2050.prop.FenceSegment): modelled here to the contract's 40 x 3 x 5; CC0 wood (Poly Haven) and metal (ambientCG) in a small sheet ─
# A segment runs along Z from -20 to +20 (pivot at its centre) and a run chains segments end to end. Each segment owns the post at its start
# (-20, the wider one) and ends in a slimmer post at +20 that sits inside the next segment's start post, so a joint shows one post and never two
# coplanar faces; a run's last segment still ends in a post. Variant 0 is a stock fence (galvanised posts, an alpha-tested wire mesh), variant 1
# a post-and-rail wooden fence. Vertex red (tint) is 1 on wood and 0 on metal and wire.

FENCE_SHEET = (512, 512)
FENCE_REGIONS = {'wood': (0, 0, 256, 512), 'wire': (256, 0, 256, 256), 'metal': (256, 256, 128, 256), 'end': (384, 256, 128, 256)}
FENCE_UNITS = {'wood': (5.0, 10.0), 'wire': (5.0, 5.0), 'metal': (2.5, 5.0), 'end': (2.5, 5.0)}   # world units across (u) and along (v) each region
FENCE_LEN = 40.0; FENCE_H = 5.0


def fence_sheet():
    ins = PROP['inputs']
    wd, wn, wr = (img_np(load_image(download(k))) for k in ins['wood'])
    d = os.path.dirname(download(ins['metal'])); base = os.path.basename(download(ins['metal']))[:-4]
    md, mn, mr = (img_np(load_image(os.path.join(d, f'{base}_{s}.png'))) for s in ('Color', 'NormalGL', 'Roughness'))
    SW, SH = FENCE_SHEET
    color = np.zeros((SH, SW, 4), np.float32); color[..., 3] = 1; normal = np.zeros((SH, SW, 3), np.float32); normal[...] = (0.5, 0.5, 1)
    orm = np.zeros((SH, SW, 3), np.float32); orm[..., 0] = 1; orm[..., 1] = 0.85
    def put(region, c, n, r, m):
        x, y, w, h = FENCE_REGIONS[region]
        color[y:y + h, x:x + w, :3] = c; normal[y:y + h, x:x + w] = n; orm[y:y + h, x:x + w, 1] = r; orm[y:y + h, x:x + w, 2] = m
    # weathered grey-brown wood, the grain along the region's length (the scan's grain runs across: turned a quarter)
    rot = lambda a: np.ascontiguousarray(np.rot90(a, 1))
    w_c = tile_np(rot(wd[..., :3]), 256, 512, 5 / 2.5, 10 / 2.5); w_c = grade(w_c, 0.92, 0.6, (1.0, 0.98, 0.94))
    wn_r = rot(wn[..., :3]); wn_r = np.stack([1 - wn_r[..., 1], wn_r[..., 0], wn_r[..., 2]], 2)   # a quarter turn turns the normals too
    w_n = tile_np(wn_r, 256, 512, 5 / 2.5, 10 / 2.5)
    w_r = tile_np(rot(wr[..., :1]), 256, 512, 5 / 2.5, 10 / 2.5)[..., 0]
    put('wood', w_c, w_n, np.clip(w_r * 1.05, 0.6, 1.0), 0.0)
    put('end', w_c[:256, :128], w_n[:256, :128], np.clip(w_r[:256, :128], 0.6, 1.0), 0.0)
    m_c = grade(tile_np(md[..., :3], 128, 256, 1, 2), 1.0, 0.3) * 0.85
    put('metal', m_c, tile_np(mn[..., :3], 128, 256, 1, 2), np.clip(tile_np(mr[..., :1], 128, 256, 1, 2)[..., 0], 0.45, 0.8), 0.6)
    # the wire mesh: a stock fence's line wires, closer near the ground, vertical stays every 0.6, a barbed strand on top; 3 texels thick so the
    # alpha test keeps it in the first mips. The region's v runs up the fence (0 at y = 0.3, 1 at y = 5.3), u along it (5 units a tile).
    x, y, w, h = FENCE_REGIONS['wire']; ppu = w / 5.0
    a = np.zeros((h, w), np.float32)
    lines = [0.15, 0.45, 0.8, 1.2, 1.65, 2.15, 2.7, 3.3, 3.95]
    for ly in lines:
        r = int(round(h - 1 - ly * ppu)); a[max(0, r - 1):r + 2] = 1.0
    for sx in np.arange(0.3, 5.0, 0.6):
        c = int(round(sx * ppu)); a[int(h - 1 - lines[-1] * ppu):int(h - lines[0] * ppu), max(0, c - 1):c + 2] = 1.0
    r = int(round(h - 1 - 4.6 * ppu)); a[max(0, r - 1):r + 1] = 1.0   # the barbed top strand
    for bx in np.arange(0.15, 5.0, 0.5):   # its barbs: a small cross every half unit
        c = int(round(bx * ppu))
        for t in range(-3, 4):
            for yy, xx in ((r + t, c + t), (r + t, c - t)):
                if 0 <= yy < h and 0 <= xx < w: a[yy, xx] = 1.0
    color[y:y + h, x:x + w, :3] = np.array([0.5, 0.51, 0.5], np.float32); color[y:y + h, x:x + w, 3] = a
    orm[y:y + h, x:x + w, 1] = 0.5; orm[y:y + h, x:x + w, 2] = 0.7
    write_sheet(color, normal, orm, {'alpha': True, 'regions': {k: list(v) for k, v in FENCE_REGIONS.items()}})


class FenceKit:
    def __init__(self):
        self.wood = Part('WOOD'); self.metal = Part('METAL'); self.wire = Part('WIRE', alpha=True)

    def quad(self, part, pts, n, region, uvs, tint, shade=1.0):
        pts = [np.asarray(p, np.float32) for p in pts]; n = np.asarray(n, np.float32)
        if np.dot(np.cross(pts[1] - pts[0], pts[2] - pts[0]), n) < 0: pts = pts[::-1]; uvs = uvs[::-1]
        uw, vw = FENCE_UNITS[region]
        uv = [region_uv(FENCE_REGIONS[region], FENCE_SHEET, min(1, max(0, u / uw)), min(1, max(0, v / vw))) for u, v in uvs]
        part.add(pts, [n] * 4, uv, [(tint, shade, 1.0)] * 4, [(0, 1, 2), (0, 2, 3)])

    def post(self, part, region, cx, cz, half, y0, y1, tint):
        """A square post, its four sides and its top (the grain up the post)."""
        x0, x1, z0, z1 = cx - half, cx + half, cz - half, cz + half; s = 2 * half
        for n, pts in (((1, 0, 0), [(x1, y0, z0), (x1, y0, z1), (x1, y1, z1), (x1, y1, z0)]), ((-1, 0, 0), [(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)]),
                       ((0, 0, 1), [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]), ((0, 0, -1), [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)])):
            self.quad(part, pts, n, region, [(0, 0), (s, 0), (s, y1 - y0), (0, y1 - y0)], tint, 0.9 if n[2] else 1.0)
        self.quad(part, [(x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)], (0, 1, 0), 'end', [(0, 0), (s, 0), (s, s), (0, s)], tint)

    def rail(self, cx, cy, hw, hh, z0, z1):
        """A horizontal board along Z, cut into 10-unit lengths (the wood region is 10 long; an atlas region cannot repeat)."""
        for a in np.arange(z0, z1 - 1e-6, 10.0):
            b = min(z1, a + 10.0); L = b - a
            for n, pts, across in (((1, 0, 0), [(cx + hw, cy - hh, a), (cx + hw, cy + hh, a), (cx + hw, cy + hh, b), (cx + hw, cy - hh, b)], 2 * hh),
                                   ((-1, 0, 0), [(cx - hw, cy - hh, a), (cx - hw, cy + hh, a), (cx - hw, cy + hh, b), (cx - hw, cy - hh, b)], 2 * hh),
                                   ((0, 1, 0), [(cx - hw, cy + hh, a), (cx + hw, cy + hh, a), (cx + hw, cy + hh, b), (cx - hw, cy + hh, b)], 2 * hw),
                                   ((0, -1, 0), [(cx - hw, cy - hh, a), (cx + hw, cy - hh, a), (cx + hw, cy - hh, b), (cx - hw, cy - hh, b)], 2 * hw)):
                self.quad(self.wood, pts, n, 'wood', [(0, 0), (across, 0), (across, L), (0, L)], 1.0, 0.75 if n[1] < 0 else 1.0)


def build_fence():
    fence_sheet()
    out = []
    zs = [-20.0, -10.0, 0.0, 10.0]
    # 0: stock fence on galvanised posts
    k = FenceKit()
    for z in zs: k.post(k.metal, 'metal', 0.0, z, 0.35 if z == -20 else 0.28, -0.5, FENCE_H, 0.0)
    k.post(k.metal, 'metal', 0.0, 20.0, 0.3, -0.5, FENCE_H - 0.02, 0.0)
    for a in np.arange(-20.0, 20.0, 5.0):   # the mesh on the posts' +X face, one quad per 5-unit tile, both sides drawn by the material
        k.quad(k.wire, [(0.32, 0.3, a), (0.32, 5.3, a), (0.32, 5.3, a + 5), (0.32, 0.3, a + 5)], (1, 0, 0), 'wire', [(0, 0), (0, 5), (5, 5), (5, 0)], 0.0)
    out.append(write_mesh(f'{PROP["name"]}_0', [k.metal, k.wire]))
    # 1: post and rail
    k = FenceKit()
    for z in zs: k.post(k.wood, 'wood', 0.0, z, 0.5 if z == -20 else 0.42, -0.5, FENCE_H - 0.3, 1.0)
    k.post(k.wood, 'wood', 0.0, 20.0, 0.45, -0.5, FENCE_H - 0.32, 1.0)
    for y in (1.5, 2.8, 4.1): k.rail(0.62, y, 0.14, 0.32, -20.0, 20.0)
    out.append(write_mesh(f'{PROP["name"]}_1', [k.wood]))
    return out


# ── clutter (docs/plans/map-props-art.md section 7): small street, yard and field props ──────────────────────────────────────────────────
# Two builders. `phmodel`: Poly Haven (CC0) models, each variant a set of objects of one download picked by name, turned, fitted to the template's bounds, reduced
# and re-baked side by side into one sheet (the `scan` builder's way, for models that are not rocks). `work`: modelled here (a `kind` per template), every surface a
# CC0 Poly Haven texture tiled into one region of the template's own sheet, or painted in code (the hedge's leaves).

def pick_objects(var):
    """The meshes of a download chosen by name: `include` (a regular expression, default all) minus `exclude`; the rest is deleted. Returns them joined as 'HI'."""
    import re
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=download(var.get('input', PROP['inputs'][0])))
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.type == 'MESH':
            mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    keep = [o for o in new if o.type == 'MESH' and re.search(var.get('include', '.'), o.name) and not (var.get('exclude') and re.search(var['exclude'], o.name))]
    if not keep: raise RuntimeError(f'{PROP["name"]}: no object matches {var.get("include")}')
    for o in new:
        if o not in keep: bpy.data.objects.remove(o, do_unlink=True)
    for o in keep: select_only(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in keep: o.select_set(True)
    bpy.context.view_layer.objects.active = keep[0]
    if len(keep) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = 'HI'
    select_only(ob); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


def add_root(ob, root, band=0.3):
    """A rock that stands on a slope: the lowest `band` of its height is drawn out downward until its lowest point is `root` below the ground line, so the buried part
    fills the gap a steep bluff face leaves under the downhill half (the pivot stays at the ground; below it is hidden by the ground on level ground)."""
    n = len(ob.data.vertices); a = np.empty(n * 3); ob.data.vertices.foreach_get('co', a); a = a.reshape(-1, 3)
    top = float(a[:, 2].max()); lo = float(a[:, 2].min()); edge = lo + band * (top - lo)
    k = np.clip((edge - a[:, 2]) / max(edge - lo, 1e-6), 0.0, 1.0)
    a[:, 2] -= root * k
    ob.data.vertices.foreach_set('co', a.reshape(-1)); ob.data.update()
    log('root', ob.name, 'lowest', round(float(a[:, 2].min()), 2))


def build_phmodel():
    px = PROP['region'][0]; nvar = len(PROP['variants']); SW, SH = px * nvar, px
    color = np.zeros((SH, SW, 4), np.float32); normal = np.zeros((SH, SW, 3), np.float32); orm = np.zeros((SH, SW, 3), np.float32)
    out = []; parts = []
    for n, var in enumerate(PROP['variants']):
        reset()
        hi = pick_objects(var)
        yaw = var.get('yaw', 0.0)
        if yaw:
            hi.matrix_world = Matrix.Rotation(math.radians(yaw), 4, 'Z') @ hi.matrix_world
            select_only(hi); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        pitch = var.get('pitch', 0.0)
        if pitch:   # a tyre lying flat: turned about X
            hi.matrix_world = Matrix.Rotation(math.radians(pitch), 4, 'X') @ hi.matrix_world
            select_only(hi); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        b = var.get('bounds', PROP['bounds'])
        fit(hi, (b[0], b[1], b[2]), var.get('fit_mode', PROP.get('fit_mode', 'uniform')), sink=var.get('sink', PROP.get('sink', 0.0)), fill=var.get('fill', PROP.get('fill', 1.0)))
        root = float(var.get('root', PROP.get('root', 0.0)))
        if root > 0: add_root(hi, root)
        lo = reduce(hi, var.get('target', PROP.get('target', 1500)), var.get('sharp', 40), 0.0002, margin=0.01, remesh=float(var.get('remesh', PROP.get('remesh', 0.0))))
        c, nm, om = bake_sheet(lo, hi, px, rough_comp=(1.2, 0.05))
        g = var.get('grade', PROP.get('grade'))
        if g: c[..., :3] = grade(c[..., :3], g.get('value', 1.0), g.get('sat', 1.0), g.get('tint', (1.0, 1.0, 1.0)))
        color[:, n * px:(n + 1) * px] = c; normal[:, n * px:(n + 1) * px] = nm; orm[:, n * px:(n + 1) * px] = om
        parts.append(to_part(lo, 'BODY', (n * px, 0, px, px), (SW, SH), np.zeros(len(lo.data.polygons))))
    write_sheet(color, normal, orm, {'alpha': False, 'regions': {f'v{n}': [n * px, 0, px, px] for n in range(nvar)}})
    for n, part in enumerate(parts): out.append(write_mesh(f'{PROP["name"]}_{n}', [part]))
    return out


# the modelled ones. Every face gets planar UVs into a region of the sheet: `ext` world units across the region, offset per piece so neighbours differ
class WorkKit:
    def __init__(self, regions, sheet):
        self.regions, self.sheet = regions, sheet   # name -> ((x, y, w, h), (extent_u, extent_v) in world units)
        self.parts = {}

    def part(self, name='BODY'):
        return self.parts.setdefault(name, Part(name))

    def mesh(self, V, T, region, flat=True, offset=(0.0, 0.0), shade=1.0, part='BODY', centre=None, tint=0.0):
        """Triangles T (index triples, CCW seen from outside) over vertices V (glTF space). Flat faces, or smooth normals shared by position. `centre`: a point inside a
        closed convex-ish piece; a triangle that faces it is turned round."""
        V = np.asarray(V, np.float32); T = np.asarray(T, np.int64).reshape(-1, 3)
        if centre is not None:
            c = np.asarray(centre, np.float32); n0 = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
            T = np.where((np.einsum('ij,ij->i', n0, V[T[:, 0]] - c) < 0)[:, None], T[:, ::-1], T)
        fn = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-9)
        if not flat:
            key = {}; acc = np.zeros((len(V), 3), np.float32); ids = np.array([key.setdefault(tuple(np.round(v, 4)), len(key)) for v in V])
            tot = np.zeros((len(key), 3), np.float32)
            for k in range(3): np.add.at(tot, ids[T[:, k]], fn)
            vn = tot[ids]; vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-9)
        (rx, ry, rw, rh), (eu, ev) = self.regions[region]
        pos = []; nrm = []; uv = []
        for t, f in zip(T, fn):
            ax = int(np.argmax(np.abs(f)))
            for k in t:
                v = V[k]
                a, b = ((v[2], v[1]), (v[0], v[2]), (v[0], v[1]))[ax]
                u_ = min(1.0, max(0.0, (a + offset[0]) / eu)); v_ = min(1.0, max(0.0, (b + offset[1]) / ev))
                pos.append(v); nrm.append(f if flat else vn[k]); uv.append(region_uv((rx, ry, rw, rh), self.sheet, u_, v_))
        n = len(pos)
        self.part(part).add(pos, nrm, uv, [(tint, shade, 1.0)] * n, np.arange(n).reshape(-1, 3))

    def box(self, x0, x1, y0, y1, z0, z1, region, offset=(0.0, 0.0), shade=1.0, faces='xXyYzZ', part='BODY'):
        V = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        q = {'x': (0, 4, 7, 3), 'X': (1, 2, 6, 5), 'y': (0, 1, 5, 4), 'Y': (3, 7, 6, 2), 'z': (0, 3, 2, 1), 'Z': (4, 5, 6, 7)}
        T = []
        for f in faces: a, b, c, d = q[f]; T += [(a, b, c), (a, c, d)]
        self.mesh(V, T, region, True, offset, shade, part, centre=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))


def work_texture(keys, w, h, tiles, grd=None, rough_scale=1.0):
    """A CC0 Poly Haven texture set (downloads `<key>_diff`, `_nor_gl`, `_rough`) tiled `tiles` (x, y) times into w x h: colour, normal, roughness."""
    d, n, r = (img_np(load_image(download(f'{keys}_{s}'))) for s in ('diff', 'nor_gl', 'rough'))
    c = tile_np(d[..., :3], w, h, tiles[0], tiles[1]); nn = tile_np(n[..., :3], w, h, tiles[0], tiles[1]); rr = tile_np(r[..., :1], w, h, tiles[0], tiles[1])[..., 0]
    if grd: c = grade(c, grd.get('value', 1.0), grd.get('sat', 1.0), grd.get('tint', (1.0, 1.0, 1.0)))
    return c, nn, np.clip(rr * rough_scale, 0.05, 1.0)


def work_sheet(layout, sheet):
    """layout: region name -> ((x, y, w, h), (colour, normal, roughness) arrays or a flat colour). Writes the sheet (colour opaque)."""
    SW, SH = sheet
    color = np.zeros((SH, SW, 4), np.float32); color[..., 3] = 1; normal = np.zeros((SH, SW, 3), np.float32); normal[...] = (0.5, 0.5, 1)
    orm = np.zeros((SH, SW, 3), np.float32); orm[..., 0] = 1; orm[..., 1] = 0.8
    regions = {}
    for name, ((x, y, w, h), tex) in layout.items():
        c, n, r = tex
        color[y:y + h, x:x + w, :3] = c; normal[y:y + h, x:x + w] = n; orm[y:y + h, x:x + w, 1] = r
        regions[name] = [x, y, w, h]
    write_sheet(color, normal, orm, {'alpha': False, 'regions': regions})


def flat_tex(w, h, rgb, rough=0.6):
    return np.tile(np.array(rgb, np.float32), (h, w, 1)), np.tile(np.array([0.5, 0.5, 1.0], np.float32), (h, w, 1)), np.full((h, w), rough, np.float32)


def leaf_tex(w, h, seed=3):
    """The hedge's foliage painted in code: a dark green mass with many small leaves (ellipses, each its own green), tiling by wrapping."""
    rng = np.random.default_rng(seed)
    img = np.zeros((h, w, 3), np.float32); img[...] = (28 / 255, 46 / 255, 24 / 255)
    palette = np.array([(48, 74, 34), (58, 88, 38), (70, 98, 42), (40, 64, 30), (84, 108, 50), (52, 80, 36)], np.float32) / 255.0
    for _ in range(int(w * h / 30)):
        cx, cy = rng.uniform(0, w), rng.uniform(0, h); L = rng.uniform(5, 11); W = L * rng.uniform(0.35, 0.55); a = rng.uniform(0, math.pi)
        col = palette[rng.integers(0, len(palette))] * rng.uniform(0.85, 1.12)
        ca, sa = math.cos(a), math.sin(a); R = int(L) + 2
        ys, xs = np.mgrid[-R:R + 1, -R:R + 1].astype(np.float32)
        u = xs * ca + ys * sa; v = -xs * sa + ys * ca
        m = (u / L) ** 2 + (v / W) ** 2 <= 1.0
        yy = (np.floor(cy) + ys[m]).astype(int) % h; xx = (np.floor(cx) + xs[m]).astype(int) % w
        shade = 1.0 - 0.22 * (v[m] / W)
        img[yy, xx] = np.clip(col * shade[:, None], 0, 1)
    cl = resize_np(rng.random((max(2, h // 24), max(2, w // 24), 1)).astype(np.float32), w, h)[..., 0]
    img = img * (0.72 + 0.5 * cl[..., None])
    nrm = np.tile(np.array([0.5, 0.5, 1.0], np.float32), (h, w, 1))
    return np.clip(img, 0, 1), nrm, np.full((h, w), 0.8, np.float32)


def sg(v, e): return math.copysign(abs(v) ** e, v)


def work_stonewall(rng):
    """A low dry-stone wall segment 24 long (z), 3.4 thick, 4.6 high: four courses of irregular stones, a course of capstones on top."""
    L, T, ys = 24.0, 3.4, [0.0, 1.25, 2.4, 3.5, 4.2]
    c, n, r = work_texture('stacked_stone_wall', 512, 512, (3, 3), {'value': 1.15, 'sat': 0.35, 'tint': (1.0, 0.99, 0.96)}, 1.0)
    layout = {'stone': ((0, 0, 512, 512), (c, n, r))}
    work_sheet(layout, (512, 512))
    k = WorkKit({'stone': ((0, 0, 512, 512), (12.0, 12.0))}, (512, 512))
    for ci in range(5):
        y0, y1 = ys[ci], ys[ci + 1] if ci < 4 else 4.6
        top = ci == 4
        cnt = int(rng.integers(6, 9)) if not top else 5
        w = rng.uniform(0.7, 1.3, cnt); w = w / w.sum() * (L - 0.06 * (cnt - 1))
        z = -L / 2
        for i in range(cnt):
            za, zb = z, z + w[i]; z = zb + 0.06
            wid = T * rng.uniform(0.86, 1.0) if not top else T * rng.uniform(0.98, 1.06)
            cx = rng.uniform(-0.1, 0.1); a, b = cx - wid / 2, cx + wid / 2
            ins = 0.1 if not top else 0.3; j = lambda: rng.uniform(-0.08, 0.08)
            hy = y1 - y0 + (rng.uniform(-0.1, 0.1) if not top else 0)
            Vb = [(a, y0, za), (b, y0, za), (b, y0, zb), (a, y0, zb)]
            Vt = [(a + ins, y0 + hy + j(), za + ins * 0.6), (b - ins, y0 + hy + j(), za + ins * 0.6), (b - ins, y0 + hy + j(), zb - ins * 0.6), (a + ins, y0 + hy + j(), zb - ins * 0.6)]
            if ci == 0 or True:
                Vt[0] = (Vt[0][0], Vt[0][1], max(Vt[0][2], za));
            V = Vb + Vt
            T_ = []
            for p, q in ((0, 1), (1, 2), (2, 3), (3, 0)): T_ += [(p, q, 4 + q), (p, 4 + q, 4 + p)]
            T_ += [(4, 5, 6), (4, 6, 7)]
            k.mesh(V, T_, 'stone', True, (rng.uniform(0, 8), rng.uniform(0, 8)), rng.uniform(0.85, 1.0), centre=(cx, (y0 + y1) / 2, (za + zb) / 2))
    return k, 'StoneWall'


def work_hedge(rng):
    """A clipped hedge segment 24 long, 4.4 wide, 5.6 high: a rounded block with lumpy leaves (no lumps at the ends, so segments chain)."""
    c, n, r = leaf_tex(512, 512)
    work_sheet({'leaf': ((0, 0, 512, 512), (c, n, r))}, (512, 512))
    k = WorkKit({'leaf': ((0, 0, 512, 512), (10.0, 10.0))}, (512, 512))
    A, H, N, S = 2.05, 5.0, 14, 13
    zs = np.linspace(-12, 12, S)
    ring = lambda z: None
    grid = []
    for zi, z in enumerate(zs):
        fade = min(1.0, max(0.0, (12 - abs(z)) / 2.0))
        row = []
        for i in range(N + 1):
            th = math.pi * (1 - i / N)
            x = A * sg(math.cos(th), 2 / 3.2); y = H * (math.sin(th) ** (2 / 3.2))
            bump = 1 + fade * (0.09 * math.sin(z * 1.7 + th * 5) + 0.05 * math.sin(z * 3.9 - th * 7) + rng.uniform(-0.035, 0.035))
            row.append((x * bump, y * bump if i not in (0, N) else 0.0, z))
        grid.append(row)
    V = [p for row in grid for p in row]; T = []
    for zi in range(S - 1):
        for i in range(N):
            a = zi * (N + 1) + i; b = a + 1; c2 = a + (N + 1); d = c2 + 1
            T += [(a, c2, d), (a, d, b)]
    k.mesh(V, T, 'leaf', False, (0, 0), 1.0)
    for zi in (0, S - 1):   # the end caps: a fan from the base centre, flat
        cap = [(0.0, 0.0, zs[zi])] + grid[zi]
        k.mesh(cap, [(0, i + 2, i + 1) if zi == 0 else (0, i + 1, i + 2) for i in range(N)], 'leaf', True, (0, 0), 0.85)
    return k, 'Hedge'


def work_picket(rng):
    """A white picket fence, 40 long like FenceSegment (joint checked by the atlas): posts every 10, two rails, pointed pickets on the +X side."""
    c, n, r = work_texture('rough_wood', 512, 512, (3, 3), {'value': 1.5, 'sat': 0.12, 'tint': (1.0, 0.99, 0.95)}, 1.0)
    work_sheet({'wood': ((0, 0, 512, 512), (c, n, r))}, (512, 512))
    k = WorkKit({'wood': ((0, 0, 512, 512), (10.0, 10.0))}, (512, 512))
    for z in (-20.0, -10.0, 0.0, 10.0):
        hw = 0.5 if z == -20 else 0.4
        k.box(-hw, hw, -0.4, 3.9, z - hw, z + hw, 'wood', (rng.uniform(0, 5), rng.uniform(0, 5)), 0.95)
    k.box(-0.42, 0.42, -0.4, 3.85, 19.6, 20.4 - 0.0, 'wood', (3, 3), 0.95)
    for y in (0.9, 2.5):
        k.box(0.38, 0.8, y - 0.3, y + 0.3, -20.0, 20.0, 'wood', (rng.uniform(0, 5), rng.uniform(0, 5)), 0.9)
    z = -18.95
    while z + 0.58 <= 18.95:
        w, hgt = 0.58, 3.5 + rng.uniform(-0.04, 0.04)
        x0, x1 = 0.8, 1.2; zc = z + w / 2
        V = [(x0, 0.0, z), (x1, 0.0, z), (x1, 0.0, z + w), (x0, 0.0, z + w), (x0, hgt, z), (x1, hgt, z), (x1, hgt, z + w), (x0, hgt, z + w), (x0, hgt + 0.55, zc), (x1, hgt + 0.55, zc)]
        T = [(0, 4, 5), (0, 5, 1), (2, 6, 7), (2, 7, 3), (0, 3, 7), (0, 7, 4), (1, 5, 6), (1, 6, 2), (4, 7, 8), (5, 9, 6), (4, 8, 9), (4, 9, 5), (7, 6, 9), (7, 9, 8)]
        k.mesh(V, T, 'wood', True, (rng.uniform(0, 8), rng.uniform(0, 6)), rng.uniform(0.9, 1.0), centre=((x0 + x1) / 2, hgt / 2, zc))
        z += 0.58 + 0.34
    return k, 'PicketFence'


def work_sandbags(rng):
    """A sandbag wall 16 long, two bags thick, three courses (staggered); pillow-shaped bags."""
    c, n, r = work_texture('hessian_380', 512, 512, (4, 4), {'value': 0.82, 'sat': 0.55, 'tint': (0.95, 0.97, 0.88)}, 1.0)
    work_sheet({'bag': ((0, 0, 512, 512), (c, n, r))}, (512, 512))
    k = WorkKit({'bag': ((0, 0, 512, 512), (8.0, 8.0))}, (512, 512))
    L, BW, H = 16.0, 1.95, 1.12
    for ci in range(3):
        for row, x in enumerate((-BW / 2, BW / 2)):
            edges = [-L / 2]
            step = 3.2; off = (step / 2) if (ci + row) % 2 else 0.0
            zz = -L / 2 + (off if off else step)
            while zz < L / 2 - 0.5: edges.append(zz); zz += step
            edges.append(L / 2)
            for za, zb in zip(edges[:-1], edges[1:]):
                a, b = (BW / 2) * 0.99, ((zb - za) / 2) * 0.97; cy = ci * 1.0 + H / 2
                yaw = math.radians(rng.uniform(-4, 4)); cs, sn = math.cos(yaw), math.sin(yaw)
                U, Vn = 8, 4
                verts = [(0, cy + H / 2, 0)]
                for vi in range(1, Vn):
                    ph = math.pi * vi / Vn
                    for ui in range(U):
                        th = 2 * math.pi * ui / U
                        px_ = a * sg(math.sin(ph), 0.55) * sg(math.cos(th), 0.55); pz = b * sg(math.sin(ph), 0.55) * sg(math.sin(th), 0.55); py = cy + (H / 2) * sg(math.cos(ph), 0.55)
                        verts.append((x + px_ * cs - pz * sn, py, (za + zb) / 2 + px_ * sn + pz * cs))
                verts.append((x, cy - H / 2, (za + zb) / 2)); verts[0] = (x, cy + H / 2, (za + zb) / 2)
                T = []
                for ui in range(U): T.append((0, 1 + (ui + 1) % U, 1 + ui))
                for vi in range(Vn - 2):
                    for ui in range(U):
                        p = 1 + vi * U + ui; q = 1 + vi * U + (ui + 1) % U
                        T += [(p, q, p + U), (q, q + U, p + U)]
                last = 1 + (Vn - 2) * U; bot = len(verts) - 1
                for ui in range(U): T.append((bot, last + ui, last + (ui + 1) % U))
                k.mesh(verts, T, 'bag', False, (rng.uniform(0, 4), rng.uniform(0, 4)), rng.uniform(0.82, 1.0), centre=(x, cy, (za + zb) / 2))
    return k, 'Sandbags'


def work_rubble(rng):
    """A pile of broken concrete and brick, about 14 across and 5 high: jittered chunks, flat shaded, heaped to the middle."""
    c, n, r = work_texture('concrete_debris', 512, 512, (3, 3), {'value': 1.1, 'sat': 0.7}, 1.0)
    work_sheet({'debris': ((0, 0, 512, 512), (c, n, r))}, (512, 512))
    k = WorkKit({'debris': ((0, 0, 512, 512), (16.0, 16.0))}, (512, 512))
    t = (1 + math.sqrt(5)) / 2
    base = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
    ico = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    for i in range(22):
        rr = abs(rng.normal(0, 3.1)); rr = min(rr, 4.8); ang = rng.uniform(0, 2 * math.pi)
        s = rng.uniform(0.8, 1.7) * (1.25 - rr / 9.0)
        sx, sy, sz = s * rng.uniform(0.8, 1.3), s * rng.uniform(0.45, 0.8), s * rng.uniform(0.8, 1.3)
        R = Matrix.Rotation(rng.uniform(0, 6.28), 3, 'X') @ Matrix.Rotation(rng.uniform(0, 6.28), 3, 'Y') @ Matrix.Rotation(rng.uniform(0, 6.28), 3, 'Z')
        pts = []
        for p in base:
            v = np.array(p, np.float32); v = v / np.linalg.norm(v) * rng.uniform(0.82, 1.08)
            w = R @ Vector((v[0] * sx, v[1] * sy, v[2] * sz)); pts.append([w.x, w.y, w.z])
        pts = np.array(pts, np.float32)
        cx, cz = math.cos(ang) * rr, math.sin(ang) * rr
        cy = max(0.0, 3.0 * math.exp(-(rr / 4.2) ** 2) - 0.6 + rng.uniform(-0.2, 0.4))
        pts[:, 0] += cx; pts[:, 2] += cz; pts[:, 1] += cy + sy * 0.55
        pts[:, 1] = np.maximum(pts[:, 1], -0.15)
        k.mesh(pts, ico, 'debris', True, (rng.uniform(0, 10), rng.uniform(0, 10)), rng.uniform(0.7, 1.0), centre=(cx, cy + sy * 0.55, cz))
    return k, 'RubbleHeap'


def work_barrier(rng):
    """A Jersey barrier, 16 long, 3.2 wide at the foot and 1.3 at the top, 4.4 high."""
    c, n, r = work_texture('concrete_wall_007', 512, 512, (3, 3), {'value': 1.0, 'sat': 0.8}, 1.0)
    work_sheet({'conc': ((0, 0, 512, 512), (c, n, r))}, (512, 512))
    k = WorkKit({'conc': ((0, 0, 512, 512), (16.0, 16.0))}, (512, 512))
    prof = [(-1.6, 0.0), (1.6, 0.0), (1.6, 0.9), (1.0, 2.6), (0.65, 4.4), (-0.65, 4.4), (-1.0, 2.6), (-1.6, 0.9)]
    z0, z1 = -8.0, 8.0
    V = [(x, y, z0) for x, y in prof] + [(x, y, z1) for x, y in prof]
    m = len(prof); T = []
    for i in range(m):
        j = (i + 1) % m; T += [(i, j, m + j), (i, m + j, m + i)]
    for i in range(1, m - 1): T += [(0, i + 1, i), (m, m + i, m + i + 1)]
    k.mesh(V, T, 'conc', True, (0, 0), 1.0, centre=(0, 2.0, 0))
    return k, 'ConcreteBarrier'


def work_pallet(rng):
    """A euro pallet: deck boards, three rows of blocks and three bottom boards; two variants (pale new wood, grey weathered)."""
    sheet = (512, 256)
    lay = {}
    for i, (nm, g) in enumerate((('pale', {'value': 1.35, 'sat': 0.7, 'tint': (1.0, 0.95, 0.85)}), ('grey', {'value': 1.05, 'sat': 0.18, 'tint': (0.98, 0.98, 1.0)}))):
        lay[nm] = ((i * 256, 0, 256, 256), work_texture('rough_wood', 256, 256, (1.5, 1.5), g, 1.0))
    work_sheet(lay, sheet)
    outs = []
    for vi, nm in enumerate(('pale', 'grey')):
        k = WorkKit({nm: ((vi * 256, 0, 256, 256), (6.0, 6.0))}, sheet)
        L, W = 8.0, 5.3
        for i in range(5):   # top boards run along z
            x = -W / 2 + 0.55 + i * ((W - 1.1) / 4)
            wdt = 1.0 if i in (0, 4) else 0.72
            k.box(x - wdt / 2, x + wdt / 2, 0.85, 1.12, -L / 2, L / 2, nm, (rng.uniform(0, 2), rng.uniform(0, 2)), rng.uniform(0.85, 1.0))
        for zi, z in enumerate((-L / 2 + 0.5, 0.0, L / 2 - 0.5)):
            for xi, x in enumerate((-W / 2 + 0.4, 0.0, W / 2 - 0.4)):
                k.box(x - 0.4, x + 0.4, 0.2, 0.85, z - 0.5, z + 0.5, nm, (rng.uniform(0, 2), rng.uniform(0, 2)), 0.9)
        for z in (-L / 2 + 0.55, 0.0, L / 2 - 0.55):
            k.box(-W / 2, W / 2, 0.0, 0.2, z - 0.55, z + 0.55, nm, (rng.uniform(0, 2), rng.uniform(0, 2)), 0.8)
        outs.append(k)
    return outs, 'Pallet'


def work_mailbox(rng):
    """A roadside mailbox on a wooden post: a muted blue steel box with an arched lid, a small flag; a pale post. Two variants (blue, grey)."""
    sheet = (256, 128)
    wood = work_texture('rough_wood', 128, 128, (1, 1), {'value': 1.1, 'sat': 0.3}, 1.0)
    blue = flat_tex(64, 64, (0.18, 0.24, 0.34), 0.45); grey = flat_tex(64, 64, (0.42, 0.44, 0.45), 0.45); red = flat_tex(64, 64, (0.5, 0.17, 0.14), 0.5)
    lay = {'wood': ((0, 0, 128, 128), wood), 'blue': ((128, 0, 64, 64), blue), 'grey': ((192, 0, 64, 64), grey), 'red': ((128, 64, 64, 64), red)}
    work_sheet(lay, sheet)
    ks = []
    for nm in ('blue', 'grey'):
        k = WorkKit({'wood': ((0, 0, 128, 128), (4.0, 4.0)), 'blue': ((128, 0, 64, 64), (2.0, 2.0)), 'grey': ((192, 0, 64, 64), (2.0, 2.0)), 'red': ((128, 64, 64, 64), (2.0, 2.0))}, sheet)
        k.box(-0.2, 0.2, -0.3, 4.3, -0.2, 0.2, 'wood', (0.5, 0.5), 0.95)
        k.box(-0.35, 0.35, 4.05, 4.25, -1.4, 1.4, 'wood', (0.2, 0.2), 0.9)
        w, z0, z1, y0, y1 = 0.85, -1.5, 1.5, 4.25, 5.6
        # x z profile -> a prism along z with an arched top
        pr = [(-w, y0), (w, y0), (w, y0 + 0.8), (w * 0.62, y1 - 0.15), (0.0, y1), (-w * 0.62, y1 - 0.15), (-w, y0 + 0.8)]
        m = len(pr); V = [(x, y, z0) for x, y in pr] + [(x, y, z1) for x, y in pr]; T = []
        for i in range(m):
            j = (i + 1) % m; T += [(i, j, m + j), (i, m + j, m + i)]
        for i in range(1, m - 1): T += [(0, i + 1, i), (m, m + i, m + i + 1)]
        k.mesh(V, T, nm, True, (0.1, 0.1), 1.0, centre=(0, (y0 + y1) / 2, 0))
        k.box(0.86, 0.96, y0 + 0.4, y0 + 1.7, z0 + 0.5, z0 + 0.75, 'red', (0.1, 0.1), 1.0)   # the flag
        k.box(-0.3, 0.3, y0 + 0.15, y0 + 0.9, z0 - 0.1, z0 + 0.05, nm, (0.1, 0.1), 0.9)   # the door face
        ks.append(k)
    return ks, 'Mailbox'


WORK_KINDS = {'stonewall': work_stonewall, 'hedge': work_hedge, 'picket': work_picket, 'sandbags': work_sandbags, 'rubble': work_rubble, 'barrier': work_barrier, 'pallet': work_pallet, 'mailbox': work_mailbox}


def build_work():
    rng = np.random.default_rng(int(PROP.get('seed', 11)))
    res, _ = WORK_KINDS[PROP['kind']](rng)
    kits = res if isinstance(res, list) else [res]
    out = []
    for i, k in enumerate(kits): out.append(write_mesh(f'{PROP["name"]}_{i}', list(k.parts.values())))
    return out


BUILDERS = {'tree': build_tree, 'conifer': build_conifer, 'tripo': build_generated, 'scan': build_scan, 'bridge': build_bridge, 'fence': build_fence, 'farset': build_farset, 'phmodel': build_phmodel, 'work': build_work}


def mode_build():
    reset()
    meshes = BUILDERS[PROP['builder']]()
    json.dump({'name': PROP['name'], 'family': PROP['family'], 'meshes': meshes, 'seconds': round(time.time() - T0, 1)},
              open(os.path.join(OUT, 'build.json'), 'w'), indent=1)
    log('built', PROP['name'], len(meshes), 'meshes in', round(time.time() - T0, 1), 's')


{'orient': mode_orient, 'build': mode_build}[MODE]()
