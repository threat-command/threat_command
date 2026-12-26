// continuous fire: the Gattling spin-up. Spec: docs/components/continuous-fire.md. Vectors: tests/vectors/continuous-fire.json (typed from FiringTracker.cpp).
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { weaponsOf } from '../../src/combat';
import { ContinuousFire } from '../../src/combat/continuousFire';
import { hasCondition } from '../../src/core/status';
import { airWorld } from '../jet/airWorld';
import vectors from '../vectors/continuous-fire.json';

/** A tracker on a real (inert) object, with the bonus flags kept in a set like the weapon set does. */
function tracker(obj: SimObject): { cf: ContinuousFire; flags: Set<string> } {
  const flags = new Set<string>();
  const cf = new ContinuousFire({
    obj,
    hasBonusCondition: (n) => flags.has(n),
    setBonusCondition: (n, on) => {
      if (on) flags.add(n);
      else flags.delete(n);
    },
  });
  return { cf, flags };
}

const W = vectors.weapon;

describe('the tracker against the vectors (hand-typed from FiringTracker.cpp)', () => {
  it('every step of the table: stage and count after each shot', () => {
    const w = airWorld();
    const { cf } = tracker(w.create('fxb.Dummy', 1, 100, 100));
    let checked = 0;
    for (const step of vectors.steps) {
      for (const shot of step.shots) {
        cf.shotFired(shot.tick, { oneShots: W.oneShots, twoShots: W.twoShots, coastTicks: W.coastTicks, nextShotTick: shot.next }, shot.victim);
        expect({ step: step.name, tick: shot.tick, stage: cf.stage, count: cf.shots }).toEqual({ step: step.name, tick: shot.tick, stage: shot.stage, count: shot.count });
        checked++;
      }
    }
    expect(checked).toBe(10);
  });

  it('going quiet: the cool-down runs once the coast time has passed and drops straight to slow, then clears', () => {
    const w = airWorld();
    const obj = w.create('fxb.Dummy', 1, 100, 100);
    const { cf } = tracker(obj);
    const fire = (tick: number, victim: number, next: number): void => cf.shotFired(tick, { oneShots: W.oneShots, twoShots: W.twoShots, coastTicks: W.coastTicks, nextShotTick: next }, victim);
    for (const step of vectors.steps.slice(0, 4)) for (const s of step.shots) fire(s.tick, s.victim, s.next);
    const [spin, clear] = vectors.coast as [{ coastEnds: number; updateAt: number; stage: number; spinDown: boolean; count: number; updateAgainIn: number }, { updateAt: number; spinDown: boolean; updateAgainIn: number; thenAt: number; thenUpdateAgainIn: null }];
    expect(cf.stage).toBe(2);
    // inside the coast time nothing happens, and it asks to be run again when the coast ends
    expect(cf.update(spin.coastEnds - 1)).toBe(2);
    expect(cf.stage).toBe(2);
    expect(cf.update(spin.coastEnds)).toBe(1); // not yet: it needs `now > startCooldown`
    expect(cf.update(spin.updateAt)).toBe(spin.updateAgainIn);
    expect(cf.stage).toBe(spin.stage);
    expect(cf.shots).toBe(spin.count);
    expect(hasCondition(obj.conditions, 'continuousFireSlow')).toBe(spin.spinDown);
    expect(hasCondition(obj.conditions, 'continuousFireFast')).toBe(false);
    expect(cf.update(clear.updateAt)).toBe(clear.updateAgainIn);
    expect(hasCondition(obj.conditions, 'continuousFireSlow')).toBe(clear.spinDown);
    expect(cf.update(clear.thenAt)).toBe(clear.thenUpdateAgainIn);
  });
});

type Fired = Extract<SimEvent, { type: 'weaponFired' }>;

describe('a gatling tank in the world', () => {
  it('fires faster as it spins up: 12 ticks apart for the first three shots, then 8 at mean, then 6 at fast', () => {
    const w = airWorld();
    const tank = w.create('fxb.GatlingTank', 1, 500, 500);
    const dummy = w.create('fxb.HeavyDummy', 2, 500, 650);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [tank.id], target: dummy.id });
    const shots = w.run(160).filter((e): e is Fired => e.type === 'weaponFired' && e.source === tank.id).map((e) => e.tick);
    expect(shots.length).toBeGreaterThanOrEqual(12);
    const gaps = shots.slice(1, 12).map((t, i) => t - (shots[i] as number));
    // the delay after a shot is worked out before the tracker moves a stage, so each stage's rate shows from the next shot on
    expect(gaps).toEqual([12, 12, 12, 8, 8, 8, 8, 6, 6, 6, 6]);
  });

  it('the stage shows as a condition on the object, and spins back down after the coast time', () => {
    const w = airWorld();
    const tank = w.create('fxb.GatlingTank', 1, 500, 500);
    const dummy = w.create('fxb.Dummy', 2, 500, 650);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [tank.id], target: dummy.id });
    w.until(() => weaponsOf(tank)!.continuousFireStage().stage === 2, 200);
    expect(hasCondition(tank.conditions, 'continuousFireFast')).toBe(true);
    expect(hasCondition(tank.conditions, 'continuousFireMean')).toBe(false);
    w.world.enqueue({ type: 'stop', player: 1, objects: [tank.id] });
    w.run(3 * 30);
    expect(weaponsOf(tank)!.continuousFireStage()).toEqual({ stage: 0, shots: 0 });
    expect(hasCondition(tank.conditions, 'continuousFireFast')).toBe(false);
    expect(hasCondition(tank.conditions, 'continuousFireSlow')).toBe(false);
  });

  it('a unit whose weapon has no continuous fire never has a stage', () => {
    const w = airWorld();
    const tank = w.create('fxb.PodTank', 1, 500, 500);
    const dummy = w.create('fxb.HeavyDummy', 2, 500, 650);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [tank.id], target: dummy.id });
    w.run(100);
    expect(weaponsOf(tank)!.continuousFireStage()).toEqual({ stage: 0, shots: 0 });
  });
});
