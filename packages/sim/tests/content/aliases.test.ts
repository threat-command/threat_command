// A gen.rules/6 ruleset may write neutral names for the engine tokens that name Zero Hour units (packs simAliases.ts, plan 3.3): compileContent gives the canonical ones,
// so the sim, its saves and the Zero Hour content see exactly what they saw before.
import { describe, expect, it } from 'vitest';
import type { RulesetInput } from '../../src';
import { compileContent } from '../../src';

const rules = (type: string, power: string): RulesetInput => ({
  objects: [{ id: 'x.Carrier', components: [{ key: 'c', type, config: { containMax: 3 } }, { key: 's', type: 'stealth', config: {} }] }],
  specialPowers: [{ id: 'x.Power', power, reloadMs: 30000 }],
});

describe('compileContent canonicalises neutral aliases', () => {
  it('a neutral component type and special power kind compile to the engine ones', () => {
    const c = compileContent(rules('container.roofMount', 'thermobaricDrop'));
    expect(c.template('x.Carrier')!.components.map((m) => m.type)).toEqual(['container.overlord', 'stealth']);
    expect(c.specialPowers.get('x.Power')!.power).toBe('daisyCutter');
  });
  it('the engine names compile as they were, and both spellings compile to the same templates', () => {
    const a = compileContent(rules('container.overlord', 'daisyCutter'));
    const b = compileContent(rules('container.roofMount', 'thermobaricDrop'));
    expect(a.template('x.Carrier')!.components).toEqual(b.template('x.Carrier')!.components);
    expect(a.specialPowers.get('x.Power')).toEqual(b.specialPowers.get('x.Power'));
    expect(a.specialPowers.get('x.Power')!.power).toBe('daisyCutter');
  });
});
