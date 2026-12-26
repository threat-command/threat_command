// `scorchField` (docs/components/scorch.md): Kiln's Ironclad general field. The behaviour (what it hurts, what it spares, the grant) is proved on the real 2050 rules by the scenario
// packages/sim/scenarios/u2050/generals/ironclad-cool-defences.json (tools/content/tests/kilnGenerals.scenario.test.ts); this file holds the Zero Hour guard: the factory exists only for content that configures it.
import { describe, expect, it } from 'vitest';
import type { ObjectInput } from '../../src/content/compile';
import { compileContent } from '../../src';
import { partsU2050 } from '../../src/parts/u2050';
import { glaRuleset } from '../fixtures/glaEngine';

const SCORCH = { key: 'scorchField', type: 'scorchField', config: { weapon: 'u2050.Weapon_ScorchBurn', requiresUpgrade: 'u2050.Upgrade_ModeDefensive' } };

describe('scorchField registration', () => {
  it('is registered for content that configures it and for no other (a Zero Hour ruleset registers none)', () => {
    const withScorch = compileContent((() => { const r = glaRuleset(); return { ...r, objects: [...r.objects, ...r.objects.filter((o) => o.id === 'fx.Ranger').map((o): ObjectInput => ({ ...o, id: 'fx.Turret', components: [...(o.components ?? []), SCORCH] }))] }; })());
    expect(partsU2050(withScorch).factories.map((f) => f.type)).toContain('scorchField');
    expect(partsU2050(compileContent(glaRuleset())).factories.map((f) => f.type)).not.toContain('scorchField');
  });
});
