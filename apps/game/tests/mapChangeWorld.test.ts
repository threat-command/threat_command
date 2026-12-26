// Leaving a match for the main menu (12/23): the menu's backdrop showed the last map's haul trucks as two yellow boxes. The finished world stayed in the client, so every frame handed
// its destructible objects to the backdrop's prop layer, which had no art loaded for them. The real worker host, encoder and client; the App's own methods on a stand-in host.
import { describe, expect, it, vi } from 'vitest';
import { skirmishParts, skirmishRuleset } from '../../../packages/sim/tests/fixtures/skirmishEngine';
import { App } from '../src/app';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import type { FromSim, ToSim } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

// the backdrop makes a terrain from its map pack before it loads it; this test has no map pack (the fixture match has no map either)
vi.mock('@threat-command/sim', async (orig) => ({ ...(await orig<typeof import('@threat-command/sim')>()), fromMapPack: () => null, createTerrain: () => null }));

const SPAWNS = [{ template: 'fx.Scout', owner: 1, x: 500, y: 500, yawDeg: 0 }, { template: 'fx.Hq', owner: 1, x: 300, y: 300, yawDeg: 0 }];

async function match() {
  let client!: SimClient;
  const host: SimHost = new SimHost({ fixture: { ruleset: skirmishRuleset, parts: skirmishParts }, now: () => 0 }, (m: FromSim, transfer) => client.onMessage(structuredClone(m, transfer ? { transfer } : undefined) as FromSim));
  const worker: WorkerLike = { postMessage: (m: ToSim) => host.handle(structuredClone(m)), addEventListener: () => undefined, terminate: () => undefined };
  client = new SimClient(worker, () => 0);
  const start = async (): Promise<void> => { await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS }); host.stepOnce(); };
  await start();
  return { host, client, start };
}

const templates = (client: SimClient): string[] => client.store.frame(0).map((p) => p.template).sort();

describe('the menu backdrop after a match', () => {
  it('hands the new map none of the finished match\'s objects, during the load or after a late tick', async () => {
    const { host, client, start } = await match();
    expect(templates(client)).toEqual(['fx.Hq', 'fx.Scout']);

    const duringLoad: string[][] = [];
    const stop = new Error('the map is on screen; the rest of the backdrop is not under test');
    const app = Object.assign(Object.create(App.prototype) as object, {
      client, clearSelection: () => undefined, dropUnits: () => undefined, rally: { set: () => undefined },
      mapLayer: { load: async () => { duringLoad.push(templates(client)); } },
      syncLookMap: () => { throw stop; },
    }) as unknown as App;
    const source = { label: 'backdrop', loadMap: async () => ({}), mapForSim: async () => ({ map: {} }) };
    await expect(app.showBackdrop(source as never, 'seed-2050')).rejects.toBe(stop);

    expect(duringLoad).toEqual([[]]);
    host.stepOnce(); // a tick the stopped worker still had on the way
    expect(templates(client)).toEqual([]);

    await start(); // the next match is drawn as usual
    expect(templates(client)).toEqual(['fx.Hq', 'fx.Scout']);
  });
});
