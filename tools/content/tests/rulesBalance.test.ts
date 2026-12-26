// Two guards on the shipped 2050 rules (review step 2, `docs/plans/2050-rules-pass.md` section 1, gates 2 and 3): no two factions' buildable units share a primary weapon, and no object
// costs within 10% of its Zero Hour counterpart. The twins check is outright (task W emptied it). The cost check is a RATCHET until the last offender goes (the Blockhouse waits on decision D;
// task G removed the sub-faction objects): a new offender fails, and so does a listed one that has been fixed (remove it from near-zh-baseline.json).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ZH_RULES, nearCosts, repoInput, zhCostsFrom } from '../originality';
import { objectOf, entriesOf, REPO, toolchain } from './helpers';

/** The primary weapon groups shared across factions by buildable units, from the built rules. */
export function twinsOf(objects: Record<string, any>[]): Record<string, string[]> {
  const byWeapon = new Map<string, { id: string; faction: string }[]>();
  for (const o of objects) {
    if (o['category'] !== 'unit' || o['buildable'] !== 'yes') continue;
    const primary = (o['weaponSets'] as { weapons: { slot: string; ref: string }[] }[])[0]?.weapons.find((w) => w.slot === 'primary')?.ref;
    if (primary === undefined) continue;
    byWeapon.set(primary, [...(byWeapon.get(primary) ?? []), { id: o['id'], faction: o['faction'] }]);
  }
  const out: Record<string, string[]> = {};
  for (const [w, users] of [...byWeapon].sort((a, b) => a[0].localeCompare(b[0]))) if (new Set(users.map((u) => u.faction)).size > 1) out[w] = users.map((u) => u.id).sort();
  return out;
}

describe('no cross-faction twins', () => {
  it('finds the twins in a synthetic set (the check can fail)', () => {
    const unit = (id: string, faction: string, weapon: string): Record<string, any> => ({ id, faction, category: 'unit', buildable: 'yes', weaponSets: [{ weapons: [{ slot: 'primary', ref: weapon }] }] });
    expect(twinsOf([unit('a1', 'A', 'w1'), unit('b1', 'B', 'w1'), unit('a2', 'A', 'w2'), unit('a3', 'A', 'w2'), unit('b2', 'B', 'w3'), { ...unit('b3', 'B', 'w2'), buildable: 'no' }]))
      .toEqual({ w1: ['a1', 'b1'] });
  });

  it('no two factions share a primary weapon on buildable units in the shipped rules', () => {
    expect(twinsOf(entriesOf(toolchain().built, 'objects') as Record<string, any>[])).toEqual({});
  });

  it('the main battle tanks of the four former twin groups each fire their own gun (the check reads real weapon ids)', () => {
    const primary = (id: string): string => objectOf(toolchain().built, id).weaponSets[0].weapons.find((w: { slot: string }) => w.slot === 'primary').ref;
    expect(['Sabre', 'Ram', 'Magpie', 'Rattler'].map((n) => primary(`u2050.${n}`))).toEqual(['u2050.Weapon_Coilgun', 'u2050.Weapon_RamCannon', 'u2050.Weapon_ScrapCannon', 'u2050.Weapon_ScrapAutocannon']);
  });
});

const haveZh = existsSync(join(DEFAULT_ZH_RULES, 'zh-rules/rules/objects.json'));
describe.skipIf(!haveZh)('no near-Zero Hour costs (reads the local stock import; skipped without it, like the checker)', () => {
  const baseline = (JSON.parse(readFileSync(join(REPO, 'tools/content/tests/near-zh-baseline.json'), 'utf8')) as { near: string[] }).near;

  it('nearCosts compares within a percent of the counterpart price (synthetic prices, no Zero Hour data)', () => {
    const objects = [{ id: 'a', cost: { money: 109 } }, { id: 'b', cost: { money: 110 } }, { id: 'c', cost: { money: 91 } }, { id: 'd', cost: { money: 90 } }, { id: 'e', cost: { money: 100 } }];
    const pairs = { a: 'z', b: 'z', c: 'z', d: 'z', e: 'z' };
    const found = nearCosts({ objects, pairs, zhCost: () => 100 }, 10).map((f) => f.where);
    expect(found).toEqual(['a', 'c', 'e']);
    expect(nearCosts({ objects, pairs, zhCost: null })).toEqual([]);
  });

  it('only the objects of the baseline are within 10% of their Zero Hour price (the baseline is empty since D-A re-priced the Blockhouse)', () => {
    const near = nearCosts(repoInput(zhCostsFrom(DEFAULT_ZH_RULES))).map((f) => f.where);
    expect(near.filter((id) => !baseline.includes(id)), 'new near copies').toEqual([]);
    expect(baseline.filter((id) => !near.includes(id)), 'fixed: remove from near-zh-baseline.json').toEqual([]);
    expect(baseline.length).toBe(0);
  });
});
