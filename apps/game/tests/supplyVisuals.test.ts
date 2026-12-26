// Supply visuals in the client (docs/components/supply-visuals.md): what the snapshot carries into a pose, the winch and bundle of a flying gatherer drawn over the dock timings, crates on the
// bed of a ground gatherer, the stock of a supply source, and the numbered boxes of a pile that hide as it is drained.
import { MeshBuilder, NullEngine, Scene, TransformNode } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { SkinInstance, SkinTemplate } from '../src/render/skin';
import { dockStockShown } from '../src/render/standIns';
import { blendPose, posesOf, type Pose } from '../src/sim/snapshotStore';
import { supplyFactsOf } from '../src/sim/supplyFacts';
import type { TemplateInfo } from '../src/sim/protocol';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const pose = (id: number, template: string, over: Partial<Pose> = {}): Pose => ({
  id, template, owner: 1, x: 100, y: 50, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0, ...over,
});
const opts = (): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs: 0, prev: new Map() });

const ferry: TemplateInfo = {
  id: 'x.Ferry', kinds: ['aircraft'], layer: 'air', geometry: { shape: 'box', majorRadius: 20, minorRadius: 6, height: 12 }, garrisonMax: 0, stealth: false,
  supply: { role: 'carrier', max: 8 },
};
const hauler: TemplateInfo = {
  id: 'x.Hauler', kinds: ['vehicle'], layer: 'ground', geometry: { shape: 'box', majorRadius: 18, minorRadius: 8, height: 14 }, garrisonMax: 0, stealth: false,
  supply: { role: 'carrier', max: 4 },
};
const dock: TemplateInfo = {
  id: 'x.Dock', kinds: ['structure', 'supplySource'], layer: 'ground', geometry: { shape: 'box', majorRadius: 20, minorRadius: 20, height: 10 }, garrisonMax: 0, stealth: false,
  supply: { role: 'stock', max: 400 },
};

describe('the snapshot reaches the pose', () => {
  it('supply and the gather byte arrive as a count, a mode and a progress', () => {
    const snap = {
      count: 1, id: new Uint32Array([7]), templateTable: ['x.Ferry'], template: new Uint16Array([0]), owner: new Uint8Array([1]), pos: new Float32Array([1, 2, 3]), yaw: new Float32Array([0]),
      turretYaw: new Float32Array(2), turretPitch: new Float32Array(2), conditions: new Uint32Array(4), health: new Float32Array([1]), veterancy: new Uint8Array(1), flags: new Uint8Array(1),
      construction: new Float32Array([-1]), supply: new Uint16Array([5]), gather: new Uint8Array([(2 << 6) | 63]),
    } as unknown as Parameters<typeof posesOf>[0];
    const p = posesOf(snap).get(7)!;
    expect([p.supply, p.gatherMode, p.gatherProgress]).toEqual([5, 'deliver', 1]);
  });

  it('the progress eases between two ticks of one interval, and takes the new value when the interval starts over', () => {
    const a = pose(1, 'x.Ferry', { gatherMode: 'gather', gatherProgress: 0.2 });
    const b = pose(1, 'x.Ferry', { gatherMode: 'gather', gatherProgress: 0.3 });
    expect(blendPose(a, b, 0.5).gatherProgress).toBeCloseTo(0.25, 9);
    const wrap = pose(1, 'x.Ferry', { gatherMode: 'gather', gatherProgress: 0.02 });
    expect(blendPose(b, wrap, 0.5).gatherProgress).toBe(0.02);
    const other = pose(1, 'x.Ferry', { gatherMode: 'deliver', gatherProgress: 0.4 });
    expect(blendPose(b, other, 0.5).gatherProgress).toBe(0.4);
  });
});

describe('a template\'s part in the supply economy', () => {
  it('reads carriers (truck, worker, Chinook), warehouses and centers from the components', () => {
    expect(supplyFactsOf([{ type: 'ai.chinook', config: { maxBoxes: 8 } }])).toEqual({ role: 'carrier', max: 8 });
    expect(supplyFactsOf([{ type: 'ai.supplyTruck', config: { maxBoxes: 4 } }])).toEqual({ role: 'carrier', max: 4 });
    expect(supplyFactsOf([{ type: 'ai.worker', config: { maxBoxes: 1 } }])).toEqual({ role: 'carrier', max: 1 });
    expect(supplyFactsOf([{ type: 'dock.supplyWarehouse', config: { startingBoxes: 400 } }])).toEqual({ role: 'stock', max: 400 });
    expect(supplyFactsOf([{ type: 'dock.supplyCenter', config: {} }])).toEqual({ role: 'center', max: 0 });
    expect(supplyFactsOf([{ type: 'ai.basic', config: {} }])).toBeUndefined();
    expect(supplyFactsOf([{ type: 'ai.worker', config: { maxBoxes: 0 } }])).toBeUndefined(); // a dozer that carries nothing
  });
});

describe('supply visuals in the unit layer', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
  });
  afterEach(() => {
    scene.dispose();
    engine.dispose();
  });
  const layerOf = (...infos: TemplateInfo[]): UnitLayer => new UnitLayer(scene, new Map(infos.map((i) => [i.id, i])), () => '#3366ff');

  it('a flier lowers its line over the first part of a gather interval, with the claw reaching the ground, and winds it up with the crate', () => {
    const layer = layerOf(ferry);
    const at = (progress: number, supply = 2) => {
      layer.sync([pose(1, 'x.Ferry', { z: 30, airborne: true, supply, gatherMode: 'gather', gatherProgress: progress })], opts());
      return layer.supplyProbe(1)!.rig!;
    };
    const start = at(0);
    expect(start.clawLine).toBeLessThan(0.1);
    const mid = at(0.2);
    expect(mid.clawLine).toBeGreaterThan(5);
    expect(mid.clawLine).toBeLessThan(30);
    const bottom = at(0.4);
    expect(bottom.clawLine).toBeGreaterThan(mid.clawLine);
    expect(bottom.clawLine).toBeGreaterThan(20); // the aircraft hovers 30 above the ground: the line reaches nearly all of it
    expect(bottom.clawLine).toBeLessThanOrEqual(30);
    expect(bottom.held).toBe(true);
    const lifting = at(0.7);
    expect(lifting.clawLine).toBeLessThan(bottom.clawLine);
    expect(lifting.held).toBe(true);
    const done = at(0.99);
    expect(done.clawLine).toBeLessThan(0.1);
    // the bundle under it holds what the unit carries
    expect(done.bundleCrates).toBe(2);
    expect(at(0.5, 5).bundleCrates).toBe(5);
  });

  it('a flier with nothing to do keeps the line stowed and the bundle under it', () => {
    const layer = layerOf(ferry);
    layer.sync([pose(1, 'x.Ferry', { z: 100, airborne: true, supply: 3 })], opts());
    const r = layer.supplyProbe(1)!.rig!;
    expect(r.clawLine).toBe(0);
    expect(r.held).toBe(false);
    expect(r.bundleCrates).toBe(3);
    expect(r.grounded).toBe(false);
    layer.sync([pose(1, 'x.Ferry', { z: 100, airborne: true, supply: 0 })], opts());
    expect(layer.supplyProbe(1)!.rig!.bundleCrates).toBe(0);
  });

  it('at a supply center the bundle is lowered on the sling, set down and left standing while the sling climbs', () => {
    const layer = layerOf(ferry);
    const at = (progress: number) => {
      layer.sync([pose(1, 'x.Ferry', { z: 30, airborne: true, supply: 8, gatherMode: 'deliver', gatherProgress: progress })], opts());
      return layer.supplyProbe(1)!.rig!;
    };
    const stowed = at(0);
    const lowering = at(0.25);
    expect(lowering.sling).toBeGreaterThan(stowed.sling + 3);
    expect(lowering.grounded).toBe(false);
    const down = at(0.5);
    expect(down.grounded).toBe(true);
    const sitting = scene.transformNodes.find((n) => n.name.endsWith('Bundle'))!;
    expect(sitting.parent).toBeNull(); // on the ground, no longer hanging from the aircraft
    const climbing = at(0.8);
    expect(climbing.grounded).toBe(true);
    expect(climbing.sling).toBeLessThan(down.sling);
    const delivered = at(0.995);
    expect(delivered.grounded).toBe(true);
    expect(sitting.scaling.x).toBeLessThan(0.1); // taken by the center
    // the cycle ends: the unit holds nothing and the sling hangs short again
    const after = (layer.sync([pose(1, 'x.Ferry', { z: 30, airborne: true, supply: 0 })], opts()), layer.supplyProbe(1)!.rig!);
    expect(after.grounded).toBe(false);
    expect(after.bundleCrates).toBe(0);
    expect(sitting.parent).not.toBeNull();
    // and it hangs under the aircraft again, not where it was left standing (pose at x 100, y 50 = scene x 100, z -50)
    sitting.computeWorldMatrix(true);
    const where = sitting.getAbsolutePosition();
    expect(Math.hypot(where.x - 100, where.z + 50)).toBeLessThan(30);
    expect(where.y).toBeGreaterThan(0);
  });

  it('a supply source whose art paints its crates on gets a pile beside it that shrinks as the stock is drained', () => {
    const layer = layerOf(dock);
    layer.setSkin('x.Dock', new SkinTemplate({ id: 'x.Dock', pack: new MemoryPackSource({}), diagnostics: [], visualStates: { schema: 'gen.visual-states/1', id: 'x.Dock', parts: [], warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 } } as unknown as VisualStatesV1 }, scene));
    layer.sync([pose(5, 'x.Dock', { supply: 400 })], opts());
    // the art's model has loaded (a box the size of the dock stands in for it)
    const body = MeshBuilder.CreateBox('art', { width: 40, depth: 40, height: 10 }, scene);
    body.parent = layer.skinOf(5)!.skin.root;
    const shown = (supply: number): number => {
      layer.sync([pose(5, 'x.Dock', { supply })], opts());
      return scene.meshes.filter((m) => /^sup5Bed\d+$/.test(m.name) && m.isEnabled()).length;
    };
    expect(shown(400)).toBe(18);
    expect(shown(200)).toBe(9);
    expect(shown(3)).toBe(1);
    expect(shown(0)).toBe(0);
    expect(shown(400)).toBe(18);
  });

  it('over a supply building the line reaches the building\'s top, not the ground inside it', () => {
    const depot: TemplateInfo = { id: 'x.Depot', kinds: ['structure'], layer: 'ground', geometry: { shape: 'box', majorRadius: 44, minorRadius: 44, height: 24 }, garrisonMax: 0, stealth: false, supply: { role: 'center', max: 0 } };
    const layer = layerOf(ferry, depot);
    const slingAt = (withDepot: boolean): number => {
      const polls = [pose(1, 'x.Ferry', { x: 100, y: 50, z: 34, airborne: true, supply: 2, gatherMode: 'deliver', gatherProgress: 0.5 })];
      if (withDepot) polls.push(pose(2, 'x.Depot', { x: 100, y: 50 }));
      layer.sync(polls, opts());
      return layer.supplyProbe(1)!.rig!.sling;
    };
    const open = slingAt(false);
    const onRoof = slingAt(true);
    expect(open).toBeGreaterThan(20); // 34 above the ground
    expect(onRoof).toBeLessThan(12); // 10 above the roof
  });

  it('delivering a full bundle at the dock hover over a roof lowers it visibly (2050 audit re-run: 0.6 units at 8 crates)', () => {
    const depot: TemplateInfo = { id: 'x.Depot', kinds: ['structure'], layer: 'ground', geometry: { shape: 'box', majorRadius: 44, minorRadius: 44, height: 24 }, garrisonMax: 0, stealth: false, supply: { role: 'center', max: 0 } };
    const layer = layerOf(ferry, depot);
    const at = (progress: number) => {
      // the sim hovers a docking aircraft 10 above the dock's top (DOCK_ROOF_CLEARANCE): the roof is 24 high
      layer.sync([pose(1, 'x.Ferry', { x: 100, y: 50, z: 34, airborne: true, supply: 8, gatherMode: 'deliver', gatherProgress: progress }), pose(2, 'x.Depot', { x: 100, y: 50 })], opts());
      return layer.supplyProbe(1)!.rig!;
    };
    const start = at(0);
    const lowered = at(0.44);
    expect(start.slingExtra).toBeLessThan(0.1);
    expect(lowered.slingExtra).toBeGreaterThan(3.5);
    // and the bundle's bottom stays at or above the roof (it is set down on it, not pushed through)
    const bundle = scene.transformNodes.find((n) => n.name.endsWith('Bundle'))!;
    bundle.computeWorldMatrix(true);
    expect(bundle.getAbsolutePosition().y).toBeGreaterThanOrEqual(24 - 0.5);
  });

  it('a unit whose own art draws DOCKING and CARRYING gets no rig or crates', () => {
    const layer = layerOf(ferry);
    const visual = {
      schema: 'gen.visual-states/1', id: 'x.Ferry', warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
      parts: [{ key: 'a', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
        states: [{ model: null, conditions: [[], ['carrying']], animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [], transitionKey: null, finishKey: null, particles: [], fireBones: [], waitForFinish: false }] }],
    } as unknown as VisualStatesV1;
    const unit: LoadedUnit = { id: 'x.Ferry', pack: new MemoryPackSource({}), diagnostics: [], visualStates: visual };
    layer.setSkin('x.Ferry', new SkinTemplate(unit, scene));
    layer.sync([pose(1, 'x.Ferry', { z: 30, airborne: true, supply: 4 })], opts());
    // the art's model has loaded (a box stands in for it): without that the rig could not be measured and its absence would prove nothing
    const art = MeshBuilder.CreateBox('art', { width: 40, depth: 12, height: 12 }, scene);
    art.parent = layer.skinOf(1)!.skin.root;
    layer.sync([pose(1, 'x.Ferry', { z: 30, airborne: true, supply: 4 })], opts());
    expect(layer.supplyProbe(1)!.bounds).toBeNull(); // never measured: a unit with its own art is left alone
    expect(layer.supplyProbe(1)!.rig).toBeNull();
    expect(new SkinTemplate(unit, scene).handlesCondition('carrying')).toBe(true);
    expect(new SkinTemplate(unit, scene).handlesCondition('docking')).toBe(false);
  });

  describe('art that names its winch', () => {
    // a Ferry whose model has a `carrying` state (its crates, shown by that condition) and the nodes WINCH, SLING and CARGO: the engine keeps the line and claw, hangs them from the
    // nodes, and lowers the art's own crates on the sling instead of drawing a bundle
    const visual = {
      schema: 'gen.visual-states/1', id: 'x.Ferry', warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
      parts: [{ key: 'a', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
        states: [{ model: null, conditions: [[], ['carrying']], animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [], transitionKey: null, finishKey: null, particles: [], fireBones: [], waitForFinish: false }] }],
    } as unknown as VisualStatesV1;
    const setup = (named: boolean) => {
      const layer = layerOf(ferry);
      layer.setSkin('x.Ferry', new SkinTemplate({ id: 'x.Ferry', pack: new MemoryPackSource({}), diagnostics: [], visualStates: visual }, scene));
      layer.sync([pose(1, 'x.Ferry', { z: 30, airborne: true, supply: 4 })], opts());
      const skin = layer.skinOf(1)!.skin;
      const hull = MeshBuilder.CreateBox('art', { width: 40, depth: 12, height: 12 }, scene);
      hull.parent = skin.root;
      const node = (name: string, x: number, y: number, z = 0): TransformNode => { const n = new TransformNode(name, scene); n.parent = skin.root; n.position.set(x, y, z); return n; };
      const nodes: Record<string, TransformNode> = { WINCH: node('WINCH', 9, -6, 2), SLING: node('SLING', -7, -6, 2), CARGO: node('CARGO', -7, -6, 2) };
      const crates = MeshBuilder.CreateBox('crates', { width: 8, depth: 6, height: 3 }, scene);
      crates.parent = nodes.CARGO!; crates.position.y = -1.5;
      if (named) vi.spyOn(skin, 'boneNode').mockImplementation((n: string) => nodes[n] ?? null);
      return { layer, nodes };
    };
    const deliver = (layer: UnitLayer, progress: number, supply = 4) => {
      layer.sync([pose(1, 'x.Ferry', { z: 30, airborne: true, supply, gatherMode: 'deliver', gatherProgress: progress })], opts());
      return layer.supplyProbe(1)!;
    };

    it('keeps the engine rig, anchored at the art\'s nodes, and holds no bundle of its own', () => {
      const { layer } = setup(true);
      const r = deliver(layer, 0).rig!;
      expect(r).not.toBeNull();
      expect(r.artLoad).toBe(true);
      expect(r.anchorA).toBeCloseTo(9, 3);
      expect(r.anchorB).toBeCloseTo(-7, 3);
      // and off the centre line where the art's hatch is, so the line hangs from it
      expect(Math.abs(r.zA)).toBeCloseTo(2, 3);
      expect(Math.abs(r.zB)).toBeCloseTo(2, 3);
      expect(r.bundleCrates).toBe(0);
    });

    it('lowers the art\'s load in a delivery, no further than the ground, and puts it back after', () => {
      const { layer, nodes } = setup(true);
      const cargoY = (): number => { nodes.CARGO!.computeWorldMatrix(true); return nodes.CARGO!.getAbsolutePosition().y; };
      const rest = (deliver(layer, 0), cargoY());
      const lowering = deliver(layer, 0.25);
      expect(lowering.rig!.artDown).toBeGreaterThan(3);
      expect(cargoY()).toBeCloseTo(rest - lowering.rig!.artDown, 3);
      const down = deliver(layer, 0.5);
      expect(down.rig!.artDown).toBeGreaterThan(lowering.rig!.artDown);
      // hovering 30 above the ground with the sling 6 below the middle and a load 3 high: the load's bottom ends on the ground, not in it
      expect(cargoY() - 3).toBeGreaterThanOrEqual(rest - 3 - 30 - 6 - 0.5);
      layer.sync([pose(1, 'x.Ferry', { z: 30, airborne: true, supply: 0 })], opts());
      expect(cargoY()).toBeCloseTo(rest, 3);
    });

    it('follows the load when the skin makes its nodes anew (its picture changes while the unit carries)', () => {
      const { layer, nodes } = setup(true);
      deliver(layer, 0);
      // the skin's states swap pictures when `carrying` starts: the nodes are new ones of the same names, the old ones gone
      const skin = layer.skinOf(1)!.skin;
      nodes.CARGO!.dispose();
      const fresh = new TransformNode('CARGO', scene);
      fresh.parent = skin.root;
      fresh.position.set(-7, -6, 2);
      nodes.CARGO = fresh;
      const rest = (fresh.computeWorldMatrix(true), fresh.getAbsolutePosition().y);
      const r = deliver(layer, 0.25).rig!;
      expect(r.artDown).toBeGreaterThan(3);
      fresh.computeWorldMatrix(true);
      expect(fresh.getAbsolutePosition().y).toBeCloseTo(rest - r.artDown, 3);
    });

    it('takes the load away shrinking as the center takes it', () => {
      const { layer, nodes } = setup(true);
      deliver(layer, 0.995);
      expect(nodes.CARGO!.scaling.x).toBeLessThan(0.1);
      layer.sync([pose(1, 'x.Ferry', { z: 30, airborne: true, supply: 0 })], opts());
      expect(nodes.CARGO!.scaling.x).toBeCloseTo(1, 3);
    });

    it('art with carrying states and no winch nodes still draws it all itself', () => {
      const { layer } = setup(false);
      layer.sync([pose(1, 'x.Ferry', { z: 30, airborne: true, supply: 4 })], opts());
      expect(layer.supplyProbe(1)!.rig).toBeNull();
    });
  });

  it('a ground gatherer shows a crate for each box it carries, none when empty, and no more than its capacity', () => {
    const layer = layerOf(hauler);
    const crates = (supply: number): number => {
      layer.sync([pose(1, 'x.Hauler', { supply })], opts());
      return layer.supplyProbe(1)!.bedCrates;
    };
    expect(crates(0)).toBe(0);
    expect(crates(1)).toBe(1);
    expect(crates(3)).toBe(3);
    expect(crates(4)).toBe(4);
    expect(crates(9)).toBe(4);
    expect(crates(0)).toBe(0);
    expect(layer.supplyProbe(1)!.rig).toBeNull();
  });

  it('the stand-in supply dock shows its stock as crates: all when full, fewer as it is drained, none when empty', () => {
    const layer = layerOf(dock);
    const shown = (supply: number): number => {
      layer.sync([pose(5, 'x.Dock', { supply })], opts());
      const apron = scene.meshes.find((m) => m.name === 'dock5Apron')!;
      return dockStockShown(apron as never);
    };
    // the crates really are enabled or not, not just counted
    const enabled = (): number => scene.meshes.filter((m) => /^dock5Stock/.test(m.name) && m.isEnabled()).length;
    const full = shown(400);
    expect(full).toBeGreaterThan(8);
    expect(enabled()).toBe(full);
    const half = shown(200);
    expect(half).toBeLessThan(full);
    expect(half).toBeGreaterThan(0);
    expect(enabled()).toBe(half);
    expect(shown(10)).toBe(1);
    expect(enabled()).toBe(1);
    expect(shown(0)).toBe(0);
    expect(enabled()).toBe(0);
    expect(shown(400)).toBe(full);
    expect(enabled()).toBe(full);
  });
});

describe('a pile whose art numbers its boxes (W3DSupplyDraw)', () => {
  it('hides the highest-numbered boxes as the stock falls and shows them again when it is refilled', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const visual = {
      schema: 'gen.visual-states/1', id: 'x.Pile', warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
      parts: [{ key: 'a', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: { kind: 'supply', bonePrefix: 'SUP' }, recoil: null, trackMarks: null, transitions: [], states: [] }],
    } as unknown as VisualStatesV1;
    const tmpl = new SkinTemplate({ id: 'x.Pile', pack: new MemoryPackSource({}), diagnostics: [], visualStates: visual }, scene);
    const inst = new SkinInstance(tmpl, 'x.Pile#1');
    // a loaded picture: ten numbered sub-objects (the model loader fills these; no model file is needed to pin the rule)
    const part = (inst as unknown as { parts: { root: TransformNode | null; nodes: Map<string, TransformNode>; enteredKey: string }[] }).parts[0]!;
    part.root = new TransformNode('root', scene);
    part.enteredKey = 's0';
    for (let i = 1; i <= 10; i++) part.nodes.set(`SUP${String(i).padStart(2, '0')}`, new TransformNode(`SUP${i}`, scene));
    const enabled = (): number => [...part.nodes.values()].filter((n) => n.isEnabled(false)).length;
    const step = (supply: number): number => {
      inst.update(pose(1, 'x.Pile', { supply }), 0.016, { heightAt: null, world: { x: 0, y: 0, yaw: 0 }, supplyMax: 100 });
      return enabled();
    };
    expect(step(100)).toBe(10);
    expect(step(50)).toBe(5);
    expect(step(41)).toBe(5); // 4.1 rounds up
    expect(part.nodes.get('SUP06')!.isEnabled(false)).toBe(false);
    expect(part.nodes.get('SUP05')!.isEnabled(false)).toBe(true);
    expect(step(1)).toBe(1);
    expect(step(0)).toBe(0);
    expect(step(100)).toBe(10);
    scene.dispose();
    engine.dispose();
  });
});
