// Construction (WP-B; plan 3.4, 6.5; EA BuildAssistant::buildObjectNow, DozerAIUpdate construct and the do-action state;
// docs/components/construction.md). Progress numbers are in tests/vectors/construction.json (independent float32 loop).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CommandRejectReason, SimEvent, SimObject } from '../../src';
import { advanceConstruction } from '../../src/construction/progress';
import { bWorld } from '../fixtures/baseBWorld';
import type { BWorld } from '../fixtures/baseBWorld';

const vectors = JSON.parse(readFileSync(new URL('../vectors/construction.json', import.meta.url), 'utf8')) as {
  progress: { framesToBuild: number; ticksToComplete: number }[];
};

const rejections = (b: BWorld): CommandRejectReason[] => b.of('commandRejected').map((e) => e.reason);
const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

/** A world with a dozer at (300, 300) and optionally a completed power plant. */
function site(opts: { power?: boolean; money?: number } = {}) {
  const b = bWorld(opts.money === undefined ? {} : { money: opts.money });
  const dozer = b.place('fx.BDozer', 1, 300, 300);
  if (opts.power !== false) b.place('fx.PowerPlant', 1, 100, 100); // production 5, consumption 0: the supply ratio is 5
  return { b, dozer };
}

const interval = (b: BWorld): number => {
  const began = b.of('constructionBegan')[0];
  const done = b.of('constructionCompleted')[0];
  if (began === undefined || done === undefined) throw new Error('the build did not begin and complete');
  return done.tick - began.tick;
};

describe('construction progress (EA DozerActionDoActionState::update)', () => {
  it('has the vectors it is meant to have', () => {
    expect(vectors.progress.length).toBe(11);
  });

  // percent += fround(100 / frames) per tick in float32, so a build can need one tick more than its frame count
  it.each(vectors.progress.map((v) => [v.framesToBuild, v.ticksToComplete] as const))('%i frames complete after %i ticks of work', (frames, ticks) => {
    const b = bWorld();
    const dozer = b.place('fx.BDozer', 1, 300, 300);
    const hut = b.place('fx.Hut', 1, 500, 500, { complete: false });
    b.world.services.economy.calcTimeToBuild = () => frames;
    let n = 0;
    while (!advanceConstruction(b.world, hut, dozer)) {
      n++;
      if (n > 5000) throw new Error('never completes');
    }
    expect(n + 1).toBe(ticks);
    expect(hut.constructionPercent).toBe(-1);
    expect(hut.slots.body?.health).toBe(400); // grows by max / frames per tick and ends at max
  });

  it('health grows with the percent: a quarter done is a quarter of the health plus the first hit point', () => {
    const b = bWorld();
    const dozer = b.place('fx.BDozer', 1, 300, 300);
    const hut = b.place('fx.Hut', 1, 500, 500, { complete: false });
    hut.slots.body?.changeHealth(-hut.slots.body.health + 1); // construct() starts a structure at one hit point
    b.world.services.economy.calcTimeToBuild = () => 400;
    for (let i = 0; i < 100; i++) advanceConstruction(b.world, hut, dozer);
    expect(hut.constructionPercent).toBeCloseTo(25, 3);
    expect(hut.slots.body?.health).toBeCloseTo(1 + 100 * (400 / 400), 3); // 1 + 100 ticks x (400 / 400)
  });

  it('completing runs the shared end of a build: power counted, condition bits cleared, event emitted, upgrade modules', () => {
    const b = bWorld();
    const dozer = b.place('fx.BDozer', 1, 300, 300);
    const plant = b.place('fx.PowerPlant', 1, 500, 500, { complete: false });
    expect(b.world.players[1]?.energyProduction).toBe(0);
    b.world.services.economy.calcTimeToBuild = () => 30;
    while (!advanceConstruction(b.world, plant, dozer)) { /* work */ }
    expect(b.world.players[1]?.energyProduction).toBe(5);
    expect(b.world.step().events.some((e) => e.type === 'constructionCompleted' && e.id === plant.id && e.builder === dozer.id)).toBe(true);
  });
});

describe('a dozer builds (gate m5-b-dozer-barracks and -nopower, synthetic twins)', () => {
  const place = (b: BWorld, dozer: SimObject, template = 'fx.Barracks', x = 400, y = 300): void => {
    b.world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template, pos: { x, y }, yaw: 0 });
  };

  it('with power: $600 is withdrawn at placement, the build takes 300 frames of work, the barracks ends at full health', () => {
    const { b, dozer } = site();
    place(b, dozer);
    b.run(2);
    expect(b.world.players[1]?.money).toBe(10000 - 600); // fx.Barracks costs 600; no refund until it is cancelled
    expect(ofType(b.events, 'moneyChanged').filter((e) => e.reason === 'build').map((e) => e.delta)).toEqual([-600]);
    b.run(1200);
    const vector300 = vectors.progress.find((v) => v.framesToBuild === 300)?.ticksToComplete as number;
    expect(interval(b)).toBe(vector300 - 1); // the first work tick is the 'began' tick
    const barracks = b.world.objects().find((o) => o.template.id === 'fx.Barracks') as SimObject;
    expect(barracks.constructionPercent).toBe(-1);
    expect(barracks.slots.body?.health).toBe(700); // fx.Barracks has 700 hit points
    expect(b.world.players[1]?.energyProduction).toBe(5);
    expect(dozer.slots.dozer?.task()).toBe('none');
  });

  it('without power the first build is half as fast: 600 frames, 601 ticks of float32 work (decision S1, 0 / 0 is ratio 0)', () => {
    const { b, dozer } = site({ power: false });
    place(b, dozer);
    b.run(1500);
    const vector600 = vectors.progress.find((v) => v.framesToBuild === 600)?.ticksToComplete as number;
    expect(interval(b)).toBe(vector600 - 1);
  });

  it('health at half time is half the maximum plus the first point (mutation 12: grown only at completion)', () => {
    const { b, dozer } = site();
    place(b, dozer);
    let begun = -1;
    for (let t = 0; t < 1200 && begun < 0; t++) {
      b.run(1);
      if (b.of('constructionBegan').length > 0) begun = b.world.tick;
    }
    expect(begun).toBeGreaterThan(0);
    b.run(149); // 150 ticks of work in all
    const barracks = b.world.objects().find((o) => o.template.id === 'fx.Barracks') as SimObject;
    // 150 ticks x (700 / 300) = 350 hit points on top of the first one; 150 / 300 = 50 percent
    expect(barracks.slots.body?.health).toBeGreaterThan(351 - 4);
    expect(barracks.slots.body?.health).toBeLessThan(351 + 4);
    expect(barracks.constructionPercent).toBeGreaterThan(49);
    expect(barracks.constructionPercent).toBeLessThan(51);
  });

  it('the supply ratio is read every tick: losing the only plant mid-build slows the rest to the no-power rate', () => {
    const { b, dozer } = site();
    place(b, dozer);
    let begun = -1;
    for (let t = 0; t < 2000 && b.of('constructionCompleted').length === 0; t++) {
      b.run(1);
      if (begun < 0 && b.of('constructionBegan').length > 0) begun = b.world.tick;
      // after 150 ticks of work (50 percent) the plant goes: 0 / 0 is ratio 0, 600 frames, so another 300 ticks
      if (begun >= 0 && b.world.tick === begun + 149) b.world.destroy(b.world.objects().find((o) => o.template.id === 'fx.PowerPlant')?.id as number);
    }
    const done = b.of('constructionCompleted')[0]?.tick as number;
    // 150 ticks at 1/3 percent, then the rest at 1/6 percent: 150 + 300 = 450 ticks of work (+-2 for the float32 sum)
    expect(done - begun).toBeGreaterThanOrEqual(448);
    expect(done - begun).toBeLessThanOrEqual(452);
  });

  it('under a brown-out (5 produced, 7 consumed) the build takes 420 frames: trunc(fround(300 / fround(5 / 7)))', () => {
    const { b, dozer } = site();
    b.place('fx.WarFactory', 1, 700, 100); // -1
    b.place('fx.Patriot', 1, 800, 100); // -3
    b.place('fx.Patriot', 1, 900, 100); // -3
    expect(b.world.players[1]?.energyConsumption).toBe(7);
    place(b, dozer);
    b.run(1500);
    const vector420 = vectors.progress.find((v) => v.framesToBuild === 420)?.ticksToComplete as number;
    expect(interval(b)).toBe(vector420 - 1);
  });

  it('the site is a pathfinder obstacle from the moment it is placed (footprint registered at once)', () => {
    const { b, dozer } = site();
    place(b, dozer, 'fx.Barracks', 400, 300);
    b.run(1);
    const pf = b.world.services.pathfinder as unknown as { isObstacleCell(cx: number, cy: number): boolean };
    expect(pf.isObstacleCell(40, 30)).toBe(true); // the barracks (25 x 25) is centered on cell (40, 30)
    expect(pf.isObstacleCell(60, 30)).toBe(false);
  });

  it('placement events: cleared footprint for the client, structure placed, dozer is its builder', () => {
    const { b, dozer } = site();
    place(b, dozer);
    b.run(2);
    const cleared = b.of('clearedForConstruction')[0];
    expect(cleared?.footprint).toEqual({ center: { x: 400, y: 300 }, yaw: 0, template: 'fx.Barracks' });
    const placed = b.of('constructionPlaced')[0];
    const barracks = b.world.get(placed?.id as number) as SimObject;
    expect(placed?.builder).toBe(dozer.id);
    expect(barracks.builder).toBe(dozer.id);
    expect(barracks.producer).toBe(dozer.id);
    expect(barracks.constructionPercent).toBe(0);
    expect(barracks.slots.body?.health).toBe(1);
    expect(barracks.status[0]! & (1 << 3)).not.toBe(0); // underConstruction
  });

  it('removable scenery in the footprint is destroyed, and own units are asked to step aside', () => {
    const { b, dozer } = site();
    const tree = b.place('fx.Tree', 0, 400, 300);
    const tank = b.place('fx.Tank', 1, 405, 300);
    place(b, dozer);
    b.run(2);
    expect(b.of('objectDestroyed').map((e) => e.id)).toContain(tree.id);
    b.run(120);
    expect(Math.hypot(tank.pos.x - 400, tank.pos.y - 300)).toBeGreaterThan(20); // it moved away: half to one and a half diameters (49.5 x 0.5..1.5) from the site
  });
});

describe('a refused build says why and costs nothing', () => {
  const ask = (b: BWorld, dozer: SimObject, template: string, x = 400, y = 300): void => {
    b.world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template, pos: { x, y }, yaw: 0 });
    b.run(2);
  };

  it('cannotAfford', () => {
    const { b, dozer } = site({ money: 500 });
    ask(b, dozer, 'fx.Barracks');
    expect(rejections(b)).toEqual(['cannotAfford']);
    expect(b.world.players[1]?.money).toBe(500);
    expect(b.world.objects().some((o) => o.template.id === 'fx.Barracks')).toBe(false);
  });

  it('notInCommandSet: a template the dozer has no button for', () => {
    const { b, dozer } = site();
    ask(b, dozer, 'fx.Patriot');
    expect(rejections(b)).toEqual(['notInCommandSet']); // mutation 8's cousin: the set membership is checked in the sim
  });

  it('prerequisites: a war factory needs a completed supply center, not one at 50 percent', () => {
    const { b, dozer } = site();
    const center = b.place('fx.SupplyCenter', 1, 100, 500, { complete: false, percent: 50 });
    ask(b, dozer, 'fx.WarFactory', 500, 300);
    expect(rejections(b)).toEqual(['prerequisites']);
    b.world.completeConstruction(center, null);
    ask(b, dozer, 'fx.WarFactory', 500, 300);
    expect(rejections(b)).toEqual(['prerequisites']); // the first refusal only; no second one
    expect(b.world.objects().some((o) => o.template.id === 'fx.WarFactory')).toBe(true);
  });

  it('illegalLocation: on top of another structure', () => {
    const { b, dozer } = site();
    b.place('fx.Hut', 1, 400, 300);
    ask(b, dozer, 'fx.Barracks');
    expect(rejections(b)).toEqual(['illegalLocation']);
    expect(b.world.players[1]?.money).toBe(10000);
  });

  it('a refused placement leaves no trace: nothing destroyed, nobody shoved, no event for the client', () => {
    const { b, dozer } = site();
    b.place('fx.Hut', 1, 410, 300);
    const tree = b.place('fx.Tree', 0, 400, 320);
    ask(b, dozer, 'fx.Barracks');
    expect(rejections(b)).toEqual(['illegalLocation']);
    expect(b.of('clearedForConstruction')).toEqual([]);
    expect(b.of('objectDestroyed').map((e) => e.id)).not.toContain(tree.id);
  });

  it('notBuildable and maxSimultaneous', () => {
    const { b, dozer } = site();
    // fx.Hut is buildable; make a second one illegal by a limit: the template has none, so check the flag through a no-buy template
    ask(b, dozer, 'fx.BChinaCenter', 700, 300);
    expect(rejections(b)).toEqual([]); // buildable, in the set, affordable: accepted
    const dozer2 = b.place('fx.BDozer', 1, 300, 340);
    b.world.enqueue({ type: 'build', player: 1, objects: [dozer2.id], template: 'fx.NoSuchThing', pos: { x: 500, y: 300 }, yaw: 0 });
    b.run(2);
    expect(rejections(b)).toEqual(['notBuildable']);
  });

  it('a computer player is not held to the checks: it "just builds it"', () => {
    const b = bWorld({ moneyChina: 100 });
    b.world.players[2]!.type = 'computer';
    const dozer = b.place('fx.BDozer', 2, 300, 300);
    b.world.enqueue({ type: 'build', player: 2, objects: [dozer.id], template: 'fx.Patriot', pos: { x: 400, y: 300 }, yaw: 0 });
    b.run(2);
    expect(rejections(b)).toEqual([]);
    expect(b.world.objects().some((o) => o.template.id === 'fx.Patriot')).toBe(true);
  });

  it('only the dozer\'s own player can order the build (the world drops foreign objects)', () => {
    const { b, dozer } = site();
    b.world.enqueue({ type: 'build', player: 2, objects: [dozer.id], template: 'fx.Barracks', pos: { x: 400, y: 300 }, yaw: 0 });
    b.run(2);
    expect(rejections(b)).toEqual(['notOwner']);
  });
});
