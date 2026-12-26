// The 2050 save and load screen (docs/plans/save-load.md section 8, stage 3): the saved games of this game in three groups (your saves, the autosave history, the build's test saves),
// each a tight row with its picture, name, map, game time, sides and when it was saved; a search over names, maps and sides, a filter by group and a sort; a name and Save in a game;
// Load, Rename, Delete and Export on the chosen save; Export all (one backup file); Import a .tcsave or a backup. Opened from the Escape menu (Save game, Load game) and the main menu (Load game). It knows the save
// service only through `SavesPort`; a confirmation is a second click on the same button, never a browser dialog. How the list is ordered and grouped is save/arrange.ts.
import { gameClock } from '@threat-command/client/save/format';
import { AUTOSAVE_EVERY_TICKS, AUTOSAVE_SLOTS } from '@threat-command/client/save/library';
import type { SaveEntry } from '@threat-command/client/save/library';
import { icon } from '../../../editor/ui/icons';
import { arrangeSaves, groupOf, latestAutosave } from '../../../save/arrange';
import type { SaveFilter, SaveGroup, SaveSort } from '../../../save/arrange';
import { saveProblem } from '../../../save/saveService';
import { button, GUIDED_TAG, guidedTag, h, pickButton, pickMenu, segmented } from '../dom';
import { FACTION_LABEL, factionLookOf } from '../factions';
import { emblem, glyph } from '../glyphs';
import { setTip } from '../../tooltip';

export interface SavesPort {
  list(): Promise<SaveEntry[]>;
  thumbnail(id: string): Promise<Uint8Array | null>;
  canSave(): boolean;
  /** A default name for a new save of the running game. */
  suggestTitle(): string;
  save(title: string, overwrite?: string): Promise<void>;
  /** Loads a save (the screen has closed itself first). */
  load(id: string): Promise<void>;
  rename(id: string, title: string): Promise<void>;
  remove(id: string): Promise<void>;
  exportFile(id: string, title: string): Promise<void>;
  /** Every save of this game in one backup file. */
  exportAll(): Promise<{ saved: number; skipped: number }>;
  /** A save file or a backup; returns how many saves were added. */
  importFile(file: File): Promise<number>;
}

export type SavesMode = 'save' | 'load';

const MINUTES_PER_AUTOSAVE = Math.round(AUTOSAVE_EVERY_TICKS / (30 * 60));

const GROUP: Readonly<Record<SaveGroup, { label: string; note: string; chip: string; tip: string }>> = {
  saves: { label: 'Your saves', note: '', chip: 'Saves', tip: 'Show only the games you saved (and the quicksave, F5)' },
  autosaves: {
    label: 'Autosaves', chip: 'Autosaves', tip: 'Show only the autosave history',
    note: `One every ${MINUTES_PER_AUTOSAVE} game minutes. The last ${AUTOSAVE_SLOTS} are kept; a new one replaces the oldest.`,
  },
  test: { label: 'Test saves', note: 'Games built into this version, already in progress.', chip: 'Test saves', tip: 'Show only the test saves built into this version' },
};

const SORT: Readonly<Record<SaveSort, { label: string; tip: string }>> = {
  newest: { label: 'Newest first', tip: 'The most recent save first' },
  oldest: { label: 'Oldest first', tip: 'The oldest save first' },
  name: { label: 'Name, A to Z', tip: 'By name, alphabetically' },
  gametime: { label: 'Longest game first', tip: 'By game time, the game furthest along first' },
};

/** When a save was made, for the list: "Today, 7:57 PM", "Yesterday, 7:57 PM", "Dec 17, 7:57 PM", or "Dec 17, 2025" for another year. Pure. */
export function savedWhen(savedAt: string, now: Date = new Date(), locale = 'en-US'): string {
  const at = new Date(savedAt);
  if (Number.isNaN(at.getTime())) return '';
  const time = at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const day = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  if (at.getFullYear() !== now.getFullYear()) return at.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' });
  return `${at.toLocaleDateString(locale, { month: 'short', day: 'numeric' })}, ${time}`;
}

/** A save's line under its title: the map, the game time, the players and when it was saved. Pure. */
export function saveLine(e: Pick<SaveEntry, 'map' | 'tick' | 'savedAt' | 'players'>, locale = 'en-US', now: Date = new Date()): string {
  return [e.map.label, `${gameClock(e.tick)} game time`, `${e.players.length} players`, savedWhen(e.savedAt, now, locale)].filter((x) => x !== '').join(' · ');
}

/** The words a search finds a save by besides its name and map: its sides' faction names. */
const sideWords = (e: SaveEntry): string[] => e.players.map((p) => { const f = factionLookOf(p.faction); return f === null ? '' : FACTION_LABEL[f]; });
/** The sides for a screen reader, in seat order; not "A against B", since a 2v2 has allies. */
const sideList = (e: SaveEntry): string => { const names = sideWords(e).filter((x) => x !== ''); return names.length === 0 ? '' : `sides ${names.join(', ')}`; };

/** The kind tag of a row in "Your saves" (a plain save has none). */
function kindTag(e: SaveEntry): string | null {
  if (e.kind === 'quicksave') return 'Quicksave';
  if (e.kind === 'autosave' && groupOf(e) === 'saves') return e.id.endsWith('-recovery') ? 'Recovery' : 'Autosave';
  return null;
}

/** An autosave's own name without the "Autosave: " its group already says. */
const shownTitle = (e: SaveEntry): string => (groupOf(e) === 'autosaves' ? e.title.replace(/^Autosave:\s*/, '') : e.title);

// the setup's own words for the AI levels (setupModel.ts: `normal` is Medium AI)
const LEVEL: Readonly<Record<string, string>> = { easiest: 'Easiest', easy: 'Easy', normal: 'Medium', hard: 'Hard' };

/** The line under a save's name: its map, unless the name already says it (a default name is the map and the time); then who played: "2 players, Medium AI". Pure. */
export function subLine(e: Pick<SaveEntry, 'title' | 'map' | 'players'>): string {
  if (!e.title.toLowerCase().includes(e.map.label.toLowerCase())) return e.map.label;
  const levels = [...new Set(e.players.filter((p) => p.kind === 'ai' && p.difficulty !== null).map((p) => LEVEL[p.difficulty as string] ?? (p.difficulty as string)))];
  return [`${e.players.length} players`, levels.length === 0 ? '' : `${levels.join(' and ')} AI`].filter((x) => x !== '').join(', ');
}

export class SavesScreen {
  readonly el: HTMLElement;
  mode: SavesMode = 'load';
  isOpen = false;
  private entries: SaveEntry[] = [];
  /** The rows in the order shown (the arrow keys walk them). */
  private shown: SaveEntry[] = [];
  private rows = new Map<string, HTMLElement>();
  private selected: string | null = null;
  /** The button waiting for its confirming second click (`delete:<id>`, `overwrite:<id>`, `rename:<id>`). */
  private arming: string | null = null;
  private sort: SaveSort = 'newest';
  private filter: SaveFilter = 'all';
  private query = '';
  private readonly title = h('h2', { class: 'sh-saves__title' });
  private readonly list = h('div', { class: 'sh-saves__list', role: 'listbox', 'aria-label': 'Saved games' });
  private readonly cols = h('div', { class: 'sh-saves__cols', 'aria-hidden': 'true' },
    h('span', {}), h('span', { text: 'Name' }), h('span', { class: 'sh-num', text: 'Game time' }), h('span', { text: 'Sides' }), h('span', { class: 'sh-num', text: 'Saved' }));
  private readonly empty = h('p', { class: 'sh-saves__empty' });
  private readonly emptyText = h('span');
  private readonly clear: HTMLButtonElement;
  private readonly status = h('p', { class: 'sh-saves__status', role: 'status', 'aria-live': 'polite' });
  private readonly name = h('input', { class: 'ed-input sh-saves__name', type: 'text', maxlength: '80', 'aria-label': 'Name of the save', 'data-act': 'saves-name' });
  private readonly search = h('input', { class: 'sh-saves__query', type: 'search', 'aria-label': 'Search saves by name, map or side', placeholder: 'Search by name, map or side', 'data-act': 'saves-search', autocomplete: 'off', spellcheck: 'false' });
  private readonly chips: ReturnType<typeof segmented<SaveFilter>>;
  private readonly sorter: ReturnType<typeof pickButton>;
  private readonly tools: HTMLElement;
  private readonly saveRow: HTMLElement;
  private readonly bSave: HTMLButtonElement;
  private readonly bLoad: HTMLButtonElement;
  private readonly bRename: HTMLButtonElement;
  private readonly bDelete: HTMLButtonElement;
  private readonly bExport: HTMLButtonElement;
  private readonly file = h('input', { type: 'file', accept: '.tcsave,.tcsaves,application/json', hidden: true, 'data-act': 'saves-import-file' });
  /** Each save's picture as an object URL, read once per opening (a write or a refresh reads them again). */
  private thumbs = new Map<string, Promise<string | null>>();
  private urls: string[] = [];
  private onClose: () => void = () => undefined;

  constructor(private readonly port: SavesPort) {
    // the Save, Load, Rename, Delete and Export tooltips depend on the save picked: `paint` writes them
    this.bSave = button({ label: 'Save', kind: 'primary', act: 'saves-save', onClick: () => void this.doSave() });
    this.bLoad = button({ label: 'Load', kind: 'primary', act: 'saves-load', onClick: () => void this.doLoad() });
    this.bRename = button({ label: 'Rename', act: 'saves-rename', onClick: () => void this.doRename() });
    this.bDelete = button({ label: 'Delete', kind: 'danger', act: 'saves-delete', onClick: () => void this.doDelete() });
    this.bExport = button({ label: 'Export', act: 'saves-export', onClick: () => void this.doExport() });
    const bImport = button({ label: 'Import…', act: 'saves-import', title: 'Add saves from a .tcsave file or a .tcsaves backup (exported from this game)', onClick: () => this.file.click() });
    const bExportAll = button({ label: 'Export all', act: 'saves-export-all', title: 'Back up every save of this game to one file, to restore later with Import', onClick: () => void this.doExportAll() });
    this.clear = button({ label: 'Show all saves', kind: 'ghost', act: 'saves-clear', title: 'Clear the search and the filter', onClick: () => this.showAll() });
    this.file.addEventListener('change', () => void this.doImport());
    // typing a name never reaches the game's keys; Escape still closes the screen
    this.name.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') return;
      if (e.key === 'Enter') { e.preventDefault(); if (this.arming?.startsWith('rename:') === true) void this.doRename(); else void this.doSave(); }
      e.stopPropagation();
    });
    this.search.addEventListener('input', () => { this.query = this.search.value; this.render(); });
    this.search.addEventListener('keydown', (e) => {
      // Escape clears a search first, then closes; the down arrow goes to the list
      if (e.key === 'Escape' && this.search.value !== '') { e.preventDefault(); e.stopPropagation(); this.search.value = ''; this.query = ''; this.render(); return; }
      if (e.key === 'Escape') return;
      if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); this.focusRow(this.selected ?? this.shown[0]?.id ?? null); }
      e.stopPropagation();
    });
    this.chips = segmented<SaveFilter>({
      name: 'saves-filter', label: 'Show', value: 'all', onChange: (v) => { this.filter = v; this.chips.set(v); this.render(); },
      options: [{ value: 'all', label: 'All', title: 'Show every save' }, ...(['saves', 'autosaves', 'test'] as const).map((g) => ({ value: g, label: GROUP[g].chip, title: GROUP[g].tip }))],
    });
    for (const b of this.chips.el.querySelectorAll('button')) b.append(h('span', { class: 'sh-saves__count' }));
    this.sorter = pickButton({ act: 'saves-sort', label: SORT.newest.label, title: 'Choose the order of the list', cls: 'sh-saves__sort', onOpen: (anchor) => {
      pickMenu(anchor, (Object.keys(SORT) as SaveSort[]).map((s) => ({ act: `saves-sort-${s}`, label: SORT[s].label, title: SORT[s].tip, checked: this.sort === s, onSelect: () => { this.sort = s; this.render(); } })), 'Sort saves');
    } });
    this.saveRow = h('div', { class: 'sh-saves__new' }, this.name, this.bSave);
    this.tools = h('div', { class: 'sh-saves__tools' },
      h('label', { class: 'sh-saves__search' }, icon('search', 16), this.search), this.chips.el, this.sorter.el);
    const head = h('header', { class: 'sh-saves__head' },
      h('div', {}, h('div', { class: 'sh-kicker', text: 'Saved games' }), this.title),
      h('button', { type: 'button', class: 'sh-back', 'data-act': 'saves-back', title: 'Close the saved games', 'data-key': 'Esc', onclick: () => this.close() }, glyph('back', 18), h('span', { text: 'Back' })));
    this.empty.append(this.emptyText, this.clear);
    const panel = h('div', { class: 'sh-saves__panel' }, head,
      h('div', { class: 'sh-saves__bar' }, this.saveRow, this.tools),
      h('div', { class: 'sh-saves__well' }, this.cols, this.list, this.empty),
      h('footer', { class: 'sh-saves__foot' }, this.status, h('div', { class: 'sh-saves__buttons' }, bImport, bExportAll, this.bExport, this.bRename, this.bDelete, this.bLoad)),
      this.file);
    this.el = h('div', { class: 'sh-saves', id: 'sh-saves', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Saved games' }, panel);
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); } });
    this.render();
  }

  /** Opens in `save` (a name and Save, in a game) or `load` mode; `onClose` runs on Back and Escape. */
  async open(mode: SavesMode, onClose: () => void): Promise<void> {
    this.mode = mode;
    this.onClose = onClose;
    this.isOpen = true;
    this.arming = null;
    this.selected = null;
    // every visit starts on the whole list; the order is kept, as a preference
    this.query = '';
    this.search.value = '';
    this.filter = 'all';
    this.chips.set('all');
    this.title.textContent = mode === 'save' ? 'Save game' : 'Load game';
    this.saveRow.hidden = mode !== 'save' || !this.port.canSave();
    this.bSave.hidden = false;
    this.name.value = mode === 'save' ? this.port.suggestTitle() : '';
    this.say('');
    this.el.hidden = false;
    await this.refresh();
    if (mode === 'save' && !this.saveRow.hidden) { this.name.focus({ preventScroll: true }); this.name.select(); } else this.focusRow(this.selected);
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.hidden = true;
    this.dropThumbs();
    this.onClose();
  }

  /** Reads the list again (after a write, or from outside: an autosave while the screen is open). */
  async refresh(): Promise<void> {
    try { this.entries = (await this.port.list()).filter((e) => this.mode === 'load' || groupOf(e) !== 'test'); } catch (e) { this.entries = []; this.say(saveProblem('The saves cannot be read', e)); }
    this.dropThumbs();
    if (this.selected !== null && !this.entries.some((e) => e.id === this.selected)) this.selected = null;
    // Load opens on the game most likely to be continued: the newest of the player's own saves and autosaves
    if (this.selected === null && this.mode === 'load') this.selected = [...this.entries].filter((e) => groupOf(e) !== 'test').sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1))[0]?.id ?? null;
    this.render();
  }

  private dropThumbs(): void { for (const u of this.urls) URL.revokeObjectURL(u); this.urls = []; this.thumbs.clear(); }

  private thumbUrl(e: SaveEntry): Promise<string | null> {
    let p = this.thumbs.get(e.id);
    if (p === undefined) {
      p = this.port.thumbnail(e.id).then((b) => {
        if (b === null) return null;
        const url = URL.createObjectURL(new Blob([b as BlobPart], { type: 'image/jpeg' }));
        this.urls.push(url);
        return url;
      }).catch(() => null);
      this.thumbs.set(e.id, p);
    }
    return p;
  }

  /** Builds the list (the search, filter and sort as they stand), then paints the choice. */
  private render(): void {
    let arranged = arrangeSaves(this.entries, { sort: this.sort, filter: this.filter, query: this.query, words: sideWords });
    // the group shown has gone (its last save deleted): show everything rather than an empty filter
    if (this.filter !== 'all' && arranged.totals[this.filter] === 0) {
      this.filter = 'all';
      this.chips.set('all');
      arranged = arrangeSaves(this.entries, { sort: this.sort, filter: 'all', query: this.query, words: sideWords });
    }
    const { groups, counts, totals } = arranged;
    // a filter is offered for each group that has saves; with one group or none the filter row is noise
    const offered = (['saves', 'autosaves', 'test'] as const).filter((g) => totals[g] > 0);
    for (const b of this.chips.el.querySelectorAll('button')) {
      const v = b.getAttribute('data-value') as SaveFilter;
      b.hidden = v !== 'all' && totals[v] === 0;
      const n = b.querySelector('.sh-saves__count');
      if (n !== null) n.textContent = String(counts[v]);
    }
    this.chips.el.hidden = offered.length < 2;
    this.tools.hidden = this.entries.length === 0;
    this.sorter.set(SORT[this.sort].label);
    const latest = latestAutosave(this.entries);
    this.rows.clear();
    this.list.replaceChildren(...groups.map(({ group, entries }) => {
      const g = GROUP[group];
      return h('div', { class: 'sh-saves__group', role: 'group', 'aria-label': g.label, 'data-group': group },
        h('div', { class: 'sh-saves__ghead' }, h('span', { class: 'sh-label', text: g.label }), h('span', { class: 'sh-saves__gcount', text: String(entries.length) }),
          g.note === '' ? null : h('span', { class: 'sh-saves__gnote', text: g.note })),
        ...entries.map((e) => this.row(e, e.id === latest)));
    }));
    this.shown = groups.flatMap((g) => g.entries);
    // Load always has a pick when the list has rows (the first shown, if the search hid the last pick); Save starts with none, so Save makes a new save
    const lost = this.selected === null ? this.mode === 'load' : !this.shown.some((e) => e.id === this.selected);
    if (lost) this.selected = this.mode === 'load' ? this.shown[0]?.id ?? null : null;
    this.cols.hidden = this.shown.length === 0;
    this.empty.hidden = this.shown.length > 0;
    const searching = this.query.trim() !== '' || this.filter !== 'all';
    this.emptyText.textContent = this.entries.length === 0
      ? 'No saved games yet. In a game, open the menu (Esc) and choose Save game, or press F5.'
      : this.query.trim() !== '' ? `No saves match “${this.query.trim()}”.` : 'No saves here.';
    this.clear.hidden = !searching || this.entries.length === 0;
    this.paint();
  }

  /** The choice: the picked row, and what each button says and does about it. */
  private paint(): void {
    // one row takes the Tab key (the picked one, else the first); the arrows walk the rest
    const tabStop = this.selected !== null && this.rows.has(this.selected) ? this.selected : this.shown[0]?.id ?? null;
    for (const [id, li] of this.rows) { const on = id === this.selected; li.classList.toggle('is-selected', on); li.setAttribute('aria-selected', String(on)); li.setAttribute('tabindex', id === tabStop ? '0' : '-1'); }
    const sel = this.current();
    for (const b of [this.bLoad, this.bRename, this.bDelete, this.bExport]) b.disabled = sel === null;
    // a test save (the build's own, docs/qa/test-saves.md) can be loaded and nothing else
    if (sel !== null && groupOf(sel) === 'test') for (const b of [this.bRename, this.bDelete, this.bExport]) b.disabled = true;
    const label = (b: HTMLButtonElement, text: string): void => { (b.querySelector('.ed-btn__label') as HTMLElement).textContent = text; };
    const deleting = sel !== null && this.arming === `delete:${sel.id}`;
    label(this.bDelete, deleting ? 'Delete it?' : 'Delete');
    if (deleting) this.bDelete.setAttribute('data-armed', ''); else this.bDelete.removeAttribute('data-armed');
    const over = sel !== null && this.mode === 'save' && sel.kind === 'manual';
    const replacing = over && this.arming === `overwrite:${sel.id}`;
    label(this.bSave, over ? (replacing ? 'Replace it?' : 'Save over') : 'Save');
    // each button says what it does to the save picked, or why it is off
    const test = sel !== null && groupOf(sel) === 'test';
    const none = 'Pick a save in the list first';
    setTip(this.bSave, replacing ? 'Click again to replace the save picked with this game' : over ? 'Replace the save picked with this game (asks once more)' : 'Save this game under the name in the box', 'Enter');
    setTip(this.bLoad, sel === null ? none : `Play "${sel.title}" (or double-click it in the list)`, sel === null ? null : 'Enter');
    setTip(this.bRename, sel === null ? none : test ? 'A test save cannot be renamed' : 'Rename the save picked: type the new name, then click Rename again');
    setTip(this.bDelete, sel === null ? none : test ? 'A test save cannot be deleted' : deleting ? 'Click again to delete it for good' : 'Delete the save picked (asks once more)');
    setTip(this.bExport, sel === null ? none : test ? 'A test save cannot be exported' : 'Save the save picked to a .tcsave file, to keep or to play on another computer');
    this.bLoad.className = this.bLoad.className.replace(/ed-btn--\w+/, this.mode === 'load' ? 'ed-btn--primary' : 'ed-btn--default');
  }

  private row(e: SaveEntry, latest: boolean): HTMLElement {
    const img = h('img', { class: 'sh-saves__thumb', alt: '', 'aria-hidden': 'true' });
    if (e.thumb) void this.thumbUrl(e).then((url) => { if (url !== null) img.src = url; });
    const group = groupOf(e);
    const tag = group === 'test' ? null : group === 'autosaves' ? (latest ? 'Latest' : null) : kindTag(e);
    const clock = gameClock(e.tick);
    const when = savedWhen(e.savedAt);
    const sides = e.players.map((p) => factionLookOf(p.faction));
    const shownSides = sides.slice(0, 4);
    const li = h('div', {
      class: 'sh-saves__row', role: 'option', 'aria-selected': 'false', tabindex: '-1', 'data-save': e.id, 'data-act': `saves-row-${e.id}`, 'data-group': group,
      'aria-label': [shownTitle(e), e.guided === true ? GUIDED_TAG : '', e.map.label, `${clock} game time`, sideList(e), when === '' ? '' : `saved ${when}`].filter((x) => x !== '').join(', '),
      title: this.mode === 'load' ? 'Click to pick this save. Double-click it, or press Enter, to play it.' : 'Click to pick this save; Save over then replaces it. Double-click it, or press Enter, to play it.',
    },
      h('span', { class: 'sh-saves__pic' }, img),
      h('span', { class: 'sh-saves__main' },
        h('span', { class: 'sh-saves__name-line' }, h('span', { class: 'sh-saves__label', text: shownTitle(e) }), guidedTag(e), tag === null ? null : h('span', { class: `sh-tag${tag === 'Latest' ? ' sh-tag--sig' : ''}`, text: tag })),
        h('span', { class: 'sh-saves__map', text: subLine(e) }),
        h('span', { class: 'sh-saves__line', text: [`${clock} game time`, when].filter((x) => x !== '').join(' · ') })),
      h('span', { class: 'sh-saves__clock sh-num', text: clock }),
      h('span', { class: 'sh-saves__sides' }, ...shownSides.map((f) => (f === null ? null : h('span', { 'data-faction': f }, emblem(f, 15)))),
        sides.length > shownSides.length ? h('span', { class: 'sh-saves__more', text: `+${sides.length - shownSides.length}` }) : null),
      h('span', { class: 'sh-saves__when sh-num', text: when }));
    li.addEventListener('click', () => this.select(e.id));
    li.addEventListener('dblclick', () => { this.select(e.id); void this.doLoad(); });
    li.addEventListener('keydown', (k) => {
      if (k.key === 'Enter') { k.preventDefault(); void this.doLoad(); return; }
      const i = this.shown.findIndex((x) => x.id === e.id);
      const to = k.key === 'ArrowDown' ? i + 1 : k.key === 'ArrowUp' ? i - 1 : k.key === 'Home' ? 0 : k.key === 'End' ? this.shown.length - 1 : null;
      if (to === null) return;
      k.preventDefault();
      k.stopPropagation();
      // up from the first row goes back to the search
      if (to < 0) { this.search.focus({ preventScroll: true }); return; }
      const next = this.shown[Math.min(to, this.shown.length - 1)];
      if (next !== undefined) { this.select(next.id); this.focusRow(next.id); }
    });
    this.rows.set(e.id, li);
    return li;
  }

  private focusRow(id: string | null): void {
    const li = id === null ? undefined : this.rows.get(id);
    if (li === undefined) return;
    li.focus({ preventScroll: true });
    (li as { scrollIntoView?: (o: ScrollIntoViewOptions) => void }).scrollIntoView?.({ block: 'nearest' });
  }

  private showAll(): void {
    this.query = '';
    this.search.value = '';
    this.filter = 'all';
    this.chips.set('all');
    this.render();
    this.search.focus({ preventScroll: true });
  }

  private select(id: string): void {
    if (this.selected !== id) this.arming = null;
    this.selected = id;
    const sel = this.entries.find((x) => x.id === id);
    if (this.mode === 'save' && sel !== undefined && sel.kind === 'manual') this.name.value = sel.title;
    this.paint();
  }

  private say(text: string): void { this.status.textContent = text; }

  private current(): SaveEntry | null { return this.entries.find((e) => e.id === this.selected) ?? null; }

  private async doSave(): Promise<void> {
    if (!this.port.canSave()) { this.say('This game cannot be saved.'); return; }
    const sel = this.current();
    const over = sel !== null && sel.kind === 'manual' ? sel.id : undefined;
    if (over !== undefined && this.arming !== `overwrite:${over}`) { this.arming = `overwrite:${over}`; this.paint(); this.say('Click again to replace this save.'); return; }
    this.arming = null;
    this.bSave.disabled = true;
    this.say('Saving…');
    try {
      await this.port.save(this.name.value, over);
      this.say('Saved.');
      await this.refresh();
    } catch (e) { this.say(saveProblem('Not saved', e)); } finally { this.bSave.disabled = false; }
  }

  private async doLoad(): Promise<void> {
    const sel = this.current();
    if (sel === null) return;
    this.isOpen = false;
    this.el.hidden = true;
    this.dropThumbs();
    await this.port.load(sel.id);
  }

  /** Rename: the first click puts the save's name in the name box, the second (with the new name typed) renames it. */
  private async doRename(): Promise<void> {
    const sel = this.current();
    if (sel === null) return;
    if (this.arming !== `rename:${sel.id}`) {
      this.arming = `rename:${sel.id}`;
      this.saveRow.hidden = false;
      this.bSave.hidden = this.mode === 'load';
      this.name.value = sel.title;
      this.name.focus({ preventScroll: true });
      this.name.select();
      this.say('Type the new name, then click Rename again.');
      return;
    }
    this.arming = null;
    try { await this.port.rename(sel.id, this.name.value); this.say('Renamed.'); await this.refresh(); } catch (e) { this.say(saveProblem('Not renamed', e)); }
    if (this.mode === 'load') this.saveRow.hidden = true;
    this.bSave.hidden = false;
  }

  private async doDelete(): Promise<void> {
    const sel = this.current();
    if (sel === null) return;
    if (this.arming !== `delete:${sel.id}`) { this.arming = `delete:${sel.id}`; this.paint(); this.say('Click again to delete this save.'); return; }
    this.arming = null;
    try { await this.port.remove(sel.id); this.selected = null; this.say('Deleted.'); await this.refresh(); } catch (e) { this.say(saveProblem('Not deleted', e)); }
  }

  private async doExport(): Promise<void> {
    const sel = this.current();
    if (sel === null) return;
    try { await this.port.exportFile(sel.id, sel.title); this.say('Exported.'); } catch (e) { this.say(saveProblem('Not exported', e)); }
  }

  private async doExportAll(): Promise<void> {
    try {
      const { saved, skipped } = await this.port.exportAll();
      this.say(`Backed up ${saved} ${saved === 1 ? 'save' : 'saves'}.${skipped > 0 ? ` ${skipped} could not be read and ${skipped === 1 ? 'was' : 'were'} left out.` : ''}`);
    } catch (e) { this.say(saveProblem('Not exported', e)); }
  }

  private async doImport(): Promise<void> {
    const f = this.file.files?.[0];
    this.file.value = '';
    if (f === undefined) return;
    try { const n = await this.port.importFile(f); this.selected = null; await this.refresh(); this.say(n === 1 ? `Imported ${f.name}.` : `Imported ${n} saves from ${f.name}.`); } catch (e) { this.say(saveProblem('Not imported', e)); }
  }
}
