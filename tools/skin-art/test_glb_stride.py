"""glb_stride.py: a walker with one-piece legs gets a walk whose standing feet stay where they are on the ground, whichever way a leg splays.
Run: python3 -m unittest tools/skin-art/test_glb_stride.py"""
import json, os, subprocess, sys, tempfile, unittest
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from glb_add_part import write
from glbread import Glb

N = 24
WALK = {'legs': {'LEG_1': 0, 'LEG_2': 0.5, 'LEG_3': 0.5, 'LEG_4': 0}, 'seconds': 0.5, 'stride': 0.6, 'lift': 0.25, 'duty': 0.5, 'frames': N}
# hips 1 up; one foot out to the side, one straight ahead, one behind and to the side, one under its hip (x forward, y left, z up)
FEET = {'LEG_1': (0, 0.9, -1), 'LEG_2': (0.9, 0, -1), 'LEG_3': (-0.6, -0.6, -1), 'LEG_4': (0, 0, -1)}
HIPS = {'LEG_1': (0, 0.3, 1), 'LEG_2': (0.3, 0, 1), 'LEG_3': (-0.3, -0.3, 1), 'LEG_4': (0.1, -0.1, 1)}


def rot(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def adder(b, views, acc):
    def add(a, kind, comp):
        views.append({'buffer': 0, 'byteOffset': len(b), 'byteLength': a.nbytes}); b.extend(a.tobytes())
        acc.append({'bufferView': len(views) - 1, 'componentType': comp, 'count': a.size if kind == 'SCALAR' else len(a), 'type': kind}); return len(acc) - 1
    return add


def built(model, clip):
    """A walker as bl_unit.py builds it (the hull, its one-piece legs each with a mesh child) and its clip file: a walk that turns a lens and an idle that turns the lens."""
    b, views, acc, meshes = bytearray(), [], [], []; add = adder(b, views, acc)
    nodes = [{'name': 'TOY', 'rotation': [-0.5, -0.5, -0.5, 0.5], 'children': [1]}, {'name': 'HULL', 'children': []}]
    for name, foot in FEET.items():
        s = 0.02; pts = [(-s, -s, 0), (s, -s, 0), (0, s, 0)] + [(foot[0] + dx, foot[1] + dy, foot[2]) for dx, dy in ((-s, -s), (s, -s), (s, s), (-s, s))]
        meshes.append({'primitives': [{'attributes': {'POSITION': add(np.array(pts, np.float32), 'VEC3', 5126)}, 'indices': add(np.array([0, 1, 3, 1, 2, 4, 3, 4, 5, 3, 5, 6], np.uint32), 'SCALAR', 5125)}]})
        nodes[1]['children'].append(len(nodes)); nodes.append({'name': name, 'translation': list(HIPS[name]), 'children': [len(nodes) + 1]}); nodes.append({'name': f'{name}_MESH', 'mesh': len(meshes) - 1})
    write(model, {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': nodes, 'meshes': meshes, 'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': 0}]}, b)
    b, views, acc = bytearray(), [], []; add = adder(b, views, acc); names = [*FEET, 'LENS']
    still = np.tile(np.array([0, 0, 0, 1], np.float32), (4, 1)); half = np.array([[0, 0, 0, 1], [0, 0, 0.5, 0.8660254], [0, 0, 0.8660254, 0.5], [0, 0, 1, 0]], np.float32)
    clock = add(np.linspace(0, 0.3, 4, dtype=np.float32), 'SCALAR', 5126); slow = add(np.linspace(0, 6, 4, dtype=np.float32), 'SCALAR', 5126); flat, turn = add(still, 'VEC4', 5126), add(half, 'VEC4', 5126)
    walk = {'name': 'toy.walk', 'samplers': [{'input': clock, 'output': flat}, {'input': clock, 'output': turn}], 'channels': [*({'sampler': 0, 'target': {'node': i, 'path': 'rotation'}} for i in range(4)), {'sampler': 1, 'target': {'node': 4, 'path': 'rotation'}}]}
    idle = {'name': 'toy.idle', 'samplers': [{'input': slow, 'output': turn}], 'channels': [{'sampler': 0, 'target': {'node': 4, 'path': 'rotation'}}]}
    write(clip, {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [5]}], 'nodes': [*({'name': n} for n in names), {'name': 'TOY', 'children': [0, 1, 2, 3, 4]}], 'animations': [walk, idle], 'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': 0}]}, b)


class Stride(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.mkdtemp(); cls.model, cls.clip = os.path.join(cls.dir, 'toy.glb'), os.path.join(cls.dir, 'clip.glb'); built(cls.model, cls.clip); cls.g = cls.made(WALK)

    @classmethod
    def run_tool(cls, key, walk, name):
        return subprocess.run([sys.executable, os.path.join(HERE, 'glb_stride.py'), cls.model, cls.clip, key, json.dumps(walk), '--out', os.path.join(cls.dir, name)], capture_output=True, text=True)

    @classmethod
    def made(cls, walk, name='out.glb'):
        r = cls.run_tool('toy', walk, name)
        if r.returncode: raise RuntimeError(r.stderr)
        cls.said = json.loads(r.stdout); return Glb(os.path.join(cls.dir, name))

    def track(self, g, clip, node, path):
        a = next(a for a in g.json['animations'] if a['name'] == clip)
        s = [a['samplers'][c['sampler']] for c in a['channels'] if g.nodes[c['target']['node']]['name'] == node and c['target']['path'] == path]
        self.assertEqual(len(s), 1, f'{node} {path}'); return g.accessor(s[0]['input']), g.accessor(s[0]['output'])

    def foot(self, g, leg, f):
        """The middle of the foot under the hull at key f."""
        return self.track(g, 'toy.walk', leg, 'translation')[1][f] + rot(self.track(g, 'toy.walk', leg, 'rotation')[1][f]) @ np.array(FEET[leg])

    def test_a_standing_foot_goes_straight_back_at_one_speed_on_the_ground(self):
        for leg, phase in WALK['legs'].items():
            stand = [self.foot(self.g, leg, (int(phase * N) + i) % N) for i in range(N // 2)]; rest = np.array(HIPS[leg]) + FEET[leg]
            steps = np.diff([p[0] for p in stand]); self.assertTrue(np.allclose(steps, -0.6 / 12, atol=0.002), (leg, steps))   # the stride of 0.6 over half of 24 keys
            for p in stand: self.assertAlmostEqual(p[1], rest[1], delta=0.012, msg=leg); self.assertAlmostEqual(p[2], 0, delta=0.012, msg=leg)
            self.assertAlmostEqual(stand[0][0] - rest[0], 0.3, delta=0.01)

    def test_a_lifted_foot_goes_forward(self):
        for leg, phase in WALK['legs'].items():
            swing = [self.foot(self.g, leg, (int(phase * N) + N // 2 + i) % N) for i in range(N // 2 + 1)]
            self.assertAlmostEqual(max(p[2] for p in swing), 0.25, delta=0.02, msg=leg)
            for a, b in zip(swing, swing[1:]):
                if min(a[2], b[2]) > 0.05: self.assertGreater(b[0], a[0], leg)
            self.assertAlmostEqual(swing[-1][0] - swing[0][0], 0.6, delta=0.01)

    def test_the_clip_loops_and_says_its_speed(self):
        self.made(WALK)
        for leg in FEET:
            for path in ('rotation', 'translation'):
                _, v = self.track(self.g, 'toy.walk', leg, path); self.assertEqual(len(v), N + 1); self.assertTrue(np.allclose(v[0], v[-1]))
        self.assertAlmostEqual(self.said['metresPerSecond'], 2.4)   # 0.6 in half of 0.5 s

    def test_the_other_clip_stays_and_a_part_that_turns_in_the_walk_keeps_pace_with_the_new_cycle(self):
        before = Glb(self.clip); self.assertEqual([a['name'] for a in self.g.json['animations']], ['toy.walk', 'toy.idle'])
        for clip, last in (('toy.idle', 6), ('toy.walk', 0.5)):
            t, v = self.track(self.g, clip, 'LENS', 'rotation'); self.assertAlmostEqual(float(t.max()), last, places=5); self.assertTrue(np.allclose(v, self.track(before, clip, 'LENS', 'rotation')[1]))

    def test_the_hull_bobs_when_asked_and_the_feet_stay_down(self):
        g = self.made({**WALK, 'sink': 0.05, 'bob': 0.03}, 'bob.glb'); z = self.track(g, 'toy.walk', 'HULL', 'translation')[1][:, 2]
        self.assertLess(float(z.min()), -0.05); self.assertGreater(float(z.max() - z.min()), 0.02); self.assertLessEqual(float(z.max()), 0)
        for i in range(N // 2): self.assertAlmostEqual(self.foot(g, 'LEG_1', i)[2] + z[i], 0, delta=0.012)

    def test_a_clip_file_without_the_walk_is_refused(self):
        self.assertNotEqual(self.run_tool('other', WALK, 'no.glb').returncode, 0); self.assertFalse(os.path.exists(os.path.join(self.dir, 'no.glb')))


class Settings(unittest.TestCase):
    def test_every_listed_walk_names_its_legs_and_steps_slower_than_the_engines_limit(self):
        with open(os.path.join(HERE, 'whole-leg-walks.json')) as f: units = {k: v for k, v in json.load(f).items() if k != 'about'}
        self.assertEqual(sorted(units), ['audit', 'herald', 'mite', 'spindle', 'tick', 'tote', 'venom-tick', 'writ'])
        for k, w in units.items():
            self.assertGreaterEqual(len(w['legs']), 4, k); self.assertTrue(0.5 <= w['duty'] <= 0.7, k); self.assertLess(1 / w['seconds'], 4, k)   # stateLogic.ts WALK_CYCLES_PER_SECOND_MAX


if __name__ == '__main__': unittest.main()
