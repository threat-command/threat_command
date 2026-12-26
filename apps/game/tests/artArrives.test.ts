// The other half of the art-arrives-late fix (`App.requestSkin` retries; this is what its success does): a template marked as having no art draws the
// stand-in box, and the skin arriving later ends it — the next sync draws the model, not the box.
import { NullEngine, Scene } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import type { VisualStatesV1 } from '@threat-command/packs';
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

const tank: TemplateInfo = { id: 'x.Tank', kinds: ['vehicle'], layer: 'ground', geometry: { shape: 'box', majorRadius: 18, minorRadius: 10, height: 8 }, garrisonMax: 0, stealth: false };
const pose = (id: number): Pose => ({
  id, template: 'x.Tank', owner: 1, x: 100, y: 50, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0,
});
const opts = (): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs: 0, prev: new Map() });
const unit = (id: string): LoadedUnit => ({
  id, pack: new MemoryPackSource({}), diagnostics: [],
  visualStates: { schema: 'gen.visual-states/1', id, parts: [], warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 } } as unknown as VisualStatesV1,
});

describe('art that arrives after a failed first try', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  it('the stand-in box is drawn until setSkin, and the model replaces it afterwards', () => {
    const layer = new UnitLayer(scene, new Map([[tank.id, tank]]), () => '#ffffff');
    layer.pendingStandIns = true;
    layer.markNoSkin('x.Tank'); // the first load failed: the stand-in meanwhile
    const p = pose(1);
    layer.sync([p], opts());
    expect(scene.meshes.map((m) => m.name)).toContain('body1');
    expect(layer.stats().skinned).toBe(0);
    layer.setSkin('x.Tank', new SkinTemplate(unit('x.Tank'), scene)); // the retry succeeded
    layer.sync([p], opts());
    expect(layer.stats().skinned).toBe(1);
    expect(scene.meshes.map((m) => m.name)).not.toContain('body1');
  });
});
