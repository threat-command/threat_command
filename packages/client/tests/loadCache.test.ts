// The load cache (docs/decisions.md, "Load cache") on the synthetic install: a cached load answers like an uncached one, a warm load never starts the importer,
// and a change of importer build, install fingerprint or profile forces a re-import.
import { describe, expect, it } from 'vitest';
import { installTree } from '../../../packages/importer/tests/pipeline/syntheticInstall';
import type { MemoryTree } from '../../../packages/importer/tests/helpers/memoryDirectory';
import { createCachedBackend } from '../src/cache/cachedBackend';
import { fingerprintText, hashText } from '../src/cache/fingerprint';
import { MemoryCacheStore } from '../src/cache/store';
import { createImporterBackend } from '../src/worker/backend';
import type { ImportBackend } from '../src/worker/backend';
import type { DirectoryInput } from '../src/worker/protocol';
import { directoryFromInput } from '../src/data/directory';

interface Stamp { lastModified?: number }

function files(tree: MemoryTree, prefix: string, stamp: (path: string) => Stamp = () => ({ lastModified: 1000 })): File[] {
  const out: File[] = [];
  for (const [name, v] of Object.entries(tree)) {
    if (typeof v === 'string' || v instanceof Uint8Array) {
      const f = new File([(typeof v === 'string' ? new TextEncoder().encode(v) : v) as BlobPart], name, stamp(`${prefix}/${name}`));
      Object.defineProperty(f, 'webkitRelativePath', { value: `${prefix}/${name}` });
      out.push(f);
    } else out.push(...files(v, `${prefix}/${name}`, stamp));
  }
  return out;
}

const input = (tree: MemoryTree = installTree(), stamp?: (path: string) => Stamp): DirectoryInput => ({ kind: 'files', files: files(tree, 'Zero Hour', stamp), root: 'Zero Hour' });
const ZH_INDEX = { cache: { version: 'build-1' } };

interface Rig { backend: ImportBackend; innerOpens: () => number; logs: string[] }

/** A cached backend over the real importer backend; `innerOpens` counts how often the real importer was opened. */
function rig(store: MemoryCacheStore): Rig {
  let opens = 0;
  const logs: string[] = [];
  const backend = createCachedBackend({
    makeInner: (complete) => {
      const inner = createImporterBackend(undefined, { complete });
      return { ...inner, open: async (...a: Parameters<ImportBackend['open']>) => { opens++; return inner.open(...a); } };
    },
    openStore: async () => store,
    log: (l) => logs.push(l),
  });
  return { backend, innerOpens: () => opens, logs };
}

const quiet = (): void => undefined;
const sorted = (m: Map<string, Uint8Array>): [string, number[]][] => [...m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, [...v]]);

/** The calls a game makes after opening, in one fixed order. */
async function session(b: ImportBackend, input_: DirectoryInput, cache: { version: string } | undefined, profile: 'stock' | 'installed' = 'stock') {
  await b.open(input_, null, profile, undefined, cache);
  const units = await b.units();
  const jeep = await b.convertUnit('zh.UvJeep', quiet);
  const batch = await b.convertUnits(['zh.UvTank', 'zh.UvJeep', 'zh.UvBare'], quiet);
  const doc = await b.skinDoc('lod');
  const png = await b.skinFile('textures/zhtex.png');
  const none = await b.skinFile('textures/none.png');
  return { units, jeep, batch, doc, png, none };
}

describe('load cache: a cached load is the same load', () => {
  it('cold and warm cached loads answer exactly as an uncached load does, file for file', async () => {
    const plainB = createImporterBackend();
    const plain = await session(plainB, input(), undefined);
    const store = new MemoryCacheStore();
    const cold = rig(store);
    const coldResult = await session(cold.backend, input(), ZH_INDEX.cache);
    const warm = rig(store);
    const warmResult = await session(warm.backend, input(), ZH_INDEX.cache);

    for (const got of [coldResult, warmResult]) {
      expect(got.units).toEqual(plain.units);
      expect(got.doc).toEqual(plain.doc);
      expect(got.jeep.diagnostics).toEqual(plain.jeep.diagnostics);
      expect(sorted(got.jeep.files)).toEqual(sorted(plain.jeep.files));
      expect(sorted(got.batch.files)).toEqual(sorted(plain.batch.files));
      expect(got.batch.diagnostics).toEqual(plain.batch.diagnostics);
      expect([...(got.png as Uint8Array)]).toEqual([...(plain.png as Uint8Array)]);
      expect(got.none).toBeNull();
    }
    expect(plain.jeep.files.size).toBeGreaterThan(1);
    expect(plain.batch.files.size).toBeGreaterThan(1);
    expect(cold.innerOpens()).toBe(1);
    expect(warm.innerOpens()).toBe(0); // the importer was never started on the warm load
  });

  it('what the page already holds is not sent again, on a warm load too', async () => {
    const store = new MemoryCacheStore();
    await session(rig(store).backend, input(), ZH_INDEX.cache);
    const warm = rig(store);
    await warm.backend.open(input(), null, 'stock', undefined, ZH_INDEX.cache);
    const first = await warm.backend.convertUnits(['zh.UvTank', 'zh.UvJeep'], quiet);
    const second = await warm.backend.convertUnits(['zh.UvTank', 'zh.UvJeep'], quiet);
    const textures = [...first.files.keys()].filter((p) => p.startsWith('textures/'));
    expect(textures.length).toBeGreaterThan(0);
    for (const p of textures) expect(second.files.has(p), p).toBe(false);
    // the visual states belong to the unit and are sent each time, exactly as the uncached backend does
    expect([...second.files.keys()].some((p) => p.startsWith('visual-states/'))).toBe(true);
    // a new page (a new open) is sent everything again
    await warm.backend.open(input(), null, 'stock', undefined, ZH_INDEX.cache);
    const fresh = await warm.backend.convertUnits(['zh.UvTank', 'zh.UvJeep'], quiet);
    expect(sorted(fresh.files)).toEqual(sorted(first.files));
  });

  it('bytes handed to the page may be detached (transferred) without harming the next answer', async () => {
    const store = new MemoryCacheStore();
    const cold = rig(store);
    await cold.backend.open(input(), null, 'stock', undefined, ZH_INDEX.cache);
    const a = await cold.backend.convertUnit('zh.UvTank', quiet);
    const expected = sorted(a.files);
    for (const bytes of a.files.values()) structuredClone(bytes.buffer, { transfer: [bytes.buffer] }); // what the worker does with them
    await cold.backend.open(input(), null, 'stock', undefined, ZH_INDEX.cache);
    const b = await cold.backend.convertUnit('zh.UvTank', quiet);
    expect(sorted(b.files)).toEqual(expected);
  });

  it('a unit that fails is answered, not stored: the next load asks the importer again', async () => {
    const store = new MemoryCacheStore();
    const one = rig(store);
    await one.backend.open(input(), null, 'stock', undefined, ZH_INDEX.cache);
    const r = await one.backend.convertUnits(['zh.NoSuchUnit'], quiet);
    expect(r.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    const two = rig(store);
    await two.backend.open(input(), null, 'stock', undefined, ZH_INDEX.cache);
    await two.backend.convertUnits(['zh.NoSuchUnit'], quiet);
    expect(two.innerOpens()).toBe(1);
  });

  it('a blob the store lost turns the hit into a miss, not into a missing file', async () => {
    const store = new MemoryCacheStore();
    const cold = await session(rig(store).backend, input(), ZH_INDEX.cache);
    for (const k of [...store.data.keys()]) if (k.includes('/b/')) store.data.delete(k);
    const warm = rig(store);
    await warm.backend.open(input(), null, 'stock', undefined, ZH_INDEX.cache);
    const again = await warm.backend.convertUnit('zh.UvJeep', quiet);
    expect(sorted(again.files)).toEqual(sorted(cold.jeep.files));
    expect(warm.innerOpens()).toBe(1);
  });

  it('without a cache request, or when the browser has no store, it is the plain importer', async () => {
    const store = new MemoryCacheStore();
    const noRequest = rig(store);
    await noRequest.backend.open(input(), null, 'stock');
    await noRequest.backend.units();
    expect(store.data.size).toBe(0);
    const noStore = createCachedBackend({ makeInner: (c) => createImporterBackend(undefined, { complete: c }), openStore: async () => null });
    const r = await noStore.open(input(), null, 'stock', undefined, ZH_INDEX.cache);
    expect(r.archives.length).toBeGreaterThan(0);
    expect((await noStore.convertUnit('zh.UvJeep', quiet)).files.has('models/uvjeep.glb')).toBe(true);
  });
});

describe('load cache: invalidation', () => {
  const warmOpens = async (store: MemoryCacheStore, input_: DirectoryInput, cache: { version: string }, profile: 'stock' | 'installed' = 'stock'): Promise<number> => {
    const r = rig(store);
    await r.backend.open(input_, null, profile, undefined, cache);
    await r.backend.units();
    return r.innerOpens();
  };

  it('a changed importer build forces a re-import, and the superseded entries are dropped', async () => {
    const store = new MemoryCacheStore();
    expect(await warmOpens(store, input(), { version: 'build-1' })).toBe(1);
    expect(await warmOpens(store, input(), { version: 'build-1' })).toBe(0);
    const before = store.data.size;
    expect(await warmOpens(store, input(), { version: 'build-2' })).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(await warmOpens(store, input(), { version: 'build-2' })).toBe(0);
    expect([...store.data.keys()].every((k) => k.includes('|build-2|'))).toBe(true);
    expect(store.data.size).toBeLessThanOrEqual(before);
  });

  it('a changed archive size, a changed modification time or a different profile forces a re-import', async () => {
    const store = new MemoryCacheStore();
    const base = (): MemoryTree => installTree();
    const at = (t: number) => (p: string): Stamp => ({ lastModified: p.endsWith('W3DZH.big') ? t : 1000 });
    expect(await warmOpens(store, input(base(), at(1000)), ZH_INDEX.cache)).toBe(1);
    expect(await warmOpens(store, input(base(), at(1000)), ZH_INDEX.cache)).toBe(0);
    // same bytes, later modification time (the archive was re-saved)
    expect(await warmOpens(store, input(base(), at(2000)), ZH_INDEX.cache)).toBe(1);
    expect(await warmOpens(store, input(base(), at(2000)), ZH_INDEX.cache)).toBe(0);
    // different size
    const grown = base();
    const w3d = grown['W3DZH.big'];
    expect(w3d).toBeInstanceOf(Uint8Array);
    grown['W3DZH.big'] = new Uint8Array([...(w3d as Uint8Array), 0]);
    expect(await warmOpens(store, input(grown, at(2000)), ZH_INDEX.cache)).toBe(1);
    // the installed profile is its own load (it sees the mod archive the stock profile ignores)
    expect(await warmOpens(store, input(grown, at(2000)), ZH_INDEX.cache, 'installed')).toBe(1);
    expect(await warmOpens(store, input(grown, at(2000)), ZH_INDEX.cache, 'installed')).toBe(0);
  });

  it('a file the importer never reads does not disturb the cache; a loose file it does read does', async () => {
    const store = new MemoryCacheStore();
    const withExtra = (extra: Uint8Array, scripts?: Uint8Array): MemoryTree => {
      const t = installTree();
      t['options.ini'] = extra;
      if (scripts) t['Data'] = { Scripts: { 'SkirmishScripts.scb': scripts } };
      return t;
    };
    expect(await warmOpens(store, input(withExtra(new Uint8Array([1]))), ZH_INDEX.cache)).toBe(1);
    expect(await warmOpens(store, input(withExtra(new Uint8Array([1, 2, 3]))), ZH_INDEX.cache)).toBe(0);
    expect(await warmOpens(store, input(withExtra(new Uint8Array([1]), new Uint8Array([7]))), ZH_INDEX.cache)).toBe(1);
    expect(await warmOpens(store, input(withExtra(new Uint8Array([1]), new Uint8Array([7, 7]))), ZH_INDEX.cache)).toBe(1);
  });

  it('the fingerprint text names the planned archives with size and time, and hashes to a stable key', async () => {
    const dir = directoryFromInput(input(installTree(), () => ({ lastModified: 4242 })));
    const text = await fingerprintText(dir, null, 'stock');
    expect(text).toContain('profile|stock');
    expect(text).toMatch(/archive\|zh\|INIZH\.big\|\d+\|4242/);
    expect(text).not.toContain('!mod.big');
    expect(await hashText(text)).toBe(await hashText(text));
    expect(await hashText(text)).not.toBe(await hashText(text + 'x'));
  });
});
