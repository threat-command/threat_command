// The arithmetic of the laser beams (W3DLaserDraw) and the decal shadows (W3DProjectedShadow) (WP-B).
import { describe, expect, it } from 'vitest';
import { arcPoint, laserLayers, laserWidthScale } from '../../src/render/beamMath';
import { DECAL_VERTS, decalColor, decalGrid, decalIndices, decalUvs, isDecalType } from '../../src/render/decalShadow';
import { laserOfWeapon, readPartNote, streamOfWeapon, unitNotes } from '../../src/render/partNotes';

const white: [number, number, number, number] = [1, 1, 1, 1];

describe('laser layers', () => {
  it('one beam is the inner width and the inner colour premultiplied by its alpha', () => {
    expect(laserLayers({ numBeams: 1, innerWidth: 2, outerWidth: 9, innerColor: [1, 0.5, 0, 0.5], outerColor: white })).toEqual([{ width: 2, color: [0.5, 0.25, 0, 0.5] }]);
  });

  it('five beams step from the inner to the outer width and colour: scale i / 4', () => {
    const l = laserLayers({ numBeams: 5, innerWidth: 0, outerWidth: 8, innerColor: [1, 0, 0.5, 0.5], outerColor: [0, 0, 0, 0.1] });
    expect(l.map((x) => x.width)).toEqual([0, 2, 4, 6, 8]);
    expect(l[0]!.color).toEqual([1, 0, 0.5, 0.5]);
    // layer 4: scale 1: red = 1 + 1 * (0 - 1) * 0.5 = 0.5; blue = 0.5 + (0 - 0.5) * 0.5 = 0.25; alpha = 0.5 + (0.1 - 0.5) = 0.1
    expect(l[4]!.color[0]).toBeCloseTo(0.5, 12);
    expect(l[4]!.color[2]).toBeCloseTo(0.25, 12);
    expect(l[4]!.color[3]).toBeCloseTo(0.1, 12);
  });
});

describe('laser life and arc', () => {
  it('full width for MaxIntensityLifetime, then thinning to nothing over FadeLifetime', () => {
    const look = { maxIntensityFrames: 10, fadeFrames: 20 };
    expect(laserWidthScale(look, 0)).toBe(1);
    expect(laserWidthScale(look, 10)).toBe(1);
    expect(laserWidthScale(look, 20)).toBeCloseTo(0.5, 12);
    expect(laserWidthScale(look, 30)).toBe(0);
    expect(laserWidthScale({ maxIntensityFrames: 0, fadeFrames: 0 }, 99)).toBe(1);
  });

  it('a segmented laser with ArcHeight bows: the middle joint is lifted by the full arc, the ends by cos(PI/2) = 0, and never under 2 units over the ground', () => {
    const look = { segments: 2, arcHeight: 10, segmentOverlapRatio: 0 };
    const a: [number, number, number] = [0, 0, 20];
    const b: [number, number, number] = [100, 0, 20];
    const flat = () => 0;
    expect(arcPoint(a, b, look, 0, false, flat)[2]).toBeCloseTo(20 + 0, 6); // start: dist = half length, cos(PI/2) = 0
    const mid = arcPoint(a, b, look, 0, true, flat);
    expect(mid[0]).toBeCloseTo(50, 9);
    expect(mid[2]).toBeCloseTo(30, 9);
    // over a hill the beam keeps 2 above it
    expect(arcPoint(a, b, look, 0, true, () => 100)[2]).toBe(102);
  });
});

describe('decal shadows', () => {
  it('a decal grid is 3 x 3, 8 triangles, uvs from 0 to 1 along the heading and across it', () => {
    expect(DECAL_VERTS).toBe(9);
    expect(decalIndices()).toHaveLength(24);
    const uv = decalUvs();
    expect(uv.slice(0, 2)).toEqual([0, 0]);
    expect(uv.slice(-2)).toEqual([1, 1]);
  });

  it('is centred on the object plus its offset turned by the heading, sized X x Y, and follows the ground with a lift', () => {
    const out = new Float32Array(27);
    decalGrid(out, 0, 100, 200, Math.PI / 2, [20, 10], [4, 0], (x, y) => x * 0.01 + y * 0.0);
    // heading +y: the offset (4, 0) becomes (0, 4): centre (100, 204); half X 10 runs along y, half Y 5 along -x
    const corner0 = [out[0]!, out[1]!];
    expect(corner0[0]).toBeCloseTo(100 + 5, 4); // lx = -10, ly = -5: x = cx + lx*0 - ly*1 = 105
    expect(corner0[1]).toBeCloseTo(204 - 10, 4);
    const centre = [out[12]!, out[13]!];
    expect(centre[0]).toBeCloseTo(100, 4);
    expect(centre[1]).toBeCloseTo(204, 4);
    // ground height at x = 100 is 1.0, plus the 0.6 lift
    expect(out[14]).toBeCloseTo(1.6, 4);
  });

  it('a size of 0 across takes the length (a round shadow needs one number)', () => {
    const a = new Float32Array(27);
    decalGrid(a, 0, 0, 0, 0, [12, 0], [0, 0], () => 0);
    expect(a[0]).toBeCloseTo(-6, 6);
    expect(a[1]).toBeCloseTo(-6, 6);
  });

  it('is coloured by the map shadow colour, not white (P2: the decal colour forced to white)', () => {
    expect(decalColor('#80102030')).toEqual({ rgb: [16 / 255, 32 / 255, 48 / 255], alpha: 128 / 255 });
    expect(decalColor(null)).toEqual({ rgb: [0, 0, 0], alpha: 0.5 });
    expect(decalColor('#00000000').alpha).toBe(0.5);
  });

  it('only the decal types are draped on the ground', () => {
    for (const t of ['decal', 'alphaDecal', 'additiveDecal', 'dynamicDecal', 'projection']) expect(isDecalType(t)).toBe(true);
    for (const t of ['volume', 'none']) expect(isDecalType(t)).toBe(false);
  });
});

describe('part notes', () => {
  it('reads a v1 note and refuses anything else', () => {
    expect(readPartNote('{"v":1,"loco":{"speed":3}}')?.loco).toEqual({ speed: 3 });
    expect(readPartNote('draw module X is not supported')).toBeNull();
    expect(readPartNote('{"v":2}')).toBeNull();
    expect(readPartNote(undefined)).toBeNull();
  });

  it('finds the laser and the stream of a weapon by its id with or without the zh. prefix, in any case', () => {
    const doc = { parts: [{ key: 'a', note: JSON.stringify({ v: 1, weaponLasers: { PaladinLaser: { object: 'Beam', texture: null } }, weaponStreams: { Flame: { object: 'Stream', texture: null } } }) }] };
    const n = unitNotes(doc as never);
    expect(laserOfWeapon(n, 'zh.PaladinLaser')?.object).toBe('Beam');
    expect(laserOfWeapon(n, 'paladinlaser')?.object).toBe('Beam');
    expect(laserOfWeapon(n, 'zh.Other')).toBeNull();
    expect(streamOfWeapon(n, 'zh.Flame')?.object).toBe('Stream');
  });
});
