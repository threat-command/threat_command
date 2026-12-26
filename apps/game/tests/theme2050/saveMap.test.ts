// The player's load path for a save's map: the shell's `launch` takes its map from `launchMap` (apps/game/src/ui/theme2050/maps.ts), here driven through the page's own map client
// and the real map worker module (generateWorker.ts) in place of a browser Worker. Only message delivery is simulated; generation and compilation are real.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseSave } from '@threat-command/client/save/format';
import type { RoadTypesV0 } from '@threat-command/packs';
import type { MapRequest, MapResponse } from '../../src/maps/protocol';

const sent: MapRequest[] = [];
// the map worker module, run in this thread: `self` is the worker's global, `Worker` the page's handle on it
const worker = vi.hoisted(() => ({ onmessage: null as ((e: { data: MapRequest }) => void) | null, reply: null as ((m: MapResponse) => void) | null }));
vi.stubGlobal('self', { set onmessage(f: (e: { data: MapRequest }) => void) { worker.onmessage = f; }, postMessage: (m: MapResponse) => worker.reply?.(m) });
vi.stubGlobal('Worker', class {
  onmessage: ((e: { data: MapResponse }) => void) | null = null;
  onerror: unknown = null;
  postMessage(req: MapRequest): void { sent.push(req); worker.reply = (m) => this.onmessage?.({ data: m }); worker.onmessage?.({ data: structuredClone(req) }); }
  terminate(): void { /* nothing */ }
});
await import('../../src/maps/generateWorker');

const { REPO } = await import('../../../../scripts/testSaves/lib');
const { WORLD_ROAD_TYPES, compileSourceInWorker } = await import('../../src/maps/client');
const { pageMapServices } = await import('../../src/ui/theme2050/mapServices');
const { PALETTE_2050, keptMapSource, launchMap } = await import('../../src/ui/theme2050/maps');
const { settingsOf } = await import('../../src/editor/ui/generate');
const { unpackMapSource } = await import('../../src/save/mapSource');
import type { Setup2050 } from '../../src/ui/theme2050/setupModel';

const services = pageMapServices();
const read = (id: string) => {
  const save = parseSave(JSON.parse(readFileSync(`${REPO}content/test-saves/${id}.tcsave`, 'utf8')));
  const { setup } = save.start as unknown as { setup: Setup2050 };
  return { pick: setup.map, load: { start: save.start, logicHash: save.meta.map.logicHash } };
};

describe('the player load path plays the map a save kept', () => {
  it('the page worker compiles with the road types of content/packs/u2050-world/roads.json, as the test-save harness does', () => {
    const file = JSON.parse(readFileSync(`${REPO}content/packs/u2050-world/roads.json`, 'utf8')) as RoadTypesV0;
    expect(WORLD_ROAD_TYPES).toEqual(file);
    expect(Object.keys(file).length).toBeGreaterThan(0);
  });

  it('keeps a current hash match without requesting the old version', async () => {
    const { pick, load } = read('argent-1v1-hard-mid');
    sent.length = 0;
    const result = await launchMap(services, pick, settingsOf, null, load);
    expect(result.logicHash).toBe('47718d3e254fb2910d48f04d9483a7a11ec999e45c2d78512133478f309dde3d');
    expect(sent.map((req) => [req.kind, 'version' in req ? req.version : undefined])).toEqual([['generate', undefined]]);
  }, 30_000);

  it('recovers the Kiln save through the page worker without changing the new-game map or ID', async () => {
    const { pick, load: recorded } = read('kiln-1v1-normal-late');
    const id = 'u2050.seed-1102-a5537ce3';
    // The save was re-recorded for the Kiln generals on the 1.10.0 map (hash 5e0a7cef861a...), so it no longer carries the
    // 1.9.0 map; this test stands in for an older save by naming that map's hash, which the 1.9.0 generator still reproduces.
    const load = { ...recorded, logicHash: 'fc9d74338228f69b45eb988c2a37f5ab127748f39cd8b97152bcee8b08ef9c1e' };
    const current = await launchMap(services, pick, settingsOf, null);
    const savedHash = 'fc9d74338228f69b45eb988c2a37f5ab127748f39cd8b97152bcee8b08ef9c1e';
    expect(current.id).toBe(id);
    expect(current.logicHash).not.toBe(savedHash);
    const source = JSON.parse(new TextDecoder().decode(current.source?.['map.json']));
    expect(source.meta.lineage.generator.version).toBe('1.12.0');
    sent.length = 0;
    const result = await launchMap(services, pick, settingsOf, null, load);
    expect({ id: result.id, logicHash: result.logicHash }).toEqual({ id, logicHash: savedHash });
    expect(sent.map((req) => [req.kind, 'version' in req ? req.version : undefined])).toEqual([['generate', undefined], ['generate', '1.11.0'], ['generate', '1.10.0'], ['generate', '1.9.0']]);

    const kept = await keptMapSource(result);
    if (kept === null) throw new Error('the worker did not keep the map source');
    const embedded = { ...load, start: { ...load.start, mapSource: kept } };
    sent.length = 0;
    expect(await launchMap(services, pick, settingsOf, result, embedded)).toBe(result);
    expect(sent).toEqual([]);
    const loaded = await launchMap(services, pick, settingsOf, null, embedded);
    expect(sent.map((req) => req.kind)).toEqual(['source']);
    expect(loaded).toMatchObject({ id, logicHash: savedHash, heights: result.heights });
    const again = await keptMapSource(loaded);
    if (again === null) throw new Error('the saved map source was lost on load');
    expect((await compileSourceInWorker(await unpackMapSource(again), PALETTE_2050)).logicHash).toBe(savedHash);
  }, 60_000);
});
