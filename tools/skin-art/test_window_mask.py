"""Offline tests for window_mask.py (numpy and Pillow only, a synthetic building). Run: python3 -m unittest tools/skin-art/test_window_mask.py

The building is one wall facing +z, 24 units wide and 16 tall, laid out as TWO UV islands (the left half and the right half, a gap between them: the real bake's islands are
hundreds of such pieces), with a window 4 x 5 units across the seam (a dark frame round mid-grey glass), a 1-texel dark crack up the right half, and a dark grey box on a
roof (a triangle facing up, a third island). Texel colours are painted from the 3D position, as a bake would."""
import json, os, struct, sys, tempfile, unittest
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import window_mask as wm

S = 256                       # the page
WALL, FRAME, GLASS, ROOF = (215, 215, 215), (45, 45, 48), (110, 112, 118), (80, 80, 84)
WIN_X, WIN_Y = (-2.0, 2.0), (5.0, 10.0)      # the window's outer edge, frame included (0.5 thick)


def island(x0, x1, u0, u1, v0=0.05, v1=0.65):
    """A wall quad x0..x1 (y 0..16, z 0) with UVs in [u0, u1] x [v0, v1], v down the page like the glb's: (positions, uvs, triangles)."""
    pos = np.array([[x0, 0, 0], [x1, 0, 0], [x1, 16, 0], [x0, 16, 0]], float)
    uv = np.array([[u0, v1], [u1, v1], [u1, v0], [u0, v0]], float)
    return pos, uv, np.array([[0, 1, 2], [0, 2, 3]])


def building():
    pa, ua, ta = island(-12, 0, 0.05, 0.45)
    pb, ub, tb = island(0, 12, 0.55, 0.95)
    # the roof: a quad lying flat (normal +y) 4 x 4 units, its own island, a dark grey box painted on all of it
    pr = np.array([[-2, 17, -2], [2, 17, -2], [2, 17, 2], [-2, 17, 2]], float)
    ur = np.array([[0.05, 0.75], [0.25, 0.75], [0.25, 0.95], [0.05, 0.95]], float)
    tr = np.array([[0, 3, 2], [0, 2, 1]])
    pos = np.concatenate([pa, pb, pr]); uv = np.concatenate([ua, ub, ur])
    tris = np.concatenate([ta, tb + 4, tr + 8])
    return pos, uv, tris


def paint_page(pos, uv, tris, size=(S, S)):
    """The page's colour image (`size` = width, height): each texel painted from its 3D position (what the bake does)."""
    img = np.zeros((size[1], size[0], 3), np.uint8)
    x, y, p, t = wm.rasterize(pos, tris, uv, size)
    col = np.empty((len(x), 3), np.uint8); col[:] = WALL
    wall = wm.face_of(wm.face_normals(pos, tris))[t] >= 0
    px, py = p[:, 0], p[:, 1]
    outer = (px >= WIN_X[0]) & (px <= WIN_X[1]) & (py >= WIN_Y[0]) & (py <= WIN_Y[1])
    inner = (px >= WIN_X[0] + 0.5) & (px <= WIN_X[1] - 0.5) & (py >= WIN_Y[0] + 0.5) & (py <= WIN_Y[1] - 0.5)
    col[outer] = FRAME; col[inner] = GLASS
    col[(np.abs(px - 7.0) < 0.06) & (py > 1) & (py < 15)] = FRAME        # the crack: one texel wide
    col[~wall] = ROOF
    img[y, x] = col
    return img


def bake_synthetic(size=(S, S)):
    pos, uv, tris = building()
    page = paint_page(pos, uv, tris, size)
    ras = wm.rasterize(pos, tris, uv, size)
    wins, rej, lays, tex = wm.find_windows(pos, tris, uv, page, raster=ras)
    recs = wm.window_records(wins, lays)
    for r, g in zip(recs, wm.rank_bytes(len(recs), 'Synth_0')): r['rank'] = int(g)
    full = np.zeros((size[1], size[0], 4)); cov = np.zeros((size[1], size[0]), bool)
    wm.paint(tex, recs, full)
    cov[tex['y'], tex['x']] = True
    return pos, tris, tex, wins, recs, wm.downsample(full, cov)


class FindWindows(unittest.TestCase):
    def test_one_window_whole_across_the_seam_and_nothing_else(self):
        _, _, _, wins, recs, _ = bake_synthetic()
        self.assertEqual(len(wins), 1)
        r = recs[0]
        self.assertEqual(r['face'], 2)                                          # +z
        self.assertAlmostEqual(r['a_lo'], -2.0, delta=0.6); self.assertAlmostEqual(r['a_hi'], 2.0, delta=0.6)
        self.assertAlmostEqual(r['y_lo'], 5.0, delta=0.6); self.assertAlmostEqual(r['y_hi'], 10.0, delta=0.6)

    def test_a_wall_with_no_window_has_none(self):
        pos, uv, tris = building()
        page = paint_page(pos, uv, tris)
        wall = wm.face_of(wm.face_normals(pos, tris))[np.arange(len(tris))] >= 0
        x, y, p, t = wm.rasterize(pos, tris, uv, S)
        page[y[wall[t]], x[wall[t]]] = WALL                                      # repaint every wall texel plain (the crack too)
        wins, *_ = wm.find_windows(pos, tris, uv, page)
        self.assertEqual(wins, [])


class NonSquarePage(unittest.TestCase):
    def test_a_page_narrower_than_it_is_tall_finds_the_window_and_masks_it(self):
        # the last page of a family can be half as wide as it is tall (village#6, 1024 x 2048, 2026-12-08): the same building on a page S wide and 2S tall
        W, H = S, 2 * S
        _, _, tex, wins, recs, mask = bake_synthetic((W, H))
        self.assertEqual(len(wins), 1)
        self.assertEqual(mask.shape, (H // 2, W // 2, 4))
        p = tex['pos']
        glass = (tex['face'] >= 0) & (np.abs(p[:, 0]) < 1.2) & (p[:, 1] > 6.2) & (p[:, 1] < 8.8)
        self.assertGreater(glass.sum(), 400)                                            # twice the texels of the square page's glass, the page being twice as tall
        self.assertTrue((mask[tex['y'][glass] // 2, tex['x'][glass] // 2, 0] > 0.9).all())


class Mask(unittest.TestCase):
    def setUp(self):
        self.pos, self.tris, self.tex, self.wins, self.recs, self.mask = bake_synthetic()
        t = self.tex
        self.p = t['pos']
        self.mx, self.my = t['x'] // 2, t['y'] // 2          # the texel's place in the half-size mask
        self.wall = t['face'] >= 0
        self.glass = self.wall & (np.abs(self.p[:, 0]) < 1.2) & (self.p[:, 1] > 6.2) & (self.p[:, 1] < 8.8)
        self.left = self.p[:, 0] < -0.3; self.right = self.p[:, 0] > 0.3

    def test_the_window_is_one_window_on_both_halves(self):
        m = self.mask
        g = self.glass
        self.assertGreater(g.sum(), 200)
        self.assertTrue((m[self.my[g], self.mx[g], 0] > 0.9).all())               # glass: R = 1 on both islands
        gl = np.unique(np.round(m[self.my[g & self.left], self.mx[g & self.left], 1] * 255))
        gr = np.unique(np.round(m[self.my[g & self.right], self.mx[g & self.right], 1] * 255))
        self.assertEqual(list(gl), [128]); self.assertEqual(list(gr), [128])      # one window of one: rank byte 128, the same either side of the seam

    def test_the_crack_and_the_roof_box_are_not_glass(self):
        m = self.mask
        crack = self.wall & (np.abs(self.p[:, 0] - 7.0) < 0.06) & (self.p[:, 1] > 1) & (self.p[:, 1] < 15)
        roof = ~self.wall
        self.assertGreater(crack.sum(), 100); self.assertGreater(roof.sum(), 100)
        self.assertEqual(float(m[self.my[crack], self.mx[crack], 0].max()), 0.0)
        self.assertEqual(float(m[self.my[roof], self.mx[roof], 0].max()), 0.0)
        # and the plain wall, the frame outside the glass
        wall_only = self.wall & ((np.abs(self.p[:, 0]) > 4) | (self.p[:, 1] < 3)) & (np.abs(self.p[:, 0] - 7.0) > 0.3)
        self.assertEqual(float(m[self.my[wall_only], self.mx[wall_only], 0].max()), 0.0)

    def test_height_rises_from_sill_to_top_and_position_runs_across(self):
        m = self.mask
        low = self.glass & (self.p[:, 1] < 6.8); high = self.glass & (self.p[:, 1] > 8.2)
        lo, hi = m[self.my[low], self.mx[low], 2].mean(), m[self.my[high], self.mx[high], 2].mean()
        self.assertLess(lo, 0.4); self.assertGreater(hi, 0.7); self.assertGreater(hi - lo, 0.3)   # B runs over the whole window (frame included), so the glass-only low band sits near 0.3
        self.assertLess(m[self.my[self.glass & self.left], self.mx[self.glass & self.left], 3].mean(), 0.5)
        self.assertGreater(m[self.my[self.glass & self.right], self.mx[self.glass & self.right], 3].mean(), 0.5)

    def test_the_rank_is_spread_into_the_margin_beside_the_island(self):
        m = self.mask
        # the right edge of the left island is at page x = 0.45 * 256 = 115.2: texel 115 is its last; the mask texels beside it (57 and 58) carry the window's rank, not zero
        row = int(((7.5 / 16) * 0.6 + 0.05) * S // 2)   # the window's middle row, mask coordinates (page row of y = 7.5)
        self.assertEqual(round(float(m[row, 58, 1]) * 255), 128)
        self.assertGreater(float(m[row, 58, 0]), 0.5)
        self.assertEqual(float(m[row, 62, 0]), 0.0)     # mid-gap, beyond the margin: nothing

    def test_ranks_spread_evenly_and_the_same_every_run(self):
        a = wm.rank_bytes(10, 'CivHouse_0'); b = wm.rank_bytes(10, 'CivHouse_0')
        self.assertEqual(list(a), list(b))
        self.assertEqual(sorted(a.tolist()), [13, 38, 64, 89, 115, 140, 166, 191, 217, 242])
        self.assertNotEqual(list(a), list(wm.rank_bytes(10, 'CivHouse_1')))


class TallPage(unittest.TestCase):
    def test_a_page_twice_as_tall_as_wide_finds_and_masks_the_window(self):
        # an atlas page need not be square (village#6 came out 1024 wide by 2048 tall): u runs over its width, v over its height, and the mask is half of each
        W, H = S, 2 * S
        pos, uv, tris = building()
        x, y, p, t = wm.rasterize(pos, tris, uv, (W, H))
        self.assertLess(int(x.max()), W); self.assertGreater(int(y.max()), S)   # the rows reach past a square page's
        page = np.zeros((H, W, 3), np.uint8)
        col = np.empty((len(x), 3), np.uint8); col[:] = WALL
        px, py = p[:, 0], p[:, 1]
        col[(px >= WIN_X[0]) & (px <= WIN_X[1]) & (py >= WIN_Y[0]) & (py <= WIN_Y[1])] = FRAME
        col[(px >= WIN_X[0] + 0.5) & (px <= WIN_X[1] - 0.5) & (py >= WIN_Y[0] + 0.5) & (py <= WIN_Y[1] - 0.5)] = GLASS
        col[wm.face_of(wm.face_normals(pos, tris))[t] < 0] = ROOF
        page[y, x] = col
        wins, _, lays, tex = wm.find_windows(pos, tris, uv, page)
        self.assertEqual(len(wins), 1)
        recs = wm.window_records(wins, lays)
        for r in recs: r['rank'] = 128
        full = np.zeros((H, W, 4)); cov = np.zeros((H, W), bool)
        wm.paint(tex, recs, full); cov[tex['y'], tex['x']] = True
        mask = wm.downsample(full, cov)
        self.assertEqual(mask.shape, (H // 2, W // 2, 4))
        q = tex['pos']; glass = (tex['face'] >= 0) & (np.abs(q[:, 0]) < 1.2) & (q[:, 1] > 6.2) & (q[:, 1] < 8.8)
        self.assertGreater(glass.sum(), 200)
        self.assertTrue((mask[tex['y'][glass] // 2, tex['x'][glass] // 2, 0] > 0.9).all())


class Glb(unittest.TestCase):
    def test_the_mask_path_goes_into_every_material_and_the_binary_is_untouched(self):
        js = {'asset': {'version': '2.0'}, 'materials': [{'name': 'prop:village'}, {'name': 'prop:village:cards', 'extras': {'gen': {'family': 'village'}}}], 'buffers': [{'byteLength': 4}]}
        body = json.dumps(js, separators=(',', ':')).encode(); body += b' ' * ((4 - len(body) % 4) % 4)
        binary = b'\x01\x02\x03\x04'
        data = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(body) + 8 + 4) + struct.pack('<II', len(body), 0x4E4F534A) + body + struct.pack('<II', 4, 0x004E4942) + binary
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, 'a.glb'); open(path, 'wb').write(data)
            wm.set_window_mask(path, 'textures/prop/village_windows.png')
            wm.set_window_mask(path, 'textures/prop/village_windows.png')     # twice: the same file
            out = open(path, 'rb').read()
            jl = struct.unpack('<I', out[12:16])[0]
            j = json.loads(out[20:20 + jl])
            self.assertEqual([m['extras']['gen']['windowMask'] for m in j['materials']], ['textures/prop/village_windows.png'] * 2)
            self.assertEqual(j['materials'][1]['extras']['gen']['family'], 'village')
            self.assertEqual(out[-4:], binary)
            self.assertEqual(struct.unpack('<I', out[8:12])[0], len(out))
        self.assertEqual(wm.mask_name('village'), 'textures/prop/village_windows.png')
        self.assertEqual(wm.mask_name('village#3'), 'textures/prop/village-3_windows.png')


if __name__ == '__main__':
    unittest.main()
