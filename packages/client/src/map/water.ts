// WaterView: standing water and rivers (Milestone 3 plan 6.5, 3.5). Geometry and numbers come from waterGeometry.ts
// and lighting.ts; this file is the Babylon side.
//
// The shader reproduces the game's soft shoreline: opacity = min(depth / (TransparentWaterDepth * MinOpacity), MinOpacity)
// where depth is the water height minus the terrain under the pixel (interpolated over the cell's triangles with the
// terrain's own diagonal, as EA's shore tiles are). With the soft edge on, the water's own alpha is not used.
// The look milestone adds EA's sparkle layer (below: `waterLook`, set by the `water` subsystem); still out of scope (plan D11): the river's edge-alpha texture and the moon.
// That is the Zero Hour look, and the Zero Hour game keeps it. `style: '2050'` (the 2050 game only, chosen by the app per game like light2050) draws the same map water with
// the 2050 look instead: water2050.ts (mesh, flow, surface texture) and water2050Material.ts (the shader); docs/client/water-2050.md.
import type { EnvironmentV0 } from '@threat-command/packs';
import type { BaseTexture } from '@babylonjs/core';
import type { LookMapInfo, LookSubsystem } from '../look/contracts';
import { lookData } from '../look/lookData';
import type { LookSceneFactory } from '../look/worldLook';
import { loadSkinTexture } from './lookTextures';
import {
  Color3, Constants, Mesh, RawTexture, ShaderMaterial, Vector2, VertexData, type TransformNode,
  type Observer, type Scene,
} from '@babylonjs/core';
import type { RgbaImage } from '@threat-command/formats';
import type { MapLookV0, MapV0, WaterSettingsV0 } from '@threat-command/packs';
import { terrainLighting, waterColor } from './lighting';
import { riverMesh, standingWaterQuads, trapezoidMesh, type Pt3 } from './waterGeometry';
import type { SeasonId } from '../look/season';
import { buildWater2050Mesh, type RiverCourse } from './water2050';
import { bindWater2050Frame, createWater2050Material, createWaterSurfaceTexture } from './water2050Material';
import type { WorldLookUniforms } from '../look/worldLook';

/** Which look the map's water gets: EA's (the Zero Hour game, and the default everywhere) or the 2050 game's. */
export type WaterStyle = 'zh' | '2050';

const VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position;
in vec2 info;
uniform mat4 worldViewProjection;
uniform float tau;
uniform float isRiver;
uniform float riverVScale;
out vec3 vPos;
out vec2 vUv;
void main() {
  gl_Position = worldViewProjection * vec4(position, 1.0);
  vPos = position;
  if (isRiver > 0.5) {
    // drawRiverWater: v = -t + vScale * i + sin(2 pi vScale i - 3 t) / 22; u across the strip is 0.5 or 0
    float v = -tau + riverVScale * info.y + sin(6.283185307 * riverVScale * info.y - 3.0 * tau) / 22.0;
    vUv = vec2(info.x, v);
  } else {
    // drawTrapezoidWater: world / 150 plus a small wobble that follows m_riverVOrigin
    float a = 0.02 * cos(11.0 * tau);
    float b = 0.02 * cos(5.0 * tau);
    float c = 25.0 * tau;
    float d = 0.07853981634; // pi / (4 * 10)
    vUv = vec2(position.x / 150.0 + a * sin(c + position.x * d), position.y / 150.0 + b * sin(c + position.y * d));
  }
}
`;

const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec3 vPos;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D waterTex;
uniform sampler2D heights;
uniform sampler2D cells;
uniform vec3 waterRgb;
uniform float setAlpha;
uniform float hasTex;
uniform float softEdge;
uniform float transparentDepth;
uniform float minOpacity;
uniform vec2 borderCells;
uniform vec2 cellCount;
uniform sampler2D sparkleTex;
uniform sampler2D noiseTex;
uniform float sparkleOn;
uniform float tauNow;

// terrain height under (x, y), interpolated over the cell's triangles like the mesh (diagonal 0-2, or 1-3 when flagged)
float groundZ(vec2 xy) {
  vec2 g = xy / 10.0 + borderCells;
  ivec2 ci = clamp(ivec2(floor(g)), ivec2(0), ivec2(cellCount) - ivec2(1));
  vec2 st = clamp(g - vec2(ci), 0.0, 1.0);
  bool flip = (int(texelFetch(cells, ci, 0).r + 0.5) & 0x8000) != 0;
  float h0 = texelFetch(heights, ci, 0).r;
  float h1 = texelFetch(heights, ci + ivec2(1, 0), 0).r;
  float h2 = texelFetch(heights, ci + ivec2(1, 1), 0).r;
  float h3 = texelFetch(heights, ci + ivec2(0, 1), 0).r;
  float s = st.x;
  float t = st.y;
  float h;
  if (!flip) h = s >= t ? h0 + s * (h1 - h0) + t * (h2 - h1) : h0 + s * (h2 - h3) + t * (h3 - h0);
  else h = (s + t >= 1.0) ? h1 * (1.0 - t) + h2 * (s + t - 1.0) + h3 * (1.0 - s) : h0 + s * (h1 - h0) + t * (h3 - h0);
  return h * 0.625;
}

void main() {
  vec4 tex = hasTex > 0.5 ? texture(waterTex, vUv) : vec4(1.0);
  float a;
  if (softEdge > 0.5) {
    float depth = vPos.z - groundZ(vPos.xy);
    a = clamp(depth / (transparentDepth * minOpacity), 0.0, minOpacity);
  } else {
    a = tex.a * setAlpha;
  }
  vec3 rgb = tex.rgb * waterRgb;
  if (sparkleOn > 0.5) {
    // W3DWater's pixel shader: r0.rgb += t1 * t2, the white highlights (WaterSurfaceBubbles at the water's own uv) times the noise (Noise0000 at world / 16 sliding with the river clock)
    rgb += texture(sparkleTex, vUv).rgb * texture(noiseTex, vPos.xy / 16.0 + vec2(tauNow)).rgb;
  }
  fragColor = vec4(rgb, a);
}
`;

export interface WaterInput {
  areas: MapV0['waterAreas'];
  look: MapLookV0;
  settings: WaterSettingsV0;
  /** The standing-water texture, already resolved (map override else skin default); null draws untextured. */
  texture: RgbaImage | null;
  grid: { samplesX: number; samplesY: number; border: number };
  /** RGBA32F, height byte in R, south-first; the cell texture is the terrain's. */
  heightTexture: RawTexture;
  cellsTexture: RawTexture;
  /** The look; absent is 'zh'. */
  style?: WaterStyle;
  /** `samplesX * samplesY` height bytes, south-first: the 2050 look builds its surface from them (cells with ground below the water). */
  heights?: Uint8Array;
  /** River courses (`maps/<slug>/rivers.json`): the 2050 look's flow. */
  rivers?: readonly RiverCourse[];
  /** The map's season, for the 2050 look (ice at the banks, leaves on the water); absent: summer. */
  season?: SeasonId;
}

export interface WaterSnapshot {
  /** Water areas in the map file. */
  areas: number;
  /** Areas that produced geometry: the number of water areas actually drawn. */
  drawn: number;
  standing: number;
  rivers: number;
  triangles: number;
  /** Final opacity model in force: soft shoreline (EA destination-alpha) or plain texture alpha. */
  softEdge: boolean;
  color: [number, number, number];
  /** The look drawn. */
  style: WaterStyle;
  /** 2050 look: terrain cells the surface covers, and the river courses its flow follows (0 for the Zero Hour look). */
  cells: number;
  courses: number;
}

function merge(parts: { positions: Float32Array; indices: ArrayLike<number> }[]): { positions: Float32Array; indices: Uint32Array } {
  let vc = 0;
  let ic = 0;
  for (const p of parts) { vc += p.positions.length; ic += p.indices.length; }
  const positions = new Float32Array(vc);
  const indices = new Uint32Array(ic);
  let vo = 0;
  let io = 0;
  for (const p of parts) {
    positions.set(p.positions, vo);
    const base = vo / 3;
    for (let i = 0; i < p.indices.length; i++) indices[io++] = p.indices[i]! + base;
    vo += p.positions.length;
  }
  return { positions, indices };
}

export class WaterView {
  private meshes: Mesh[] = [];
  private materials: ShaderMaterial[] = [];
  private textures: RawTexture[] = [];
  private observer: Observer<Scene> | null = null;
  private snap: WaterSnapshot = emptySnapshot();
  private fixedTime: number | null = null;
  private readonly startMs = performance.now();
  /** The 2050 look's material (kept apart from `materials`: EA's sparkle layer is not put on it). */
  private material2050: ShaderMaterial | null = null;

  /** `worldLook` (optional): the look pass's shared uniforms; the 2050 look's material registers with it for the shadow and cloud terms. */
  constructor(private readonly scene: Scene, private readonly root: TransformNode, private readonly worldLook?: WorldLookUniforms) {}

  /** Pins the animation clock (seconds) for repeatable screenshots; null returns to the real clock. */
  setTime(seconds: number | null): void { this.fixedTime = seconds; }

  private seconds(): number { return this.fixedTime ?? (performance.now() - this.startMs) / 1000; }

  private tau(): number {
    const t = this.seconds();
    // m_riverVOrigin grows by 0.002 per client frame; the game runs 30 frames per second
    return 0.002 * 30 * t;
  }

  load(input: WaterInput): void {
    this.dispose();
    if (input.style === '2050') { this.load2050(input); return; }
    const { look, settings, areas } = input;
    const set = settings.sets[look.timeOfDay];
    const lighting = terrainLighting(look.lighting[look.timeOfDay].terrain);
    const standingColor = look.water.color ?? settings.transparency.standingColor;
    const rgb = waterColor(lighting, [set.diffuse[0], set.diffuse[1], set.diffuse[2]], standingColor);
    const additive = look.water.additive ?? settings.transparency.additive;
    const softEdge = look.water.transparentDepth !== 0;
    this.snap = { areas: areas.length, drawn: 0, standing: 0, rivers: 0, triangles: 0, softEdge, color: rgb, style: 'zh', cells: 0, courses: 0 };

    const standingParts: { positions: Float32Array; indices: ArrayLike<number> }[] = [];
    const riverParts: { positions: Float32Array; info: Float32Array; indices: Uint16Array; vScale: number }[] = [];
    for (const area of areas) {
      const pts = area.points as Pt3[];
      if (pts.length <= 2) continue;
      if (area.kind === 'river') {
        const m = riverMesh(pts, area.riverStart ?? 0);
        if (!m) continue;
        const info = new Float32Array(m.across.length * 2);
        for (let i = 0; i < m.across.length; i++) { info[i * 2] = m.across[i]!; info[i * 2 + 1] = m.row[i]!; }
        riverParts.push({ positions: m.positions, info, indices: m.indices, vScale: m.vScale });
        this.snap.rivers++;
        this.snap.drawn++;
        this.snap.triangles += m.indices.length / 3;
      } else {
        const quads = standingWaterQuads(pts).map(trapezoidMesh);
        if (quads.length === 0) continue;
        standingParts.push(...quads);
        this.snap.standing++;
        this.snap.drawn++;
        for (const q of quads) this.snap.triangles += q.indices.length / 3;
      }
    }

    const texture = input.texture
      ? RawTexture.CreateRGBATexture(input.texture.data, input.texture.width, input.texture.height, this.scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE)
      : null;
    if (texture) { texture.wrapU = Constants.TEXTURE_WRAP_ADDRESSMODE; texture.wrapV = Constants.TEXTURE_WRAP_ADDRESSMODE; texture.anisotropicFilteringLevel = 8; this.textures.push(texture); }

    const makeMaterial = (river: boolean, vScale: number): ShaderMaterial => {
      const mat = new ShaderMaterial(river ? 'riverWater' : 'standingWater', this.scene, { vertexSource: VERTEX, fragmentSource: FRAGMENT }, {
        attributes: ['position', 'info'],
        uniforms: ['worldViewProjection', 'tau', 'isRiver', 'riverVScale', 'waterRgb', 'setAlpha', 'hasTex', 'softEdge', 'transparentDepth', 'minOpacity', 'borderCells', 'cellCount', 'sparkleOn', 'tauNow'],
        samplers: ['waterTex', 'heights', 'cells', 'sparkleTex', 'noiseTex'],
        needAlphaBlending: true,
      });
      mat.backFaceCulling = false;
      mat.alphaMode = additive ? Constants.ALPHA_ADD : Constants.ALPHA_COMBINE;
      mat.disableDepthWrite = true;
      mat.setTexture('waterTex', texture ?? input.heightTexture);
      mat.setTexture('heights', input.heightTexture);
      mat.setTexture('cells', input.cellsTexture);
      mat.setFloat('isRiver', river ? 1 : 0);
      mat.setFloat('riverVScale', vScale);
      mat.setFloat('setAlpha', set.diffuse[3]);
      mat.setFloat('hasTex', texture ? 1 : 0);
      mat.setFloat('softEdge', softEdge ? 1 : 0);
      mat.setFloat('transparentDepth', look.water.transparentDepth);
      mat.setFloat('minOpacity', look.water.minOpacity);
      mat.setFloat('tau', 0);
      mat.setFloat('tauNow', 0);
      mat.setTexture('sparkleTex', input.heightTexture);
      mat.setTexture('noiseTex', input.heightTexture);
      mat.setFloat('sparkleOn', 0);
      mat.setColor3('waterRgb', new Color3(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255));
      mat.setVector2('borderCells', new Vector2(input.grid.border, input.grid.border));
      mat.setVector2('cellCount', new Vector2(input.grid.samplesX - 1, input.grid.samplesY - 1));
      this.materials.push(mat);
      return mat;
    };

    const addMesh = (name: string, positions: Float32Array, indices: Uint32Array | Uint16Array, info: Float32Array | null, mat: ShaderMaterial): void => {
      const mesh = new Mesh(name, this.scene);
      const vd = new VertexData();
      vd.positions = positions;
      vd.indices = indices;
      vd.applyToMesh(mesh, false);
      if (info) mesh.setVerticesData('info', info, false, 2);
      else mesh.setVerticesData('info', new Float32Array((positions.length / 3) * 2), false, 2);
      mesh.material = mat;
      mesh.parent = this.root;
      mesh.isPickable = false;
      mesh.alphaIndex = 10;
      this.meshes.push(mesh);
    };

    if (standingParts.length) {
      const m = merge(standingParts);
      addMesh('standingWater', m.positions, m.indices, null, makeMaterial(false, 0));
    }
    riverParts.forEach((r, i) => addMesh(`riverWater${i}`, r.positions, r.indices, r.info, makeMaterial(true, r.vScale)));

    this.observer = this.scene.onBeforeRenderObservable.add(() => {
      const tau = this.tau();
      for (const m of this.materials) { m.setFloat('tau', tau); m.setFloat('tauNow', tau); }
    });
    waterLook.views.add(this);
    this.applyLook();
  }

  /**
   * The 2050 look: one mesh of whole cells over every water area (water2050.ts), the flow of the river courses at its vertices, one material. The water areas' polygons say where
   * water may be and the terrain says where it is; no EA geometry, texture or sparkle.
   */
  private load2050(input: WaterInput): void {
    const { areas, grid } = input;
    const heights = input.heights;
    const rivers = input.rivers ?? [];
    this.snap = { ...emptySnapshot(), areas: areas.length, softEdge: true, style: '2050' };
    if (heights === undefined || heights.length !== grid.samplesX * grid.samplesY) return;
    const m = buildWater2050Mesh({ areas: areas.map((a) => ({ points: a.points, height: a.height })), heights, grid, courses: rivers });
    if (m.indices.length === 0) return;
    const surface = createWaterSurfaceTexture(this.scene);
    this.textures.push(surface);
    const mat = createWater2050Material(this.scene, { heights: input.heightTexture, cells: input.cellsTexture, grid }, surface, this.worldLook, input.season);
    this.material2050 = mat;
    const mesh = new Mesh('water2050', this.scene);
    const vd = new VertexData();
    vd.positions = m.positions;
    vd.indices = m.indices;
    vd.applyToMesh(mesh, false);
    mesh.setVerticesData('flow', m.flow, false, 2);
    mesh.material = mat;
    mesh.parent = this.root;
    mesh.isPickable = false;
    mesh.alphaIndex = 10;
    this.meshes.push(mesh);
    const courses = new Set(rivers.map((r) => r.water));
    this.snap = {
      ...this.snap,
      drawn: areas.filter((a) => a.points.length > 2).length,
      standing: areas.filter((a) => a.points.length > 2 && !courses.has(a.name)).length,
      rivers: areas.filter((a) => a.points.length > 2 && courses.has(a.name)).length,
      triangles: m.indices.length / 3,
      cells: m.cells,
      courses: rivers.length,
    };
    this.observer = this.scene.onBeforeRenderObservable.add(() => bindWater2050Frame(mat, this.scene, this.seconds()));
    bindWater2050Frame(mat, this.scene, this.seconds());
  }

  private applied: BaseTexture | null = null;
  /** `applyLook` once per sparkle texture: the cheap per-frame check of the subsystem. */
  applyLookOnce(): void {
    if (this.applied === waterLook.sparkle) return;
    this.applied = waterLook.sparkle;
    this.applyLook();
  }

  /** Puts the sparkle layer of `waterLook` on every water material of this view (called when a view loads and when the subsystem has loaded its textures). */
  applyLook(): void {
    const on = waterLook.sparkle !== null && waterLook.noise !== null;
    for (const m of this.materials) {
      if (on) { m.setTexture('sparkleTex', waterLook.sparkle as BaseTexture); m.setTexture('noiseTex', waterLook.noise as BaseTexture); }
      m.setFloat('sparkleOn', on ? 1 : 0);
    }
  }

  snapshot(): WaterSnapshot { return { ...this.snap, color: [...this.snap.color] }; }

  dispose(): void {
    waterLook.views.delete(this);
    if (this.observer) this.scene.onBeforeRenderObservable.remove(this.observer);
    this.observer = null;
    for (const m of this.meshes) m.dispose();
    for (const m of this.materials) m.dispose();
    this.material2050?.dispose();
    for (const t of this.textures) t.dispose();
    this.meshes = [];
    this.materials = [];
    this.material2050 = null;
    this.textures = [];
    this.snap = emptySnapshot();
  }
}

const emptySnapshot = (): WaterSnapshot => ({ areas: 0, drawn: 0, standing: 0, rivers: 0, triangles: 0, softEdge: false, color: [0, 0, 0], style: 'zh', cells: 0, courses: 0 });

/** What the `water` subsystem gives every `WaterView`: the sparkle layer's textures (null while unloaded or when the subsystem is off). */
export const waterLook: { sparkle: BaseTexture | null; noise: BaseTexture | null; views: Set<WaterView> } = { sparkle: null, noise: null, views: new Set() };

/** The `water` subsystem (probe P8): loads `WaterSurfaceBubbles` and `Noise0000` from the environment document and turns the sparkle layer on in every water view. */
export class WaterSubsystem implements LookSubsystem {
  readonly id = 'water' as const;
  private token = 0;

  constructor(private readonly scene: Scene) {}

  mapChanged(map: LookMapInfo | null): void {
    const token = ++this.token;
    if (map === null) return;
    void (async () => {
      const env = await lookData.doc<EnvironmentV0>('environment');
      if (token !== this.token || env === null) return;
      const [sparkle, noise] = await Promise.all([loadSkinTexture(this.scene, env.water.bubbles), loadSkinTexture(this.scene, env.water.noise)]);
      if (token !== this.token) { sparkle?.dispose(); noise?.dispose(); return; }
      this.release();
      waterLook.sparkle = sparkle;
      waterLook.noise = noise;
      for (const v of waterLook.views) v.applyLook();
    })();
  }

  private release(): void {
    waterLook.sparkle?.dispose();
    waterLook.noise?.dispose();
    waterLook.sparkle = null;
    waterLook.noise = null;
  }

  update(): void {
    // a water view built after the textures loaded (the map's water is made with the terrain) picks the layer up here
    if (waterLook.sparkle !== null) for (const v of waterLook.views) v.applyLookOnce();
  }

  counters(): Record<string, number> { return { sparkle: waterLook.sparkle === null ? 0 : 1, views: waterLook.views.size }; }

  dispose(): void {
    this.token++;
    this.release();
    for (const v of waterLook.views) v.applyLook();
  }
}

export const createWaterSubsystem: LookSceneFactory = (ctx) => new WaterSubsystem(ctx.scene);
