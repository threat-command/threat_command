// Pure maths and data for Compare mode (no Babylon, no DOM). Scene space is Y up, right-handed; a unit's length runs along X,
// its width along Z and its height along Y.
import type { UnitV0 } from '@threat-command/packs';
import { gamePose, type CameraPose } from '../map/cameraPresets';

export type Vec3 = readonly [number, number, number];
export interface Bounds { min: Vec3; max: Vec3 }
export interface Size { /** along Z */ width: number; /** along X */ length: number; /** along Y */ height: number }

export function sizeOf(b: Bounds): Size {
  return { length: b.max[0] - b.min[0], height: b.max[1] - b.min[1], width: b.max[2] - b.min[2] };
}

/** The largest horizontal extent (the figure "same size" matches). */
export function maxHorizontal(s: Size): number { return Math.max(s.width, s.length); }

export type SizeRule = 'horizontal' | 'height';

/**
 * Which extent "same size" matches. Infantry stand upright and their rest pose has the arms out (a Ranger is 19.5 wide, 3.7 long and
 * 14.6 tall), so for them the heights are matched; everything else matches the largest horizontal extent.
 */
export function sizeRule(zhCategory: string | null | undefined, oursCategory: string | null | undefined): SizeRule {
  return zhCategory === 'infantry' || oursCategory === 'infantry' ? 'height' : 'horizontal';
}

const extentFor = (s: Size, rule: SizeRule): number => (rule === 'height' ? s.height : maxHorizontal(s));

/** Factor that makes `ours` as large as `reference` by the rule's extent; 1 when either has no usable size. */
export function sameSizeScale(reference: Size, ours: Size, rule: SizeRule = 'horizontal'): number {
  const r = extentFor(reference, rule);
  const o = extentFor(ours, rule);
  if (!(r > 0) || !(o > 0) || !Number.isFinite(r) || !Number.isFinite(o)) return 1;
  return r / o;
}

export function scaleSize(s: Size, k: number): Size { return { width: s.width * k, length: s.length * k, height: s.height * k }; }

// ── stats ────────────────────────────────────────────────────────────────────

export interface MeshStat {
  /** getTotalIndices() / 3 */
  triangles: number;
  vertices: number;
  /** Identity of the material (equal keys count once). */
  material: string | null;
  textures: Array<{ key: string; width: number; height: number }>;
}

export interface SideStats {
  triangles: number;
  vertices: number;
  meshes: number;
  materials: number;
  textures: number;
  /** Pixel size of the largest texture, by pixel count; null when there are none. */
  largestTexture: { width: number; height: number } | null;
}

export function aggregateStats(meshes: readonly MeshStat[]): SideStats {
  const mats = new Set<string>();
  const texs = new Map<string, { width: number; height: number }>();
  let triangles = 0, vertices = 0;
  for (const m of meshes) {
    triangles += m.triangles;
    vertices += m.vertices;
    if (m.material !== null) mats.add(m.material);
    for (const t of m.textures) if (!texs.has(t.key)) texs.set(t.key, { width: t.width, height: t.height });
  }
  let largest: { width: number; height: number } | null = null;
  for (const t of texs.values()) if (largest === null || t.width * t.height > largest.width * largest.height) largest = t;
  return { triangles, vertices, meshes: meshes.length, materials: mats.size, textures: texs.size, largestTexture: largest };
}

// ── layout and cameras ───────────────────────────────────────────────────────

export interface Layout {
  /** Where to put the left and right anchors (scene coordinates). */
  leftAt: Vec3;
  rightAt: Vec3;
  /** The box that holds both models once placed. */
  bounds: Bounds;
}

/**
 * Stands two models side by side along X with a gap, both centred on Z = 0 and sitting on the grid (min Y = 0).
 * `left`/`right` are each model's bounds with its anchor at the origin and its final scale already applied.
 */
export function layoutSideBySide(left: Bounds, right: Bounds, gapFactor = 0.3): Layout {
  const len = (b: Bounds): number => b.max[0] - b.min[0];
  const dep = (b: Bounds): number => b.max[2] - b.min[2];
  const hgt = (b: Bounds): number => b.max[1] - b.min[1];
  const gap = Math.max(len(left), len(right), 0.01) * gapFactor;
  const total = len(left) + gap + len(right);
  const x0 = -total / 2;
  const place = (b: Bounds, minX: number): Vec3 => [minX - b.min[0], -b.min[1], -(b.min[2] + b.max[2]) / 2];
  const halfZ = Math.max(dep(left), dep(right)) / 2;
  return {
    leftAt: place(left, x0),
    rightAt: place(right, x0 + len(left) + gap),
    bounds: { min: [x0, 0, -halfZ], max: [x0 + total, Math.max(hgt(left), hgt(right)), halfZ] },
  };
}

/** EA's default RTS camera looking at the ground under the midpoint of `b`. */
export function gameZoomPose(b: Bounds): CameraPose {
  const mx = (b.min[0] + b.max[0]) / 2, mz = (b.min[2] + b.max[2]) / 2;
  return gamePose([mx, -mz, 0]);   // EA (x, y, z) -> scene (x, z, -y)
}

export interface CloseupPose { target: Vec3; alpha: number; beta: number; radius: number }

export const CLOSEUP_MARGIN = 0.08;

/** Corners of `b` relative to `target`, expressed in the view frame of an ArcRotateCamera at (alpha, beta): right, up, and toward-the-camera. */
function viewFrame(b: Bounds, target: Vec3, alpha: number, beta: number): Array<{ x: number; y: number; f: number }> {
  const f: Vec3 = [Math.cos(alpha) * Math.sin(beta), Math.cos(beta), Math.sin(alpha) * Math.sin(beta)];
  const dotUp = f[1];
  const upRaw: Vec3 = [-dotUp * f[0], 1 - dotUp * f[1], -dotUp * f[2]];
  const ul = Math.hypot(...upRaw) || 1;
  const u: Vec3 = [upRaw[0] / ul, upRaw[1] / ul, upRaw[2] / ul];
  const r: Vec3 = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
  const out: Array<{ x: number; y: number; f: number }> = [];
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) {
    const c: Vec3 = [x - target[0], y - target[1], z - target[2]];
    out.push({ x: c[0] * r[0] + c[1] * r[1] + c[2] * r[2], y: c[0] * u[0] + c[1] * u[1] + c[2] * u[2], f: c[0] * f[0] + c[1] * f[1] + c[2] * f[2] });
  }
  return out;
}

/**
 * Three-quarter view (about 29 degrees off the side, 27 degrees up) that fits all eight corners of `b` inside a window of
 * `aspect` (= width / height) with a vertical field of view `vfov`, leaving `CLOSEUP_MARGIN` of the half-extent free on every side.
 */
export function closeupPose(b: Bounds, aspect: number, vfov: number): CloseupPose {
  const target: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
  const alpha = Math.PI / 2 - 0.5, beta = Math.PI / 2 - 0.47;
  const tanV = Math.tan(vfov / 2) * (1 - CLOSEUP_MARGIN);
  const tanH = Math.tan(vfov / 2) * Math.max(aspect, 0.1) * (1 - CLOSEUP_MARGIN);
  // A corner at (x, y, f) is at depth R - f from the camera, so it fits when |x| <= (R - f) tanH and |y| <= (R - f) tanV.
  let radius = 1;
  for (const c of viewFrame(b, target, alpha, beta)) radius = Math.max(radius, Math.abs(c.x) / tanH + c.f, Math.abs(c.y) / tanV + c.f);
  return { target, alpha, beta, radius };
}

/** Largest |x| / depth and |y| / depth (as fractions of the half-field-of-view tangents) of the corners of `b` seen from `pose`; at most 1 means it fits. */
export function projectedFill(b: Bounds, pose: CloseupPose, aspect: number, vfov: number): { x: number; y: number } {
  const tanV = Math.tan(vfov / 2), tanH = tanV * aspect;
  let fx = 0, fy = 0;
  for (const c of viewFrame(b, pose.target, pose.alpha, pose.beta)) {
    const depth = pose.radius - c.f;
    fx = Math.max(fx, Math.abs(c.x) / depth / tanH);
    fy = Math.max(fy, Math.abs(c.y) / depth / tanV);
  }
  return { x: fx, y: fy };
}

// ── presets ──────────────────────────────────────────────────────────────────

export interface PairPreset { name: string; ours: string; zh: string; /** label to try when the id is absent */ zhLabel?: string }

export const PAIR_PRESETS: readonly PairPreset[] = [
  { name: 'Sabre vs Crusader', ours: 'u2050.Sabre', zh: 'zh.AmericaTankCrusader', zhLabel: 'Crusader' },
  { name: 'Warden vs Ranger', ours: 'u2050.Warden', zh: 'zh.AmericaInfantryRanger', zhLabel: 'Ranger' },
  { name: 'Mantis vs Comanche', ours: 'u2050.Mantis', zh: 'zh.AmericaVehicleComanche', zhLabel: 'Comanche' },
  { name: 'Foundry vs War Factory', ours: 'u2050.Foundry', zh: 'zh.AmericaWarFactory', zhLabel: 'War Factory' },
];

export interface Resolved { unit: UnitV0 | null; /** how it was found */ via: 'id' | 'label' | 'none' }

/** Finds a unit by exact id, else by exact (case-insensitive) label, preferring an America id. */
export function resolveUnit(units: readonly UnitV0[], id: string, label?: string): Resolved {
  const byId = units.find((u) => u.id === id);
  if (byId) return { unit: byId, via: 'id' };
  if (label) {
    const want = label.toLowerCase();
    const hits = units.filter((u) => (u.label ?? '').toLowerCase() === want);
    const pick = hits.find((u) => /america/i.test(u.id)) ?? hits[0];
    if (pick) return { unit: pick, via: 'label' };
  }
  return { unit: null, via: 'none' };
}
