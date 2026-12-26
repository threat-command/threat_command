// Manage (docs/plans/two-paths.md 3.1): what was installed and from which archives, the space it uses, and Re-import, Save a backup file, Load a backup file, Remove. Plain DOM, no network.
import './intake.css';
import { openIdbKeyValue, KEYS, folderPermission } from '@threat-command/client/store/handle';
import type { FsDirectoryHandleLike } from '@threat-command/client/store/handleStore';
import type { DirectoryInput } from '@threat-command/client/data/directory';
import type { FsaDirectoryHandle } from '@threat-command/client/data/fsaDirectory';
import { updateLibrary } from '@threat-command/client/store/library';
import { saveBackupFile } from './backupFile';
import { GAME, attachExistingFolder, canChooseFolder, forgetLibrary, inspectLibrary } from './library';
import type { LibraryState } from './library';
import { mountStorage } from './storage';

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

export interface ManageOptions {
  parent: HTMLElement;
  state: LibraryState;
  /** The player closed Manage; `next` is the library as it is now. */
  onClose(next: LibraryState): void;
  /** Start the game from an installed library. */
  onPlay(state: Extract<LibraryState, { kind: 'installed' }>): void;
  /** Open the intake: a fresh install or a re-import (`backup`: with that file already chosen). */
  onIntake(opts: { note?: string; backup?: File; source?: { zh: DirectoryInput; label: string } }): void;
}

export function mountManage(o: ManageOptions): { destroy(): void } {
  const root = el('div', 'mg');
  root.id = 'manage-panel';
  const panel = el('div', 'ik-panel');
  root.append(panel);
  o.parent.append(root);
  const status = el('p', 'ik-note');
  status.hidden = true; // shown only once it has something to say
  const say = (text: string): void => { status.textContent = text; status.hidden = text === ''; };
  let state = o.state;

  const backupInput = el('input', 'ik-hidden');
  backupInput.type = 'file';
  backupInput.id = 'mg-backup-input';
  backupInput.addEventListener('change', () => { const f = backupInput.files?.[0]; if (f) { destroy(); o.onIntake({ backup: f }); } });

  function render(): void {
    const kids: Node[] = [el('h1', 'ik-title', 'Zero Hour (your copy)')];
    const actions = el('div', 'ik-actions');
    if (state.kind === 'installed') {
      const m = state.install.manifest;
      const archives = m.archives.map((a) => `${a.dir === 'base' ? 'Generals/' : ''}${a.name}`);
      kids.push(
        el('dl', 'mg-grid',
          el('dt', '', 'State'), el('dd', '', state.install.status.kind === 'current' ? 'Installed' : state.install.status.kind === 'refresh-available' ? 'Installed. A refresh is available.' : state.install.status.kind),
          el('dt', '', 'Size'), el('dd', '', `${(m.bytes / 1e9).toFixed(2)} GB, ${m.files} files`),
          el('dt', '', 'Where'), el('dd', '', state.choice === 'opfs' ? 'Browser storage' : state.store.label),
          el('dt', '', 'Installed'), el('dd', '', m.createdAt === '' ? 'unknown' : new Date(m.createdAt).toLocaleString()),
          el('dt', '', 'Copy'), el('dd', '', `${m.profile === 'modded' ? 'Modded INI' : 'Stock'}${m.edition ? `, ${m.edition}` : ''}, ${m.language}`),
          el('dt', '', 'Warnings'), el('dd', '', m.warnings.length === 0 ? 'none' : m.warnings.join(' ')),
        ),
        el('p', 'ik-hint', `Read from ${archives.length} archives:`),
        el('ul', 'mg-list', ...archives.map((a) => el('li', '', a))),
      );
      actions.append(
        button('Play', 'ik-btn primary', () => { destroy(); o.onPlay(state as Extract<LibraryState, { kind: 'installed' }>); }),
        button('Re-import', 'ik-btn', () => void reimport()),
        button('Save a backup file', 'ik-btn', () => { say('Saving…'); void saveBackupFile((state as Extract<LibraryState, { kind: 'installed' }>).store, (state as Extract<LibraryState, { kind: 'installed' }>).install.root, m).then((r) => { say(r === 'cancelled' ? '' : `Saved ${r}.`); }, (e: unknown) => { say(String(e)); }); }),
        button('Load a backup file', 'ik-btn', () => backupInput.click()),
        button('Where is my data', 'ik-btn', () => { const s = state as Extract<LibraryState, { kind: 'installed' }>; mountStorage(o.parent, s, (next) => { state = next; render(); }, () => render()); }),
        button('Remove', 'ik-btn danger', () => void remove()),
      );
    } else if (state.kind === 'needs-permission') {
      kids.push(el('p', 'ik-line', `Your game data is in the folder "${state.folderName}". The browser needs one click from you to open it again.`));
      actions.append(button('Allow access', 'ik-btn primary', () => void allow()), button('Find my game folder', 'ik-btn', () => void find()));
    } else if (state.kind === 'unavailable') {
      kids.push(el('p', 'ik-error', state.reason), el('p', 'ik-hint', 'A private window or blocked storage cannot keep the game data. Load a backup file for this session, or use a normal window.'));
      actions.append(button('Load a backup file', 'ik-btn', () => backupInput.click()));
    } else {
      kids.push(el('p', 'ik-line', 'Nothing is installed yet.'));
      actions.append(button('Add my copy', 'ik-btn primary', () => { destroy(); o.onIntake({}); }), button('Load a backup file', 'ik-btn', () => backupInput.click()));
      if (canChooseFolder()) actions.append(button('Find my game folder', 'ik-btn', () => void find()));
    }
    actions.append(button('Close', 'ik-btn', () => { destroy(); o.onClose(state); }), backupInput);
    panel.replaceChildren(...kids, status, actions);
  }

  async function allow(): Promise<void> {
    state = await inspectLibrary({ request: true });
    render();
  }
  async function find(): Promise<void> {
    try {
      const r = await attachExistingFolder();
      if (r === null) return;
      if (!r.ok) { say(r.message); return; }
      state = r.state;
      render();
    } catch (e) { say(e instanceof Error ? e.message : String(e)); }
  }
  async function reimport(): Promise<void> {
    // one click when the folder the copy came from is remembered and still allowed; otherwise the intake asks for it
    const kv = await openIdbKeyValue();
    const remembered = kv === null ? null : ((await kv.get(KEYS.source)) as FsDirectoryHandleLike | undefined);
    if (remembered !== undefined && remembered !== null) {
      const perm = await folderPermission(remembered, true, 'read').catch(() => 'denied' as const);
      if (perm === 'granted') { destroy(); o.onIntake({ source: { zh: { kind: 'fsa', handle: remembered as unknown as FsaDirectoryHandle }, label: remembered.name } }); return; }
    }
    destroy();
    o.onIntake({ note: 'Pick the folder your copy is in. The old install stays until the new one is finished.' });
  }
  async function remove(): Promise<void> {
    if (state.kind !== 'installed') return;
    if (!window.confirm('Remove the installed Zero Hour data? You can add your copy again or load a backup file. Your original game files are not touched.')) return;
    const s = state;
    try {
      await s.store.remove(`${GAME}/${s.install.installId}`);
      await updateLibrary(s.store, (l) => { delete l.games[GAME]; });
      if (s.choice === 'opfs') await forgetLibrary();
      state = await inspectLibrary();
      render();
    } catch (e) { say(e instanceof Error ? e.message : String(e)); }
  }

  function destroy(): void { root.remove(); }
  render();
  return { destroy };
}
