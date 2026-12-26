import { blobSource } from '@threat-command/formats';
import type { DataDirectory } from '@threat-command/importer';

// Minimal structural types for the File System Access API (not in every lib.dom version).
export interface FsaFileHandle { readonly kind: 'file'; readonly name: string; getFile(): Promise<File> }
export interface FsaDirectoryHandle {
  readonly kind: 'directory';
  readonly name: string;
  values(): AsyncIterable<FsaFileHandle | FsaDirectoryHandle>;
  getFileHandle(name: string): Promise<FsaFileHandle>;
  getDirectoryHandle(name: string): Promise<FsaDirectoryHandle>;
}

/** DataDirectory over a FileSystemDirectoryHandle. Handles are structured-cloneable into workers. */
export function fsaDirectory(handle: FsaDirectoryHandle): DataDirectory {
  return {
    name: handle.name,
    async list() {
      const out: Array<{ name: string; kind: 'file' | 'directory'; size?: number; mtime?: number }> = [];
      for await (const e of handle.values()) {
        if (e.kind === 'file') {
          const f = await e.getFile();
          out.push({ name: e.name, kind: 'file', size: f.size, mtime: f.lastModified });
        }
        else out.push({ name: e.name, kind: 'directory' });
      }
      return out;
    },
    async openFile(name) {
      return blobSource(await (await handle.getFileHandle(name)).getFile());
    },
    async openDirectory(name) {
      return fsaDirectory(await handle.getDirectoryHandle(name));
    },
  };
}

/** Opens the native read-only folder picker (Chromium). Must be called from a user gesture. */
export async function pickDirectory(): Promise<FsaDirectoryHandle> {
  const w = window as unknown as { showDirectoryPicker?: (o: { mode: 'read' }) => Promise<FsaDirectoryHandle> };
  if (!w.showDirectoryPicker) throw new Error('showDirectoryPicker is not available in this browser; use the folder input fallback');
  return w.showDirectoryPicker({ mode: 'read' });
}
