// Owner: WP-A (Milestone 6b). A live world of `fixture:m6b` + WP-A's templates (`fxa.*`) for the power, payload, superweapon and airstrike tests: player 1 (USA-like, 5,000 money, rank 1
// unless asked) against player 2 (enemy), the real engine parts, on a flat map of `size` cells of 10 (default 200 cells = 2,000 across: the aircraft need room to turn).
// Everything a test needs to read is on the returned object: the world, `spawn`, `step`, and the events seen so far.

import type { ComponentFactory, PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, flat } from '../../src';
import { m6bParts, m6bRuleset } from './m6bEngine';

export interface M6bAOptions {
  seed?: number;
  rank?: number;
  money?: number;
  sciences?: readonly string[];
  size?: number;
  /** Extra ruleset edits applied after the fixture (a test's own templates). */
  extend?: (r: ReturnType<typeof m6bRuleset>) => ReturnType<typeof m6bRuleset>;
  players?: readonly PlayerSetup[];
  /** Extra component factories (a test's stand-in for another work package's module). */
  factories?: readonly ComponentFactory[];
}

export interface M6bAWorld {
  world: World;
  events: SimEvent[];
  spawn(template: string, owner: number, x: number, y: number, z?: number): SimObject;
  step(n?: number): SimEvent[];
  /** Steps until `done()` holds or `max` ticks pass; returns whether it held. */
  until(done: () => boolean, max: number): boolean;
  of(type: SimEvent['type']): SimEvent[];
}

export function m6bAWorld(opts: M6bAOptions = {}): M6bAWorld {
  const ruleset = opts.extend === undefined ? m6bRuleset() : opts.extend(m6bRuleset());
  const content = compileContent(ruleset);
  const map = flat(opts.size ?? 200, opts.size ?? 200);
  const parts = m6bParts(map, content);
  const players: readonly PlayerSetup[] = opts.players ?? [
    { index: 1, faction: 'fx.FactionUsa', color: 1, money: opts.money ?? 5000, rank: opts.rank ?? 1, sciences: opts.sciences ?? [], relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'fx.FactionChina', color: 2, money: opts.money ?? 5000 },
  ];
  const world = createSim({ seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: [...parts.factories, ...(opts.factories ?? [])], services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const events: SimEvent[] = [];
  const step = (n = 1): SimEvent[] => {
    const out: SimEvent[] = [];
    for (let i = 0; i < n; i++) out.push(...world.step().events);
    events.push(...out);
    return out;
  };
  return {
    world,
    events,
    spawn(template, owner, x, y, z = 0) {
      const o = world.create(template, owner, { x, y, z }, 0);
      world.buildComplete(o);
      return o;
    },
    step,
    until(done, max) {
      for (let i = 0; i < max; i++) {
        step(1);
        if (done()) return true;
      }
      return false;
    },
    of: (type) => events.filter((e) => e.type === type),
  };
}
