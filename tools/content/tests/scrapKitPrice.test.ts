// A scrap kit is bought with scrap (the scrapKits component), so its upgrade entry carries no money price: not the $1,000 / 30 s upgrade default.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const rules = join(fileURLToPath(new URL('../../..', import.meta.url)), 'content/packs/u2050-rules/rules');
const read = (k: string): { entries: Record<string, any>[] } => JSON.parse(readFileSync(join(rules, `${k}.json`), 'utf8'));

describe('scrap kit upgrades', () => {
  it('every kit named by a scrapKits component has a zero money price and its scrap price on the component', () => {
    const kits = new Map<string, number>();
    for (const o of read('objects').entries) for (const c of o.components ?? []) if (c.type === 'scrapKits') for (const k of c.config.kits) kits.set(k.upgrade, k.scrap);
    expect([...kits.keys()].sort()).toEqual(['u2050.Upgrade_FlakPod', 'u2050.Upgrade_Plow', 'u2050.Upgrade_WeldRig']);
    expect(kits.get('u2050.Upgrade_FlakPod')).toBe(100);
    expect(kits.get('u2050.Upgrade_Plow')).toBe(80);
    expect(kits.get('u2050.Upgrade_WeldRig')).toBe(80);
    const ups = new Map(read('upgrades').entries.map((u) => [u.id, u]));
    for (const id of kits.keys()) expect(ups.get(id)!.cost, id).toEqual({ money: 0, buildTimeSec: 0 });
  });
});
