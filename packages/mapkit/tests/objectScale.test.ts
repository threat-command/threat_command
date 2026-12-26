// A map object's own `scale` (MapSrcObjectV0.scale): the source schema and validator take it inside 0.5 to 3 and on props only, the compiler writes it to the compiled object, and, because the sim
// scales the footprint with it, it is in `logicHash`. A map with no scale compiles to the hash it always had and has no `scale` key.
import { describe, expect, it } from 'vitest';
import { MAX_OBJECT_SCALE, MIN_OBJECT_SCALE, MAX_MAP_DECOR, MAP_DECOR_TEMPLATES, validateMapSrc } from '@threat-command/packs';
import type { MapSrcObjectV0 } from '@threat-command/packs';
import { cloneFolder, compile } from '../src';
import type { MapSrcFolder } from '../src';
import { legacyCompiledOf, legacyFolderOf, palette } from './helpers';

const PLAIN_FIRST_LIGHT = '3b831f07e4debc80eedfb13c25a71886090a708ebc3c4700a9751dad5f4c8fad';
const hospital = (scale?: number, template = 'u2050.prop.Hospital'): MapSrcObjectV0 => ({ uid: 'sc1', template, pos: [500, 520], z: 0, angle: 0.4, owner: 'neutral', name: null, ...(scale === undefined ? {} : { scale }) });
const withObject = (o: MapSrcObjectV0): MapSrcFolder => { const f = cloneFolder(legacyFolderOf(1)); f.doc.objects.push(o); return f; };
const faults = (o: MapSrcObjectV0): string[] => validateMapSrc(withObject(o).doc).errors.map((e) => `${e.path}: ${e.message}`);

describe('object scale in the source', () => {
  it('takes 0.5 to 3 on a prop and nothing outside it', () => {
    expect(MIN_OBJECT_SCALE).toBe(0.5);
    expect(MAX_OBJECT_SCALE).toBe(3);
    for (const s of [0.5, 1, 1.6, 3]) expect(faults(hospital(s))).toEqual([]);
    for (const s of [0.49, 3.01, 0, -1, Number.NaN]) expect(faults(hospital(s)).join('|')).toMatch(/\.scale: not a number from 0.5 to 3/);
    expect(faults({ ...hospital(), scale: '2' as unknown as number }).join('|')).toMatch(/\.scale: not a number/);
  });

  it('refuses a scale on anything that is not a prop (a unit or a dock would be drawn at its own size)', () => {
    expect(faults(hospital(2, 'u2050.SupplyDock')).join('|')).toMatch(/only a prop/);
    expect(faults(hospital(undefined, 'u2050.SupplyDock'))).toEqual([]);
  });
});

describe('object scale in the compiled map', () => {
  it('is written to the compiled object, in logicHash, and absent when there is none', async () => {
    const plain = await compile(withObject(hospital()), { palette });
    const big = await compile(withObject(hospital(1.6)), { palette });
    const bigger = await compile(withObject(hospital(2)), { palette });
    const objOf = (c: typeof plain) => c.map.objects[c.map.objects.length - 1]!;
    expect(objOf(plain)).not.toHaveProperty('scale');
    expect(objOf(big).scale).toBe(1.6);
    expect(big.logicHash).not.toBe(plain.logicHash);
    expect(bigger.logicHash).not.toBe(big.logicHash);
    expect((await compile(withObject(hospital(1.6)), { palette })).logicHash).toBe(big.logicHash);
  });

  it('a map with no scaled object keeps the hash it had', async () => {
    expect((await legacyCompiledOf(1)).logicHash).toBe(PLAIN_FIRST_LIGHT);
  });
});

describe('decor takes the scatter pieces the hero maps move out of the object list', () => {
  it('names them', () => {
    for (const t of ['BushLow', 'BushTall', 'RockSmall', 'StreetLight']) expect(MAP_DECOR_TEMPLATES).toContain(t);
    expect(MAX_MAP_DECOR).toBeGreaterThanOrEqual(20_000);
  });
});
