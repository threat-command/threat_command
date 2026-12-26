"""Offline tests for render_upgrade_icons.py (no Blender: the plan, the backdrop, the mark and the composite).
Run: python3 -m unittest tools/skin-art/test_upgrade_icons.py"""
import json, os, sys, tempfile, unittest
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import render_upgrade_icons as R

RULES = os.path.join(R.REPO, 'content', 'packs', 'u2050-rules', 'rules')


class Plan(unittest.TestCase):
    def test_covers_every_object_upgrade_of_the_rules_once(self):
        commands = json.load(open(os.path.join(RULES, 'commands.json')))['entries']
        upgrades = {u['id']: u for u in json.load(open(os.path.join(RULES, 'upgrades.json')))['entries']}
        import render_ability_icons as A   # Base Stealth's picture is an ability render (ability-renders.json), not one of these
        drawn_there = {i for k in A.load_spec()['icons'] for _, ids, _, _ in A.outputs(A.load_spec(), k) for i in ids}
        sold = sorted({c['upgrade'] for c in commands if c['action'] == 'objectUpgrade'} - drawn_there)
        self.assertEqual(len(sold), 2)   # 16 before FI-1 (2026-11-12) stripped the Zero Hour upgrades
        plan = R.load_plan()['upgrades']
        self.assertEqual(sorted(plan), sold)
        for uid, e in plan.items():
            self.assertEqual(e['label'], upgrades[uid]['label'], uid)
            self.assertIn(e['faction'], ('argent', 'kiln', 'fray'), uid)
            self.assertTrue(e['slug'].startswith('upgrade-'), uid)
            self.assertTrue(e['plan'], uid)
            for m in e.get('render', {}).get('models', []):   # never primitives: every picture comes from a model (solar.io, 2026-10-25)
                self.assertRegex(m['model'], r'^(argent|kiln|fray)/[a-z0-9-]+$', uid)
        self.assertEqual(len({e['slug'] for e in plan.values()}), 2)

    def test_every_upgrade_is_rendered_and_has_its_icons(self):
        plan = R.load_plan()['upgrades']
        rendered = [u for u, e in plan.items() if 'render' in e]
        self.assertEqual(sorted(rendered), sorted(plan))
        for u in rendered:
            e = plan[u]
            for folder, px in (('icon', 256), ('icon512', 512)):
                p = os.path.join(R.SKINS, e['faction'], folder, f'{e["slug"]}.webp')
                self.assertTrue(os.path.exists(p), p)
                with Image.open(p) as im: self.assertEqual(im.size, (px, px), p)


class Look(unittest.TestCase):
    def setUp(self):
        self.plan = R.load_plan()

    def test_backdrop_is_the_build_icons_graphite_lighter_inside_than_at_the_corners(self):
        b = R.backdrop(256, self.plan['look'])
        corner = b[:12, :12].mean((0, 1)); middle = b[100:120, 118:138].mean((0, 1))
        np.testing.assert_allclose(corner, [21, 22, 26], atol=3)    # measured on docs/skins/2050/*/icon512 corners: about (22, 23, 27)
        np.testing.assert_allclose(middle, [32, 34, 39], atol=3)    # and a little above the centre: about (32, 34, 38)

    def test_mark_is_the_orange_tag_in_the_top_right_corner_only(self):
        img = Image.new('RGB', (256, 256), (30, 30, 30))
        out = np.asarray(R.draw_mark(img, self.plan['mark']), float)
        s = round(256 * self.plan['mark']['size']); inset = round(256 * self.plan['mark']['inset'])
        tag = out[inset + 2:inset + 8, 256 - inset - s + 2:256 - inset - s + 8].mean((0, 1))   # the tag's top-left inner corner, clear of the glyph
        np.testing.assert_allclose(tag, [255, 138, 31], atol=6)
        self.assertLess(np.abs(out[200:, :60] - 30).max(), 1)   # nothing drawn bottom left

    def test_compose_keeps_the_subject_and_puts_the_backdrop_behind_it(self):
        with tempfile.TemporaryDirectory() as d:
            raw = np.zeros((128, 128, 4), np.uint8); raw[40:90, 40:90] = (200, 60, 20, 255)
            p = os.path.join(d, 'raw.png'); Image.fromarray(raw, 'RGBA').save(p)
            out = np.asarray(R.compose(p, {'mark': False}, self.plan), float)
        np.testing.assert_allclose(out[64, 64], [200, 60, 20], atol=1)
        self.assertLess(out[5, 5].max(), 40)   # graphite, not the transparent black of the film


if __name__ == '__main__':
    unittest.main()
