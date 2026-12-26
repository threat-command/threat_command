// Small vector helpers on the contract's `Vec2` / `Vec3` shapes (plan 5.1). Pure arithmetic.

import type { Vec2, Vec3 } from '../contracts';

export function dist2dSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

export function dist2d(a: Vec2, b: Vec2): number {
  return Math.sqrt(dist2dSq(a.x, a.y, b.x, b.y));
}

export function dist3d(a: Vec3, b: Vec3): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
