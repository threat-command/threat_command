"""Offline tests for the capturable structures' pack writer (no Blender, no Tripo). Run: python3 -m unittest tools/skin-art/test_objectives.py"""
import json, os, sys, tempfile, unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_objectives as bo        # noqa: E402

CANNON = ['MISFIRE-CANNON', 'HULL', 'TURRET', 'TURRET_MESH', 'BARREL', 'BARREL_MESH', 'MUZZLE01', 'LAMPS_UNHELD_MESH', 'LAMPS_HELD_MESH']
SOLAR = ['SOLAR-TOWER', 'HULL', 'ARRAY', 'ARRAY_MESH', 'BEACON_UNHELD_MESH', 'BEACON_HELD_MESH']


class States(unittest.TestCase):
    def test_unheld_and_captured_states_hide_each_others_lamps(self):
        vs = bo.visual_states('u2050.obj.MisfireCannon', 'misfirecannon', 'misfire-cannon', CANNON, (None, None))
        unheld, held = vs['parts'][0]['states']
        self.assertEqual(unheld['conditions'], [[]])
        self.assertEqual(held['conditions'], [['captured']])
        self.assertEqual(unheld['hiddenNodes'], ['LAMPS_HELD_MESH'])
        self.assertEqual(held['hiddenNodes'], ['LAMPS_UNHELD_MESH'])
        self.assertEqual(unheld['model'], 'models/misfire-cannon.glb')
        self.assertTrue(vs['parts'][0]['teamColor'])

    def test_the_cannon_aims_in_both_states(self):
        vs = bo.visual_states('u2050.obj.MisfireCannon', 'misfirecannon', 'misfire-cannon', CANNON, (None, None))
        for st in vs['parts'][0]['states']:
            self.assertEqual(st['turrets'], [{'slot': 'main', 'yawNode': 'TURRET', 'pitchNode': 'BARREL', 'artYawDeg': 0, 'artPitchDeg': 0}])
            self.assertEqual(st['animations'], [])

    def test_the_solar_tower_rests_unheld_and_tracks_held(self):
        vs = bo.visual_states('u2050.obj.SolarTower', 'solartower', 'solar-tower', SOLAR, ('solartower.rest', 'solartower.track'))
        unheld, held = vs['parts'][0]['states']
        self.assertEqual(unheld['animations'][0]['clip'], 'solartower.rest')
        self.assertEqual(held['animations'][0]['clip'], 'solartower.track')
        self.assertEqual(held['animations'][0]['asset'], 'anims/solar-tower.glb')
        self.assertEqual(held['animationMode'], 'loop')
        self.assertEqual(unheld['hiddenNodes'], ['BEACON_HELD_MESH'])
        self.assertEqual(held['turrets'], [])

    def test_a_part_the_model_lacks_is_not_hidden(self):
        vs = bo.visual_states('u2050.obj.WarFactory', 'warfactory', 'war-factory', ['WAR-FACTORY', 'HULL', 'DOOR_MESH', 'DOOR', 'EXIT01'], (None, None))
        for st in vs['parts'][0]['states']: self.assertEqual(st['hiddenNodes'], [])

    def test_the_factory_door_plays_once_while_the_sim_opens_it_in_either_ownership_state(self):
        nodes = ['WAR-FACTORY', 'HULL', 'DOOR', 'EXIT01', 'LAMPS_UNHELD_MESH', 'LAMPS_HELD_MESH']
        states = bo.visual_states('u2050.obj.WarFactory', 'warfactory', 'war-factory', nodes, (None, None))['parts'][0]['states']
        self.assertEqual([st['conditions'] for st in states], [[[]], [['captured']], [['door1Opening']], [['captured', 'door1Opening']]])
        for st in states[2:]:
            self.assertEqual(st['animations'], [{'asset': 'anims/war-factory.glb', 'clip': 'warfactory.door', 'idle': False, 'distanceCovered': 0}])
            self.assertEqual(st['animationMode'], 'once')
        self.assertEqual(states[2]['hiddenNodes'], ['LAMPS_HELD_MESH'])
        self.assertEqual(states[3]['hiddenNodes'], ['LAMPS_UNHELD_MESH'])

    def test_only_the_factory_has_a_door_state(self):
        vs = bo.visual_states('u2050.obj.MisfireCannon', 'misfirecannon', 'misfire-cannon', CANNON, (None, None))
        self.assertEqual(len(vs['parts'][0]['states']), 2)


class Pack(unittest.TestCase):
    def test_the_pack_lists_every_structure_once_with_its_states_file(self):
        with tempfile.TemporaryDirectory() as d:
            bo.write_pack([('u2050.obj.SolarTower', 'Solar Tower', 'solartower', 'solar-tower', SOLAR, ('solartower.rest', 'solartower.track')),
                           ('u2050.obj.MisfireCannon', 'Misfiring Cannon', 'misfirecannon', 'misfire-cannon', CANNON, (None, None))], d)
            self.assertEqual(json.load(open(os.path.join(d, 'pack.json')))['id'], 'u2050-objectives')
            b = json.load(open(os.path.join(d, 'bindings.json')))['bindings']
            self.assertEqual(sorted(b), ['u2050.obj.MisfireCannon', 'u2050.obj.SolarTower'])
            self.assertEqual(b['u2050.obj.SolarTower'], {'visualStates': 'visual-states/u2050.obj.SolarTower.json'})
            units = json.load(open(os.path.join(d, 'units.json')))
            self.assertEqual([u['faction'] for u in units['units']], ['neutral', 'neutral'])
            self.assertTrue(os.path.exists(os.path.join(d, 'visual-states', 'u2050.obj.MisfireCannon.json')))


if __name__ == '__main__':
    unittest.main()
