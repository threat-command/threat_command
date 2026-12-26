// An in-memory FileSystemDirectoryHandle with the API surface the store uses, including the error names a browser throws (NotFoundError). Test-only.
import type { FsDirectoryHandleLike, FsFileHandleLike } from '../../src/store/handleStore';

class NotFound extends Error { constructor(m: string) { super(m); this.name = 'NotFoundError'; } }

interface Opts { createWritable?: boolean; syncAccess?: boolean; permission?: 'granted' | 'prompt' | 'denied'; onRequest?: () => 'granted' | 'prompt' | 'denied' }

export function fakeDirectory(name = 'root', opts: Opts = {}, tree: Map<string, Uint8Array | Map<string, unknown>> = new Map(), calls = { createWritable: 0, sync: 0, request: 0 }, shared = { permission: opts.permission ?? 'granted' as 'granted' | 'prompt' | 'denied' }): FsDirectoryHandleLike & { tree: typeof tree; calls: { createWritable: number; sync: number; request: number } } {
  const file = (fname: string): FsFileHandleLike => ({
    kind: 'file',
    name: fname,
    async getFile() {
      const b = tree.get(fname);
      if (!(b instanceof Uint8Array)) throw new NotFound(fname);
      return new File([b as BlobPart], fname);
    },
    ...(opts.createWritable === false ? {} : {
      async createWritable() {
        calls.createWritable++;
        return { async write(d: Uint8Array) { tree.set(fname, d.slice()); }, async close() { /* whole on close */ } };
      },
    }),
    ...(opts.syncAccess === true ? {
      async createSyncAccessHandle() {
        calls.sync++;
        let buf = new Uint8Array(0);
        return { truncate(n: number) { buf = buf.slice(0, n); }, write(d: Uint8Array) { buf = d.slice(); tree.set(fname, buf); return d.length; }, flush() {}, close() {} };
      },
    } : {}),
  });
  const dir: FsDirectoryHandleLike & { tree: typeof tree; calls: typeof calls } = {
    kind: 'directory',
    name,
    tree,
    calls,
    async *values() {
      for (const [n, v] of tree) yield v instanceof Uint8Array ? file(n) : fakeDirectory(n, opts, v as Map<string, Uint8Array | Map<string, unknown>>, calls, shared);
    },
    async getDirectoryHandle(n, o) {
      let v = tree.get(n);
      if (v === undefined) {
        if (o?.create !== true) throw new NotFound(n);
        v = new Map();
        tree.set(n, v);
      }
      if (v instanceof Uint8Array) { const e = new Error('type mismatch'); e.name = 'TypeMismatchError'; throw e; }
      return fakeDirectory(n, opts, v as Map<string, Uint8Array | Map<string, unknown>>, calls, shared);
    },
    async getFileHandle(n, o) {
      const v = tree.get(n);
      if (v === undefined) {
        if (o?.create !== true) throw new NotFound(n);
        tree.set(n, new Uint8Array(0));
      } else if (!(v instanceof Uint8Array)) { const e = new Error('type mismatch'); e.name = 'TypeMismatchError'; throw e; }
      return file(n);
    },
    async removeEntry(n) { if (!tree.delete(n)) throw new NotFound(n); },
    async queryPermission() { return shared.permission; },
    async requestPermission() { calls.request++; shared.permission = opts.onRequest?.() ?? 'granted'; return shared.permission; },
  };
  return dir;
}
