// The content stores, the library, the lock, persistence, the remembered handle, migration and the backup file (docs/plans/two-paths.md section 12.3 and 4; DS-4, TP2).
// Everything here runs on synthetic data and fakes of the browser APIs; the real-install proofs are apps/game/tests/installStore.real.test.ts.
import { describe, expect, it } from 'vitest';
import { decodePng, encodePng } from '@threat-command/formats';
import { MemoryContentStore, ReadOnlyStoreError, StorePackSource, checkStorePath, walk } from '../../src/store/contentStore';
import { HandleContentStore } from '../../src/store/handleStore';
import { ReadOnlyFolderStore } from '../../src/store/readOnlyFolderStore';
import { INSTALL_FILE, PROGRESS_FILE, STORE_LAYOUT, parseInstallManifest, serializeManifest } from '../../src/store/installManifest';
import type { InstallManifestV0 } from '../../src/store/installManifest';
import { findInstall, readLibrary, updateLibrary } from '../../src/store/library';
import { HEARTBEAT_MS, STALE_MS, acquireLock } from '../../src/store/lock';
import { installStatus, migrateInstall } from '../../src/store/migrate';
import { requestPersistence, persistState } from '../../src/store/persist';
import { MemoryKeyValue, folderPermission, forgetFolder, recallChoice, recallFolder, rememberFolder } from '../../src/store/handle';
import { BackupError, exportBackup, importBackup, readBackupHeader } from '../../src/store/backup';
import { recompressPng, unstore } from '../../src/install/pngRecompress';
import { fakeDirectory } from '../helpers/fakeHandle';

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const text = (b: Uint8Array | null): string | null => (b === null ? null : new TextDecoder().decode(b));

function manifest(over: Partial<InstallManifestV0> = {}): InstallManifestV0 {
  return {
    schema: 'gen.install/0', layout: STORE_LAYOUT, game: 'zh', installId: 'i1', importerVersion: '0.1.0', profile: 'stock', edition: null, language: 'English', packSchemas: {}, archives: [],
    warnings: [], ignoredMods: [], complete: true, bytes: 0, files: 0, createdAt: '2026-10-21T00:00:00Z', ...over,
  };
}

describe('content stores', () => {
  it('a memory store writes whole files, lists folders and removes trees', async () => {
    const s = new MemoryContentStore();
    await s.write('zh/a/x.json', bytes('1'));
    await s.write('zh/a/y/z.bin', bytes('22'));
    await s.write('zh/b.txt', bytes('3'));
    expect((await s.list('zh')).map((e) => `${e.kind}:${e.name}`).sort()).toEqual(['directory:a', 'file:b.txt']);
    expect(await walk(s, 'zh')).toEqual(['a/x.json', 'a/y/z.bin', 'b.txt']);
    expect(await s.size('zh/a/y/z.bin')).toBe(2);
    expect(await s.read('nope')).toBeNull();
    await s.remove('zh/a');
    expect(await walk(s, '')).toEqual(['zh/b.txt']);
  });

  it('refuses paths that leave the store', () => {
    for (const bad of ['', '/abs', 'a//b', 'a/../b', './a', 'a\\b', 'a/']) expect(() => checkStorePath(bad), bad).toThrow(/bad store path/);
    expect(() => checkStorePath('zh/a/b.json')).not.toThrow();
  });

  it('a handle store (OPFS or a chosen folder) round-trips files through the handle API, creating folders', async () => {
    const root = fakeDirectory('Threat Command');
    const s = new HandleContentStore('folder', 'Threat Command', root);
    await s.write('zh/i1/zh-skin/models/a.glb', bytes('glb'));
    await s.write('library.json', bytes('{}'));
    expect(text(await s.read('zh/i1/zh-skin/models/a.glb'))).toBe('glb');
    expect(await s.size('zh/i1/zh-skin/models/a.glb')).toBe(3);
    expect(await s.read('zh/i1/missing.json')).toBeNull();
    expect(await s.read('nope/at/all.json')).toBeNull();
    expect((await s.list('zh/i1')).map((e) => e.name)).toEqual(['zh-skin']);
    expect(await s.list('absent')).toEqual([]);
    expect(root.calls.createWritable).toBe(2);
    await s.write('library.json', bytes('{"a":1}'));
    expect(text(await s.read('library.json'))).toBe('{"a":1}');
    await s.remove('zh/i1');
    expect(await s.read('zh/i1/zh-skin/models/a.glb')).toBeNull();
    await s.remove('zh/never-there');
  });

  it('a browser with no createWritable writes through the sync access handle', async () => {
    const root = fakeDirectory('root', { createWritable: false, syncAccess: true });
    const s = new HandleContentStore('opfs', 'browser storage', root);
    await s.write('a/b.bin', bytes('xyz'));
    expect(text(await s.read('a/b.bin'))).toBe('xyz');
    expect(root.calls.sync).toBe(1);
    const none = new HandleContentStore('opfs', 'x', fakeDirectory('root', { createWritable: false }));
    await expect(none.write('a.bin', bytes('1'))).rejects.toThrow(/cannot write/);
  });

  it('the read-only folder store (Firefox, Safari) reads a library folder from File objects and refuses every write', async () => {
    const f = (path: string, body: string): [string, File] => [path, new File([body], path.split('/').pop() as string)];
    const s = new ReadOnlyFolderStore([f('Threat Command/library.json', '{"x":1}'), f('Threat Command/zh/i1/install.json', 'inst'), f('Threat Command/zh/i1/zh-skin/a.json', 'a')]);
    expect(s.writable).toBe(false);
    expect(text(await s.read('library.json'))).toBe('{"x":1}');
    expect(text(await s.read('zh/i1/zh-skin/a.json'))).toBe('a');
    expect((await s.list('zh/i1')).map((e) => e.name).sort()).toEqual(['install.json', 'zh-skin']);
    expect(await s.read('zh/i2/install.json')).toBeNull();
    await expect(s.write('x.json', bytes('1'))).rejects.toBeInstanceOf(ReadOnlyStoreError);
    await expect(s.remove('zh')).rejects.toBeInstanceOf(ReadOnlyStoreError);
    // a memory store marked read-only behaves the same for the code above it
    const ro = new MemoryContentStore({ writable: false });
    await expect(ro.write('a', bytes('1'))).rejects.toBeInstanceOf(ReadOnlyStoreError);
  });

  it('a pack source reads a folder of the store and says "not found" the way packs do', async () => {
    const s = new MemoryContentStore({ files: [['zh/i1/zh-skin/bindings.json', bytes('{}')]] });
    const pack = new StorePackSource(s, 'zh/i1/zh-skin/');
    expect(text(await pack.read('bindings.json'))).toBe('{}');
    expect(await pack.has('bindings.json')).toBe(true);
    expect(await pack.has('nope.json')).toBe(false);
    await expect(pack.read('nope.json')).rejects.toThrow(/pack file not found: nope\.json/);
  });
});

describe('the library and install status', () => {
  const versions = { importerVersion: '0.1.0' };

  it('finds the install a game plays from, and reports an older importer as a refresh that still plays', async () => {
    const s = new MemoryContentStore();
    expect(await findInstall(s, 'zh', versions)).toBeNull();
    await s.write('zh/i1/install.json', serializeManifest(manifest()));
    await updateLibrary(s, (l) => { l.games.zh = { current: 'i1' }; });
    expect((await findInstall(s, 'zh', versions))?.status).toEqual({ kind: 'current' });
    expect((await findInstall(s, 'zh', { importerVersion: '0.2.0' }))?.status).toEqual({ kind: 'refresh-available', installed: '0.1.0', current: '0.2.0' });
    expect(await findInstall(s, 'zh-other', versions)).toBeNull();
  });

  it('an unfinished install is not current, and a library with no install.json is not an install', async () => {
    const s = new MemoryContentStore();
    await s.write('zh/i1/install.json', serializeManifest(manifest({ complete: false })));
    await updateLibrary(s, (l) => { l.games.zh = { current: 'i1' }; });
    expect((await findInstall(s, 'zh', versions))?.status).toEqual({ kind: 'incomplete' });
    await s.remove('zh/i1/install.json');
    expect(await findInstall(s, 'zh', versions)).toBeNull();
  });

  it('a library.json that is not ours is an error, not an empty library', async () => {
    const s = new MemoryContentStore({ files: [['library.json', bytes('{"schema":"other"}')]] });
    await expect(readLibrary(s)).rejects.toThrow(/gen\.library\/0/);
  });

  it('an install of an older layout is migrated on open, in place, from the files already there', async () => {
    const s = new MemoryContentStore();
    const old = manifest({ layout: 0, bytes: 0, files: 0 });
    // layout 0 documents had no layout, bytes or files fields
    const raw = JSON.parse(new TextDecoder().decode(serializeManifest(old))) as Record<string, unknown>;
    delete raw.layout; delete raw.bytes; delete raw.files;
    await s.write('zh/i1/install.json', bytes(JSON.stringify(raw)));
    await s.write('zh/i1/zh-skin/a.bin', bytes('12345'));
    await s.write('zh/i1/zh-rules/b.json', bytes('{}'));
    await updateLibrary(s, (l) => { l.games.zh = { current: 'i1' }; });
    const found = (await findInstall(s, 'zh', versions))!;
    expect(found.manifest.layout).toBe(0);
    expect(found.status).toEqual({ kind: 'needs-migration', from: 0, to: STORE_LAYOUT });
    const m = await migrateInstall(s, found.root, found.manifest);
    expect(m.layout).toBe(STORE_LAYOUT);
    expect(m.files).toBe(3); // install.json, a.bin, b.json
    expect(m.bytes).toBeGreaterThan(7);
    expect((await findInstall(s, 'zh', versions))?.status).toEqual({ kind: 'current' });
    expect(parseInstallManifest((await s.read('zh/i1/install.json'))!).layout).toBe(STORE_LAYOUT);
  });

  it('an install from a newer engine is refused, not guessed at', async () => {
    const m = manifest({ layout: STORE_LAYOUT + 1 });
    expect(installStatus(m, versions)).toEqual({ kind: 'too-new', layout: STORE_LAYOUT + 1 });
    await expect(migrateInstall(new MemoryContentStore(), 'zh/i1/', m)).rejects.toThrow(/newer Threat Command/);
  });
});

describe('one writer at a time', () => {
  it('refuses a second writer while the first beats, takes over a stale lock, and releases', async () => {
    const s = new MemoryContentStore();
    let t = 1_000_000;
    const now = (): number => t;
    const a = await acquireLock(s, 'chrome-1', now);
    expect(a.ok).toBe(true);
    const b = await acquireLock(s, 'edge-2', now);
    expect(b).toMatchObject({ ok: false, owner: 'chrome-1' });
    t += HEARTBEAT_MS;
    if (a.ok) await a.lock.beat();
    t += STALE_MS - 1;
    expect(await acquireLock(s, 'edge-2', now)).toMatchObject({ ok: false, owner: 'chrome-1' });
    t += 2;
    const c = await acquireLock(s, 'edge-2', now);
    expect(c.ok).toBe(true);
    // the old owner releasing does not remove the new owner's lock
    if (a.ok) await a.lock.release();
    expect(text(await s.read('lock.json'))).toContain('edge-2');
    if (c.ok) await c.lock.release();
    expect(await s.read('lock.json')).toBeNull();
  });
});

describe('persistence', () => {
  it('a refused persist() leaves the state honest and does not throw', async () => {
    const refused = { persist: async () => false, persisted: async () => false, estimate: async () => ({ usage: 5, quota: 100 }) };
    expect(await requestPersistence(refused)).toEqual({ supported: true, persisted: false, usage: 5, quota: 100 });
    const granted = { persist: async () => true, persisted: async () => true };
    expect((await requestPersistence(granted)).persisted).toBe(true);
    const throwing = { persist: async () => { throw new Error('nope'); }, persisted: async () => false };
    expect((await requestPersistence(throwing)).persisted).toBe(false);
    expect(await persistState({})).toMatchObject({ supported: false, persisted: false });
  });
});

describe('the remembered library folder', () => {
  it('is remembered, recalled, and forgotten with the site data', async () => {
    const kv = new MemoryKeyValue();
    expect(await recallFolder(kv)).toBeNull();
    const dir = fakeDirectory('Threat Command');
    await rememberFolder(kv, dir);
    expect(await recallChoice(kv)).toBe('folder');
    expect((await recallFolder(kv))?.name).toBe('Threat Command');
    await forgetFolder(kv);
    expect(await recallFolder(kv)).toBeNull();
    expect(await recallChoice(kv)).toBeNull();
  });

  it('asks again for permission in one click: prompt, then a granted request', async () => {
    const h = fakeDirectory('Threat Command', { permission: 'prompt' });
    expect(await folderPermission(h, false)).toBe('prompt');
    expect(h.calls.request).toBe(0);
    expect(await folderPermission(h, true)).toBe('granted');
    expect(h.calls.request).toBe(1);
    expect(await folderPermission(h, true)).toBe('granted');
    expect(h.calls.request).toBe(1); // already granted: no second prompt
    const denied = fakeDirectory('x', { permission: 'prompt', onRequest: () => 'denied' });
    expect(await folderPermission(denied, true)).toBe('denied');
  });
});

describe('the backup file', () => {
  async function installed(): Promise<{ store: MemoryContentStore; m: InstallManifestV0 }> {
    const store = new MemoryContentStore();
    const m = manifest({ complete: true, files: 4, bytes: 20 });
    await store.write('zh/i1/install.json', serializeManifest(m));
    await store.write(`zh/i1/${PROGRESS_FILE}`, bytes('{"left":"over"}'));
    await store.write('zh/i1/zh-rules/units.json', bytes('{"units":1}'));
    await store.write('zh/i1/zh-skin/textures/a.png', Uint8Array.of(137, 80, 78, 71, 0, 1, 2, 3));
    await store.write('zh/i1/zh-skin/audio/s.wav', Uint8Array.from({ length: 1000 }, (_, i) => i % 251));
    return { store, m };
  }
  const readAll = async (b: Blob): Promise<Uint8Array> => new Uint8Array(await b.arrayBuffer());

  it('round-trips every file byte for byte into another store, without the progress file', async () => {
    const { store, m } = await installed();
    const backup = await exportBackup(store, 'zh/i1/', m, () => '2026-10-21T01:00:00Z');
    const { header } = await readBackupHeader(backup);
    expect(header.files[0]?.path).toBe(INSTALL_FILE);
    expect(header.files.map((f) => f.path)).not.toContain(PROGRESS_FILE);
    const target = new MemoryContentStore();
    const seen: number[] = [];
    const out = await importBackup(backup, target, (d) => seen.push(d));
    expect(out.root).toBe('zh/i1/');
    expect(await walk(target, 'zh/i1')).toEqual((await walk(store, 'zh/i1')).filter((p) => p !== PROGRESS_FILE));
    for (const p of await walk(target, 'zh/i1')) expect([...((await target.read(`zh/i1/${p}`)) as Uint8Array)], p).toEqual([...((await store.read(`zh/i1/${p}`)) as Uint8Array)]);
  });

  it('install.json is written last, so a copy that stops half way is not a complete-looking install', async () => {
    const { store, m } = await installed();
    const backup = await exportBackup(store, 'zh/i1/', m);
    const target = new MemoryContentStore();
    const orig = target.write.bind(target);
    let n = 0;
    target.write = async (p: string, b: Uint8Array): Promise<void> => { if (++n === 3) throw new Error('disk full'); return orig(p, b); };
    await expect(importBackup(backup, target)).rejects.toThrow('disk full');
    expect(await target.read('zh/i1/install.json')).toBeNull();
  });

  it('refuses a file that is not a backup, a cut-short one and an unsafe path', async () => {
    const { store, m } = await installed();
    const backup = await exportBackup(store, 'zh/i1/', m);
    await expect(readBackupHeader(new Blob(['not a backup at all']))).rejects.toBeInstanceOf(BackupError);
    const whole = await readAll(backup);
    await expect(readBackupHeader(new Blob([whole.slice(0, whole.length - 10) as BlobPart]))).rejects.toThrow(/cut short/);
    // a header naming ../ is refused before anything is written
    const body = new Uint8Array(3);
    const header = new TextEncoder().encode(JSON.stringify({ schema: 'gen.backup/0', game: 'zh', installId: 'i1', importerVersion: '0.1.0', createdAt: '', files: [{ path: 'install.json', size: 1 }, { path: 'zh-rules/../x.json', size: 2 }] }));
    const len = new Uint8Array(4);
    new DataView(len.buffer).setUint32(0, header.length, true);
    const evil = new Blob([new TextEncoder().encode('TCBK1\n'), len, header, body]);
    const target = new MemoryContentStore();
    await expect(importBackup(evil, target)).rejects.toThrow(/unsafe path/);
    expect(target.files.size).toBe(0);
  });
});

describe('PNG recompression', () => {
  const image = (): { width: number; height: number; data: Uint8Array } => {
    const data = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < data.length; i += 4) { data[i] = (i >> 2) % 32; data[i + 1] = 100; data[i + 2] = 7; data[i + 3] = 255 - ((i >> 8) % 3); }
    return { width: 64, height: 64, data };
  };

  it('shrinks the importer\'s stored PNG and decodes to the same pixels with valid CRCs', async () => {
    const stored = encodePng(image());
    const packed = await recompressPng(stored);
    expect(packed.length).toBeLessThan(stored.length / 2);
    const a = await decodePng(stored);
    const b = await decodePng(packed); // decodePng checks every chunk CRC
    expect([b.width, b.height, b.channels]).toEqual([a.width, a.height, a.channels]);
    expect(Buffer.compare(a.data as Uint8Array, b.data as Uint8Array)).toBe(0);
  });

  it('leaves a PNG that is already compressed, and bytes that are not a PNG, alone', async () => {
    const packed = await recompressPng(encodePng(image()));
    expect(await recompressPng(packed)).toBe(packed);
    const junk = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20);
    expect(await recompressPng(junk)).toBe(junk);
    expect(unstore(Uint8Array.of(0x78, 0x9c, 1, 2, 3, 4, 5, 6))).toBeNull();
  });
});
