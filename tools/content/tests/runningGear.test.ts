// Running gear and aircraft kinds in the generated 2050 ruleset (2026-10-22 audit, root causes 13 and 15): a unit's locomotor follows its faction document's wording (wheeled,
// tracked, hovering), and an aircraft is a vehicle as well, as in Zero Hour, so that anti-air weapons (`airborneVehicle`) can target it.
import { describe, expect, it } from 'vitest';
import { clone, entriesOf, objectOf, toolchain } from './helpers';
import { buildRules } from '../build-rules';
import { buildModel, loadAssignments, ModelError } from '../lib/model';
import { buildPlans } from '../build-ai';
import { REPO } from './helpers';
import { loadArchetypes } from '../lib/archetypes';
import { FACTIONS, loadFactionDoc } from '../lib/factionDocs';

const locoOf = (id: string): string => objectOf(toolchain().built, `u2050.${id}`)['locomotorSets'][0].refs[0];

describe('the running gear the faction documents describe', () => {
  it('wheeled units run on wheels: the Longbow, Pyre, Hail, Mire and Sling (documented as eight-wheel launchers, a flatbed, a tractor and a truck) were on treads', () => {
    for (const id of ['Longbow', 'Pyre', 'Sling', 'Mire']) expect(locoOf(id), id).toBe('u2050.Loco_WheelsSlow');
    expect(locoOf('Hail')).toBe('u2050.Loco_Wheels');
  });

  it('tracked units run on treads: the Hush and the Static ("compact tracked hull", "tracked tank")', () => {
    expect(locoOf('Hush')).toBe('u2050.Loco_Treads');
    expect(locoOf('Static')).toBe('u2050.Loco_Treads');
  });

  it('the Kite, a quad-rotor hover drone, flies on the recon locomotor (70 up, an air target); the Conductor\'s drones on the drone locomotor (22 up)', () => {
    expect(locoOf('Kite')).toBe('u2050.Loco_Recon');
    expect(locoOf('SwarmDrone')).toBe('u2050.Loco_Drone');
  });

  it('units the documents leave to the archetype keep its locomotor (a Sabre tank is tracked, a Dart buggy wheeled)', () => {
    expect(locoOf('Sabre')).toBe('u2050.Loco_TreadsFast'); // the faster tracked gear (58 against 50) that sets it apart from the Ram
    expect(locoOf('Ram')).toBe('u2050.Loco_Treads');
    expect(locoOf('Razor')).toBe('u2050.Loco_WheelsFast');
    expect(locoOf('Dart')).toBe('u2050.Loco_Wheels');
  });

  it('the Rattler, a fast raider, runs on its own raider treads (72, against the Sabre\'s 58): the Fray assignments name it, the archetype does not', () => {
    expect(locoOf('Rattler')).toBe('u2050.Loco_TreadsRaider');
  });

  it('a locomotor for a slug the document does not have, or one not in the library, is refused', () => {
    const lib = loadArchetypes();
    const docs = Object.fromEntries(FACTIONS.map((f) => [f, loadFactionDoc(REPO, f)])) as Parameters<typeof buildModel>[0];
    const bad = clone(loadAssignments(REPO));
    bad.factions['argent']!.locomotor = { nosuchunit: 'wheels' };
    expect(() => buildModel(docs, bad)).toThrow(ModelError);
    const unknown = clone(loadAssignments(REPO));
    unknown.factions['argent']!.locomotor = { longbow: 'caterpillar' };
    const models = buildModel(docs, unknown);
    const plans = buildPlans(REPO, models, lib, ['argent', 'kiln', 'fray']);
    expect(() => buildRules({ lib, models, plans })).toThrow(/locomotor "caterpillar" is not in the library/);
  });
});

describe('aircraft kinds', () => {
  it('every 2050 aircraft is a vehicle and an aircraft (Zero Hour: VEHICLE AIRCRAFT), so a weapon that targets airborne vehicles can pick it', () => {
    const objs = toolchain().built.files['objects']!.entries as { id: string; kinds: string[] }[];
    // the strike carriers (Blight Bomb, Carpet Strike ...) are aircraft only to fly a power's payload over: not units, so not vehicles
    const air = objs.filter((o) => o.kinds.includes('aircraft') && o.kinds.includes('selectable')); // the selectable ones are the player's aircraft; the carriers are not
    expect(air.length).toBeGreaterThanOrEqual(7); // 7 player aircraft after the Zero Hour strip (FI-1)
    // the Drone Cloud swarm (FI-7 S1) is selectable so a move order can steer it, but it is a cloud: unattackable, no weapon picks it, so it is not a vehicle
    for (const o of air.filter((x) => x.id !== 'u2050.DroneCloudSwarm')) expect(o.kinds, o.id).toContain('vehicle');
  });
});

describe('what the briefs say a unit carries and fires (2050 visual review ranks 16 and 19)', () => {
  const obj = (id: string): Record<string, any> => objectOf(toolchain().built, `u2050.${id}`);
  const weaponOf = (id: string): string[] => (obj(id)['weaponSets'] ?? []).flatMap((s: any) => s.weapons.map((w: any) => w.ref));

  it('the five transports carry the infantry their briefs give them, riders firing out where the brief says so; infantry take one slot', () => {
    const want: Record<string, [number, boolean]> = { Dart: [3, true], Hive: [8, false], Bison: [4, false], Bandit: [2, false], Ark: [8, true] };
    for (const [id, [slots, fire]] of Object.entries(want)) {
      const c = obj(id)['components'].find((x: any) => x.type === 'container.transport');
      expect(c, id).toBeDefined();
      expect(c.config.containMax, id).toBe(slots);
      expect(c.config.passengersAllowedToFire, id).toBe(fire);
      expect(c.config.allowInsideKindOf, id).toEqual(id === 'Bison' ? ['vehicle'] : ['infantry']);
      expect(obj(id)['kinds'], id).toContain('transport');
      expect(obj(id)['commandSet'], id).toBe(id === 'Dart' ? 'u2050.Set_Dart' : id === 'Hive' ? 'u2050.Set_Hive' : id === 'Ark' ? 'u2050.Set_Ark' : weaponOf(id).length > 0 ? 'u2050.Set_TransportArmed' : 'u2050.Set_Transport'); // the Dart's set holds its Sensor Stake button (FI-6a-3) beside the same evacuate and Guard buttons; // a gun-carrying transport has the shared set plus the Guard buttons (`Armed`); the Dart's escort-drone set and the Bison's add-on set went with the cut kits (FI-1)
    }
    expect(obj('Hark')['components'].find((x: any) => x.type === 'container.transport')).toBeUndefined(); // FI-6b-1: the Hark carries nobody
    expect(obj('Warden')['transportSlots']).toBe(1);
    expect(obj('Sabre')['transportSlots'] ?? 0).toBe(0);
  });

  it('weapons follow the briefs: truck and crawler bombs detonate on themselves, a rocket salvo, a corrosive spray, lasers, pulses, a jammer with a disabling pulse and no gun', () => {
    expect(weaponOf('Trojan')).toEqual(['u2050.Weapon_TrojanDetonate']); // FI-6c-1: kills itself, and its death weapon makes the pulse field
    expect(weaponOf('Bandit')).toEqual([]); // FI-6c-1: no bed gun
    // the crawlers' bomb is the same blast with a 55-unit reach: attack-move scans for a target within a weapon's range, centre to centre, and a 12-unit reach is never met by two bodies in contact
    expect(weaponOf('Tick')).toEqual([]); // FI-6c-8: the Tick has no gun; it latches onto a vehicle, and its blast is its death weapon (u2050.Weapon_TickBlast), fired only while latched
    expect(weaponOf('Skitter')).toEqual(['u2050.Weapon_RocketSalvo']); // the Skitter Ammo upgrade's second set is cut with the upgrade (FI-1)
    expect(weaponOf('Mire')).toEqual(['u2050.Weapon_Corrosive', 'u2050.Weapon_CorrosiveMachines']);
    expect(weaponOf('Lumen')).toEqual(['u2050.Weapon_AaLaser']); // the anti-air arc beam only: the designator is cut with the Lumen's redesign (FI-1)
    expect(weaponOf('Hush')).toEqual([]); // FI-6a-1: the Hush carries no gun, no shutdown pulse and no garrison clearer
    expect(weaponOf('Static')).toEqual([]); // FI-6b-1: no Jam Vehicle, no gun; the Static only detects
    expect(weaponOf('Conductor')).toEqual(['u2050.Weapon_DroneGun']);
    expect(weaponOf('Longbow')).toEqual(['u2050.Weapon_MissileArtillery']);
    expect(weaponOf('Sling')).toEqual(['u2050.Weapon_SlingMissile']);
    expect(weaponOf('Pyre')).not.toEqual(weaponOf('Ember'));
    const bomb = (entriesOf(toolchain().built, 'weapons') as Record<string, any>[]).find((w) => w.id === 'u2050.Weapon_TrojanDetonate')!;
    expect(bomb.damageDealtAtSelfPosition).toBe(true);
    expect(bomb.radiusDamageAffects).toContain('suicide');
  });

  it('a weapon\'s blast lists allies, enemies and neutrals unless that weapon has a named exception', () => {
    for (const w of entriesOf(toolchain().built, 'weapons') as Record<string, any>[]) {
      // the Tick's bomb spares the Ticks beside it (a swarm that wiped itself with its first blast was the unit's second fault, docs/decisions.md 2026-11-02 balance)
      if (w.id === 'u2050.Weapon_TickBlast') expect(w.radiusDamageAffects, w.id).toEqual(expect.arrayContaining(['enemies', 'neutrals']));
      // the Tap Cannon shells an enemy structure and spares the tapper's own units beside it (FI-5c)
      else if (w.id === 'u2050.Weapon_TapCannon') expect(w.radiusDamageAffects, w.id).toEqual(['enemies']);
      // Slag burns the structures of the Pyre owner's enemies and nothing of its own side (Kiln Pyre Slag)
      else if (w.id === 'u2050.Weapon_FieldSlagBurn') expect(w.radiusDamageAffects, w.id).toEqual(['enemies']);
      // the Firebreak's wall burns the enemies of the player who laid it and, under Firestorm, heats its own side instead (combat/kilnFire.ts)
      else if (w.id === 'u2050.Weapon_FirebreakBurn') expect(w.radiusDamageAffects, w.id).toEqual(['enemies']);
      // the Cool defences scorch hurts the enemies of the defence's owner and never the owner's own units beside it
      else if (w.id === 'u2050.Weapon_BlockhouseBurn' || w.id === 'u2050.Weapon_RotaryTurretBurn') expect(w.radiusDamageAffects, w.id).toEqual(['enemies']);
      // the Nanite Cloud eats the enemy objects on the ground under it and spares its own side and the neutrals (solar.io, 2026-11-25)
      else if (w.id === 'u2050.Weapon_DroneCloudNanites') expect(w.radiusDamageAffects, w.id).toEqual(['enemies', 'notAirborne']);
      // the Trojan's detonation only kills the Trojan; its pulse is the field's weapon (FI-6c-1)
      else if (w.id === 'u2050.Weapon_TrojanDetonate') expect(w.radiusDamageAffects, w.id).toEqual(['suicide']);
      // the Brand's flamer (and its Firestorm form), the Stoker's flame lance, the Cinder's fire bombs (K10) and Thermal Purge blast splash only ground enemies
      else if (['u2050.Weapon_Flamer', 'u2050.Weapon_BrandBurningGround', 'u2050.Weapon_FlameLance', 'u2050.Weapon_CinderBomb', 'u2050.Weapon_CinderLineRun', 'u2050.Weapon_BrandThermalPurgeBlast'].includes(w.id)) expect(w.radiusDamageAffects, w.id).toEqual(['enemies', 'notAirborne']);
      // the Breaker's Thermite Charge blast hits only enemies, so the Breaker that planted it and the Kiln units beside the target are untouched
      // a destroyed Fusion Furnace's blast hits only enemies, so a Kiln base never chains from one furnace to the next
      else if (w.id === 'u2050.Weapon_FusionFurnaceBlast') expect(w.radiusDamageAffects, w.id).toEqual(['enemies']);
      // the Kiln fire fields (Firebreak, the Cinder's bombs and Firestorm's burning ground) burn enemies only (K3)
      else if (w.id === 'u2050.Weapon_FieldFireBurn') expect(w.radiusDamageAffects, w.id).toEqual(['enemies']);
      else if (w.id === 'u2050.Weapon_BreakerThermiteBlast') expect(w.radiusDamageAffects, w.id).toEqual(['enemies']);
      // the Thresher's flak burst (air) and flak shell (ground) hit the enemy and spare its own side (FI-6b-1, FI-8 C1); so do the two Flak Mode guns
      else if (w.id === 'u2050.Weapon_FlakBurst' || w.id === 'u2050.Weapon_FlakShell' || w.id === 'u2050.Weapon_ThresherFlakFocus') expect(w.radiusDamageAffects, w.id).toEqual(['enemies']);
      // the map cannon's misfiring shell is fired by player 0 while nobody holds it: the neutral player is allied to nobody, so `allies` could match nothing and the list is `enemies` and `neutrals` (every player's objects, O4). The held cannon's accurate shell lists all three, falls under the rule below, and hurts a holder's unit beside its target when the friendly-fire switch is absent (packages/sim/tests/objectives/cannonBlast.test.ts)
      else if (w.id === 'u2050.Weapon_ObjMisfireShell') expect(w.radiusDamageAffects, w.id).toEqual(['enemies', 'neutrals']);
      else expect(w.radiusDamageAffects, w.id).toEqual(expect.arrayContaining(['allies', 'enemies', 'neutrals']));
    }
  });
});
