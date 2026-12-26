"""glb_walk.py: a built walker with legs cut at the joints gets a walk whose feet stay where they stand.
Run: python3 -m unittest tools/skin-art/test_glb_walk.py"""
import json, os, re, subprocess, sys, tempfile, unittest
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from glb_add_part import write
from glbread import Glb

WALK = {'legs': [{'chain': [f'LEG_{n}_THIGH', f'LEG_{n}_KNEE', f'LEG_{n}_SHIN', f'LEG_{n}'], 'phase': p} for n, p in ((1, 0), (2, 0.5))],
        'seconds': 1.0, 'frames': 20, 'duty': 0.6, 'stride': 0.6, 'lift': 0.2, 'sink': 0.1, 'bob': 0.03, 'sway': 0.05, 'roll': 2, 'toeOff': 10}
ENGINE_FOOT = re.compile(r'^(LEG[_\d]*|[LR]_(Foot|ToeBase))$', re.I)   # apps/game/src/render/stateLogic.ts isFootNode


def built(path):
    """A walker as bl_unit.py builds it: group nodes with their mesh as a child <group>_MESH, the leg's joints at hip, knee, hock and ankle."""
    b = bytearray(); views, acc, meshes = [], [], []; nodes = [{'name': 'TOY', 'rotation': [-0.5, -0.5, -0.5, 0.5], 'children': [1]}, {'name': 'HULL', 'children': []}]
    def add(a, kind, comp): views.append({'buffer': 0, 'byteOffset': len(b), 'byteLength': a.nbytes}); b.extend(a.tobytes()); acc.append({'bufferView': len(views) - 1, 'componentType': comp, 'count': len(a) if kind == 'VEC3' else a.size, 'type': kind}); return len(acc) - 1
    def group(name, up, at, pts):
        meshes.append({'primitives': [{'attributes': {'POSITION': add(np.array(pts, np.float32), 'VEC3', 5126)}, 'indices': add(np.array([0, 1, 2, 0, 2, 3], np.uint32), 'SCALAR', 5125)}]})
        nodes.append({'name': name, 'translation': list(at), 'children': [len(nodes) + 1]}); nodes[up]['children'].append(len(nodes) - 1); nodes.append({'name': f'{name}_MESH', 'mesh': len(meshes) - 1}); return len(nodes) - 2
    flat = lambda x, y, z: [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]]
    for n, side in ((1, 1), (2, -1)):
        t = group(f'LEG_{n}_THIGH', 1, (0, 0.5 * side, 2), flat(0.1, 0.1, 0)); k = group(f'LEG_{n}_KNEE', t, (0.4, 0, -0.6), flat(0.1, 0.1, 0))
        s = group(f'LEG_{n}_SHIN', k, (-0.5, 0, -0.5), flat(0.1, 0.1, 0)); group(f'LEG_{n}', s, (0.2, 0, -0.7), flat(0.3, 0.2, -0.2))
    last = len(nodes) - 1; nodes = [{**n, **({'children': [last - c for c in n['children']]} if 'children' in n else {})} for n in reversed(nodes)]   # Blender writes a child before its parent
    write(path, {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [last]}], 'nodes': nodes, 'meshes': meshes, 'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': 0}]}, b)


def rot(q): x, y, z, w = q; return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


class Walk(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        d = tempfile.mkdtemp(); cls.model, cls.clip = os.path.join(d, 'toy.glb'), os.path.join(d, 'clip.glb'); built(cls.model)
        r = subprocess.run([sys.executable, os.path.join(HERE, 'glb_walk.py'), cls.model, cls.clip, 'toy', json.dumps(WALK)], capture_output=True, text=True)
        if r.returncode: raise RuntimeError(r.stderr)
        cls.said = r.stdout; cls.g = Glb(cls.clip); cls.at = {n['name']: i for i, n in enumerate(cls.g.nodes)}; a = cls.g.json['animations'][0]
        cls.tracks = {(cls.g.nodes[c['target']['node']]['name'], c['target']['path']): cls.g.accessor(a['samplers'][c['sampler']]['output']) for c in a['channels']}

    def ankle(self, n, f):
        """The foot node's place and turn under the root at frame f."""
        path = []; i = self.at[f'LEG_{n}']
        while self.g.nodes[i]['name'] != 'TOY': path.append(i); i = self.g.parent[i]
        R, t = np.eye(3), np.zeros(3)
        for i in reversed(path):
            e = self.g.nodes[i]; tr, q = self.tracks.get((e['name'], 'translation')), self.tracks.get((e['name'], 'rotation'))
            t = t + R @ np.array(tr[f] if tr is not None else e.get('translation', [0, 0, 0]), float); R = R @ rot(q[f] if q is not None else e.get('rotation', [0, 0, 0, 1]))
        return t, R

    def test_the_clip_has_the_games_name_and_the_models_nodes_without_meshes(self):
        self.assertIn('toy.walk', self.said); self.assertEqual(self.g.json['animations'][0]['name'], 'toy.walk'); self.assertNotIn('meshes', self.g.json)
        self.assertEqual({n for n in self.at if ENGINE_FOOT.match(n)}, {'LEG_1', 'LEG_2'}); self.assertFalse([n for n in self.at if n.endswith('_MESH')])
        for name in ('LEG_1_THIGH', 'LEG_2'): self.assertTrue(np.allclose(self.g.nodes[self.at[name]]['translation'], Glb(self.model).nodes[Glb(self.model).node(name)]['translation']))

    def test_a_standing_foot_stays_flat_on_the_ground_and_goes_back_at_one_speed(self):
        for n, first in ((1, 0), (2, 10)):
            stand = [self.ankle(n, (first + i) % 20) for i in range(12)]; x = np.array([t[0] for t, _ in stand])
            for t, R in stand: self.assertAlmostEqual(t[2], 0.2, 4); self.assertTrue(np.allclose(R, np.eye(3), atol=1e-4))
            self.assertTrue(np.allclose(np.diff(x), -0.6 / 12, atol=1e-4)); self.assertGreater(self.ankle(n, (first + 16) % 20)[0][2], 0.35)   # and the other part of the cycle it is up


if __name__ == '__main__': unittest.main()
