// A unit that stands still is not placed again (render/still.ts): per-frame code writes a transform only when it changes and recomputes a matrix only when something under it moved.
// Real Babylon (NullEngine) through the real SkinInstance and UnitLayer; a matrix "recompute" is counted by Babylon's own notification.
import { ArcRotateCamera, AssetContainer, Matrix, MeshBuilder, NullEngine, Quaternion, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { SkinInstance, SkinTemplate } from '../src/render/skin';
import { currentWorld, writeTurn, writeVector } from '../src/render/still';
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

let engine: NullEngine; let scene: Scene;
beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene); });
afterEach(() => { scene.dispose(); engine.dispose(); });

const counter = (node: TransformNode): { n: number } => { const c = { n: 0 }; node.onAfterWorldMatrixUpdateObservable.add(() => { c.n++; }); return c; };
const at = (m: Matrix): number[] => m.getTranslation().asArray().map((v) => Math.round(v * 1000) / 1000);
const pose = (x: number, over: Partial<Pose> = {}): Pose => ({
  id: 1, template: 'u.Truck', owner: 1, x, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, ...over,
});

describe('currentWorld and the writes', () => {
  const chain = (): [TransformNode, TransformNode, TransformNode] => {
    const a = new TransformNode('a', scene), b = new TransformNode('b', scene), c = new TransformNode('c', scene);
    b.parent = a; c.parent = b; b.position.x = 1; c.position.x = 2;
    return [a, b, c];
  };

  it('recomputes nothing while nothing moves, and the moved part of a chain when something does', () => {
    const [a, b, c] = chain();
    expect(at(currentWorld(c))).toEqual([3, 0, 0]);
    const na = counter(a), nb = counter(b), nc = counter(c);
    writeVector(a.position, 0, 0, 0); writeVector(c.position, 2, 0, 0);
    expect(at(currentWorld(c))).toEqual([3, 0, 0]);
    expect([na.n, nb.n, nc.n]).toEqual([0, 0, 0]);
    writeVector(b.position, 5, 0, 0); // within the same render, which a plain `computeWorldMatrix()` would not look past
    expect(at(currentWorld(c))).toEqual([7, 0, 0]);
    expect([na.n, nb.n, nc.n]).toEqual([0, 1, 1]);
  });

  it('sees a new parent, and a turn written only when it differs', () => {
    const [, , c] = chain();
    currentWorld(c);
    const other = new TransformNode('other', scene); other.position.x = 100;
    c.parent = other;
    expect(at(currentWorld(c))).toEqual([102, 0, 0]);
    writeTurn(c, Quaternion.RotationAxis(Vector3.Up(), 1));
    currentWorld(c);
    const n = counter(c);
    writeTurn(c, Quaternion.RotationAxis(Vector3.Up(), 1));
    currentWorld(c);
    expect(n.n).toBe(0);
    writeTurn(c, Quaternion.RotationAxis(Vector3.Up(), 2));
    currentWorld(c);
    expect(n.n).toBe(1);
  });
});

describe('a parked unit', () => {
  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
  const unit: LoadedUnit = {
    id: 'u.Truck', pack: new MemoryPackSource({ 'models/truck.glb': new Uint8Array(1) }), diagnostics: [],
    visualStates: {
      schema: 'gen.visual-states/1', id: 'u.Truck', warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
      parts: [{ key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
        states: [{ model: 'models/truck.glb', conditions: [[]], animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [{ slot: 'main', yawNode: 'TURRET', pitchNode: null, artYawDeg: 0, artPitchDeg: 0 }], transitionKey: null, finishKey: null, particles: [], fireBones: [], waitForFinish: false }] }],
    } as unknown as VisualStatesV1,
  };

  it('its meshes, turret and tyres are not recomputed by another frame of the same pose; a move and a turret turn still are', async () => {
    const container = new AssetContainer(scene);
    const root = new TransformNode('__root__', scene);
    const hull = MeshBuilder.CreateBox('hullmesh', { size: 1 }, scene); hull.parent = root;
    const turret = new TransformNode('TURRET', scene); turret.parent = root;
    const gun = MeshBuilder.CreateBox('gunmesh', { size: 1 }, scene); gun.parent = turret;
    const tyre = new TransformNode('TIRE_FL', scene); tyre.parent = root;
    tyre.metadata = { gltf: { extras: { gen: { wheel: { radius: 0.5 } } } } };
    const wheel = MeshBuilder.CreateBox('wheelmesh', { size: 1 }, scene); wheel.parent = tyre;
    container.transformNodes.push(root, turret, tyre);
    container.meshes.push(hull, gun, wheel);
    for (const t of container.transformNodes) scene.removeTransformNode(t);
    for (const m of container.meshes) scene.removeMesh(m);
    const template = new SkinTemplate(unit, scene);
    template.container = async () => container;
    const s = new SkinInstance(template, 'a');
    s.update(pose(10), 1 / 30);
    await settle();
    s.update(pose(10), 1 / 30);
    const shown = s.root.getChildMeshes();
    expect(shown.map((m) => m.name).sort()).toEqual(['gunmesh', 'hullmesh', 'wheelmesh']);
    for (const m of shown) m.alwaysSelectAsActiveMesh = true;
    scene.render();
    const counts = shown.map(counter);
    for (let i = 0; i < 3; i++) { s.update(pose(10), 1 / 30); scene.render(); }
    expect(counts.map((c) => c.n)).toEqual([0, 0, 0]);
    s.update(pose(10, { turretYaw: [1, 0] }), 1 / 30);
    scene.render();
    expect(Object.fromEntries(shown.map((m, i) => [m.name, counts[i]!.n]))).toEqual({ hullmesh: 0, gunmesh: 1, wheelmesh: 0 });
    s.update(pose(12, { turretYaw: [1, 0] }), 1 / 30);
    scene.render();
    expect(counts.map((c) => c.n >= 1)).toEqual([true, true, true]);
    expect(Math.round(shown[0]!.getAbsolutePosition().x)).toBe(12);
    s.dispose();
  });
});

describe('a parked unit in the unit layer', () => {
  const info: TemplateInfo = { id: 'u.Hut', kinds: ['selectable', 'structure'], layer: 'ground', geometry: { shape: 'box', majorRadius: 30, minorRadius: 30, height: 36 }, garrisonMax: 0, stealth: false };
  const opts = (nowMs: number): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs, prev: new Map() });
  const hut = (x: number): Pose => pose(x, { template: 'u.Hut' });
  type View = { skin: unknown; skinOf: string | null; root: TransformNode };

  const withArt = (layer: UnitLayer): View => {
    layer.sync([hut(10)], opts(0));
    const v = (layer as unknown as { views: Map<number, View> }).views.get(1)!;
    const art = new TransformNode('art', scene); art.parent = v.root;
    const mesh = MeshBuilder.CreateBox('artmesh', {}, scene); mesh.parent = art; mesh.alwaysSelectAsActiveMesh = true;
    v.skin = { root: art, drawn: true, update: () => undefined, dispose: () => undefined, setTeam: () => undefined };
    v.skinOf = 'art';
    return v;
  };

  it('keeps its root where it is without recomputing, and still follows a move', () => {
    const layer = new UnitLayer(scene, new Map([['u.Hut', info]]), () => '#3366ff');
    const v = withArt(layer);
    layer.sync([hut(10)], opts(16));
    scene.render();
    const root = counter(v.root);
    for (let i = 2; i < 5; i++) { layer.sync([hut(10)], opts(16 * i)); scene.render(); }
    expect(root.n).toBe(0);
    layer.sync([hut(20)], opts(100));
    scene.render();
    expect(root.n).toBe(1);
    expect(v.root.getAbsolutePosition().x).toBe(20);
  });

  it('does not walk its meshes each frame for the dimming it does not need', () => {
    const layer = new UnitLayer(scene, new Map([['u.Hut', info]]), () => '#3366ff');
    const v = withArt(layer);
    layer.sync([hut(10)], opts(16));
    const walk = vi.spyOn(v.root, 'getChildMeshes');
    for (let i = 2; i < 5; i++) layer.sync([hut(10)], opts(1000 * i));
    expect(walk).not.toHaveBeenCalled();
  });
});
