"""write_unit_pack.py unit_states: which clip plays under which model condition (a walker's legs while moving, a builder's work while constructing).
Run: python3 -m unittest tools/skin-art/test_unit_states.py"""
import json, os, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))


def states_of(clips, damaged=True):
    tmp = tempfile.mkdtemp(); build = os.path.join(tmp, 'build'); os.makedirs(os.path.join(build, 'models')); os.makedirs(os.path.join(build, 'anims'))
    names = ['u.glb'] + (['u_damaged.glb'] if damaged else [])
    for f in names: open(os.path.join(build, 'models', f), 'wb').write(b'glTF')
    open(os.path.join(build, 'anims', 'u.glb'), 'wb').write(b'glTF')
    unit = {'id': 'u.U', 'label': 'U', 'category': 'infantry', 'kinds': ['selectable'], 'key': 'u', 'build': build, 'clips': clips}
    spec = os.path.join(tmp, 'spec.json')
    json.dump({'faction': {'id': 'f', 'label': 'F', 'faction': 'fray'}, 'units': [unit]}, open(spec, 'w'))
    out = os.path.join(tmp, 'pack')
    subprocess.run([sys.executable, '-I', os.path.join(HERE, 'write_unit_pack.py'), out, 'test.pack', spec], check=True, capture_output=True)
    with open(os.path.join(out, 'visual-states', 'u.U.json')) as f: return json.load(f)['parts'][0]['states']


def clip_under(states, conds, model='models/u.glb'):
    """The clip of the state with exactly these conditions and model, or None."""
    for s in states:
        if sorted(s['conditions'][0]) == sorted(conds) and s['model'] == model: return [a['clip'] for a in s['animations']]
    return None


SOLDIER = ['idle', 'fall', 'run', 'shoot', 'walk']


class Walker(unittest.TestCase):
    def test_legs_play_only_while_moving(self):
        st = states_of(['u.walk'])
        self.assertEqual(clip_under(st, ['moving']), ['u.walk'])
        self.assertEqual(clip_under(st, []), [])            # standing still: the model's rest pose, no clip

    def test_every_damage_look_walks_too(self):
        st = states_of(['u.walk'])
        for dmg in (['damaged'], ['reallyDamaged']):
            self.assertEqual(clip_under(st, dmg + ['moving'], 'models/u_damaged.glb'), ['u.walk'])
            self.assertEqual(clip_under(st, dmg, 'models/u_damaged.glb'), [])

    def test_idle_and_build_clips_are_not_mistaken_for_a_walk(self):
        st = states_of(['u.idle', 'u.build'])
        self.assertEqual(clip_under(st, []), ['u.idle'])
        self.assertEqual(clip_under(st, ['activelyConstructing']), ['u.build'])
        self.assertIsNone(clip_under(st, ['moving']))

    def test_the_first_state_is_the_default(self):
        self.assertEqual(states_of(['u.walk'])[0]['conditions'], [[]])


class Builder(unittest.TestCase):
    def test_a_soldier_with_a_work_clip_works_while_constructing(self):
        st = states_of(SOLDIER + ['work'], damaged=False)
        self.assertEqual(clip_under(st, ['activelyConstructing']), ['work'])
        self.assertEqual(clip_under(st, ['moving']), ['walk'])
        self.assertEqual(clip_under(st, []), ['idle'])

    def test_a_soldier_without_one_has_no_work_state(self):
        st = states_of(SOLDIER, damaged=False)
        self.assertIsNone(clip_under(st, ['activelyConstructing']))
        self.assertEqual(len(st), 4)


if __name__ == '__main__':
    unittest.main()
