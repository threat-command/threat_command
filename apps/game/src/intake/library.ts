// The page's access to the player's library (docs/plans/two-paths.md section 12.3): which store holds the Zero Hour install, whether it can be read now, and how a folder is chosen or
// attached. The front door, the intake, Manage and the game's start-up all use these functions; none of them loads the importer.
//
// QA SEAM (dev server only): `?qa-library=opfs` makes the folder "pick" return a real FileSystemDirectoryHandle on a folder inside the browser's private storage; `?qa-library=http` makes it
// return the dev server's QA folder (survives "clear site data"). The native picker is an OS dialog automation cannot drive, and Brave has no showDirectoryPicker. Both are ignored in a production build.
import type { FsDirectoryHandleLike } from '@threat-command/client/store/handleStore';
import { KEYS, folderPermission, forgetFolder, openIdbKeyValue, recallChoice, recallFolder, rememberChoice, rememberFolder } from '@threat-command/client/store/handle';
import { knownGames } from '../content/manifests';
import type { ContentSet, PackLayout } from '@threat-command/client/content/contentSet';
import type { InstallSummary, KeyValue, StoreChoice } from '@threat-command/client/store/handle';
import type { ContentStore } from '@threat-command/client/store/contentStore';
import { findInstall, readLibrary } from '@threat-command/client/store/library';
import type { FoundInstall } from '@threat-command/client/store/library';
import { migrateInstall } from '@threat-command/client/store/migrate';
import { persistState } from '@threat-command/client/store/persist';
import type { PersistState } from '@threat-command/client/store/persist';
import { openTarget } from '@threat-command/client/store/target';
import type { StoreTarget } from '@threat-command/client/store/target';

/** `IMPORTER_VERSION` without loading the importer: bumped (here and there) only when the importer's OUTPUT changes. apps/game/tests/intake.test.ts compares the two. */
export const CURRENT_IMPORTER_VERSION = '0.2.0';
export const GAME = 'zh';

/** The pack directories of the install game, from its manifest (content/games/zh.json): the one place the page learns them. */
export const installLayout = (): PackLayout => (knownGames().get(GAME) as ContentSet).layout;

export type LibraryState =
  | { kind: 'unavailable'; reason: string }
  | { kind: 'none' }
  | { kind: 'needs-permission'; folderName: string; summary: InstallSummary | null }
  | { kind: 'installed'; store: ContentStore; choice: StoreChoice; install: FoundInstall; persist: PersistState | null };

const qaParam = (): string | null => (import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('qa-library') : null);

const supportsPicker = (): boolean => typeof (window as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
/** Can this browser write to a folder the player picks? Chromium only, plus the QA seams on the dev server. */
export const canChooseFolder = (): boolean => supportsPicker() || qaParam() !== null;

/** Opens the store the player chose, or says it needs a click for permission. `request` asks for it (from a click handler). */
async function openChosen(kv: KeyValue | null, request: boolean): Promise<{ kind: 'open'; store: ContentStore; choice: StoreChoice } | { kind: 'permission'; name: string } | { kind: 'none' } | { kind: 'unavailable'; reason: string }> {
  const choice = kv === null ? null : await recallChoice(kv);
  try {
    if (choice === 'folder' && kv !== null) {
      const handle = await recallFolder(kv);
      if (handle === null) return { kind: 'none' };
      const perm = await folderPermission(handle, request);
      if (perm !== 'granted') return { kind: 'permission', name: handle.name };
      return { kind: 'open', store: await openTarget({ kind: 'fsa', handle }), choice };
    }
    if (choice === 'qa-http' && import.meta.env.DEV) return { kind: 'open', store: await openTarget({ kind: 'qa-http', base: '/__gen/qa-library/' }), choice };
    return { kind: 'open', store: await openTarget({ kind: 'opfs' }), choice: 'opfs' };
  } catch (e) {
    return { kind: 'unavailable', reason: e instanceof Error ? e.message : String(e) };
  }
}

/** The state of the player's library: what the front door shows and what the game starts from. Opens nothing but the small IndexedDB records and the store. */
export async function inspectLibrary(opts: { request?: boolean } = {}): Promise<LibraryState> {
  const kv = await openIdbKeyValue();
  const opened = await openChosen(kv, opts.request === true);
  if (opened.kind === 'unavailable') return opened;
  if (opened.kind === 'none') return { kind: 'none' };
  if (opened.kind === 'permission') return { kind: 'needs-permission', folderName: opened.name, summary: kv === null ? null : (((await kv.get(KEYS.summary)) as InstallSummary | undefined) ?? null) };
  try {
    let install = await findInstall(opened.store, GAME, { importerVersion: CURRENT_IMPORTER_VERSION });
    if (install === null) return { kind: 'none' };
    if (install.status.kind === 'needs-migration') {
      const manifest = await migrateInstall(opened.store, install.root, install.manifest);
      install = { ...install, manifest, status: { kind: manifest.importerVersion === CURRENT_IMPORTER_VERSION ? 'current' : 'refresh-available', ...(manifest.importerVersion === CURRENT_IMPORTER_VERSION ? {} : { installed: manifest.importerVersion, current: CURRENT_IMPORTER_VERSION }) } as FoundInstall['status'] };
    }
    return { kind: 'installed', store: opened.store, choice: opened.choice, install, persist: opened.choice === 'opfs' ? await persistState() : null };
  } catch (e) {
    return { kind: 'unavailable', reason: e instanceof Error ? e.message : String(e) };
  }
}

/** One short line for the Zero Hour card. */
export function cardLine(s: LibraryState): string {
  switch (s.kind) {
    case 'unavailable': return `Not available in this window: ${s.reason}`;
    case 'none': return 'Not installed. Play adds your copy.';
    case 'needs-permission': return `Installed in your folder "${s.folderName}". Click Play to allow access.`;
    case 'installed': {
      const size = `${(s.install.manifest.bytes / 1e9).toFixed(1)} GB`;
      const where = s.choice === 'opfs' ? (s.persist?.persisted ? 'kept in this browser' : 'in this browser; it may be removed') : `in ${s.store.label}`;
      switch (s.install.status.kind) {
        case 'current': return `Installed, ${size}, ${where}.`;
        case 'refresh-available': return `Installed, ${size}, ${where}. Refresh available.`;
        case 'incomplete': return 'An install was started and not finished. Play continues it.';
        case 'too-new': return 'This install was made by a newer version of the game.';
        case 'needs-migration': return `Installed, ${size}. Upgrading it on open.`;
      }
    }
  }
}

/** The summary the card shows when the store cannot be opened yet, kept in IndexedDB after each install and refresh. */
export async function rememberSummary(install: FoundInstall, choice: StoreChoice, folderName: string | null): Promise<void> {
  const kv = await openIdbKeyValue();
  if (kv === null) return;
  const summary: InstallSummary = { game: GAME, installId: install.installId, importerVersion: install.manifest.importerVersion, bytes: install.manifest.bytes, store: choice, folderName, at: new Date().toISOString() };
  await kv.set(KEYS.summary, summary);
}

export interface ChosenFolder { target: StoreTarget; name: string; handle: FsDirectoryHandleLike | null }

/** The folder picker for the library (read AND write), or a QA stand-in. Must run from a click. Returns null when the player cancels. */
export async function chooseLibraryFolder(): Promise<ChosenFolder | null> {
  const qa = qaParam();
  if (import.meta.env.DEV && qa === 'http') return { target: { kind: 'qa-http', base: '/__gen/qa-library/' }, name: 'QA folder (dev server)', handle: null };
  if (qa === 'opfs') {
    const root = await (navigator.storage as unknown as { getDirectory(): Promise<FsDirectoryHandleLike> }).getDirectory();
    const handle = await root.getDirectoryHandle('qa-library', { create: true });
    return { target: { kind: 'fsa', handle }, name: handle.name, handle };
  }
  const w = window as unknown as { showDirectoryPicker?: (o: { mode: 'readwrite'; id: string; startIn: string }) => Promise<FsDirectoryHandleLike> };
  if (w.showDirectoryPicker === undefined) throw new Error('This browser cannot save to a folder you choose. Your data will live in browser storage; save a backup file to keep a copy.');
  try {
    const handle = await w.showDirectoryPicker({ mode: 'readwrite', id: 'threat-command-library', startIn: 'documents' });
    return { target: { kind: 'fsa', handle }, name: handle.name, handle };
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') return null;
    throw e;
  }
}

/** Makes a chosen folder (or the browser's storage) the library: remembered across visits, and what the front door reads. */
export async function rememberTarget(chosen: ChosenFolder | 'opfs'): Promise<void> {
  const kv = await openIdbKeyValue();
  if (kv === null) return;
  if (chosen === 'opfs') { await rememberChoice(kv, 'opfs'); return; }
  if (chosen.handle !== null) await rememberFolder(kv, chosen.handle);
  else await rememberChoice(kv, 'qa-http');
}

export async function forgetLibrary(): Promise<void> {
  const kv = await openIdbKeyValue();
  if (kv !== null) await forgetFolder(kv);
}

/**
 * "Find my game folder": attach a folder the player already filled (another browser, or this one before its site data was cleared). One pick; no conversion.
 * Returns the state when the folder holds an install, or a plain-words reason when it does not.
 */
export async function attachExistingFolder(): Promise<{ ok: true; state: Extract<LibraryState, { kind: 'installed' }> } | { ok: false; message: string } | null> {
  const chosen = await chooseLibraryFolder();
  if (chosen === null) return null;
  const store = await openTarget(chosen.target);
  const lib = await readLibrary(store).catch(() => null);
  const found = lib === null ? null : await findInstall(store, GAME, { importerVersion: CURRENT_IMPORTER_VERSION });
  if (found === null) return { ok: false, message: `There is no Zero Hour install in "${chosen.name}". Pick the folder that holds library.json.` };
  await rememberTarget(chosen);
  await rememberSummary(found, 'folder', chosen.name);
  return { ok: true, state: { kind: 'installed', store, choice: chosen.target.kind === 'qa-http' ? ('qa-http' as StoreChoice) : 'folder', install: found, persist: null } };
}


/**
 * The store downloaded 2050 content is kept in (DS-3): the library folder when the player chose one and it is readable now without a prompt, else the browser's private storage
 * (OPFS), else null (the caller keeps the files for the session only). It is the same store the Zero Hour install lives in, so the player has one place for their game data.
 */
export async function openContentStore(): Promise<ContentStore | null> {
  const kv = await openIdbKeyValue();
  const opened = await openChosen(kv, false);
  if (opened.kind === 'open') return opened.store;
  try { return await openTarget({ kind: 'opfs' }); } catch { return null; }
}
