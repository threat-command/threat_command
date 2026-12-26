// The 2050 bridge kit against the sim's walkable deck (docs/plans/map-props-art.md 3): the real code kit, laid by the real BridgeLayer, read back from the meshes it draws and checked
// against the deck the sim builds from the same end points (`cornersFromEndpoints`, `BridgeGeometry.heightAt`). Art and pathing agree when the road and footpaths are where the
// sim's deck is, nothing stands up inside the walkable band (the deck minus its outer 4 units each side), and the railings stay inside those outer 4 units.
import { Mesh, NullEngine, Scene, TransformNode, VertexBuffer } from '@babylonjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BridgeTemplateV0, MapBridgeV3, RoadTypesV0 } from '@threat-command/packs';
import { BridgeGeometry, BRIDGE_FLOAT_AMOUNT, cornersFromEndpoints } from '@threat-command/sim';
import { BridgeLayer, KIT_ABUTMENT, kitPieces, type BridgeDamage } from '../src/map/bridgeLayer';
import { CodeBridgeKits } from '../src/map/bridgeKitArt';
import { bridgeKitGeometry, KIT_TOWER_RADIUS, KIT_X, kitTriangles } from '../src/map/bridgeKit2050';
import { flatGrid, groundHeight, MAP_HEIGHT_SCALE, type HeightGrid } from '../src/map/placement';
import type { ModelLoader } from '../src/render/modelLoader';

/** The walkable band: the sim leaves the outer 4 units of each side of the 60-wide deck impassable. */
const WALKABLE = 26;
/** Low debris (rubble, a crater's lip) a unit drives over; anything taller inside the band is in its way. */
const DEBRIS = 1.5;
/** The height up to which the band must be clear: taller than any 2050 unit. The lamp arms reach over the road above it. */
const CLEAR = 12;

const template = (id: string): BridgeTemplateV0 => ({ id, scale: 1, radarColor: [1, 1, 1], models: { pristine: null, damaged: null, reallyDamaged: null, broken: null }, minY: -30, maxY: 30, towers: { fromLeft: null, fromRight: null, toLeft: null, toRight: null }, scaffold: null, scaffoldSupport: null, transitionEffectsHeight: 0, numFxPerType: 0 });
const types = { schema: 'gen.roads/0', roads: [], bridges: [template('u2050.bridge.Span'), template('u2050.bridge.SpanTowers')] } as unknown as RoadTypesV0;

/** A ground rising 0.25 per sample to the east, so a bridge running east slopes. */
function rampGrid(n: number): HeightGrid {
  const heights = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) heights[y * n + x] = 40 + Math.floor(x / 4);
  return { samplesX: n, samplesY: n, border: 0, heights };
}

interface Tri { a: number[]; b: number[]; c: number[] }
/** The triangles of the meshes the layer shows (world: x, y, z up). */
function shownTriangles(scene: Scene): Tri[] {
  const out: Tri[] = [];
  for (const m of scene.meshes) {
    if (!(m instanceof Mesh) || !m.name.startsWith('bridge:') || !m.isEnabled(false)) continue;
    const p = m.getVerticesData(VertexBuffer.PositionKind) ?? [];
    const ix = m.getIndices() ?? [];
    for (let i = 0; i + 2 < ix.length; i += 3) {
      const v = (k: number): number[] => [p[k * 3] as number, p[k * 3 + 1] as number, p[k * 3 + 2] as number];
      out.push({ a: v(ix[i] as number), b: v(ix[i + 1] as number), c: v(ix[i + 2] as number) });
    }
  }
  return out;
}

/** The heights where a vertical line through (x, y) meets the triangles. */
function hitsAt(tris: readonly Tri[], x: number, y: number): number[] {
  const out: number[] = [];
  for (const { a, b, c } of tris) {
    const minx = Math.min(a[0]!, b[0]!, c[0]!), maxx = Math.max(a[0]!, b[0]!, c[0]!), miny = Math.min(a[1]!, b[1]!, c[1]!), maxy = Math.max(a[1]!, b[1]!, c[1]!);
    if (x < minx || x > maxx || y < miny || y > maxy) continue;
    const d = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (c[0]! - a[0]!) * (b[1]! - a[1]!);
    if (Math.abs(d) < 1e-9) continue;   // a vertical face: a line cannot cross it
    const u = ((x - a[0]!) * (c[1]! - a[1]!) - (c[0]! - a[0]!) * (y - a[1]!)) / d;
    const v = ((b[0]! - a[0]!) * (y - a[1]!) - (x - a[0]!) * (b[1]! - a[1]!)) / d;
    if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
    out.push(a[2]! + u * (b[2]! - a[2]!) + v * (c[2]! - a[2]!));
  }
  return out;
}

interface Case { name: string; from: [number, number]; to: [number, number]; grid: HeightGrid }
const flat = flatGrid(120, 120, 0, 48);
const ramp = rampGrid(120);
const at = (x: number, y: number, a: number, l: number): [number, number] => [x + Math.cos(a) * l, y + Math.sin(a) * l];
const CASES: Case[] = [
  { name: 'one segment, 100 long, running east', from: [200, 300], to: [300, 300], grid: flat },
  { name: 'three segments, 200 long, running north', from: [400, 150], to: [400, 350], grid: flat },
  { name: 'stretched, 254.4 long, on a diagonal', from: [300, 300], to: at(300, 300, 0.6, 254.4), grid: flat },
  { name: 'sloped, 300 long, up the ramp to the east', from: [250, 500], to: [550, 500], grid: ramp },
];

describe('the 2050 bridge kit agrees with the sim\'s walkable deck', () => {
  let engine: NullEngine; let scene: Scene; let kits: CodeBridgeKits;
  beforeAll(async () => {
    engine = new NullEngine(); scene = new Scene(engine); scene.useRightHandedSystem = true;
    kits = await CodeBridgeKits.create(scene, null);
  });
  afterAll(() => { kits.dispose(); scene.dispose(); engine.dispose(); });

  for (const c of CASES) {
    for (const tpl of ['u2050.bridge.Span', 'u2050.bridge.SpanTowers']) {
      it(`${c.name}, ${tpl}: the road and footpaths are the deck, the band is clear, the railings stand in the outer 4 units`, async () => {
        const root = new TransformNode('root', scene);
        const layer = new BridgeLayer(scene, root, {} as ModelLoader);
        try {
          const bridge = { template: tpl, from: c.from, to: c.to } as unknown as MapBridgeV3;
          const snap = await layer.build([bridge], types, c.grid, (t, s) => kits.kit(t, s));
          expect(snap.drawn).toBe(1);
          // the sim's deck from the same end points (the terrain plus the float, as the map adapter gives it)
          const z = (p: [number, number]): number => groundHeight(c.grid, p[0], p[1]) + BRIDGE_FLOAT_AMOUNT;
          const deck = new BridgeGeometry(cornersFromEndpoints({ x: c.from[0], y: c.from[1], z: z(c.from) }, { x: c.to[0], y: c.to[1], z: z(c.to) }, -30, 30, 1));
          const dx = c.to[0] - c.from[0], dy = c.to[1] - c.from[1];
          const L = Math.hypot(dx, dy);
          const f = { x: dx / L, y: dy / L }; const n = { x: -f.y, y: f.x };   // along, and across to the left (the sim's maxY side)
          for (const state of ['pristine', 'damaged', 'reallyDamaged'] as BridgeDamage[]) {
            await layer.setState(0, state);
            const tris = shownTriangles(scene);
            expect(tris.length).toBeGreaterThan(500);
            let samples = 0;
            for (let t = 1.5; t < L - 1.5; t += 2.3) {
              for (let w = -WALKABLE + 0.4; w < WALKABLE; w += 1.9) {
                const x = c.from[0] + f.x * t + n.x * w, y = c.from[1] + f.y * t + n.y * w;
                expect(deck.isPointOnBridge(x, y)).toBe(true);
                const h = deck.heightAt(x, y);
                const hits = hitsAt(tris, x, y).map((v) => v - h);
                // the surface a unit stands on: the road at the deck, a footpath half a unit up
                expect(hits.some((v) => v > -0.05 && v < 0.6), `${state}: no surface at t ${t.toFixed(1)} w ${w.toFixed(1)}; hits ${hits.map((v) => v.toFixed(2)).join(' ')}`).toBe(true);
                // nothing inside the band from just above low debris to the height of a unit
                const blocking = hits.filter((v) => v > DEBRIS && v <= CLEAR);
                expect(blocking, `${state}: something stands in the walkable band at t ${t.toFixed(1)} w ${w.toFixed(1)}`).toEqual([]);
                samples++;
              }
            }
            expect(samples).toBeGreaterThan(500);
            // every vertex that stands up inside the deck's length, from above debris to a unit's height, is in the outer 4 units: the railings, upstands and end pillars
            const { stretch } = kitPieces(Math.hypot(dx, dy, z(c.to) - z(c.from)), 2);
            let standing = 0;
            for (const tri of tris) for (const v of [tri.a, tri.b, tri.c]) {
              const t = (v[0]! - c.from[0]) * f.x + (v[1]! - c.from[1]) * f.y;
              const w = (v[0]! - c.from[0]) * n.x + (v[1]! - c.from[1]) * n.y;
              const hgt = v[2]! - deck.heightAt(v[0]!, v[1]!);
              if (t < 0.5 || t > L - 0.5 || hgt <= DEBRIS || hgt > CLEAR) continue;
              standing++;
              expect(Math.abs(w), `${state}: a vertex ${hgt.toFixed(2)} up at t ${t.toFixed(1)} is ${Math.abs(w).toFixed(2)} from the centre line`).toBeGreaterThanOrEqual(WALKABLE);
              // over the segments the deck is 60 wide: nothing but the abutments' wing walls and towers (on the bank) reaches past it
              if (state === 'pristine' && t > KIT_ABUTMENT * stretch + 0.5 && t < L - KIT_ABUTMENT * stretch - 0.5) expect(Math.abs(w)).toBeLessThanOrEqual(30.001);
            }
            expect(standing).toBeGreaterThan(200);   // the railings are there
          }
          // broken: the segments have fallen, so the span reads as the sim's closed layer: nothing at deck height at the middle of each segment
          await layer.setState(0, 'broken');
          const broken = shownTriangles(scene);
          const { pieces } = kitPieces(Math.hypot(dx, dy, z(c.to) - z(c.from)), 2);
          for (const pc of pieces.filter((p) => p.piece === 'segment')) {
            for (let w = -20; w <= 20; w += 5) {
              const x = c.from[0] + f.x * pc.centre + n.x * w, y = c.from[1] + f.y * pc.centre + n.y * w;
              const h = deck.heightAt(x, y);
              expect(hitsAt(broken, x, y).filter((v) => Math.abs(v - h) < 2), `broken: a deck is still at the middle of the segment at ${pc.centre.toFixed(1)}, w ${w}`).toEqual([]);
            }
          }
        } finally {
          // a failed case must not leave its bridge in the scene for the next one to trip over
          layer.dispose();
          root.dispose();
        }
      });
    }
  }
});

describe('the 2050 bridge kit pieces', () => {
  const STATES = ['pristine', 'damaged', 'reallyDamaged', 'broken'] as const;

  it('every segment variant in every state is within the 8k triangle budget, the abutments within 4k', () => {
    for (const s of STATES) for (const towers of [false, true]) {
      const g = bridgeKitGeometry(s, towers);
      for (const seg of g.segments) expect(kitTriangles(seg)).toBeLessThanOrEqual(8000);
      expect(kitTriangles(g.from)).toBeLessThanOrEqual(4000);
      expect(kitTriangles(g.to)).toBeLessThanOrEqual(4000);
      expect(g.segments).toHaveLength(2);
      expect(kitTriangles(g.pier)).toBeGreaterThan(0);
    }
  });

  it('the cross-section keeps its railings in the outer 4 units and the road the width of u2050.road.Asphalt', () => {
    expect(KIT_X.half).toBe(30);
    expect(KIT_X.road * 2).toBe(36);
    expect(KIT_X.walk).toBeGreaterThanOrEqual(WALKABLE);
    expect(KIT_X.railX).toBeGreaterThan(WALKABLE);
    expect(KIT_X.railX).toBeLessThan(KIT_X.half);
  });

  it('the kit is the same every time it is made (no random stream)', () => {
    const a = bridgeKitGeometry('reallyDamaged', true); const b = bridgeKitGeometry('reallyDamaged', true);
    expect(a.segments[1]![0]!.positions).toEqual(b.segments[1]![0]!.positions);
  });

  it('only SpanTowers has towers, centred a tower radius outside the deck edge on the end line', () => {
    const plain = bridgeKitGeometry('pristine', false); const towers = bridgeKitGeometry('pristine', true);
    expect(kitTriangles(towers.from)).toBeGreaterThan(kitTriangles(plain.from));
    expect(kitTriangles(towers.segments[0]!)).toBe(kitTriangles(plain.segments[0]!));
    // the tower's top: the vertices of the From piece above 12 (only the towers reach that high; the lamps are on the segments)
    const xs: number[] = []; const zs: number[] = [];
    for (const p of towers.from) for (let i = 0; i < p.positions.length; i += 3) if ((p.positions[i + 1] as number) > 12) { xs.push(p.positions[i] as number); zs.push(p.positions[i + 2] as number); }
    for (const s of [-1, 1]) {
      const side = xs.filter((x) => Math.sign(x) === s);
      expect(side.length).toBeGreaterThan(0);
      expect((Math.min(...side) + Math.max(...side)) / 2).toBeCloseTo(s * (30 + KIT_TOWER_RADIUS), 6);
    }
    expect((Math.min(...zs) + Math.max(...zs)) / 2).toBeCloseTo(-12.5, 6);
  });
});

describe('piers stand in deep water only', () => {
  let engine: NullEngine; let scene: Scene; let kits: CodeBridgeKits;
  beforeAll(async () => { engine = new NullEngine(); scene = new Scene(engine); scene.useRightHandedSystem = true; kits = await CodeBridgeKits.create(scene, null); });
  afterAll(() => { kits.dispose(); scene.dispose(); engine.dispose(); });

  const pierTris = kitTriangles(bridgeKitGeometry('pristine', false).pier);
  const bridge = { template: 'u2050.bridge.Span', from: [400, 150], to: [400, 350] } as unknown as MapBridgeV3;   // 200 long: three segments, two joints between them
  const grid = flatGrid(120, 120, 0, 48);
  const ground = 48 * MAP_HEIGHT_SCALE;
  const build = async (waterAt: ((x: number, y: number) => number | null) | null): Promise<number> => {
    const root = new TransformNode('root', scene);
    const layer = new BridgeLayer(scene, root, {} as ModelLoader);
    const snap = await layer.build([bridge], types, grid, (t, s) => kits.kit(t, s), waterAt);
    layer.dispose(); root.dispose();
    return snap.triangles;
  };

  it('a pier at each joint between two segments where the water is deeper than 6; none in shallow water, none on dry land (an overpass)', async () => {
    const dry = await build(null);
    expect(await build(() => null)).toBe(dry);
    expect(await build(() => ground + 12)).toBe(dry + 2 * pierTris);
    expect(await build(() => ground + 4)).toBe(dry);
    // water under one joint only (the river is narrower than the bridge)
    expect(await build((_x, y) => (y > 210 && y < 240 ? ground + 12 : null))).toBe(dry + pierTris);
  });

  it('the deck and the railings cast the sun shadow; the lamp lenses do not (a draw call for nothing)', async () => {
    const root = new TransformNode('root', scene);
    const layer = new BridgeLayer(scene, root, {} as ModelLoader);
    await layer.build([bridge], types, grid, (t, s) => kits.kit(t, s));
    const out: import('@babylonjs/core').AbstractMesh[] = [];
    expect(layer.casters(out, 400, 250, 500, 10)).toBe(2);
    expect(out.map((m) => m.material?.name).sort()).toEqual(['bridgeKit:cutout', 'bridgeKit:solid']);
    expect(scene.meshes.some((m) => m.name.startsWith('bridge:') && m.material?.name === 'bridgeKit:lamp' && m.isEnabled(false))).toBe(true);
    layer.dispose(); root.dispose();
  });
});
