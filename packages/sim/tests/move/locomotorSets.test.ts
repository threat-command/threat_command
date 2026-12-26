// Locomotion.useSet (Milestone 5 phase 0; plan 5.3 `Locomotion`): switching between the template's locomotor sets
// (`normal`, `normalUpgraded`, `taxiing` ...) without losing the goal.
import { describe, expect, it } from 'vitest';
import type { RulesetInput } from '../../src';
import { compileContent, createSim, flat, realParts } from '../../src';
import type { LocomotionImpl } from '../../src/move/locomotion';

const ruleset = (): RulesetInput => ({
  objects: [{
    id: 'fx.Hauler',
    kinds: ['selectable', 'vehicle'],
    geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 },
    locomotorSets: [{ set: 'normal', refs: ['fx.Slow'] }, { set: 'normalUpgraded', refs: ['fx.Fast'] }, { set: 'taxiing', refs: ['fx.Crawl'] }],
    components: [{ key: 'body', type: 'body.active', config: { maxHealth: 100, initialHealth: 100 } }],
  }],
  locomotors: [
    { id: 'fx.Slow', surfaces: ['ground'], speed: 30, acceleration: 300, braking: 900, turnRateDegPerSec: 180, appearance: 'treads', zAxis: 'noZMotiveForce' },
    { id: 'fx.Fast', surfaces: ['ground'], speed: 90, acceleration: 900, braking: 900, turnRateDegPerSec: 180, appearance: 'treads', zAxis: 'noZMotiveForce' },
    { id: 'fx.Crawl', surfaces: ['ground'], speed: 6, acceleration: 60, braking: 900, turnRateDegPerSec: 180, appearance: 'treads', zAxis: 'noZMotiveForce' },
  ],
});

function hauler() {
  const map = flat(80, 60);
  const content = compileContent(ruleset());
  const parts = realParts(map, content);
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players: [{ index: 1, faction: 'a', color: 1 }], factories: parts.factories, services: parts.services });
  parts.bind?.(world);
  const obj = world.create('fx.Hauler', 1, { x: 100, y: 100, z: 0 }, 0);
  return { world, obj, loco: obj.slots.locomotion as LocomotionImpl };
}

describe('Locomotion.useSet', () => {
  it('starts on the normal set and switches to the named set, 30 / 90 / 6 per second being 1, 3 and 0.2 per tick', () => {
    const { loco } = hauler();
    expect(loco.set.name).toBe('normal');
    expect(loco.locomotor.def.maxSpeed).toBeCloseTo(1, 9);
    loco.useSet('normalUpgraded');
    expect(loco.set.name).toBe('normalUpgraded');
    expect(loco.locomotor.def.maxSpeed).toBeCloseTo(3, 9);
    loco.useSet('taxiing');
    expect(loco.locomotor.def.maxSpeed).toBeCloseTo(0.2, 9);
    loco.useSet('normal');
    expect(loco.locomotor.def.maxSpeed).toBeCloseTo(1, 9);
  });

  it('an unknown set name changes nothing', () => {
    const { loco } = hauler();
    loco.useSet('wander');
    expect(loco.set.name).toBe('normal');
  });

  it('keeps the goal, and the faster set arrives sooner', () => {
    const run = (set: string): number => {
      const { world, obj, loco } = hauler();
      loco.useSet(set);
      loco.setGoal({ pos: { x: 160, y: 100 }, mode: 'path', arriveWithin: 2 });
      let ticks = 0;
      while (loco.state() !== 'arrived' && ticks < 600) {
        world.step();
        ticks++;
      }
      expect(Math.hypot(obj.pos.x - 160, obj.pos.y - 100)).toBeLessThan(15); // the pathfinder snaps the goal to its cell
      return ticks;
    };
    expect(run('normalUpgraded')).toBeLessThan(run('normal'));
  });

  it('the active set is part of the hash', () => {
    const a = hauler();
    const b = hauler();
    expect(a.world.hash()).toBe(b.world.hash());
    a.loco.useSet('taxiing');
    expect(a.world.hash()).not.toBe(b.world.hash());
  });
});
