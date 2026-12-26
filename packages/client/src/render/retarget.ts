import { AnimationGroup, type Scene, type TransformNode } from '@babylonjs/core';
import { buildRetargetMap } from './stateLogic';

export interface Retargeted {
  group: AnimationGroup;
  /** Clip target names that matched no node in the part (dropped). */
  missing: string[];
  mapped: number;
}

/**
 * Builds an AnimationGroup for `source` (loaded from an animation glb) that drives the nodes of
 * one part instance, matching targets by node name (milestone-1.md section 5.8). This is
 * AnimationGroup.clone(name, targetConverter) written out by hand so unmatched targets are
 * dropped and counted instead of being handed to Babylon as undefined.
 */
export function retargetGroup(scene: Scene, source: AnimationGroup, nodes: ReadonlyMap<string, TransformNode>, name: string): Retargeted {
  const targetName = (t: unknown): string => (t as { name?: string }).name ?? '';
  const { map, missing } = buildRetargetMap(
    source.targetedAnimations.map((ta) => targetName(ta.target)),
    nodes.keys(),
  );
  const group = new AnimationGroup(name, scene);
  let mapped = 0;
  for (const ta of source.targetedAnimations) {
    const nodeName = map.get(targetName(ta.target));
    const node = nodeName === undefined ? undefined : nodes.get(nodeName);
    if (!node) continue;
    group.addTargetedAnimation(ta.animation.clone(), node);
    mapped++;
  }
  return { group, missing, mapped };
}
