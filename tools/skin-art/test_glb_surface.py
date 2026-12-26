"""glb_surface.py: the metallic-roughness scale, and the optional tint of plain paint that leaves coloured paint alone.
Run: python3 -m unittest tools/skin-art/test_glb_surface.py"""
import io, json, os, subprocess, sys, tempfile, unittest
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from glb_add_part import read, write

PATCHES = {'grey': (90, 90, 90), 'team orange': (200, 90, 40), 'hazard yellow': (176, 138, 52)}
MR = (255, 100, 200)


def png(px):
    buf = io.BytesIO(); Image.fromarray(px).save(buf, 'PNG'); return buf.getvalue()


class Surface(unittest.TestCase):
    def run_on(self, *args):
        """({patch: base colour}, alpha of the base image, metallic-roughness colour) after a run with `args`."""
        tmp = tempfile.mkdtemp(); src, dst = os.path.join(tmp, 'a.glb'), os.path.join(tmp, 'b.glb')
        base = np.concatenate([np.full((16, 16, 4), (*c, 128), np.uint8) for c in PATCHES.values()], axis=1); mr = np.full((16, 16, 3), MR, np.uint8)
        a = png(base); a += b'\0' * (-len(a) % 4); b = png(mr)
        write(src, {'asset': {'version': '2.0'}, 'buffers': [{'byteLength': len(a) + len(b)}], 'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': len(a)}, {'buffer': 0, 'byteOffset': len(a), 'byteLength': len(b)}],
                    'images': [{'bufferView': 0, 'mimeType': 'image/png'}, {'bufferView': 1, 'mimeType': 'image/png'}], 'textures': [{'source': 0}, {'source': 1}],
                    'materials': [{'name': n, 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicRoughnessTexture': {'index': 1}}} for n in ('hull', 'turret')]}, bytearray(a + b))
        subprocess.run([sys.executable, os.path.join(HERE, 'glb_surface.py'), src, dst, *args], check=True, capture_output=True); j, blob = read(dst)
        im = lambda i: np.asarray(Image.open(io.BytesIO(bytes(blob[(v := j['bufferViews'][j['images'][i]['bufferView']])['byteOffset']:v['byteOffset'] + v['byteLength']]))))
        px = im(0)
        return {n: tuple(int(x) for x in px[8, 16 * i + 8, :3]) for i, n in enumerate(PATCHES)}, int(px[8, 8, 3]), tuple(int(x) for x in im(1)[8, 8])

    def test_paint_tints_the_grey_once_and_leaves_colours_and_alpha(self):
        got, alpha, mr = self.run_on('1.5', '0', '0.5', json.dumps({'tint': [1.1, 1, 0.8], 'sat': [0.3, 0.5]}))
        self.assertEqual(got, {'grey': (99, 90, 72), 'team orange': (200, 90, 40), 'hazard yellow': (176, 138, 52)})
        self.assertEqual(alpha, 128); self.assertEqual(mr, (255, 150, 100))

    def test_a_gamma_lifts_dark_grey_paint_and_no_other(self):
        got, _, _ = self.run_on('1', '0', '1', json.dumps({'tint': [1, 1, 1], 'gamma': 0.5, 'sat': [0.3, 0.5]}))
        self.assertEqual(got, {'grey': (151, 151, 151), 'team orange': (200, 90, 40), 'hazard yellow': (176, 138, 52)})   # 255 x (90 / 255) ^ 0.5

    def test_without_paint_the_base_colour_is_untouched(self):
        got, _, mr = self.run_on('1', '0.1', '1')
        self.assertEqual(got, PATCHES); self.assertEqual(mr, (255, 125, 200))


if __name__ == '__main__': unittest.main()
