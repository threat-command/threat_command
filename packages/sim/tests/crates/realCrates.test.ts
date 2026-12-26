// Real-data checks of crates and the Chinook transport (skipped without a pack: point GEN_MAPS_PACKS at an import made with
// `npm run gen -- import --data "$GEN_ZH_DATA" --out <dir> --profile stock`; GEN_REAL_REQUIRED=1 turns "no pack" into a failure).
// The numbers are EA data typed into docs/components/crates.md and contain.md, not read back from a sim run.
import { describe, expect, it } from 'vitest';
import type { OpenContainSlot, SimEvent } from '../../src';
import { haveRealRules as have, realWorld as makeReal } from '../fixtures/realC';

/** The Crusader's CreateCrateDie lists SalvageCrateData only and no stock object references EliteTankCrateData, so the test points the Crusader at it. */
function realWorld(seed: number, pointCrusaderAt?: string) {
  return makeReal(seed, (files) => {
    if (pointCrusaderAt === undefined) return;
    const crusader = (files.objects!.entries as { id: string; components: { type: string; config: { crateData: string[] } }[] }[]).find((e) => e.id === 'zh.AmericaTankCrusader');
    crusader!.components.find((c) => c.type === 'death.dropCrate')!.config.crateData = [pointCrusaderAt];
  });
}

describe.skipIf(!have)('real crates and transports', () => {
  it('EliteTankCrateData: over 10,000 elite deaths 75 percent drop a crate, and 75 percent of the drops are 1000 dollar crates (GEN-C-K22)', () => {
    const { world, make } = realWorld(21, 'zh.EliteTankCrateData');
    expect(world.content.crates.get('zh.EliteTankCrateData')?.creationChance).toBe(0.75);
    let drops = 0;
    let money = 0;
    const N = 10000;
    for (let i = 0; i < N; i++) {
      const tank = make('zh.AmericaTankCrusader', 2, 400, 400);
      tank.slots.experience!.setLevel('elite');
      const first = tank.id;
      world.kill(tank.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null });
      const crates = world.objects().filter((o) => o.id > first && o.template.kinds.includes('crate'));
      if (crates.length > 0) {
        drops++;
        if (crates[0]!.template.id === 'zh.1000DollarCrate') money++;
        expect(crates).toHaveLength(1);
      }
      // keep the world small: everything this death made, and the tank, go
      for (const o of world.objects()) if (o.id >= first) world.destroy(o.id);
      if (i % 64 === 0) world.step();
    }
    expect(Math.abs(drops / N - 0.75)).toBeLessThan(0.02);
    expect(Math.abs(money / drops - 0.75)).toBeLessThan(0.02);
  });

  it('the real Chinook holds 8 slots: five Rangers are inside, and an evacuation lets them out 3 ticks apart (GEN-C-C20)', () => {
    const { world, make } = realWorld(5);
    const chinook = make('zh.AmericaVehicleChinook', 1, 400, 400);
    const slot = chinook.slots.contain as OpenContainSlot;
    expect(slot.capacity()).toBe(8);
    const riders = Array.from({ length: 5 }, () => make('zh.AmericaInfantryRanger', 1, 400, 400));
    for (const r of riders) expect(slot.add(r)).toBe(true);
    expect(slot.used()).toBe(5);
    expect(slot.canContain(make('zh.ChinaTankOverlord', 1))).toBe(false); // hugeVehicle is on the forbidden list
    expect(slot.canContain(make('zh.AmericaInfantryRanger', 2))).toBe(false); // an enemy's rifleman
    world.step();
    world.enqueue({ type: 'evacuate', player: 1, objects: [chinook.id] });
    const ticks: number[] = [];
    for (let i = 0; i < 40; i++) {
      const res = world.step();
      for (const e of res.events as SimEvent[]) if (e.type === 'released') ticks.push(res.tick);
    }
    expect(ticks).toHaveLength(5);
    expect(ticks.slice(1).map((t, i) => t - (ticks[i] as number))).toEqual([3, 3, 3, 3]);
  });
});
