import { describe, expect, it } from 'vitest';
import { validateMap, validateMapIndex, validateMapLook, validateTerrainTypes, validateWaterSettings } from '../src/validateMaps';
import type { ValidationResult } from '../src/validate';
import { clone, look, map, mapIndex, terrainTypes, water } from './mapSamples';

type Doc = Record<string, any>;

function reject(validate: (v: unknown) => ValidationResult<unknown>, valid: () => unknown, mutate: (d: Doc) => void, path: string, part?: string): void {
  const doc = clone(valid()) as Doc;
  mutate(doc);
  const r = validate(doc);
  expect(r.ok, `expected a rejection at ${path}`).toBe(false);
  const hit = r.errors.find((e) => e.path === path);
  expect(hit, `errors: ${JSON.stringify(r.errors)}`).toBeDefined();
  if (part) expect(hit?.message).toContain(part);
}

describe('map documents validate', () => {
  it('accepts the hand-written samples', () => {
    expect(validateMapIndex(mapIndex())).toMatchObject({ ok: true, errors: [] });
    expect(validateMap(map())).toMatchObject({ ok: true, errors: [] });
    expect(validateMapLook(look())).toMatchObject({ ok: true, errors: [] });
    expect(validateTerrainTypes(terrainTypes())).toMatchObject({ ok: true, errors: [] });
    expect(validateWaterSettings(water())).toMatchObject({ ok: true, errors: [] });
  });

  it('map: a missing cliffs path is rejected', () => reject(validateMap, map, (d) => delete d.cliffs, '$.cliffs', 'missing required key'));
  it('map: an unsafe cliffs path is rejected', () => reject(validateMap, map, (d) => (d.cliffs = '../cliffs.png'), '$.cliffs', 'not a safe pack path'));
  it('map: a wrong schema version is rejected', () => reject(validateMap, map, (d) => (d.schema = 'gen.map/5'), '$.schema'));
  it('map: unknown keys are rejected', () => reject(validateMap, map, (d) => (d.extra = 1), '$.extra', 'unknown key'));
  it('map: the cell size is fixed at 10', () => reject(validateMap, map, (d) => (d.grid.cellSize = 5), '$.grid.cellSize'));
  it('map: a position needs three numbers', () => reject(validateMap, map, (d) => (d.objects[0].position = [1, 2]), '$.objects[0].position', 'expected 3 items'));
  it('map: a team must name an existing player', () => reject(validateMap, map, (d) => (d.teams[0].player = 5), '$.teams[0].player', 'does not exist'));
  it('map: an object team must exist', () => reject(validateMap, map, (d) => (d.objects[0].team = 4), '$.objects[0].team', 'does not exist'));
  it('map: only rivers have a river start', () => reject(validateMap, map, (d) => (d.waterAreas[0].riverStart = 2), '$.waterAreas[0].riverStart'));
  it('map: a river needs a river start', () => reject(validateMap, map, (d) => (d.waterAreas[1].riverStart = null), '$.waterAreas[1].riverStart'));
  it('map: a player colour is #rrggbb', () => reject(validateMap, map, (d) => (d.players[1].color = 'red'), '$.players[1].color'));
  it('map: a non-finite number is rejected', () => reject(validateMap, map, (d) => (d.objects[0].angle = 'x'), '$.objects[0].angle', 'finite number'));
  it('map: a null in a non-nullable field is rejected', () => reject(validateMap, map, (d) => (d.objects[0].object = null), '$.objects[0].object'));

  it('look: more than 255 texture slots are rejected', () => reject(validateMapLook, look, (d) => (d.textures = Array.from({ length: 256 }, () => ({ type: 'zh.A', tilesAcross: 1 }))), '$.textures', 'at most 255'));
  it('look: a cliff slot must exist', () => reject(validateMapLook, look, (d) => (d.cliffUvs[0].slot = 7), '$.cliffUvs[0].slot', 'not a texture slot'));
  it('look: cliff uvs are eight numbers', () => reject(validateMapLook, look, (d) => (d.cliffUvs[0].uv = [0, 1]), '$.cliffUvs[0].uv'));
  it('look: three lights per time of day', () => reject(validateMapLook, look, (d) => d.lighting.night.terrain.pop(), '$.lighting.night.terrain', 'at least 3'));
  it('look: a missing time of day is rejected', () => reject(validateMapLook, look, (d) => delete d.lighting.evening, '$.lighting.evening', 'missing required key'));
  it('look: an unknown time of day is rejected', () => reject(validateMapLook, look, (d) => (d.timeOfDay = 'dusk'), '$.timeOfDay'));
  it('look: a null macro texture is rejected', () => reject(validateMapLook, look, (d) => (d.macroTexture = null), '$.macroTexture'));
  it('look: player colours are #rrggbb', () => reject(validateMapLook, look, (d) => (d.playerColors[0] = '#FFF'), '$.playerColors[0]'));

  it('index: ids must be sorted and unique', () => reject(validateMapIndex, mapIndex, (d) => d.maps.reverse(), '$.maps[1].id', 'sorted'));
  it('index: a duplicate id is rejected', () => reject(validateMapIndex, mapIndex, (d) => (d.maps[1].id = 'zh.alpha'), '$.maps[1].id'));
  it('index: size is a pair', () => reject(validateMapIndex, mapIndex, (d) => (d.maps[0].size = [1]), '$.maps[0].size'));

  it('terrain types: duplicate ids are rejected', () => reject(validateTerrainTypes, terrainTypes, (d) => (d.types[1].id = 'zh.GrassType1'), '$.types[1].id', 'duplicate'));
  it('terrain types: a bad texture path is rejected', () => reject(validateTerrainTypes, terrainTypes, (d) => (d.types[0].texture = '/abs.png'), '$.types[0].texture'));

  it('water: four vertex colours', () => reject(validateWaterSettings, water, (d) => d.sets.night.vertexColors.pop(), '$.sets.night.vertexColors'));
  it('water: colours are four numbers', () => reject(validateWaterSettings, water, (d) => (d.sets.morning.diffuse = [1, 1, 1]), '$.sets.morning.diffuse'));
  it('water: transparency needs the standing colour', () => reject(validateWaterSettings, water, (d) => delete d.transparency.standingColor, '$.transparency.standingColor'));
});
