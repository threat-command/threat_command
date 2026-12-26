// Save/load stage 3 (docs/plans/save-load.md section 10): the saved-games list's groups, search and orders, as pure data (save/arrange.ts), shared by the 2050 screen and the plain dialog.
import { describe, expect, it } from 'vitest';
import { arrangeSaves, compareSaves, groupOf, latestAutosave, matches } from '../../src/save/arrange';

const save = (id: string, title: string, o: { kind?: string; tick?: number; savedAt?: string; map?: string } = {}) => ({
  id, title, kind: o.kind ?? 'manual', tick: o.tick ?? 0, savedAt: o.savedAt ?? '2026-12-01T10:00:00.000Z', map: { label: o.map ?? 'Calder Ford' },
});
const ids = (r: ReturnType<typeof arrangeSaves>): string[] => r.groups.flatMap((g) => g.entries.map((e) => e.id));

describe('the saved-games list, arranged', () => {
  it('puts each save in its group: the autosave history, the test saves, and the rest (quicksave and recovery included) under the player\'s saves', () => {
    expect(groupOf({ id: '2050-autosave-1', kind: 'autosave' })).toBe('autosaves');
    expect(groupOf({ id: '2050-autosave-12', kind: 'autosave' })).toBe('autosaves');
    expect(groupOf({ id: '2050-recovery', kind: 'autosave' })).toBe('saves');
    expect(groupOf({ id: '2050-quicksave', kind: 'quicksave' })).toBe('saves');
    expect(groupOf({ id: 's-20261218-ab12', kind: 'manual' })).toBe('saves');
    expect(groupOf({ id: 'test:argent-1v1', kind: 'manual' })).toBe('test');
    // a manual save whose id merely ends like an autosave is still the player's own
    expect(groupOf({ id: 'x-autosave-2', kind: 'manual' })).toBe('saves');
  });

  it('orders the groups as the screen shows them, each newest first by default', () => {
    const list = [
      save('test:a', 'Argent 1v1', { savedAt: '2026-10-26T12:00:00Z' }),
      save('2050-autosave-1', 'Autosave: Calder Ford 5:00', { kind: 'autosave', savedAt: '2026-12-01T10:05:00Z' }),
      save('mine-old', 'Before the push', { savedAt: '2026-11-30T09:00:00Z' }),
      save('2050-autosave-2', 'Autosave: Calder Ford 10:00', { kind: 'autosave', savedAt: '2026-12-01T10:10:00Z' }),
      save('mine-new', 'North ridge', { savedAt: '2026-12-01T11:00:00Z' }),
    ];
    const r = arrangeSaves(list, { sort: 'newest', filter: 'all', query: '' });
    expect(r.groups.map((g) => g.group)).toEqual(['saves', 'autosaves', 'test']);
    expect(ids(r)).toEqual(['mine-new', 'mine-old', '2050-autosave-2', '2050-autosave-1', 'test:a']);
    expect(r.counts).toEqual({ all: 5, saves: 2, autosaves: 2, test: 1 });
  });

  it('sorts oldest first, by name (numbers in order: 5:00 before 10:03), and by game time furthest along first', () => {
    const list = [
      save('a', 'Calder Ford 10:03', { tick: 18_090, savedAt: '2026-12-01T10:00:00Z' }),
      save('b', 'calder ford 5:00', { tick: 9_000, savedAt: '2026-12-01T09:00:00Z' }),
      save('c', 'Argent opening', { tick: 600, savedAt: '2026-12-01T11:00:00Z' }),
    ];
    const order = (sort: 'oldest' | 'name' | 'gametime'): string[] => ids(arrangeSaves(list, { sort, filter: 'all', query: '' }));
    expect(order('oldest')).toEqual(['b', 'a', 'c']);
    expect(order('name')).toEqual(['c', 'b', 'a']);
    expect(order('gametime')).toEqual(['a', 'b', 'c']);
    expect([...list].sort(compareSaves('newest')).map((e) => e.id)).toEqual(['c', 'a', 'b']);
  });

  it('finds a save by every word of the search in its name, its map or the extra words (its sides), without regard to case or accents', () => {
    const e = save('a', 'Nord-Est avant l\'assaut', { map: 'Côte Brûlée' });
    expect(matches(e, 'cote', [])).toBe(true);
    expect(matches(e, 'BRULEE nord', [])).toBe(true);
    expect(matches(e, 'kiln', ['Argent', 'Kiln'])).toBe(true);
    expect(matches(e, 'kiln fray', ['Argent', 'Kiln'])).toBe(false);
    expect(matches(e, '   ', [])).toBe(true);
  });

  it('filters to one group and counts what the search leaves in every group, with the totals before the search (the chips)', () => {
    const list = [
      save('m1', 'North ridge', { map: 'Seed 1107' }),
      save('2050-autosave-1', 'Autosave: Calder Ford 5:00', { kind: 'autosave' }),
      save('2050-autosave-2', 'Autosave: Calder Ford 10:00', { kind: 'autosave' }),
      save('test:a', 'Argent vs Null Directive', { map: 'Seed 1101' }),
    ];
    const r = arrangeSaves(list, { sort: 'newest', filter: 'autosaves', query: 'calder' });
    expect(ids(r)).toEqual(['2050-autosave-1', '2050-autosave-2']);
    expect(r.counts).toEqual({ all: 2, saves: 0, autosaves: 2, test: 0 });
    expect(r.totals).toEqual({ all: 4, saves: 1, autosaves: 2, test: 1 });
    const bySide = arrangeSaves(list, { sort: 'newest', filter: 'all', query: 'null directive', words: (e) => (e.id === 'test:a' ? ['Argent', 'Null Directive'] : []) });
    expect(ids(bySide)).toEqual(['test:a']);
    expect(arrangeSaves(list, { sort: 'newest', filter: 'all', query: 'zzqx' }).groups).toEqual([]);
  });

  it('marks the newest autosave whatever the number kept (the history is not three by rule)', () => {
    const many = Array.from({ length: 7 }, (_, i) => save(`2050-autosave-${i + 1}`, `Autosave ${i}`, { kind: 'autosave', savedAt: new Date(Date.UTC(2026, 11, 1, 10, (i * 5) % 31)).toISOString() }));
    const newest = [...many].sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1))[0]?.id;
    expect(latestAutosave([...many, save('2050-quicksave', 'Quick', { kind: 'quicksave', savedAt: '2027-01-01T00:00:00Z' })])).toBe(newest);
    expect(arrangeSaves(many, { sort: 'newest', filter: 'all', query: '' }).groups.map((g) => [g.group, g.entries.length])).toEqual([['autosaves', 7]]);
    expect(latestAutosave([save('a', 'Mine')])).toBeNull();
  });
});
