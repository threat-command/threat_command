// `spawnAfterCooldown` (GLA milestone WP-B; docs/components/spawn-after-cooldown.md): EA FireOCLAfterWeaponCooldownUpdate.cpp over `fxgb.ToxinTruck`: a secondary weapon that fires every 3 ticks
// (100 ms), MinShotsToCreateOCL 4, OCLLifetimePerSecond 10,000 (= 300 ticks of life per second fired), OCLLifetimeMaxCap 180,000 ms (5,400 ticks); the module ConflictsWith `fxgb.UpgradeBeta`.
// A burst of n shots spans 3n ticks = n/10 seconds, so the puddle lives 300 x 3n / 30 = 30n ticks.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../src';
import { hasStatus } from '../../src/core/status';
import { glaWorld } from '../fixtures/glaWorld';

/** A truck (player 1) sprays a vehicle (player 2) for `ticks`, then is told to stop; returns when the puddle appeared and went. */
function burst(ticks: number, opts: { beta?: boolean; victimHp?: number } = {}) {
  const g = glaWorld(opts.victimHp === undefined ? {} : { ruleset: (r) => ({ ...r, objects: (r.objects ?? []).map((o) => (o.id === 'fxgb.Victim' ? { ...o, components: (o.components ?? []).map((c) => (c.type.startsWith('body.') ? { ...c, config: { ...(c.config as object), maxHealth: opts.victimHp, initialHealth: opts.victimHp } } : c)) } : o)) }) });
  const truck = g.spawn('fxgb.ToxinTruck', 1, 100, 100);
  const victim = g.spawn('fxgb.Victim', 2, 150, 100);
  if (opts.beta === true) g.world.enqueue({ type: 'debug.setUpgrade', player: 1, objects: [truck.id], upgrade: 'fxgb.UpgradeBeta', on: true });
  g.world.enqueue({ type: 'attackObject', player: 1, objects: [truck.id], target: victim.id });
  const born: number[] = [];
  const died: number[] = [];
  const ids = new Set<number>();
  const watch = (events: SimEvent[]): void => {
    for (const e of events) {
      if (e.type === 'objectCreated' && g.world.get((e as { id: number }).id)?.template.id === 'fxgb.PoisonField') {
        born.push(e.tick);
        ids.add((e as { id: number }).id);
      }
      if (e.type === 'objectDied' && ids.has((e as { victim: number }).victim)) died.push(e.tick);
    }
  };
  for (let t = 0; t < ticks; t++) watch(g.step(1));
  const shots = (truck.slots.weapons as unknown as { shotsFired: number }).shotsFired;
  g.world.enqueue({ type: 'stop', player: 1, objects: [truck.id] });
  const stopped = g.world.tick;
  // after the stop the idle truck finds the vehicle again: only the FIRST puddle is looked at
  for (let t = 0; t < 7000 && (born.length === 0 || died.length === 0); t++) {
    watch(g.step(1));
    if (t > 40 && born.length === 0) break; // no puddle after a stop and a generous wait
  }
  return { g, truck, victim, born, died, shots, stopped };
}

describe('spawnAfterCooldown', () => {
  it('a 60-tick spray (20 shots) leaves a puddle that lives 10 seconds per second fired: 30 x 20 = 600 ticks', () => {
    const r = burst(58); // the first shot is on the tick after the order; 58 ticks hold shots at 1, 4 ... 58: 20 of them
    expect(r.shots).toBe(20);
    expect(r.born[0]! - r.stopped).toBeLessThan(12); // it appears once the weapon could fire again and does not
    expect(r.died[0]! - r.born[0]!).toBe(600);
  });

  it('fewer than MinShotsToCreateOCL (4) shots make no puddle', () => {
    const r = burst(8); // shots at 0, 3, 6 ticks of firing: 3 shots
    expect(r.shots).toBe(3);
    expect(r.born).toEqual([]);
  });

  it('exactly 4 shots do', () => {
    const r = burst(11); // shots at 1, 4, 7, 10
    expect(r.shots).toBe(4);
    expect(r.born.length).toBeGreaterThanOrEqual(1);
    expect(r.died[0]! - r.born[0]!).toBe(120); // 30 x 4
  });

  it('the life is capped at OCLLifetimeMaxCap (180,000 ms = 5,400 ticks): 700 ticks of spray would be 7,000', () => {
    const r = burst(700, { victimHp: 1_000_000 });
    expect(r.shots).toBeGreaterThan(180);
    expect(r.died[0]! - r.born[0]!).toBe(5400);
  }, 60000);

  it('an upgrade the module ConflictsWith silences it (the stock truck has a second module for Anthrax Beta)', () => {
    const r = burst(58, { beta: true });
    expect(r.shots).toBe(20);
    expect(r.born).toEqual([]);
  });
});

describe('spawnAfterCooldown: the life is 30 ticks per shot', () => {
  it.each([11, 14, 20, 35, 58])('a spray of %i ticks: the puddle lives 30 x (shots fired) ticks', (ticks) => {
    const r = burst(ticks);
    expect(r.shots).toBeGreaterThanOrEqual(4);
    expect(r.died[0]! - r.born[0]!).toBe(30 * r.shots);
  });

  it.each([2, 5, 8])('a spray of %i ticks (fewer than 4 shots) leaves nothing', (ticks) => {
    const r = burst(ticks);
    expect(r.shots).toBeLessThan(4);
    expect(r.born).toEqual([]);
  });
});
