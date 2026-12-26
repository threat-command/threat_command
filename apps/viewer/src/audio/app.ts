// The Audio Library page: sort, rate and recategorise the sound library quickly (docs/tools/audio-library.md).
// Plain TypeScript and DOM like the rest of the viewer. Regions are re-rendered from state; events are delegated on
// `data-act` attributes; the table is virtualised (only the visible rows exist).
import { icon, starIcon } from './icons';
import {
  ALL_REQUESTS, Library, OTHER_FACTION, categoryPatch, chips, emptyFilter, factionOf, filterItems, fmtCount, fmtDb, fmtDuration, labelFromId,
  isReviewed, lineOf, listItems, mergedExport, nextAfter, ratingPatch, reviewProgress, treeCounts, triage, unitOf,
} from './model';
import type { CatalogItem, Filter, Kind, Scope, Sort, SortKey, TreeCounts } from './model';
import { closePicker, openPicker, pickerOpen } from './picker';
import type { PickOption } from './picker';
import { Player, audioUrl } from './player';
import type { ReviewPatch } from './review';
import { ReviewStore } from './store';

type View = 'library' | 'triage';

interface Prefs {
  autoplay: boolean;
  advance: boolean;
  volume: number;
  compact: boolean;
  theme: 'dark' | 'light';
  inspect: boolean;
  filtersOpen: boolean;
}

interface Saved { view: View; scope: Scope; sort: Sort; sam: number[]; review?: string; unreviewed?: boolean }

const PREFS_KEY = 'gen.audioLibrary.prefs';
const SAVED_KEY = 'gen.audioLibrary.place';
const FACTION_COLOR: Record<string, string> = { Argent: '#6fd3ec', Kiln: '#f2c443', Fray: '#a9d05e' };

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const load = <T>(key: string): Partial<T> => { try { return JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<T>; } catch { return {}; } };
const store = (key: string, v: unknown): void => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode: fine */ } };

/** The colour family of a category, by its id. */
export function catVar(category: string, kind: Kind): string {
  if (kind === 'voice') return 'var(--cat-voice)';
  if (/explos|impact|debris|blast/.test(category)) return 'var(--cat-blast)';
  if (/weapon|gun|rocket|missile|laser|energy|cannon/.test(category)) return 'var(--cat-weapon)';
  if (/air|heli|plane|jet|drone/.test(category)) return 'var(--cat-air)';
  if (/vehicle|tank|engine|track/.test(category)) return 'var(--cat-vehicle)';
  if (/people|infantry|foot|person/.test(category)) return 'var(--cat-people)';
  return 'var(--cat-other)';
}

/** Mirrored bars in a 64x2 box; scales to any size with preserveAspectRatio="none". */
function wavePath(w: readonly number[]): string {
  if (w.length === 0) return 'M0 0.96h64v0.08H0z';
  const n = w.length;
  const step = 64 / n;
  let d = '';
  for (let i = 0; i < n; i++) {
    const h = Math.max(0.035, Math.min(1, w[i]!));
    d += `M${(i * step + step * 0.14).toFixed(2)} ${(1 - h).toFixed(3)}h${(step * 0.72).toFixed(2)}v${(2 * h).toFixed(3)}h-${(step * 0.72).toFixed(2)}z`;
  }
  return d;
}

export class AudioApp {
  readonly lib: Library;
  readonly review: ReviewStore;
  readonly player = new Player();
  private prefs: Prefs;
  view: View;
  filter: Filter;
  sort: Sort;
  /** the rows of the library view (recomputed when the filter or sort changes, not when a rating changes, so rows do not jump) */
  list: CatalogItem[] = [];
  private listIndex = new Map<string, number>();
  activeId: string | undefined;
  readonly selected = new Set<string>();
  private lastChecked: string | undefined;
  private readonly expanded = new Set<string>();
  private readonly skipped = new Set<string>();
  private triageId: string | undefined;
  private readonly triageBack: string[] = [];
  private readonly broken = new Map<string, string>();
  private readonly paths = new Map<string, string>();
  private counts!: TreeCounts;
  private rowH = 40;
  private listMode = false;
  private range: [number, number] = [-1, -1];
  private drawer = false;
  private toastTimer = 0;
  private noteTimer = 0;
  private readonly el: Record<string, HTMLElement> = {};

  constructor(root: HTMLElement, lib: Library, review: ReviewStore, readonlyReason: string | null, private readonly warnings: string[]) {
    this.lib = lib;
    this.review = review;
    const p = load<Prefs>(PREFS_KEY);
    this.prefs = {
      autoplay: p.autoplay ?? true, advance: p.advance ?? true, volume: typeof p.volume === 'number' ? p.volume : 0.8,
      compact: p.compact ?? false, theme: p.theme === 'light' ? 'light' : 'dark', inspect: p.inspect ?? true, filtersOpen: p.filtersOpen ?? false,
    };
    const saved = load<Saved>(SAVED_KEY);
    this.view = saved.view === 'triage' ? 'triage' : 'library';
    const savedReview = lib.requests.valid(saved.review) ? saved.review : undefined;
    this.filter = {
      ...emptyFilter(), scope: this.validScope(saved.scope), sam: Array.isArray(saved.sam) ? saved.sam.filter((n) => Number.isInteger(n) && n >= 0 && n <= 5) : [],
      review: savedReview, unreviewed: savedReview !== undefined && saved.unreviewed === true,
    };
    this.sort = saved.sort && typeof saved.sort.key === 'string' && (saved.sort.dir === 1 || saved.sort.dir === -1) ? saved.sort : { key: 'catalog', dir: 1 };
    document.documentElement.dataset.theme = this.prefs.theme;
    // open the sidebar branch of the scope the page reopens in
    if (this.filter.scope.category) this.expanded.add(`c:${this.filter.scope.category}`);
    if (this.filter.scope.faction) this.expanded.add(`f:${this.filter.scope.faction}`);
    this.player.setVolume(this.prefs.volume);
    this.build(root);
    if (readonlyReason) this.readonlyReason = readonlyReason;
    this.wire();
    this.refreshList();
    // start on the first row (without playing) so the Inspect panel and the keys have something to act on
    if (this.list[0]) this.activeId = this.list[0].id;
    this.renderAll();
    if (warnings.length) this.toast(warnings.join('; '));
  }

  private readonlyReason: string | null = null;

  private validScope(s: Partial<Scope> | undefined): Scope {
    if (!s || (s.kind !== 'voice' && s.kind !== 'sfx')) return { kind: 'all' };
    if (s.kind === 'sfx') {
      const cat = s.category !== undefined ? this.lib.catById.get(s.category) : undefined;
      return { kind: 'sfx', category: cat?.id, subcategory: cat && cat.subcategories.some((x) => x.id === s.subcategory) ? s.subcategory : undefined };
    }
    return { kind: 'voice', faction: s.faction, unit: s.unit, line: s.line };
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // skeleton

  private build(root: HTMLElement): void {
    root.innerHTML = `
      <div class="shell">
        <aside class="sidebar" data-r="side" aria-label="Library navigation"></aside>
        <div class="main">
          <header class="top" data-r="top"></header>
          <div class="toolbar">
            <label class="search">${icon('search')}<input data-r="q" type="search" placeholder="Search names, tags, lines…" aria-label="Search" spellcheck="false" autocomplete="off"><span class="k">/</span></label>
            <div class="chips" data-r="chips" role="group" aria-label="Refine"></div>
            <div class="tb-r" data-r="tbr"></div>
          </div>
          <div data-r="filters"></div>
          <div data-r="bulk"></div>
          <div data-r="banner"></div>
          <div class="gridwrap" data-r="gridwrap">
            <div class="grid scroll" data-r="grid" tabindex="0" role="grid" aria-label="Sounds">
              <div class="ghead" data-r="ghead" role="row"></div>
              <div class="rows" data-r="rows"><div class="slice" data-r="slice"></div></div>
            </div>
          </div>
          <div class="triage scroll" data-r="triage" tabindex="-1" hidden></div>
          <footer class="status" data-r="status"></footer>
        </div>
        <aside class="inspect" data-r="inspect" aria-label="Inspect" hidden></aside>
      </div>
      <div class="scrim" data-r="scrim" data-act="drawer" hidden></div>`;
    root.querySelectorAll<HTMLElement>('[data-r]').forEach((e) => { this.el[e.dataset.r!] = e; });
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // state helpers

  private entry(id: string) { return this.review.doc.items[id]; }
  /** an item's name in a sentence (voice lines in quotes) */
  private named(it: CatalogItem): string { return it.kind === 'voice' && it.voice?.text ? `“${it.voice.text}”` : it.name; }
  private eff(item: CatalogItem) { return this.lib.effective(item, this.entry(item.id)); }
  private savePlace(): void { store(SAVED_KEY, { view: this.view, scope: this.filter.scope, sort: this.sort, sam: this.filter.sam, review: this.filter.review, unreviewed: this.filter.unreviewed } satisfies Saved); }
  private savePrefs(): void { store(PREFS_KEY, this.prefs); }

  refreshList(keepScroll = false): void {
    this.list = listItems(this.lib, this.review.doc, this.filter, this.sort);
    this.listIndex = new Map(this.list.map((it, i) => [it.id, i]));
    if (this.activeId !== undefined && !this.listIndex.has(this.activeId) && this.view === 'library') this.activeId = undefined;
    this.range = [-1, -1];
    if (!keepScroll) this.el.grid!.scrollTop = 0;
    this.savePlace();
  }

  private setFilter(f: Partial<Filter>): void {
    this.filter = { ...this.filter, ...f };
    this.refreshList();
    this.renderAll();
  }

  private setScope(scope: Scope): void {
    this.drawer = false;
    this.setFilter({ scope });
  }

  private triageState() { return triage(this.lib, this.review.doc, this.filter, this.sort, this.skipped); }

  /** the table shows the sounds the audio agent asked solar.io to review (a group, or all of them) */
  private reviewing(): boolean { return this.filter.review !== undefined; }

  private reviewTitle(sel: string): string { return sel === ALL_REQUESTS ? 'All for review' : this.lib.requests.group(sel)?.title ?? 'For review'; }

  /** Goes to a review group (or all of them): its sounds in the group's order, other filters cleared (the search stays). */
  private selectReview(sel: string | undefined): void {
    this.drawer = false;
    if (this.view === 'triage') { this.triageId = undefined; this.triageBack.length = 0; }
    this.filter = { ...emptyFilter(), search: this.filter.search, review: sel };
    this.refreshList();
    if (this.view === 'library' && this.activeId === undefined && this.list[0]) this.activeId = this.list[0].id;
    this.layout();
    this.renderAll();
  }

  private scopeLabel(s: Scope = this.filter.scope): string {
    const sel = this.filter.review;
    if (sel === undefined) return this.placeLabel(s);
    return [this.reviewTitle(sel), s.kind === 'all' ? '' : this.placeLabel(s)].filter(Boolean).join(' › ');
  }

  private placeLabel(s: Scope): string {
    if (s.kind === 'all') return 'All sounds';
    if (s.kind === 'voice') return ['Voice', s.faction, s.unit, s.line ? labelFromId(s.line) : undefined].filter(Boolean).join(' › ');
    if (!s.category) return 'Sound effects';
    return this.lib.categoryLabel(s.category, s.subcategory);
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // rendering

  renderAll(): void {
    this.counts = treeCounts(this.lib, this.review.doc);
    this.renderSide();
    this.renderTop();
    this.renderToolbar();
    this.renderFilters();
    this.renderBulk();
    this.renderBanner();
    const tri = this.view === 'triage';
    this.el.gridwrap!.hidden = tri;
    this.el.triage!.hidden = !tri;
    if (tri) this.renderTriage(); else { this.renderHead(); this.renderRows(true); }
    this.renderInspect();
    this.renderStatus();
    this.el.side!.classList.toggle('open', this.drawer);
    this.el.scrim!.hidden = !this.drawer;
  }

  /** after a rating, favourite or category change: everything but the row set */
  private renderAfterEdit(): void {
    this.counts = treeCounts(this.lib, this.review.doc);
    this.renderSide();
    this.renderTop();
    this.renderToolbar();
    this.renderFilters();
    this.renderBanner();
    if (this.view === 'triage') this.renderTriage(); else this.renderRows(true);
    this.renderInspect();
    this.renderStatus();
  }

  private renderSide(): void {
    const c = this.counts;
    const s = this.filter.scope;
    const f = this.filter;
    const lib = this.view === 'library';
    const nav = (act: string, ic: string, label: string, on: boolean, n: string, badge = false): string =>
      `<button class="nav-btn${on ? ' on' : ''}" data-act="${act}">${icon(ic)}<span class="lbl">${label}</span><span class="${badge ? 'badge' : 'n'}">${n}</span></button>`;
    const unrated = c.all - c.rated;
    let h = `<div class="brand"><div class="brand-tile">TC</div><div><div class="brand-name">THREAT COMMAND</div><div class="brand-sub">Engine · Audio Library</div></div></div><nav class="nav scroll">`;
    // For review: what the audio agent asked solar.io to listen to, group by group, with how many he has reviewed
    if (this.lib.requests.groups.length) {
      const prog = (sel: string): string => { const p = reviewProgress(this.lib, this.review.doc, sel); return `<span class="n${p.reviewed === p.total ? ' done' : ''}" title="${p.reviewed} of ${p.total} reviewed">${fmtCount(p.reviewed)}/${fmtCount(p.total)}</span>`; };
      const rnav = (sel: string, label: string, ic?: string): string =>
        `<button class="nav-btn${f.review === sel ? ' on' : ''}" data-act="nav-review" data-group="${esc(sel)}" aria-pressed="${f.review === sel}">${ic ? icon(ic) : '<span class="dot" style="background:var(--amber)"></span>'}<span class="lbl">${esc(label)}</span>${prog(sel)}</button>`;
      h += `<div class="nav-label"><span>For review</span><span class="mono">${fmtCount(this.lib.requests.groups.length)}</span></div>`;
      h += rnav(ALL_REQUESTS, 'All for review', 'tag');
      for (const g of this.lib.requests.groups) h += rnav(g.id, g.title);
    }
    h += `<div class="nav-label">Workspace</div>`;
    h += nav('nav-library', 'list', 'Library', lib && s.kind === 'all' && !f.favorites && !f.changed && f.review === undefined, fmtCount(c.all));
    h += nav('nav-triage', 'triage', 'Triage', !lib, fmtCount(unrated), unrated > 0);
    h += nav('nav-fav', 'star', 'Favourites', lib && f.favorites, fmtCount(c.favorites));
    h += nav('nav-moved', 'move', 'Moved by solar.io', lib && f.changed, fmtCount(c.changed));

    // Voice: faction › unit
    h += `<div class="nav-label"><span>Voice</span><span class="mono">${fmtCount(c.kind.voice)}</span></div>`;
    h += `<button class="nav-btn${s.kind === 'voice' && !s.faction ? ' on' : ''}" data-act="scope" data-kind="voice"><span class="tw none">▶</span><span class="dot" style="background:var(--cat-voice)"></span><span class="lbl">All voices</span><span class="n">${fmtCount(c.kind.voice)}</span></button>`;
    const factions = [...c.faction.keys()].sort((a, b) => (a === OTHER_FACTION ? 1 : b === OTHER_FACTION ? -1 : a.localeCompare(b)));
    for (const fac of factions) {
      const open = this.expanded.has(`f:${fac}`);
      h += `<button class="nav-btn${s.kind === 'voice' && s.faction === fac && !s.unit ? ' on' : ''}" data-act="scope" data-kind="voice" data-faction="${esc(fac)}" data-tw="f:${esc(fac)}" aria-expanded="${open}"><span class="tw${open ? ' open' : ''}">▶</span><span class="dot" style="background:${FACTION_COLOR[fac] ?? 'var(--cat-other)'}"></span><span class="lbl">${esc(fac)}</span><span class="n">${fmtCount(c.faction.get(fac) ?? 0)}</span></button>`;
      if (open) {
        const units = [...c.unit.keys()].filter((k) => k.startsWith(`${fac}/`)).map((k) => k.slice(fac.length + 1)).sort((a, b) => a.localeCompare(b));
        for (const u of units) h += `<button class="nav-sub${s.kind === 'voice' && s.faction === fac && s.unit === u ? ' on' : ''}" data-act="scope" data-kind="voice" data-faction="${esc(fac)}" data-unit="${esc(u)}"><span class="rule"></span><span class="lbl">${esc(u)}</span><span class="n">${fmtCount(c.unit.get(`${fac}/${u}`) ?? 0)}</span></button>`;
      }
    }

    // Sound effects: category › subcategory
    h += `<div class="nav-label"><span>Sound effects</span><span class="mono">${fmtCount(c.kind.sfx)}</span></div>`;
    h += `<button class="nav-btn${s.kind === 'sfx' && !s.category ? ' on' : ''}" data-act="scope" data-kind="sfx"><span class="tw none">▶</span><span class="dot" style="background:var(--cat-other)"></span><span class="lbl">All sound effects</span><span class="n">${fmtCount(c.kind.sfx)}</span></button>`;
    for (const cat of this.lib.catalog.categories) {
      if (cat.kind !== 'sfx') continue;
      const n = c.category.get(cat.id) ?? 0;
      const open = this.expanded.has(`c:${cat.id}`);
      const subs = cat.subcategories.filter((x) => (c.subcategory.get(`${cat.id}/${x.id}`) ?? 0) > 0);
      h += `<button class="nav-btn${s.kind === 'sfx' && s.category === cat.id && !s.subcategory ? ' on' : ''}" data-act="scope" data-kind="sfx" data-category="${esc(cat.id)}" data-tw="c:${esc(cat.id)}" aria-expanded="${open}"><span class="tw${subs.length ? (open ? ' open' : '') : ' none'}">▶</span><span class="dot" style="background:${catVar(cat.id, 'sfx')}"></span><span class="lbl">${esc(cat.label)}</span><span class="n">${fmtCount(n)}</span></button>`;
      if (open) for (const sub of subs) h += `<button class="nav-sub${s.kind === 'sfx' && s.category === cat.id && s.subcategory === sub.id ? ' on' : ''}" data-act="scope" data-kind="sfx" data-category="${esc(cat.id)}" data-sub="${esc(sub.id)}"><span class="rule"></span><span class="lbl">${esc(sub.label)}</span><span class="n">${fmtCount(c.subcategory.get(`${cat.id}/${sub.id}`) ?? 0)}</span></button>`;
    }
    h += `</nav><div class="side-foot">
      <div class="pref"><span id="lb-auto">Autoplay on move</span><button class="switch" role="switch" aria-labelledby="lb-auto" aria-checked="${this.prefs.autoplay}" data-act="pref" data-pref="autoplay"></button></div>
      <div class="pref"><span id="lb-adv">Next after rating</span><button class="switch" role="switch" aria-labelledby="lb-adv" aria-checked="${this.prefs.advance}" data-act="pref" data-pref="advance"></button></div>
      <div class="pref"><span>Volume</span><input class="vol" type="range" min="0" max="1" step="0.05" value="${this.prefs.volume}" data-r2="vol" aria-label="Volume"></div>
      <div class="pref"><span>Theme</span><button class="theme-btn" data-act="theme">${icon(this.prefs.theme === 'dark' ? 'sun' : 'moon')} ${this.prefs.theme === 'dark' ? 'Light' : 'Dark'}</button></div>
    </div>`;
    const scroll = this.el.side!.querySelector('.nav')?.scrollTop ?? 0;
    this.el.side!.innerHTML = h;
    const nv = this.el.side!.querySelector('.nav');
    if (nv) nv.scrollTop = scroll;
  }

  private renderTop(): void {
    const c = this.counts;
    const shown = this.view === 'triage' ? this.triageState().total : this.list.length;
    this.el.top!.innerHTML = `
      <div class="top-l">
        <button class="btn ghost menu-btn" data-act="drawer" aria-label="Open navigation">${icon('menu')}</button>
        <div class="crumb">library /</div>
        <h1>${this.view === 'triage' ? 'Triage' : 'Audio Library'}</h1>
        <span class="count">${fmtCount(shown)} of ${fmtCount(c.all)} sounds</span>
        ${c.rated ? `<span class="pill amber" title="Sounds you have rated">● ${fmtCount(c.rated)} rated</span>` : ''}
        ${c.changed ? `<span class="pill grey" title="Sounds you moved to another category">${fmtCount(c.changed)} moved</span>` : ''}
      </div>
      <div class="top-r">
        <button class="btn ghost hide-m" data-act="undo" ${this.review.canUndo ? '' : 'disabled'} title="${this.review.canUndo ? `Undo: ${esc(this.review.undoLabel ?? '')} (⌘Z)` : 'Nothing to undo'}">${icon('undo')} Undo</button>
        <div class="vr"></div>
        <button class="btn${this.view === 'triage' ? ' on' : ''}" data-act="nav-triage-toggle" title="Rate the unrated sounds in this view one by one (T)">${icon('triage')}<span class="lbl-m">Triage</span> <span class="k hide-m">T</span></button>
        <button class="btn primary" data-act="export" title="Download the catalogue with your ratings, favourites and categories as JSON">${icon('download')}<span class="lbl-m">Export</span></button>
      </div>`;
  }

  private renderToolbar(): void {
    const { chips: list, level } = chips(this.lib, this.review.doc, this.filter);
    const s = this.filter.scope;
    let h = '';
    if (level === 'subcategory') h += `<button class="chip up" data-act="scope" data-kind="sfx" title="Back to all sound effects">All effects</button>`;
    for (const ch of list) {
      const color = level === 'kind' ? (ch.id === 'voice' ? 'var(--cat-voice)' : 'var(--cat-other)') : level === 'line' ? 'var(--cat-voice)' : catVar(level === 'category' ? ch.id : s.category ?? '', 'sfx');
      h += `<button class="chip${ch.active ? ' on' : ''}" style="--c:${color}" data-act="chip" data-level="${level}" data-id="${esc(ch.id)}" aria-pressed="${ch.active}">${esc(ch.label)}<span class="n mono">${fmtCount(ch.count)}</span></button>`;
    }
    this.el.chips!.innerHTML = h;
    const unrated = this.filter.sam.length === 1 && this.filter.sam[0] === 0;
    const nf = this.activeFilterCount();
    const lib = this.view === 'library';
    this.el.tbr!.innerHTML = `
      ${lib ? `<button class="btn${unrated ? ' on' : ''}" data-act="unrated" aria-pressed="${unrated}" title="Only sounds you have not rated (U)">Unrated</button>` : ''}
      <button class="btn${this.prefs.filtersOpen ? ' on' : ''}" data-act="filters" aria-pressed="${this.prefs.filtersOpen}">${icon('filter')} Filters${nf ? ` · ${nf}` : ''}</button>
      ${lib ? `<button class="btn hide-m" data-act="density" title="Row height: ${this.prefs.compact ? 'compact' : 'comfortable'} (click to change)" aria-label="Row height: ${this.prefs.compact ? 'compact' : 'comfortable'}">${icon('density')}</button>
      <button class="btn${this.inspectOn() ? ' on' : ''} hide-m" data-act="inspect" aria-pressed="${this.inspectOn()}" title="Inspect panel (I)">${icon('inspect')} Inspect</button>` : ''}`;
  }

  private activeFilterCount(): number {
    const f = this.filter;
    return (f.sources.length ? 1 : 0) + (f.licence !== 'any' ? 1 : 0) + (f.sam.length && !(f.sam.length === 1 && f.sam[0] === 0) ? 1 : 0) + (f.claude.length ? 1 : 0) + (f.favorites ? 1 : 0) + (f.changed ? 1 : 0) + (f.review !== undefined ? 1 : 0) + (f.unreviewed ? 1 : 0);
  }

  private renderFilters(): void {
    if (!this.prefs.filtersOpen) { this.el.filters!.innerHTML = ''; return; }
    const f = this.filter;
    const opt = (act: string, v: string, label: string, on: boolean, n?: number): string =>
      `<button class="fopt${on ? ' on' : ''}" data-act="${act}" data-v="${esc(v)}" aria-pressed="${on}">${label}${n !== undefined ? `<span class="n mono">${fmtCount(n)}</span>` : ''}</button>`;
    // counts over the current scope, so each option says what it would show
    const scoped = filterItems(this.lib, this.review.doc, { ...emptyFilter(), scope: f.scope });
    const samN = [0, 0, 0, 0, 0, 0];
    const claudeN = [0, 0, 0, 0, 0, 0];
    const srcN = new Map<string, number>();
    for (const it of scoped) {
      samN[this.entry(it.id)?.rating ?? 0]!++;
      claudeN[it.ai?.rating ?? 0]!++;
      srcN.set(it.source, (srcN.get(it.source) ?? 0) + 1);
    }
    const ratingOpts = (act: string, sel: number[], counts: number[], zero: string): string =>
      opt(act, '0', zero, sel.includes(0), counts[0]) + [1, 2, 3, 4, 5].map((n) => opt(act, String(n), String(n), sel.includes(n), counts[n])).join('');
    const sources = this.lib.catalog.sources.filter((s) => srcN.has(s.id));
    // For review: only the requested sounds; Not yet reviewed (no rating, favourite or note) once that is on
    let requestedN = 0;
    let unreviewedN = 0;
    if (this.lib.requests.groups.length) {
      for (const it of scoped) {
        if (!this.lib.requests.has(f.review ?? ALL_REQUESTS, it.id)) continue;
        requestedN++;
        if (!this.lib.reviewed(it, this.eff(it))) unreviewedN++;
      }
    }
    const reviewGroup = this.lib.requests.groups.length
      ? `<div class="fgroup"><div class="cap">For review</div><div class="opts">${opt('f-review', '1', 'Requested only', f.review !== undefined, requestedN)}${f.review !== undefined ? opt('f-unrev', '1', 'Not yet reviewed', f.unreviewed, unreviewedN) : ''}</div></div>`
      : '';
    this.el.filters!.innerHTML = `<div class="filters" role="region" aria-label="Filters">
      ${reviewGroup}
      <div class="fgroup"><div class="cap">Your rating</div><div class="opts">${ratingOpts('f-sam', f.sam, samN, 'Unrated')}</div></div>
      <div class="fgroup"><div class="cap">Claude's rating</div><div class="opts">${ratingOpts('f-claude', f.claude, claudeN, 'None')}</div></div>
      <div class="fgroup"><div class="cap">Licence</div><div class="opts">${opt('f-lic', 'any', 'Any', f.licence === 'any')}${opt('f-lic', 'shippable', 'Shippable', f.licence === 'shippable')}${opt('f-lic', 'restricted', 'Not shippable', f.licence === 'restricted')}</div></div>
      <div class="fgroup"><div class="cap">Marked</div><div class="opts">${opt('f-fav', '1', `${icon('star')} Favourites`, f.favorites)}${opt('f-moved', '1', 'Moved by solar.io', f.changed)}</div></div>
      <div class="fgroup"><div class="cap">Source</div><div class="opts">${sources.map((s) => opt('f-src', s.id, esc(s.name), f.sources.includes(s.id), srcN.get(s.id))).join('')}</div></div>
      ${this.activeFilterCount() || f.sam.length ? `<button class="btn ghost fclear" data-act="f-clear">Clear filters</button>` : ''}
    </div>`;
  }

  private renderBulk(): void {
    const n = this.selected.size;
    if (n === 0 || this.view !== 'library') { this.el.bulk!.innerHTML = ''; return; }
    this.el.bulk!.innerHTML = `<div class="bulk" role="region" aria-label="Bulk edit">
      <span class="what">${fmtCount(n)} selected</span>
      <span class="cap">Rate</span><span class="pips" data-bulk="1">${[1, 2, 3, 4, 5].map((v) => `<button class="pip" data-act="bulk-rate" data-v="${v}" title="Rate ${v}">${v}</button>`).join('')}</span>
      <button class="btn" data-act="bulk-cat">${icon('move')} Move to…</button>
      <button class="btn" data-act="bulk-fav" data-v="1">${starIcon(true)} Favourite</button>
      <button class="btn ghost" data-act="bulk-fav" data-v="0">Unfavourite</button>
      <button class="btn ghost" data-act="bulk-clear">Clear rating</button>
      <span style="flex:1"></span>
      <button class="btn ghost" data-act="sel-all">Select all ${fmtCount(this.list.length)}</button>
      <button class="btn ghost" data-act="sel-none">Deselect</button>
    </div>`;
  }

  /** The header of a review view: the group's title, its question, how many are reviewed, and the Not-yet-reviewed switch. */
  private renderBanner(): void {
    const sel = this.filter.review;
    if (sel === undefined || this.view !== 'library') { this.el.banner!.innerHTML = ''; return; }
    const g = sel === ALL_REQUESTS ? undefined : this.lib.requests.group(sel);
    const p = reviewProgress(this.lib, this.review.doc, sel);
    const note = g ? g.note : `${fmtCount(this.lib.requests.groups.length)} group${this.lib.requests.groups.length === 1 ? '' : 's'}, every sound once${this.lib.requests.updated ? ` · updated ${this.lib.requests.updated}` : ''}`;
    this.el.banner!.innerHTML = `<div class="reqbar" role="region" aria-label="For review">
      <div class="rb-main">
        <div class="rb-title"><span class="rb-name">${esc(this.reviewTitle(sel))}</span><span class="pill amber" title="Sounds you rated, favourited or wrote a note on">${fmtCount(p.reviewed)} / ${fmtCount(p.total)} reviewed</span></div>
        ${note ? `<div class="rb-note">${esc(note)}</div>` : ''}
      </div>
      <div class="rb-r">
        <button class="btn${this.filter.unreviewed ? ' on' : ''}" data-act="f-unrev" aria-pressed="${this.filter.unreviewed}" title="Only the sounds you have not rated, favourited or noted">Not yet reviewed</button>
        <button class="btn ghost" data-act="nav-library" title="Back to the whole library">Leave</button>
      </div>
    </div>`;
  }

  private renderHead(): void {
    const sorted = (k: SortKey): string => (this.sort.key === k ? ' sorted' : '');
    const arrow = (k: SortKey): string => (this.sort.key === k ? (this.sort.dir === 1 ? ' ↑' : ' ↓') : '');
    const all = this.list.length > 0 && this.list.every((it) => this.selected.has(it.id));
    const sb = (k: SortKey, label: string, cls = ''): string => `<button class="${cls}${sorted(k)}" data-act="sort" data-k="${k}" title="Sort by ${label.toLowerCase()}">${label}${arrow(k)}</button>`;
    this.el.ghead!.innerHTML = `
      <div class="c-chk ctr"><button class="check${all ? ' on' : ''}" data-act="check-all" aria-label="Select all shown">${all ? icon('check') : ''}</button></div>
      <div class="c-play"></div>
      <div class="c-wave">Wave</div>
      ${sb('name', 'Name', 'c-name-h')}
      ${sb('category', 'Category')}
      ${sb('sam', 'solar.io')}
      ${sb('claude', 'Claude')}
      <div class="ctr" title="Favourite">${starIcon(false)}</div>
      ${sb('duration', 'Dur', 'num')}
      ${sb('loudness', 'Loud', 'num c-loud')}
      ${sb('source', 'Source', 'c-src')}
      <div class="c-tags">Tags</div>`;
  }

  private rowHtml(it: CatalogItem, i: number): string {
    const e = this.eff(it);
    const playing = this.player.id === it.id && this.player.playing;
    const bad = this.broken.get(it.id);
    const src = this.lib.sourceById.get(it.source);
    const lic = this.licenceTag(it);
    const title = this.lib.title(it);
    const voice = it.kind === 'voice' && !!it.voice?.text;
    const sub = voice
      ? [it.voice?.unit, it.voice?.line, it.voice?.take ? `take ${it.voice.take}` : undefined, it.voice?.faction].filter(Boolean).join(' · ')
      : [src?.name ?? it.source, it.tags.slice(0, 3).join(', ')].filter(Boolean).join(' · ');
    const cat = this.lib.catById.get(e.category);
    const subLabel = e.subcategory ? cat?.subcategories.find((s) => s.id === e.subcategory)?.label ?? labelFromId(e.subcategory) : '';
    const path = this.pathFor(it);
    const ai = it.ai?.rating;
    const rq = this.filter.review !== undefined ? this.lib.requests.notesFor(this.filter.review, it.id) : '';
    const cls = `row${i % 2 ? ' z' : ''}${this.selected.has(it.id) ? ' sel' : ''}${this.activeId === it.id ? ' act' : ''}${this.reviewing() ? ' has-req' : ''}`;
    return `<div class="${cls}" data-id="${esc(it.id)}" role="row" aria-selected="${this.activeId === it.id}">
      <div class="c-chk ctr"><button class="check${this.selected.has(it.id) ? ' on' : ''}" data-act="check" aria-label="Select">${this.selected.has(it.id) ? icon('check') : ''}</button></div>
      <div class="c-play ctr"><button class="play${playing ? ' on' : ''}${bad ? ' bad' : ''}" data-act="play" aria-label="${playing ? 'Stop' : 'Play'}" title="${bad ? esc(bad) : playing ? 'Stop (Space)' : 'Play (Space)'}">${icon(playing ? 'pause' : 'play')}</button></div>
      <div class="c-wave"><div class="wave" data-act="seek" title="Click to play from here"><svg viewBox="0 0 64 2" preserveAspectRatio="none"><path class="base" d="${path}"/></svg><div class="prog"><svg viewBox="0 0 64 2" preserveAspectRatio="none"><path class="base" d="${path}"/></svg></div></div></div>
      <div class="c-name" data-act="name" title="${esc(it.path)}"><span class="t${voice ? ' voice' : ''}">${esc(title)}</span><span class="sub${rq ? ' has-rq' : ''}">${rq ? `<span class="rq" title="${esc(rq)}">${esc(rq)}</span>` : `<span>${esc(sub)}</span>`}<span class="lic">${lic}</span>${e.note ? `<span class="note">· note</span>` : ''}</span></div>
      <div class="c-cat"><button class="badge" style="--c:${catVar(e.category, e.kind)}" data-act="cat" title="${esc(this.lib.categoryLabel(e.category, e.subcategory))}${e.changed ? ` (moved from ${esc(this.lib.categoryLabel(it.category, it.subcategory))})` : ''} · C to change">${e.changed ? '<span class="moved"></span>' : ''}${it.kind === 'voice' && it.voice?.faction ? `<span class="fdot" style="background:${FACTION_COLOR[it.voice.faction] ?? 'var(--cat-other)'}"></span>` : ''}${esc(cat?.label ?? labelFromId(e.category))}${subLabel ? `<span class="s">› ${esc(subLabel)}</span>` : ''}</button><span class="lic">${lic}</span></div>
      <div class="c-sam"><div class="pips" role="radiogroup" aria-label="Your rating">${[1, 2, 3, 4, 5].map((v) => `<button class="pip${(e.rating ?? 0) >= v ? ' on' : ''}" data-act="rate" data-v="${v}" role="radio" aria-checked="${e.rating === v}" aria-label="${v}">${v}</button>`).join('')}</div></div>
      <div class="c-claude"><span class="who-m">Claude</span>${ai ? `<span class="claude${e.rating === ai ? ' agree' : ''}" title="Claude: ${ai}/5${it.ai?.reason ? ` · ${esc(it.ai.reason)}` : ''}${it.ai?.confidence !== undefined ? ` · ${Math.round(it.ai.confidence * 100)}% confident` : ''}">${ai}<span class="meter">${[1, 2, 3, 4, 5].map((v) => `<i${v <= ai ? ' class="on"' : ''}></i>`).join('')}</span></span>` : '<span class="claude none" title="No rating from Claude">–</span>'}</div>
      <div class="c-star ctr"><button class="star${e.favorite ? ' on' : ''}" data-act="fav" aria-pressed="${e.favorite}" aria-label="Favourite" title="Favourite (F)">${starIcon(e.favorite)}</button></div>
      <div class="c-dur num">${fmtDuration(it.duration)}${it.loop ? '<span title="Loops" style="color:var(--muted-2)">&nbsp;↻</span>' : ''}</div>
      <div class="c-loud num" title="Loudness (dB)">${fmtDb(it.loudnessDb)}</div>
      <div class="c-src"><span class="src"><span class="nm">${esc(src?.name ?? it.source)}</span>${lic}</span></div>
      <div class="c-tags"><div class="tags">${it.tags.slice(0, 4).map((t) => `<span>${esc(t)}</span>`).join('')}</div></div>
      ${this.reviewing() ? `<div class="c-req">${rq ? esc(rq) : ''}</div>` : ''}
    </div>`;
  }

  private licenceTag(it: CatalogItem): string {
    const src = this.lib.sourceById.get(it.source);
    const lic = src?.licence ?? 'Licence unknown';
    const short = lic.length > 12 ? (src?.shippable === false ? 'No ship' : lic.split(/\s+/)[0]!.slice(0, 10)) : lic;
    const cls = src?.shippable === true ? 'ok' : src?.shippable === false ? 'no' : 'unk';
    const why = src?.shippable === true ? 'Shippable: may go in the open-source repo' : src?.shippable === false ? 'Not shippable: keep it out of git' : 'Shippable or not: not recorded';
    return `<span class="tag ${cls}" title="${esc(lic)} · ${why}">${esc(short)}</span>`;
  }

  private pathFor(it: CatalogItem): string {
    let p = this.paths.get(it.id);
    if (p === undefined) { p = wavePath(it.waveform); this.paths.set(it.id, p); }
    return p;
  }

  /** Renders the visible slice of the table. `force` re-renders even when the visible range is unchanged. */
  renderRows(force = false): void {
    const grid = this.el.grid!;
    const head = this.listMode ? 0 : 34;
    const n = this.list.length;
    this.el.rows!.style.height = `${n * this.rowH}px`;
    this.el.slice!.style.setProperty('--rowh', `${this.rowH}px`);
    if (n === 0) {
      this.range = [0, 0];
      const empty = this.lib.catalog.items.length === 0
        ? '<b>The catalogue has no sounds.</b>'
        : this.filter.search
          ? `No sounds match <b>${esc(this.filter.search)}</b> in ${esc(this.scopeLabel())}.`
          : this.filter.unreviewed && this.filter.review !== undefined
            ? `Everything in <b>${esc(this.scopeLabel())}</b> is reviewed.`
            : `No sounds match these filters in ${esc(this.scopeLabel())}.`;
      this.el.slice!.style.transform = '';
      this.el.slice!.innerHTML = `<div class="empty">${empty}</div>`;
      return;
    }
    const top = Math.max(0, grid.scrollTop - head);
    const start = Math.max(0, Math.floor(top / this.rowH) - 6);
    const end = Math.min(n, Math.ceil((top + grid.clientHeight) / this.rowH) + 6);
    if (!force && start === this.range[0] && end === this.range[1]) return;
    this.range = [start, end];
    let h = '';
    for (let i = start; i < end; i++) h += this.rowHtml(this.list[i]!, i);
    this.el.slice!.style.transform = `translateY(${start * this.rowH}px)`;
    this.el.slice!.innerHTML = h;
    this.el.slice!.classList.toggle('compact', this.prefs.compact && !this.listMode);
  }

  private renderStatus(): void {
    const s = this.review.save;
    const save = this.readonlyReason
      ? `<span class="failed" title="${esc(this.readonlyReason)}">● Read-only</span>`
      : s.state === 'saving' ? '<span class="saving">Saving…</span>'
        : s.state === 'failed' ? `<span class="failed" title="${esc(s.message ?? '')}">● Not saved · <button data-act="retry">Retry</button></span>`
          : s.state === 'saved' ? '<span class="saved">● Saved</span>' : '';
    const keys = this.view === 'triage'
      ? '<kbd>1–5</kbd> rate · <kbd>Enter</kbd> agree with Claude · <kbd>S</kbd> skip · <kbd>←</kbd> back · <kbd>Space</kbd> replay · <kbd>F</kbd> favourite · <kbd>C</kbd> category'
      : '<kbd>↑↓</kbd> move + play · <kbd>1–5</kbd> rate · <kbd>Enter</kbd> agree with Claude · <kbd>F</kbd> favourite · <kbd>C</kbd> category · <kbd>Space</kbd> play · <kbd>T</kbd> triage';
    this.el.status!.innerHTML = `
      <div class="l"><span>${esc(this.scopeLabel())}</span><span class="keys">${keys}</span></div>
      <div class="r"><span class="hide-m">Selected <b>${fmtCount(this.selected.size)}</b></span><span>Rated <b class="amber">${fmtCount(this.counts.rated)}</b></span><span class="hide-m">Moved <b>${fmtCount(this.counts.changed)}</b></span>${save}</div>`;
  }

  // ---------- inspect ----------

  private inspectItem(): CatalogItem | undefined {
    const id = this.view === 'triage' ? undefined : this.activeId;
    return id !== undefined ? this.lib.byId.get(id) : undefined;
  }

  private renderInspect(): void {
    const box = this.el.inspect!;
    const show = this.view === 'library' && this.inspectOn() && (!this.narrow() || this.activeId !== undefined);
    box.hidden = !show;
    if (!show) return;
    const it = this.inspectItem();
    const prevScroll = box.querySelector('.ins-body')?.scrollTop ?? 0;
    const sameItem = box.dataset.id === (it?.id ?? '');
    // keep a note being typed
    const typing = document.activeElement instanceof HTMLTextAreaElement && box.contains(document.activeElement) && sameItem;
    if (typing) return;
    box.dataset.id = it?.id ?? '';
    if (!it) {
      box.innerHTML = `<div class="ins-head"><span class="h">Inspect</span><button class="x" data-act="inspect-close" aria-label="Close">${icon('x')}</button></div>
        <div class="ins-body"><div class="ins-none">Select a sound to see its details,<br>Claude's reasoning and similar sounds.<br><br><span class="inline-k">↑</span> <span class="inline-k">↓</span> move through the list.</div></div>`;
      return;
    }
    box.innerHTML = `<div class="ins-head"><span class="h">Inspect</span><button class="x" data-act="inspect-close" aria-label="Close">${icon('x')}</button></div>
      <div class="ins-body scroll">${this.detailHtml(it, false)}</div>`;
    if (sameItem) box.querySelector('.ins-body')!.scrollTop = prevScroll;
    this.syncProgress();
  }

  /** On narrow screens the panel covers the list, so it opens only when asked (a name tapped, I, the Inspect button). */
  private narrowInspect = false;
  private narrow(): boolean { return this.listMode || window.innerWidth <= 1180; }
  private inspectOn(): boolean { return this.narrow() ? this.narrowInspect : this.prefs.inspect; }
  private toggleInspect(on = !this.inspectOn()): void {
    if (this.narrow()) this.narrowInspect = on;
    else { this.prefs.inspect = on; this.savePrefs(); }
    this.renderToolbar();
    this.renderInspect();
  }

  /** The audio agent's question and note for a sound, for every group it is in (the selected group first). */
  private requestHtml(it: CatalogItem): string {
    const groups = this.lib.requests.groupsOf(it.id, this.filter.review);
    if (groups.length === 0) return '';
    return `<div class="sec"><div class="cap"><span>For review</span>${groups.length > 1 ? `<span class="mono">${groups.length} groups</span>` : ''}</div>${groups.map((g) => {
      const n = this.lib.requests.note(g.id, it.id);
      return `<div class="rq-box"><div class="rq-g">${esc(g.title)}</div>${g.note ? `<div class="rq-q">${esc(g.note)}</div>` : ''}${n ? `<div class="rq-n">${esc(n)}</div>` : ''}</div>`;
    }).join('')}</div>`;
  }

  /** The shared detail block of the Inspect panel (and, in parts, the triage card). */
  private detailHtml(it: CatalogItem, triageCard: boolean): string {
    const e = this.eff(it);
    const src = this.lib.sourceById.get(it.source);
    const playing = this.player.id === it.id && this.player.playing;
    const path = this.pathFor(it);
    const ai = it.ai;
    const pips = `<div class="bigpips pips" role="radiogroup" aria-label="Your rating" data-id="${esc(it.id)}">${[1, 2, 3, 4, 5].map((v) => `<button class="pip${(e.rating ?? 0) >= v ? ' on' : ''}" data-act="rate" data-v="${v}" role="radio" aria-checked="${e.rating === v}" title="Rate ${v} (${v})">${v}</button>`).join('')}</div>`;
    const aiBox = `<div class="ai">
        <div class="top-line"><span class="who">Claude</span>${ai?.rating ? `<span class="claude${e.rating === ai.rating ? ' agree' : ''}">${ai.rating}/5<span class="meter">${[1, 2, 3, 4, 5].map((v) => `<i${v <= ai.rating! ? ' class="on"' : ''}></i>`).join('')}</span></span>` : '<span class="claude none">no rating</span>'}</div>
        ${ai?.reason ? `<div class="reason">${esc(ai.reason)}</div>` : ''}
        ${ai?.confidence !== undefined ? `<div class="conf">${Math.round(ai.confidence * 100)}% confident</div>` : ''}
        ${ai?.rating ? `<button class="btn agree" data-act="agree" ${e.rating === ai.rating ? 'disabled' : ''}>${icon('agree')} ${e.rating === ai.rating ? 'You agree' : `Agree: rate ${ai.rating}`} <span class="k">Enter</span></button>` : ''}
      </div>`;
    const catBtn = `<button class="catbtn" data-act="cat" data-id="${esc(it.id)}"><span><span class="dot" style="display:inline-block;vertical-align:-1px;margin-right:7px;background:${catVar(e.category, e.kind)}"></span>${esc(this.lib.categoryLabel(e.category, e.subcategory))}</span><span class="k">C</span></button>
      ${e.changed ? `<div class="was">Catalogue: ${esc(this.lib.categoryLabel(it.category, it.subcategory))} <button class="link" data-act="cat-reset" data-id="${esc(it.id)}">Move back</button></div>` : ''}`;
    const wave = `<div class="bigwave" data-act="seek" data-id="${esc(it.id)}" title="Click to play from here"><svg viewBox="0 0 64 2" preserveAspectRatio="none"><path class="base" d="${path}"/></svg><div class="prog"><svg viewBox="0 0 64 2" preserveAspectRatio="none"><path class="base" d="${path}"/></svg></div></div>`;
    const sims = it.similar.map((id) => this.lib.byId.get(id)).filter((x): x is CatalogItem => x !== undefined);
    const simHtml = sims.length ? `<div class="sec"><div class="cap"><span>More like this</span><span class="mono">${sims.length}</span></div><div class="sim">${sims.map((s) => {
      const se = this.eff(s);
      const sp = this.player.id === s.id && this.player.playing;
      return `<div class="sim-row" data-id="${esc(s.id)}"><button class="play${sp ? ' on' : ''}" data-act="play" aria-label="Play">${icon(sp ? 'pause' : 'play')}</button><button class="nm" data-act="goto" title="${esc(s.path)}">${esc(this.lib.title(s))}</button><span class="claude${s.ai?.rating ? '' : ' none'}" title="Claude">${s.ai?.rating ?? '–'}</span><span class="pips">${[1, 2, 3, 4, 5].map((v) => `<button class="pip${(se.rating ?? 0) >= v ? ' on' : ''}" data-act="rate" data-v="${v}" aria-label="Rate ${v}"></button>`).join('')}</span></div>`;
    }).join('')}</div></div>` : '';
    if (triageCard) return simHtml;
    const facts: Array<[string, string]> = [];
    if (it.duration !== undefined) facts.push(['Duration', `${fmtDuration(it.duration)} s`]);
    if (it.sampleRate !== undefined) facts.push(['Sample rate', `${(it.sampleRate / 1000).toFixed(1)} kHz`]);
    if (it.channels !== undefined) facts.push(['Channels', it.channels === 1 ? 'Mono' : it.channels === 2 ? 'Stereo' : String(it.channels)]);
    if (it.peakDb !== undefined) facts.push(['Peak', `${fmtDb(it.peakDb)} dB`]);
    if (it.loudnessDb !== undefined) facts.push(['Loudness', `${fmtDb(it.loudnessDb)} dB`]);
    if (it.loop !== undefined) facts.push(['Loops', it.loop ? 'Yes' : 'No']);
    if (it.voice?.take !== undefined) facts.push(['Take', String(it.voice.take)]);
    const labels = ai?.labels ?? [];
    return `
      <div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="badge" style="--c:${catVar(e.category, e.kind)}">${it.kind === 'voice' ? 'Voice' : 'Sound effect'}</span>${this.licenceTag(it)}${this.broken.has(it.id) ? `<span class="tag no" title="${esc(this.broken.get(it.id)!)}">File problem</span>` : ''}</div>
        <div class="ins-title">${it.kind === 'voice' && it.voice?.text ? `“${esc(it.voice.text)}”` : esc(it.name)}</div>
        ${it.kind === 'voice' ? `<div class="ins-id" style="font-family:var(--sans);font-size:12px;color:var(--muted)">${esc([it.voice?.faction, it.voice?.unit, it.voice?.line ? labelFromId(it.voice.line) : undefined].filter(Boolean).join(' › '))}</div>` : ''}
        <div class="ins-id">${esc(it.id)}</div>
      </div>
      ${this.requestHtml(it)}
      <div class="sec">${wave}<div class="transport"><button class="play${playing ? ' on' : ''}" data-act="play" data-id="${esc(it.id)}" aria-label="${playing ? 'Stop' : 'Play'}">${icon(playing ? 'pause' : 'play')}</button><span class="time" data-time="${esc(it.id)}">${fmtDuration(it.duration)} s</span><span style="flex:1"></span><button class="star${e.favorite ? ' on' : ''}" data-act="fav" data-id="${esc(it.id)}" aria-pressed="${e.favorite}" aria-label="Favourite" title="Favourite (F)">${starIcon(e.favorite)}</button></div></div>
      <div class="sec"><div class="cap"><span>Your rating</span>${e.rating ? `<button class="link" data-act="rate-clear" data-id="${esc(it.id)}">Clear</button>` : '<span>Not rated</span>'}</div>${pips}</div>
      ${aiBox}
      <div class="sec"><div class="cap">Category</div>${catBtn}</div>
      <div class="sec"><div class="cap">Note</div><textarea class="note-box" data-note="${esc(it.id)}" placeholder="A note for this sound" maxlength="2000">${esc(e.note ?? '')}</textarea></div>
      ${simHtml}
      ${labels.length ? `<div class="sec"><div class="cap">Classifier</div><div class="bars">${labels.slice(0, 6).map((l) => `<div class="bar"><span>${esc(l.label)}</span><span class="track"><i style="width:${Math.round(Math.max(0, Math.min(1, l.score)) * 100)}%"></i></span><span class="v">${l.score.toFixed(2)}</span></div>`).join('')}</div></div>` : ''}
      ${facts.length ? `<div class="sec"><div class="cap">Details</div><dl class="kv">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>` : ''}
      ${it.tags.length ? `<div class="sec"><div class="cap">Tags</div><div class="tags" style="flex-wrap:wrap">${it.tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div></div>` : ''}
      <div class="sec"><div class="cap">Source</div><dl class="kv">
        <dt>Source</dt><dd style="font-family:var(--sans)">${esc(src?.name ?? it.source)}</dd>
        <dt>Licence</dt><dd style="font-family:var(--sans)">${esc(src?.licence ?? 'Not recorded')}</dd>
        ${src?.credit ? `<dt>Credit</dt><dd style="font-family:var(--sans)">${esc(src.credit)}</dd>` : ''}
        <dt>File</dt><dd>${esc(it.path)}</dd>
      </dl>${src?.url ? `<a class="link" href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">${esc(src.url.replace(/^https?:\/\//, ''))}</a>` : ''}</div>`;
  }

  // ---------- triage ----------

  private renderTriage(): void {
    const t = this.triageState();
    if (this.triageId === undefined || !this.lib.byId.has(this.triageId)) this.triageId = t.queue[0]?.id;
    const it = this.triageId !== undefined ? this.lib.byId.get(this.triageId) : undefined;
    const pct = t.total ? Math.round((t.rated / t.total) * 1000) / 10 : 0;
    const left = t.total - t.rated;
    let h = `<div class="tri-progress">
      <div class="txt"><b>${fmtCount(t.rated)}</b> / ${fmtCount(t.total)} ${t.reviewing ? 'reviewed' : 'rated'} <span class="in">in ${esc(this.scopeLabel())}</span></div>
      <div class="track" role="progressbar" aria-valuemin="0" aria-valuemax="${t.total}" aria-valuenow="${t.rated}" aria-label="${t.reviewing ? 'Reviewed' : 'Rated'}"><i style="width:${pct}%"></i></div>
      <div class="left">${fmtCount(left)} to go</div>
      <button class="btn ghost" data-act="to-library">Back to the list</button>
    </div>`;
    if (!it) {
      h += `<div class="done"><h2>Everything in ${esc(this.scopeLabel())} is ${t.reviewing ? 'reviewed' : 'rated'}.</h2><p>${fmtCount(t.rated)} of ${fmtCount(t.total)} sounds ${t.reviewing ? 'have your rating, a favourite or a note' : 'have your rating'}.</p>
        <button class="btn" data-act="to-library">Back to the list</button>${this.filter.scope.kind !== 'all' ? ` <button class="btn primary" data-act="triage-all">Triage all sounds</button>` : ''}</div>`;
      this.el.triage!.innerHTML = h;
      return;
    }
    const e = this.eff(it);
    const src = this.lib.sourceById.get(it.source);
    const path = this.pathFor(it);
    const playing = this.player.id === it.id && this.player.playing;
    const ai = it.ai;
    const idx = t.queue.findIndex((q) => q.id === it.id);
    const upNext = (idx >= 0 ? t.queue.slice(idx + 1) : t.queue).filter((q) => q.id !== it.id).slice(0, 8);
    const facts: string[] = [];
    if (it.duration !== undefined) facts.push(`<span><b>${fmtDuration(it.duration)}</b> s</span>`);
    if (it.loudnessDb !== undefined) facts.push(`<span><b>${fmtDb(it.loudnessDb)}</b> dB loudness</span>`);
    if (it.peakDb !== undefined) facts.push(`<span><b>${fmtDb(it.peakDb)}</b> dB peak</span>`);
    if (it.sampleRate !== undefined) facts.push(`<span><b>${(it.sampleRate / 1000).toFixed(1)}</b> kHz${it.channels === 2 ? ' stereo' : it.channels === 1 ? ' mono' : ''}</span>`);
    if (it.loop) facts.push('<span>loops</span>');
    h += `<div class="tri-body">
      <section class="card" data-id="${esc(it.id)}" aria-label="Current sound">
        <div class="meta"><button class="badge" style="--c:${catVar(e.category, e.kind)}" data-act="cat" data-id="${esc(it.id)}" title="Change category (C)">${e.changed ? '<span class="moved"></span>' : ''}${esc(this.lib.categoryLabel(e.category, e.subcategory))}</button><span class="src-name">${esc(src?.name ?? it.source)}</span>${this.licenceTag(it)}${e.rating ? `<span class="pill amber">rated ${e.rating}</span>` : ''}${this.skipped.has(it.id) ? '<span class="pill grey">skipped before</span>' : ''}${this.broken.has(it.id) ? `<span class="tag no" title="${esc(this.broken.get(it.id)!)}">File problem</span>` : ''}</div>
        <h2 class="${it.kind === 'voice' && it.voice?.text ? 'voice' : ''}">${esc(this.lib.title(it))}</h2>
        <div class="path">${it.kind === 'voice' ? esc([it.voice?.faction, it.voice?.unit, it.voice?.line, it.voice?.take ? `take ${it.voice.take}` : ''].filter(Boolean).join(' · ')) + ' · ' : ''}${esc(it.path)}</div>
        ${this.requestHtml(it)}
        <div class="bigwave" data-act="seek" data-id="${esc(it.id)}" title="Click to play from here"><svg viewBox="0 0 64 2" preserveAspectRatio="none"><path class="base" d="${path}"/></svg><div class="prog"><svg viewBox="0 0 64 2" preserveAspectRatio="none"><path class="base" d="${path}"/></svg></div></div>
        <div class="transport"><button class="play${playing ? ' on' : ''}" data-act="play" data-id="${esc(it.id)}" aria-label="${playing ? 'Stop' : 'Play'}">${icon(playing ? 'pause' : 'play')}</button><div class="facts">${facts.join('')}</div></div>
        <div class="rate-row">
          <div class="sec"><div class="cap"><span>Your rating</span><span>${this.prefs.advance ? 'moves on after rating' : 'stays after rating'}</span></div>
            <div class="bigpips pips" role="radiogroup" aria-label="Your rating" data-id="${esc(it.id)}">${[1, 2, 3, 4, 5].map((v) => `<button class="pip${(e.rating ?? 0) >= v ? ' on' : ''}" data-act="rate" data-v="${v}" role="radio" aria-checked="${e.rating === v}" title="Rate ${v} (key ${v})">${v}</button>`).join('')}</div></div>
          <div class="ai">
            <div class="top-line"><span class="who">Claude</span>${ai?.rating ? `<span class="claude">${ai.rating}/5<span class="meter">${[1, 2, 3, 4, 5].map((v) => `<i${v <= ai.rating! ? ' class="on"' : ''}></i>`).join('')}</span></span>` : '<span class="claude none">no rating</span>'}</div>
            ${ai?.reason ? `<div class="reason">${esc(ai.reason)}</div>` : ''}
            ${ai?.rating ? `<button class="btn agree" data-act="agree" data-id="${esc(it.id)}">${icon('agree')} Agree: rate ${ai.rating} <span class="k">Enter</span></button>` : ''}
          </div>
        </div>
        <div class="actions">
          <button class="btn${e.favorite ? ' on' : ''}" data-act="fav" data-id="${esc(it.id)}" aria-pressed="${e.favorite}">${starIcon(e.favorite)} Favourite <span class="k">F</span></button>
          <button class="btn" data-act="cat" data-id="${esc(it.id)}">${icon('move')} Category <span class="k">C</span></button>
          <button class="btn" data-act="tri-skip">${icon('skip')} Skip <span class="k">S</span></button>
          <button class="btn" data-act="tri-back" ${this.triageBack.length ? '' : 'disabled'}>${icon('back')} Back <span class="k">←</span></button>
        </div>
        <div class="legend"><span><kbd>1</kbd>–<kbd>5</kbd>rate</span><span><kbd>0</kbd>clear</span><span><kbd>Enter</kbd>agree with Claude</span><span><kbd>Space</kbd>replay</span><span><kbd>S</kbd>skip</span><span><kbd>←</kbd>back</span><span><kbd>F</kbd>favourite</span><span><kbd>C</kbd>category</span><span><kbd>Esc</kbd>list</span></div>
      </section>
      <div class="tri-side">
        <div class="panel"><div class="cap"><span>Up next</span><span class="mono">${fmtCount(Math.max(0, t.queue.length - (idx >= 0 ? idx + 1 : 0)))}</span></div>
          ${upNext.length ? upNext.map((q, j) => `<button class="next-row" data-act="tri-goto" data-id="${esc(q.id)}"><span class="i">${j + 1}</span><span class="nm">${esc(this.lib.title(q))}</span><span class="claude${q.ai?.rating ? '' : ' none'}" title="Claude">${q.ai?.rating ?? '–'}</span></button>`).join('') : '<div class="next-row">Nothing after this one.</div>'}
        </div>
        ${it.similar.length ? `<div class="panel">${this.detailHtml(it, true)}</div>` : ''}
      </div>
    </div>`;
    this.el.triage!.innerHTML = h;
    this.syncProgress();
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // playback

  private playItem(it: CatalogItem, frac?: number): void {
    this.player.play(it.id, audioUrl(it.path), frac);
  }

  /** the item the keyboard acts on */
  private current(): CatalogItem | undefined {
    const id = this.view === 'triage' ? this.triageId : this.activeId;
    return id !== undefined ? this.lib.byId.get(id) : undefined;
  }

  private onPlayerState(): void {
    // update play buttons in place (no full re-render: keeps hover and focus)
    document.querySelectorAll<HTMLElement>('button.play[data-act="play"]').forEach((b) => {
      const id = b.dataset.id ?? b.closest<HTMLElement>('[data-id]')?.dataset.id;
      const on = id !== undefined && this.player.id === id && this.player.playing;
      if (b.classList.contains('on') !== on) {
        b.classList.toggle('on', on);
        b.innerHTML = icon(on ? 'pause' : 'play');
        b.setAttribute('aria-label', on ? 'Stop' : 'Play');
      }
    });
    if (!this.player.playing) this.syncProgress(0);
  }

  private syncProgress(frac?: number): void {
    const id = this.player.id;
    const f = frac ?? (id && this.player.playing && Number.isFinite(this.player.duration) ? this.player.currentTime / this.player.duration : 0);
    document.querySelectorAll<HTMLElement>('.wave, .bigwave').forEach((w) => {
      const wid = w.dataset.id ?? w.closest<HTMLElement>('[data-id]')?.dataset.id;
      w.style.setProperty('--p', `${wid === id ? (f * 100).toFixed(2) : 0}%`);
    });
  }

  private onProgress(id: string, frac: number, time: number): void {
    const sel = `[data-id="${CSS.escape(id)}"]`;
    document.querySelectorAll<HTMLElement>(`${sel} .wave, .bigwave${sel}`).forEach((w) => w.style.setProperty('--p', `${(frac * 100).toFixed(2)}%`));
    const t = document.querySelector<HTMLElement>(`[data-time="${CSS.escape(id)}"]`);
    if (t) t.textContent = `${time.toFixed(2)} / ${fmtDuration(this.lib.byId.get(id)?.duration ?? this.player.duration)} s`;
  }

  private async onPlayerError(id: string, url: string, message: string): Promise<void> {
    let why = message;
    try {
      const res = await fetch(url, { method: 'HEAD' });
      if (res.status === 404) why = 'File not found in the library (GEN_AUDIO_LIBRARY)';
      else if (res.status === 403) why = 'The server refused this file';
      else if (res.ok) why = 'This browser cannot play this file format';
    } catch { /* keep the player's message */ }
    this.broken.set(id, why);
    this.toast(`${this.lib.byId.get(id)?.name ?? id}: ${why}`, true);
    if (this.view === 'triage') this.renderTriage(); else { this.renderRows(true); this.renderInspect(); }
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // edits

  private edit(ids: readonly string[], patch: ReviewPatch, label: string): void {
    if (this.readonlyReason) { this.toast(`Read-only: ${this.readonlyReason}`, true); return; }
    this.review.change(ids, patch, label);
  }

  private rate(it: CatalogItem, v: number, fromKeyboard: boolean, agree = false): void {
    const cur = this.entry(it.id)?.rating;
    const patch = agree ? { rating: v } : ratingPatch(cur, v);
    const isCurrent = this.current()?.id === it.id;
    const queueBefore = this.view === 'triage' && isCurrent ? this.triageState().queue : null;
    this.edit([it.id], patch, patch.rating === null ? `cleared the rating of ${this.named(it)}` : `rated ${this.named(it)} ${v}`);
    if (patch.rating !== null && this.prefs.advance && isCurrent && (fromKeyboard || this.view === 'triage')) {
      if (queueBefore) this.triageMove(nextAfter(queueBefore, it.id)?.id);
      else this.move(1);
    }
  }

  private toggleFav(it: CatalogItem): void {
    const on = this.entry(it.id)?.favorite === true;
    this.edit([it.id], { favorite: on ? null : true }, `${on ? 'unfavourited' : 'favourited'} ${this.named(it)}`);
  }

  private categoryOptions(kind: Kind, current: { category: string; subcategory?: string }, original?: { category: string; subcategory?: string }): PickOption[] {
    const out: PickOption[] = [];
    const cats = [...this.lib.catalog.categories].sort((a, b) => (a.kind === kind ? 0 : 1) - (b.kind === kind ? 0 : 1));
    for (const c of cats) {
      const group = c.kind === 'voice' ? 'Voice' : 'Sound effects';
      const mk = (sub?: { id: string; label: string }): PickOption => {
        const isCur = current.category === c.id && (current.subcategory ?? '') === (sub?.id ?? '');
        const isOrig = original !== undefined && original.category === c.id && (original.subcategory ?? '') === (sub?.id ?? '');
        return { category: c.id, subcategory: sub?.id, label: c.label, sub: sub?.label, group, current: isCur, hint: isCur ? 'current' : isOrig ? 'catalogue' : undefined };
      };
      if (c.subcategories.length === 0) out.push(mk());
      for (const s of c.subcategories) out.push(mk(s));
    }
    return out;
  }

  private pickCategory(ids: string[], anchor: DOMRect | null): void {
    if (ids.length === 0) return;
    const first = this.lib.byId.get(ids[0]!);
    if (!first) return;
    const e = this.eff(first);
    const opts = this.categoryOptions(e.kind, ids.length === 1 ? e : { category: '' }, ids.length === 1 ? { category: first.category, subcategory: first.subcategory } : undefined);
    openPicker(opts, ids.length === 1 ? 'Move to category…' : `Move ${fmtCount(ids.length)} sounds to…`, anchor, (o) => {
      if (ids.length === 1) {
        this.edit(ids, categoryPatch(first, o.category, o.subcategory), `moved ${this.named(first)} to ${this.lib.categoryLabel(o.category, o.subcategory)}`);
      } else {
        // per item, so items already in their catalogue category store nothing
        const groups = new Map<string, string[]>();
        for (const id of ids) {
          const it = this.lib.byId.get(id);
          if (!it) continue;
          const key = JSON.stringify(categoryPatch(it, o.category, o.subcategory));
          const g = groups.get(key);
          if (g) g.push(id); else groups.set(key, [id]);
        }
        for (const [key, g] of groups) this.edit(g, JSON.parse(key) as ReviewPatch, `moved ${fmtCount(ids.length)} sounds to ${this.lib.categoryLabel(o.category, o.subcategory)}`);
      }
    }, () => this.el.grid!.focus({ preventScroll: true }));
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // navigation

  private setActive(id: string | undefined, opts: { play?: boolean; scroll?: boolean } = {}): void {
    this.activeId = id;
    if (id !== undefined && opts.scroll !== false) this.scrollToRow(id);
    this.renderRows(true);
    this.renderInspect();
    const it = id !== undefined ? this.lib.byId.get(id) : undefined;
    if (it && opts.play) this.playItem(it);
    // preload the next row
    const i = id !== undefined ? this.listIndex.get(id) : undefined;
    const next = i !== undefined ? this.list[i + 1] : undefined;
    if (next) this.player.preload(audioUrl(next.path));
  }

  private scrollToRow(id: string): void {
    const i = this.listIndex.get(id);
    if (i === undefined) return;
    const grid = this.el.grid!;
    const head = this.listMode ? 0 : 34;
    const top = i * this.rowH;
    const view = grid.clientHeight - head;
    if (top < grid.scrollTop) grid.scrollTop = top;
    else if (top + this.rowH > grid.scrollTop + view) grid.scrollTop = top + this.rowH - view;
  }

  private move(delta: number): void {
    if (this.view === 'triage') {
      if (delta > 0) this.triageSkip(); else this.triageGoBack();
      return;
    }
    if (this.list.length === 0) return;
    const i = this.activeId !== undefined ? this.listIndex.get(this.activeId) : undefined;
    const next = i === undefined ? (delta > 0 ? 0 : this.list.length - 1) : Math.max(0, Math.min(this.list.length - 1, i + delta));
    if (i === next && this.activeId !== undefined) return;
    this.setActive(this.list[next]!.id, { play: this.prefs.autoplay });
  }

  private triageMove(id: string | undefined, remember = true): void {
    if (remember && this.triageId !== undefined && this.triageId !== id) this.triageBack.push(this.triageId);
    this.triageId = id;
    this.renderTriage();
    this.renderTop();
    const it = id !== undefined ? this.lib.byId.get(id) : undefined;
    if (it && this.prefs.autoplay) this.playItem(it);
    else this.player.stop();
    const q = this.triageState().queue;
    const nx = nextAfter(q, id);
    if (nx) this.player.preload(audioUrl(nx.path));
  }

  private triageSkip(): void {
    const cur = this.triageId;
    const q = this.triageState().queue;
    if (cur !== undefined) this.skipped.add(cur);
    this.triageMove(nextAfter(q, cur)?.id);
  }

  private triageGoBack(): void {
    const prev = this.triageBack.pop();
    if (prev !== undefined) this.triageMove(prev, false);
  }

  private setView(view: View): void {
    if (view === this.view) return;
    closePicker();
    this.view = view;
    this.drawer = false;
    if (view === 'triage') {
      const t = this.triageState();
      const a = this.activeId;
      this.triageId = a !== undefined && t.queue.some((q) => q.id === a) ? a : t.queue[0]?.id;
      this.triageBack.length = 0;
    } else if (this.triageId !== undefined) {
      this.refreshList(true);
      if (this.listIndex.has(this.triageId)) this.activeId = this.triageId;
    }
    this.savePlace();
    this.renderAll();
    if (view === 'library' && this.activeId) { this.scrollToRow(this.activeId); this.renderRows(true); }
    if (view === 'triage') { const it = this.current(); if (it && this.prefs.autoplay) this.playItem(it); }
    this.el.grid!.focus({ preventScroll: true });
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // events

  private wire(): void {
    this.review.onChange = () => this.renderAfterEdit();
    this.review.onSave = () => { this.renderStatus(); this.renderTop(); };
    this.player.onState = () => this.onPlayerState();
    this.player.onProgress = (id, f, t) => this.onProgress(id, f, t);
    this.player.onError = (id, url, msg) => { void this.onPlayerError(id, url, msg); };

    const grid = this.el.grid!;
    let ticking = false;
    grid.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => { ticking = false; this.renderRows(); this.syncProgress(); });
    }, { passive: true });

    new ResizeObserver(() => this.layout()).observe(this.el.gridwrap!);

    const q = this.el.q as HTMLInputElement;
    let searchTimer = 0;
    q.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => this.setFilter({ search: q.value }), 120);
    });
    q.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { if (q.value) { q.value = ''; this.setFilter({ search: '' }); } grid.focus(); e.preventDefault(); }
      if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); clearTimeout(searchTimer); this.setFilter({ search: q.value }); grid.focus(); if (this.list[0]) this.setActive(this.list[0].id, { play: this.prefs.autoplay }); }
    });

    document.addEventListener('click', (e) => this.onClick(e));
    document.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('input', (e) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLInputElement && t.dataset.r2 === 'vol') { this.prefs.volume = Number(t.value); this.player.setVolume(this.prefs.volume); this.savePrefs(); }
      if (t instanceof HTMLTextAreaElement && t.dataset.note) {
        const id = t.dataset.note;
        clearTimeout(this.noteTimer);
        this.noteTimer = window.setTimeout(() => this.saveNote(id, t.value), 700);
      }
    });
    document.addEventListener('focusout', (e) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLTextAreaElement && t.dataset.note) { clearTimeout(this.noteTimer); this.saveNote(t.dataset.note, t.value); }
    });
    // rating hover preview
    document.addEventListener('mouseover', (e) => {
      const pip = (e.target as HTMLElement).closest<HTMLElement>('.pips .pip');
      const group = (e.target as HTMLElement).closest<HTMLElement>('.pips');
      document.querySelectorAll<HTMLElement>('.pips[data-hover]').forEach((g) => { if (g !== group) { delete g.dataset.hover; g.querySelectorAll('.hov').forEach((x) => x.classList.remove('hov')); } });
      if (!pip || !group || group.dataset.bulk) return;
      const v = Number(pip.dataset.v);
      group.dataset.hover = String(v);
      group.querySelectorAll<HTMLElement>('.pip').forEach((p) => p.classList.toggle('hov', Number(p.dataset.v) <= v));
    });
    window.addEventListener('beforeunload', (e) => { if (this.review.save.state === 'saving' || this.review.save.state === 'failed') e.preventDefault(); });
  }

  private saveNote(id: string, value: string): void {
    const cur = this.entry(id)?.note ?? '';
    if (value.trim() === cur.trim()) return;
    this.edit([id], { note: value.trim() === '' ? null : value.slice(0, 2000) }, 'edited a note');
  }

  private layout(): void {
    const w = this.el.gridwrap!.clientWidth || this.el.triage!.clientWidth;
    const list = w > 0 && w < 700;
    const rowH = list ? (this.reviewing() ? 144 : 112) : this.prefs.compact ? 30 : 40;
    if (list !== this.listMode || rowH !== this.rowH) {
      this.listMode = list;
      this.rowH = rowH;
      if (this.activeId) this.scrollToRow(this.activeId);
      this.renderInspect();
    }
    this.renderRows(true);
    this.syncProgress();
  }

  private itemFrom(target: HTMLElement): CatalogItem | undefined {
    const id = target.closest<HTMLElement>('[data-id]')?.dataset.id;
    return id !== undefined ? this.lib.byId.get(id) : undefined;
  }

  private onClick(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    const btn = t.closest<HTMLElement>('[data-act]');
    if (!btn) {
      // a click on a row's empty space makes it the active row
      const row = t.closest<HTMLElement>('.row');
      if (row?.dataset.id) this.setActive(row.dataset.id, { scroll: false });
      return;
    }
    const act = btn.dataset.act!;
    const it = this.itemFrom(btn);
    const inRow = !!btn.closest('.row');
    // after a mouse click on a button, Space and Enter belong to the page again (play, agree), not to that button
    if (e.detail > 0 && btn instanceof HTMLButtonElement && !btn.closest('.sidebar, .toolbar, .filters')) queueMicrotask(() => { if (document.activeElement === btn || !document.contains(document.activeElement)) (this.view === 'triage' ? this.el.triage! : this.el.grid!).focus({ preventScroll: true }); });
    switch (act) {
      case 'nav-library': this.drawer = false; this.setView('library'); this.setFilter({ scope: { kind: 'all' }, favorites: false, changed: false, review: undefined, unreviewed: false }); this.layout(); break;
      case 'nav-review': this.selectReview(btn.dataset.group); break;
      case 'to-library': this.setView('library'); break;
      case 'nav-triage': this.setView('triage'); break;
      case 'nav-triage-toggle': this.setView(this.view === 'triage' ? 'library' : 'triage'); break;
      case 'nav-fav': case 'nav-moved': {
        const key = act === 'nav-fav' ? 'favorites' : 'changed';
        const on = this.view !== 'library' ? true : !this.filter[key];
        this.drawer = false;
        this.setView('library');
        this.setFilter({ favorites: false, changed: false, review: undefined, unreviewed: false, [key]: on });
        this.layout();
        break;
      }
      case 'triage-all': this.filter = { ...this.filter, scope: { kind: 'all' } }; this.triageId = undefined; this.renderAll(); break;
      case 'scope': {
        const kind = btn.dataset.kind as Kind;
        const tw = btn.dataset.tw;
        const scope: Scope = kind === 'voice'
          ? { kind, faction: btn.dataset.faction, unit: btn.dataset.unit }
          : { kind, category: btn.dataset.category, subcategory: btn.dataset.sub };
        // clicking the selected faction/category again folds it
        if (tw) {
          const same = JSON.stringify(scope) === JSON.stringify({ ...this.filter.scope, line: undefined });
          if (same && this.expanded.has(tw)) this.expanded.delete(tw); else this.expanded.add(tw);
        }
        if (this.view === 'triage') { this.triageId = undefined; this.triageBack.length = 0; }
        // a place in the tree leaves the review view (the chips and the Filters panel are what combine with it)
        this.filter = { ...this.filter, review: undefined, unreviewed: false };
        this.layout();
        this.setScope(scope);
        break;
      }
      case 'chip': {
        const level = btn.dataset.level;
        const id = btn.dataset.id!;
        const s = this.filter.scope;
        let scope: Scope;
        if (level === 'kind') scope = { kind: id as Kind };
        else if (level === 'category') { scope = { kind: 'sfx', category: id }; this.expanded.add(`c:${id}`); }
        else if (level === 'subcategory') scope = { ...s, subcategory: s.subcategory === id ? undefined : id };
        else scope = { ...s, line: s.line === id ? undefined : id };
        if (this.view === 'triage') { this.triageId = undefined; this.triageBack.length = 0; }
        this.setScope(scope);
        break;
      }
      case 'unrated': {
        const on = this.filter.sam.length === 1 && this.filter.sam[0] === 0;
        this.setFilter({ sam: on ? [] : [0] });
        break;
      }
      case 'filters': this.prefs.filtersOpen = !this.prefs.filtersOpen; this.savePrefs(); this.renderToolbar(); this.renderFilters(); break;
      case 'density': this.prefs.compact = !this.prefs.compact; this.savePrefs(); this.renderToolbar(); this.layout(); break;
      case 'inspect': this.toggleInspect(); break;
      case 'inspect-close': this.toggleInspect(false); break;
      case 'f-sam': case 'f-claude': {
        const key = act === 'f-sam' ? 'sam' : 'claude';
        const v = Number(btn.dataset.v);
        const cur = this.filter[key];
        this.setFilter({ [key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v].sort() });
        break;
      }
      case 'f-lic': this.setFilter({ licence: btn.dataset.v as Filter['licence'] }); break;
      case 'f-review': {
        const on = this.filter.review === undefined;
        this.setFilter({ review: on ? ALL_REQUESTS : undefined, unreviewed: on ? this.filter.unreviewed : false });
        this.layout();
        break;
      }
      case 'f-unrev': this.setFilter({ unreviewed: !this.filter.unreviewed }); break;
      case 'f-fav': this.setFilter({ favorites: !this.filter.favorites }); break;
      case 'f-moved': this.setFilter({ changed: !this.filter.changed }); break;
      case 'f-src': { const v = btn.dataset.v!; const cur = this.filter.sources; this.setFilter({ sources: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] }); break; }
      case 'f-clear': this.setFilter({ sources: [], licence: 'any', sam: [], claude: [], favorites: false, changed: false, review: undefined, unreviewed: false }); this.layout(); break;
      case 'sort': {
        const k = btn.dataset.k as SortKey;
        const firstDir: 1 | -1 = k === 'claude' || k === 'sam' || k === 'loudness' ? -1 : 1;
        this.sort = this.sort.key === k ? (this.sort.dir === firstDir ? { key: k, dir: (-firstDir) as 1 | -1 } : { key: 'catalog', dir: 1 }) : { key: k, dir: firstDir };
        this.refreshList();
        this.renderHead();
        this.renderRows(true);
        break;
      }
      case 'check': if (it) this.toggleCheck(it.id, e.shiftKey); break;
      case 'check-all': {
        const all = this.list.length > 0 && this.list.every((x) => this.selected.has(x.id));
        if (all) this.list.forEach((x) => this.selected.delete(x.id)); else this.list.forEach((x) => this.selected.add(x.id));
        this.afterSelection();
        break;
      }
      case 'sel-all': this.list.forEach((x) => this.selected.add(x.id)); this.afterSelection(); break;
      case 'sel-none': this.selected.clear(); this.afterSelection(); break;
      case 'play': if (it) { if (inRow && this.activeId !== it.id) this.setActive(it.id, { scroll: false }); this.player.toggle(it.id, audioUrl(it.path)); } break;
      case 'seek': {
        const target = it ?? this.current();
        if (!target) break;
        const r = btn.getBoundingClientRect();
        const pad = btn.classList.contains('bigwave') ? 8 : 0;
        const frac = Math.max(0, Math.min(0.999, (e.clientX - r.left - pad) / Math.max(1, r.width - 2 * pad)));
        if (inRow && this.activeId !== target.id) this.setActive(target.id, { scroll: false });
        this.playItem(target, frac);
        break;
      }
      case 'name':
        if (it) {
          if (this.narrow()) this.narrowInspect = true;
          this.setActive(it.id, { scroll: false, play: this.listMode ? false : this.prefs.autoplay && this.activeId !== it.id });
        }
        break;
      case 'goto': if (it) { if (this.view === 'library') { if (!this.listIndex.has(it.id)) this.toast(`${this.named(it)} is not in the current list; showing it here.`); this.activeId = it.id; this.scrollToRow(it.id); this.renderRows(true); this.renderInspect(); } this.playItem(it); } break;
      case 'rate': {
        const target = it ?? this.current();
        if (target) this.rate(target, Number(btn.dataset.v), false);
        break;
      }
      case 'rate-clear': if (it) this.edit([it.id], { rating: null }, `cleared the rating of ${this.named(it)}`); break;
      case 'agree': { const target = it ?? this.current(); if (target?.ai?.rating) this.rate(target, target.ai.rating, false, true); break; }
      case 'fav': { const target = it ?? this.current(); if (target) this.toggleFav(target); break; }
      case 'cat': { const target = it ?? this.current(); if (target) { if (inRow && this.activeId !== target.id) this.setActive(target.id, { scroll: false }); this.pickCategory([target.id], btn.getBoundingClientRect()); } break; }
      case 'cat-reset': if (it) this.edit([it.id], { category: null, subcategory: null }, `moved ${this.named(it)} back to its catalogue category`); break;
      case 'bulk-rate': this.edit([...this.selected], { rating: Number(btn.dataset.v) }, `rated ${fmtCount(this.selected.size)} sounds ${btn.dataset.v}`); break;
      case 'bulk-clear': this.edit([...this.selected], { rating: null }, `cleared ${fmtCount(this.selected.size)} ratings`); break;
      case 'bulk-fav': this.edit([...this.selected], { favorite: btn.dataset.v === '1' ? true : null }, `${btn.dataset.v === '1' ? 'favourited' : 'unfavourited'} ${fmtCount(this.selected.size)} sounds`); break;
      case 'bulk-cat': this.pickCategory([...this.selected], btn.getBoundingClientRect()); break;
      case 'tri-skip': this.triageSkip(); break;
      case 'tri-back': this.triageGoBack(); break;
      case 'tri-goto': if (btn.dataset.id) this.triageMove(btn.dataset.id); break;
      case 'undo': this.undo(); break;
      case 'export': this.exportJson(); break;
      case 'retry': this.review.retry(); break;
      case 'pref': {
        const k = btn.dataset.pref as 'autoplay' | 'advance';
        this.prefs[k] = !this.prefs[k];
        this.savePrefs();
        btn.setAttribute('aria-checked', String(this.prefs[k]));
        if (this.view === 'triage') this.renderTriage();
        break;
      }
      case 'theme': this.prefs.theme = this.prefs.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = this.prefs.theme; this.savePrefs(); this.renderSide(); break;
      case 'drawer': this.drawer = !this.drawer; this.el.side!.classList.toggle('open', this.drawer); this.el.scrim!.hidden = !this.drawer; break;
    }
  }

  private toggleCheck(id: string, range: boolean): void {
    if (range && this.lastChecked !== undefined) {
      const a = this.listIndex.get(this.lastChecked);
      const b = this.listIndex.get(id);
      if (a !== undefined && b !== undefined) {
        const on = !this.selected.has(id);
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) { const x = this.list[i]!.id; if (on) this.selected.add(x); else this.selected.delete(x); }
        this.lastChecked = id;
        this.afterSelection();
        return;
      }
    }
    if (this.selected.has(id)) this.selected.delete(id); else this.selected.add(id);
    this.lastChecked = id;
    this.afterSelection();
  }

  private afterSelection(): void {
    this.renderBulk();
    this.renderHead();
    this.renderRows(true);
    this.renderStatus();
  }

  private undo(): void {
    const label = this.review.undo();
    this.toast(label ? `Undone: ${label}` : 'Nothing to undo');
  }

  private onKey(e: KeyboardEvent): void {
    if (pickerOpen()) return;
    const t = e.target as HTMLElement;
    const typing = t instanceof HTMLInputElement && t.type !== 'range' || t instanceof HTMLTextAreaElement || t.isContentEditable;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      if (typing) return;
      e.preventDefault();
      this.undo();
      return;
    }
    if (typing) {
      if (e.key === 'Escape' && t instanceof HTMLTextAreaElement) { t.blur(); this.el.grid!.focus({ preventScroll: true }); }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const it = this.current();
    const key = e.key;
    const tri = this.view === 'triage';
    let handled = true;
    switch (key) {
      case 'ArrowDown': case 'j': case 'J': if (tri) this.triageSkip(); else this.move(1); break;
      case 'ArrowUp': case 'k': case 'K': if (tri) this.triageGoBack(); else this.move(-1); break;
      case 'ArrowRight': case 's': case 'S': if (tri) this.triageSkip(); else this.move(1); break;
      case 'ArrowLeft': if (tri) this.triageGoBack(); else handled = false; break;
      case 'PageDown': if (!tri) this.move(Math.max(1, Math.floor(this.el.grid!.clientHeight / this.rowH) - 1)); break;
      case 'PageUp': if (!tri) this.move(-Math.max(1, Math.floor(this.el.grid!.clientHeight / this.rowH) - 1)); break;
      case 'Home': if (!tri && this.list[0]) this.setActive(this.list[0].id, { play: this.prefs.autoplay }); break;
      case 'End': if (!tri && this.list.length) this.setActive(this.list[this.list.length - 1]!.id, { play: this.prefs.autoplay }); break;
      case ' ':
        if (t instanceof HTMLButtonElement && !t.closest('.grid')) { handled = false; break; }
        if (it) { if (this.player.id === it.id && this.player.playing) this.player.stop(); else this.playItem(it); }
        else if (!tri && this.list[0]) this.setActive(this.list[0].id, { play: true });
        break;
      case '1': case '2': case '3': case '4': case '5': if (it) this.rate(it, Number(key), true); break;
      case '0': case 'Backspace': case 'Delete': if (it && this.entry(it.id)?.rating !== undefined) this.edit([it.id], { rating: null }, `cleared the rating of ${this.named(it)}`); break;
      case 'Enter':
        if (t instanceof HTMLButtonElement || t instanceof HTMLAnchorElement) { handled = false; break; }
        if (it?.ai?.rating) this.rate(it, it.ai.rating, true, true);
        else if (it) this.toast('Claude has no rating for this sound');
        break;
      case 'f': case 'F': if (it) this.toggleFav(it); break;
      case 'c': case 'C': if (it) { const row = this.el.slice!.querySelector<HTMLElement>(`.row[data-id="${CSS.escape(it.id)}"] .badge`) ?? this.el.triage!.querySelector<HTMLElement>('.card .badge'); this.pickCategory([it.id], row && !tri ? row.getBoundingClientRect() : null); } break;
      case 'x': case 'X': if (it && !tri) this.toggleCheck(it.id, e.shiftKey); break;
      case 'i': case 'I': if (!tri) this.toggleInspect(); break;
      case 't': case 'T': this.setView(tri ? 'library' : 'triage'); break;
      case 'u': case 'U': { const on = this.filter.sam.length === 1 && this.filter.sam[0] === 0; this.setFilter({ sam: on ? [] : [0] }); break; }
      case '/': (this.el.q as HTMLInputElement).focus(); (this.el.q as HTMLInputElement).select(); break;
      case 'Escape':
        if (tri) this.setView('library');
        else if (this.drawer) { this.drawer = false; this.renderAll(); }
        else if (this.narrow() && this.narrowInspect) this.toggleInspect(false);
        else if (this.selected.size) { this.selected.clear(); this.afterSelection(); }
        else handled = false;
        break;
      default: handled = false;
    }
    if (handled) e.preventDefault();
  }

  private exportJson(): void {
    const now = new Date();
    const blob = new Blob([`${JSON.stringify(mergedExport(this.lib, this.review.doc, now.toISOString()), null, 1)}\n`], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `audio-library-review-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    this.toast(`Exported ${fmtCount(this.lib.catalog.items.length)} sounds with ${fmtCount(this.counts.rated)} ratings`);
  }

  toast(msg: string, error = false): void {
    document.querySelector('.toast')?.remove();
    const d = document.createElement('div');
    d.className = `toast${error ? ' err' : ''}`;
    d.setAttribute('role', 'status');
    d.textContent = msg;
    document.body.append(d);
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => d.remove(), error ? 6000 : 2600);
  }

  /** QA hooks (dev builds only, see main.ts) */
  qa() {
    return {
      view: this.view, activeId: this.activeId, triageId: this.triageId, listLength: this.list.length, rowH: this.rowH, listMode: this.listMode,
      renderedRows: this.el.slice!.querySelectorAll('.row').length, selected: this.selected.size, rated: this.counts.rated,
      save: this.review.save.state, review: this.filter.review ?? null, playing: this.player.playing ? this.player.id : null, scope: this.filter.scope,
      unit: (id: string) => { const it = this.lib.byId.get(id); return it ? { faction: factionOf(it), unit: unitOf(it), line: lineOf(it) } : null; },
    };
  }
}
