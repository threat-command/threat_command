// The modular bridge kit (docs/plans/map-props-art.md 3): abutments 25 long at each end, segments 50 long between, laid from the map's `from` to `to` point; the art's axes keep
// their handedness on the map, and a template with a kit draws it instead of the stand-in deck.
import { Mesh, NullEngine, Scene, StandardMaterial, TransformNode, VertexData } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BridgeTemplateV0, MapBridgeV3, RoadTypesV0 } from '@threat-command/packs';
import { BridgeLayer, KIT_ABUTMENT, KIT_SEGMENT, kitFrame, kitPieces, kitPoint, type BridgeKit } from '../src/map/bridgeLayer';
import { flatGrid } from '../src/map/placement';
import type { ModelLoader } from '../src/render/modelLoader';

describe('the pieces of a kit bridge', () => {
  it('a bridge 25 + 50 k + 25 long gets k segments that meet both ends with no stretch, lamps on every second segment', () => {
    for (const k of [1, 2, 3]) {
      const L = 2 * KIT_ABUTMENT + k * KIT_SEGMENT;
      const { pieces, stretch, segments } = kitPieces(L, 2);
      expect(segments).toBe(k);
      expect(stretch).toBe(1);
      expect(pieces.map((p) => p.piece)).toEqual(['from', ...Array(k).fill('segment'), 'to']);
      expect(pieces.map((p) => p.centre)).toEqual([12.5, ...Array.from({ length: k }, (_, i) => 50 + 50 * i), L - 12.5]);
      expect(pieces.filter((p) => p.piece === 'segment').map((p) => p.variant)).toEqual(Array.from({ length: k }, (_, i) => i % 2));
    }
  });

  it('a length off the grid is met exactly by stretching along the bridge; one segment variant never asks for a second', () => {
    const { pieces, stretch, segments } = kitPieces(205, 1);
    expect(segments).toBe(3);
    expect(stretch).toBeCloseTo(205 / 200, 9);
    const last = pieces[pieces.length - 1]!;
    expect(last.centre + (KIT_ABUTMENT / 2) * stretch).toBeCloseTo(205, 9);   // the far abutment's outer face lands on the end point
    expect(pieces[1]!.centre - (KIT_SEGMENT / 2) * stretch).toBeCloseTo(KIT_ABUTMENT * stretch, 9);   // the first segment starts where the abutment ends
    expect(pieces.every((p) => p.variant === 0)).toBe(true);
  });

  it('the art\'s +X, +Y, +Z land on the map as a proper rotation (no mirror), +Y up, +Z along the bridge', () => {
    const fr = kitFrame({ x: 100, y: 50, z: 10 }, { x: 100, y: 250, z: 10 });   // a bridge running north
    const det = fr.side.x * (fr.up.y * fr.forward.z - fr.up.z * fr.forward.y) - fr.side.y * (fr.up.x * fr.forward.z - fr.up.z * fr.forward.x) + fr.side.z * (fr.up.x * fr.forward.y - fr.up.y * fr.forward.x);
    expect(det).toBeCloseTo(1, 9);
    expect([fr.up.x + 0, fr.up.y + 0, fr.up.z]).toEqual([0, 0, 1]);
    // the abutment's bank face (art z -12.5) of the piece centred 12.5 along sits on the start point; the deck top (art y 0) at the start's height
    const p = kitPoint(fr, 12.5, 1, 0, 0, -12.5);
    expect([p.x, p.y, p.z].map((n) => Math.round(n * 1e6) / 1e6)).toEqual([100, 50, 10]);
    const up = kitPoint(fr, 100, 1, 0, 8, 0);
    expect(up.z).toBeCloseTo(18, 9);
  });
});

describe('a template with a kit draws the kit, merged per material', () => {
  let engine: NullEngine; let scene: Scene; let root: TransformNode;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); root = new TransformNode('root', scene); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const span: BridgeTemplateV0 = { id: 'u2050.bridge.Span', scale: 1, radarColor: [1, 1, 1], models: { pristine: null, damaged: null, reallyDamaged: null, broken: null }, minY: -30, maxY: 30, towers: { fromLeft: null, fromRight: null, toLeft: null, toRight: null }, scaffold: null, scaffoldSupport: null, transitionEffectsHeight: 0, numFxPerType: 0 } as unknown as BridgeTemplateV0;
  const types = { schema: 'gen.roads/0', roads: [], bridges: [span] } as unknown as RoadTypesV0;
  const bridge = { template: 'u2050.bridge.Span', from: [100, 100], to: [300, 100] } as unknown as MapBridgeV3;
  const quad = (z0: number, z1: number): VertexData => {
    const v = new VertexData();
    v.positions = [-30, 0, z0, 30, 0, z0, 30, 0, z1, -30, 0, z1]; v.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]; v.uvs = [0, 0, 1, 0, 1, 1, 0, 1]; v.indices = [0, 1, 2, 0, 2, 3];
    v.colors = Array(16).fill(1);
    return v;
  };

  it('two materials, two meshes whatever the length; every piece\'s triangles are there; no stand-in deck', async () => {
    const deck = new StandardMaterial('prop:bridge', scene); const rail = new StandardMaterial('prop:bridge:cards', scene);
    const kit: BridgeKit = {
      from: [{ vertexData: quad(-12.5, 12.5), material: deck }, { vertexData: quad(-12.5, 12.5), material: rail }],
      to: [{ vertexData: quad(-12.5, 12.5), material: deck }],
      segments: [[{ vertexData: quad(-25, 25), material: deck }], [{ vertexData: quad(-25, 25), material: deck }, { vertexData: quad(-25, 25), material: rail }]],
    };
    scene.useRightHandedSystem = true;   // the game's scene: a mesh left at its default would cull the kit's front faces
    const layer = new BridgeLayer(scene, root, {} as ModelLoader);
    const snap = await layer.build([bridge], types, flatGrid(400, 400, 30, 40), (t) => (t === 'u2050.bridge.Span' ? kit : null));
    expect(snap.drawn).toBe(1);
    const meshes = scene.meshes.filter((m): m is Mesh => m instanceof Mesh && m.name.startsWith('bridge:'));
    expect(meshes.map((m) => m.material?.name).sort()).toEqual(['prop:bridge', 'prop:bridge:cards']);
    expect(meshes.some((m) => m.name.includes('standin'))).toBe(false);
    // 200 long: from, 3 segments (plain, lamps, plain), to = 2 + 2 + 4 + 2 + 2 deck/rail triangles... counted per material
    const tris = (name: string): number => (meshes.find((m) => m.material?.name === name)?.getTotalIndices() ?? 0) / 3;
    expect(tris('prop:bridge')).toBe(2 * 5);
    expect(tris('prop:bridge:cards')).toBe(2 * 2);
    expect(snap.triangles).toBe(14);
    for (const m of meshes) expect(m.sideOrientation).toBe(1);
    layer.dispose();
  });

  it('the bridges cast the sun shadow: the shown meshes of the bridges near the camera, nearest first, capped', async () => {
    const deck = new StandardMaterial('prop:bridge', scene); const rail = new StandardMaterial('prop:bridge:cards', scene);
    const kit: BridgeKit = { from: [{ vertexData: quad(-12.5, 12.5), material: deck }, { vertexData: quad(-12.5, 12.5), material: rail }], to: [{ vertexData: quad(-12.5, 12.5), material: deck }], segments: [[{ vertexData: quad(-25, 25), material: deck }]] };
    const far = { template: 'u2050.bridge.Span', from: [3000, 100], to: [3200, 100], name: 'far' } as unknown as MapBridgeV3;
    const near = { ...bridge, name: 'near' } as unknown as MapBridgeV3;
    const layer = new BridgeLayer(scene, root, {} as ModelLoader);
    await layer.build([far, near], types, flatGrid(4000, 400, 30, 40), (t) => (t === 'u2050.bridge.Span' ? kit : null));
    const out: import('@babylonjs/core').AbstractMesh[] = [];
    expect(layer.casters(out, 200, 100, 600, 10)).toBe(2);   // the near bridge's two meshes; the far one is 2,900 away
    expect(out.every((m) => m.name.startsWith('bridge:near:'))).toBe(true);
    const both: import('@babylonjs/core').AbstractMesh[] = [];
    expect(layer.casters(both, 1600, 100, 1500, 3)).toBe(4);   // both bridges in reach, the cap keeps three, the nearer bridge's first
    expect(both.map((m) => m.name.split(':')[1])).toEqual(['near', 'near', 'far']);
    const all: import('@babylonjs/core').AbstractMesh[] = [];
    layer.casters(all, 2900, 100, 600, 10);
    expect(all[0]!.name.startsWith('bridge:far:')).toBe(true);
    layer.dispose();
  });

  it('without a kit the template keeps the stand-in deck', async () => {
    const layer = new BridgeLayer(scene, root, {} as ModelLoader);
    await layer.build([bridge], types, flatGrid(400, 400, 30, 40), () => null);
    expect(scene.meshes.some((m) => m.name.endsWith(':standin'))).toBe(true);
    layer.dispose();
  });
});
