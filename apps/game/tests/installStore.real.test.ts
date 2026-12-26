// The full install on solar.io's real install (read only), written to a scratch folder, and played back from the store: docs/plans/two-paths.md gate TP2 (1) and the test it names,
// `installAll.real.test.ts` ("play from the store equals play from the importer"). Local only; nothing is written to the install or the repo.
//
//   GEN_ZH_DATA=... GEN_REAL_REQUIRED=1 npx vitest run apps/game/tests/installStore.real.test.ts
//
// What it shows: the stored install hands the game the same ruleset, units, map, audio catalogue, look documents and files as the importer does (PNG compared by pixels,
// everything else by bytes), an interrupted install resumes to the same tree, and the sim reaches the same world hash at tick 300.
import http from 'node:http';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodePng } from '@threat-command/formats';
import { MemoryPackSource } from '@threat-command/packs';
import { SKIN_DOCS, SKIN_DOC_IDS } from '@threat-command/importer';
import { createDataHandler } from '@threat-command/client/dev/devDataPlugin';
import { directoryFromInput } from '@threat-command/client/data/directory';
import type { DirectoryInput } from '@threat-command/client/data/directory';
import { WorkerMapSource } from '@threat-command/client/data/mapSource';
import { createImporterBackend } from '@threat-command/client/worker/backend';
import type { ImportBackend } from '@threat-command/client/worker/backend';
import { WorkerClient } from '@threat-command/client/worker/client';
import type { WorkerLike } from '@threat-command/client/worker/client';
import { serve } from '@threat-command/client/worker/importWorker';
import type { FromWorker, ToWorker } from '@threat-command/client/worker/protocol';
import { InstallAborted, installAll } from '@threat-command/client/install/installAll';
import { StoreContent, SKIN_DOC_PATHS } from '@threat-command/client/store/storeData';
import { walk } from '@threat-command/client/store/contentStore';
import { findInstall } from '@threat-command/client/store/library';
import { updateLibrary } from '@threat-command/client/store/library';
import { defaultSetup, requestOf } from '@threat-command/client/ui/skirmishSetup';
import { NodeFsStore } from '../../../packages/client/tests/helpers/nodeFsStore';
import { useStockSides } from '../../../packages/client/tests/ui/sides';
import { BASE, ZH, defineRealGuard, describeReal } from '../../../packages/importer/tests/realdata/env';
import { buildRulesWith } from '../src/data/rulesWorker';
import { mapPackInputOf } from '../src/data/mapInput';
import { SimHost } from '../src/sim/simHost';
import type { SimSetup } from '../src/sim/protocol';
import { IMPORTER_VERSION } from '@threat-command/importer';

defineRealGuard();

const MAP = 'zh.tournament-desert';
const LAYOUT = { rules: 'zh-rules', maps: 'zh-maps', skin: 'zh-skin' } as const;
const scratch = join(process.env.GEN_TEST_SCRATCH ?? tmpdir(), `gen-install-real-${process.pid}`);
let server: http.Server;
let zh: DirectoryInput;
let base: DirectoryInput;
let store: NodeFsStore;
let content: StoreContent;
let manifest: Awaited<ReturnType<typeof installAll>>;
const log: string[] = [];

beforeAll(async () => {
  if (!ZH) return;
  useStockSides();
  const handler = createDataHandler({ zh: ZH, base: BASE ?? null });
  server = http.createServer((req, res) => { void handler(req, res, () => { res.statusCode = 404; res.end(); }); });
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/__gen/data/`;
  zh = { kind: 'http', baseUrl: `${root}zh/` };
  base = { kind: 'http', baseUrl: `${root}base/` };
  mkdirSync(scratch, { recursive: true });
  store = new NodeFsStore(join(scratch, 'one'));
  const t0 = Date.now();
  manifest = await installAll({
    zh: directoryFromInput(zh), base: directoryFromInput(base), store, installId: 'real1', layout: LAYOUT,
    progress: (phase, done, total) => { if (done === total && !log.includes(phase)) log.push(phase); },
  });
  console.log(`[install] full install ${((Date.now() - t0) / 1000).toFixed(1)} s, ${manifest.files} files, ${(manifest.bytes / 1e6).toFixed(0)} MB; phases ${log.join(', ')}`);
  await updateLibrary(store, (lib) => { lib.games.zh = { current: 'real1' }; });
  content = new StoreContent(store, 'zh/real1/', 'stored install', LAYOUT);
}, 1_800_000);
afterAll(async () => {
  if (server) await new Promise<void>((r) => server.close(() => r()));
  rmSync(scratch, { recursive: true, force: true });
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

/** Equal bytes; a PNG is equal when its decoded pixels are (the store recompresses, so the compressed bytes differ). */
async function sameFile(a: Uint8Array, b: Uint8Array, what: string): Promise<void> {
  if (Buffer.compare(a, b) === 0) return;
  expect(what.endsWith('.png'), `${what}: bytes differ and it is not a PNG`).toBe(true);
  const x = await decodePng(a);
  const y = await decodePng(b);
  expect([x.width, x.height, x.channels], `${what}: PNG shape`).toEqual([y.width, y.height, y.channels]);
  const raw = (d: ArrayBufferView): Buffer => Buffer.from(d.buffer, d.byteOffset, d.byteLength);
  expect(raw(x.data).equals(raw(y.data)), `${what}: PNG pixels`).toBe(true);
}

function hashAt300(rules: Record<string, { entries: unknown[] }>, map: Awaited<ReturnType<typeof mapPackInputOf>>, seed: number): string {
  const model = defaultSetup(MAP, 2);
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

describeReal('the stored install equals the importer', () => {
  it('writes a complete, current install and the library points at it', async () => {
    expect(manifest.complete).toBe(true);
    expect(manifest.importerVersion).toBe(IMPORTER_VERSION);
    expect(manifest.files).toBeGreaterThan(10_000);
    const found = await findInstall(store, 'zh', { importerVersion: IMPORTER_VERSION });
    expect(found?.status).toEqual({ kind: 'current' });
    // no progress file is left behind
    expect(await store.size('zh/real1/_progress.json')).toBeNull();
  });

  it('the ruleset and the skin UI documents are the importer\'s', async () => {
    const plain = await buildRulesWith({ t: 'rules', zh, base, profile: 'stock' }, async () => null);
    const stored = await content.rules();
    expect(Object.keys(stored.files).sort()).toEqual(Object.keys(plain.files).sort());
    expect(Object.keys(stored.files).length).toBeGreaterThan(5);
    expect(stored.files).toEqual(plain.files);
    expect(stored.ui?.cameos).toEqual(plain.ui?.cameos);
    expect(stored.ui?.images).toEqual(plain.ui?.images);
    expect(stored.ui?.strings).toEqual(plain.ui?.strings);
    expect(Object.keys(stored.ui?.atlases ?? {}).sort()).toEqual(Object.keys(plain.ui?.atlases ?? {}).sort());
    expect(Object.keys(plain.ui?.atlases ?? {}).length).toBeGreaterThan(0);
    for (const [k, v] of Object.entries(plain.ui?.atlases ?? {})) await sameFile((stored.ui?.atlases ?? {})[k] as Uint8Array, v, `atlas ${k}.png`);
  }, 300_000);

  it('the unit list, the bindings, the map list, the audio catalogue and every look document are the importer\'s', async () => {
    const client = channel(createImporterBackend());
    await client.open(zh, base, 'stock');
    const lazy = await client.units();
    const src = await content.unitSource();
    expect(await src.units()).toEqual(lazy.units);
    expect(await content.skinPack.read('bindings.json').then((b) => JSON.parse(new TextDecoder().decode(b)))).toEqual(JSON.parse(JSON.stringify(lazy.bindings)));
    expect(await content.mapIndex()).toEqual(await client.maps());
    // JSON round trip: the stored catalogue has no negative zero (-0 prints as 0), the worker's copy has
    expect(await content.audioCatalog()).toEqual(JSON.parse(JSON.stringify(await client.audioCatalog())));

    // every document of the registry, every key of the keyed one
    expect(Object.keys(SKIN_DOC_PATHS).sort()).toEqual([...SKIN_DOC_IDS].sort());
    let docs = 0;
    for (const id of SKIN_DOC_IDS) {
      expect(SKIN_DOC_PATHS[id]!('k'), `${id} path`).toBe(SKIN_DOCS[id].pathOf('k'));
      const keys = SKIN_DOCS[id].keyed ? (await store.list('zh/real1/zh-skin/ui/layouts')).map((e) => e.name.replace(/\.json$/, '')).sort().slice(0, 12) : [undefined];
      if (SKIN_DOCS[id].keyed) expect(keys.length).toBeGreaterThan(5);
      for (const key of keys) {
        const want = await client.skinDoc(id, key);
        expect(await content.skinDoc(id, key), `${id} ${key ?? ''}`).toEqual(want === null ? null : JSON.parse(JSON.stringify(want)));
        docs++;
      }
    }
    expect(docs).toBeGreaterThan(10);

    // a few audio samples, and the files the dev path reads lazily: music and environment textures
    const events = await content.audioCatalog();
    const samplePaths = [...new Set(JSON.stringify(events).match(/audio\/sounds\/[a-z0-9_.-]+\.wav/g) ?? [])].sort().slice(0, 12);
    expect(samplePaths.length).toBeGreaterThan(5);
    for (const p of samplePaths) await sameFile((await content.audioSample(p)) as Uint8Array, (await client.audioSample(p)) as Uint8Array, p);
    const env = JSON.stringify(await content.skinDoc('environment'));
    const lazyFiles = [...new Set(env.match(/textures\/[a-z0-9_.-]+\.png/g) ?? [])];
    expect(lazyFiles.length).toBeGreaterThan(3);
    const music = (await content.skinDoc('music')) as { tracks: { file: string; missing: boolean }[] };
    const tracks = music.tracks.filter((t) => !t.missing).slice(0, 3).map((t) => `audio/music/${t.file.split('/').pop()!.toLowerCase()}`);
    expect(tracks.length).toBe(3);
    for (const p of [...lazyFiles, ...tracks]) {
      const want = await client.skinFile(p);
      expect(want, `${p} (importer)`).not.toBeNull();
      await sameFile((await content.skinFile(p)) as Uint8Array, want as Uint8Array, p);
    }
    client.dispose();
  }, 600_000);

  it('Tournament Desert: every file the importer hands the page is in the store, and the sim reaches the same hash at tick 300', async () => {
    const client = channel(createImporterBackend());
    await client.open(zh, base, 'stock');
    const skin = new MemoryPackSource();
    const lazySource = new WorkerMapSource('lazy', client, skin);
    await lazySource.maps();
    const lazy = await lazySource.load(MAP);
    const stored = await content.loadMap(MAP);
    expect(stored.map).toEqual(lazy.map);
    expect(stored.look).toEqual(lazy.look);

    const mapPaths = (lazy.mapPack as MemoryPackSource).paths();
    expect(mapPaths.length).toBeGreaterThan(4);
    for (const p of mapPaths) await sameFile(await stored.mapPack.read(p), await lazy.mapPack.read(p), `zh-maps/${p}`);
    const skinPaths = skin.paths();
    expect(skinPaths.length).toBeGreaterThan(40);
    for (const p of skinPaths) await sameFile(await stored.skinPack.read(p), await skin.read(p), `zh-skin/${p}`);

    const plainRules = await buildRulesWith({ t: 'rules', zh, base, profile: 'stock' }, async () => null);
    const storedRules = await content.rules();
    const lazyHash = hashAt300(plainRules.files, await mapPackInputOf(lazy), 1);
    const storedHash = hashAt300(storedRules.files, await mapPackInputOf(stored), 1);
    console.log(`[install] tick-300 world hash: importer ${lazyHash} store ${storedHash}`);
    expect(lazyHash).toMatch(/^[0-9a-f]{8}$/);
    expect(storedHash).toBe(lazyHash);
    expect(hashAt300(storedRules.files, await mapPackInputOf(stored), 2)).not.toBe(storedHash);
    client.dispose();
  }, 600_000);

  it('an install stopped half way resumes and ends with the same tree', async () => {
    const second = new NodeFsStore(join(scratch, 'two'));
    const signal = { aborted: false };
    let writes = 0;
    const counting = new Proxy(second, { get: (t, k, r) => (k === 'write' ? async (path: string, bytes: Uint8Array) => { if (++writes === 4000) signal.aborted = true; return t.write(path, bytes); } : Reflect.get(t, k, r)) });
    const common = { zh: directoryFromInput(zh), base: directoryFromInput(base), installId: 'real1', layout: LAYOUT };
    await expect(installAll({ ...common, store: counting, signal })).rejects.toBeInstanceOf(InstallAborted);
    const partial = await walk(second, 'zh/real1');
    expect(partial).toContain('_progress.json');
    expect(partial).not.toContain('install.json');
    expect(partial.length).toBeGreaterThan(3000);
    // the library must not point at an unfinished install
    expect(await findInstall(second, 'zh', { importerVersion: IMPORTER_VERSION })).toBeNull();

    const resumed = await installAll({ ...common, store: second });
    expect(resumed.complete).toBe(true);
    const a = (await walk(store, 'zh/real1')).filter((p) => p !== 'install.json');
    const b = (await walk(second, 'zh/real1')).filter((p) => p !== 'install.json');
    expect(b).toEqual(a);
    for (const p of a) {
      const x = (await store.read(`zh/real1/${p}`)) as Uint8Array;
      const y = (await second.read(`zh/real1/${p}`)) as Uint8Array;
      // the report is the one file that names only what a run did itself
      if (p === 'import-report.json') continue;
      expect(Buffer.compare(x, y), `${p} differs after resume`).toBe(0);
    }
  }, 1_800_000);
});
