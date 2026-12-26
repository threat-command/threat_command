// How a save list is shown (docs/plans/save-load.md section 8, stage 3): the saves sorted, searched and grouped, for the 2050 save screen and the plain dialog. Pure: no storage,
// no DOM. Every list is already one game's (`SaveService.list` passes the page's game), so the groups are kinds of save, not games:
//
//   saves      the player's own: manual saves, the quicksave, the graphics recovery save
//   autosaves  the rotating autosave slots (`<game>-autosave-<n>`), a history of the last AUTOSAVE_SLOTS
//   test       the test saves the build carries (`test:` ids, docs/qa/test-saves.md)

export type SaveGroup = 'saves' | 'autosaves' | 'test';
export type SaveFilter = 'all' | SaveGroup;
export type SaveSort = 'newest' | 'oldest' | 'name' | 'gametime';

export const SAVE_GROUPS: readonly SaveGroup[] = ['saves', 'autosaves', 'test'];
export const SAVE_SORTS: readonly SaveSort[] = ['newest', 'oldest', 'name', 'gametime'];

/** What a list row needs (a `SaveEntry`, or the `.wnd` screens' lighter rows). */
type Listed = { readonly id: string; readonly kind: string; readonly title: string; readonly tick: number; readonly savedAt: string; readonly map: { readonly label: string } };

const AUTOSAVE_SLOT = /-autosave-\d+$/;
/** testSaves.ts `TEST_PREFIX`, not imported: that module carries the test saves' file URLs, which the plain dialog's game has no use for. */
const TEST_PREFIX = 'test:';

export function groupOf(e: { readonly id: string; readonly kind: string }): SaveGroup {
  if (e.id.startsWith(TEST_PREFIX)) return 'test';
  return e.kind === 'autosave' && AUTOSAVE_SLOT.test(e.id) ? 'autosaves' : 'saves';
}

/** Lower case, accents dropped: "Café" finds "cafe". */
const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Whether every word of `query` is in the save's title, its map, or `extra` (its sides' names, its kind). An empty query matches everything. */
export function matches(e: Listed, query: string, extra: readonly string[] = []): boolean {
  const words = fold(query).split(/\s+/).filter((w) => w !== '');
  if (words.length === 0) return true;
  const hay = fold([e.title, e.map.label, ...extra].join(' '));
  return words.every((w) => hay.includes(w));
}

const byNewest = (a: Listed, b: Listed): number => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const names = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function compareSaves(sort: SaveSort): (a: Listed, b: Listed) => number {
  switch (sort) {
    case 'newest': return byNewest;
    case 'oldest': return (a, b) => -byNewest(a, b);
    case 'name': return (a, b) => names.compare(a.title, b.title) || byNewest(a, b);
    case 'gametime': return (a, b) => b.tick - a.tick || byNewest(a, b);
  }
}

export interface Arranged<T> {
  /** The groups to show, in order (saves, autosaves, test), each sorted; empty groups left out. */
  groups: { group: SaveGroup; entries: T[] }[];
  /** How many saves the search leaves in each group, and in all (the filter's counts). */
  counts: Record<SaveFilter, number>;
  /** How many saves there are in each group before the search: which filters are worth offering. */
  totals: Record<SaveFilter, number>;
}

/** The list as shown: searched, counted, filtered to one group (or all), grouped and sorted. */
export function arrangeSaves<T extends Listed>(entries: readonly T[], o: { sort: SaveSort; filter: SaveFilter; query: string; words?: (e: T) => readonly string[] }): Arranged<T> {
  const counts: Record<SaveFilter, number> = { all: 0, saves: 0, autosaves: 0, test: 0 };
  const totals: Record<SaveFilter, number> = { all: 0, saves: 0, autosaves: 0, test: 0 };
  const by = new Map<SaveGroup, T[]>(SAVE_GROUPS.map((g) => [g, []]));
  for (const e of entries) {
    const g = groupOf(e);
    totals[g]++;
    totals.all++;
    if (!matches(e, o.query, o.words?.(e) ?? [])) continue;
    counts[g]++;
    counts.all++;
    if (o.filter === 'all' || o.filter === g) (by.get(g) as T[]).push(e);
  }
  const cmp = compareSaves(o.sort);
  const groups = SAVE_GROUPS.map((group) => ({ group, entries: (by.get(group) as T[]).sort(cmp) })).filter((g) => g.entries.length > 0);
  return { groups, counts, totals };
}

/** The newest autosave's id (the history's "Latest"), or null. */
export function latestAutosave(entries: readonly Listed[]): string | null {
  let best: Listed | null = null;
  for (const e of entries) if (groupOf(e) === 'autosaves' && (best === null || byNewest(e, best) < 0)) best = e;
  return best?.id ?? null;
}
