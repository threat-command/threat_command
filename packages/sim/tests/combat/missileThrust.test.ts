// Missiles flown through the thrust locomotor (Milestone 6b decision M6b-D6; docs/components/missile.md "Thrust flight"). The missile template carries a `physics` component and a
// `thrust` locomotor set; hand figures (per tick = per second / 30): initial velocity 90/s = 3, top speed 6, minimum 3, acceleration 0.75, ignition 300 ms = 9 ticks.
import { describe, expect, it } from 'vitest';
import type { Component, ComponentFactory, SimObject } from '../../src';
import { bodyOf, weaponsOf } from '../../src/combat';
import { physicsFactory } from '../../src/move/physics';
import type { PhysicsImpl } from '../../src/move/physics';
import { SHELL, SPHERE_1, combatData, makeCombatWorld, shooter, spec, unit, weaponDef } from '../fixtures/combat';
import type { CombatWorld } from '../fixtures/combat';

const walker: ComponentFactory = {
  type: 'test.walker', phase: 'physics', status: 'ported',
  create(obj, config): Component {
    const { dx, dy } = config as { dx: number; dy: number };
    return { type: 'test.walker', key: 'walker', update: () => { obj.pos.x += dx; obj.pos.y += dy; return 1; }, writeHash: () => {} };
  },
};

const LOCO = {
  id: 'fx.ThrustLoco', surfaces: ['air'], speed: 6, speedDamaged: 6, minSpeed: 3, minTurnSpeed: 99999, turnRate: 0.3, turnRateDamaged: 0.3, acceleration: 0.75, accelerationDamaged: 0.75,
  braking: 0, lift: 0, liftDamaged: 0, preferredHeight: 0, appearance: 'thrust', zAxis: 'noZMotiveForce', native: { maxThrustAngleRad: 0.7, allowAirborneMotiveForce: true },
};
/** The same missile, but it cruises 40 above the ground (the Tomahawk's shape: preferred height, damped) until it dives. */
const CRUISE = { ...LOCO, id: 'fx.CruiseLoco', preferredHeight: 40, native: { ...LOCO.native, preferredHeightDamping: 0.7 } };
const ROCKET = weaponDef({ id: 'fx.Rocket', primaryDamage: 40, primaryRadius: 10, range: 600, projectile: 'fx.Missile', delayMinTicks: 1000, delayMaxTicks: 1000 });
const PHYSICS = { mass: 1, forwardFrictionPerSec: 0, lateralFrictionPerSec: 0, aerodynamicFrictionPerSec: 0, zFrictionPerSec: 0 };

type MissileIn = Record<string, unknown>;
const missileTpl = (cfg: MissileIn, withPhysics = true, loco = 'fx.ThrustLoco') => ({
  ...SHELL, id: 'fx.Missile', geometry: SPHERE_1, kinds: ['projectile', 'smallMissile'],
  locomotorSets: [{ set: 'normal', refs: [loco] }],
  components: [spec('body.active', { maxHealth: 100, initialHealth: 100 }), ...(withPhysics ? [spec('physics', PHYSICS)] : []), spec('ai.missile', cfg)],
});
const hp = (o: SimObject): number => bodyOf(o)?.health as number;
const missiles = (w: CombatWorld): SimObject[] => w.world.objects().filter((o) => o.template.id === 'fx.Missile');
const velocity = (m: SimObject) => (m.slots.physics as PhysicsImpl).velocity;

function flight(cfg: MissileIn, victim: { dx?: number; dy?: number; x?: number; y?: number; z?: number } = {}, withPhysics = true, loco = 'fx.ThrustLoco') {
  const w = makeCombatWorld({
    templates: [
      shooter('fx.Rocket'),
      unit({ id: 'fx.Walker', hp: 1e9, armor: null, weapon: null, driver: false, extra: [spec('test.walker', { dx: victim.dx ?? 0, dy: victim.dy ?? 0 })], geometry: SPHERE_1 }),
      missileTpl(cfg, withPhysics, loco),
    ],
    data: combatData([ROCKET]), extraFactories: [walker, physicsFactory],
    locomotors: new Map([['fx.ThrustLoco', LOCO as never], ['fx.CruiseLoco', CRUISE as never]]),
  });
  const s = w.spawn('fx.Shooter', 1, 100, 100);
  const t = w.spawn('fx.Walker', 2, victim.x ?? 400, victim.y ?? 100);
  s.pos.z = 5;
  t.pos.z = victim.z ?? 5;
  return { w, s, t };
}
const shoot = (f: ReturnType<typeof flight>): number => {
  expect(weaponsOf(f.s)?.fire('primary', { kind: 'object', id: f.t.id })).toBe(true);
  return f.w.world.tick;
};
const stepUntilDamaged = (f: ReturnType<typeof flight>, max: number): number => {
  for (let i = 0; i < max; i++) {
    f.w.world.step();
    if (hp(f.t) < 1e9) return f.w.world.tick;
  }
  return -1;
};

const CFG: MissileIn = { initialVelocityPerSec: 90, ignitionDelayMs: 300, distanceToTargetForLock: 20, fuelLifetimeMs: 4000 };

describe('thrust flight: launch and ignition', () => {
  it('the launch is a motive force of mass x initial velocity along the bearing: 3 per tick at once, and nothing steers or pushes it before ignition', () => {
    const f = flight(CFG);
    shoot(f);
    f.w.run(1);
    const m = missiles(f.w)[0] as SimObject;
    expect(velocity(m).x).toBeCloseTo(3, 1);
    expect(Math.abs(velocity(m).y)).toBeLessThan(1e-6);
    f.w.run(7); // tick 8, still before the ignition at tick 9
    expect(velocity(m).x).toBeCloseTo(3, 1);
  });

  it('aims up at a target above it: dir.Z = 2 x rise / run (centres 60.5 - 10 = 50.5 over 300 gives 0.337, normalised 0.319 of the 3 per tick launch speed)', () => {
    const f = flight(CFG, { z: 60 });
    shoot(f);
    f.w.run(1);
    const m = missiles(f.w)[0] as SimObject;
    const zFactor = 50.5 / 300;
    const dirZ = (2 * zFactor) / Math.sqrt(1 + (2 * zFactor) ** 2);
    expect(velocity(m).z).toBeCloseTo(3 * dirZ - 64 / 900, 1);
    expect(velocity(m).x).toBeCloseTo(3 * Math.sqrt(1 - dirZ * dirZ), 1);
  });

  it('after ignition it accelerates (0.75 per tick^2) toward its top speed of 6 and holds it', () => {
    const f = flight(CFG);
    shoot(f);
    f.w.run(9 + 1);
    const m = missiles(f.w)[0] as SimObject;
    f.w.run(2);
    expect(velocity(m).x).toBeGreaterThan(3.5);
    f.w.run(25);
    expect(velocity(m).x).toBeGreaterThan(5.8);
    expect(velocity(m).x).toBeLessThanOrEqual(6.01);
  });

  it('a missile at the launch point has pitch 0 toward a target at its own height, and flies level', () => {
    const f = flight(CFG);
    shoot(f);
    f.w.run(20);
    const m = missiles(f.w)[0] as SimObject;
    expect(Math.abs(m.pos.z - 5)).toBeLessThan(2); // gravity and the thrust balance to within a couple of units
    expect(m.pos.x).toBeGreaterThan(150);
  });
});

describe('thrust flight: reaching the target', () => {
  it('hits a target 300 away once, for the weapon\'s damage, in about 9 ticks of coasting at 3 plus the rest at 6', () => {
    const f = flight(CFG);
    const fired = shoot(f);
    const hit = stepUntilDamaged(f, 120);
    // 27 units in the first 9 ticks, then ~273 at up to 6: about 9 + 46 = 55 ticks plus a few to reach speed and to lock and snap
    expect(hit - fired).toBeGreaterThan(50);
    expect(hit - fired).toBeLessThan(66);
    expect(1e9 - hp(f.t)).toBe(40);
    f.w.run(30);
    expect(1e9 - hp(f.t)).toBe(40);
    expect(missiles(f.w)).toHaveLength(0);
  });

  it('follows a victim that walks away sideways (tryToFollowTarget) and still hits it', () => {
    const f = flight(CFG, { dy: 1 });
    shoot(f);
    const hit = stepUntilDamaged(f, 200);
    expect(hit).toBeGreaterThan(0);
    expect(1e9 - hp(f.t)).toBe(40);
  });

  it('DistanceToTravelBeforeTurning holds the heading straight: a victim that walks off sideways is not followed until 40 units are flown', () => {
    const f = flight({ ...CFG, distanceToTravelBeforeTurning: 40, ignitionDelayMs: 0 }, { dy: 3 });
    shoot(f);
    f.w.run(3); // ignited, flying straight: 3-6 per tick, under 40 flown
    const m = missiles(f.w)[0] as SimObject;
    const yaw0 = m.yaw;
    f.w.run(2);
    expect(m.yaw).toBeCloseTo(yaw0, 6);
    f.w.run(30);
    expect(Math.abs(m.yaw - yaw0)).toBeGreaterThan(0.01);
  });
});

describe('thrust flight: cruising height and the dive (DistanceToTargetBeforeDiving)', () => {
  const peak = (f: ReturnType<typeof flight>): number => {
    let top = 0;
    for (let i = 0; i < 120 && hp(f.t) === 1e9; i++) {
      f.w.world.step();
      for (const m of missiles(f.w)) top = Math.max(top, m.pos.z);
    }
    return top;
  };

  it('climbs toward its preferred height of 40, dives within 80 of the target and hits it', () => {
    const f = flight({ ...CFG, ignitionDelayMs: 0, distanceToTargetBeforeDiving: 80 }, {}, true, 'fx.CruiseLoco');
    shoot(f);
    const top = peak(f);
    expect(top).toBeGreaterThan(20);
    expect(1e9 - hp(f.t)).toBe(40);
  });

  it('without the dive it is still at cruising height when it locks on 20 away, and flies over the target', () => {
    const f = flight({ ...CFG, ignitionDelayMs: 0, distanceToTargetBeforeDiving: 0 }, {}, true, 'fx.CruiseLoco');
    shoot(f);
    peak(f);
    f.w.run(60);
    expect(1e9 - hp(f.t)).toBe(0);
  });
});

describe('thrust flight: out of fuel', () => {
  it('stops accelerating and steering, falls under gravity, and is removed without harm when it lands far from the target', () => {
    const f = flight({ ...CFG, fuelLifetimeMs: 200, ignitionDelayMs: 0 }, { x: 650 });
    shoot(f);
    f.w.run(400);
    expect(1e9 - hp(f.t)).toBe(0);
    expect(missiles(f.w)).toHaveLength(0);
  });
});

describe('the kinematic flight remains for a missile without physics', () => {
  it('flies and hits as before (the synthetic fixtures that predate the thrust port)', () => {
    const f = flight({ ...CFG, maxSpeedPerSec: 180 }, {}, false);
    shoot(f);
    const hit = stepUntilDamaged(f, 120);
    expect(hit).toBeGreaterThan(0);
    expect(1e9 - hp(f.t)).toBe(40);
  });
});
