// The gen.rules/5 validators (GLA milestone phase 0): the envelope, the 4 -> 5 converter, gameData's required maxTunnelCapacity, and the V5 component descriptors.
import { describe, expect, it } from 'vitest';
import { RULES_SCHEMA_V4, RULES_SCHEMA_V5, DEFAULT_MAX_TUNNEL_CAPACITY_V5, upgradeRulesFileV4, validateRulesFile, validateRulesFileV5 } from '../src/validateRules';
import { SIM_COMPONENT_TYPES_V5 } from '../src/simComponentsV5';
import { clone, gameDataEntry } from './samples';

type Doc = Record<string, any>;

const v4GameData = (): Doc => ({ schema: RULES_SCHEMA_V4, kind: 'gameData', entries: [clone(gameDataEntry())] });

describe('gen.rules/5', () => {
  it('names schema 5 and lists the 26 new component types', () => {
    expect(RULES_SCHEMA_V5).toBe('gen.rules/5');
    expect(SIM_COMPONENT_TYPES_V5.length).toBe(26);
  });

  it('upgradeRulesFileV4 changes the schema literal and gives a gameData entry maxTunnelCapacity 10', () => {
    const up = upgradeRulesFileV4(v4GameData() as never);
    expect(up.schema).toBe('gen.rules/5');
    expect(DEFAULT_MAX_TUNNEL_CAPACITY_V5).toBe(10);
    expect((up.entries[0] as Doc).maxTunnelCapacity).toBe(10);
  });

  it('upgradeRulesFileV4 leaves other kinds untouched', () => {
    const file: Doc = { schema: RULES_SCHEMA_V4, kind: 'upgrades', entries: [] };
    const up = upgradeRulesFileV4(file as never);
    expect(up.kind).toBe('upgrades');
    expect(up.entries).toEqual([]);
  });

  it('a gameData entry must carry maxTunnelCapacity at schema 5', () => {
    const doc = { ...v4GameData(), schema: RULES_SCHEMA_V5 };
    expect(validateRulesFile(doc).ok).toBe(false);
    const paths = validateRulesFileV5(upgradeRulesFileV4(v4GameData() as never)).errors.map((e) => e.path);
    expect(paths).not.toContain('$.entries[0].maxTunnelCapacity'); // the sample is a v0 entry, so older keys are missing; the new one is present
    expect(validateRulesFile(doc).errors.map((e) => e.path)).toContain('$.entries[0].maxTunnelCapacity');
  });

  it('a negative maxTunnelCapacity is refused', () => {
    const up = upgradeRulesFileV4(v4GameData() as never) as Doc;
    up.entries[0].maxTunnelCapacity = -1;
    expect(validateRulesFileV5(up).errors.map((e) => e.path)).toContain('$.entries[0].maxTunnelCapacity');
  });
});
