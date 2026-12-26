// The wings locomotor (jets): circling a held position at minimum speed, the pose (bank, pitch), the repair of a template with no minimum speed and the
// per-instance caps take-off and landing use. Spec: docs/components/wings.md; vectors typed by hand in tests/vectors/wings.json.
import { describe, expect, it } from 'vitest';
import vectors from '../vectors/wings.json';
import { Locomotor, convertLocomotor } from '../../src/move/locomotor';
import type { LocomotorDef } from '../../src/move/locomotor';
import { aircraftPose, circlingGoal } from '../../src/move/wings';
import { airWorld } from '../jet/airWorld';
import type { LocomotionImpl } from '../../src/move/locomotion';

const wingsDef = (over: Partial<Parameters<typeof convertLocomotor>[0]> = {}): LocomotorDef => convertLocomotor({
  id: 'w', surfaces: ['air'], appearance: 'wings', zAxis: 'surfaceRelativeHeight', speed: 180, minSpeed: 60, minTurnSpeed: 150, acceleration: 90, braking: 10,
  lift: 135, turnRateDegPerSec: 120, preferredHeight: 60, ...over,
});

describe('wings: circling a held position (EA maintainCurrentPositionWings)', () => {
  it('there are vectors to run', () => {
    expect(vectors.circlingGoal.length).toBeGreaterThanOrEqual(5);
  });

  for (const v of vectors.circlingGoal) {
    it(v.name, () => {
      const g = circlingGoal(v.circlingRadius, v.minTurnRadius, v.from, v.held);
      expect(g.x).toBeCloseTo(v.goal.x, 1);
      expect(g.y).toBeCloseTo(v.goal.y, 1);
    });
  }
});

describe('wings: the pose (bank on a turn, pitch on a climb)', () => {
  for (const v of vectors.pose) {
    it(v.name, () => {
      const p = aircraftPose(v.turning as -1 | 0 | 1, v.speed, v.minTurnSpeed, v.vz);
      expect(p.roll).toBeCloseTo(v.roll, 6);
      expect(p.pitch).toBeCloseTo(v.pitch, 6);
    });
  }
});

describe('wings: a template with no minimum speed is repaired, as EA validate does', () => {
  for (const v of vectors.validate) {
    it(v.name, () => {
      const loco = new Locomotor(wingsDef({ minSpeed: v.minSpeedPerSec, minTurnSpeed: v.minTurnSpeedPerSec }));
      expect(loco.minSpeed).toBeCloseTo(v.repairedMinSpeedPerTick, 9);
      expect(loco.def.minTurnSpeed).toBeCloseTo(v.repairedMinTurnSpeedPerTick, 9);
    });
  }

  it('only wings are repaired: a hover template keeps a zero minimum speed', () => {
    const hover = new Locomotor(convertLocomotor({ id: 'h', surfaces: ['air'], appearance: 'hover', zAxis: 'surfaceRelativeHeight', speed: 120, acceleration: 60, turnRateDegPerSec: 180 }));
    expect(hover.minSpeed).toBe(0);
  });
});

describe('locomotor caps (EA setMaxLift, setMaxSpeed, setMaxTurnRate, setMaxBraking): the smaller of the template value and the cap', () => {
  for (const v of vectors.caps) {
    it(v.name, () => {
      const l = new Locomotor({ ...wingsDef(), lift: v.template, liftDamaged: v.template });
      l.setMaxLift(v.cap);
      expect(l.maxLift('pristine')).toBeCloseTo(v.result, 12);
    });
  }

  it('a speed cap at the minimum speed is what landing sets', () => {
    const l = new Locomotor(wingsDef());
    l.setMaxSpeed(l.minSpeed);
    expect(l.maxSpeed('pristine')).toBeCloseTo(2, 12); // 60 per second = 2 per tick
    l.setMaxSpeed(null);
    expect(l.maxSpeed('pristine')).toBeCloseTo(6, 12);
  });

  it('a turn rate cap of zero stops turning even in ultra-accurate mode (a dying jet cannot turn)', () => {
    const l = new Locomotor(wingsDef());
    l.ultraAccurate = true;
    expect(l.maxTurnRate('pristine')).toBeGreaterThan(0);
    l.setMaxTurnRate(0);
    expect(l.maxTurnRate('pristine')).toBe(0);
  });

  it('a braking cap lowers the braking, a higher one does not raise it', () => {
    const l = new Locomotor(wingsDef());
    const base = l.braking;
    l.setMaxBraking(base / 2);
    expect(l.braking).toBeCloseTo(base / 2, 12);
    l.setMaxBraking(base * 10);
    expect(l.braking).toBeCloseTo(base, 12);
  });
});

describe('wings in a world: a flying wing that is told to hold a position keeps flying (mutation 18: it would hover)', () => {
  function fly() {
    const w = airWorld();
    const jet = w.create('fxb.Raptor', 1, 1500, 1500, 60);
    const loco = jet.slots.locomotion as LocomotionImpl;
    jet.slots.physics!.velocity.x = 4;
    loco.setGoal({ pos: { x: 2000, y: 1500 }, mode: 'direct', arriveWithin: 1 });
    w.run(60);
    return { w, jet, loco };
  }

  it('its speed never falls below the template minimum while it holds, and it stays near the spot it was told to hold', () => {
    const { w, jet, loco } = fly();
    loco.clearGoal();
    const held = { x: jet.pos.x, y: jet.pos.y };
    const minSpeed = 2; // 60 per second
    let slowest = Infinity;
    let farthest = 0;
    for (let i = 0; i < 600; i++) {
      w.run(1);
      const v = jet.slots.physics!.velocity;
      if (i > 90) slowest = Math.min(slowest, Math.hypot(v.x, v.y));
      farthest = Math.max(farthest, Math.hypot(jet.pos.x - held.x, jet.pos.y - held.y));
      expect(jet.pos.z).toBeGreaterThan(20); // and stays up
    }
    expect(slowest).toBeGreaterThan(minSpeed * 0.7);
    expect(farthest).toBeLessThan(400);
  });

  it('and a flight that ends in a hover goal (arrival) does not hover either', () => {
    const { w, jet, loco } = fly();
    loco.setGoal({ pos: { x: jet.pos.x + 200, y: jet.pos.y }, mode: 'direct', arriveWithin: 1 });
    w.run(200);
    const v = jet.slots.physics!.velocity;
    expect(Math.hypot(v.x, v.y)).toBeGreaterThan(1.4);
  });
});
