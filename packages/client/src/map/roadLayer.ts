// Roads on the terrain (Milestone 3b; docs/formats/maps-v3.md). EA `W3DRoadBuffer`: each road segment is a strip of triangles that floats `MAP_HEIGHT_SCALE / 8` above the highest corner of
// the terrain cell under each vertex, textured from the road type's atlas picture (`TerrainRoads.ini` texture, a 512 x 512 picture holding the straight strip, curves, tees, a 4-way and the
// alpha join) with u = U / (4 * width) along the road and v = row - V / (4 * width) across it (`loadFloat4PtSection`).
//
// Ported: the straight strips with EA's vertex layout (a column every 10 units, `vCount = 2 * halfWidth / 10 + 1` rows, heights from the highest cell corner), the road width and
// width-in-texture of the type, the alpha-blended draw above the terrain without writing depth. NOT ported (docs/formats/maps-v3.md, "Road geometry"): the intersection geometry that
// `W3DRoadBuffer` builds where segments meet (curve insertion `insertCurveSegments`, tees, Ys, Hs, the 4-way, the cross-type joins and the alpha-join end caps): a corner or an
// intersection is drawn as the overlap of the straight strips instead.

import { Color3, Constants, Mesh, RawTexture, ShaderMaterial, StandardMaterial, VertexData, type Scene, type TransformNode } from '@babylonjs/core';
import { decodePng } from '@threat-command/formats';
import type { MapRoadV3, PackSource, RoadTypesV0 } from '@threat-command/packs';
import { terrainVertexColors, type TerrainLighting } from './lighting';
import { MAP_HEIGHT_SCALE, MAP_XY_FACTOR, type HeightGrid } from './placement';
import { layoutRoads, meshesByType } from './roadJunctions';
import type { RoadLayout } from './roadJunctions';
import { roadWorld } from './roadWorld';
import { roadSeasonGlsl } from './seasonShader';
import type { SeasonId } from '../look/season';
import { whiteTexture } from './lookTextures';
import { LOOK_SHARED_UNIFORMS_GLSL, LOOK_SHARED_UNIFORM_NAMES, spliceChunks, terrainChunks } from './terrainShaderChunks';

/** `FLOAT_AMOUNT` of `loadFloat4PtSection`. */
export const ROAD_FLOAT = MAP_HEIGHT_SCALE / 8;
/** Row of the straight strip in the atlas (`preloadRoadSegment`): 85 / 512 of the picture's height from the top. */
export const STRAIGHT_V = 85 / 512;
/** EA's default road width and width-in-texture for a type it does not know (`DEFAULT_ROAD_SCALE`, 1.0). */
const DEFAULT_WIDTH = 30;

export interface RoadSnapshot {
  /** WP-B: the junction pass's pieces by kind (empty with `?look=-junctions`, which draws the straight strips of the first slice). */
  pieces?: Record<string, number>;
  segments: number;
  types: number;
  missingTextures: string[];
  triangles: number;
}

/** `getMaxCellHeight`: the highest of the four corner heights of the cell containing (x, y). */
export function maxCellHeight(g: HeightGrid, x: number, y: number): number {
  const ix = Math.floor(x / MAP_XY_FACTOR) + g.border;
  const iy = Math.floor(y / MAP_XY_FACTOR) + g.border;
  let best = 0;
  for (let dj = 0; dj <= 1; dj++) {
    for (let di = 0; di <= 1; di++) {
      const i = Math.min(Math.max(ix + di, 0), g.samplesX - 1);
      const j = Math.min(Math.max(iy + dj, 0), g.samplesY - 1);
      const h = g.heights[j * g.samplesX + i] as number;
      if (h > best) best = h;
    }
  }
  return best * MAP_HEIGHT_SCALE;
}

export interface StripMesh { positions: number[]; uvs: number[]; indices: number[] }

/**
 * The triangles of one straight segment as `loadFloat4PtSection` lays them out: the quad has corners bottom-left and top-left at `a` +- normal * halfWidth and the same at `b`;
 * a column of vertices every `MAP_XY_FACTOR` along it and `vCount` rows across; u and v measured from `a`.
 */
export function straightStrip(g: HeightGrid, a: readonly [number, number], b: readonly [number, number], width: number, widthInTexture: number): StripMesh {
  let dx = b[0] - a[0];
  let dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) { dx = 1; dy = 0; } else { dx /= len; dy /= len; }
  const nx = -dy;
  const ny = dx;
  const half = (width * widthInTexture) / 2;
  const uCount = Math.max(2, Math.floor(len / MAP_XY_FACTOR) + 1);
  const vCount = Math.min(100, Math.max(2, Math.floor((2 * half) / MAP_XY_FACTOR) + 1));
  const out: StripMesh = { positions: [], uvs: [], indices: [] };
  for (let i = 0; i < uCount; i++) {
    const f = uCount === 1 ? 0 : i / (uCount - 1);
    for (let j = 0; j < vCount; j++) {
      const t = j / (vCount - 1); // 0 at the bottom (right) edge, 1 at the top (left) edge
      const across = -half + 2 * half * t;
      const x = a[0] + dx * len * f + nx * across;
      const y = a[1] + dy * len * f + ny * across;
      out.positions.push(x, y, maxCellHeight(g, x, y) + ROAD_FLOAT);
      out.uvs.push((len * f) / (width * 4), STRAIGHT_V - across / (width * 4));
    }
  }
  for (let i = 0; i + 1 < uCount; i++) {
    for (let j = 0; j + 1 < vCount; j++) {
      const p0 = i * vCount + j;
      const p1 = p0 + 1;
      const p2 = p0 + vCount;
      const p3 = p2 + 1;
      out.indices.push(p0, p1, p2, p1, p3, p2);
    }
  }
  return out;
}

async function textureOf(scene: Scene, skin: PackSource, path: string): Promise<RawTexture | null> {
  if (!(await skin.has(path))) return null;
  const img = await decodePng(await skin.read(path));
  const rgba = new Uint8Array(img.width * img.height * 4);
  const src = img.data as Uint8Array;
  for (let i = 0; i < img.width * img.height; i++) {
    const c = img.channels;
    rgba[i * 4] = src[i * c] as number;
    rgba[i * 4 + 1] = src[i * c + (c > 2 ? 1 : 0)] as number;
    rgba[i * 4 + 2] = src[i * c + (c > 2 ? 2 : 0)] as number;
    rgba[i * 4 + 3] = c === 4 ? (src[i * c + 3] as number) : c === 2 ? (src[i * c + 1] as number) : 255;
  }
  // rows are top-first and the atlas uses DirectX v (0 at the top): upload as they are
  const tex = new RawTexture(rgba, img.width, img.height, Constants.TEXTUREFORMAT_RGBA, scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
  tex.hasAlpha = true;
  tex.wrapU = Constants.TEXTURE_WRAP_ADDRESSMODE;
  tex.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
  return tex;
}

const ROAD_VERTEX = `#version 300 es
precision highp float;
in vec3 position;
in vec2 uv;
in vec4 color;
uniform mat4 worldViewProjection;
out vec2 vUv;
out vec2 vGrid;
out vec3 vWorld;
out vec3 vColor;
void main() {
  gl_Position = worldViewProjection * vec4(position, 1.0);
  vUv = uv;
  vColor = color.rgb;
  vGrid = position.xy / 10.0;
  vWorld = position;
}`;

/**
 * The fragment shader of a road: the atlas picture times the vertex light, with the light pulses added, then the terrain's cloud, light-map and shadow terms, alpha blended.
 * EA's road vertices take the terrain's baked light (`W3DRoadBuffer.cpp` 353, `getStaticDiffuse`), so a road is as dark at night as the ground beside it.
 */
export function roadFragmentSource(season: SeasonId = 'summer'): string {
  const s = roadSeasonGlsl(season);
  return `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
in vec2 vGrid;
in vec3 vWorld;
in vec3 vColor;
uniform sampler2D roadTex;
${LOOK_SHARED_UNIFORMS_GLSL}
${spliceChunks(terrainChunks()).glsl}
${s.functions}out vec4 fragColor;
void main() {
  vec4 t = texture(roadTex, vUv);
${s.ground}  vec3 col = t.rgb * lookPulseLight(vColor, vWorld);
  col = lookLightmap(col, vGrid);
  col = lookCloud(col, vWorld.xy);
  col = lookShadow(col, vWorld);
  col = lookBake(col, vWorld);
  fragColor = vec4(col, t.a);
}`;
}

/**
 * The light of each road vertex, RGBA floats: the terrain's baked vertex light at the sample nearest the vertex (`getStaticDiffuse(x / MAP_XY_FACTOR + 0.5, y / MAP_XY_FACTOR + 0.5)`).
 * `positions` are x, y, z triples in sim units.
 */
export function roadVertexColors(positions: ArrayLike<number>, grid: HeightGrid, lighting: TerrainLighting): Float32Array {
  const samples = terrainVertexColors(grid.heights, grid.samplesX, grid.samplesY, lighting);
  const n = positions.length / 3;
  const out = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    const i = Math.min(Math.max(Math.floor((positions[v * 3] as number) / MAP_XY_FACTOR + 0.5) + grid.border, 0), grid.samplesX - 1);
    const j = Math.min(Math.max(Math.floor((positions[v * 3 + 1] as number) / MAP_XY_FACTOR + 0.5) + grid.border, 0), grid.samplesY - 1);
    const s = (j * grid.samplesX + i) * 4;
    out[v * 4] = samples[s] as number;
    out[v * 4 + 1] = samples[s + 1] as number;
    out[v * 4 + 2] = samples[s + 2] as number;
    out[v * 4 + 3] = 1;
  }
  return out;
}

function roadMaterial(scene: Scene, id: string, tex: RawTexture, season: SeasonId): ShaderMaterial {
  const chunks = spliceChunks(terrainChunks());
  const mat = new ShaderMaterial(`road:${id}`, scene, { vertexSource: ROAD_VERTEX, fragmentSource: roadFragmentSource(season) }, {
    attributes: ['position', 'uv', 'color'], uniforms: ['worldViewProjection', ...LOOK_SHARED_UNIFORM_NAMES, ...chunks.uniforms], samplers: ['roadTex', ...chunks.samplers], needAlphaBlending: true,
  });
  mat.setTexture('roadTex', tex);
  const stand = whiteTexture(scene); // the chunk samplers are bound from the start (see createTerrainMaterial)
  for (const name of chunks.samplers) mat.setTexture(name, stand);
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.zOffset = -2;
  roadWorld.world?.registerMaterial(mat);
  return mat;
}

export class RoadLayer {
  private meshes: Mesh[] = [];
  private textures: RawTexture[] = [];
  private materials: (StandardMaterial | ShaderMaterial)[] = [];
  snapshot: RoadSnapshot = { segments: 0, types: 0, missingTextures: [], triangles: 0 };

  /** `season`: the map's (look/season.ts); snow or leaves lie on the roads of the junction pass. */
  constructor(private readonly scene: Scene, private readonly parent: TransformNode, private readonly skin: PackSource, private readonly season: SeasonId = 'summer') {}

  /** `lighting` is the map's terrain light for its time of day: the roads of the junction pass take the terrain's vertex light (white without it). */
  async build(roads: readonly MapRoadV3[], types: RoadTypesV0, grid: HeightGrid, lighting?: TerrainLighting): Promise<RoadSnapshot> {
    this.dispose();
    if (roadWorld.junctions) return this.buildJunctions(roads, types, grid, lighting);
    const byId = new Map(types.roads.map((t) => [t.id, t]));
    const groups = new Map<string, StripMesh>();
    let segments = 0;
    for (const r of roads) {
      const t = byId.get(r.type);
      const width = t?.width ?? DEFAULT_WIDTH;
      const wit = t?.widthInTexture ?? 1;
      const strip = straightStrip(grid, r.from, r.to, width, wit);
      let g = groups.get(r.type);
      if (g === undefined) { g = { positions: [], uvs: [], indices: [] }; groups.set(r.type, g); }
      const base = g.positions.length / 3;
      for (const v of strip.positions) g.positions.push(v);
      for (const v of strip.uvs) g.uvs.push(v);
      for (const i of strip.indices) g.indices.push(i + base);
      segments++;
    }
    const missing: string[] = [];
    let triangles = 0;
    for (const [id, g] of [...groups].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const t = byId.get(id);
      const tex = t?.texture ? await textureOf(this.scene, this.skin, t.texture) : null;
      if (tex === null) { missing.push(id); continue; }
      this.textures.push(tex);
      const mat = new StandardMaterial(`road:${id}`, this.scene);
      mat.diffuseTexture = tex;
      mat.useAlphaFromDiffuseTexture = true;
      mat.emissiveColor = new Color3(0.82, 0.82, 0.82);
      mat.specularColor = Color3.Black();
      mat.disableLighting = false;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.zOffset = -2;
      this.materials.push(mat);
      const mesh = new Mesh(`roads:${id}`, this.scene, this.parent);
      const vd = new VertexData();
      vd.positions = g.positions;
      vd.indices = g.indices;
      vd.uvs = g.uvs;
      const normals: number[] = [];
      for (let i = 0; i < g.positions.length / 3; i++) normals.push(0, 0, 1);
      vd.normals = normals;
      vd.applyToMesh(mesh);
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.alphaIndex = 10;
      this.meshes.push(mesh);
      triangles += g.indices.length / 3;
    }
    this.snapshot = { segments, types: groups.size, missingTextures: missing, triangles };
    return this.snapshot;
  }

  /** WP-B: EA's junction pass (`roadJunctions.ts`): tees, Ys, 4-ways, arcs, mitres and alpha joins around the straight strips, one mesh per road type in stacking order. */
  private async buildJunctions(roads: readonly MapRoadV3[], types: RoadTypesV0, grid: HeightGrid, lighting?: TerrainLighting): Promise<RoadSnapshot> {
    const layout: RoadLayout = layoutRoads(roads, types, { maxCellHeight: (x, y) => maxCellHeight(grid, x, y), heightScale: MAP_HEIGHT_SCALE });
    const byId = new Map(types.roads.map((t) => [t.id, t]));
    const missing: string[] = [];
    let triangles = 0;
    let order = 0;
    for (const m of meshesByType(layout)) {
      const t = byId.get(m.type);
      const tex = t?.texture ? await textureOf(this.scene, this.skin, t.texture) : null;
      if (tex === null) { missing.push(m.type); continue; }
      this.textures.push(tex);
      const mat = roadMaterial(this.scene, m.type, tex, this.season);
      this.materials.push(mat);
      const mesh = new Mesh(`roads:${m.type}`, this.scene, this.parent);
      const vd = new VertexData();
      vd.positions = m.positions;
      vd.indices = m.indices;
      vd.uvs = m.uvs;
      vd.colors = lighting === undefined ? new Float32Array((m.positions.length / 3) * 4).fill(1) : roadVertexColors(m.positions, grid, lighting);
      vd.applyToMesh(mesh);
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.alphaIndex = 10 + order++; // types draw in stacking order
      this.meshes.push(mesh);
      triangles += m.indices.length / 3;
    }
    this.snapshot = { segments: roads.length, types: layout.typeOrder.length, missingTextures: missing, triangles, pieces: { ...layout.counts } };
    return this.snapshot;
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.meshes = [];
    this.materials = [];
    this.textures = [];
  }
}
