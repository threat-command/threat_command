// Older installs on open (docs/plans/two-paths.md 4.3). Two different things can be older:
//   * the importer version (`importerVersion`): the install still PLAYS; the card says "Refresh available" and a refresh re-converts when the source is reachable;
//   * the store layout (`layout`): a migration upgrades the install in place from the files already there, with no source.
// A layout NEWER than this engine knows is refused with a message (a newer Threat Command made it), never guessed at.
import { INSTALL_FILE, STORE_LAYOUT, serializeManifest } from './installManifest';
import type { InstallManifestV0 } from './installManifest';
import { walk } from './contentStore';
import type { ContentStore } from './contentStore';

export interface EngineVersions { importerVersion: string; layout?: number }

export type InstallStatus =
  | { kind: 'current' }
  | { kind: 'refresh-available'; installed: string; current: string }
  | { kind: 'needs-migration'; from: number; to: number }
  | { kind: 'too-new'; layout: number }
  | { kind: 'incomplete' };

export function installStatus(m: InstallManifestV0, v: EngineVersions): InstallStatus {
  const layout = v.layout ?? STORE_LAYOUT;
  if (!m.complete) return { kind: 'incomplete' };
  if (m.layout > layout) return { kind: 'too-new', layout: m.layout };
  if (m.layout < layout) return { kind: 'needs-migration', from: m.layout, to: layout };
  if (m.importerVersion !== v.importerVersion) return { kind: 'refresh-available', installed: m.importerVersion, current: v.importerVersion };
  return { kind: 'current' };
}

/** One step from layout N to N+1. It sees the store and the install's folder and returns the manifest fields it changes. */
export type Migration = (ctx: { store: ContentStore; root: string; manifest: InstallManifestV0 }) => Promise<Partial<InstallManifestV0>>;

export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  // 0 -> 1: layout 0 had no size or file counts; count what is there
  0: async ({ store, root }) => {
    let bytes = 0;
    const files = await walk(store, root.replace(/\/$/, ''));
    for (const f of files) bytes += (await store.size(`${root}${f}`)) ?? 0;
    return { bytes, files: files.length };
  },
};

/** Runs the migrations from the install's layout up to `target` and rewrites install.json. A store that cannot be written is migrated in memory only (the play path needs the result, not the file). */
export async function migrateInstall(store: ContentStore, root: string, manifest: InstallManifestV0, target = STORE_LAYOUT, migrations: Readonly<Record<number, Migration>> = MIGRATIONS): Promise<InstallManifestV0> {
  if (manifest.layout > target) throw new Error(`this install was made by a newer Threat Command (layout ${manifest.layout}); update the game to use it`);
  let m = manifest;
  for (let from = manifest.layout; from < target; from++) {
    const step = migrations[from];
    if (step === undefined) throw new Error(`no migration from install layout ${from} to ${from + 1}`);
    m = { ...m, ...(await step({ store, root, manifest: m })), layout: from + 1 };
  }
  if (m !== manifest && store.writable) await store.write(`${root}${INSTALL_FILE}`, serializeManifest(m));
  return m;
}
