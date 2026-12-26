// The plain save/load dialog (docs/plans/save-load.md section 8): what a game shows when its skin has no save/load window of its own — the HTML UI, the fixture games, and a
// Zero Hour install converted before the save/load layouts were imported. A list of this game's saves (searched and sorted as save/arrange.ts does for the 2050 screen), a name
// and Save, Load and Delete (a second click confirms), Close.
import { gameClock } from '@threat-command/client/save/format';
import type { WndSavesPort } from '../ui/wnd/ports';
import { arrangeSaves } from './arrange';
import type { SaveSort } from './arrange';

const css = `
.gs-saves{position:fixed;inset:0;z-index:60;display:grid;place-items:center;background:rgba(0,0,0,.6);font:14px/1.4 system-ui,sans-serif;color:#e8e8e8}
.gs-saves__p{width:min(640px,calc(100% - 32px));max-height:calc(100% - 48px);display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;gap:10px;padding:16px;background:#1b1d20;border:1px solid #3a3d42;border-radius:6px}
.gs-saves h2{margin:0;font-size:18px}
.gs-saves__new,.gs-saves__find{display:flex;gap:8px}.gs-saves__new input,.gs-saves__find input{flex:1;min-width:0;padding:6px 8px;background:#0f1012;color:inherit;border:1px solid #3a3d42;border-radius:4px}
.gs-saves__find select{padding:6px 8px;background:#0f1012;color:inherit;border:1px solid #3a3d42;border-radius:4px}
.gs-saves__bar{display:grid;gap:8px}.gs-saves [hidden]{display:none}
.gs-saves ul{list-style:none;margin:0;padding:4px;overflow-y:auto;background:#0f1012;border:1px solid #2c2f33;border-radius:4px;min-height:120px}
.gs-saves li{padding:6px 8px;border-radius:4px;cursor:pointer}.gs-saves li:hover{background:#25282c}.gs-saves li.is-sel{background:#2d3a52}
.gs-saves li small{display:block;color:#9aa0a6}.gs-saves__f{display:flex;gap:8px;justify-content:flex-end;align-items:center}
.gs-saves__f span{flex:1;color:#9aa0a6}.gs-saves button{padding:6px 12px;background:#2c2f33;color:inherit;border:1px solid #44484e;border-radius:4px;cursor:pointer}
.gs-saves button:disabled{opacity:.45;cursor:default}`;

export function openPlainSaves(port: WndSavesPort, mode: 'save' | 'load', onClose: () => void = () => undefined): { close(): void } {
  if (document.getElementById('gs-saves-style') === null) {
    const st = document.createElement('style');
    st.id = 'gs-saves-style';
    st.textContent = css;
    document.head.append(st);
  }
  const el = (tag: string, attrs: Record<string, string> = {}, text = ''): HTMLElement => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== '') e.textContent = text; return e; };
  const root = el('div', { class: 'gs-saves', id: 'gs-saves', role: 'dialog', 'aria-label': 'Saved games' });
  const panel = el('div', { class: 'gs-saves__p' });
  const canSave = mode === 'save' && port.canSave();
  const name = el('input', { type: 'text', 'aria-label': 'Name of the save', 'data-act': 'plain-saves-name' }) as HTMLInputElement;
  name.value = canSave ? port.suggestTitle() : '';
  const bSave = el('button', { type: 'button', 'data-act': 'plain-saves-save' }, 'Save') as HTMLButtonElement;
  const row = el('div', { class: 'gs-saves__new' });
  row.append(name, bSave);
  row.hidden = !canSave;
  const list = el('ul', { role: 'listbox' });
  const status = el('span', { role: 'status' });
  const bLoad = el('button', { type: 'button', 'data-act': 'plain-saves-load' }, 'Load') as HTMLButtonElement;
  const bDel = el('button', { type: 'button', 'data-act': 'plain-saves-delete' }, 'Delete') as HTMLButtonElement;
  const bClose = el('button', { type: 'button', 'data-act': 'plain-saves-close' }, 'Close') as HTMLButtonElement;
  const foot = el('div', { class: 'gs-saves__f' });
  foot.append(status, bDel, bLoad, bClose);
  // a search over names and maps, and the order (stage 3); the list is one game's, so there is nothing to filter by game
  const query = el('input', { type: 'search', 'aria-label': 'Search saves by name or map', placeholder: 'Search by name or map', 'data-act': 'plain-saves-search' }) as HTMLInputElement;
  const sort = el('select', { 'aria-label': 'Order of the list', 'data-act': 'plain-saves-sort' }) as HTMLSelectElement;
  for (const [v, t] of [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['name', 'Name, A to Z'], ['gametime', 'Longest game first']] as const) sort.append(el('option', { value: v }, t));
  const find = el('div', { class: 'gs-saves__find' });
  find.append(query, sort);
  const bar = el('div', { class: 'gs-saves__bar' });
  bar.append(row, find);
  panel.append(el('h2', {}, mode === 'save' ? 'Save game' : 'Load game'), bar, list, foot);
  root.append(panel);
  document.body.append(root);

  let selected: string | null = null;
  let arming = false;
  let all: Awaited<ReturnType<WndSavesPort['list']>> = [];
  const refresh = async (): Promise<void> => {
    all = await port.list().catch(() => []);
    draw();
  };
  const draw = (): void => {
    find.hidden = all.length < 2;
    const entries = arrangeSaves(all, { sort: sort.value as SaveSort, filter: 'all', query: query.value }).groups.flatMap((g) => g.entries);
    if (!entries.some((e) => e.id === selected)) selected = mode === 'load' ? entries[0]?.id ?? null : null;
    list.replaceChildren(...entries.map((e) => {
      const li = el('li', { 'data-save': e.id, class: e.id === selected ? 'is-sel' : '' }, e.title);
      li.append(el('small', {}, `${e.map.label} · ${gameClock(e.tick)} · ${new Date(e.savedAt).toLocaleString()}${e.kind === 'manual' ? '' : ` · ${e.kind}`}`));
      li.addEventListener('click', () => { selected = e.id; arming = false; bDel.textContent = 'Delete'; draw(); });
      li.addEventListener('dblclick', () => { selected = e.id; void load(); });
      return li;
    }));
    if (entries.length === 0) list.append(el('li', {}, all.length === 0 ? 'No saved games yet.' : 'No saves match the search.'));
    bLoad.disabled = bDel.disabled = selected === null;
  };
  const close = (): void => { root.remove(); onClose(); };
  const load = async (): Promise<void> => { if (selected === null) return; const id = selected; root.remove(); await port.load(id); onClose(); };
  bSave.addEventListener('click', () => void (async () => {
    bSave.disabled = true;
    try { await port.save(name.value); status.textContent = 'Saved.'; await refresh(); } catch (e) { status.textContent = `Not saved: ${e instanceof Error ? e.message : String(e)}`; } finally { bSave.disabled = false; }
  })());
  bLoad.addEventListener('click', () => void load());
  bDel.addEventListener('click', () => void (async () => {
    if (selected === null) return;
    if (!arming) { arming = true; bDel.textContent = 'Delete it?'; return; }
    arming = false;
    bDel.textContent = 'Delete';
    await port.remove(selected);
    selected = null;
    await refresh();
  })());
  query.addEventListener('input', draw);
  sort.addEventListener('change', draw);
  bClose.addEventListener('click', close);
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } e.stopPropagation(); });
  void refresh();
  return { close };
}
