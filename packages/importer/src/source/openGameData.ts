import { BigFormatError, buildVfsFromIndexes, readBigIndex } from '@threat-command/formats';
import type { IndexedVfsArchive } from '@threat-command/formats';
import type { DataDirectory, GameData, LoadPlan, OpenOptions } from '../contracts';
import { planLoadOrder } from './loadOrder';
import { withLooseMaps } from './looseMaps';

/** The VFS name of a planned archive: base-directory archives carry the `base:` prefix, as in `explicitArchives`. */
export function archiveName(entry: { file: string; dir: 'zh' | 'base' }): string {
  return entry.dir === 'base' ? `base:${entry.file}` : entry.file;
}

async function listFiles(dir: DataDirectory | null): Promise<string[]> {
  if (!dir) return [];
  return (await dir.list()).filter((e) => e.kind === 'file').map((e) => e.name);
}

/**
 * Finds the base Generals directory inside a Zero Hour directory: the first subdirectory (by name,
 * case-insensitive) that contains `W3D.big`. Returns null when there is none.
 */
export async function findBaseDirectory(zh: DataDirectory): Promise<DataDirectory | null> {
  const subdirs = (await zh.list()).filter((e) => e.kind === 'directory').map((e) => e.name).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  for (const name of subdirs) {
    const dir = await zh.openDirectory(name);
    if ((await listFiles(dir)).some((f) => f.toLowerCase() === 'w3d.big')) return dir;
  }
  return null;
}

/**
 * Builds the load plan, opens every planned archive and indexes it (headers and tables only), and
 * returns the VFS. An archive that is not a valid .big is moved from `plan.archives` to
 * `plan.excluded` with its error, and the import continues.
 */
export async function openGameData(zh: DataDirectory, base: DataDirectory | null, opts: OpenOptions): Promise<GameData> {
  const planned = planLoadOrder(await listFiles(zh), await listFiles(base), opts);
  const language = opts.language ?? 'English';

  const opened = await Promise.all(
    planned.archives.map(async (entry) => {
      const dir = entry.dir === 'zh' ? zh : base;
      if (!dir) throw new Error(`archive ${entry.file} is planned for the base directory but none was given`);
      const source = await dir.openFile(entry.file);
      try {
        const index = await readBigIndex(source);
        return { entry, archive: { name: archiveName(entry), source, index } satisfies IndexedVfsArchive };
      } catch (e) {
        if (e instanceof BigFormatError) return { entry, error: e.message };
        throw e;
      }
    }),
  );

  const archives: LoadPlan['archives'] = [];
  const excluded: LoadPlan['excluded'] = [...planned.excluded];
  const indexed: IndexedVfsArchive[] = [];
  for (const o of opened) {
    if ('error' in o) {
      excluded.push({ file: o.entry.file, dir: o.entry.dir, reason: `bad-archive: ${o.error}` });
    } else {
      archives.push(o.entry);
      indexed.push(o.archive);
    }
  }
  return { vfs: await withLooseMaps(buildVfsFromIndexes(indexed), [zh, base]), plan: { archives, excluded }, language, readLoose: (path) => readLooseFile([zh, base], path) };
}

/** A file under the install directory, found case-insensitively segment by segment; the first directory that has it wins. */
async function readLooseFile(dirs: readonly (DataDirectory | null)[], path: string): Promise<Uint8Array | null> {
  const parts = path.split(/[\\/]/).filter((p) => p !== '');
  for (const root of dirs) {
    if (root === null) continue;
    let dir: DataDirectory = root;
    let found = true;
    for (const [i, part] of parts.entries()) {
      const last = i === parts.length - 1;
      const entry = (await dir.list()).find((e) => e.name.toLowerCase() === part.toLowerCase() && e.kind === (last ? 'file' : 'directory'));
      if (entry === undefined) {
        found = false;
        break;
      }
      if (last) {
        const src = await dir.openFile(entry.name);
        return src.read(0, src.size);
      }
      dir = await dir.openDirectory(entry.name);
    }
    if (!found) continue;
  }
  return null;
}
