// The map backup (`.tcbackup`, mapBackup.ts) and the library's backup and restore (maps.ts), on the REAL `.tcmap` codec: a round trip that brings every map back byte for byte
// under its own id, the caps, member names that try a path, a file that is not a backup, and a damaged map refused while the rest of the backup is restored. Every refusal of
// the file as a whole is checked to have written nothing.
import { describe, expect, it } from 'vitest';
import { canonicalJson, cloneFolder, compile, createShareCodec, decodeFolder, encodeFolder, readTar, sourceHashOf, writeTar } from '@threat-command/mapkit';
import type { MapSrcFolder } from '@threat-command/mapkit';
import { MemoryContentStore } from '../../src/store/contentStore';
import { MapLibrary } from '../../src/store/maps';
import type { HashOf, MapFiles, RewriteId } from '../../src/store/maps';
import { BACKUP_LIMITS, BACKUP_MANIFEST, MapBackupError, backupFileName, readMapBackup, writeMapBackup } from '../../src/store/mapBackup';
import { folderOf, palette } from '../../../mapkit/tests/helpers';

const enc = new TextEncoder();
const dec = new TextDecoder();
const codec = createShareCodec({ palette, palettes: new Set([palette.id]) });
const hashOf: HashOf = async (files) => { const c = await compile(await decodeFolder(files), { palette }); return { logicHash: c.logicHash, sourceHash: c.sourceHash }; };
/** What the editor's session does: the new id into map.json, and the source hash again. */
const rewriteId: RewriteId = async (files, id) => {
  const f = await decodeFolder(files);
  f.doc.meta.id = id;
  return { files: { ...files, 'map.json': enc.encode(canonicalJson(f.doc)) }, sourceHash: await sourceHashOf(f) };
};
const T0 = Date.parse('2026-12-17T12:00:00Z');
const newLib = (store = new MemoryContentStore()): MapLibrary => new MapLibrary(store, { share: codec, owner: 'test', now: () => T0 });

/** Generator seed 1 under a player's id and title; `bump` raises one height sample so the logic, and so the identity, differ. */
function mapOf(id: string, title: string, bump = 0): MapSrcFolder {
  const f = cloneFolder(folderOf(1));
  f.doc.meta.id = id;
  f.doc.meta.title = title;
  if (bump !== 0) { const i = Math.floor(f.height.length / 2) + bump * 7; f.height[i] = Math.min(65535, (f.height[i] as number) + 900); }
  return f;
}
async function saveTo(lib: MapLibrary, f: MapSrcFolder): Promise<{ files: MapFiles; logicHash: string }> {
  const files = encodeFolder(f);
  const c = await compile(f, { palette });
  await lib.save(f.doc.meta.id, files, { title: f.doc.meta.title, logicHash: c.logicHash, sourceHash: c.sourceHash });
  return { files, logicHash: c.logicHash };
}
/** A library of three maps, and its backup. */
async function threeMaps(): Promise<{ lib: MapLibrary; bytes: Uint8Array; saved: Map<string, { files: MapFiles; logicHash: string }> }> {
  const lib = newLib();
  const saved = new Map<string, { files: MapFiles; logicHash: string }>();
  for (const [id, title, bump] of [['user.first-light-0a0001', 'First Light', 0], ['user.ridge-0a0002', 'Ridge', 1], ['user.long-valley-0a0003', 'Long Valley', 2]] as const) saved.set(id, await saveTo(lib, mapOf(id, title, bump)));
  const b = await lib.backup();
  expect(b.count).toBe(3);
  expect(b.skipped).toEqual([]);
  return { lib, bytes: b.bytes, saved };
}
/** Rewrites one header's name in a tar and fixes its checksum, as a crafted file would. */
function renameMember(tar: Uint8Array, from: string, to: string): Uint8Array {
  const out = tar.slice();
  for (let at = 0; at + 512 <= out.length; at += 512) {
    if (dec.decode(out.subarray(at, at + from.length)) !== from || out[at + from.length] !== 0) continue;
    out.fill(0, at, at + 100);
    out.set(enc.encode(to), at);
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : (out[at + i] as number);
    out.set(enc.encode(`${sum.toString(8).padStart(6, '0')}\0 `), at + 148);
    return out;
  }
  throw new Error(`no member ${from}`);
}

describe('map backup: round trip', () => {
  it('backs up every map of My maps in one file and restores each into an empty library under its own id, byte for byte, with the same identity', async () => {
    const { bytes, saved } = await threeMaps();
    const read = readMapBackup(bytes);
    expect(read.createdAt).toBe('2026-12-17T12:00:00.000Z');
    expect(read.maps.map((m) => [m.file, m.title]).sort()).toEqual([['first-light-0a0001.tcmap', 'First Light'], ['long-valley-0a0003.tcmap', 'Long Valley'], ['ridge-0a0002.tcmap', 'Ridge']]);
    expect(Object.keys(readTar(bytes, BACKUP_LIMITS)).sort()).toEqual([BACKUP_MANIFEST, 'first-light-0a0001.tcmap', 'long-valley-0a0003.tcmap', 'ridge-0a0002.tcmap']);

    const target = newLib();
    const seen: number[] = [];
    const r = await target.restoreBackup(bytes, hashOf, { rewriteId, progress: (done) => seen.push(done) });
    expect(r.lines.map((l) => l.result)).toEqual(['added', 'added', 'added']);
    expect(seen).toEqual([0, 1, 2, 3]);
    const list = await target.list();
    expect(list.map((e) => e.id).sort()).toEqual([...saved.keys()].sort());
    for (const [id, s] of saved) {
      const back = (await target.load(id)) as MapFiles;
      for (const [n, b] of Object.entries(s.files)) expect(Array.from(back[n] as Uint8Array), `${id} ${n}`).toEqual(Array.from(b));
      expect(list.find((e) => e.id === id)?.logicHash).toBe(s.logicHash);
    }
  });

  it('restoring the same backup again adds nothing and writes nothing (duplicates are skipped by identity)', async () => {
    const { bytes } = await threeMaps();
    const store = new MemoryContentStore();
    const target = newLib(store);
    await target.restoreBackup(bytes, hashOf, { rewriteId });
    const writes = store.writes;
    const again = await target.restoreBackup(bytes, hashOf, { rewriteId });
    expect(again.lines.map((l) => l.result)).toEqual(['duplicate', 'duplicate', 'duplicate']);
    expect(again.lines.every((l) => l.entry !== null)).toBe(true);
    expect(store.writes).toBe(writes);
    expect(await target.list()).toHaveLength(3);
  });

  it('is additive: a different map under the same id stays, and the restored one gets a new id written into its own map.json', async () => {
    const { bytes } = await threeMaps();
    const target = newLib();
    const mine = await saveTo(target, mapOf('user.ridge-0a0002', 'My own ridge', 5));
    const r = await target.restoreBackup(bytes, hashOf, { rewriteId });
    expect(r.lines.map((l) => l.result)).toEqual(['added', 'added', 'added']);
    const list = await target.list();
    expect(list).toHaveLength(4);
    expect(list.find((e) => e.id === 'user.ridge-0a0002')).toMatchObject({ title: 'My own ridge', logicHash: mine.logicHash });
    const moved = list.find((e) => e.title === 'Ridge');
    expect(moved?.id).toMatch(/^user\.ridge-[0-9a-f]{6}$/);
    expect(moved?.id).not.toBe('user.ridge-0a0002');
    const doc = (await decodeFolder((await target.load(moved?.id as string)) as MapFiles)).doc;
    expect(doc.meta.id).toBe(moved?.id);
    expect(await sourceHashOf(await decodeFolder((await target.load(moved?.id as string)) as MapFiles))).toBe(moved?.sourceHash);
  });

  it('names the file by the date, and leaves out a map that needs repair (named, so the screen can say so)', async () => {
    expect(backupFileName(new Date(2026, 11, 7, 23, 30))).toBe('threat-command-maps-2026-12-07.tcbackup');
    const store = new MemoryContentStore();
    const lib = newLib(store);
    await saveTo(lib, mapOf('user.first-light-0a0001', 'First Light'));
    await saveTo(lib, mapOf('user.broken-0a0009', 'Broken', 3));
    store.files.delete('maps/user.broken-0a0009/height.png');
    const b = await lib.backup();
    expect(b.count).toBe(1);
    expect(b.skipped).toEqual([{ id: 'user.broken-0a0009', title: 'Broken', reason: 'map user.broken-0a0009 is missing height.png: it needs repair' }]);
    expect(readMapBackup(b.bytes).maps.map((m) => m.title)).toEqual(['First Light']);
    await expect(newLib().backup()).rejects.toThrow('My maps is empty: there is nothing to back up');
  });
});

describe('map backup: untrusted input', () => {
  it('refuses a file over the caps before reading it: total size, member count, member size', () => {
    const m = (n: number): { id: string; title: string; logicHash: string; bytes: Uint8Array } => ({ id: `user.m-${n}`, title: `M${n}`, logicHash: `L${n}`, bytes: new Uint8Array(600) });
    const small = { maxBytes: 8 * 1024, maxEntries: 4, maxMember: 1024 };
    const three = writeMapBackup([m(1), m(2), m(3)], 'now', small);
    expect(readMapBackup(three, small).maps).toHaveLength(3);
    expect(() => readMapBackup(three, { ...small, maxBytes: 2048 })).toThrow(/a map backup is at most/);
    expect(() => readMapBackup(three, { ...small, maxEntries: 3 })).toThrow(/more than 3 members/);
    expect(() => readMapBackup(three, { ...small, maxMember: 512 })).toThrow(/over the limit/);
    expect(() => readMapBackup(new Uint8Array(BACKUP_LIMITS.maxBytes + 1))).toThrow(/the file is 256\.0 MB; a map backup is at most 256\.0 MB/);
    // the writer refuses a backup its own reader would refuse
    expect(() => writeMapBackup([m(1), m(2), m(3), m(4)], 'now', small)).toThrow(/a backup holds at most 3 maps and you have 4/);
    expect(() => writeMapBackup([{ ...m(1), bytes: new Uint8Array(2048) }], 'now', small)).toThrow(/larger than a map in a backup may be/);
    expect(() => writeMapBackup([], 'now')).toThrow(/no maps/);
  });

  it('refuses a member that tries a path, a member that is not a map, and a list that names a path or a missing map', () => {
    const one = writeMapBackup([{ id: 'user.a-000001', title: 'A', logicHash: 'L', bytes: enc.encode('x') }], 'now');
    expect(() => readMapBackup(renameMember(one, 'a-000001.tcmap', '../a-000001.tcmap'))).toThrow(MapBackupError);
    expect(() => readMapBackup(renameMember(one, 'a-000001.tcmap', '../a-000001.tcmap'))).toThrow(/names are lower-case letters/);
    expect(() => readMapBackup(renameMember(one, 'a-000001.tcmap', 'maps/a.tcmap'))).toThrow(/no path|names are lower-case/);
    const list = (maps: unknown[]): Uint8Array => enc.encode(JSON.stringify({ schema: 'gen.map-backup/0', createdAt: 'now', maps }));
    const tcmap = enc.encode('x');
    expect(() => readMapBackup(writeTar({ [BACKUP_MANIFEST]: list([]), 'notes.txt': tcmap }))).toThrow(/holds "notes.txt", which a map backup does not/);
    expect(() => readMapBackup(writeTar({ [BACKUP_MANIFEST]: list([{ file: '../x.tcmap' }]), 'x.tcmap': tcmap }))).toThrow(/no plain .tcmap file name/);
    expect(() => readMapBackup(writeTar({ [BACKUP_MANIFEST]: list([{ file: 'y.tcmap' }]), 'x.tcmap': tcmap }))).toThrow(/lists y.tcmap, which the backup does not hold/);
    expect(() => readMapBackup(writeTar({ [BACKUP_MANIFEST]: list([{ file: 'x.tcmap' }]), 'x.tcmap': tcmap, 'z.tcmap': tcmap }))).toThrow(/holds z.tcmap, which backup.json does not list/);
    expect(() => readMapBackup(writeTar({ [BACKUP_MANIFEST]: list([{ file: 'x.tcmap' }, { file: 'x.tcmap' }]), 'x.tcmap': tcmap }))).toThrow(/twice/);
    expect(() => readMapBackup(writeTar({ [BACKUP_MANIFEST]: enc.encode('{"schema":"gen.map-backup/9","maps":[]}') }))).toThrow(/not a gen.map-backup\/0 list/);
    expect(() => readMapBackup(writeTar({ [BACKUP_MANIFEST]: enc.encode('{nope') }))).toThrow(/not valid JSON/);
    // a title is text, kept short
    const long = readMapBackup(writeTar({ [BACKUP_MANIFEST]: list([{ file: 'x.tcmap', title: 'T'.repeat(500) }]), 'x.tcmap': tcmap }));
    expect(long.maps[0]?.title).toHaveLength(200);
  });

  it('a file that is not a readable backup writes nothing: random bytes, a single .tcmap, a crafted member name, a read-only store', async () => {
    const { bytes } = await threeMaps();
    const tcmap = await newLibWith().then((l) => l.exportTcmap('user.solo-0a0005'));
    const cases: [Uint8Array, RegExp][] = [
      [enc.encode('not a backup at all'.repeat(40)), /not a map backup file/],
      [tcmap, /single map \(\.tcmap\), not a backup: use Import \.tcmap/],
      [renameMember(bytes, 'ridge-0a0002.tcmap', '../../evil.tcmap'), /cannot be read/],
    ];
    for (const [file, why] of cases) {
      const store = new MemoryContentStore();
      await expect(newLib(store).restoreBackup(file, hashOf, { rewriteId })).rejects.toThrow(why);
      expect(store.writes).toBe(0);
    }
    const ro = new MemoryContentStore({ writable: false });
    await expect(newLib(ro).restoreBackup(bytes, hashOf)).rejects.toThrow(/read-only/);
    expect(ro.files.size).toBe(0);
  });

  it('a damaged map in a readable backup is refused with the codec\'s reason and the rest are restored', async () => {
    const { lib } = await threeMaps();
    const good = await lib.exportTcmap('user.first-light-0a0001');
    const other = await lib.exportTcmap('user.long-valley-0a0003');
    // a map changed after it was packed: its source no longer matches its manifest
    const members = readTar(await lib.exportTcmap('user.ridge-0a0002'));
    const doc = JSON.parse(dec.decode(members['map.json'])) as { meta: { description: string } };
    doc.meta.description = 'edited by hand';
    const changed = writeTar({ ...members, 'map.json': enc.encode(JSON.stringify(doc)) });
    const backup = writeMapBackup([
      { id: 'user.first-light-0a0001', title: 'First Light', logicHash: 'a', bytes: good },
      { id: 'user.ridge-0a0002', title: 'Ridge', logicHash: 'b', bytes: changed },
      { id: 'user.junk-0a0004', title: 'Junk', logicHash: 'c', bytes: enc.encode('junk') },
      { id: 'user.long-valley-0a0003', title: 'Long Valley', logicHash: 'd', bytes: other },
    ], 'now');
    const target = newLib();
    const r = await target.restoreBackup(backup, hashOf, { rewriteId });
    expect(r.lines.map((l) => [l.title, l.result])).toEqual([['First Light', 'added'], ['Ridge', 'refused'], ['Junk', 'refused'], ['Long Valley', 'added']]);
    expect(r.lines[1]?.reason).toBe('the map does not match its manifest (it was changed after it was packed, or the file is damaged)');
    expect(r.lines[2]?.reason).toMatch(/not a map file/);
    expect((await target.list()).map((e) => e.title).sort()).toEqual(['First Light', 'Long Valley']);
  });
});

async function newLibWith(): Promise<MapLibrary> {
  const lib = newLib();
  await saveTo(lib, mapOf('user.solo-0a0005', 'Solo', 4));
  return lib;
}
