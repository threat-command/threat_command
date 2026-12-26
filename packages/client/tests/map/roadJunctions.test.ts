// EA's road junction pass (W3DRoadBuffer.cpp) as a pure function. The expected numbers are worked by hand from the C++ (comments show the arithmetic); the layouts are synthetic.
import { describe, expect, it } from 'vitest';
import type { MapRoadV3, RoadTypesV0 } from '@threat-command/packs';
import { layoutRoads, meshesByType } from '../../src/map/roadJunctions';
import type { RoadPiece } from '../../src/map/roadJunctions';

const FLOAT = 0.625 / 8; // FLOAT_AMOUNT of loadFloat4PtSection with the stock MAP_HEIGHT_SCALE

const types = (...t: { id: string; width: number; widthInTexture?: number }[]): RoadTypesV0 => ({
  schema: 'gen.roads/0', bridges: [], roads: t.map((x) => ({ id: x.id, texture: `textures/${x.id}.png`, width: x.width, widthInTexture: x.widthInTexture ?? 1 })),
});
const seg = (type: string, from: [number, number], to: [number, number], o: { angled?: [boolean, boolean]; join?: [boolean, boolean]; tight?: boolean } = {}): MapRoadV3 =>
  ({ type, from, to, angled: o.angled ?? [false, false], join: o.join ?? [false, false], tight: o.tight ?? false });
const one = (id = 'a', width = 20) => types({ id, width });
const kinds = (pieces: readonly RoadPiece[]): string => pieces.map((p) => p.kind).join(',');
const verts = (p: RoadPiece): [number, number, number][] => { const out: [number, number, number][] = []; for (let i = 0; i < p.positions.length; i += 3) out.push([p.positions[i]!, p.positions[i + 1]!, p.positions[i + 2]!]); return out; };
const uv = (p: RoadPiece, i: number): [number, number] => [p.uvs[i * 2]!, p.uvs[i * 2 + 1]!];
const near = (a: [number, number, number][] | [number, number][], x: number, y: number): number => a.findIndex((v) => Math.abs(v[0] - x) < 1e-6 && Math.abs(v[1] - y) < 1e-6);

describe('straight strips', () => {
  it('a straight road cut into pieces keeps its width: the join of two lined-up pieces does not fly off along the road', () => {
    // the generator's lane road of seed 2173278273: lined up to the last bits, so the two pieces' edges are parallel apart from rounding (report 20261029-170836)
    const l = layoutRoads([seg('a', [1626, 1234.8], [1643.5, 1270.6]), seg('a', [1643.5, 1270.6], [1661, 1306.4]), seg('a', [1661, 1306.4], [1678.5, 1342.2])], one('a', 30));
    expect(l.pieces).toHaveLength(3);
    for (const p of l.pieces) for (const v of verts(p)) expect(Math.hypot(v[0] - 1650, v[1] - 1290)).toBeLessThan(80);
  });

  it('a hairpin of the generator draws no spike: the strips overlap at the corner', () => {
    // 150 degrees: the crossing of the edges lies four half widths out
    const l = layoutRoads([seg('a', [0, 0], [100, 0]), seg('a', [100, 0], [13, 50])], one('a', 30));
    for (const p of l.pieces) for (const v of verts(p)) expect(Math.hypot(v[0] - 100, v[1])).toBeLessThan(110);
    expect(Math.max(...l.pieces.flatMap(verts).map((v) => v[0]))).toBeLessThan(120);
  });

  it('a mitred bend still mitres: the corner of a real bend is the crossing of the edges', () => {
    // 20 degrees apart, the bend the mitre is for: both pieces share one vertex on the outside of the bend
    const l = layoutRoads([seg('a', [0, 0], [100, 0]), seg('a', [100, 0], [200, 36.4])], one('a', 30));
    const all = l.pieces.flatMap(verts).filter((v) => Math.hypot(v[0] - 100, v[1]) < 40);
    expect(new Set(all.map((v) => `${v[0].toFixed(6)},${v[1].toFixed(6)}`)).size).toBe(2);
  });

  it('a flat 100-unit segment is two columns of two vertices, with the atlas row of the straight strip', () => {
    const l = layoutRoads([seg('a', [100, 100], [200, 100])], one());
    expect(kinds(l.pieces)).toBe('straight');
    const p = l.pieces[0]!;
    // corners bl (100,90) tl (100,110) br (200,90) tr (200,110); 11 columns of which only the first and the last stay (the flat middle merges)
    expect(verts(p)).toEqual([[100, 90, FLOAT], [100, 110, FLOAT], [200, 90, FLOAT], [200, 110, FLOAT]]);
    // u = 0 + U / (4 * scale) along the road, v = 85/512 - V / (4 * scale) across it: (200,90) has U = 100 and V = -10
    expect(uv(p, 0)[0]).toBeCloseTo(0, 12);
    expect(uv(p, 0)[1]).toBeCloseTo(85 / 512 + 10 / 80, 12);
    expect(uv(p, 1)[1]).toBeCloseTo(85 / 512 - 10 / 80, 12);
    expect(uv(p, 2)[0]).toBeCloseTo(100 / 80, 12);
    expect(p.indices).toEqual([1, 0, 2, 1, 2, 3]);
  });

  it('keeps the columns where the ground bends (the merge tolerance is 1.1 height steps)', () => {
    const bump = (x: number): number => (x === 150 ? 5 : 0);
    const flat = layoutRoads([seg('a', [100, 100], [200, 100])], one());
    const bumpy = layoutRoads([seg('a', [100, 100], [200, 100])], one(), { maxCellHeight: bump });
    expect(flat.pieces[0]!.positions.length / 3).toBe(4);
    expect(bumpy.pieces[0]!.positions.length / 3).toBeGreaterThan(4);
    // every kept column floats at the highest corner of the cell, FLOAT above it
    expect(verts(bumpy.pieces[0]!).some((v) => Math.abs(v[2] - (5 + FLOAT)) < 1e-9)).toBe(true);
  });

  it('drops an identical segment given twice and chains end to end', () => {
    const l = layoutRoads([seg('a', [0, 0], [100, 0]), seg('a', [100, 0], [0, 0]), seg('a', [100, 0], [100, 100])], one());
    expect(l.segments).toBe(2);
  });
});

describe('T junction', () => {
  // A (100,200)->(200,200), B (200,200)->(300,200), C (200,200)->(200,300), scale 20
  const l = layoutRoads([seg('a', [100, 200], [200, 200]), seg('a', [200, 200], [300, 200]), seg('a', [200, 200], [200, 300])], one());

  it('makes one tee and three straight pieces (B-5: the junction pass)', () => {
    expect(l.counts).toMatchObject({ straight: 3, tee: 1, fourWay: 0, y: 0, h: 0, curve: 0, alphaJoin: 0 });
    expect(kinds(l.pieces)).toBe('straight,straight,straight,tee');
  });

  it('shortens the arms of the tee by half a road width and lays the tee over the meeting point', () => {
    const straights = l.pieces.filter((p) => p.kind === 'straight');
    const xs = straights.flatMap((p) => verts(p).map((v) => v[0])).sort((a, b) => a - b);
    // the west arm now ends at 190 and the east arm starts at 210; the stem starts at y 210
    expect(xs.some((x) => Math.abs(x - 190) < 1e-9)).toBe(true);
    expect(xs.some((x) => Math.abs(x - 210) < 1e-9)).toBe(true);
    const tee = l.pieces.find((p) => p.kind === 'tee')!;
    // teeFactor = 20 * 1.03 / 2 = 10.3, left = 10: the quad is (210.3,190) (189.7,190) (210.3,210.3) (189.7,210.3), columns merged on the flat ground
    const v = verts(tee);
    expect(v).toHaveLength(4);
    expect(near(v, 210.3, 190)).toBeGreaterThanOrEqual(0);
    expect(near(v, 189.7, 190)).toBeGreaterThanOrEqual(0);
    expect(near(v, 210.3, 210.3)).toBeGreaterThanOrEqual(0);
    expect(near(v, 189.7, 210.3)).toBeGreaterThanOrEqual(0);
  });

  it('uses the tee corner of the atlas: u = 425/512, v = 255/512 at the meeting point', () => {
    const tee = l.pieces.find((p) => p.kind === 'tee')!;
    const v = verts(tee);
    // loc (200,200), roadNormal (-1,0), roadVector (0,1): vertex (210.3,190) has V = -10.3 and U = -10
    const i = near(v, 210.3, 190);
    expect(uv(tee, i)[0]).toBeCloseTo(425 / 512 - 10 / 80, 12);
    expect(uv(tee, i)[1]).toBeCloseTo(255 / 512 + 10.3 / 80, 12);
    const k = near(v, 189.7, 210.3);
    expect(uv(tee, k)[0]).toBeCloseTo(425 / 512 + 10.3 / 80, 12);
    expect(uv(tee, k)[1]).toBeCloseTo(255 / 512 - 10.3 / 80, 12);
  });

  it('does not double-blend: no straight piece reaches into the tee', () => {
    // the strips used to overlap on the meeting point; now the arms stop at the tee's edge
    const tee = l.pieces.find((p) => p.kind === 'tee')!;
    const teeMinX = Math.min(...verts(tee).map((v) => v[0]));
    const teeMaxX = Math.max(...verts(tee).map((v) => v[0]));
    for (const s of l.pieces.filter((p) => p.kind === 'straight')) {
      const xs = verts(s).map((v) => v[0]);
      const ys = verts(s).map((v) => v[1]);
      const inside = verts(s).filter((v) => v[0] > teeMinX + 0.5 && v[0] < teeMaxX - 0.5 && v[1] > 190.5 && v[1] < 209.5);
      expect(inside, `a straight piece (x ${Math.min(...xs)}..${Math.max(...xs)}, y ${Math.min(...ys)}..${Math.max(...ys)}) has vertices in the tee`).toHaveLength(0);
    }
  });
});

describe('4-way', () => {
  const l = layoutRoads([
    seg('a', [100, 200], [200, 200]), seg('a', [200, 200], [300, 200]), seg('a', [200, 200], [200, 100]), seg('a', [200, 200], [200, 300]),
  ], one());

  it('makes one 4-way and four straight pieces, no tee', () => {
    expect(l.counts).toMatchObject({ straight: 4, fourWay: 1, tee: 0 });
  });

  it('is symmetric: width 1.03 times the road, atlas (425/512, 425/512), the arms trimmed by half a width', () => {
    const p = l.pieces.find((x) => x.kind === 'fourWay')!;
    const v = verts(p);
    // alignVector (10,0) (the symmetric piece goes right); teeFactor 10.3, left = 1.03 * 20 / 2 = 10.3: a square of 20.6 centred on (200,200) widened by 0
    expect(Math.min(...v.map((q) => q[0]))).toBeCloseTo(200 - 10.3, 6);
    expect(Math.max(...v.map((q) => q[0]))).toBeCloseTo(200 + 10.3, 6);
    expect(Math.min(...v.map((q) => q[1]))).toBeCloseTo(200 - 10.3, 6);
    expect(Math.max(...v.map((q) => q[1]))).toBeCloseTo(200 + 10.3, 6);
    // the centre of the piece sits at the atlas point (425/512, 425/512): the middle of the quad is 0.5 * 20.6 / 80 either side of it
    const i = near(v, 189.7, 189.7);
    expect(uv(p, i)[0]).toBeCloseTo(425 / 512 - 10.3 / 80, 12);
  });
});

describe('Y junction', () => {
  it('a stem forking into two legs at 45 degrees is a Y, not a tee', () => {
    const l = layoutRoads([seg('a', [200, 100], [200, 200]), seg('a', [200, 200], [300, 300]), seg('a', [200, 200], [100, 300])], one());
    expect(l.counts).toMatchObject({ straight: 3, y: 1, tee: 0, h: 0, hFlip: 0 });
    const y = l.pieces.find((p) => p.kind === 'y')!;
    // loadY: atlas (255/512, 226/512); the piece is 1.59 road widths long
    const uvs = [...Array(y.uvs.length / 2).keys()].map((i) => uv(y, i));
    expect(uvs.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...uvs.map((q) => q[0])) - Math.min(...uvs.map((q) => q[0]))).toBeCloseTo((1.59 * 20) / 80, 6);
  });

  it('a 90 degree meeting is a tee even when it is not square (T with a slanted arm is an H)', () => {
    const slanted = layoutRoads([seg('a', [100, 200], [200, 200]), seg('a', [200, 200], [300, 200]), seg('a', [200, 200], [260, 300])], one());
    expect(slanted.counts.tee + slanted.counts.h + slanted.counts.hFlip).toBe(1);
    expect(slanted.counts.y).toBe(0);
  });
});

describe('curves and corners', () => {
  // an L: (100,100)->(200,100)->(200,200), radius 1.5 * 20 = 30
  const corner = (o: Parameters<typeof seg>[3] = {}): MapRoadV3[] => [seg('a', [100, 100], [200, 100]), seg('a', [200, 100], [200, 200], o)];

  it('a 90 degree corner is three arc pieces and the straights stop 30 units short of the corner (R tan 45)', () => {
    const l = layoutRoads(corner(), one());
    // 90 / 30 = 3 steps: the first arc piece, one more from the loop, and the closing piece
    expect(l.counts).toMatchObject({ straight: 2, curve: 3 });
    const xs = l.pieces.filter((p) => p.kind === 'straight').flatMap((p) => verts(p).map((v) => v[0]));
    const ys = l.pieces.filter((p) => p.kind === 'straight').flatMap((p) => verts(p).map((v) => v[1]));
    // the west leg now ends where the arc starts (170,100); the north leg starts at (200,130)
    expect(xs.some((x) => Math.abs(x - 170) < 1e-6)).toBe(true);
    expect(ys.some((y) => Math.abs(y - 130) < 1e-6)).toBe(true);
    // curve pieces use the 4/512 column of the atlas and the radius-1.5 row 255/512
    for (const c of l.pieces.filter((p) => p.kind === 'curve')) expect(Math.min(...[...Array(c.uvs.length / 2).keys()].map((i) => uv(c, i)[0]))).toBeLessThan(4 / 512 + 0.2);
  });

  it('the tight corner takes the radius 0.5 row of the atlas and fewer units off the legs', () => {
    const l = layoutRoads(corner({ tight: true }), one());
    const curve = l.pieces.find((p) => p.kind === 'curve')!;
    const vs = [...Array(curve.uvs.length / 2).keys()].map((i) => uv(curve, i)[1]);
    expect(Math.abs((Math.min(...vs) + Math.max(...vs)) / 2 - 425 / 512)).toBeLessThan(0.2);
    const xs = l.pieces.filter((p) => p.kind === 'straight').flatMap((p) => verts(p).map((v) => v[0]));
    // radius 0.5 * 20 = 10: the legs stop 10 short of the corner
    expect(xs.some((x) => Math.abs(x - 190) < 1e-6)).toBe(true);
  });

  it('an angled corner is mitred: no arc, the legs meet on the offset lines', () => {
    const l = layoutRoads(corner({ angled: [true, false] }), one());
    expect(l.counts.curve).toBe(0);
    expect(l.counts.straight).toBe(2);
    // outer edges meet at (210,90) and inner edges at (190,110)
    const all = l.pieces.flatMap((p) => verts(p));
    expect(near(all, 210, 90)).toBeGreaterThanOrEqual(0);
    expect(near(all, 190, 110)).toBeGreaterThanOrEqual(0);
  });

  it('a shallow bend (under 0.9 steps of 30 degrees) is mitred too', () => {
    const l = layoutRoads([seg('a', [0, 0], [100, 0]), seg('a', [100, 0], [200, 20])], one());
    expect(l.counts.curve).toBe(0);
  });
});

describe('alpha joins and cross-type joins', () => {
  it('an open end flagged JOIN gets an alpha join with no other road under it', () => {
    const l = layoutRoads([seg('a', [100, 100], [200, 100], { join: [false, true] })], one());
    expect(l.counts.alphaJoin).toBe(1);
    expect(l.pieces.find((p) => p.kind === 'alphaJoin')!.joinedTo).toBeNull();
  });

  it('an end that lies on a road of another type joins along that road and the joining type is drawn on top', () => {
    const t = types({ id: 'a', width: 20 }, { id: 'b', width: 30 });
    const l = layoutRoads([seg('a', [100, 100], [200, 100], { join: [false, true] }), seg('b', [200, 0], [200, 200])], t);
    const join = l.pieces.find((p) => p.kind === 'alphaJoin')!;
    expect(join.joinedTo).toBe('b');
    // 'a' is listed first but stacked above 'b' (adjustStacking): b draws first
    expect(l.typeOrder).toEqual(['b', 'a']);
    // the join lies along the other road: its vertices share x within the half width of 'a' scaled (the road runs north-south at x 200)
    const xs = verts(join).map((v) => v[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(40);
  });

  it('puts the pieces of each type into one mesh per type, in draw order', () => {
    const t = types({ id: 'a', width: 20 }, { id: 'b', width: 30 });
    const l = layoutRoads([seg('a', [100, 100], [200, 100], { join: [false, true] }), seg('b', [200, 0], [200, 200])], t);
    const m = meshesByType(l);
    expect(m.map((x) => x.type)).toEqual(['b', 'a']);
    for (const mesh of m) { expect(mesh.indices.length % 3).toBe(0); expect(Math.max(...mesh.indices)).toBeLessThan(mesh.positions.length / 3); }
  });
});
