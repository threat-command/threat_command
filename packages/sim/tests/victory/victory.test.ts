// Victory and defeat (Milestone 6 plan 3.4, 7.4; docs/components/victory.md): EA's VICTORY_NOBUILDINGS. A player is defeated when it has no live structure
// that counts for victory (`mpCountForVictory`); a dying or destroyed one does not count, one under construction does; when every survivor is allied to the
// first, the game is over once, with those survivors as the winners; the defeated lose everything they own, see the whole map and have no money.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimEvent, SimObject } from '../../src';
import { createHashWriter, createVictoryService } from '../../src';
import { hasStatus } from '../../src/core/status';
import { countsForVictory } from '../../src/victory';
import { skirmishWorld } from '../fixtures/skirmishDWorld';
import type { SkirmishWorld } from '../fixtures/skirmishDWorld';

const THREE: PlayerSetup[] = [
  { index: 1, faction: 'fx.FactionUsa', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'allies' }] },
  { index: 2, faction: 'fx.FactionChina', color: 2, money: 700, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'fx.FactionUsa', color: 3, money: 0 },
];
const kill = (sw: SkirmishWorld, ...os: SimObject[]): void => {
  for (const o of os) sw.world.enqueue({ type: 'debug.kill', player: 1, objects: [o.id] });
};
/** Steps once and returns that tick's defeat and game-over events. */
function stepEvents(sw: SkirmishWorld): { defeated: number[]; over: number[][] } {
  const events: SimEvent[] = sw.world.step().events;
  return {
    defeated: events.flatMap((e) => (e.type === 'playerDefeated' ? [e.player] : [])),
    over: events.flatMap((e) => (e.type === 'gameOver' ? [e.winners] : [])),
  };
}
/** Steps `n` ticks and gathers every defeat (with its tick) and game-over event. */
function run(sw: SkirmishWorld, n: number): { defeated: { player: number; tick: number }[]; over: { winners: number[]; tick: number }[] } {
  const defeated: { player: number; tick: number }[] = [];
  const over: { winners: number[]; tick: number }[] = [];
  for (let i = 0; i < n; i++) {
    for (const e of sw.world.step().events) {
      if (e.type === 'playerDefeated') defeated.push({ player: e.player, tick: e.tick });
      if (e.type === 'gameOver') over.push({ winners: e.winners, tick: e.tick });
    }
  }
  return { defeated, over };
}

describe('what counts', () => {
  it('a structure with mpCountForVictory counts; a structure without it, and a unit, do not', () => {
    const sw = skirmishWorld();
    expect(countsForVictory(sw.create('fx.Hq', 1, 100, 100))).toBe(true);
    expect(countsForVictory(sw.create('fx.Pillbox', 1, 200, 100))).toBe(false); // EA's Patriot and Gattling cannon
    expect(countsForVictory(sw.create('fx.Scout', 1, 300, 100))).toBe(false);
  });

  it('the neutral player never counts, a structure under construction does (Team::hasAnyBuildings), a dying one does not', () => {
    const sw = skirmishWorld();
    expect(countsForVictory(sw.create('fx.Hq', 0, 100, 100))).toBe(false);
    const site = sw.world.create('fx.Hq', 1, { x: 400, y: 400, z: 0 }, 0, { underConstruction: true });
    expect(countsForVictory(site)).toBe(true);
    const hq = sw.create('fx.Hq', 1, 600, 600);
    kill(sw, hq);
    sw.step(1);
    expect(countsForVictory(hq)).toBe(false);
  });
});

describe('defeat', () => {
  function duel(): { sw: SkirmishWorld; a: SimObject; b: SimObject; bPill: SimObject; bScout: SimObject } {
    const sw = skirmishWorld();
    const a = sw.create('fx.Hq', 1, 150, 150);
    const b = sw.create('fx.Hq', 2, 1050, 1050);
    const bPill = sw.create('fx.Pillbox', 2, 950, 1050);
    const bScout = sw.create('fx.Scout', 2, 1050, 950);
    sw.step(5);
    return { sw, a, b, bPill, bScout };
  }

  it('the tick its last counting structure dies: playerDefeated, then gameOver with the other as winner, in the same step', () => {
    const { sw, b } = duel();
    kill(sw, b);
    const e = stepEvents(sw);
    expect(e.defeated).toEqual([2]);
    expect(e.over).toEqual([[1]]);
    expect(sw.world.victory.isDefeated(2)).toBe(true);
    expect(sw.world.victory.isDefeated(1)).toBe(false);
    expect(sw.world.victory.winners()).toEqual([1]);
  });

  it('a Patriot-like structure left standing does not keep its owner in the game (mutation 27: every structure counts)', () => {
    const { sw, b, bPill } = duel();
    kill(sw, b);
    sw.step(1);
    expect(sw.world.get(bPill.id)).toBeDefined(); // the pillbox is alive when the verdict falls
    expect(sw.world.victory.isDefeated(2)).toBe(true);
  });

  it('a counting structure still standing keeps the player alive: nobody is defeated and there is no winner', () => {
    const { sw } = duel();
    const second = sw.create('fx.Hq', 2, 1100, 1100);
    expect(second.id).toBeGreaterThan(0);
    const log = run(sw, 60);
    expect(log).toEqual({ defeated: [], over: [] });
    expect(sw.world.victory.winners()).toBeNull();
  });

  it('losing the first of two counting structures is not defeat; losing the second is, one tick later than the first command', () => {
    const { sw, b } = duel();
    const second = sw.create('fx.Hq', 2, 1100, 1100);
    kill(sw, b);
    expect(stepEvents(sw).defeated).toEqual([]);
    sw.step(40); // the first one is gone from the world by now
    kill(sw, second);
    expect(stepEvents(sw).defeated).toEqual([2]);
  });

  it('a site still under construction keeps its owner alive', () => {
    const { sw, b } = duel();
    sw.world.create('fx.Hq', 2, { x: 1100, y: 1100, z: 0 }, 0, { underConstruction: true });
    kill(sw, b);
    expect(run(sw, 30).defeated).toEqual([]);
  });

  it('kills what the defeated player still owns, empties its money, and shows it the whole map', () => {
    const sw = skirmishWorld({ players: THREE });
    const a = sw.create('fx.Hq', 1, 150, 150);
    const b = sw.create('fx.Hq', 2, 1050, 1050);
    const bScout = sw.create('fx.Scout', 2, 1000, 950);
    const bPill = sw.create('fx.Pillbox', 2, 950, 1050);
    sw.create('fx.Hq', 3, 150, 1050);
    sw.step(5);
    expect(sw.world.players[2]?.money).toBe(700);
    expect(sw.world.vision.cell(2, 0, 0)).toBe('shrouded');
    kill(sw, b);
    sw.step(1);
    expect(sw.world.players[2]?.money).toBe(0);
    for (const o of [bScout, bPill]) expect(isGone(sw, o)).toBe(true); // killed the same tick
    expect(sw.world.get(a.id)).toBeDefined(); // the others are untouched
    sw.step(1);
    expect(sw.world.vision.grid(2).cells.every((c) => c === 0)).toBe(true); // every cell clear, for good
    sw.step(300);
    expect(sw.world.vision.cell(2, 0, 0)).toBe('clear');
  });

  it('the verdict falls on the tick the command kills the structure (tick 6 here: five steps, then the kill)', () => {
    const { sw, b } = duel();
    kill(sw, b);
    const events = sw.world.step().events;
    expect(sw.world.tick).toBe(6);
    expect(events.filter((e) => e.type === 'playerDefeated').map((e) => e.tick)).toEqual([6]);
  });
});

/** Dying, destroyed or already removed. */
function isGone(sw: SkirmishWorld, o: SimObject): boolean {
  const live = sw.world.get(o.id);
  return live === undefined || hasStatus(live.status, 'dying') || hasStatus(live.status, 'destroyed');
}

describe('alliances', () => {
  it('two enemies left: the game goes on; allies left over: they win together', () => {
    const sw = skirmishWorld({ players: THREE });
    const h1 = sw.create('fx.Hq', 1, 150, 150);
    const h2 = sw.create('fx.Hq', 2, 1050, 1050);
    const h3 = sw.create('fx.Hq', 3, 150, 1050);
    expect(run(sw, 20)).toEqual({ defeated: [], over: [] });
    kill(sw, h2);
    const log = run(sw, 3);
    expect(log.defeated).toEqual([{ player: 2, tick: 21 }]);
    expect(log.over).toEqual([{ winners: [1, 3], tick: 21 }]);
    expect(sw.world.victory.winners()).toEqual([1, 3]);
    expect(h1.id + h3.id).toBeGreaterThan(0);
  });

  it('a defeated ally does not end the game while an enemy is still standing', () => {
    const sw = skirmishWorld({ players: THREE });
    sw.create('fx.Hq', 1, 150, 150);
    sw.create('fx.Hq', 2, 1050, 1050);
    const h3 = sw.create('fx.Hq', 3, 150, 1050);
    sw.step(5);
    kill(sw, h3);
    const log = run(sw, 5);
    expect(log.defeated.map((d) => d.player)).toEqual([3]);
    expect(log.over).toEqual([]);
    expect(sw.world.victory.winners()).toBeNull();
  });

  it('game over is announced once, however long play continues, and the winners stay', () => {
    const sw = skirmishWorld();
    sw.create('fx.Hq', 1, 150, 150);
    const b = sw.create('fx.Hq', 2, 1050, 1050);
    sw.step(2);
    kill(sw, b);
    const log = run(sw, 100);
    expect(log.over).toHaveLength(1);
    expect(log.defeated).toHaveLength(1);
    expect(sw.world.victory.winners()).toEqual([1]);
  });

  it('everyone falling in the same tick ends the game with nobody on top', () => {
    const sw = skirmishWorld();
    const a = sw.create('fx.Hq', 1, 150, 150);
    const b = sw.create('fx.Hq', 2, 1050, 1050);
    sw.step(2);
    kill(sw, a, b);
    const e = stepEvents(sw);
    expect(e.defeated).toEqual([1, 2]);
    expect(e.over).toEqual([[]]);
  });
});

describe('who takes part', () => {
  it('a world where nobody owns a counting structure never ends (sandboxes and unit-test worlds)', () => {
    const sw = skirmishWorld();
    sw.create('fx.Scout', 1, 150, 150);
    sw.create('fx.Pillbox', 2, 1050, 1050);
    expect(run(sw, 60)).toEqual({ defeated: [], over: [] });
  });

  it('a lone player with a counting structure is not "won": a game needs two participants', () => {
    const sw = skirmishWorld();
    sw.create('fx.Hq', 1, 150, 150);
    sw.create('fx.Scout', 2, 1050, 1050);
    expect(run(sw, 60)).toEqual({ defeated: [], over: [] });
    expect(sw.world.victory.winners()).toBeNull();
  });

  it('a player who never owned a counting structure cannot lose, and does not stop the others from winning', () => {
    const sw = skirmishWorld({ players: THREE });
    sw.create('fx.Hq', 1, 150, 150);
    const h2 = sw.create('fx.Hq', 2, 1050, 1050);
    sw.create('fx.Scout', 3, 150, 1050);
    sw.step(3);
    kill(sw, h2);
    const log = run(sw, 3);
    expect(log.defeated.map((d) => d.player)).toEqual([2]);
    expect(sw.world.victory.isDefeated(3)).toBe(false);
  });
});

describe('the state hash', () => {
  it('records who is defeated and that the game is over', () => {
    const play = (finish: boolean): number => {
      const sw = skirmishWorld({ seed: 3 });
      sw.create('fx.Hq', 1, 150, 150);
      const b = sw.create('fx.Hq', 2, 1050, 1050);
      sw.step(3);
      if (finish) kill(sw, b);
      sw.step(1);
      const h = createHashWriter();
      sw.world.victory.writeHash(h);
      return h.digest();
    };
    expect(play(true)).not.toBe(play(false));
    expect(play(true)).toBe(play(true));
  });

  it('a bare service is quiet: no objects, no events, nobody defeated', () => {
    const v = createVictoryService({ players: [] });
    expect(() => v.step()).not.toThrow();
    expect(v.isDefeated(1)).toBe(false);
    expect(v.winners()).toBeNull();
  });
});
