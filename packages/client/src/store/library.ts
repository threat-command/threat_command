// The library (docs/plans/two-paths.md 12.3): the folder the player's game data lives in, whether that is a folder they chose or the browser's private storage.
//
//   library.json                 gen.library/0: which install of which game is current
//   lock.json                    one writer at a time (lock.ts)
//   zh/<installId>/              the converted Zero Hour install: zh-rules/, zh-skin/, zh-maps/, install.json
//   backups/                     single-file backups, if the player makes them there
import { INSTALL_FILE, parseInstallManifest } from './installManifest';
import type { InstallManifestV0 } from './installManifest';
import type { ContentStore } from './contentStore';
import { installStatus } from './migrate';
import type { EngineVersions, InstallStatus } from './migrate';

export const LIBRARY_FILE = 'library.json';

export interface LibraryV0 {
  schema: 'gen.library/0';
  /** games -> the install the game plays from, and the one a conversion is filling */
  games: Record<string, { current?: string; pending?: string }>;
}

const dec = new TextDecoder();
const enc = new TextEncoder();

export const installRoot = (game: string, installId: string): string => `${game}/${installId}/`;

export async function readLibrary(store: ContentStore): Promise<LibraryV0 | null> {
  const bytes = await store.read(LIBRARY_FILE);
  if (bytes === null) return null;
  let v: unknown;
  try { v = JSON.parse(dec.decode(bytes)); } catch { throw new Error('library.json is not valid JSON'); }
  const o = v as { schema?: unknown; games?: unknown };
  if (o.schema !== 'gen.library/0' || typeof o.games !== 'object' || o.games === null) throw new Error('library.json is not a gen.library/0 document');
  return { schema: 'gen.library/0', games: o.games as LibraryV0['games'] };
}

export async function updateLibrary(store: ContentStore, change: (lib: LibraryV0) => void): Promise<LibraryV0> {
  const lib = (await readLibrary(store)) ?? { schema: 'gen.library/0' as const, games: {} };
  change(lib);
  await store.write(LIBRARY_FILE, enc.encode(`${JSON.stringify(lib, null, 2)}\n`));
  return lib;
}

export interface FoundInstall { game: string; installId: string; root: string; manifest: InstallManifestV0; status: InstallStatus }

/** The install a game plays from in a store, with its status; null when there is none (or its install.json is missing, which means an unfinished conversion). */
export async function findInstall(store: ContentStore, game: string, versions: EngineVersions): Promise<FoundInstall | null> {
  const lib = await readLibrary(store);
  const id = lib?.games[game]?.current;
  if (id === undefined) return null;
  const root = installRoot(game, id);
  const bytes = await store.read(`${root}${INSTALL_FILE}`);
  if (bytes === null) return null;
  const manifest = parseInstallManifest(bytes);
  return { game, installId: id, root, manifest, status: installStatus(manifest, versions) };
}
