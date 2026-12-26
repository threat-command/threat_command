// The parts cut free at load (`foldingParts.ts`): a parked Cinder's wings fold inside its parking row, and a Batch's ramp reaches the ground when it stands and closes when it walks. A tiny model in
// each unit's own measures (root turned -90 degrees about X so local z is up), through the cut and the real SkinInstance.
import { AssetContainer, Mesh, NullEngine, Quaternion, Scene, TransformNode, Vector3, VertexData } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { cutFoldingParts } from '../src/render/foldingParts';
import { SkinInstance, SkinTemplate } from '../src/render/skin';
import type { Pose } from '../src/sim/snapshotStore';

type V3 = readonly [number, number, number];
const FT = 1 / 30;

const poseOf = (airborne: boolean): Pose => ({
  id: 1, template: 'u2050.Test', owner: 1, x: 0, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null,
});
const unit: LoadedUnit = {
  id: 'u2050.Test', pack: new MemoryPackSource({ 'models/test.glb': new Uint8Array(1) }), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id: 'u2050.Test', warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 },
    parts: [{
      key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, procedural: null, recoil: null, trackMarks: null, transitions: [],
      states: [{
        model: 'models/test.glb', conditions: [[]], animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], turrets: [], transitionKey: null, finishKey: null,
        particles: [], fireBones: [], waitForFinish: false,
      }],
    }],
  } as unknown as VisualStatesV1,
};

describe('folding parts', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  /** One mesh under HULL, its vertices given in the model's frame; the hull sits 0.5 up, as a real one is offset from its root. */
  const model = (rootName: string, triangles: readonly (readonly [V3, V3, V3])[]): AssetContainer => {
    const container = new AssetContainer(scene);
    const top = new TransformNode('__root__', scene);
    const root = new TransformNode(rootName, scene); root.parent = top; root.rotationQuaternion = Quaternion.RotationAxis(Vector3.Right(), -Math.PI / 2);
    const hull = new TransformNode('HULL', scene); hull.parent = root; hull.position.set(0, 0, 0.5);
    const mesh = new Mesh('node0', scene); mesh.parent = hull; mesh.sideOrientation = 1;
    const vd = new VertexData();
    vd.positions = triangles.flat().flatMap(([x, y, z]) => [x, y, z - 0.5]);
    vd.indices = triangles.flatMap((_, i) => [3 * i, 3 * i + 1, 3 * i + 2]);
    vd.applyToMesh(mesh);
    container.transformNodes.push(top, root, hull);
    container.meshes.push(mesh);
    for (const n of container.transformNodes) scene.removeTransformNode(n);
    scene.removeMesh(mesh);
    return container;
  };

  const instance = async (container: AssetContainer, scale: number, airborne: boolean, groundSpeed: number) => {
    const template = new SkinTemplate(unit, scene, { scale });
    template.container = async () => container;
    const skin = new SkinInstance(template, 'a');
    const run = (seconds: number, air: boolean, speed: number, halted = false): void => {
      for (let t = 0; t < seconds; t += FT) skin.update(poseOf(air), FT, { heightAt: null, world: { x: 0, y: 0, yaw: 0 }, groundSpeed: speed, halted });
    };
    run(FT / 2, airborne, groundSpeed);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    run(FT / 2, airborne, groundSpeed);
    expect(skin.errors).toEqual([]);
    /** The corners drawn of the meshes whose name matches: world x forward, y up, z to the right. */
    const corners = (match: RegExp): Vector3[] => skin.root.getChildMeshes(false).filter((m) => match.test(m.name) && m.isEnabled()).flatMap((m) => {
      m.computeWorldMatrix(true);
      const v = m.getVerticesData('position') as ArrayLike<number>, used = new Set(m.getIndices() as ArrayLike<number> as number[]);
      return [...used].map((i) => Vector3.TransformCoordinates(new Vector3(v[3 * i], v[3 * i + 1], v[3 * i + 2]), m.getWorldMatrix()));
    });
    return { skin, run, corners };
  };

  const cinder = (): AssetContainer => model('CINDER', [
    [[-5, 0, 1], [6, 0, 1], [0, 0, 3]],
    [[-3, 5, 1.2], [1, 5, 1.2], [-1, 8.1278, 1.2]],
    [[-3, -5, 1.2], [1, -5, 1.2], [-1, -8.1278, 1.2]],
  ]);
  const span = (corners: Vector3[]): number => Math.max(...corners.map((c) => Math.abs(c.z)));

  it('folds a parked Cinder\'s wings inside half the 40 units between parking rows, and spreads them in the air', async () => {
    const container = cinder();
    expect(cutFoldingParts(container, scene, 'models/cinder_lod1.glb')).toEqual(['WING_L', 'WING_R']);
    const flying = await instance(container, 3.642, true, 200);
    expect(span(flying.corners(/./))).toBeCloseTo(29.6, 1);
    // on the pad: folded within a second and a quarter, not at once
    flying.run(0.5, false, 0);
    expect(span(flying.corners(/./))).toBeGreaterThan(18);
    expect(span(flying.corners(/./))).toBeLessThan(29);
    flying.run(0.75, false, 0);
    expect(span(flying.corners(/./))).toBeLessThan(20);
    expect(Math.max(...flying.corners(/WING/).map((c) => c.y))).toBeGreaterThan(15);
    // a paused match holds them, and it spreads them again as it lifts off
    flying.run(2, true, 0, true);
    expect(span(flying.corners(/./))).toBeLessThan(20);
    flying.run(1.25, true, 0);
    expect(span(flying.corners(/./))).toBeCloseTo(29.6, 1);
    // one that first appears on the pad has them folded already
    const parked = await instance(container, 3.642, false, 0);
    expect(span(parked.corners(/./))).toBeLessThan(20);
    flying.skin.dispose(); parked.skin.dispose();
  });

  it('keeps the cut parts out of the scene and the same way out, and leaves a wreck and any other model whole', () => {
    const container = cinder();
    const before = scene.meshes.length;
    cutFoldingParts(container, scene, 'models/cinder_lod1.glb');
    expect(scene.meshes).toHaveLength(before);
    expect(container.meshes.map((m) => [m.name, (m as Mesh).sideOrientation])).toEqual([['node0', 1], ['WING_L_MESH', 1], ['WING_R_MESH', 1]]);
    expect(cutFoldingParts(cinder(), scene, 'models/cinder_wreck.glb')).toEqual([]);
    expect(cutFoldingParts(model('FLINT', [[[0, 5, 1], [1, 6, 1], [0, 8, 1]]]), scene, 'models/flint_lod1.glb')).toEqual([]);
  });

  it('runs a standing Batch\'s ramp down to the ground where its prints appear, and closes it while it walks', async () => {
    const container = model('BATCH', [
      [[-4.3, 0, 7], [5, 0, 7], [0, 0, 10]],
      // the ramp as modelled: from the door sill down to 4.25 m up
      [[-4.35, 1.9, 6.47], [-7, 1.9, 4.25], [-7, -1.9, 4.25]],
      [[-4.35, 1.9, 6.47], [-7, -1.9, 4.25], [-4.35, -1.9, 6.47]],
    ]);
    expect(cutFoldingParts(container, scene, 'models/batch_lod1.glb')).toEqual(['RAMP', 'RAMP2', 'RAMP3']);
    const s = await instance(container, 4.497, false, 0);
    const foot = (): Vector3 => s.corners(/RAMP/).reduce((low, c) => (c.y < low.y ? c : low));
    expect(foot().y).toBeGreaterThan(-1.5);
    expect(foot().y).toBeLessThan(0.5); // it was 19 up
    expect(foot().x).toBeGreaterThan(-46);
    expect(foot().x).toBeLessThan(-42); // the prints appear 44 behind
    s.run(1.25, false, 36);
    expect(foot().y).toBeGreaterThan(28); // closed: nothing hangs below the sill
    // it stands a moment before it lets the ramp down
    s.run(0.3, false, 0);
    expect(foot().y).toBeGreaterThan(28);
    s.run(1.25, false, 0);
    expect(foot().y).toBeLessThan(0.5);
    s.skin.dispose();
  });
});
