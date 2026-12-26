// The five map JSON Schema files are rendered from the validator tables (validateMaps.ts); this keeps them equal.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_SCHEMA_FILES, renderMapSchema } from '../src/validateMaps';

const dir = new URL('../schemas/', import.meta.url);

describe('map schema files are rendered from the validator tables', () => {
  it('there are exactly twelve map schema files', () => {
    expect(Object.keys(MAP_SCHEMA_FILES).sort()).toEqual(['map-look-v1.schema.json', 'map-look.schema.json', 'map-v1.schema.json', 'map-v2.schema.json', 'map-v3.schema.json', 'map-v4.schema.json', 'map.schema.json', 'maps-v1.schema.json', 'maps.schema.json', 'roads.schema.json', 'terrain-types.schema.json', 'water.schema.json']);
  });

  for (const file of Object.keys(MAP_SCHEMA_FILES)) {
    it(`${file} on disk equals the rendering (set UPDATE_SCHEMAS=1 to rewrite)`, () => {
      const rendered = renderMapSchema(file);
      if (process.env.UPDATE_SCHEMAS === '1') writeFileSync(new URL(file, dir), rendered);
      expect(JSON.parse(readFileSync(new URL(file, dir), 'utf8'))).toEqual(JSON.parse(rendered));
    });
  }

  it('the schema literals are those the documents carry', () => {
    const lit = (f: string): unknown => JSON.parse(readFileSync(new URL(f, dir), 'utf8')).properties.schema.const;
    expect(lit('maps.schema.json')).toBe('gen.maps/0');
    expect(lit('map.schema.json')).toBe('gen.map/0');
    expect(lit('map-look.schema.json')).toBe('gen.map-look/0');
    expect(lit('terrain-types.schema.json')).toBe('gen.terrain-types/0');
    expect(lit('water.schema.json')).toBe('gen.water/0');
  });

  it('map.schema.json requires the cliffs path', () => {
    const s = JSON.parse(readFileSync(new URL('map.schema.json', dir), 'utf8'));
    expect(s.required).toContain('cliffs');
    expect(s.properties.cliffs).toEqual({ type: 'string', 'x-pack-path': true });
  });
});
