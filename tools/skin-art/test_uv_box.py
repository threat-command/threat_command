"""uv_box.py, the "keep_out" boxes of glb_teammask.py and glb_emissive.py, and the "patches" of glb_surface.py: two panels of the same colour, one of them inside a box on the unit.
Run: python3 -m unittest tools/skin-art/test_uv_box.py"""
import io, json, os, subprocess, sys, tempfile, unittest
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from glb_add_part import read, write
from uv_box import in_boxes, texels_in

PAINT, LAMP = {'x': [1, 2], 'y': [1, 2], 'z': [1, 2]}, {'x': [-2, -1], 'y': [-2, -1], 'z': [1, 2]}   # two boxes, front left and rear right of the unit


def model(path, colour):
    """A unit of one hull node under a root turned Z up to Y up (as bl_unit.py exports): a panel in each box, the front-left one on the left half of the map."""
    P, U = [], []
    for x, y, u in ((1.2, 1.2, 0.05), (-1.8, -1.8, 0.55)):
        a, b, c, d = (x, y, 1.5), (x + 0.6, y, 1.5), (x + 0.6, y + 0.6, 1.5), (x, y + 0.6, 1.5); s, t, q, r = (u, 0.1), (u + 0.4, 0.1), (u + 0.4, 0.9), (u, 0.9)
        P += [a, b, c, a, c, d]; U += [s, t, q, s, q, r]
    P, U = np.array(P, '<f4'), np.array(U, '<f4'); buf = io.BytesIO(); Image.new('RGB', (128, 64), colour).save(buf, 'PNG'); png = buf.getvalue()
    b = bytearray(P.tobytes() + U.tobytes() + png); n = P.nbytes, U.nbytes
    write(path, {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}],
                 'nodes': [{'name': 'UNIT', 'rotation': [-0.5 ** 0.5, 0, 0, 0.5 ** 0.5], 'children': [1]}, {'name': 'HULL', 'mesh': 0}],
                 'meshes': [{'primitives': [{'attributes': {'POSITION': 0, 'TEXCOORD_0': 1}, 'material': 0}]}],
                 'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': len(P), 'type': 'VEC3', 'min': P.min(0).tolist(), 'max': P.max(0).tolist()}, {'bufferView': 1, 'componentType': 5126, 'count': len(U), 'type': 'VEC2'}],
                 'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': n[0]}, {'buffer': 0, 'byteOffset': n[0], 'byteLength': n[1]}, {'buffer': 0, 'byteOffset': sum(n), 'byteLength': len(png)}],
                 'buffers': [{'byteLength': len(b)}], 'images': [{'bufferView': 2, 'mimeType': 'image/png'}], 'textures': [{'source': 0}],
                 'materials': [{'name': 'm', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}}, 'extras': {'gen': {'teamColor': 'texture', 'teamMask': 'm_team.png'}}}]}, b)


def halves(a): return float(a[16:48, 16:48].mean()), float(a[16:48, 80:112].mean())   # the front-left panel's texels, the rear-right one's


class KeepOut(unittest.TestCase):
    def setUp(self): self.dir = tempfile.mkdtemp(); self.src = os.path.join(self.dir, 'a.glb')
    def run_tool(self, tool, *args): subprocess.run([sys.executable, os.path.join(HERE, tool), *args], check=True, capture_output=True)

    def test_a_box_names_the_panel_at_that_place_on_the_unit(self):
        model(self.src, (228, 108, 60))
        for boxes, want in (([PAINT], (1, 0)), ([LAMP], (0, 1)), ([PAINT, LAMP], (1, 1)), ([{'z': [1, 2]}], (1, 1)), ([{'z': [3, 4]}], (0, 0))):
            self.assertEqual(halves(texels_in(self.src, boxes, 0, (128, 64))), want, boxes)
        self.assertEqual(halves(texels_in(self.src, [PAINT], 1, (128, 64))), (0, 0))   # another image's texels are not this one's

    def test_a_soldiers_skin_is_measured_where_his_joints_hold_it(self):
        model(self.src, (228, 108, 60)); j, b = read(self.src); b = bytearray(b); n = j['accessors'][0]['count']   # the same two panels, now on a joint that stands 1 m higher than it was bound
        def add(a, comp, kind, count): j['bufferViews'].append({'buffer': 0, 'byteOffset': len(b), 'byteLength': a.nbytes}); j['accessors'].append({'bufferView': len(j['bufferViews']) - 1, 'componentType': comp, 'count': count, 'type': kind}); b.extend(a.tobytes()); return len(j['accessors']) - 1
        at = j['meshes'][0]['primitives'][0]['attributes']; at['WEIGHTS_0'] = add(np.tile(np.array([1, 0, 0, 0], '<f4'), (n, 1)), 5126, 'VEC4', n); at['JOINTS_0'] = add(np.zeros((n, 4), np.uint8), 5121, 'VEC4', n)
        ibm = add(np.eye(4, dtype='<f4'), 5126, 'MAT4', 1); j['skins'] = [{'joints': [2], 'inverseBindMatrices': ibm}]; j['nodes'][1]['skin'] = 0; j['nodes'][0]['children'].append(2); j['nodes'].append({'name': 'J', 'translation': [0, 0, 1]})
        j['buffers'][0]['byteLength'] = len(b); write(self.src, j, b)
        self.assertEqual(halves(texels_in(self.src, [PAINT], 0, (128, 64))), (0, 0)); self.assertEqual(halves(texels_in(self.src, [{**PAINT, 'z': [2.2, 2.8]}], 0, (128, 64))), (1, 0))

    def test_a_wrong_axis_is_an_error(self):
        with self.assertRaises(ValueError): in_boxes(np.zeros((1, 3)), [{'w': [0, 1]}])

    def mask(self, **opt):
        root = os.path.join(self.dir, 'maps'); os.makedirs(root, exist_ok=True); self.run_tool('glb_teammask.py', self.src, root, json.dumps({'hue_hi': [30, 36], 'hue_lo': [4, 10], **opt}))
        return halves(np.asarray(Image.open(os.path.join(root, 'm_team.png'))) / 255)

    def test_an_orange_lamp_in_a_box_is_not_team_paint(self):
        model(self.src, (228, 108, 60)); both, kept = self.mask(), self.mask(keep_out=[LAMP])
        self.assertGreater(min(both), 0.95); self.assertGreater(kept[0], 0.95); self.assertEqual(kept[1], 0)

    def test_a_place_takes_paler_paint_than_the_rest(self):
        model(self.src, (232, 190, 172)); loose = {'box': PAINT, 'sat': [0.12, 0.2]}   # salmon, saturation 0.26: a bleached stripe here, bare tan there
        self.assertLess(max(self.mask()), 0.05); got = self.mask(places=[loose]); self.assertGreater(got[0], 0.95); self.assertEqual(got[1], 0)
        self.assertEqual(self.mask(places=[loose], keep_out=[PAINT]), (0, 0))   # keep_out has the last word
        model(self.src, (225, 224, 226)); self.assertEqual(self.mask(places=[{'box': PAINT, 'all': True}]), (1, 0))   # bleached white

    def glow(self, *pale):
        dst = os.path.join(self.dir, 'b.glb'); self.run_tool('glb_emissive.py', self.src, dst, '2', '28', '108', '32', *pale); j, b = read(dst); t = j['materials'][0]['emissiveTexture']['index']
        v = j['bufferViews'][j['images'][j['textures'][t]['source']]['bufferView']]; o = v.get('byteOffset', 0)
        return halves(np.asarray(Image.open(io.BytesIO(bytes(b[o:o + v['byteLength']]))).convert('RGB')).max(2) / 255)

    def test_green_paint_in_a_box_does_not_glow(self):
        model(self.src, (40, 220, 40)); both, kept = self.glow(), self.glow(json.dumps({'keep_out': [LAMP]}))
        self.assertGreater(min(both), 0.5); self.assertGreater(kept[0], 0.5); self.assertLess(kept[1], 0.02)

    def test_a_patch_recolours_the_stray_green_in_its_box_only(self):
        model(self.src, (40, 220, 40)); dst = os.path.join(self.dir, 'c.glb'); at = {'box': LAMP, 'to': [0.5, 0.4, 0.3]}
        def run(hue=None, **q):
            self.run_tool('glb_surface.py', self.src, dst, '1', '0', '1', json.dumps({'patches': [q or {**at, 'hue': hue}]})); j, b = read(dst); v = j['bufferViews'][j['images'][0]['bufferView']]
            px = np.asarray(Image.open(io.BytesIO(bytes(b[v['byteOffset']:v['byteOffset'] + v['byteLength']]))).convert('RGB')); return tuple(px[32, 32].tolist()), tuple(px[32, 96].tolist())
        self.assertEqual(run([80, 160]), ((40, 220, 40), (110, 88, 66)))   # the same brightness, 220, in the new colour
        self.assertEqual(run([0, 60]), ((40, 220, 40), (40, 220, 40)))     # not the hue asked for
        model(self.src, (200, 200, 200)); self.assertEqual(run(box=LAMP, tint=[0.5, 0.4, 0.3], sat=[0.2, 0.3]), ((200, 200, 200), (100, 80, 60)))

    def test_a_patch_with_a_tint_shades_the_plain_paint_in_its_box_only(self):
        dst = os.path.join(self.dir, 'd.glb')
        def run(colour):
            model(self.src, colour); self.run_tool('glb_surface.py', self.src, dst, '1', '0', '1', json.dumps({'patches': [{'box': LAMP, 'tint': [0.5, 0.5, 0.4], 'sat': [0.2, 0.4]}]})); j, b = read(dst)
            v = j['bufferViews'][j['images'][0]['bufferView']]; px = np.asarray(Image.open(io.BytesIO(bytes(b[v['byteOffset']:v['byteOffset'] + v['byteLength']]))).convert('RGB')); return tuple(px[32, 32].tolist()), tuple(px[32, 96].tolist())
        self.assertEqual(run((200, 200, 200)), ((200, 200, 200), (100, 100, 80)))
        self.assertEqual(run((220, 110, 60)), ((220, 110, 60), (220, 110, 60)))   # strong colour is not plain paint


if __name__ == '__main__': unittest.main()
