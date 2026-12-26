import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import * as nodePath from 'node:path';
import { dirname } from 'node:path';
import { PackWriteError, assertWritablePath } from '../pipeline/packWriter';
import type { PackWriter } from '../pipeline/packWriter';

type PathApi = Pick<typeof nodePath, 'join' | 'resolve' | 'relative' | 'isAbsolute'>;

/**
 * The file a pack path lands on under `base`, or a PackWriteError when it would leave `base`. Compares with `relative`, not a `'/'` prefix, because a
 * Windows path separates with `\\` (`pathApi` is injectable so a test can use `path.win32` on any OS).
 */
export function packTarget(base: string, path: string, pathApi: PathApi = nodePath): string {
  const root = pathApi.resolve(base);
  const target = pathApi.join(root, ...path.split('/'));
  const rel = pathApi.relative(root, target);
  if (rel === '' || pathApi.isAbsolute(rel) || rel.split(/[\\/]/)[0] === '..') throw new PackWriteError(path, 'resolves outside the output directory');
  return target;
}

/**
 * Writes pack files under `root`, creating directories as needed. Paths are validated first, so nothing
 * can land outside `root`. Overwrites existing files (a re-run replaces the previous output byte for byte).
 */
export function fsPackWriter(root: string): PackWriter {
  const base = nodePath.resolve(root);
  const made = new Set<string>();
  return {
    async write(path, bytes) {
      assertWritablePath(path);
      const target = packTarget(base, path);
      const dir = dirname(target);
      if (!made.has(dir)) {
        await mkdir(dir, { recursive: true });
        made.add(dir);
      }
      await writeFile(target, bytes);
    },
  };
}

function digestTree(hashes: ReadonlyMap<string, string>): string {
  const h = createHash('sha256');
  for (const p of [...hashes.keys()].sort()) h.update(`${p}\0${hashes.get(p)}\n`);
  return h.digest('hex');
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/**
 * Wraps a writer and hashes what passes through. `treeHash()` is the sha256 of the sorted lines
 * `path NUL sha256(bytes) LF`: equal for two runs exactly when every file has the same name and bytes.
 */
export function hashingPackWriter(inner: PackWriter): PackWriter & { treeHash(): string; fileCount(): number } {
  const hashes = new Map<string, string>();
  return {
    async write(path, bytes) {
      await inner.write(path, bytes);
      hashes.set(path, sha256(bytes));
    },
    treeHash: () => digestTree(hashes),
    fileCount: () => hashes.size,
  };
}

/** Tree hash of an in-memory file set (same definition as `hashingPackWriter`). */
export function treeHashOf(files: ReadonlyMap<string, Uint8Array>): string {
  return digestTree(new Map([...files].map(([p, b]) => [p, sha256(b)] as const)));
}
