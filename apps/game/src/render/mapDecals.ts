// The map-placed ground decals (Map 01 build plan, slice S3): the authored marks of a map's `decals.json` (craters, rubble, tyre tracks, mud, worn ground), drawn as ONE terrain-hugging mesh
// in ONE draw call. Built once at map load from the map's own height array (packages/client/src/map/mapDecals.ts holds the geometry), not pickable, no shadow, and MULTIPLIED into the ground:
// the terrain's own light, shadows and shroud darkness show through, so nothing glows in unexplored ground. The lowest quality rung leaves out the `fine` kinds and rebuilds the mesh.
// `?look=-mapdecals` turns the layer off. Look only: the sim never sees a decal.
import { Constants, Mesh, RawTexture, ShaderMaterial, VertexData } from '@babylonjs/core';
import type { Scene } from '@babylonjs/core';
import type { MapDecalKindsV0, MapSrcDecalV0, PackSource } from '@threat-command/packs';
import { parseDecalKinds } from '@threat-command/packs';
import { decodePngBytes, rawTextureOf } from '@threat-command/client/map/lookTextures';
import { buildDecalMesh, decalMeshBytes } from '@threat-command/client/map/mapDecals';
import type { DecalMeshData } from '@threat-command/client/map/mapDecals';
import { groundHeight, type HeightGrid } from '@threat-command/client/map/placement';

const VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position;
in vec2 uv;
in float decalAlpha;
uniform mat4 worldViewProjection;
out vec2 vUv;
out float vAlpha;
void main() {
  vUv = uv;
  vAlpha = decalAlpha;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;
// multiply: the mark's colour scaled by its strength, multiplied into what is drawn there (the same blend as the scorch layer's multiply style)
const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
in float vAlpha;
uniform sampler2D decalTex;
out vec4 fragColor;
void main() {
  vec4 t = texture(decalTex, vUv);
  float k = clamp(t.a * vAlpha, 0.0, 1.0);
  fragColor = vec4(mix(vec3(1.0), t.rgb, k), 1.0);
}
`;

/** After the roads (alphaIndex 10 and up) and the water, so a decal darkens a road or a bridge approach; before the beams, fields and particles. */
export const MAP_DECAL_ALPHA_INDEX = 30;

export interface MapDecalStats {
  /** Decals in the map, those that made geometry at this rung, and those left out (unknown kind, or `fine` at the lowest rung). */
  decals: number;
  drawn: number;
  skipped: number;
  vertices: number;
  triangles: number;
  /** Bytes of vertex and index data on the GPU, and of the atlas texture (RGBA8 with its mip chain). */
  meshBytes: number;
  atlasBytes: number;
}

export class MapDecalLayer {
  private mesh: Mesh | null = null;
  private material: ShaderMaterial | null = null;
  private texture: RawTexture | null = null;
  private kinds: MapDecalKindsV0 | null = null;
  private decals: readonly MapSrcDecalV0[] = [];
  private grid: HeightGrid | null = null;
  private dropFine = false;
  stats: MapDecalStats | null = null;

  constructor(private readonly scene: Scene) {}

  /** The kinds and atlas of the skin, then the mesh. A skin without them (an install that is not the engine's own) draws nothing; the map is unharmed. */
  async build(decals: readonly MapSrcDecalV0[], grid: HeightGrid, skin: PackSource, dropFine: boolean): Promise<boolean> {
    this.decals = decals;
    this.grid = grid;
    this.dropFine = dropFine;
    try {
      if (!(await skin.has('decals.json'))) return false;
      this.kinds = parseDecalKinds(JSON.parse(new TextDecoder().decode(await skin.read('decals.json'))));
      if (this.kinds === null || !(await skin.has(this.kinds.atlas.texture))) return false;
      this.texture = rawTextureOf(this.scene, await decodePngBytes(await skin.read(this.kinds.atlas.texture)), { wrap: false });
    } catch {
      return false;
    }
    this.rebuild();
    return true;
  }

  /** The lowest quality rung drops the `fine` kinds; the mesh is rebuilt only when that changes. */
  setDropFine(drop: boolean): void {
    if (drop === this.dropFine) return;
    this.dropFine = drop;
    if (this.kinds !== null) this.rebuild();
  }

  setEnabled(on: boolean): void { this.mesh?.setEnabled(on); }

  private rebuild(): void {
    const grid = this.grid;
    const kinds = this.kinds;
    if (grid === null || kinds === null || this.texture === null) return;
    this.mesh?.dispose();
    this.mesh = null;
    const data: DecalMeshData = buildDecalMesh(this.decals, { kinds, heightAt: (x, y) => groundHeight(grid, x, y), dropFine: this.dropFine });
    const atlas = kinds.atlas.size;
    this.stats = {
      decals: this.decals.length, drawn: data.drawn, skipped: data.skipped, vertices: data.alphas.length, triangles: data.indices.length / 3,
      meshBytes: decalMeshBytes(data), atlasBytes: Math.round(atlas[0] * atlas[1] * 4 * (4 / 3)),
    };
    if (data.indices.length === 0) return;
    const mesh = new Mesh('mapDecals', this.scene);
    const vd = new VertexData();
    vd.positions = data.positions;
    vd.uvs = data.uvs;
    vd.indices = data.indices;
    vd.applyToMesh(mesh, false);
    mesh.setVerticesData('decalAlpha', data.alphas, false, 1);
    if (this.material === null) this.material = createMapDecalMaterial(this.scene, this.texture);
    mesh.material = this.material;
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.alphaIndex = MAP_DECAL_ALPHA_INDEX;
    mesh.alwaysSelectAsActiveMesh = true; // one mesh over the whole map: never culled by its bounding box
    this.mesh = mesh;
  }

  dispose(): void {
    this.mesh?.dispose();
    this.mesh = null;
    this.material?.dispose();
    this.material = null;
    this.texture?.dispose();
    this.texture = null;
    this.stats = null;
  }
}

/** The decal material: multiply blended, no depth write, nudged toward the camera past the scorch layer's offset so it wins over the road and the terrain's own triangles. */
export function createMapDecalMaterial(scene: Scene, texture: RawTexture): ShaderMaterial {
  const mat = new ShaderMaterial('mapDecalMat', scene, { vertexSource: VERTEX, fragmentSource: FRAGMENT }, {
    attributes: ['position', 'uv', 'decalAlpha'], uniforms: ['worldViewProjection'], samplers: ['decalTex'], needAlphaBlending: true,
  });
  mat.setTexture('decalTex', texture);
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.zOffset = -3;
  mat.alphaMode = Constants.ALPHA_MULTIPLY;
  return mat;
}
