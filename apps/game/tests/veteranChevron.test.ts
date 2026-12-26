// A veteran unit's chevron is a small plane with a shared material. When the skin supplies veteran icons (`setVeteranIcons`) but has none for the level, the material
// used to stay without a texture and drew as an opaque white rectangle beside the unit's health bar. The drawn chevron now stands in until an icon arrives, and stays when none does.
import { Mesh, NullEngine, Scene, type StandardMaterial } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import type { Pose } from '../src/sim/snapshotStore';
import type { TemplateInfo } from '../src/sim/protocol';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(this.width * this.height * 4).fill(255) }) : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const pose = (id: number, veterancy: string): Pose => ({
  id, template: 'x.Tank', owner: 1, x: 100, y: 50, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy, dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0,
});
const opts = (): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs: 0, prev: new Map() });
const tank: TemplateInfo = { id: 'x.Tank', kinds: ['vehicle'], layer: 'ground', geometry: { shape: 'box', majorRadius: 18, minorRadius: 10, height: 8 }, garrisonMax: 0, stealth: false } as TemplateInfo;

describe('veteran chevron', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  // 2050 objects wear their faction's veteran marker by the health bar instead (solar.io, 2026-12-14; apps/game/tests/vetMarker.test.ts), and still no fitted parts on the model
  it.each(['Argent', 'Kiln', 'Fray', 'NullDirective'])('a 2050 %s veteran gets the faction marker, no chevrons and no fitted parts', (side) => {
    const info = { ...tank, veteranFaction: `u2050.Faction${side}` };
    const layer = new UnitLayer(scene, new Map([[tank.id, info]]), () => '#3366ff');
    layer.setVeteranIcons(async () => null);
    const selected = { ...opts(), selected: new Set([5]) };
    layer.sync([pose(5, 'regular')], selected);
    const beforePromotion = new Set(scene.meshes);
    layer.sync([pose(5, 'veteran')], selected);
    expect(scene.meshes.filter((m) => !beforePromotion.has(m)).map((m) => m.name)).toEqual(['vet5']);
    expect(scene.getMeshByName('vet5')).toMatchObject({ billboardMode: Mesh.BILLBOARDMODE_ALL, isPickable: false });
    for (const v of ['veteran', 'elite', 'heroic']) {
      layer.sync([pose(5, v)], selected);
      expect(scene.getMeshByName('chev5')).toBeNull();
    }
  });

  it('uses the Zero Hour skin icon when it arrives', async () => {
    const layer = new UnitLayer(scene, new Map([[tank.id, tank]]), () => '#3366ff');
    const icon = new FakeCanvas(5, 5) as unknown as HTMLCanvasElement;
    layer.setVeteranIcons(async (level) => level === 1 ? icon : null);
    layer.sync([pose(5, 'veteran')], opts());
    const chev = scene.getMeshByName('chev5');
    expect(chev?.isEnabled()).toBe(true);
    const mat = chev?.material as StandardMaterial;
    await Promise.resolve(); // the icon promise's texture swap
    expect(mat.diffuseTexture?.getSize()).toMatchObject({ width: 5, height: 5 });
  });

  it('with skin icons wired but none for the level, the chevron keeps a textured material (never a plain white plane)', async () => {
    const layer = new UnitLayer(scene, new Map([[tank.id, tank]]), () => '#3366ff');
    layer.pendingStandIns = true;
    layer.markNoSkin('x.Tank');
    layer.setVeteranIcons(async () => null);
    layer.sync([pose(5, 'veteran')], opts());
    await new Promise((r) => setTimeout(r, 0)); // the icon promise settles with null
    layer.sync([pose(5, 'veteran')], opts());
    const chev = scene.meshes.find((m) => m.name === 'chev5')!;
    expect(chev.isEnabled()).toBe(true);
    const mat = chev.material as { name: string; diffuseTexture: unknown };
    expect(mat.name).toBe('vetMat1');
    expect(mat.diffuseTexture).not.toBeNull();
  });
});
