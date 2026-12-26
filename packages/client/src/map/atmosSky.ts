// The 2050 game's procedural sky (look/atmosphere.ts): a dome that follows the camera, a gradient from the horizon colour (the fog's, so the edge melts into the haze) to the zenith, and a
// soft glow where the sun is. Drawn unlit with no depth write, so the terrain and everything on it paint over it and only the pixels nothing covers show sky, as the Zero Hour skybox
// (sky.ts) does; that one is not touched. The dome has no texture and no render target: the only GPU objects are a shader program, which Babylon recompiles after a context
// loss by itself, and uniforms, which are set from the values kept here at every bind. So nothing here needs a `RecoveryTarget`.
import { Color3, Color4, Effect, Mesh, MeshBuilder, ShaderMaterial, Vector3 } from '@babylonjs/core';
import type { Scene } from '@babylonjs/core';
import { sunTowardBabylon, type Atmosphere } from '../look/atmosphere';

const VERTEX = /* glsl */ `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
varying vec3 vDir;
void main(void) {
  vDir = position;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 zenith;
uniform vec3 horizon;
uniform vec3 sunDir;
uniform vec3 sunColor;
void main(void) {
  vec3 d = normalize(vDir);
  float up = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(horizon, zenith, pow(up, 0.5));
  float s = max(dot(d, sunDir), 0.0);
  c += sunColor * (pow(s, 48.0) * 0.55 + pow(s, 6.0) * 0.12);
  gl_FragColor = vec4(c, 1.0);
}`;

/** The dome's name: the shroud's depth pass draws only `terrain_*` meshes, so the sky is never in the depth map (a pixel of sky has no terrain depth and gets no fog). */
export const ATMOS_SKY_NAME = 'atmos_sky';

export class AtmosSky {
  private mesh: Mesh | null = null;
  private material: ShaderMaterial | null = null;

  constructor(private readonly scene: Scene) {}

  /** Draws the preset's sky (and clears to its horizon colour, so a pixel the dome misses is the same colour); null removes the dome. */
  apply(atmos: Atmosphere | null): void {
    if (atmos === null) { this.dispose(); return; }
    if (this.mesh === null || this.material === null) this.build();
    const m = this.material as ShaderMaterial;
    m.setColor3('zenith', new Color3(...atmos.sky.zenith));
    m.setColor3('horizon', new Color3(...atmos.sky.horizon));
    m.setVector3('sunDir', new Vector3(...sunTowardBabylon(atmos.sun.elevationDeg)));
    m.setColor3('sunColor', new Color3(...atmos.sun.color));
    this.scene.clearColor = new Color4(atmos.sky.horizon[0], atmos.sky.horizon[1], atmos.sky.horizon[2], 1);
  }

  private build(): void {
    Effect.ShadersStore['atmosSkyVertexShader'] = VERTEX;
    Effect.ShadersStore['atmosSkyFragmentShader'] = FRAGMENT;
    const cam = this.scene.activeCamera;
    const radius = (cam !== null ? cam.maxZ : 8000) * 0.45;
    const mesh = MeshBuilder.CreateSphere(ATMOS_SKY_NAME, { diameter: radius * 2, segments: 16 }, this.scene);
    const mat = new ShaderMaterial('atmosSky', this.scene, 'atmosSky', {
      attributes: ['position'], uniforms: ['worldViewProjection', 'zenith', 'horizon', 'sunDir', 'sunColor'],
    });
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mesh.material = mat;
    mesh.infiniteDistance = true;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.renderingGroupId = 0;
    this.mesh = mesh;
    this.material = mat;
  }

  /** True while the dome is in the scene (QA, tests). */
  get drawn(): boolean { return this.mesh !== null; }

  dispose(): void {
    this.mesh?.dispose();
    this.material?.dispose();
    this.mesh = null;
    this.material = null;
  }
}
