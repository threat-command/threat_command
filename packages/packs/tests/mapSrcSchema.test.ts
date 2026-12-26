// The schema files and validators of the map tools' documents (mapSrcSchema.ts): files equal to their tables, and each validator refuses what its schema refuses.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_SRC_SCHEMA_FILES, renderMapSrcSchema, validateMapBiome, validateMapGenSettings, validateMapIndex, validateMapLibrary, validateMapPalette, validateMapReport, validateMapShare, validateMapSrcShape, upgradeMapIndexV0 } from '../src';
import type { MapIndexV0 } from '../src';

const dir = new URL('../schemas/', import.meta.url);

describe('map tools schema files are rendered from their tables', () => {
  it('there are exactly seven', () => {
    expect(Object.keys(MAP_SRC_SCHEMA_FILES).sort()).toEqual(['map-biome.schema.json', 'map-library.schema.json', 'map-palette.schema.json', 'map-report.schema.json', 'map-share.schema.json', 'map-src.schema.json', 'mapgen-settings.schema.json']);
  });
  for (const file of Object.keys(MAP_SRC_SCHEMA_FILES)) {
    it(`${file} on disk equals the rendering (set UPDATE_SCHEMAS=1 to rewrite)`, () => {
      const rendered = renderMapSrcSchema(file);
      if (process.env.UPDATE_SCHEMAS === '1') writeFileSync(new URL(file, dir), rendered);
      expect(JSON.parse(readFileSync(new URL(file, dir), 'utf8'))).toEqual(JSON.parse(rendered));
    });
  }
});

const settings = { schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: 5 };
const share = { schema: 'gen.map-share/0', id: 'user.a-000001', title: 'A', author: 'me', logicHash: 'a'.repeat(64), sourceHash: 'b'.repeat(64), engineMin: '0.1.0', requires: { palette: 'u2050', world: null } };

describe('validators', () => {
  it('settings: only schema, generator and seed are needed; a bad value or an unknown key names its path', () => {
    expect(validateMapGenSettings(settings).ok).toBe(true);
    expect(validateMapGenSettings({ ...settings, players: 9 }).errors[0]?.path).toBe('$.players');
    expect(validateMapGenSettings({ ...settings, symmetry: 'diagonal' }).errors[0]?.path).toBe('$.symmetry');
    expect(validateMapGenSettings({ ...settings, seed: -1 }).ok).toBe(false);
    expect(validateMapGenSettings({ ...settings, wild: true }).errors[0]?.message).toBe('unknown key');
  });
  it('share: the identity must be SHA-256 hex and the id a plain id', () => {
    expect(validateMapShare(share).ok).toBe(true);
    expect(validateMapShare({ ...share, logicHash: 'xyz' }).errors.map((e) => e.path)).toContain('$.logicHash');
    expect(validateMapShare({ ...share, id: '../x' }).errors.map((e) => e.path)).toContain('$.id');
  });
  it('library, report, biome, palette', () => {
    expect(validateMapLibrary({ schema: 'gen.map-library/0', maps: { 'user.a-000001': { title: 'A', logicHash: 'x', sourceHash: 'y', updatedAt: 't' } } }).ok).toBe(true);
    expect(validateMapLibrary({ schema: 'gen.map-library/0', maps: { a: { title: 'A' } } }).ok).toBe(false);
    expect(validateMapReport({ schema: 'gen.map-report/0', logicHash: '', errors: [], warnings: [], perStart: [], symmetryResidual: null, timings: { total: 1 }, generator: null }).ok).toBe(true);
    expect(validateMapBiome({ schema: 'gen.map-biome/0', id: 'x.t', ground: [{ type: 'a', tilesAcross: 2 }], worn: { type: 'b', tilesAcross: 2 }, rock: { type: 'c', tilesAcross: 2 }, baseLevel: 60, road: 'g', roadPaved: 'p' }).ok).toBe(true);
    expect(validateMapBiome({ schema: 'gen.map-biome/0', id: 'x.t', ground: [{ type: 'a', tilesAcross: 2 }], worn: { type: 'b', tilesAcross: 2 }, rock: { type: 'c', tilesAcross: 2 }, baseLevel: 60 }).ok).toBe(true);
    expect(validateMapPalette({ schema: 'gen.map-palette/0', id: 'p', starts: { buildListRadius: 200 }, supply: { main: 'a', expansion: 'a', value: 1 }, tech: [], props: { 'x.t': [{ class: 'tree', templates: ['t1'], blocking: true }] }, ai: { labels: { center: 'Center', flank: 'Flank', backdoor: 'Backdoor' } }, biomes: ['x.t'] }).ok).toBe(true);
    expect(validateMapPalette({ schema: 'gen.map-palette/0', id: 'p' }).ok).toBe(false);
  });
  it('objective route coverage accepts measured and disconnected rows and stays optional for older reports', () => {
    const role = { cannon: 1, droneTower: 0, factory: 0, solar: 0 };
    const nearest = { cannon: [20], droneTower: [null], factory: [null], solar: [null] };
    const gap = { cannon: 20, droneTower: null, factory: null, solar: null };
    const report = { schema: 'gen.map-report/0', logicHash: '', errors: [], warnings: [], perStart: [], symmetryResidual: null, timings: {}, generator: null };
    const instance = { role: 'cannon', pos: [1, 2] };
    const withInstance = (value: unknown) => ({ ...report, objectives: { counts: role, nearest, spread: gap, padGap: gap, outskirts: null, instances: [value] } });
    const hit = { from: 1, to: 2, coverage: 32.5, distance: 10 };
    const disconnected = { from: 2, to: 3, coverage: null, distance: null };
    expect(validateMapReport(withInstance(instance)).errors).toEqual([]);
    expect(validateMapReport(withInstance({ ...instance, routeCoverage: [hit, disconnected] })).errors).toEqual([]);
    expect(validateMapReport(withInstance({ ...instance, routeCoverage: [{ ...hit, from: 0 }] })).errors[0]?.path).toBe('$.objectives.instances[0].routeCoverage[0].from');
    expect(validateMapReport(withInstance({ ...instance, routeCoverage: [{ ...hit, distance: '10' }] })).errors[0]?.path).toBe('$.objectives.instances[0].routeCoverage[0].distance');
  });
  it('map source shape refuses a missing section', () => {
    expect(validateMapSrcShape({ schema: 'gen.map-src/0' }).errors.length).toBeGreaterThan(5);
  });
});

describe('gen.maps/1', () => {
  const v0: MapIndexV0 = { schema: 'gen.maps/0', maps: [{ id: 'a.b', label: null, path: 'maps/b/map.json', official: true, skirmish: true, players: 2, size: [100, 100] }] };
  it('upgrading a gen.maps/0 index gives a valid gen.maps/1 index with null identities; both validate', () => {
    const v1 = upgradeMapIndexV0(v0);
    expect(v1.schema).toBe('gen.maps/1');
    expect(v1.maps[0]).toMatchObject({ preview: null, logicHash: null, author: null, sizeClass: null, biome: null, id: 'a.b' });
    expect(validateMapIndex(v1).errors).toEqual([]);
    expect(validateMapIndex(v0).errors).toEqual([]);
  });
  it('a /1 entry without its new fields is refused', () => {
    expect(validateMapIndex({ schema: 'gen.maps/1', maps: v0.maps }).ok).toBe(false);
  });
});
