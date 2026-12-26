// The EMP pulse (power/effects/emp.ts) disables only a faction's base structures (a structure that carries one of the `fs*` kinds). The Forge Works (Kiln's tech building) had none,
// so it was the one building that shrugged an EMP off (outside review of the 2050 game, 1.1 item 4).
// The 2050 rules have no EMP weapon, so the test adds a pulse object (copied from the Wreck's shape) to the compiled rules; the pulse then runs through the real `emp` component.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const PULSE = 'test.EmpPulse';
const addPulse = (files: RulesFiles): void => {
  const objects = files['objects']!.entries as Record<string, any>[];
  const wreck = objects.find((o) => o['id'] === 'u2050.Wreck')!;
  const pulse = structuredClone(wreck);
  pulse['id'] = PULSE;
  pulse['label'] = 'Test EMP pulse';
  pulse['faction'] = null;
  pulse['kinds'] = ['immobile', 'unattackable'];
  pulse['components'] = [
    ...(pulse['components'] as Record<string, any>[]).filter((c) => c['type'] === 'body.structure'),
    { key: 'emp', type: 'emp', config: { disabledDurationMs: 5000, lifetimeMs: 500, startFadeMs: 300, effectRadius: 200, doesNotAffect: ['allies'], doesNotAffectMyOwnBuildings: true }, unmapped: [] },
  ];
  objects.push(pulse);
};

const disabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

describe('an EMP pulse over Kiln\'s buildings', () => {
  it('disables the Forge Works as it disables the Assembly Plant and Fray\'s Workshop (the other tech building)', () => {
    const w = u2050World(1, addPulse);
    const forge = w.make('u2050.ForgeWorks', 2, 400, 400);
    const plant = w.make('u2050.AssemblyPlant', 2, 450, 400);
    const workshop = w.make('u2050.Workshop', 3, 425, 450);
    w.run(2);
    w.make(PULSE, 1, 425, 420);
    w.run(15);
    expect(disabled(plant)).toBe(true); // control: a factory is a faction structure
    expect(disabled(workshop)).toBe(true); // control: a tech building with the same kind
    expect(disabled(forge)).toBe(true);
  });
});
