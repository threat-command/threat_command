"""Offline tests for render_ability_icons.py and ability-renders.json: the 2050 bar pictures of commands with no model of their own (the powers and their
promotions, the hacks, uplinks and firewalls, the player upgrades and the unit abilities), drawn as renders of a unit doing the action (solar.io, 2026-11-15).
Run: python3 -m unittest tools/skin-art/test_ability_renders.py"""
import json, os, re, sys, unittest
from unittest import mock
import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import render_ability_icons as A   # noqa: E402
import render_upgrade_icons as U   # noqa: E402
import draw_glyph_icons as G   # noqa: E402

RULES = os.path.join(A.REPO, 'content', 'packs', 'u2050-rules', 'rules')
FACTIONS = ('argent', 'kiln', 'fray', 'null-directive')
# the five orders on every faction's bar (Guard, Guard area, Evacuate, Rally point, Sell; 2026-11-23) are drawn in no faction's look
FOLDERS = FACTIONS + ('shared',)
WIRO = re.compile(r'^https://cdn1\.wiro\.ai/\S+\.(webp|png|jpe?g)$')


def entries(kind):
    return json.load(open(os.path.join(RULES, f'{kind}.json')))['entries']


def field_commands():
    """Fray's Tow and Set down: in no command set; the bar makes their buttons from the units that carry `wreckTow` (packages/client/src/ui/fieldOrders.ts)."""
    ids = set()
    for o in entries('objects'):
        if any(c.get('type') == 'wreckTow' for c in o.get('components') or []):
            ns = o['id'].split('.')[0]
            ids |= {f'{ns}.Cmd_TowWreck', f'{ns}.Cmd_SetDownWreck'}
    return ids


def fi7_powers():
    """The new FI-7 powers (docs/plans/2050-fi7-powers.md section 4), all in the rules: the power each Standard-ladder promotion card grants (every power card
    is a `Science_Card_*` purchase since the generals track, and Standard's ladders hold the thirteen FI-7 ones; unit and trait cards grant no power) and the
    three superweapons. Each is rendered; no id is allowed that the rules do not hold."""
    sciences = {e['id']: e for e in entries('sciences')}
    granted = {g.replace('.Science_', '.Power_') for c in entries('commands') if '.Cmd_PromoteCard_Standard_' in c['id']
               for s in c['sciences'] for g in sciences[s].get('grantsSciences', [])}
    cards = granted & {p['id'] for p in entries('specialPowers')}
    return cards | {f'u2050.Power_{p}' for p in ('DroneCloud', 'DeepBore', 'Contagion')}


def icon(key, folder='icon512'):
    f, slug = key.split('/')
    return np.asarray(Image.open(os.path.join(A.SKINS, f, folder, f'{slug}.webp')).convert('RGB'), float)


def strokes_across(img, y, x0, x1, bright=170):
    """How many separate bright strokes a row of the picture crosses between x0 and x1 (the level tag's uprights)."""
    lum = np.asarray(Image.fromarray(img.astype(np.uint8)).convert('L'), float)[y, x0:x1] > bright
    return int(np.sum(lum[1:] & ~lum[:-1]) + (1 if lum[0] else 0))


class Spec(unittest.TestCase):
    def setUp(self):
        self.spec = A.load_spec()
        self.buttons = [o for k in self.spec['icons'] for o in A.outputs(self.spec, k)]

    def test_every_id_is_in_the_rules_and_is_served_by_one_picture_only(self):
        known = {e['id'] for kind in ('specialPowers', 'sciences', 'commands', 'objects', 'upgrades') for e in entries(kind)} | field_commands()
        ids = [i for _, ids, _, _ in self.buttons for i in ids] + [i for e in G.load_spec()['icons'].values() for i in e['ids']]
        self.assertEqual(len(ids), len(set(ids)))
        for i in ids: self.assertIn(i, known, i)
        self.assertEqual(len(self.buttons), len({k for k, *_ in self.buttons}))   # one icon file per button

    def test_the_hacks_uplinks_and_firewalls_of_the_four_factions_are_rendered(self):
        ids = {i: k for k, ids, _, _ in self.buttons for i in ids}
        for h in ('MeshHack', 'WireHack', 'StreetHack', 'Hack'): self.assertIn(f'u2050.Power_{h}', ids)
        for u in ('MeshUplink', 'WireUplink', 'StreetUplink', 'HackUplink'): self.assertIn(f'u2050.Upgrade_{u}', ids)
        for fw in ('MeshFirewall', 'AirGap', 'Scrambler', 'Firewall'):
            self.assertTrue(ids[f'u2050.Upgrade_{fw}I'].endswith('-1'), fw)
            self.assertTrue(ids[f'u2050.Upgrade_{fw}II'].endswith('-2'), fw)

    def test_each_new_fi7_power_has_a_render_of_its_own_that_its_card_wears(self):
        ids = {i: k for k, ids, _, _ in self.buttons for i in ids}
        sciences = {e['id'] for e in entries('sciences')}
        planned = fi7_powers()
        self.assertEqual(len(planned), 16)   # 13 cards' powers and 3 superweapons (18 before Pack Up and Reroute left, 2026-11-25)
        for p in sorted(planned):
            self.assertIn(p, ids, p)
            self.assertTrue(ids[p].split('/')[1].startswith('power-'), p)
            card = p.replace('.Power_', '.Science_')
            if card in sciences: self.assertEqual(ids.get(card), ids[p], card)
        self.assertEqual(len({ids[p] for p in planned}), 16)

    def test_the_upgrade_tag_is_on_upgrades_only_and_a_level_on_each_step_of_a_promotion_or_firewall(self):
        upgrades = {u['id'] for u in entries('upgrades')}
        for key, ids, mark, level in self.buttons:
            slug = key.split('/')[1]
            self.assertIn(key.split('/')[0], FOLDERS, key)
            self.assertEqual(mark, slug.startswith('upgrade-'), key)
            if mark: self.assertTrue(set(ids) <= upgrades, key)
            m = re.search(r'-([123])$', slug)
            self.assertEqual(level, int(m.group(1)) if m and (slug.startswith('science-') or slug.startswith('upgrade-')) else None, key)

    def test_each_prompt_is_whole_and_each_entry_has_its_reference_and_its_picked_render(self):
        for key, e in self.spec['icons'].items():
            system, prompt = A.prompt_of(self.spec, key)
            self.assertNotIn('{', system, key)
            self.assertIn(e['label'], prompt, key)
            self.assertTrue(e['scene'].strip(), key)
            self.assertRegex(e['ref'], WIRO, key)
            self.assertRegex(e['render'], WIRO, key)
            corners = self.spec['corners']['tiered' if e.get('level') and e.get('mark') else 'upgrade' if e.get('mark') else 'default']
            self.assertIn(corners, system, key)   # an upgrade keeps its top right clear for the tag, a tiered one the upper right

    def test_argent_s_foe_is_dark_against_its_pale_units(self):
        system, _ = A.prompt_of(self.spec, 'argent/ability-brace')
        self.assertIn('enemy is in dark olive-drab and blackened gunmetal', system)
        for key in ('kiln/ability-grapple', 'fray/power-street-hack', 'null-directive/power-hack'):
            system, _ = A.prompt_of(self.spec, key)
            self.assertIn('enemy is in pale grey-white ceramic armour', system, key)


class Files(unittest.TestCase):
    def setUp(self):
        self.spec = A.load_spec()
        self.mark = U.load_plan()['mark']
        self.tag = G.load_spec()['level_tag']

    def test_every_button_has_its_bar_and_portrait_icon_and_every_render_its_master(self):
        for key in self.spec['icons']:
            f, slug = key.split('/')
            with Image.open(os.path.join(A.SKINS, f, 'ability-art', f'{slug}.webp')) as im: self.assertEqual(im.size, (1024, 1024), key)
            for k2, *_ in A.outputs(self.spec, key):
                for folder, px in (('icon', 256), ('icon512', 512)):
                    p = os.path.join(A.SKINS, k2.split('/')[0], folder, f'{k2.split("/")[1]}.webp')
                    with Image.open(p) as im: self.assertEqual(im.size, (px, px), p)

    def test_an_untagged_button_is_its_master_and_a_tagged_one_carries_the_tag_and_nothing_else(self):
        for key in self.spec['icons']:
            f, slug = key.split('/')
            # both softened a little, so two lossy encodes of a busy picture (the Mesh Firewall's) do not read as a different picture
            soft = lambda im: np.asarray(im.convert('RGB').filter(ImageFilter.GaussianBlur(2)), float)
            master = soft(Image.open(os.path.join(A.SKINS, f, 'ability-art', f'{slug}.webp')).resize((512, 512), Image.LANCZOS))
            for k2, _, mark, level in A.outputs(self.spec, key):
                diff = np.abs(soft(Image.fromarray(icon(k2).astype(np.uint8))) - master).max(2)
                keep = np.ones((512, 512), bool)
                if mark: keep[:round(512 * 0.5), round(512 * 0.7):] = False   # the upgrade tag (and a firewall's level under it)
                if level and not mark: keep[:round(512 * 0.3), :round(512 * 0.3)] = False   # a promotion's level, top left
                self.assertLess(diff[keep].mean(), 3, f'{k2}: the render itself, outside its tags')
                if mark or level: self.assertGreater(diff[~keep].mean(), 8, f'{k2}: a tag was drawn')

    def test_the_upgrade_tag_is_orange_top_right_on_every_upgrade(self):
        for key in self.spec['icons']:
            for k2, _, mark, _ in A.outputs(self.spec, key):
                if not mark: continue
                img = icon(k2, 'icon')
                corner = img[11:17, 198:204].mean((0, 1))   # the tag's top-left inner corner, clear of its glyph (as test_upgrade_icons reads it)
                self.assertLess(np.abs(corner - [255, 138, 31]).max(), 20, k2)

    def test_the_tow_winch_tag_sits_on_backdrop_not_on_the_towed_wreck(self):
        # solar.io, 2026-11-17: the first Tow Winch render had the wreck under the upgrade tag; the redo keeps the tag's square plain backdrop
        m = self.mark
        a = np.asarray(Image.open(os.path.join(A.SKINS, 'fray', 'ability-art', 'upgrade-tow-winch.webp')).convert('L'), float)
        px = a.shape[0]; s = round(px * m['size']); inset = round(px * m['inset'])
        under = a[inset:inset + s, px - inset - s:px - inset]   # where render_upgrade_icons.draw_mark puts the tag
        self.assertLess((under > 90).mean(), 0.02)

    def test_each_level_reads_as_its_number_of_strokes_at_256_and_85_px(self):
        t, m = self.tag, self.mark
        for key in self.spec['icons']:
            for k2, _, mark, level in A.outputs(self.spec, key):
                if not level: continue
                # a promotion's tag sits top left; a firewall's under its upgrade tag on the right edge (render_ability_icons.tagged)
                x0f = 1 - t['inset'] - t['size'] if mark else t['inset']
                y0f = t['inset'] + m['size'] + 0.02 if mark else t['inset']
                big = icon(k2, 'icon')
                for px in (256, 85):
                    img = big if px == 256 else np.asarray(Image.fromarray(big.astype(np.uint8)).resize((px, px), Image.LANCZOS), float)
                    y = round(px * (y0f + t['size'] / 2))
                    x0, x1 = round(px * (x0f + t['size'] * 0.15)), round(px * (x0f + t['size'] * 0.85))
                    self.assertEqual(strokes_across(img, y, x0, x1, bright=170 if px == 256 else 140), level, f'{k2} at {px} px')


class Wiro(unittest.TestCase):
    """A run is paid once: a task still running is polled with get_task, never started again (2026-11-15: re-calling run_model left nine paid renders unread)."""
    RUNNING = 'Task ID:** 6175001\n**Status:** task_queue'
    DONE = 'Status:** task_postprocess_end ![x](https://cdn1.wiro.ai/abc/6175001_Image0.webp)'

    def run_with(self, answers):
        calls = []

        def relay(tool, args, timeout=200):
            calls.append(tool)
            return answers.pop(0)
        with mock.patch.object(A, 'relay', relay), mock.patch.object(A, 'fetch', lambda url, out: None), mock.patch.object(A.time, 'sleep', lambda s: None):
            try:
                return A.run_model('m', {}, '/dev/null', 't')[0], calls
            except RuntimeError as e:
                return e, calls

    def test_a_task_still_running_is_polled_and_never_started_again(self):
        url, calls = self.run_with([self.RUNNING, self.RUNNING, self.DONE])
        self.assertEqual(url, 'https://cdn1.wiro.ai/abc/6175001_Image0.webp')
        self.assertEqual(calls, ['/misc/wiro/run_model', '/misc/wiro/get_task', '/misc/wiro/get_task'])

    def test_a_failed_task_is_reported_not_paid_for_again(self):
        err, calls = self.run_with([self.RUNNING, 'Task ID:** 6175001\n**Status:** task_error'])
        self.assertIsInstance(err, RuntimeError)
        self.assertEqual(calls.count('/misc/wiro/run_model'), 1)

    def test_a_call_refused_at_the_three_at_once_limit_made_no_task_and_is_sent_again(self):
        url, calls = self.run_with(['error: too many concurrent tasks', self.DONE])
        self.assertTrue(url.endswith('_Image0.webp'))
        self.assertEqual(calls, ['/misc/wiro/run_model', '/misc/wiro/run_model'])


if __name__ == '__main__':
    unittest.main()
