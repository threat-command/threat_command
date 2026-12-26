"""Offline tests for unit_geom.py: muzzles, barrel pivot, exhausts, wheels, treads, on synthetic geometry (numpy only).
Run: python3 -m unittest tools/skin-art/test_unit_geom.py"""
import math, os, sys, unittest
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import unit_geom as ug


def cylinder_x(x0, x1, y, z, r, n=400, seed=0):
    """Points on a barrel: a tube along +X."""
    rng = np.random.default_rng(seed)
    x = rng.uniform(x0, x1, n); a = rng.uniform(0, 2 * math.pi, n)
    return np.c_[x, y + r * np.cos(a), z + r * np.sin(a)]


class Muzzles(unittest.TestCase):
    def test_a_twin_gun_gets_two_muzzles_one_on_each_barrel_tip(self):
        v = np.r_[cylinder_x(-0.5, 3.0, 0.3, 1.0, 0.06, seed=1), cylinder_x(-0.5, 3.0, -0.3, 1.0, 0.06, seed=2), cylinder_x(-0.6, -0.2, 0.0, 1.0, 0.25, 200, 3)]
        m = ug.barrel_muzzles(v)
        self.assertEqual(len(m), 2)
        (p1, d1), (p2, d2) = m
        self.assertGreater(p1[1], p2[1])                               # +Y (left) first
        self.assertLess(float(np.hypot(*(p1 - [3.0, 0.3, 1.0])[1:])), 0.03)
        self.assertLess(abs(p1[0] - 3.0), 0.02); self.assertLess(abs(p2[0] - 3.0), 0.02)   # each at its own barrel's end
        self.assertGreater(float(np.linalg.norm(p1 - p2)), 0.2)
        self.assertGreater(d1[0], 0.99)

    def test_a_main_gun_with_a_shorter_secondary_gun_gets_a_muzzle_on_each_tip(self):
        # the Magpie: a long barrel at y = -0.44 to x = 4.5 and a shorter one at y = 1.42 to x = 3.59
        v = np.r_[cylinder_x(1.4, 4.5, -0.44, 3.58, 0.05, 500, 6), cylinder_x(-0.7, 3.59, 1.42, 3.6, 0.07, 1500, 7)]
        m = ug.barrel_muzzles(v)
        self.assertEqual(len(m), 2)
        (p1, _), (p2, _) = m
        self.assertLess(float(np.linalg.norm(p1 - [3.59, 1.42, 3.6])), 0.05); self.assertLess(float(np.linalg.norm(p2 - [4.5, -0.44, 3.58])), 0.05)
        self.assertGreater(float(np.linalg.norm(p1 - p2)), 0.2)

    def test_a_single_barrel_keeps_one_muzzle_at_the_front_slab_mean(self):
        v = cylinder_x(-0.5, 3.0, 0.02, 1.2, 0.07, 800, 4)
        m = ug.barrel_muzzles(v)
        self.assertEqual(len(m), 1)
        slab = v[v[:, 0] > v[:, 0].max() - 0.03 * np.ptp(v[:, 0])]
        old = np.array([v[:, 0].max(), slab[:, 1].mean(), slab[:, 2].mean()])
        self.assertLess(float(np.abs(m[0][0] - old).max()), 0.01)

    def test_a_barrel_pivots_on_its_own_centre_line_not_on_a_side_fitting(self):
        # a twin gun centred on y = 0 with a heavy fitting on the left of the rear slice: the old mean-of-rear Y put the pivot at the fitting
        v = np.r_[cylinder_x(-0.5, 3.0, 0.3, 1.0, 0.06, seed=1), cylinder_x(-0.5, 3.0, -0.3, 1.0, 0.06, seed=2),
                  cylinder_x(-0.5, -0.45, 1.5, 1.0, 0.1, 60, 5)]
        old_y = float(v[v[:, 0] < v[:, 0].min() + 0.05 * np.ptp(v[:, 0])][:, 1].mean())
        self.assertGreater(abs(old_y), 0.5)                              # the old rule is wrong here
        p = ug.barrel_pivot(v)
        self.assertLess(abs(p[1]), 0.1)
        self.assertAlmostEqual(float(p[0]), float(v[:, 0].min()), 6)

    def test_a_gun_aimed_back_has_its_muzzle_at_the_rear_tip_firing_backwards(self):
        # the Rookery's deck gun: a pod at x = 0..0.6 with its barrel running back to x = -2.5
        v = np.r_[cylinder_x(-2.5, 0.6, 0.1, 1.5, 0.05, 800, 8), cylinder_x(-0.1, 0.6, 0.1, 1.5, 0.3, 300, 9)]
        piv, m = ug.barrel_ends(v, back=True)
        self.assertEqual(len(m), 1)
        (p, d), = m
        self.assertLess(float(np.linalg.norm(p - [-2.5, 0.1, 1.5])), 0.03)
        self.assertLess(d[0], -0.99)
        self.assertAlmostEqual(float(piv[0]), float(v[:, 0].max()), 6)
        fp, fm = ug.barrel_ends(v)                                       # the default is unchanged: the pivot at the rear end
        self.assertAlmostEqual(float(fp[0]), float(v[:, 0].min()), 6)
        self.assertGreater(fm[0][1][0], 0.99)


class Exhausts(unittest.TestCase):
    def box_cast(self, lo, hi, zt):
        return lambda x, y: zt if lo[0] <= x <= hi[0] and lo[1] <= y <= hi[1] else None

    def test_a_wide_hull_gets_two_exhausts_at_a_quarter_width_in_the_rear_15_percent_on_the_top(self):
        lo, hi = np.array([-4.0, -1.5, 0.0]), np.array([4.0, 1.5, 1.8]); out = ug.ground_exhausts(lo, hi, self.box_cast(lo, hi, 1.8))
        self.assertEqual(len(out), 2)
        for p, d in out:
            self.assertLessEqual(p[0], lo[0] + 0.15 * 8.0 + 1e-9)
            self.assertAlmostEqual(float(p[2]), 1.85, 6)                 # 5 cm above the hit
            self.assertLess(d[0], 0); self.assertAlmostEqual(math.degrees(math.acos(d[2])), 20, 4)
        self.assertAlmostEqual(out[0][0][1], 0.75, 6); self.assertAlmostEqual(out[1][0][1], -0.75, 6)

    def test_a_narrow_hull_gets_one_on_the_centre_line(self):
        lo, hi = np.array([-2.0, -0.8, 0.0]), np.array([2.0, 0.8, 1.0])
        out = ug.ground_exhausts(lo, hi, self.box_cast(lo, hi, 1.0))
        self.assertEqual(len(out), 1); self.assertAlmostEqual(float(out[0][0][1]), 0.0, 6)

    def test_a_ray_that_misses_falls_back_to_the_next_rear_position(self):
        lo, hi = np.array([-4.0, -1.5, 0.0]), np.array([4.0, 1.5, 1.0])
        cast = lambda x, y: 1.0 if x > -3.5 else None                    # nothing at the very rear
        out = ug.ground_exhausts(lo, hi, cast)
        self.assertEqual(len(out), 2); self.assertTrue(all(p[0] > -3.5 for p, _ in out))

    def test_an_aircraft_gets_one_exhaust_per_rear_facing_nozzle_pointing_back(self):
        # two nozzle discs on the tail, faces looking -X, plus a nose cone looking +X and a fuselage side
        centres = np.array([[-5, 0.5, 1.0], [-5, 0.55, 1.02], [-5, -0.5, 1.0], [-5, -0.52, 0.98], [5, 0, 1], [0, 1, 1]], dtype=float)
        normals = np.array([[-1, 0, 0]] * 4 + [[1, 0, 0], [0, 1, 0]], dtype=float); areas = np.ones(6)
        out = ug.aircraft_exhausts(centres, normals, areas, np.array([-5, -1, 0.0]), np.array([5, 1, 2.0]))
        self.assertEqual(len(out), 2)
        for p, d in out: self.assertEqual(d.tolist(), [-1.0, 0.0, 0.0]); self.assertAlmostEqual(float(p[0]), -5.0)
        self.assertGreater(out[0][0][1], 0)


class Wheels(unittest.TestCase):
    def wheel(self, cx, cz, R, y0, y1, n=600, seed=0):
        rng = np.random.default_rng(seed); a = rng.uniform(0, 2 * math.pi, n); y = rng.uniform(y0, y1, n)
        pts = np.c_[cx + R * np.cos(a), y, cz + R * np.sin(a)]
        nrm = np.c_[np.cos(a), np.zeros(n), np.sin(a)]; return pts, nrm

    def test_the_fit_finds_the_axle_and_radius(self):
        pts, nrm = self.wheel(1.5, 0.5, 0.5, 0.8, 1.1)
        cx, cz, R = ug.wheel_fit(pts, nrm)
        self.assertLess(abs(cx - 1.5), 0.005); self.assertLess(abs(cz - 0.5), 0.005); self.assertLess(abs(R - 0.5), 0.005)

    def test_axles_split_at_gaps_wider_than_a_third_of_the_radius(self):
        x = np.r_[np.linspace(1.0, 2.0, 50), np.linspace(-0.5, 0.5, 50), np.linspace(-2.5, -1.5, 50)]
        g = ug.split_axles(x, 0.5)
        self.assertEqual(len(g), 3)
        self.assertTrue(x[g[0]].min() > 0.9 and x[g[2]].max() < -1.4)       # front first
        self.assertEqual(len(ug.split_axles(np.linspace(0, 2, 100), 0.5)), 1)

    def test_roles_follow_the_axle_count_and_more_than_five_is_refused(self):
        self.assertEqual(ug.axle_roles(2), ['F', 'R']); self.assertEqual(ug.axle_roles(3), ['F', 'MM', 'R'])
        self.assertEqual(ug.axle_roles(4), ['F', 'MF', 'MR', 'R']); self.assertEqual(ug.axle_roles(5), ['F', 'MF', 'MM', 'MR', 'R'])
        self.assertIsNone(ug.axle_roles(6))


class Treads(unittest.TestCase):
    def stadium(self, n=200):
        # a track loop: flat top and bottom runs, round ends; X forward, Z up; 5 m long, 1.2 m high
        a = np.linspace(0, 2 * math.pi, n, endpoint=False); r = 0.6
        x = np.where(np.cos(a) >= 0, 1.9 + r * np.cos(a), -1.9 + r * np.cos(a)); z = 0.6 + r * np.sin(a)
        return np.c_[x, z]

    def outline(self):
        return ug.clockwise(ug.simplify_closed(ug.convex_hull_2d(self.stadium()), 64))

    def test_the_outline_runs_clockwise_from_the_rear_of_the_top(self):
        o = self.outline()
        self.assertLessEqual(len(o), 64)
        self.assertGreater(o[0][1], 1.1); self.assertLess(o[0][0], -1.8)     # starts at the rear of the top run
        self.assertGreater(o[1][0], o[0][0])                                  # and goes forward along it

    def test_u_increases_forward_on_top_down_the_front_back_on_the_bottom_up_the_rear(self):
        o = self.outline(); L = ug.loop_length(o); tile = ug.tile_length(L)
        pts = np.array([[-1.0, 0.1, 1.2], [1.0, 0.1, 1.2], [2.5, 0.1, 0.9], [2.5, 0.1, 0.3], [1.0, 0.1, 0.0], [-1.0, 0.1, 0.0], [-2.5, 0.1, 0.3], [-2.5, 0.1, 0.9]])
        u, v = ug.tread_uv(pts, o, tile)
        steps = np.diff(np.r_[u, u[0] + L / tile])                           # round the loop once
        self.assertTrue((steps > 0).all(), steps)

    def test_the_loop_is_a_whole_number_of_tiles_near_60_cm(self):
        o = self.outline(); L = ug.loop_length(o); tile = ug.tile_length(L)
        n = L / tile
        self.assertAlmostEqual(n, round(n), 9)
        self.assertLess(abs(tile - 0.6), 0.02)
        self.assertLess(abs(L - (2 * 3.8 + 2 * math.pi * 0.6)) / L, 0.01)    # the simplified outline keeps the true perimeter within 1%

    def test_a_triangle_across_the_seam_stays_continuous_and_others_are_untouched(self):
        u = ug.fix_seam([[0.2, 0.1, 9.8], [3.0, 3.1, 3.2]], 10)
        self.assertTrue((np.ptp(u, axis=1) < 5).all())
        self.assertEqual(u[1].tolist(), [3.0, 3.1, 3.2])
        self.assertEqual(sorted(u[0].tolist()), [9.8, 10.1, 10.2])

    def test_belt_faces_are_the_side_facing_outer_band_only(self):
        o = self.outline()
        centres = np.array([[0.0, 0.0, 1.19], [0.0, 0.0, 0.6], [0.0, 0.0, 0.01]]); normals = np.array([[0, 0, 1.0], [0, 0, 1.0], [0, 1.0, 0]])
        self.assertEqual(ug.belt_faces(centres, normals, o, 1.2).tolist(), [True, False, False])   # the middle is a road wheel; the third faces sideways


if __name__ == '__main__':
    unittest.main()


class RotorAndJointTest(unittest.TestCase):
    def three_blades(self, hub, axis_tilt_deg=0.0, phase=0.4, n=300, seed=1, lengths=(3.0, 3.0, 3.0)):
        """Three thin blades 120 degrees apart, radius 3 (or `lengths`), around `hub`, the disc tilted about X; plus a small spinner."""
        rng = np.random.default_rng(seed); pts = []
        for k in range(3):
            a = phase + k * 2 * math.pi / 3
            t = rng.uniform(0.3, lengths[k], n)
            pts.append(np.c_[t * math.cos(a), t * math.sin(a), rng.normal(0, 0.03, n)])
        pts.append(rng.normal(0, 0.2, (60, 3)))
        p = np.vstack(pts); q = math.radians(axis_tilt_deg)
        rot = np.array([[1, 0, 0], [0, math.cos(q), -math.sin(q)], [0, math.sin(q), math.cos(q)]])
        return p @ rot.T + np.asarray(hub, float)

    def test_the_hub_is_the_centre_of_the_blade_tips_not_the_bounding_box_centre(self):
        hub = np.array([1.0, -4.0, 6.0]); p = self.three_blades(hub)
        bbox_centre = (p.min(0) + p.max(0)) / 2
        self.assertGreater(np.linalg.norm(bbox_centre - hub), 0.5)   # the old pivot was off the hub
        h, axis, R = ug.rotor_hub(p)
        self.assertLess(np.linalg.norm(h - hub), 0.1)
        self.assertAlmostEqual(R, 3.0, delta=0.15)

    def test_a_rotor_with_a_blade_cut_short_keeps_its_hub_on_the_rotor(self):
        # the Ferry's left rotor: Tripo cut one blade short, and the circle through the two long tips put the hub beyond the blade
        # ends, so the rotor orbited off its wing. Two long blades, a stub and a spinner: the hub must stay on the spinner.
        rng = np.random.default_rng(1); pts = []
        for k, L in enumerate((3.0, 3.0, 0.8)):
            a = 0.4 + k * 2 * math.pi / 3; t = rng.uniform(0.3, L, 300); s = rng.uniform(-0.12, 0.12, 300)
            pts.append(np.c_[t * math.cos(a) - s * math.sin(a), t * math.sin(a) + s * math.cos(a), rng.normal(0, 0.03, 300)])
        pts.append(rng.normal(0, 0.35, (400, 3)) * [1, 1, 0.6])
        hub = np.array([0.3, 4.0, 5.8]); p = np.vstack(pts) + hub
        h, _, R = ug.rotor_hub(p)
        self.assertLess(np.linalg.norm(h - hub), 0.6)   # the circle alone put it 3.7 away
        self.assertLess(R, 3.8)

    def test_a_given_axis_overrides_the_blades_own_plane(self):
        # blades modelled pitched 25 degrees: spun about the nacelle's up, the hub is still where the blades meet
        hub = np.array([1.0, -4.0, 6.0]); p = self.three_blades(hub, axis_tilt_deg=25)
        h, axis, _ = ug.rotor_hub(p, axis=[0, 0, 1])
        self.assertEqual(axis.tolist(), [0.0, 0.0, 1.0])
        self.assertLess(np.linalg.norm((h - hub)[:2]), 0.15)

    def test_dense_takes_the_spinner_not_the_circle_of_the_tips(self):
        # "hub": "dense" is for a rotor whose tips mislead the circle (the Ferry's left one lost a blade to the segmentation): it must
        # return the spinner even where the tips' circle is elsewhere. Here a big spinner sits 0.6 off the tips' circle centre.
        p = np.vstack([self.three_blades([0, 0, 0]), np.random.default_rng(3).normal(0, 0.3, (800, 3)) * [1, 1, 0.5] + [0.6, 0, 0]])
        circle, _, _ = ug.rotor_hub(p, axis=[0, 0, 1])
        spinner, _, _ = ug.rotor_hub(p, axis=[0, 0, 1], dense=True)
        self.assertLess(np.linalg.norm(circle[:2]), 0.25)
        self.assertLess(np.linalg.norm(spinner[:2] - [0.6, 0]), 0.2)

    def test_a_tilted_disc_spins_about_its_own_normal(self):
        p = self.three_blades([0, 0, 0], axis_tilt_deg=25)
        _, axis, _ = ug.rotor_hub(p)
        want = np.array([0, -math.sin(math.radians(25)), math.cos(math.radians(25))])
        self.assertGreater(abs(axis @ want), 0.995)
        self.assertGreater(axis[2], 0)

    def test_a_boom_hinges_where_it_meets_its_turntable(self):
        rng = np.random.default_rng(3)
        turntable = np.c_[rng.uniform(-1, 1, 2000), rng.uniform(-1, 1, 2000), rng.uniform(0, 1, 2000)]
        boom = np.c_[rng.uniform(0.9, 4, 2000), rng.uniform(-0.2, 0.2, 2000), rng.uniform(0.8, 1.0, 2000)]
        j = ug.joint_point(boom, turntable)
        self.assertLess(abs(j[0] - 1.0), 0.15)


class Gait(unittest.TestCase):
    def test_a_trot_moves_diagonal_legs_together(self):
        fl, br, fr, bl = (1, 1), (-1, -1), (1, -1), (-1, 1)
        for f in range(1, ug.WALK_FRAMES + 1):
            self.assertAlmostEqual(ug.walk_pose(f, fl)[0], ug.walk_pose(f, br)[0], places=9)
            self.assertAlmostEqual(ug.walk_pose(f, fr)[0], ug.walk_pose(f, bl)[0], places=9)
        # and the two diagonals are half a cycle apart: mid-swing for one is the opposite swing for the other
        self.assertAlmostEqual(ug.walk_pose(5, fl)[0], -ug.walk_pose(5, fr)[0], places=9)
        self.assertGreater(abs(ug.walk_pose(5, fl)[0]), math.radians(15))

    def test_the_clip_loops(self):
        for pv in ((1, 1), (-1, 1), (1, -1)):
            a, b = ug.walk_pose(1, pv), ug.walk_pose(ug.WALK_FRAMES, pv)
            self.assertAlmostEqual(a[0], b[0], places=9); self.assertAlmostEqual(a[1], b[1], places=9)

    def test_swing_is_the_asked_degrees_each_way(self):
        pitches = [ug.walk_pose(f, (1, 1), deg=20)[0] for f in range(1, ug.WALK_FRAMES + 1)]
        self.assertAlmostEqual(max(pitches), math.radians(20), delta=math.radians(1.5))
        self.assertAlmostEqual(min(pitches), -math.radians(20), delta=math.radians(1.5))

    def test_the_foot_lifts_outward_on_the_forward_swing_only(self):
        left = [ug.walk_pose(f, (1, 1), lift=12)[1] for f in range(1, ug.WALK_FRAMES + 1)]
        right = [ug.walk_pose(f, (1, -1), lift=12)[1] for f in range(1, ug.WALK_FRAMES + 1)]
        self.assertTrue(all(r >= 0 for r in left)); self.assertTrue(all(r <= 0 for r in right))
        self.assertAlmostEqual(max(left), math.radians(12), delta=math.radians(1))
        # at the back of the swing (pitch at its maximum: a hanging leg turns backward) the foot is on the ground
        i = max(range(len(left)), key=lambda k: ug.walk_pose(k + 1, (1, 1))[0])
        self.assertAlmostEqual(left[i], 0.0, delta=math.radians(1.5))   # the nearest key is not exactly at the turn

    def test_a_lifted_foot_goes_forward_and_a_standing_one_back(self):
        # the foot of a leg hanging 1 below its hip, turned as Blender turns it: pitch about Y, then roll about X (x forward, z up)
        def foot(f, pv):
            p, r = ug.walk_pose(f, pv); x, z = -math.sin(p), -math.cos(p); return x, z * math.cos(r)
        for pv in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
            path = [foot(f, pv) for f in range(1, ug.WALK_FRAMES + 1)]; lifted = back = 0
            for a, b in zip(path, path[1:]):
                roll = abs(ug.walk_pose(path.index(a) + 1, pv)[1]) + abs(ug.walk_pose(path.index(b) + 1, pv)[1])
                if roll > math.radians(6): self.assertGreater(b[0], a[0]); lifted += 1
                if roll == 0: self.assertLess(b[0], a[0]); back += 1
            self.assertGreaterEqual(lifted, 4); self.assertGreaterEqual(back, 4)


class Spin(unittest.TestCase):
    def test_a_rotor_with_no_period_keeps_two_turns_over_31_frames(self):
        k = ug.spin_keys()
        self.assertEqual([f for f, _ in k], list(range(1, 32)))
        self.assertAlmostEqual(k[0][1], 0.0, places=9)
        self.assertAlmostEqual(k[-1][1], math.radians(720), places=9)
        self.assertAlmostEqual(k[15][1], math.radians(360), places=9)

    def test_a_period_gives_one_turn_in_that_many_seconds(self):
        k = ug.spin_keys(7)   # the Audit's lens ring
        self.assertEqual(len(k), 211)   # 7 s at 30 fps and the closing frame
        self.assertEqual((k[0][0], k[-1][0]), (1, 211))
        self.assertAlmostEqual(k[-1][1], 2 * math.pi, places=9)   # the last key is a whole turn: the clip loops
        self.assertAlmostEqual(k[105][1], math.pi, places=9)
        steps = [b[1] - a[1] for a, b in zip(k, k[1:])]
        self.assertAlmostEqual(max(steps), min(steps), places=12)   # an even turn

    def test_walk_turn_is_the_asked_degrees_per_walk_cycle(self):
        k = ug.walk_turn_keys(360 / 12)
        self.assertEqual([f for f, _ in k], list(range(1, ug.WALK_FRAMES + 1)))
        self.assertAlmostEqual(k[0][1], 0.0, places=9)
        self.assertAlmostEqual(math.degrees(k[-1][1]), 30.0, places=9)   # one lens pitch of the Audit's 12: the clip loops without a visible jump
        steps = [b[1] - a[1] for a, b in zip(k, k[1:])]
        self.assertAlmostEqual(max(steps), min(steps), places=12)   # an even turn


class WorkClip(unittest.TestCase):
    def test_it_loops_and_moves(self):
        a, b = ug.work_pose(1), ug.work_pose(ug.WORK_FRAMES)
        for bone in ug.WORK_BONES:
            for (ax, da), (bx, db) in zip(a[bone], b[bone]):
                self.assertEqual(ax, bx); self.assertAlmostEqual(da, db, places=6)
        # the working arm sweeps: its sideways turn takes both signs over a cycle
        zs = [dict(ug.work_pose(f)['R_Upperarm'])['z'] for f in range(1, ug.WORK_FRAMES + 1)]
        self.assertGreater(max(zs), 10); self.assertLess(min(zs), -10)
        # and the forearm bobs about its own mean
        ys = [dict(ug.work_pose(f)['R_Forearm'])['y'] for f in range(1, ug.WORK_FRAMES + 1)]
        self.assertGreater(max(ys) - min(ys), 8)

    def test_it_poses_every_listed_bone_and_only_those(self):
        self.assertEqual(sorted(ug.work_pose(7)), sorted(ug.WORK_BONES))

    def test_the_crouch_tips_forward_and_bends_the_knees(self):
        p = ug.work_pose(1)
        self.assertGreater(dict(p['Spine02'])['y'], 0)               # upper body leans forward
        self.assertLess(dict(p['L_Thigh'])['y'], 0)                  # thighs swing forward ...
        self.assertGreater(dict(p['L_Calf'])['y'], 0)                # ... and the shins back: a bent knee
