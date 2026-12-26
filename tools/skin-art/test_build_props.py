"""Offline tests for build_props.py (no Blender, no network, no credits): one run at a time per prop.
Run: python3 -m unittest tools/skin-art/test_build_props.py"""
import importlib.util, json, os, subprocess, sys, tempfile, unittest

spec = importlib.util.spec_from_file_location('build_props', os.path.join(os.path.dirname(__file__), 'build_props.py'))
bp = importlib.util.module_from_spec(spec); spec.loader.exec_module(bp)


class OneRunPerProp(unittest.TestCase):
    def setUp(self):
        self.b = {'work': tempfile.mkdtemp()}
        self.p = {'key': 'CarSedan#3', 'name': 'CarSedan', 'slug': 'carsedan-3', 'source': 'tripo'}
        self.lock = os.path.join(self.b['work'], 'carsedan-3', '.lock')

    def hold(self, pid):
        os.makedirs(os.path.dirname(self.lock), exist_ok=True)
        open(self.lock, 'w').write(str(pid))

    def test_a_prop_another_live_run_holds_is_left_alone(self):
        sleeper = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'])
        try:
            self.hold(sleeper.pid)
            self.assertFalse(bp.take_lock(self.b, self.p))
            stages = []
            real = dict(bp.RUN)
            bp.RUN.update({k: (lambda b, p, s, k=k: stages.append(k)) for k in real})
            try: bp.run_prop(self.b, self.p, None)
            finally: bp.RUN.update(real)
            self.assertEqual(stages, [])   # no stage ran: no Tripo task bought twice
            self.assertEqual(open(self.lock).read(), str(sleeper.pid))   # and the holder's lock is untouched
        finally:
            sleeper.kill(); sleeper.wait()

    def test_a_dead_runs_lock_is_taken_over_and_dropped_after_the_run(self):
        done = subprocess.run([sys.executable, '-c', 'import os; print(os.getpid())'], capture_output=True, text=True)
        self.hold(int(done.stdout))   # that process has exited
        stages = []
        real = dict(bp.RUN)
        def concept(b, p, s): stages.append('concept'); raise bp.Review('look at it')
        bp.RUN['concept'] = concept
        try: bp.run_prop(self.b, self.p, None)
        finally: bp.RUN.update(real)
        self.assertEqual(stages, ['concept'])
        self.assertFalse(os.path.exists(self.lock))
        self.assertEqual(json.load(open(os.path.join(self.b['work'], 'carsedan-3', 'state.json')))['review'], 'concept')


class SquareApproval(unittest.TestCase):
    """A building's orient yaw must put its walls square to the footprint (CivHouse stood 28 degrees skewed at a bare quarter turn)."""
    def approve(self, cls, square, yaw, **kw):
        work = tempfile.mkdtemp(); p = {'key': 'CivHouse', 'name': 'CivHouse', 'slug': 'civhouse', 'source': 'tripo', 'class': cls}
        b = {'work': work, 'props': [p]}
        os.makedirs(os.path.join(work, 'civhouse')); json.dump({'done': {}, 'review': 'orient', 'orient_square': square},
                                                                open(os.path.join(work, 'civhouse', 'state.json'), 'w'))
        a = type('A', (), dict(name='CivHouse', stage='orient', yaw=yaw, views=None, allow_skew=kw.get('allow_skew', False)))
        bp.cmd_approve(b, a)
        return json.load(open(os.path.join(work, 'civhouse', 'state.json')))

    def test_skew_is_zero_at_a_quarter_turn_plus_the_square_turn(self):
        for q in (0, 90, 180, 270, -90): self.assertAlmostEqual(bp.orient_skew(q - 27.95, -27.95), 0, places=6)
        self.assertAlmostEqual(abs(bp.orient_skew(0, -27.95)), 27.95, places=6)   # the old CivHouse approval
        self.assertAlmostEqual(abs(bp.orient_skew(90, 5.65)), 5.65, places=6)

    def test_a_skewed_building_yaw_is_refused(self):
        with self.assertRaises(SystemExit): self.approve('building', -27.95, 0.0)
        with self.assertRaises(SystemExit): self.approve('building', 35.9, 90.0)

    def test_a_squared_building_yaw_is_approved(self):
        st = self.approve('building', -27.95, 62.05)
        self.assertEqual(st['approved']['orient']['yaw'], 62.05); self.assertIsNone(st['review'])

    def test_skew_can_be_kept_on_request_and_wrecks_are_not_checked(self):
        self.approve('building', -27.95, 0.0, allow_skew=True)
        self.approve('wreck', -38.75, 0.0)


if __name__ == '__main__':
    unittest.main()
