// The intake (docs/plans/two-paths.md 5.1): the screen that takes the player's Zero Hour copy ONCE and turns it into an install in the content store. A plain DOM screen in our own
// look (the 2050 designer may restyle it): pick a folder, check it with the importer's detector, choose where the data lives, convert with a progress bar, keep it, offer a backup.
//
// PRIVACY (TP-D5): this file never calls fetch, XMLHttpRequest, sendBeacon or WebSocket; everything the player hands over stays in the browser (apps/game/tests/privacy.test.ts).
// It loads the importer only when a copy is actually checked or converted (a dynamic import), never to draw itself.
import './intake.css';
import { ZH_SCOPE } from '../boot/needs';
import type { DetectReport } from '@threat-command/importer';
import type { DirectoryInput } from '@threat-command/client/data/directory';
import type { FsaDirectoryHandle } from '@threat-command/client/data/fsaDirectory';
import { startInstall, InstallStopped } from '@threat-command/client/install/installClient';
import type { RunningInstall } from '@threat-command/client/install/installClient';
import { importBackup, readBackupHeader } from '@threat-command/client/store/backup';
import { updateLibrary, readLibrary, findInstall } from '@threat-command/client/store/library';
import { openTarget } from '@threat-command/client/store/target';
import type { StoreTarget } from '@threat-command/client/store/target';
import { requestPersistence } from '@threat-command/client/store/persist';
import type { PersistState } from '@threat-command/client/store/persist';
import { KEYS, openIdbKeyValue } from '@threat-command/client/store/handle';
import { saveBackupFile } from './backupFile';
import { CURRENT_IMPORTER_VERSION, GAME, installLayout, canChooseFolder, chooseLibraryFolder, inspectLibrary, rememberSummary, rememberTarget } from './library';
import type { ChosenFolder, LibraryState } from './library';
import { collectDrop } from './drop';
import type { Dropped } from './drop';

type Installed = Extract<LibraryState, { kind: 'installed' }>;

export interface IntakeOptions {
  parent: HTMLElement;
  /** The install is ready: start the game from it. */
  onInstalled(state: Installed): void;
  /** Dev server only: the dev data endpoint answers, so "Install from the dev data" is offered as a source (the plan lists it first when the probe answers). */
  devSource?: { zh: DirectoryInput; base: DirectoryInput | null; label: string };
  /** An unfinished install to continue, or a reason the screen opened (a refresh). */
  note?: string;
  /** Start with this copy already chosen (Manage > Re-import with a remembered folder). */
  source?: { zh: DirectoryInput; label: string };
  /** Start with this backup file already chosen (Manage > Load a backup file). */
  backup?: File;
  /** Called when the player leaves without installing. */
  onCancel?(): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  e.append(...kids);
  return e;
};
const button = (label: string, cls: string, on: () => void): HTMLButtonElement => {
  const b = el('button', cls, label);
  b.type = 'button';
  b.addEventListener('click', on);
  return b;
};

/** Plain words for the phases the conversion reports, and how much of the bar each one fills. */
const PHASES: readonly { key: string; label: string; weight: number }[] = [
  { key: 'Opening archives', label: 'Opening your game files', weight: 3 },
  { key: 'w3d', label: 'Converting models and textures', weight: 55 },
  { key: 'visual-states', label: 'Building the units', weight: 12 },
  { key: 'rules', label: 'Reading the rules', weight: 3 },
  { key: 'audio', label: 'Converting sounds', weight: 8 },
  { key: 'skin-docs', label: 'Effects and screens', weight: 4 },
  { key: 'maps', label: 'Converting the maps', weight: 10 },
  { key: 'Music and look files', label: 'Copying music and effects', weight: 5 },
];

export function mountIntake(o: IntakeOptions): { destroy(): void } {
  const root = el('div', 'ik');
  root.id = 'intake';
  const panel = el('div', 'ik-panel');
  root.append(panel);
  o.parent.append(root);
  let running: RunningInstall | null = null;

  // what the player handed over so far
  let source: { zh: DirectoryInput; base: DirectoryInput | null; label: string } | null = null;
  let pool: File[] = []; // dropped .big files
  let report: DetectReport | null = null;

  const show = (...kids: (Node | string)[]): void => { panel.replaceChildren(...kids); };
  const title = (t: string, sub?: string): Node[] => [el('h1', 'ik-title', t), ...(sub === undefined ? [] : [el('p', 'ik-sub', sub)])];
  const fail = (message: string): void => show(...title('Something went wrong'), el('p', 'ik-error', message), button('Back', 'ik-btn', choose));

  // ── 1. choose what to hand over ────────────────────────────────────────────────
  function choose(): void {
    report = null;
    const picks = el('div', 'ik-picks');
    const hasPicker = typeof (window as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
    if (hasPicker) picks.append(button('Choose the Zero Hour folder', 'ik-btn primary', () => void pickSourceFolder()));
    const folderInput = el('input', 'ik-hidden');
    folderInput.type = 'file';
    folderInput.id = 'ik-folder-input';
    (folderInput as HTMLInputElement & { webkitdirectory: boolean }).webkitdirectory = true;
    folderInput.addEventListener('change', () => { const files = [...(folderInput.files ?? [])]; if (files.length > 0) void fromFolderFiles(files); });
    picks.append(button(hasPicker ? 'Choose a folder (any browser)' : 'Choose the Zero Hour folder', hasPicker ? 'ik-btn' : 'ik-btn primary', () => folderInput.click()), folderInput);

    const bigInput = el('input', 'ik-hidden');
    bigInput.type = 'file';
    bigInput.multiple = true;
    bigInput.accept = '.big,.bak';
    bigInput.id = 'ik-big-input';
    bigInput.addEventListener('change', () => { void addBigFiles([...(bigInput.files ?? [])]); });
    const backupInput = el('input', 'ik-hidden');
    backupInput.type = 'file';
    backupInput.id = 'ik-backup-input';
    backupInput.addEventListener('change', () => { const f = backupInput.files?.[0]; if (f) void fromBackup(f); });
    picks.append(button('Choose .big files', 'ik-btn', () => bigInput.click()), bigInput);

    const drop = el('div', 'ik-drop', 'Or drop your Zero Hour folder, or its .big files, here.');
    drop.id = 'ik-drop';
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.classList.remove('over');
      if (e.dataTransfer !== null) void collectDrop(e.dataTransfer).then(onDropped, (err: unknown) => fail(err instanceof Error ? err.message : String(err)));
    });

    const more = el('div', 'ik-picks small');
    more.append(button('I have a backup file', 'ik-link', () => backupInput.click()), backupInput);
    if (canChooseFolder()) more.append(button('Find my game folder', 'ik-link', () => void findFolder()));
    if (o.devSource !== undefined) more.append(button('Install from the dev data (this server)', 'ik-link', () => { source = o.devSource ?? null; void check(); }));
    if (o.onCancel !== undefined) more.append(button('Back', 'ik-link', o.onCancel));

    show(
      ...title('Add your copy of Zero Hour', 'The game plays from your own game files. They are read once, converted in this browser, and never leave it.'),
      el('p', 'ik-scope', ZH_SCOPE),
      ...(o.note === undefined ? [] : [el('p', 'ik-note', o.note)]),
      picks, drop,
      el('p', 'ik-hint', 'Pick the folder that holds INIZH.big (the Generals base game is found inside it, or asked for next). Nothing is uploaded: you can disconnect from the network and it works the same.'),
      more,
    );
  }

  async function pickSourceFolder(): Promise<void> {
    try {
      const w = window as unknown as { showDirectoryPicker(o: { mode: 'read' }): Promise<FsaDirectoryHandle> };
      const handle = await w.showDirectoryPicker({ mode: 'read' });
      source = { zh: { kind: 'fsa', handle }, base: null, label: handle.name };
      // remember the source folder so a later refresh is one click (the handle is read-only)
      const kv = await openIdbKeyValue();
      if (kv !== null) await kv.set(KEYS.source, handle).catch(() => undefined);
      await check();
    } catch (e) {
      if (!(e instanceof Error && e.name === 'AbortError')) fail(e instanceof Error ? e.message : String(e));
    }
  }

  async function fromFolderFiles(files: File[]): Promise<void> {
    const rel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
    const rootName = rel.split('/')[0] ?? '';
    source = { zh: { kind: 'files', files, root: rootName }, base: null, label: rootName || 'the folder you chose' };
    await check();
  }

  function onDropped(d: Dropped): void {
    if (d.folder !== null) { source = { zh: d.folder, base: null, label: d.label }; void check(); return; }
    void addBigFiles(d.files);
  }

  async function addBigFiles(files: File[]): Promise<void> {
    if (files.length === 0) return;
    const names = new Set(pool.map((f) => f.name.toLowerCase()));
    pool = [...pool, ...files.filter((f) => !names.has(f.name.toLowerCase()))];
    const { classifyDropped } = await import('@threat-command/importer');
    const split = classifyDropped(pool.map((f) => ({ name: f.name, size: f.size })));
    const pick = (list: string[]): File[] => pool.filter((f) => list.includes(f.name));
    source = { zh: { kind: 'files', files: pick(split.zh), root: '' }, base: split.base.length === 0 ? null : { kind: 'files', files: pick(split.base), root: '' }, label: `${pool.length} dropped file${pool.length === 1 ? '' : 's'}` };
    await check(true);
  }

  // ── 2. check the copy ──────────────────────────────────────────────────────────
  async function check(dropped = false): Promise<void> {
    if (source === null) return;
    show(...title('Checking your copy…'));
    try {
      const [{ detectInstall }, { directoryFromInput }] = await Promise.all([import('@threat-command/importer'), import('@threat-command/client/data/directory')]);
      const zh = directoryFromInput(source.zh);
      report = await detectInstall(zh, source.base === null ? {} : { base: directoryFromInput(source.base) });
      showReport(dropped);
    } catch (e) {
      fail(`Could not read that folder: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  function showReport(dropped: boolean): void {
    const r = report as DetectReport;
    const list = el('ul', 'ik-messages');
    for (const m of r.messages) list.append(el('li', `ik-msg ${m.level}`, m.text));
    const actions = el('div', 'ik-actions');
    if (r.verdict === 'ready') {
      if (r.messages.every((m) => m.level === 'info')) list.append(el('li', 'ik-msg ok', 'This looks like a complete copy of Command & Conquer Generals: Zero Hour.'));
      actions.append(button(r.messages.some((m) => m.level === 'warn') ? 'Continue anyway' : 'Continue', 'ik-btn primary', where));
    } else if (r.verdict === 'needs-base') {
      actions.append(button('Pick the Generals folder', 'ik-btn primary', () => void pickBase()));
    }
    if (dropped) actions.append(el('span', 'ik-hint', 'Drop more .big files to add them.'));
    actions.append(button('Choose another copy', 'ik-btn', () => { source = null; pool = []; choose(); }));
    show(...title(r.verdict === 'blocked' ? 'This copy cannot be used' : r.verdict === 'needs-base' ? 'One more folder is needed' : 'Your copy', source?.label), list, actions);
  }

  async function pickBase(): Promise<void> {
    const input = el('input', 'ik-hidden');
    input.type = 'file';
    (input as HTMLInputElement & { webkitdirectory: boolean }).webkitdirectory = true;
    input.addEventListener('change', () => {
      const files = [...(input.files ?? [])];
      if (files.length === 0 || source === null) return;
      source = { ...source, base: { kind: 'files', files, root: ((files[0] as File & { webkitRelativePath?: string }).webkitRelativePath ?? '').split('/')[0] ?? '' } };
      void check();
    });
    const w = window as unknown as { showDirectoryPicker?: (o: { mode: 'read' }) => Promise<FsaDirectoryHandle> };
    if (w.showDirectoryPicker !== undefined) {
      try { const handle = await w.showDirectoryPicker({ mode: 'read' }); if (source !== null) { source = { ...source, base: { kind: 'fsa', handle } }; await check(); } } catch (e) { if (!(e instanceof Error && e.name === 'AbortError')) fail(String(e)); }
    } else input.click();
  }

  // ── 3. where the data lives ────────────────────────────────────────────────────
  let choice: 'folder' | 'opfs' = canChooseFolder() ? 'folder' : 'opfs';
  function where(): void {
    const folderOk = canChooseFolder();
    const radio = (value: 'folder' | 'opfs', head: string, text: string, disabled = false): HTMLLabelElement => {
      const input = el('input', 'ik-radio');
      input.type = 'radio';
      input.name = 'where';
      input.value = value;
      input.checked = choice === value;
      input.disabled = disabled;
      input.addEventListener('change', () => { choice = value; });
      return el('label', `ik-option${disabled ? ' off' : ''}`, input, el('span', 'ik-opt-text', el('strong', '', head), el('span', '', text)));
    };
    const need = el('p', 'ik-hint', 'The converted game takes about 1.5 GB.');
    void navigator.storage?.estimate?.().then((e) => {
      if (e.quota !== undefined && e.usage !== undefined) need.textContent = `The converted game takes about 1.5 GB. This browser lets this site use up to ${(e.quota / 1e9).toFixed(0)} GB.`;
    }).catch(() => undefined);
    show(
      ...title('Where should the game data go?'),
      radio('folder', 'A folder you choose (recommended)', folderOk
        ? 'For example Documents/Threat Command. Clearing your browser data does not delete it, other Chromium browsers can use it, and you can see the files. Pick a folder that is not synced to a cloud drive: it is large.'
        : 'This browser cannot save to a folder you choose (only Chrome, Edge and other Chromium browsers can). Use browser storage and save a backup file.', !folderOk),
      radio('opfs', 'Browser storage', 'Kept inside this browser. Clearing site data deletes it; a backup file brings it back.'),
      need,
      el('div', 'ik-actions', button('Convert my copy', 'ik-btn primary', () => void start()), button('Back', 'ik-btn', () => showReport(false))),
    );
  }

  // ── 4. convert ─────────────────────────────────────────────────────────────────
  async function start(): Promise<void> {
    if (source === null || report === null) return;
    const src = source;
    const rep = report;
    try {
      let chosen: ChosenFolder | null = null;
      // the folder picker needs this click, so it runs before anything else
      if (choice === 'folder') {
        chosen = await chooseLibraryFolder();
        if (chosen === null) return;
      }
      const target: StoreTarget = chosen === null ? { kind: 'opfs' } : chosen.target;
      const store = await openTarget(target);
      const lib = await readLibrary(store).catch(() => null);
      const installId = lib?.games[GAME]?.pending ?? `i${Date.now().toString(36)}`;
      await updateLibrary(store, (l) => { l.games[GAME] = { ...(l.games[GAME] ?? {}), pending: installId }; });
      progressView();
      const worker = new Worker(new URL('../../../../packages/client/src/worker/installWorker.ts', import.meta.url), { type: 'module' });
      running = startInstall(worker, { zh: src.zh, base: src.base, target, layout: installLayout(), installId, report: { profile: rep.profile, edition: rep.edition, language: rep.language, messages: rep.messages, modArchives: rep.modArchives } }, onProgress);
      const manifest = await running.done;
      const previous = (await readLibrary(store))?.games[GAME]?.current;
      await updateLibrary(store, (l) => { l.games[GAME] = { current: manifest.installId }; });
      if (previous !== undefined && previous !== installId) void store.remove(`${GAME}/${previous}`).catch(() => undefined);
      await rememberTarget(chosen === null ? 'opfs' : chosen);
      const persist = chosen === null ? await requestPersistence() : null;
      const state = await inspectLibrary();
      if (state.kind !== 'installed') throw new Error('the install finished but cannot be read back');
      await rememberSummary(state.install, state.choice, chosen?.name ?? null);
      finished(state, persist);
    } catch (e) {
      if (e instanceof InstallStopped) { choose(); return; }
      fail(e instanceof Error ? e.message : String(e));
    }
  }

  const bar = el('div', 'ik-bar');
  const barFill = el('div', 'ik-bar-fill');
  bar.append(barFill);
  const phaseLine = el('p', 'ik-phase');
  const startedAt = Date.now();
  const finishedPhases = new Set<string>();
  function progressView(): void {
    barFill.style.width = '0%';
    phaseLine.textContent = 'Starting…';
    show(
      ...title('Converting your copy', 'This takes a few minutes, once. You can leave this page open in the background; if it is closed, starting again continues where it stopped.'),
      bar, phaseLine,
      el('div', 'ik-actions', button('Stop', 'ik-btn', () => running?.stop())),
    );
  }
  function onProgress(phase: string, done: number, total: number): void {
    if (done >= total) finishedPhases.add(phase);
    let filled = 0;
    const sum = PHASES.reduce((n, p) => n + p.weight, 0);
    for (const p of PHASES) filled += finishedPhases.has(p.key) ? p.weight : p.key === phase && total > 0 ? (p.weight * done) / total : 0;
    barFill.style.width = `${Math.min(99, (filled / sum) * 100).toFixed(1)}%`;
    const label = PHASES.find((p) => p.key === phase)?.label ?? phase;
    phaseLine.textContent = `${label}${total > 1 ? ` (${done} of ${total})` : ''}. ${Math.round((Date.now() - startedAt) / 1000)} s`;
  }

  // ── 5. keep it, offer a backup ─────────────────────────────────────────────────
  function finished(state: Installed, persist: PersistState | null): void {
    const lines: string[] = [`Installed: ${(state.install.manifest.bytes / 1e9).toFixed(1)} GB in ${state.store.label}.`];
    if (persist !== null) lines.push(persist.persisted ? 'Your browser will keep it until you remove it.' : 'Your browser did not promise to keep it, and may remove it if the disk gets full. A backup file protects you.');
    else lines.push('It lives in your folder: clearing browser data does not delete it.');
    const status = el('p', 'ik-note');
    status.hidden = true; // shown only once it has something to say
    const say = (text: string): void => { status.textContent = text; status.hidden = text === ''; };
    show(
      ...title('Your copy is installed'),
      ...lines.map((l) => el('p', 'ik-line', l)),
      el('p', 'ik-hint', 'Save a backup file now (optional): it restores the game in seconds on any browser, with no copy of the original needed. It holds converted game files, so keep it for yourself.'),
      status,
      el('div', 'ik-actions',
        button('Save a backup file', 'ik-btn', () => { say('Saving…'); void saveBackupFile(state.store, state.install.root, state.install.manifest).then((r) => { say(r === 'cancelled' ? '' : `Saved ${r}.`); }, (e: unknown) => { say(String(e)); }); }),
        button('Play', 'ik-btn primary', () => { destroy(); o.onInstalled(state); })),
    );
  }

  // ── backup file and "find my folder" ───────────────────────────────────────────
  async function fromBackup(file: File): Promise<void> {
    show(...title('Checking the backup file…'));
    try {
      const { header } = await readBackupHeader(file);
      if (header.game !== GAME) throw new Error('This backup is not a Zero Hour backup.');
      choice = canChooseFolder() ? 'folder' : 'opfs';
      showBackupWhere(file, header.files.length);
    } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
  }

  function showBackupWhere(file: File, count: number): void {
    const folderOk = canChooseFolder();
    show(
      ...title('Load the backup file', `${count} files, ${(file.size / 1e9).toFixed(1)} GB. No conversion and no copy of the original is needed.`),
      el('p', 'ik-hint', folderOk ? 'Put it in a folder you choose (recommended) or in browser storage.' : 'It goes into browser storage.'),
      el('div', 'ik-actions',
        ...(folderOk ? [button('Load into a folder…', 'ik-btn primary', () => void loadBackup(file, 'folder'))] : []),
        button('Load into browser storage', folderOk ? 'ik-btn' : 'ik-btn primary', () => void loadBackup(file, 'opfs')),
        button('Back', 'ik-btn', choose)),
    );
  }

  async function loadBackup(file: File, where: 'folder' | 'opfs'): Promise<void> {
    try {
      const chosen = where === 'folder' ? await chooseLibraryFolder() : null;
      if (where === 'folder' && chosen === null) return;
      const store = await openTarget(chosen === null ? { kind: 'opfs' } : chosen.target);
      progressView();
      phaseLine.textContent = 'Copying the backup…';
      const t0 = Date.now();
      const { manifest } = await importBackup(file, store, (d, t) => { barFill.style.width = `${((d / t) * 99).toFixed(1)}%`; phaseLine.textContent = `Copying the backup (${d} of ${t} files). ${Math.round((Date.now() - t0) / 1000)} s`; });
      await updateLibrary(store, (l) => { l.games[GAME] = { current: manifest.installId }; });
      await rememberTarget(chosen === null ? 'opfs' : chosen);
      const persist = chosen === null ? await requestPersistence() : null;
      const state = await inspectLibrary();
      if (state.kind !== 'installed') throw new Error('the backup was copied but cannot be read back');
      await rememberSummary(state.install, state.choice, chosen?.name ?? null);
      finished(state, persist);
    } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
  }

  async function findFolder(): Promise<void> {
    try {
      const chosen = await chooseLibraryFolder();
      if (chosen === null) return;
      const store = await openTarget(chosen.target);
      const found = (await readLibrary(store).catch(() => null)) === null ? null : await findInstall(store, GAME, { importerVersion: CURRENT_IMPORTER_VERSION });
      if (found === null) { fail(`There is no Zero Hour install in "${chosen.name}". Pick the folder that holds library.json.`); return; }
      await rememberTarget(chosen);
      const state = await inspectLibrary();
      if (state.kind !== 'installed') throw new Error('that folder cannot be read');
      await rememberSummary(state.install, state.choice, chosen.name);
      destroy();
      o.onInstalled(state);
    } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
  }

  function destroy(): void { running?.stop(); root.remove(); }
  if (o.backup !== undefined) void fromBackup(o.backup);
  else if (o.source !== undefined) { source = { zh: o.source.zh, base: null, label: o.source.label }; void check(); }
  else choose();
  return { destroy };
}
