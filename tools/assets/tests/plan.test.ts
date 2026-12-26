// How blobs are split into archives: one archive per pack while it fits, whole groups per archive when it does not, a shared blob once.
import type { ContentIndexV0 } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { CONTENT_INDEX_ARCHIVE, planArchives } from '../plan';

function index(packs: Record<string, { hash: string; size: number; group: string }[]>): ContentIndexV0 {
  const out: Record<string, Record<string, { hash: string; size: number; group: string }>> = {};
  Object.entries(packs).forEach(([pack, files]) => {
    out[pack] = {};
    files.forEach((f, i) => { out[pack]![`f${i}.bin`] = f; });
  });
  return { schema: 'gen.content-index/0', game: '2050', version: '1.0', engine: '0.1', packs: out, groups: {}, units: {} } as unknown as ContentIndexV0;
}
const h = (c: string): string => c.repeat(64);

describe('planArchives', () => {
  it('keeps a pack that fits in one archive, names it after the pack, and puts the content index last', () => {
    const plan = planArchives(index({ 'u-b': [{ hash: h('b'), size: 10, group: 'g' }], 'u-a': [{ hash: h('a'), size: 20, group: 'g' }] }), 1000);
    expect(plan.map((p) => p.name)).toEqual(['u-a.tar', 'u-b.tar', CONTENT_INDEX_ARCHIVE]);
    expect(plan[2]?.role).toBe('index');
    expect(plan[0]?.blobs).toEqual([{ hash: h('a'), size: 20 }]);
  });

  it('splits a pack over the limit by whole groups, in group-name order, each archive under the limit', () => {
    const files = [
      { hash: h('1'), size: 300, group: 'unit:b' },
      { hash: h('2'), size: 300, group: 'unit:b' },
      { hash: h('3'), size: 300, group: 'unit:a' },
      { hash: h('4'), size: 200, group: 'unit:c' },
    ];
    const plan = planArchives(index({ pack: files }), 700);
    expect(plan.map((p) => p.name)).toEqual(['pack-1.tar', 'pack-2.tar', 'pack-3.tar', CONTENT_INDEX_ARCHIVE]);
    // unit:a (300) then unit:b (600) then unit:c (200): a+b = 900 > 700, so b starts archive 2; b+c = 800 > 700, so c starts archive 3
    expect(plan[0]?.blobs.map((b) => b.hash)).toEqual([h('3')]);
    expect(plan[1]?.blobs.map((b) => b.hash)).toEqual([h('1'), h('2')]);
    expect(plan[2]?.blobs.map((b) => b.hash)).toEqual([h('4')]);
    expect(plan.filter((p) => p.role === 'pack').every((p) => p.payloadBytes <= 700)).toBe(true);
  });

  it('packs two small groups into one archive when both fit under the limit', () => {
    const plan = planArchives(index({ pack: [
      { hash: h('1'), size: 300, group: 'a' }, { hash: h('2'), size: 300, group: 'b' },
    ] }), 700);
    expect(plan.filter((p) => p.role === 'pack')).toHaveLength(1);
  });

  it('lists a blob two packs share in the first archive only', () => {
    const shared = h('5');
    const plan = planArchives(index({
      a: [{ hash: shared, size: 4, group: 'core' }],
      b: [{ hash: shared, size: 4, group: 'core' }, { hash: h('6'), size: 4, group: 'core' }],
    }), 1000);
    const holders = plan.filter((p) => p.blobs.some((b) => b.hash === shared)).map((p) => p.name);
    expect(holders).toEqual(['a.tar']);
    expect(plan.find((p) => p.name === 'b.tar')?.blobs.map((b) => b.hash)).toEqual([h('6')]);
  });

  it('refuses a single group over the limit, naming it', () => {
    expect(() => planArchives(index({ big: [{ hash: h('7'), size: 900, group: 'closeup:Sling' }] }), 500)).toThrow(/closeup:Sling.*over the 500 byte/);
  });

  it('plans nothing for a pack with no files, and still plans the content index', () => {
    const plan = planArchives(index({ empty: [] }), 100);
    expect(plan.map((p) => p.name)).toEqual([CONTENT_INDEX_ARCHIVE]);
  });
});
