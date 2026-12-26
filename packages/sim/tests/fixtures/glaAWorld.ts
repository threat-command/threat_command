// A live world of `fixture:glaA` for WP-A's tests: player 1 (GLA, faction fxg.FactionGla, intrinsic science `fxg.SCIENCE_Gla`), player 2 (USA-like) its enemy and player 3 neutral-relation;
// a flat 120 x 120 cell map (1200 units square), the real engine parts and the stand-in modules. `glaWorld`'s twin: same shape, A's ruleset.

import type { PlayerSetup, RulesetInput, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, flat } from '../../src';
import { glaAParts, glaARuleset } from './glaAEngine';

export interface GlaAWorldOptions {
  seed?: number;
  money?: number;
  players?: readonly PlayerSetup[];
  /** Edits the ruleset before it is compiled (a test's own templates or a different number); default none. */
  ruleset?: (r: RulesetInput) => RulesetInput;
  /** Cells per side of the flat map (default 120). */
  cells?: number;
}

export interface GlaAWorld {
  world: World;
  /** Creates a finished object (`create` + `buildComplete`, as the scenario runner does). */
  spawn(template: string, owner: number, x: number, y: number, yaw?: number): SimObject;
  /** Steps `n` ticks and returns every event of them. */
  step(n?: number): SimEvent[];
  /** Every event of the world so far (collected by `step` and `run`). */
  readonly log: SimEvent[];
  /** Steps until `until` returns true (checked after each tick) or `max` ticks pass; returns the number of ticks stepped. */
  run(until: () => boolean, max: number): number;
}

export function glaAWorld(opts: GlaAWorldOptions = {}): GlaAWorld {
  const content = compileContent(opts.ruleset === undefined ? glaARuleset() : opts.ruleset(glaARuleset()));
  const cells = opts.cells ?? 120;
  const map = flat(cells, cells);
  const parts = glaAParts(map, content);
  const players: readonly PlayerSetup[] = opts.players ?? [
    { index: 1, faction: 'fxg.FactionGla', color: 1, money: opts.money ?? 5000, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'fx.FactionUsa', color: 2, money: opts.money ?? 5000 },
    { index: 3, faction: 'fx.FactionChina', color: 3, money: 0 },
  ];
  const world = createSim({
    seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true,
  });
  parts.bind?.(world);
  const log: SimEvent[] = [];
  return {
    world,
    log,
    spawn(template, owner, x, y, yaw = 0) {
      const o = world.create(template, owner, { x, y, z: 0 }, yaw);
      world.buildComplete(o);
      return o;
    },
    step(n = 1) {
      const out: SimEvent[] = [];
      for (let i = 0; i < n; i++) out.push(...world.step().events);
      log.push(...out);
      return out;
    },
    run(until, max) {
      let n = 0;
      while (n < max) {
        log.push(...world.step().events);
        n++;
        if (until()) break;
      }
      return n;
    },
  };
}
