// A live world of `fixture:skirmish` WITH the work packages' templates (skirmishEngine's `skirmishRuleset` applies extendWithA..D) for the WP-C ground-module tests:
// player 1 is a human, player 2 a computer player without a controller, enemies of each other, on the fixture's 120 x 120-cell flat map with the real engine parts.
import type { PlayerSetup, SimObject, World } from '../../src';
import { compileContent, createSim } from '../../src';
import { skirmishMap } from './skirmish';
import { skirmishParts, skirmishRuleset } from './skirmishEngine';

export interface C6World {
  world: World;
  /** A complete object (`create` then `buildComplete`). */
  make(template: string, owner: number, x: number, y: number, yaw?: number): SimObject;
  step(n?: number): void;
  hp(o: SimObject): number;
  hit(o: SimObject, amount: number, damageType: string): void;
}

export interface C6Options {
  seed?: number;
  players?: readonly PlayerSetup[];
}

export function c6World(opts: C6Options = {}): C6World {
  const content = compileContent(skirmishRuleset());
  const map = skirmishMap();
  const parts = skirmishParts(map, content);
  const players: readonly PlayerSetup[] = opts.players ?? [
    { index: 1, faction: 'fx.FactionUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'fx.FactionChina', color: 2, money: 5000, type: 'computer', difficulty: 'normal' },
  ];
  const world = createSim({ seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  return {
    world,
    make(template, owner, x, y, yaw = 0) {
      const o = world.create(template, owner, { x, y, z: 0 }, yaw);
      world.buildComplete(o);
      return o;
    },
    step(n = 1) {
      for (let i = 0; i < n; i++) world.step();
    },
    hp: (o) => o.slots.body!.health,
    hit(o, amount, damageType) {
      world.damage(o.id, { source: null, sourcePlayer: null, damageType, deathType: 'normal', amount, weapon: null });
    },
  };
}
