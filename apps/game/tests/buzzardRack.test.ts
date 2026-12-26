// The Buzzard's art has three Ticks on its rack and two pictures: all of them (`loaded`) and none. It showed three until the last one had gone; the rack now shows as many as the snapshot has
// inside it. The production seam: UnitLayer.sync -> SkinInstance.
import { AssetContainer, MeshBuilder, NullEngine, Scene, TransformNode } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import { conditionBit } from '@threat-command/packs/sim';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { SkinTemplate } from '../src/render/skin';
import { UnitLayer, type SyncOptions } from '../src/render/units';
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

const LOADED = conditionBit('loaded');
const BUZZARD = 'u2050.Buzzard', TICK = 'u2050.Tick';
const box = { shape: 'box', majorRadius: 14, minorRadius: 14, height: 8 };
const catalog = new Map([
  [BUZZARD, { kinds: ['selectable', 'vehicle', 'aircraft', 'transport'], layer: 'air', geometry: box }],
  [TICK, { kinds: ['selectable', 'vehicle', 'latcher'], layer: 'ground', geometry: box }],
]) as unknown as Map<string, TemplateInfo>;

const picture = (conditions: string[][], hiddenNodes: string[]) => ({
  model: 'models/buzzard.glb', conditions, animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes, turrets: [], transitionKey: null, finishKey: null,
  particles: [], fireBones: [], waitForFinish: false,
});
const unit: LoadedUnit = {
  id: BUZZARD, pack: new MemoryPackSource({ 'models/buzzard.glb': new Uint8Array(1) }), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id: BUZZARD, warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
    parts: [{
      key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
      states: [picture([[]], ['TICK1', 'TICK2', 'TICK3']), picture([['loaded']], [])],
    }],
  } as unknown as VisualStatesV1,
};

const pose = (over: Partial<Pose>): Pose => ({
  id: 1, template: BUZZARD, owner: 1, x: 500, y: 700, z: 60, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(8), health: 1,
  veterancy: 'regular', dead: false, airborne: true, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0, ...over,
} as Pose);
const carried = (id: number, over: Partial<Pose> = {}): Pose => pose({ id, template: TICK, contained: true, ...over });

describe('the Buzzard\'s rack', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;
  beforeEach(() => {
    engine = new NullEngine(); scene = new Scene(engine);
    layer = new UnitLayer(scene, catalog, () => '#3366ff');
    layer.modelFit = true;
    const model = new AssetContainer(scene);
    const root = new TransformNode('__root__', scene);
    const hull = MeshBuilder.CreateBox('HULL', { size: 1 }, scene); hull.parent = root;
    model.transformNodes.push(root); model.meshes.push(hull);
    for (const i of [1, 2, 3]) {
      const rack = new TransformNode(`TICK${i}`, scene); rack.parent = root;
      const mesh = MeshBuilder.CreateBox(`TICK${i}_MESH`, { size: 1 }, scene); mesh.parent = rack;
      model.transformNodes.push(rack); model.meshes.push(mesh);
    }
    for (const n of model.transformNodes) scene.removeTransformNode(n);
    for (const m of model.meshes) scene.removeMesh(m);
    const template = new SkinTemplate(unit, scene, { scale: 4.852 });
    template.container = async () => model;
    layer.setSkin(BUZZARD, template);
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const show = async (poses: Pose[]): Promise<string> => {
    const map = new Map(poses.map((p) => [p.id, p]));
    const o: SyncOptions = { selected: new Set(), hovered: null, viewer: 1, isFriend: () => true, dt: 1 / 60, nowMs: 0, prev: map, cur: map };
    layer.sync(poses, o);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    layer.sync(poses, o);
    const nodes = layer.skinOf(1)!.skin.root.getChildTransformNodes(false);
    return [1, 2, 3].map((i) => (nodes.find((n) => n.name.endsWith(`TICK${i}`))!.isEnabled(false) ? '#' : '-')).join('');
  };
  const buzzard = (loaded: boolean): Pose => {
    const conditions = new Uint32Array(8);
    if (loaded) conditions[LOADED >> 5] = 1 << (LOADED & 31);
    return pose({ conditions });
  };

  it('shows one Tick fewer for each that drops, and one more when one is built', async () => {
    expect(await show([buzzard(true), carried(2), carried(3), carried(4)])).toBe('###');
    expect(await show([buzzard(true), carried(2), carried(3), carried(4, { contained: false, x: 520 })])).toBe('##-');
    expect(await show([buzzard(true), carried(2)])).toBe('#--');
    expect(await show([buzzard(false)])).toBe('---');
    expect(await show([buzzard(true), carried(5)])).toBe('#--');
  });

  it('does not count another carrier\'s Ticks', async () => {
    expect(await show([buzzard(true), carried(2), pose({ id: 9, x: 540 }), carried(3, { x: 540 }), carried(4, { owner: 2 })])).toBe('#--');
  });
});
