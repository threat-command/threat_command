"""glb_hold.py on a small made-up soldier: a rig whose hand joints lie at the elbows and whose pack is skinned to the head, as the generator made the
Stoker's. Afterwards both palms are on the weapon in every frame, the pack keeps its shape, and the soles stand on the ground.
Run: python3 -m unittest tools/skin-art/test_glb_hold.py"""
import json, os, struct, sys, tempfile, unittest
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import glb_hold as hold, glbread

# joint: (parent, place in the body's frame: x forward, y left, z up)
JOINTS = {'Hip': (None, (0, 0, .5)), 'Pelvis': ('Hip', (0, 0, .5)), 'Waist': ('Hip', (0, 0, .56)), 'Spine01': ('Waist', (0, 0, .63)), 'Spine02': ('Spine01', (0, 0, .7)),
          'NeckTwist01': ('Spine02', (0, 0, .8)), 'NeckTwist02': ('NeckTwist01', (0, 0, .82)), 'Head': ('NeckTwist02', (0, 0, .86))}
for s, m in (('L', 1), ('R', -1)):
    JOINTS.update({f'{s}_Clavicle': ('Spine02', (0, m * .03, .74)), f'{s}_Upperarm': (f'{s}_Clavicle', (0, m * .13, .74)), f'{s}_Forearm': (f'{s}_Upperarm', (0, m * .19, .68)), f'{s}_Hand': (f'{s}_Forearm', (0, m * .25, .6)),
                   f'{s}_Mid1': (f'{s}_Hand', (0, m * .25, .6)), f'{s}_Mid2': (f'{s}_Mid1', (0, m * .25, .6)), f'{s}_Foot': ('Hip', (0, m * .1, .05))})
# point: (joint the generator skinned it to, place)
POINTS = {'pack low': ('L_Hand', (-.15, 0, .5)), 'pack high': ('Head', (-.15, 0, .9)), 'left forearm': ('L_Hand', (.07, .28, .535)), 'left palm': ('L_Hand', (.13, .335, .455)), 'right palm': ('R_Hand', (.13, -.335, .455)),
          'left sole': ('L_Foot', (0, .1, 0)), 'right sole': ('R_Foot', (0, -.1, 0)), 'belly': ('Waist', (.1, 0, .56))}
SPEC = {'arm': {'shoulder': [0, .13, .72], 'elbow': [0, .25, .59], 'wrist': [.1, .32, .49], 'knuckle': [.14, .345, .44], 'finger': [.15, .35, .42], 'palm': [.13, .335, .455], 'out': [0, -.87, -.5],
                'zone': {'z': .68, 'x': -.05, 'arm': [.17, .68, .254, .44], 'trunk': [.082, .672, .291, .44], 'waist': .56}},
        'neck': [0, 0, .8], 'rigid': [{'bone': 'Spine02', 'box': {'x': [-.3, -.1]}}], 'curl': [60, 40],
        'weapon': {'len': .6, 'muzzle': [0, 1, 0], 'up': [0, 0, 1], 'grip': [0, -.35, -.07], 'grip_up': [0, 0, 1], 'grip_side': .03, 'support': [0, -.1, 0], 'support_drop': .02},
        'clips': {'walk': {'grip': [.1, -.12, -.2], 'yaw': 10, 'pitch': -10, 'chest': -25}, 'shoot': {'grip': [.1, -.12, -.2], 'yaw': 30, 'pitch': 0, 'stand': {'yaw': -30, 'seconds': 1.5, 'shake': .005}}}}


def soldier(path, sink=.04):
    """Writes the rig, one triangle strip over POINTS, and a clip `walk` that sways the spine, nods the head hard and sinks 0.04 into the ground."""
    names = list(JOINTS); G = hold.GLTF[:3, :3]; at = {n: G @ np.array(p) for n, (_, p) in JOINTS.items()}; blob = bytearray(); j = {'asset': {'version': '2.0'}, 'bufferViews': [], 'accessors': []}
    def add(a, kind, ctype): j['bufferViews'].append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': a.nbytes}); blob.extend(a.tobytes()); j['accessors'].append({'bufferView': len(j['bufferViews']) - 1, 'componentType': ctype, 'count': len(a), 'type': kind}); return len(j['accessors']) - 1
    P = np.array([G @ np.array(p) for _, p in POINTS.values()], np.float32); J = np.zeros((len(P), 4), np.uint8); J[:, 0] = [names.index(b) for b, _ in POINTS.values()]; W = np.zeros((len(P), 4), np.float32); W[:, 0] = 1
    prim = {'attributes': {'POSITION': add(P, 'VEC3', 5126), 'JOINTS_0': add(J, 'VEC4', 5121), 'WEIGHTS_0': add(W, 'VEC4', 5126)}, 'indices': add(np.array([[k, k + 1, k + 2] for k in range(len(P) - 2)], np.uint32).reshape(-1), 'SCALAR', 5125)}
    j['nodes'] = [{'name': n, 'translation': (at[n] - (at[p] if p else 0)).tolist()} for n, (p, _) in JOINTS.items()]
    for i, n in enumerate(names):
        kids = [k for k, m in enumerate(names) if JOINTS[m][0] == n]
        if kids: j['nodes'][i]['children'] = kids
    j['skins'] = [{'joints': list(range(len(names))), 'inverseBindMatrices': add(np.stack([hold.place(np.eye(3), -at[n]).T for n in names]).astype(np.float32).reshape(-1, 16), 'MAT4', 5126)}]
    j['meshes'] = [{'primitives': [prim]}]; j['nodes'].append({'name': 'body', 'mesh': 0, 'skin': 0}); j['scenes'] = [{'nodes': [0, len(names)]}]
    T = np.arange(31, dtype=np.float32) / 30; t = add(T, 'SCALAR', 5126); a = {'name': 'walk', 'channels': [], 'samplers': []}
    def track(node, path, arr, kind): a['samplers'].append({'input': t, 'output': add(arr.astype(np.float32), kind, 5126)}); a['channels'].append({'sampler': len(a['samplers']) - 1, 'target': {'node': names.index(node), 'path': path}})
    def rock(axis, deg): return np.stack([hold.quat(G @ hold.turn(axis, deg * np.sin(2 * np.pi * x)) @ G.T) for x in T])
    track('Spine01', 'rotation', rock([1, 0, 0], 12), 'VEC4'); track('Head', 'rotation', rock([0, 1, 0], 50), 'VEC4')
    track('Hip', 'translation', np.stack([at['Hip'] - [0, sink, 0] for _ in T]), 'VEC3'); j['animations'] = [a]; j['buffers'] = [{'byteLength': len(blob)}]
    js = json.dumps(j).encode(); js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as f: f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(blob)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(blob), b'BIN\0')); f.write(blob)


class Hold(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.mkdtemp(); src, cls.out = os.path.join(tmp, 'in.glb'), os.path.join(tmp, 'out.glb'); soldier(src); cls.report = hold.hold(src, cls.out, SPEC)
        g = glbread.Glb(cls.out); cls.clip = hold.Clip(g); p = g.json['meshes'][0]['primitives'][0]['attributes']; cls.P = g.accessor(p['POSITION']).astype(float) @ hold.BODY[:3, :3].T
        cls.J, cls.W = g.accessor(p['JOINTS_0']).astype(int), g.accessor(p['WEIGHTS_0']).astype(float)
        with open(cls.out + '.weapon.json') as f: cls.held = json.load(f)

    def frames(self, name):
        """(joint transforms, {point: where the skin puts it}) for every frame of a clip of the written file."""
        for t in self.clip.times(name):
            S = self.clip.pose(name, t); A = np.stack([S[n] for n in self.clip.names]); H = np.c_[self.P, np.ones(len(self.P))]
            yield S, dict(zip(POINTS, np.einsum('vk,vkij,vj->vi', self.W, A[self.J][:, :, :3], H)))

    def test_both_palms_stay_on_the_weapon_in_every_frame(self):
        M = np.array(self.held['matrix']); self.assertEqual(self.held['bone'], 'R_Hand'); n = 0
        for clip in ('walk', 'shoot'):
            for S, p in self.frames(clip):
                on = lambda q: hold.at(S['R_Hand'] @ M, q); n += 1   # a point of the weapon file, where the hand carries it
                self.assertAlmostEqual(np.linalg.norm(p['right palm'] - on([0, -.35, -.07])), .03, delta=.002)
                line = on([0, .5, 0]) - on([0, -.35, 0]); line /= np.linalg.norm(line); off = p['left palm'] - on([0, -.1, 0])   # it may slide along it to reach
                self.assertLess(np.linalg.norm(off - (off @ line) * line), .025); self.assertLess(abs(off @ line), .16)
        self.assertEqual(n, 31 + 46)

    def test_the_weapon_points_ahead_while_firing_with_the_body_turned(self):
        M = np.array(self.held['matrix'])
        for S, _ in self.frames('shoot'):
            d = hold.at(S['R_Hand'] @ M, [0, .5, 0]) - hold.at(S['R_Hand'] @ M, [0, -.5, 0]); self.assertGreater(d[0] / np.linalg.norm(d), .99)
            self.assertAlmostEqual(hold.heading(S['Hip'][:3, :3]), -30, delta=.1)

    def test_a_pack_skinned_to_the_head_and_a_hand_keeps_its_shape_on_the_back(self):
        want = np.linalg.norm(np.subtract(POINTS['pack high'][1], POINTS['pack low'][1])); nod = []
        for S, p in self.frames('walk'):
            self.assertAlmostEqual(np.linalg.norm(p['pack high'] - p['pack low']), want, places=4); np.testing.assert_allclose(p['pack high'], hold.at(S['Spine02'], POINTS['pack high'][1]), atol=1e-4)
            nod.append(S['Head'][0, 2])
        self.assertGreater(np.ptp(nod), .3)   # the head does nod, and before this the pack's top went with it

    def test_an_arm_bends_at_its_elbow_and_keeps_its_length(self):
        for S, p in self.frames('walk'):
            sh, el, wr = (hold.at(S[f'L_{b}'], SPEC['arm'][k]) for b, k in (('Upperarm', 'shoulder'), ('Forearm', 'elbow'), ('Hand', 'wrist')))
            self.assertAlmostEqual(np.linalg.norm(el - sh), np.linalg.norm(np.subtract(SPEC['arm']['elbow'], SPEC['arm']['shoulder'])), places=3)
            np.testing.assert_allclose(wr, hold.at(S['L_Forearm'], SPEC['arm']['wrist']), atol=2e-3)   # the hand has not come off the forearm
            np.testing.assert_allclose(p['left forearm'], hold.at(S['L_Forearm'], POINTS['left forearm'][1]), atol=2e-2)

    def test_a_shoulder_plate_goes_half_way_with_the_arm_in_one_piece(self):
        names = list(JOINTS); P = np.array([[0, .15, .76], [0, .2, .7], [0, .2, .55]]); J = np.zeros((3, 4), int); J[:, 0] = [names.index(b) for b in ('Head', 'L_Hand', 'L_Hand')]; W = np.eye(4)[[0, 0, 0]]
        plate = {'bone': 'L_Clavicle', 'with': {'bone': 'L_Upperarm', 'share': .4}, 'box': {'y': [.1, .25], 'z': [.65, .8]}}
        J2, W2 = hold.reweight(P, J, W, names, {**SPEC, 'rigid': [plate, *SPEC['rigid']]}); got = [{names[k]: round(float(w), 3) for k, w in zip(a, b) if w} for a, b in zip(J2, W2)]
        self.assertEqual(got[:2], [{'L_Clavicle': .6, 'L_Upperarm': .4}] * 2); self.assertNotIn('L_Clavicle', got[2])   # the sleeve below it is the arm's

    def test_a_falling_man_lies_on_the_ground_and_his_hose_goes_into_it(self):
        def lowest(**zone):
            tmp = tempfile.mkdtemp(); src, out = os.path.join(tmp, 'in.glb'), os.path.join(tmp, 'out.glb'); soldier(src, -.1)   # the clip leaves him hanging in the air
            hold.hold(src, out, {**SPEC, 'rigid': [{'bone': 'Hip', 'box': {'z': [-.1, .1]}, **zone}], 'clips': {'walk': {**SPEC['clips']['walk'], 'ground': 'frame'}}}); g = glbread.Glb(out); c = hold.Clip(g); z = []
            p = g.json['meshes'][0]['primitives'][0]['attributes']; J, W = g.accessor(p['JOINTS_0']).astype(int), g.accessor(p['WEIGHTS_0']).astype(float)
            for t in c.times('walk'): S = c.pose('walk', t); A = np.stack([S[n] for n in c.names]); z.append(np.einsum('vk,vkij,vj->vi', W, A[J][:, :, :3], np.c_[self.P, np.ones(len(self.P))])[:, 2])
            return np.array(z), [i for i, n in enumerate(POINTS) if 'sole' in n]
        z, soles = lowest(); np.testing.assert_allclose(z.min(1), 0, atol=5e-3); np.testing.assert_allclose(z[:, soles].min(1), 0, atol=5e-3)
        z, soles = lowest(limp=True); np.testing.assert_allclose(np.delete(z, soles, 1).min(1), 0, atol=2e-2); self.assertLess(z[:, soles].max(), -.2)   # the limp part holds nobody up

    def test_the_soles_stand_on_the_ground(self):
        for clip in ('walk', 'shoot'): self.assertAlmostEqual(np.mean([min(p['left sole'][2], p['right sole'][2]) for _, p in self.frames(clip)]), 0, delta=.005)


if __name__ == '__main__': unittest.main()
