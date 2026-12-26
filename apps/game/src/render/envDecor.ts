// The ground decor of the 2050 environment look proof (docs/plans/environment-look.md E4, slice 5): grass tufts (three crossed alpha-tested cards) and small stones (a low-poly rock), drawn as
// thin instances under the map root, a few draw calls whatever the count. The placements come from `planDecor` (envDecorPlan.ts); this file only draws them: the geometry and the textures are
// made here from code (nothing outside the project's own procedural sources), and a distance cull keeps the instance buffers to what is near the camera. Decor is not in the sim, is not
// pickable, casts no shadow, and hides under a structure's footprint when one is built there (`hideWithin`).
import { Color3, Material, Mesh, RawTexture, StandardMaterial, Texture, VertexData, type Scene, type TransformNode } from '@babylonjs/core';
import { groundHeight, type HeightGrid } from '@threat-command/client/map/placement';
import { insideFootprint, type Footprint } from '@threat-command/client/map/footprint';
import { instanceMatrix } from './propLayer';
import type { DecorKind, DecorPlacement } from './envDecorPlan';

/** The nominal size of a tuft's cards (units): under 4 tall even at the largest scale. */
export const TUFT_WIDTH = 4.6;
export const TUFT_HEIGHT = 3.8;
/** Nothing is drawn past this distance from the camera's ground point. */
export const TUFT_DRAW = 340;
export const STONE_DRAW = 460;

/** The pixels of a tuft card: RGBA, `size` square, row 0 the foot (v = 0). Blades are tapered triangles from the foot, dark at the root and light at the tip; everything else is clear. */
export function tuftPixels(size: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const hash = (n: number): number => { let h = Math.imul(n + 1, 2654435761); h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
  const blades = 9;
  for (let b = 0; b < blades; b++) {
    const foot = 0.5 + (hash(b * 7) - 0.5) * 0.46;
    const len = (0.55 + 0.45 * hash(b * 7 + 1)) * size;
    const lean = (hash(b * 7 + 2) - 0.5) * 0.5 * size;
    const w0 = (0.05 + 0.05 * hash(b * 7 + 3)) * size;
    const shade = 0.8 + 0.4 * hash(b * 7 + 4);
    for (let y = 0; y < len; y++) {
      const t = y / len;
      const cx = foot * size + lean * t * t;
      const half = w0 * (1 - t) * 0.5 + 0.4;
      for (let x = Math.floor(cx - half); x <= Math.ceil(cx + half); x++) {
        if (x < 0 || x >= size || Math.abs(x + 0.5 - cx) > half) continue;
        const o = (y * size + x) * 4;
        const r = (46 + 100 * t) * shade, g = (84 + 96 * t) * shade, bl = (28 + 30 * t) * shade;
        out[o] = Math.min(255, r); out[o + 1] = Math.min(255, g); out[o + 2] = Math.min(255, bl); out[o + 3] = 255;
      }
    }
  }
  return out;
}

/** Three vertical cards crossing at 60 degrees, Z up, the foot at z = 0. */
export function tuftVertexData(): VertexData {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let c = 0; c < 3; c++) {
    const a = (c * Math.PI) / 3;
    const dx = Math.cos(a) * TUFT_WIDTH * 0.5, dy = Math.sin(a) * TUFT_WIDTH * 0.5;
    const base = positions.length / 3;
    positions.push(-dx, -dy, 0, dx, dy, 0, dx, dy, TUFT_HEIGHT, -dx, -dy, TUFT_HEIGHT);
    for (let i = 0; i < 4; i++) normals.push(0, 0, 1); // lit like the ground it grows on, from above
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const vd = new VertexData();
  vd.positions = positions; vd.normals = normals; vd.uvs = uvs; vd.indices = indices;
  return vd;
}

/** A small low-poly stone: an icosahedron pulled flat, each vertex moved a little by a fixed hash, flat shaded, about 1.4 units across, sitting on the ground. */
export function stoneVertexData(): VertexData {
  const t = (1 + Math.sqrt(5)) / 2;
  const base: [number, number, number][] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const jitter = (i: number, k: number): number => { let h = Math.imul(i * 3 + k + 11, 2654435761); h ^= h >>> 15; h = Math.imul(h, 2246822519); return 0.82 + 0.36 * (((h ^ (h >>> 13)) >>> 0) / 4294967296); };
  const v = base.map((p, i) => {
    const l = Math.hypot(p[0], p[1], p[2]);
    return [(p[0] / l) * 0.8 * jitter(i, 0), (p[1] / l) * 0.65 * jitter(i, 1), (p[2] / l) * 0.5 * jitter(i, 2) + 0.3] as [number, number, number];
  });
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (const f of faces) {
    const a = v[f[0]!]!, b = v[f[1]!]!, c = v[f[2]!]!;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    // outward: away from the stone's centre (0, 0, 0.3)
    const mx = (a[0] + b[0] + c[0]) / 3, my = (a[1] + b[1] + c[1]) / 3, mz = (a[2] + b[2] + c[2]) / 3 - 0.3;
    const flip = nx * mx + ny * my + nz * mz < 0;
    const k = positions.length / 3;
    for (const p of flip ? [a, c, b] : [a, b, c]) { positions.push(p[0], p[1], p[2]); normals.push(flip ? -nx : nx, flip ? -ny : ny, flip ? -nz : nz); }
    indices.push(k, k + 1, k + 2);
  }
  const vd = new VertexData();
  vd.positions = positions; vd.normals = normals; vd.indices = indices;
  return vd;
}

interface Inst { x: number; y: number; m: Float32Array; tint: readonly [number, number, number]; hidden: boolean }
interface Group { kind: DecorKind; mesh: Mesh; insts: Inst[]; capacity: number; matrices: Float32Array | null; colors: Float32Array | null; draw2: number }

export interface DecorStats { tufts: number; stones: number; visible: number; drawCalls: number; triangles: number; hidden: number; ms: number }

export class DecorLayer {
  private readonly groups: Group[] = [];
  private readonly material: StandardMaterial[] = [];
  private tex: RawTexture | null = null;
  private last: { x: number; y: number; r: number } | null = null;
  private dirty = true;
  stats: DecorStats = { tufts: 0, stones: 0, visible: 0, drawCalls: 0, triangles: 0, hidden: 0, ms: 0 };

  constructor(private readonly scene: Scene, private readonly parent: TransformNode) {}

  /** Makes the meshes and the instance lists for `plan`, at the ground heights of `grid`. */
  build(plan: readonly DecorPlacement[], grid: HeightGrid): DecorStats {
    const t0 = performance.now();
    for (const kind of ['tuft', 'stone'] as const) {
      const mesh = new Mesh(`decor:${kind}`, this.scene);
      (kind === 'tuft' ? tuftVertexData() : stoneVertexData()).applyToMesh(mesh);
      mesh.material = this.materialOf(kind);
      mesh.parent = this.parent;
      mesh.isPickable = false;
      mesh.doNotSyncBoundingInfo = true;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.thinInstanceCount = 0;
      mesh.setEnabled(false);
      const draw = kind === 'tuft' ? TUFT_DRAW : STONE_DRAW;
      this.groups.push({ kind, mesh, insts: [], capacity: 0, matrices: null, colors: null, draw2: draw * draw });
    }
    for (const p of plan) {
      const g = this.groups.find((x) => x.kind === p.kind) as Group;
      g.insts.push({ x: p.x, y: p.y, m: instanceMatrix(p.x, p.y, groundHeight(grid, p.x, p.y), p.angle, p.scale), tint: p.tint, hidden: false });
    }
    this.stats = { ...this.stats, tufts: this.groups[0]!.insts.length, stones: this.groups[1]!.insts.length, ms: Math.round(performance.now() - t0) };
    this.dirty = true;
    return this.stats;
  }

  private materialOf(kind: DecorKind): StandardMaterial {
    const std = new StandardMaterial(`decor:${kind}`, this.scene);
    std.diffuseColor = Color3.White();
    std.specularColor = new Color3(0.02, 0.02, 0.02);
    // the same small lift as the props' stand-in material: the scene's ambient term is black for a StandardMaterial, so a face turned from the sun would draw black
    std.emissiveColor = new Color3(0.2, 0.21, 0.23);
    std.backFaceCulling = false;
    if (kind === 'tuft') {
      this.tex ??= RawTexture.CreateRGBATexture(tuftPixels(64), 64, 64, this.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
      this.tex.hasAlpha = true;
      this.tex.wrapU = Texture.CLAMP_ADDRESSMODE;
      this.tex.wrapV = Texture.CLAMP_ADDRESSMODE;
      std.diffuseTexture = this.tex;
      std.useAlphaFromDiffuseTexture = true;
      std.alphaCutOff = 0.45;
      std.transparencyMode = Material.MATERIAL_ALPHATEST;
    }
    this.material.push(std);
    return std;
  }

  /** A structure was built here: decor under its footprint (and a few units round it) goes. Returns how many instances it hid. */
  hideWithin(f: Footprint): number {
    let n = 0;
    for (const g of this.groups) for (const i of g.insts) if (!i.hidden && insideFootprint(f, i.x, i.y, 3)) { i.hidden = true; n++; }
    if (n > 0) { this.dirty = true; this.stats.hidden += n; }
    return n;
  }

  /** Fills the instance buffers with the instances near the camera's ground point. Cheap to call every frame: nothing happens until the camera moved 24 units or the radius changed. */
  cull(cx: number, cy: number, radius: number): void {
    const l = this.last;
    if (!this.dirty && l !== null && Math.hypot(cx - l.x, cy - l.y) < 24 && Math.abs(radius - l.r) < 0.08 * l.r) return;
    this.last = { x: cx, y: cy, r: radius };
    this.dirty = false;
    let visible = 0, calls = 0, tris = 0;
    for (const g of this.groups) {
      const r2 = Math.min(g.draw2, radius * radius);
      const pick: Inst[] = [];
      for (const i of g.insts) {
        if (i.hidden) continue;
        const d2 = (i.x - cx) * (i.x - cx) + (i.y - cy) * (i.y - cy);
        if (d2 <= r2) pick.push(i);
      }
      const n = pick.length;
      if (g.capacity < Math.max(1, n)) {
        g.capacity = Math.max(64, n * 2);
        g.matrices = new Float32Array(g.capacity * 16);
        g.colors = new Float32Array(g.capacity * 4);
        g.mesh.thinInstanceSetBuffer('matrix', g.matrices, 16, false);
        g.mesh.thinInstanceSetBuffer('color', g.colors, 4, false);
      }
      const mb = g.matrices as Float32Array, cb = g.colors as Float32Array;
      pick.forEach((i, k) => { mb.set(i.m, k * 16); cb[k * 4] = i.tint[0]; cb[k * 4 + 1] = i.tint[1]; cb[k * 4 + 2] = i.tint[2]; cb[k * 4 + 3] = 1; });
      g.mesh.thinInstanceCount = n;
      g.mesh.thinInstanceBufferUpdated('matrix');
      g.mesh.thinInstanceBufferUpdated('color');
      g.mesh.setEnabled(n > 0);
      visible += n;
      if (n > 0) { calls++; tris += n * (g.kind === 'tuft' ? 6 : 20); }
    }
    this.stats = { ...this.stats, visible, drawCalls: calls, triangles: tris };
  }

  dispose(): void {
    for (const g of this.groups) g.mesh.dispose(false, false);
    this.groups.length = 0;
    for (const m of this.material) m.dispose(false, false);
    this.material.length = 0;
    this.tex?.dispose();
    this.tex = null;
  }
}
