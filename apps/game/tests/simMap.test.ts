// A stock map in the sim worker (Milestone 4 gate): the host builds its world from the map pack's data with `fromMapPack`, so
// units stand on the terrain and path around its cliffs. The map here is hand-made in the pack's layout (heights and cliffs as
// north-first grey bytes), so the test needs no game data; the real-map check is the scenario and the browser walkthrough.
import { describe, expect, it } from 'vitest';
import type { MapPackInput } from '@threat-command/sim';
import { miniParts, miniRuleset } from '../../../packages/sim/tests/fixtures/miniEngine';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import type { FromSim, ToSim } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

// 60 x 40 samples of 10 units, no border. The south-east quadrant (x >= 300, y < 200) is a plateau 10 high (16 steps of
// 0.625). A cliff line runs up column x = 300 from the south edge to y = 310; the way round it is the gap to the north.
const SX = 60, SY = 40;
const PLATEAU = (i: number, j: number): boolean => i >= 30 && j < 20;
const CLIFF = (i: number, j: number): boolean => i === 30 && j <= 31;

function stockInput(): MapPackInput {
  const heights = new Uint8Array(SX * SY);
  const cliffs = new Uint8Array(SX * SY);
  for (let j = 0; j < SY; j++) for (let i = 0; i < SX; i++) {
    const at = (SY - 1 - j) * SX + i; // image rows run north to south
    heights[at] = PLATEAU(i, j) ? 16 : 0;
    cliffs[at] = CLIFF(i, j) ? 255 : 0;
  }
  return {
    map: {
      id: 'zh.test-plateau', grid: { samplesX: SX, samplesY: SY, border: 0 }, boundaries: [[SX - 1, SY - 1]], players: [{ name: '' }, { name: 'Player_1' }, { name: 'Player_2' }],
      teams: [], startPositions: [[60, 60, 0], [540, 60, 0]], waypoints: [], objects: [], waterAreas: [],
    },
    heights, cliffs,
  };
}

function wire() {
  let client!: SimClient;
  const host: SimHost = new SimHost({ fixture: { ruleset: miniRuleset, parts: miniParts }, debugCommands: true, now: () => 0 }, (m: FromSim, transfer) => {
    client.onMessage(structuredClone(m, transfer ? { transfer } : undefined) as FromSim);
  });
  const worker: WorkerLike = { postMessage: (m: ToSim) => host.handle(structuredClone(m)), addEventListener: () => undefined, terminate: () => undefined };
  client = new SimClient(worker, () => 0);
  return { host, client };
}

describe('SimHost on a stock map', () => {
  it('sizes the world from the map and puts units on the terrain height', async () => {
    const { host, client } = wire();
    const ready = await client.init({
      kind: 'fixture', seed: 1, map: stockInput(),
      spawns: [
        { template: 'fx.Crusader', owner: 1, x: 100, y: 100, yawDeg: 0 }, // west of the wall: ground level
        { template: 'fx.Crusader', owner: 1, x: 500, y: 100, yawDeg: 0 }, // on the plateau
        { template: 'fx.Overlord', owner: 2, x: 500, y: 300, yawDeg: 0 }, // north of the plateau's edge: ground level
      ],
    });
    expect(ready.map).toEqual({ width: 590, height: 390 });
    client.command({ type: 'debug.reveal', player: 1, to: 1 }); // the enemy is in the dark otherwise (Milestone 6)
    host.stepOnce();
    const z = [...client.store.cur.values()].map((p) => p.z);
    expect(z[0]).toBe(0);
    expect(z[1]).toBeCloseTo(10, 9);
    expect(z[2]).toBe(0);
  });

  it('paths around the map\'s cliff line, through the gap in the north, and arrives', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, map: stockInput(), spawns: [{ template: 'fx.Crusader', owner: 1, x: 100, y: 100, yawDeg: 0 }] });
    client.command({ type: 'move', player: 1, objects: [1], to: { x: 500, y: 100 } });
    let maxY = 0;
    let crossedWall = false;
    for (let t = 0; t < 1500; t++) {
      host.stepOnce();
      const p = client.store.cur.get(1)!;
      maxY = Math.max(maxY, p.y);
      // the wall column is x in [295, 305] up to y = 310: no tick may have the unit inside it
      if (p.x > 295 && p.x < 305 && p.y < 310) crossedWall = true;
    }
    const p = client.store.cur.get(1)!;
    expect(crossedWall).toBe(false);
    expect(maxY).toBeGreaterThan(310);
    expect(Math.hypot(p.x - 500, p.y - 100)).toBeLessThan(40);
    expect(p.z).toBeCloseTo(10, 6); // it ends up on the plateau, at plateau height
  });

  it('without a map the world is the flat 160 x 100 cell plain', async () => {
    const { client } = wire();
    const ready = await client.init({ kind: 'fixture', seed: 1, spawns: [{ template: 'fx.Crusader', owner: 1, x: 100, y: 100, yawDeg: 0 }] });
    expect(ready.map).toEqual({ width: 1600, height: 1000 });
  });

  it('a spawn with `guard` holds its post: it fires on a unit in range instead of idling', async () => {
    const { host, client } = wire();
    await client.init({
      kind: 'fixture', seed: 1,
      spawns: [{ template: 'fx.Overlord', owner: 2, x: 400, y: 300, yawDeg: 0, guard: true }, { template: 'fx.Crusader', owner: 1, x: 520, y: 300, yawDeg: 180 }],
    });
    const ai = (): string => host.currentWorld!.get(1)!.slots.ai?.stateName() ?? '';
    host.stepOnce();
    expect(ai()).toMatch(/guard/i);
  });
});
