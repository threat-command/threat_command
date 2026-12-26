// The map library screen (MK-9, docs/plans/maps-2050.md 5.3 "Map library"): tabs for the core maps, the player's own, drafts and the trash; a card per map with its preview, name,
// players and size; Open, and a menu with copy, rename, export and delete. Maps come in and go out here too (share.ts): Import .tcmap in the header takes one or several files,
// files dropped anywhere on the screen are taken the same way (a `.tcbackup` is restored), and the foot, which says where the maps are kept, has Back up and Restore.
import type { EditorState, LibraryCard } from '../api';
import type { UiContext } from './context';
import { button, h, saveFile, Sections, showMenu, tag } from './dom';
import { icon } from './icons';
import { cardActions, cardLines, cardsFor, TABS, tabCounts } from './library';
import type { CardAction, LibraryTab } from './library';
import type { PreviewQueue } from './previewCanvas';
import { addedRefs, addFiles, emptyRun, fileKind, shareActions, showsMine, summary, toastFor } from './share';
import type { NamedFile, ShareRun } from './share';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** What the Delete of each tab asks, and says when done: a draft is discarded, a map of your own goes to the trash, a map in the trash is gone for good. */
const DELETE: Record<'drafts' | 'mine' | 'trash', { title: (t: string) => string; body: string; yes: string; done: (t: string) => string }> = {
  drafts: { title: () => 'Discard this draft?', body: 'The autosave is removed. The map it came from is not touched.', yes: 'Discard', done: () => 'Draft discarded.' },
  mine: { title: (t) => `Move ${t} to the trash?`, body: 'It stays in the trash for 7 days, and you can restore it from there.', yes: 'Move to trash', done: (t) => `${t} is in the trash.` },
  trash: { title: (t) => `Delete ${t} forever?`, body: 'It is removed from this browser for good. This cannot be undone.', yes: 'Delete forever', done: (t) => `Deleted ${t} for good.` },
};

export class LibraryScreen {
  readonly el: HTMLElement;
  private readonly tabsEl = h('div', { class: 'ed-tabs', role: 'tablist', 'aria-label': 'Map lists' });
  private readonly grid = h('div', { class: 'ed-cards', role: 'tabpanel', id: 'editor-library' });
  private readonly note = h('p', { class: 'ed-library__note' });
  private readonly importBtn: HTMLButtonElement;
  private readonly backupBtn: HTMLButtonElement;
  private readonly restoreBtn: HTMLButtonElement;
  /** The file pickers behind Import and Restore (never shown; their buttons open them). */
  private readonly mapPicker = h('input', { type: 'file', accept: '.tcmap', multiple: true, hidden: true, tabindex: '-1', 'aria-hidden': 'true', 'data-act': 'import-picker' });
  private readonly backupPicker = h('input', { type: 'file', accept: '.tcbackup', hidden: true, tabindex: '-1', 'aria-hidden': 'true', 'data-act': 'restore-picker' });
  private readonly dropEl = h('div', { class: 'ed-drop', hidden: true, 'aria-hidden': 'true' });
  private readonly sections = new Sections();
  private renaming: string | null = null;
  /** An import, restore or backup is under way: the three actions wait for it. */
  private busy = false;
  /** Cards added by the last import or restore, marked New. */
  private readonly fresh = new Set<string>();
  private dragDepth = 0;

  constructor(private readonly ctx: UiContext, private readonly previews: PreviewQueue, private readonly onGenerate: () => void) {
    this.importBtn = button({ kind: 'default', icon: 'upload', label: 'Import .tcmap', act: 'import', title: 'Add .tcmap map files to My maps (or drop them on this screen)', onClick: () => this.pick(this.mapPicker) });
    this.backupBtn = button({ kind: 'default', size: 'sm', icon: 'download', label: 'Back up My maps', act: 'backup', title: 'Save every map of My maps in one .tcbackup file', onClick: () => this.backup() });
    this.restoreBtn = button({ kind: 'default', size: 'sm', icon: 'restore', label: 'Restore from backup', act: 'restore', title: 'Add the maps of a .tcbackup file to My maps; nothing here is replaced', onClick: () => this.pick(this.backupPicker) });
    this.mapPicker.addEventListener('change', () => this.take(this.mapPicker));
    this.backupPicker.addEventListener('change', () => this.take(this.backupPicker));
    this.el = h('section', { class: 'ed-screen ed-library', 'aria-label': 'Map library', hidden: true },
      h('header', { class: 'ed-screen__head' },
        h('div', { class: 'ed-screen__titles' }, h('h1', { class: 'ed-screen__title', text: 'Maps' }), h('p', { class: 'ed-screen__sub', text: 'Open a map to edit it. Core maps open as a copy of your own.' })),
        h('div', { class: 'ed-screen__actions' },
          // WP-4F: the way back to the 2050 main menu, which opens the editor on this screen
          button({ kind: 'ghost', icon: 'revert', label: 'Main menu', act: 'library-main-menu', title: 'Leave the editor for the 2050 main menu', onClick: () => ctx.mainMenu() }),
          this.importBtn,
          button({ kind: 'primary', icon: 'generate', label: 'Generate a map', act: 'new', title: 'Make a new map from generator settings', onClick: () => onGenerate() }),
          button({ kind: 'ghost', icon: 'close', title: 'Back to the editor (Esc)', act: 'library-close', onClick: () => ctx.setUi({ screen: 'edit' }) }))),
      this.tabsEl, h('div', { class: 'ed-screen__body' }, this.grid),
      h('footer', { class: 'ed-library__foot' }, this.note, h('div', { class: 'ed-library__keep' }, this.backupBtn, this.restoreBtn)),
      this.dropEl, this.mapPicker, this.backupPicker);
    this.listenForDrops();
    this.tabsEl.addEventListener('scroll', () => this.markTabEdges(), { passive: true });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.markTabEdges()).observe(this.tabsEl);
  }

  /** Where the tab row is cut when it does not fit (a phone narrower than 390 px, long counts): a fade on that edge says the row scrolls. */
  private markTabEdges(): void {
    const t = this.tabsEl;
    const start = t.scrollLeft > 1;
    const end = t.scrollWidth - t.clientWidth - t.scrollLeft > 1;
    if (start || end) t.setAttribute('data-more', start && end ? 'both' : start ? 'start' : 'end'); else t.removeAttribute('data-more');
  }

  render(s: EditorState): void {
    const tab = this.ctx.ui.libraryTab;
    this.sections.when('tabs', JSON.stringify([tab, tabCounts(s.library)]), () => {
      const counts = tabCounts(s.library);
      this.tabsEl.replaceChildren(...TABS.map((t) => {
        const b = h('button', { type: 'button', role: 'tab', class: 'ed-tab', 'aria-selected': String(t.id === tab), 'data-tab': t.id, title: `Show ${t.label}` }, t.label, h('span', { class: 'ed-tab__count', text: String(counts[t.id]) }));
        b.addEventListener('click', () => this.ctx.setUi({ libraryTab: t.id }));
        return b;
      }));
      this.tabsEl.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      this.markTabEdges();
    });
    const mine = tabCounts(s.library).mine;
    this.sections.when('share', JSON.stringify([s.share, s.storeLabel, s.storeWritable, mine, this.busy]), () => {
      const g = shareActions(s, this.busy);
      const set = (b: HTMLButtonElement, gate: { enabled: boolean; reason: string }, title: string): void => { b.disabled = !gate.enabled; b.title = gate.enabled ? title : gate.reason; };
      set(this.importBtn, g.import, 'Add .tcmap map files to My maps (or drop them on this screen)');
      set(this.backupBtn, g.backup, `Save ${mine === 1 ? 'the map' : `all ${mine} maps`} of My maps in one .tcbackup file`);
      set(this.restoreBtn, g.restore, 'Add the maps of a .tcbackup file to My maps; nothing here is replaced');
      const where = `${mine === 0 ? 'Your maps are' : `${plural(mine, 'map')} of your own ${mine === 1 ? 'is' : 'are'}`} kept in ${s.storeLabel}${s.storeWritable ? '' : ', which is read-only here'}.`;
      this.note.replaceChildren(icon('info', 16), h('span', { text: s.share.available ? where : `${where} ${s.share.reason}` }));
      if (g.import.enabled) this.dropEl.removeAttribute('data-off'); else this.dropEl.setAttribute('data-off', '');
      this.dropEl.replaceChildren(icon('upload', 28), h('p', { class: 'ed-drop__title', text: g.import.enabled ? 'Drop to add to My maps' : 'Maps cannot be added here' }),
        h('p', { class: 'ed-drop__sub', text: g.import.enabled ? 'A .tcmap file is imported and a .tcbackup is restored. Nothing in My maps is replaced.' : g.import.reason }));
    });
    this.sections.when('cards', JSON.stringify([tab, s.library, s.mapId, this.renaming, s.share, s.storeWritable, [...this.fresh]]), () => this.renderCards(s, tab));
  }

  private renderCards(s: EditorState, tab: LibraryTab): void {
    const cards = cardsFor(s.library, tab);
    if (cards.length === 0) { this.grid.replaceChildren(h('p', { class: 'ed-empty', text: TABS.find((t) => t.id === tab)?.empty ?? '' })); return; }
    const now = Date.now();
    this.grid.replaceChildren(...cards.map((c) => this.card(c, s, now)));
  }

  private card(c: LibraryCard, s: EditorState, now: number): HTMLElement {
    const lines = cardLines(c, now);
    const acts = cardActions(c, s.share, s.storeWritable);
    const canvas = h('canvas', { class: 'ed-card__preview', 'aria-hidden': 'true' });
    const isOpen = c.id === `mine:${s.mapId}`;
    const badge = isOpen ? tag('Open now', 'info') : this.fresh.has(c.id) ? tag('New', 'ok') : null;
    const title = this.renaming === c.id ? this.renameField(c) : h('h3', { class: 'ed-card__title', title: c.title, text: c.title });
    const more = acts.more.length === 0 ? null : button({ kind: 'ghost', icon: 'more', title: 'More', act: 'card-menu', attrs: { 'aria-haspopup': 'menu' }, onClick: (e) => showMenu(e.currentTarget as HTMLElement, acts.more.map((a) => ({
      label: a.label, act: a.act, danger: a.danger === true, disabled: !a.enabled, reason: a.reason, icon: a.act === 'duplicate' ? 'copy' as const : a.act === 'rename' ? 'pencil' as const : a.act === 'export' ? 'download' as const : 'trash' as const,
      onSelect: () => this.act(a.act, c),
    })), { align: 'end', label: `${c.title} actions` }) });
    const el = h('article', { class: 'ed-card', 'data-card': c.id, 'data-new': this.fresh.has(c.id) ? 'true' : undefined },
      h('div', { class: 'ed-card__media' }, canvas, badge === null ? null : h('span', { class: 'ed-card__badge' }, badge)),
      h('div', { class: 'ed-card__body' }, title,
        h('p', { class: 'ed-card__what', text: lines.what || ' ' }),
        h('p', { class: 'ed-card__state', text: lines.state })),
      h('div', { class: 'ed-card__actions' },
        button({ kind: 'default', icon: acts.primary.act === 'restore' ? 'restore' : undefined, label: acts.primary.label, act: acts.primary.act, disabled: !acts.primary.enabled, title: acts.primary.reason || undefined, onClick: () => this.act(acts.primary.act, c) }),
        more));
    requestAnimationFrame(() => this.previews.draw(canvas, c.id, `${c.id}|${c.updatedAt ?? ''}|${c.logicHash ?? ''}`));
    return el;
  }

  private renameField(c: LibraryCard): HTMLElement {
    const input = h('input', { type: 'text', class: 'ed-input', value: c.title, 'aria-label': 'New name', 'data-act': 'rename-input', maxlength: 60 });
    const done = (save: boolean): void => {
      const t = input.value.trim();
      this.renaming = null;
      if (save && t !== '' && t !== c.title) this.ctx.run(this.ctx.api.renameMap(c.id, t).then(() => this.ctx.toast(`Renamed to ${t}.`, 'ok')), 'Renaming');
      else this.render(this.ctx.state());
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') { e.stopPropagation(); done(false); } });
    input.addEventListener('blur', () => { if (this.renaming === c.id) done(true); });
    requestAnimationFrame(() => { input.focus(); input.select(); });
    return h('div', { class: 'ed-card__rename' }, input);
  }

  private act(a: CardAction, c: LibraryCard): void {
    const api = this.ctx.api;
    switch (a) {
      case 'open': this.ctx.openMap(c.id); break;
      case 'duplicate': this.ctx.run(api.duplicateMap(c.id).then(() => { this.ctx.toast(`Copied ${c.title} to My maps.`, 'ok'); this.ctx.setUi({ libraryTab: 'mine' }); }), 'Copying'); break;
      case 'rename': this.renaming = c.id; this.sections.reset('cards'); this.render(this.ctx.state()); break;
      case 'export': this.ctx.run(api.exportMap(c.id).then(({ name, bytes }) => { saveFile(name, bytes); this.ctx.toast(`Exported ${c.title} as ${name}.`, 'ok'); }), 'Export'); break;
      case 'delete': {
        const q = DELETE[c.tab === 'drafts' ? 'drafts' : c.tab === 'trash' ? 'trash' : 'mine'];
        void this.ctx.confirm({ title: q.title(c.title), body: q.body, yes: q.yes, danger: true })
          .then((yes) => { if (yes) this.ctx.run(api.deleteMap(c.id).then(() => this.ctx.toast(q.done(c.title), 'ok')), 'Deleting'); });
        break;
      }
      case 'restore': this.ctx.run(api.restoreMap(c.id).then(() => { this.ctx.toast(`${c.title} is back in My maps.`, 'ok'); this.ctx.setUi({ libraryTab: 'mine' }); }), 'Restoring'); break;
    }
  }

  // ── maps in and out

  private setBusy(on: boolean): void {
    this.busy = on;
    this.render(this.ctx.state());
  }

  private pick(picker: HTMLInputElement): void {
    if (this.busy) return;
    picker.value = '';
    picker.click();
  }

  private take(picker: HTMLInputElement): void {
    const files = [...(picker.files ?? [])] as NamedFile[];
    picker.value = '';
    this.add(files);
  }

  /** Imports and restores the files, one at a time. One `.tcmap` reports in a message; several files, a backup, or anything refused, in the results dialog. */
  add(files: readonly NamedFile[]): void {
    if (files.length === 0 || this.busy) return;
    const gate = shareActions(this.ctx.state(), false).import;
    if (!gate.enabled) { this.ctx.toast(gate.reason, 'error'); return; }
    this.fresh.clear();
    this.setBusy(true);
    const quiet = files.length === 1 && fileKind((files[0] as NamedFile).name) === 'map';
    let show: ((run: ShareRun) => void) | null = null;
    let open = false;
    if (quiet) this.ctx.toast(`Checking ${(files[0] as NamedFile).name}…`);
    else { show = this.ctx.report(emptyRun(files), () => { open = false; }); open = true; }
    this.ctx.run(addFiles(this.ctx.api, files, (run) => { if (open) show?.(run); }).then((run) => {
      for (const ref of addedRefs(run)) this.fresh.add(ref);
      if (showsMine(run)) this.ctx.setUi({ libraryTab: 'mine' });
      const t = toastFor(run);
      if (t !== null) this.ctx.toast(t.text, t.tone);
      else if (show === null) this.ctx.report(run);
      else if (open) show(run);
      else this.ctx.toast(summary(run), run.lines.some((l) => l.result === 'refused') ? 'error' : 'ok');
    }).finally(() => this.setBusy(false)), 'Adding maps');
  }

  private backup(): void {
    if (this.busy) return;
    this.setBusy(true);
    this.ctx.toast('Packing your maps into one file…');
    this.ctx.run(this.ctx.api.backupMaps().then((b) => {
      saveFile(b.name, b.bytes);
      if (b.skipped.length === 0) { this.ctx.toast(`Backed up ${plural(b.count, 'map')} to ${b.name}.`, 'ok'); return; }
      this.ctx.report({ kind: 'backup', running: false, current: '', done: b.count, total: b.count + b.skipped.length, saved: b.name, lines: b.skipped.map((x) => ({ file: x.title, title: x.title, result: 'refused', reason: x.reason, ref: null, whole: false })) });
    }).finally(() => this.setBusy(false)), 'Backup');
  }

  /** Files dragged over the screen show where they go; dropped, they are added as if chosen with Import (a `.tcbackup` is restored). */
  private listenForDrops(): void {
    const hasFiles = (e: DragEvent): boolean => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const show = (on: boolean): void => { this.dropEl.hidden = !on; };
    this.el.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); this.dragDepth++; show(true); });
    this.el.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer !== null) e.dataTransfer.dropEffect = this.dropEl.hasAttribute('data-off') || this.busy ? 'none' : 'copy';
    });
    this.el.addEventListener('dragleave', () => { this.dragDepth = Math.max(0, this.dragDepth - 1); if (this.dragDepth === 0) show(false); });
    this.el.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      this.dragDepth = 0;
      show(false);
      this.add([...(e.dataTransfer?.files ?? [])] as NamedFile[]);
    });
  }
}
