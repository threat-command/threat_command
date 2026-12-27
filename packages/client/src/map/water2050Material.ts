// The 2050 water shader (docs/client/water-2050.md): one draw for every lake and river of the map, alpha-blended over the terrain in the frame's own pass (no reflection or depth
// render target: the sky it reflects is the sky box's gradient, worked out per pixel). Pure numbers and geometry are in water2050.ts.
//
// Per pixel:
//   depth   the water height minus the terrain under the pixel (the terrain's own triangles, as EA's shore tiles), so the shoreline is where the terrain mesh meets the water;
//   surface two ripple layers of the surface texture, each advected along the vertex flow with two phases half a period apart and cross-faded (a flow map), so the ripples travel
//           down a river and drift on a lake without stretching;
//   light   Fresnel (Schlick) between the sky's reflection and the water body; the body is the bed seen through exp(-depth / clearDepth) of water and coloured from shallow
//           green-brown to deep blue-green (olive teal and murkier where it runs fast: a river carries silt); the sun's glint (sharp sparkle plus a broad sheen) along
//           light2050's sun, put out by the shadow map and dimmed by the clouds (the terrain's own chunks);
//   shore   the wet bed under the first tenths of water is darker than the dry bank, and a thin band of foam laps at the waterline.
// Output is premultiplied (ONE, ONE_MINUS_SRC_ALPHA): rgb = what the water adds, alpha = how much of the bed it hides.
import { Constants, Matrix, RawTexture, ShaderMaterial, Vector2, Vector3, Vector4, type Scene } from '@babylonjs/core';
import { whiteTexture } from './lookTextures';
import { lookCloudChunk, lookShadowChunk, LOOK_SHARED_UNIFORMS_GLSL, LOOK_SHARED_UNIFORM_NAMES } from './terrainShaderChunks';
import { WATER_2050, waterOf, waterSurfaceTexels } from './water2050';
import type { SeasonId } from '../look/season';
import type { WorldLookUniforms } from '../look/worldLook';

const VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position;
in vec2 flow;
uniform mat4 world;
uniform mat4 worldViewProjection;
out vec3 vPos;
out vec3 vScene;
out vec2 vFlow;
void main() {
  gl_Position = worldViewProjection * vec4(position, 1.0);
  vPos = position;
  vScene = (world * vec4(position, 1.0)).xyz;
  vFlow = flow;
}
`;

/** Seconds of one flow phase: the ripples slide this long before they cross-fade back (shorter pulses more, longer stretches more). */
export const FLOW_PERIOD = 1.5;

/**
 * What a season adds before the waterline's own fade (nothing in summer, so the shader is then the text it always was). Winter: ice grown out from the banks, with snow on it by the shore, a
 * darker wet rim, and open water beyond it: water always shows as water, since nothing walks on it. Autumn: leaves washed up along the waterline and a few adrift.
 */
const SEASON_WATER: Readonly<Record<SeasonId, string>> = {
  summer: '',
  winter: `
  float iceA = texture(surface, vPos.xy / 233.0 + vec2(0.17, 0.41)).b;
  float iceB = texture(surface, vPos.xy / 61.0 + vec2(0.53, 0.09)).b;
  float reach = mix(iceParams.x, iceParams.y, clamp(iceA * 0.65 + iceB * 0.55 - 0.1, 0.0, 1.0)) * mix(1.0, iceParams.z, murk);
  float ice = 1.0 - smoothstep(reach - 0.35, reach, depth);
  if (ice > 0.0) {
    float inner = 1.0 - smoothstep(0.0, reach * 0.75, depth);
    float vein = smoothstep(0.86, 0.98, 1.0 - abs(texture(surface, vPos.xy / 47.0).b * 2.0 - 1.0));
    vec3 iceColor = mix(vec3(0.50, 0.62, 0.70), vec3(0.84, 0.88, 0.93), smoothstep(0.15, 0.85, inner + (iceB - 0.5) * 0.5)) + vein * 0.10;
    iceColor *= shade * iceParams.w;
    float a = ice * 0.94;
    col = col * (1.0 - a) + iceColor * a;
    alpha = alpha * (1.0 - a) + a;
  }
`,
  autumn: `
  float raft = texture(surface, vPos.xy / 83.0 + vec2(0.29, 0.77)).b;
  float leaves = (1.0 - smoothstep(0.0, iceParams.x, depth)) * smoothstep(0.42, 0.62, raft) * 0.75;
  vec2 lq = (vPos.xy - vec2(0.8, 0.6) * waterTime * 0.9) / 2.6;
  float lr = fract(sin(dot(floor(lq), vec2(12.9898, 78.233))) * 43758.5453);
  leaves = max(leaves, step(1.0 - 0.02 * smoothstep(0.50, 0.68, raft), lr) * (1.0 - smoothstep(0.22, 0.36, length(fract(lq) - 0.5))) * 0.9);
  vec3 leafColor = mix(vec3(0.60, 0.36, 0.12), vec3(0.74, 0.50, 0.17), fract(raft * 7.0)) * shade * iceParams.w;
  col = col * (1.0 - leaves) + leafColor * leaves;
  alpha = alpha * (1.0 - leaves) + leaves;
`,
};

const fragmentSource = (season: SeasonId = 'summer'): string => {
  const cloud = lookCloudChunk();
  const shadow = lookShadowChunk();
  return /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec3 vPos;
in vec3 vScene;
in vec2 vFlow;
out vec4 fragColor;
uniform sampler2D heights;
uniform sampler2D cells;
uniform sampler2D surface;
uniform vec2 borderCells;
uniform vec2 cellCount;
uniform vec3 cameraPosition;
uniform mat4 world;
uniform float waterTime;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 skyZenith;
uniform vec3 skyMid;
uniform vec3 skyHorizon;
uniform float skyGain;
uniform vec3 shallowColor;
uniform vec3 deepColor;
uniform vec3 riverColor;
uniform vec4 riverParams;
uniform vec4 bodyParams;
uniform vec4 waveParams;
uniform vec4 glintParams;
uniform vec4 foamParams;
${season === 'summer' ? '' : 'uniform vec4 iceParams;\n'}${LOOK_SHARED_UNIFORMS_GLSL}
${cloud.glsl}
${shadow.glsl}

const float PERIOD = ${FLOW_PERIOD.toFixed(3)};

// terrain height under (x, y), interpolated over the cell's triangles like the mesh (water.ts groundZ)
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

// one layer of the surface advected along the flow: two samples half a period apart, cross-faded so neither is seen when it jumps back; the blend keeps the variance of one sample
vec4 advect(vec2 xy, vec2 flow, float tile, float phase) {
  vec2 uv = xy / tile;
  vec2 f = flow * (PERIOD / tile);
  float p0 = fract(phase);
  float p1 = fract(phase + 0.5);
  float w = 1.0 - abs(1.0 - 2.0 * p0);
  vec4 a = texture(surface, uv - f * p0);
  vec4 b = texture(surface, uv + vec2(0.371, 0.613) - f * p1);
  vec4 m = mix(b, a, w);
  return (m - 0.5) / sqrt(w * w + (1.0 - w) * (1.0 - w)) + 0.5;
}

vec3 skyColor(vec3 r) {
  // the sky box's gradient: zenith at the top of its sides, haze at the horizon (t = 0 straight up, 0.5 level); a ray below the horizon sees the haze
  float e = clamp(r.y, 0.0, 0.9999);
  float t = 0.5 - 0.5 * min(e / sqrt(1.0 - e * e), 1.0);
  vec3 c = mix(skyZenith, skyMid, smoothstep(0.0, 0.3, t));
  return mix(c, skyHorizon, smoothstep(0.3, 0.48, t));
}

void main() {
  float depth = vPos.z - groundZ(vPos.xy);
  if (depth <= 0.0) discard;
  float t = waterTime / PERIOD;
  // a slow, smooth offset of the phase across the surface so the cross-fade never pulses everywhere at once (slow enough not to shear the ripples into swirls)
  float jitter = texture(surface, vPos.xy / 1109.0).a;
  vec2 flow2 = mat2(0.94, 0.34, -0.34, 0.94) * vFlow * 1.3;
  vec4 la = advect(vPos.xy, vFlow, waveParams.x, t + jitter);
  vec4 lb = advect(vPos.xy, flow2, waveParams.y, t * 1.17 + jitter + 0.31);
  vec2 slope = (la.rg * 2.0 - 1.0) * waveParams.z + (lb.rg * 2.0 - 1.0) * waveParams.w;
  // the last few tenths of water by the bank are calmer
  slope *= mix(0.4, 1.0, smoothstep(0.0, 1.2, depth));
  vec3 n = normalize(mat3(world) * normalize(vec3(-slope, 1.0)));
  vec3 v = normalize(cameraPosition - vScene);
  float ndv = max(dot(n, v), 0.0);
  float fresnel = foamParams.w + (1.0 - foamParams.w) * pow(1.0 - ndv, 4.0);
  vec3 sky = skyColor(reflect(-v, n)) * skyGain;
  vec3 hv = normalize(v - sunDir);
  float ndh = max(dot(n, hv), 0.0);
  float glint = pow(ndh, glintParams.x) * glintParams.y + pow(ndh, glintParams.z) * glintParams.w;

  // the sun's shadow map and the clouds (the terrain's own terms): they darken the body; a shadow puts out the glint, a cloud only dims it
  vec3 shadowed = lookShadow(vec3(1.0), vPos);
  vec3 clouded = lookCloud(vec3(1.0), vPos.xy);
  vec3 shade = shadowed * clouded;
  float sunLit = smoothstep(0.55, 0.95, dot(shadowed, vec3(0.3333))) * dot(clouded, vec3(0.3333));

  // running water is siltier: murkier and greener than a lake
  float murk = smoothstep(1.5, riverParams.y, length(vFlow));
  float trans = exp(-depth / mix(bodyParams.x, riverParams.x, murk)) * (1.0 - bodyParams.w * smoothstep(0.0, 0.3, depth));
  vec3 body = mix(shallowColor, mix(deepColor, riverColor, murk), smoothstep(0.4, bodyParams.y, depth)) * bodyParams.z * shade;
  vec3 col = fresnel * sky + (1.0 - fresnel) * (1.0 - trans) * body + glint * sunLit * sunColor;
  float alpha = 1.0 - (1.0 - fresnel) * trans;

  // foam: lace (the ridges of the foam pattern) in a band at the waterline that laps in and out; only the band's pixels pay for the two samples
  float lap = 0.75 + 0.25 * sin(waterTime * 0.8 + jitter * 9.0);
  float band = 1.0 - smoothstep(0.0, foamParams.x * lap, depth);
  if (band > 0.0) {
    vec4 fm = advect(vPos.xy, vFlow * 0.8, foamParams.z, t * 0.9 + jitter + 0.57);
    float lace = 1.0 - abs(fm.b * 2.0 - 1.0);
    float foam = smoothstep(0.5, 0.9, lace + 0.25 * band) * band * foamParams.y;
    vec3 foamColor = vec3(0.84, 0.87, 0.85) * bodyParams.z * mix(shade, vec3(1.0), 0.25);
    col = col * (1.0 - foam) + foamColor * foam;
    alpha = alpha * (1.0 - foam) + foam;
  }
${SEASON_WATER[season]}
  // the waterline itself: a few hundredths of a unit of fade so the edge does not alias
  float edge = smoothstep(0.0, 0.05, depth);
  fragColor = vec4(col * edge, alpha * edge);
}
`;
};

/** The fragment shader (exported for the tests). */
export function water2050FragmentSource(season: SeasonId = 'summer'): string { return fragmentSource(season); }
export const WATER_2050_VERTEX = VERTEX;

export interface Water2050Resources {
  /** RGBA32F terrain heights (R, height bytes, south-first) and the terrain's cell texture (the triangle diagonal), as WaterView already holds them. */
  heights: RawTexture;
  cells: RawTexture;
  grid: { samplesX: number; samplesY: number; border: number };
}

/** The surface texture (water2050.ts `waterSurfaceTexels`) on the GPU: mipmapped, repeating. A RawTexture keeps its bytes, so Babylon restores it after a context loss. */
export function createWaterSurfaceTexture(scene: Scene): RawTexture {
  const size = WATER_2050.textureSize;
  const tex = RawTexture.CreateRGBATexture(waterSurfaceTexels(size, WATER_2050.textureSeed), size, size, scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  tex.name = 'water2050Surface';
  tex.wrapU = Constants.TEXTURE_WRAP_ADDRESSMODE;
  tex.wrapV = Constants.TEXTURE_WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 4;
  return tex;
}

const c3 = (c: readonly number[]): Vector3 => new Vector3(c[0], c[1], c[2]);

/**
 * The 2050 water material. `look` (optional) is the world's shared look uniforms: registered with it, the material gets the shadow map and the cloud map as the terrain does
 * (and loses them at the quality steps that drop them, where the terms are the identity).
 */
export function createWater2050Material(scene: Scene, res: Water2050Resources, surface: RawTexture, look?: WorldLookUniforms, season: SeasonId = 'summer'): ShaderMaterial {
  const cloud = lookCloudChunk();
  const shadow = lookShadowChunk();
  const mat = new ShaderMaterial('water2050', scene, { vertexSource: VERTEX, fragmentSource: fragmentSource(season) }, {
    attributes: ['position', 'flow'],
    uniforms: ['world', 'worldViewProjection', 'cameraPosition', 'borderCells', 'cellCount', 'waterTime', 'sunDir', 'sunColor', 'skyZenith', 'skyMid', 'skyHorizon', 'skyGain',
      'shallowColor', 'deepColor', 'riverColor', 'riverParams', 'bodyParams', 'waveParams', 'glintParams', 'foamParams', ...(season === 'summer' ? [] : ['iceParams']), ...LOOK_SHARED_UNIFORM_NAMES, ...cloud.uniforms, ...shadow.uniforms],
    samplers: ['heights', 'cells', 'surface', ...cloud.samplers, ...shadow.samplers],
    needAlphaBlending: true,
  });
  const w = waterOf(season);
  mat.backFaceCulling = false;
  mat.alphaMode = Constants.ALPHA_PREMULTIPLIED;
  mat.disableDepthWrite = true;
  mat.setTexture('heights', res.heights);
  mat.setTexture('cells', res.cells);
  mat.setTexture('surface', surface);
  // the chunks' samplers get a stand-in until their binders run (none at Low and Medium): an unset sampler2D would read unit 0 (see terrainMaterial.ts)
  const stand = whiteTexture(scene);
  for (const name of [...cloud.samplers, ...shadow.samplers]) mat.setTexture(name, stand);
  mat.setVector2('borderCells', new Vector2(res.grid.border, res.grid.border));
  mat.setVector2('cellCount', new Vector2(res.grid.samplesX - 1, res.grid.samplesY - 1));
  mat.setFloat('waterTime', 0);
  mat.setVector3('sunDir', new Vector3(0, -1, 0));
  mat.setVector3('sunColor', new Vector3(1, 1, 1));
  mat.setVector3('skyZenith', c3(w.skyZenith));
  mat.setVector3('skyMid', c3(w.skyMid));
  mat.setVector3('skyHorizon', c3(w.skyHorizon));
  mat.setFloat('skyGain', w.skyGain);
  mat.setVector3('shallowColor', c3(w.shallow));
  mat.setVector3('deepColor', c3(w.deep));
  mat.setVector3('riverColor', c3(w.riverDeep));
  mat.setVector4('riverParams', new Vector4(w.riverClearDepth, w.riverMurkSpeed, 0, 0));
  mat.setVector4('bodyParams', new Vector4(w.clearDepth, w.deepDepth, w.bodyLight, w.wetBed));
  mat.setVector4('waveParams', new Vector4(w.waveTile[0], w.waveTile[1], w.waveStrength[0], w.waveStrength[1]));
  mat.setVector4('glintParams', new Vector4(w.glintSharp[0], w.glintSharp[1], w.glintSheen[0], w.glintSheen[1]));
  mat.setVector4('foamParams', new Vector4(w.foamDepth, w.foamStrength, w.foamTile, w.f0));
  if (season !== 'summer') mat.setVector4('iceParams', new Vector4(...w.shore));
  // the shadow chunk's uniforms hold harmless values until the shadow binder runs (it is off at Low and Medium and at the governor's "no shadows" step)
  mat.setMatrix('lookShadowMatrix', Matrix.Identity());
  look?.registerMaterial(mat);
  return mat;
}

const sunDirNow = new Vector3(0, -1, 0);
const sunColorNow = new Vector3(1, 1, 1);

/** The per-frame values: the clock, and the scene's sun (light2050 sets its direction; a scene without a `sun` keeps the last one). */
export function bindWater2050Frame(mat: ShaderMaterial, scene: Scene, seconds: number): void {
  mat.setFloat('waterTime', seconds);
  const sun = scene.getLightByName('sun') as unknown as { direction?: Vector3; diffuse?: { r: number; g: number; b: number } } | null;
  if (sun?.direction !== undefined) {
    const d = sun.direction;
    const l = Math.hypot(d.x, d.y, d.z) || 1;
    mat.setVector3('sunDir', sunDirNow.set(d.x / l, d.y / l, d.z / l));
  }
  if (sun?.diffuse !== undefined) mat.setVector3('sunColor', sunColorNow.set(sun.diffuse.r, sun.diffuse.g, sun.diffuse.b));
}
