// The mod app's shell (plan docs/plans/mod-app.md 6): Forge's three columns (sidebar, main with header and the active screen, inspect panel), the banners
// (saving, broken changes, base changed), the screen-wide state (screen, selection, inspected unit, sort, filters, bulk values), the keyboard (Esc,
// Ctrl/Cmd+Z, Ctrl/Cmd+Y, Shift+Z) and the confirm flows of every restore (plan 4). Components read the state through `Shell` and call back into it.
import { categoryLabel, emptyQuery, gridRows, NO_SIDE_COLOUR, sideColours, visibleColumns } from '@threat-command/client/mods/index';
import type { BulkOpKind, FactionNode, GridQuery, GridSort, ModColumn, SharedEdit, UnitCategory, UnitRow } from '@threat-command/client/mods/index';
import { factionTree } from '@threat-command/client/mods/index';
import type { GameMeta, ModSession, Result } from '../session';
import { btn, fill, h, icon, plural } from './dom';
import { confirmDialog, dialogOpen, toast } from './dialogs';
import { closePopover } from './menus';
import { Sidebar } from './sidebar';
import { Header } from './header';
import { Toolbar } from './toolbar';
import { BulkPanel } from './bulk';
import { Grid } from './grid';
import { Inspector } from './inspect';
import { StatusBar } from './statusBar';
import { renderProfiles } from '../screens/profiles';
import { renderImport } from '../screens/importScreen';
import { renderExport } from '../screens/exportScreen';
import { renderHistory } from '../screens/history';
import { renderFavorites } from '../screens/favorites';
import { renderSettings } from '../screens/settings';

export type Screen = 'editor' | 'profiles' | 'import' | 'export' | 'history' | 'favorites' | 'settings';
export const SCREENS: readonly { id: Screen; label: string; icon: 'editor' | 'profiles' | 'import' | 'export' | 'history' | 'star' | 'settings' }[] = [
  { id: 'editor', label: 'Unit Editor', icon: 'editor' },
  { id: 'profiles', label: 'Profiles', icon: 'profiles' },
  { id: 'import', label: 'Import Mods', icon: 'import' },
  { id: 'export', label: 'Export Mods', icon: 'export' },
  { id: 'history', label: 'Version History', icon: 'history' },
  { id: 'favorites', label: 'Favorites', icon: 'star' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

export interface BulkCard { op: BulkOpKind; value: string }

export interface UiState {
  screen: Screen;
  selected: Set<string>;
  activeUnit: string | null;
  sort: GridSort;
  query: GridQuery;
  bulk: Map<string, BulkCard>;
  /** Expanded sides in the factions tree. */
  expanded: Set<string | null>;
  drawer: boolean;
  showBroken: boolean;
}

export const CATEGORY_COLOURS: Record<UnitCategory, string> = { infantry: '#6fae7a', vehicle: '#6f9fce', aircraft: '#b58ad0', structure: '#8a93a3', other: '#a99f8c' };

export interface ShellDeps {
  session: ModSession;
  meta: GameMeta;
  /** Where saves go: the game service (`dev`), this browser, or nowhere. */
  storeKind: 'dev' | 'browser' | null;
  /** The content set's own colours and the URL the "Back to game" button leaves for. */
  gameUrl: string;
  params: URLSearchParams;
}

export class Shell {
  readonly s: ModSession;
  readonly meta: GameMeta;
  readonly ui: UiState;
  readonly colours: Map<string, string>;
  readonly tree: () => FactionNode[];
  columns: ModColumn[] = [];
  shown: UnitRow[] = [];

  private readonly app: HTMLElement;
  private readonly main: HTMLElement;
  private readonly banners: HTMLElement;
  private readonly editorBox: HTMLElement;
  private readonly screenBox: HTMLElement;
  private readonly scrim: HTMLElement;
  readonly sidebar: Sidebar;
  readonly header: Header;
  readonly toolbar: Toolbar;
  readonly bulkPanel: BulkPanel;
  readonly grid: Grid;
  readonly inspector: Inspector;
  readonly status: StatusBar;
  private readonly strip: HTMLElement;
  private screenSig = '';

  constructor(private readonly root: HTMLElement, readonly deps: ShellDeps) {
    this.s = deps.session;
    this.meta = deps.meta;
    this.ui = {
      screen: 'editor', selected: new Set(), activeUnit: null, sort: { key: 'name', dir: 1 }, query: emptyQuery(), bulk: new Map(),
      expanded: new Set(this.meta.sides.length > 0 ? [] : []), drawer: false, showBroken: false,
    };
    this.colours = sideColours(this.meta.sides, (this.s.ws.base.factions?.entries ?? []) as unknown[]);
    let treeCache: { rows: UnitRow[]; tree: FactionNode[] } | null = null;
    this.tree = () => {
      if (treeCache?.rows !== this.s.rows) {
        const order = this.meta.sides.map((x) => x.key);
        const factions = (this.s.ws.base.factions?.entries ?? []) as unknown[];
        // the content set orders sides by key; the tree's sides are base sides, so order them by where each key's faction sits
        const sideOrder = [...new Set(order.map((k) => this.sideOfKey(k)))];
        // a side is named by the content set's first faction of it (Zero Hour's generals are all playable, so "the playable one" is not enough)
        const baseLabel = new Map<string, string>();
        for (const k of order) {
          const side = this.sideOfKey(k);
          const fid = this.meta.sides.find((x) => x.key === k)?.faction;
          const f = factions.find((e) => (e as { id?: unknown }).id === fid) as { label?: unknown } | undefined;
          if (!baseLabel.has(side) && typeof f?.label === 'string') baseLabel.set(side, f.label);
        }
        const tree = factionTree(this.s.rows, factions, this.s.labels, sideOrder).map((n) => (n.side !== null && baseLabel.has(n.side) ? { ...n, label: baseLabel.get(n.side) as string } : n));
        treeCache = { rows: this.s.rows, tree };
      }
      return treeCache.tree;
    };
    const firstSide = this.tree()[0]?.side;
    if (firstSide !== undefined) this.ui.expanded.add(firstSide);

    this.sidebar = new Sidebar(this);
    this.header = new Header(this);
    this.toolbar = new Toolbar(this);
    this.bulkPanel = new BulkPanel(this);
    this.grid = new Grid(this);
    this.inspector = new Inspector(this);
    this.status = new StatusBar(this);
    this.strip = h('div', { class: 'md-strip', role: 'region', 'aria-label': 'Selected units' });
    this.banners = h('div', { class: 'md-banners' });
    this.editorBox = h('div', { style: 'display:contents' }, this.toolbar.el, this.bulkPanel.el, this.strip, h('div', { class: 'md-gridwrap' }, this.grid.el, this.status.el));
    this.screenBox = h('div', { class: 'md-screen md-scroll', role: 'region' });
    this.main = h('main', { class: 'md-main', 'aria-label': 'Mod app' }, this.header.el, this.banners, this.editorBox, this.screenBox);
    this.scrim = h('div', { class: 'md-scrim', hidden: true });
    this.scrim.addEventListener('click', () => this.closeOverlays());
    this.app = h('div', { class: 'md-app' }, this.sidebar.el, this.main, this.inspector.el, this.scrim);
    root.replaceChildren(this.app);
    this.s.on(() => this.update());
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('resize', () => this.update());
    window.addEventListener('beforeunload', (e) => { if (this.s.unsaved) { e.preventDefault(); e.returnValue = ''; } });
    this.update();
  }

  /** The tree side (a faction's base side) of a content set side key. */
  sideOfKey(key: string): string {
    const faction = this.meta.sides.find((x) => x.key === key)?.faction;
    const f = (this.s.ws.base.factions?.entries ?? []).find((e) => (e as { id?: unknown }).id === faction) as { baseSide?: unknown; side?: unknown } | undefined;
    return typeof f?.baseSide === 'string' ? f.baseSide : typeof f?.side === 'string' ? f.side : key;
  }

  colourOf(side: string | null): string { return side === null ? NO_SIDE_COLOUR : (this.colours.get(side) ?? NO_SIDE_COLOUR); }
  sideLabel(side: string | null): string { return this.tree().find((n) => n.side === side)?.label ?? (side ?? 'No faction'); }
  generalLabel(id: string): string {
    for (const n of this.tree()) { const g = n.generals.find((x) => x.id === id); if (g) return `${n.label} · ${g.label}`; }
    return id;
  }
  filterLabel(): string {
    const f = this.ui.query.faction;
    return f.kind === 'all' ? 'All factions' : f.kind === 'side' ? this.sideLabel(f.side) : this.generalLabel(f.general);
  }
  /** Narrow screens: the inspector is a sheet, the sidebar a drawer. */
  get narrow(): boolean { return window.innerWidth < 1100; }
  /** The inspector shows on the Unit Editor when Settings say so; as a sheet (narrow screens) only while a unit is inspected. */
  get inspectorOpen(): boolean { return this.ui.screen === 'editor' && this.s.settings.inspectOpen && (!this.narrow || this.ui.activeUnit !== null); }

  /** Closes the inspector: on a narrow screen the sheet goes (the unit is let go, the setting kept); else the panel is turned off. */
  closeInspector(): void {
    if (this.narrow) { this.ui.activeUnit = null; this.update(); } else this.s.updateSettings({ inspectOpen: false });
  }

  // ── rendering ───────────────────────────────────────────────────────────────────────────────────────

  update(): void {
    this.columns = visibleColumns(this.s.settings.visible);
    this.shown = gridRows(this.s.rows, this.ui.query, this.ui.sort, this.columns, this.s.changed);
    if (this.ui.activeUnit !== null && !this.s.rowById.has(this.ui.activeUnit)) this.ui.activeUnit = null;
    const editor = this.ui.screen === 'editor';
    this.app.classList.toggle('drawer-open', this.ui.drawer);
    this.sidebar.update();
    this.header.update();
    this.renderBanners();
    this.editorBox.style.display = editor ? 'contents' : 'none';
    this.screenBox.hidden = editor;
    if (editor) {
      this.toolbar.update();
      this.bulkPanel.update();
      this.renderStrip();
      this.grid.update();
      this.status.update();
    } else {
      this.renderScreen();
    }
    this.inspector.el.hidden = !this.inspectorOpen;
    if (this.inspectorOpen) this.inspector.update();
    this.scrim.hidden = !(this.ui.drawer || (this.narrow && this.inspectorOpen));
  }

  private renderScreen(): void {
    const sig = `${this.ui.screen}|${this.s.state.rev}|${JSON.stringify(this.s.state.history.length)}|${this.s.state.active}|${this.s.profiles.length}|${this.s.modifiedCount}|${JSON.stringify(this.s.settings)}|${this.s.status.kind}|${this.s.state.favorites.join(',')}`;
    // a screen with inputs (Import) keeps its elements while nothing it shows has changed
    if (sig === this.screenSig && this.screenBox.childElementCount > 0) return;
    this.screenSig = sig;
    const inner = h('div', { class: 'md-screen-inner' });
    switch (this.ui.screen) {
      case 'profiles': renderProfiles(this, inner); break;
      case 'import': renderImport(this, inner); break;
      case 'export': renderExport(this, inner); break;
      case 'history': renderHistory(this, inner); break;
      case 'favorites': renderFavorites(this, inner); break;
      case 'settings': renderSettings(this, inner); break;
      default: break;
    }
    const top = this.screenBox.scrollTop;
    fill(this.screenBox, inner);
    this.screenBox.scrollTop = top;
  }

  /** Re-render the current screen even when its signature is unchanged (an Import step finished). */
  refreshScreen(): void { this.screenSig = ''; this.update(); }

  private renderStrip(): void {
    const n = this.ui.selected.size;
    const show = n > 0 && !this.s.settings.bulkOpen;
    this.strip.hidden = !show;
    if (!show) return;
    fill(this.strip,
      h('span', { class: 'md-strip-n', text: String(n) }),
      h('span', { class: 'md-strip-label', text: n === 1 ? 'unit selected' : 'units selected' }),
      h('div', { class: 'md-strip-actions' },
        btn({ label: 'Open Bulk Edit', icon: 'bulk', cls: 'strip-open', act: 'open-bulk', title: `Change the ${n === 1 ? 'selected unit' : `${n} selected units`} together: add to, multiply or set their values`, onClick: () => this.s.updateSettings({ bulkOpen: true }) }),
        btn({ label: `Select all ${this.shown.length}`, cls: 'strip-ghost', act: 'select-all-filtered', title: `Select all ${this.shown.length} units the grid shows now`, onClick: () => { this.ui.selected = new Set(this.shown.map((r) => r.id)); this.update(); } }),
        btn({ label: 'Deselect', cls: 'ghost sm', act: 'deselect', title: 'Clear the selection', onClick: () => { this.ui.selected.clear(); this.update(); } })));
  }

  private renderBanners(): void {
    const out: HTMLElement[] = [];
    const st = this.s.status;
    if (st.kind === 'readonly') {
      out.push(this.banner('danger', [h('b', { text: 'The saved mods for this game cannot be read. ' }), `${st.message} Nothing is saved until this is fixed; Export still works.`], []));
    } else if (st.kind === 'unavailable' || st.kind === 'refused') {
      out.push(this.banner('danger', [h('b', { text: 'Your last change is not saved. ' }), st.message], [btn({ label: 'Try again', cls: 'sm danger', act: 'save-retry', title: 'Try to save your last change again', onClick: () => this.s.retrySave() })]));
    } else if (st.kind === 'conflict') {
      out.push(this.banner('warn', [h('b', { text: 'These mods were changed in another tab or window. ' }), 'Reload to see that version, or keep this one and save it over it.'], [
        btn({ label: 'Reload theirs', cls: 'sm', act: 'conflict-reload', title: 'Load the version saved in the other tab or window; your changes here are dropped', onClick: () => { void this.s.reloadFromStore().then((r) => this.report(r, 'Reloaded the saved mods.')); } }),
        btn({ label: 'Keep mine', cls: 'sm accent-outline', act: 'conflict-keep', title: 'Save the version in this tab over the other one', onClick: () => { void this.s.keepMine().then((r) => this.report(r, 'Saved this version.')); } }),
      ]));
    }
    const active = this.s.active;
    if (active !== null && !this.s.broken.ok) {
      const rep = this.s.broken;
      const n = rep.broken.length;
      const list = this.ui.showBroken ? h('div', { class: 'md-banner-list md-scroll', 'data-act': 'broken-list' },
        ...rep.broken.map((b) => h('div', {}, h('span', { class: 'code', text: b.code }), ` · patch ${b.index + 1} · ${b.patch.kind} ${b.patch.entry}${'path' in b.patch ? ` ${b.patch.path}` : ''} · ${b.message}`)),
        ...rep.document.map((d) => h('div', {}, h('span', { class: 'code', text: d.code }), ` · ${d.message}`))) : null;
      const text = n > 0
        ? [h('b', { text: `${plural(n, 'change')} in "${active.label}" no longer ${n === 1 ? 'applies' : 'apply'} to this version of ${this.meta.label}. ` }), 'The grid shows the default values until they are dropped. Nothing else in the mod is lost.']
        : [h('b', { text: `"${active.label}" does not apply to this version of ${this.meta.label}. ` }), rep.document[0]?.message ?? ''];
      out.push(this.banner('danger', text, [
        btn({ label: this.ui.showBroken ? 'Hide list' : 'Show changes', cls: 'sm', act: 'broken-toggle', title: this.ui.showBroken ? 'Hide the list of changes that no longer apply' : 'List the changes that no longer apply, and why', onClick: () => { this.ui.showBroken = !this.ui.showBroken; this.update(); } }),
        n > 0 ? btn({ label: 'Drop broken changes', icon: 'trash', cls: 'sm danger', act: 'drop-broken', title: `Remove the ${plural(n, 'change')} that no longer ${n === 1 ? 'applies' : 'apply'} (asks first; the rest of the mod stays)`, onClick: () => void this.confirmDropBroken() }) : null,
      ].filter((x): x is HTMLButtonElement => x !== null), list));
    } else if (active !== null && this.s.baseChanged.length > 0) {
      out.push(this.banner('warn', [h('b', { text: `"${active.label}" was made for an earlier version of ${this.meta.label}'s rules. ` }), 'Its changes still apply; the values they start from may differ, so check them.'], [
        btn({ label: 'Mark as checked', icon: 'check', cls: 'sm', act: 'base-checked', title: 'You have checked the values: stop showing this warning for this version', onClick: () => { this.s.markBaseChecked(); toast('Marked as checked against this version.'); } }),
      ]));
    }
    fill(this.banners, ...out);
  }

  private banner(tone: 'danger' | 'warn', text: (Node | string)[], actions: HTMLElement[], extra: HTMLElement | null = null): HTMLElement {
    return h('div', { class: `md-banner ${tone}`, role: tone === 'danger' ? 'alert' : 'status' }, icon('warning'), h('div', { class: 'md-banner-text' }, ...text), ...actions, extra);
  }

  // ── navigation ──────────────────────────────────────────────────────────────────────────────────────

  go(screen: Screen): void {
    closePopover();
    this.ui.screen = screen;
    this.ui.drawer = false;
    this.screenSig = '';
    this.update();
  }

  inspect(id: string | null, open = true): void {
    this.ui.activeUnit = id;
    if (open && !this.s.settings.inspectOpen) this.s.updateSettings({ inspectOpen: true });
    else this.update();
  }

  closeOverlays(): void {
    if (this.ui.drawer) { this.ui.drawer = false; this.update(); return; }
    if (this.narrow && this.inspectorOpen) this.closeInspector();
  }

  private onKey(e: KeyboardEvent): void {
    if (dialogOpen()) return;
    const t = e.target as HTMLElement | null;
    const typing = t !== null && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      if (closePopover()) return;
      if (typing) return;
      if (this.ui.drawer || (this.narrow && this.inspectorOpen)) { this.closeOverlays(); return; }
      if (this.ui.selected.size > 0) { this.ui.selected.clear(); this.update(); }
      return;
    }
    if (typing || !mod) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); this.undo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); this.redo(); }
  }

  undo(): void { const t = this.s.undo(); if (t !== null) toast(t ? `Undone: ${t}` : 'Undone.'); }
  redo(): void { const t = this.s.redo(); if (t !== null) toast(t ? `Redone: ${t}` : 'Redone.'); }

  /** Shows a command's result: its message as a toast, an error as an error toast; with `undoable`, an Undo button. */
  report(r: Result, okText?: string, undoable = false): void {
    if (!r.ok) { toast(r.message, { tone: 'error' }); return; }
    const text = r.message ?? okText;
    if (text) toast(text, undoable ? { action: { label: 'Undo', run: () => this.undo() } } : {});
  }

  // ── restores, with their confirms (plan 4) ──────────────────────────────────────────────────────────

  private get confirming(): boolean { return this.s.settings.confirm; }

  async confirmResetUnit(id: string): Promise<void> {
    const name = this.s.nameOf(id);
    const plan = this.s.unitResetPlan(id);
    if (plan.own === 0 && plan.shared.length === 0) { toast(`${name} already plays its default values.`); return; }
    let include: SharedEdit[] = [];
    if (this.confirming) {
      const sharedText = plan.shared.map((x) => `${x.entry.replace(/^[a-z][a-z0-9]*\./, '')} for all ${x.users} users`).join(', ');
      const res = await confirmDialog({
        title: `Reset ${name} to default?`,
        body: [plan.own > 0 ? h('span', {}, h('b', { text: plural(plan.own, 'change') }), ' to this unit will be removed. ') : h('span', { text: 'This unit has no changes of its own. ' }), 'You can undo this.'],
        ...(plan.shared.length > 0 ? { check: { label: `Also reset ${sharedText}`, checked: false } } : {}),
        confirm: 'Reset unit', act: 'confirm-reset-unit',
      });
      if (!res.ok) return;
      if (res.checked) include = plan.shared;
    }
    const r = this.s.resetUnit(id, include);
    if (!r.ok) { this.report(r); return; }
    if ((r.removed ?? 0) === 0) { toast(`${name} had nothing of its own to reset; its shared changes were kept.`); return; }
    this.report(r, `${name} is back to default. ${plural(r.removed ?? 0, 'change')} removed.`, true);
  }

  async confirmResetAll(): Promise<void> {
    const active = this.s.active;
    const n = this.s.modifiedCount;
    if (active === null || n === 0) { toast(`${this.meta.label} already plays its default values.`); return; }
    if (this.confirming) {
      const res = await confirmDialog({
        title: `Reset all of ${this.meta.label} to default?`,
        body: [h('b', { text: plural(n, 'change') }), ` in "${active.label}" will be removed. The profile stays, empty, and you can undo this.`],
        confirm: 'Reset all', act: 'confirm-reset-all',
      });
      if (!res.ok) return;
    }
    const r = this.s.resetAll();
    this.report(r, `All of ${this.meta.label} is back to default. ${plural(r.ok ? (r.removed ?? 0) : 0, 'change')} removed.`, true);
  }

  async confirmResetFaction(side: string | null): Promise<void> {
    const label = this.sideLabel(side);
    const n = this.s.factionResetCount(side);
    if (n === 0) { toast(`${label} already plays its default values.`); return; }
    if (this.confirming) {
      const res = await confirmDialog({
        title: `Reset ${label} to default?`,
        body: [h('b', { text: plural(n, 'change') }), ` to ${label} units will be removed. Changes to definitions other factions share are kept. You can undo this.`],
        confirm: `Reset ${label}`, act: 'confirm-reset-faction',
      });
      if (!res.ok) return;
    }
    const r = this.s.resetFaction(side, label);
    this.report(r, `${label} is back to default. ${plural(r.ok ? (r.removed ?? 0) : 0, 'change')} removed.`, true);
  }

  async confirmDropBroken(): Promise<void> {
    const n = this.s.broken.broken.length;
    if (this.confirming) {
      const res = await confirmDialog({
        title: `Drop ${plural(n, 'change')} that no longer ${n === 1 ? 'applies' : 'apply'}?`,
        body: ['Only the changes this version of the rules refuses are removed; the rest of the mod stays. You can undo this.'],
        confirm: 'Drop them', act: 'confirm-drop-broken',
      });
      if (!res.ok) return;
    }
    const r = this.s.dropBroken();
    this.report(r, `Dropped ${plural(r.ok ? (r.dropped ?? 0) : 0, 'change')}. The rest of the mod applies again.`, true);
  }

  useVanilla(): void {
    const r = this.s.useVanilla();
    this.report(r, `Playing Vanilla ${this.meta.label}. Your profiles are kept.`, true);
  }

  /** "Back to game": the game tab that opened this one when it is still there, else the game's page (plan 5.3). */
  backToGame(): void {
    const opener = window.opener as Window | null;
    try {
      if (opener && !opener.closed && opener.location.origin === location.origin) { opener.focus(); window.close(); if (!window.closed) location.assign(this.deps.gameUrl); return; }
    } catch { /* a cross-origin opener: leave for the game page */ }
    location.assign(this.deps.gameUrl);
  }

  categoryStyle(c: UnitCategory): string { const col = CATEGORY_COLOURS[c]; return `background:${col}1f;color:${col};`; }
  categoryText = categoryLabel;
}
