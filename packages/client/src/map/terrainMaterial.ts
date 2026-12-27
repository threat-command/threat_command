// The terrain shader (Milestone 3 plan 6.5). GLSL ES 3.00 over a shared vertex grid:
//
//   * cell data comes from a float texture (one texel per cell, south-first; the 16-bit channels of cells.png);
//   * every layer (base, blend, three-way) samples a texture array slot at the positional UV of 3.4 or, for a
//     cliff-mapped cell whose slot matches, at the cliff UVs interpolated over the cell's triangles;
//   * blend alpha is the per-corner alpha interpolated over that layer's own triangle split (blendAlpha.ts mirrors
//     it line for line);
//   * the result is multiplied by the baked vertex light (with the light pulses' dynamic lights added, `lookPulseLight`) and by the macro texture, both plain 1x modulations (EA's
//     pixel shader terrainnoise2.psh is lrp / mul / mul / mul with no x2 modifier).
//
// Mip level selection uses explicit gradients (textureGrad): the UV is wrapped with mod() per cell, and the
// automatic derivative would jump at every wrap and pick the smallest mip along a seam.
import { Constants, RawTexture, ShaderMaterial, Vector2, Vector3, type BaseTexture, type RawTexture2DArray, type Scene, type Texture } from '@babylonjs/core';
import { CLIFF_ENTRIES_PER_ROW } from './terrainData';
import { whiteTexture } from './lookTextures';
import { LOOK_SHARED_UNIFORMS_GLSL, LOOK_SHARED_UNIFORM_NAMES, spliceChunks, terrainChunks } from './terrainShaderChunks';
import type { WorldLookUniforms } from '../look/worldLook';
import type { SeasonId } from '../look/season';
import { terrainSeasonGlsl, type TerrainSeasonGlsl } from './seasonShader';

const vertexSource = (s: TerrainSeasonGlsl): string => /* glsl */ `#version 300 es
precision highp float;
in vec3 position;
in vec4 color;
uniform mat4 worldViewProjection;
uniform vec2 borderCells;
out vec2 vGrid;
out vec3 vColor;
out vec3 vWorld;
${s.vertexDecl}void main() {
  gl_Position = worldViewProjection * vec4(position, 1.0);
  vGrid = position.xy / 10.0 + borderCells;
  vColor = color.rgb;
  vWorld = position;
${s.vertexMain}}
`;

/** The plain blend of a second layer (the ground without relief); with a season its take is blended too, so the one statement becomes a block. */
const plainBlend = (channel: 'g' | 'b', s: TerrainSeasonGlsl): string => {
  const mix = `col = mix(col, layerColor(float(${channel} & 255), cell, st, geomFlip, cliff, gdx, gdy), a);`;
  return s.blendA === '' ? `if (a > 0.0) ${mix}` : `if (a > 0.0) { ${mix}${s.blendA} }`;
};

const fragmentSource = (chunksGlsl: string, s: TerrainSeasonGlsl): string => /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;

in vec2 vGrid;
in vec3 vColor;
in vec3 vWorld;
out vec4 fragColor;

uniform sampler2DArray terrain;
uniform sampler2D cells;
uniform sampler2D cliffs;
uniform sampler2D slotInfo;
uniform sampler2D macro;
uniform vec2 borderCells;
uniform vec2 cellCount;
uniform float layerCount;
uniform float macroEnabled;
uniform sampler2DArray envNH; // the ground relief of the 2050 environment look proof: rgb tangent-space normal, a height; a stand-in (the colour array) when off
uniform float envGroundOn;
uniform vec3 envSun;
${LOOK_SHARED_UNIFORMS_GLSL}
${s.decl}
const float CELL_NONE = 255.0;
const float GROUND_RELIEF = 1.0;   // how much the photographed normals are exaggerated: the baked light is soft, so the ground needs the push to read under the 40 degree sun
const float DETAIL_SCALE = 2.7;    // the detail tap's frequency over the base tap's
const float DETAIL_RELIEF = 0.7;   // the detail normal's weight
const float DETAIL_SHADE = 0.35;   // how far the detail height darkens and lightens the colour (a cobble's joint, a pebble's shadow)
const int CLIFF_PER_ROW = ${CLIFF_ENTRIES_PER_ROW};

// Weights of corners 0..3 at (s,t) for the triangle split (see blendAlpha.ts interpolateCell), plus d/ds and d/dt.
vec4 cornerWeights(vec2 st, bool flip, out vec4 dws, out vec4 dwt) {
  float s = st.x;
  float t = st.y;
  if (!flip) {
    if (s >= t) { dws = vec4(-1.0, 1.0, 0.0, 0.0); dwt = vec4(0.0, -1.0, 1.0, 0.0); return vec4(1.0 - s, s - t, t, 0.0); }
    dws = vec4(0.0, 0.0, 1.0, -1.0); dwt = vec4(-1.0, 0.0, 0.0, 1.0);
    return vec4(1.0 - t, 0.0, s, t - s);
  }
  if (s + t >= 1.0) { dws = vec4(0.0, 0.0, 1.0, -1.0); dwt = vec4(0.0, -1.0, 1.0, 0.0); return vec4(0.0, 1.0 - t, s + t - 1.0, 1.0 - s); }
  dws = vec4(-1.0, 1.0, 0.0, 0.0); dwt = vec4(-1.0, 0.0, 0.0, 1.0);
  return vec4(1.0 - s - t, s, 0.0, t);
}

vec3 placeholder(vec2 g) {
  vec2 q = floor(g * 2.0);
  return mod(q.x + q.y, 2.0) < 1.0 ? vec3(1.0, 0.0, 1.0) : vec3(0.0);
}

// One layer's colour, and (only when the environment look proof's relief is on and the slot has one, never on a cliff-mapped cell) its normal and height: relief is 1 then.
vec3 layerSample(float slot, vec2 cell, vec2 st, bool geomFlip, float cliffIdx, vec2 gdx, vec2 gdy, out vec3 nrm, out float hgt, out float relief) {
  nrm = vec3(0.0, 0.0, 1.0);
  hgt = 0.5;
  relief = 0.0;
  if (slot >= CELL_NONE || slot >= layerCount) return placeholder(vGrid);
  vec4 info = texelFetch(slotInfo, ivec2(int(slot), 0), 0);
  float w = info.x;
  float span = 2.0 * w;
  vec2 uv;
  vec2 duvdx;
  vec2 duvdy;
  bool cliffUv = false;
  if (cliffIdx > 0.0) {
    int e = int(cliffIdx + 0.5) - 1;
    ivec2 at = ivec2(3 * (e % CLIFF_PER_ROW), e / CLIFF_PER_ROW);
    vec4 t0 = texelFetch(cliffs, at, 0);
    vec4 t1 = texelFetch(cliffs, at + ivec2(1, 0), 0);
    vec4 t2 = texelFetch(cliffs, at + ivec2(2, 0), 0);
    if (int(t2.x + 0.5) == int(slot + 0.5)) {
      vec4 dws;
      vec4 dwt;
      vec4 cw = cornerWeights(st, geomFlip, dws, dwt);
      uv = t0.xy * cw.x + t0.zw * cw.y + t1.xy * cw.z + t1.zw * cw.w;
      vec2 duvds = t0.xy * dws.x + t0.zw * dws.y + t1.xy * dws.z + t1.zw * dws.w;
      vec2 duvdt = t0.xy * dwt.x + t0.zw * dwt.y + t1.xy * dwt.z + t1.zw * dwt.w;
      duvdx = duvds * gdx.x + duvdt * gdx.y;
      duvdy = duvds * gdy.x + duvdt * gdy.y;
      cliffUv = true;
    }
  }
  if (!cliffUv) {
    // cell (x, y) samples the class image at ((x mod 2W) + s, (y mod 2W) + t) / 2W, v measured up from the bottom
    vec2 p = (mod(cell, span) + st) / span;
    uv = vec2(p.x, 1.0 - p.y);
    duvdx = vec2(gdx.x, -gdx.y) / span;
    duvdy = vec2(gdy.x, -gdy.y) / span;
  }
  vec3 colour = textureGrad(terrain, vec3(uv, slot), duvdx, duvdy).rgb;
  if (envGroundOn > 0.5 && !cliffUv && info.z > 0.5) {
    float layer = info.z - 1.0;
    vec4 nh = textureGrad(envNH, vec3(uv, layer), duvdx, duvdy);
    vec3 n = nh.xyz * 2.0 - 1.0;
    n = normalize(vec3(n.xy * GROUND_RELIEF, max(n.z, 0.05)));
    float h = nh.w;
    // close-range detail: the same relief picture again at DETAIL_SCALE times the frequency and turned, so the grain stays sharp where the base texels get big and the repeat of the base tile is hidden.
    // It fades out where its own texels are smaller than a pixel (far away, where the mip chain would only add shimmer), and then costs nothing.
    mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
    vec2 d2x = turn * duvdx * DETAIL_SCALE;
    vec2 d2y = turn * duvdy * DETAIL_SCALE;
    float texels = max(length(d2x), length(d2y)) * 512.0;
    float fade = 1.0 - smoothstep(1.0, 2.5, texels);
    if (fade > 0.01) {
      vec4 nh2 = textureGrad(envNH, vec3(turn * uv * DETAIL_SCALE + vec2(0.37, 0.61), layer), d2x, d2y);
      vec3 n2 = nh2.xyz * 2.0 - 1.0;
      // the turned picture's normal is rotated back into the ground's frame, then added to the base normal (the usual reoriented sum, flattened)
      vec2 t2 = vec2(n2.x * 0.8 + n2.y * 0.6, -n2.x * 0.6 + n2.y * 0.8);
      n = normalize(vec3(n.xy + t2 * DETAIL_RELIEF * fade, n.z));
      float dh = (nh2.w - 0.5) * fade;
      h += dh * 0.5;
      colour *= 1.0 + dh * DETAIL_SHADE;
    }
    nrm = n;
    hgt = h;
    relief = 1.0;
  }
${s.layer}  return colour;
}

vec3 layerColor(float slot, vec2 cell, vec2 st, bool geomFlip, float cliffIdx, vec2 gdx, vec2 gdy) {
  vec3 n;
  float h;
  float r;
  return layerSample(slot, cell, st, geomFlip, cliffIdx, gdx, gdy, n, h, r);
}

// Height-based blend of two layers inside the blend mask: the higher of the two wins the boundary, so grass shows between stones and not a fade (a is the mask's weight of B).
// Without a height on either side the blend is the plain linear one, as before.
void heightBlend(inout vec3 col, inout vec3 nrm, inout float hgt, inout float relief, vec3 colB, vec3 nrmB, float hgtB, float reliefB, float a) {
  float t = a;
  if (relief > 0.5 || reliefB > 0.5) {
    float bA = hgt + (1.0 - a);
    float bB = hgtB + a;
    float m = max(bA, bB) - 0.28;
    float wA = max(bA - m, 0.0);
    float wB = max(bB - m, 0.0);
    t = wB / max(wA + wB, 0.0001);
  }
  col = mix(col, colB, t);
  nrm = normalize(mix(nrm, nrmB, t));
  hgt = mix(hgt, hgtB, t);
  relief = max(relief, reliefB);
${s.blendT}}

// Large-scale variation of the ground's brightness and tint, from world position: it breaks the repeat of the 80 unit tiles (a field of one grass tile shows its grid otherwise) and gives
// the ground patches of lighter and darker, drier and wetter. Value noise at about 220 and 50 units; the mean stays 1, so average brightness is as before.
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 groundMacro(vec2 w) {
  float a = valueNoise(w / 220.0) * 0.65 + valueNoise(w / 50.0 + 17.0) * 0.35;
  float b = valueNoise(w / 130.0 + 41.0);
  return vec3(1.0 + (a - 0.5) * 0.34 + (b - 0.5) * 0.10, 1.0 + (a - 0.5) * 0.34, 1.0 + (a - 0.5) * 0.34 - (b - 0.5) * 0.10);
}

${s.functions}// the look pass's hooks (terrainShaderChunks.ts): identity until WP-B and WP-C fill them
${chunksGlsl}

void main() {
  vec2 gdx = dFdx(vGrid);
  vec2 gdy = dFdy(vGrid);
  ivec2 ci = clamp(ivec2(floor(vGrid)), ivec2(0), ivec2(cellCount) - ivec2(1));
  vec2 cell = vec2(ci);
  vec2 st = clamp(vGrid - cell, 0.0, 1.0);
  vec4 c = texelFetch(cells, ci, 0);
  int r = int(c.r + 0.5);
  int g = int(c.g + 0.5);
  int b = int(c.b + 0.5);
  float cliff = c.a;
  bool geomFlip = (r & 0x8000) != 0;
  vec4 dws;
  vec4 dwt;

  vec3 col;
  if (envGroundOn > 0.5) {
    // the environment look proof's ground: relief for the slots that have it (normal and height), height-based blends, and the 2050 sun on the detail
    vec3 nrm;
    float hgt;
    float relief;
    col = layerSample(float(r & 255), cell, st, geomFlip, cliff, gdx, gdy, nrm, hgt, relief);${s.base}
    if (g != 0) {
      int bits = (g >> 8) & 15;
      vec4 w = cornerWeights(st, ((g >> 12) & 1) == 1, dws, dwt);
      float a = dot(w, vec4(float(bits & 1), float((bits >> 1) & 1), float((bits >> 2) & 1), float((bits >> 3) & 1)));
      if (a > 0.0) {
        vec3 nB; float hB; float rB;
        vec3 cB = layerSample(float(g & 255), cell, st, geomFlip, cliff, gdx, gdy, nB, hB, rB);
        heightBlend(col, nrm, hgt, relief, cB, nB, hB, rB, a);
      }
    }
    if (b != 0) {
      int bits = (b >> 8) & 15;
      vec4 w = cornerWeights(st, ((b >> 12) & 1) == 1, dws, dwt);
      float a = dot(w, vec4(float(bits & 1), float((bits >> 1) & 1), float((bits >> 2) & 1), float((bits >> 3) & 1)));
      if (a > 0.0) {
        vec3 nB; float hB; float rB;
        vec3 cB = layerSample(float(b & 255), cell, st, geomFlip, cliff, gdx, gdy, nB, hB, rB);
        heightBlend(col, nrm, hgt, relief, cB, nB, hB, rB, a);
      }
    }
${s.relief}    if (relief > 0.5) {
      // the baked vertex light holds the big shapes; the detail lights the normal against the sun, relative to flat ground, so level ground is lit exactly as before
      float flatLight = max(envSun.z, 0.2);
      float detail = clamp(max(dot(nrm, envSun), 0.0) / flatLight, 0.5, 1.35);
      col *= detail;
    }
  } else {
    col = layerColor(float(r & 255), cell, st, geomFlip, cliff, gdx, gdy);${s.base}
    if (g != 0) {
      int bits = (g >> 8) & 15;
      vec4 w = cornerWeights(st, ((g >> 12) & 1) == 1, dws, dwt);
      float a = dot(w, vec4(float(bits & 1), float((bits >> 1) & 1), float((bits >> 2) & 1), float((bits >> 3) & 1)));
      ${plainBlend('g', s)}
    }
    if (b != 0) {
      int bits = (b >> 8) & 15;
      vec4 w = cornerWeights(st, ((b >> 12) & 1) == 1, dws, dwt);
      float a = dot(w, vec4(float(bits & 1), float((bits >> 1) & 1), float((bits >> 2) & 1), float((bits >> 3) & 1)));
      ${plainBlend('b', s)}
    }
  }
  if (envGroundOn > 0.5) col *= groundMacro(vWorld.xy);
${s.ground}  col *= lookPulseLight(vColor, vWorld);
  if (macroEnabled > 0.5) col *= texture(macro, (vGrid - borderCells) / 31.5).rgb;
  col = lookLightmap(col, vGrid);
  col = lookCloud(col, vWorld.xy);
  col = lookShadow(col, vWorld);
  col = lookBake(col, vWorld);
  fragColor = vec4(col, 1.0);
}
`;

export interface TerrainShaderResources {
  terrain: RawTexture2DArray;
  cells: RawTexture;
  cliffs: RawTexture;
  slotInfo: RawTexture;
  macro: Texture | null;
  cellCount: [number, number];
  border: number;
  layerCount: number;
  /** The ground relief of the 2050 environment look proof: the normal and height array and the sun. Absent: the shader's relief path is off and `envNH` holds the colour array as a stand-in. */
  relief?: { texture: RawTexture2DArray; sun: readonly [number, number, number] };
  /** The map's season (look/season.ts), with what stands over the ground as an 8-bit picture over the playable size. Absent: summer, the shader as it was. */
  season?: { id: SeasonId; mask: BaseTexture; world: readonly [number, number]; levels: readonly [number, number, number] };
}

/** A float RGBA texture that is read with texelFetch only (no filtering, no mips). */
export function createFloatTexture(scene: Scene, data: Float32Array, width: number, height: number): RawTexture {
  const tex = RawTexture.CreateRGBATexture(data, width, height, scene, false, false, Constants.TEXTURE_NEAREST_SAMPLINGMODE, Constants.TEXTURETYPE_FLOAT);
  tex.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
  tex.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
  return tex;
}

/** The terrain fragment shader with the look hooks spliced in (exported for tests), and with a season's ground when the map has one. */
export function terrainFragmentSource(season: SeasonId = 'summer'): string {
  return fragmentSource(spliceChunks(terrainChunks()).glsl, terrainSeasonGlsl(season));
}
export const terrainVertexSource = (season: SeasonId = 'summer'): string => vertexSource(terrainSeasonGlsl(season));

/**
 * `look` (optional) is the world's shared look uniforms: the material is registered with it, so cloud, light map and shadow values reach the shader and the packages' binders run on it.
 * Without it the hooks stay at their zero values and the terrain is drawn as before the look pass.
 */
export function createTerrainMaterial(scene: Scene, res: TerrainShaderResources, look?: WorldLookUniforms): ShaderMaterial {
  const chunks = spliceChunks(terrainChunks());
  const season = res.season === undefined || res.season.id === 'summer' ? null : res.season;
  const splice = terrainSeasonGlsl(season?.id ?? 'summer');
  const mat = new ShaderMaterial('terrainMaterial', scene, { vertexSource: vertexSource(splice), fragmentSource: fragmentSource(chunks.glsl, splice) }, {
    attributes: ['position', 'color'],
    uniforms: ['worldViewProjection', 'borderCells', 'cellCount', 'layerCount', 'macroEnabled', 'envGroundOn', 'envSun', ...(season === null ? [] : ['seasonWorld', 'seasonLevels']), ...LOOK_SHARED_UNIFORM_NAMES, ...chunks.uniforms],
    samplers: ['terrain', 'cells', 'cliffs', 'slotInfo', 'macro', 'envNH', ...(season === null ? [] : ['seasonMask']), ...chunks.samplers],
  });
  mat.backFaceCulling = false;
  mat.setTexture('terrain', res.terrain);
  mat.setTexture('cells', res.cells);
  mat.setTexture('cliffs', res.cliffs);
  mat.setTexture('slotInfo', res.slotInfo);
  // sampler2DArray envNH must be bound even when the relief is off (an unset sampler reads unit 0): the colour array, the same type, is the stand-in
  mat.setTexture('envNH', res.relief?.texture ?? res.terrain);
  mat.setFloat('envGroundOn', res.relief ? 1 : 0);
  mat.setVector3('envSun', new Vector3(res.relief?.sun[0] ?? 0, res.relief?.sun[1] ?? 0, res.relief?.sun[2] ?? 1));
  // sampler2D macro must be bound even when disabled; reuse the slot table (a valid 2D texture) as the stand-in
  mat.setTexture('macro', res.macro ?? res.slotInfo);
  // Every sampler the look chunks declare gets a stand-in 2D texture now. A sampler2D nobody has set reads unit 0, where `terrain` (a sampler2DArray) is bound, and the draw then fails with
  // "Two textures of different types use the same sampler location" until the shadow, cloud and light-map binders run (not at all at Low and Medium, or with `?look=-shadows`, `-clouds`).
  const stand = whiteTexture(scene);
  for (const name of chunks.samplers) mat.setTexture(name, stand);
  if (season !== null) {
    mat.setTexture('seasonMask', season.mask);
    mat.setVector2('seasonWorld', new Vector2(season.world[0], season.world[1]));
    mat.setVector3('seasonLevels', new Vector3(season.levels[0], season.levels[1], season.levels[2]));
  }
  mat.setFloat('macroEnabled', res.macro ? 1 : 0);
  mat.setFloat('layerCount', res.layerCount);
  mat.setVector2('borderCells', new Vector2(res.border, res.border));
  mat.setVector2('cellCount', new Vector2(res.cellCount[0], res.cellCount[1]));
  look?.registerMaterial(mat);
  return mat;
}
