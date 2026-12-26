// 2050 generals, slice K7 (docs/plans/2050-generals-kiln-build.md 1.2): a queued unit's cancel refunds the price it was bought at, not the price now. The Host's Crawler Convoy cuts Forge Crawler
// prices 30% mid-match; the reverse (a rise) must not over-refund. Zero Hour never has a price effect, so its entries carry no `paidFactor` and its hashes do not move.
import { describe, expect, it } from 'vitest';
import type { PlayerEffectsDef } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const CUT = 'test.Upgrade_Cut';
const RISE = 'test.Upgrade_Rise';
type Entry = Record<string, unknown> & { id: string };
const upgrade = (files: RulesFiles, id: string, playerEffects: PlayerEffectsDef): void => {
  (files['upgrades']!.entries as Entry[]).push({ id, label: id, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, playerEffects, unmapped: [] });
};
const edit = (files: RulesFiles): void => {
  upgrade(files, CUT, { cost: [{ objects: ['u2050.Longbow'], percent: -30 }] });
  upgrade(files, RISE, { cost: [{ objects: ['u2050.Longbow'], percent: 25 }] });
};

function scene() {
  const w: U2050World = u2050World(1, edit);
  w.make('u2050.OpsCenter', ARGENT, 200, 200);
  const foundry = w.make('u2050.Foundry', ARGENT, 400, 400);
  w.world.players[ARGENT]!.money = 5000;
  return { w, foundry, money: () => w.world.players[ARGENT]!.money };
}
const queue = (s: ReturnType<typeof scene>): void => { s.w.world.enqueue({ type: 'train', player: ARGENT, objects: [s.foundry.id], template: 'u2050.Longbow', count: 1 } as never); s.w.run(2); };
const cancel = (s: ReturnType<typeof scene>): void => { s.w.world.enqueue({ type: 'cancel', player: ARGENT, objects: [s.foundry.id], entry: 1 } as never); s.w.run(2); };

describe('paid-price refunds', () => {
  it('a price cut bought while a unit is queued: the cancel refunds the full price paid', () => {
    const s = scene();
    queue(s);
    expect(s.money()).toBe(5000 - 1350);
    s.w.world.services.economy.addPlayerUpgrade(ARGENT, CUT);
    cancel(s);
    expect(s.money(), 'paid 1350, not 945').toBe(5000);
  });

  it('a price rise bought while a unit is queued: the cancel refunds what was paid, not more', () => {
    const s = scene();
    queue(s);
    s.w.world.services.economy.addPlayerUpgrade(ARGENT, RISE);
    cancel(s);
    expect(s.money(), 'paid 1350, not 1687').toBe(5000);
  });

  it('a unit queued after the cut is paid and refunded at the cut price (945)', () => {
    const s = scene();
    s.w.world.services.economy.addPlayerUpgrade(ARGENT, CUT);
    queue(s);
    expect(s.money()).toBe(5000 - 945);
    cancel(s);
    expect(s.money()).toBe(5000);
  });

  it('with no price effect an entry carries no paidFactor, so the hash and the save are Zero Hour\'s', () => {
    const s = scene();
    queue(s);
    const q = (s.foundry.slots.production as unknown as { queue: Record<string, unknown>[] }).queue;
    expect(q).toHaveLength(1);
    expect('paidFactor' in q[0]!).toBe(false);
  });
});
