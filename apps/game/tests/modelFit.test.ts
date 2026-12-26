// Audit root cause 11 and 7 (docs/qa/2050-audit-2026-10-22.md): health bars and selection rings of the 2050 art follow the drawn model, not the rules radius (a Wraith's bar was 7 x its
// width); Zero Hour keeps EA's rule on the rules geometry. And an object whose art has not arrived draws a neutral stand-in with a kind icon, not nothing.
import { ArcRotateCamera, MeshBuilder, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { healthBarWidth, modelBarWidth, modelRingDiameter, MODEL_BAR_MAX, MODEL_BAR_MIN, overheadY, ringSameStep } from '@threat-command/client/render/overlayRules';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { SkinTemplate } from '../src/render/skin';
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
  id, template, owner: 1, x: 100, y: 50, z: 0, yaw: 0.7, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 0.6,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, ...over,
});
const opts = (selected: number[] = []): SyncOptions => ({ selected: new Set(selected), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs: 0, prev: new Map() });
// a soldier whose rules footprint (radius 60) is far bigger than the figure drawn (8 wide)
const info = (kinds: string[], r = 60): TemplateInfo => ({ kinds, geometry: { shape: 'cylinder', majorRadius: r, minorRadius: r, height: 12 } } as unknown as TemplateInfo);
const emptyUnit = (id: string): LoadedUnit => ({
  id, pack: new MemoryPackSource({}), diagnostics: [],
  visualStates: { schema: 'gen.visual-states/1', id, parts: [], warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 } } as unknown as VisualStatesV1,
});

describe('bar and ring sizes as pure rules', () => {
  it('a bar is 1.2 x the model, within 10..90 world units, and never under its screen minimum', () => {
    expect(modelBarWidth(8)).toBeCloseTo(MODEL_BAR_MIN, 6); // infantry 8 wide: 9.6 raised to the 10-unit floor
    expect(modelBarWidth(40)).toBeCloseTo(48, 6);
    expect(modelBarWidth(500)).toBe(MODEL_BAR_MAX);
    expect(modelBarWidth(8, 2)).toBeCloseTo(28, 6); // zoomed out (2 world units a pixel): 14 px of bar
    expect(modelBarWidth(8, 100)).toBe(MODEL_BAR_MAX);
  });

  it('a ring is 1.15 x the model, never under its screen minimum', () => {
    expect(modelRingDiameter(10)).toBeCloseTo(11.5, 6);
    expect(modelRingDiameter(10, 3)).toBeCloseTo(42, 6);
  });

  it('marks sit 16 over the rules height, or 8 over the drawn top where that is higher', () => {
    expect(overheadY(12)).toBe(28);
    expect(overheadY(12, 17.9)).toBe(28);
    expect(overheadY(14, 39)).toBe(47);
  });

  it('keeps EA\'s rule for rules geometry: a 60-radius soldier\'s bar was 90 wide, and Zero Hour\'s small units keep their 24 floor', () => {
    expect(healthBarWidth(60)).toBe(90);
    expect(healthBarWidth(8)).toBe(24);
  });

  it('a ring is rebuilt only when its wanted size leaves the 12% step it was built at', () => {
    expect(ringSameStep(10, 10.9)).toBe(true);
    expect(ringSameStep(10, 11.5)).toBe(false);
    expect(ringSameStep(10, 8.9)).toBe(false);
    expect(ringSameStep(0, 10)).toBe(false);
  });
});

describe('the unit layer sizes bars and rings', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const widthOf = (name: string): number => { const m = scene.getMeshByName(name)!; return m.getBoundingInfo().boundingBox.extendSize.x * 2 * m.scaling.x; };

  const soldier = (modelFit: boolean): UnitLayer => {
    const layer = new UnitLayer(scene, new Map([['t.Soldier', info(['infantry', 'selectable'])]]), () => '#3366ff');
    layer.expectSkins = true;
    layer.modelFit = modelFit;
    layer.setSkin('t.Soldier', new SkinTemplate(emptyUnit('t.Soldier'), scene));
    layer.sync([pose(1, 't.Soldier')], opts()); // the art is made
    const skin = layer.skinOf(1)!.skin;
    const figure = MeshBuilder.CreateBox('figure', { width: 8, depth: 5, height: 18 }, scene); // what the model draws: 8 wide
    figure.parent = skin.root;
    return layer;
  };

  it('2050 art: the bar and the ring follow the drawn figure, not the 60-unit rules radius', () => {
    const layer = soldier(true);
    layer.sync([pose(1, 't.Soldier')], opts([1]));
    // the bar plane is built one unit wide and scaled: its drawn width is the scale (the outline is 1.6 wider than the fill)
    expect(widthOf('bar1') - 1.6).toBeGreaterThanOrEqual(MODEL_BAR_MIN - 1e-6);
    expect(widthOf('bar1') - 1.6).toBeLessThan(40); // the rules radius would give 90
    expect(widthOf('ring1')).toBeLessThan(40); // the rules radius would give a 156-unit ring
    expect(widthOf('ring1')).toBeGreaterThan(8 * 1.15);
  });

  it('2050 art: the health bar clears the head of a machine drawn far taller than its rules height, and stays put over everyone else', () => {
    const barY = (kinds: string[], modelFit: boolean, tall: number): number => {
      const layer = new UnitLayer(scene, new Map([['t.Machine', info(kinds)]]), () => '#3366ff'); // rules height 12
      layer.expectSkins = true;
      layer.modelFit = modelFit;
      layer.setSkin('t.Machine', new SkinTemplate(emptyUnit('t.Machine'), scene));
      layer.sync([pose(1, 't.Machine')], opts([1])); // selected: the bar is made before the art has loaded
      const figure = MeshBuilder.CreateBox('figure', { width: 8, depth: 5, height: tall }, scene);
      figure.position.y = tall / 2; // feet on the ground
      figure.parent = layer.skinOf(1)!.skin.root;
      layer.sync([pose(1, 't.Machine')], opts([1]));
      const y = [scene.getMeshByName('bar1')!.position.y, scene.getMeshByName('bar1Fill')!.position.y];
      expect(y[1]).toBeCloseTo(y[0]!, 1);
      layer.sync([], opts());
      scene.getMeshByName('bar1')?.dispose();
      scene.getMeshByName('bar1Fill')?.dispose();
      figure.dispose();
      return y[0]!;
    };
    expect(barY(['infantry'], true, 39)).toBeCloseTo(47, 3); // a Phalanx: 39 tall, the old bar at 28 cut through it
    expect(barY(['infantry'], true, 18)).toBeCloseTo(28, 3); // a rifleman: 16 over the rules height already clears him
    expect(barY(['vehicle'], true, 39)).toBeCloseTo(28, 3);
    expect(barY(['infantry'], false, 39)).toBeCloseTo(28, 3); // Zero Hour
  });

  it('Zero Hour art keeps EA\'s rule on the rules geometry: the 60-unit radius still gives the 90-unit bar, and the ring runs 20% outside the footprint (144 across, no longer 2.6 x)', () => {
    const layer = soldier(false);
    layer.sync([pose(1, 't.Soldier')], opts([1]));
    expect(widthOf('bar1')).toBeCloseTo(90 + 1.6, 3);
    expect(widthOf('ring1')).toBeGreaterThan(144);
    expect(widthOf('ring1')).toBeLessThan(150); // the old ring was 156 across
  });
});

describe('bars and rings are thin lines in screen pixels', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });
  const heightOf = (name: string): number => { const m = scene.getMeshByName(name)!; return m.getBoundingInfo().boundingBox.extendSize.y * 2 * m.scaling.y; };
  const layerWith = (): UnitLayer => {
    const layer = new UnitLayer(scene, new Map([['t.Soldier', info(['infantry', 'selectable'])]]), () => '#3366ff');
    layer.sync([pose(1, 't.Soldier')], opts([1]));
    return layer;
  };

  it('a bar is a 3:1 box (EA: 3 pixel outline box, 1 pixel fill) and a ring line is 2 pixels, so they are 3, 1 and 2 times the world units a screen pixel spans', () => {
    layerWith();
    const bar = heightOf('bar1');
    const fill = heightOf('bar1Fill');
    const ringT = scene.getMeshByName('ring1')!.getBoundingInfo().boundingBox.extendSize.y * 2;
    expect(bar / fill).toBeCloseTo(3, 6);
    expect(ringT / fill).toBeCloseTo(2, 1);
    // the camera is 500 away at fov 0.8 on the null engine's 512 pixel high target: about 1.39 world units a pixel (measured), so a 3 pixel bar is 4.18 units high and the 1 pixel fill 1.39
    expect(bar).toBeCloseTo(4.18, 1);
    expect(fill).toBeCloseTo(1.395, 2);
  });

  it('the bar stays the same height in pixels when the camera moves away: its world height doubles with the distance', () => {
    const layer = layerWith();
    const near = heightOf('bar1');
    (scene.activeCamera as ArcRotateCamera).radius = 1000;
    scene.render();
    layer.sync([pose(1, 't.Soldier')], opts([1]));
    expect(heightOf('bar1') / near).toBeGreaterThan(1.9); // the unit is a little off the camera's target, so a touch over 2
    expect(heightOf('bar1') / near).toBeLessThan(2.4);
  });
});

describe('art that has not arrived', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  it('2050: a team-coloured box with a kind icon stands in, and goes when the art arrives', () => {
    const layer = new UnitLayer(scene, new Map([['t.Hub', info(['structure', 'selectable'], 30)]]), () => '#3366ff');
    layer.expectSkins = true;
    layer.pendingStandIns = true;
    layer.sync([pose(1, 't.Hub')], opts());
    const body = scene.getMeshByName('body1');
    expect(body).not.toBeNull();
    expect(scene.getMeshByName('body1Icon')).not.toBeNull();
    layer.setSkin('t.Hub', new SkinTemplate(emptyUnit('t.Hub'), scene));
    layer.sync([pose(1, 't.Hub')], opts());
    expect(scene.getMeshByName('body1')).toBeNull();
    expect(scene.getMeshByName('body1Icon')).toBeNull();
  });

  it('Zero Hour: waits for its art, nothing drawn in the meantime', () => {
    const layer = new UnitLayer(scene, new Map([['t.Hub', info(['structure', 'selectable'], 30)]]), () => '#3366ff');
    layer.expectSkins = true;
    layer.sync([pose(1, 't.Hub')], opts());
    expect(scene.getMeshByName('body1')).toBeNull();
  });
});
