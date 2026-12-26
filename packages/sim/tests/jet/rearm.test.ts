// 2050 `air.rearm` (docs/plans/2050-generals-build.md section 3, item 5): a player factor read in the jet's reload state. An empty Raptor's reload takes 240 ticks (jetAi.test.ts); an owner with an
// upgrade whose `playerEffects.factors` has `air.rearm` 1.33 reloads in floor(240 / 1.33) = 180, a quarter less. Without the factor the reload is the stock 240.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { weaponsOf } from '../../src/combat';
import { jetControlOf } from '../../src/ai/jet';
import { parkingOf } from '../../src/airfield';
import { airWorld } from './airWorld';
import type { AirWorld } from './airWorld';

const REARM = 'fx.Upgrade_Rearm';
const ev = <T extends SimEvent['type']>(w: AirWorld, type: T): Extract<SimEvent, { type: T }>[] => w.events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

/** A Raptor parked on an airfield of player 1, who owns `owned` upgrades. */
function parkedRaptor(owned: readonly string[]): { w: AirWorld; jet: SimObject } {
  const w = airWorld({
    edit: (rules) => ({ ...rules, upgrades: [...(rules.upgrades ?? []), { id: REARM, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, playerEffects: { factors: { 'air.rearm': 1.33 } } }] }),
  });
  w.create('fx.PowerPlant', 1, 300, 300);
  w.create('fx.SupplyCenter', 1, 400, 300);
  const af = w.create('fxb.Airfield', 1, 500, 500);
  expect(parkingOf(af)).toBeDefined();
  w.world.enqueue({ type: 'train', player: 1, objects: [af.id], template: 'fxb.Raptor', count: 1 });
  w.until(() => ev(w, 'parked').length === 1, 560);
  const jet = w.world.objects().find((o) => o.template.id === 'fxb.Raptor') as SimObject;
  for (const u of owned) w.world.services.economy.addPlayerUpgrade(1, u);
  return { w, jet };
}

/** Ticks an emptied jet spends reloading, from the start of the reload state until its clip is full. */
function reloadTicks(owned: readonly string[]): number {
  const { w, jet } = parkedRaptor(owned);
  weaponsOf(jet)!.setClipPercentFull('primary', 0, true);
  jetControlOf(jet)!.startFlight('reload');
  const start = w.world.tick;
  const r = w.until(() => weaponsOf(jet)!.ammoOf('primary').remaining === 4, 400);
  expect(r.ok).toBe(true);
  return w.world.tick - start;
}

describe('air.rearm', () => {
  it('an owner with no such factor reloads in the stock time', () => {
    expect(reloadTicks([])).toBe(240);
  });

  it('air.rearm 1.33 shortens the reload by a quarter', () => {
    expect(reloadTicks([REARM])).toBe(180);
  });
});
