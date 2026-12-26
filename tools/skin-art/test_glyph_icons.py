"""Offline tests for draw_glyph_icons.py and glyph-icons.json: the Audit and Veto stand-ins (lit symbols until their model renders are picked), the level tag
that render_ability_icons.py puts on a promotion's or a firewall's steps, and the sheet of every command icon with no model of its own.
Every other such picture is a render now (test_ability_renders.py, solar.io 2026-11-15).
Run: python3 -m unittest tools/skin-art/test_glyph_icons.py"""
import json, os, re, sys, unittest
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import draw_glyph_icons as G   # noqa: E402

REPO = G.R.REPO
RULES = os.path.join(REPO, 'content', 'packs', 'u2050-rules')
THEME = os.path.join(REPO, 'apps', 'game', 'src', 'ui', 'theme2050', 'theme.css')
STAND_INS = ['null-directive/stand-in-audit', 'null-directive/stand-in-veto']


def entries(kind):
    return json.load(open(os.path.join(RULES, 'rules', f'{kind}.json')))['entries']


def strokes_across(img, y, x0, x1, bright=170):
    """How many separate bright strokes a row of the picture crosses between x0 and x1 (the level tag's uprights)."""
    lum = np.asarray(img.convert('L'), float)[y, x0:x1] > bright
    return int(np.sum(lum[1:] & ~lum[:-1]) + (1 if lum[0] else 0))


class Spec(unittest.TestCase):
    def setUp(self):
        self.spec = G.load_spec()

    def test_only_the_two_stand_ins_are_drawn_and_they_name_objects_of_the_rules(self):
        self.assertEqual(sorted(self.spec['icons']), STAND_INS)
        objects = {e['id'] for e in entries('objects')}
        for key, e in self.spec['icons'].items():
            for i in e['ids']: self.assertIn(i, objects, key)
            self.assertNotIn('svg', e, key)
            for item in e['glyphs']: self.assertIn(G.glyph_names({'glyphs': [item]})[0], self.spec['glyphs'], key)
        self.assertFalse(os.path.exists(os.path.join(os.path.dirname(G.SPEC), 'svg-icons')))   # the hand-drawn pictures went with the renders

    def test_the_faction_lights_are_the_theme_lamps(self):
        css = open(THEME).read()
        for f in ('argent', 'kiln', 'fray'):
            lamp = re.search(rf'--fa-{f}:\s*(#[0-9a-f]{{6}})', css).group(1)
            self.assertEqual(self.spec['colors'][f], lamp, f)
        # Null Directive's lamp (#e2463c) is lifted to its optic red so the strokes hold 4.5:1 on the graphite at 54 px
        self.assertIn('null-directive', self.spec['colors'])

    def test_every_stand_in_is_drawn_at_the_bar_and_portrait_sizes(self):
        for key in self.spec['icons']:
            faction, slug = key.split('/')
            for folder, px in (('icon', 256), ('icon512', 512)):
                p = os.path.join(G.SKINS, faction, folder, f'{slug}.webp')
                with Image.open(p) as im: self.assertEqual(im.size, (px, px), p)


class Look(unittest.TestCase):
    def setUp(self):
        self.spec = G.load_spec()

    def test_the_level_tag_shows_one_two_and_three_strokes_at_256_and_85_px_top_left_or_where_it_is_put(self):
        tag = self.spec['level_tag']
        ground = Image.new('RGB', (256, 256), (40, 42, 46))
        for at in (None, (round(256 * 0.7), round(256 * 0.3))):
            x0f, y0f = (tag['inset'], tag['inset']) if at is None else (at[0] / 256, at[1] / 256)
            for lv in (1, 2, 3):
                big = G.draw_level(ground, lv, G.hex_rgb(self.spec['colors']['argent']), tag, at=at)
                for px in (256, 85):
                    img = big if px == 256 else big.resize((px, px), Image.LANCZOS)
                    y = round(px * (y0f + tag['size'] / 2))
                    x0, x1 = round(px * (x0f + tag['size'] * 0.15)), round(px * (x0f + tag['size'] * 0.85))   # inside the tag's lit edge
                    self.assertEqual(strokes_across(img, y, x0, x1, bright=170 if px == 256 else 140), lv, f'level {lv} at {px} px, at {at}')
        self.assertEqual(strokes_across(ground, 30, 10, 50), 0)

    def test_the_stand_ins_are_lit_in_their_faction_light_and_the_ground_is_the_build_icons_graphite(self):
        img = np.asarray(G.draw(self.spec['icons']['null-directive/stand-in-audit'], self.spec, 'null-directive', px=256), float)
        np.testing.assert_allclose(img[:10, :10].mean((0, 1)), [21, 22, 26], atol=4)
        red = G.hex_rgb(self.spec['colors']['null-directive'])
        self.assertGreater(int((np.abs(img.reshape(-1, 3) - red).max(1) < 24).sum()), 300)

    def test_the_command_icon_sheet_lists_every_render_button_and_the_stand_ins(self):
        listed = {f'{f}/{s}' for f, s, _ in G.command_icons()}
        renders = json.load(open(os.path.join(os.path.dirname(G.SPEC), 'ability-renders.json')))['icons']
        want = set(renders) | {a['key'] for e in renders.values() for a in e.get('also', [])} | set(STAND_INS)
        self.assertEqual(listed, want)


if __name__ == '__main__':
    unittest.main()
