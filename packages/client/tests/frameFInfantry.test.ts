// Open question 3 of docs/plans/skin2050-model-gaps.md: do rigged infantry still animate under frame F? Loads a built infantry model and its clips, retargets each clip onto
// the model's nodes the way the client does (retarget.ts, by node name), plays it to a frame, and compares the bones' world positions with the same unit built Y-up (before frame F).
// It needs built files, which are not in the repo, so it runs only when GEN_INFANTRY_NEW (and optionally GEN_INFANTRY_OLD) name a unit folder with models/<key>.glb and anims/<key>.glb.
// Env: GEN_INFANTRY_NEW=<dir> GEN_INFANTRY_OLD=<dir> GEN_INFANTRY_KEY=warden
import { readFile } from 'node:fs/promises';
import { LoadAssetContainerAsync, NullEngine, Scene, TransformNode } from '@babylonjs/core';
import '@babylonjs/loaders/glTF/2.0';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { retargetGroup } from '../src/render/retarget';

const NEW = process.env.GEN_INFANTRY_NEW, OLD = process.env.GEN_INFANTRY_OLD, KEY = process.env.GEN_INFANTRY_KEY ?? 'warden';

interface Pose { mapped: number; total: number; missing: string[]; bones: Map<string, number[]> }

async function poses(dir: string, clip: string, at = 0.5): Promise<Pose> {
  const engine = new NullEngine(); const scene = new Scene(engine);
  try {
    const opts = { pluginExtension: '.glb', pluginOptions: { gltf: { skipMaterials: true } } };
    const model = await LoadAssetContainerAsync(new Uint8Array(await readFile(`${dir}/models/${KEY}.glb`)), scene, opts);
    model.addAllToScene();
    const anim = await LoadAssetContainerAsync(new Uint8Array(await readFile(`${dir}/anims/${KEY}.glb`)), scene, opts);
    const nodes = new Map<string, TransformNode>();
    for (const n of model.transformNodes) nodes.set(n.name, n);
    const src = anim.animationGroups.find((g) => g.name === clip || g.name.endsWith(`.${clip}`) || g.name === `${KEY}.${clip}`);
    expect(src, `clip ${clip} among ${anim.animationGroups.map((g) => g.name).join(',')}`).toBeDefined();
    const r = retargetGroup(scene, src!, nodes, `t.${clip}`);
    const mid = src!.from + (src!.to - src!.from) * at;
    r.group.start(false, 1, src!.from, src!.to); r.group.goToFrame(mid); r.group.pause();
    const root = [...nodes.values()].find((n) => n.parent === null || n.name === KEY.toUpperCase()) ?? null;
    const bones = new Map<string, number[]>();
    for (const [name, n] of nodes) {
      n.computeWorldMatrix(true);
      const p = n.getAbsolutePosition();
      bones.set(name, [p.x, p.y, p.z]);
    }
    void root;
    return { mapped: r.mapped, total: src!.targetedAnimations.length, missing: r.missing, bones };
  } finally { scene.dispose(); engine.dispose(); }
}

/** World-space bounding box of a loaded model's meshes (rest pose), in Babylon's frame. */
async function bounds(dir: string, file: string): Promise<{ min: number[]; max: number[]; meshes: number; roots: string[] }> {
  const engine = new NullEngine(); const scene = new Scene(engine);
  try {
    const model = await LoadAssetContainerAsync(new Uint8Array(await readFile(`${dir}/models/${file}`)), scene, { pluginExtension: '.glb', pluginOptions: { gltf: { skipMaterials: true } } });
    model.addAllToScene();
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]; let meshes = 0;
    for (const m of model.meshes) {
      if (m.getTotalVertices() === 0) continue;
      meshes++; m.computeWorldMatrix(true);
      const bb = m.getHierarchyBoundingVectors(false);
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, [bb.min.x, bb.min.y, bb.min.z][k]!); max[k] = Math.max(max[k]!, [bb.max.x, bb.max.y, bb.max.z][k]!); }
    }
    return { min, max, meshes, roots: model.rootNodes.map((n) => n.name) };
  } finally { scene.dispose(); engine.dispose(); }
}

describe.skipIf(!NEW)('rigged infantry LOD1', () => {
  it('has the same scene roots as LOD0 and a skinned bounding box within 5% of it (a LOD1 that lost the armature stands 3x smaller and lies down)', async () => {
    const a = await bounds(NEW as string, `${KEY}.glb`), b = await bounds(NEW as string, `${KEY}_lod1.glb`);
    expect(b.roots).toEqual(a.roots);
    expect(b.meshes).toBe(a.meshes);
    for (let k = 0; k < 3; k++) {
      const ext = a.max[k]! - a.min[k]!;
      expect(Math.abs((b.max[k]! - b.min[k]!) - ext) / Math.max(ext, 0.05), `axis ${k}`).toBeLessThan(0.05);
      expect(Math.abs(b.min[k]! - a.min[k]!)).toBeLessThan(0.05 * Math.max(...a.max.map((v, i) => v - a.min[i]!)));
    }
  });
});

describe.skipIf(!NEW)('rigged infantry under frame F', () => {
  let engine: NullEngine; beforeEach(() => { engine = new NullEngine(); }); afterEach(() => engine.dispose());

  for (const clip of ['idle', 'walk', 'run', 'shoot', 'fall']) {
    it(`retargetGroup drives every channel of the ${clip} clip`, async () => {
      const p = await poses(NEW as string, clip);
      expect(p.total).toBeGreaterThan(0);
      expect(p.missing).toEqual([]);
      expect(p.mapped).toBe(p.total);
    });
  }

  it('the pose is not vacuous: playing the run clip moves the hands and feet by more than 5 cm between its start and its middle', async () => {
    const a = await poses(NEW as string, 'run', 0), b = await poses(NEW as string, 'run', 0.5);
    let moved = 0;
    for (const [name, p] of a.bones) {
      const q = b.bones.get(name);
      if (q && /Hand|Foot/i.test(name)) moved = Math.max(moved, Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!));
    }
    expect(moved).toBeGreaterThan(0.05);
  });

  it.skipIf(!OLD)('the bones end up where they did before frame F (same pose, same world), within 2 cm', async () => {
    const a = await poses(NEW as string, 'run'), b = await poses(OLD as string, 'run');
    let worst = 0, compared = 0;
    for (const [name, p] of a.bones) {
      const q = b.bones.get(name);
      if (!q || !/Hand|Foot|Head|Thigh|Upperarm|Spine|Pelvis/i.test(name)) continue;
      worst = Math.max(worst, Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!)); compared++;
    }
    expect(compared).toBeGreaterThan(8);
    expect(worst).toBeLessThan(0.02);
  });
});
