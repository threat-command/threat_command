// The gen.rules/4 validators (Milestone 6b phase 0): the schema-4 envelope, the converter from schema 3, the new special-power and faction fields, the V4 component
// descriptors, and the guarantee that every earlier schema still validates through `validateRulesFile`.
import { describe, expect, it } from 'vitest';
import { RULES_KINDS_V4, RULES_SCHEMA_V3, RULES_SCHEMA_V4, upgradeRulesFileV3, validateRulesFile, validateRulesFileV4 } from '../src/validateRules';
import { COMPONENT_CONFIG_DESCRIPTORS_V4, SIM_COMPONENT_TYPES_V4, isSimComponentTypeV4, validateComponentConfigV4 } from '../src/simComponentsV4';
import { clone, factionEntry, specialPowerEntry } from './samples';

type Doc = Record<string, any>;

const power = (over: Doc = {}): Doc => ({
  ...specialPowerEntry(), detectionTimeMs: 0, viewObjectDurationMs: 30000, viewObjectRange: 250, radiusCursorRadius: 100, shortcutPower: true, ...over,
});
const powers = (over: Doc = {}): Doc => ({ schema: RULES_SCHEMA_V4, kind: 'specialPowers', entries: [power(over)] });
const factions = (over: Doc = {}): Doc => ({
  schema: RULES_SCHEMA_V4, kind: 'factions',
  entries: [{ ...clone(factionEntry()), purchaseScienceSets: [{ commandSet: 'zh.PurchaseSet', rank: 1 }], powerShortcutSet: 'zh.Shortcuts', ...over }],
});

describe('gen.rules/4 envelope', () => {
  it('names the kinds of version 3 and validates a special-power file', () => {
    expect(RULES_SCHEMA_V4).toBe('gen.rules/4');
    expect(RULES_KINDS_V4).toContain('specialPowers');
    const r = validateRulesFile(powers());
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(validateRulesFileV4(powers()).ok).toBe(true);
  });

  it('rejects a v4 special power that lacks a v4 field, or has a negative one', () => {
    const missing = powers();
    delete missing.entries[0].viewObjectRange;
    expect(validateRulesFile(missing).ok).toBe(false);
    expect(validateRulesFile(powers({ detectionTimeMs: -1 })).ok).toBe(false);
    expect(validateRulesFile(powers({ shortcutPower: 'yes' })).ok).toBe(false);
  });

  it('a faction carries its purchase-science sets and shortcut set', () => {
    expect(validateRulesFile(factions()).errors).toEqual([]);
    expect(validateRulesFile(factions({ powerShortcutSet: null })).ok).toBe(true);
    expect(validateRulesFile(factions({ purchaseScienceSets: [{ commandSet: 'zh.PurchaseSet', rank: 0 }] })).ok).toBe(false);
    expect(validateRulesFile(factions({ purchaseScienceSets: 'zh.PurchaseSet' })).ok).toBe(false);
  });

  it('a faction may carry brown-out tiers (2050), with the offline tier no earlier than the slower-fire tier', () => {
    expect(validateRulesFile(factions({ brownoutTiers: { fireDeficit: 4, offlineDeficit: 8 } })).errors).toEqual([]);
    expect(validateRulesFile(factions({ brownoutTiers: { fireDeficit: 4, offlineDeficit: 4 } })).errors).toEqual([]);
    expect(validateRulesFile(factions({ brownoutTiers: { fireDeficit: 8, offlineDeficit: 4 } })).errors.map((e) => e.path)).toContain('$.entries[0].brownoutTiers.offlineDeficit');
    expect(validateRulesFile(factions({ brownoutTiers: { fireDeficit: 0, offlineDeficit: 4 } })).ok).toBe(false); // a tier starts at a deficit of 1 or more
    expect(validateRulesFile(factions({ brownoutTiers: { fireDeficit: 4 } })).ok).toBe(false);
    expect(validateRulesFile(factions({ brownoutTiers: { fireDeficit: 4, offlineDeficit: 8, surprise: 1 } })).ok).toBe(false);
  });

  it('a faction may carry a rank table of its own (2050), numbered 1, 2, 3 ... in order; one without it plays the ruleset\'s', () => {
    const row = (level: number, need: number) => ({ level, skillPointsNeeded: need, sciencesGranted: ['x.Science_Rank' + level], sciencePurchasePointsGranted: level === 1 ? 0 : 1 });
    expect(validateRulesFile(factions({ ranks: [row(1, 0), row(2, 120), row(3, 350)] })).errors).toEqual([]);
    expect(validateRulesFile(factions({ ranks: [row(1, 0), row(3, 120)] })).errors.map((e) => e.path)).toContain('$.entries[0].ranks[1].level');
    expect(validateRulesFile(factions({ ranks: [row(1, 0), { ...row(2, 120), skillPointsNeeded: -1 }] })).ok).toBe(false);
    expect(validateRulesFile(factions({ ranks: [{ ...row(1, 0), surprise: 1 }] })).ok).toBe(false);
    expect(validateRulesFile(factions({ ranks: 'many' })).ok).toBe(false);
  });

  it('an unknown schema is still refused', () => {
    expect(validateRulesFile({ ...powers(), schema: 'gen.rules/7' }).ok).toBe(false);
  });
});

describe('schema 3 files', () => {
  it('still validate, and the converter yields a valid v4 file with neutral defaults', () => {
    const v3 = { schema: RULES_SCHEMA_V3, kind: 'specialPowers', entries: [specialPowerEntry()] };
    expect(validateRulesFile(v3).errors).toEqual([]);
    const up = upgradeRulesFileV3(v3 as never);
    expect(up.schema).toBe(RULES_SCHEMA_V4);
    expect(up.entries[0]).toMatchObject({ detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: 0, shortcutPower: false });
    expect(validateRulesFile(up).errors).toEqual([]);
  });

  it('the converter gives factions empty sets', () => {
    const v3 = { schema: RULES_SCHEMA_V3, kind: 'factions', entries: [factionEntry()] };
    const up = upgradeRulesFileV3(v3 as never);
    expect(up.entries[0]).toMatchObject({ purchaseScienceSets: [], powerShortcutSet: null });
    expect(validateRulesFile(up).errors).toEqual([]);
  });

  it('the converter gives an old Chinook the combat-drop fields that never drop', () => {
    const chinook = { type: 'ai.chinook', key: 'ai', config: { maxBoxes: 1 } };
    const up = upgradeRulesFileV3({ schema: RULES_SCHEMA_V3, kind: 'objects', entries: [{ id: 'x', components: [chinook, { type: 'body.structure', key: 'b', config: {} }] }] } as never);
    const config = (up.entries[0] as Doc).components[0].config;
    expect(config).toMatchObject({ maxBoxes: 1, numRopes: 0, rappelSpeed: 0, minDropHeight: 0 });
    expect((up.entries[0] as Doc).components[1].config).toEqual({});
  });
});

describe('V4 component descriptors', () => {
  it('has 57 engine types, each with a descriptor', () => {
    expect(SIM_COMPONENT_TYPES_V4).toHaveLength(57);
    expect(new Set(SIM_COMPONENT_TYPES_V4).size).toBe(57);
    for (const t of SIM_COMPONENT_TYPES_V4) expect(COMPONENT_CONFIG_DESCRIPTORS_V4[t], t).toBeDefined();
    expect(isSimComponentTypeV4('power.spawn')).toBe(true);
    expect(isSimComponentTypeV4('body.structure')).toBe(false);
  });

  it('refuses an unknown type, a non-object config, a missing key, and an unknown key', () => {
    expect(validateComponentConfigV4('nope', {}).ok).toBe(false);
    expect(validateComponentConfigV4('ai.wander', 3).ok).toBe(false);
    const ok = { specialPower: 'zh.P', startsPaused: false, scriptedSpecialPowerOnly: false, ocl: 'zh.O', upgradeOcls: [], createLocation: 'createAtEdgeNearTarget', referenceObject: null, adjustPositionToPassable: false };
    expect(validateComponentConfigV4('power.spawn', ok).errors).toEqual([]);
    const missing = { ...ok } as Doc;
    delete missing.ocl;
    expect(validateComponentConfigV4('power.spawn', missing).ok).toBe(false);
    expect(validateComponentConfigV4('power.spawn', { ...ok, extra: 1 }).ok).toBe(false);
    expect(validateComponentConfigV4('power.spawn', { ...ok, createLocation: 'nowhere' }).ok).toBe(false);
  });
});
