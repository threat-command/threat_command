// The stock Zero Hour pack's scatter patterns and historic bonuses reach the sim non-zero through the compile path (`timeMs` -> `timeTicks`). Skips without the stock import
// (tests/realData.ts); GEN_REAL_REQUIRED=1 makes the missing pack a failure.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileContent, rulesetFromFiles } from '../../src';
import { historicBonusOf, scatterTargetsOf } from '../../src/combat/data';
import { realPacks } from '../../../../tests/realData';

const real = realPacks({ label: 'stock scatter targets and historic bonuses', need: ['zh-rules/rules/weapons.json', 'zh-rules/rules/objects.json'] });

function weapon(id: string) {
  const files: Record<string, { entries: unknown[] }> = {};
  for (const kind of ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'specialPowers']) {
    const f = join(real.path('zh-rules', 'rules'), `${kind}.json`);
    if (existsSync(f)) files[kind] = JSON.parse(readFileSync(f, 'utf8')) as { entries: unknown[] };
  }
  const def = compileContent(rulesetFromFiles(files)).weapons?.get(id);
  if (def === undefined) throw new Error(`no weapon ${id} in the stock pack`);
  return def;
}

describe.skipIf(real.skip)('stock weapons reach the sim with their scatter pattern and historic bonus', () => {
  it('the pack is there', () => expect(real.have, real.reason).toBe(true));

  it('the napalm missile: 3000 ms is 90 ticks, radius 100, count 8, the firestorm creation weapon', () => {
    expect(historicBonusOf(weapon('zh.NapalmMissileWeapon'))).toEqual({ timeTicks: 90, radius: 100, count: 8, weapon: 'zh.FirestormSmallCreationWeapon' });
  });

  it('the Inferno Cannon: 90 ticks, radius 20, count 3; the upgraded gun makes the black napalm firestorm', () => {
    expect(historicBonusOf(weapon('zh.InfernoCannonGun'))).toEqual({ timeTicks: 90, radius: 20, count: 3, weapon: 'zh.FirestormSmallCreationWeapon' });
    expect(historicBonusOf(weapon('zh.InfernoCannonGunUpgraded'))?.weapon).toBe('zh.BlackNapalmFirestormSmallCreationWeapon');
  });

  it('a weapon without a historic bonus has none', () => {
    expect(historicBonusOf(weapon('zh.ScudStormWeapon'))).toBeNull();
  });

  it('the Scud Storm: scalar 120 and nine offsets, the first (0, 0.133) and the last (-0.567, 0.433)', () => {
    const s = scatterTargetsOf(weapon('zh.ScudStormWeapon'));
    expect(s.scalar).toBe(120);
    expect(s.targets.length).toBe(9);
    expect(s.targets[0]).toEqual({ x: 0, y: 0.133 });
    expect(s.targets[8]).toEqual({ x: -0.567, y: 0.433 });
  });

  it('the Comanche rocket pods: scalar 50 and twenty offsets for a clip of 20', () => {
    const w = weapon('zh.ComancheRocketPodWeapon');
    const s = scatterTargetsOf(w);
    expect(s.scalar).toBe(50);
    expect(s.targets.length).toBe(20);
    expect(w.clipSize).toBe(20);
    expect(s.targets[2]).toEqual({ x: -0.067, y: 0.667 });
  });
});
