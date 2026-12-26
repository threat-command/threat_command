"""glb_turret.py: the turret re-rig (ring pivot, hull pieces that sit on the turret, a roof mount) keeps the model's look at rest and makes the turret turn as one.
Run: python3 -m unittest tools/skin-art/test_glb_turret.py"""
import math, os, sys, tempfile, unittest
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from glbread import Glb
import glb_turret as gt

ROOT_ROT = [-0.70710678, 0, 0, 0.70710678]   # frame F: W3D's -90 degrees about X on the root


def box(lo, hi):
    """A closed box: 8 vertices, 12 triangles."""
    (x0, y0, z0), (x1, y1, z1) = lo, hi
    v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]
    f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]
    return v, f


def ring(cx, cy, r, z, n=48):
    """A flat band of triangles around a circle (a turret ring at the bottom of the turret)."""
    v, f = [], []
    for k in range(n):
        a = 2 * math.pi * k / n
        v += [[cx + r * math.cos(a), cy + r * math.sin(a), z], [cx + (r - 0.05) * math.cos(a), cy + (r - 0.05) * math.sin(a), z]]
    for k in range(n):
        a, b, c, d = 2 * k, 2 * k + 1, (2 * k + 2) % (2 * n), (2 * k + 3) % (2 * n)
        f += [[a, b, c], [b, d, c]]
    return v, f


def merge(*parts):
    v, f = [], []
    for pv, pf in parts:
        f += [[i + len(v) for i in t] for t in pf]; v += pv
    return v, f


def write_glb(path, nodes, meshes):
    """nodes: glTF node dicts; meshes: (vertices, triangles) per mesh, positions in the owning node's frame. One primitive each, material 0."""
    j = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': nodes, 'meshes': [], 'materials': [{'name': 'hull'}],
         'accessors': [], 'bufferViews': [], 'buffers': [{'byteLength': 0}]}
    b = bytearray()
    for v, f in meshes:
        pos = np.array(v, np.float32)
        j['bufferViews'].append({'buffer': 0, 'byteOffset': len(b), 'byteLength': pos.nbytes, 'target': 34962}); b += pos.tobytes()
        j['accessors'].append({'bufferView': len(j['bufferViews']) - 1, 'componentType': 5126, 'count': len(pos), 'type': 'VEC3', 'min': pos.min(0).tolist(), 'max': pos.max(0).tolist()})
        pa = len(j['accessors']) - 1
        ia = gt.add_indices(j, b, np.array(f).ravel())
        j['meshes'].append({'primitives': [{'attributes': {'POSITION': pa}, 'indices': ia, 'material': 0}]})
    gt.write(path, j, b)


def world_points(g, names=None):
    """Every mesh vertex in model space (the root's frame), as a sorted array, optionally only the meshes of some nodes."""
    root = [i for i in range(len(g.nodes)) if i not in g.parent][0]
    Rinv = np.linalg.inv(g.world(root)); out = []
    for i, n in enumerate(g.nodes):
        if 'mesh' not in n or (names is not None and n.get('name') not in names): continue
        P, T, U, m = g.mesh(i); M = Rinv @ g.world(i)
        used = np.unique(T.ravel())
        out.append(P[used] @ M[:3, :3].T + M[:3, 3])
    p = np.round(np.concatenate(out), 4)
    return p[np.lexsort(p.T[::-1])]


def model_pos(g, name):
    root = [i for i in range(len(g.nodes)) if i not in g.parent][0]
    return (np.linalg.inv(g.world(root)) @ g.world(g.node(name)))[:3, 3]


def yawed(g, deg):
    """The model with TURRET turned `deg` about its local Z, as skin.ts turns it."""
    i = g.node('TURRET'); a = math.radians(deg) / 2
    g.nodes[i]['rotation'] = [0, 0, math.sin(a), math.cos(a)]
    return g


class Tank:
    """A tank whose build left two mistakes in it: the turret's pivot is 0.5 m forward of its ring (ring centre x = -1.0), and an antenna on the turret's
    roof was cut into the hull mesh. The deck plate under the turret's rear is hull and must stay hull."""
    def __init__(self, tmp):
        self.path = os.path.join(tmp, 'tank.glb')
        hull = merge(box([-3, -1.5, 0], [3, 1.5, 1.0]),        # the hull, deck at z 1.0
                     box([-2.0, -0.3, 0.95], [-1.6, 0.3, 1.05]),  # a deck plate under the turret's rear: stays on the hull
                     box([-1.8, 0.4, 2.0], [-1.7, 0.5, 2.8]))     # the antenna on the turret roof (roof at z 1.9): belongs to the turret
        pivot = np.array([-0.5, 0.0, 0.9])
        turret_model = merge(box([-2.2, -1.2, 1.0], [0.2, 1.2, 1.9]), ring(-1.0, 0.0, 1.1, 0.9))   # the turret and its ring band at the bottom
        tv, tf = turret_model; tv = [list(np.array(p) - pivot) for p in tv]
        bpos = np.array([0.3, 0.0, 0.5])   # BARREL in TURRET's frame
        barrel = box([0, -0.1, -0.1], [2.5, 0.1, 0.1])
        nodes = [{'name': 'TANK', 'rotation': ROOT_ROT, 'children': [1]},
                 {'name': 'HULL', 'mesh': 0, 'children': [2]},
                 {'name': 'TURRET', 'translation': pivot.tolist(), 'children': [3, 4]},
                 {'name': 'TURRET_MESH', 'mesh': 1},
                 {'name': 'BARREL', 'translation': bpos.tolist(), 'children': [5, 6]},
                 {'name': 'BARREL_MESH', 'mesh': 2},
                 {'name': 'MUZZLE01', 'translation': [2.5, 0, 0]}]
        write_glb(self.path, nodes, [hull, (tv, tf), barrel])
        self.spec = {'ring': [-1.0, 0.0], 'strays': {'minZ': 1.2, 'margin': 0.05},
                     'mounts': [{'name': 'LASER', 'at': [-1.0, 0.0, 1.9], 'points': {'LASER01': [-0.8, 0.0, 2.1]}}]}


class Fit(unittest.TestCase):
    def test_ring_centre_not_the_box_centre(self):
        t = Tank(tempfile.mkdtemp())
        j, b = gt.read(t.path)
        r = gt.fit_ring(gt.turret_body(j, b))
        np.testing.assert_allclose(r['centre'], [-1.0, 0.0], atol=0.01)   # the box of the turret's base is centred at x -1.0 too; the ring decides
        self.assertAlmostEqual(r['radius'], 1.1, delta=0.03)

    def test_off_centre_ring(self):
        # the base is a long box with the ring well behind its middle: the fit follows the ring, not the box
        v, f = merge(box([-3.0, -1.0, 0.0], [1.0, 1.0, 0.05]), ring(-1.6, 0.0, 0.9, 0.0, n=96))
        r = gt.fit_ring(np.array(v, float), slab=0.5)
        np.testing.assert_allclose(r['centre'], [-1.6, 0.0], atol=0.02)


class Apply(unittest.TestCase):
    def setUp(self):
        self.t = Tank(tempfile.mkdtemp())
        self.before = Glb(self.t.path)
        self.out = self.t.path.replace('.glb', '_fixed.glb')
        self.res = gt.apply_file(self.t.path, self.out, self.t.spec, log=lambda m: None)
        self.after = Glb(self.out)

    def test_nothing_moves_at_rest(self):
        np.testing.assert_allclose(world_points(self.after), world_points(self.before), atol=1e-4)
        np.testing.assert_allclose(model_pos(self.after, 'MUZZLE01'), model_pos(self.before, 'MUZZLE01'), atol=1e-5)
        np.testing.assert_allclose(model_pos(self.after, 'BARREL'), model_pos(self.before, 'BARREL'), atol=1e-5)

    def test_pivot_on_the_ring(self):
        np.testing.assert_allclose(model_pos(self.after, 'TURRET'), [-1.0, 0.0, 0.9], atol=1e-5)
        self.assertAlmostEqual(self.res['pivotMoved_m'], 0.5, places=4)

    def test_turret_turns_about_its_ring(self):
        # turned 180 degrees, the ring band lands on itself: the turret stays on its seat
        g = yawed(Glb(self.out), 180)
        band = lambda p: p[np.abs(np.hypot(p[:, 0] + 1.0, p[:, 1]) - 1.075) < 0.03]
        rest = band(world_points(self.after, {'TURRET_MESH'})); turned = band(world_points(g, {'TURRET_MESH'}))
        self.assertGreater(len(rest), 90)
        np.testing.assert_allclose(turned, rest, atol=2e-3)
        # before the fix the same turn moved the band by 1 m (twice the 0.5 m offset): almost none of it is still on the ring
        g0 = yawed(Glb(self.t.path), 180)
        self.assertLess(len(band(world_points(g0, {'TURRET_MESH'}))), len(rest) // 10)

    def test_antenna_rides_the_turret_and_the_deck_stays(self):
        g = yawed(Glb(self.out), 90)
        hull_rest = world_points(self.after, {'HULL'}); hull_turned = world_points(g, {'HULL'})
        np.testing.assert_allclose(hull_turned, hull_rest, atol=1e-5)               # the hull does not move when the turret turns
        self.assertLess(hull_rest[:, 2].max(), 1.06)                                 # no antenna left on the hull
        self.assertTrue(((hull_rest[:, 0] == -2.0) & (hull_rest[:, 2] == 1.05)).any())  # the deck plate is still hull
        ant = world_points(g, {gt.PARTS})
        self.assertEqual(len(ant), 8)
        # the antenna's foot was at (-1.75, 0.45) beside the ring centre (-1, 0); turned 90 degrees it is at (-1 - 0.45, 0 - 0.75)
        np.testing.assert_allclose(ant[:, :2].mean(0), [-1.45, -0.75], atol=1e-3)
        self.assertEqual(self.res['strayTriangles'], 12)

    def test_muzzle_turns_with_the_barrel(self):
        g = yawed(Glb(self.out), 90)
        m = model_pos(g, 'MUZZLE01')
        rest = model_pos(self.after, 'MUZZLE01')
        np.testing.assert_allclose(m[2], rest[2], atol=1e-5)
        bearing = math.degrees(math.atan2(m[1] - 0.0, m[0] + 1.0))
        self.assertAlmostEqual(bearing, 90.0, places=3)

    def test_laser_mount(self):
        np.testing.assert_allclose(model_pos(self.after, 'LASER'), [-1.0, 0.0, 1.9], atol=1e-5)
        np.testing.assert_allclose(model_pos(self.after, 'LASER01'), [-0.8, 0.0, 2.1], atol=1e-5)
        j = self.after.json; tur = self.after.node('TURRET'); las = self.after.node('LASER')
        self.assertEqual(self.after.parent[las], tur)
        self.assertEqual(self.after.parent[self.after.node('LASER01')], las)
        self.assertNotEqual(las, tur)

    def test_safe_to_repeat(self):
        before = open(self.out, 'rb').read()
        r = gt.apply_file(self.out, self.out, self.t.spec, log=lambda m: None)
        self.assertEqual(open(self.out, 'rb').read(), before)
        self.assertEqual((r['pivotMoved_m'], r['strayTriangles']), (0.0, 0))

    def test_clip_file_moves_only_the_pivot(self):
        p = os.path.join(os.path.dirname(self.t.path), 'clip.glb')
        write_glb(p, [{'name': 'TANK', 'rotation': ROOT_ROT, 'children': [1]}, {'name': 'TURRET', 'translation': [-0.5, 0, 0.9], 'children': [2]},
                      {'name': 'BARREL', 'translation': [0.3, 0, 0.5]}], [])
        r = gt.apply_file(p, p, self.t.spec, log=lambda m: None)
        g = Glb(p)
        np.testing.assert_allclose(model_pos(g, 'TURRET'), [-1.0, 0.0, 0.9], atol=1e-5)
        np.testing.assert_allclose(model_pos(g, 'BARREL'), [-0.2, 0.0, 1.4], atol=1e-5)
        self.assertEqual(r['strayTriangles'], 0)


class BuildStep(unittest.TestCase):
    def test_build_units_re_rigs_a_listed_unit_and_leaves_others(self):
        import build_units as bu
        work = tempfile.mkdtemp(); b = {'work': work}
        os.makedirs(os.path.join(work, 'sabre', 'out', 'models'))
        t = Tank(tempfile.mkdtemp())
        dst = os.path.join(work, 'sabre', 'out', 'models', 'sabre_lod1.glb')
        with open(t.path, 'rb') as f, open(dst, 'wb') as g: g.write(f.read())
        lines = bu.turret_pass(b, {'slug': 'sabre'})
        self.assertEqual(len(lines), 1)
        np.testing.assert_allclose(model_pos(Glb(dst), 'TURRET')[:2], gt.load_spec()['sabre']['ring'], atol=1e-5)
        self.assertEqual(bu.turret_pass(b, {'slug': 'dart'}), [])


class Spec(unittest.TestCase):
    TANKS = ['anvil', 'brand', 'crucible', 'heap', 'lumen', 'magpie', 'sabre', 'skitter', 'thresher', 'vigil']   # Dart, Rattler, Ram, Ember: already on the ring; Pyre: gun tube in the hull, needs more than the height rule
    STRAYS = ['anvil', 'brand', 'lumen', 'thresher', 'vigil']

    def test_the_tanks(self):
        s = gt.load_spec()
        self.assertEqual(sorted(s), self.TANKS)
        self.assertEqual([m['name'] for m in s['vigil']['mounts']], ['LASER'])
        self.assertEqual(list(s['vigil']['mounts'][0]['points']), ['LASER01'])
        self.assertEqual(sorted(k for k in s if 'strays' in s[k]), self.STRAYS)

    def test_every_entry_is_well_formed(self):
        for k, e in gt.load_spec().items():
            with self.subTest(k):
                self.assertTrue(set(e) <= {'ring', 'strays', 'mounts'}, e)
                self.assertEqual(len(e['ring']), 2)
                self.assertTrue(all(abs(v) < 3.0 for v in e['ring']), e['ring'])   # on the hull, not off it
                if 'strays' in e:
                    self.assertEqual(set(e['strays']), {'minZ', 'margin'})
                    self.assertGreater(e['strays']['minZ'], 0.5)
                    self.assertTrue(0 < e['strays']['margin'] <= 0.2)


if __name__ == '__main__':
    unittest.main()
