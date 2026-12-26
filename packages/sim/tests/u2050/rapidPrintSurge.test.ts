// 2050 Null Directive N3: Rapid Print Surge (docs/plans/2050-generals-null-build.md slice N3). A producer marked `printSurge` advances its front UNIT entry four frames a tick while the owner's
// `PlayerState.printSurgeUntil` runs; upgrades, an unmarked producer and the other players are untouched. The shipped Fabricator carries the flag since N6 (tuning.json), so `marked: false` removes it here. Lean Draw's
// button is turned into the capstone so the launch goes through the real `specialPower` command. A Mite is 90 ticks at the stock rate, 78 at the Fabricator's 1.15 (mitesTapAnyBuilding.test.ts).
import { describe, expect, it } from 'vitest';
import { ND, ndWorld } from '../fixtures/u2050Nd';
import type { NdWorld } from '../fixtures/u2050Nd';
import type { RulesFiles } from '../fixtures/u2050';

type Entry = { id: string; components?: { type: string; config: Record<string, unknown> }[] };
const objects = (files: RulesFiles): Entry[] => files['objects']!.entries as Entry[];
const cfgOf = (files: RulesFiles, id: string, type: string): Record<string, unknown> => objects(files).find((o) => o.id === id)!.components!.find((c) => c.type === type)!.config;
const UP = 'test.Upgrade_Surge';

const edit = (marked: boolean) => (files: RulesFiles): void => {
  if (marked) cfgOf(files, 'u2050.Fabricator', 'production')['printSurge'] = true;
  else delete cfgOf(files, 'u2050.Fabricator', 'production')['printSurge']; // N6 sets it in the shipped rules
  for (const sp of files['specialPowers']!.entries as { id: string; reloadMs: number }[]) if (sp.id === 'u2050.Power_LeanDraw') sp.reloadMs = 1000; // the real cooldown is 3 minutes
  Object.assign(cfgOf(files, 'u2050.Core', 'power.nullCard'), { effect: 'printSurge', seconds: 20 }); // the first nullCard on the Core is Lean Draw
  (files['upgrades']!.entries as unknown[]).push({ id: UP, label: UP, type: 'player', cost: { money: 0, buildTimeSec: 10 }, builtin: true, unmapped: [] });
};

function scene(marked = true) {
  const w = ndWorld(1, edit(marked));
  const core = w.make('u2050.Core', ND, 100, 100);
  for (const y of [200, 260, 320]) w.make('u2050.Reactor', ND, 200, y); // a unit draws power: short of it, production slows
  const fab = w.make('u2050.Fabricator', ND, 500, 100);
  w.make('u2050.CommandBunker', 2, 2500, 2500);
  w.run(2);
  return { w, core, fab };
}
const press = (w: NdWorld, core: { id: number }): void => {
  w.world.enqueue({ type: 'purchaseScience', player: ND, science: 'u2050.Science_Card_Standard_R2_LeanDraw' });
  w.run(2);
  w.world.enqueue({ type: 'specialPower', player: ND, objects: [core.id], power: 'u2050.Power_LeanDraw' });
  w.run(1);
};
const me = (w: NdWorld) => w.world.players[ND]!;
/** Ticks from the order until `type` is first emitted (-1 if none within `max`). */
function ticksTo(w: NdWorld, type: string, max: number): number {
  const t0 = w.world.tick;
  for (let i = 0; i < max; i++) if (w.run(1).some((e) => e.type === type)) return w.world.tick - t0;
  return -1;
}
const train = (w: NdWorld, fab: { id: number }): void => w.world.enqueue({ type: 'train', player: ND, objects: [fab.id], template: 'u2050.Mite' });

describe('Rapid Print Surge', () => {
  it('no surge: a Mite from a marked Fabricator takes N ticks; an UNMARKED Fabricator in a surge takes the same N', () => {
    const a = scene(true);
    train(a.w, a.fab);
    const base = ticksTo(a.w, 'unitProduced', 200);
    expect(base).toBeGreaterThan(70);
    const b = scene(false);
    me(b.w).printSurgeUntil = b.w.world.tick + 1000;
    train(b.w, b.fab);
    expect(ticksTo(b.w, 'unitProduced', 200), 'a producer without the flag is unchanged').toBe(base);
  });

  it('the launch sets the record for 20 s (600 ticks) and a unit entry then finishes in a quarter of its time', () => {
    const base = scene();
    train(base.w, base.fab);
    const full = ticksTo(base.w, 'unitProduced', 200);
    const { w, core, fab } = scene();
    press(w, core);
    expect(me(w).printSurgeUntil! - w.world.tick).toBe(600); // 20 s = 600 ticks
    train(w, fab);
    const fast = ticksTo(w, 'unitProduced', 200);
    expect(fast).toBeGreaterThan(0);
    expect(fast).toBeLessThanOrEqual(Math.ceil((full - 1) / 4) + 2);
    expect(fast).toBeLessThan(full / 3);
  });

  it('an entry started before the surge does not jump when the surge starts', () => {
    const { w, core, fab } = scene();
    train(w, fab);
    w.run(40);
    const pct = (): number => (fab.components.find((c) => c.type === 'production') as unknown as { queue: { percent: number }[] }).queue[0]!.percent;
    const before = pct();
    expect(before).toBeGreaterThan(30);
    expect(before).toBeLessThan(60);
    press(w, core); // three ticks pass: at most 3 frames unsurged, and the launch tick itself gains four at the most
    expect(pct() - before, 'about 3 to 7 frames of 78 (4 to 9 percent), not the rest').toBeLessThan(12);
    const left = ticksTo(w, 'unitProduced', 60);
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(12); // under 40 frames left at four a tick (unsurged: 35 ticks)
    expect(left).toBeGreaterThan(3);
  });

  it('an upgrade is not sped up: Base Stealth at the Core takes as long in a surge as out of one', () => {
    const upgradeTicks = (surge: boolean): number => {
      const { w, core } = scene();
      if (surge) press(w, core);
      w.world.enqueue({ type: 'upgrade', player: ND, objects: [core.id], upgrade: 'u2050.Upgrade_BaseStealth' });
      return ticksTo(w, 'upgradeCompleted', 700);
    };
    const plain = upgradeTicks(false);
    expect(plain).toBeGreaterThan(400); // 20 s; the Fabricator researches nothing since the Purge Protocol went (B8)
    expect(upgradeTicks(true)).toBe(plain);
  });

  it('the record is gone on the tick 20 s after the launch, and production is back to full length', () => {
    const base = scene();
    train(base.w, base.fab);
    const full = ticksTo(base.w, 'unitProduced', 200);
    const { w, core, fab } = scene();
    press(w, core);
    const until = me(w).printSurgeUntil!;
    w.run(until - 1 - w.world.tick);
    expect(me(w).printSurgeUntil).toBe(until);
    w.run(1);
    expect(w.world.tick).toBe(until);
    expect(me(w).printSurgeUntil).toBeUndefined();
    train(w, fab);
    expect(ticksTo(w, 'unitProduced', 200)).toBe(full);
  });

  it('a launch while it runs restarts it from now (no stacking) and never shortens a later end', () => {
    const { w, core } = scene();
    press(w, core);
    const first = me(w).printSurgeUntil!;
    w.run(100);
    w.world.enqueue({ type: 'specialPower', player: ND, objects: [core.id], power: 'u2050.Power_LeanDraw' });
    w.run(1);
    expect(me(w).printSurgeUntil, 'the second press ends 600 ticks after itself, not after the first').toBe(w.world.tick + 600 - 1 + 1);
    expect(me(w).printSurgeUntil).toBeLessThan(first + 600);
    me(w).printSurgeUntil = w.world.tick + 5000; // a later end already in place
    w.run(100);
    w.world.enqueue({ type: 'specialPower', player: ND, objects: [core.id], power: 'u2050.Power_LeanDraw' });
    w.run(1);
    expect(me(w).printSurgeUntil).toBe(w.world.tick - 101 + 5000);
  });

  it('save mid-surge reloads to the same hash, the same record, and the same hash on each of the next 120 ticks', () => {
    const { w, core, fab } = scene();
    train(w, fab);
    press(w, core);
    w.run(3);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = ndWorld(1, edit(true));
    b.world.restore(saved as never);
    expect(b.world.players[ND]!.printSurgeUntil).toBe(me(w).printSurgeUntil);
    expect(b.world.hash()).toBe(w.world.hash());
    for (let i = 0; i < 120; i++) { w.run(1); b.run(1); expect(b.world.hash(), `tick ${w.world.tick}`).toBe(w.world.hash()); }
  });
});
