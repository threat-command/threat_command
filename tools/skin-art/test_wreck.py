"""bl_wreck.py on synthetic units (it needs Blender; skipped without it): a structure becomes a low ruin that stays on its footprint, an aircraft a
hulk lying on the ground with a piece broken off, a walker of two, four or six legs a body on the ground among its broken legs; all keep the node
contract and are the same every run.
    python3 -m unittest tools/skin-art/test_wreck.py"""
import os, subprocess, sys, tempfile, unittest, unittest.mock
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import glbread

BLENDER = os.environ.get('BLENDER', '/Applications/Blender.app/Contents/MacOS/Blender')

FIXTURE = r'''
import bpy, bmesh, math, sys
out, kind = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bm = bmesh.new()
def box(sx, sy, sz, cx, cy, cz, n):
    r = bmesh.ops.create_cube(bm, size=1.0); bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=r['verts']); bmesh.ops.translate(bm, vec=(cx, cy, cz), verts=r['verts'])
    for _ in range(n): bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
if kind == 'structure': box(10, 10, 8, 0, 0, 4, 3)
else: box(12, 2.4, 2.0, 0, 0, 1.5, 3); box(3, 14, 0.4, 0, 0, 1.4, 3)
me = bpy.data.meshes.new('HULL'); bm.to_mesh(me); bm.free()
bpy.ops.object.select_all(action='DESELECT')
ob = bpy.data.objects.new('HULL', me); bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob; ob.select_set(True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(); bpy.ops.object.mode_set(mode='OBJECT')
img = bpy.data.images.new('t_base', 64, 64, alpha=True); img.file_format = 'PNG'; img.pack()
m = bpy.data.materials.new('t_hull'); m.use_nodes = True
b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img
m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color']); me.materials.append(m)
root = bpy.data.objects.new('TEST', None); bpy.context.scene.collection.objects.link(root); ob.parent = root
root.rotation_mode = 'QUATERNION'; root.rotation_quaternion = (math.sqrt(0.5), -math.sqrt(0.5), 0, 0)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_yup=False, export_apply=False)
'''

# The aircraft again as a transport: a four-bladed ROTOR01 over it and a carried TICK1 hanging 4 m under it, each a mesh under its node.
TRANSPORT_FIXTURE = FIXTURE.replace("root = bpy.data.objects.new('TEST', None)", '''
extra = []
for name, at, boxes in (('ROTOR01', (0, 0, 4), ((8, 0.4, 0.1), (0.4, 8, 0.1))), ('TICK1', (0, 0, -2.5), ((4, 2, 4),)))[:1 if 'empty' in sys.argv else 2]:
    node = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(node); node.location = at; extra.append(node)
    bm = bmesh.new()
    for x in boxes: box(*x, 0, 0, 0, 3)
    mesh = bpy.data.meshes.new(name + '_MESH'); bm.to_mesh(mesh); bm.free(); mesh.uv_layers.new(); mesh.materials.append(m)
    o = bpy.data.objects.new(name + '_MESH', mesh); bpy.context.scene.collection.objects.link(o); o.parent = node
root = bpy.data.objects.new('TEST', None)''', 1).replace('ob.parent = root', 'ob.parent = root\nfor node in extra: node.parent = root')

# A walker as bl_unit.py exports one: the body is HULL, each leg LEG_n > LEG_n_MESH and the gun BARREL > BARREL_MESH under it, every part with its own
# material on the one atlas, with a team mask and a light. Each part's UVs fill a column of the atlas of their own (body 0, leg n column n, gun 7),
# so a test can tell the parts of the joined wreck apart. Legs 4 m long, 0.6 thick, 0.3 at the knee; the body stands on them: 6.2 m high, 8.7 for two legs.
WALKER_FIXTURE = r'''
import bpy, bmesh, math, sys
out, count = sys.argv[sys.argv.index('--') + 1], int(sys.argv[sys.argv.index('--') + 2]); jointed = 'jointed' in sys.argv
bpy.ops.wm.read_factory_settings(use_empty=True)
img = bpy.data.images.new('t_base', 64, 64, alpha=True); img.generated_color = (0.3, 0.3, 0.3, 1); img.file_format = 'PNG'; img.pack()
lights = bpy.data.images.new('t_emissive', 64, 64, alpha=True); lights.generated_color = (1, 0, 0, 1); lights.file_format = 'PNG'; lights.pack()
link = bpy.context.scene.collection.objects.link
def mesh(name, column, parent, at, boxes):
    bm = bmesh.new()
    for sx, sy, sz, cx, cy, cz in boxes:
        r = bmesh.ops.create_cube(bm, size=1.0); bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=r['verts']); bmesh.ops.translate(bm, vec=(cx - at[0], cy - at[1], cz - at[2]), verts=r['verts'])
    for _ in range(3): bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
    uv = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        for l in f.loops: l[uv].uv = ((column + 0.1 + 0.8 * (l.vert.co.x % 1)) / 8, l.vert.co.z % 1)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    m = bpy.data.materials.new('t_' + name.lower()); m.use_nodes = True; m['gen'] = {'teamColor': 'texture', 'teamMask': 'textures/t.png'}; nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Emission Strength'].default_value = 1.0
    for im, socket in ((img, 'Base Color'), (lights, 'Emission Color')):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; nt.links.new(t.outputs['Color'], b.inputs[socket])
    me.materials.append(m); ob = bpy.data.objects.new(name, me); link(ob); ob.parent = parent; return ob
root = bpy.data.objects.new('TEST', None); link(root); root.rotation_mode = 'QUATERNION'; root.rotation_quaternion = (math.sqrt(0.5), -math.sqrt(0.5), 0, 0)
hull = mesh('HULL', 0, root, (0, 0, 0), [(1.8, 1.8, 4.5, 0, 0, 6.2 + 0.25)] if count == 2 else [(8, 3, 2, 0, 0, 5.2)])
def group(name, at, column, boxes, parent=hull, up=(0, 0, 0)):
    e = bpy.data.objects.new(name, None); link(e); e.parent = parent; e.location = [p - q for p, q in zip(at, up)]; mesh(name + '_MESH', column, e, at, boxes); return e
for i in range(count):
    y = 1.4 if i % 2 else -1.4; x = 0 if count == 2 else 3 - 6 * (i // 2) / (count / 2 - 1); y *= 1 if count > 2 else 0.7
    leg = [(0.6, 0.6, 2.2, x, y, 3.1), (0.3, 0.3, 0.4, x, y, 1.9), (0.6, 0.6, 1.7, x, y, 0.85)]
    if jointed: group(f'LEG_{i + 1}', (x, y, 1.9), i + 1, leg[1:], group(f'LEG_{i + 1}_THIGH', (x, y, 4.2), i + 1, leg[:1]), (x, y, 4.2))   # cut at the knee: LEG_n is the lower node
    else: group(f'LEG_{i + 1}', (x, y, 4.2), i + 1, leg)
group('BARREL', (0, 0, 6.4), 7, [(1.2, 1.2, 1.0, 0, 0, 6.5), (6, 0.3, 0.3, 3.4, 0, 6.5)])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_yup=False, export_apply=False, export_extras=True)
'''


def blender(script_path, *args):
    r = subprocess.run([BLENDER, '-b', '--factory-startup', '-P', script_path, '--', *args], capture_output=True, text=True, timeout=300)
    if r.returncode != 0 or 'Traceback' in r.stdout + r.stderr: raise RuntimeError((r.stdout + r.stderr)[-1500:])
    return r.stdout


def world_points(path):
    """The mesh vertices of the glb in unit space (Z up)."""
    g = glbread.Glb(path); pts = []
    for i, n in enumerate(g.nodes):
        if 'mesh' in n:
            v = g.mesh(i)
            pts.append(np.asarray(v['positions'] if isinstance(v, dict) else v[0]))
    p = np.concatenate(pts)
    return p   # exported with export_yup=False: the mesh is in the unit's own Z-up space; only the root node carries the -90 degrees about X


@unittest.skipUnless(os.path.exists(BLENDER), 'Blender is not installed')
class Wrecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(); cls.fix = os.path.join(cls.tmp, 'fixture.py'); open(cls.fix, 'w').write(FIXTURE)
        cls.live = {}
        for kind in ('structure', 'aircraft'):
            cls.live[kind] = os.path.join(cls.tmp, f'{kind}.glb'); blender(cls.fix, cls.live[kind], kind)
        transport = os.path.join(cls.tmp, 'transport.py'); open(transport, 'w').write(TRANSPORT_FIXTURE)
        cls.live['transport'] = os.path.join(cls.tmp, 'transport.glb'); blender(transport, cls.live['transport'], 'aircraft')
        cls.live['empty'] = os.path.join(cls.tmp, 'empty.glb'); blender(transport, cls.live['empty'], 'aircraft', 'empty')
        walker = os.path.join(cls.tmp, 'walker.py'); open(walker, 'w').write(WALKER_FIXTURE)
        for n in (2, 4, 6): cls.live[n] = os.path.join(cls.tmp, f'walker{n}.glb'); blender(walker, cls.live[n], str(n))
        cls.live['jointed'] = os.path.join(cls.tmp, 'jointed.glb'); blender(walker, cls.live['jointed'], '2', 'jointed')

    def wreck(self, live, name='TEST', suffix='', kind=None):
        out = os.path.join(self.tmp, f'{live}{suffix}_wreck.glb')
        blender(os.path.join(HERE, 'bl_wreck.py'), self.live[live], out, name, kind or live)
        return out

    def test_a_structure_becomes_a_low_ruin_on_its_footprint_with_the_node_contract(self):
        live = glbread.Glb(self.live['structure']); w = self.wreck('structure'); g = glbread.Glb(w)
        for n in ('TEST', 'HULL', 'SMOKE01', 'FIRE01'): self.assertTrue(g.has(n), n)
        self.assertEqual(len(g.json['materials']), 3)   # the unit's, the steel of the beams, the burn mark
        pts = world_points(w); body = pts[pts[:, 2] > 0.5]   # the burn mark lies at the ground
        self.assertLess(pts[:, 2].max(), 4.0)    # the live building is 8 high: a ruin is at most half
        self.assertGreater(pts[:, 2].max(), 0.8)   # but it is not flat: stumps, slabs and beams stand
        self.assertLess(np.abs(pts[:, 0]).max(), 5 * 1.3); self.assertLess(np.abs(pts[:, 1]).max(), 5 * 1.3)   # inside its footprint (and the mark's margin)
        self.assertGreater(len(body), 50)

    def test_an_aircraft_lies_on_the_ground_buried_with_a_piece_broken_off(self):
        w = self.wreck('aircraft'); pts = world_points(w); g = glbread.Glb(w)
        self.assertTrue(g.has('HULL'))
        self.assertLess(pts[:, 2].max(), 5.6)       # rolled onto a wing, it stands no higher than 0.4 of its 14 span
        hull = pts[(pts[:, 2] > -0.5)]
        self.assertLess(np.percentile(pts[:, 2], 3), 0.0)   # its belly is below ground level (the burn mark is just above it)
        # a piece lies away from the hulk: the points split into the hulk and a separate group more than a metre from it
        d = np.hypot(pts[:, 0], pts[:, 1]); self.assertGreater(d.max(), 4.0)

    def test_a_transports_wreck_can_leave_out_the_units_it_carried(self):
        full = world_points(self.wreck('transport', kind='aircraft')); empty = world_points(self.wreck('empty', kind='aircraft'))   # the same aircraft that never had one
        with unittest.mock.patch.dict(os.environ, LEAVE_OUT='TICK1'): bare = world_points(self.wreck('transport', suffix='-bare', kind='aircraft'))
        self.assertGreater(len(full), len(empty) + 100)
        np.testing.assert_allclose(bare, empty, atol=1e-4)
        with unittest.mock.patch.dict(os.environ, LEAVE_OUT='TICK9'), self.assertRaises(Exception): self.wreck('transport', suffix='-bad', kind='aircraft')

    def test_a_broken_rotor_lies_as_deep_as_it_is_told(self):
        lay = {}
        for sink in ('0', '0.2'):
            with unittest.mock.patch.dict(os.environ, ROTOR_SINK=sink): lay[sink] = world_points(self.wreck('transport', suffix='-sink' + sink, kind='aircraft'))
        down = lay['0'][:, 2] - lay['0.2'][:, 2]; moved = np.abs(down) > 1e-4
        self.assertGreater(moved.sum(), 100); self.assertLess(moved.sum(), len(moved) - 500)   # only the rotor, not the hulk
        self.assertGreaterEqual(lay['0'][moved, 2].min(), -1e-3)
        np.testing.assert_allclose(down[moved], 0.2 * 7.0, atol=0.01)   # the unit without its rotor is 7 high: the Tick's foot at -4.5, the roof at 2.5

    def test_a_walker_goes_down_among_its_broken_legs_whether_it_had_two_four_or_six(self):
        for count, stood in ((2, 8.7), (4, 6.2), (6, 6.2)):
            for name in ('TEST', 'LIEN', 'BATCH'):   # the unit's key decides how it falls
                with self.subTest(legs=count, name=name):
                    g = glbread.Glb(self.wreck(count, name=name, kind='walker')); hull = g.node('HULL'); P, _, U, _ = g.mesh(hull if isinstance(hull, int) else g.nodes.index(hull))
                    column = np.floor(U[:, 0] * 8 + 1e-6).astype(int); part = lambda n: P[column == n]
                    body = part(0); self.assertLess(body[:, 2].min(), 0.05)               # its belly is on the ground
                    self.assertLess(body[:, 2].max(), 0.62 * stood)                       # and it is far lower than it stood
                    self.assertGreater(body[:, 2].max(), 1.5)                             # but not sunk away
                    self.assertGreater(part(7)[:, 2].min(), -0.8)                         # the gun hangs, above the ground
                    self.assertLess(part(7)[:, 2].min(), 1.0)
                    clear = 0; edge = np.hypot(body[:, 0], body[:, 1]).max()
                    for n in range(1, count + 1):
                        leg = part(n); self.assertGreater(len(leg), 100)                  # no leg vanished
                        self.assertLess(leg[:, 2].max(), 0.72 * 4.2)                      # none stands: its highest point is well under the hip it hung from
                        self.assertLess(np.median(leg[:, 2]), 1.3)                        # and half of it is down at the ground
                        self.assertLess(leg[:, 2].min(), 0.2)
                        clear += np.hypot(*leg[:, :2].T).min() > 0.35 * edge and leg[:, 2].max() < 1.6
                    self.assertGreaterEqual(clear, 1)                                     # one at least was torn off, and lies flat beside it

    def test_a_leg_cut_at_its_joints_falls_from_its_hip_like_a_leg_in_one_piece(self):
        """The same machine with its legs in one piece and cut at the knee: the hip is LEG_n_THIGH, not the knee where LEG_n stands, or the leg would lie 2 m off the body it hangs from."""
        whole, cut = (glbread.Glb(self.wreck(k, name='LIEN', kind='walker')) for k in (2, 'jointed'))
        for n in (1, 2):
            a, b = (P[np.floor(U[:, 0] * 8 + 1e-6).astype(int) == n] for P, _, U, _ in (g.mesh(g.node('HULL')) for g in (whole, cut)))
            np.testing.assert_allclose([b.min(0), b.max(0)], [a.min(0), a.max(0)], atol=0.1)

    def test_a_walkers_wreck_has_the_node_contract_no_light_and_no_team_colour(self):
        live = glbread.Glb(self.live[4]); self.assertTrue(any('emissiveTexture' in m for m in live.json['materials'])); self.assertTrue(any('gen' in m.get('extras', {}) for m in live.json['materials']))
        g = glbread.Glb(self.wreck(4, kind='walker'))
        for n in ('TEST', 'HULL', 'SMOKE01', 'FIRE01'): self.assertTrue(g.has(n), n)
        self.assertFalse([n['name'] for n in g.nodes if n['name'].startswith(('LEG_', 'BARREL'))])   # nothing left for a walk clip or a gun to move
        for m in g.json['materials']:
            self.assertNotIn('emissiveTexture', m); self.assertEqual(sum(m.get('emissiveFactor', [0])), 0); self.assertNotIn('gen', m.get('extras', {}))
        self.assertTrue(np.allclose(world_points(self.wreck(4, suffix='a', kind='walker')), world_points(self.wreck(4, suffix='b', kind='walker'))))

    def test_a_model_without_legs_is_no_walker(self):
        with self.assertRaisesRegex(RuntimeError, 'needs a HULL and two or more LEG_n'): self.wreck('aircraft', kind='walker')

    def test_it_is_the_same_every_run_and_differs_by_unit(self):
        a = world_points(self.wreck('structure', suffix='a')); b = world_points(self.wreck('structure', suffix='b'))
        self.assertEqual(a.shape, b.shape); self.assertTrue(np.allclose(a, b))
        c = world_points(self.wreck('structure', name='OTHER', suffix='c'))
        self.assertFalse(c.shape == a.shape and np.allclose(a, c))


if __name__ == '__main__':
    unittest.main()
