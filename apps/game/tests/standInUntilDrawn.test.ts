// A unit or building is always on screen: its stand-in stays until the model can be drawn. Knowing a template's art is not that — the model still has to load, and Babylon skips a mesh
// whose shader or texture is not ready. Mission 3.4's headquarters was bare ground for seconds: its art was known before the first frame, so no stand-in was made at all.
// Real UnitLayer, SkinTemplate and SkinInstance over real Babylon (NullEngine); the models are hand-built containers, and the test decides when they load and when they are ready.
import { AssetContainer, Mesh, MeshBuilder, NullEngine, PBRMaterial, Scene, TransformNode } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import { conditionBit } from '@threat-command/packs/sim';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { MODEL_RETRY_MS, SkinTemplate } from '../src/render/skin';
import { onArtFailures } from '../src/render/artFailures';
import type { Pose } from '../src/sim/snapshotStore';
import type { TemplateInfo } from '../src/sim/protocol';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const hq: TemplateInfo = { id: 'x.Hq', kinds: ['structure'], layer: 'ground', geometry: { shape: 'box', majorRadius: 40, minorRadius: 40, height: 30 }, garrisonMax: 0, stealth: false };
const pose = (conditions = new Uint32Array(4)): Pose => ({
  id: 1, template: 'x.Hq', owner: 1, x: 100, y: 50, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions, health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0,
});
const damaged = (): Uint32Array => { const c = new Uint32Array(4); const b = conditionBit('damaged'); c[b >> 5] = 1 << (b & 31); return c; };

const state = (model: string, conditions: string[][]) => ({ model, conditions, animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [], transitionKey: null, finishKey: null, particles: [], fireBones: [], waitForFinish: false });
const unit: LoadedUnit = {
  id: 'x.Hq', pack: new MemoryPackSource({ 'models/whole.glb': new Uint8Array(1), 'models/damaged.glb': new Uint8Array(1) }), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id: 'x.Hq', warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
    parts: [{ key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
      states: [state('models/whole.glb', [[]]), state('models/damaged.glb', [['damaged']])] }],
  } as unknown as VisualStatesV1,
};

describe('the stand-in stays until the model can be drawn', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;
  let load: Record<string, () => void>;
  let fail: Record<string, () => void>;
  let compiled: Set<string>;

  beforeEach(async () => {
    engine = new NullEngine();
    scene = new Scene(engine);
    // the PBR lookup texture loads once per scene: wait for it here, so the only wait in a test is the one the test makes
    const warm = MeshBuilder.CreateBox('warm', { size: 1 }, scene);
    warm.material = new PBRMaterial('warm', scene);
    await vi.waitFor(() => expect(warm.isReady(true)).toBe(true));
    warm.dispose(false, true);
    load = {};
    fail = {};
    compiled = new Set();
    // Babylon's own answer for every mesh but the model's, which is "compiling" until the test says otherwise
    const real = Mesh.prototype.isReady;
    vi.spyOn(Mesh.prototype, 'isReady').mockImplementation(function (this: Mesh, ...args) { return this.name.startsWith('models/') && !compiled.has(this.name) ? false : real.apply(this, args); });
    const template = new SkinTemplate(unit, scene);
    const containers = new Map<string, Promise<AssetContainer>>();
    template.container = (path) => {
      let p = containers.get(path);
      if (p === undefined) {
        const c = new AssetContainer(scene);
        const root = new TransformNode('__root__', scene);
        const mat = new PBRMaterial(`${path}:mat`, scene);
        const mesh = MeshBuilder.CreateBox(path, { size: 1 }, scene);
        mesh.material = mat; mesh.parent = root;
        c.transformNodes.push(root); c.meshes.push(mesh); c.materials.push(mat);
        scene.removeTransformNode(root); scene.removeMesh(mesh); scene.removeMaterial(mat);
        p = new Promise((done, refused) => {
          load[path] = () => done(c);
          // as SkinTemplate.container does: a refused load is forgotten, so the next ask reads again
          fail[path] = () => { containers.delete(path); refused(new TypeError('Failed to fetch dynamically imported module: pbrMaterial.pure.js')); };
        });
        containers.set(path, p);
      }
      return p;
    };
    layer = new UnitLayer(scene, new Map([[hq.id, hq]]), () => '#ffffff');
    layer.expectSkins = true;
    layer.pendingStandIns = true;
    layer.setSkin('x.Hq', template); // as for a starting building: its art is known before the first frame
  });
  afterEach(() => { vi.restoreAllMocks(); scene.dispose(); engine.dispose(); });

  const frame = async (conditions?: Uint32Array): Promise<void> => {
    const o: SyncOptions = { nowMs: 0, dt: 0.016, selected: new Set(), prev: new Map(), viewer: 1, isFriend: () => true };
    layer.sync([pose(conditions)], o);
    await new Promise((r) => setTimeout(r, 0));
  };
  /** The meshes on screen that are this object's picture: the stand-in box, and each model that is shown. */
  const shown = (): string[] => scene.meshes.filter((m) => m.name === 'body1' || m.name.startsWith('models/')).filter((m) => m.isEnabled()).map((m) => m.name);

  it('while the model loads, then while its shader compiles; then the model alone', async () => {
    await frame();
    expect(shown()).toEqual(['body1']);
    load['models/whole.glb']!();
    await frame();
    await frame();
    expect(shown()).toEqual(['body1']);
    compiled.add('models/whole.glb');
    await frame();
    expect(shown()).toEqual(['models/whole.glb']);
  });

  it('a new state keeps the old picture until the new one can be drawn', async () => {
    compiled.add('models/whole.glb');
    await frame();
    load['models/whole.glb']!();
    await frame();
    await frame();
    expect(shown()).toEqual(['models/whole.glb']);
    await frame(damaged());
    expect(shown()).toEqual(['models/whole.glb']);
    load['models/damaged.glb']!();
    await frame(damaged());
    await frame(damaged());
    expect(shown()).toEqual(['models/whole.glb']);
    compiled.add('models/damaged.glb');
    await frame(damaged());
    expect(shown()).toEqual(['models/damaged.glb']);
  });

  it('a model that will not load leaves the plain stand-in, says so, and is asked for again until it arrives', async () => {
    compiled.add('models/whole.glb');
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const warned: boolean[] = [];
    const off = onArtFailures((failed) => warned.push(failed));
    await frame();
    fail['models/whole.glb']!();
    await frame();
    await frame();
    expect(shown()).toEqual(['body1']);
    expect(scene.meshes.filter((m) => m.material?.wireframe === true)).toEqual([]); // no magenta box
    expect(warned).toEqual([true]);
    now += MODEL_RETRY_MS[0]!;
    await frame();
    load['models/whole.glb']!();
    await frame();
    await frame();
    expect(shown()).toEqual(['models/whole.glb']);
    expect(warned).toEqual([true, false]);
    off();
  });
});
