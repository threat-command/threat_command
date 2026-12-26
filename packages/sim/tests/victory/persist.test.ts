// Ways to win: every new victory field persists (docs/plans/ways-to-win.md section 3 and 7). A checkpoint taken mid-hold, or after a Hideout packed under `startingHq`, restores into a
// fresh world of the same setup with the same hashes, and the two then reach the same end on the same tick.
import { describe, expect, it } from 'vitest';
import type { SimObject, VictoryRules } from '../../src';
import { hasStatus } from '../../src/core/status';
import { kill, overs, winWorld } from './winWorld';
import type { WinWorld } from './winWorld';

const SHORT: VictoryRules = { decapitation: 'anyHq', dominationHoldSeconds: 5 };
const START: VictoryRules = { decapitation: 'startingHq', dominationHoldSeconds: 5 };

type Saved = ReturnType<WinWorld['world']['checkpoint']>;
const through = (g: WinWorld): Saved => JSON.parse(JSON.stringify(g.world.checkpoint())) as Saved;
const caravanOf = (g: WinWorld): SimObject[] => g.world.objects().filter((o) => o.owner === 2 && o.template.id === 'u2050.Caravan' && !hasStatus(o.status, 'destroyed'));

describe('victory state persists', () => {
  it('a checkpoint in the middle of a domination hold restores to the same hashes, hold and end tick', () => {
    const build = (): { g: WinWorld; objs: SimObject[] } => {
      const g = winWorld([1, 2], { victoryMode: 'domination', rules: SHORT });
      const objs = [g.world.create('u2050.obj.SolarTower', 0, { x: 700, y: 2000, z: 0 }, 0), g.world.create('u2050.obj.DroneTower', 0, { x: 1000, y: 2000, z: 0 }, 0)];
      return { g, objs };
    };
    const a = build();
    a.g.run(10);
    for (const o of a.objs) a.g.world.changeOwner(o, 1, 'capture');
    a.g.run(60);
    const hold = a.g.world.victory.domination?.();
    expect(hold?.holder).toBe(1);
    const b = build();
    b.g.world.restore(through(a.g));
    expect(b.g.world.victory.domination?.()).toEqual(hold);
    const endsAt = hold?.endsAt as number;
    while (a.g.world.tick < endsAt - 1) {
      expect(b.g.world.step({ hash: true }).hash, `tick ${b.g.world.tick}`).toBe(a.g.world.step({ hash: true }).hash);
    }
    const fromA = overs(a.g.run(1));
    const fromB = overs(b.g.run(1));
    expect(fromB).toEqual(fromA);
    expect(fromA.map((o) => o.cause)).toEqual(['domination']);
  });

  it('a surrender persists: restored, the surrendered player is still out', () => {
    const a = winWorld([1, 2, 3]);
    a.run(10);
    a.world.enqueue({ type: 'surrender', player: 2 });
    a.run(3);
    const b = winWorld([1, 2, 3]);
    b.world.restore(through(a));
    expect(b.world.victory.isDefeated(2)).toBe(true);
    expect(b.world.step({ hash: true }).hash).toBe(a.world.step({ hash: true }).hash);
  });

  it('the startingHq id after a pack restores: the Caravan is still the starting HQ', () => {
    const build = (): { g: WinWorld; hideout: SimObject } => {
      const g = winWorld([1, 2], { victoryMode: 'decapitation', rules: START, extras: false });
      const hideout = g.make('u2050.Hideout', 2, 1500, 1500);
      kill(g, g.hq[2] as SimObject);
      return { g, hideout };
    };
    const a = build();
    a.g.run(3);
    a.g.world.enqueue({ type: 'specialPower', player: 2, objects: [a.hideout.id], power: 'u2050.Ability_HideoutPack' });
    a.g.run(400);
    expect(caravanOf(a.g)).toHaveLength(1);
    const b = build();
    b.g.world.restore(through(a.g));
    expect(b.g.world.step({ hash: true }).hash).toBe(a.g.world.step({ hash: true }).hash);
    // a second HQ does not keep the player in; the Caravan was the starting one, so losing it ends the player in both worlds on the same tick
    for (const w of [a.g, b.g]) {
      w.make('u2050.CommandHub', 2, 1500, 1900);
      w.run(2);
      expect(w.world.victory.isDefeated(2), 'the Caravan still stands').toBe(false);
      kill(w, caravanOf(w)[0] as SimObject);
      w.run(2);
      expect(w.world.victory.isDefeated(2), 'the Caravan was the starting HQ').toBe(true);
    }
  });
});
