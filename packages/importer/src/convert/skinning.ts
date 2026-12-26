import { mat4FromTRS, mat4Invert, mat4Multiply, quatNormalize } from '@threat-command/formats';
import type { GltfBuilder, Mat4, QuatLike, W3dHierarchy } from '@threat-command/formats';
import { diagWarning } from '../diagnostics';
import type { Diagnostic } from '../contracts';

/** W3D is Z-up, glTF Y-up: one root node per glb rotates the whole model by -90 degrees about X. */
export const ZUP_TO_YUP: [number, number, number, number] = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2];

/** Suffix of the identity group node that carries a pivot's rigid meshes (and its visibility animation). */
export const MESH_GROUP_SUFFIX = '|meshes';

/**
 * glTF node name of every pivot. The first pivot to use a name keeps it; any later pivot with the
 * same name gets `#<pivot index>`. Model and animation glbs both use this function, so retargeting
 * by node name is exact even for duplicates.
 */
export function pivotNodeNames(h: W3dHierarchy): string[] {
  const used = new Set<string>();
  return h.pivots.map((p, i) => {
    let name = p.name === '' ? `pivot#${i}` : p.name;
    if (used.has(name)) name = `${p.name}#${i}`;
    while (used.has(name)) name += '#';
    used.add(name);
    return name;
  });
}

/** Rest rotation of a pivot as a unit quaternion (identity for an all-zero quaternion). */
export function restRotation(p: { rotation: QuatLike }): [number, number, number, number] {
  return quatNormalize(p.rotation);
}

/**
 * World matrix of every pivot in the bind pose: `world[i] = world[parent] * T(t_i) * R(q_i)`
 * (`HTreeClass::Anim_Update` with no animation). A parent index that is unusable (self, out of range
 * or part of a cycle) makes the pivot a root and adds a warning.
 */
export function bindWorldMatrices(h: W3dHierarchy, diagnostics: Diagnostic[]): Mat4[] {
  const n = h.pivots.length;
  const world: (Mat4 | undefined)[] = new Array<Mat4 | undefined>(n).fill(undefined);
  const resolve = (i: number): Mat4 => {
    const done = world[i];
    if (done) return done;
    const p = h.pivots[i] as W3dHierarchy['pivots'][number];
    const local = mat4FromTRS(p.translation, restRotation(p));
    const parent = effectiveParent(h, i);
    if (parent < 0 && p.parent >= 0) {
      diagnostics.push(diagWarning('bad-pivot-parent', `pivot ${i} (${p.name}) has unusable parent ${p.parent}; treating it as a root`));
    }
    const result = parent >= 0 ? mat4Multiply(resolve(parent), local) : local;
    world[i] = result;
    return result;
  };
  for (let i = 0; i < n; i++) resolve(i);
  return world as Mat4[];
}

/** Pivot parent as used for the node tree: invalid parents become roots (-1). */
export function effectiveParent(h: W3dHierarchy, i: number): number {
  const p = (h.pivots[i] as { parent: number }).parent;
  if (p < 0 || p >= h.pivots.length || p === i) return -1;
  // reject cycles by walking up at most n steps
  let cur = p;
  for (let steps = 0; steps <= h.pivots.length; steps++) {
    if (cur === i) return -1;
    const next = (h.pivots[cur] as { parent: number }).parent;
    if (next < 0 || next >= h.pivots.length) return p;
    cur = next;
  }
  return -1;
}

/** Inverse bind matrices as a flat column-major float array: `inverse(bindWorld[i])` for every pivot. */
export function inverseBindMatrices(world: readonly Mat4[]): Float32Array {
  const out = new Float32Array(world.length * 16);
  world.forEach((m, i) => {
    const inv = mat4Invert(m);
    for (let k = 0; k < 16; k++) out[i * 16 + k] = inv[k] as number;
  });
  return out;
}

export interface HierarchyNodes {
  /** glTF node id per pivot */
  nodes: number[];
  /** glTF node name per pivot */
  names: string[];
}

/**
 * Create one node per pivot (rest translation/rotation), wire them into the parent chain, and attach
 * root pivots to `rootNode`. Identity translation/rotation are omitted from the node.
 */
export function addHierarchyNodes(b: GltfBuilder, h: W3dHierarchy, rootNode: number): HierarchyNodes {
  const names = pivotNodeNames(h);
  const nodes = h.pivots.map((p, i) => {
    const q = restRotation(p);
    const rec: { name: string; translation?: [number, number, number]; rotation?: [number, number, number, number] } = { name: names[i] as string };
    if (p.translation[0] !== 0 || p.translation[1] !== 0 || p.translation[2] !== 0) rec.translation = [p.translation[0], p.translation[1], p.translation[2]];
    if (q[0] !== 0 || q[1] !== 0 || q[2] !== 0 || q[3] !== 1) rec.rotation = q;
    return b.node(rec);
  });
  h.pivots.forEach((_, i) => {
    const parent = effectiveParent(h, i);
    b.addChild(parent < 0 ? rootNode : (nodes[parent] as number), nodes[i] as number);
  });
  return { nodes, names };
}
