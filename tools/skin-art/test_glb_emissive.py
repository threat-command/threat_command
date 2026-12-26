"""glb_emissive.py: which pixels of a colour map glow. The default is saturated red (optics); "pale" is a near-white light (Kiln's furnace vents).
Run: python3 -m unittest tools/skin-art/test_glb_emissive.py"""
import io, json, os, subprocess, sys, tempfile, unittest
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from glb_add_part import read, write
import test_uv_box

# 32 px patches side by side, as the Crucible's colour map has them
PATCHES = {'vent': (229, 227, 179), 'hot vent': (254, 254, 205), 'hazard yellow': (176, 138, 52), 'bright yellow paint': (235, 190, 40), 'team orange': (255, 138, 31),
           'pale team orange': (244, 176, 142), 'grey': (90, 88, 84), 'light grey': (228, 227, 222), 'red optic': (200, 24, 28)}
PALE = ['1.5', '12', '57', '12', json.dumps({'sat': [0.14, 0.5], 'value': 0.85, 'tint': [1, 0.9, 0.5]})]   # the Kiln batch's settings but for the tint


class Emissive(unittest.TestCase):
    def glow(self, *args):
        """{patch: (its glow's mean colour)} and the document after a run with `args`."""
        tmp = tempfile.mkdtemp(); src, dst = os.path.join(tmp, 'a.glb'), os.path.join(tmp, 'b.glb')
        px = np.concatenate([np.full((32, 32, 3), c, np.uint8) for c in PATCHES.values()], axis=1); buf = io.BytesIO(); Image.fromarray(px).save(buf, 'PNG'); b = bytearray(buf.getvalue())
        write(src, {'asset': {'version': '2.0'}, 'buffers': [{'byteLength': len(b)}], 'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': len(b)}], 'images': [{'bufferView': 0, 'mimeType': 'image/png'}],
                    'textures': [{'source': 0}], 'materials': [{'name': 'm', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}}}]}, b)
        subprocess.run([sys.executable, os.path.join(HERE, 'glb_emissive.py'), src, dst, *args], check=True, capture_output=True); j, b = read(dst); m = j['materials'][0]
        if 'emissiveTexture' not in m: return {}, j
        v = j['bufferViews'][j['images'][j['textures'][m['emissiveTexture']['index']]['source']]['bufferView']]
        e = np.asarray(Image.open(io.BytesIO(bytes(b[v['byteOffset']:v['byteOffset'] + v['byteLength']]))).convert('RGB')).astype(float)
        return {n: tuple(e[8:24, 32 * i + 8:32 * i + 24].reshape(-1, 3).mean(0).round(1)) for i, n in enumerate(PATCHES)}, j

    def test_a_pale_light_glows_and_paint_does_not(self):
        g, j = self.glow(*PALE)
        for n in ('vent', 'hot vent'): self.assertGreater(g[n][0], 200, n)
        for n in ('hazard yellow', 'bright yellow paint', 'team orange', 'pale team orange', 'grey', 'light grey', 'red optic'): self.assertLess(max(g[n]), 12, n)
        self.assertEqual(j['materials'][0]['extensions']['KHR_materials_emissive_strength']['emissiveStrength'], 1.5)

    def test_the_tint_colours_the_glow(self):
        g, _ = self.glow(*PALE); r, gr, b = g['hot vent']
        self.assertAlmostEqual(gr / r, 0.9, delta=0.02); self.assertAlmostEqual(b / r, 0.5 * 205 / 254, delta=0.02)

    def test_a_core_makes_the_bright_middle_hotter_than_the_rim(self):
        core = ['1.5', '8', '57', '12', json.dumps({'sat': [0.14, 0.72], 'value': 0.58, 'tint': [1, 0.8, 0.34], 'core': [1, 0.96, 0.76]})]; g, _ = self.glow(*core)
        r, gr, b = g['hot vent']; self.assertAlmostEqual(gr / r, 0.96, delta=0.02); self.assertAlmostEqual(b / r, 0.76, delta=0.02)
        for n in ('hazard yellow', 'bright yellow paint', 'team orange', 'pale team orange', 'grey', 'light grey', 'red optic'): self.assertLess(max(g[n]), 12, n)

    def test_a_second_run_replaces_the_glow(self):
        tmp = tempfile.mkdtemp(); first, again, other = (os.path.join(tmp, n) for n in ('a.glb', 'b.glb', 'c.glb'))
        im = io.BytesIO(); Image.fromarray(np.full((32, 32, 3), PATCHES['hot vent'], np.uint8)).save(im, 'PNG'); b = bytearray(im.getvalue())
        write(first, {'asset': {'version': '2.0'}, 'buffers': [{'byteLength': len(b)}], 'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': len(b)}], 'images': [{'bufferView': 0, 'mimeType': 'image/png'}],
                      'textures': [{'source': 0}], 'materials': [{'name': 'm', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}}}]}, b)
        warm = [*PALE[:4], json.dumps({'sat': [0.14, 0.5], 'value': 0.85, 'tint': [1, 0.5, 0.2]})]; run = lambda src, dst, args: subprocess.run([sys.executable, os.path.join(HERE, 'glb_emissive.py'), src, dst, *args], check=True, capture_output=True)
        run(first, again, PALE); run(again, other, warm); j, blob = read(other); self.assertEqual((len(j['images']), len(j['textures'])), (2, 2))
        v = j['bufferViews'][j['images'][1]['bufferView']]; px = np.asarray(Image.open(io.BytesIO(bytes(blob[v['byteOffset']:v['byteOffset'] + v['byteLength']]))))[16, 16].astype(float)
        self.assertAlmostEqual(px[1] / px[0], 0.5, delta=0.02)

    def test_without_the_pale_option_only_the_red_optic_glows(self):
        g, _ = self.glow()
        self.assertGreater(g['red optic'][0], 150)
        for n in PATCHES:
            if n != 'red optic': self.assertLess(max(g[n]), 12, n)



class Lit(unittest.TestCase):
    """`lit`: a place on the unit that shines whatever the red test says of its paint, on test_uv_box.py's two panels, both facing up at z = 1.5."""
    def setUp(self): self.dir = tempfile.mkdtemp(); self.src = os.path.join(self.dir, 'a.glb')

    def glow(self, places, *args):
        """The two panels' glow, (r, g, b) 0..1 each, or None without any."""
        dst = os.path.join(self.dir, 'b.glb'); subprocess.run([sys.executable, os.path.join(HERE, 'glb_emissive.py'), self.src, dst, *(args or ('1', '24', '0', '8')), json.dumps({'lit': places})], check=True, capture_output=True)
        j, b = read(dst); m = j['materials'][0]
        if 'emissiveTexture' not in m: return None
        v = j['bufferViews'][j['images'][j['textures'][m['emissiveTexture']['index']]['source']]['bufferView']]
        e = np.asarray(Image.open(io.BytesIO(bytes(b[v['byteOffset']:v['byteOffset'] + v['byteLength']]))).convert('RGB')) / 255
        return [tuple(e[16:48, x:x + 32].reshape(-1, 3).mean(0).round(2)) for x in (16, 80)]

    def test_a_dark_grey_place_shines_in_its_own_colour_and_brighter_where_its_paint_is(self):
        test_uv_box.model(self.src, (51, 51, 51))   # brightness 0.2
        self.assertIsNone(self.glow([{'box': {'z': [3, 4]}, 'tint': [1, 1, 1]}]))   # nothing is there, and grey paint never glows by itself
        self.assertEqual(self.glow([{'box': test_uv_box.LAMP, 'tint': [1, 0.5, 0], 'floor': 0.2, 'paint': 1.5}]), [(0, 0, 0), (0.5, 0.25, 0)])
        self.assertEqual(self.glow([{'box': [test_uv_box.LAMP, test_uv_box.PAINT], 'tint': [1, 0.5, 0], 'floor': 0.2, 'paint': 1.5}]), [(0.5, 0.25, 0)] * 2)   # one place of two boxes

    def test_the_hue_test_lights_a_dim_red_window_and_not_its_frame(self):
        both = [{'box': {'z': [1, 2]}, 'tint': [1, 0, 0], 'floor': 0.6, 'paint': 0, 'hue': True}]
        test_uv_box.model(self.src, (60, 10, 16)); self.assertEqual(self.glow(both), [(0.6, 0, 0)] * 2)   # far too dark for the red test on its own
        test_uv_box.model(self.src, (60, 58, 62)); self.assertIsNone(self.glow(both))

    def test_a_place_can_test_for_a_hue_of_its_own(self):
        both = [{'box': {'z': [1, 2]}, 'tint': [1, 0.8, 0.3], 'floor': 0, 'paint': 1, 'hue': [14, 52]}]   # amber, on a unit whose own glow is red
        test_uv_box.model(self.src, (102, 60, 10)); self.assertEqual(self.glow(both), [(0.4, 0.32, 0.12)] * 2)
        test_uv_box.model(self.src, (60, 102, 10)); self.assertIsNone(self.glow(both)); test_uv_box.model(self.src, (102, 98, 90)); self.assertIsNone(self.glow(both))   # green paint, a grey fin

    def test_lamps_light_what_faces_them_and_less_with_distance(self):
        test_uv_box.model(self.src, (51, 51, 51)); room = {'box': {'z': [1, 2]}, 'tint': [1, 0, 0], 'floor': 1, 'paint': 0}
        near, far = self.glow([{**room, 'lamps': [[1.5, 1.5, 2.5]]}])   # 1 m above the front-left panel's middle: 0.92 / (1 + 1.18) at its corners
        self.assertAlmostEqual(near[0], 0.42, delta=0.011); self.assertLess(far[0], 0.03)
        self.assertIsNone(self.glow([{**room, 'lamps': [[1.5, 1.5, 0.5]]}]))   # from behind: the outer skin of a lit room stays dark

    def test_a_misspelt_field_is_an_error(self):
        test_uv_box.model(self.src, (51, 51, 51))
        with self.assertRaises(subprocess.CalledProcessError): self.glow([{'box': {}, 'tint': [1, 0, 0], 'flor': 1}])

if __name__ == '__main__': unittest.main()
