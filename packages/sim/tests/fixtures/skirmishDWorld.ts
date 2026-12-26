// WP-D's copy of skirmishWorld.ts that builds the EXTENDED ruleset (every work package's extendWith<X> applied, so fx.Scout, fx.Hq ... exist).
// A live world of `fixture:skirmish` for tests that drive the sim directly: player 1 is a human, player 2 a computer player (normal) with the demo controller
// when `controllers` is true, both on the fixture's 120 x 120-cell map with the real engine parts. The roster is optional.

import type { Controller, PlayerSetup, Roster, SimObject, World } from '../../src';
import { compileContent, createSim } from '../../src';
import { skirmishMap, skirmishRoster } from './skirmish';
import { skirmishParts, skirmishRuleset } from './skirmishEngine';

export interface SkirmishWorldOptions {
  seed?: number;
  money?: number;
  /** A roster filter (ids), or undefined for none. */
  roster?: { objects: readonly string[]; upgrades: readonly string[] };
  /** Give player 2 the controller the engine parts build for an AI player. Default false. */
  controllers?: boolean;
  /** Replaces the controller factory of the parts (a test controller). */
  controller?: (player: number) => Controller | null;
  guardControllers?: boolean;
  players?: readonly PlayerSetup[];
}

export interface SkirmishWorld {
  world: World;
  create(template: string, owner: number, x: number, y: number): SimObject;
  step(n?: number): void;
}

export function skirmishWorld(opts: SkirmishWorldOptions = {}): SkirmishWorld {
  const content = compileContent({ ...skirmishRuleset(), ...(opts.roster === undefined ? {} : { roster: opts.roster }) });
  const map = skirmishMap();
  const parts = skirmishParts(map, content);
  const players: readonly PlayerSetup[] = opts.players ?? [
    { index: 1, faction: 'fx.FactionUsa', color: 1, money: opts.money ?? 5000, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'fx.FactionChina', color: 2, money: opts.money ?? 5000, type: 'computer', difficulty: 'normal' },
  ];
  const world = createSim({
    seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true,
    ...(opts.guardControllers === true ? { guardControllers: true } : {}),
  });
  parts.bind?.(world);
  if (opts.controller !== undefined) {
    const c = opts.controller(2);
    if (c !== null) world.addController(c);
  } else if (opts.controllers === true) {
    const c = parts.controllers?.(2, { difficulty: 'normal' }, world) ?? null;
    if (c !== null) world.addController(c);
  }
  return {
    world,
    create: (template, owner, x, y) => {
      const o = world.create(template, owner, { x, y, z: 0 }, 0);
      world.buildComplete(o);
      return o;
    },
    step(n = 1) {
      for (let i = 0; i < n; i++) world.step();
    },
  };
}

export { skirmishRoster };
export type { Roster };
