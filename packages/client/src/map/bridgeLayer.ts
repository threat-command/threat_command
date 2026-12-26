// Bridge models on the terrain (Milestone 3b; docs/components/bridges.md, "Drawing"). EA `W3DBridge` / `W3DBridgeBuffer`: a bridge's model has three sub-objects, BRIDGE_LEFT, BRIDGE_SPAN and
// BRIDGE_RIGHT. The bridge is drawn from the map's `from` to `to` point (each on the terrain plus `BRIDGE_FLOAT_AMT`): the left end at the start, the span repeated `numSpans` times
// (the number of whole spans that fit, at least 0) and the right end, with the whole model stretched along the bridge so it fits exactly; the width and height are scaled by the
// template's `scale`. A model whose sections do not line up (or that has no span) is a FIXED bridge: its left mesh alone is stretched over the whole length.
// Each damage state has its own model; the layer shows one at a time (`setState`).

import { Color3, Material, Mesh, StandardMaterial, VertexData, type AbstractMesh, type Scene, type TransformNode } from '@babylonjs/core';
import type { BridgeTemplateV0, MapBridgeV3, RoadTypesV0 } from '@threat-command/packs';
import { applyGenFlags } from '../render/materials';
import type { ModelLoader } from '../render/modelLoader';
import { appendMesh, type Group } from './prototypes';
import { groundHeight, type HeightGrid } from './placement';

export type BridgeDamage = 'pristine' | 'damaged' | 'reallyDamaged' | 'broken';
export const BRIDGE_DAMAGE_STATES: readonly BridgeDamage[] = ['pristine', 'damaged', 'reallyDamaged', 'broken'];
/** `BRIDGE_FLOAT_AMT`. */
export const BRIDGE_FLOAT_AMT = 0.25;

interface V3 { x: number; y: number; z: number }

/** One sub-object mesh in model space (Z up, the sub-object's transform applied), as `W3DBridge::load` reads it. */
export interface BridgePart {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  material: Material | null;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface BridgeModel {
  left: BridgePart;
  span: BridgePart | null;
  right: BridgePart | null;
  fixed: boolean;
  /** `m_length`: right.maxX - left.minX (1 at the least). */
  length: number;
}

function partOf(g: Group, material: Material | null): BridgePart {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < g.positions.length; i += 3) {
    const x = g.positions[i] as number, y = g.positions[i + 1] as number;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { positions: g.positions, normals: g.normals, uvs: g.uvs, indices: g.indices, material, minX, maxX, minY, maxY };
}

/** The sectional-or-fixed decision and the lengths of `W3DBridge::load`, from the three parts. */
export function modelOf(left: BridgePart, span: BridgePart | null, right: BridgePart | null): BridgeModel {
  let fixed = span === null || right === null;
  let length = 1;
  if (!fixed && span && right) {
    length = Math.max(1, right.maxX - left.minX);
    const allowable = 0.05 * length;
    if (left.maxX > span.minX + allowable) fixed = true;
    if (right.minX < span.maxX - allowable) fixed = true;
  } else {
    length = Math.max(1, left.maxX - left.minX);
  }
  return { left, span: fixed ? null : span, right: fixed ? null : right, fixed, length };
}

export interface PlacedPart { part: BridgePart; positions: Float32Array; normals: Float32Array }

/**
 * `W3DBridge::getIndicesNVertices`: the parts of the bridge in world space. `scale` is the template's `bridgeScale`. Pure.
 */
export function layoutBridge(model: BridgeModel, start: V3, end: V3, scale: number): PlacedPart[] {
  let vx = end.x - start.x, vy = end.y - start.y, vz = end.z - start.z;
  const desiredLength = Math.hypot(vx, vy, vz);
  if (vx * vx + vy * vy + vz * vz < 1) { // EA normalises a degenerate vector
    const l = Math.hypot(vx, vy, vz) || 1;
    vx /= l; vy /= l; vz /= l;
  }
  let nx = -vy, ny = vx;
  const nl = Math.hypot(nx, ny) || 1;
  nx = (nx / nl) * scale;
  ny = (ny / nl) * scale;
  const deltaZ = desiredLength > 0 ? (end.z - start.z) / desiredLength : 0;
  const deltaX = Math.sqrt(Math.max(0, 1 - deltaZ * deltaZ));
  const zx = -deltaZ * scale, zz = deltaX * scale;
  const out: PlacedPart[] = [];
  const place = (part: BridgePart, vec: V3, xOffset: number): void => {
    const n = part.positions.length / 3;
    const positions = new Float32Array(n * 3);
    const normals = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = part.positions[i * 3] as number, y = part.positions[i * 3 + 1] as number, z = part.positions[i * 3 + 2] as number;
      positions[i * 3] = (x + xOffset) * vec.x + y * nx + z * zx + start.x;
      positions[i * 3 + 1] = (x + xOffset) * vec.y + y * ny + start.y;
      positions[i * 3 + 2] = (x + xOffset) * vec.z + z * zz + start.z;
      const ax = part.normals[i * 3] as number, ay = part.normals[i * 3 + 1] as number, az = part.normals[i * 3 + 2] as number;
      const wx = ax * vec.x + ay * nx + az * zx, wy = ax * vec.y + ay * ny, wz = ax * vec.z + az * zz;
      const l = Math.hypot(wx, wy, wz) || 1;
      normals[i * 3] = wx / l; normals[i * 3 + 1] = wy / l; normals[i * 3 + 2] = wz / l;
    }
    out.push({ part, positions, normals });
  };
  if (model.fixed || model.span === null || model.right === null) {
    // a fixed bridge: the one mesh stretched over the whole length (`getModelVerticesFixed`)
    const vec = { x: vx / model.length, y: vy / model.length, z: vz / model.length };
    place(model.left, vec, -model.left.minX);
    return out;
  }
  const spanLength = model.right.minX - model.left.maxX;
  const spannable = desiredLength - (model.length - spanLength);
  const numSpans = Math.max(0, Math.floor((spannable + spanLength / 2) / spanLength));
  const bridgeLength = model.length + (numSpans - 1) * spanLength;
  const vec = { x: vx / bridgeLength, y: vy / bridgeLength, z: vz / bridgeLength };
  const xOffset = -model.left.minX;
  place(model.left, vec, xOffset);
  for (let i = 0; i < numSpans; i++) place(model.span, vec, xOffset + i * spanLength);
  place(model.right, vec, xOffset + (numSpans - 1) * spanLength);
  return out;
}

/** The procedural bridge of a template with no model (the 2050 world pack's `u2050.bridge.Span` until its art exists): the kit of docs/plans/map-props-art.md 3 in plain boxes. */
export const STAND_IN_ABUTMENT = 25;
export const STAND_IN_SEGMENT = 50;

export interface StandInBridgeGeometry { positions: number[]; normals: number[]; colors: number[]; indices: number[] }

/**
 * A bridge deck from `start` to `end` (world, Z up, the top surface along the line) of the given width: two abutments of 25, the segments between, a road strip, kerbs and rails.
 * Pure. The abutments reach 22 below the deck so they stand on the banks; the deck is 4 thick.
 */
export function standInBridge(start: V3, end: V3, width: number): StandInBridgeGeometry {
  const g: StandInBridgeGeometry = { positions: [], normals: [], colors: [], indices: [] };
  const vx = end.x - start.x, vy = end.y - start.y, vz = end.z - start.z;
  const L = Math.hypot(vx, vy, vz) || 1;
  const u = { x: vx / L, y: vy / L, z: vz / L };
  const sl = Math.hypot(u.y, u.x) || 1;
  const side = { x: -u.y / sl, y: u.x / sl, z: 0 };
  const up = { x: u.y * side.z - u.z * side.y, y: u.z * side.x - u.x * side.z, z: u.x * side.y - u.y * side.x };
  const at = (a: number, w: number, h: number): V3 => ({ x: start.x + u.x * a + side.x * w + up.x * h, y: start.y + u.y * a + side.y * w + up.y * h, z: start.z + u.z * a + side.z * w + up.z * h });
  const quad = (p: V3[], n: V3, c: readonly [number, number, number]): void => {
    const base = g.positions.length / 3;
    for (const q of p) { g.positions.push(q.x, q.y, q.z); g.normals.push(n.x, n.y, n.z); g.colors.push(c[0], c[1], c[2], 1); }
    g.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const neg = (v: V3): V3 => ({ x: -v.x, y: -v.y, z: -v.z });
  /** A box from a0..a1 along the bridge, w0..w1 across and h0..h1 up. */
  const box = (a0: number, a1: number, w0: number, w1: number, h0: number, h1: number, c: readonly [number, number, number]): void => {
    quad([at(a0, w0, h1), at(a1, w0, h1), at(a1, w1, h1), at(a0, w1, h1)], up, c);
    quad([at(a0, w0, h0), at(a0, w1, h0), at(a1, w1, h0), at(a1, w0, h0)], neg(up), c);
    quad([at(a0, w1, h0), at(a0, w1, h1), at(a1, w1, h1), at(a1, w1, h0)], side, c);
    quad([at(a0, w0, h1), at(a0, w0, h0), at(a1, w0, h0), at(a1, w0, h1)], neg(side), c);
    quad([at(a1, w0, h0), at(a1, w1, h0), at(a1, w1, h1), at(a1, w0, h1)], u, c);
    quad([at(a0, w1, h0), at(a0, w0, h0), at(a0, w0, h1), at(a0, w1, h1)], neg(u), c);
  };
  const half = width / 2;
  const abut = Math.min(STAND_IN_ABUTMENT, L / 3);
  const CONCRETE = [0.62, 0.62, 0.6] as const;
  const DARK = [0.42, 0.42, 0.42] as const;
  const ROAD = [0.42, 0.42, 0.44] as const;
  box(0, abut, -half, half, -22, 0, DARK);
  box(L - abut, L, -half, half, -22, 0, DARK);
  box(abut, L - abut, -half, half, -4, 0, CONCRETE);
  box(0, L, -half, half, -0.01, 0.4, ROAD);
  const strip = Math.min(18, half - 4);
  box(0, L, -strip, strip, 0.4, 0.55, [0.3, 0.3, 0.32]);
  for (const sgn of [-1, 1]) {
    box(0, L, sgn * (half - 3), sgn * (half - 1), 0, 8, DARK); // the rails sit in the outer 4 units, where the sim's deck is not walkable
    for (let a = 0; a <= L; a += 12.5) box(a - 0.8, a + 0.8, sgn * (half - 3.5), sgn * (half - 0.5), 0, 9, CONCRETE);
  }
  return g;
}

/**
 * A bridge kit (docs/plans/map-props-art.md 3): the pieces of a modular bridge as art, Y up, running along +Z with the deck top at y = 0, each centred on its own length;
 * `segments` are the segment variants (0 plain, 1 with a lamp pair). The 2050 templates' kit is modelled in code (`bridgeKit2050.ts`, every damage state, with piers); a release's glb kit
 * (the prop art provider) is the pristine kit of any other template.
 */
/** `noShadow`: the part stays out of the sun's shadow map (a lamp lens: a draw call for nothing). */
export interface BridgeKitPart { vertexData: VertexData; material: Material; noShadow?: boolean }
export interface BridgeKit { from: BridgeKitPart[]; to: BridgeKitPart[]; segments: BridgeKitPart[][]; /** a pier, centred on a segment joint; placed where the water under the joint is deeper than `KIT_PIER_WATER` */ pier?: BridgeKitPart[] }
export const KIT_ABUTMENT = 25;
export const KIT_SEGMENT = 50;
/** A segment joint stands on a pier where the water under it is deeper than this (map-props-art.md 3). */
export const KIT_PIER_WATER = 6;

export interface KitPiece { piece: 'from' | 'segment' | 'to'; variant: number; centre: number }

/**
 * The pieces of a kit bridge `length` long: an abutment at each end and k = round((length - 50) / 50) segments, at least one (the generator makes bridges exactly 25 + 50 k + 25
 * long); `stretch` scales the pieces along the bridge so they meet both end points exactly. With two segment variants every second segment carries the lamps. Pure.
 */
export function kitPieces(length: number, segmentVariants: number): { pieces: KitPiece[]; stretch: number; segments: number; joints: number[] } {
  const k = Math.max(1, Math.round((length - 2 * KIT_ABUTMENT) / KIT_SEGMENT));
  const stretch = length / (2 * KIT_ABUTMENT + k * KIT_SEGMENT);
  const pieces: KitPiece[] = [{ piece: 'from', variant: 0, centre: (KIT_ABUTMENT / 2) * stretch }];
  for (let i = 0; i < k; i++) pieces.push({ piece: 'segment', variant: segmentVariants > 1 && i % 2 === 1 ? 1 : 0, centre: (KIT_ABUTMENT + KIT_SEGMENT * (i + 0.5)) * stretch });
  pieces.push({ piece: 'to', variant: 0, centre: length - (KIT_ABUTMENT / 2) * stretch });
  // the joints between two segments (a joint against an abutment is carried by the abutment's own block)
  const joints: number[] = [];
  for (let i = 1; i < k; i++) joints.push((KIT_ABUTMENT + KIT_SEGMENT * i) * stretch);
  return { pieces, stretch, segments: k, joints };
}

export interface KitFrame { start: V3; forward: V3; side: V3; up: V3; length: number }

/** The frame of a bridge from `start` to `end` in the map's Z-up world: `forward` along the deck (with its slope), `side` = up x forward, so the art's axes keep their handedness. */
export function kitFrame(start: V3, end: V3): KitFrame {
  const dx = end.x - start.x, dy = end.y - start.y, dz = end.z - start.z;
  const length = Math.hypot(dx, dy, dz) || 1;
  const f = { x: dx / length, y: dy / length, z: dz / length };
  const sl = Math.hypot(f.x, f.y) || 1;
  const side = { x: -f.y / sl, y: f.x / sl, z: 0 };   // (0, 0, 1) x forward, level
  const up = { x: side.y * f.z - side.z * f.y, y: side.z * f.x - side.x * f.z, z: side.x * f.y - side.y * f.x };   // side x forward... flipped below to point up
  const upz = up.z < 0 ? { x: -up.x, y: -up.y, z: -up.z } : up;
  return { start, forward: f, side, up: upz, length };
}

/** An art point (x across, y up, z along) of a piece centred `centre` along the bridge, in the world. */
export function kitPoint(fr: KitFrame, centre: number, stretch: number, x: number, y: number, z: number): V3 {
  const a = centre + z * stretch;
  return { x: fr.start.x + fr.forward.x * a + fr.side.x * x + fr.up.x * y, y: fr.start.y + fr.forward.y * a + fr.side.y * x + fr.up.y * y, z: fr.start.z + fr.forward.z * a + fr.side.z * x + fr.up.z * y };
}

interface Placed {
  bridge: MapBridgeV3;
  template: BridgeTemplateV0 | undefined;
  start: V3;
  end: V3;
  states: Partial<Record<BridgeDamage, Mesh[]>>;
  shown: BridgeDamage | null;
}

export interface BridgeSnapshot { bridges: number; drawn: number; missing: string[]; triangles: number }

export class BridgeLayer {
  private placed: Placed[] = [];
  private readonly models = new Map<string, Promise<BridgeModel | null>>();
  private kitOf: ((template: string, state: BridgeDamage) => BridgeKit | null) | null = null;
  private grid: HeightGrid | null = null;
  private waterAt: ((x: number, y: number) => number | null) | null = null;
  snapshot: BridgeSnapshot = { bridges: 0, drawn: 0, missing: [], triangles: 0 };

  constructor(private readonly scene: Scene, private readonly parent: TransformNode, private readonly loader: ModelLoader) {}

  /**
   * `kitOf`: the art kit of a bridge template that has no model (the 2050 world's `u2050.bridge.Span`) in a damage state, drawn instead of the stand-in deck; null for none.
   * `waterAt`: the water surface height at a map point, or null where there is no water: a kit's piers stand only in water deeper than `KIT_PIER_WATER` (an overpass has none).
   */
  async build(bridges: readonly MapBridgeV3[], types: RoadTypesV0, grid: HeightGrid, kitOf: ((template: string, state: BridgeDamage) => BridgeKit | null) | null = null, waterAt: ((x: number, y: number) => number | null) | null = null): Promise<BridgeSnapshot> {
    this.dispose();
    this.kitOf = kitOf;
    this.grid = grid;
    this.waterAt = waterAt;
    const byId = new Map(types.bridges.map((b) => [b.id, b]));
    this.snapshot = { bridges: bridges.length, drawn: 0, missing: [], triangles: 0 };
    for (const b of bridges) {
      const z = (p: readonly [number, number]): number => groundHeight(grid, p[0], p[1]) + BRIDGE_FLOAT_AMT;
      this.placed.push({ bridge: b, template: byId.get(b.template), start: { x: b.from[0], y: b.from[1], z: z(b.from) }, end: { x: b.to[0], y: b.to[1], z: z(b.to) }, states: {}, shown: null });
    }
    await Promise.all(this.placed.map((_, i) => this.setState(i, 'pristine')));
    return this.snapshot;
  }

  count(): number {
    return this.placed.length;
  }

  /** Index of the bridge whose middle is nearest (x, y), or -1: how the game matches a sim bridge object to a map bridge. */
  indexNear(x: number, y: number): number {
    let best = -1;
    let bd = Infinity;
    this.placed.forEach((p, i) => {
      const d = Math.hypot((p.start.x + p.end.x) / 2 - x, (p.start.y + p.end.y) / 2 - y);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  shownState(i: number): BridgeDamage | null {
    return this.placed[i]?.shown ?? null;
  }

  /**
   * The meshes of the bridges shown now, nearest bridge first, for the sun shadow map (map-props-art.md 3: the span and the abutments cast). A bridge whose middle is farther than `radius`
   * plus half its length from (x, y) is left out; at most `max` meshes. Returns how many meshes could have cast.
   */
  casters(out: AbstractMesh[], x: number, y: number, radius: number, max: number): number {
    const near: { d: number; meshes: Mesh[] }[] = [];
    for (const p of this.placed) {
      const meshes = p.shown === null ? undefined : p.states[p.shown];
      if (meshes === undefined || meshes.length === 0) continue;
      const d = Math.hypot((p.start.x + p.end.x) / 2 - x, (p.start.y + p.end.y) / 2 - y);
      if (d > radius + Math.hypot(p.end.x - p.start.x, p.end.y - p.start.y) / 2) continue;
      near.push({ d, meshes });
    }
    near.sort((a, b) => a.d - b.d);
    let n = 0;
    for (const b of near) for (const m of b.meshes) { if (!m.isEnabled(false) || (m.metadata as { bridgeNoShadow?: boolean } | null)?.bridgeNoShadow === true) continue; n++; if (n <= max) out.push(m); }
    return n;
  }

  /** Shows the model of `state` for bridge `i` (loading and laying it out the first time). */
  async setState(i: number, state: BridgeDamage): Promise<void> {
    const p = this.placed[i];
    if (!p || p.shown === state) return;
    let meshes = p.states[state];
    if (meshes === undefined) {
      meshes = await this.layout(p, state);
      p.states[state] = meshes;
    }
    if (p.shown !== null) for (const m of p.states[p.shown] ?? []) m.setEnabled(false);
    for (const m of meshes) m.setEnabled(true);
    p.shown = state;
  }

  private model(path: string): Promise<BridgeModel | null> {
    let hit = this.models.get(path);
    if (hit === undefined) {
      hit = this.readModel(path);
      this.models.set(path, hit);
    }
    return hit;
  }

  private async readModel(path: string): Promise<BridgeModel | null> {
    if (!(await this.loader.has(path))) return null;
    const container = await this.loader.container(path);
    const inst = container.instantiateModelsToScene((n) => n, true);
    const parts: Partial<Record<'LEFT' | 'SPAN' | 'RIGHT', BridgePart>> = {};
    const flags = this.loader.flags(container);
    const done = new Set<Material>();
    try {
      const root = inst.rootNodes[0];
      for (const n of root?.getDescendants(false) ?? []) {
        if (!(n instanceof Mesh) || n.getTotalVertices() === 0) continue;
        const name = n.name.toUpperCase();
        const key = name.endsWith('BRIDGE_LEFT') ? 'LEFT' : name.endsWith('BRIDGE_SPAN') ? 'SPAN' : name.endsWith('BRIDGE_RIGHT') ? 'RIGHT' : null;
        if (key === null) continue;
        const g: Group = { positions: [], normals: [], uvs: [], indices: [], vertexCount: 0 };
        appendMesh(g, n);
        // the material's own flags (two-sided, blending, depth write) as the map objects get them
        const mat = n.material;
        if (mat && !done.has(mat)) {
          done.add(mat);
          const f = flags.get(mat.name);
          if (f) applyGenFlags(mat, f, []);
          // some bridge models (the stone arch) show only their undersides with back-face culling on: draw both sides
          mat.backFaceCulling = false;
        }
        parts[key] = partOf(g, mat);
      }
    } finally {
      // the materials stay with the container; the instance's nodes are not needed once the vertices are read
      inst.dispose();
    }
    return parts.LEFT === undefined ? null : modelOf(parts.LEFT, parts.SPAN ?? null, parts.RIGHT ?? null);
  }

  private async layout(p: Placed, state: BridgeDamage): Promise<Mesh[]> {
    const path = p.template?.models[state] ?? null;
    if (path === null) {
      // a template with a deck (minY, maxY) and no model gets its kit in each damage state it has one for, else the stand-in deck in its pristine state only
      if (p.template !== undefined && p.template.minY !== null && p.template.maxY !== null && !p.template.models.pristine) {
        const kit = this.kitOf?.(p.bridge.template, state) ?? null;
        if (kit !== null) return this.kitMeshes(p, kit, state);
        if (state !== 'pristine') return [];
        const geo = standInBridge(p.start, p.end, (p.template.maxY - p.template.minY) * p.template.scale);
        const mesh = new Mesh(`bridge:${p.bridge.name ?? p.bridge.template}:standin`, this.scene, this.parent);
        const vd = new VertexData();
        vd.positions = geo.positions; vd.normals = geo.normals; vd.colors = geo.colors; vd.indices = geo.indices;
        vd.applyToMesh(mesh);
        const mat = new StandardMaterial(`bridgeStandIn`, this.scene);
        mat.diffuseColor = Color3.White();
        mat.specularColor = new Color3(0.04, 0.04, 0.04);
        mat.emissiveColor = new Color3(0.2, 0.21, 0.23);
        mat.backFaceCulling = false;
        mesh.material = mat;
        mesh.isPickable = false;
        mesh.setEnabled(false);
        this.snapshot.triangles += geo.indices.length / 3;
        this.snapshot.drawn++;
        return [mesh];
      }
      if (state === 'pristine') this.snapshot.missing.push(p.bridge.template);
      return [];
    }
    const model = await this.model(path);
    if (model === null) {
      this.snapshot.missing.push(path);
      return [];
    }
    const meshes: Mesh[] = [];
    for (const placed of layoutBridge(model, p.start, p.end, p.template?.scale ?? 1)) {
      const mesh = new Mesh(`bridge:${p.bridge.name ?? p.bridge.template}:${state}`, this.scene, this.parent);
      const vd = new VertexData();
      vd.positions = placed.positions;
      vd.normals = placed.normals;
      vd.uvs = placed.part.uvs;
      vd.indices = placed.part.indices;
      vd.applyToMesh(mesh);
      mesh.material = placed.part.material;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      meshes.push(mesh);
      if (state === 'pristine') this.snapshot.triangles += placed.part.indices.length / 3;
    }
    if (state === 'pristine' && meshes.length > 0) this.snapshot.drawn++;
    return meshes;
  }

  /** A kit bridge: the pieces laid from `start` to `end` and merged into one mesh per material (a bridge is a draw call per material, whatever its length). */
  private kitMeshes(p: Placed, kit: BridgeKit, state: BridgeDamage): Mesh[] {
    const fr = kitFrame(p.start, p.end);
    const { pieces, stretch, joints } = kitPieces(fr.length, kit.segments.length);
    const laid: { parts: BridgeKitPart[]; centre: number }[] = pieces.map((pc) => ({ parts: pc.piece === 'from' ? kit.from : pc.piece === 'to' ? kit.to : kit.segments[pc.variant] ?? kit.segments[0] ?? [], centre: pc.centre }));
    if (kit.pier !== undefined && this.waterAt !== null && this.grid !== null) {
      for (const a of joints) {
        const c = kitPoint(fr, a, 1, 0, 0, 0);
        const water = this.waterAt(c.x, c.y);
        if (water !== null && water - groundHeight(this.grid, c.x, c.y) > KIT_PIER_WATER) laid.push({ parts: kit.pier, centre: a });
      }
    }
    const byMat = new Map<Material, { pos: number[]; nrm: number[]; uv: number[]; col: number[]; idx: number[]; shadow: boolean }>();
    for (const pc of laid) {
      const parts = pc.parts;
      for (const part of parts) {
        let g = byMat.get(part.material);
        if (g === undefined) { g = { pos: [], nrm: [], uv: [], col: [], idx: [], shadow: false }; byMat.set(part.material, g); }
        if (part.noShadow !== true) g.shadow = true;
        const v = part.vertexData; const pos = v.positions ?? []; const nrm = v.normals ?? []; const base = g.pos.length / 3;
        for (let i = 0; i + 2 < pos.length; i += 3) {
          const w = kitPoint(fr, pc.centre, stretch, pos[i] as number, pos[i + 1] as number, pos[i + 2] as number);
          g.pos.push(w.x, w.y, w.z);
          // a normal under the stretch along the bridge: the inverse transpose divides its along-component by the stretch
          const nx = nrm[i] ?? 0, ny = nrm[i + 1] ?? 1, nz = (nrm[i + 2] ?? 0) / stretch;
          const wx = fr.side.x * nx + fr.up.x * ny + fr.forward.x * nz, wy = fr.side.y * nx + fr.up.y * ny + fr.forward.y * nz, wz = fr.side.z * nx + fr.up.z * ny + fr.forward.z * nz;
          const l = Math.hypot(wx, wy, wz) || 1;
          g.nrm.push(wx / l, wy / l, wz / l);
        }
        for (const u of v.uvs ?? []) g.uv.push(u);
        const n = pos.length / 3;
        const col = v.colors;
        for (let i = 0; i < n; i++) g.col.push(col?.[i * 4] ?? 1, col?.[i * 4 + 1] ?? 1, col?.[i * 4 + 2] ?? 1, 1);
        for (const ix of v.indices ?? []) g.idx.push(base + ix);
      }
    }
    const meshes: Mesh[] = [];
    for (const [mat, g] of byMat) {
      const mesh = new Mesh(`bridge:${p.bridge.name ?? p.bridge.template}:kit:${mat.name}`, this.scene, this.parent);
      const vd = new VertexData();
      vd.positions = g.pos; vd.normals = g.nrm; vd.uvs = g.uv; vd.colors = g.col; vd.indices = g.idx;
      vd.applyToMesh(mesh);
      mesh.material = mat;
      mesh.sideOrientation = Material.CounterClockWiseSideOrientation;   // glTF's winding, as the loader marks its meshes in the right-handed scene
      mesh.isPickable = false;
      if (!g.shadow) mesh.metadata = { ...(mesh.metadata as object | null), bridgeNoShadow: true };
      mesh.setEnabled(false);
      meshes.push(mesh);
      if (state === 'pristine') this.snapshot.triangles += g.idx.length / 3;
    }
    if (state === 'pristine' && meshes.length > 0) this.snapshot.drawn++;
    return meshes;
  }

  dispose(): void {
    for (const p of this.placed) for (const ms of Object.values(p.states)) for (const m of ms ?? []) m.dispose();
    this.placed = [];
    this.models.clear();
  }
}

/** The damage state a bridge object shows, from the sim's condition names (`damaged`, `reallyDamaged`, `rubble`). */
export function damageOfConditions(has: (condition: string) => boolean): BridgeDamage {
  if (has('rubble')) return 'broken';
  if (has('reallyDamaged')) return 'reallyDamaged';
  if (has('damaged')) return 'damaged';
  return 'pristine';
}
