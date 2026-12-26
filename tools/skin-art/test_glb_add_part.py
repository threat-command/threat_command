"""glb_add_part.py: an authored part merged into a built glb under <NAME>_MESH.
Run: python3 -m unittest tools/skin-art/test_glb_add_part.py"""
import json, os, struct, sys, tempfile, unittest
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from glbread import Glb
import glb_add_part


def make_glb(path, nodes, verts, with_image=False, root_rot=None):
    """A glb with one triangle mesh on the node named 'MESHNODE' (nodes: list of dicts, index of the mesh node given by name)."""
    pos = np.array(verts, np.float32).tobytes(); idx = np.array([0, 1, 2], np.uint16).tobytes() + b'\0\0'
    b = pos + idx; bvs = [{'buffer': 0, 'byteOffset': 0, 'byteLength': len(pos)}, {'buffer': 0, 'byteOffset': len(pos), 'byteLength': 6}]
    j = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': nodes,
         'meshes': [{'primitives': [{'attributes': {'POSITION': 0}, 'indices': 1, 'material': 0}]}],
         'materials': [{'name': 'm', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}}}],
         'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': 3, 'type': 'VEC3', 'min': [0, 0, 0], 'max': [1, 1, 1]},
                       {'bufferView': 1, 'componentType': 5123, 'count': 3, 'type': 'SCALAR'}],
         'bufferViews': bvs, 'buffers': [{'byteLength': len(b)}]}
    png = b'\x89PNG-fake'
    j['bufferViews'].append({'buffer': 0, 'byteOffset': len(b), 'byteLength': len(png)}); b += png
    j['buffers'][0]['byteLength'] = len(b)
    j['images'] = [{'bufferView': 2, 'mimeType': 'image/png'}]; j['textures'] = [{'source': 0}]
    glb_add_part.write(path, j, bytearray(b))


class AddPart(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.target = os.path.join(self.tmp, 'crate.glb'); self.part = os.path.join(self.tmp, 'chute.glb')
        # root turned -90 degrees about X (Blender's Z up to glTF's Y up), as the build's output is; the hull and its triangle below it
        make_glb(self.target, [{'name': 'ROOT', 'children': [1], 'rotation': [-0.70710678, 0, 0, 0.70710678]}, {'name': 'HULL', 'mesh': 0}],
                 [[0, 0, 0], [1, 0, 0], [0, 1, 0]])
        make_glb(self.part, [{'name': 'chute', 'mesh': 0}], [[0, 5, 0], [1, 5, 0], [0, 6, 0]])   # authored in the final frame: 5 m up

    def test_part_added_under_parent_in_the_final_frame(self):
        glb_add_part.add_part(self.target, self.part, 'CHUTE')
        g = Glb(self.target)
        self.assertTrue(g.has('CHUTE_MESH'))
        node = g.node('CHUTE_MESH'); self.assertEqual(g.parent[node], g.node('HULL'))
        self.assertIn('mesh', g.nodes[node])   # the engine hides by the mesh node's own name
        P, T, U, m = g.mesh(node)
        world = g.world(node) @ np.append(P[0], 1)
        np.testing.assert_allclose(world[:3], [0, 5, 0], atol=1e-5)   # still 5 m up in the world, though the hull is turned
        self.assertEqual(len(T), 1)
        # the original hull untouched
        P0, _, _, _ = g.mesh(g.node('HULL')); np.testing.assert_allclose(P0[1], [1, 0, 0])

    def test_texture_and_material_come_along(self):
        glb_add_part.add_part(self.target, self.part, 'CHUTE')
        g = Glb(self.target); j = g.json
        self.assertEqual(len(j['materials']), 2); self.assertEqual(len(j['images']), 2)
        mat = j['materials'][j['meshes'][1]['primitives'][0]['material']]
        tex = j['textures'][mat['pbrMetallicRoughness']['baseColorTexture']['index']]
        self.assertEqual(tex['source'], 1)
        bv = j['bufferViews'][j['images'][1]['bufferView']]
        self.assertEqual(bytes(g.bin[bv['byteOffset']:bv['byteOffset'] + bv['byteLength']]), b'\x89PNG-fake')

    def test_refuses_a_second_merge(self):
        glb_add_part.add_part(self.target, self.part, 'CHUTE')
        with self.assertRaises(SystemExit): glb_add_part.add_part(self.target, self.part, 'CHUTE')


class AddSpinningPart(unittest.TestCase):
    """The Gnat's pusher propeller: a part with its origin on the axle gets the node pair of a rotor and turns in the idle clip."""
    AXLE = [-2.0, 1.5, 0.25]   # in the glTF frame (Y up): 2 m behind, 1.5 m up, 0.25 m to the right, so (-2, -0.25, 1.5) in the unit's own

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.target = os.path.join(self.tmp, 'gnat.glb'); self.part = os.path.join(self.tmp, 'pusher.glb'); self.anims = os.path.join(self.tmp, 'clips.glb')
        up = [-0.70710678, 0, 0, 0.70710678]
        make_glb(self.target, [{'name': 'GNAT', 'children': [1], 'rotation': up}, {'name': 'HULL', 'mesh': 0}], [[0, 0, 0], [1, 0, 0], [0, 1, 0]])
        make_glb(self.part, [{'name': 'PROP', 'mesh': 0, 'translation': self.AXLE}], [[0, 0, 0], [0, 0.5, 0], [0, 0, 0.5]])
        nodes = [{'name': 'GNAT', 'children': [1], 'rotation': up}, {'name': 'ROTOR01'}]
        b = np.array([1 / 30, 1], np.float32).tobytes() + np.array([[0, 0, 0, 1]] * 2, np.float32).tobytes()
        glb_add_part.write(self.anims, {
            'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': nodes, 'buffers': [{}],
            'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': 8}, {'buffer': 0, 'byteOffset': 8, 'byteLength': 32}],
            'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': 2, 'type': 'SCALAR', 'min': [1 / 30], 'max': [1]},
                          {'bufferView': 1, 'componentType': 5126, 'count': 2, 'type': 'VEC4'}],
            'animations': [{'name': 'gnat.idle', 'samplers': [{'input': 0, 'output': 1}], 'channels': [{'sampler': 0, 'target': {'node': 1, 'path': 'rotation'}}]}]}, bytearray(b))

    def node(self, path, name):
        g = Glb(path); i = next(i for i, n in enumerate(g.nodes) if n.get('name') == name); return g, i

    def test_the_mesh_hangs_from_an_axle_node(self):
        glb_add_part.add_part(self.target, self.part, 'ROTOR02', spin='x')
        g, axle = self.node(self.target, 'ROTOR02'); _, mesh = self.node(self.target, 'ROTOR02_MESH')
        self.assertEqual(g.nodes[g.parent[axle]]['name'], 'HULL'); self.assertEqual(g.parent[mesh], axle)
        np.testing.assert_allclose(g.nodes[axle]['translation'], [-2, -0.25, 1.5], atol=1e-6)
        self.assertNotIn('rotation', g.nodes[axle])
        np.testing.assert_allclose((g.world(mesh) @ [0, 0.5, 0, 1])[:3], [-2, 2.0, 0.25], atol=1e-6)   # still where it was drawn

    def test_it_turns_about_the_axle_in_the_idle_clip(self):
        glb_add_part.add_part(self.target, self.part, 'ROTOR02', spin='x')
        glb_add_part.add_spin(self.anims, self.target, 'ROTOR02', 'x', 'gnat.idle', 4)
        g, axle = self.node(self.anims, 'ROTOR02'); an = g.json['animations'][0]
        self.assertEqual([(g.nodes[c['target']['node']]['name'], c['target']['path']) for c in an['channels']], [('ROTOR01', 'rotation'), ('ROTOR02', 'rotation')])
        np.testing.assert_allclose(g.nodes[axle]['translation'], [-2, -0.25, 1.5], atol=1e-6)
        sm = an['samplers'][an['channels'][1]['sampler']]; t = g.accessor(sm['input']).ravel(); q = g.accessor(sm['output'])
        np.testing.assert_allclose([t[0], t[-1]], [1 / 30, 31 / 30], atol=1e-6)   # the length of a rotor's clip
        np.testing.assert_allclose(q[1], [np.sin(np.radians(24)), 0, 0, np.cos(np.radians(24))], atol=1e-6)   # 48 degrees a frame: four turns in 30
        self.assertGreater(abs(float(q[0] @ q[-1])), 0.999999)   # it loops

    def test_refuses_what_it_cannot_turn(self):
        glb_add_part.add_part(self.target, self.part, 'ROTOR02', spin='x')
        with self.assertRaises(SystemExit): glb_add_part.add_spin(self.anims, self.target, 'ROTOR02', 'x', 'gnat.walk')
        with self.assertRaises(SystemExit): glb_add_part.add_spin(self.anims, self.target, 'ROTOR02', 'x', 'gnat.idle', 1.5)
        with self.assertRaises(SystemExit): glb_add_part.add_part(self.target, self.part, 'ROTOR02', spin='x')


def quat(axis, deg):
    h = np.radians(deg) / 2; a = np.array(axis, float) / np.linalg.norm(axis)
    return [*(a * np.sin(h)), float(np.cos(h))]


def make_rigged(path, bind_spine_deg=None):
    """A soldier the way bl_unit.py exports one: a root turned to Y up, a scaled armature holding a skinned body and a two-bone chain, the
    inverse bind matrices taken at rest. The body is one triangle skinned to the root bone. bind_spine_deg: the inverse bind matrices are
    taken with Spine02 bent that far instead, so the file's pose is not the bind pose."""
    nodes = [{'name': 'ROOT', 'children': [1], 'rotation': [-0.70710678, 0, 0, 0.70710678]},
             {'name': 'Armature', 'children': [2, 3], 'scale': [3, 3, 3], 'translation': [0.1, 0, 0]},
             {'name': 'HULL', 'mesh': 0, 'skin': 0},
             {'name': 'Hip', 'children': [4], 'translation': [0, 0.5, 0]},
             {'name': 'Spine02', 'translation': [0, 0.3, 0.02], 'rotation': quat([1, 0, 0], 10)}]
    j = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': nodes, 'materials': [{'name': 'body'}],
         'meshes': [{'primitives': [{'attributes': {'POSITION': 0, 'JOINTS_0': 1, 'WEIGHTS_0': 2}, 'material': 0}]}],
         'skins': [{'joints': [3, 4], 'inverseBindMatrices': 3}], 'buffers': [{}]}
    tmp = os.path.join(os.path.dirname(path), 'tmp-rig.glb')
    glb_add_part.write(tmp, dict(j, accessors=[], bufferViews=[]), bytearray())
    g = Glb(tmp); g.json = j; g.nodes = nodes; g.parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    file_pose = nodes[4]['rotation']
    if bind_spine_deg is not None: nodes[4]['rotation'] = quat([1, 0, 0], bind_spine_deg)
    ibm = np.concatenate([np.linalg.inv(g.world(3)).T.ravel(), np.linalg.inv(g.world(4)).T.ravel()]).astype(np.float32)
    nodes[4]['rotation'] = file_pose
    blobs = [np.array([[0, 0, 0], [0.1, 0, 0], [0, 0.1, 0]], np.float32).tobytes(), np.zeros((3, 4), np.uint8).tobytes(),
             np.tile(np.array([1, 0, 0, 0], np.float32), 3).tobytes(), ibm.tobytes()]
    b = bytearray(); bvs = []
    for blob in blobs: bvs.append({'buffer': 0, 'byteOffset': len(b), 'byteLength': len(blob)}); b += blob
    j['bufferViews'] = bvs
    j['accessors'] = [{'bufferView': 0, 'componentType': 5126, 'count': 3, 'type': 'VEC3', 'min': [0, 0, 0], 'max': [0.1, 0.1, 0]},
                      {'bufferView': 1, 'componentType': 5121, 'count': 3, 'type': 'VEC4'},
                      {'bufferView': 2, 'componentType': 5126, 'count': 3, 'type': 'VEC4'},
                      {'bufferView': 3, 'componentType': 5126, 'count': 2, 'type': 'MAT4'}]
    glb_add_part.write(path, j, b)


def make_pack(path):
    """The part as bl_jetpack.py exports it: a triangle behind the chest and a nozzle empty under it, in the model's rest-pose world (Y up)."""
    nodes = [{'name': 'PACK', 'mesh': 0}, {'name': 'NOZZLE01', 'translation': [-0.6, 4.0, 0.2], 'rotation': quat([0, 0, 1], -90)}]
    pos = np.array([[-0.6, 5.0, 0.0], [-0.6, 5.5, 0.0], [-0.6, 5.0, 0.3]], np.float32).tobytes()
    nrm = np.array([[-1, 0, 0]] * 3, np.float32).tobytes()
    j = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0, 1]}], 'nodes': nodes, 'materials': [{'name': 'pack'}],
         'meshes': [{'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1}, 'material': 0}]}],
         'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': 3, 'type': 'VEC3', 'min': [-0.6, 5, 0], 'max': [-0.6, 5.5, 0.3]},
                       {'bufferView': 1, 'componentType': 5126, 'count': 3, 'type': 'VEC3'}],
         'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': 36}, {'buffer': 0, 'byteOffset': 36, 'byteLength': 36}], 'buffers': [{}]}
    glb_add_part.write(path, j, bytearray(pos + nrm))


def skinned(g, node, joint_world):
    """The node's mesh as the engine draws it: each vertex through its joint's world matrix and inverse bind matrix."""
    sk = g.json['skins'][g.nodes[node]['skin']]; ibm = g.accessor(sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    prim = g.json['meshes'][g.nodes[node]['mesh']]['primitives'][0]
    P = g.accessor(prim['attributes']['POSITION']).astype(float); J = g.accessor(prim['attributes']['JOINTS_0']); W = g.accessor(prim['attributes']['WEIGHTS_0'])
    out = []
    for p, js, ws in zip(P, J, W):
        out.append(sum(w * (joint_world(sk['joints'][jj]) @ ibm[jj] @ np.append(p, 1))[:3] for jj, w in zip(js, ws) if w))
    return np.array(out), J, W


class AddPartOnBone(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.target = os.path.join(self.tmp, 'nomad.glb'); self.part = os.path.join(self.tmp, 'pack.glb')
        make_rigged(self.target); make_pack(self.part)

    def test_skinned_wholly_to_the_bone_and_in_place_at_rest(self):
        glb_add_part.add_part(self.target, self.part, 'PACK', bone='Spine02')
        g = Glb(self.target); n = g.node('PACK_MESH')
        self.assertEqual(g.nodes[n]['skin'], 0)
        self.assertEqual(g.parent[n], g.node('Armature'))   # beside the skinned body, as the weapon is
        P, J, W = skinned(g, n, g.world)
        np.testing.assert_allclose(P, [[-0.6, 5.0, 0.0], [-0.6, 5.5, 0.0], [-0.6, 5.0, 0.3]], atol=1e-5)
        self.assertTrue((J[:, 0] == 1).all()); np.testing.assert_allclose(W, [[1, 0, 0, 0]] * 3)

    def test_in_place_at_rest_when_the_file_pose_is_not_the_bind_pose(self):
        make_rigged(self.target, bind_spine_deg=35)
        glb_add_part.add_part(self.target, self.part, 'PACK', bone='Spine02')
        g = Glb(self.target)
        P, _, _ = skinned(g, g.node('PACK_MESH'), g.world)
        np.testing.assert_allclose(P, [[-0.6, 5.0, 0.0], [-0.6, 5.5, 0.0], [-0.6, 5.0, 0.3]], atol=1e-5)

    def test_follows_the_bone_when_a_clip_moves_it(self):
        glb_add_part.add_part(self.target, self.part, 'PACK', bone='Spine02')
        g = Glb(self.target); n = g.node('PACK_MESH'); sp = g.node('Spine02')
        rest = g.world(sp)
        g.nodes[sp]['rotation'] = quat([1, 0, 0], 40); g.nodes[sp]['translation'] = [0, 0.35, 0.1]   # a clip bends the spine
        moved, _, _ = skinned(g, n, g.world)
        want = (g.world(sp) @ np.linalg.inv(rest) @ np.c_[[[-0.6, 5.0, 0.0], [-0.6, 5.5, 0.0], [-0.6, 5.0, 0.3]], np.ones(3)].T).T[:, :3]
        np.testing.assert_allclose(moved, want, atol=1e-5)
        self.assertGreater(np.abs(moved - [[-0.6, 5.0, 0.0], [-0.6, 5.5, 0.0], [-0.6, 5.0, 0.3]]).max(), 0.05)   # it did move
        # the nozzle rides on the bone too, and keeps its +X along the exhaust (straight down at rest)
        nz = g.node('NOZZLE01'); self.assertEqual(g.parent[nz], sp)
        g.nodes[sp]['rotation'] = quat([1, 0, 0], 10); g.nodes[sp]['translation'] = [0, 0.3, 0.02]
        w = g.world(nz); np.testing.assert_allclose(w[:3, 3], [-0.6, 4.0, 0.2], atol=1e-5)
        np.testing.assert_allclose(w[:3, 0] / np.linalg.norm(w[:3, 0]), [0, -1, 0], atol=1e-5)

    def test_normals_point_the_same_way_in_bind_space(self):
        glb_add_part.add_part(self.target, self.part, 'PACK', bone='Spine02')
        g = Glb(self.target); n = g.node('PACK_MESH'); sk = g.json['skins'][0]
        prim = g.json['meshes'][g.nodes[n]['mesh']]['primitives'][0]
        N = g.accessor(prim['attributes']['NORMAL']).astype(float)
        ibm = g.accessor(sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)[1]
        R = (g.world(g.node('Spine02')) @ ibm)[:3, :3]
        for v in N: d = R @ v; np.testing.assert_allclose(d / np.linalg.norm(d), [-1, 0, 0], atol=1e-5)

    def test_refuses_a_bone_that_is_not_a_joint_and_a_taken_nozzle_name(self):
        with self.assertRaises(SystemExit): glb_add_part.add_part(self.target, self.part, 'PACK', bone='HULL')
        glb_add_part.add_part(self.target, self.part, 'PACK', bone='Spine02')
        with self.assertRaises(SystemExit): glb_add_part.add_part(self.target, self.part, 'PACK2', bone='Spine02')   # NOZZLE01 is there


class TrsOnly(unittest.TestCase):
    """The content tooling (glbClip.ts) refuses a node with a glTF `matrix`: every node the tool writes must be translation/rotation/scale."""
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.target = os.path.join(self.tmp, 'nomad.glb'); self.part = os.path.join(self.tmp, 'pack.glb')
        make_rigged(self.target); make_pack(self.part)

    def no_matrix(self, path):
        j, _ = glb_add_part.read(path)
        self.assertEqual([n['name'] for n in j['nodes'] if 'matrix' in n], [])

    def test_bone_mode_writes_no_matrix_and_keeps_the_world_placement(self):
        glb_add_part.add_part(self.target, self.part, 'PACK', bone='Spine02')
        self.no_matrix(self.target)
        g = Glb(self.target)
        for name, at in (('NOZZLE01', [-0.6, 4.0, 0.2]),):
            np.testing.assert_allclose(g.world(g.node(name))[:3, 3], at, atol=1e-5)
        w = g.world(g.node('NOZZLE01')); np.testing.assert_allclose(w[:3, 0] / np.linalg.norm(w[:3, 0]), [0, -1, 0], atol=1e-5)

    def test_parent_mode_writes_no_matrix_for_one_mesh_and_for_a_holder(self):
        make_glb(self.target, [{'name': 'ROOT', 'children': [1], 'rotation': [-0.70710678, 0, 0, 0.70710678]}, {'name': 'HULL', 'mesh': 0}],
                 [[0, 0, 0], [1, 0, 0], [0, 1, 0]])
        glb_add_part.add_part(self.target, self.part, 'PACK')   # two scene roots: the holder path
        self.no_matrix(self.target)
        g = Glb(self.target)
        np.testing.assert_allclose(g.world(g.node('NOZZLE01'))[:3, 3], [-0.6, 4.0, 0.2], atol=1e-5)

    def test_a_part_node_that_arrives_with_a_matrix_is_decomposed(self):
        j, b = glb_add_part.read(self.part)
        j['nodes'][1] = {'name': 'NOZZLE01', 'matrix': glb_add_part.flat([[1, 0, 0, -0.6], [0, 0, -2, 4.0], [0, 1, 0, 0.2], [0, 0, 0, 1]])}
        glb_add_part.write(self.part, j, b)
        glb_add_part.add_part(self.target, self.part, 'PACK', bone='Spine02')
        self.no_matrix(self.target)
        np.testing.assert_allclose(Glb(self.target).world(Glb(self.target).node('NOZZLE01'))[:3, 3], [-0.6, 4.0, 0.2], atol=1e-5)

    def test_decompose_round_trips_axis_scale_mirror_and_any_rotation(self):
        for q in (quat([1, 2, 3], 40), quat([1, 0, 0], 180), quat([0, 1, 0], 170), quat([0, 0, 1], -175), [0, 0, 0, 1]):
            for sc in ([1, 1, 1], [2, 2, 2], [1, 3, 0.5], [-1, 1, 1]):
                m = glb_add_part.local({'translation': [1, -2, 3], 'rotation': q, 'scale': sc})
                n = {}; glb_add_part.set_local(n, m)
                self.assertEqual(sorted(n), ['rotation', 'scale', 'translation'])
                np.testing.assert_allclose(glb_add_part.local(n), m, atol=1e-6)

    def test_shear_is_refused(self):
        with self.assertRaises(AssertionError): glb_add_part.decompose([[1, 1, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]])


if __name__ == '__main__':
    unittest.main()
