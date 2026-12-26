"""Offline tests for seg_box_split.py on a synthetic segmentation (numpy only).
Run: python3 -m unittest tools/skin-art/test_seg_box_split.py"""
import os, sys, tempfile, unittest
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import seg_box_split as sbs
from glbread import Glb


def quad_grid(x0, x1, y0, y1, z, n):
    """A flat grid of 2 n^2 triangles at height z (Blender frame)."""
    xs, ys = np.linspace(x0, x1, n + 1), np.linspace(y0, y1, n + 1)
    P = np.array([[x, y, z] for y in ys for x in xs], float)
    T = []
    for j in range(n):
        for i in range(n):
            a = j * (n + 1) + i; T += [[a, a + 1, a + n + 2], [a, a + n + 2, a + n + 1]]
    return P, np.array(T)


class SegBoxSplit(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.src = os.path.join(self.dir, 'seg.glb')
        sbs.write({0: quad_grid(-1, 1, -1, 1, 0.0, 10), 1: quad_grid(-0.2, 0.2, -0.2, 0.2, 0.5, 2)}, self.src)

    def test_round_trip_keeps_parts_and_frame(self):
        parts = sbs.parts_of(Glb(self.src))
        self.assertEqual(sorted(parts), [0, 1])
        self.assertEqual(len(parts[0][1]), 200)
        self.assertAlmostEqual(float(parts[1][0][:, 2].max()), 0.5, 5)      # Z up survives the glTF Y-up round trip

    def test_a_box_moves_only_the_triangles_inside_it_into_a_new_part(self):
        parts = sbs.parts_of(Glb(self.src))
        n, _ = sbs.split(parts, 0, 7, [0.0, 1.0, 0.0, 1.0, -0.1, 0.1])      # one quarter of the grid
        self.assertEqual(n, 50)
        out = os.path.join(self.dir, 'out.glb'); sbs.write(parts, out)
        back = sbs.parts_of(Glb(out))
        self.assertEqual(sorted(back), [0, 1, 7])
        self.assertEqual((len(back[0][1]), len(back[7][1]), len(back[1][1])), (150, 50, 8))
        c = back[7][0][back[7][1]].mean(1)
        self.assertTrue((c[:, :2] > 0).all())

    def test_a_disc_takes_a_circle_and_a_z_range_excludes_other_heights(self):
        parts = sbs.parts_of(Glb(self.src))
        n, _ = sbs.split(parts, 0, 8, [0.0, 0.0, 0.5, -0.1, 0.1])
        c = parts[8][0][parts[8][1]].mean(1)
        self.assertGreater(n, 0)
        self.assertTrue((np.hypot(c[:, 0], c[:, 1]) <= 0.5).all())
        self.assertEqual(sbs.split(parts, 0, 9, [0.0, 0.0, 0.5, 0.2, 1.0])[0], 0)

    def test_a_plan_gives_each_triangle_to_the_first_step_that_holds_it(self):
        parts = sbs.parts_of(Glb(self.src))
        made = sbs.cut_plan(parts, [{'from': 0, 'plane': 'xy', 'steps': [{'to': 21, 'disc': [0, 0, 0.3]}, {'disc': [0.5, 0.5, 0.2]}, {'to': 22, 'poly': [[0, -1], [1, -1], [1, 1], [0, 1]]}]}])
        self.assertEqual(sum(made.values()), 200); self.assertEqual({n: len(parts[n][1]) for n in made}, made); self.assertEqual(sorted(made), [0, 21, 22])
        c = {n: parts[n][0][parts[n][1]].mean(1) for n in made}; r = np.hypot(c[0][:, 0] - 0.5, c[0][:, 1] - 0.5)
        self.assertTrue((np.hypot(c[21][:, 0], c[21][:, 1]) <= 0.3).all()); self.assertTrue((c[22][:, 0] > 0).all())
        self.assertTrue(((c[0][:, 0] < 0) | (r <= 0.2)).all()); self.assertTrue((r <= 0.2).any())   # the disc without "to" stays with the part
        self.assertEqual(len(parts[1][1]), 8)

    def test_a_plan_step_that_takes_nothing_or_a_number_in_use_stops_it(self):
        for step in ({'to': 21, 'disc': [5, 5, 0.1]}, {'to': 1, 'disc': [0, 0, 0.3]}):
            with self.assertRaises(SystemExit): sbs.cut_plan(sbs.parts_of(Glb(self.src)), [{'from': 0, 'plane': 'xy', 'steps': [step]}])


if __name__ == '__main__':
    unittest.main()
