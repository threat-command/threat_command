// A skinned soldier's clip has a position, a scale and a turn track for each of some 80 bones, and most of them never change: 2,400 of the 3,000 tracks of a late battle wrote the value the
// bone already had, every frame, at about a third of the animation's cost. Those are taken out of a unit's own copy of the clip before it starts. The pose drawn is the same one.
import { Quaternion, Vector3 } from '@babylonjs/core';
import type { Animation, AnimationGroup, Skeleton, TransformNode } from '@babylonjs/core';

/** A track is still when no key is further than this from the first (model units, quaternion components). */
const STILL = 1e-4;

/** The nodes a group drove before any track was taken out. */
const driven = new WeakMap<AnimationGroup, readonly unknown[]>();

/** Every node the clip moves or holds, the still ones included (a walker's legs are carried over from these: `legSettle.ts`). */
export function targetsOf(group: AnimationGroup): readonly unknown[] {
  return driven.get(group) ?? group.targetedAnimations.map((ta) => ta.target as unknown);
}

/** The nodes that are bones of these skeletons. */
export function boneNodes(skeletons: readonly Skeleton[]): Set<TransformNode> {
  return new Set(skeletons.flatMap((s) => s.bones.flatMap((b) => b.getTransformNode() ?? [])));
}

type Value = Vector3 | Quaternion;

function same(a: Value, b: Value): boolean {
  if (a instanceof Vector3) return a.equalsWithEpsilon(b as Vector3, STILL);
  const q = b as Quaternion;
  // q and -q are one turn
  return a.equalsWithEpsilon(q, STILL) || a.equalsWithEpsilon(q.scale(-1), STILL);
}

/** The one value a track holds for the whole clip, or null when it moves (or is a kind this does not judge). */
function stillValue(animation: Animation): Value | null {
  const keys = animation.getKeys();
  const first = keys[0]?.value as unknown;
  if (!(first instanceof Vector3 || first instanceof Quaternion)) return null;
  const flat = (t: unknown): boolean => t === undefined || ((t instanceof Vector3 || t instanceof Quaternion) && t.asArray().every((c) => c === 0));
  return keys.every((k) => flat(k.inTangent) && flat(k.outTangent) && same(first, k.value as Value)) ? first : null;
}

/**
 * Takes the still tracks of `group` (not yet started) out of it. Only for `bones`, which nothing but a clip writes; a node the code also turns or moves (`written`: a turret, a recoiling
 * barrel) keeps its tracks, since the clip writing over it every frame is part of what is drawn. A bone that already stands at the track's value just loses the track. One that does not is
 * put there now, as the first frame would have, unless `blends`: a clip that grows in from the pose the node is in needs the track to do so.
 */
export function dropStillTracks(group: AnimationGroup, bones: ReadonlySet<TransformNode>, written: ReadonlySet<TransformNode>, blends: boolean): void {
  const tracks = group.targetedAnimations;
  if (bones.size === 0 || tracks.length === 0) return;
  driven.set(group, tracks.map((ta) => ta.target as unknown));
  const kept = tracks.filter((ta) => {
    const node = ta.target as TransformNode;
    const property = ta.animation.targetProperty;
    if (!bones.has(node) || written.has(node) || (property !== 'position' && property !== 'rotationQuaternion' && property !== 'scaling')) return true;
    const value = stillValue(ta.animation);
    if (value === null) return true;
    const now = node[property] as Value | null;
    if (now !== null && same(value, now)) return false;
    if (blends) return true;
    if (now === null) node.rotationQuaternion = (value as Quaternion).clone();
    else (now as Vector3).copyFrom(value as Vector3);
    return false;
  });
  // a group with no track never starts, and its frame and end are read from the first one
  if (kept.length === 0) kept.push(tracks[0]!);
  tracks.splice(0, tracks.length, ...kept);
}
