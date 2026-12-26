import json, math, os, subprocess, sys, tempfile, unittest
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import glb_handbuilt as hb


def quad(x0, y0, x1, y1, z=0.0, uv=(0.0, 0.0, 1.0, 1.0)):
    """A flat square facing +Z whose texture covers `uv`."""
    pos = np.array([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], float); u0, v0, u1, v1 = uv
    return {'pos': pos, 'nor': np.tile([0.0, 0, 1], (4, 1)), 'tan': np.tile([1.0, 0, 0, 1], (4, 1)), 'uv': np.array([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], float), 'idx': np.array([0, 1, 2, 0, 2, 3])}


class RigTest(unittest.TestCase):
    def model(self):
        m = hb.Model('toy'); m.add(hb.Node('HULL', None, (0, 0, 2), mesh=quad(-1, -1, 1, 1))); m.add(hb.Node('MOUNT', 'HULL', (0.5, 0, 1), hb.q_axis([0, 0, 1], 0.3)))
        m.add(hb.Node('BARREL', 'MOUNT', (2, 0, -0.5), mesh=quad(0, -0.1, 3, 0.1))); m.add(hb.Node('LEG', None, (0, 1, 2), hb.q_axis([1, 0, 0], 0.2), mesh=quad(0, 0, 1, 1)))
        return m

    def test_nothing_moves_when_nodes_are_reparented_joined_or_turned(self):
        m = self.model(); before = np.concatenate([m.corners(k) for k in ('HULL', 'BARREL', 'LEG')])
        hb.rig(m, {'parent': {'LEG': 'HULL'}, 'axis': {'MOUNT': 'BARREL'}, 'rename': {'LEG': 'L_LEG'}})
        after = np.concatenate([m.corners(k) for k in ('HULL', 'BARREL', 'L_LEG')])
        np.testing.assert_allclose(after, before, atol=1e-9)
        self.assertEqual(m.nodes['L_LEG'].parent, 'HULL')
        R, t = m.world('MOUNT'); along = m.world('BARREL')[1] - t   # the engine slides a barrel back along its parent's X
        np.testing.assert_allclose(R[:, 0], along / np.linalg.norm(along), atol=1e-9)

    def test_a_merged_static_part_joins_the_hull_and_a_pivot_with_children_stays(self):
        m = self.model(); m.nodes['MOUNT'].mesh = quad(0, 0, 0.5, 0.5); n = len(m.all_corners()); hb.rig(m, {'merge': {'HULL': ['LEG', 'MOUNT']}})
        self.assertNotIn('LEG', m.nodes); self.assertIsNone(m.nodes['MOUNT'].mesh); self.assertEqual(len(m.nodes['HULL'].mesh['pos']), 12); self.assertEqual(len(m.all_corners()), n)

    def test_points_sit_where_the_spec_says_and_face_along(self):
        m = self.model(); hb.rig(m, {'shift': [1, 0, 0], 'points': {'EXHAUST01': {'at': [-3, 1, 2], 'along': [-1, 0, 0], 'in': 'HULL'}}})
        R, t = m.world('EXHAUST01'); np.testing.assert_allclose(t, [-3, 1, 2], atol=1e-9); np.testing.assert_allclose(R[:, 0], [-1, 0, 0], atol=1e-9)
        for k in ('SMOKE01', 'FIRE01'): self.assertIn(k, m.nodes)


class MeshTest(unittest.TestCase):
    def test_subdivision_keeps_the_surface_and_opens_no_crack(self):
        # two triangles that share the diagonal, one of them long: every edge ends up short and every inner edge still belongs to two triangles
        m = hb.subdivided(quad(0, 0, 4, 1), 0.6); F = m['idx'].reshape(-1, 3); P = m['pos'][F]
        self.assertLessEqual(max(np.linalg.norm(P[:, k] - P[:, (k + 1) % 3], axis=1).max() for k in range(3)), 0.6 + 1e-9)
        self.assertAlmostEqual(float(np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1).sum() / 2), 4.0, places=9)
        key = {tuple(p): i for i, p in enumerate(np.round(m['pos'], 9))}; one = {}
        for t in F:
            for k in range(3): e = tuple(sorted((key[tuple(np.round(m['pos'][t[k]], 9))], key[tuple(np.round(m['pos'][t[(k + 1) % 3]], 9))]))); one[e] = one.get(e, 0) + 1
        inner = [e for e, n in one.items() if n == 2]; rim = [e for e, n in one.items() if n == 1]
        self.assertEqual(len(inner) + len(rim), len(one)); pts = np.round(m['pos'], 9)
        rev = {i: p for p, i in key.items()}
        for a, b in rim: self.assertTrue(any(abs(rev[a][ax] - v) < 1e-9 and abs(rev[b][ax] - v) < 1e-9 for ax, v in ((0, 0), (0, 4), (1, 0), (1, 1))), 'an edge inside the square has one triangle: a crack')


class MapTest(unittest.TestCase):
    def test_gutters_take_the_nearest_islands_colour(self):
        a = np.zeros((64, 64, 3), np.float32); cov = np.zeros((64, 64), bool); cov[8:24, 8:24] = True; a[cov] = [0.8, 0.2, 0.1]; cov[40:56, 40:56] = True; a[40:56, 40:56] = [0.1, 0.2, 0.8]
        out = hb.filled(a, cov); np.testing.assert_allclose(out[cov], a[cov], atol=1e-6)
        self.assertGreater(out[6, 16, 0], 0.6); self.assertGreater(out[58, 48, 2], 0.6); self.assertGreater(out.sum(2).min(), 0.5)

    def test_a_nozzle_burns_in_a_ring_and_nothing_outside_it_changes(self):
        m = hb.Model('toy'); mesh = quad(-1, -1, 1, 1); mesh['pos'] = np.stack([np.zeros(4), mesh['pos'][:, 0], mesh['pos'][:, 1]], 1); m.add(hb.Node('HULL', None, mesh=mesh))   # a wall across x = 0
        hb.rig(m, {'points': {'EXHAUST01': {'at': [-1, 0, 0], 'along': [-1, 0, 0], 'in': 'HULL'}}}); pos, cov = hb.surface_map(m, 256)
        maps = {'base': np.full((256, 256, 3), 0.5, np.float32), 'emissive': np.zeros((256, 256, 3), np.float32)}
        hb.lit_nozzles(maps, pos, cov, m, {'at': ['EXHAUST01'], 'radius': 0.5, 'depth': [0.5, 1.5], 'plug': 0.3, 'spokes': 8})
        r = np.hypot(pos[..., 1], pos[..., 2]); glow = maps['emissive'].sum(2)
        ring, plug, edge = glow[(r > 0.22) & (r < 0.28)], glow[r < 0.08], glow[(r > 0.48) & (r < 0.5)]
        self.assertGreater(ring.max(), 1.8); self.assertLess(plug.max(), 0.5); self.assertLess(edge.max(), 0.5); self.assertLess(ring.min(), 0.8 * ring.max(), 'no spokes cut the ring')
        self.assertEqual(float(glow[r > 0.5].max()), 0.0); self.assertEqual(float(maps['base'][r > 0.5].min()), 0.5)

    def test_the_finish_dulls_and_darkens_the_steel_but_not_the_team_paint(self):
        maps = {'base': np.full((2, 2, 3), 0.5, np.float32), 'orm': np.tile(np.array([1.0, 0.5, 0.4], np.float32), (2, 2, 1)), 'emissive': np.full((2, 2, 3), 0.9, np.float32)}; mask = np.array([[0.0, 1.0], [0.0, 1.0]])
        out = hb.finished(maps, mask, {'roughness': 1.6, 'metal': 0.25, 'base': [0.5, 0.5, 0.25], 'team': 1})
        np.testing.assert_allclose(out['base'][0, 0], [0.3610, 0.3610, 0.2564], atol=1e-3)   # sRGB 0.5 is 0.2140 linear; half and a quarter of it, back in sRGB
        np.testing.assert_allclose(out['base'][0, 1], [0.5, 0.5, 0.5], atol=1e-4); np.testing.assert_allclose(out['orm'][0, 0], [1.0, 0.8, 0.1], atol=1e-6)
        np.testing.assert_array_equal(out['emissive'], maps['emissive']); np.testing.assert_array_equal(maps['base'], np.full((2, 2, 3), 0.5, np.float32))


class WalkTest(unittest.TestCase):
    W = {'seconds': 1.7, 'frames': 24, 'duty': 0.62, 'stride': 1.6, 'lift': 0.5, 'sink': 0.1, 'bob': 0.05, 'sway': 0.1, 'roll': 2, 'yaw': 3, 'nod': 1, 'toeOff': 15, 'toeUp': 8,
         'legs': [{'chain': ['L1', 'L1K', 'L1H', 'L_FOOT'], 'phase': 0}, {'chain': ['L2', 'L2K', 'L2H', 'R_FOOT'], 'phase': 0.5}]}

    def model(self):
        m = hb.Model('toy'); m.add(hb.Node('HULL', None, (0, 0, 4), mesh=quad(-1, -1, 1, 1)))
        for n, y, f in (('L1', 1, 'L_FOOT'), ('L2', -1, 'R_FOOT')):
            m.add(hb.Node(n, 'HULL', (0, y, 0))); m.add(hb.Node(n + 'K', n, (0.8, 0, -1.4))); m.add(hb.Node(n + 'H', n + 'K', (-1.2, 0, -1.1))); m.add(hb.Node(f, n + 'H', (0.4, 0, -1.2), mesh=quad(-0.6, -0.3, 0.6, 0.3, -0.3)))
        return m

    def posed(self, m, t):
        p = hb.Model('toy'); pose = hb.walk_pose(m, self.W, hb.walk_legs(m, self.W), t)
        for n in m.nodes.values(): at, R = pose.get(n.name, (n.t, hb.q_mat(n.q))); p.add(hb.Node(n.name, n.parent, at, hb.q_of(np.asarray(R)), n.mesh))
        return p

    def test_a_planted_foot_is_flat_and_goes_back_at_one_speed_while_the_other_steps(self):
        m = self.model(); speed = -self.W['stride'] / self.W['duty']   # metres a cycle
        for foot, phase in (('L_FOOT', 0.0), ('R_FOOT', 0.5)):
            xs = []
            for u in np.linspace(0.01, 0.61, 13):
                c = self.posed(m, (u + phase) % 1).corners(foot); np.testing.assert_allclose(c[:, 2], 0.0, atol=1e-6); xs.append(c[:, 0].mean())
            np.testing.assert_allclose(np.diff(xs), speed * 0.05, atol=1e-6)
            swing = [self.posed(m, (u + phase) % 1).corners(foot)[:, 2].min() for u in np.linspace(0.63, 0.99, 13)]
            self.assertGreaterEqual(min(swing), -1e-6); self.assertAlmostEqual(max(swing), 0.5, delta=0.02)

    def test_the_legs_keep_their_length_and_the_cycle_closes(self):
        m = self.model(); chain = self.W['legs'][0]['chain']; long = lambda p: [np.linalg.norm(p.world(b)[1] - p.world(a)[1]) for a, b in zip(chain, chain[1:])]; rest = long(m)
        for t in np.linspace(0, 1, 9): np.testing.assert_allclose(long(self.posed(m, t)), rest, atol=1e-9)
        a, b = self.posed(m, 0.0), self.posed(m, 1.0); np.testing.assert_allclose(a.all_corners(), b.all_corners(), atol=1e-6)

    def test_a_stride_the_leg_cannot_reach_is_refused(self):
        m = self.model(); w = {**self.W, 'stride': 6.0}
        with self.assertRaises(SystemExit): [hb.walk_pose(m, w, hb.walk_legs(m, w), t) for t in np.linspace(0, 1, 24)]


if __name__ == '__main__': unittest.main()
