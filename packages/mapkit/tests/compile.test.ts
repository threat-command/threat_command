// The compiler (docs/plans/maps-2050.md 3.3, 3.6 criteria 1 and 2, section 8 identity).
import { describe, expect, it } from 'vitest';
import { decodeCell } from '@threat-command/packs';
import { fromMapPack } from '@threat-command/sim';
import type { MapSrcV0 } from '@threat-command/packs';
import { LEGAL_MASKS, compile, decodeFolder, encodeFolder, heightByte, layersOf } from '../src';
import type { MapSrcFolder } from '../src';
import { compiledOf, folderOf, palette } from './helpers';

/** A small hand-built source that sets every field the compiler reads: 12 x 12 samples, border 2, two starts, objects of three owners, one lake, three textures, locked AI data. */
function tiny(): MapSrcFolder {
  const sx = 12;
  const sy = 12;
  const doc: MapSrcV0 = {
    schema: 'gen.map-src/0',
    meta: { id: 'test.tiny', title: 'Tiny', author: 't', description: '', game: 'fixture', requires: { palette: 'fixture', world: null }, sizeClass: 'custom', biome: 'generic.temperate', timeOfDay: 'morning', weather: 'normal', lineage: { generator: null, from: null } },
    grid: { samplesX: sx, samplesY: sy, border: 2 },
    textures: [{ type: 't.A', tilesAcross: 2 }, { type: 't.B', tilesAcross: 2 }, { type: 't.C', tilesAcross: 2 }],
    players: [{ start: [20, 20], team: null }, { start: [60, 60], team: null }],
    objects: [
      { uid: 'o1', template: 'fx.SupplyDock', pos: [40, 30], z: 0, angle: 0.5, owner: 'neutral', name: 'dock' },
      { uid: 'o2', template: 'fx.SupplyDock', pos: [30, 40], z: 2, angle: 0, owner: 'civilian', name: null },
      { uid: 'o3', template: 'fx.SupplyDock', pos: [50, 50], z: 0, angle: 1, owner: 'player2', name: null },
    ],
    water: [{ uid: 'w1', kind: 'standing', height: 12.5, points: [[10, 10], [30, 10], [30, 30], [10, 30]] }],
    roads: [], bridges: [],
    ai: { auto: false, paths: [{ label: 'center', target: 1, points: [[40, 40], [20, 20]], locked: true }], areas: [{ name: 'InnerPerimeter1', points: [[0, 0], [40, 0], [40, 40], [0, 40]], locked: true }], lanes: [] },
    lighting: null,
  };
  const height = new Uint16Array(sx * sy);
  for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) height[j * sx + i] = 256 * (40 + i);   // a slope of 0.625 units per sample
  return { doc, height, paint: new Uint8Array(sx * sy).fill(0), passability: new Uint8Array((sx - 1) * (sy - 1)) };
}

describe('compile: round trip (3.6 criterion 1)', () => {
  it('the compiled pack gives the sim the heights, cliffs, water, placements, waypoints and areas the source states', async () => {
    const f = tiny();
    f.height[5 * 12 + 5] = 256 * 90;       // a spike: its four cells are cliffs by slope
    f.passability[2 * 11 + 2] = 1;         // a forced wall on flat ground
    f.passability[8 * 11 + 8] = 2;         // a forced ramp (open) on flat ground stays open
    const c = await compile(f, { palette });
    const m = fromMapPack(c.mapInput());
    // heights: 16-bit rounds once to the runtime byte (0.625 per step); sample (i, j) is world ((i - border) * 10, (j - border) * 10)
    for (const [i, j] of [[0, 0], [3, 4], [5, 5], [11, 11]] as const) expect(m.height(i, j)).toBe(heightByte(f.height[j * 12 + i] as number) * 0.625);
    // cliffs: the spike's four cells and the forced wall; the forced-open cell is not
    for (const [i, j] of [[4, 4], [5, 4], [4, 5], [5, 5], [2, 2]] as const) expect(m.cliff(i, j), `cell ${i},${j}`).toBe(true);
    expect(m.cliff(8, 8)).toBe(false);
    expect(m.cliff(9, 2)).toBe(false);
    // water, placements (owners are neutral or the civilian player: only a player owner resolves to a name), starts, waypoints and areas
    expect(m.water).toEqual([{ polygon: [{ x: 10, y: 10 }, { x: 30, y: 10 }, { x: 30, y: 30 }, { x: 10, y: 30 }], height: 12.5 }]);
    expect(m.placements.map((p) => [p.template, p.pos.x, p.pos.y, p.yaw, p.owner, p.name ?? null])).toEqual([
      ['fx.SupplyDock', 40, 30, 0.5, 'neutral', 'dock'], ['fx.SupplyDock', 30, 40, 0, 'civilian', null], ['fx.SupplyDock', 50, 50, 1, 'player2', null],
    ]);
    // z of a placement is the ground height there plus the stored offset (the slope is 0.625 per sample, so the ground at x = 30 is 40 + 5 steps)
    expect(m.placements[1]?.pos.z).toBeCloseTo(m.height(5, 6) + 2, 1);
    expect(m.waypoints.filter((w) => w.name === 'player1Start' || w.name === 'player2Start').map((w) => [w.pos.x, w.pos.y])).toEqual([[20, 20], [60, 60]]);
    const center = m.waypoints.filter((w) => w.labels?.includes('Center1') === true);
    expect(center.map((w) => [w.pos.x, w.pos.y])).toEqual([[40, 40], [20, 20]]);
    expect(center[0]?.links).toEqual([center[1]?.name]);
    expect(m.areas?.map((a) => a.name)).toEqual(['InnerPerimeter1']);
    expect(m.civilianPlayer).toBe('civilian');
  });

  it('the pack files decode back to the same images', async () => {
    const f = tiny();
    const c = await compile(f, { palette });
    const files = c.packFiles();
    const { decodePng } = await import('@threat-command/formats');
    const h = await decodePng(files['maps/test.tiny/height.png'] as Uint8Array);
    expect(h.width).toBe(12);
    expect(Array.from(h.data)).toEqual(Array.from(c.heights));
    const cells = await decodePng(files['maps/test.tiny/cells.png'] as Uint8Array);
    expect([cells.width, cells.height, cells.channels, cells.bitDepth]).toEqual([11, 11, 4, 16]);
    expect(Array.from(cells.data)).toEqual(Array.from(c.cells));
  });

  it('refuses a paint index past the texture list, naming the sample', async () => {
    const f = tiny();
    f.paint[7] = 3;
    await expect(compile(f, { palette })).rejects.toThrow(/paint\.png sample 7,0 uses texture 3, the list has 3/);
  });
});

describe('compile: paint to cells (3.3)', () => {
  const stats = (): { approximated: number; dropped: number } => ({ approximated: 0, dropped: 0 });

  it('every corner pattern of two types compiles to masks in EA\'s 12-shape table', () => {
    const legal = new Set(LEGAL_MASKS);
    expect(legal.size).toBe(12);
    let patterns = 0;
    for (let bits = 0; bits < 16; bits++) {
      const corners = [0, 1, 2, 3].map((i) => (bits >> i) & 1) as [number, number, number, number];
      const s = stats();
      const { base, layers } = layersOf(corners, s);
      patterns++;
      expect(s).toEqual({ approximated: 0, dropped: 0 });
      for (const l of layers) expect(legal.has(l.corners), `pattern ${bits.toString(2)} gave mask ${l.corners.toString(2)}`).toBe(true);
      // the cell draws what the paint says: base, then each layer over the corners of its mask
      const drawn = [base, base, base, base];
      for (const l of layers) for (let i = 0; i < 4; i++) if (((l.corners >> i) & 1) === 1) drawn[i] = l.slot;
      expect(drawn).toEqual(corners);
    }
    expect(patterns).toBe(16);
  });

  it('no layer is ever an opposite pair: {0,2} and {1,3} are written as two single-corner layers', () => {
    for (const corners of [[0, 1, 0, 1], [1, 0, 1, 0]] as [number, number, number, number][]) {
      const { layers } = layersOf(corners, stats());
      expect(layers.length).toBe(2);
      for (const l of layers) expect([0b0101, 0b1010]).not.toContain(l.corners);
      expect(layers.map((l) => l.corners).sort()).toEqual(corners[0] === 1 ? [0b0001, 0b0100] : [0b0010, 0b1000]);
    }
  });

  it('three types reproduce exactly, four types drop the lowest non-base type and count it', () => {
    const s = stats();
    const three = layersOf([0, 1, 2, 2], s);
    expect(s.dropped).toBe(0);
    expect(three.layers.length).toBe(2);
    layersOf([0, 1, 2, 3], s);
    expect(s).toEqual({ approximated: 0, dropped: 1 });
  });

  it('an opposite pair of one type next to a second higher type cannot fit two layers and is approximated and counted', () => {
    const s = stats();
    const { layers } = layersOf([1, 0, 2, 0], s);
    for (const l of layers) expect(LEGAL_MASKS).toContain(l.corners);
    expect(s.approximated + s.dropped).toBeGreaterThan(0);
  });

  it('the compiled cells.png of a painted source decodes to cells whose base and layers match the paint', async () => {
    const f = tiny();
    f.paint[5 * 12 + 5] = 1;   // one sample of type B in a field of A: its four cells carry a single-corner layer
    const c = await compile(f, { palette });
    const cell = (i: number, j: number): ReturnType<typeof decodeCell> => {
      // cells are north-first in the pack
      const o = ((10 - j) * 11 + i) * 4;
      return decodeCell(c.cells[o] as number, c.cells[o + 1] as number, c.cells[o + 2] as number, c.cells[o + 3] as number);
    };
    expect(cell(5, 5).blend).toEqual({ slot: 1, corners: 0b0001, flip: true });    // corner 0 (SW) of cell (5, 5) is the sample
    expect(cell(4, 4).blend).toEqual({ slot: 1, corners: 0b0100, flip: true });    // corner 2 (NE) of cell (4, 4)
    expect(cell(0, 0).blend).toBeNull();
  });
});

describe('identity: logicHash (section 8)', () => {
  it('is a pure function of the source: compiling twice, and compiling the PNG round trip, give the same hash', async () => {
    const f = folderOf(1);
    const a = await compile(f, { palette });
    const b = await compile(await decodeFolder(encodeFolder(f)), { palette });
    expect(b.logicHash).toBe(a.logicHash);
    expect(a.logicHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changing one height sample changes the logicHash', async () => {
    const f = folderOf(1);
    const before = (await compiledOf(1)).logicHash;
    const edited = { ...f, height: f.height.slice() };
    const i = 130 * 261 + 130;
    edited.height[i] = (edited.height[i] as number) + 256;   // one runtime step
    expect((await compile(edited, { palette })).logicHash).not.toBe(before);
  });

  it('a change below the runtime step (under half of 256) leaves the logicHash alone: the identity is the decoded content', async () => {
    const f = folderOf(1);
    const before = (await compiledOf(1)).logicHash;
    const edited = { ...f, height: f.height.slice() };
    const i = 130 * 261 + 130;
    const v = edited.height[i] as number;
    edited.height[i] = v % 256 < 100 ? v + 20 : v - 20;
    expect(heightByte(edited.height[i] as number)).toBe(heightByte(v));
    expect((await compile(edited, { palette })).logicHash).toBe(before);
  });

  it('renaming the map leaves the logicHash, moving one prop changes it', async () => {
    const f = folderOf(1);
    const before = (await compiledOf(1)).logicHash;
    const renamed = { ...f, doc: { ...f.doc, meta: { ...f.doc.meta, title: 'Another name', author: 'someone' } } };
    expect((await compile(renamed, { palette })).logicHash).toBe(before);
    const moved = { ...f, doc: { ...f.doc, objects: f.doc.objects.map((o, k) => (k === 2 ? { ...o, pos: [o.pos[0] + 10, o.pos[1]] as [number, number] } : o)) } };
    expect((await compile(moved, { palette })).logicHash).not.toBe(before);
  });

  it('a repaint changes lookHash and not logicHash', async () => {
    const f = folderOf(1);
    const a = await compiledOf(1);
    const edited = { ...f, paint: f.paint.slice() };
    edited.paint[100 * 261 + 100] = (edited.paint[100 * 261 + 100] as number) === 0 ? 1 : 0;
    const b = await compile(edited, { palette });
    expect(b.logicHash).toBe(a.logicHash);
    expect(b.lookHash).not.toBe(a.lookHash);
    expect(b.sourceHash).not.toBe(a.sourceHash);
  });
});
