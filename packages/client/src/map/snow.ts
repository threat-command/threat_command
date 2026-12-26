// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// the camera-local snow box drawn as point sprites in one draw (a port of W3DSnow.cpp); probe P11.
//
// EA's snow is a box of `SnowBoxDimensions` (200) world units around the camera, with one flake per `1 / SnowBoxDensity` units on the ground grid. A flake falls at `SnowVelocity` from the
// box ceiling (`camera z + box / 2`) and wraps over the box height: h0 = ceiling - fmod(time * velocity + fmod(camera z, box) + start, box), where `start` is a per-flake offset from a 64 x 64
// table (here a hash of the cell modulo 64). It sways by `SnowAmplitude * sin(h0 * frequency + cell)` in x and y. Point sprites are sized like D3D point scaling with C = 1: the pixel size is
// the render height times `SnowPointSize` over the eye distance, clamped to [SnowMinPointSize, SnowMaxPointSize]; the blend is the plain alpha shader with no depth write. The grid, the
// motion and the size are computed in the vertex shader from the camera and a few uniforms, so a frame costs one draw call and no CPU per flake. The map's `look.weather` block
// (a `map.ini` `Weather` with snow or rain textures) says whether the map has weather and how it looks; the Weather.ini defaults come in `environment.json`.
import { Constants, Mesh, ShaderMaterial, Vector2, VertexData } from '@babylonjs/core';
import type { Scene } from '@babylonjs/core';
import type { EnvironmentV0, WeatherSnowV0 } from '@threat-command/packs';
import { mapWeatherOf } from '@threat-command/packs';
import type { LookFrame, LookMapInfo, LookSubsystem } from '../look/contracts';
import { lookData } from '../look/lookData';
import type { LookSceneFactory } from '../look/worldLook';
import { loadSkinTexture, whiteTexture } from './lookTextures';

/** `SNOW_NOISE_X` and `SNOW_NOISE_Y`: the table of starting heights repeats every 64 cells. */
export const SNOW_NOISE = 64;

/** The cell range of the box around the camera: `count` flakes per side starting at cell `origin`. */
export function snowGrid(cameraX: number, cameraY: number, box: number, spacing: number): { originX: number; originY: number; count: number } {
  const half = box / (2 * spacing);
  return { originX: Math.floor(cameraX / spacing - half), originY: Math.floor(cameraY / spacing - half), count: Math.max(1, Math.round(box / spacing)) };
}

/** The `fmod` of C: the result has the sign of `a`. */
const fmod = (a: number, b: number): number => a % b;

/** Height of the box's falling clock: `time * velocity + fmod(camera z, box)`. */
export function snowHeightTraveled(time: number, velocity: number, cameraZ: number, box: number): number {
  return time * velocity + fmod(cameraZ, box);
}

/** World position (sim x, y and z-up height) of the flake at absolute cell (cellX, cellY) with starting offset `start`. */
export function snowFlake(cellX: number, cellY: number, start: number, p: { box: number; spacing: number; amplitude: number; frequencyX: number; frequencyY: number; ceiling: number; traveled: number }): { x: number; y: number; z: number } {
  const h0 = p.ceiling - fmod(p.traveled + start, p.box);
  return { x: cellX * p.spacing + p.amplitude * Math.sin(h0 * p.frequencyX + cellX), y: cellY * p.spacing + p.amplitude * Math.sin(h0 * p.frequencyY + cellY), z: h0 };
}

/** D3D point scaling with A = B = 0 and C = 1: pixels = viewport height * size / eye distance, clamped. */
export function snowPointPixels(viewportHeight: number, size: number, distance: number, min: number, max: number): number {
  const px = (viewportHeight * size) / Math.max(distance, 1e-6);
  return Math.min(max, Math.max(min, px));
}

const VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position;               // x, y: cell offset in the box; z unused
uniform mat4 viewProjection;
uniform vec2 gridOrigin;        // absolute cell of the box corner
uniform float box;
uniform float spacing;
uniform float amplitude;
uniform vec2 frequency;
uniform float ceilingZ;         // sim height of the box ceiling
uniform float traveled;
uniform float pointSize;
uniform vec2 pointLimits;
uniform float viewportH;
out float vFade;
float hash(vec2 c) { return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 cell = gridOrigin + position.xy;
  float start = hash(mod(cell, 64.0)) * box;
  float h0 = ceilingZ - mod(traveled + start, box);
  vec2 p = cell * spacing + amplitude * vec2(sin(h0 * frequency.x + cell.x), sin(h0 * frequency.y + cell.y));
  // sim (x, y, z) is Babylon (x, z, -y)
  gl_Position = viewProjection * vec4(p.x, h0, -p.y, 1.0);
  gl_PointSize = clamp(viewportH * pointSize / max(gl_Position.w, 0.001), pointLimits.x, pointLimits.y);
  vFade = 1.0;
}
`;

const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in float vFade;
uniform sampler2D flake;
out vec4 fragColor;
void main() {
  vec4 t = texture(flake, gl_PointCoord);
  fragColor = vec4(t.rgb, t.a * vFade);
  if (fragColor.a < 0.02) discard;
}
`;

export class SnowSubsystem implements LookSubsystem {
  readonly id = 'snow' as const;
  private mesh: Mesh | null = null;
  private mat: ShaderMaterial | null = null;
  private weather: WeatherSnowV0 | null = null;
  private token = 0;
  private clock = 0;
  private flakes = 0;
  /** `setFloats` would call uniform1fv on a vec2 (an error), and `setVector2` keeps the object it is given until the draw: one Vector2 per uniform. */
  private readonly origin = new Vector2();
  private readonly freq = new Vector2();
  private readonly limits = new Vector2();

  constructor(private readonly scene: Scene) {}

  mapChanged(map: LookMapInfo | null): void {
    const token = ++this.token;
    this.weather = null;
    this.clearMesh();
    if (map === null) return;
    void (async () => {
      const [env, look] = await Promise.all([lookData.doc<EnvironmentV0>('environment'), lookData.mapLook(map.id)]);
      if (token !== this.token) return;
      const w = look === null ? null : mapWeatherOf(look);
      if (w === null || !w.enabled) return;
      const tex = await loadSkinTexture(this.scene, w.texture ?? env?.snow.texture ?? null);
      if (token !== this.token) { tex?.dispose(); return; }
      this.weather = w;
      this.build(w, tex);
    })();
  }

  private build(w: WeatherSnowV0, tex: ReturnType<typeof whiteTexture> | null): void {
    const spacing = 1 / Math.max(w.boxDensity, 1e-3);
    const n = Math.max(1, Math.round(w.boxDimensions / spacing));
    const positions = new Float32Array(n * n * 3);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = (j * n + i) * 3; positions[o] = i; positions[o + 1] = j; }
    const mesh = new Mesh('lookSnow', this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    // a mesh with no indices gets no sub mesh and draws nothing: one index per flake
    vd.indices = Uint32Array.from({ length: n * n }, (_, i) => i);
    vd.applyToMesh(mesh, false);
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.isPickable = false;
    mesh.renderingGroupId = 0;
    const mat = new ShaderMaterial('lookSnowMat', this.scene, { vertexSource: VERTEX, fragmentSource: FRAGMENT }, {
      attributes: ['position'],
      uniforms: ['viewProjection', 'gridOrigin', 'box', 'spacing', 'amplitude', 'frequency', 'ceilingZ', 'traveled', 'pointSize', 'pointLimits', 'viewportH'],
      samplers: ['flake'],
    });
    mat.fillMode = Constants.MATERIAL_PointListDrawMode;
    mat.alphaMode = Constants.ALPHA_COMBINE;
    mat.needAlphaBlending = () => true;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.setTexture('flake', tex ?? whiteTexture(this.scene));
    mat.setFloat('box', w.boxDimensions);
    mat.setFloat('spacing', spacing);
    mat.setFloat('amplitude', w.amplitude);
    mat.setFloat('pointSize', w.pointSize);
    mesh.material = mat;
    this.mesh = mesh;
    this.mat = mat;
    this.flakes = n * n;
  }

  update(frame: LookFrame): void {
    const w = this.weather;
    const cam = this.scene.activeCamera;
    if (w === null || this.mat === null || cam === null) return;
    this.clock += frame.dt;
    const period = w.boxDimensions / Math.max(w.velocity, 1e-6);
    this.clock %= period;
    const spacing = 1 / Math.max(w.boxDensity, 1e-3);
    const pos = cam.globalPosition;
    // sim position of the camera: x, y = -z, height = y
    const grid = snowGrid(pos.x, -pos.z, w.boxDimensions, spacing);
    const m = this.mat;
    m.setVector2('gridOrigin', this.origin.set(grid.originX, grid.originY));
    m.setFloat('ceilingZ', pos.y + w.boxDimensions / 2);
    m.setFloat('traveled', snowHeightTraveled(this.clock, w.velocity, pos.y, w.boxDimensions));
    m.setVector2('frequency', this.freq.set(w.frequencyScaleX, w.frequencyScaleY));
    m.setVector2('pointLimits', this.limits.set(w.minPointSize, w.maxPointSize));
    m.setFloat('viewportH', this.scene.getEngine().getRenderHeight());
    m.setMatrix('viewProjection', this.scene.getTransformMatrix());
  }

  counters(): Record<string, number> { return { flakes: this.flakes, on: this.mesh === null ? 0 : 1 }; }

  private clearMesh(): void {
    this.mesh?.dispose();
    this.mat?.dispose();
    this.mesh = null;
    this.mat = null;
    this.flakes = 0;
  }

  dispose(): void { this.token++; this.clearMesh(); }
}

export const createSnowSubsystem: LookSceneFactory = (ctx) => new SnowSubsystem(ctx.scene);
