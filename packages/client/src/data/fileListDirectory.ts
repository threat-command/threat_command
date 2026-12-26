import { blobSource } from '@threat-command/formats';
import type { DataDirectory } from '@threat-command/importer';

interface Node { files: Map<string, File>; dirs: Map<string, Node> }

function buildTree(files: readonly File[], rootName: string, paths?: readonly string[]): Node {
  const root: Node = { files: new Map(), dirs: new Map() };
  for (const [i, f] of files.entries()) {
    // webkitRelativePath is "<picked folder>/a/b.big"; drop the picked folder name. A dropped folder passes the paths beside the files.
    const rel = paths?.[i] ?? ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name);
    const parts = rel.split('/').filter((p) => p !== '');
    if (parts[0] === rootName && parts.length > 1) parts.shift();
    const leaf = parts.pop();
    if (leaf === undefined) continue;
    let node = root;
    for (const p of parts) {
      let next = node.dirs.get(p);
      if (!next) { next = { files: new Map(), dirs: new Map() }; node.dirs.set(p, next); }
      node = next;
    }
    node.files.set(leaf, f);
  }
  return root;
}

function over(node: Node, name: string): DataDirectory {
  return {
    name,
    async list() {
      return [
        ...[...node.dirs.keys()].map((n) => ({ name: n, kind: 'directory' as const })),
        ...[...node.files].map(([n, f]) => ({ name: n, kind: 'file' as const, size: f.size, mtime: f.lastModified })),
      ];
    },
    async openFile(n) {
      const f = node.files.get(n);
      if (!f) throw new Error(`no such file: ${n}`);
      return blobSource(f);
    },
    async openDirectory(n) {
      const d = node.dirs.get(n);
      if (!d) throw new Error(`no such directory: ${n}`);
      return over(d, n);
    },
  };
}

/** DataDirectory over the File[] of an `<input type=file webkitdirectory>` (Firefox/Safari fallback). */
export function fileListDirectory(files: readonly File[], root: string, paths?: readonly string[]): DataDirectory {
  return over(buildTree(files, root, paths), root);
}
