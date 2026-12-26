// The Auger (docs/skins/2050/null-directive.md). `frontShield`: while it walks at or drills a structure, direct fire from inside its front arc is cut 25 percent. `drillFeed`: each shot
// at a structure adds 1 power to its owner's supply, for 1 second after the last one. Expected numbers are written out by hand: 25 percent (the cut keeps 75), 1 power, 1 second = 30 ticks.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { makeDamageInfo } from '../../src/combat/damage';
import { FOE, ND, ndWorld } from '../fixtures/u2050Nd';
import type { NdWorld } from '../fixtures/u2050Nd';

const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
const sturdy = (o: SimObject): void => {
  const b = o.slots.body!;
  b.maxHealth = 100000;
  b.health = 100000;
};
/** A direct shot from `shooter` (its owner's damage) at `victim`. */
const shoot = (w: NdWorld, victim: SimObject, shooter: SimObject, amount = 100): void => {
  w.world.damage(victim.id, makeDamageInfo({ source: shooter.id, sourcePlayer: shooter.owner, damageType: 'armorPiercing', amount }));
};
const order = (w: NdWorld, auger: SimObject, target: SimObject): void => {
  w.world.enqueue({ type: 'attackObject', player: ND, objects: [auger.id], target: target.id } as never);
};

describe('the Auger shield', () => {
  it('a walking Auger takes 25 percent less from the front than the same Auger idle; the flank and the back are not cut', () => {
    const w = ndWorld(1);
    const walker = w.make('u2050.Auger', ND, 300, 300); // faces +x
    const idle = w.make('u2050.Auger', ND, 300, 700);
    const depot = w.make('u2050.Depot', FOE, 700, 300);
    sturdy(depot);
    const dartFrontWalker = w.make('u2050.Dart', FOE, 500, 300); // in front of the walker
    const dartFrontIdle = w.make('u2050.Dart', FOE, 500, 700);
    const dartBackWalker = w.make('u2050.Dart', FOE, 100, 300); // behind the walker
    const dartBackIdle = w.make('u2050.Dart', FOE, 100, 700);
    order(w, walker, depot);
    w.run(1);
    expect(walker.slots.ai?.goal()).toEqual({ kind: 'attackObject', target: depot.id });
    sturdy(walker);
    sturdy(idle);
    const frontLossIdle = (() => { const h = hp(idle); shoot(w, idle, dartFrontIdle); return h - hp(idle); })();
    const frontLossWalker = (() => { const h = hp(walker); shoot(w, walker, dartFrontWalker); return h - hp(walker); })();
    expect(frontLossIdle).toBeGreaterThan(0);
    expect(frontLossWalker).toBeCloseTo(0.75 * frontLossIdle, 6);
    const backLossIdle = (() => { const h = hp(idle); shoot(w, idle, dartBackIdle); return h - hp(idle); })();
    const backLossWalker = (() => { const h = hp(walker); shoot(w, walker, dartBackWalker); return h - hp(walker); })();
    expect(backLossWalker).toBeCloseTo(backLossIdle, 6);
  });

  it('the cut ends with the order: an Auger that is stopped takes its full front damage again', () => {
    const w = ndWorld(1);
    const walker = w.make('u2050.Auger', ND, 300, 300);
    const idle = w.make('u2050.Auger', ND, 300, 700);
    const depot = w.make('u2050.Depot', FOE, 700, 300);
    sturdy(depot);
    const dartWalker = w.make('u2050.Dart', FOE, 500, 300);
    const dartIdle = w.make('u2050.Dart', FOE, 500, 700);
    order(w, walker, depot);
    w.run(1);
    w.world.destroy(depot.id); // the structure it walked at is gone: nothing to walk at, so no cut
    w.run(1);
    sturdy(walker);
    sturdy(idle);
    const lossWalker = (() => { const h = hp(walker); shoot(w, walker, dartWalker); return h - hp(walker); })();
    const lossIdle = (() => { const h = hp(idle); shoot(w, idle, dartIdle); return h - hp(idle); })();
    expect(lossIdle).toBeGreaterThan(0);
    expect(lossWalker).toBeCloseTo(lossIdle, 6);
  });
});

describe('the Auger drill power', () => {
  it('drilling a structure adds 1 power to the owner, and the supply ends 1 second after the last shot', () => {
    const w = ndWorld(1);
    const p = w.world.players[ND]!;
    const auger = w.make('u2050.Auger', ND, 300, 300);
    const depot = w.make('u2050.Depot', FOE, 330, 300);
    sturdy(depot);
    const base = p.energyProduction;
    order(w, auger, depot);
    w.run(300);
    expect(hp(depot)).toBeLessThan(100000); // it drilled
    expect(p.energyProduction - base).toBe(1);
    w.world.destroy(depot.id); // no structure left to drill: the shots stop; the supply runs out 30 ticks after the last one
    w.run(60);
    expect(p.energyProduction).toBe(base);
  });

  it('an Auger that drills nothing feeds nothing', () => {
    const w = ndWorld(1);
    const p = w.world.players[ND]!;
    w.make('u2050.Auger', ND, 300, 300);
    const base = p.energyProduction;
    w.run(300);
    expect(p.energyProduction).toBe(base);
  });

  it('the supply leaves with the Auger: a destroyed drilling Auger takes its 1 power back at once', () => {
    const w = ndWorld(1);
    const p = w.world.players[ND]!;
    const auger = w.make('u2050.Auger', ND, 300, 300);
    const depot = w.make('u2050.Depot', FOE, 330, 300);
    sturdy(depot);
    const base = p.energyProduction;
    order(w, auger, depot);
    w.run(120);
    expect(p.energyProduction - base).toBe(1);
    w.world.destroy(auger.id);
    w.run(1);
    expect(p.energyProduction).toBe(base);
  });
});
