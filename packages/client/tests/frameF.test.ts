// Frame F (docs/plans/skin2050-model-gaps.md decision F): our models carry W3D's -90 degrees about X on the root, like Zero Hour imports, so the engine's
// turret yaw (`Quaternion.RotationAxis(Z, yaw)` on the yaw node, apps/game/src/render/skin.ts) turns the turret about the vertical.
// Without it that same code pitches the turret instead. This loads the real pack file through Babylon's glTF loader (the path the game takes) and does what skin.ts does.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { AbstractMesh, LoadAssetContainerAsync, NullEngine, Quaternion, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import '@babylonjs/loaders/glTF/2.0';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const PILOT = fileURLToPath(new URL('../../../content/packs/u2050-argent-pilot/models/sabre.glb', import.meta.url));
/** GEN_FRAMEF_GLB points the test at another file (the check that it fails on the old pilot pack). */
const GLB = process.env.GEN_FRAMEF_GLB ?? PILOT;
const Z_AXIS = new Vector3(0, 0, 1);

describe('frame F: the engine\'s turret yaw turns an authored model about the vertical', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  async function load(): Promise<Map<string, TransformNode>> {
    const bytes = new Uint8Array(await readFile(GLB));
    const container = await LoadAssetContainerAsync(bytes, scene, { pluginExtension: '.glb', pluginOptions: { gltf: { skipMaterials: true } } });
    container.addAllToScene();
    const nodes = new Map<string, TransformNode>();
    for (const n of scene.transformNodes) if (!nodes.has(n.name)) nodes.set(n.name, n);
    for (const m of scene.meshes) if (m instanceof AbstractMesh && !nodes.has(m.name)) nodes.set(m.name, m);
    return nodes;
  }
  const world = (n: TransformNode): Vector3 => {
    const chain: TransformNode[] = [];
    for (let p: TransformNode | null = n; p; p = p.parent as TransformNode | null) chain.unshift(p);
    for (const c of chain) c.computeWorldMatrix(true);
    return n.getAbsolutePosition().clone();
  };

  it('yawing TURRET by 90 degrees about local Z leaves MUZZLE01\'s height alone and turns its bearing by 90 degrees', async () => {
    const nodes = await load();
    const turret = nodes.get('TURRET'), muzzle = nodes.get('MUZZLE01');
    expect(turret, 'node TURRET').toBeDefined();
    expect(muzzle, 'node MUZZLE01').toBeDefined();
    const pivot0 = world(turret!), m0 = world(muzzle!).subtract(pivot0);
    // what skin.ts does every frame for each turret
    const base = turret!.rotationQuaternion ? turret!.rotationQuaternion.clone() : Quaternion.FromEulerAngles(turret!.rotation.x, turret!.rotation.y, turret!.rotation.z);
    turret!.rotationQuaternion = Quaternion.RotationAxis(Z_AXIS, Math.PI / 2).multiply(base);
    const m1 = world(muzzle!).subtract(world(turret!));
    // the model must be a real gun: well ahead of the pivot, on the horizontal plane
    expect(Math.hypot(m0.x, m0.z)).toBeGreaterThan(2);
    expect(Math.abs(m1.y - m0.y)).toBeLessThan(0.01);                                    // height unchanged (+-1 cm)
    const turn = (Math.atan2(m1.z, m1.x) - Math.atan2(m0.z, m0.x)) * 180 / Math.PI;      // bearing about the vertical (Babylon Y is up)
    const wrapped = ((turn + 540) % 360) - 180;
    expect(Math.abs(Math.abs(wrapped) - 90)).toBeLessThan(1);                            // 90 degrees +-1
  });

  it('the unit faces +X in the world with the loader\'s own conversion: the muzzle is ahead of the turret pivot along the unit\'s forward axis', async () => {
    const nodes = await load();
    const turret = nodes.get('TURRET')!, muzzle = nodes.get('MUZZLE01')!, hull = nodes.get('HULL')!;
    const d = world(muzzle).subtract(world(turret));
    expect(Math.abs(d.x)).toBeGreaterThan(2);                  // the gun runs along the model's X axis
    expect(Math.abs(d.y)).toBeLessThan(0.7);                   // and level (the barrel pivot sits above the turret ring)
    expect(world(hull).y).toBeLessThan(0.05);                  // the hull node is on the ground
  });
});
