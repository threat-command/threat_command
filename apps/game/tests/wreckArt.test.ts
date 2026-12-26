// A 2050 wreck (the neutral `u2050.Wreck` the Scrap rule leaves) draws the burnt-out art of the unit that died there, for the wreck's whole life, instead of a generic heap. The sim says which
// template and whose colour (`Pose.deadTemplate`, `deadOwner`); this layer picks the art, falls back to the heap when that unit has none, and hands over from the death picture
// (the corpse) without a second picture or a pop. Each assertion names the thing it pins.
import { ArcRotateCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { createSnapshotDecoder, createSnapshotEncoder } from '@threat-command/sim';
import { u2050World } from '../../../packages/sim/tests/fixtures/u2050';
import { posesOf } from '../src/sim/snapshotStore';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { SkinTemplate } from '../src/render/skin';
import { COLLAPSE_FALL_MS, COLLAPSE_WAIT_MS } from '../src/render/deathRules';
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

const pose = (id: number, template: string, over: Partial<Pose> = {}): Pose => ({
  id, template, owner: 1, x: 100, y: 50, z: 0, yaw: 0.5, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0, ...over,
});
/** The wreck a death leaves: neutral, at the same place, naming what died and whose it was. */
const wreckPose = (id: number, dead: string | null, over: Partial<Pose> = {}): Pose => pose(id, 'u.Wreck', { owner: 0, deadTemplate: dead, deadOwner: 2, ...over });
const opts = (nowMs = 0, dt = 0.016): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt, nowMs, prev: new Map() });
const info = (kinds: string[], g = { shape: 'box' as const, majorRadius: 15, minorRadius: 10, height: 10 }): TemplateInfo => ({ kinds, geometry: g } as unknown as TemplateInfo);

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

describe('a wreck draws the burnt-out art of the unit that died', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const make = (): UnitLayer => {
    const layer = new UnitLayer(scene, new Map<string, TemplateInfo>([
      ['u.Wreck', info(['structure', 'prop', 'immobile', 'wreck'], { shape: 'box', majorRadius: 18, minorRadius: 10, height: 8 })],
      ['u.Sabre', info(['vehicle', 'selectable'])],
      ['u.Foundry', info(['structure', 'selectable'], { shape: 'box', majorRadius: 40, minorRadius: 30, height: 30 })],
      ['u.Bare', info(['vehicle', 'selectable'])],
    ]), () => '#3366ff');
    layer.expectSkins = true;
    layer.procedural = true;
    layer.markNoSkin('u.Wreck'); // the release has no art for the wreck itself
    layer.setSkin('u.Sabre', new SkinTemplate(emptyUnit('u.Sabre'), scene));
    layer.setSkin(UnitLayer.wreckKey('u.Sabre'), new SkinTemplate(emptyUnit('u.SabreWreck'), scene));
    layer.setSkin('u.Foundry', new SkinTemplate(emptyUnit('u.Foundry'), scene));
    layer.setSkin(UnitLayer.wreckKey('u.Foundry'), new SkinTemplate(emptyUnit('u.FoundryWreck'), scene));
    layer.setSkin('u.Bare', new SkinTemplate(emptyUnit('u.Bare'), scene)); // a unit with no wreck art of its own
    return layer;
  };
  const nodes = (prefix: string): string[] => scene.transformNodes.map((n) => n.name).filter((n) => n.startsWith(prefix));
  const heapDrawn = (id: number): boolean => scene.meshes.some((m) => m.name === `scrap${id}Scorch`);

  describe('the renderer chooses the model', () => {
    it('a vehicle wreck is drawn from that vehicle\'s wreck art, and no heap', () => {
      const layer = make();
      layer.sync([wreckPose(9, 'u.Sabre')], opts(0));
      expect(nodes('unit:wreck:u.Sabre#9')).toHaveLength(1);
      expect(heapDrawn(9)).toBe(false);
    });

    it('a structure wreck is drawn from that structure\'s wreck art (the ruin), and no heap', () => {
      const layer = make();
      layer.sync([wreckPose(9, 'u.Foundry')], opts(0));
      layer.sync([wreckPose(9, 'u.Foundry')], opts(1000)); // past the short hold a structure's wreck waits for the collapse picture
      expect(nodes('unit:wreck:u.Foundry#9')).toHaveLength(1);
      expect(heapDrawn(9)).toBe(false);
    });

    it('the wreck art wears the colour of the player who owned the unit, not the neutral owner', () => {
      const layer = make();
      layer.sync([wreckPose(9, 'u.Sabre', { deadOwner: 2 })], opts(0));
      const view = (layer as unknown as { views: Map<number, { teamOwner: number }> }).views.get(9)!;
      expect(view.teamOwner).toBe(2);
    });

    it('a wreck with no recorded template (an old save), or whose unit has no wreck art, keeps the generic heap', () => {
      const layer = make();
      layer.sync([wreckPose(9, null), wreckPose(10, 'u.Bare'), wreckPose(11, undefined as unknown as null)], opts(0));
      expect(heapDrawn(9)).toBe(true);
      expect(heapDrawn(10)).toBe(true);
      expect(heapDrawn(11)).toBe(true);
      expect(nodes('unit:wreck:')).toHaveLength(0);
    });
  });

  describe('the hand-over from the death picture', () => {
    it('a vehicle: the wreck shows the art at once and the corpse adds no second copy of it', () => {
      const layer = make();
      layer.sync([pose(1, 'u.Sabre', { owner: 2 })], opts(0));
      layer.noteDied(1, undefined, 0);
      layer.sync([wreckPose(9, 'u.Sabre', { deadOwner: 2 })], opts(16)); // the sim: the vehicle gone, the wreck in its place, one tick
      expect(layer.wreckCount()).toBe(1); // the corpse stays for its smoke
      expect(nodes('unit:wreck:u.Sabre#1')).toHaveLength(0); // but draws no art
      expect(nodes('unit:wreck:u.Sabre#9')).toHaveLength(1);
      layer.sync([wreckPose(9, 'u.Sabre', { deadOwner: 2 })], opts(30_000));
      expect(nodes('unit:wreck:u.Sabre')).toHaveLength(1); // still one picture; nothing fades out and in again at 45 s
      layer.sync([wreckPose(9, 'u.Sabre', { deadOwner: 2 })], opts(46_000));
      expect(nodes('unit:wreck:u.Sabre#9')).toHaveLength(1);
    });

    it('a structure: it falls as itself with the wreck held back, then the ruin shows once, as the corpse lets go of it', () => {
      const layer = make();
      layer.sync([pose(1, 'u.Foundry', { owner: 2 })], opts(0));
      layer.noteDied(1, undefined, 0);
      const wreck = (): Pose => wreckPose(9, 'u.Foundry', { deadOwner: 2 });
      layer.sync([wreck()], opts(16));
      expect(nodes('unit:collapse:u.Foundry#1')).toHaveLength(1);
      expect(nodes('unit:wreck:u.Foundry')).toHaveLength(0); // the ruin is not under the falling building
      layer.sync([wreck()], opts(16 + COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS / 2));
      expect(nodes('unit:wreck:u.Foundry')).toHaveLength(0);
      layer.sync([wreck()], opts(16 + COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS + 50)); // the fall ends: the corpse drops its picture
      layer.sync([wreck()], opts(16 + COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS + 100)); // the wreck draws on the next frame
      expect(nodes('unit:collapse:u.Foundry#1')).toHaveLength(0);
      expect(nodes('unit:wreck:u.Foundry#1')).toHaveLength(0); // the corpse did not swap in a ruin of its own
      expect(nodes('unit:wreck:u.Foundry#9')).toHaveLength(1);
      layer.sync([wreck()], opts(16 + 76_000)); // the corpse is long over; the wreck is still the one picture
      expect(nodes('unit:wreck:u.Foundry')).toHaveLength(1);
    });

    it('a structure whose death is not told (out of sight) shows its wreck after the short hold', () => {
      const layer = make();
      layer.sync([wreckPose(9, 'u.Foundry')], opts(0));
      expect(nodes('unit:wreck:u.Foundry#9')).toHaveLength(0);
      layer.sync([wreckPose(9, 'u.Foundry')], opts(100));
      expect(nodes('unit:wreck:u.Foundry#9')).toHaveLength(0);
      layer.sync([wreckPose(9, 'u.Foundry')], opts(500));
      expect(nodes('unit:wreck:u.Foundry#9')).toHaveLength(1);
    });

    it('salvage or expiry (the wreck leaves the snapshot) removes the art', () => {
      const layer = make();
      layer.sync([wreckPose(9, 'u.Sabre')], opts(0));
      expect(nodes('unit:wreck:u.Sabre#9')).toHaveLength(1);
      layer.sync([], opts(16));
      expect(nodes('unit:wreck:u.Sabre#9')).toHaveLength(0);
      expect(heapDrawn(9)).toBe(false);
    });
  });
});

describe('the pose carries what the sim recorded', () => {
  it('a wreck\'s pose names the template that died there and its owner; every other pose names none', () => {
    const g = u2050World(1);
    const rattler = g.make('u2050.Rattler', 3, 500, 500);
    const tinker = g.make('u2050.Tinker', 3, 300, 300);
    rattler.slots.body?.kill();
    g.run(2);
    const poses = posesOf(createSnapshotDecoder().decode(createSnapshotEncoder().encode(g.world)));
    const wreck = [...poses.values()].find((p) => p.template === 'u2050.Wreck')!;
    expect([wreck.deadTemplate, wreck.deadOwner, wreck.owner]).toEqual(['u2050.Rattler', 3, 0]);
    expect(poses.get(tinker.id)?.deadTemplate).toBeNull();
  });
});
