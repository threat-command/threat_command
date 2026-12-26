// The audio library's data model (pure, no DOM): the catalogue (gen.audio-library/1, read-only) as the page uses it, solar.io's
// review laid over it, and the filtering, sorting, counting and triage-queue logic the page is built on.
import type { ReviewDoc, ReviewEntry, ReviewPatch } from './review';

export const CATALOG_FORMAT = 'gen.audio-library/1';
export const EXPORT_FORMAT = 'gen.audio-library-reviewed/1';

export type Kind = 'voice' | 'sfx';

export interface CatalogSource { id: string; name: string; url?: string; licence?: string; credit?: string | null; shippable?: boolean }
export interface CatalogSubcategory { id: string; label: string }
export interface CatalogCategory { id: string; label: string; kind: Kind; subcategories: CatalogSubcategory[] }
export interface VoiceInfo { faction?: string; unit?: string; line?: string; text?: string; take?: number }
export interface AiLabel { label: string; score: number }
export interface AiInfo { rating?: number; reason?: string; confidence?: number; labels?: AiLabel[] }

export interface CatalogItem {
  id: string;
  source: string;
  path: string;
  kind: Kind;
  category: string;
  subcategory?: string;
  tags: string[];
  duration?: number;
  sampleRate?: number;
  channels?: number;
  peakDb?: number;
  loudnessDb?: number;
  loop?: boolean;
  waveform: number[];
  ai?: AiInfo;
  similar: string[];
  voice?: VoiceInfo;
  /** derived: the file name without its extension */
  name: string;
  /** derived: position in the catalogue, the default order */
  index: number;
}

export interface Catalog {
  format: string;
  generated?: string;
  sources: CatalogSource[];
  categories: CatalogCategory[];
  items: CatalogItem[];
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const UNCATEGORISED = 'uncategorised';

export const basename = (path: string): string => {
  const file = path.split('/').pop() ?? path;
  const dot = file.lastIndexOf('.');
  return dot > 0 ? file.slice(0, dot) : file;
};

export const labelFromId = (id: string): string => id.split(/[-_]/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');

/**
 * Reads a catalogue tolerantly: items without an id or path are dropped (and counted in `warnings`), duplicates keep the first,
 * missing fields get neutral defaults, and categories that items name but the catalogue does not list are added.
 */
export function normaliseCatalog(raw: unknown): { catalog: Catalog; warnings: string[] } {
  const warnings: string[] = [];
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const sources: CatalogSource[] = [];
  for (const s of Array.isArray(r.sources) ? r.sources : []) {
    const o = s as Record<string, unknown>;
    const id = str(o?.id);
    if (!id) continue;
    sources.push({ id, name: str(o.name) ?? id, url: str(o.url), licence: str(o.licence), credit: str(o.credit) ?? null, shippable: typeof o.shippable === 'boolean' ? o.shippable : undefined });
  }
  const categories: CatalogCategory[] = [];
  const catIds = new Set<string>();
  for (const c of Array.isArray(r.categories) ? r.categories : []) {
    const o = c as Record<string, unknown>;
    const id = str(o?.id);
    if (!id || catIds.has(id)) continue;
    catIds.add(id);
    const subs: CatalogSubcategory[] = [];
    for (const s of Array.isArray(o.subcategories) ? o.subcategories : []) {
      const so = s as Record<string, unknown>;
      const sid = str(so?.id);
      if (sid && !subs.some((x) => x.id === sid)) subs.push({ id: sid, label: str(so.label) ?? labelFromId(sid) });
    }
    categories.push({ id, label: str(o.label) ?? labelFromId(id), kind: o.kind === 'voice' ? 'voice' : 'sfx', subcategories: subs });
  }
  const items: CatalogItem[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  let dupes = 0;
  for (const it of Array.isArray(r.items) ? r.items : []) {
    const o = (typeof it === 'object' && it !== null ? it : {}) as Record<string, unknown>;
    const id = str(o.id);
    const path = str(o.path);
    if (!id || !path) { dropped++; continue; }
    if (seen.has(id)) { dupes++; continue; }
    seen.add(id);
    const v = o.voice as Record<string, unknown> | undefined;
    const voice: VoiceInfo | undefined = v && typeof v === 'object'
      ? { faction: str(v.faction), unit: str(v.unit), line: str(v.line), text: str(v.text), take: num(v.take) }
      : undefined;
    const category = str(o.category) ?? UNCATEGORISED;
    const kind: Kind = o.kind === 'voice' || o.kind === 'sfx' ? o.kind : voice ? 'voice' : (categories.find((c) => c.id === category)?.kind ?? 'sfx');
    const a = o.ai as Record<string, unknown> | undefined;
    const rating = num(a?.rating);
    const ai: AiInfo | undefined = a && typeof a === 'object'
      ? {
          rating: rating !== undefined && rating >= 1 && rating <= 5 ? Math.round(rating) : undefined,
          reason: str(a.reason),
          confidence: num(a.confidence),
          labels: Array.isArray(a.labels) ? (a.labels as unknown[]).flatMap((l) => {
            const lo = l as Record<string, unknown>;
            const label = str(lo?.label);
            return label ? [{ label, score: num(lo.score) ?? 0 }] : [];
          }) : undefined,
        }
      : undefined;
    items.push({
      id, path, kind, category, voice, ai,
      source: str(o.source) ?? 'unknown',
      subcategory: str(o.subcategory),
      tags: Array.isArray(o.tags) ? (o.tags as unknown[]).filter((t): t is string => typeof t === 'string' && t !== '') : [],
      duration: num(o.duration),
      sampleRate: num(o.sampleRate),
      channels: num(o.channels),
      peakDb: num(o.peakDb),
      loudnessDb: num(o.loudnessDb),
      loop: typeof o.loop === 'boolean' ? o.loop : undefined,
      waveform: Array.isArray(o.waveform) ? (o.waveform as unknown[]).map((x) => Math.max(0, Math.min(1, num(x) ?? 0))) : [],
      similar: Array.isArray(o.similar) ? (o.similar as unknown[]).filter((s): s is string => typeof s === 'string') : [],
      name: basename(path),
      index: items.length,
    });
  }
  if (dropped) warnings.push(`${dropped} item${dropped === 1 ? '' : 's'} without an id or path were skipped`);
  if (dupes) warnings.push(`${dupes} duplicate id${dupes === 1 ? '' : 's'} were skipped`);
  // categories the items use but the catalogue does not list
  for (const item of items) {
    let cat = categories.find((c) => c.id === item.category);
    if (!cat) {
      cat = { id: item.category, label: labelFromId(item.category), kind: item.kind, subcategories: [] };
      categories.push(cat);
      catIds.add(cat.id);
    }
    if (item.subcategory && !cat.subcategories.some((s) => s.id === item.subcategory)) cat.subcategories.push({ id: item.subcategory, label: labelFromId(item.subcategory) });
  }
  const knownSources = new Set(sources.map((s) => s.id));
  for (const item of items) if (!knownSources.has(item.source)) { sources.push({ id: item.source, name: labelFromId(item.source) }); knownSources.add(item.source); }
  return { catalog: { format: str(r.format) ?? CATALOG_FORMAT, generated: str(r.generated), sources, categories, items }, warnings };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Review requests (gen.audio-review-requests/1): lists of sounds the audio agent wants solar.io to listen to, in groups

export const REQUESTS_FORMAT = 'gen.audio-review-requests/1';
/** The selection id of the "All for review" view: every requested sound, group after group. */
export const ALL_REQUESTS = '*';

export interface RequestItem { id: string; note?: string }
/** `since` (ISO time): a re-request; solar.io's review of an item counts only when made at or after it (an older rating was of the old sound). */
export interface RequestGroup { id: string; title: string; note?: string; since?: string; items: RequestItem[] }

export class Requests {
  readonly groups: readonly RequestGroup[];
  readonly updated?: string;
  /** requested ids the catalogue does not have (skipped) */
  readonly unknown: number;
  /** every requested id once, in group order */
  readonly ids: readonly string[];
  private readonly byGroup = new Map<string, Map<string, number>>();
  private readonly everything = new Map<string, number>();
  private readonly sinceById = new Map<string, string>();

  constructor(groups: readonly RequestGroup[] = [], updated?: string, unknown = 0) {
    this.groups = groups;
    this.updated = updated;
    this.unknown = unknown;
    for (const g of groups) {
      const rank = new Map<string, number>();
      g.items.forEach((it, i) => {
        rank.set(it.id, i);
        if (!this.everything.has(it.id)) this.everything.set(it.id, this.everything.size);
        if (g.since !== undefined && g.since > (this.sinceById.get(it.id) ?? '')) this.sinceById.set(it.id, g.since);
      });
      this.byGroup.set(g.id, rank);
    }
    this.ids = [...this.everything.keys()];
  }

  /** the latest `since` of the groups a sound is in (undefined when none re-requests it) */
  since(id: string): string | undefined { return this.sinceById.get(id); }
  group(sel: string): RequestGroup | undefined { return this.groups.find((g) => g.id === sel); }
  /** is `sel` the "All for review" view (when there are groups) or a group that exists */
  valid(sel: string | undefined): sel is string { return sel !== undefined && (sel === ALL_REQUESTS ? this.groups.length > 0 : this.byGroup.has(sel)); }
  /** position of each requested id in the view `sel` (a group id or ALL_REQUESTS) */
  rank(sel: string): ReadonlyMap<string, number> { return sel === ALL_REQUESTS ? this.everything : this.byGroup.get(sel) ?? new Map(); }
  has(sel: string, id: string): boolean { return this.rank(sel).has(id); }
  /** the groups a sound is in, `first` (when it is one of them) leading */
  groupsOf(id: string, first?: string): RequestGroup[] {
    const out = this.groups.filter((g) => this.byGroup.get(g.id)!.has(id));
    return first === undefined ? out : out.sort((a, b) => (b.id === first ? 1 : 0) - (a.id === first ? 1 : 0));
  }
  /** the request note of a sound in a group (undefined when it has none) */
  note(groupId: string, id: string): string | undefined { return this.group(groupId)?.items.find((x) => x.id === id)?.note; }
  /** What to show under a sound's name in the review view `sel`: its note in that group; in "All for review" the notes of every
   *  group it is in, each led by the group's title when there is more than one. Empty when there is nothing to say. */
  notesFor(sel: string, id: string): string {
    const groups = sel === ALL_REQUESTS ? this.groupsOf(id) : this.groupsOf(id).filter((g) => g.id === sel);
    return groups.flatMap((g) => { const n = this.note(g.id, id); return n ? [groups.length > 1 ? `${g.title}: ${n}` : n] : []; }).join(' · ');
  }
}

/**
 * Reads a requests document tolerantly. Groups without an id, with a repeated id or without any known sound are skipped; items
 * the catalogue does not know are skipped and counted in `requests.unknown`; a repeated item in one group keeps its first place.
 */
export function normaliseRequests(raw: unknown, known: (id: string) => boolean): { requests: Requests; warnings: string[] } {
  const warnings: string[] = [];
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const groups: RequestGroup[] = [];
  const seen = new Set<string>();
  let unknown = 0;
  let badGroups = 0;
  for (const g of Array.isArray(r.groups) ? r.groups : []) {
    const o = (typeof g === 'object' && g !== null ? g : {}) as Record<string, unknown>;
    const id = str(o.id);
    if (!id || id === ALL_REQUESTS || seen.has(id)) { badGroups++; continue; }
    const items: RequestItem[] = [];
    const inGroup = new Set<string>();
    for (const it of Array.isArray(o.items) ? o.items : []) {
      const io = (typeof it === 'object' && it !== null ? it : {}) as Record<string, unknown>;
      const iid = str(io.id);
      if (!iid) continue;
      if (!known(iid)) { unknown++; continue; }
      if (inGroup.has(iid)) continue;
      inGroup.add(iid);
      items.push({ id: iid, note: str(io.note) });
    }
    if (items.length === 0) { badGroups++; continue; }
    seen.add(id);
    groups.push({ id, title: str(o.title) ?? labelFromId(id), note: str(o.note), since: str(o.since), items });
  }
  if (typeof r.format === 'string' && r.format !== REQUESTS_FORMAT) warnings.push(`the review requests have the format ${r.format}, not ${REQUESTS_FORMAT}; reading them anyway`);
  if (badGroups) warnings.push(`${badGroups} review group${badGroups === 1 ? '' : 's'} without an id, with a repeated id or without a known sound ${badGroups === 1 ? 'was' : 'were'} skipped`);
  if (unknown) warnings.push(`${unknown} requested sound${unknown === 1 ? ' is' : 's are'} not in the catalogue and ${unknown === 1 ? 'was' : 'were'} skipped`);
  return { requests: new Requests(groups, str(r.updated), unknown), warnings };
}

// ---------------------------------------------------------------------------------------------------------------------------
// solar.io's review over the catalogue

export interface Effective {
  category: string;
  subcategory?: string;
  kind: Kind;
  rating?: number;
  favorite: boolean;
  /** solar.io moved it to another category or subcategory */
  changed: boolean;
  note?: string;
  /** when solar.io last changed the entry */
  updated?: string;
}

/** A sound solar.io has reviewed: he rated it, favourited it or wrote a note. The one definition of "reviewed" (progress counts, the
 *  Not yet reviewed filter, the review triage queue). */
export function isReviewed(e: Pick<Effective, 'rating' | 'favorite' | 'note'>): boolean {
  return e.rating !== undefined || e.favorite || (e.note ?? '').trim() !== '';
}

export class Library {
  readonly catalog: Catalog;
  /** what the audio agent asked solar.io to review (empty until `loadRequests`) */
  requests: Requests = new Requests();
  readonly byId = new Map<string, CatalogItem>();
  readonly catById = new Map<string, CatalogCategory>();
  readonly sourceById = new Map<string, CatalogSource>();
  private readonly hay = new Map<string, string>();

  constructor(catalog: Catalog) {
    this.catalog = catalog;
    for (const c of catalog.categories) this.catById.set(c.id, c);
    for (const s of catalog.sources) this.sourceById.set(s.id, s);
    for (const it of catalog.items) {
      this.byId.set(it.id, it);
      const cat = this.catById.get(it.category);
      this.hay.set(it.id, [
        it.name, it.path, it.id, ...it.tags, it.voice?.text, it.voice?.unit, it.voice?.faction, it.voice?.line,
        cat?.label, it.subcategory, this.sourceById.get(it.source)?.name, ...(it.ai?.labels ?? []).map((l) => l.label),
      ].filter(Boolean).join(' \u0001 ').toLowerCase());
    }
  }

  /** Reads the requests document against this catalogue; returns the warnings to show. */
  loadRequests(raw: unknown): string[] {
    const { requests, warnings } = normaliseRequests(raw, (id) => this.byId.has(id));
    this.requests = requests;
    return warnings;
  }

  effective(item: CatalogItem, entry: ReviewEntry | undefined): Effective {
    const category = entry?.category ?? item.category;
    const subcategory = entry?.category !== undefined || entry?.subcategory !== undefined ? entry?.subcategory : item.subcategory;
    return {
      category,
      subcategory,
      kind: this.catById.get(category)?.kind ?? item.kind,
      rating: entry?.rating,
      favorite: entry?.favorite === true,
      changed: category !== item.category || (subcategory ?? '') !== (item.subcategory ?? ''),
      note: entry?.note,
      updated: entry?.updated,
    };
  }

  /** Reviewed for the review lists: `isReviewed`, and at or after the request's `since` when it is a re-request. */
  reviewed(item: CatalogItem, eff: Effective): boolean {
    const since = this.requests.since(item.id);
    return isReviewed(eff) && (since === undefined || (eff.updated ?? '') >= since);
  }

  title(item: CatalogItem): string { return item.kind === 'voice' && item.voice?.text ? item.voice.text : item.name; }

  categoryLabel(category: string, subcategory?: string): string {
    const c = this.catById.get(category);
    const sub = subcategory ? c?.subcategories.find((s) => s.id === subcategory)?.label ?? labelFromId(subcategory) : undefined;
    return [c?.label ?? labelFromId(category), sub].filter(Boolean).join(' › ');
  }

  haystack(id: string): string { return this.hay.get(id) ?? ''; }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Filtering

export interface Scope {
  kind: 'all' | Kind;
  category?: string;
  subcategory?: string;
  faction?: string;
  unit?: string;
  line?: string;
}

export interface Filter {
  scope: Scope;
  search: string;
  /** source ids; empty means any */
  sources: string[];
  licence: 'any' | 'shippable' | 'restricted';
  /** solar.io's ratings to show; 0 is "unrated"; empty means any */
  sam: number[];
  /** Claude's ratings to show; 0 is "no Claude rating"; empty means any */
  claude: number[];
  favorites: boolean;
  changed: boolean;
  /** only the sounds requested for review: a group id, ALL_REQUESTS for every group, undefined for the whole library */
  review?: string;
  /** only sounds solar.io has not reviewed yet (no rating, favourite or note) */
  unreviewed: boolean;
}

export const emptyFilter = (): Filter => ({ scope: { kind: 'all' }, search: '', sources: [], licence: 'any', sam: [], claude: [], favorites: false, changed: false, unreviewed: false });

export const OTHER_FACTION = 'Other';
export const factionOf = (item: CatalogItem): string => item.voice?.faction ?? OTHER_FACTION;
export const unitOf = (item: CatalogItem): string => item.voice?.unit ?? '—';
export const lineOf = (item: CatalogItem): string => item.voice?.line ?? 'other';

export function inScope(lib: Library, item: CatalogItem, eff: Effective, scope: Scope): boolean {
  if (scope.kind === 'all') return true;
  if (eff.kind !== scope.kind) return false;
  if (scope.kind === 'sfx') {
    if (scope.category !== undefined && eff.category !== scope.category) return false;
    if (scope.subcategory !== undefined && eff.subcategory !== scope.subcategory) return false;
    return true;
  }
  if (scope.faction !== undefined && factionOf(item) !== scope.faction) return false;
  if (scope.unit !== undefined && unitOf(item) !== scope.unit) return false;
  if (scope.line !== undefined && lineOf(item) !== scope.line) return false;
  return true;
}

export function shippable(lib: Library, item: CatalogItem): boolean | undefined { return lib.sourceById.get(item.source)?.shippable; }

/** Every filter except the scope. */
export function passesFilters(lib: Library, item: CatalogItem, eff: Effective, f: Filter, tokens: readonly string[]): boolean {
  if (f.favorites && !eff.favorite) return false;
  if (f.changed && !eff.changed) return false;
  if (f.review !== undefined && !lib.requests.has(f.review, item.id)) return false;
  if (f.unreviewed && lib.reviewed(item, eff)) return false;
  if (f.sam.length && !f.sam.includes(eff.rating ?? 0)) return false;
  if (f.claude.length && !f.claude.includes(item.ai?.rating ?? 0)) return false;
  if (f.sources.length && !f.sources.includes(item.source)) return false;
  if (f.licence !== 'any') {
    const ok = shippable(lib, item) === true;
    if (f.licence === 'shippable' ? !ok : ok) return false;
  }
  if (tokens.length) {
    const hay = eff.changed ? `${lib.haystack(item.id)} ${lib.categoryLabel(eff.category, eff.subcategory).toLowerCase()}` : lib.haystack(item.id);
    for (const t of tokens) if (!hay.includes(t)) return false;
  }
  return true;
}

export const searchTokens = (search: string): string[] => search.toLowerCase().split(/\s+/).filter(Boolean);

export function filterItems(lib: Library, review: ReviewDoc, f: Filter): CatalogItem[] {
  const tokens = searchTokens(f.search);
  const out: CatalogItem[] = [];
  for (const item of lib.catalog.items) {
    const eff = lib.effective(item, review.items[item.id]);
    if (inScope(lib, item, eff, f.scope) && passesFilters(lib, item, eff, f, tokens)) out.push(item);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Sorting

export type SortKey = 'catalog' | 'name' | 'claude' | 'sam' | 'duration' | 'loudness' | 'category' | 'source';
export interface Sort { key: SortKey; dir: 1 | -1 }

/**
 * Stable; items missing the sort value go last in either direction; ties keep catalogue order. With `rank` (the order of a review
 * group) the "catalogue" order and the ties follow the group instead.
 */
export function sortItems(lib: Library, review: ReviewDoc, items: readonly CatalogItem[], sort: Sort, rank?: ReadonlyMap<string, number>): CatalogItem[] {
  const pos = (it: CatalogItem): number => rank?.get(it.id) ?? it.index;
  if (sort.key === 'catalog') {
    const base = rank ? items.slice().sort((a, b) => pos(a) - pos(b)) : items.slice();
    return sort.dir === 1 ? base : base.reverse();
  }
  const val = (it: CatalogItem): number | string | undefined => {
    switch (sort.key) {
      case 'name': return lib.title(it).toLowerCase();
      case 'claude': return it.ai?.rating;
      case 'sam': return review.items[it.id]?.rating;
      case 'duration': return it.duration;
      case 'loudness': return it.loudnessDb;
      case 'category': { const e = lib.effective(it, review.items[it.id]); return lib.categoryLabel(e.category, e.subcategory).toLowerCase(); }
      case 'source': return (lib.sourceById.get(it.source)?.name ?? it.source).toLowerCase();
    }
  };
  const keyed = items.map((it) => ({ it, v: val(it) }));
  keyed.sort((a, b) => {
    if (a.v === undefined && b.v === undefined) return pos(a.it) - pos(b.it);
    if (a.v === undefined) return 1;
    if (b.v === undefined) return -1;
    const c = typeof a.v === 'string' ? a.v.localeCompare(b.v as string) : (a.v as number) - (b.v as number);
    return c !== 0 ? c * sort.dir : pos(a.it) - pos(b.it);
  });
  return keyed.map((k) => k.it);
}

/** The rows of the table: the filtered items, sorted; inside a review view the "catalogue" order is the group's own. */
export function listItems(lib: Library, review: ReviewDoc, f: Filter, sort: Sort): CatalogItem[] {
  return sortItems(lib, review, filterItems(lib, review, f), sort, f.review !== undefined ? lib.requests.rank(f.review) : undefined);
}

/** How many sounds of a review view (a group or ALL_REQUESTS) solar.io has reviewed. */
export function reviewProgress(lib: Library, review: ReviewDoc, sel: string): { reviewed: number; total: number } {
  let reviewed = 0;
  const ids = sel === ALL_REQUESTS ? lib.requests.ids : lib.requests.group(sel)?.items.map((x) => x.id) ?? [];
  for (const id of ids) {
    const item = lib.byId.get(id);
    if (item && lib.reviewed(item, lib.effective(item, review.items[id]))) reviewed++;
  }
  return { reviewed, total: ids.length };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Counts for the sidebar tree and the chips

export interface TreeCounts {
  all: number;
  kind: Record<Kind, number>;
  category: Map<string, number>;
  subcategory: Map<string, number>; // `${category}/${subcategory}`
  faction: Map<string, number>;
  unit: Map<string, number>; // `${faction}/${unit}`
  line: Map<string, number>; // line within the current voice scope is counted separately (chipCounts)
  rated: number;
  favorites: number;
  changed: number;
}

const bump = (m: Map<string, number>, k: string): void => { m.set(k, (m.get(k) ?? 0) + 1); };

export function treeCounts(lib: Library, review: ReviewDoc): TreeCounts {
  const t: TreeCounts = { all: 0, kind: { voice: 0, sfx: 0 }, category: new Map(), subcategory: new Map(), faction: new Map(), unit: new Map(), line: new Map(), rated: 0, favorites: 0, changed: 0 };
  for (const item of lib.catalog.items) {
    const e = lib.effective(item, review.items[item.id]);
    t.all++;
    t.kind[e.kind]++;
    bump(t.category, e.category);
    if (e.subcategory) bump(t.subcategory, `${e.category}/${e.subcategory}`);
    if (e.kind === 'voice') {
      bump(t.faction, factionOf(item));
      bump(t.unit, `${factionOf(item)}/${unitOf(item)}`);
      bump(t.line, lineOf(item));
    }
    if (e.rating !== undefined) t.rated++;
    if (e.favorite) t.favorites++;
    if (e.changed) t.changed++;
  }
  return t;
}

export interface Chip { id: string; label: string; count: number; active: boolean }

/** The refinements one level below the current scope, counted over the other filters: subcategories in a category, categories
 *  across sound effects, line types (select, move, attack...) for voices, and Voice / Sound effects at the top. */
export function chips(lib: Library, review: ReviewDoc, f: Filter): { level: 'kind' | 'category' | 'subcategory' | 'line'; chips: Chip[] } {
  const s = f.scope;
  const tokens = searchTokens(f.search);
  const counts = new Map<string, number>();
  let level: 'kind' | 'category' | 'subcategory' | 'line';
  let parent: Scope;
  if (s.kind === 'all') { level = 'kind'; parent = { kind: 'all' }; }
  else if (s.kind === 'voice') { level = 'line'; parent = { kind: 'voice', faction: s.faction, unit: s.unit }; }
  else if (s.category === undefined) { level = 'category'; parent = { kind: 'sfx' }; }
  else { level = 'subcategory'; parent = { kind: 'sfx', category: s.category }; }
  for (const item of lib.catalog.items) {
    const e = lib.effective(item, review.items[item.id]);
    if (!inScope(lib, item, e, parent) || !passesFilters(lib, item, e, f, tokens)) continue;
    const k = level === 'kind' ? e.kind : level === 'line' ? lineOf(item) : level === 'category' ? e.category : e.subcategory ?? '';
    if (k !== '') bump(counts, k);
  }
  const out: Chip[] = [];
  if (level === 'kind') {
    for (const k of ['voice', 'sfx'] as const) out.push({ id: k, label: k === 'voice' ? 'Voice' : 'Sound effects', count: counts.get(k) ?? 0, active: false });
  } else if (level === 'category') {
    for (const c of lib.catalog.categories) if (c.kind === 'sfx' && counts.has(c.id)) out.push({ id: c.id, label: c.label, count: counts.get(c.id)!, active: false });
  } else if (level === 'subcategory') {
    const cat = lib.catById.get(s.category!);
    for (const sub of cat?.subcategories ?? []) if (counts.has(sub.id)) out.push({ id: sub.id, label: sub.label, count: counts.get(sub.id)!, active: s.subcategory === sub.id });
  } else {
    const order = ['select', 'move', 'attack', 'create'];
    const keys = [...counts.keys()].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b));
    for (const k of keys) out.push({ id: k, label: labelFromId(k), count: counts.get(k)!, active: s.line === k });
  }
  return { level, chips: out };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Triage

export interface Triage {
  /** unrated items of the current filter in the current order; items skipped this session go to the end */
  queue: CatalogItem[];
  /** sounds done: rated, or in a review view reviewed (rated, favourited or noted) */
  rated: number;
  total: number;
  /** the queue walks a review view's not-yet-reviewed sounds in the group's order */
  reviewing: boolean;
}

/**
 * The triage queue for a filter. Progress is counted over the filter WITHOUT its solar.io-rating and Not-yet-reviewed parts, so rating
 * an item moves the progress forward instead of shrinking the total. In a review view an item is done when it is reviewed.
 */
export function triage(lib: Library, review: ReviewDoc, f: Filter, sort: Sort, skipped: ReadonlySet<string>): Triage {
  const reviewing = f.review !== undefined;
  const base = listItems(lib, review, { ...f, sam: [], unreviewed: false }, sort);
  const fresh: CatalogItem[] = [];
  const later: CatalogItem[] = [];
  let rated = 0;
  for (const it of base) {
    if (reviewing ? lib.reviewed(it, lib.effective(it, review.items[it.id])) : review.items[it.id]?.rating !== undefined) { rated++; continue; }
    (skipped.has(it.id) ? later : fresh).push(it);
  }
  return { queue: fresh.concat(later), rated, total: base.length, reviewing };
}

/** The item to show after `id` leaves or is skipped in `queue` (the queue as it was before the change). */
export function nextAfter(queue: readonly CatalogItem[], id: string | undefined): CatalogItem | undefined {
  if (queue.length === 0) return undefined;
  const i = id === undefined ? -1 : queue.findIndex((q) => q.id === id);
  if (i < 0) return queue[0];
  return queue[i + 1] ?? (queue.length > 1 ? queue[0] : undefined);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Edits

/** Moving an item back to its catalogue category clears solar.io's override instead of storing a copy of it. */
export function categoryPatch(item: CatalogItem, category: string, subcategory: string | undefined): ReviewPatch {
  if (category === item.category && (subcategory ?? '') === (item.subcategory ?? '')) return { category: null, subcategory: null };
  return { category, subcategory: subcategory ?? null };
}

/** solar.io's rating click: the same value again clears it. */
export function ratingPatch(current: number | undefined, clicked: number): ReviewPatch {
  return { rating: current === clicked ? null : clicked };
}

/** The catalogue with solar.io's review merged in, for the Export button. */
export function mergedExport(lib: Library, review: ReviewDoc, now: string): unknown {
  return {
    format: EXPORT_FORMAT,
    exported: now,
    catalogFormat: lib.catalog.format,
    catalogGenerated: lib.catalog.generated ?? null,
    sources: lib.catalog.sources,
    categories: lib.catalog.categories,
    items: lib.catalog.items.map((it) => {
      const entry = review.items[it.id];
      const e = lib.effective(it, entry);
      const { name: _n, index: _i, ...rest } = it;
      return {
        ...rest,
        category: e.category,
        subcategory: e.subcategory ?? null,
        catalogCategory: it.category,
        catalogSubcategory: it.subcategory ?? null,
        sam: { rating: e.rating ?? null, favorite: e.favorite, note: e.note ?? null, recategorised: e.changed, updated: entry?.updated ?? null },
      };
    }),
  };
}

export const fmtCount = (n: number): string => n.toLocaleString('en-US');
export const fmtDuration = (s: number | undefined): string => (s === undefined ? '' : s < 10 ? s.toFixed(2) : s < 60 ? s.toFixed(1) : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
export const fmtDb = (d: number | undefined): string => (d === undefined ? '' : d.toFixed(1));
