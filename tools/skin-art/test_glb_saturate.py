"""glb_saturate.py: the colour grade on a PNG (RGBA) and a JPEG base map.
Run: python3 -m unittest tools/skin-art/test_glb_saturate.py

The grade's brightness step measures the texture's mid-tone from a grey copy. On an RGBA PNG (the infantry recipe's base maps) the
opaque alpha channel was counted in that mean, the measured mid-tone came out near 0.7 instead of 0.25, the gamma it derived blew up,
and the unit went white."""
import io, json, os, struct, subprocess, sys, tempfile, unittest
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, 'glb_saturate.py')


def base_map(mode):
    """A dark 256x256 base map: a muted olive field with a lighter strip, and a black gap (an atlas has them). Mean grey about 0.25."""
    a = np.zeros((256, 256, 3), np.uint8)
    a[:, :200] = (62, 66, 48)
    a[:, 120:150] = (120, 118, 100)
    a[:, 200:] = 0
    img = Image.fromarray(a, 'RGB')
    if mode == 'RGBA': img = img.convert('RGBA')   # opaque, as the recipe writes it
    buf = io.BytesIO()
    if mode == 'JPEG': img.save(buf, 'JPEG', quality=95)
    else: img.save(buf, 'PNG')
    return buf.getvalue()


def write_glb(path, image_bytes, mime, team_color=None):
    pad = image_bytes + b'\0' * (-len(image_bytes) % 4)
    mat = {'name': 'm', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}}}
    if team_color: mat['extras'] = {'gen': {'teamColor': team_color}}
    j = {'asset': {'version': '2.0'}, 'materials': [mat], 'textures': [{'source': 0}],
         'images': [{'bufferView': 0, 'mimeType': mime}], 'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': len(image_bytes)}],
         'buffers': [{'byteLength': len(pad)}]}
    js = json.dumps(j).encode(); js += b' ' * (-len(js) % 4)
    open(path, 'wb').write(b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(pad)) + struct.pack('<I', len(js)) + b'JSON' + js
                           + struct.pack('<I', len(pad)) + b'BIN\0' + pad)


def read_image(path):
    d = open(path, 'rb').read(); jl = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20 + jl]); b = d[20 + jl + 8:]
    v = j['bufferViews'][j['images'][0]['bufferView']]
    return Image.open(io.BytesIO(b[v['byteOffset']:v['byteOffset'] + v['byteLength']]))


def lit_mean(img):
    """Mean grey (0..1) of the non-black pixels, the number the grade scales."""
    rgb = np.asarray(img.convert('RGB'), np.float64) / 255
    g = rgb.mean(axis=2)
    return float(g[g > 0.02].mean())


class Grade(unittest.TestCase):
    def run_grade(self, mode, bright, sat='100', contrast='0', team_color=None):
        tmp = tempfile.mkdtemp()
        src, dst = os.path.join(tmp, 'in.glb'), os.path.join(tmp, 'out.glb')
        write_glb(src, base_map(mode), 'image/jpeg' if mode == 'JPEG' else 'image/png', team_color)
        subprocess.run([sys.executable, '-I', SCRIPT, src, dst, sat, str(bright), contrast], check=True, capture_output=True)
        return read_image(src), read_image(dst)

    def check_lift(self, mode):
        before, after = self.run_grade(mode, 150)
        b, a = lit_mean(before), lit_mean(after)
        self.assertLess(b, 0.35)                          # the fixture really is dark
        self.assertAlmostEqual(a / b, 1.5, delta=0.12)    # brightness 150% scales the mid-tone by 1.5, nothing else
        self.assertLess(a, 0.5)                           # and does not whiten it

    def test_png_rgba_brightness_lifts_without_whitening(self):
        self.check_lift('RGBA')

    def test_jpeg_brightness_lifts_without_whitening(self):
        self.check_lift('JPEG')

    def test_png_rgba_keeps_opaque_alpha_and_black_gap(self):
        _, after = self.run_grade('RGBA', 135, sat='130', contrast='4')
        self.assertEqual(after.mode, 'RGBA')
        a = np.asarray(after)
        self.assertTrue((a[..., 3] == 255).all())
        self.assertLess(int(a[:, 210:, :3].max()), 8)     # black stays black

    def test_brightness_100_leaves_mid_tone(self):
        before, after = self.run_grade('RGBA', 100)
        self.assertAlmostEqual(lit_mean(after) / lit_mean(before), 1.0, delta=0.05)

    def test_mesh_team_colour_material_is_not_graded(self):
        before, after = self.run_grade('RGBA', 150, team_color='mesh')
        self.assertAlmostEqual(lit_mean(after), lit_mean(before), places=3)


if __name__ == '__main__':
    unittest.main()
