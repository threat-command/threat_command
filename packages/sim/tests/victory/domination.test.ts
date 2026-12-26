// Domination (docs/plans/ways-to-win.md section 1 and 7; docs/components/victory.md W9, W10): one side holding every living objective for an unbroken hold wins; the others fall by the
// ordinary defeat path. The hold waits for No rush, breaks on any unheld or enemy objective, and survives ownership moving inside the alliance.
import { describe, expect, it } from 'vitest';
import type { SimObject, VictoryMode, VictoryRules } from '../../src';
import { defeats, kill, overs, winWorld } from './winWorld';
import type { WinWorld } from './winWorld';

/** A five second hold: 150 ticks. */
const SHORT: VictoryRules = { decapitation: 'anyHq', dominationHoldSeconds: 5 };
const HOLD = 150;

function setup(teams: readonly number[], opts: { mode?: VictoryMode; noRush?: number; objectives?: number } = {}): { g: WinWorld; objs: SimObject[] } {
  const g = winWorld(teams, { victoryMode: opts.mode ?? 'domination', rules: SHORT, ...(opts.noRush === undefined ? {} : { noRushTicks: opts.noRush }) });
  const objs: SimObject[] = [];
  const kinds = ['u2050.obj.SolarTower', 'u2050.obj.DroneTower', 'u2050.obj.WarFactory'];
  for (let i = 0; i < (opts.objectives ?? 2); i++) objs.push(g.world.create(kinds[i] as string, 0, { x: 700 + i * 300, y: 2000, z: 0 }, 0));
  return { g, objs };
}
const give = (g: WinWorld, o: SimObject, p: number): void => void g.world.changeOwner(o, p, 'capture');
/** Runs until the world's tick is `tick`. */
const runTo = (g: WinWorld, tick: number) => g.run(Math.max(0, tick - g.world.tick));

describe('domination', () => {
  it('a side holding every objective wins at exactly since + hold; the others are defeated with cause domination', () => {
    const { g, objs } = setup([1, 2]);
    g.run(10);
    for (const o of objs) give(g, o, 1);
    g.run(1);
    const view = g.world.victory.domination?.();
    expect(view?.holder).toBe(1);
    expect(view?.side).toEqual([1]);
    expect(view?.endsAt).toBe((view?.since ?? 0) + HOLD);
    const endsAt = view?.endsAt as number;
    expect(overs(runTo(g, endsAt - 1)), 'one tick early').toEqual([]);
    const events = g.run(1);
    expect(g.world.tick).toBe(endsAt);
    expect(defeats(events).map((d) => [d.player, d.cause])).toEqual([[2, 'domination']]);
    expect(overs(events).map((o) => [o.winners, o.cause, o.tick])).toEqual([[[1], 'domination', endsAt]]);
    expect(g.world.victory.domination?.(), 'no hold shows once the game is over').toBeNull();
  });

  it('the same hold under annihilation wins nothing and shows no countdown', () => {
    const { g, objs } = setup([1, 2], { mode: 'annihilation' });
    g.run(10);
    for (const o of objs) give(g, o, 1);
    const events = g.run(HOLD + 60);
    expect(overs(events)).toEqual([]);
    expect(g.world.victory.domination?.()).toBeNull();
  });

  it('an unheld objective, or one held by an enemy, breaks the hold, and the next hold starts over', () => {
    const { g, objs } = setup([1, 2]);
    g.run(10);
    for (const o of objs) give(g, o, 1);
    g.run(HOLD - 20);
    const first = g.world.victory.domination?.()?.since as number;
    give(g, objs[1] as SimObject, 2);
    g.run(1);
    expect(g.world.victory.domination?.(), 'an enemy holds one').toBeNull();
    g.run(30);
    give(g, objs[1] as SimObject, 0);
    g.run(1);
    expect(g.world.victory.domination?.(), 'one is unheld').toBeNull();
    give(g, objs[1] as SimObject, 1);
    g.run(1);
    const second = g.world.victory.domination?.();
    expect(second?.since).toBeGreaterThan(first);
    expect(overs(runTo(g, (second?.endsAt as number) - 1))).toEqual([]);
    expect(overs(g.run(1)).map((o) => o.cause)).toEqual(['domination']);
  });

  it('objectives moving between allies do not reset the hold, and the allies win together', () => {
    const { g, objs } = setup([1, 1, 2, 2]);
    g.run(10);
    give(g, objs[0] as SimObject, 1);
    give(g, objs[1] as SimObject, 1);
    g.run(40);
    const since = g.world.victory.domination?.()?.since;
    give(g, objs[1] as SimObject, 2);
    g.run(5);
    const view = g.world.victory.domination?.();
    expect(view?.since, 'the ally took one: same hold').toBe(since);
    expect(view?.side).toEqual([1, 2]);
    give(g, objs[0] as SimObject, 2); // the whole hold passes to the ally: the holder changes, the hold does not restart
    g.run(5);
    expect(g.world.victory.domination?.()).toMatchObject({ holder: 2, since, side: [1, 2] });
    const events = runTo(g, view?.endsAt as number);
    expect(overs(events).map((o) => [o.winners, o.cause])).toEqual([[[1, 2], 'domination']]);
    expect(defeats(events).map((d) => d.player).sort()).toEqual([3, 4]);
  });

  it('a defeated holder\'s objectives revert to nobody and break the hold', () => {
    const { g, objs } = setup([1, 1, 2]);
    g.run(10);
    give(g, objs[0] as SimObject, 1);
    give(g, objs[1] as SimObject, 2);
    g.run(1);
    expect(g.world.victory.domination?.()?.side).toEqual([1, 2]);
    g.world.enqueue({ type: 'surrender', player: 2 });
    g.run(2);
    expect(objs[1]?.owner, 'the objective went back').toBe(0);
    expect(g.world.victory.domination?.()).toBeNull();
  });

  it('a map with no objectives never starts a hold: it plays as annihilation', () => {
    const { g } = setup([1, 2], { objectives: 0 });
    g.run(HOLD + 100);
    expect(g.world.victory.domination?.()).toBeNull();
    expect(g.world.victory.winners()).toBeNull();
    kill(g, g.hq[2] as SimObject, g.extra[2] as SimObject);
    expect(overs(g.run(2)).map((o) => [o.winners, o.cause])).toEqual([[[1], undefined]]);
  });

  it('waits for No rush: no hold runs while the window is open, and the clock starts when it closes', () => {
    const { g, objs } = setup([1, 2], { noRush: 300 });
    g.run(10);
    for (const o of objs) give(g, o, 1);
    runTo(g, 299);
    expect(g.world.victory.domination?.(), 'still No rush').toBeNull();
    g.run(2);
    const view = g.world.victory.domination?.();
    expect(view?.since).toBe(300);
    expect(overs(runTo(g, 300 + HOLD - 1))).toEqual([]);
    expect(overs(g.run(1)).map((o) => o.cause)).toEqual(['domination']);
  });

  it('annihilation still wins first: the holder\'s enemy loses its last building mid-hold', () => {
    const { g, objs } = setup([1, 2]);
    g.run(10);
    for (const o of objs) give(g, o, 1);
    g.run(40);
    kill(g, g.hq[2] as SimObject, g.extra[2] as SimObject);
    const events = g.run(2);
    expect(overs(events).map((o) => [o.winners, o.cause])).toEqual([[[1], undefined]]);
    expect(defeats(events).map((d) => [d.player, d.cause])).toEqual([[2, undefined]]);
  });
});
