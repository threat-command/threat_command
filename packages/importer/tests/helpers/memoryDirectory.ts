import { memorySource } from '@threat-command/formats';
import { bigBytes, spySource } from '@threat-command/formats/testing';
import type { SpySource } from '@threat-command/formats/testing';
import type { BigFixtureFiles } from '@threat-command/formats/testing';
import type { DataDirectory } from '../../src/contracts';

export type MemoryTree = { [name: string]: Uint8Array | string | MemoryTree };

const isTree = (v: unknown): v is MemoryTree => typeof v === 'object' && v !== null && !(v instanceof Uint8Array);

/** An in-memory DataDirectory. Every file opened is wrapped in a spy; `opened` lists them in open order. */
export function memoryDirectory(tree: MemoryTree, name = 'root', opened: Array<{ name: string; spy: SpySource }> = []): DataDirectory & { opened: typeof opened } {
  return {
    name,
    opened,
    async list() {
      return Object.entries(tree).map(([n, v]) =>
        isTree(v) ? { name: n, kind: 'directory' as const } : { name: n, kind: 'file' as const, size: typeof v === 'string' ? v.length : v.length },
      );
    },
    async openFile(file) {
      const v = tree[file];
      if (v === undefined || isTree(v)) throw new Error(`no such file: ${file}`);
      const spy = spySource(memorySource(typeof v === 'string' ? Uint8Array.from(v, (c) => c.charCodeAt(0)) : v));
      opened.push({ name: file, spy });
      return spy;
    },
    async openDirectory(dir) {
      const v = tree[dir];
      if (!isTree(v)) throw new Error(`no such directory: ${dir}`);
      return memoryDirectory(v, dir, opened);
    },
  };
}

/** Shorthand for a synthetic .big archive (path to content). */
export const big = (files: BigFixtureFiles): Uint8Array => bigBytes(files);
