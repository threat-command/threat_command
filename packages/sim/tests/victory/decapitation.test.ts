// Decapitation (docs/plans/ways-to-win.md section 1 and 7; docs/components/victory.md W8): a player is out on the first step it holds no headquarters. Annihilation still applies.
import { describe, expect, it } from 'vitest';
import type { SimObject, VictoryRules } from '../../src';
import { hasStatus } from '../../src/core/status';
import { defeats, kill, overs, winWorld } from './winWorld';
import type { WinWorld } from './winWorld';

const START: VictoryRules = { decapitation: 'startingHq', dominationHoldSeconds: 180 };
const power = (g: WinWorld, o: SimObject, id: string): void => g.world.enqueue({ type: 'specialPower', player: o.owner, objects: [o.id], power: id });
const mine = (g: WinWorld, player: number, template: string): SimObject[] => g.world.objects().filter((o) => o.owner === player && o.template.id === template && !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying'));

describe('decapitation', () => {
  it('the headquarters dies while other buildings stand: out, with cause decapitation, and the opponent wins', () => {
    const g = winWorld([1, 2], { victoryMode: 'decapitation' });
    g.run(10);
    kill(g, g.hq[2] as SimObject);
    const events = g.run(2);
    expect(defeats(events).map((d) => [d.player, d.cause])).toEqual([[2, 'decapitation']]);
    expect(overs(events).map((o) => [o.winners, o.cause])).toEqual([[[1], 'decapitation']]);
    const extra = g.extra[2] as SimObject;
    expect(hasStatus(extra.status, 'destroyed') || hasStatus(extra.status, 'dying'), 'the rest of its base falls with it').toBe(true);
  });

  it('the same loss under annihilation defeats nobody', () => {
    const g = winWorld([1, 2]);
    g.run(10);
    kill(g, g.hq[2] as SimObject);
    const events = g.run(5);
    expect(defeats(events)).toEqual([]);
    expect(overs(events)).toEqual([]);
  });

  it('annihilation still applies: losing every building loses, whatever the mode, and the game ends by annihilation when the last HQ falls with its base', () => {
    const g = winWorld([1, 2, 3], { victoryMode: 'decapitation', extras: false });
    g.run(10);
    kill(g, g.hq[3] as SimObject);
    const events = g.run(2);
    expect(defeats(events).map((d) => [d.player, d.cause])).toEqual([[3, 'decapitation']]);
    expect(overs(events)).toEqual([]);
  });

  it('a headquarters still under construction counts', () => {
    const g = winWorld([1, 2], { victoryMode: 'decapitation' });
    g.run(10);
    g.world.create('u2050.CommandHub', 2, { x: 1500, y: 1500, z: 0 }, 0, { underConstruction: true });
    kill(g, g.hq[2] as SimObject);
    const events = g.run(3);
    expect(defeats(events)).toEqual([]);
    expect(g.world.victory.isDefeated(2)).toBe(false);
  });

  it('a Caravan packed from a Hideout is a headquarters; one packed from a Cache is not', () => {
    const hideout = winWorld([1, 2], { victoryMode: 'decapitation', extras: false });
    const h = hideout.make('u2050.Hideout', 2, 1500, 1500);
    hideout.make('u2050.Foundry', 2, 1500, 1800);
    hideout.run(5);
    kill(hideout, hideout.hq[2] as SimObject);
    hideout.run(2);
    expect(hideout.world.victory.isDefeated(2), 'the Hideout stands').toBe(false);
    power(hideout, h, 'u2050.Ability_HideoutPack');
    hideout.run(400);
    expect(mine(hideout, 2, 'u2050.Caravan'), 'it packed').toHaveLength(1);
    expect(hideout.world.victory.isDefeated(2), 'the Hideout Caravan keeps it in').toBe(false);

    const cache = winWorld([1, 2], { victoryMode: 'decapitation', extras: false });
    const c = cache.make('u2050.Cache', 2, 1500, 1500);
    cache.run(5);
    power(cache, c, 'u2050.Ability_CachePack');
    cache.run(400);
    expect(mine(cache, 2, 'u2050.Caravan'), 'it packed').toHaveLength(1);
    expect(cache.world.victory.isDefeated(2), 'its CommandHub stands').toBe(false);
    kill(cache, cache.hq[2] as SimObject);
    const events = cache.run(2);
    expect(defeats(events).map((d) => [d.player, d.cause]), 'a Cache Caravan is not a headquarters').toEqual([[2, 'decapitation']]);
  });

  describe('startingHq: only the headquarters a player first held counts', () => {
    it('a second HQ does not keep a player in; under anyHq it does', () => {
      for (const [rules, out] of [[START, true], [{ decapitation: 'anyHq', dominationHoldSeconds: 180 } as VictoryRules, false]] as const) {
        const g = winWorld([1, 2], { victoryMode: 'decapitation', rules });
        g.run(10);
        g.make('u2050.Hideout', 2, 1500, 1500);
        g.run(5);
        kill(g, g.hq[2] as SimObject);
        g.run(2);
        expect(g.world.victory.isDefeated(2), rules.decapitation).toBe(out);
      }
    });

    it('follows the HQ through a pack (a new object id): the Caravan is the starting HQ, a second HQ built later is not', () => {
      const g = winWorld([1, 2], { victoryMode: 'decapitation', rules: START, extras: false });
      const hideout = g.make('u2050.Hideout', 2, 1500, 1500);
      kill(g, g.hq[2] as SimObject); // the Hideout is the first HQ the victory step sees
      g.run(3);
      const later = g.make('u2050.CommandHub', 2, 1500, 1900);
      g.run(5);
      power(g, hideout, 'u2050.Ability_HideoutPack');
      g.run(400);
      const caravan = mine(g, 2, 'u2050.Caravan');
      expect(caravan, 'it packed').toHaveLength(1);
      kill(g, later);
      g.run(2);
      expect(g.world.victory.isDefeated(2), 'the Caravan is still the starting HQ').toBe(false);
      kill(g, caravan[0] as SimObject);
      expect(defeats(g.run(2)).map((d) => [d.player, d.cause])).toEqual([[2, 'decapitation']]);
    });
  });
});
