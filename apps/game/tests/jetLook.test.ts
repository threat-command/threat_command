// The Nomad's jet pack look (docs/plans/NOMAD_JETPACK_2026-11-08.md, piece B): the rules are pure and tested alone; the layer is driven through `UnitLayer.sync` on a NullEngine with a
// skin that has no model (the fallback plume) and one whose parts carry NOZZLE bones (a plume per node, along the node's +X). Each assertion names the thing it pins.
import { ArcRotateCamera, NullEngine, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { conditionBit } from '@threat-command/packs/sim';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { SkinTemplate } from '../src/render/skin';
import type { Pose } from '../src/sim/snapshotStore';
import type { TemplateInfo } from '../src/sim/protocol';
import { jetPlume, jetStage, nozzleName } from '../src/render/jetRules';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const bitSet = (names: string[]): Uint32Array => {
  const w = new Uint32Array(4);
  for (const n of names) { const b = conditionBit(n); w[b >> 5] = ((w[b >> 5] ?? 0) | (1 << (b & 31))) >>> 0; }
  return w;
};
const pose = (id: number, template: string, over: Partial<Pose> = {}): Pose => ({
  id, template, owner: 1, x: 100 + id * 10, y: 50, z: 80, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: true, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, ...over,
});
const opts = (nowMs = 0, dt = 0.016): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt, nowMs, prev: new Map() });
const info = (kinds: string[], g = { shape: 'box' as const, majorRadius: 6, minorRadius: 6, height: 10 }): TemplateInfo => ({ kinds, geometry: g } as unknown as TemplateInfo);
const emptyUnit = (id: string): LoadedUnit => ({
  id, pack: new MemoryPackSource({}), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id, warnings: [], shadow: { type: 'none', texture: null, size: [0, 0], offset: [0, 0] },
    parts: [{
      key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, transitions: [], procedural: null, recoil: null, trackMarks: null,
      states: [{ conditions: [[]], model: `models/${id}.glb`, animations: [], animationMode: 'loop', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], transitionKey: null, finishKey: null, turrets: [] }],
    }],
  } as unknown as VisualStatesV1,
});

describe('jet rules (pure)', () => {
  it('the afterburner (lift, descent) wins over the cruise exhaust; neither is none', () => {
    expect(jetStage(bitSet([]))).toBe('none');
    expect(jetStage(bitSet(['jetExhaust']))).toBe('cruise');
    expect(jetStage(bitSet(['jetAfterburner']))).toBe('burn');
    expect(jetStage(bitSet(['jetAfterburner', 'jetExhaust']))).toBe('burn');
  });

  it('the lift and descent put out a heavier flame and smoke than the cruise; nozzles are numbered NOZZLE01 up', () => {
    const burn = jetPlume('burn', ['infantry'], 10);
    const cruise = jetPlume('cruise', ['infantry'], 10);
    expect(burn.flame).toBeGreaterThan(cruise.flame);
    expect(burn.smoke).toBeGreaterThan(cruise.smoke);
    expect(burn.size).toBeGreaterThan(cruise.size);
    expect(cruise.flame).toBeGreaterThan(0);
    expect(nozzleName(0)).toBe('NOZZLE01');
    expect(nozzleName(2)).toBe('NOZZLE03');
  });

  it('only infantry: a vehicle, an aircraft holding the same conditions, and no stage put out nothing', () => {
    const none = { flame: 0, smoke: 0, size: 0, speed: 0 };
    expect(jetPlume('burn', ['aircraft', 'canAttack'], 10)).toEqual(none);
    expect(jetPlume('cruise', ['vehicle'], 10)).toEqual(none);
    expect(jetPlume('none', ['infantry'], 10)).toEqual(none);
  });
});

describe('the unit layer: the jet pack', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const make = (procedural = true): UnitLayer => {
    const catalog = new Map<string, TemplateInfo>([['u.Nomad', info(['infantry', 'selectable'])], ['u.Flint', info(['aircraft', 'selectable'])]]);
    const layer = new UnitLayer(scene, catalog, () => '#3366ff');
    layer.expectSkins = true;
    layer.procedural = procedural;
    layer.setSkin('u.Nomad', new SkinTemplate(emptyUnit('u.Nomad'), scene, { scale: 1 }));
    layer.setSkin('u.Flint', new SkinTemplate(emptyUnit('u.Flint'), scene));
    return layer;
  };
  const run = (layer: UnitLayer, p: Pose, seconds = 1): UnitLayer => {
    for (let t = 0; t < seconds * 1000; t += 50) layer.sync([p], opts(t, 0.05));
    return layer;
  };

  it('a Nomad in the lift flames and smokes from the middle of his back (a model with no NOZZLE bones)', () => {
    const layer = run(make(), pose(1, 'u.Nomad', { conditions: bitSet(['jetAfterburner']) }));
    expect(layer.puffs.countOf('fire')).toBeGreaterThan(5);
    expect(layer.puffs.countOf('smoke')).toBeGreaterThan(0);
  });

  it('the cruise is lighter than the lift', () => {
    const lift = run(make(), pose(1, 'u.Nomad', { conditions: bitSet(['jetAfterburner']) })).puffs.countOf('fire');
    const cruise = run(make(), pose(1, 'u.Nomad', { conditions: bitSet(['jetExhaust']) })).puffs.countOf('fire');
    expect(cruise).toBeGreaterThan(0);
    expect(cruise).toBeLessThan(lift);
  });

  it('on the ground (no condition), for an aircraft with the same conditions, and in Zero Hour (engine looks off) there is none', () => {
    expect(run(make(), pose(1, 'u.Nomad')).puffs.count()).toBe(0);
    expect(run(make(), pose(1, 'u.Flint', { conditions: bitSet(['jetAfterburner']) })).puffs.count()).toBe(0);
    expect(run(make(false), pose(1, 'u.Nomad', { conditions: bitSet(['jetAfterburner']) })).puffs.count()).toBe(0);
  });

  it('a model with NOZZLE bones puts a plume out of each, along the node\'s +X axis, and none from the back', () => {
    const layer = make();
    const p = pose(1, 'u.Nomad', { conditions: bitSet(['jetExhaust']) });
    layer.sync([p], opts(0, 0.05)); // makes the view
    const rt = layer.skinOf(1)!.skin as unknown as { parts: { nodes: Map<string, TransformNode> }[] };
    const left = new TransformNode('NOZZLE01', scene);
    const right = new TransformNode('nozzle02', scene); // any case
    left.position.set(100, 80, 40);
    right.position.set(100, 80, -40);
    // rotated a quarter turn about the vertical: local +X now points along scene +Z (exhaust toward +Z)
    left.rotation.y = -Math.PI / 2;
    right.rotation.y = -Math.PI / 2;
    rt.parts[0]!.nodes.set('NOZZLE01', left);
    rt.parts[0]!.nodes.set('nozzle02', right);
    for (let t = 50; t < 1000; t += 50) layer.sync([p], opts(t, 0.05));
    const live = (layer.puffs as unknown as { live: { kind: string; x: number; z: number; vx: number; vy: number; vz: number }[] }).live.filter((q) => q.kind === 'fire');
    expect(live.length).toBeGreaterThan(5);
    for (const q of live) {
      expect(q.vz).toBeGreaterThan(40); // along +X of the node = scene +Z
      expect(Math.abs(q.vx)).toBeLessThan(1);
      expect(Math.abs(q.vy)).toBeLessThan(1);
    }
    // two nozzles 80 apart: the plumes start on both sides, so the cloud is wider than one nozzle's drift
    const zs = live.map((q) => q.z);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(80);
  });
});
