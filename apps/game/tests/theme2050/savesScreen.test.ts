// The 2050 saved-games screen with its stage 3 tools (docs/plans/save-load.md section 10): the groups (your saves, the autosave history, the test saves), the search, the filter
// chips and the order, built on the stand-in DOM and driven through its own controls.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeElement, installFakeDom } from './fakeDom';
import { AUTOSAVE_SLOTS } from '@threat-command/client/save/library';

const g = globalThis as unknown as { window?: unknown; ResizeObserver?: unknown };
let dom: ReturnType<typeof installFakeDom>;
let hadWindow: unknown;
beforeEach(() => {
  dom = installFakeDom();
  const doc = (globalThis as unknown as { document: Record<string, unknown> }).document;
  doc['addEventListener'] = () => {};
  doc['removeEventListener'] = () => {};
  doc['createTextNode'] = (t: string) => Object.assign(new FakeElement('#text'), { textContent: t });
  doc['activeElement'] = null;
  (FakeElement.prototype as unknown as Record<string, unknown>)['select'] ??= () => {};
  hadWindow = g.window;
  g.window = { addEventListener: () => undefined, removeEventListener: () => undefined, matchMedia: () => ({ matches: false }), setTimeout: (fn: () => void) => { fn(); return 0; }, clearTimeout: () => undefined, innerWidth: 1440, innerHeight: 900 };
});
afterEach(() => { dom.restore(); g.window = hadWindow; });

type Row = { id: string; title: string; kind: string; savedAt: string; tick: number };
const entry = (r: Row) => ({ ...r, bytes: 10, thumb: false, map: { id: 'm', label: 'Calder Ford', logicHash: null }, players: [{ kind: 'human', difficulty: null, faction: 'argent' }, { kind: 'ai', difficulty: 'easy', faction: 'kiln' }] });
const at = (min: number): string => new Date(Date.UTC(2026, 11, 17, 10, min)).toISOString();

function portOf(rows: Row[]) {
  let list = rows.map(entry);
  return {
    list: () => Promise.resolve(list), thumbnail: () => Promise.resolve(null), canSave: () => true, suggestTitle: () => 'Calder Ford 5:09',
    remove: (id: string) => { list = list.filter((e) => e.id !== id); return Promise.resolve(); },
  };
}

const rowsOf = (el: FakeElement): string[] => el.querySelectorAll('[role="option"]').map((r) => r.getAttribute('data-save') as string);
const groupsOf = (el: FakeElement): string[] => el.all('sh-saves__group').map((s) => s.getAttribute('data-group') as string);
const chip = (el: FakeElement, v: string): FakeElement => el.querySelector(`[data-value="${v}"]`) as FakeElement;
const search = (el: FakeElement, text: string): void => { const q = el.querySelector('[data-act="saves-search"]') as FakeElement & { value: string }; q.value = text; q.fire('input'); };

const autosaves = (n: number): Row[] => Array.from({ length: n }, (_, i) => ({ id: `2050-autosave-${i + 1}`, title: `Autosave: Calder Ford ${5 * (i + 1)}:00`, kind: 'autosave', savedAt: at(5 * (i + 1)), tick: 9000 * (i + 1) }));
const library: Row[] = [
  { id: 'mine', title: 'North ridge before the push', kind: 'manual', savedAt: at(50), tick: 9270 },
  { id: '2050-quicksave', title: 'Quicksave', kind: 'quicksave', savedAt: at(40), tick: 9000 },
  ...autosaves(AUTOSAVE_SLOTS),
  { id: 'test:argent-1v1', title: 'Argent vs Null Directive, 1v1 Hard', kind: 'manual', savedAt: '2026-10-26T12:00:00Z', tick: 14400 },
];

describe('2050 saved games: groups, search, filter and order', () => {
  it('shows the player\'s saves, then the autosave history newest first with the newest marked Latest, then the test saves; Load picks the newest of the player\'s', async () => {
    const { SavesScreen } = await import('../../src/ui/theme2050/screens/saves');
    const s = new SavesScreen(portOf(library) as never);
    await s.open('load', () => {});
    const el = s.el as unknown as FakeElement;
    expect(groupsOf(el)).toEqual(['saves', 'autosaves', 'test']);
    const history = autosaves(AUTOSAVE_SLOTS).map((r) => r.id).reverse();
    expect(rowsOf(el)).toEqual(['mine', '2050-quicksave', ...history, 'test:argent-1v1']);
    const tags = el.querySelectorAll('[role="option"]').map((r) => r.all('sh-tag').map((t) => t.textContent).join(''));
    expect(tags[2]).toBe('Latest');
    expect(tags.filter((t) => t === 'Latest')).toHaveLength(1);
    expect(tags[1]).toBe('Quicksave');
    // the history says how many it keeps, from the same constant the autosaver rotates by
    expect(el.all('sh-saves__gnote')[0]?.textContent).toContain(`The last ${AUTOSAVE_SLOTS} are kept`);
    expect(el.querySelector('[data-save="mine"]')?.getAttribute('aria-selected')).toBe('true');
  });

  it('keeps a longer history all the same (AUTOSAVE_SLOTS is not three by rule)', async () => {
    const { SavesScreen } = await import('../../src/ui/theme2050/screens/saves');
    const s = new SavesScreen(portOf(autosaves(6)) as never);
    await s.open('load', () => {});
    const el = s.el as unknown as FakeElement;
    expect(rowsOf(el)).toEqual(autosaves(6).map((r) => r.id).reverse());
    // one group only: the filter chips are noise and stay hidden
    expect(el.querySelector('[role="radiogroup"]')?.hidden).toBe(true);
  });

  it('searches names and maps, counts what each chip would show, says when nothing matches, and Show all saves clears it', async () => {
    const { SavesScreen } = await import('../../src/ui/theme2050/screens/saves');
    const s = new SavesScreen(portOf(library) as never);
    await s.open('load', () => {});
    const el = s.el as unknown as FakeElement;
    search(el, 'north');
    expect(rowsOf(el)).toEqual(['mine']);
    expect(chip(el, 'autosaves').querySelector('.sh-saves__count')?.textContent).toBe('0');
    search(el, 'null directive');
    expect(rowsOf(el)).toEqual(['test:argent-1v1']);
    // Load keeps a pick while the list has rows
    expect(el.querySelector('[data-save="test:argent-1v1"]')?.getAttribute('aria-selected')).toBe('true');
    search(el, 'zzqx');
    expect(rowsOf(el)).toEqual([]);
    expect(el.querySelector('.sh-saves__empty')?.hidden).toBe(false);
    expect(el.querySelector('.sh-saves__empty')?.textContent).toContain('No saves match “zzqx”.');
    (el.querySelector('[data-act="saves-clear"]') as FakeElement).fire('click');
    expect(rowsOf(el)).toHaveLength(library.length);
    expect(el.querySelectorAll('[aria-selected="true"]')).toHaveLength(1);
  });

  it('filters to one group, sorts by the menu, and starts every visit on the whole list again (the order is kept)', async () => {
    const { SavesScreen } = await import('../../src/ui/theme2050/screens/saves');
    const s = new SavesScreen(portOf(library) as never);
    await s.open('load', () => {});
    const el = s.el as unknown as FakeElement;
    chip(el, 'autosaves').fire('click');
    expect(groupsOf(el)).toEqual(['autosaves']);
    expect(chip(el, 'autosaves').getAttribute('aria-checked')).toBe('true');
    // the sort menu is a popup in the page; its choice is applied through the screen's own handler
    (s as unknown as { sort: string; render(): void }).sort = 'gametime';
    (s as unknown as { render(): void }).render();
    expect(rowsOf(el)).toEqual(autosaves(AUTOSAVE_SLOTS).sort((a, b) => b.tick - a.tick).map((r) => r.id));
    search(el, 'calder');
    s.close();
    await s.open('save', () => {});
    // a save screen opened after Load on the test saves filter showed an empty list in the browser (QA, 2026-12-17)
    expect(chip(el, 'all').getAttribute('aria-checked')).toBe('true');
    expect((el.querySelector('[data-act="saves-search"]') as unknown as { value: string }).value).toBe('');
    expect(groupsOf(el)).toEqual(['saves', 'autosaves']);
    expect(el.querySelector('.sh-saves__sort')?.textContent).toContain('Longest game first');
  });

  it('Save leaves out the test saves and their chip, and picks nothing, so Save makes a new save', async () => {
    const { SavesScreen } = await import('../../src/ui/theme2050/screens/saves');
    const s = new SavesScreen(portOf(library) as never);
    await s.open('save', () => {});
    const el = s.el as unknown as FakeElement;
    expect(rowsOf(el)).not.toContain('test:argent-1v1');
    expect(chip(el, 'test').hidden).toBe(true);
    expect(el.querySelectorAll('[aria-selected="true"]')).toHaveLength(0);
  });

  it('goes back to the whole list when the group shown loses its last save', async () => {
    const { SavesScreen } = await import('../../src/ui/theme2050/screens/saves');
    const port = portOf(library);
    const s = new SavesScreen(port as never);
    await s.open('load', () => {});
    const el = s.el as unknown as FakeElement;
    chip(el, 'test').fire('click');
    expect(rowsOf(el)).toEqual(['test:argent-1v1']);
    await port.remove('test:argent-1v1');
    await s.refresh();
    expect(chip(el, 'all').getAttribute('aria-checked')).toBe('true');
    expect(chip(el, 'test').hidden).toBe(true);
    expect(rowsOf(el)).toHaveLength(library.length - 1);
  });
});
