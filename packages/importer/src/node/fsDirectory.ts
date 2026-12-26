import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { DataDirectory } from '../contracts';
import { fsByteSource } from './fsByteSource';
import type { FsByteSource } from './fsByteSource';

export interface FsDirectory extends DataDirectory {
  /** Closes every file this directory (and the subdirectories opened through it) has opened. */
  close(): Promise<void>;
}

/** A read-only `DataDirectory` over a folder on disk. Nothing in here writes to the folder. */
export function fsDirectory(path: string): FsDirectory {
  const opened: FsByteSource[] = [];
  const children: FsDirectory[] = [];
  const name = path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path;
  return {
    name,
    async list() {
      const names = await readdir(path);
      const out: Array<{ name: string; kind: 'file' | 'directory'; size?: number; mtime?: number }> = [];
      for (const n of names) {
        let s;
        try {
          s = await stat(join(path, n)); // follows symlinks
        } catch {
          continue; // a dangling link or a file that vanished mid-listing
        }
        out.push(s.isDirectory() ? { name: n, kind: 'directory' } : { name: n, kind: 'file', size: s.size, mtime: Math.floor(s.mtimeMs) });
      }
      return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },
    async openFile(file) {
      const src = await fsByteSource(join(path, file));
      opened.push(src);
      return src;
    },
    async openDirectory(dir) {
      const child = fsDirectory(join(path, dir));
      children.push(child);
      return child;
    },
    async close() {
      await Promise.all([...opened.splice(0).map((s) => s.close()), ...children.splice(0).map((c) => c.close())]);
    },
  };
}
