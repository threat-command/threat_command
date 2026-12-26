// The archetype library: it loads, it validates, and each way of breaking it is named.
import { describe, expect, it } from 'vitest';
import { loadArchetypes, validateArchetypes } from '../lib/archetypes';
import { buildRules } from '../build-rules';
import { clone } from './helpers';

describe('the archetype library', () => {
  it('holds the archetypes the plan names and is valid', () => {
    const lib = loadArchetypes();
    expect(validateArchetypes(lib)).toEqual([]);
    for (const k of ['infantry.line', 'infantry.antiVehicle', 'vehicle.mbt', 'vehicle.light', 'vehicle.artillery', 'vehicle.aa', 'vehicle.harvester', 'vehicle.dozer', 'aircraft.jet', 'aircraft.heli', 'aircraft.harvester', 'structure.hq', 'structure.power', 'structure.infantry', 'structure.vehicles', 'structure.air', 'structure.supply', 'structure.defense.gun', 'structure.superweapon']) {
      expect(lib.objects[k], k).toBeDefined();
    }
    expect(Object.keys(lib.weapons).length).toBeGreaterThan(15);
  });

  it('a weapon the library does not have is named, with the archetype and the slot', () => {
    const lib = clone(loadArchetypes());
    lib.objects['vehicle.mbt']!.weapons = { primary: 'nopeGun' };
    expect(validateArchetypes(lib)).toContain('object vehicle.mbt: weapon "nopeGun" of slot primary is not in the library');
  });

  it('an armour, a locomotor and a component that are missing are each named', () => {
    const lib = clone(loadArchetypes());
    lib.objects['infantry.line']!.armor = 'tinfoil';
    lib.objects['vehicle.mbt']!.locomotor = 'rollers';
    lib.objects['structure.hq']!.components = ['production', 'nonesuch'];
    const problems = validateArchetypes(lib);
    expect(problems).toContain('object infantry.line: armor "tinfoil" is not in the library');
    expect(problems).toContain('object vehicle.mbt: locomotor "rollers" is not in the library');
    expect(problems).toContain('object structure.hq: component "nonesuch" is not in the library');
  });

  it('nonsense numbers are named: a weapon with a minimum range above its range, a non-positive hit point count', () => {
    const lib = clone(loadArchetypes());
    lib.weapons['mainGun']!.minRange = 500;
    lib.objects['vehicle.mbt']!.hp = 0;
    const problems = validateArchetypes(lib);
    expect(problems).toContain('weapon mainGun: minRange must be below range');
    expect(problems).toContain('object vehicle.mbt: hp must be a number of at least 1');
  });

  it('an armed archetype without the kind canAttack (and the reverse) is refused: the sim would never fire it', () => {
    const lib = clone(loadArchetypes());
    lib.objects['vehicle.mbt']!.kinds = ['vehicle'];
    lib.objects['vehicle.support']!.weapons = { primary: 'rifle' };
    const problems = validateArchetypes(lib);
    expect(problems).toContain('object vehicle.mbt: has a weapon but not the kind canAttack');
    expect(problems).toContain('object vehicle.support: has a weapon but not the kind canAttack');
  });

  it('building from an invalid library refuses and lists every problem', () => {
    const lib = clone(loadArchetypes());
    lib.objects['vehicle.mbt']!.armor = 'tinfoil';
    expect(() => buildRules({ lib })).toThrow(/the archetype library is invalid:\n\s+object vehicle.mbt: armor "tinfoil"/);
  });
});
