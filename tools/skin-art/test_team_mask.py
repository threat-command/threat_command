"""Offline tests for team_mask.py (numpy only, synthetic images). Run: python3 -m unittest tools/skin-art/test_team_mask.py"""
import os, sys, tempfile, unittest
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import team_mask as tm

ORANGE = np.array([1.0, 138 / 255, 31 / 255])    # #ff8a1f, the concept's team orange
GREY = np.array([0.3, 0.3, 0.3])


def flat(size=64, colour=GREY):
    img = np.empty((size, size, 3)); img[:] = colour; return img


def hsv(h, s, v):
    import colorsys
    return np.array(colorsys.hsv_to_rgb(h / 360, s, v))


class Score(unittest.TestCase):
    def test_a_two_pixel_stripe_scores_high_on_the_stripe_and_zero_three_pixels_away(self):
        img = flat(); img[20:60, 30:32] = ORANGE
        m = tm.team_mask(img)
        self.assertGreaterEqual(float(m[20:60, 30:32].min()), 0.9)
        self.assertEqual(float(m[20:60, 35].max()), 0.0)     # three pixels from the stripe
        self.assertEqual(float(m[20:60, 26].max()), 0.0)

    def test_an_anti_aliased_edge_pixel_scores_between_a_fifth_and_four_fifths(self):
        img = flat(); img[20:60, 30:32] = ORANGE
        img[20:60, 29] = 0.25 * ORANGE + 0.75 * GREY          # the stripe's soft edge
        m = tm.team_mask(img)
        edge = float(m[40, 29])
        self.assertGreater(edge, 0.2); self.assertLess(edge, 0.8)

    def test_rust_grey_and_the_yellow_warning_hue_score_zero(self):
        for name, colour in (('rust hue 15 sat .30', hsv(15, 0.30, 0.55)), ('grey', GREY), ('warning yellow hue 55', hsv(55, 0.9, 0.9)),
                             ('dark orange (value .1)', hsv(28, 0.9, 0.1))):
            img = flat(); img[10:50, 10:50] = colour
            self.assertEqual(float(tm.soft_score(img).max()), 0.0, name)

    def test_the_concept_orange_and_its_hue_range_score_one(self):
        for h in (12, 28, 42):
            self.assertAlmostEqual(float(tm.soft_score(hsv(h, 0.9, 0.9)[None, None])[0, 0]), 1.0, 6, h)
        self.assertEqual(float(tm.soft_score(hsv(6, 0.9, 0.9)[None, None])[0, 0]), 0.0)
        self.assertEqual(float(tm.soft_score(hsv(50, 0.9, 0.9)[None, None])[0, 0]), 0.0)


class Clean(unittest.TestCase):
    def test_a_speck_is_dropped_and_a_real_region_kept(self):
        img = flat(); img[5:7, 5:7] = ORANGE; img[30:50, 30:50] = ORANGE
        m = tm.team_mask(img, min_region=12)
        self.assertEqual(float(m[5:7, 5:7].max()), 0.0)
        self.assertEqual(float(m[30:50, 30:50].min()), 1.0)

    def test_a_one_pixel_hole_inside_paint_is_closed(self):
        img = flat(); img[30:50, 30:50] = ORANGE; img[40, 40] = GREY
        self.assertGreaterEqual(float(tm.team_mask(img, min_region=4)[40, 40]), 0.5)

    def test_labels_join_diagonals_and_count_sizes(self):
        m = np.zeros((6, 6), dtype=bool); m[1, 1] = m[2, 2] = m[3, 3] = True; m[5, 0] = True
        lab, sizes = tm.label_regions(m)
        self.assertEqual(lab[1, 1], lab[3, 3]); self.assertNotEqual(lab[1, 1], lab[5, 0])
        self.assertEqual(sorted(sizes[1:][sizes[1:] > 0].tolist()), [1, 3])


class Margin(unittest.TestCase):
    def test_paint_reaches_eight_texels_beyond_the_island_and_no_further(self):
        covered = np.zeros((40, 40), dtype=bool); covered[10:30, 10:30] = True
        mask = np.zeros((40, 40)); mask[10:30, 10:12] = 1.0       # paint along the island's left edge
        out = tm.pad_into_margin(mask, covered, 8)
        self.assertEqual(float(out[20, 2]), 1.0)                  # 8 texels left of the edge
        self.assertEqual(float(out[20, 1]), 0.0)                  # the ninth is left alone
        self.assertEqual(float(out[2, 20]), 0.0)                  # unpainted edges stay empty

    def test_island_coverage_rasterises_uv_triangles(self):
        cov = tm.island_coverage(np.array([[[0.25, 0.25], [0.75, 0.25], [0.25, 0.75]]]), 32)
        self.assertTrue(cov[10, 10]); self.assertFalse(cov[28, 28]); self.assertFalse(cov[2, 2])


class Png(unittest.TestCase):
    def test_round_trip_and_size(self):
        a = np.zeros((64, 64), dtype=np.uint8); a[10:20, 5:9] = 255
        p = os.path.join(tempfile.mkdtemp(), 'm.png'); tm.write_png_gray(p, a)
        self.assertTrue(np.array_equal(tm.read_png_gray(p), a))
        self.assertLess(os.path.getsize(p), 300)
        try:
            from PIL import Image
            im = Image.open(p); self.assertEqual((im.mode, im.size), ('L', (64, 64)))
        except ImportError: pass


class Narrowed(unittest.TestCase):
    """A batch unit's "team_mask" (a mine: copper coil and hazard stripes sit next to the orange plates)."""
    def setUp(self):
        self.img = flat(128); self.img[10:50, 10:50] = hsv(26, 0.55, 0.88); self.img[70:110, 70:110] = hsv(26, 0.55, 0.45)   # a plate and a copper coil
        self.img[10:50, 70:110] = hsv(46, 0.8, 0.85)                                                                         # a hazard stripe, yellow

    def test_the_default_paints_the_plate_and_the_coil(self):
        m = tm.team_mask(self.img)
        self.assertGreater(float(m[30, 30]), 0.9); self.assertGreater(float(m[90, 90]), 0.9)

    def test_a_value_floor_and_a_narrower_hue_keep_the_plate_only(self):
        m = tm.team_mask(self.img, 100, (34, 40), (0.65, 0.75), 0.3)
        self.assertGreater(float(m[30, 30]), 0.9)
        self.assertEqual(float(m[90, 90]), 0.0)    # the coil
        self.assertEqual(float(m[30, 90]), 0.0)    # the stripe

    def test_min_region_drops_a_plate_smaller_than_it(self):
        self.assertEqual(float(tm.team_mask(self.img, 5000)[30, 30]), 0.0)


if __name__ == '__main__':
    unittest.main()
