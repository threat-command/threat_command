// The `upgrade` check (P5, skirmish modes): `player` owns, or with `owns: false` lacks, a completed player upgrade after `atTick`. The validator knows it and its fields; an older document may not use it.
import { describe, expect, it } from 'vitest';
import { SCENARIO_CHECK_KINDS, SCENARIO_CHECK_KINDS_UPGRADE, validateScenario } from '../src/simScenario';

type Doc = Record<string, any>;

const base = (schema = 'gen.scenario/6'): Doc => ({
  schema, id: 't', description: '', ruleset: { pack: 'u2050-rules', schema: '^6' }, seed: 1,
  map: { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } },
  players: [{ id: 'a', faction: 'u2050.FactionNullDirective', upgrades: ['u2050.Upgrade_ModeAggressive'] }, { id: 'b', faction: 'u2050.FactionNullDirective' }],
  objects: [{ ref: 'u', template: 'u2050.Stalker', owner: 'a', pos: [10, 10] }],
  commands: [], run: { maxTicks: 10 },
});
const withCheck = (c: Doc, schema?: string): Doc => ({ ...base(schema), expect: [c] });
const paths = (d: Doc): string[] => validateScenario(d).errors.map((e) => e.path);

describe('the upgrade check', () => {
  it('is a check kind, and takes a player, an upgrade id, owns and atTick', () => {
    expect([...SCENARIO_CHECK_KINDS_UPGRADE]).toEqual(['upgrade']);
    expect(SCENARIO_CHECK_KINDS).toContain('upgrade');
    expect(validateScenario(withCheck({ check: 'upgrade', player: 'a', upgrade: 'u2050.Upgrade_ModeAggressive', atTick: 1 })).errors).toEqual([]);
    expect(validateScenario(withCheck({ check: 'upgrade', player: 'b', upgrade: 'u2050.Upgrade_ModeAggressive', owns: false })).errors).toEqual([]);
  });

  it('wants the upgrade id, a player of the scenario, a boolean owns and a whole tick', () => {
    expect(paths(withCheck({ check: 'upgrade', player: 'a' }))).toEqual(['expect[0].upgrade']);
    expect(paths(withCheck({ check: 'upgrade', player: 'nobody', upgrade: 'u2050.Upgrade_ModeAggressive' }))).toEqual(['expect[0].player']);
    expect(paths(withCheck({ check: 'upgrade', player: 'a', upgrade: 'u2050.Upgrade_ModeAggressive', owns: 'no' }))).toEqual(['expect[0].owns']);
    expect(paths(withCheck({ check: 'upgrade', player: 'a', upgrade: 'u2050.Upgrade_ModeAggressive', atTick: 1.5 }))).toEqual(['expect[0].atTick']);
  });

  it('an older schema may not use it', () => {
    expect(paths(withCheck({ check: 'upgrade', player: 'a', upgrade: 'u2050.Upgrade_ModeAggressive' }, 'gen.scenario/4'))).toContain('expect[0].check');
  });
});
