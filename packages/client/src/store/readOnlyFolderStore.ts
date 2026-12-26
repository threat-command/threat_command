// Read-only folder mode (docs/plans/two-paths.md 12.3): Firefox and Safari cannot write to a chosen folder, but `<input type=file webkitdirectory>` and a dropped folder give
// read access to a library folder a Chromium browser made. The engine reads packs straight from those `File` objects; nothing is converted and the player is never asked to write.
import { ReadOnlyStoreError } from './contentStore';
import type { ContentStore, StoreEntry } from './contentStore';

interface Node { files: Map<string, File>; dirs: Map<string, Node> }

/** Builds the tree from `File[]` whose `webkitRelativePath` is "<picked folder>/a/b" (or from `[path, File]` pairs of a dropped folder); the picked folder's own name is dropped. */
export function treeFromFiles(files: readonly (File | readonly [string, File])[]): Node {
  const root: Node = { files: new Map(), dirs: new Map() };
  const entries = files.map((f) => (Array.isArray(f) ? ([f[0] as string, f[1] as File] as const) : ([(f as File & { webkitRelativePath?: string }).webkitRelativePath || (f as File).name, f as File] as const)));
  // the picked folder's name is the first segment of every path; drop it only when they all share it
  const firsts = new Set(entries.map(([p]) => p.split('/')[0]));
  const dropFirst = firsts.size === 1 && entries.every(([p]) => p.includes('/'));
  for (const [rel, file] of entries) {
    const parts = rel.split('/').filter((p) => p !== '');
    if (dropFirst) parts.shift();
    const leaf = parts.pop();
    if (leaf === undefined) continue;
    let node = root;
    for (const p of parts) {
      let next = node.dirs.get(p);
      if (next === undefined) { next = { files: new Map(), dirs: new Map() }; node.dirs.set(p, next); }
      node = next;
    }
    node.files.set(leaf, file);
  }
  return root;
}

export class ReadOnlyFolderStore implements ContentStore {
  readonly kind = 'readonly-folder';
  readonly writable = false;
  private readonly root: Node;
  constructor(files: readonly (File | readonly [string, File])[], readonly label = 'your library folder (read only)') { this.root = treeFromFiles(files); }

  private node(dir: string): Node | null {
    let n: Node | undefined = this.root;
    for (const p of dir === '' ? [] : dir.split('/')) { n = n.dirs.get(p); if (n === undefined) return null; }
    return n;
  }
  private file(path: string): File | null {
    const slash = path.lastIndexOf('/');
    return this.node(slash === -1 ? '' : path.slice(0, slash))?.files.get(slash === -1 ? path : path.slice(slash + 1)) ?? null;
  }
  async blob(path: string): Promise<Blob | null> { return this.file(path); }
  async read(path: string): Promise<Uint8Array | null> { const f = this.file(path); return f === null ? null : new Uint8Array(await f.arrayBuffer()); }
  async size(path: string): Promise<number | null> { return this.file(path)?.size ?? null; }
  async write(path: string): Promise<void> { throw new ReadOnlyStoreError(path); }
  async remove(path: string): Promise<void> { throw new ReadOnlyStoreError(path); }
  async list(dir: string): Promise<StoreEntry[]> {
    const n = this.node(dir);
    if (n === null) return [];
    return [...[...n.dirs.keys()].map((name) => ({ name, kind: 'directory' as const })), ...[...n.files].map(([name, f]) => ({ name, kind: 'file' as const, size: f.size }))];
  }
}
