// A live world of `fixture:m6b` for tests that drive the sim directly: player 1 (USA-like) and player 2 (China-like), enemies, on the fixture's flat map with the real engine parts and
// the kernel's test module. Player 1 starts at rank 1 (one purchase point) unless the options say otherwise.

import type { PlayerSetup, RulesetInput, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, flat } from '../../src';
import { m6bParts, m6bRuleset } from './m6bEngine';

export interface M6bWorldOptions {
  seed?: number;
  rank?: number;
  money?: number;
  sciences?: readonly string[];
  players?: readonly PlayerSetup[];
  /** Edits the ruleset before it is compiled (a test's own templates); default none. */
  ruleset?: (r: RulesetInput) => RulesetInput;
}

export interface M6bWorld {
  world: World;
  /** Creates a finished object (`create` + `buildComplete`, as the scenario runner does). */
  spawn(template: string, owner: number, x: number, y: number): SimObject;
  step(n?: number): SimEvent[];
}

export function m6bWorld(opts: M6bWorldOptions = {}): M6bWorld {
  const content = compileContent(opts.ruleset === undefined ? m6bRuleset() : opts.ruleset(m6bRuleset()));
  const map = flat(120, 120);
  const parts = m6bParts(map, content);
  const players: readonly PlayerSetup[] = opts.players ?? [
    { index: 1, faction: 'fx.FactionUsa', color: 1, money: opts.money ?? 5000, rank: opts.rank ?? 1, sciences: opts.sciences ?? [], relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'fx.FactionChina', color: 2, money: opts.money ?? 5000 },
  ];
  const world = createSim({
    seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true,
  });
  parts.bind?.(world);
  return {
    world,
    spawn(template, owner, x, y) {
      const o = world.create(template, owner, { x, y, z: 0 }, 0);
      world.buildComplete(o);
      return o;
    },
    step(n = 1) {
      const out: SimEvent[] = [];
      for (let i = 0; i < n; i++) out.push(...world.step().events);
      return out;
    },
  };
}
