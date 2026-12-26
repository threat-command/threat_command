// "Where is my data" (docs/plans/two-paths.md 12.3, work package DS-5): what the install is, where it lives, whether the browser promises to keep it, how much space it uses,
// and the two moves: into a folder the player chooses (Chromium), or back to the folder they already filled ("Find my game folder"). Plain DOM; no network.
import './intake.css';
import { copyInstall } from '@threat-command/client/store/transfer';
import { persistState, requestPersistence } from '@threat-command/client/store/persist';
import type { PersistState } from '@threat-command/client/store/persist';
import { openTarget } from '@threat-command/client/store/target';
import { GAME, attachExistingFolder, canChooseFolder, chooseLibraryFolder, inspectLibrary, rememberSummary, rememberTarget } from './library';
import type { LibraryState } from './library';

type Installed = Extract<LibraryState, { kind: 'installed' }>;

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
const gb = (n: number | null): string => (n === null ? 'unknown' : `${(n / 1e9).toFixed(2)} GB`);

export function mountStorage(parent: HTMLElement, state: Installed, onChange: (next: Installed) => void, onClose: () => void): { destroy(): void } {
  const root = el('div', 'mg');
  root.id = 'storage-panel';
  const panel = el('div', 'ik-panel');
  root.append(panel);
  parent.append(root);
  const status = el('p', 'ik-note');
  status.hidden = true; // shown only once it has something to say
  const say = (text: string): void => { status.textContent = text; status.hidden = text === ''; };

  async function render(s: Installed, persist: PersistState): Promise<void> {
    const where = s.choice === 'opfs' ? 'Browser storage (inside this browser; clearing site data deletes it)' : `A folder you chose: ${s.store.label}`;
    const kept = s.choice === 'opfs' ? (persist.persisted ? 'Yes: the browser keeps it until you remove it.' : persist.supported ? 'No: the browser may remove it if the disk gets full.' : 'This browser cannot promise it.') : 'It is in your folder, not in browser storage.';
    const grid = el('dl', 'mg-grid',
      el('dt', '', 'Game'), el('dd', '', 'Zero Hour (your copy)'),
      el('dt', '', 'Location'), el('dd', '', where),
      el('dt', '', 'Kept'), el('dd', '', kept),
      el('dt', '', 'Size'), el('dd', '', `${gb(s.install.manifest.bytes)} in ${s.install.manifest.files} files`),
      ...(s.choice === 'opfs' ? [el('dt', '', 'This site uses'), el('dd', '', `${gb(persist.usage)} of ${gb(persist.quota)} the browser allows`)] : []),
      el('dt', '', 'Made by'), el('dd', '', `importer ${s.install.manifest.importerVersion}${s.install.manifest.edition ? `, edition ${s.install.manifest.edition}` : ''}${s.install.manifest.profile === 'modded' ? ', a modded copy' : ''}`),
    );
    const actions = el('div', 'ik-actions');
    if (s.choice === 'opfs' && persist.supported && !persist.persisted) {
      actions.append(button('Ask the browser to keep it', 'ik-btn', () => { void requestPersistence().then((p) => render(s, p)); }));
    }
    if (s.choice === 'opfs' && canChooseFolder()) actions.append(button('Move to a folder…', 'ik-btn primary', () => void move(s)));
    if (canChooseFolder()) actions.append(button('Find my game folder…', 'ik-btn', () => void find()));
    actions.append(button('Close', 'ik-btn', () => { destroy(); onClose(); }));
    panel.replaceChildren(el('h1', 'ik-title', 'Where is my data'), grid, status, actions);
  }

  async function move(s: Installed): Promise<void> {
    try {
      const chosen = await chooseLibraryFolder();
      if (chosen === null) return;
      const to = await openTarget(chosen.target);
      say('Copying…');
      const t0 = Date.now();
      await copyInstall(s.store, to, GAME, s.install.installId, (d, t) => { say(`Copying: ${d} of ${t} files. ${Math.round((Date.now() - t0) / 1000)} s`); });
      await rememberTarget(chosen);
      const next = await inspectLibrary();
      if (next.kind !== 'installed') throw new Error('the copy finished but cannot be read back');
      await rememberSummary(next.install, next.choice, chosen.name);
      say(`Moved to "${chosen.name}". The copy in browser storage is still there; remove it from Manage when you are happy.`);
      onChange(next);
      await render(next, await persistState());
    } catch (e) { say(e instanceof Error ? e.message : String(e)); }
  }

  async function find(): Promise<void> {
    try {
      const r = await attachExistingFolder();
      if (r === null) return;
      if (!r.ok) { say(r.message); return; }
      say('Attached. Nothing was converted.');
      onChange(r.state);
      await render(r.state, await persistState());
    } catch (e) { say(e instanceof Error ? e.message : String(e)); }
  }

  function destroy(): void { root.remove(); }
  void persistState().then((p) => render(state, p));
  return { destroy };
}
