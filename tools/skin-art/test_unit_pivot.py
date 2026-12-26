"""bl_unit.py on a small synthetic unit (it needs Blender; skipped without it): a group whose "pivot" is a point in the generator's frame gets its node
there, and its "turn" goes about that point, so an arm whose hand hangs lower than its shoulder still turns at the shoulder.
Run: python3 -m unittest tools/skin-art/test_unit_pivot.py"""
import json, os, subprocess, sys, tempfile, unittest
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import glbread

BLENDER = os.environ.get('BLENDER', '/Applications/Blender.app/Contents/MacOS/Blender')

# The generator's frame: a body 4 x 2 x 2 on the ground (part 0) and an arm (part 1) from a shoulder at (0, 0, 2.2) out to y = 3.2, its hand down to z = 0.6.
FIXTURE = r'''
import bpy, bmesh, sys
out = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
def maps(name, colour, data=False):
    im = bpy.data.images.new(name, 64, 64, alpha=True); im.generated_color = colour; im.file_format = 'PNG'
    if data: im.colorspace_settings.name = 'Non-Color'
    im.pack(); return im
m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
t = nt.nodes.new('ShaderNodeTexImage'); t.image = maps('base', (0.3, 0.3, 0.3, 1)); nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
t = nt.nodes.new('ShaderNodeTexImage'); t.image = maps('orm', (1, 0.6, 0.5, 1), True); s = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(t.outputs['Color'], s.inputs[0])
nt.links.new(s.outputs['Green'], b.inputs['Roughness']); nt.links.new(s.outputs['Blue'], b.inputs['Metallic'])
for k, boxes in enumerate(([(4, 2, 2, 0, 0, 1)], [(0.4, 3.2, 0.4, 0, 1.6, 2.2), (0.4, 0.4, 1.4, 0, 3.0, 1.3)])):
    bm = bmesh.new()
    for sx, sy, sz, cx, cy, cz in boxes:
        r = bmesh.ops.create_cube(bm, size=1.0); bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=r['verts']); bmesh.ops.translate(bm, vec=(cx, cy, cz), verts=r['verts'])
    for _ in range(3): bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
    for v in bm.verts:
        if k and v.co.z < 0.61: v.co.z += 0.1 * (v.co.x + 0.2)   # the hand's underside slopes a little: a generated mesh has no dead level face, and "base" looks for what is under its lowest tenth
    me = bpy.data.meshes.new(f'part_{k}'); bm.to_mesh(me); bm.free(); me.materials.append(m); ob = bpy.data.objects.new(f'part_{k}', me); bpy.context.scene.collection.objects.link(ob)
    bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(); bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True)
'''


def run(script, args, env=None):
    r = subprocess.run([BLENDER, '-b', '--factory-startup', '-P', script, '--', *args], capture_output=True, text=True, timeout=600, env={**os.environ, **(env or {})})
    if r.returncode != 0 or 'Traceback' in r.stdout + r.stderr: raise RuntimeError((r.stdout + r.stderr)[-3000:])


@unittest.skipUnless(os.path.exists(BLENDER), 'Blender is not installed')
class PointPivot(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(); fix = os.path.join(cls.tmp, 'fixture.py'); cls.src = os.path.join(cls.tmp, 'src.glb')
        with open(fix, 'w') as f: f.write(FIXTURE)
        run(fix, [cls.src])

    def build(self, name, spec):
        """Built at twice the size (8.4 m over 4.2), so the generator's point (0, 0, 2.2) lies at (0, -2.2, 4.4): the footprint is centred and the body stands on the ground."""
        out = os.path.join(self.tmp, name); os.makedirs(out)
        run(os.path.join(HERE, 'bl_unit.py'), [self.src, out, 'CRANE', 'vehicle', '8.4'],
            {'SEG': self.src, 'GROUPS': json.dumps({'ARM': {'parts': [1], 'parent': 'HULL', **spec}}), 'GEAR': 'none', 'BUDGET': '4000,2000', 'TEXTURE': '128,128', 'KEEP_UV': 'lod0,lod1', 'AO_SAMPLES': '1'})
        g = glbread.Glb(os.path.join(out, 'models', 'crane.glb')); at = np.array(g.nodes[g.node('ARM')].get('translation', (0, 0, 0)))
        return at, g.mesh(g.node('ARM_MESH'))[0]   # the mesh hangs on its node without a transform of its own

    def test_the_node_stands_at_the_point_and_the_arm_turns_about_it(self):
        at, P = self.build('still', {'pivot': [0, 0, 2.2]})
        np.testing.assert_allclose(at, [0, -2.2, 4.4], atol=0.02)
        np.testing.assert_allclose([P.min(0), P.max(0)], [[-0.4, 0, -3.2], [0.4, 6.4, 0.4]], atol=0.03)          # reaching out to its left (+Y)
        at, P = self.build('turned', {'pivot': [0, 0, 2.2], 'turn': -90})
        np.testing.assert_allclose(at, [0, -2.2, 4.4], atol=0.02)                                                # the shoulder has not moved
        np.testing.assert_allclose([P.min(0), P.max(0)], [[0, -0.4, -3.2], [6.4, 0.4, 0.4]], atol=0.03)          # and it reaches forward (+X)

    def test_a_turn_with_a_named_pivot_still_goes_about_the_lowest_tenth(self):
        at, P = self.build('base', {'pivot': 'base', 'turn': -90})
        np.testing.assert_allclose(at[:2], [0, 3.8], atol=0.25)   # the lowest tenth is the hand (y = 3 in the generator's frame), so the shoulder swings behind it
        self.assertLess(P[:, 0].min(), -5.0)


if __name__ == '__main__':
    unittest.main()
