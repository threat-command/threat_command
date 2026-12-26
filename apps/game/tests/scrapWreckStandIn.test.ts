// The 2050 Scrap rule leaves a `u2050.Wreck` where a vehicle or structure died. The release has no model for it, so it used to draw as the generic stand-in: a neutral-coloured (white) box
// with a barrel, which read as a pile of enemy tanks without art. It now draws a heap of scrap.
import { NullEngine, Scene } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { wantsScrapStandIn } from '../src/render/standIns';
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

const pose = (id: number, template: string, owner: number): Pose => ({
  id, template, owner, x: 100, y: 50, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0,
});
const opts = (): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs: 0, prev: new Map() });

const wreck: TemplateInfo = {
  id: 'x.Wreck', kinds: ['structure', 'prop', 'immobile', 'wreck'], layer: 'ground', geometry: { shape: 'box', majorRadius: 18, minorRadius: 10, height: 8 }, garrisonMax: 0, stealth: false,
};
const tank: TemplateInfo = {
  id: 'x.Tank', kinds: ['vehicle'], layer: 'ground', geometry: { shape: 'box', majorRadius: 18, minorRadius: 10, height: 8 }, garrisonMax: 0, stealth: false,
};

describe('a neutral wreck without art', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const layerOf = (): UnitLayer => {
    const layer = new UnitLayer(scene, new Map([wreck, tank].map((i) => [i.id, i])), () => '#ffffff');
    layer.pendingStandIns = true;
    layer.markNoSkin('x.Wreck');
    layer.markNoSkin('x.Tank');
    return layer;
  };

  it('is recognised by its kind, and a vehicle is not', () => {
    expect(wantsScrapStandIn(wreck.kinds)).toBe(true);
    expect(wantsScrapStandIn(tank.kinds)).toBe(false);
  });

  it('draws a heap of scrap, not the box with a barrel', () => {
    const layer = layerOf();
    layer.sync([pose(9, 'x.Wreck', 0)], opts());
    const names = scene.meshes.map((m) => m.name);
    expect(names).toContain('scrap9Scorch');
    expect(names.filter((n) => /^scrap9Scrap\d+$/.test(n)).length).toBe(14);
    expect(names).not.toContain('body9');
    expect(names).not.toContain('barrel9');
  });

  it('a vehicle with no art still draws the box with a barrel', () => {
    const layer = layerOf();
    layer.sync([pose(8, 'x.Tank', 2)], opts());
    const names = scene.meshes.map((m) => m.name);
    expect(names).toContain('body8');
    expect(names).toContain('barrel8');
  });
});
