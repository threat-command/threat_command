// The plain save/load dialog (docs/plans/save-load.md section 8) with stage 3's search and order: one game's saves, so no filter; arranged as save/arrange.ts does for 2050.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeElement, installFakeDom } from '../theme2050/fakeDom';
import { openPlainSaves } from '../../src/save/plainDialog';

let dom: ReturnType<typeof installFakeDom>;
beforeEach(() => {
  dom = installFakeDom();
  Object.assign(document, { head: new FakeElement('head'), getElementById: () => null });
});
afterEach(() => dom.restore());

const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const at = (min: number): string => new Date(Date.UTC(2026, 11, 17, 10, min)).toISOString();
const rows = [
  { id: 'a', title: 'Old Town 10:00', kind: 'manual', tick: 18_000, savedAt: at(1), map: { label: 'Old Town' } },
  { id: 'b', title: 'Before the river', kind: 'manual', tick: 3_000, savedAt: at(9), map: { label: 'Tournament Desert' } },
  { id: 'c', title: 'Autosave: Old Town 5:00', kind: 'autosave', tick: 9_000, savedAt: at(5), map: { label: 'Old Town' } },
];
const port = { list: async () => rows, canSave: () => false, suggestTitle: () => '', save: async () => undefined, load: async () => true, remove: async () => undefined };
const shown = (root: FakeElement): string[] => root.querySelectorAll('li').map((li) => li.getAttribute('data-save') ?? `(${li.textContent})`);

describe('the plain save/load dialog', () => {
  it('lists newest first, searches names and maps, sorts by the menu, and says when nothing matches', async () => {
    openPlainSaves(port, 'load');
    const root = document.body as unknown as FakeElement;
    const query = root.querySelector('[data-act="plain-saves-search"]') as FakeElement & { value: string };
    const sort = root.querySelector('[data-act="plain-saves-sort"]') as FakeElement & { value: string };
    // what a browser starts them at (the stand-in DOM has no form values of its own)
    query.value = '';
    sort.value = 'newest';
    await settle();
    expect(shown(root)).toEqual(['b', 'c', 'a']);
    query.value = 'desert';
    query.fire('input');
    expect(shown(root)).toEqual(['b']);
    query.value = 'old town';
    query.fire('input');
    expect(shown(root)).toEqual(['c', 'a']);
    sort.value = 'gametime';
    sort.fire('change');
    expect(shown(root)).toEqual(['a', 'c']);
    query.value = 'zzqx';
    query.fire('input');
    expect(shown(root)).toEqual(['(No saves match the search.)']);
  });
});
