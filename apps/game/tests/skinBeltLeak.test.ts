// Belts: a unit's textures are released with the unit (render/skin.ts `clear`). The skin clones each material per instance, which clones its textures too; disposing the materials alone left
// every copy registered with the scene: 4700 `Texture` objects for 35 live units after four minutes of a 2050 skirmish (373 for one GPU texture), each re-requested by the engine's rebuild
// after a context loss. Real SkinTemplate and SkinInstance over real Babylon (NullEngine); the model is a hand-built container instead of a loaded glb.
import { AssetContainer, MeshBuilder, NullEngine, PBRMaterial, RawTexture, Scene, TransformNode } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { SkinInstance, SkinTemplate } from '../src/render/skin';
import type { Pose } from '../src/sim/snapshotStore';

const pose = (id: number): Pose => ({
  id, template: 'u.Warden', owner: 1, x: 100, y: 50, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null,
});

const unit: LoadedUnit = {
  id: 'u.Warden', pack: new MemoryPackSource({ 'models/warden.glb': new Uint8Array(1) }), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id: 'u.Warden', warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
    parts: [{ key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
      states: [{ model: 'models/warden.glb', conditions: [[]], animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [], transitionKey: null, finishKey: null, particles: [], fireBones: [], waitForFinish: false }] }],
  } as unknown as VisualStatesV1,
};

// Belts (render/skin.ts `setupBelts`): a tracked 2050 unit gives each belt (a TREADSL / TREADSR node's mesh) a material of its own and a scrolling texture. `Material.clone` clones the
// textures too, and the albedo copy was replaced and never freed, with the other copies: a belt left texture objects in the scene for as long as the page lived.
describe('belts release their texture copies', () => {
  let engine: NullEngine;
  let scene: Scene;
  let template: SkinTemplate;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    const container = new AssetContainer(scene);
    const root = new TransformNode('__root__', scene);
    const belt = new TransformNode('TREADSL', scene);
    belt.parent = root;
    const mat = new PBRMaterial('warden_belt', scene);
    const tex = [0, 1].map(() => RawTexture.CreateRGBATexture(new Uint8Array(64), 4, 4, scene, false, false));
    mat.albedoTexture = tex[0] as RawTexture; mat.bumpTexture = tex[1] as RawTexture;
    const mesh = MeshBuilder.CreateBox('beltMesh', { size: 1 }, scene);
    mesh.material = mat; mesh.parent = belt;
    container.transformNodes.push(root, belt); container.meshes.push(mesh); container.materials.push(mat); container.textures.push(...tex);
    scene.removeTransformNode(root); scene.removeTransformNode(belt); scene.removeMesh(mesh); scene.removeMaterial(mat); for (const t of tex) scene.removeTexture(t);
    template = new SkinTemplate(unit, scene);
    template.container = async () => container;
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

  it('building and removing 20 tracked units leaves no texture objects behind', async () => {
    const base = scene.textures.length;
    const live = new SkinInstance(template, 'live');
    live.update(pose(1), 0.016);
    await settle();
    expect(live.probe().treadMeshes).toBe(1);
    const held = scene.textures.length - base;
    for (let i = 0; i < 20; i++) {
      const s = new SkinInstance(template, `u${i}`);
      s.update(pose(i + 2), 0.016);
      await settle();
      s.dispose();
    }
    expect(scene.textures.length - base).toBe(held);
    live.dispose();
    expect(scene.textures.length - base).toBe(0);
  });

  it('a template that is disposed takes its containers with it', async () => {
    const s = new SkinInstance(template, 'one');
    s.update(pose(1), 0.016);
    await settle();
    s.dispose();
    template.dispose();
    await settle();
    expect(scene.materials.filter((m) => m.name === 'warden_belt')).toHaveLength(0);
  });
});
