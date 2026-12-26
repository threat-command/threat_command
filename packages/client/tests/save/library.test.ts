// The save format (gen.save/1) and the save library over a content store (docs/plans/save-load.md sections 5 and 7).
import { describe, expect, it } from 'vitest';
import { gunzipIfGzip, gzipText, isGzip, unpackCheckpoint } from '../../src/save/pack';
import { MemoryContentStore } from '../../src/store/contentStore';
import { SaveFormatError, defaultTitle, gameClock, parseSave } from '../../src/save/format';
import type { SaveV1 } from '../../src/save/format';
import { AUTOSAVE_EVERY_TICKS, AUTOSAVE_SLOTS, SAVE_LIBRARY_FILE, SaveLibrary, autosaveDue, bytesToDataUrl, dataUrlToBytes } from '../../src/save/library';

function save(over: { game?: string; tick?: number; title?: string; savedAt?: string } = {}): SaveV1 {
  const tick = over.tick ?? 9000;
  return {
    schema: 'gen.save/1',
    meta: { title: over.title ?? 'Desert 5:00', kind: 'manual', game: over.game ?? 'zh', map: { id: 'zh.tournament-desert', label: 'Tournament Desert', logicHash: null }, players: [{ player: 1, kind: 'human', difficulty: null, faction: 'zh.FactionAmerica', color: 2, start: 1 }], tick, savedAt: over.savedAt ?? '2026-10-23T10:00:00.000Z', build: 'abc' },
    start: { kind: 'setup.skirmish', model: {} },
    sim: { tick, contentHash: 'c0ffee', hash: '0123abcd', controllersHash: '00000000', checkpointEvery: 300, checkpoints: [[300, 'deadbeef']], log: [{ tick: 3, source: 'player', command: { type: 'move', player: 1 } }], pending: [] },
    client: { camera: { x: 1, y: 2, zoom: 3, yaw: 0 }, selection: [5], groups: { 1: [5] }, speed: 1 },
  };
}

let clock = Date.parse('2026-10-23T10:00:00Z');
const lib = (store = new MemoryContentStore()) => new SaveLibrary(store, { now: () => (clock += 1000), random: () => new Uint8Array([0xab, 0xcd]) });

describe('gen.save/1', () => {
  it('reads a save, and refuses what is not one with a sentence: not JSON, another document, a newer format, broken parts', () => {
    expect(parseSave(JSON.stringify(save())).meta.title).toBe('Desert 5:00');
    expect(() => parseSave('nope')).toThrow(/not a saved game \(not JSON\)/);
    expect(() => parseSave(JSON.stringify({ schema: 'gen.map/1' }))).toThrow(/not a saved game \(gen\.map\/1\)/);
    expect(() => parseSave(JSON.stringify({ ...save(), schema: 'gen.save/3' }))).toThrow(/made by a newer build \(gen\.save\/3\); this build reads gen\.save\/1 and gen\.save\/2/);
    expect(() => parseSave({ ...save(), start: {} })).toThrow(SaveFormatError);
    expect(() => parseSave({ ...save(), sim: { ...save().sim, hash: 'xyz' } })).toThrow(/game state \(sim\) is broken/);
    expect(() => parseSave({ ...save(), sim: { ...save().sim, tick: 10 } })).toThrow(/does not agree with itself/);
    const outOfOrder = save();
    outOfOrder.sim.log = [{ tick: 5, source: 'player', command: { type: 'stop', player: 1 } }, { tick: 4, source: 'ai', command: { type: 'stop', player: 2 } }];
    expect(() => parseSave(outOfOrder)).toThrow(/out of tick order at 1/);
  });

  it('shows game time as the screens do, and makes a default title from the map and the time', () => {
    expect(gameClock(0)).toBe('0:00');
    expect(gameClock(9000)).toBe('5:00');
    expect(gameClock(30 * 3725)).toBe('1:02:05');
    expect(defaultTitle('Tournament Desert', 9000)).toBe('Tournament Desert 5:00');
    expect(defaultTitle('Tournament Desert', 9000, 'autosave')).toBe('Autosave: Tournament Desert 5:00');
  });
});

describe('the save library', () => {
  it('writes, lists newest first, reads back, renames and deletes, with the index written last', async () => {
    const store = new MemoryContentStore();
    const l = lib(store);
    const a = await l.write(save({ title: 'first', savedAt: '2026-10-23T10:00:00.000Z' }), new Uint8Array([1, 2, 3]));
    const b = await l.write(save({ title: 'second', game: '2050', savedAt: '2026-10-23T11:00:00.000Z' }), null);
    expect(a.id).toMatch(/^s-\d{14}-abcd$/);
    expect((await l.list()).map((e) => e.title)).toEqual(['second', 'first']);
    expect((await l.list('zh')).map((e) => e.id)).toEqual([a.id]);
    expect((await l.read(a.id))?.sim.hash).toBe('0123abcd');
    expect(await l.thumbnail(a.id)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await l.thumbnail(b.id)).toBeNull();
    expect((await l.rename(a.id, '  renamed ')).title).toBe('renamed');
    expect((await l.read(a.id))?.meta.title).toBe('renamed');
    expect(await l.thumbnail(a.id)).toEqual(new Uint8Array([1, 2, 3]));
    await l.remove(a.id);
    expect((await l.list()).map((e) => e.id)).toEqual([b.id]);
    expect(await l.read(a.id)).toBeNull();
    expect([...store.files.keys()].some((k) => k.startsWith(`saves/${a.id}/`))).toBe(false);
    expect(store.files.has(SAVE_LIBRARY_FILE)).toBe(true);
    expect(store.files.has('lock.json')).toBe(false); // the lock is released after each operation
  });

  it('backs every save of a game up to one file and restores it into an empty library; a bad backup writes nothing', async () => {
    const l = lib();
    await l.write(save({ title: 'one' }), new Uint8Array([1, 2]), 'a');
    await l.quicksave(save({ title: 'two' }), null);
    await l.write(save({ game: '2050', title: 'other game' }), null, 'c');
    const made = await l.backup('zh');
    expect([made.saved, made.skipped]).toEqual([2, []]);
    const clean = lib();
    expect((await clean.importAll(made.bytes)).map((e) => [e.title, e.kind]).sort()).toEqual([['one', 'manual'], ['two', 'manual']]);
    const damaged = lib();
    const bad = await gzipText(JSON.stringify({ schema: 'gen.save-backup/1', saves: [save(), { schema: 'gen.save/1' }] }));
    await expect(damaged.importAll(bad)).rejects.toThrow(SaveFormatError);
    expect(await damaged.list()).toEqual([]);
  });

  it('never writes a save that would not load', async () => {
    const l = lib();
    await expect(l.write({ ...save(), sim: { ...save().sim, hash: 'bad' } }, null)).rejects.toThrow(SaveFormatError);
    expect(await l.list()).toEqual([]);
  });

  it('keeps five autosaves per game, replacing the oldest, and one quicksave per game', async () => {
    const l = lib();
    expect(AUTOSAVE_SLOTS).toBe(5);
    const ids: string[] = [];
    for (let i = 1; i <= 8; i++) ids.push((await l.autosave(save({ tick: i * 9000, savedAt: `2026-10-23T${String(10 + i).padStart(2, '0')}:00:00.000Z` }), null)).id);
    expect(ids).toEqual(['zh-autosave-1', 'zh-autosave-2', 'zh-autosave-3', 'zh-autosave-4', 'zh-autosave-5', 'zh-autosave-1', 'zh-autosave-2', 'zh-autosave-3']);
    const autos = (await l.list('zh')).filter((e) => e.kind === 'autosave');
    expect(autos).toHaveLength(5);
    expect(autos.map((e) => e.tick).sort((a, b) => a - b)).toEqual([36000, 45000, 54000, 63000, 72000]);
    await l.autosave(save({ game: '2050' }), null);
    expect((await l.list('2050')).map((e) => e.id)).toEqual(['2050-autosave-1']);
    await l.quicksave(save({ tick: 300 }), null);
    await l.quicksave(save({ tick: 600 }), null);
    expect((await l.list('zh')).filter((e) => e.kind === 'quicksave').map((e) => [e.id, e.tick])).toEqual([['zh-quicksave', 600]]);
    expect((await l.quicksaveOf('zh'))?.sim.tick).toBe(600);
    expect(await l.quicksaveOf('2050')).toBeNull();
  });

  it('exports a .tcsave file with the thumbnail inline and imports it back as a new manual save', async () => {
    const l = lib();
    const q = await l.quicksave(save(), new Uint8Array([9, 8, 7, 6]));
    const file = await l.exportFile(q.id);
    expect(isGzip(file)).toBe(true);
    const doc = JSON.parse(new TextDecoder().decode(await gunzipIfGzip(file))) as { thumbnail: string; schema: string };
    expect(doc.schema).toBe('gen.save/1');
    expect(doc.thumbnail).toBe(bytesToDataUrl(new Uint8Array([9, 8, 7, 6])));
    const other = lib();
    const imported = await other.importFile(file);
    expect(imported.kind).toBe('manual');
    expect(imported.id).not.toBe(q.id);
    expect(await other.thumbnail(imported.id)).toEqual(new Uint8Array([9, 8, 7, 6]));
    expect((await other.read(imported.id))?.sim).toEqual(save().sim);
    await expect(other.importFile(new TextEncoder().encode('{"schema":"gen.save/9"}'))).rejects.toThrow(/newer build/);
    expect(dataUrlToBytes('data:text/html;base64,AAAA')).toBeNull();
  });

  it('stores save.json as gzip, and still reads a plain-JSON save.json and .tcsave from before', async () => {
    const store = new MemoryContentStore();
    const l = lib(store);
    const e = await l.write(save(), null, 'zh-old');
    const stored = store.files.get('saves/zh-old/save.json') as Uint8Array;
    expect(isGzip(stored)).toBe(true);
    expect(e.bytes).toBe(stored.byteLength);
    expect((await l.read('zh-old'))?.sim.hash).toBe('0123abcd');
    // an older build wrote plain JSON
    store.files.set('saves/zh-plain/save.json', new TextEncoder().encode(JSON.stringify(save({ tick: 12000 }))));
    expect((await l.read('zh-plain'))?.sim.tick).toBe(12000);
    const imported = await l.importFile(new TextEncoder().encode(JSON.stringify({ ...save({ tick: 15000 }), thumbnail: null })));
    expect((await l.read(imported.id))?.sim.tick).toBe(15000);
    // a damaged gzip body is a save format error, not a crash
    store.files.set('saves/zh-bad/save.json', new Uint8Array([0x1f, 0x8b, 1, 2, 3]));
    await expect(l.read('zh-bad')).rejects.toThrow(SaveFormatError);
  });

  it('refuses a gzip that inflates past the cap (a decompression bomb), in the library and in unpack', async () => {
    const bomb = await gzipText('0'.repeat(5_000_000)); // a few KB of gzip, 5 MB inflated
    expect(bomb.length).toBeLessThan(20_000);
    await expect(gunzipIfGzip(bomb, 1_000_000)).rejects.toThrow(/too large/);
    expect((await gunzipIfGzip(bomb, 6_000_000)).length).toBe(5_000_000);
    await expect(unpackCheckpoint(btoa(String.fromCharCode(...bomb)), 1_000_000)).rejects.toThrow(SaveFormatError);
  });

  it('refuses ids that could leave the saves folder, and a read-only store', async () => {
    const l = lib();
    await expect(l.read('../library')).rejects.toThrow(/not a save id/);
    await expect(l.write(save(), null, 'a/b')).rejects.toThrow(/not a save id/);
    await expect(lib(new MemoryContentStore({ writable: false })).write(save(), null)).rejects.toThrow(/read-only/);
  });

  it('autosave is due every 5 game-minutes from the last one', () => {
    expect(AUTOSAVE_EVERY_TICKS).toBe(9000);
    expect(autosaveDue(0, 8999)).toBe(false);
    expect(autosaveDue(0, 9000)).toBe(true);
    expect(autosaveDue(9000, 17999)).toBe(false);
    expect(autosaveDue(9000, 18000)).toBe(true);
  });
});
