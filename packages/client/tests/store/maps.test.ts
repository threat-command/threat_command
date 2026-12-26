// The player's map library (docs/plans/maps-2050.md section 7, 7.1 criterion 1): save, load, rename, duplicate, delete, drafts, on the in-memory store.
import { describe, expect, it } from 'vitest';
import { MemoryContentStore } from '../../src/store/contentStore';
import { acquireLock } from '../../src/store/lock';
import { MAP_LIBRARY_FILE, MapLibrary, MapLibraryError, TRASH_DAYS, newMapId } from '../../src/store/maps';
import type { MapFiles, MapShareCodec } from '../../src/store/maps';

const b = (s: string): Uint8Array => new TextEncoder().encode(s);
const files = (tag: string): MapFiles => ({ 'map.json': b(`{"tag":"${tag}"}`), 'height.png': b(`h-${tag}`), 'paint.png': b(`p-${tag}`), 'passability.png': b(`q-${tag}`) });
const text = (u: Uint8Array | undefined): string => new TextDecoder().decode(u);
const meta = (title: string, logic = 'L1', source = 'S1'): { title: string; logicHash: string; sourceHash: string } => ({ title, logicHash: logic, sourceHash: source });

const T0 = Date.parse('2026-10-21T12:00:00Z');
function lib(store = new MemoryContentStore(), now: { t: number } = { t: T0 }, share?: MapShareCodec): { lib: MapLibrary; store: MemoryContentStore; now: { t: number } } {
  return { lib: new MapLibrary(store, { now: () => now.t, owner: 'test', ...(share === undefined ? {} : { share }) }), store, now };
}

describe('MapLibrary', () => {
  it('saves a map, lists it with its identity and loads the same bytes back', async () => {
    const { lib: l, store } = lib();
    const e = await l.save('user.first-ab12cd', files('a'), meta('First', 'LH', 'SH'));
    expect(e).toMatchObject({ id: 'user.first-ab12cd', title: 'First', logicHash: 'LH', sourceHash: 'SH', updatedAt: '2026-10-21T12:00:00.000Z' });
    expect(await l.list()).toEqual([e]);
    const back = await l.load('user.first-ab12cd');
    expect(text(back?.['height.png'])).toBe('h-a');
    expect(Object.keys(back ?? {}).sort()).toEqual(['height.png', 'map.json', 'paint.png', 'passability.png']);
    expect(await store.read('maps/user.first-ab12cd/paint.png')).toEqual(b('p-a'));
    expect(await l.load('user.nothing')).toBeNull();
    expect(await store.read('lock.json')).toBeNull(); // the lock is released after the save
  });

  it('lists the newest first and keeps the map it replaces under one id', async () => {
    const { lib: l, now } = lib();
    await l.save('user.a-000001', files('a'), meta('A'));
    now.t += 1000;
    await l.save('user.b-000002', files('b'), meta('B'));
    now.t += 1000;
    await l.save('user.a-000001', files('a2'), meta('A again', 'L2', 'S2'));
    expect((await l.list()).map((e) => [e.id, e.title])).toEqual([['user.a-000001', 'A again'], ['user.b-000002', 'B']]);
    expect(text((await l.load('user.a-000001'))?.['map.json'])).toContain('a2');
  });

  it('refuses a source with a file missing, and an id that is not an id', async () => {
    const { lib: l } = lib();
    const f = files('a');
    delete f['paint.png'];
    await expect(l.save('user.a-000001', f, meta('A'))).rejects.toThrow(/needs paint\.png/);
    await expect(l.save('../escape', files('a'), meta('A'))).rejects.toThrow(MapLibraryError);
    await expect(l.load('a/b')).rejects.toThrow(/not a map id/);
    await expect(l.save('user.a b', files('a'), meta('A'))).rejects.toThrow(/not a map id/);
  });

  it('rename changes the title only: same id, same logicHash, new map.json and sourceHash', async () => {
    const { lib: l } = lib();
    await l.save('user.a-000001', files('a'), meta('Old', 'LH', 'S-old'));
    const e = await l.rename('user.a-000001', '  New name ', async (f, title) => ({ mapJson: b(`{"title":"${title}"}`), sourceHash: `S-${text(f['height.png'])}-${title}` }));
    expect(e).toMatchObject({ id: 'user.a-000001', title: 'New name', logicHash: 'LH', sourceHash: 'S-h-a-New name' });
    expect((await l.list())[0]).toMatchObject({ title: 'New name', logicHash: 'LH' });
    expect(text((await l.load('user.a-000001'))?.['map.json'])).toBe('{"title":"New name"}');
    await expect(l.rename('user.a-000001', '  ', async () => ({ mapJson: b(''), sourceHash: '' }))).rejects.toThrow(/needs a title/);
    await expect(l.rename('user.missing', 'x', async () => ({ mapJson: b(''), sourceHash: '' }))).rejects.toThrow(/no map/);
  });

  it('delete moves the map to the trash; it is purged after a week and not a day before', async () => {
    const { lib: l, store, now } = lib();
    await l.save('user.a-000001', files('a'), meta('A'));
    await l.remove('user.a-000001');
    expect(await l.list()).toEqual([]);
    expect(await l.load('user.a-000001')).toBeNull();
    expect(await store.list('maps/user.a-000001')).toEqual([]);
    const trashed = await l.trashed();
    expect(trashed).toHaveLength(1);
    expect(await store.read(`maps/.trash/${trashed[0]}/paint.png`)).toEqual(b('p-a'));
    now.t += (TRASH_DAYS - 1) * 86400_000;
    expect(await l.purgeTrash()).toBe(0);
    now.t += 2 * 86400_000;
    expect(await l.purgeTrash()).toBe(1);
    expect(await l.trashed()).toEqual([]);
    await l.remove('user.never-existed'); // missing is fine
  });

  it('a crash in the middle of a save leaves the old library entry, and check names the map', async () => {
    const store = new MemoryContentStore();
    const { lib: l } = lib(store);
    await l.save('user.a-000001', files('a'), meta('A', 'L1', 'S-a'));
    // the next save dies on its 4th write (map.json: after height, paint, passability and the lock beat have gone through)
    const real = store.write.bind(store);
    let n = 0;
    store.write = async (p: string, bytes: Uint8Array) => { if (p.startsWith('maps/user.a-000001/') && ++n === 3) throw new Error('disk full'); return real(p, bytes); };
    await expect(l.save('user.a-000001', files('a2'), meta('A', 'L2', 'S-a2'))).rejects.toThrow('disk full');
    store.write = real;
    expect((await l.list())[0]).toMatchObject({ logicHash: 'L1', sourceHash: 'S-a' });
    const hash = async (f: MapFiles): Promise<string> => (text(f['height.png']) === 'h-a' ? 'S-a' : `S-${text(f['height.png'])}`);
    const problems = await l.check(hash);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ id: 'user.a-000001' });
    expect(problems[0]?.problem).toMatch(/changed since they were saved/);
  });

  it('check also reports a folder with a file gone', async () => {
    const { lib: l, store } = lib();
    await l.save('user.a-000001', files('a'), meta('A'));
    await store.remove('maps/user.a-000001/passability.png');
    expect(await l.check()).toEqual([{ id: 'user.a-000001', problem: 'map user.a-000001 is missing passability.png: it needs repair' }]);
  });

  it('a read-only store says so instead of failing in the middle', async () => {
    const { lib: l } = lib(new MemoryContentStore({ writable: false }));
    await expect(l.save('user.a-000001', files('a'), meta('A'))).rejects.toThrow(/read-only/);
    expect(await l.list()).toEqual([]);
  });

  it('another window holding the library lock is named, a stale lock is taken over', async () => {
    const store = new MemoryContentStore();
    const { lib: l, now } = lib(store);
    const other = await acquireLock(store, 'the-other-window', () => now.t);
    expect(other.ok).toBe(true);
    await expect(l.save('user.a-000001', files('a'), meta('A'))).rejects.toThrow(/another window \(the-other-window\)/);
    now.t += 3 * 60_000;
    await expect(l.save('user.a-000001', files('a'), meta('A'))).resolves.toBeDefined();
  });

  it('drafts: written, listed newest first, read back and deleted', async () => {
    const { lib: l, now } = lib();
    await l.writeDraft('d1', files('one'), { id: 'user.a-000001', title: 'A' });
    now.t += 5000;
    await l.writeDraft('d2', files('two'), { id: 'user.b-000002', title: 'B' });
    expect((await l.drafts()).map((d) => d.uuid)).toEqual(['d2', 'd1']);
    expect(text((await l.readDraft('d1'))?.['paint.png'])).toBe('p-one');
    await l.deleteDraft('d1');
    expect((await l.drafts()).map((d) => d.uuid)).toEqual(['d2']);
    expect(await l.readDraft('d1')).toBeNull();
    // a draft never shows in the library
    expect(await l.list()).toEqual([]);
  });

  it('the share seam: without a codec export and import say they are not available; with one they dedupe by logicHash', async () => {
    const bare = lib().lib;
    await bare.save('user.a-000001', files('a'), meta('A'));
    await expect(bare.exportTcmap('user.a-000001')).rejects.toThrow(/not available in this build/);
    await expect(bare.importTcmap(b('x'), async () => ({ logicHash: 'L', sourceHash: 'S' }))).rejects.toThrow(/not available in this build/);
    await expect(bare.backup()).rejects.toThrow(/not available in this build/);
    const codec: MapShareCodec = {
      pack: async (id) => b(`tcmap:${id}`),
      unpack: async (bytes) => (text(bytes) === 'bad' ? Promise.reject(new Error('made for a newer version')) : { files: files('shared'), title: 'Shared' }),
    };
    const { lib: l } = lib(new MemoryContentStore(), { t: T0 }, codec);
    await l.save('user.a-000001', files('a'), meta('A', 'LH-A', 'S'));
    expect(text(await l.exportTcmap('user.a-000001'))).toBe('tcmap:user.a-000001');
    const first = await l.importTcmap(b('ok'), async () => ({ logicHash: 'LH-SHARED', sourceHash: 'SS' }));
    expect(first.duplicate).toBe(false);
    expect(first.entry.id).toMatch(/^user\.shared-[0-9a-f]{6}$/);
    const again = await l.importTcmap(b('ok'), async () => ({ logicHash: 'LH-SHARED', sourceHash: 'SS' }));
    expect(again).toEqual({ entry: first.entry, duplicate: true });
    expect((await l.list()).length).toBe(2);
    await expect(l.importTcmap(b('bad'), async () => ({ logicHash: 'x', sourceHash: 'y' }))).rejects.toThrow('made for a newer version');
    expect((await l.list()).length).toBe(2);
  });

  it('a corrupt library.json is reported, not replaced', async () => {
    const store = new MemoryContentStore({ files: [[MAP_LIBRARY_FILE, b('{nope')]] });
    await expect(lib(store).lib.list()).rejects.toThrow(/not valid JSON/);
    const store2 = new MemoryContentStore({ files: [[MAP_LIBRARY_FILE, b('{"schema":"other","maps":{}}')]] });
    await expect(lib(store2).lib.save('user.a-000001', files('a'), meta('A'))).rejects.toThrow(/not a gen\.map-library\/0/);
  });
});

describe('the trash, for the library screen (MK-9)', () => {
  it('lists each deleted map with its title and when it went, reads it back and empties one folder', async () => {
    const { lib: l, now } = lib();
    const titled = (title: string): MapFiles => ({ ...files(title), 'map.json': b(JSON.stringify({ meta: { title } })) });
    await l.save('user.a-000001', titled('Alpha'), meta('Alpha'));
    await l.save('user.b-000002', titled('Bravo'), meta('Bravo'));
    await l.remove('user.a-000001');
    now.t += 60_000;
    await l.remove('user.b-000002');
    const t = await l.trashEntries();
    expect(t.map((e) => [e.id, e.title, e.deletedAt])).toEqual([['user.b-000002', 'Bravo', '2026-10-21T12:01:00.000Z'], ['user.a-000001', 'Alpha', '2026-10-21T12:00:00.000Z']]);
    const name = (t[1] as { name: string }).name;
    expect(text((await l.readTrash(name))?.['paint.png'])).toBe('p-Alpha');
    await l.removeTrash(name);
    expect((await l.trashEntries()).map((e) => e.id)).toEqual(['user.b-000002']);
    expect(await l.readTrash(name)).toBeNull();
    await expect(l.readTrash('../maps')).rejects.toThrow(/not a trash folder/);
  });

  it('canShare is false without the share codec and true with one', () => {
    expect(lib().lib.canShare).toBe(false);
    const codec: MapShareCodec = { pack: async () => new Uint8Array(), unpack: async () => ({ files: files('x'), title: 'x' }) };
    expect(lib(new MemoryContentStore(), { t: T0 }, codec).lib.canShare).toBe(true);
  });
});

describe('newMapId', () => {
  it('is user.<slug>-<6 hex> and the slug is plain', () => {
    expect(newMapId('Mine 1!', () => Uint8Array.from([0xab, 0x12, 0xcd]))).toBe('user.mine-1-ab12cd');
    expect(newMapId('***', () => Uint8Array.from([0, 0, 1]))).toBe('user.map-000001');
    expect(newMapId('A very long title that goes on and on and on')).toMatch(/^user\.[a-z0-9-]{1,24}-[0-9a-f]{6}$/);
  });
});
