// A world on `fixture:bridge` and the real engine parts, with a few helpers (placing, running ticks, reading events). Synthetic only.

import type { MapSource, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, realParts } from '../../src';
import { bridgeRuleset } from './bridgeEngine';

export const content = compileContent(bridgeRuleset());

export interface BridgeWorldOptions {
  map: MapSource;
  seed?: number;
}

export interface BridgeWorld {
  world: World;
  events: SimEvent[];
  run(n: number, each?: (tick: number) => void): void;
  place(template: string, owner: number, x: number, y: number, yawDeg?: number): SimObject;
  of<T extends SimEvent['type']>(type: T): Extract<SimEvent, { type: T }>[];
}

export function bridgeWorld(opts: BridgeWorldOptions): BridgeWorld {
  const parts = realParts(opts.map, content);
  const world = createSim({
    seed: opts.seed ?? 7,
    content: parts.content ?? content,
    map: opts.map,
    players: [
      { index: 1, faction: 'fx.FactionUsa', color: 1, money: 10000, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'fx.FactionChina', color: 2, money: 10000, relations: [{ with: 1, relation: 'enemies' }] },
    ],
    factories: parts.factories,
    services: parts.services,
    debugCommands: true,
  });
  parts.bind?.(world);
  for (const p of [1, 2]) world.vision.revealAll(p, true);
  const events: SimEvent[] = [];
  return {
    world,
    events,
    run(n, each) {
      for (let i = 0; i < n; i++) {
        const r = world.step();
        events.push(...r.events);
        each?.(world.tick);
      }
    },
    place(template, owner, x, y, yawDeg = 0) {
      const obj = world.create(template, owner, { x, y, z: world.services.terrain.heightAt(x, y) }, (yawDeg * Math.PI) / 180);
      world.buildComplete(obj);
      return obj;
    },
    of: (type) => events.filter((e): e is Extract<SimEvent, { type: typeof type }> => e.type === type),
  };
}
