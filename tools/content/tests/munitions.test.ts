// Munitions (docs/plans/2050-projectiles.md decision 3.4, task H): the projectile and field helpers and the creation lists a weapon archetype may name. Nothing in the shipped library names
// them yet, so the shipped rules must not change; a library that does name them gets the helpers, the lists and the three weapon fields.
import { describe, expect, it } from 'vitest';
import { validateRulesFileV6 } from '@threat-command/packs';
import { compileContent, rulesetFromFiles } from '@threat-command/sim';
import { validateArchetypes } from '../lib/archetypes';
import type { FieldMunition } from '../lib/archetypes';
import { buildRules } from '../build-rules';
import { clone, entriesOf, objectOf, toolchain } from './helpers';

describe('the munition entries of the library', () => {
  const { lib } = toolchain();

  it('hold five projectiles, nine fields and eight lists, and the library is valid', () => {
    const roles = Object.values(lib.munitions).map((m) => m.role);
    expect(roles.filter((r) => r === 'projectile')).toHaveLength(5);
    expect(roles.filter((r) => r === 'field')).toHaveLength(9);
    expect(roles.filter((r) => r === 'list')).toHaveLength(8);
    expect(validateArchetypes(lib)).toEqual([]);
  });

  it('give every field a lifetime and a weapon that hurts enemies only (the Trojan pulse field hurts everything, its own side included), and every projectile a flight component', () => {
    for (const [key, m] of Object.entries(lib.munitions)) {
      if (m.role === 'field') {
        expect(m.lifetimeMs, key).toBeGreaterThan(0);
        expect(lib.weapons[m.weapon]?.native?.['radiusDamageAffects'], key).toEqual(key === 'trojanPulseField' ? ['allies', 'enemies', 'neutrals'] : ['enemies']);
      }
      if (m.role === 'projectile') expect(m.components.some((c) => ['dumbProjectile', 'ai.missile'].includes(lib.components[typeof c === 'string' ? c : c.use]!.type)), key).toBe(true);
    }
    expect((lib.munitions['fireField'] as FieldMunition).lifetimeMs).toBe(3500);
    expect((lib.munitions['slag'] as FieldMunition).lifetimeMs).toBe(7000);
    expect((lib.munitions['corrosivePool'] as FieldMunition).lifetimeMs).toBe(10000);
  });

  it('the validator names a field with no lifetime, a list that creates a projectile and a weapon that names a missing munition', () => {
    const bad = clone(lib);
    (bad.munitions['fireField'] as FieldMunition).lifetimeMs = 0;
    (bad.munitions['fireFieldList'] as { creates: string }).creates = 'guidedMissile';
    bad.weapons['artillery']!.projectile = 'nope';
    bad.weapons['rifle']!.detonationOcl = 'fireFieldList';
    expect(validateArchetypes(bad)).toEqual([
      'munition fireField: a field needs a lifetime (lifetimeMs above 0)',
      'munition fireFieldList: creates "guidedMissile", which is not a field entry',
      'weapon rifle: detonationOcl needs a projectile (the list runs where the projectile detonates)',
      'weapon artillery: projectile "nope" is not a projectile entry of munitions.json',
    ]);
  });
});

describe('the rules the library builds', () => {
  const { lib, models } = toolchain();
  const shipped = buildRules({ lib, models }); // no AI plans, like the builds below
  // the library with no weapon naming a projectile: what the rules were before task S (and what a later library that names none builds)
  const bare = clone(lib);
  for (const w of Object.values(bare.weapons)) { delete w.projectile; delete w.fireOcl; delete w.detonationOcl; }
  const built = buildRules({ lib: bare, models });

  it('are the same with the munition entries taken away when no weapon names one: nothing is built from them', () => {
    const without = clone(bare);
    without.munitions = {};
    const b = buildRules({ lib: without, models });
    expect(Object.keys(b.files)).toEqual(Object.keys(built.files));
    for (const kind of Object.keys(b.files)) expect(b.files[kind], kind).toEqual(built.files[kind]);
    expect(built.helperObjects.filter((id) => id.includes('.Shot_') || id.includes('.Field_'))).toEqual([]);
  });

  // docs/plans/2050-projectiles.md section 4.1, task S: the weapons whose shot flies as an object, and the helper each flies as. The Zero Hour strip (FI-1) cut the units and upgrades behind the rest.
  const FLIES: Record<string, string[]> = {
    'u2050.Shot_GuidedMissile': ['AaMissile', 'PacketRocket', 'CapacitorMissile', 'InterceptorBanks', 'ShrikeMissile', 'TalonMissile', 'SmartMissile', 'ShadeStrike', 'ShadeDive', 'NestRockets', 'MandateRockets', 'MandateOverdraw', 'PrintedRocket', 'ShapedCharge'],
    'u2050.Shot_UnguidedRocket': ['RocketSalvo', 'GunshipRocket', 'ThermitePods'],
    'u2050.Shot_BallisticMissile': ['MissileArtillery', 'SlingMissile', 'SlingBunkerBuster'],
    'u2050.Shot_ArtilleryShell': ['Artillery', 'HeavyArtillery', 'SiegeShell', 'TapCannon', 'EmberBurningGround'],
  };

  it('gives a projectile to exactly the weapons of section 4.1 the 2050 units still fire, each flying as its own helper', () => {
    const rows = entriesOf(shipped, 'weapons');
    const flying = rows.filter((e) => e['projectile'] !== null);
    expect(flying).toHaveLength(25); // K10: the Ember's burning-ground shell // merge: the Fray tree adds the Sling bunker-buster shell (22 on the Kiln track alone)
    const expected = new Map<string, string>();
    for (const [helper, names] of Object.entries(FLIES)) for (const n of names) expected.set(`u2050.Weapon_${n}`, helper);
    expect(expected.size).toBe(25);
    expect(Object.fromEntries(flying.map((e) => [e['id'], e['projectile']]))).toEqual(Object.fromEntries(expected));
    for (const e of rows.filter((x) => x['projectile'] === null)) expect(expected.has(String(e['id'])), String(e['id'])).toBe(false);
  });

  it('the railguns (the Sabre\'s coilgun and the Rail Battery) fly no shell: they hit in a straight line at 3000 a second, so the sim lands the damage within 5 ticks of the longest shot', () => {
    const rows = entriesOf(shipped, 'weapons');
    for (const [name, range] of [['Coilgun', 180], ['RailBattery', 450]] as const) {
      const e = rows.find((x) => x['id'] === `u2050.Weapon_${name}`) as Record<string, unknown>;
      expect(e['projectile'], name).toBeNull();
      expect(e['projectileSpeed'], name).toBe(3000);
      expect(e['range'], name).toBe(range);
      // the sim's flight time in ticks (30 a second): range / (speed / 30)
      expect(Math.ceil(range / ((e['projectileSpeed'] as number) / 30)), name).toBeLessThanOrEqual(5);
    }
  });

  it('gives every flying weapon a blast that reaches its target: a projectile damages what is inside its radius, so a radius of 0 would hit nothing', () => {
    for (const e of entriesOf(shipped, 'weapons').filter((x) => x['projectile'] !== null)) {
      expect((e['damage'] as { primaryRadius: number }).primaryRadius, String(e['id'])).toBeGreaterThan(0);
      // the Argent Tap Cannon shells an enemy structure and spares the tapper's own units beside it (FI-5c)
      expect(e['radiusDamageAffects'], String(e['id'])).toEqual(e['id'] === 'u2050.Weapon_TapCannon' ? ['enemies'] : ['allies', 'enemies', 'neutrals']);
    }
  });

  it('builds only the four flight helpers for them, the Trojan pulse field and Slag, every one drawing nothing', () => {
    expect(shipped.helperObjects.filter((id) => id.includes('.Shot_') || id.includes('.Field_')).sort()).toEqual([...Object.keys(FLIES), 'u2050.Field_TrojanPulseField', 'u2050.Field_Slag', 'u2050.Field_KilnBurnField'].sort());
  });

  describe('with Ember and Flint naming munitions', () => {
    const used = clone(bare);
    used.weapons['artillery']!.projectile = 'artilleryShell';
    used.weapons['artillery']!.fireOcl = 'fireFieldList';
    used.weapons['artillery']!.detonationOcl = 'fireFieldList';
    used.weapons['thermitePods']!.projectile = 'unguidedRocket';
    used.weapons['missileArtillery']!.projectile = 'ballisticMissile';
    const b = buildRules({ lib: used, models });

    it('write the three weapon fields on the rows that name them, and only on those', () => {
      const w = (id: string): Record<string, any> => entriesOf(b, 'weapons').find((e) => e['id'] === id) as Record<string, any>;
      expect(w('u2050.Weapon_Artillery')).toMatchObject({ projectile: 'u2050.Shot_ArtilleryShell', fireOcl: 'u2050.OCL_FireFieldList', projectileDetonationOcl: 'u2050.OCL_FireFieldList' });
      expect(w('u2050.Weapon_ThermitePods').projectile).toBe('u2050.Shot_UnguidedRocket');
      expect(w('u2050.Weapon_ThermitePods').fireOcl).toBeUndefined();
      expect(w('u2050.Weapon_MissileArtillery').projectile).toBe('u2050.Shot_BallisticMissile');
      const baseline = entriesOf(built, 'weapons').filter((e) => !['u2050.Weapon_Artillery', 'u2050.Weapon_ThermitePods', 'u2050.Weapon_MissileArtillery'].includes(String(e['id'])));
      expect(entriesOf(b, 'weapons').filter((e) => baseline.some((x) => x['id'] === e['id']))).toEqual(baseline);
    });

    it('build only the helpers, lists and field weapon that are named, every helper drawing nothing', () => {
      const helperIds = b.helperObjects.filter((id) => id.includes('.Shot_') || id.includes('.Field_'));
      expect(helperIds).toEqual(['u2050.Field_FireField', 'u2050.Shot_ArtilleryShell', 'u2050.Shot_BallisticMissile', 'u2050.Shot_UnguidedRocket']);
      expect(entriesOf(b, 'objects').length).toBe(entriesOf(built, 'objects').length + 4);
      expect(entriesOf(b, 'weapons').some((e) => e['id'] === 'u2050.Weapon_FieldFireBurn')).toBe(true);
      expect(entriesOf(b, 'weapons').some((e) => e['id'] === 'u2050.Weapon_FieldHeatBurn')).toBe(false);
      const list = entriesOf(b, 'objectCreationLists').find((e) => e['id'] === 'u2050.OCL_FireFieldList') as Record<string, any>;
      expect(list.steps).toHaveLength(1);
      expect(list.steps[0]).toMatchObject({ kind: 'createObject', objects: ['u2050.Field_FireField'], count: 1 });
    });

    it('give the field a lifetime of 3.5 s and a weapon it fires at itself, the shell a flight with no aim correction, and the rocket a subdual cap', () => {
      const field = objectOf(b, 'u2050.Field_FireField');
      expect(field.kinds).toEqual(['unattackable', 'inert', 'noCollide', 'immobile']);
      expect(field.components.find((c: any) => c.type === 'lifetime').config).toEqual({ minLifetimeMs: 3500, maxLifetimeMs: 3500 });
      expect(field.components.find((c: any) => c.type === 'fireWeapon.periodic').config.weapon).toBe('u2050.Weapon_FieldFireBurn');
      const shell = objectOf(b, 'u2050.Shot_ArtilleryShell');
      expect(shell.kinds).toEqual(['projectile', 'artilleryShell']);
      expect(shell.components.find((c: any) => c.type === 'dumbProjectile').config.flightPathAdjustDistPerSec).toBe(0);
      expect(objectOf(b, 'u2050.Shot_UnguidedRocket').kinds).toEqual(['projectile', 'smallMissile']);
      expect(objectOf(b, 'u2050.Shot_UnguidedRocket').components.find((c: any) => c.type === 'body.active').config.subdualDamageCap).toBe(40);
      expect(objectOf(b, 'u2050.Shot_UnguidedRocket').components.find((c: any) => c.type === 'ai.missile').config.tryToFollowTarget).toBe(false);
      expect(objectOf(b, 'u2050.Shot_BallisticMissile').kinds).toEqual(['projectile', 'ballisticMissile']);
      expect(objectOf(b, 'u2050.Shot_BallisticMissile').components.find((c: any) => c.type === 'body.active').config.subdualDamageCap).toBe(0);
    });

    it('build the Kiln fire field (K3) as the plain fire field plus a kilnFire component naming the three fire factors, a 4 s life and the same enemy-only weapon', () => {
      const kiln = clone(bare);
      kiln.weapons['artillery']!.projectile = 'artilleryShell';
      kiln.weapons['artillery']!.detonationOcl = 'kilnFireFieldList';
      const k = buildRules({ lib: kiln, models });
      const field = objectOf(k, 'u2050.Field_KilnFireField');
      expect(field.components.find((c: any) => c.type === 'lifetime').config).toEqual({ minLifetimeMs: 4000, maxLifetimeMs: 4000 });
      expect(field.components.find((c: any) => c.type === 'fireWeapon.periodic').config.weapon).toBe('u2050.Weapon_FieldFireBurn');
      expect(field.components.find((c: any) => c.type === 'kilnFire').config).toEqual({ durationFactor: 'fire.duration', radiusFactor: 'fire.radius', friendlyHeatFactor: 'fire.friendlyHeat' });
      for (const [kind, doc] of Object.entries(k.files)) expect(validateRulesFileV6(doc).errors, kind).toEqual([]);
      expect(compileContent(rulesetFromFiles(k.files as never)).template('u2050.Field_KilnFireField')).toBeDefined();
    });

    it('are valid gen.rules/6 files the sim compiles, with the weapon pointing at a template that exists', () => {
      for (const [kind, doc] of Object.entries(b.files)) expect(validateRulesFileV6(doc).errors, kind).toEqual([]);
      const content = compileContent(rulesetFromFiles(b.files as never));
      expect(content.weapons?.get('u2050.Weapon_Artillery')?.projectile).toBe('u2050.Shot_ArtilleryShell');
      expect(content.weapons?.get('u2050.Weapon_Artillery')?.native['fireOcl']).toBe('u2050.OCL_FireFieldList');
      expect(content.template('u2050.Shot_ArtilleryShell')).toBeDefined();
      expect(content.template('u2050.Field_FireField')).toBeDefined();
    });
  });
});
