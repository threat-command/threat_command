import { describe, expect, it } from 'vitest';
import { directoryFromInput } from '../src/data/directory';
import { fileListDirectory } from '../src/data/fileListDirectory';
import { fsaDirectory, type FsaDirectoryHandle, type FsaFileHandle } from '../src/data/fsaDirectory';
import { httpDirectory, probeDevData } from '../src/data/httpDirectory';
import type { FetchFn } from '../src/data/httpByteSource';

function fileWithPath(content: Uint8Array, name: string, relative: string): File {
  const f = new File([content as BlobPart], name);
  Object.defineProperty(f, 'webkitRelativePath', { value: relative });
  return f;
}
const bytesOf = async (src: { size: number; read(o: number, l: number): Promise<Uint8Array> }) => [...(await src.read(0, src.size))];

describe('fileListDirectory (webkitdirectory fallback)', () => {
  const files = [
    fileWithPath(new Uint8Array([1, 2, 3]), 'W3DZH.big', 'Zero Hour/W3DZH.big'),
    fileWithPath(new Uint8Array([4]), 'INI.big', 'Zero Hour/ZH_Generals/INI.big'),
    fileWithPath(new Uint8Array([5, 6]), 'x.big', 'Zero Hour/ZH_Generals/sub/x.big'),
  ];
  const dir = fileListDirectory(files, 'Zero Hour');

  it('strips the picked folder name and lists files and sub-directories with sizes', async () => {
    expect(await dir.list()).toEqual([
      { name: 'ZH_Generals', kind: 'directory' },
      { name: 'W3DZH.big', kind: 'file', size: 3, mtime: files[0]!.lastModified },
    ]); // directories first, then files; the modification time is the File's (the load cache's install fingerprint reads it)
  });

  it('opens a file as a ByteSource with the right bytes', async () => {
    expect(await bytesOf(await dir.openFile('W3DZH.big'))).toEqual([1, 2, 3]);
  });

  it('descends into a nested directory', async () => {
    const base = await dir.openDirectory('ZH_Generals');
    expect((await base.list()).map((e) => e.name)).toEqual(['sub', 'INI.big']);
    expect(await bytesOf(await (await base.openDirectory('sub')).openFile('x.big'))).toEqual([5, 6]);
  });

  it('rejects a missing file and directory', async () => {
    await expect(dir.openFile('nope.big')).rejects.toThrow('no such file');
    await expect(dir.openDirectory('nope')).rejects.toThrow('no such directory');
  });
});

describe('fsaDirectory (File System Access API)', () => {
  const file = (name: string, data: number[]): FsaFileHandle => ({ kind: 'file', name, getFile: async () => new File([new Uint8Array(data)], name, { lastModified: 555 }) });
  const dir = (name: string, entries: Array<FsaFileHandle | FsaDirectoryHandle>): FsaDirectoryHandle => ({
    kind: 'directory', name,
    async *values() { for (const e of entries) yield e; },
    async getFileHandle(n) { const e = entries.find((x) => x.name === n && x.kind === 'file'); if (!e) throw new Error('NotFoundError'); return e as FsaFileHandle; },
    async getDirectoryHandle(n) { const e = entries.find((x) => x.name === n && x.kind === 'directory'); if (!e) throw new Error('NotFoundError'); return e as FsaDirectoryHandle; },
  });
  const root = dir('ZH', [file('a.big', [7, 8, 9]), dir('ZH_Generals', [file('b.big', [1])])]);

  it('lists entries with sizes for files only', async () => {
    expect(await fsaDirectory(root).list()).toEqual([{ name: 'a.big', kind: 'file', size: 3, mtime: 555 }, { name: 'ZH_Generals', kind: 'directory' }]);
  });
  it('reads file bytes and descends', async () => {
    const d = fsaDirectory(root);
    expect(await bytesOf(await d.openFile('a.big'))).toEqual([7, 8, 9]);
    expect(await bytesOf(await (await d.openDirectory('ZH_Generals')).openFile('b.big'))).toEqual([1]);
  });
  it('directoryFromInput dispatches on kind', async () => {
    expect(directoryFromInput({ kind: 'fsa', handle: root }).name).toBe('ZH');
    expect(directoryFromInput({ kind: 'files', files: [], root: 'R' }).name).toBe('R');
    expect(directoryFromInput({ kind: 'http', baseUrl: 'http://x/zh/' }).name).toBe('http://x/zh/');
  });
});

describe('httpDirectory (dev data endpoint)', () => {
  const listing = [{ name: 'W3D.big', kind: 'file', size: 10 }, { name: 'sub', kind: 'directory' }];
  const calls: string[] = [];
  const fetchFn: FetchFn = async (url, init) => {
    calls.push(`${init?.method ?? 'GET'} ${url} ${init?.headers?.Range ?? ''}`.trim());
    const ok = (body: Uint8Array, status = 200) => ({ ok: true, status, headers: { get: () => null }, arrayBuffer: async () => body.slice().buffer });
    if (url === 'http://h/zh/') return ok(new TextEncoder().encode(JSON.stringify(listing)));
    if (url === 'http://h/zh/sub/') return ok(new TextEncoder().encode('[]'));
    if (url === 'http://h/zh/W3D.big') return ok(new Uint8Array([0, 1, 2, 3]), 206);
    return { ok: false, status: 404, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) };
  };

  it('lists via GET on the directory URL and caches the listing', async () => {
    const d = httpDirectory('http://h/zh', 'zh', fetchFn);
    calls.length = 0;
    expect(await d.list()).toEqual(listing);
    await d.list();
    expect(calls).toEqual(['GET http://h/zh/']);
  });
  it('opens a file using the listed size (no HEAD) and a Range request', async () => {
    const d = httpDirectory('http://h/zh/', 'zh', fetchFn);
    const src = await d.openFile('W3D.big');
    expect(src.size).toBe(10);
    calls.length = 0;
    expect([...(await src.read(2, 4))]).toEqual([0, 1, 2, 3]);
    expect(calls).toEqual(['GET http://h/zh/W3D.big bytes=2-5']);
  });
  it('rejects unknown names without requesting them', async () => {
    const d = httpDirectory('http://h/zh/', 'zh', fetchFn);
    await expect(d.openFile('missing.big')).rejects.toThrow('no such file');
    await expect(d.openDirectory('W3D.big')).rejects.toThrow('no such directory');
  });
  it('opens a sub-directory', async () => {
    const sub = await httpDirectory('http://h/zh/', 'zh', fetchFn).openDirectory('sub');
    expect(await sub.list()).toEqual([]);
  });
});

describe('probeDevData', () => {
  const json = (body: string, ok = true): FetchFn => async () => ({ ok, status: ok ? 200 : 404, headers: { get: () => null }, arrayBuffer: async () => new TextEncoder().encode(body).buffer as ArrayBuffer });
  it('reads zh/base availability', async () => {
    expect(await probeDevData(json('{"zh":true,"base":false}'))).toEqual({ zh: true, base: false });
  });
  it('is null when the endpoint is absent (404, SPA html fallback, or network error)', async () => {
    expect(await probeDevData(json('', false))).toBeNull();
    expect(await probeDevData(json('<!doctype html><html>'))).toBeNull();
    expect(await probeDevData(async () => { throw new Error('offline'); })).toBeNull();
  });
});
