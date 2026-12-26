// 2050 units leave marks on the ground (`groundMarks.ts`): before this a tank crossed sand and left it as it was. Through UnitLayer.sync, the way the game feeds it.
import { AssetContainer, MeshBuilder, NullEngine, Scene, TransformNode } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { MARK_CAP, type Surface } from '@threat-command/client/render/groundMarks';
import { footingOf, type FootingPart } from '../src/render/footing';
import { lookLink } from '../src/render/lookLink';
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

/** The boxes of each test model, model units: name, where its middle is across the hull, how wide. The art is drawn five times that size. */
const ART: Record<string, readonly (readonly [string, number, number])[]> = {
  'u2050.Tank': [['HULL', 0, 4], ['TREADSL', 2, 1], ['TREADSR', -2, 1]],
  'u2050.Car': [['HULL', 0, 2], ['TIRE_FL', 1.4, 0.4], ['TIRE_FR', -1.4, 0.4], ['TIRE_RL', 1.4, 0.4], ['TIRE_RR', -1.4, 0.4]],
  'u2050.Hover': [['HULL', 0, 4]],
  'u2050.Walker': [['HULL', 0, 4]],
  'u2050.Soldier': [['HULL', 0, 0.4]],
};
const info = (kinds: string[], majorRadius: number): unknown => ({ kinds: ['selectable', ...kinds], layer: 'ground', geometry: { shape: 'box', majorRadius, minorRadius: majorRadius / 2, height: 12 } });
const catalog = new Map([
  ['u2050.Tank', info(['vehicle'], 15)], ['u2050.Car', info(['vehicle'], 12)], ['u2050.Hover', info(['vehicle'], 15)], ['u2050.Walker', info(['vehicle'], 15)], ['u2050.Soldier', info(['infantry'], 5)],
]) as unknown as Map<string, TemplateInfo>;
const loaded = (id: string): LoadedUnit => ({
  id, pack: new MemoryPackSource({ 'models/a.glb': new Uint8Array(1) }), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id, warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
    parts: [{
      key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
      states: [{
        model: 'models/a.glb', conditions: [[]], animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [], transitionKey: null, finishKey: null,
        particles: [], fireBones: [], waitForFinish: false,
      }],
    }],
  } as unknown as VisualStatesV1,
});
const pose = (over: Partial<Pose>): Pose => ({
  id: 1, template: 'u2050.Tank', owner: 1, x: 300, y: 500, z: 7, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(8), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0, ...over,
} as Pose);
/** The walk cycle of the test walker and soldier: 24 and 9 units a cycle, feet 6 and 3 off the middle. */
const WALK: Record<string, FootingPart['walk']> = {
  'u2050.Walker': { gait: { native: 20, reach: 12 }, modelScale: 1, base: 1, loopSeconds: 1.2 },
  'u2050.Soldier': { gait: { native: 9, reach: 4 }, modelScale: 1, base: 1, loopSeconds: 1 },
};

describe('ground marks', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;
  let frame = 0;
  let poses: Pose[] = [];
  beforeEach(() => {
    engine = new NullEngine(); scene = new Scene(engine); frame = 0; poses = [];
    lookLink.ground = { surface: () => 'sand', light: () => [1, 1, 1] };
    layer = new UnitLayer(scene, catalog, () => '#3366ff');
    layer.modelFit = layer.procedural = true;
    for (const [id, boxes] of Object.entries(ART)) {
      const model = new AssetContainer(scene);
      const root = new TransformNode('__root__', scene);
      const zUp = new TransformNode('AXES', scene); // the art is z-up under its root, y across the hull: a tyre rolls about y
      zUp.rotation.x = Math.PI / 2; zUp.parent = root;
      model.transformNodes.push(root, zUp);
      for (const [name, across, wide] of boxes) {
        const box = MeshBuilder.CreateBox(name, { width: 1, height: wide, depth: 1 }, scene);
        box.position.y = across; box.parent = zUp;
        model.meshes.push(box); scene.removeMesh(box);
      }
      scene.removeTransformNode(root); scene.removeTransformNode(zUp);
      const template = new SkinTemplate(loaded(id), scene, { scale: 5 });
      template.container = async () => model;
      layer.setSkin(id, template);
    }
  });
  afterEach(() => { lookLink.reset(); scene.dispose(); engine.dispose(); });

  const step = (now: Pose[], o: Partial<SyncOptions> = {}): void => {
    const before = new Map(poses.map((p) => [p.id, p]));
    poses = now; frame++;
    layer.sync(now, { selected: new Set(), hovered: null, viewer: 1, isFriend: (p) => p === 1, dt: 1 / 30, nowMs: frame * 33, prev: before, cur: new Map(now.map((p) => [p.id, p])), ...o });
  };
  /** Puts one unit on the ground and gives its art time to load. */
  const settle = async (p: Pose, o: Partial<SyncOptions> = {}): Promise<void> => {
    step([p], o);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    const walk = WALK[p.disguise?.template ?? p.template], skin = layer.skinOf(p.id)?.skin;
    if (walk !== undefined && skin !== null && skin !== undefined) Object.defineProperty(skin, 'footingParts', { get: () => [{ nodes: new Map(), walk }] });
  };
  /** Drives a unit 120 units along x at 2 units a frame. */
  const drive = async (over: Partial<Pose>, o: Partial<SyncOptions> = {}): Promise<void> => {
    await settle(pose(over), o);
    for (let i = 1; i <= 60; i++) step([pose({ ...over, x: 300 + i * 2 })], o);
  };
  interface Laid { kind: number; mid: number; half: number; from: number; to: number }
  /** The marks as they lie on the map: how far to the side of the unit's line, how wide, from where to where. */
  const laid = (): Laid[] => {
    const { verts, head } = layer.groundMarks.pool;
    return Array.from({ length: head }, (_, s) => {
      const at = (c: number, k: number): number => verts[s * 44 + c * 11 + k] as number;
      const y = [0, 1, 2, 3].map((c) => -at(c, 2) - 500), x = [0, 1, 2, 3].map((c) => at(c, 0));
      return { kind: at(0, 5), mid: Math.round((Math.max(...y) + Math.min(...y)) * 50) / 100, half: Math.round((Math.max(...y) - Math.min(...y)) * 50) / 100, from: Math.min(...x), to: Math.max(...x) };
    });
  };

  it('a tank leaves two bands as wide as its belts, unbroken along the way it came', async () => {
    await drive({});
    const marks = laid();
    expect(marks.length).toBeGreaterThan(10);
    expect(new Set(marks.map((m) => m.kind))).toEqual(new Set([0]));
    expect(new Set(marks.map((m) => Math.abs(m.mid)))).toEqual(new Set([10])); // belts 2 units out, drawn at five times
    expect(marks[0]!.half).toBeCloseTo(2.5 * 1.12, 1); // the belt, and the lip beside it
    const left = marks.filter((m) => m.mid > 0);
    for (let i = 1; i < left.length; i++) expect(left[i]!.from).toBeCloseTo(left[i - 1]!.to, 3);
    expect(left.at(-1)!.to).toBeGreaterThan(400); // up to under the hull, which stands at 420
  });

  it('a car leaves two thin lines, a walker big prints, a soldier small ones, the sides taking turns', async () => {
    const see = async (template: string, id: number): Promise<Laid[]> => { layer.groundMarks.clear(); await drive({ template, id }); return laid(); };
    const car = await see('u2050.Car', 2), walker = await see('u2050.Walker', 3), soldier = await see('u2050.Soldier', 4);
    expect(new Set(car.map((m) => m.kind))).toEqual(new Set([1]));
    expect(new Set(car.map((m) => Math.abs(m.mid)))).toEqual(new Set([7]));
    expect(car[0]!.half).toBeLessThan(1.5);
    expect(new Set(walker.map((m) => m.kind))).toEqual(new Set([3]));
    expect(new Set(soldier.map((m) => m.kind))).toEqual(new Set([2]));
    for (const prints of [walker, soldier]) for (let i = 1; i < prints.length; i++) expect(Math.sign(prints[i]!.mid)).toBe(-Math.sign(prints[i - 1]!.mid));
    // two prints a cycle of 24 units over 120, two a cycle of 9 (and the first few steps, before the stride is known)
    expect(walker.length).toBeGreaterThanOrEqual(7);
    expect(walker.length).toBeLessThanOrEqual(10);
    expect(soldier.length).toBeGreaterThanOrEqual(18);
    expect(walker[0]!.half).toBeGreaterThan(soldier[0]!.half * 1.4);
  });

  it('a hover hull, a unit in the air, a carried one, a stealthed one and Zero Hour art leave none', async () => {
    let id = 10;
    for (const over of [{ template: 'u2050.Hover' }, { airborne: true }, { contained: true }, { stealthOpacity: 0.5 }, { detected: true, owner: 2 }, { masked: true }, { obscured: true, owner: 2 }, { ghost: true, owner: 2 }] as Partial<Pose>[]) {
      await drive({ ...over, id: id++ });
      expect(layer.groundMarks.pool.head, JSON.stringify(over)).toBe(0);
    }
    layer.modelFit = layer.procedural = false;
    await drive({ id: id++ });
    expect(layer.groundMarks.pool.head).toBe(0);
  });

  it('a unit that turns stealthed breaks its trail there: nothing leads on to it, and nothing joins up when it shows again', async () => {
    await settle(pose({}));
    for (let i = 1; i <= 90; i++) step([pose({ x: 300 + i * 2, stealthOpacity: i > 30 && i <= 60 ? 0.5 : 0 })]);
    expect(laid().some((m) => m.to > 362 && m.from < 420)).toBe(false);
    expect(laid().some((m) => m.from >= 420)).toBe(true);
  });

  it("shows an enemy's marks only where the viewer sees, and does not draw a line across the time it was out of sight", async () => {
    let edge = 380, seenRev = 1; // sight reaches to the edge
    const o = (): Partial<SyncOptions> => ({ seen: (x) => x < edge, seenRev });
    await settle(pose({ owner: 2 }), o());
    const at = (i: number): Pose => pose({ owner: 2, x: 300 + i * 2 });
    // it drives out of sight at 380, is not in the snapshot there, and comes back into sight further on
    for (let i = 1; i <= 90; i++) step(300 + i * 2 < 380 || 300 + i * 2 > 420 ? [at(i)] : [], { ...o(), seen: (x) => x < 380 || x > 420 });
    expect(laid().some((m) => m.to > 380 && m.from < 420)).toBe(false);
    expect(layer.groundMarks.counters().shown).toBeGreaterThan(10);
    // the viewer's scout leaves: its marks go dark with the ground they lie on
    edge = 330; seenRev++;
    step([], o());
    const pool = layer.groundMarks.pool;
    laid().forEach((m, s) => { if (m.to > 330) expect(pool.show[s * 4], `mark at ${m.from}`).toBe(0); });
    expect(layer.groundMarks.counters().shown).toBeGreaterThan(0);
    edge = 0; seenRev++;
    step([], o());
    expect(layer.groundMarks.counters().shown).toBe(0);
  });

  it("keeps the viewer's own marks in the fog", async () => {
    await drive({}, { seen: () => false, seenRev: 1 });
    expect(layer.groundMarks.counters().shown).toBe(layer.groundMarks.pool.head);
    expect(layer.groundMarks.pool.head).toBeGreaterThan(10);
  });

  it('gives an enemy in disguise the marks of what it is drawn as, so its trail does not name it', async () => {
    await drive({ id: 7, template: 'u2050.Soldier', owner: 2, disguise: { template: 'u2050.Tank', player: 1 } as unknown as Pose['disguise'] });
    expect(laid().length).toBeGreaterThan(10);
    expect(new Set(laid().map((m) => m.kind))).toEqual(new Set([0]));
  });

  it('follows the ground it crosses: none on water or a bridge, a scuff of belts on a road, tyres leave a road clean', async () => {
    lookLink.ground = { surface: (x): Surface => (x > 340 && x < 380 ? 'none' : 'sand'), light: () => [1, 1, 1] };
    await drive({});
    expect(laid().some((m) => m.to > 341 && m.from < 379)).toBe(false);
    expect(laid().some((m) => m.from >= 380)).toBe(true);
    const strength = async (surface: Surface, over: Partial<Pose>): Promise<number> => {
      lookLink.ground = { surface: () => surface, light: () => [1, 1, 1] };
      layer.groundMarks.clear();
      await drive(over);
      return layer.groundMarks.pool.show[0]!;
    };
    const sand = await strength('sand', { id: 2 }), road = await strength('paved', { id: 3 });
    expect(road / sand).toBeCloseTo(0.3, 2);
    expect(await strength('paved', { id: 4, template: 'u2050.Car' })).toBe(0);
    expect(layer.groundMarks.pool.head).toBe(0);
  });

  it('takes the light of the ground, so marks do not glow in the dark', async () => {
    lookLink.ground = { surface: () => 'sand', light: () => [0.2, 0.25, 0.5] };
    await drive({});
    const { verts } = layer.groundMarks.pool;
    expect([verts[7]! / 0.25, verts[8]! / 0.165, verts[9]! / 0.095].map((v) => Math.round(v * 100) / 100)).toEqual([0.2, 0.25, 0.5]);
  });

  it('holds the marks while the game is paused, and lets them go in time', async () => {
    await drive({});
    const n = layer.groundMarks.counters().alive;
    for (let i = 0; i < 40; i++) step([pose({ x: 420 })], { dt: 1, paused: true });
    expect(layer.groundMarks.counters().alive).toBe(n);
    for (let i = 0; i < 25; i++) step([pose({ x: 420 })], { dt: 1 });
    expect(layer.groundMarks.counters().alive).toBe(0);
  });

  it('is one mesh from a fixed pool, and is off on Low detail', async () => {
    const meshes = scene.meshes.filter((m) => m.name === 'ground-marks');
    expect(meshes.length).toBe(1);
    expect(layer.groundMarks.pool.cap).toBe(MARK_CAP);
    await drive({});
    expect(meshes[0]!.isEnabled()).toBe(true);
    lookLink.frame = { lod: { id: 'low' }, camera: { heightAt: () => 7 } } as unknown as typeof lookLink.frame;
    await drive({ id: 2 });
    expect(meshes[0]!.isEnabled()).toBe(false);
    expect(layer.groundMarks.counters().alive).toBe(0);
  });
});

describe('what a model stands on', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  it("measures a walker's soles and stride from its legs, whichever way it faces", () => {
    const unit = new TransformNode('unit', scene);
    unit.rotation.y = 1.1; unit.position.set(500, 8, -300);
    const nodes = new Map<string, TransformNode>();
    for (const [i, z] of [6, -6, 6, -6].entries()) {
      const leg = MeshBuilder.CreateBox(`LEG_${i}`, { width: 4, height: 10, depth: 3 }, scene);
      leg.position.set(i < 2 ? 8 : -8, 5, z); leg.parent = unit;
      nodes.set(`LEG_${i}`, leg);
    }
    const foot = footingOf(unit, [{ nodes, walk: WALK['u2050.Walker']! }], false);
    expect(foot).toMatchObject({ kind: 'step' });
    const f = foot as Extract<typeof foot, { kind: 'step' }>;
    expect([f.every, f.offset, f.half, f.long].map((v) => Math.round(v * 100) / 100)).toEqual([12, 6, 1.5, 2]); // four legs: each side sets one down every half cycle of 24
  });

  it('has nothing to say of a hull that touches nothing, nor of a walker that has not walked yet', () => {
    const unit = new TransformNode('unit', scene);
    const hull = MeshBuilder.CreateBox('HULL', { size: 10 }, scene); hull.parent = unit;
    expect(footingOf(unit, [{ nodes: new Map([['HULL', hull as TransformNode]]), walk: null }], false)).toBeNull();
  });
});
