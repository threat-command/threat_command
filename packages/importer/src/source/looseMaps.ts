import { normalizeVfsPath } from '@threat-command/formats';
import type { Vfs, VfsFile } from '@threat-command/formats';
import type { DataDirectory } from '../contracts';

/**
 * Maps a player put in the install's own `Maps/` folder (`Maps/<Name>/<Name>.map` and the files beside it), as EA's `MapCache::loadUserMaps` reads them from its map directory.
 * They are not in an archive, so they are not EA's: the VFS names their origin `loose:Maps`, and `listMaps` marks every map from there `official: false` (the setup screen's
 * Custom list). A key an archive already holds stays the archive's (EA's `updateCache` lets a standard map overwrite a user map of the same name).
 */
export const LOOSE_MAPS_ARCHIVE = 'loose:Maps';

export const isLooseMapFile = (f: VfsFile): boolean => f.archive === LOOSE_MAPS_ARCHIVE;

interface Loose { file: VfsFile; read(): Promise<Uint8Array> }

async function collect(dirs: readonly (DataDirectory | null)[]): Promise<Map<string, Loose>> {
  const out = new Map<string, Loose>();
  for (const root of dirs) {
    if (root === null) continue;
    const top = (await root.list()).find((e) => e.kind === 'directory' && e.name.toLowerCase() === 'maps');
    if (top === undefined) continue;
    const maps = await root.openDirectory(top.name);
    for (const folder of await maps.list()) {
      if (folder.kind !== 'directory') continue;
      const dir = await maps.openDirectory(folder.name);
      for (const f of await dir.list()) {
        if (f.kind !== 'file') continue;
        const path = `maps/${folder.name}/${f.name}`;
        const key = normalizeVfsPath(path);
        if (out.has(key)) continue; // the Zero Hour directory is read before the base game's
        out.set(key, {
          file: { key, path, archive: LOOSE_MAPS_ARCHIVE, size: f.size ?? 0 },
          read: async () => { const src = await dir.openFile(f.name); return src.read(0, src.size); },
        });
      }
    }
  }
  return out;
}

/** `vfs` plus the loose map files of the given install directories (none: `vfs` itself). */
export async function withLooseMaps(vfs: Vfs, dirs: readonly (DataDirectory | null)[]): Promise<Vfs> {
  const loose = await collect(dirs);
  for (const key of [...loose.keys()]) if (vfs.get(key) !== undefined) loose.delete(key);
  if (loose.size === 0) return vfs;
  const keys = [...loose.keys()].sort();
  return {
    archives: [...vfs.archives, LOOSE_MAPS_ARCHIVE],
    get: (path) => vfs.get(path) ?? loose.get(normalizeVfsPath(path))?.file,
    read: (path) => {
      const l = loose.get(normalizeVfsPath(path));
      return vfs.get(path) === undefined && l !== undefined ? l.read() : vfs.read(path);
    },
    list: (prefix) => {
      const p = normalizeVfsPath(prefix);
      const extra = keys.filter((k) => k.startsWith(p)).map((k) => loose.get(k)!.file);
      return extra.length === 0 ? vfs.list(prefix) : [...vfs.list(prefix), ...extra].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    },
    shadowedBy: (path) => vfs.shadowedBy(path),
  };
}
