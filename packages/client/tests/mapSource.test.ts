// WorkerMapSource validates the documents the worker sends with the real validators, not just the schema field.
import { describe, expect, it } from 'vitest';
import { checkMapIndex } from '../src/data/mapSource';

describe('checkMapIndex', () => {
  const ok = { schema: 'gen.maps/0', maps: [{ id: 'zh.a', label: 'A', path: 'maps/a/map.json', official: true, skirmish: true, players: 2, size: [100, 90] }] };
  it('accepts a valid index', () => { expect(checkMapIndex(ok).maps[0]?.size).toEqual([100, 90]); });
  it('rejects a right-schema index with a bad entry (the old check passed this)', () => {
    expect(() => checkMapIndex({ ...ok, maps: [{ ...ok.maps[0], players: 'two' }] })).toThrow(/invalid map index.*players/);
  });
  it('rejects unsorted ids', () => {
    expect(() => checkMapIndex({ ...ok, maps: [{ ...ok.maps[0], id: 'zh.b' }, ok.maps[0]] })).toThrow(/sorted/);
  });
});
