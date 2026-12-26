// A unit that stands still costs nothing to place: Babylon marks a node's matrix for recomputing on ANY write of its transform, the same value included, and a forced
// `computeWorldMatrix(true)` recomputes every ancestor, which then recomputes every mesh under them. So per-frame code writes a transform only when it changes, and asks
// for a current matrix through `currentWorld`, which recomputes only what has moved.
import { TransformNode, type Matrix, type Quaternion, type Vector3 } from '@babylonjs/core';

export function writeVector(v: Vector3, x: number, y: number, z: number): void {
  if (v.x !== x || v.y !== y || v.z !== z) v.copyFromFloats(x, y, z);
}

export function writeTurn(node: TransformNode, q: Quaternion): void {
  if (!node.rotationQuaternion?.equals(q)) node.rotationQuaternion = q;
}

/** The node's world matrix as of its transforms now: what `computeWorldMatrix(true)` returns, without recomputing a chain that has not changed. */
export function currentWorld(node: TransformNode): Matrix {
  const parent = node.parent;
  if (parent instanceof TransformNode) currentWorld(parent);
  // `_isDirty`: a new parent marks only this, which `isSynchronized` does not read
  if ((node as unknown as { _isDirty: boolean })._isDirty || !node.isSynchronized()) {
    node.markAsDirty(); // or a node already computed this render would hand back that matrix
    node.computeWorldMatrix();
  }
  return node.getWorldMatrix();
}
