"""write_unit_pack.py "partsWhen": a group drawn only under a model condition (the Cargo Drone's slung crate, shown while `loaded`).
Run: python3 -m unittest tools/skin-art/test_parts_when.py"""
import json, os, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))


def write_pack(parts_when):
    tmp = tempfile.mkdtemp(); build = os.path.join(tmp, 'build'); os.makedirs(os.path.join(build, 'models'))
    for f in ('drone.glb', 'drone_damaged.glb'): open(os.path.join(build, 'models', f), 'wb').write(b'glTF')
    open(os.path.join(build, 'models', 'drone_wreck.glb'), 'wb').write(b'glTF')
    unit = {'id': 'u.Drone', 'label': 'Drone', 'category': 'aircraft', 'kinds': ['aircraft'], 'key': 'drone', 'build': build, 'clips': [], 'wreck': True}
    if parts_when: unit['partsWhen'] = parts_when
    spec = os.path.join(tmp, 'spec.json')
    json.dump({'faction': {'id': 'f', 'label': 'F', 'faction': 'argent'}, 'units': [unit]}, open(spec, 'w'))
    out = os.path.join(tmp, 'pack')
    subprocess.run([sys.executable, '-I', os.path.join(HERE, 'write_unit_pack.py'), out, 'test.pack', spec], check=True, capture_output=True)
    with open(os.path.join(out, 'visual-states', 'u.DroneWreck.json')) as f: write_pack.wreck = json.load(f)['parts'][0]['states']
    with open(os.path.join(out, 'visual-states', 'u.Drone.json')) as f: return json.load(f)['parts'][0]['states']


class PartsWhen(unittest.TestCase):
    def test_without_it_nothing_is_hidden(self):
        self.assertTrue(all(s['hiddenNodes'] == [] for s in write_pack(None)))

    def test_hidden_by_default_and_shown_by_the_condition(self):
        states = write_pack({'CRATE': ['loaded']})
        shown = [s for s in states if s['hiddenNodes'] == []]
        hidden = [s for s in states if s['hiddenNodes'] == ['CRATE_MESH']]
        self.assertEqual(len(shown) + len(hidden), len(states))
        self.assertTrue(shown and hidden)
        self.assertTrue(all('loaded' in s['conditions'][0] for s in shown))
        self.assertTrue(all('loaded' not in s['conditions'][0] for s in hidden))
        # the base state (no condition) hides the crate; every damage state has a `loaded` twin that shows it
        self.assertEqual(states[0]['conditions'], [[]]); self.assertEqual(states[0]['hiddenNodes'], ['CRATE_MESH'])
        self.assertEqual(sorted(tuple(s['conditions'][0]) for s in shown),
                         sorted(tuple(sorted(set(h['conditions'][0]) | {'loaded'})) for h in hidden))
        self.assertEqual([s['model'] for s in hidden], [s['model'] for s in shown])

    def test_the_wreck_never_carries_the_load(self):
        write_pack({'CRATE': ['loaded']}); self.assertEqual(write_pack.wreck[0]['hiddenNodes'], ['CRATE_MESH'])


if __name__ == '__main__':
    unittest.main()
