// The Firefox and Safari paths, unit-tested (neither can be driven here): a copy handed over as File objects (folder input, dropped folder, dropped .big files) is checked by the
// same detector, and a library folder written by a Chromium browser is read, found and moved without a writable picker. Also the importer version the page knows without loading the importer.
import { describe, expect, it } from 'vitest';
import { IMPORTER_VERSION, classifyDropped, detectInstall } from '@threat-command/importer';
import { bigBytes } from '@threat-command/formats/testing';
import { directoryFromInput } from '@threat-command/client/data/directory';
import { MemoryContentStore, walk } from '@threat-command/client/store/contentStore';
import { HandleContentStore } from '@threat-command/client/store/handleStore';
import { ReadOnlyFolderStore } from '@threat-command/client/store/readOnlyFolderStore';
import { findInstall, updateLibrary } from '@threat-command/client/store/library';
import { STORE_LAYOUT, serializeManifest } from '@threat-command/client/store/installManifest';
import { copyInstall } from '@threat-command/client/store/transfer';
import { fakeDirectory } from '../../../packages/client/tests/helpers/fakeHandle';
import { CURRENT_IMPORTER_VERSION } from '../src/intake/library';
import { collectDrop } from '../src/intake/drop';

const archive = (tag: string): Uint8Array => bigBytes({ [`data/${tag}.txt`]: tag });
const file = (name: string, bytes: Uint8Array): File => new File([bytes as BlobPart], name);
const ZH = ['INIZH.big', 'MapsZH.big', 'W3DZH.big', 'TexturesZH.big', 'TerrainZH.big', 'EnglishZH.big', 'AudioZH.big', 'MusicZH.big', 'WindowZH.big'];
const BASE = ['INI.big', 'W3D.big', 'Textures.big', 'Terrain.big', 'maps.big', 'English.big', 'Audio.big', 'Window.big'];

describe('intake sources without a writable picker', () => {
  it('a folder input (webkitRelativePath) with the base game inside is detected as ready', async () => {
    const withPath = (path: string, bytes: Uint8Array): File => { const f = file(path.split('/').pop() as string, bytes); Object.defineProperty(f, 'webkitRelativePath', { value: path }); return f; };
    const files = [...ZH.map((n) => withPath(`Zero Hour/${n}`, archive(n))), ...BASE.map((n) => withPath(`Zero Hour/ZH_Generals/${n}`, archive(`b${n}`))), withPath('Zero Hour/Generals.exe', new Uint8Array(4))];
    const r = await detectInstall(directoryFromInput({ kind: 'files', files, root: 'Zero Hour' }));
    expect(r.verdict).toBe('ready');
    expect(r.baseFiles).toContain('W3D.big');
  });

  it('a dropped folder (paths beside the files, no webkitRelativePath) reads the same', async () => {
    const files = [...ZH.map((n) => file(n, archive(n))), ...BASE.map((n) => file(n, archive(`b${n}`)))];
    const paths = [...ZH.map((n) => `Zero Hour/${n}`), ...BASE.map((n) => `Zero Hour/ZH_Generals/${n}`)];
    const r = await detectInstall(directoryFromInput({ kind: 'files', files, root: 'Zero Hour', paths }));
    expect(r.verdict).toBe('ready');
    // and with the paths dropped the base game is not inside the folder, which the detector says in words
    const flat = await detectInstall(directoryFromInput({ kind: 'files', files: files.slice(0, ZH.length), root: 'Zero Hour', paths: paths.slice(0, ZH.length) }));
    expect(flat.verdict).toBe('needs-base');
  });

  it('dropped .big files (no folder) are split into the two games by name and accumulate across drops', async () => {
    const all = [...ZH.map((n) => file(n, archive(n))), ...BASE.map((n) => file(n, archive(`b${n}`)))];
    const split = classifyDropped(all.map((f) => ({ name: f.name, size: f.size })));
    expect(split.zh.sort()).toEqual([...ZH].sort());
    expect(split.base.sort()).toEqual([...BASE].sort());
    const zh = directoryFromInput({ kind: 'files', files: all.filter((f) => split.zh.includes(f.name)), root: '' });
    // a first drop with only the Zero Hour files still needs the base game; the second drop completes it
    expect((await detectInstall(zh)).verdict).toBe('needs-base');
    const base = directoryFromInput({ kind: 'files', files: all.filter((f) => split.base.includes(f.name)), root: '' });
    expect((await detectInstall(zh, { base })).verdict).toBe('ready');
  });

  it('collectDrop reads a dropped folder through webkitGetAsEntry (Firefox, Safari) and dropped files', async () => {
    const entry = (name: string, kids: unknown[] | null, f?: File, at = `/${name}`): Record<string, unknown> => kids === null
      ? { isFile: true, isDirectory: false, name, fullPath: at, file: (ok: (x: File) => void) => ok(f as File) }
      : { isFile: false, isDirectory: true, name, fullPath: at, createReader: () => { let done = false; return { readEntries: (ok: (e: unknown[]) => void) => { ok(done ? [] : kids); done = true; } }; } };
    // a browser's entry.fullPath is relative to the drop and includes the dropped folder's own name
    const inside = entry('INIZH.big', null, file('INIZH.big', archive('a')), '/Zero Hour/INIZH.big');
    const dir = entry('Zero Hour', [inside]);
    const item = (e: unknown, f: File | null) => ({ kind: 'file', webkitGetAsEntry: () => e, getAsFile: () => f });
    const dropped = await collectDrop({ items: [item(dir, null)] } as unknown as DataTransfer);
    expect(dropped.folder).toMatchObject({ kind: 'files', root: 'Zero Hour', paths: ['Zero Hour/INIZH.big'] });
    const files = await collectDrop({ items: [item(null, file('a.big', archive('a')))] } as unknown as DataTransfer);
    expect(files.folder).toBeNull();
    expect(files.files).toHaveLength(1);
    await expect(collectDrop({ items: [] } as unknown as DataTransfer)).rejects.toThrow(/Nothing usable/);
  });
});

describe('a library folder made by a Chromium browser, read and moved by a browser that cannot write', () => {
  async function chromiumLibrary(): Promise<{ root: ReturnType<typeof fakeDirectory>; writer: HandleContentStore }> {
    const root = fakeDirectory('Threat Command');
    const writer = new HandleContentStore('folder', 'Threat Command', root);
    await writer.write('zh/i1/install.json', serializeManifest({
      schema: 'gen.install/0', layout: STORE_LAYOUT, game: 'zh', installId: 'i1', importerVersion: IMPORTER_VERSION, profile: 'stock', edition: null, language: 'English', packSchemas: {}, archives: [],
      warnings: [], ignoredMods: [], complete: true, bytes: 12, files: 3, createdAt: '2026-10-21T00:00:00Z',
    }));
    await writer.write('zh/i1/zh-rules/units.json', new TextEncoder().encode('{}'));
    await writer.write('zh/i1/zh-skin/textures/a.png', new Uint8Array([1, 2, 3]));
    await updateLibrary(writer, (l) => { l.games.zh = { current: 'i1' }; });
    return { root, writer };
  }

  // the File list a webkitdirectory input gives for that folder
  async function asFiles(store: HandleContentStore, rootName: string): Promise<[string, File][]> {
    const out: [string, File][] = [];
    for (const rel of await walk(store, '')) out.push([`${rootName}/${rel}`, new File([(await store.read(rel)) as BlobPart], rel.split('/').pop() as string)]);
    return out;
  }

  it('the read-only store finds the install, says it is current, and refuses every write', async () => {
    const { writer } = await chromiumLibrary();
    const ro = new ReadOnlyFolderStore(await asFiles(writer, 'Threat Command'));
    const found = await findInstall(ro, 'zh', { importerVersion: IMPORTER_VERSION });
    expect(found?.status).toEqual({ kind: 'current' });
    expect(await ro.size('zh/i1/zh-skin/textures/a.png')).toBe(3);
    await expect(updateLibrary(ro, () => undefined)).rejects.toThrow(/read-only/);
  });

  it('"Move to browser storage" copies the whole install and points the new library at it (a store that can write is the target)', async () => {
    const { writer } = await chromiumLibrary();
    const ro = new ReadOnlyFolderStore(await asFiles(writer, 'Threat Command'));
    const target = new MemoryContentStore();
    await copyInstall(ro, target, 'zh', 'i1');
    expect(await walk(target, 'zh/i1')).toEqual(await walk(writer, 'zh/i1'));
    expect((await findInstall(target, 'zh', { importerVersion: IMPORTER_VERSION }))?.status).toEqual({ kind: 'current' });
  });
});

describe('the importer version the page knows', () => {
  it('equals IMPORTER_VERSION: the page reads it without loading the importer, so the two constants must not drift', () => {
    expect(CURRENT_IMPORTER_VERSION).toBe(IMPORTER_VERSION);
  });
});
