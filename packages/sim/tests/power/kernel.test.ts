// The special-power kernel (Milestone 6b phase 0, power/kernel.ts, plan M6b-D1). Vectors by hand from EA's SpecialPowerModule.cpp and Player.cpp:
//   fx.PowerStrike: reload 240,000 ms = 7,200 ticks, shared-synced, needs fx.SciStrike. fx.PowerBeam: 7,200 ticks, own countdown, needs fx.SciBeam, public timer.
//   fx.PowerLocked: 120,000 ms = 3,600 ticks, StartsPaused, no science.
import { describe, expect, it } from 'vitest';
import { m6bWorld } from '../fixtures/m6bWorld';
import { initiations, slotOf } from '../fixtures/m6bPower';

describe('shared timers', () => {
  it('buying the science makes every module of the shared power ready at once; firing one restarts them all', () => {
    const w = m6bWorld();
    const a = w.spawn('fx.StrikeCenter', 1, 30, 30);
    const b = w.spawn('fx.StrikeCenter', 1, 60, 30);
    // EA quirk: a shared-synced power is "ready" by the player table from creation; the science gate lives in the command (next test).
    expect(slotOf(w.world, a)?.isReady()).toBe(true);
    w.step(100);
    w.world.enqueue({ type: 'purchaseScience', player: 1, science: 'fx.SciStrike' });
    const events = w.step(1);
    expect(events.some((e) => e.type === 'sciencePurchased' && e.science === 'fx.SciStrike')).toBe(true);
    expect(slotOf(w.world, a)?.isReady()).toBe(true);
    expect(slotOf(w.world, b)?.isReady()).toBe(true);
    const bought = w.world.tick;
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [a.id], power: 'fx.PowerStrike', pos: { x: 50, y: 50 } });
    const fired = w.step(1);
    expect(fired.some((e) => e.type === 'specialPowerFired' && e.source === a.id)).toBe(true);
    expect(initiations(w.world)).toHaveLength(1);
    // Shared: the other module is not ready either, until the table's tick.
    expect(slotOf(w.world, b)?.isReady()).toBe(false);
    expect(w.world.powers.sharedReadyTick(1, 'fx.PowerStrike')).toBe(w.world.tick + 7200);
    expect(w.world.tick).toBeGreaterThan(bought);
    const ready = w.world.powers.sharedReadyTick(1, 'fx.PowerStrike')!;
    w.step(ready - w.world.tick - 1);
    expect(slotOf(w.world, b)?.isReady()).toBe(false);
    w.step(1);
    expect(slotOf(w.world, b)?.isReady()).toBe(true);
  });

  it('refuses a power whose science is not owned', () => {
    const w = m6bWorld();
    const a = w.spawn('fx.StrikeCenter', 1, 30, 30);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [a.id], power: 'fx.PowerStrike', pos: { x: 50, y: 50 } });
    const events = w.step(1);
    expect(events.some((e) => e.type === 'commandRejected')).toBe(true);
    expect(initiations(w.world)).toHaveLength(0);
  });
});

describe('own countdown and science wake-up', () => {
  it('a module of a power that needs a science still counts down from creation; the purchase makes it ready now', () => {
    const w = m6bWorld();
    const tower = w.spawn('fx.BeamTower', 1, 30, 30);
    const created = w.world.tick;
    const slot = slotOf(w.world, tower)!;
    expect(slot.readyTick()).toBe(created + 7200);
    w.step(100);
    w.world.enqueue({ type: 'purchaseScience', player: 1, science: 'fx.SciBeam' });
    w.step(1);
    expect(slot.isReady()).toBe(true);
    expect(slot.readyTick()).toBeLessThanOrEqual(w.world.tick);
  });

  it('emits specialPowerReady once when the countdown ends', () => {
    const w = m6bWorld({ sciences: ['fx.SciBeam'] });
    w.spawn('fx.BeamTower', 1, 30, 30);
    const events = w.step(7201);
    expect(events.filter((e) => e.type === 'specialPowerReady')).toHaveLength(1);
    expect(w.step(10).filter((e) => e.type === 'specialPowerReady')).toHaveLength(0);
  });
});

describe('pause', () => {
  it('a module that StartsPaused is not ready; the unpause upgrade starts the countdown', () => {
    const w = m6bWorld();
    const locked = w.spawn('fx.LockedCenter', 1, 30, 30);
    const slot = slotOf(w.world, locked)!;
    expect(slot.pausedCount).toBe(1);
    w.step(500);
    expect(slot.isReady()).toBe(false);
    w.world.giveObjectUpgrade(locked, 'fx.UpgradeUnlock');
    expect(slot.pausedCount).toBe(0);
    expect(slot.readyTick()).toBeGreaterThan(w.world.tick);
  });

  it('a pause shifts the ready tick by the ticks spent paused', () => {
    const w = m6bWorld();
    const tower = w.spawn('fx.BeamTower', 1, 30, 30);
    const slot = slotOf(w.world, tower)!;
    const base = slot.readyTick();
    w.step(50);
    slot.pause(true);
    w.step(300);
    slot.pause(false);
    expect(slot.readyTick()).toBe(base + 300);
  });

  it('reports 0.99999 when paused at ready', () => {
    const w = m6bWorld({ sciences: ['fx.SciBeam'] });
    const tower = w.spawn('fx.BeamTower', 1, 30, 30);
    const slot = slotOf(w.world, tower)!;
    w.step(7300);
    expect(slot.isReady()).toBe(true);
    slot.pause(true);
    expect(slot.percentReady()).toBeCloseTo(0.99999, 5);
    expect(slot.isReady()).toBe(false);
  });
});

describe('mostReady and the hash', () => {
  it('picks a ready module over a recharging one', () => {
    const w = m6bWorld({ sciences: ['fx.SciStrike'] });
    const a = w.spawn('fx.StrikeCenter', 1, 30, 30);
    w.spawn('fx.StrikeCenter', 1, 60, 30);
    expect(w.world.powers.mostReady(1, 'fx.PowerStrike')?.object.id).toBe(a.id);
  });

  it('writes nothing to the world hash when no power exists', () => {
    const one = m6bWorld();
    const two = m6bWorld();
    one.step(5);
    two.step(5);
    expect(one.world.hash()).toBe(two.world.hash());
  });
});
