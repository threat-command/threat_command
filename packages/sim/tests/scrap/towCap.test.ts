// The tow cap and the Bandit tow (FI-6c-4, docs/components/wreck-tow.md) on the real 2050 rules. Expected numbers are written out by hand: a Ram costs 630, a quarter of it is 157 scrap (floored); 1.5 times that
// is 235 (floored) and half of 235 is 117 money.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { wreckOf } from '../../src/scrap';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const KILN = 2;
const FRAY = 3;
const DEFENSIVE = 'u2050.Upgrade_GeneralGhostCell';
const WINCH = 'u2050.Upgrade_TowWinch';

const wrecks = (g: U2050World): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck');
const topSpeed = (o: SimObject): number => (o.slots.locomotion as unknown as { set: { locomotors: { maxSpeed(ds: 'pristine'): number }[] } }).set.locomotors[0]!.maxSpeed('pristine');

/** A tower at (560, 500) and a Ram wreck 60 east of it, ordered to hitch it; runs until the wreck is on the hitch. */
function hitched(g: U2050World, template: string): { tower: SimObject; wreck: SimObject } {
  const tower = g.make(template, FRAY, 560, 500);
  g.make('u2050.Ram', KILN, 620, 500).slots.body?.kill();
  g.run(2);
  const wreck = wrecks(g)[0] as SimObject;
  g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [tower.id], target: wreck.id });
  g.run(150);
  expect(wreckOf(wreck)?.towedBy).toBe(tower.id);
  return { tower, wreck };
}

describe('the tow cap is read from the field the component receives', () => {
  it('a towing Tinker runs at 70% of its speed, and at 100% again once it sets the wreck down (the cap read speedPercent from a config that holds speedFraction, so it was NaN)', () => {
    const g = u2050World(1);
    g.world.players[FRAY]?.upgrades.add(DEFENSIVE);
    const free = topSpeed(g.make('u2050.Tinker', FRAY, 200, 200));
    const { tower } = hitched(g, 'u2050.Tinker');
    expect(topSpeed(tower)).toBeCloseTo(free * 0.7, 9);
    g.world.enqueue({ type: 'releaseWreck', player: FRAY, objects: [tower.id] });
    g.run(5);
    expect(topSpeed(tower)).toBeCloseTo(free, 9);
  });

  it('a Bandit tows with no mode and no upgrade, at 70%; Tow Winch lifts that to 90%', () => {
    const g = u2050World(1);
    const free = topSpeed(g.make('u2050.Bandit', FRAY, 200, 200));
    const { tower } = hitched(g, 'u2050.Bandit');
    expect(topSpeed(tower)).toBeCloseTo(free * 0.7, 9);
    g.world.players[FRAY]?.upgrades.add(WINCH);
    g.run(2);
    expect(topSpeed(tower)).toBeCloseTo(free * 0.9, 9);
  });

  it('a Tinker still needs the Defensive mode; a Bandit does not', () => {
    const g = u2050World(1);
    const tinker = g.make('u2050.Tinker', FRAY, 560, 500);
    g.make('u2050.Ram', KILN, 620, 500).slots.body?.kill();
    g.run(2);
    const wreck = wrecks(g)[0] as SimObject;
    g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [tinker.id], target: wreck.id });
    g.run(150);
    expect(wreckOf(wreck)?.towedBy).toBe(0);
    const bandit = g.make('u2050.Bandit', FRAY, 560, 520);
    g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [bandit.id], target: wreck.id });
    g.run(150);
    expect(wreckOf(wreck)?.towedBy).toBe(bandit.id);
  });
});

describe('the Bandit breaks a wreck up at its Chop Shop', () => {
  it('set down within 80 of the shop it yields 235 scrap (1.5 x 157, floored) and 117 money; set down farther out the wreck stands and nothing is paid', () => {
    const g = u2050World(1);
    g.make('u2050.ChopShop', FRAY, 560, 900);
    const { tower, wreck } = hitched(g, 'u2050.Bandit');
    const scrap0 = g.world.players[FRAY]?.scrap ?? 0;
    const money0 = g.world.players[FRAY]?.money ?? 0;
    g.world.enqueue({ type: 'releaseWreck', player: FRAY, objects: [tower.id] }); // 400 from the shop's edge
    g.run(5);
    expect(g.world.get(wreck.id)).toBeDefined();
    expect(wreckOf(wreck)?.towedBy).toBe(0);
    expect(g.world.players[FRAY]?.scrap ?? 0).toBe(scrap0);
    expect(g.world.players[FRAY]?.money ?? 0).toBe(money0);
    g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [tower.id], target: wreck.id });
    g.run(150);
    expect(wreckOf(wreck)?.towedBy).toBe(tower.id);
    g.world.enqueue({ type: 'move', player: FRAY, objects: [tower.id], to: { x: 560, y: 830 } });
    g.until(() => Math.hypot(tower.pos.x - 560, tower.pos.y - 830) < 15, 3000);
    g.world.enqueue({ type: 'releaseWreck', player: FRAY, objects: [tower.id] });
    g.run(5);
    expect(g.world.get(wreck.id), JSON.stringify({ t: tower.pos, w: wreck.pos, hit: wreckOf(wreck)?.towedBy, ev: g.events.filter((e) => e.type === 'commandRejected').length })).toBeUndefined();
    expect((g.world.players[FRAY]?.scrap ?? 0) - scrap0).toBe(235);
    expect((g.world.players[FRAY]?.money ?? 0) - money0).toBe(117);
  });

  it('a Tinker has no yield: set down at the same place the wreck stays', () => {
    const g = u2050World(1);
    g.world.players[FRAY]?.upgrades.add(DEFENSIVE);
    g.make('u2050.ChopShop', FRAY, 560, 900);
    const { tower, wreck } = hitched(g, 'u2050.Tinker');
    g.world.enqueue({ type: 'move', player: FRAY, objects: [tower.id], to: { x: 560, y: 830 } });
    g.until(() => Math.hypot(tower.pos.x - 560, tower.pos.y - 830) < 15, 3000);
    g.world.enqueue({ type: 'releaseWreck', player: FRAY, objects: [tower.id] });
    g.run(5);
    expect(g.world.get(wreck.id)).toBeDefined();
    expect(g.world.players[FRAY]?.scrap ?? 0).toBe(0);
  });
});

describe('a gatherer does not take a wreck that is hitched or standing as its owner\'s wall', () => {
  it('an idle computer Tinker that had picked a wreck drops it once another Tinker hitches it: the scrap stays on the wreck', () => {
    const g = u2050World(1);
    g.world.players[FRAY]!.type = 'computer';
    g.world.players[FRAY]!.upgrades.add(DEFENSIVE);
    const gatherer = g.make('u2050.Tinker', FRAY, 560, 700);
    const tower = g.make('u2050.Tinker', FRAY, 560, 440);
    g.make('u2050.Ram', KILN, 700, 500).slots.body?.kill();
    g.run(2);
    const wreck = wrecks(g)[0] as SimObject;
    g.world.enqueue({ type: 'gatherScrap', player: FRAY, objects: [gatherer.id], target: wreck.id });
    g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [tower.id], target: wreck.id });
    g.run(400);
    expect(wreckOf(wreck)?.towedBy).toBe(tower.id);
    expect(wreckOf(wreck)?.scrap).toBe(157);
    expect(g.world.players[FRAY]?.scrap ?? 0).toBe(0);
  });
});
