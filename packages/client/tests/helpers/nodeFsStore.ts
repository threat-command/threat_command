// A ContentStore over a directory on disk, for tests that install the real game into a scratch folder (never the install, never the repo). Test-only.
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { openAsBlob } from 'node:fs';
import { checkStorePath } from '../../src/store/contentStore';
import type { ContentStore, StoreEntry } from '../../src/store/contentStore';

export class NodeFsStore implements ContentStore {
  readonly kind = 'folder';
  readonly writable = true;
  readonly label: string;
  constructor(private readonly root: string) {
    this.root = resolve(root);
    this.label = this.root;
  }
  private at(path: string): string { return join(this.root, path); }
  async read(path: string): Promise<Uint8Array | null> {
    try { return new Uint8Array(await readFile(this.at(path))); } catch (e) { if ((e as { code?: string }).code === 'ENOENT' || (e as { code?: string }).code === 'ENOTDIR') return null; throw e; }
  }
  async blob(path: string): Promise<Blob | null> {
    try { await stat(this.at(path)); return await openAsBlob(this.at(path)); } catch (e) { if ((e as { code?: string }).code === 'ENOENT') return null; throw e; }
  }
  async size(path: string): Promise<number | null> {
    try { return (await stat(this.at(path))).size; } catch (e) { if ((e as { code?: string }).code === 'ENOENT' || (e as { code?: string }).code === 'ENOTDIR') return null; throw e; }
  }
  async write(path: string, bytes: Uint8Array): Promise<void> {
    checkStorePath(path);
    const to = this.at(path);
    await mkdir(dirname(to), { recursive: true });
    const tmp = `${to}.tmp`;
    await writeFile(tmp, bytes);
    await rename(tmp, to);
  }
  async list(dir: string): Promise<StoreEntry[]> {
    try {
      return (await readdir(this.at(dir), { withFileTypes: true })).map((e) => ({ name: e.name, kind: e.isDirectory() ? ('directory' as const) : ('file' as const) }));
    } catch (e) { if ((e as { code?: string }).code === 'ENOENT') return []; throw e; }
  }
  async remove(path: string): Promise<void> { await rm(this.at(path), { recursive: true, force: true }); }
}
