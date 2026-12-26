// gen.map/1 (decision M6-D3): gen.map/0 plus `areas`. A v0 document stays valid and reads as no areas; the converter adds an empty list.
import { describe, expect, it } from 'vitest';
import { mapAreasOf, upgradeMapV0, validateMap } from '../src/validateMaps';
import type { MapV0, MapV1 } from '../src/maps';
import { clone, map } from './mapSamples';

const v1 = (): MapV1 => ({ ...clone(map()), schema: 'gen.map/1', areas: [
  { name: 'InnerPerimeter1', points: [[0, 0], [100, 0], [100, 100], [0, 100]], water: false, river: false },
  { name: 'Lake', points: [[10, 10], [50, 10], [50, 50]], water: true, river: false },
] });

describe('gen.map/1', () => {
  it('a v1 document validates and exposes its areas', () => {
    const r = validateMap(v1());
    expect(r.ok, JSON.stringify(r.errors)).toBe(true);
    expect(mapAreasOf(r.value as MapV0).map((a) => a.name)).toEqual(['InnerPerimeter1', 'Lake']);
  });

  it('a v0 document stays valid and reads as no areas', () => {
    const r = validateMap(map());
    expect(r.ok).toBe(true);
    expect(mapAreasOf(r.value as MapV0)).toEqual([]);
  });

  it('the converter adds an empty list, keeps everything else and yields a valid v1 document', () => {
    const up = upgradeMapV0(map());
    expect(up.schema).toBe('gen.map/1');
    expect(up.areas).toEqual([]);
    expect({ ...up, schema: 'gen.map/0', areas: undefined }).toMatchObject({ ...map(), areas: undefined });
    expect(validateMap(up).ok).toBe(true);
  });

  it('a v1 document without areas is rejected (the key is required at v1)', () => {
    const d = clone(v1()) as Partial<MapV1>;
    delete d.areas;
    const r = validateMap(d);
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.path)).toContain('$.areas');
  });

  it('a v0 document may not carry areas', () => {
    const r = validateMap({ ...map(), areas: [] });
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.path)).toContain('$.areas');
  });

  it('rejects a duplicate area, a polygon under 3 points and a river that is not water', () => {
    const d = v1();
    d.areas.push({ name: 'Lake', points: [[0, 0], [1, 1]], water: false, river: true });
    const r = validateMap(d);
    expect(r.ok).toBe(false);
    const paths = r.errors.map((e) => e.path);
    expect(paths).toContain('$.areas[2].name');
    expect(paths).toContain('$.areas[2].points');
    expect(paths).toContain('$.areas[2].river');
  });
});
