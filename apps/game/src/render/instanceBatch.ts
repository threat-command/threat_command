// A fixed-capacity set of thin instances of one mesh, rewritten every frame by its owner: the superweapon tells and the Rabble crowd are drawn with these (one draw call per batch, one
// shared material, no per-object mesh, material or texture, GPU memory fixed at creation). The buffers are plain `Float32Array`s Babylon re-uploads after a context loss.
import { Mesh, VertexData, type Scene } from '@babylonjs/core';

export class InstanceBatch {
  readonly mesh: Mesh;
  private readonly matrices: Float32Array;
  private readonly colors: Float32Array;
  private n = 0;

  constructor(scene: Scene, name: string, vertexData: VertexData, readonly capacity: number) {
    this.mesh = new Mesh(name, scene);
    vertexData.applyToMesh(this.mesh);
    this.matrices = new Float32Array(capacity * 16);
    this.colors = new Float32Array(capacity * 4);
    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.thinInstanceSetBuffer('color', this.colors, 4, false);
    this.mesh.thinInstanceCount = 0;
    this.mesh.isPickable = false;
    // the instances move every frame, so the mesh's own bounds mean nothing: it is always submitted
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
  }

  /** Instances written this frame. */
  get count(): number { return this.n; }

  begin(): void { this.n = 0; }

  /** Where instance `i` was last put (tests and QA). */
  translation(i: number): [number, number, number] { return [this.matrices[i * 16 + 12] as number, this.matrices[i * 16 + 13] as number, this.matrices[i * 16 + 14] as number]; }

  /** One instance: position, yaw about the vertical axis, a scale per axis and a colour (additive batches carry their brightness in rgb). False when the batch is full. */
  push(x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number, r: number, g: number, b: number, a = 1): boolean {
    if (this.n >= this.capacity) return false;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const o = this.n * 16;
    const m = this.matrices;
    // row-major as Babylon stores it: rows are the transformed basis vectors, the last row the translation
    m[o] = c * sx; m[o + 1] = 0; m[o + 2] = -s * sx; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = s * sz; m[o + 9] = 0; m[o + 10] = c * sz; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const k = this.n * 4;
    this.colors[k] = r; this.colors[k + 1] = g; this.colors[k + 2] = b; this.colors[k + 3] = a;
    this.n++;
    return true;
  }

  /** One instance standing up to face the camera: `view` is the camera's view matrix, whose columns are its right and up. The vertex data is drawn in x (right) and y (up); `size` is its half-extent. */
  pushFacing(x: number, y: number, z: number, view: ArrayLike<number>, size: number, r: number, g: number, b: number, a = 1): boolean {
    if (this.n >= this.capacity) return false;
    const o = this.n * 16;
    const m = this.matrices;
    for (let row = 0; row < 3; row++) {
      for (let k = 0; k < 3; k++) m[o + row * 4 + k] = (view[k * 4 + row] as number) * size;
      m[o + row * 4 + 3] = 0;
    }
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    this.colors.set([r, g, b, a], this.n * 4);
    this.n++;
    return true;
  }

  end(): void {
    this.mesh.thinInstanceCount = this.n;
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceBufferUpdated('color');
    this.mesh.setEnabled(this.n > 0);
  }

  dispose(): void { this.mesh.dispose(); }
}

/** A unit quad lying flat (x and z from -0.5 to 0.5), facing up. */
export function quadData(): VertexData {
  const d = new VertexData();
  d.positions = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5];
  d.indices = [0, 2, 1, 0, 3, 2];
  d.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
  return d;
}

/** A flat triangle pointing toward -z (a chevron): base from x -0.5 to 0.5 at z 0.5, tip at z -0.5. */
export function triangleData(): VertexData {
  const d = new VertexData();
  d.positions = [-0.5, 0, 0.5, 0.5, 0, 0.5, 0, 0, -0.5];
  d.indices = [0, 2, 1];
  d.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0];
  return d;
}

/** A flat annulus of outer radius 1 and the given inner radius. */
export function ringData(inner: number, segments = 64): VertexData {
  const d = new VertexData();
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pos.push(Math.cos(a) * inner, 0, Math.sin(a) * inner, Math.cos(a), 0, Math.sin(a));
    const j = (i + 1) % segments;
    idx.push(i * 2, j * 2 + 1, i * 2 + 1, i * 2, j * 2, j * 2 + 1);
  }
  d.positions = pos;
  d.indices = idx;
  d.normals = pos.map((_, i) => (i % 3 === 1 ? 1 : 0));
  return d;
}

/**
 * Flat pieces of the unit ring between two radii, each `span` radians wide: one centred on -z, or `count` of them evenly round the ring. Scaled by a ring's radius and turned about its
 * centre, a piece lies along the ring.
 */
export function arcData(inner: number, outer: number, span: number, segments = 4, count = 1): VertexData {
  const d = new VertexData();
  const pos: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k < count; k++) {
    for (let i = 0; i <= segments; i++) {
      const a = (k / count) * Math.PI * 2 + (i / segments - 0.5) * span;
      const at = pos.length / 3;
      pos.push(Math.sin(a) * inner, 0, -Math.cos(a) * inner, Math.sin(a) * outer, 0, -Math.cos(a) * outer);
      if (i < segments) idx.push(at, at + 1, at + 3, at, at + 3, at + 2);
    }
  }
  d.positions = pos;
  d.indices = idx;
  d.normals = pos.map((_, i) => (i % 3 === 1 ? 1 : 0));
  return d;
}

/** The dark plate every cue over a unit stands on (the hidden and silence cues' `rgba(13, 13, 13, 0.86)`), and the HUD's no-power red (`.pw-timer.unpowered`). */
const PLATE: readonly [number, number, number, number] = [0.051, 0.051, 0.051, 0.86];
export const NO_POWER_RED: readonly [number, number, number, number] = [1, 0.353, 0.29, 1];
/** The bolt, in the 24-unit box of the HUD's own power glyph (`glyphs.ts` `power`), as the two convex halves it is filled by. */
const BOLT: readonly (readonly [number, number])[] = [[13, 2.8], [5.5, 13.4], [11.1, 13.4], [10.2, 21.2], [18, 10.2], [12.3, 10.2]];

/**
 * The no-power sign: a red bolt on a dark disc with a red rim, of radius 1 in x and y. It is drawn as geometry with its colours in the vertices, so it needs no texture; the disc and the rim
 * end in a thin feather, because a straight edge this small would show its steps.
 */
export function noPowerData(sides = 48): VertexData {
  const d = new VertexData();
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  /** Bands from the middle out: each radius with the colour it has there. */
  const bands: readonly [number, readonly [number, number, number, number]][] = [
    [0, PLATE], [0.8, PLATE], [0.84, NO_POWER_RED], [0.95, NO_POWER_RED], [1, [NO_POWER_RED[0], NO_POWER_RED[1], NO_POWER_RED[2], 0]],
  ];
  bands.forEach(([r, c], b) => {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pos.push(Math.cos(a) * r, Math.sin(a) * r, 0);
      col.push(...c);
      if (b === 0) continue;
      const j = (i + 1) % sides;
      const at = b * sides, under = at - sides;
      idx.push(under + i, at + i, at + j, under + i, at + j, under + j);
    }
  });
  const first = pos.length / 3;
  for (const [x, y] of BOLT) { pos.push((x - 11.75) / 15.4, (12 - y) / 15.4, 0); col.push(...NO_POWER_RED); }
  idx.push(...[0, 1, 2, 0, 2, 5, 2, 3, 4, 2, 4, 5].map((i) => first + i));
  d.positions = pos;
  d.indices = idx;
  d.colors = col;
  d.normals = pos.map((_, i) => (i % 3 === 2 ? -1 : 0));
  return d;
}

/** An open tube of radius 1 and height 1 from y 0, its vertex colour fading from white at the bottom to black at the top (additive: a column of light that thins upward). */
export function columnData(sides = 20): VertexData {
  const d = new VertexData();
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    pos.push(Math.cos(a), 0, Math.sin(a), Math.cos(a), 1, Math.sin(a));
    col.push(1, 1, 1, 1, 0, 0, 0, 1);
    const j = (i + 1) % sides;
    idx.push(i * 2, j * 2, i * 2 + 1, j * 2, j * 2 + 1, i * 2 + 1);
  }
  d.positions = pos;
  d.indices = idx;
  d.colors = col;
  d.normals = pos.map((_, i) => (i % 3 === 1 ? 0 : (i % 3 === 0 ? 1 : 0)));
  return d;
}
