import { GltfBuilder, quatDot, quatMultiply, quatNormalize, quatRotate } from '@threat-command/formats';
import type { GltfAnimChannel, GltfAnimSampler, W3dAnimation, W3dHierarchy } from '@threat-command/formats';
import type { ConvertedAnimation, Diagnostic } from '../contracts';
import { diagError, diagInfo, diagWarning } from '../diagnostics';
import { MESH_GROUP_SUFFIX, ZUP_TO_YUP, addHierarchyNodes, restRotation } from './skinning';

/** Frame rate used when a file declares 0. */
const DEFAULT_FPS = 30;

interface Keys {
  values: Float32Array;
  /** Rest value repeated over the full track is dropped. */
  atRest: boolean;
}

/**
 * Translation keys: `pt + rotate(pr, at)`. EA applies the animated translation in the pivot's own
 * base frame (`Matrix3D::Translate` rotates by the matrix rows), so it composes with the base
 * rotation and is NOT a plain `pt + at`.
 */
export function translationKeys(pt: readonly [number, number, number], pr: readonly [number, number, number, number], at: Float32Array, frames: number): Keys {
  const values = new Float32Array(frames * 3);
  const rest = [Math.fround(pt[0]), Math.fround(pt[1]), Math.fround(pt[2])];
  let atRest = true;
  for (let f = 0; f < frames; f++) {
    const rotated = quatRotate(pr, [at[f * 3] as number, at[f * 3 + 1] as number, at[f * 3 + 2] as number]);
    for (let k = 0; k < 3; k++) {
      const v = Math.fround((pt[k] as number) + (rotated[k] as number));
      values[f * 3 + k] = v;
      if (v !== rest[k]) atRest = false;
    }
  }
  return { values, atRest };
}

/**
 * Rotation keys: `normalize(pr (x) aq)` -- base rotation first, animation rotation applied in the
 * pivot's frame (`Transform * Build_Matrix3D(q)`). Consecutive keys are kept in one hemisphere so
 * glTF's shortest-arc interpolation matches the engine's.
 */
export function rotationKeys(pr: readonly [number, number, number, number], aq: Float32Array, frames: number): Keys {
  const values = new Float32Array(frames * 4);
  const rest = pr.map(Math.fround);
  let prev: [number, number, number, number] = pr as [number, number, number, number];
  let atRest = true;
  for (let f = 0; f < frames; f++) {
    const a = quatNormalize([aq[f * 4] as number, aq[f * 4 + 1] as number, aq[f * 4 + 2] as number, aq[f * 4 + 3] as number]);
    let q = quatNormalize(quatMultiply(pr, a));
    if (quatDot(prev, q) < 0) q = [-q[0], -q[1], -q[2], -q[3]];
    prev = q;
    for (let k = 0; k < 4; k++) {
      const v = Math.fround(q[k] as number);
      values[f * 4 + k] = v;
      if (v !== rest[k]) atRest = false;
    }
  }
  return { values, atRest };
}

export interface AnimationGroupResult {
  glb: Uint8Array;
  diagnostics: Diagnostic[];
}

/**
 * Build one animation glb holding every clip in `anims` (all must use `hierarchy`). Node names equal
 * the model glb's pivot names, so the viewer retargets by name.
 */
export function buildAnimationGlb(
  anims: readonly W3dAnimation[],
  hierarchy: W3dHierarchy,
  rootName: string,
  generator: string,
  perClip: (clip: W3dAnimation, d: Diagnostic) => void,
): Uint8Array {
  const b = new GltfBuilder({ generator });
  const root = b.node({ name: rootName, rotation: ZUP_TO_YUP });
  const { nodes, names } = addHierarchyNodes(b, hierarchy, root);
  const groupNodes = new Map<number, number>();
  const groupFor = (pivot: number): number => {
    let g = groupNodes.get(pivot);
    if (g === undefined) {
      g = b.node({ name: `${names[pivot] as string}${MESH_GROUP_SUFFIX}` });
      b.addChild(nodes[pivot] as number, g);
      groupNodes.set(pivot, g);
    }
    return g;
  };

  for (const anim of anims) {
    const fps = anim.frameRate > 0 ? anim.frameRate : DEFAULT_FPS;
    if (anim.frameRate <= 0) perClip(anim, diagWarning('bad-frame-rate', `${anim.fullName}: frame rate ${anim.frameRate}; assuming ${DEFAULT_FPS}`));
    const frames = anim.numFrames;
    const times = new Float32Array(frames);
    for (let f = 0; f < frames; f++) times[f] = f / fps;
    let timesAccessor: number | undefined;
    const input = () => (timesAccessor ??= b.accessor(times, 'SCALAR', { minMax: true }));
    const channels: GltfAnimChannel[] = [];
    const samplers: GltfAnimSampler[] = [];
    const addChannel = (node: number, path: 'translation' | 'rotation' | 'scale', values: Float32Array, type: 'VEC3' | 'VEC4', interpolation: 'LINEAR' | 'STEP') => {
      const output = b.accessor(values, type);
      samplers.push({ input: input(), output, interpolation });
      channels.push({ sampler: samplers.length - 1, target: { node, path } });
    };

    let rootIgnored = false;
    const outOfRange = new Set<number>();
    for (const track of anim.tracks) {
      if (track.pivot === 0) {
        if (!rootIgnored) perClip(anim, diagInfo('root-channel-ignored', `${anim.fullName}: channels on the root pivot are not used by the engine`));
        rootIgnored = true;
        continue;
      }
      const pivot = hierarchy.pivots[track.pivot];
      if (!pivot) {
        outOfRange.add(track.pivot);
        continue;
      }
      const node = nodes[track.pivot] as number;
      if (track.kind === 'translation') {
        const keys = translationKeys(pivot.translation, restRotation(pivot), track.values, frames);
        if (!keys.atRest) addChannel(node, 'translation', keys.values, 'VEC3', 'LINEAR');
      } else {
        const keys = rotationKeys(restRotation(pivot), track.values, frames);
        if (!keys.atRest) addChannel(node, 'rotation', keys.values, 'VEC4', 'LINEAR');
      }
    }
    for (const vis of anim.visibility) {
      if (vis.pivot === 0) continue;
      if (!hierarchy.pivots[vis.pivot]) {
        outOfRange.add(vis.pivot);
        continue;
      }
      let allVisible = true;
      const values = new Float32Array(frames * 3);
      for (let f = 0; f < frames; f++) {
        const v = vis.visible[f] ? 1 : 0;
        if (!v) allVisible = false;
        values[f * 3] = values[f * 3 + 1] = values[f * 3 + 2] = v;
      }
      // Always-visible is the node's rest state: no channel needed. Anything else becomes a STEP scale 1/0.
      if (!allVisible) addChannel(groupFor(vis.pivot), 'scale', values, 'VEC3', 'STEP');
    }
    if (outOfRange.size > 0) {
      // EA's loader discards these channels too (hrawanim.cpp: "referring to missing Bone").
      perClip(anim, diagWarning('channel-pivot-out-of-range', `${anim.fullName}: dropped channels for pivot(s) ${[...outOfRange].sort((a, b) => a - b).join(', ')}; hierarchy ${hierarchy.name} has ${hierarchy.pivots.length}`));
    }
    if (channels.length === 0) {
      // glTF needs at least one channel; keep the clip's duration with a rest-pose key on pivot 1 (or the root).
      perClip(anim, diagInfo('static-animation', `${anim.fullName}: no pivot moves; emitting a rest-pose clip`));
      const target = hierarchy.pivots.length > 1 ? 1 : 0;
      const rest = (hierarchy.pivots[target] as W3dHierarchy['pivots'][number]).translation;
      const values = new Float32Array(frames * 3);
      for (let f = 0; f < frames; f++) for (let k = 0; k < 3; k++) values[f * 3 + k] = rest[k] as number;
      addChannel(nodes[target] as number, 'translation', values, 'VEC3', 'LINEAR');
    }
    b.animation({ name: anim.fullName.toLowerCase(), channels, samplers });
  }
  b.scene([root], rootName);
  return b.toGlb();
}

/** Convert every animation of one file that shares a hierarchy into `ConvertedAnimation` records. */
export function convertAnimationGroup(
  anims: readonly W3dAnimation[],
  hierarchyName: string,
  hierarchy: W3dHierarchy | undefined,
  asset: string,
  rootName: string,
  generator: string,
  fromTruncatedFile: boolean,
): ConvertedAnimation[] {
  const perClipDiags = new Map<W3dAnimation, Diagnostic[]>();
  for (const a of anims) {
    const list: Diagnostic[] = [];
    if (fromTruncatedFile) list.push(diagWarning('truncated-file', `${a.fullName}: the file is truncated; the animation may be incomplete`));
    perClipDiags.set(a, list);
  }
  const record = (clip: W3dAnimation, d: Diagnostic) => (perClipDiags.get(clip) as Diagnostic[]).push(d);

  let glb: Uint8Array = new Uint8Array(0);
  if (!hierarchy || hierarchy.pivots.length === 0) {
    for (const a of anims) record(a, diagError('missing-hierarchy', `${a.fullName}: hierarchy ${hierarchyName} not found`));
  } else {
    try {
      glb = buildAnimationGlb(anims, hierarchy, rootName, generator, record);
    } catch (e) {
      for (const a of anims) record(a, diagError('animation-convert-failed', `${a.fullName}: ${e instanceof Error ? e.message : String(e)}`));
    }
  }
  return anims.map((a) => ({
    asset,
    clip: a.fullName.toLowerCase(),
    hierarchy: hierarchyName.toLowerCase(),
    frames: a.numFrames,
    fps: a.frameRate > 0 ? a.frameRate : DEFAULT_FPS,
    glb,
    diagnostics: perClipDiags.get(a) as Diagnostic[],
  }));
}
