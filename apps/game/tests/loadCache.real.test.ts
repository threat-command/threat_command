// The load cache on solar.io's real install (read only), through the browser's own data path: the dev data handler on a local http server, httpDirectory, the worker
// protocol, WorkerMapSource. Local only; nothing is written to the install or the repo.
//
//   GEN_ZH_DATA=... GEN_REAL_REQUIRED=1 npx vitest run apps/game/tests/loadCache.real.test.ts
//
// What it shows: a warm load (importer never started) hands the game byte-for-byte what a cold and an uncached load hand it, and the sim reaches the same world hash at
// tick 300 from all three.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { PackSource } from '@threat-command/packs';
import { createCachedBackend } from '@threat-command/client/cache/cachedBackend';
import { MemoryCacheStore } from '@threat-command/client/cache/store';
import { createDataHandler } from '@threat-command/client/dev/devDataPlugin';
import { WorkerMapSource } from '@threat-command/client/data/mapSource';
import type { LoadedMap } from '@threat-command/client/data/mapSource';
import { createImporterBackend } from '@threat-command/client/worker/backend';
import type { ImportBackend } from '@threat-command/client/worker/backend';
import { WorkerClient } from '@threat-command/client/worker/client';
import type { WorkerLike } from '@threat-command/client/worker/client';
import { serve } from '@threat-command/client/worker/importWorker';
import type { DirectoryInput, FromWorker, ToWorker } from '@threat-command/client/worker/protocol';
import { defaultSetup, requestOf } from '@threat-command/client/ui/skirmishSetup';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { factionRowsOf, sideTable } from '@threat-command/client/content/sides';
import { stockContent } from '../../../packages/client/tests/ui/sides';
import { BASE, ZH, defineRealGuard, describeReal } from '../../../packages/importer/tests/realdata/env';
import { buildRulesWith } from '../src/data/rulesWorker';
import { mapPackInputOf } from '../src/data/mapInput';
import { SimHost } from '../src/sim/simHost';
import type { SimSetup } from '../src/sim/protocol';

defineRealGuard();

const VERSION = { version: 'real-test-build' };
let server: http.Server;
let zh: DirectoryInput;
let base: DirectoryInput | null;

beforeAll(async () => {
  if (!ZH) return;
  const handler = createDataHandler({ zh: ZH, base: BASE ?? null });
  server = http.createServer((req, res) => { void handler(req, res, () => { res.statusCode = 404; res.end(); }); });
  server.keepAliveTimeout = 120_000; // fetch reuses connections; the default 5 s closes one under a long conversion
  server.headersTimeout = 125_000;
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/__gen/data/`;
  zh = { kind: 'http', baseUrl: `${root}zh/` };
  base = { kind: 'http', baseUrl: `${root}base/` };
});
afterAll(async () => {
  if (server) await new Promise<void>((r) => server.close(() => r()));
});

function channel(backend: ImportBackend): WorkerClient {
  let toWorker: ((ev: { data: ToWorker }) => void) | null = null;
  let toMain: ((ev: { data: FromWorker }) => void) | null = null;
  const worker: WorkerLike = {
    postMessage(m) { queueMicrotask(() => toWorker?.({ data: m })); },
    addEventListener(type: 'message' | 'error', l: never) { if (type === 'message') toMain = l; },
    terminate() {},
  };
  serve({
    postMessage(m: FromWorker) { queueMicrotask(() => toMain?.({ data: structuredClone(m) })); },
    addEventListener(_t: 'message', l: (ev: { data: ToWorker }) => void) { toWorker = l; },
  }, backend);
  return new WorkerClient(worker);
}

interface Rig { backend: ImportBackend; opens: () => number }
function cachedRig(store: MemoryCacheStore): Rig {
  let opens = 0;
  const backend = createCachedBackend({
    makeInner: (complete) => {
      const inner = createImporterBackend(undefined, { complete });
      return { ...inner, open: async (...a: Parameters<ImportBackend['open']>) => { opens++; return inner.open(...a); } };
    },
    openStore: async () => store,
  });
  return { backend, opens: () => opens };
}

/** What the game does for a map: open, list, load (objects included). */
async function loadMap(backend: ImportBackend, id: string, cache: boolean): Promise<{ loaded: LoadedMap; skin: MemoryPackSource }> {
  const client = channel(backend);
  await client.open(zh, base, 'stock', undefined, cache ? VERSION : undefined);
  const skin = new MemoryPackSource();
  const source = new WorkerMapSource('real', client, skin);
  await source.maps();
  return { loaded: await source.load(id), skin };
}

async function packFiles(pack: PackSource): Promise<Map<string, Uint8Array>> {
  const paths = (pack as MemoryPackSource).paths();
  const out = new Map<string, Uint8Array>();
  for (const p of paths) out.set(p, await pack.read(p));
  return out;
}

function sameFiles(a: Map<string, Uint8Array>, b: Map<string, Uint8Array>, what: string): void {
  expect([...a.keys()], `${what}: file list`).toEqual([...b.keys()]);
  for (const [k, v] of a) {
    const w = b.get(k) as Uint8Array;
    // a count first so a mismatch does not print megabytes
    expect(v.byteLength, `${what}: ${k} length`).toBe(w.byteLength);
    expect(Buffer.compare(v, w), `${what}: ${k} bytes`).toBe(0);
  }
}

/** Starts a skirmish on the map as `App.beginSkirmish` does (human USA on autopilot easy against one easy AI) and returns the sim's world hash at tick 300. */
function hashAt300(rules: Record<string, { entries: unknown[] }>, map: Awaited<ReturnType<typeof mapPackInputOf>>, seed: number): string {
  // the page configures the offered sides from the loaded ruleset's factions before the setup exists (App.loadRules); `requestOf` resolves a side through them
  configureSides(sideTable(stockContent().sides, factionRowsOf((rules['factions']?.entries ?? []) as Parameters<typeof factionRowsOf>[0])));
  const model = defaultSetup('zh.tournament-desert', 2);
  const request = requestOf(model);
  const human = request.slots[0]!;
  const setup: SimSetup = {
    kind: 'rules', seed, files: rules, spawns: [], map,
    skirmish: {
      faction: human.faction, start: human.start, opponent: { kind: 'none' }, startingCash: request.startingCash,
      slots: request.slots.map((s) => ({ kind: s.kind, difficulty: s.difficulty, faction: s.faction, color: s.color, start: s.start })),
      autopilot: 'easy',
    },
  };
  const posted: { t: string; tick?: number; hash?: string | null }[] = [];
  const host = new SimHost({ now: () => 0 }, (m) => { posted.push(m as { t: string; tick?: number; hash?: string | null }); });
  host.handle({ t: 'init', setup });
  const error = posted.find((m) => m.t === 'error');
  if (error) throw new Error(`sim init failed: ${JSON.stringify(error)}`);
  while (host.tick < 300) host.stepOnce();
  const snap = posted.find((m) => m.t === 'tick' && m.tick === 300);
  if (!snap || typeof snap.hash !== 'string') throw new Error('no world hash at tick 300');
  return snap.hash;
}

describeReal('load cache on the real install', () => {
  it('Tournament Desert: cold, warm and uncached loads are the same bytes, the warm load never starts the importer, and the sim hash at tick 300 is equal', async () => {
    const store = new MemoryCacheStore();
    const rulesReq = { t: 'rules' as const, zh, base, profile: 'stock' as const, cache: VERSION };

    // cold: everything is imported and stored
    const cold = cachedRig(store);
    const coldRules = await buildRulesWith(rulesReq, async () => store);
    const coldMap = await loadMap(cold.backend, 'zh.tournament-desert', true);
    expect(cold.opens()).toBe(1);
    expect(store.data.size).toBeGreaterThan(10);

    // warm: a new page against the same store
    const warm = cachedRig(store);
    const warmRules = await buildRulesWith(rulesReq, async () => store);
    const warmMap = await loadMap(warm.backend, 'zh.tournament-desert', true);
    expect(warm.opens()).toBe(0);

    // uncached: the importer as it was before the cache
    const plainRules = await buildRulesWith({ ...rulesReq, cache: undefined }, async () => null);
    const plainMap = await loadMap(createImporterBackend(), 'zh.tournament-desert', false);

    // the rules: identical documents
    expect(Object.keys(warmRules.files).sort()).toEqual(Object.keys(coldRules.files).sort());
    expect(Object.keys(coldRules.files).length).toBeGreaterThan(5);
    expect(warmRules.files).toEqual(coldRules.files);
    expect(coldRules.files).toEqual(plainRules.files);
    expect(warmRules.ui).not.toBeNull();
    expect(warmRules.ui?.cameos).toEqual(plainRules.ui?.cameos);
    expect(Object.keys(warmRules.ui?.atlases ?? {}).sort()).toEqual(Object.keys(plainRules.ui?.atlases ?? {}).sort());
    for (const [k, v] of Object.entries(warmRules.ui?.atlases ?? {})) expect(Buffer.compare(v, (plainRules.ui?.atlases ?? {})[k] as Uint8Array), `atlas ${k}`).toBe(0);

    // the map: every file of the map pack and of the skin pack (terrain, objects, models, textures), byte for byte
    expect(warmMap.loaded.map).toEqual(plainMap.loaded.map);
    expect(warmMap.loaded.look).toEqual(plainMap.loaded.look);
    const plainMapFiles = await packFiles(plainMap.loaded.mapPack);
    const plainSkinFiles = await packFiles(plainMap.skin);
    expect(plainMapFiles.size).toBeGreaterThan(5);
    expect(plainSkinFiles.size).toBeGreaterThan(40);
    for (const [name, run] of [['cold', coldMap], ['warm', warmMap]] as const) {
      sameFiles(await packFiles(run.loaded.mapPack), plainMapFiles, `${name} map pack`);
      sameFiles(await packFiles(run.skin), plainSkinFiles, `${name} skin pack`);
      expect(run.loaded.diagnostics).toEqual(plainMap.loaded.diagnostics);
    }

    // the sim: the same hash at tick 300 from all three, and a different seed gives a different one (so the hash can tell)
    const hashOf = async (rules: typeof coldRules, run: { loaded: LoadedMap }, seed: number): Promise<string> => hashAt300(rules.files, await mapPackInputOf(run.loaded), seed);
    const coldHash = await hashOf(coldRules, coldMap, 1);
    const warmHash = await hashOf(warmRules, warmMap, 1);
    const plainHash = await hashOf(plainRules, plainMap, 1);
    console.log(`[load-cache] tick-300 world hash: cold ${coldHash} warm ${warmHash} uncached ${plainHash}`);
    expect(coldHash).toMatch(/^[0-9a-f]{8}$/);
    expect(warmHash).toBe(plainHash);
    expect(coldHash).toBe(plainHash);
    expect(await hashOf(plainRules, plainMap, 2)).not.toBe(plainHash);
  }, 600_000);
});
