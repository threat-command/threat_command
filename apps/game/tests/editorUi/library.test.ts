// The map library screen (MK-9): what each tab offers, export switched off with its reason in a build without the map share codec, and the cards' plain lines (import and backup: share.test.ts).
import { describe, expect, it } from 'vitest';
import type { LibraryCard } from '../../src/editor/api';
import { cardActions, cardLines, cardsFor, sizeLabel, TABS, tabCounts, when } from '../../src/editor/ui/library';

const off = { available: false, reason: 'This build cannot export, import or back up maps: it has no map share codec. Your maps stay in this browser.' };
const on = { available: true, reason: '' };
const card = (tab: LibraryCard['tab'], over: Partial<LibraryCard> = {}): LibraryCard => ({ id: `${tab}:x`, title: 'X', tab, logicHash: null, updatedAt: null, players: 2, size: 'S', generated: true, ...over });
const acts = (c: Pick<LibraryCard, 'tab'>, share = off, writable = true) => { const a = cardActions(c, share, writable); return [a.primary, ...a.more]; };

describe('library actions', () => {
  it('a core map opens as a copy and can be copied, never renamed, exported or deleted', () => {
    const a = acts(card('core'));
    expect(a.map((x) => x.act)).toEqual(['open', 'duplicate']);
    expect(a[0]?.label).toBe('Open a copy');
  });

  it('my maps: open, copy, rename, export, delete; export is off with the reason while the share codec is missing', () => {
    const a = acts(card('mine'));
    expect(a.map((x) => x.act)).toEqual(['open', 'duplicate', 'rename', 'export', 'delete']);
    const exp = a.find((x) => x.act === 'export');
    expect(exp).toMatchObject({ enabled: false, reason: off.reason });
    expect(acts(card('mine'), on).find((x) => x.act === 'export')).toMatchObject({ enabled: true, reason: '' });
    expect(a.find((x) => x.act === 'delete')?.danger).toBe(true);
  });

  it('a draft opens or is discarded; a map in the trash is restored or deleted for good, both off on read-only storage', () => {
    expect(acts(card('drafts')).map((x) => x.act)).toEqual(['open', 'delete']);
    const t = acts(card('trash'));
    expect(t.map((x) => [x.act, x.label])).toEqual([['restore', 'Restore'], ['delete', 'Delete forever']]);
    expect(t[1]).toMatchObject({ enabled: true, danger: true });
    for (const a of acts(card('trash'), off, false)) expect(a).toMatchObject({ enabled: false, reason: 'This storage is read-only.' });
  });

  it('a read-only store switches off every action that writes, and says why', () => {
    const a = acts(card('mine'), off, false);
    for (const x of a.filter((y) => y.act !== 'open' && y.act !== 'export')) expect(x).toMatchObject({ enabled: false, reason: 'This storage is read-only.' });
    expect(acts(card('trash'), off, false)[0]?.enabled).toBe(false);
    expect(acts(card('core'), off, false)[0]?.enabled).toBe(true);
  });

  it('tabs: four, each with its own plain empty line; cards are filtered and counted per tab', () => {
    expect(TABS.map((t) => t.id)).toEqual(['core', 'mine', 'drafts', 'trash']);
    for (const t of TABS) expect(t.empty.length).toBeGreaterThan(10);
    const cards = [card('core'), card('mine', { id: 'mine:a' }), card('mine', { id: 'mine:b' }), card('trash')];
    expect(cardsFor(cards, 'mine').map((c) => c.id)).toEqual(['mine:a', 'mine:b']);
    expect(tabCounts(cards)).toEqual({ core: 1, mine: 2, drafts: 0, trash: 1 });
  });
});

describe('card lines', () => {
  const now = Date.parse('2026-10-21T15:00:00');
  it('say the players and size, and where the map stands', () => {
    expect(cardLines(card('core'), now)).toEqual({ what: '2 players · Small 2,000', state: 'Core map, generated' });
    expect(cardLines(card('mine', { updatedAt: new Date(now - 3600_000).toISOString(), players: 4, size: 'XL' }), now).what).toBe('4 players · Huge 4,800');
    expect(cardLines(card('mine', { updatedAt: new Date(Date.parse('2026-10-21T09:05:00')).toISOString() }), now).state).toBe('Saved today 09:05');
    expect(cardLines(card('drafts', { updatedAt: new Date(now - 86400_000).toISOString() }), now).state).toBe('Autosaved yesterday');
    expect(cardLines(card('mine', { players: null, size: null }), now).what).toBe('');
  });

  it('a map in the trash says when it goes for good', () => {
    expect(cardLines(card('trash', { updatedAt: new Date(now - 2 * 86400_000).toISOString() }), now).state).toBe('Deleted 2 days ago, removed in 5 days');
    expect(cardLines(card('trash', { updatedAt: new Date(now - 6.5 * 86400_000).toISOString() }), now).state).toMatch(/removed in 1 day$/);
  });

  it('sizes and dates read as words', () => {
    expect(sizeLabel('M')).toBe('Medium 2,800');
    expect(sizeLabel('custom')).toBe('Custom size');
    expect(when(null, now)).toBe('');
    expect(when('2026-09-01T10:00:00Z', now)).toBe('1 Sept 2026');
  });
});
