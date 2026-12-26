"""glb_reshape.py: pieces of a built model move and the rest stays; and what shape-fixes.json does to the Crucible.
Run: python3 -m unittest tools/skin-art/test_glb_reshape.py"""
import os, sys, tempfile, unittest
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import glb_reshape as rs
from glb_add_part import write
from glbread import Glb

HULL = np.array([[0, 0, 0], [3, 1.5, 1], [3, -1.5, 1], [3, 0.2, 1], [1, 1.5, 1]], np.float32)    # the linkage's end on each side, the same place on the centre line, and its pin's end
TUBE = np.array([[0, 0.3, 0], [2, 0.3, 0], [3, 0.3, 0], [4, 0.3, 0], [6, 0.3, 0]], np.float32)
SPEC = {'lengthen': [{'mesh': 'BARREL_MESH', 'from': 2, 'to': 4, 'add': 2.0}],
        'pieces': [{'mesh': 'HULL', 'name': 'arm', 'side': [1, 2], 'in': [[0.5, 0], [4, 0], [4, 2], [0.5, 2]], 'moves': [{'turn': 90, 'about': [1, 1], 'from': 0, 'full': 1}, {'slide': [0.5, 0]}]}]}


def model(path, meshes=True):
    b = bytearray(); views, acc = [], []
    def add(a, t, ct):
        while len(b) % 4: b.append(0)
        views.append({'buffer': 0, 'byteOffset': len(b), 'byteLength': a.nbytes}); b.extend(a.tobytes()); acc.append({'bufferView': len(views) - 1, 'componentType': ct, 'count': len(a) if t != 'SCALAR' else a.size, 'type': t, **({'min': a.min(0).tolist(), 'max': a.max(0).tolist()} if t == 'VEC3' else {})}); return len(acc) - 1
    def mesh(P): n = np.tile(np.array([[1, 0, 0]], np.float32), (len(P), 1)); return {'primitives': [{'attributes': {'POSITION': add(P, 'VEC3', 5126), 'NORMAL': add(n, 'VEC3', 5126)}, 'indices': add(np.array([0, 1, 2, 2, 3, 4], np.uint16), 'SCALAR', 5123)}]}
    j = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'name': 'T', 'children': [1]}, {'name': 'HULL', 'children': [2]}, {'name': 'BARREL', 'translation': [1, 0, 2], 'children': [3, 4, 5]},
         {'name': 'BARREL_MESH'}, {'name': 'MUZZLE01', 'translation': [6, 0, 0]}, {'name': 'SIGHT', 'translation': [1, 0, 0.4]}], 'buffers': [{'byteLength': 0}]}
    if meshes: j['meshes'] = [mesh(HULL), mesh(TUBE)]; j['nodes'][1]['mesh'] = 0; j['nodes'][3]['mesh'] = 1; j['accessors'], j['bufferViews'] = acc, views
    write(path, j, b)


def rs_turn(q):
    """Where a node turned by the quaternion q (x, y, z, w) points its +X."""
    x, y, z, w = q; return np.array([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)])


class Reshape(unittest.TestCase):
    def setUp(self): self.a, self.b = (os.path.join(tempfile.mkdtemp(), f) for f in ('a.glb', 'b.glb')); model(self.a)

    def test_a_barrel_grows_in_its_plain_stretch_and_carries_the_muzzle(self):
        rs.apply_file(self.a, self.b, SPEC); g = Glb(self.b); P = g.mesh(3)[0]
        self.assertTrue(np.allclose(P[:, 0], [0, 2, 4, 6, 8]))   # the sleeve stays, the tube spreads, the brake moves whole
        self.assertTrue(np.allclose(P[:, 1:], TUBE[:, 1:]))
        self.assertEqual(g.nodes[4]['translation'], [8, 0, 0]); self.assertEqual(g.nodes[5]['translation'], [1, 0, 0.4])   # what sits behind the stretch stays
        self.assertEqual(max(a['max'][0] for a in g.json['accessors'] if a['type'] == 'VEC3' and a['max'][0] > 6), 8.0)   # the bounds the game reads follow

    def test_a_piece_turns_on_both_sides_and_nothing_else_moves(self):
        rs.apply_file(self.a, self.b, SPEC); P = Glb(self.b).mesh(1)[0]
        self.assertTrue(np.allclose(P[1], [1.5, 1.5, 3], atol=1e-5)); self.assertTrue(np.allclose(P[2], [1.5, -1.5, 3], atol=1e-5))   # two metres ahead of the pin: two above it, then half a metre on
        self.assertTrue(np.allclose(P[4], [1.5, 1.5, 1], atol=1e-5))                                                              # at the pin the turn is nothing
        self.assertTrue(np.allclose(P[[0, 3]], HULL[[0, 3]]))                                                                      # the hull and the centre line stay
        N = Glb(self.b).accessor(1); self.assertTrue(np.allclose(N[1], [0, 0, 1], atol=1e-5)); self.assertTrue(np.allclose(N[3], [1, 0, 0]))

    def test_it_is_done_once(self):
        rs.apply_file(self.a, self.b, SPEC); once = open(self.b, 'rb').read()
        self.assertEqual(rs.apply_file(self.b, self.b, SPEC), ['already done']); self.assertEqual(open(self.b, 'rb').read(), once)
        with self.assertRaisesRegex(RuntimeError, 'rebuild it first'): rs.apply_file(self.b, self.b, {**SPEC, 'lengthen': []})

    def test_a_clip_file_only_has_its_nodes_moved(self):
        model(self.a, meshes=False); rs.apply_file(self.a, self.b, SPEC); self.assertEqual(Glb(self.b).nodes[4]['translation'], [8, 0, 0])

    def test_a_slide_along_a_line_leaves_its_first_end_and_a_prong_is_pressed_flat(self):
        piece = lambda move: {'pieces': [{'mesh': 'BARREL_MESH', 'name': 'hose', 'side': [0, 1], 'in': [[-1, -1], [7, -1], [7, 3], [-1, 3]], 'moves': [move]}]}
        rs.apply_file(self.a, self.b, piece({'slide': [0, 1], 'along': [[2, 0], [4, 0]]})); P = Glb(self.b).mesh(3)[0]
        self.assertTrue(np.allclose(P[:, 2], [0, 0, 0.5, 1, 1])); self.assertTrue(np.allclose(P[:, :2], TUBE[:, :2]))
        rs.apply_file(self.a, self.b, piece({'flatten': 3})); self.assertTrue(np.allclose(Glb(self.b).mesh(3)[0][:, 0], [0, 2, 3, 3, 3]))

    def test_a_tail_off_the_keel_is_brought_back_by_a_smooth_bend(self):
        op = {'mesh': 'BARREL_MESH', 'from': 4, 'to': 2, 'add': -0.3}; rs.apply_file(self.a, self.b, {'aside': [op]}); P = Glb(self.b).mesh(3)[0]
        self.assertTrue(np.allclose(P[:, 1], [0, 0, 0.15, 0.3, 0.3], atol=1e-6)); self.assertTrue(np.allclose(P[:, [0, 2]], TUBE[:, [0, 2]]))
        _, N = rs.aside(TUBE, np.tile([[0.0, 1, 0]], (5, 1)), op)   # the side of the tube looks along its new run: 0.3 over 2 m at 1.5 times the mean slope in the middle
        self.assertTrue(np.allclose(N[[0, 1, 3, 4]], [0, 1, 0])); self.assertAlmostEqual(N[2, 0] / N[2, 1], -0.225, 6)

    def test_a_point_is_added_looking_along_its_aim_and_an_existing_one_is_put_there(self):
        rs.apply_file(self.a, self.b, {'points': [{'name': 'EXIT01', 'under': 'HULL', 'at': [-2, 0, 0.5], 'aim': [-1, 0, 0]}, {'name': 'MUZZLE01', 'under': 'BARREL', 'at': [5, 0, 1], 'aim': [1, 0, -1]}]})
        g = Glb(self.b); at = {n['name']: i for i, n in enumerate(g.nodes)}; self.assertEqual(len(at), 7)
        self.assertEqual(g.parent[at['EXIT01']], at['HULL']); self.assertEqual(g.parent[at['MUZZLE01']], at['BARREL'])
        looks = lambda name: rs_turn(g.nodes[at[name]]['rotation'])
        self.assertTrue(np.allclose(looks('EXIT01'), [-1, 0, 0], atol=1e-6)); self.assertTrue(np.allclose(looks('MUZZLE01'), [0.70710678, 0, -0.70710678], atol=1e-6))
        self.assertEqual(g.nodes[at['MUZZLE01']]['translation'], [5, 0, 1])
        with self.assertRaisesRegex(RuntimeError, 'no node ARM'): rs.apply_file(self.a, self.b, {'points': [{'name': 'MUZZLE01', 'under': 'ARM', 'at': [0, 0, 0]}]})

    def test_a_piece_that_takes_nothing_is_an_error(self):
        with self.assertRaisesRegex(RuntimeError, 'no vertex'): rs.apply_file(self.a, self.b, {'pieces': [{**SPEC['pieces'][0], 'in': [[8, 8], [9, 8], [9, 9]]}]})


class Crucible(unittest.TestCase):
    """The entry in shape-fixes.json, on points measured on the built model (metres)."""
    SPEC = rs.load_spec()['crucible']

    def test_the_front_spades_rise_clear_of_the_ground_and_the_linkage_stays_joined(self):
        for side in (1, -1):
            tooth, arm_end, eye_on_blade, housing_end, bracket, fender = P = np.array([[4.47, 2.0, 0.2], [3.7, 1.4, 0.65], [3.87, 2.0, 0.98], [3.64, 2.0, 1.35], [3.0, 2.0, 1.95], [3.0, 1.45, 1.5]]) * [1, side, 1]
            Q, _, _ = rs.move_pieces(P, None, self.SPEC['pieces'])
            self.assertGreater(Q[0, 2], 0.75)                                    # the teeth, from 0.2
            self.assertTrue(np.allclose(Q[1], [3.775, 1.4 * side, 1.027], atol=0.01))   # the arm's end is where the blade's pin went
            far = lambda p: np.hypot(p[0] - 3.26, p[2] - 2.17)
            self.assertAlmostEqual(far(Q[3]), far(housing_end), places=5)        # the cylinder swings about its top pin and keeps its length
            self.assertLess(far(Q[2]), far(eye_on_blade) - 0.3)                  # the rod is drawn in
            self.assertTrue(np.allclose(Q[4:], P[4:]))                           # the bracket and the fender do not move

    def test_the_barrel_is_a_third_longer(self):
        P = rs.lengthen(np.array([[0, 0, 0], [2.8, 0, 0], [6.53, 0, 0]]), self.SPEC['lengthen'][0]); self.assertTrue(np.allclose(P[:, 0], [0, 2.8, 8.73]))


if __name__ == '__main__': unittest.main()
