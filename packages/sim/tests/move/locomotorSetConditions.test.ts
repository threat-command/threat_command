// Every locomotor set condition (EA `LocomotorSetType`): normal, normalUpgraded (and the upgrade flag), taxiing, supersonic, sluggish, freefall, wander, panic.
// Switching is `Locomotion.useSet`; the callers are the upgrade module, the Chinook and jet AI (taxiing, supersonic, sluggish) and, for freefall, wander
// and panic, components the engine has not ported yet (ParachuteContain, the wander and panic AI states): the switch and the locomotors they select are
// tested here with a stand-in driver. docs/plans/locomotor-coverage.md says which row is which.

import { describe, expect, it } from 'vitest';
import type { PlayerSetup, RulesetInput, SimObject } from '../../src';
import { compileContent, createSim, flat, realParts } from '../../src';
import type { LocomotionImpl } from '../../src/move/locomotion';
import { skirmishParts, skirmishRuleset } from '../fixtures/skirmishEngine';

const BODY = { key: 'body', type: 'body.active', config: { maxHealth: 100, initialHealth: 100 } };

// speeds per second: normal 30 (1/tick), upgraded 90 (3), taxiing 6 (0.2), supersonic 180 (6), sluggish 15 (0.5), freefall 0 sideways + falls, wander 10 (1/3), panic 60 (2)
const ruleset = (): RulesetInput => ({
  objects: [{
    id: 'fx.Civilian', kinds: ['selectable', 'infantry'], geometry: { shape: 'box', majorRadius: 8, minorRadius: 6, height: 8 },
    locomotorSets: [
      { set: 'normal', refs: ['fx.Walk'] }, { set: 'normalUpgraded', refs: ['fx.Run'] }, { set: 'taxiing', refs: ['fx.Taxi'] }, { set: 'supersonic', refs: ['fx.Sonic'] },
      { set: 'sluggish', refs: ['fx.Slug'] }, { set: 'wander', refs: ['fx.Wander'] }, { set: 'panic', refs: ['fx.Panic'] },
    ],
    components: [BODY],
  }],
  locomotors: [
    { id: 'fx.Walk', surfaces: ['ground'], speed: 30, acceleration: 3000, braking: 3000, turnRateDegPerSec: 720, appearance: 'twoLegs', zAxis: 'noZMotiveForce', stickToGround: true },
    { id: 'fx.Run', surfaces: ['ground'], speed: 90, acceleration: 9000, braking: 9000, turnRateDegPerSec: 720, appearance: 'twoLegs', zAxis: 'noZMotiveForce', stickToGround: true },
    { id: 'fx.Taxi', surfaces: ['ground'], speed: 6, acceleration: 600, braking: 600, turnRateDegPerSec: 720, appearance: 'treads', zAxis: 'noZMotiveForce' },
    { id: 'fx.Sonic', surfaces: ['ground'], speed: 180, acceleration: 18000, braking: 18000, turnRateDegPerSec: 720, appearance: 'treads', zAxis: 'noZMotiveForce' },
    { id: 'fx.Slug', surfaces: ['ground'], speed: 15, acceleration: 1500, braking: 1500, turnRateDegPerSec: 720, appearance: 'treads', zAxis: 'noZMotiveForce' },
    { id: 'fx.Wander', surfaces: ['ground'], speed: 10, acceleration: 1000, braking: 1000, turnRateDegPerSec: 720, appearance: 'twoLegs', zAxis: 'noZMotiveForce', stickToGround: true, wanderWidthFactor: 1, wanderLengthFactor: 5, wanderAboutPointRadius: 30 },
    { id: 'fx.Panic', surfaces: ['ground'], speed: 60, acceleration: 6000, braking: 6000, turnRateDegPerSec: 720, appearance: 'twoLegs', zAxis: 'noZMotiveForce', stickToGround: true, wanderWidthFactor: 1.25, wanderLengthFactor: 4 },
  ],
});

function civilian(): { obj: SimObject; loco: LocomotionImpl; step: (n: number) => void } {
  const map = flat(120, 40);
  const content = compileContent(ruleset());
  const parts = realParts(map, content);
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players: [{ index: 1, faction: 'a', color: 1 }], factories: parts.factories, services: parts.services });
  parts.bind?.(world);
  const obj = world.create('fx.Civilian', 1, { x: 50, y: 200, z: 0 }, 0);
  return { obj, loco: obj.slots.locomotion as LocomotionImpl, step: (n) => { for (let i = 0; i < n; i++) world.step(); } };
}

/** Ticks of straight movement along +x at the set's speed: distance travelled in 30 ticks, after a short run-up that lets the speed settle. */
function pace(set: string | null): number {
  const c = civilian();
  if (set !== null) c.loco.useSet(set);
  c.loco.setGoal({ pos: { x: 1100, y: 200 }, arriveWithin: 0, mode: 'direct' });
  c.step(40);
  const x0 = c.obj.pos.x;
  c.step(30);
  return c.obj.pos.x - x0;
}

describe('locomotor set: normal and normalUpgraded', () => {
  it('normal walks 1 per tick (30 per second): 30 ticks cover 30 units', () => {
    expect(pace(null)).toBeCloseTo(30, 0);
  });

  it('normalUpgraded is the faster locomotor: 3 per tick', () => {
    expect(pace('normalUpgraded')).toBeCloseTo(90, 0);
  });

  // EA setLocomotorUpgrade: after the upgrade a request for the normal set means the upgraded one.
  it('once upgraded, asking for normal gives the upgraded set; asking for another set and then normal comes back upgraded', () => {
    const c = civilian();
    c.loco.setUpgraded(true);
    expect(c.loco.set.name).toBe('normalUpgraded');
    c.loco.useSet('taxiing');
    expect(c.loco.set.name).toBe('taxiing');
    c.loco.useSet('normal');
    expect(c.loco.set.name).toBe('normalUpgraded');
  });

  it('the flag does not pull an object out of another set: an upgrade while taxiing waits for the return to normal', () => {
    const c = civilian();
    c.loco.useSet('taxiing');
    c.loco.setUpgraded(true);
    expect(c.loco.set.name).toBe('taxiing');
    c.loco.useSet('normal');
    expect(c.loco.set.name).toBe('normalUpgraded');
  });

  it('without the flag, normal is normal', () => {
    const c = civilian();
    c.loco.useSet('taxiing');
    c.loco.useSet('normal');
    expect(c.loco.set.name).toBe('normal');
  });
});

describe('locomotor set: taxiing, supersonic, sluggish', () => {
  it('taxiing is the slow ground set: 0.2 per tick', () => {
    expect(pace('taxiing')).toBeCloseTo(6, 0);
  });

  it('supersonic: 6 per tick', () => {
    expect(pace('supersonic')).toBeCloseTo(180, 0);
  });

  it('sluggish: 0.5 per tick', () => {
    expect(pace('sluggish')).toBeCloseTo(15, 0);
  });

  it('an unknown set name changes nothing', () => {
    const c = civilian();
    c.loco.useSet('freefall');
    expect(c.loco.set.name).toBe('normal');
  });
});

describe('locomotor set: wander and panic (civilians)', () => {
  it('wander is the slow weaving set: 10 per second, slower than the 30 of normal', () => {
    // the straight-line speed is lower than normal by the weave: the heading is pushed off the line, so the forward measure and the progress drop
    expect(pace('wander')).toBeLessThan(pace(null));
    expect(pace('wander')).toBeGreaterThan(2);
  });

  it('panic runs at 60 per second, twice normal, still weaving', () => {
    expect(pace('panic')).toBeGreaterThan(pace(null));
  });

  it('a weaving walker\'s heading swings about the line, never straying past pi / 8 x width (plus the turn it makes)', () => {
    const c = civilian();
    c.loco.useSet('wander');
    c.loco.setGoal({ pos: { x: 1100, y: 200 }, arriveWithin: 0, mode: 'direct' });
    let lo = 0;
    let hi = 0;
    for (let i = 0; i < 400; i++) {
      c.step(1);
      lo = Math.min(lo, c.obj.yaw);
      hi = Math.max(hi, c.obj.yaw);
    }
    expect(hi - lo).toBeGreaterThan(0.1);
    expect(Math.max(hi, -lo)).toBeLessThan(Math.PI / 8 + 0.2);
  });
});

describe('locomotor set: supersonic in a jet\'s attack (JetAIUpdate AttackLocomotorType)', () => {
  function jetWorld() {
    const rs = skirmishRuleset();
    const raptor = rs.objects.find((o) => o.id === 'fxb.Raptor');
    const jetLoco = rs.locomotors?.find((l) => l.id === 'fxb.JetLoco');
    if (raptor === undefined || jetLoco === undefined) throw new Error('fixture lacks fxb.Raptor');
    const sonic = { ...jetLoco, id: 'fxb.SonicLoco', speed: (jetLoco.speed as number) * 1.5 };
    const ai = raptor.components?.find((c) => c.key === 'ai');
    const sonicRaptor = {
      ...raptor,
      id: 'fxb.SonicRaptor',
      locomotorSets: [...(raptor.locomotorSets ?? []), { set: 'supersonic', refs: ['fxb.SonicLoco'] }],
      components: (raptor.components ?? []).map((c) => (c === ai ? { ...c, config: { ...(c.config as object), attackLocomotorType: 'supersonic', attackLocomotorPersistMs: 1000 } } : c)),
    };
    const ruleset2: RulesetInput = { ...rs, objects: [...rs.objects, sonicRaptor as never], locomotors: [...(rs.locomotors ?? []), sonic] };
    const content = compileContent(ruleset2);
    const map = flat(300, 300, 0);
    const parts = skirmishParts(map, content);
    const players: PlayerSetup[] = [
      { index: 1, faction: 'fx.FactionUsa', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'fx.FactionChina', color: 2, money: 100000 },
    ];
    const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
    parts.bind?.(world);
    return world;
  }

  it('the jet takes the supersonic set while it is attacking, keeps it for the persist time, then returns to normal', () => {
    const world = jetWorld();
    const jet = world.create('fxb.SonicRaptor', 1, { x: 1000, y: 1000, z: 60 }, 0);
    world.buildComplete(jet);
    const target = world.create('fx.HeavyTank', 2, { x: 1300, y: 1000, z: 0 }, 0);
    world.buildComplete(target);
    const names: string[] = [];
    const nameOf = (): string => (jet.slots.locomotion as LocomotionImpl).set.name;
    world.enqueue({ type: 'attackObject', player: 1, objects: [jet.id], target: target.id });
    for (let i = 0; i < 60; i++) {
      world.step();
      names.push(nameOf());
    }
    expect(nameOf()).toBe('supersonic');
    expect(names).toContain('supersonic');
    // after the target dies the attack set expires: the jet is back on normal by the end
    world.destroy(target.id);
    world.enqueue({ type: 'stop', player: 1, objects: [jet.id] } as never);
    for (let i = 0; i < 200; i++) world.step();
    expect(nameOf()).toBe('normal');
  });
});

// ---- freefall: a parachute coming down -------------------------------------------------------------------------------------------------------------------------------
// The driver of the freefall set in Zero Hour is ParachuteContain (not ported: `container.parachute` is in the pack with an empty config). The test stands in for its decision
// (EA ParachuteContain::update): free fall on the FreeFall locomotor until the chute has dropped `ParachuteOpenDist` (25 for the stock AmericaParachute), then the normal set,
// the ParachuteLocomotor. The two locomotors have the stock values (hover, surfaceRelativeHeight, preferredHeight -1, lift 0 for free fall; lift 100/s^2 and speedLimitZ 15/s for the chute).
import type { Component, ComponentFactory, SimObject as Obj } from '../../src';

describe('locomotor set: freefall (a parachute)', () => {
  const driver: ComponentFactory = {
    type: 'test.parachute',
    phase: 'normal',
    status: 'ported',
    create(obj: Obj, config: unknown): Component {
      const openDist = (config as { openDist: number }).openDist;
      let startZ: number | null = null;
      let opened = false;
      return {
        type: 'test.parachute',
        key: 'test.parachute',
        update() {
          if (startZ === null) startZ = obj.pos.z;
          if (!opened && Math.abs(startZ - obj.pos.z) >= openDist) opened = true;
          (obj.slots.locomotion as LocomotionImpl).useSet(opened ? 'normal' : 'freefall');
          return 1;
        },
        writeHash() {},
      };
    },
  };
  const rs = (): RulesetInput => ({
    objects: [{
      id: 'fx.Chute', kinds: ['parachute'], geometry: { shape: 'sphere', majorRadius: 5, minorRadius: 5, height: 8 },
      locomotorSets: [{ set: 'normal', refs: ['fx.ChuteLoco'] }, { set: 'freefall', refs: ['fx.FreeFallLoco'] }],
      components: [BODY, { key: 'drv', type: 'test.parachute', config: { openDist: 25 } }],
    }],
    locomotors: [
      { id: 'fx.ChuteLoco', surfaces: ['air'], speed: 60, acceleration: 60, braking: 100, lift: 100, turnRateDegPerSec: 120, appearance: 'hover', zAxis: 'surfaceRelativeHeight', preferredHeight: -1, speedLimitZ: 15, allowAirborneMotiveForce: true, apply2DFrictionWhenAirborne: true, closeEnoughDist: 50, closeEnoughDist3D: true },
      { id: 'fx.FreeFallLoco', surfaces: ['air'], speed: 0, acceleration: 0, braking: 0, lift: 0, turnRateDegPerSec: 0, appearance: 'hover', zAxis: 'surfaceRelativeHeight', preferredHeight: -1, allowAirborneMotiveForce: true },
    ],
  });

  function drop(useChute: boolean) {
    const map = flat(120, 120);
    const content = compileContent(rs());
    const parts = realParts(map, content);
    const world = createSim({ seed: 1, content: parts.content ?? content, map, players: [{ index: 1, faction: 'a', color: 1 }], factories: [...(parts.factories ?? []), driver], services: parts.services });
    parts.bind?.(world);
    const chute = world.create('fx.Chute', 1, { x: 200, y: 200, z: 500 }, 0);
    if (!useChute) (chute.components.find((c) => c.type === 'test.parachute') as Component).update = () => 1; // the driver never switches: the freefall set only
    if (!useChute) (chute.slots.locomotion as LocomotionImpl).useSet('freefall');
    const trace: { set: string; z: number; vz: number }[] = [];
    for (let i = 0; i < 1100; i++) {
      world.step();
      trace.push({ set: (chute.slots.locomotion as LocomotionImpl).set.name, z: chute.pos.z, vz: chute.slots.physics!.velocity.z });
    }
    return trace;
  }

  // Gravity g = -64/900 per tick^2 (0.0711111). With no lift the chute falls: after k ticks it has dropped |g| k (k + 1) / 2: 24.96 at k = 26 (under 25), 26.88 at k = 27.
  it('falls freely under gravity until it has dropped the open distance, then takes the normal (parachute) set', () => {
    const trace = drop(true);
    expect(trace[0]!.set).toBe('freefall');
    expect(trace[0]!.vz).toBeCloseTo(-64 / 900, 9);
    expect(trace[25]!.z).toBeCloseTo(500 - ((64 / 900) * 26 * 27) / 2, 6);
    const opened = trace.findIndex((t) => t.set === 'normal');
    expect(opened).toBeGreaterThanOrEqual(26);
    expect(opened).toBeLessThanOrEqual(28);
  });

  it('the parachute locomotor then holds the descent to its vertical speed limit (15 per second = 0.5 per tick) and the chute reaches the ground', () => {
    const trace = drop(true);
    const opened = trace.findIndex((t) => t.set === 'normal');
    const later = trace.slice(opened + 60).filter((t) => t.z > 5);
    expect(later.length).toBeGreaterThan(100);
    // the descent is held to 0.5 per tick, exceeded by at most one tick of gravity (0.0711) between two corrections: 0.5711
    expect(Math.max(...later.map((t) => -t.vz))).toBeLessThanOrEqual(0.5 + 64 / 900);
    expect(trace.at(-1)!.z).toBeLessThan(1);
  });

  // Free fall alone from 500 is below 1 unit once |g| k (k + 1) / 2 > 499: k (k + 1) > 14034, so k = 118 (118 x 119 = 14042), the 118th step, index 117. The chute at about 0.5 per tick needs about 950 ticks.
  it('free fall alone lands at step 118; under the chute the same drop is still in the air at tick 400', () => {
    const free = drop(false);
    const landedFree = free.findIndex((t) => t.z < 1);
    expect(landedFree).toBe(117);
    expect(drop(true)[400]!.z).toBeGreaterThan(100);
  });
});

describe('arrival: CloseEnoughDist3D (EA getLocomotorDistanceToGoal)', () => {
  // Two hover objects 300 above their goal point, which is straight below them: the 2-D distance is 0 from the first tick. With CloseEnoughDist3D the distance is the 3-D one
  // (300 at first, falling as it descends), so the move is not over until it is within CloseEnoughDist (50) of the goal: the parachute, which has to come down to its spot.
  const body = { key: 'body', type: 'body.active', config: { maxHealth: 100, initialHealth: 100 } };
  const rs = (): RulesetInput => ({
    objects: [
      { id: 'fx.Chute3D', kinds: ['parachute'], geometry: { shape: 'sphere', majorRadius: 5, minorRadius: 5, height: 8 }, locomotorSets: [{ set: 'normal', refs: ['fx.L3D'] }], components: [body] },
      { id: 'fx.Chute2D', kinds: ['parachute'], geometry: { shape: 'sphere', majorRadius: 5, minorRadius: 5, height: 8 }, locomotorSets: [{ set: 'normal', refs: ['fx.L2D'] }], components: [body] },
    ],
    locomotors: [
      { id: 'fx.L3D', surfaces: ['air'], speed: 60, acceleration: 60, braking: 100, lift: 100, turnRateDegPerSec: 120, appearance: 'hover', zAxis: 'surfaceRelativeHeight', preferredHeight: -1, speedLimitZ: 15, allowAirborneMotiveForce: true, apply2DFrictionWhenAirborne: true, closeEnoughDist: 50, closeEnoughDist3D: true },
      { id: 'fx.L2D', surfaces: ['air'], speed: 60, acceleration: 60, braking: 100, lift: 100, turnRateDegPerSec: 120, appearance: 'hover', zAxis: 'surfaceRelativeHeight', preferredHeight: -1, speedLimitZ: 15, allowAirborneMotiveForce: true, apply2DFrictionWhenAirborne: true, closeEnoughDist: 50, closeEnoughDist3D: false },
    ],
  });
  function run(template: string, ticks: number): string {
    const map = flat(120, 120);
    const content = compileContent(rs());
    const parts = realParts(map, content);
    const world = createSim({ seed: 1, content: parts.content ?? content, map, players: [{ index: 1, faction: 'a', color: 1 }], factories: parts.factories, services: parts.services });
    parts.bind?.(world);
    const o = world.create(template, 1, { x: 200, y: 200, z: 300 }, 0);
    (o.slots.locomotion as LocomotionImpl).setGoal({ pos: { x: 200, y: 200 }, arriveWithin: 0, mode: 'direct', z: 0 } as never);
    for (let i = 0; i < ticks; i++) world.step();
    return (o.slots.locomotion as LocomotionImpl).state();
  }
  it('with CloseEnoughDist3D the move is not over while the object is still 300 above the point', () => {
    expect(run('fx.Chute3D', 10)).toBe('moving');
  });
  it('without it the move is over at once: the 2-D distance is 0', () => {
    expect(run('fx.Chute2D', 10)).toBe('arrived');
  });
});
