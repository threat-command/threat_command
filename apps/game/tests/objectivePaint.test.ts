// An unheld 2050 map structure (player 0, the template carries `objective`) is drawn with no team colour, so the model's own yellow-and-black hazard paint shows; the neutral grey
// would paint its stripes, band and pad trim grey. A held one wears its holder's colour, and it changes look at once each way. An ordinary neutral object keeps the grey.
import { ArcRotateCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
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

const GREY = '#888888', BLUE = '#3366ff', RED = '#dd2222';
const colorOf = (o: number): string => (o === 0 ? GREY : o === 1 ? BLUE : RED);

const pose = (id: number, template: string, owner: number): Pose => ({
  id, template, owner, x: 100, y: 50, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0,
});
const opts = (nowMs = 0): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs, prev: new Map() });
const box = { shape: 'box' as const, majorRadius: 20, minorRadius: 20, height: 40 };
const info = (kinds: string[], extra: Partial<TemplateInfo> = {}): TemplateInfo => ({ kinds, geometry: box, ...extra } as unknown as TemplateInfo);

const unit = (id: string): LoadedUnit => ({
  id, pack: new MemoryPackSource({}), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id, warnings: [], shadow: { type: 'none', texture: null, size: [0, 0], offset: [0, 0] },
    parts: [{
      key: 'body', renderer: 'model', attachTo: null, teamColor: true, ignoreConditions: [], defaultState: 0, transitions: [], procedural: null, recoil: null, trackMarks: null,
      states: [{ conditions: [[]], model: `models/${id}.glb`, animations: [], animationMode: 'loop', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], transitionKey: null, finishKey: null, turrets: [] }],
    }],
  } as unknown as VisualStatesV1,
});

describe('a map structure shows its own paint while unheld and its holder\'s colour once held', () => {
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
      ['u.obj.Cannon', info(['structure', 'selectable', 'immobile', 'capturable', 'objective'], { objective: { role: 'cannon' } } as Partial<TemplateInfo>)],
      ['u.Depot', info(['structure', 'selectable', 'capturable'])], // a neutral building with no `objective`
      ['u.Rock', info(['prop', 'immobile'])],
    ]), colorOf);
    layer.expectSkins = true;
    for (const id of ['u.obj.Cannon', 'u.Depot', 'u.Rock']) layer.setSkin(id, new SkinTemplate(unit(id), scene));
    return layer;
  };
  /** The colour the view's model was last given ('' = none: the model's own paint). */
  const teamOf = (layer: UnitLayer, id: number): string => {
    const v = (layer as unknown as { views: Map<number, { skin: { teamHex: string } | null }> }).views.get(id);
    if (!v?.skin) throw new Error(`no skin on view ${id}`);
    return v.skin.teamHex;
  };

  it('an unheld structure gets no team colour, while ordinary neutral objects keep the grey', () => {
    const layer = make();
    layer.sync([pose(1, 'u.obj.Cannon', 0), pose(2, 'u.Depot', 0), pose(3, 'u.Rock', 0)], opts());
    expect(teamOf(layer, 1)).toBe('');
    expect(teamOf(layer, 2)).toBe(GREY);
    expect(teamOf(layer, 3)).toBe(GREY);
  });

  it('a held structure wears its holder\'s colour', () => {
    const layer = make();
    layer.sync([pose(1, 'u.obj.Cannon', 1), pose(2, 'u.obj.Cannon', 2)], opts());
    expect(teamOf(layer, 1)).toBe(BLUE);
    expect(teamOf(layer, 2)).toBe(RED);
  });

  it('it changes look at once each way: unheld to blue, blue to red, and back to its own paint when its holder is defeated', () => {
    const layer = make();
    const seen: string[] = [];
    let t = 0;
    for (const owner of [0, 1, 2, 0]) {
      layer.sync([pose(1, 'u.obj.Cannon', owner)], opts((t += 16)));
      seen.push(teamOf(layer, 1));
    }
    expect(seen).toEqual(['', BLUE, RED, '']);
  });
});
