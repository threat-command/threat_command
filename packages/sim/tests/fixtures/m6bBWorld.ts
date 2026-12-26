// WP-B's live world of `fixture:m6b`: `m6bWorld` with a choice of map (a pool for the floating boat, a plain plane otherwise). Same players and parts as `m6bWorld.ts`.
import type { MapSource, PlayerSetup } from '../../src';
import { compileContent, createSim, flat } from '../../src';
import { pool } from '../../src/map/synthetic';
import type { M6bWorld } from './m6bWorld';
import { m6bParts, m6bRuleset } from './m6bEngine';

export interface M6bBWorldOptions {
  map?: MapSource;
  seed?: number;
  players?: readonly PlayerSetup[];
}

export function m6bBWorld(opts: M6bBWorldOptions = {}): M6bWorld {
  const content = compileContent(m6bRuleset());
  const map = opts.map ?? flat(120, 120);
  const parts = m6bParts(map, content);
  const players: readonly PlayerSetup[] = opts.players ?? [
    { index: 1, faction: 'fx.FactionUsa', color: 1, money: 5000, rank: 1, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'fx.FactionChina', color: 2, money: 5000 },
  ];
  const world = createSim({ seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  return {
    world,
    spawn(template, owner, x, y) {
      const o = world.create(template, owner, { x, y, z: 0 }, 0);
      world.buildComplete(o);
      return o;
    },
    step(n = 1) {
      const out = [];
      for (let i = 0; i < n; i++) out.push(...world.step().events);
      return out;
    },
  };
}

/** A 120 x 120 plane with a lake over the left half: surface at z = 5, ground at 0. */
export const lakeMap = (): MapSource => pool({ cells: [120, 120], base: 0, polygon: [[0, 0], [600, 0], [600, 1200], [0, 1200]], height: 5 });
