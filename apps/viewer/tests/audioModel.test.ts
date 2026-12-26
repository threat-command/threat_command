// The Audio Library's data model (apps/viewer/src/audio/model.ts, review.ts): reading a catalogue tolerantly, solar.io's review over it,
// filtering, sorting, counting and the triage queue. Mutation caught (see the commit): triage progress counted over the filter
// WITH its solar.io-rating part -> "progress counts the filter without its solar.io-rating part".
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ALL_REQUESTS, Library, categoryPatch, chips, emptyFilter, filterItems, isReviewed, listItems, mergedExport, nextAfter, normaliseCatalog,
  normaliseRequests, ratingPatch, reviewProgress, sortItems, treeCounts, triage,
} from '../src/audio/model';
import type { Filter } from '../src/audio/model';
import { emptyReview, mergeEntry, restorePatch, validatePatch } from '../src/audio/review';
import type { ReviewDoc } from '../src/audio/review';
import { makeCatalog } from './fixtures/audioLibraryFixture';

const RAW = {
  format: 'gen.audio-library/1',
  sources: [
    { id: 'kenney', name: 'Kenney Sci-fi', licence: 'CC0', shippable: true },
    { id: 'sonniss', name: 'Sonniss GDC', licence: 'Sonniss GDC licence', shippable: false },
    { id: 'voices', name: '2050 voices', licence: 'Fish Audio terms', shippable: false },
  ],
  categories: [
    { id: 'weapon-energy', label: 'Weapons · Energy', kind: 'sfx', subcategories: [{ id: 'laser', label: 'Laser' }, { id: 'plasma', label: 'Plasma' }] },
    { id: 'weapon-gun', label: 'Weapons · Gun', kind: 'sfx', subcategories: [{ id: 'rifle', label: 'Rifle' }] },
    { id: 'voice-unit', label: 'Unit voices', kind: 'voice', subcategories: [] },
  ],
  items: [
    { id: 'kenney/laserLarge_000', source: 'kenney', path: 'kenney/Audio/laserLarge_000.ogg', kind: 'sfx', category: 'weapon-energy', subcategory: 'laser', tags: ['laser', 'short'], duration: 0.61, loudnessDb: -18.4, ai: { rating: 4, reason: 'clean' } },
    { id: 'kenney/laserSmall_001', source: 'kenney', path: 'kenney/Audio/laserSmall_001.ogg', kind: 'sfx', category: 'weapon-energy', subcategory: 'laser', tags: ['laser'], duration: 0.3, loudnessDb: -12, ai: { rating: 2 } },
    { id: 'sonniss/rifle_01', source: 'sonniss', path: 'sonniss/Rifle 01.wav', category: 'weapon-gun', subcategory: 'rifle', tags: ['rifle'], duration: 0.9, ai: { rating: 5 } },
    { id: 'kenney/plasma_000', source: 'kenney', path: 'kenney/Audio/plasma_000.ogg', category: 'weapon-energy', subcategory: 'plasma', duration: 1.4 },
    { id: 'voices/WardenVoiceSelect_1', source: 'voices', path: 'voices/WardenVoiceSelect_1.wav', kind: 'voice', category: 'voice-unit', voice: { faction: 'Argent', unit: 'Warden', line: 'select', text: "Frame's warm. Go ahead.", take: 1 }, ai: { rating: 3 } },
    { id: 'voices/BreakerVoiceAttack_2', source: 'voices', path: 'voices/BreakerVoiceAttack_2.wav', category: 'voice-unit', voice: { faction: 'Kiln', unit: 'Breaker', line: 'attack', text: 'Shaped charge, away.' } },
    { id: 'voices/WardenVoiceMove_1', source: 'voices', path: 'voices/WardenVoiceMove_1.wav', category: 'voice-unit', voice: { faction: 'Argent', unit: 'Warden', line: 'move', text: 'Plotting the path.' }, ai: { rating: 9 } },
    // tolerated problems: no path, a duplicate id, an unknown category, junk waveform values
    { id: 'broken/no-path', source: 'kenney' },
    { id: 'kenney/laserLarge_000', source: 'kenney', path: 'dupe.ogg' },
    { id: 'misc/whoosh', path: 'misc/whoosh.flac', category: 'ambience', subcategory: 'wind', waveform: [2, -1, 'x', 0.5] },
  ],
};

const lib = (): Library => new Library(normaliseCatalog(RAW).catalog);
const review = (items: ReviewDoc['items'] = {}): ReviewDoc => ({ ...emptyReview(), items: { ...items } });
const ids = (xs: { id: string }[]): string[] => xs.map((x) => x.id);
const f = (over: Partial<Filter>): Filter => ({ ...emptyFilter(), ...over });
const at = '2026-10-22T00:00:00.000Z';

describe('normaliseCatalog', () => {
  it('keeps what it can and says what it skipped', () => {
    const { catalog, warnings } = normaliseCatalog(RAW);
    expect(catalog.items).toHaveLength(8);
    expect(warnings.join(' ')).toMatch(/1 item without an id or path/);
    expect(warnings.join(' ')).toMatch(/1 duplicate id/);
    expect(catalog.items.find((i) => i.id === 'kenney/laserLarge_000')!.path).toBe('kenney/Audio/laserLarge_000.ogg');
    // kind from the voice block, name from the file, a category nobody declared, a source nobody declared
    expect(catalog.items.find((i) => i.id === 'voices/BreakerVoiceAttack_2')!.kind).toBe('voice');
    expect(catalog.items.find((i) => i.id === 'sonniss/rifle_01')!.name).toBe('Rifle 01');
    expect(catalog.categories.find((c) => c.id === 'ambience')).toMatchObject({ label: 'Ambience', kind: 'sfx', subcategories: [{ id: 'wind', label: 'Wind' }] });
    expect(catalog.sources.find((s) => s.id === 'unknown')).toBeDefined();
    expect(catalog.items.find((i) => i.id === 'misc/whoosh')!.waveform).toEqual([1, 0, 0, 0.5]);
    // a Claude rating outside 1-5 is no rating
    expect(catalog.items.find((i) => i.id === 'voices/WardenVoiceMove_1')!.ai!.rating).toBeUndefined();
  });

  it('reads an empty or foreign document without throwing', () => {
    expect(normaliseCatalog(null).catalog.items).toEqual([]);
    expect(normaliseCatalog({ items: 'nope' }).catalog.items).toEqual([]);
  });
});

describe('review merge', () => {
  it('merges, clears with null, and drops an empty entry', () => {
    const a = mergeEntry(undefined, { rating: 4, favorite: true }, at)!;
    expect(a).toEqual({ rating: 4, favorite: true, updated: at });
    expect(mergeEntry(a, { rating: null }, at)).toEqual({ favorite: true, updated: at });
    expect(mergeEntry(a, { favorite: false, rating: null }, at)).toBeUndefined();
    expect(mergeEntry(a, { note: '' }, at)).toEqual({ rating: 4, favorite: true, updated: at });
  });

  it('validates patches strictly', () => {
    expect(validatePatch({ rating: 3, favorite: null })).toEqual({ patch: { rating: 3, favorite: null } });
    for (const bad of [{ rating: 0 }, { rating: 6 }, { rating: '3' }, { favorite: 'yes' }, { category: 'Weapons Gun' }, { note: 5 }, { what: 1 }, {}, [], null]) {
      expect('error' in validatePatch(bad), JSON.stringify(bad)).toBe(true);
    }
  });

  it('restorePatch puts an entry back exactly', () => {
    const before = { rating: 2, category: 'weapon-gun', updated: at };
    const after = mergeEntry(before, { rating: 5, favorite: true, subcategory: 'rifle' }, at);
    expect(mergeEntry(after, restorePatch(before), at)).toEqual(before);
    expect(mergeEntry(after, restorePatch(undefined), at)).toBeUndefined();
  });
});

describe('filtering', () => {
  it('scopes by kind, category and subcategory, following solar.io\'s moves', () => {
    const l = lib();
    expect(ids(filterItems(l, review(), f({ scope: { kind: 'sfx', category: 'weapon-energy', subcategory: 'laser' } })))).toEqual(['kenney/laserLarge_000', 'kenney/laserSmall_001']);
    // solar.io moves the rifle to Energy › Plasma: it leaves Gun and joins Plasma
    const r = review({ 'sonniss/rifle_01': { category: 'weapon-energy', subcategory: 'plasma', updated: at } });
    expect(ids(filterItems(l, r, f({ scope: { kind: 'sfx', category: 'weapon-gun' } })))).toEqual([]);
    expect(ids(filterItems(l, r, f({ scope: { kind: 'sfx', category: 'weapon-energy', subcategory: 'plasma' } })))).toEqual(['sonniss/rifle_01', 'kenney/plasma_000']);
    expect(ids(filterItems(l, r, f({ changed: true })))).toEqual(['sonniss/rifle_01']);
  });

  it('scopes voices by faction, unit and line', () => {
    const l = lib();
    expect(filterItems(l, review(), f({ scope: { kind: 'voice' } }))).toHaveLength(3);
    expect(ids(filterItems(l, review(), f({ scope: { kind: 'voice', faction: 'Argent', unit: 'Warden', line: 'move' } })))).toEqual(['voices/WardenVoiceMove_1']);
    expect(ids(filterItems(l, review(), f({ scope: { kind: 'voice', faction: 'Kiln' } })))).toEqual(['voices/BreakerVoiceAttack_2']);
  });

  it('filters by solar.io\'s rating (0 is unrated), Claude\'s, favourites, licence and source', () => {
    const l = lib();
    const r = review({ 'kenney/laserLarge_000': { rating: 5, favorite: true, updated: at }, 'sonniss/rifle_01': { rating: 2, updated: at } });
    expect(filterItems(l, r, f({ sam: [0] }))).toHaveLength(6);
    expect(ids(filterItems(l, r, f({ sam: [5, 2] })))).toEqual(['kenney/laserLarge_000', 'sonniss/rifle_01']);
    expect(ids(filterItems(l, r, f({ claude: [5] })))).toEqual(['sonniss/rifle_01']);
    expect(filterItems(l, r, f({ claude: [0] }))).toHaveLength(4);
    expect(ids(filterItems(l, r, f({ favorites: true })))).toEqual(['kenney/laserLarge_000']);
    expect(filterItems(l, r, f({ licence: 'shippable' })).every((i) => i.source === 'kenney')).toBe(true);
    expect(filterItems(l, r, f({ licence: 'restricted' }))).toHaveLength(5); // sonniss, voices, and the source nobody declared
    expect(ids(filterItems(l, r, f({ sources: ['sonniss'] })))).toEqual(['sonniss/rifle_01']);
  });

  it('searches names, tags and voice lines, every word must match', () => {
    const l = lib();
    expect(ids(filterItems(l, review(), f({ search: 'laser short' })))).toEqual(['kenney/laserLarge_000']);
    expect(ids(filterItems(l, review(), f({ search: 'GO AHEAD' })))).toEqual(['voices/WardenVoiceSelect_1']);
    expect(ids(filterItems(l, review(), f({ search: 'warden move' })))).toEqual(['voices/WardenVoiceMove_1']);
    expect(filterItems(l, review(), f({ search: 'laser nothing' }))).toEqual([]);
  });
});

describe('sorting and counts', () => {
  it('sorts with missing values last in either direction, ties in catalogue order', () => {
    const l = lib();
    const all = filterItems(l, review(), emptyFilter());
    const desc = ids(sortItems(l, review(), all, { key: 'claude', dir: -1 }));
    expect(desc.slice(0, 4)).toEqual(['sonniss/rifle_01', 'kenney/laserLarge_000', 'voices/WardenVoiceSelect_1', 'kenney/laserSmall_001']);
    expect(desc.slice(4)).toEqual(['kenney/plasma_000', 'voices/BreakerVoiceAttack_2', 'voices/WardenVoiceMove_1', 'misc/whoosh']);
    const asc = ids(sortItems(l, review(), all, { key: 'claude', dir: 1 }));
    expect(asc.slice(0, 4)).toEqual(['kenney/laserSmall_001', 'voices/WardenVoiceSelect_1', 'kenney/laserLarge_000', 'sonniss/rifle_01']);
    expect(asc.slice(4)).toEqual(desc.slice(4));
    expect(ids(sortItems(l, review(), all, { key: 'loudness', dir: -1 })).slice(0, 2)).toEqual(['kenney/laserSmall_001', 'kenney/laserLarge_000']);
  });

  it('counts the tree and the chips one level below the scope', () => {
    const l = lib();
    const r = review({ 'kenney/laserLarge_000': { rating: 3, favorite: true, updated: at }, 'sonniss/rifle_01': { category: 'weapon-energy', subcategory: 'laser', updated: at } });
    const t = treeCounts(l, r);
    expect(t).toMatchObject({ all: 8, kind: { voice: 3, sfx: 5 }, rated: 1, favorites: 1, changed: 1 });
    expect(t.category.get('weapon-energy')).toBe(4);
    expect(t.subcategory.get('weapon-energy/laser')).toBe(3);
    expect(t.unit.get('Argent/Warden')).toBe(2);
    expect(chips(l, r, emptyFilter()).chips.map((c) => [c.id, c.count])).toEqual([['voice', 3], ['sfx', 5]]);
    expect(chips(l, r, f({ scope: { kind: 'sfx', category: 'weapon-energy' } })).chips.map((c) => [c.id, c.count])).toEqual([['laser', 3], ['plasma', 1]]);
    expect(chips(l, r, f({ scope: { kind: 'voice', faction: 'Argent' } })).chips.map((c) => [c.id, c.count])).toEqual([['select', 1], ['move', 1]]);
  });
});

describe('triage', () => {
  it('queues the unrated items of the filter in its order, skipped ones last', () => {
    const l = lib();
    const r = review({ 'kenney/laserSmall_001': { rating: 2, updated: at } });
    const filter = f({ scope: { kind: 'sfx', category: 'weapon-energy' } });
    const t = triage(l, r, filter, { key: 'catalog', dir: 1 }, new Set(['kenney/laserLarge_000']));
    expect(ids(t.queue)).toEqual(['kenney/plasma_000', 'kenney/laserLarge_000']);
    expect([t.rated, t.total]).toEqual([1, 3]);
  });

  it('progress counts the filter without its solar.io-rating part', () => {
    const l = lib();
    const r = review({ 'kenney/laserSmall_001': { rating: 2, updated: at }, 'kenney/laserLarge_000': { rating: 4, updated: at } });
    // the "Unrated" toggle is on: progress still says 2 of 3, not 0 of 1
    const t = triage(l, r, f({ scope: { kind: 'sfx', category: 'weapon-energy' }, sam: [0] }), { key: 'catalog', dir: 1 }, new Set());
    expect([t.rated, t.total]).toEqual([2, 3]);
    expect(ids(t.queue)).toEqual(['kenney/plasma_000']);
  });

  it('moves to the item after the current one, wrapping, and stops when the queue is empty', () => {
    const q = [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as Parameters<typeof nextAfter>[0];
    expect(nextAfter(q, 'a')?.id).toBe('b');
    expect(nextAfter(q, 'c')?.id).toBe('a');
    expect(nextAfter(q, 'zzz')?.id).toBe('a');
    expect(nextAfter([q[0]!], 'a')).toBeUndefined();
    expect(nextAfter([], 'a')).toBeUndefined();
  });
});

describe('edits', () => {
  it('a click on the current rating clears it', () => {
    expect(ratingPatch(undefined, 4)).toEqual({ rating: 4 });
    expect(ratingPatch(4, 4)).toEqual({ rating: null });
    expect(ratingPatch(4, 2)).toEqual({ rating: 2 });
  });

  it('moving back to the catalogue category clears the override', () => {
    const item = lib().byId.get('kenney/laserLarge_000')!;
    expect(categoryPatch(item, 'weapon-energy', 'laser')).toEqual({ category: null, subcategory: null });
    expect(categoryPatch(item, 'weapon-energy', 'plasma')).toEqual({ category: 'weapon-energy', subcategory: 'plasma' });
    expect(categoryPatch(item, 'weapon-gun', undefined)).toEqual({ category: 'weapon-gun', subcategory: null });
  });

  it('exports the catalogue with solar.io\'s review merged in', () => {
    const l = lib();
    const r = review({ 'sonniss/rifle_01': { rating: 4, favorite: true, category: 'weapon-energy', subcategory: 'plasma', note: 'keep', updated: at } });
    const out = mergedExport(l, r, at) as { format: string; items: Array<Record<string, unknown>> };
    expect(out.format).toBe('gen.audio-library-reviewed/1');
    expect(out.items).toHaveLength(8);
    const rifle = out.items.find((i) => i.id === 'sonniss/rifle_01')!;
    expect(rifle).toMatchObject({ category: 'weapon-energy', subcategory: 'plasma', catalogCategory: 'weapon-gun', catalogSubcategory: 'rifle', sam: { rating: 4, favorite: true, note: 'keep', recategorised: true } });
    expect(rifle.name).toBeUndefined();
  });
});

describe('scale', () => {
  it('filters, sorts and builds the triage queue of 3,000 items quickly', () => {
    const { catalog } = makeCatalog(3000);
    const l = new Library(normaliseCatalog(catalog).catalog);
    expect(l.catalog.items).toHaveLength(3000);
    const t0 = performance.now();
    const rows = sortItems(l, review(), filterItems(l, review(), f({ search: 'laser' })), { key: 'claude', dir: -1 });
    const t = triage(l, review(), emptyFilter(), { key: 'catalog', dir: 1 }, new Set());
    treeCounts(l, review());
    const ms = performance.now() - t0;
    expect(rows.length).toBeGreaterThan(0);
    expect(t.queue).toHaveLength(3000);
    expect(ms).toBeLessThan(400);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// For review: the audio agent's requests
// Mutations caught (each shown failing, see the commit message): `isReviewed` ignoring notes -> "defines reviewed once";
// `sortItems` ignoring the group rank -> "keeps the group's order"; the review test dropped from `passesFilters` -> "shows only
// the requested sounds"; unknown ids not counted -> "skips unknown ids and counts them"; the review triage queue using ratings
// only -> "walks the not-yet-reviewed sounds in group order".
const REQ = {
  format: 'gen.audio-review-requests/1',
  updated: '2026-10-25',
  groups: [
    { id: 'g-rifle', title: 'Rifles and plasma', note: 'Real or toy?', items: [{ id: 'kenney/plasma_000', note: 'plasma' }, { id: 'sonniss/rifle_01', note: 'rifle' }, { id: 'nope/ghost' }, { id: 'kenney/plasma_000', note: 'repeat' }] },
    { id: 'g-voice', title: 'Wardens', items: [{ id: 'voices/WardenVoiceMove_1' }, { id: 'kenney/plasma_000', note: 'also here' }, { id: 'voices/WardenVoiceSelect_1' }] },
    { id: 'g-nothing', title: 'Nothing known', items: [{ id: 'x/y' }] },
    { title: 'no id', items: [{ id: 'kenney/laserLarge_000' }] },
    { id: 'g-voice', title: 'repeated id', items: [{ id: 'kenney/laserLarge_000' }] },
  ],
};
const PLASMA = 'kenney/plasma_000';
const RIFLE = 'sonniss/rifle_01';
const MOVE = 'voices/WardenVoiceMove_1';
const SELECT = 'voices/WardenVoiceSelect_1';
const withReq = (): Library => { const l = lib(); l.loadRequests(REQ); return l; };
/** plasma rated, the rifle favourited, the move line noted: three of the four requested sounds reviewed */
const reviewed3 = (): ReviewDoc => review({ [PLASMA]: { rating: 3, updated: at }, [RIFLE]: { favorite: true, updated: at }, [MOVE]: { note: 'too flat', updated: at } });

describe('review requests: reading', () => {
  it('keeps what it can: group order, titles, notes, a repeated sound in one group keeps its first place', () => {
    const base = lib();
    const { requests, warnings } = normaliseRequests(REQ, (id) => base.byId.has(id));
    expect(requests.groups.map((g) => g.id)).toEqual(['g-rifle', 'g-voice']);
    expect(requests.groups[0]).toMatchObject({ title: 'Rifles and plasma', note: 'Real or toy?' });
    expect(requests.groups[0]!.items).toEqual([{ id: PLASMA, note: 'plasma' }, { id: RIFLE, note: 'rifle' }]);
    expect(requests.groups[1]!.note).toBeUndefined();
    expect(requests.updated).toBe('2026-10-25');
    expect(requests.ids).toEqual([PLASMA, RIFLE, MOVE, SELECT]);
    // a group with no id, a repeated id, or nothing known is skipped, and said so
    expect(warnings.join(' ')).toMatch(/3 review groups without an id, with a repeated id or without a known sound were skipped/);
  });

  it('skips unknown ids and counts them', () => {
    const l = lib();
    const warnings = l.loadRequests(REQ);
    expect(l.requests.unknown).toBe(2); // nope/ghost and x/y
    expect(warnings.join(' ')).toMatch(/2 requested sounds are not in the catalogue and were skipped/);
    expect(l.requests.ids).not.toContain('nope/ghost');
    expect(l.requests.ids).not.toContain('x/y');
    expect(normaliseRequests({ groups: [{ id: 'a', items: [{ id: 'q' }, { id: PLASMA }] }] }, (id) => id === PLASMA).warnings.join(' ')).toMatch(/1 requested sound is not in the catalogue and was skipped/);
  });

  it('reads an empty, foreign or odd document without throwing, and warns about another format', () => {
    for (const raw of [null, 'text', 5, [], {}, { groups: 'x' }, { groups: [null, 3, { id: 'a' }, { id: 'b', items: 'x' }] }]) {
      const { requests } = normaliseRequests(raw, () => true);
      expect(requests.groups, JSON.stringify(raw)).toEqual([]);
    }
    expect(normaliseRequests({ format: 'something/9', groups: [] }, () => true).warnings.join(' ')).toMatch(/something\/9/);
    expect(normaliseRequests({ format: 'gen.audio-review-requests/1', groups: [] }, () => true).warnings).toEqual([]);
    // a group without a title is named after its id
    expect(normaliseRequests({ groups: [{ id: 'fast-rockets', items: [{ id: 'a' }] }] }, () => true).requests.groups[0]!.title).toBe('Fast Rockets');
  });

  it('a sound can be in several groups, each with its own note', () => {
    const l = withReq();
    expect(l.requests.groupsOf(PLASMA).map((g) => g.id)).toEqual(['g-rifle', 'g-voice']);
    expect(l.requests.groupsOf(PLASMA, 'g-voice').map((g) => g.id)).toEqual(['g-voice', 'g-rifle']);
    expect(l.requests.note('g-rifle', PLASMA)).toBe('plasma');
    expect(l.requests.note('g-voice', PLASMA)).toBe('also here');
    expect(l.requests.notesFor('g-voice', PLASMA)).toBe('also here');
    expect(l.requests.notesFor(ALL_REQUESTS, PLASMA)).toBe('Rifles and plasma: plasma · Wardens: also here');
    expect(l.requests.notesFor(ALL_REQUESTS, RIFLE)).toBe('rifle');
    expect(l.requests.notesFor('g-voice', SELECT)).toBe('');
    expect(l.requests.notesFor('g-rifle', MOVE)).toBe('');
  });

  it('knows which selections exist', () => {
    const l = withReq();
    expect(l.requests.valid(ALL_REQUESTS)).toBe(true);
    expect(l.requests.valid('g-voice')).toBe(true);
    expect(l.requests.valid('g-nothing')).toBe(false);
    expect(l.requests.valid(undefined)).toBe(false);
    expect(lib().requests.valid(ALL_REQUESTS)).toBe(false); // no requests loaded: no "All for review"
  });

  it('the committed demo requests only name sounds of the demo catalogue', () => {
    const cat = normaliseCatalog(JSON.parse(readFileSync(new URL('./fixtures/audio-library.json', import.meta.url), 'utf8'))).catalog;
    const known = new Set(cat.items.map((i) => i.id));
    const raw = JSON.parse(readFileSync(new URL('./fixtures/audio-review-requests.json', import.meta.url), 'utf8')) as unknown;
    const { requests, warnings } = normaliseRequests(raw, (id) => known.has(id));
    expect(warnings).toEqual([]);
    expect(requests.unknown).toBe(0);
    expect(requests.groups.length).toBeGreaterThanOrEqual(3);
    // one sound in two groups, so the demo shows both
    expect(requests.ids.length).toBeLessThan(requests.groups.reduce((n, g) => n + g.items.length, 0));
  });
});

describe('review requests: reviewed, progress and views', () => {
  it('defines reviewed once: a rating, a favourite or a note counts; a move or a blank note does not', () => {
    const l = withReq();
    const item = l.byId.get(PLASMA)!;
    const rev = (entry?: ReviewDoc['items'][string]): boolean => isReviewed(l.effective(item, entry));
    expect(rev(undefined)).toBe(false);
    expect(rev({ rating: 1, updated: at })).toBe(true);
    expect(rev({ favorite: true, updated: at })).toBe(true);
    expect(rev({ note: 'sounds like a kettle', updated: at })).toBe(true);
    expect(rev({ note: '   ', updated: at })).toBe(false);
    expect(rev({ category: 'weapon-gun', subcategory: 'rifle', updated: at })).toBe(false);
  });

  it('counts reviewed over a group and over all of them', () => {
    const l = withReq();
    expect(reviewProgress(l, review(), 'g-rifle')).toEqual({ reviewed: 0, total: 2 });
    expect(reviewProgress(l, reviewed3(), 'g-rifle')).toEqual({ reviewed: 2, total: 2 });
    expect(reviewProgress(l, reviewed3(), 'g-voice')).toEqual({ reviewed: 2, total: 3 });
    // plasma is in two groups but counts once in "All for review"
    expect(reviewProgress(l, reviewed3(), ALL_REQUESTS)).toEqual({ reviewed: 3, total: 4 });
    expect(reviewProgress(l, reviewed3(), 'no-such-group')).toEqual({ reviewed: 0, total: 0 });
  });

  it("keeps the group's order, not the catalogue's, by default and for ties", () => {
    const l = withReq();
    const sort = { key: 'catalog', dir: 1 } as const;
    // catalogue order is rifle(2), plasma(3), select(4), move(6): every group below differs from it
    expect(ids(listItems(l, review(), f({ review: 'g-rifle' }), sort))).toEqual([PLASMA, RIFLE]);
    expect(ids(listItems(l, review(), f({ review: 'g-voice' }), sort))).toEqual([MOVE, PLASMA, SELECT]);
    expect(ids(listItems(l, review(), f({ review: ALL_REQUESTS }), sort))).toEqual([PLASMA, RIFLE, MOVE, SELECT]);
    expect(ids(listItems(l, review(), f({ review: 'g-voice' }), { key: 'catalog', dir: -1 }))).toEqual([SELECT, PLASMA, MOVE]);
    // another sort: the rated one first, the rest (all missing the value) tie in group order
    const rated = review({ [SELECT]: { rating: 5, updated: at } });
    expect(ids(listItems(l, rated, f({ review: 'g-voice' }), { key: 'sam', dir: -1 }))).toEqual([SELECT, MOVE, PLASMA]);
    // outside a review view nothing changes
    expect(ids(listItems(l, review(), f({ scope: { kind: 'voice' } }), sort))).toEqual([SELECT, 'voices/BreakerVoiceAttack_2', MOVE]);
  });

  it('shows only the requested sounds, and combines with every other filter', () => {
    const l = withReq();
    const sort = { key: 'catalog', dir: 1 } as const;
    const rev = reviewed3();
    expect(ids(filterItems(l, rev, f({ review: 'no-such-group' })))).toEqual([]);
    expect(filterItems(l, rev, f({})).length).toBe(8); // no review filter: the whole library
    expect(ids(listItems(l, rev, f({ review: ALL_REQUESTS, unreviewed: true }), sort))).toEqual([SELECT]);
    expect(ids(listItems(l, rev, f({ review: ALL_REQUESTS, scope: { kind: 'voice' } }), sort))).toEqual([MOVE, SELECT]);
    expect(ids(listItems(l, rev, f({ review: 'g-rifle', sam: [3] }), sort))).toEqual([PLASMA]);
    expect(ids(listItems(l, rev, f({ review: ALL_REQUESTS, claude: [5] }), sort))).toEqual([RIFLE]);
    expect(ids(listItems(l, rev, f({ review: ALL_REQUESTS, favorites: true }), sort))).toEqual([RIFLE]);
    expect(ids(listItems(l, rev, f({ review: ALL_REQUESTS, search: 'warden', unreviewed: true }), sort))).toEqual([SELECT]);
    // Not yet reviewed outside a review view: rating, favourite and note all count as reviewed
    expect(ids(filterItems(l, rev, f({ unreviewed: true, scope: { kind: 'sfx', category: 'weapon-energy' } })))).toEqual(['kenney/laserLarge_000', 'kenney/laserSmall_001']);
    // the chips count what the review view holds
    const c = chips(l, rev, f({ review: ALL_REQUESTS }));
    expect(c.level).toBe('kind');
    expect(c.chips.map((x) => [x.id, x.count])).toEqual([['voice', 2], ['sfx', 2]]);
  });

  it('walks the not-yet-reviewed sounds in group order, skipped ones last', () => {
    const l = withReq();
    const sort = { key: 'catalog', dir: 1 } as const;
    const none = triage(l, review(), f({ review: 'g-voice' }), sort, new Set());
    expect(ids(none.queue)).toEqual([MOVE, PLASMA, SELECT]);
    expect(none).toMatchObject({ rated: 0, total: 3, reviewing: true });
    expect(ids(triage(l, review(), f({ review: 'g-voice' }), sort, new Set([MOVE])).queue)).toEqual([PLASMA, SELECT, MOVE]);
    // plasma rated and the move line noted: only the select line is left, and the progress says 2 of 3
    const t = triage(l, reviewed3(), f({ review: 'g-voice' }), sort, new Set());
    expect(ids(t.queue)).toEqual([SELECT]);
    expect(t).toMatchObject({ rated: 2, total: 3 });
    // a favourite alone finishes a sound in a review view
    expect(triage(l, reviewed3(), f({ review: 'g-rifle' }), sort, new Set()).queue).toEqual([]);
    // the Not-yet-reviewed switch does not shrink the total
    expect(triage(l, reviewed3(), f({ review: 'g-voice', unreviewed: true }), sort, new Set())).toMatchObject({ rated: 2, total: 3 });
    // outside a review view only a rating counts, as before
    const out = triage(l, reviewed3(), f({}), sort, new Set());
    expect(ids(out.queue)).toContain(RIFLE);
    expect(out.reviewing).toBe(false);
  });
});

describe('review requests: a re-request (`since`)', () => {
  // The sound behind an id was rebuilt: solar.io's older rating was of the old sound and must not count as reviewed again.
  const SINCE = '2026-10-26T00:00:00.000Z';
  const reReq = (): Library => {
    const l = lib();
    l.loadRequests({ groups: [{ id: 'redo', since: SINCE, items: [{ id: PLASMA }, { id: RIFLE }] }, { id: 'plain', items: [{ id: MOVE }] }] });
    return l;
  };
  const doc = (): ReviewDoc => review({
    [PLASMA]: { rating: 2, updated: '2026-10-25T10:00:00.000Z' }, // before the re-request: not reviewed
    [RIFLE]: { rating: 4, updated: '2026-10-26T09:00:00.000Z' }, // after it: reviewed
    [MOVE]: { rating: 1, updated: '2026-10-01T00:00:00.000Z' }, // no since: any review counts
  });

  it('counts only reviews made at or after `since`', () => {
    const l = reReq();
    expect(l.requests.since(PLASMA)).toBe(SINCE);
    expect(l.requests.since(MOVE)).toBeUndefined();
    expect(reviewProgress(l, doc(), 'redo')).toEqual({ reviewed: 1, total: 2 });
    expect(reviewProgress(l, doc(), 'plain')).toEqual({ reviewed: 1, total: 1 });
    expect(reviewProgress(l, doc(), ALL_REQUESTS)).toEqual({ reviewed: 2, total: 3 });
  });

  it('Not yet reviewed and the review triage show the sound rated before the re-request', () => {
    const l = reReq();
    expect(ids(listItems(l, doc(), f({ review: 'redo', unreviewed: true }), { key: 'catalog', dir: 1 }))).toEqual([PLASMA]);
    expect(ids(triage(l, doc(), f({ review: 'redo' }), { key: 'catalog', dir: 1 }, new Set()).queue)).toEqual([PLASMA]);
  });
});
