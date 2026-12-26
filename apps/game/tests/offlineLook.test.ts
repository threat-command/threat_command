// A structure the sim flags underpowered is drawn dark (render/offline.ts), and drawn exactly as before the moment the flag clears. The state is the snapshot's `underpowered` bit; nothing here
// knows what power is. The mechanisms: the rule (`offlineWanted`), the envelope (`offlineLevelStep`), the factors per mesh (`OfflineSwap` through the layer) and the plugin on the material.
import { ArcRotateCamera, MeshBuilder, NullEngine, PBRMaterial, Scene, TransformNode, Vector3, type AbstractMesh, type StandardMaterial } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OFFLINE, OFFLINE_FLICKER, OfflineSwap, hasOfflinePlugin, tintMeshes, tintOf, offlineFactors, offlineFactorsOf, offlineLevelStep, offlineWanted } from '../src/render/offline';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import type { TemplateInfo } from '../src/sim/protocol';
import type { Pose } from '../src/sim/snapshotStore';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const info = (id: string, kinds: string[]): TemplateInfo => ({
  id, kinds, layer: 'ground', geometry: { shape: 'box', majorRadius: 30, minorRadius: 30, height: 36 }, garrisonMax: 0, stealth: false,
});
const catalog = new Map<string, TemplateInfo>([
  ['u2050.Interceptor', info('u2050.Interceptor', ['selectable', 'structure', 'powered'])],
  ['u2050.PartisanTrap', info('u2050.PartisanTrap', ['selectable'])],
  ['u2050.VenomPartisanTrap', info('u2050.VenomPartisanTrap', ['selectable'])],
  ['u2050.DecoyCamp', info('u2050.DecoyCamp', ['selectable', 'structure', 'powered', 'fsFake'])],
]);
const pose = (id: number, template: string, over: Partial<Pose> = {}): Pose => ({
  id, template, owner: 1, x: id * 80, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false, ...over,
});
const opts = (nowMs: number, dt = 0.016): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt, nowMs, prev: new Map() });
const LIT = { body: 1, emissive: 1 };

describe('the rules', () => {
  const real = { underpowered: true, ghost: false, dead: false };

  it('offlineWanted: only a finished, living, real-art, underpowered picture', () => {
    expect(offlineWanted(real, false, false, false)).toBe(true);
    expect(offlineWanted({ ...real, underpowered: false }, false, false, false)).toBe(false);
    expect(offlineWanted({ ...real, ghost: true }, false, false, false)).toBe(false);
    expect(offlineWanted({ ...real, dead: true }, false, false, false)).toBe(false);
    expect(offlineWanted(real, true, false, false)).toBe(false); // under construction
    expect(offlineWanted(real, false, true, false)).toBe(false); // a hologram
    expect(offlineWanted(real, false, false, true)).toBe(false); // a projectile
  });

  it('the envelope takes a second each way and stays in 0..1', () => {
    let l = 0;
    for (let i = 0; i < 30; i++) l = offlineLevelStep(l, true, 1 / 30);
    expect(l).toBeCloseTo(1, 5);
    expect(offlineLevelStep(l, true, 5)).toBe(1);
    expect(offlineLevelStep(0.5, false, 0.25)).toBeCloseTo(0.25, 5);
    expect(offlineLevelStep(0.1, false, 5)).toBe(0);
  });

  it('factors: untouched at 0, the dark values at 1 (hardcoded, not the constants), the flicker only when asked and only while dark', () => {
    expect(offlineFactors(0, 123, 0, true)).toEqual(LIT);
    const dark = offlineFactors(1, 123, 0, false);
    expect(dark.body).toBeCloseTo(0.42, 9);
    expect(dark.emissive).toBe(0);
    const body: number[] = [];
    const em: number[] = [];
    for (let t = 0; t < 4000; t += 50) { const f = offlineFactors(1, t, 0, true); body.push(f.body); em.push(f.emissive); }
    expect(Math.max(...body)).toBeLessThanOrEqual(0.42 + 1e-9);
    expect(Math.min(...body)).toBeLessThan(0.42 * 0.95);
    expect(Math.min(...body)).toBeGreaterThan(0.42 * (1 - OFFLINE_FLICKER.depth) - 1e-9);
    expect(Math.max(...em)).toBeGreaterThan(0.05); // the lights sputter
    expect(Math.max(...em)).toBeLessThanOrEqual(0.15);
    expect(OFFLINE.body).toBe(0.42);
  });
});

describe('the swap on meshes', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  it('apply sets per-mesh factors and puts one plugin on a shared material; clear takes the factors off and adds nothing to the scene', () => {
    const mat = new PBRMaterial('pbr', scene);
    const a = MeshBuilder.CreateBox('a', {}, scene); a.material = mat;
    const b = MeshBuilder.CreateBox('b', {}, scene); b.material = mat;
    const mats = scene.materials.length, textures = scene.textures.length;
    const swap = new OfflineSwap();
    swap.apply([a], { body: 0.4, emissive: 0 });
    expect(hasOfflinePlugin(mat)).toBe(true);
    expect(offlineFactorsOf(a)).toEqual({ body: 0.4, emissive: 0 });
    expect(offlineFactorsOf(b)).toEqual(LIT); // the same material, another mesh: not dark
    // the plugin must ask for the per-draw bind, or its uniform is never set and every structure draws black (seen in the browser)
    const plugin = mat.pluginManager?.getPlugin('Offline') as unknown as { registerForExtraEvents: boolean; hardBindForSubMesh: unknown };
    expect(plugin.registerForExtraEvents).toBe(true);
    expect(typeof plugin.hardBindForSubMesh).toBe('function');
    swap.apply([a, b], { body: 0.5, emissive: 0 });
    swap.clear();
    expect(offlineFactorsOf(a)).toEqual(LIT);
    expect(offlineFactorsOf(b)).toEqual(LIT);
    expect(swap.size).toBe(0);
    expect(scene.materials.length).toBe(mats);
    expect(scene.textures.length).toBe(textures);
  });
});

describe('a binding\'s tint on meshes', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  it('tints one mesh of a shared material; the other mesh and the material\'s albedo keep their untinted values', () => {
    const mat = new PBRMaterial('pbr', scene);
    mat.albedoColor.set(0.8, 0.7, 0.6);
    const venom = MeshBuilder.CreateBox('venom', {}, scene); venom.material = mat;
    const plain = MeshBuilder.CreateBox('plain', {}, scene); plain.material = mat;
    const mats = scene.materials.length, textures = scene.textures.length;
    tintMeshes([venom], [0.5, 1, 0.3]);
    expect(tintOf(venom)).toEqual([0.5, 1, 0.3]);
    expect(tintOf(plain)).toEqual([1, 1, 1]);
    expect(mat.albedoColor.r).toBeCloseTo(0.8, 9); expect(mat.albedoColor.g).toBeCloseTo(0.7, 9); expect(mat.albedoColor.b).toBeCloseTo(0.6, 9);
    expect(hasOfflinePlugin(mat)).toBe(true);
    expect(scene.materials.length).toBe(mats); // no clone per instance
    expect(scene.textures.length).toBe(textures);
    expect(offlineFactorsOf(venom)).toEqual(LIT); // the dimming is untouched
  });
});

describe('a tinted template in the unit layer', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;
  beforeEach(() => {
    engine = new NullEngine(); scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
    layer = new UnitLayer(scene, catalog, () => '#3366ff');
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  it('a Venom trap and a plain Partisan Trap wearing one shared material: only the Venom one is tinted', () => {
    const inner = layer as unknown as { views: Map<number, { skin: unknown; skinOf: string | null; root: TransformNode }>; skins: Map<string, unknown> };
    layer.sync([pose(1, 'u2050.PartisanTrap'), pose(2, 'u2050.VenomPartisanTrap')], opts(0));
    inner.skins.set('u2050.VenomPartisanTrap', { tint: [0.5, 1, 0.3] });
    inner.skins.set('u2050.PartisanTrap', { tint: null });
    const shared = new PBRMaterial('sharedtrap', scene);
    const meshes = [1, 2].map((id) => {
      const v = inner.views.get(id)!;
      const root = new TransformNode(`art${id}`, scene); root.parent = v.root;
      const mesh = MeshBuilder.CreateBox(`artmesh${id}`, {}, scene); mesh.parent = root; mesh.material = shared;
      v.skin = { root, update: () => undefined, dispose: () => undefined, setTeam: () => undefined };
      v.skinOf = id === 1 ? 'u2050.PartisanTrap' : 'u2050.VenomPartisanTrap';
      return mesh;
    });
    layer.sync([pose(1, 'u2050.PartisanTrap'), pose(2, 'u2050.VenomPartisanTrap')], opts(100));
    expect(tintOf(meshes[0]!)).toEqual([1, 1, 1]);
    expect(tintOf(meshes[1]!)).toEqual([0.5, 1, 0.3]);
  });
});

describe('a structure in the unit layer', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;
  beforeEach(() => {
    engine = new NullEngine(); scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
    layer = new UnitLayer(scene, catalog, () => '#3366ff');
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  /** Give a view real art: a PBR mesh under a skin root, as the skin loader leaves it. */
  function withArt(id: number): AbstractMesh {
    const inner = layer as unknown as { views: Map<number, { skin: unknown; skinOf: string | null; root: TransformNode }> };
    const v = inner.views.get(id)!;
    const root = new TransformNode(`art${id}`, scene); root.parent = v.root;
    const mesh = MeshBuilder.CreateBox(`artmesh${id}`, {}, scene); mesh.parent = root;
    mesh.material = new PBRMaterial(`artmat${id}`, scene);
    v.skin = { root, update: () => undefined, dispose: () => undefined, setTeam: () => undefined };
    v.skinOf = 'art';
    return mesh;
  }
  const standIn = (id: number): StandardMaterial => scene.getMaterialByName(`mat${id}`) as StandardMaterial;

  it('the plugin is on a powered structure\'s material before the power fails; a powered, lit one has factors of exactly 1', () => {
    layer.sync([pose(1, 'u2050.Interceptor')], opts(0));
    const mesh = withArt(1);
    layer.sync([pose(1, 'u2050.Interceptor')], opts(1000));
    expect(hasOfflinePlugin(mesh.material as PBRMaterial)).toBe(true);
    expect(offlineFactorsOf(mesh)).toEqual(LIT);
    expect(layer.offlineViews()).toBe(0);
  });

  it('an underpowered structure darkens to the dark factors and its neighbour does not', () => {
    layer.sync([pose(1, 'u2050.Interceptor'), pose(2, 'u2050.Interceptor')], opts(0));
    const m1 = withArt(1), m2 = withArt(2);
    layer.sync([pose(1, 'u2050.Interceptor', { underpowered: true }), pose(2, 'u2050.Interceptor')], opts(16, 1)); // a full second of envelope
    expect(offlineFactorsOf(m1).body).toBeCloseTo(0.42, 9);
    expect(offlineFactorsOf(m1).emissive).toBe(0);
    expect(offlineFactorsOf(m2)).toEqual(LIT);
    expect(layer.offlineViews()).toBe(1);
  });

  it('it eases in over a second, not in one frame', () => {
    layer.sync([pose(1, 'u2050.Interceptor')], opts(0));
    const m = withArt(1);
    layer.sync([pose(1, 'u2050.Interceptor', { underpowered: true })], opts(16, 0.5));
    expect(offlineFactorsOf(m).body).toBeCloseTo(1 - 0.5 * (1 - 0.42), 5);
  });

  it('when power returns the factors are exactly 1 again, with no new material or texture left behind', () => {
    layer.sync([pose(1, 'u2050.Interceptor')], opts(0));
    const m = withArt(1);
    layer.sync([pose(1, 'u2050.Interceptor')], opts(8));
    const mats = scene.materials.length, tex = scene.textures.length;
    layer.sync([pose(1, 'u2050.Interceptor', { underpowered: true })], opts(16, 1));
    expect(offlineFactorsOf(m).body).toBeLessThan(1);
    layer.sync([pose(1, 'u2050.Interceptor', { underpowered: false })], opts(32, 1));
    expect(offlineFactorsOf(m)).toEqual(LIT);
    expect(layer.offlineViews()).toBe(0);
    expect(scene.materials.length).toBe(mats);
    expect(scene.textures.length).toBe(tex);
  });

  it('a stand-in box dims its own diffuse colour and gets the very colour back', () => {
    layer.sync([pose(1, 'u2050.Interceptor')], opts(0));
    const base = standIn(1).diffuseColor.clone();
    layer.sync([pose(1, 'u2050.Interceptor', { underpowered: true })], opts(16, 1));
    expect(standIn(1).diffuseColor.r).toBeCloseTo(base.r * 0.42, 5);
    layer.sync([pose(1, 'u2050.Interceptor')], opts(32, 1));
    expect(standIn(1).diffuseColor.r).toBeCloseTo(base.r, 5);
  });

  it('a hologram, a fogged ghost and a structure under construction are never dimmed', () => {
    layer.sync([pose(1, 'u2050.DecoyCamp'), pose(2, 'u2050.Interceptor'), pose(3, 'u2050.Interceptor')], opts(0));
    const m1 = withArt(1), m2 = withArt(2), m3 = withArt(3);
    layer.sync([
      pose(1, 'u2050.DecoyCamp', { underpowered: true }), pose(2, 'u2050.Interceptor', { underpowered: true, ghost: true }),
      pose(3, 'u2050.Interceptor', { underpowered: true, construction: 40 }),
    ], opts(16, 1));
    for (const m of [m1, m2, m3]) expect(offlineFactorsOf(m)).toEqual(LIT);
    expect(layer.offlineViews()).toBe(0);
  });

  it('the 2050 flicker moves the body factor over time; Zero Hour holds it steady', () => {
    layer.sync([pose(1, 'u2050.Interceptor')], opts(0));
    const m = withArt(1);
    const run = (flicker: boolean): number[] => {
      layer.offlineFlicker = flicker;
      const out: number[] = [];
      for (let t = 0; t < 3000; t += 100) {
        layer.sync([pose(1, 'u2050.Interceptor', { underpowered: true })], opts(t, 1));
        out.push(offlineFactorsOf(m).body);
      }
      return out;
    };
    expect(new Set(run(false)).size).toBe(1);
    const moving = run(true);
    expect(Math.max(...moving) - Math.min(...moving)).toBeGreaterThan(0.02);
  });

  it('removing the view drops its factors', () => {
    layer.sync([pose(1, 'u2050.Interceptor')], opts(0));
    const m = withArt(1);
    layer.sync([pose(1, 'u2050.Interceptor', { underpowered: true })], opts(16, 1));
    expect(offlineFactorsOf(m).body).toBeLessThan(1);
    layer.sync([], opts(32));
    expect(offlineFactorsOf(m)).toEqual(LIT);
  });
});
