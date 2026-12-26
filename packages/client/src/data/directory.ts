import type { DataDirectory } from '@threat-command/importer';
import { fsaDirectory, type FsaDirectoryHandle } from './fsaDirectory';
import { fileListDirectory } from './fileListDirectory';
import { httpDirectory } from './httpDirectory';

/** What the main thread sends to the worker to describe a folder (all structured-cloneable). */
export type DirectoryInput =
  | { kind: 'fsa'; handle: FsaDirectoryHandle }
  | { kind: 'files'; files: File[]; root: string; /** relative path of each file ('Folder/a/b.big'), for a dropped folder whose File objects carry none */ paths?: string[] }
  | { kind: 'http'; baseUrl: string };

export function directoryFromInput(input: DirectoryInput): DataDirectory {
  switch (input.kind) {
    case 'fsa': return fsaDirectory(input.handle);
    case 'files': return fileListDirectory(input.files, input.root, input.paths);
    case 'http': return httpDirectory(input.baseUrl, input.baseUrl);
  }
}
