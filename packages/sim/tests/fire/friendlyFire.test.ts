// Friendly fire off (gameData `friendlyFire: false`, combat/friendlyFire.ts) for the burning that outlives a shot: flame that sets an object aflame, and the burn ticks that follow. The fixture is the
// Zero Hour-shaped skirmish of fire.test.ts (flammable: limit 20, aflame 90 ticks, 3 damage every 15 ticks), with the switch turned on in game data and player 3 an ally of player 1.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { hasStatus } from '../../src';
import { c6World } from '../fixtures/c6World';
import type { C6World } from '../fixtures/c6World';

const world = (friendlyFireOff: boolean): C6World => {
  const w = c6World({
    players: [
      { index: 1, faction: 'fx.FactionUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'allies' }] },
      { index: 2, faction: 'fx.FactionChina', color: 2, money: 5000, relations: [{ with: 3, relation: 'enemies' }] },
      { index: 3, faction: 'fx.FactionUsa', color: 3, money: 5000 },
    ],
  });
  if (friendlyFireOff) (w.world.gameData as { friendlyFire: boolean }).friendlyFire = false;
  return w;
};

/** A flame hit from player 1's weapon. */
const flame = (w: C6World, o: SimObject, amount = 20): void => {
  w.world.damage(o.id, { source: null, sourcePlayer: 1, damageType: 'flame', deathType: 'normal', amount, weapon: 'fx.Flame' });
};

describe('flame and the burn that follows it', () => {
  it('with the switch off, flame from player 1 does not set an own or an allied object aflame, and costs it nothing; an enemy burns', () => {
    const w = world(true);
    const own = w.make('fx.zC6.Burnable', 1, 400, 400);
    const ally = w.make('fx.zC6.Burnable', 3, 700, 400);
    const foe = w.make('fx.zC6.Burnable', 2, 1000, 400);
    w.step();
    for (const o of [own, ally, foe]) flame(w, o);
    w.step(100);
    expect(hasStatus(own.status, 'aflame')).toBe(false);
    expect(hasStatus(ally.status, 'aflame')).toBe(false);
    expect(w.hp(own)).toBe(400);
    expect(w.hp(ally)).toBe(400);
    expect(w.hp(foe)).toBe(362 - 0); // 20 hit, six burns of 3 over the 90 ticks
    expect(hasStatus(foe.status, 'burned')).toBe(true);
  });

  it('with the switch absent (Zero Hour) the same flame sets the own and the allied object aflame and burns them', () => {
    const w = world(false);
    const own = w.make('fx.zC6.Burnable', 1, 400, 400);
    const ally = w.make('fx.zC6.Burnable', 3, 700, 400);
    w.step();
    flame(w, own);
    flame(w, ally);
    w.step(100);
    expect(hasStatus(own.status, 'burned')).toBe(true);
    expect(w.hp(own)).toBe(362);
    expect(w.hp(ally)).toBe(362);
  });

  it('the burn ticks name the player who lit the fire: an enemy set alight that then goes over to that player\'s ally stops taking burn damage', () => {
    const w = world(true);
    const foe = w.make('fx.zC6.Burnable', 2, 400, 400);
    w.step();
    flame(w, foe);
    w.step(20);
    expect(hasStatus(foe.status, 'aflame')).toBe(true);
    expect(w.hp(foe)).toBe(377); // one burn of 3 at tick 15
    w.world.changeOwner(foe, 3, 'defect');
    const before = w.hp(foe);
    w.step(100);
    expect(w.hp(foe)).toBe(before);
  });
});
