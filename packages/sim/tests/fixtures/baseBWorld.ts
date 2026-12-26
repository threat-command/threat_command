// A world built from WP-B's `fixture:base` variant on the real engine parts (the same assembly the CLI and the game use),
// plus small helpers to place objects, run ticks and read events. Synthetic only.

import type { MapSource, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, flat, realParts } from '../../src';
import { baseRuleset } from './baseEngine';

export const content = compileContent(baseRuleset());

export interface BWorldOptions {
  map?: MapSource;
  /** Map size in 10-unit cells when no map is given (default 120 x 80 = 1200 x 800 world units). */
  cells?: [number, number];
  seed?: number;
  money?: number;
  /** Starting power of each player is built by placing plants; this only sets money. */
  moneyChina?: number;
  /** Milestone 6: leave the fog of war on. By default the map is revealed to both players (the M5 construction tests are about legality, not fog). */
  fog?: boolean;
}

export interface BWorld {
  world: World;
  events: SimEvent[];
  /** Runs `n` ticks, collecting every event. */
  run(n: number, each?: (tick: number) => void): void;
  place(template: string, owner: number, x: number, y: number, opts?: { yaw?: number; complete?: boolean; percent?: number }): SimObject;
  of<T extends SimEvent['type']>(type: T): Extract<SimEvent, { type: T }>[];
}

export function bWorld(opts: BWorldOptions = {}): BWorld {
  const map = opts.map ?? flat(opts.cells?.[0] ?? 120, opts.cells?.[1] ?? 80, 0);
  const parts = realParts(map, content);
  const world = createSim({
    seed: opts.seed ?? 7,
    content: parts.content ?? content,
    map,
    players: [
      { index: 1, faction: 'fx.FactionUsa', color: 1, money: opts.money ?? 10000, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'fx.FactionChina', color: 2, money: opts.moneyChina ?? 10000, relations: [{ with: 1, relation: 'enemies' }] },
    ],
    factories: parts.factories,
    services: parts.services,
    debugCommands: true,
  });
  parts.bind?.(world);
  if (opts.fog !== true) for (const p of [1, 2]) world.vision.revealAll(p, true);
  const events: SimEvent[] = [];
  const self: BWorld = {
    world,
    events,
    run(n, each) {
      for (let i = 0; i < n; i++) {
        const r = world.step();
        events.push(...r.events);
        each?.(world.tick);
      }
    },
    place(template, owner, x, y, o = {}) {
      const obj = world.create(template, owner, { x, y, z: 0 }, o.yaw ?? 0, o.complete === false ? { underConstruction: true } : undefined);
      if (o.complete === false) obj.constructionPercent = o.percent ?? 0;
      else world.buildComplete(obj);
      return obj;
    },
    of: (type) => events.filter((e): e is Extract<SimEvent, { type: typeof type }> => e.type === type),
  };
  return self;
}
