// 2050 generals, slice S2 (docs/plans/2050-generals-build.md section 3), schema side: a science's optional `grantsUpgrades` and `grantsSciences`, and a player upgrade's optional `playerEffects`
// (`cost` and `buildTime` changes selected by kinds or objects, and named `factors`) validate; malformed ones are refused. Built on a copy of the committed 2050 rules (gen.rules/6).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateRulesFile } from '../src/validateRules';

type Doc = Record<string, any>;
const rules = (kind: string): Doc => JSON.parse(readFileSync(new URL(`../../../content/packs/u2050-rules/rules/${kind}.json`, import.meta.url), 'utf8')) as Doc;
const errors = (doc: Doc): string[] => validateRulesFile(doc).errors.map((e) => `${e.path}: ${e.message}`);

const science = (extra: Doc): Doc => {
  const doc = rules('sciences');
  Object.assign(doc.entries.find((e: Doc) => e.id === 'u2050.Science_Blind'), extra);
  return doc;
};
const playerUpgrade = (playerEffects: unknown, type = 'player'): Doc => {
  const doc = rules('upgrades');
  const entry = doc.entries.find((e: Doc) => e.type === 'player');
  entry.type = type;
  entry.playerEffects = playerEffects;
  return doc;
};

describe('the committed 2050 rules, as they stand', () => {
  it('validate (a baseline for the cases below)', () => {
    expect(errors(rules('sciences'))).toEqual([]);
    expect(errors(rules('upgrades'))).toEqual([]);
  });
});

describe('grantsUpgrades and grantsSciences', () => {
  it('are optional lists of ids', () => {
    expect(errors(science({ grantsUpgrades: ['u2050.Upgrade_ModeAggressive'], grantsSciences: ['u2050.Science_BoltOn'] }))).toEqual([]);
    expect(errors(science({ grantsUpgrades: [], grantsSciences: [] }))).toEqual([]);
  });

  it('must be lists of non-empty strings', () => {
    expect(errors(science({ grantsUpgrades: 'x' })).length).toBeGreaterThan(0);
    expect(errors(science({ grantsSciences: [''] })).length).toBeGreaterThan(0);
    expect(errors(science({ grantsSciences: [3] })).length).toBeGreaterThan(0);
  });

  it('grantsSciences names sciences of the file, never the science itself', () => {
    expect(errors(science({ grantsSciences: ['u2050.Science_NoSuchThing'] })).join('\n')).toContain('is not a science of the file');
    expect(errors(science({ grantsSciences: ['u2050.Science_Blind'] })).join('\n')).toContain('grants itself');
  });
});

describe('playerEffects on a player upgrade', () => {
  it('may hold cost and buildTime changes (by kinds, objects or both) and factors', () => {
    expect(errors(playerUpgrade({
      cost: [{ kinds: ['vehicle'], percent: 25 }, { objects: ['u2050.Depot'], percent: -50 }, { kinds: ['structure'], objects: ['u2050.Depot'], percent: 10 }],
      buildTime: [{ kinds: ['structure'], percent: -20 }],
      factors: { 'air.rearm': 1.33, 'mesh.reach': 1.25, 'mesh.bonus': 1.5 },
    }))).toEqual([]);
    expect(errors(playerUpgrade({}))).toEqual([]);
  });

  it('refuses a change that selects nothing, a percent of -100 or less, and an unknown key', () => {
    expect(errors(playerUpgrade({ cost: [{ percent: 25 }] })).join('\n')).toContain('at least one kind or object');
    expect(errors(playerUpgrade({ buildTime: [{ kinds: [], objects: [], percent: 25 }] })).join('\n')).toContain('at least one kind or object');
    expect(errors(playerUpgrade({ cost: [{ kinds: ['vehicle'], percent: -100 }] })).join('\n')).toContain('percent must be above -100');
    expect(errors(playerUpgrade({ cost: [{ kinds: ['vehicle'] }] })).length).toBeGreaterThan(0);
    expect(errors(playerUpgrade({ cost: [{ kinds: ['vehicle'], percent: 5, extra: 1 }] })).length).toBeGreaterThan(0);
    expect(errors(playerUpgrade({ speed: [] })).length).toBeGreaterThan(0);
  });

  it('refuses a factor of zero or less, or one that is not a number', () => {
    expect(errors(playerUpgrade({ factors: { 'air.rearm': 0 } })).join('\n')).toContain('a factor must be above 0');
    expect(errors(playerUpgrade({ factors: { 'air.rearm': -1 } })).join('\n')).toContain('a factor must be above 0');
    expect(errors(playerUpgrade({ factors: { 'air.rearm': '1.3' } })).length).toBeGreaterThan(0);
  });

  it('accepts 0 only for a presence factor (heat.splash)', () => {
    expect(errors(playerUpgrade({ factors: { 'heat.splash': 0 } }))).toEqual([]);
    expect(errors(playerUpgrade({ factors: { 'heat.splash': -0.5 } })).join('\n')).toContain('a factor must be 0 or above');
    expect(errors(playerUpgrade({ factors: { 'heat.cap': 0 } })).join('\n')).toContain('a factor must be above 0');
  });

  it('may hold quantity by template (Kiln: the Host\'s Levy 3); a bad quantity or a repeated object is refused', () => {
    expect(errors(playerUpgrade({ quantity: [{ object: 'u2050.Levy', quantity: 3 }, { object: 'u2050.Stalker', quantity: 2 }] }))).toEqual([]);
    expect(errors(playerUpgrade({ quantity: [] }))).toEqual([]);
    expect(errors(playerUpgrade({ quantity: [{ object: 'u2050.Levy', quantity: 0 }] })).join('\n')).toContain('quantity must be an integer of at least 1');
    expect(errors(playerUpgrade({ quantity: [{ object: 'u2050.Levy', quantity: 2.5 }] })).join('\n')).toContain('quantity must be an integer of at least 1');
    expect(errors(playerUpgrade({ quantity: [{ object: 'u2050.Levy', quantity: 3 }, { object: 'u2050.Levy', quantity: 2 }] })).join('\n')).toContain('named twice');
    expect(errors(playerUpgrade({ quantity: [{ object: '', quantity: 3 }] })).length).toBeGreaterThan(0);
    expect(errors(playerUpgrade({ quantity: [{ quantity: 3 }] })).length).toBeGreaterThan(0);
    expect(errors(playerUpgrade({ quantity: [{ object: 'u2050.Levy', quantity: 3, extra: 1 }] })).length).toBeGreaterThan(0);
    expect(errors(playerUpgrade({ quantity: 'x' })).length).toBeGreaterThan(0);
  });

  it('is refused on an object-type upgrade', () => {
    expect(errors(playerUpgrade({ factors: { 'air.rearm': 1.33 } }, 'object')).join('\n')).toContain('only a player upgrade may carry playerEffects');
  });
});
