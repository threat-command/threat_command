"""Offline tests for build_units.py's control flow (no network, no Blender): stage order, review stops, approvals,
resuming, failure isolation, the credit cap. Run: python3 -m unittest tools/skin-art/test_build_units.py"""
import argparse, importlib.util, json, os, tempfile, unittest

spec = importlib.util.spec_from_file_location('build_units', os.path.join(os.path.dirname(__file__), 'build_units.py'))
bu = importlib.util.module_from_spec(spec); spec.loader.exec_module(bu)


class Fixture(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.path = os.path.join(self.tmp, 'batch.json')
        json.dump({'work': 'work', 'pack': 'pack', 'pack_id': 'test.pack', 'faction': {'id': 'f', 'label': 'F', 'faction': 'argent'},
                   'units': [{'id': 'u.Tank', 'slug': 'tank', 'kind': 'tank'}, {'id': 'u.Man', 'slug': 'man', 'kind': 'infantry'},
                             {'id': 'u.Hall', 'slug': 'hall', 'kind': 'structure'}]}, open(self.path, 'w'))
        self.b = bu.load_batch(self.path); os.makedirs(self.b['work'], exist_ok=True)
        self.saved_run = dict(bu.RUN); self.calls = []

    def tearDown(self):
        bu.RUN.clear(); bu.RUN.update(self.saved_run)

    def unit(self, slug): return next(u for u in self.b['units'] if u['slug'] == slug)

    def stub(self, reviews=(), fail=None, cost=None):
        """Every stage records its call; stages in `reviews` stop for review; `fail` raises; `cost` spends via the ledger."""
        def make(st):
            def run(b, u, s, budget):
                self.calls.append((u['slug'], st))
                if cost: budget.check(cost); bu.ledger(b, u, st, {'task_id': 't', 'status': 'success', 'credits_consumed': cost})
                if st == fail: raise RuntimeError('boom')
                if st in reviews: raise bu.Review(f'{st} needs a look')
            return run
        self.calls.clear()
        for st in bu.STAGES: bu.RUN[st] = make(st)

    def approve(self, slug, stage, **kw):
        ns = argparse.Namespace(unit=slug, stage=stage, views=kw.get('views'), groups=kw.get('groups'), yaw=kw.get('yaw'), level=kw.get('level', False))
        bu.cmd_approve(self.b, ns)


class StageOrder(Fixture):
    def test_infantry_starts_with_concept_and_others_skip_it(self):
        self.assertEqual(bu.next_stage(self.unit('man'), {'done': {}}), 'concept')
        self.assertEqual(bu.next_stage(self.unit('tank'), {'done': {}}), 'views')
        self.assertIsNone(bu.next_stage(self.unit('tank'), {'done': {s: 1 for s in bu.STAGES if s != 'concept'}}))

    def test_kind_defaults_fill_size_and_label(self):
        self.assertEqual(self.unit('man')['size'], 1.8)
        self.assertEqual(self.unit('tank')['size'], 9.0)
        self.assertEqual(self.unit('hall')['label'], 'Hall')


class Reviews(Fixture):
    def test_review_stops_the_unit_and_approve_resumes_it(self):
        self.stub(reviews={'views'})
        b, u = self.b, self.unit('tank')
        self.assertEqual(bu.advance(b, u, bu.Budget(b, None)), 'waiting for review: views')
        self.assertEqual(bu.advance(b, u, bu.Budget(b, None)), 'waiting for review: views')   # a rerun does not repeat it
        self.assertEqual(self.calls.count(('tank', 'views')), 1)
        self.approve('tank', 'views', views='front,right')
        self.assertEqual(bu.advance(b, u, bu.Budget(b, None)), 'done')
        self.assertEqual([c[1] for c in self.calls], ['views', 'model', 'parts', 'orient', 'build'])
        self.assertEqual(bu.load_state(b, u)['approved']['views'], {'views': ['front', 'right']})

    def test_approve_refuses_a_view_set_without_the_front(self):
        self.stub(reviews={'views'}); bu.advance(self.b, self.unit('tank'), bu.Budget(self.b, None))
        with self.assertRaises(SystemExit): self.approve('tank', 'views', views='left,right')

    def test_approve_refuses_a_stage_that_is_not_waiting(self):
        self.stub(reviews={'views'}); bu.advance(self.b, self.unit('tank'), bu.Budget(self.b, None))
        with self.assertRaises(SystemExit): self.approve('tank', 'orient', yaw=90)

    def test_redo_forgets_the_stage_and_everything_after(self):
        self.stub(); b, u = self.b, self.unit('tank')
        self.assertEqual(bu.advance(b, u, bu.Budget(b, None)), 'done')
        bu.cmd_redo(b, argparse.Namespace(unit='tank', stage='parts'))
        s = bu.load_state(b, u)
        self.assertEqual(sorted(s['done']), ['model', 'views'])
        self.calls.clear(); bu.advance(b, u, bu.Budget(b, None))
        self.assertEqual([c[1] for c in self.calls], ['parts', 'orient', 'build'])


class Failures(Fixture):
    def test_a_failure_stops_only_that_unit_and_is_retried_next_run(self):
        self.stub(fail='model'); b = self.b
        self.assertEqual(bu.advance(b, self.unit('tank'), bu.Budget(b, None)), 'failed: model')
        self.assertIn('model: boom', bu.load_state(b, self.unit('tank'))['error'])
        self.stub()   # (a fresh stub also clears the recorded calls)
        self.assertEqual(bu.advance(b, self.unit('hall'), bu.Budget(b, None)), 'done')
        self.assertEqual(bu.advance(b, self.unit('tank'), bu.Budget(b, None)), 'done')   # retried from model, not from views
        self.assertEqual([c for c in self.calls if c[0] == 'tank'], [('tank', 'model'), ('tank', 'parts'), ('tank', 'orient'), ('tank', 'build')])

    def test_the_credit_cap_stops_before_spending_past_it(self):
        self.stub(cost=40); b = self.b
        budget = bu.Budget(b, 100)
        self.assertTrue(bu.advance(b, self.unit('tank'), budget).startswith('stopped'))
        self.assertEqual(bu.spent(b), 80.0)   # views 40 + model 40; parts (another 40) would pass 100
        self.assertEqual(bu.next_stage(self.unit('tank'), bu.load_state(b, self.unit('tank'))), 'parts')


class Clips(Fixture):
    def test_idle_is_the_first_clip_so_the_game_plays_it_by_default(self):
        b, u = self.b, self.unit('man')
        out = os.path.join(b['work'], 'man', 'out'); os.makedirs(os.path.join(out, 'models'), exist_ok=True)
        json.dump({'stats': {'clips': ['fall', 'idle', 'run', 'shoot', 'walk']}}, open(os.path.join(out, 'man-build.json'), 'w'))
        saved = bu.blender, bu.task_glb
        bu.blender = lambda *a, **k: []; bu.task_glb = lambda *a, **k: 'x.glb'
        try:
            s = {'approved': {}}; bu.st_build(b, u, s, bu.Budget(b, None))
        finally: bu.blender, bu.task_glb = saved
        self.assertEqual(s['clips'], ['idle', 'fall', 'run', 'shoot', 'walk'])


class Unarmed(Fixture):
    def test_infantry_without_a_weapon_is_rigged_but_gets_no_weapon_model(self):
        b, u = self.b, self.unit('man')
        made = []; saved = bu.tripo, bu.blender, bu.task_glb
        bu.tripo = lambda b_, u_, s_, stage, name, *a, **k: made.append(name) or {'task_id': name, 'output': {}}
        envs = []; bu.blender = lambda script, args, env=None, **k: envs.append(env or {}) or []
        bu.task_glb = lambda *a, **k: 'x.glb'
        try:
            s = {'tasks': {'model': 'm'}, 'concept': {'body': 'https://x/body.webp', 'weapon': None}, 'approved': {}}
            bu.st_parts(b, u, s, bu.Budget(b, None))
            out = os.path.join(bu.unit_dir(b, u), 'out'); os.makedirs(os.path.join(out, 'models'), exist_ok=True)
            json.dump({'stats': {}}, open(os.path.join(out, 'man-build.json'), 'w'))
            bu.st_build(b, u, s, bu.Budget(b, None))
        finally: bu.tripo, bu.blender, bu.task_glb = saved
        self.assertEqual(made, ['rigcheck', 'rig', 'anims'])
        self.assertNotIn('WEAPON', envs[0])


class Grade(Fixture):
    def test_lift_matches_the_concept_and_never_darkens(self):
        self.assertEqual(bu.lift_for(114.4, 84.7), 155)   # Levy: textures darker than the concept
        self.assertEqual(bu.lift_for(106.6, 125.2), 115)  # Camp: already as bright, still gets the gain
        self.assertEqual(bu.lift_for(250.0, 50.0), 175)   # capped

    def test_measure_lift_compares_the_front_view_with_the_flat_render(self):
        b, u = self.b, self.unit('tank')
        d = bu.unit_dir(b, u); os.makedirs(d, exist_ok=True); open(os.path.join(d, 'views-front_view.jpeg'), 'w').close()
        saved = bu.blender, bu.concept_luma
        bu.blender = lambda *a, **k: ['UNIT albedo 80.0']; bu.concept_luma = lambda p: 120.0
        try: self.assertEqual(bu.measure_lift(b, u, os.path.join(d, 'out')), 172)
        finally: bu.blender, bu.concept_luma = saved

    def test_a_units_lift_overrides_the_measurement_and_is_recorded(self):
        b, u = self.b, dict(self.unit('tank'), lift=120)
        out = os.path.join(bu.unit_dir(b, u), 'out'); os.makedirs(os.path.join(out, 'models'), exist_ok=True)
        json.dump({'stats': {}}, open(os.path.join(out, 'tank-build.json'), 'w'))
        saved = bu.blender, bu.measure_lift, bu.task_glb
        bu.blender = lambda *a, **k: []; bu.task_glb = lambda *a, **k: 'x.glb'
        bu.measure_lift = lambda *a: self.fail('measured despite an override')
        try:
            s = {'approved': {}}; bu.st_build(b, u, s, bu.Budget(b, None))
        finally: bu.blender, bu.measure_lift, bu.task_glb = saved
        self.assertEqual(s['lift'], 120)
        self.assertIn('UNIT grade 130 120 4', open(os.path.join(bu.unit_dir(b, u), 'build.txt')).read())


class GradePass(Fixture):
    """Which units st_build sends through glb_saturate.py, and with what."""
    def graded(self, u):
        b = self.b; out = os.path.join(bu.unit_dir(b, u), 'out'); os.makedirs(os.path.join(out, 'models'), exist_ok=True)
        open(os.path.join(out, 'models', 'm.glb'), 'w').close()
        json.dump({'stats': {}}, open(os.path.join(out, f'{u["slug"]}-build.json'), 'w'))
        calls = []
        def run(cmd, **k):
            calls.append(cmd[3:]); open(cmd[4], 'w').close()
        saved = bu.blender, bu.measure_lift, bu.task_glb, bu.subprocess.run, bu.markers_sheet
        bu.blender = lambda *a, **k: []; bu.task_glb = lambda *a, **k: 'x.glb'; bu.measure_lift = lambda *a: 135
        bu.subprocess.run = run; bu.markers_sheet = lambda *a: None
        try: bu.st_build(b, u, {'approved': {}}, bu.Budget(b, None))
        finally: bu.blender, bu.measure_lift, bu.task_glb, bu.subprocess.run, bu.markers_sheet = saved
        return [c[-3:] for c in calls]

    def test_infantry_are_graded_with_the_measured_lift(self):
        self.assertEqual(self.graded(self.unit('man')), [['130', '135', '4']])

    def test_a_units_lift_and_contrast_override_the_defaults(self):
        self.assertEqual(self.graded(dict(self.unit('man'), lift=140, grade_contrast=6)), [['130', '140', '6']])

    def test_a_unit_can_opt_out_and_the_other_kinds_stay_ungraded(self):
        self.assertEqual(self.graded(dict(self.unit('man'), grade=False)), [])
        self.assertEqual(self.graded(self.unit('tank')), [])


class Gear(Fixture):
    """The running-gear field (W6/W7): it must match the approved groups, and reaches bl_unit.py as GEAR."""
    TREADS = {'TREADSL': {'parts': [1]}, 'TREADSR': {'parts': [2]}}
    TIRES = {'TIRE_FL': {'parts': [3], 'pivot': 'axle'}, 'TIRE_RR': {'parts': [4], 'pivot': 'axle'}}

    def test_tracks_need_both_belts_and_no_tyres(self):
        u = self.unit('tank')
        self.assertEqual(bu.check_gear(u, 'tracks', self.TREADS), [])
        with self.assertRaises(RuntimeError): bu.check_gear(u, 'tracks', {'TREADSL': {'parts': [1]}})
        self.assertEqual(bu.check_gear(u, 'tracks', {'TREADSL': {'parts': [1]}, 'TREADSL2': {'parts': [3]}, 'TREADSR': {'parts': [2]}, 'TREADSR2': {'parts': [4]}}), [])   # a pod per belt
        with self.assertRaises(RuntimeError): bu.check_gear(u, 'tracks', {'TREADSL': {'parts': [1]}, 'TREADSL2': {'parts': [3]}})
        with self.assertRaises(RuntimeError): bu.check_gear(u, 'tracks', {**self.TREADS, **self.TIRES})

    def test_wheels_need_a_tyre_group_or_a_tires_side_and_no_belts(self):
        u = self.unit('tank')
        self.assertEqual(bu.check_gear(u, 'wheels', self.TIRES), [])
        self.assertEqual(bu.check_gear(u, 'wheels', {'SIDE': {'parts': [1], 'tires': 'left'}}), [])
        with self.assertRaises(RuntimeError): bu.check_gear(u, 'wheels', {'TURRET': {'parts': [1]}})
        with self.assertRaises(RuntimeError): bu.check_gear(u, 'wheels', {**self.TIRES, **self.TREADS})

    def test_hover_legs_and_none_have_no_running_gear_groups(self):
        u = self.unit('tank')
        for gear in ('hover', 'legs', 'none'):
            self.assertEqual(bu.check_gear(u, gear, {'TURRET': {'parts': [1]}}), [])
            with self.assertRaises(RuntimeError): bu.check_gear(u, gear, self.TIRES)
            with self.assertRaises(RuntimeError): bu.check_gear(u, gear, self.TREADS)

    def test_a_ground_unit_with_no_gear_builds_with_a_warning_and_others_do_not(self):
        self.assertEqual(len(bu.check_gear(self.unit('tank'), '', {})), 1)
        self.assertEqual(bu.check_gear(self.unit('hall'), '', {}), [])
        self.assertEqual(bu.check_gear(self.unit('man'), '', {}), [])

    def test_an_unknown_gear_in_the_batch_is_refused(self):
        b = json.load(open(self.path)); b['units'][0]['gear'] = 'wings'; json.dump(b, open(self.path, 'w'))
        with self.assertRaises(SystemExit): bu.load_batch(self.path)

    def test_gear_comes_from_the_batch_or_the_parts_review_and_reaches_the_build_env(self):
        u = dict(self.unit('tank'), gear='wheels')
        self.assertEqual(bu.gear_of(u, {}), 'wheels')
        self.assertEqual(bu.gear_of(self.unit('tank'), {'approved': {'parts': {'gear': 'tracks'}}}), 'tracks')
        self.assertEqual(bu.unit_env(u, {})['GEAR'], 'wheels')
        self.assertNotIn('GEAR', bu.unit_env(self.unit('tank'), {}))

    def test_a_build_with_the_wrong_groups_fails_before_blender_runs(self):
        b, u = self.b, dict(self.unit('tank'), gear='tracks')
        saved = bu.blender, bu.task_glb
        bu.blender = lambda *a, **k: self.fail('ran blender'); bu.task_glb = lambda *a, **k: 'x.glb'
        try:
            with self.assertRaises(RuntimeError): bu.st_build(b, u, {'approved': {'parts': {'groups': self.TIRES}}}, bu.Budget(b, None))
        finally: bu.blender, bu.task_glb = saved

    def test_approve_records_the_gear_and_exhaust_overrides_reach_the_env(self):
        self.stub(reviews={'parts'}); b = self.b; bu.advance(b, self.unit('tank'), bu.Budget(b, None))
        ns = argparse.Namespace(unit='tank', stage='parts', views=None, groups='{}', yaw=None, level=False, gear='hover')
        bu.cmd_approve(b, ns)
        self.assertEqual(bu.load_state(b, self.unit('tank'))['approved']['parts'], {'groups': {}, 'gear': 'hover'})
        self.assertEqual(bu.unit_env(dict(self.unit('tank'), exhaust=[]), {})['EXHAUST'], '[]')
        self.assertEqual(json.loads(bu.unit_env(dict(self.unit('tank'), exhaust=[[1, 2, 3]]), {})['EXHAUST']), [[1, 2, 3]])
        self.assertNotIn('EXHAUST_ONLY', bu.unit_env(dict(self.unit('tank'), exhaust=[[1, 2, 3]]), {}))
        self.assertEqual(bu.unit_env(dict(self.unit('tank'), exhaust=[[1, 2, 3]], exhaust_only=True), {})['EXHAUST_ONLY'], '1')

    def test_the_emissive_pass_passes_the_hue_and_its_reaches(self):
        # Argent's cyan (the Stratos ring, the Canopy dome) glows through the same pass as the Null Directive's red
        calls = []; saved = bu.subprocess.run
        bu.subprocess.run = lambda args, **kw: (calls.append(args), open(args[3], 'w').close())
        try:
            u = dict(self.unit('tank'), emissive=1.0); m = os.path.join(bu.unit_dir(self.b, u), 'out', 'models'); os.makedirs(m)
            for f in ('tank.glb', 'tank_wreck.glb'): open(os.path.join(m, f), 'w').close()
            bu.emissive_pass(self.b, u)
            bu.emissive_pass(self.b, dict(u, emissive_hue=189, emissive_neg=15, emissive_reach=15))
        finally: bu.subprocess.run = saved
        self.assertEqual([c[4:] for c in calls], [['1.0', '8', '0', '8'], ['1.0', '15', '189', '15']])   # the wreck gets none


class KeepUv(Fixture):
    def test_rigged_infantry_keep_the_generators_maps_at_both_levels_of_detail(self):
        # a rebaked LOD1 of a skinned body came out sparse and nearly black (a sliver soup of islands); both levels reuse Tripo's UVs and maps instead
        self.assertEqual(set(bu.KINDS['infantry']['keep_uv'].split(',')), {'lod0', 'lod1'})
        s = {'approved': {}}; env = bu.unit_env(self.unit('man'), s)
        self.assertEqual(env['RIGGED'], '1')


class Wrecks(Fixture):
    def setUp(self):
        super().setUp(); self.saved_bl = bu.blender; self.runs = []
        bu.blender = lambda script, args, env=None, timeout=3600: self.runs.append((script, args)) or ['WRECK done']

    def tearDown(self):
        bu.blender = self.saved_bl; super().tearDown()

    def built(self, slug):
        m = os.path.join(bu.unit_dir(self.b, self.unit(slug)), 'out', 'models'); os.makedirs(m, exist_ok=True)
        open(os.path.join(m, f'{slug}_lod1.glb'), 'w').close(); return m

    WALKER = {'approved': {'parts': {'gear': 'legs', 'groups': {'LEG_1': {'parts': [1]}, 'LEG_2': {'parts': [2]}, 'BARREL': {'parts': [3]}}}}}

    def test_aircraft_and_structures_get_the_procedural_wreck_and_tanks_and_men_do_not(self):
        self.built('tank'); self.built('man'); self.built('hall')
        self.assertEqual(bu.make_wreck(self.b, self.unit('tank'), {}), []); self.assertEqual(bu.make_wreck(self.b, self.unit('man'), {}), [])
        self.assertEqual(self.runs, [])   # a tank keeps bl_unit's slumped wreck, an infantryman has none
        bu.make_wreck(self.b, self.unit('hall'), {})
        (script, args), = self.runs
        m = os.path.join(bu.unit_dir(self.b, self.unit('hall')), 'out', 'models')
        self.assertEqual(script, 'bl_wreck.py')
        self.assertEqual(args[:4], [os.path.join(m, 'hall_lod1.glb'), os.path.join(m, 'hall_wreck.glb'), 'HALL', 'structure'])

    def test_it_needs_the_built_game_model(self):
        with self.assertRaises(RuntimeError): bu.make_wreck(self.b, self.unit('hall'), {})

    def test_a_ground_unit_on_legs_gets_the_collapsed_walker_and_no_other_gear_does(self):
        m = self.built('tank'); parts = self.WALKER['approved']['parts']
        for gear in ('tracks', 'wheels', 'hover', 'none'):
            self.assertEqual(bu.make_wreck(self.b, self.unit('tank'), {'approved': {'parts': {**parts, 'gear': gear}}}), [], gear)
        self.assertEqual(bu.make_wreck(self.b, self.unit('tank'), {'approved': {'parts': {'gear': 'legs', 'groups': {'BARREL': {'parts': [3]}}}}}), [])   # its legs are not cut free
        self.assertEqual(self.runs, [])
        self.assertEqual(bu.make_wreck(self.b, self.unit('tank'), self.WALKER), ['WRECK done'])
        self.assertEqual(self.runs, [('bl_wreck.py', [os.path.join(m, 'tank_lod1.glb'), os.path.join(m, 'tank_wreck.glb'), 'TANK', 'walker', '9.0'])])
        self.assertEqual(bu.wreck_kind(self.unit('hall'), self.WALKER), 'structure')

    def test_the_wrecks_command_remakes_every_built_structure_and_aircraft_only(self):
        self.built('hall'); self.built('tank'); saved = bu.blenders_running; bu.blenders_running = lambda: 0
        try: bu.cmd_wrecks(self.b, argparse.Namespace(only=None, jobs=1))
        finally: bu.blenders_running = saved
        self.assertEqual([a[1][2] for a in self.runs], ['HALL'])

    def test_the_wrecks_command_remakes_a_walker_only_when_it_is_named(self):
        self.built('hall'); self.built('tank'); bu.save_state(self.b, self.unit('tank'), {'done': {}, **self.WALKER}); saved = bu.blenders_running; bu.blenders_running = lambda: 0
        try:
            bu.cmd_wrecks(self.b, argparse.Namespace(only=None, jobs=1)); self.assertEqual([a[1][2:4] for a in self.runs], [['HALL', 'structure']])
            self.runs.clear(); bu.cmd_wrecks(self.b, argparse.Namespace(only='u.Tank', jobs=1)); self.assertEqual([a[1][2:4] for a in self.runs], [['TANK', 'walker']])
        finally: bu.blenders_running = saved


class Pack(Fixture):
    """`pack` with a real write_unit_pack.py: a batch shares its pack with units another spec built."""
    def built(self, root, slug):
        for d in ('models', 'anims'): os.makedirs(os.path.join(root, d), exist_ok=True)
        for f in (f'models/{slug}.glb', f'models/{slug}_damaged.glb', f'models/{slug}_wreck.glb', f'anims/{slug}.glb'): open(os.path.join(root, f), 'w').close()

    def pack(self, **batch):
        doc = json.load(open(self.path)); doc.update(batch); doc['units'] = [{'id': 'u.Tank', 'slug': 'tank', 'kind': 'tank', 'tripo_model': 'v3.5-20261108', 'recoil': {'bone': 'BARREL', 'initialSpeed': 0.6, 'maxDistance': 1.1, 'damping': 0.4, 'settleSpeed': 0.04}}, doc['units'][1]]
        json.dump(doc, open(self.path, 'w')); b = bu.load_batch(self.path); u = b['units'][0]
        self.built(os.path.join(bu.unit_dir(b, u), 'out'), 'tank'); bu.save_state(b, u, {'done': {s: 1 for s in bu.STAGES}, 'clips': ['tank.idle'], 'turret': {'yaw': 'TURRET', 'pitch': 'BARREL'}})
        bu.cmd_pack(b, None); read = lambda f: json.load(open(os.path.join(b['pack'], f))); return read

    def test_the_units_of_pack_with_stay_beside_the_batchs(self):
        self.built(os.path.join(self.tmp, 'hand'), 'plane')
        json.dump({'faction': {'id': 'f', 'label': 'F', 'faction': 'argent'}, 'generator': 'by hand', 'units': [{'id': 'u.Plane', 'label': 'Plane', 'category': 'aircraft', 'kinds': ['aircraft'], 'key': 'plane', 'build': os.path.join(self.tmp, 'hand'), 'wreck': True}]},
                  open(os.path.join(self.tmp, 'hand.json'), 'w'))
        read = self.pack(pack_with=['hand.json'])
        self.assertEqual([u['id'] for u in read('units.json')['units']], ['u.Plane', 'u.PlaneWreck', 'u.Tank', 'u.TankWreck'])   # the soldier is not built yet
        self.assertEqual(sorted(read('bindings.json')['bindings']), ['u.Plane', 'u.PlaneWreck', 'u.Tank', 'u.TankWreck'])
        self.assertEqual(read('pack.json')['generator']['name'], 'by hand; skin-art (Tripo H3.5 multiview + Blender)')

    def test_the_recoil_and_the_turret_reach_the_visual_states(self):
        part = self.pack()('visual-states/u.Tank.json')['parts'][0]
        self.assertEqual(part['recoil'], {'initialSpeed': 0.6, 'maxDistance': 1.1, 'damping': 0.4, 'settleSpeed': 0.04})
        for s in part['states']: self.assertEqual((s['fireBones'][0]['recoilBone'], s['turrets'][0]['yawNode'], s['turrets'][0]['pitchNode']), ('BARREL', 'TURRET', 'BARREL'))


class Shape(Fixture):
    def test_a_listed_unit_is_reshaped_on_every_model_but_a_wreck_made_afterwards(self):
        import glb_reshape
        saved = glb_reshape.load_spec, glb_reshape.apply_file; done = []
        def fake(src, dst, spec): done.append(os.path.basename(src)); open(dst, 'w').close(); return [spec]
        glb_reshape.load_spec, glb_reshape.apply_file = lambda: {'tank': 'longer', 'hall': 'taller'}, fake
        try:
            for slug in ('tank', 'hall', 'man'):
                out = os.path.join(bu.unit_dir(self.b, self.unit(slug)), 'out'); [os.makedirs(os.path.join(out, d)) for d in ('models', 'anims')]
                for f in (f'models/{slug}.glb', f'models/{slug}_lod1.glb', f'models/{slug}_wreck.glb', f'anims/{slug}.glb'): open(os.path.join(out, f), 'w').close()
                bu.shape_pass(self.b, self.unit(slug))
        finally: glb_reshape.load_spec, glb_reshape.apply_file = saved
        self.assertEqual(done, ['tank.glb', 'tank_lod1.glb', 'tank_wreck.glb', 'tank.glb', 'hall.glb', 'hall_lod1.glb', 'hall.glb'])   # a structure's ruin is made from the reshaped model; the man is not listed


class Walk(Fixture):
    """The "walk" field: the clip is drawn from the built model, last, and an old clip is never reshaped."""
    WALK = {'legs': [{'chain': ['LEG_1_THIGH', 'LEG_1_KNEE', 'LEG_1_SHIN', 'LEG_1'], 'phase': 0}], 'seconds': 1.0, 'stride': 1.7}

    def test_the_walk_command_draws_the_named_units_clip_once_in_its_list(self):
        self.unit('tank')['walk'] = self.WALK; saved = bu.subprocess.run; ran = []
        def fake(cmd, **k): ran.append(cmd); return argparse.Namespace(returncode=0, stdout='walk 1.0 s', stderr='')
        bu.subprocess.run = fake
        try:
            for only in ('tank', 'u.Tank', 'man', None): bu.cmd_walk(self.b, argparse.Namespace(only=only))
        finally: bu.subprocess.run = saved
        self.assertEqual(len(ran), 3)   # by slug, by id, and with everything; the man has no "walk"
        d = os.path.join(bu.unit_dir(self.b, self.unit('tank')), 'out')
        self.assertEqual([os.path.basename(ran[0][1]), *ran[0][2:5]], ['glb_walk.py', os.path.join(d, 'models', 'tank.glb'), os.path.join(d, 'anims', 'tank.glb'), 'tank'])
        self.assertEqual(json.loads(ran[0][5]), self.WALK)
        self.assertEqual(bu.load_state(self.b, self.unit('tank'))['clips'], ['tank.walk'])

    def test_a_failed_walk_stops_the_build_with_the_tools_words(self):
        self.unit('tank')['walk'] = self.WALK; os.makedirs(bu.unit_dir(self.b, self.unit('tank')), exist_ok=True)   # no model: the real tool runs and fails
        with self.assertRaisesRegex(RuntimeError, r'(?s)glb_walk.py: .*tank\.glb'): bu.walk_pass(self.b, self.unit('tank'), {})

    def test_a_unit_without_the_field_keeps_its_clip_and_has_it_reshaped(self):
        import glb_reshape
        saved = glb_reshape.load_spec, glb_reshape.apply_file; done = []
        def fake(src, dst, spec): done.append(os.path.relpath(src, self.tmp).split(os.sep)[-2:]); open(dst, 'w').close(); return [spec]
        glb_reshape.load_spec, glb_reshape.apply_file = lambda: {'tank': 'x'}, fake
        out = os.path.join(bu.unit_dir(self.b, self.unit('tank')), 'out'); [os.makedirs(os.path.join(out, d)) for d in ('models', 'anims')]
        for f in ('models/tank.glb', 'anims/tank.glb'): open(os.path.join(out, f), 'w').close()
        try:
            self.assertEqual(bu.walk_pass(self.b, self.unit('tank'), {}), []); bu.shape_pass(self.b, self.unit('tank')); self.assertEqual(done, [['models', 'tank.glb'], ['anims', 'tank.glb']])
            done.clear(); self.unit('tank')['walk'] = self.WALK; bu.shape_pass(self.b, self.unit('tank')); self.assertEqual(done, [['models', 'tank.glb']])   # walk_pass draws it anew
        finally: glb_reshape.load_spec, glb_reshape.apply_file = saved


class Concepts(Fixture):
    def test_concept_url_comes_from_the_faction_list(self):
        url = bu.concept_source(self.b, {'slug': 'sabre'})
        self.assertTrue(url.startswith('https://'))

    def test_an_explicit_concept_wins(self):
        self.assertEqual(bu.concept_source(self.b, {'slug': 'x', 'concept': 'https://example.org/x.png'}), 'https://example.org/x.png')


class ExtraParts(unittest.TestCase):
    def test_a_path_or_a_part_on_a_bone(self):
        batch = '/x/batches/fray.json'
        self.assertEqual(bu.extra_part(batch, 'chute/c.glb'), {'glb': '/x/batches/chute/c.glb', 'bone': None})
        self.assertEqual(bu.extra_part(batch, {'glb': '../pack/p.glb', 'bone': 'Spine02'}), {'glb': '/x/pack/p.glb', 'bone': 'Spine02'})
        with self.assertRaises(SystemExit): bu.extra_part(batch, {'glb': 'p.glb', 'bones': 'Spine02'})
        with self.assertRaises(SystemExit): bu.extra_part(batch, {'bone': 'Spine02'})

    def test_merge_passes_the_bone_and_brings_the_team_mask(self):
        tmp = tempfile.mkdtemp(); out = os.path.join(tmp, 'out'); part = os.path.join(tmp, 'pack', 'p.glb')
        os.makedirs(os.path.join(out, 'models')); os.makedirs(os.path.join(tmp, 'pack', 'textures'))
        for f in ('man.glb', 'man_lod1.glb', 'man_wreck.glb'): open(os.path.join(out, 'models', f), 'wb').close()
        open(os.path.join(tmp, 'pack', 'textures', 'man_pack_team.png'), 'wb').write(b'mask')
        calls = []
        saved = bu.subprocess.run
        bu.subprocess.run = lambda cmd, **kw: calls.append(cmd[2:])
        try: bu.merge_extra_parts({'extraParts': {'PACK': {'glb': part, 'bone': 'Spine02'}}}, out)
        finally: bu.subprocess.run = saved
        self.assertEqual([c[1:] for c in calls], [[os.path.join(out, 'models', f), part, 'PACK', '--bone', 'Spine02'] for f in ('man.glb', 'man_lod1.glb')])
        self.assertEqual(open(os.path.join(out, 'textures', 'man_pack_team.png'), 'rb').read(), b'mask')

    def test_a_spinning_part_turns_once_in_the_clip_file(self):
        tmp = tempfile.mkdtemp(); out = os.path.join(tmp, 'out'); os.makedirs(os.path.join(out, 'models'))
        for f in ('gnat.glb', 'gnat_damaged.glb', 'gnat_lod1.glb', 'gnat_wreck.glb'): open(os.path.join(out, 'models', f), 'wb').close()
        part = bu.extra_part('/x/batches/fray.json', {'glb': 'gnat-pusher/p.glb', 'spin': 'x', 'turns': 4}); calls = []
        saved = bu.subprocess.run
        bu.subprocess.run = lambda cmd, **kw: calls.append(cmd[3:])
        try: bu.merge_extra_parts({'slug': 'gnat', 'extraParts': {'ROTOR02': part}}, out)
        finally: bu.subprocess.run = saved
        m = lambda f: os.path.join(out, 'models', f); node = ['/x/batches/gnat-pusher/p.glb', 'ROTOR02', '--spin', 'x']
        self.assertEqual(calls, [[m('gnat.glb'), *node, '--turns', '4', '--anims', os.path.join(out, 'anims', 'gnat.glb'), 'gnat.idle'],
                                 [m('gnat_damaged.glb'), *node], [m('gnat_lod1.glb'), *node]])
        with self.assertRaises(SystemExit): bu.extra_part('/x/b.json', {'glb': 'p.glb', 'spin': 'x', 'bone': 'Spine02'})


class WreckAndHold(Fixture):
    def test_the_wreck_options_reach_bl_wreck_and_a_misspelt_one_stops(self):
        self.assertEqual(bu.wreck_env({'id': 'u.Lifter'}), {})
        self.assertEqual(bu.wreck_env({'id': 'u.Lifter', 'wreck': {'leave_out': ['TICK1', 'TICK2'], 'rotor_sink': 0.02}}), {'LEAVE_OUT': 'TICK1,TICK2', 'ROTOR_SINK': '0.02'})
        self.assertEqual(bu.wreck_env({'id': 'u.Lifter', 'wreck': {'rotor_sink': 0}}), {'ROTOR_SINK': '0'})   # zero is a depth, not "not given"
        with self.assertRaises(SystemExit): bu.wreck_env({'id': 'u.Lifter', 'wreck': {'leaveout': []}})

    def test_a_held_soldier_is_posed_by_his_own_entry_and_a_failure_stops_the_build(self):
        u = self.unit('man'); calls = []; saved = bu.subprocess.run; code = 0
        bu.subprocess.run = lambda cmd, **kw: calls.append(cmd[1:]) or argparse.Namespace(returncode=code, stdout='', stderr='no arm')
        try:
            dst = bu.hold_pass(self.b, u, '/x/rig.glb'); code = 1
            with self.assertRaises(RuntimeError): bu.hold_pass(self.b, u, '/x/rig.glb')
        finally: bu.subprocess.run = saved
        self.assertEqual(dst, os.path.join(bu.unit_dir(self.b, u), 'held-model.glb')); self.assertEqual(calls[0], [os.path.join(bu.HERE, 'glb_hold.py'), '/x/rig.glb', dst, 'man'])


if __name__ == '__main__':
    unittest.main()
