// Missiles (ai.missile): ignition, thrust, homing, lock-on, fuel, target loss. Spec: docs/components/missile.md.
// Hand-computed flight (speed per tick = per second / 30): see the comments on each case.
import { describe, expect, it } from 'vitest';
import type { Component, ComponentFactory, SimObject } from '../../src';
import { bodyOf, weaponsOf } from '../../src/combat';
import { steer } from '../../src/combat/projectiles/missile';
import { SHELL, SPHERE_1, combatData, dummy, makeCombatWorld, shooter, spec, unit, weaponDef } from '../fixtures/combat';
import type { CombatWorld } from '../fixtures/combat';

const walker: ComponentFactory = {
  type: 'test.walker', phase: 'physics', status: 'ported',
  create(obj, config): Component {
    const { dx, dy } = config as { dx: number; dy: number };
    return { type: 'test.walker', key: 'walker', update: () => { obj.pos.x += dx; obj.pos.y += dy; return 1; }, writeHash: () => {} };
  },
};

const ROCKET = weaponDef({ id: 'fx.Rocket', primaryDamage: 40, primaryRadius: 10, range: 600, projectile: 'fx.Missile', delayMinTicks: 1000, delayMaxTicks: 1000 });
type MissileIn = Record<string, unknown>; // ruleset units; spec() converts them
const missileTpl = (cfg: MissileIn) => ({ ...SHELL, id: 'fx.Missile', geometry: SPHERE_1, kinds: ['projectile', 'smallMissile'], components: [spec('body.active', { maxHealth: 100, initialHealth: 100 }), spec('ai.missile', cfg)] });
const hp = (o: SimObject): number => bodyOf(o)?.health as number;
const missiles = (w: CombatWorld): SimObject[] => w.world.objects().filter((o) => o.template.id === 'fx.Missile');

function flight(cfg: MissileIn, victimDx = 0, victimDy = 0, victimX = 400) {
  const w = makeCombatWorld({
    templates: [shooter('fx.Rocket'), unit({ id: 'fx.Walker', hp: 1e9, armor: null, weapon: null, driver: false, extra: [spec('test.walker', { dx: victimDx, dy: victimDy })], geometry: SPHERE_1 }), missileTpl(cfg)],
    data: combatData([ROCKET]), extraFactories: [walker],
  });
  const s = w.spawn('fx.Shooter', 1, 100, 100);
  const t = w.spawn('fx.Walker', 2, victimX, 100);
  t.pos.z = 5; // a sphere's position is its centre; the shooter's centre is at height 5 too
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

describe('a straight flight (initial 150/s = 5 per tick, ignition 600 ms = 18 ticks, top speed 300/s = 10 per tick)', () => {
  const cfg: MissileIn = { initialVelocityPerSec: 150, maxSpeedPerSec: 300, ignitionDelayMs: 600, distanceToTargetForLock: 75 };

  it('coasts at the initial speed for the ignition delay: 18 updates x 5 = 90 along x, then jumps to 10 per tick', () => {
    const f = flight(cfg);
    const fired = shoot(f);
    f.w.run(18);
    const m = missiles(f.w)[0] as SimObject;
    expect(m.pos.x - 100).toBeCloseTo(90, 9);
    f.w.run(1);
    expect(m.pos.x - 100).toBeCloseTo(100, 9);
    expect(fired).toBe(0);
  });

  it('locks on inside 75 of the target and detonates 39 ticks after launch (hand computed: lock at x=330, kill-run to x=400)', () => {
    // Update k moves it: x = 100 + 5 * 18 = 190 after k = 18; then +10 per update. Lock when 2D distance < 75, i.e. x > 325:
    // k = 32 (x = 330). Kill state: moves 10 per update while the distance exceeds 10 (x = 340 ... 390 at k = 38);
    // at k = 39 the distance is 10 <= speed, so it snaps to the target and detonates.
    const f = flight(cfg);
    const fired = shoot(f);
    const hitTick = stepUntilDamaged(f, 80);
    expect(hitTick - fired).toBe(39);
    expect(1e9 - hp(f.t)).toBe(40);
  });

  it('the spent missile lingers killSelfDelay (100 ms = 3 ticks) and is then removed', () => {
    const f = flight(cfg);
    shoot(f);
    const hitTick = stepUntilDamaged(f, 80);
    expect(missiles(f.w)).toHaveLength(1);
    f.w.run(2);
    expect(missiles(f.w)).toHaveLength(1);
    f.w.run(1);
    expect(missiles(f.w)).toHaveLength(0);
    expect(hitTick).toBeGreaterThan(0);
  });

  it('damage is dealt once: the lingering missile does not blow up again', () => {
    const f = flight(cfg);
    shoot(f);
    stepUntilDamaged(f, 80);
    f.w.run(10);
    expect(1e9 - hp(f.t)).toBe(40);
  });
});

describe('homing and loss of the target', () => {
  it('chases a target driving sideways at 2 per tick and hits it (turn rate 360 deg/s)', () => {
    const f = flight({ initialVelocityPerSec: 300, maxSpeedPerSec: 300, turnRateDegPerSec: 360, distanceToTargetForLock: 40 }, 0, 2);
    shoot(f);
    const tick = stepUntilDamaged(f, 120);
    expect(tick).toBeGreaterThan(0);
    expect(1e9 - hp(f.t)).toBe(40);
  });

  it('a slow-turning missile overshoots a target that jinks away and falls out of fuel', () => {
    const f = flight({ initialVelocityPerSec: 300, maxSpeedPerSec: 300, turnRateDegPerSec: 3, distanceToTargetForLock: 0, fuelLifetimeMs: 1000 }, 0, 6, 250);
    shoot(f);
    expect(stepUntilDamaged(f, 200)).toBe(-1);
    expect(missiles(f.w)).toHaveLength(0); // fell to the ground away from the target and was removed without exploding
  });

  it('if the tracked target is destroyed in flight the missile runs out of gas and is removed without exploding', () => {
    const f = flight({ initialVelocityPerSec: 150, maxSpeedPerSec: 150 });
    shoot(f);
    f.w.run(10);
    f.w.world.destroy(f.t.id);
    f.w.run(10);
    expect(missiles(f.w)).toHaveLength(0);
  });

  it('tryToFollowTarget false flies to where the target WAS and ignores a target that moved', () => {
    const f = flight({ initialVelocityPerSec: 300, maxSpeedPerSec: 300, tryToFollowTarget: false, distanceToTargetForLock: 40 }, 0, 4);
    shoot(f);
    expect(stepUntilDamaged(f, 100)).toBe(-1);
    // the missile detonated at the recorded point (400,100) and removed itself; the target is 100 away by then
    expect(missiles(f.w)).toHaveLength(0);
  });

  it('tryToFollowTarget false still hits a target that stays put (ground shot at its position)', () => {
    const f = flight({ initialVelocityPerSec: 300, maxSpeedPerSec: 300, tryToFollowTarget: false, distanceToTargetForLock: 40 });
    shoot(f);
    expect(stepUntilDamaged(f, 100)).toBeGreaterThan(0);
  });
});

describe('fuel', () => {
  it('detonateOnNoFuel: running dry explodes in place, hurting whatever is near', () => {
    const f = flight({ initialVelocityPerSec: 300, maxSpeedPerSec: 300, fuelLifetimeMs: 300, detonateOnNoFuel: true, distanceToTargetForLock: 0 }, 0, 0, 280);
    // the target is 180 away along x; 9 ticks of fuel at 10 per tick travel 90 after ignition: the blast (radius 10) is nowhere near it
    shoot(f);
    f.w.run(30);
    expect(hp(f.t)).toBe(1e9);
    expect(missiles(f.w)).toHaveLength(0);
  });

  it('detonateOnNoFuel next to the target damages it', () => {
    const f = flight({ initialVelocityPerSec: 300, maxSpeedPerSec: 300, fuelLifetimeMs: 600, detonateOnNoFuel: true, distanceToTargetForLock: 0 }, 0, 0, 280);
    // 18 ticks x 10 = 180: exactly the distance to the target centre, so the blast is centred on it
    shoot(f);
    const tick = stepUntilDamaged(f, 40);
    expect(tick).toBeGreaterThan(0);
  });

  it('without detonateOnNoFuel a dry missile falls under gravity and dies on the ground without exploding', () => {
    const f = flight({ initialVelocityPerSec: 300, maxSpeedPerSec: 300, fuelLifetimeMs: 100, distanceToTargetForLock: 0 }, 0, 0, 600);
    shoot(f);
    f.w.run(80);
    expect(missiles(f.w)).toHaveLength(0);
    expect(hp(f.t)).toBe(1e9);
  });
});

describe('steering maths', () => {
  it('rotates at most the turn limit toward the wanted direction (10 degrees from +x toward +y)', () => {
    const lim = (10 * Math.PI) / 180;
    const d = steer({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, lim);
    expect(d.x).toBeCloseTo(Math.cos(lim), 9);
    expect(d.y).toBeCloseTo(Math.sin(lim), 9);
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 12);
  });

  it('returns the wanted direction when it is within the limit, and handles straight-ahead and straight-behind', () => {
    const t = { x: Math.cos(0.05), y: Math.sin(0.05), z: 0 };
    expect(steer({ x: 1, y: 0, z: 0 }, t, 0.1)).toEqual(t);
    expect(steer({ x: 1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 0.1)).toEqual({ x: 1, y: 0, z: 0 });
    const back = steer({ x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, 0.1);
    expect(back.x).toBeCloseTo(1, 12); // antiparallel: no unique turn direction, so it keeps its heading
    void dummy;
  });
});

describe('the top speed of a missile is its locomotor speed (EA MissileAIUpdate sets no max speed of its own; the ini has no MaxSpeed key)', () => {
  // Initial 150/s = 5 per tick, no ignition delay, no acceleration limit, locomotor speed 10 per tick. Launch update: x + 5 (initial speed);
  // from the second update the speed is min(10, 5 + infinity) = 10, so after 4 updates x = 100 + 5 + 3 x 10 = 135. With no top speed the missile stays at 5 per tick: x = 120.
  const real: MissileIn = { initialVelocityPerSec: 150, ignitionDelayMs: 0, distanceToTargetForLock: 10 };
  const withLoco = (cfg: MissileIn, locoSpeed: number | null) => {
    const tpl = { ...missileTpl(cfg), locomotorSets: [{ set: 'normal', refs: ['fx.MissileLoco'] }] };
    const w = makeCombatWorld({
      templates: [shooter('fx.Rocket'), unit({ id: 'fx.Walker', hp: 1e9, armor: null, weapon: null, driver: false, geometry: SPHERE_1 }), tpl],
      data: combatData([ROCKET]),
      ...(locoSpeed === null ? {} : { locomotors: new Map([['fx.MissileLoco', { id: 'fx.MissileLoco', speed: locoSpeed }]]) }),
    });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Walker', 2, 600, 100);
    t.pos.z = 5;
    expect(weaponsOf(s)?.fire('primary', { kind: 'object', id: t.id })).toBe(true);
    w.run(4);
    return (missiles(w)[0] as SimObject).pos.x;
  };

  it('flies at the locomotor speed once it is under way', () => {
    expect(withLoco(real, 10)).toBeCloseTo(135, 9);
  });

  it('keeps an explicit maxSpeed over the locomotor, and has no top speed beyond the launch velocity without one', () => {
    expect(withLoco({ ...real, maxSpeedPerSec: 450 }, 10)).toBeCloseTo(100 + 5 + 3 * 15, 9);
    expect(withLoco(real, null)).toBeCloseTo(120, 9);
  });
});
