// Reading a drop onto the intake (docs/plans/two-paths.md 5.1): a dropped FOLDER (Chromium gives a handle that stays usable; Firefox and Safari give a read-only entry tree) or dropped
// `.big` FILES. Pure DOM, no network. `DataTransferItem` calls must happen synchronously inside the drop event, before the first await.
import type { DirectoryInput } from '@threat-command/client/data/directory';
import type { FsaDirectoryHandle } from '@threat-command/client/data/fsaDirectory';

export interface Dropped {
  /** a dropped folder as a source, or null when only files were dropped */
  folder: DirectoryInput | null;
  label: string;
  files: File[];
}

interface EntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
  file?(ok: (f: File) => void, err: (e: unknown) => void): void;
  createReader?(): { readEntries(ok: (e: EntryLike[]) => void, err: (e: unknown) => void): void };
}

const fileOf = (e: EntryLike): Promise<File> => new Promise((ok, err) => (e.file as NonNullable<EntryLike['file']>)(ok, err));

async function walkEntry(e: EntryLike, into: { files: File[]; paths: string[] }): Promise<void> {
  if (e.isFile) { into.files.push(await fileOf(e)); into.paths.push(e.fullPath.replace(/^\//, '')); return; }
  const reader = (e.createReader as NonNullable<EntryLike['createReader']>)();
  for (;;) {
    // readEntries returns at most ~100 entries per call: ask until it returns none
    const batch = await new Promise<EntryLike[]>((ok, err) => reader.readEntries(ok, err));
    if (batch.length === 0) return;
    for (const child of batch) await walkEntry(child, into);
  }
}

export async function collectDrop(dt: DataTransfer): Promise<Dropped> {
  const items = [...dt.items].filter((i) => i.kind === 'file');
  type WithHandle = DataTransferItem & { getAsFileSystemHandle?: () => Promise<{ kind: string; name: string } | null> };
  // start every lookup now: the items are gone after the first await
  const handles = items.map((i) => ((i as WithHandle).getAsFileSystemHandle?.() ?? Promise.resolve(null)));
  const entries = items.map((i) => (i as DataTransferItem & { webkitGetAsEntry?: () => EntryLike | null }).webkitGetAsEntry?.() ?? null);
  const plain = items.map((i) => i.getAsFile());

  const resolved = await Promise.all(handles);
  const dir = resolved.find((h) => h !== null && h.kind === 'directory');
  if (dir) return { folder: { kind: 'fsa', handle: dir as unknown as FsaDirectoryHandle }, label: dir.name, files: [] };

  const folderEntry = entries.find((e) => e !== null && e.isDirectory);
  if (folderEntry) {
    const into = { files: [] as File[], paths: [] as string[] };
    await walkEntry(folderEntry, into);
    return { folder: { kind: 'files', files: into.files, root: folderEntry.name, paths: into.paths }, label: folderEntry.name, files: [] };
  }
  const files = plain.filter((f): f is File => f !== null);
  if (files.length === 0) throw new Error('Nothing usable was dropped. Drop the Zero Hour folder, or its .big files.');
  return { folder: null, label: `${files.length} files`, files };
}
