// The page's review store (apps/viewer/src/audio/store.ts): optimistic edits saved in order, Undo, and failed saves kept for Retry.
import { describe, expect, it } from 'vitest';
import { ReviewStore } from '../src/audio/store';
import type { ReviewTransport } from '../src/audio/store';
import { emptyReview } from '../src/audio/review';
import type { ReviewPatch } from '../src/audio/review';

function fakeTransport(failFirst = 0) {
  const sent: Array<{ ids: string[]; patch: ReviewPatch }> = [];
  let failures = failFirst;
  const t: ReviewTransport = {
    load: async () => ({ ...emptyReview(), items: { kept: { rating: 2, note: 'old', updated: 'then' } } }),
    put: async (id, patch) => { if (failures-- > 0) throw new Error('503 offline'); sent.push({ ids: [id], patch }); },
    bulk: async (ids, patch) => { if (failures-- > 0) throw new Error('503 offline'); sent.push({ ids, patch }); },
  };
  return { t, sent };
}

describe('ReviewStore', () => {
  it('applies a change at once and saves it', async () => {
    const { t, sent } = fakeTransport();
    const s = new ReviewStore(t, () => 'now');
    await s.load();
    s.change(['a'], { rating: 4 }, 'rated a 4');
    expect(s.doc.items.a).toEqual({ rating: 4, updated: 'now' });
    expect(s.save.state).toBe('saving');
    await s.settled();
    expect(s.save.state).toBe('saved');
    expect(sent).toEqual([{ ids: ['a'], patch: { rating: 4 } }]);
  });

  it('undo puts every touched entry back exactly, and saves that', async () => {
    const { t, sent } = fakeTransport();
    const s = new ReviewStore(t, () => 'now');
    await s.load();
    s.change(['kept', 'fresh'], { rating: 5, favorite: true }, 'rated two sounds 5');
    expect(s.doc.items.kept).toMatchObject({ rating: 5, favorite: true, note: 'old' });
    expect(s.undo()).toBe('rated two sounds 5');
    expect(s.doc.items.kept).toEqual({ rating: 2, note: 'old', updated: 'then' });
    expect(s.doc.items.fresh).toBeUndefined();
    await s.settled();
    // the server gets one restore patch per distinct previous state
    expect(sent.slice(1)).toEqual(expect.arrayContaining([
      { ids: ['kept'], patch: { rating: 2, favorite: null, category: null, subcategory: null, note: 'old' } },
      { ids: ['fresh'], patch: { rating: null, favorite: null, category: null, subcategory: null, note: null } },
    ]));
    expect(s.canUndo).toBe(false);
    expect(s.undo()).toBeNull();
  });

  it('keeps failed saves and sends them again on Retry, in order', async () => {
    const { t, sent } = fakeTransport(2);
    const s = new ReviewStore(t, () => 'now');
    s.change(['a'], { rating: 1 }, 'one');
    s.change(['b'], { rating: 2 }, 'two');
    await s.settled();
    expect(s.save.state).toBe('failed');
    expect(s.save.message).toMatch(/503/);
    expect(sent).toEqual([]);
    expect(s.doc.items.a?.rating).toBe(1); // the page keeps showing the edit
    s.retry();
    await s.settled();
    expect(s.save.state).toBe('saved');
    expect(sent.map((x) => x.ids[0])).toEqual(['a', 'b']);
  });
});
