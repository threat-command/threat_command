// gen.rules/2 component descriptors and the M5 name lists (Milestone 5 phase 0). WP-C refines the descriptors with a note
// and keeps these tests: they are generated from the descriptor table, so a refinement moves them with it.
import { describe, expect, it } from 'vitest';
import {
  COMPONENT_CONFIG_DESCRIPTORS_V2, DISABLED_NAMES, DISABLED_WORDS, SIM_COMPONENT_TYPES, SIM_COMPONENT_TYPES_V2, descriptorSchema, disabledBit, disabledMask,
  isSimComponentTypeV2, validateComponentConfig, validateComponentConfigV2,
} from '../src/sim';
import type { Desc } from '../src/simComponents';
import { RULES_SCHEMA, RULES_SCHEMA_V2 } from '../src/validateRules';

/** A value that satisfies a descriptor: the smallest one, with one element in every array. */
function sample(d: Desc): unknown {
  switch (d.k) {
    case 'num': return 1;
    case 'bool': return true;
    case 'str': return 's';
    case 'enum': return d.values[0];
    case 'nullable': return sample(d.of);
    case 'arr': return [sample(d.of)];
    case 'obj': return Object.fromEntries(Object.entries(d.props).map(([k, v]) => [k, sample(v)]));
  }
}

describe('the M5 component type list', () => {
  it('has the 43 types of the plan: production and exits, three AIs, docks, create modules, power, the 15 upgrade modules, containers, death, spawn, crates, healing', () => {
    expect(SIM_COMPONENT_TYPES_V2).toHaveLength(43);
    expect(new Set(SIM_COMPONENT_TYPES_V2).size).toBe(43);
    expect(SIM_COMPONENT_TYPES_V2.filter((t) => t.startsWith('upgrade.'))).toHaveLength(15);
    expect(SIM_COMPONENT_TYPES_V2.filter((t) => t.startsWith('productionExit.'))).toHaveLength(3);
    expect(SIM_COMPONENT_TYPES_V2.filter((t) => t.startsWith('dock.'))).toHaveLength(3);
    expect(SIM_COMPONENT_TYPES_V2.filter((t) => t.startsWith('container.'))).toHaveLength(3);
    expect(SIM_COMPONENT_TYPES_V2.filter((t) => t.startsWith('crate.'))).toHaveLength(3);
  });

  it('shares no type with the M4 list, and the predicate agrees', () => {
    for (const t of SIM_COMPONENT_TYPES_V2) {
      expect((SIM_COMPONENT_TYPES as readonly string[]).includes(t), t).toBe(false);
      expect(isSimComponentTypeV2(t)).toBe(true);
    }
    expect(isSimComponentTypeV2('body.active')).toBe(false);
    expect(isSimComponentTypeV2('mystery')).toBe(false);
  });
});

describe('descriptors', () => {
  it.each(SIM_COMPONENT_TYPES_V2.map((t) => [t]))('%s: a sample config validates, a missing field and an extra field do not', (type) => {
    const d = COMPONENT_CONFIG_DESCRIPTORS_V2[type];
    expect(d.k).toBe('obj');
    const config = sample(d) as Record<string, unknown>;
    expect(validateComponentConfigV2(type, config)).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigV2(type, { ...config, bogus: 1 }).errors).toEqual([{ path: 'bogus', message: 'unknown field' }]);
    const keys = Object.keys(config);
    if (keys.length > 0) {
      const { [keys[0] as string]: _dropped, ...rest } = config;
      expect(validateComponentConfigV2(type, rest).errors).toEqual([{ path: keys[0], message: 'missing' }]);
    }
    expect(validateComponentConfigV2(type, null).ok).toBe(false);
    expect(validateComponentConfigV2(type, []).ok).toBe(false);
  });

  it('render to JSON Schema without error, closed objects with every property required but the optional ones', () => {
    for (const type of SIM_COMPONENT_TYPES_V2) {
      const s = descriptorSchema(COMPONENT_CONFIG_DESCRIPTORS_V2[type]) as { type: string; required: string[]; additionalProperties: boolean; properties: object };
      expect(s.type).toBe('object');
      expect(s.additionalProperties).toBe(false);
      const optional = (COMPONENT_CONFIG_DESCRIPTORS_V2[type] as { optional?: string[] }).optional ?? []; // only `spawn.spawnCountUpgrades`
      expect([...s.required].sort()).toEqual(Object.keys(s.properties).filter((k) => !optional.includes(k)).sort());
    }
  });

  it('a type outside the M5 set is rejected here, and an M5 type is not checked by the M4 validator', () => {
    expect(validateComponentConfigV2('body.active', {}).ok).toBe(false);
    expect(validateComponentConfigV2('nope', {}).errors[0]?.message).toMatch(/not a gen.rules\/2 component type/);
    expect(validateComponentConfig('production', { whatever: 1 }).ok).toBe(true); // unknown to the M4 table: accepted as unported
  });

  it('pins the fields the plan names: the hard-coded EA names become config fields, the dock geometry is nullable', () => {
    expect(Object.keys((COMPONENT_CONFIG_DESCRIPTORS_V2['ai.chinook'] as Extract<Desc, { k: 'obj' }>).props)).toEqual(expect.arrayContaining(['upgradedSupplyBoost', 'upgradedSupplyBoostUpgrade', 'maxBoxes']));
    expect(validateComponentConfigV2('dock.repair', { numberApproachPositions: -1, allowsPassthrough: false, geometry: null, timeForFullHealMs: 5000 }).ok).toBe(true);
    expect(validateComponentConfigV2('dock.repair', { numberApproachPositions: -1, allowsPassthrough: false, geometry: { start: null, action: null, end: null, waiting: [] }, timeForFullHealMs: 5000 }).ok).toBe(true);
    expect(validateComponentConfigV2('dock.repair', { numberApproachPositions: -1, allowsPassthrough: false, geometry: { start: { x: 1, y: 2 }, action: null, end: null, waiting: [] }, timeForFullHealMs: 5000 }).errors[0]?.path).toBe('geometry.start.z');
    expect(validateComponentConfigV2('upgrade.maxHealth', { triggeredBy: [], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, addMaxHealth: 50, changeType: 'sideways' }).ok).toBe(false);
  });
});

describe('disabled names', () => {
  it('are append-only, one word wide, and map to bits and masks', () => {
    expect(DISABLED_NAMES).toHaveLength(14); // the 13 of EA, then the GLA milestone's `sabotaged`
    expect(DISABLED_NAMES[13]).toBe('sabotaged');
    expect(DISABLED_WORDS).toBe(1);
    expect(DISABLED_NAMES.map((n) => disabledBit(n))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(disabledMask([])).toBe(0);
    expect(disabledMask(['default', 'scriptUnderpowered'])).toBe(1 | (1 << 12));
    expect(() => disabledMask(['bogus'])).toThrow(/unknown disabled type "bogus"/);
  });
});

describe('schema ids', () => {
  it('names gen.rules/2 next to the validator\'s gen.rules/1', () => {
    expect(RULES_SCHEMA).toBe('gen.rules/1');
    expect(RULES_SCHEMA_V2).toBe('gen.rules/2');
  });
});
