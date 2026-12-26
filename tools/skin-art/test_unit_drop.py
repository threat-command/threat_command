"""bl_unit.py on the small unit of test_unit_pivot.py (it needs Blender; skipped without it): a group with "drop": true is left out of the built model,
nodes and triangles both; without it the group is there. For parts we replace with our own (the Gnat's pusher stubs).
Run: python3 -m unittest tools/skin-art/test_unit_drop.py"""
import json, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import glbread, test_unit_pivot as unit


@unittest.skipUnless(os.path.exists(unit.BLENDER), 'Blender is not installed')
class Drop(unittest.TestCase):
    def test_a_dropped_group_is_not_in_the_model(self):
        tmp = tempfile.mkdtemp(); fix, src = os.path.join(tmp, 'fixture.py'), os.path.join(tmp, 'src.glb')
        with open(fix, 'w') as f: f.write(unit.FIXTURE)
        unit.run(fix, [src])
        for name, more in (('kept', {}), ('dropped', {'drop': True})):
            out = os.path.join(tmp, name); os.makedirs(out)
            unit.run(os.path.join(HERE, 'bl_unit.py'), [src, out, 'CRANE', 'vehicle', '4.2'], {'SEG': src, 'GROUPS': json.dumps({'ARM': {'parts': [1], 'parent': 'HULL', **more}}), 'GEAR': 'none',
                     'BUDGET': '4000,2000', 'TEXTURE': '128,128', 'KEEP_UV': 'lod0,lod1', 'AO_SAMPLES': '1'})
            for f in ('crane.glb', 'crane_lod1.glb'):
                g = glbread.Glb(os.path.join(out, 'models', f)); self.assertEqual(g.has('ARM'), name == 'kept'); self.assertEqual(g.has('ARM_MESH'), name == 'kept')
                P = g.mesh(g.node('HULL'))[0]; self.assertLess(P[:, 1].max() - P[:, 1].min(), 2.1)   # the body alone: the arm did not go to the hull either


if __name__ == '__main__': unittest.main()
