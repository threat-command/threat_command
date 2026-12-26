// A live world of `fixture:gla` for tests that drive the sim directly: player 1 (GLA-like) and player 2 (USA-like), enemies, on the fixture's flat map with the real engine parts and the
// stand-in test modules. Player 3 is a neutral-relation player for neutral-target cases (relations default to neutral).

import type { PlayerSetup, RulesetInput, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, flat } from '../../src';
import { glaParts, glaRuleset } from './glaEngine';

export interface GlaWorldOptions {
  seed?: number;
  money?: number;
  players?: readonly PlayerSetup[];
  /** Edits the ruleset before it is compiled (a test's own templates); default none. */
  ruleset?: (r: RulesetInput) => RulesetInput;
  /** The match's "Limit Superweapons" (`SimConfig.superweaponRestriction`); default none. */
  superweaponRestriction?: number;
  /** The match's "Superweapons: None" (`SimConfig.noSuperweapons`); default off. */
  noSuperweapons?: boolean;
  /** Players' relations: player 3 is a neutral-relation player unless the options give players. */
}

export interface GlaWorld {
  world: World;
  /** Creates a finished object (`create` + `buildComplete`, as the scenario runner does). */
  spawn(template: string, owner: number, x: number, y: number, yaw?: number): SimObject;
  step(n?: number): SimEvent[];
}

export function glaWorld(opts: GlaWorldOptions = {}): GlaWorld {
  const content = compileContent(opts.ruleset === undefined ? glaRuleset() : opts.ruleset(glaRuleset()));
  const map = flat(120, 120);
  const parts = glaParts(map, content);
  const players: readonly PlayerSetup[] = opts.players ?? [
    { index: 1, faction: 'fxg.FactionGla', color: 1, money: opts.money ?? 5000, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'fx.FactionUsa', color: 2, money: opts.money ?? 5000 },
    { index: 3, faction: 'fx.FactionChina', color: 3, money: 0 },
  ];
  const world = createSim({
    seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true,
    ...(opts.superweaponRestriction === undefined ? {} : { superweaponRestriction: opts.superweaponRestriction }),
    ...(opts.noSuperweapons === undefined ? {} : { noSuperweapons: opts.noSuperweapons }),
  });
  parts.bind?.(world);
  return {
    world,
    spawn(template, owner, x, y, yaw = 0) {
      const o = world.create(template, owner, { x, y, z: 0 }, yaw);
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
