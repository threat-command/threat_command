// A live world of `fixture:skirmish` with WP-A's additions (tests/fixtures/skirmishA.ts) for the skirmish AI tests: the same map, content and engine parts the scenario CLI builds
// for `"pack": "fixture:skirmish"`, with the real controller factory. Players default to a human USA (1) and a computer China (2) of the fuller AI plan.

import type { Controller, PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim } from '../../src';
import { skirmishMap, skirmishRoster } from '../fixtures/skirmish';
import { skirmishParts, skirmishRuleset } from '../fixtures/skirmishEngine';

export interface AiWorldOptions {
  seed?: number;
  /** Players; the default is a human fx.AiUsa (1) and a computer fx.AiChina (2), 5,000 money each. */
  players?: readonly PlayerSetup[];
  roster?: { objects: readonly string[]; upgrades: readonly string[] };
  /** Wrap the controllers' world view in the throwing proxy (the purity test). */
  guard?: boolean;
  /** Build controllers for the computer players with a plan (default true). */
  controllers?: boolean;
  /** Replaces `compileContent`'s input (a test plan). */
  patch?: (ruleset: ReturnType<typeof skirmishRuleset>) => ReturnType<typeof skirmishRuleset>;
}

export interface AiWorld {
  world: World;
  controllers: Controller[];
  events: SimEvent[];
  create(template: string, owner: number, x: number, y: number): SimObject;
  step(n?: number): void;
  /** Events of a type since the start, optionally restricted by fields. */
  of<T extends SimEvent['type']>(type: T, where?: Partial<Extract<SimEvent, { type: T }>>): Extract<SimEvent, { type: T }>[];
}

export const DEFAULT_PLAYERS: readonly PlayerSetup[] = [
  { index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.AiChina', color: 2, money: 5000, type: 'computer', difficulty: 'normal' },
];

export function aiWorld(opts: AiWorldOptions = {}): AiWorld {
  const ruleset = opts.patch === undefined ? skirmishRuleset() : opts.patch(skirmishRuleset());
  const content = compileContent({ ...ruleset, ...(opts.roster === undefined ? {} : { roster: opts.roster }) });
  const map = skirmishMap();
  const parts = skirmishParts(map, content);
  const players = opts.players ?? DEFAULT_PLAYERS;
  const world = createSim({
    seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true,
    ...(opts.guard === true ? { guardControllers: true } : {}),
  });
  parts.bind?.(world);
  const controllers: Controller[] = [];
  if (opts.controllers !== false) {
    for (const p of players) {
      if (p.type !== 'computer') continue;
      const c = parts.controllers?.(p.index, { difficulty: p.difficulty ?? 'normal' }, world) ?? null;
      if (c !== null) {
        world.addController(c);
        controllers.push(c);
      }
    }
  }
  const events: SimEvent[] = [];
  return {
    world,
    controllers,
    events,
    create: (template, owner, x, y) => {
      const o = world.create(template, owner, { x, y, z: 0 }, 0);
      world.buildComplete(o);
      return o;
    },
    step(n = 1) {
      for (let i = 0; i < n; i++) events.push(...world.step().events);
    },
    of(type, where) {
      return events.filter((e): e is Extract<SimEvent, { type: typeof type }> => e.type === type && (where === undefined || Object.entries(where).every(([k, v]) => (e as Record<string, unknown>)[k] === v)));
    },
  };
}

export { skirmishRoster };
