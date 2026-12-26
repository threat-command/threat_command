import { isSafePackPath } from '@threat-command/packs';

/**
 * Where the batch pipeline puts its files. Paths are relative to the output root and use '/'
 * ('zh-skin/models/avleopard.glb'). The Node implementation is `fsPackWriter`; tests and the viewer
 * use `MemoryPackWriter`. A writer never reads and never deletes.
 */
export interface PackWriter {
  write(path: string, bytes: Uint8Array): Promise<void>;
}

export class PackWriteError extends Error {
  constructor(readonly path: string, reason: string) {
    super(`cannot write "${path}": ${reason}`);
    this.name = 'PackWriteError';
  }
}

/** Throws unless `path` is a safe relative pack path (see `isSafePackPath`). */
export function assertWritablePath(path: string): void {
  if (!isSafePackPath(path)) throw new PackWriteError(path, 'must be relative, use "/" and contain no "." or ".." segments');
}

/** Keeps everything in memory. Writing the same path twice is a pipeline bug and throws. */
export class MemoryPackWriter implements PackWriter {
  readonly files = new Map<string, Uint8Array>();

  async write(path: string, bytes: Uint8Array): Promise<void> {
    assertWritablePath(path);
    if (this.files.has(path)) throw new PackWriteError(path, 'written twice');
    this.files.set(path, bytes);
  }

  paths(): string[] {
    return [...this.files.keys()].sort();
  }
}
