// Owner: P0 fixes the structure; the bodies belong to two packages, one exported function each (docs/plans/milestone-look.md 5.3, 5.4 and 11.1):
//   lookShadowChunk()    WP-B: the shadow-map term (LOOK_SHADOW)
//   lookCloudChunk()     WP-C: the scrolling cloud shadow map (LOOK_CLOUD)
//   lookLightmapChunk()  WP-C: the noise light map that breaks up tiling (LOOK_LIGHTMAP)
// terrainMaterial.ts splices the three into the terrain fragment shader and calls the hooks in this order after the vertex light and the macro texture:
//
//     col *= lookPulseLight(vColor, vWorld);   // the vertex light with the light pulses added (dynamic lights), replaces `col *= vColor`
//     col = lookLightmap(col, vGrid);     // multiplicative noise, breaks up tiling
//     col = lookCloud(col, vWorld.xy);    // cloud shadows sliding over the ground, off at night
//     col = lookShadow(col, vWorld);      // the shadow-map term
//     col = lookBake(col, vWorld);        // the baked prop shadows of the 2050 environment look proof (identity unless that proof is on)
//
// Each chunk is GLSL ES 3.00 that declares what it needs (uniforms, samplers) and defines its function. P0's bodies are the identity, so the terrain is drawn exactly as before.
// A chunk lists the names of the uniforms and samplers it declares so the material registers them; a package binds their values through `WorldLookUniforms.addBinder`
// (look/worldLook.ts), which also reaches the road material. Roads use the same three functions (B's road layer splices the same chunks).
//
// The shared uniforms every chunk may read (declared once by terrainMaterial, set by `WorldLookUniforms`): `lookTime` (seconds), `lookCloudOn`, `lookCloudOffset`, `lookLightMapOn`, `lookShadowOn`.
// Two other varyings are available: `vGrid` (cell coordinates) and `vWorld` (the mesh-space position, sim units: x, y ground, z up).

import { MAX_GROUND_PULSES } from './pulseLight';

export interface TerrainChunk {
  /** GLSL: declarations and the function. */
  glsl: string;
  /** Names of the `uniform`s the chunk declares (beyond the shared ones). */
  uniforms: readonly string[];
  /** Names of the `sampler2D`s the chunk declares. */
  samplers: readonly string[];
}

/**
 * WP-B: `vec3 lookShadow(vec3 col, vec3 world)` returns `col` darkened where the sun's shadow map says the point is in shadow (docs/plans/milestone-look.md 5.3, decision L-S2).
 * `world` is the mesh-space position (sim x, y, z up); the map root turns it into the scene's (x, z, -y), which is what the light's matrix takes. The map is the one Babylon's
 * `ShadowGenerator` renders (`apps/game/src/render/shadows.ts` binds its matrix, depth range and texture each frame through `WorldLookUniforms.addBinder`): a texel holds the depth metric
 * `(clip z + minZ) / (minZ + maxZ)` of the nearest caster, float where the device renders to float and packed RGBA8 where it does not. A 3 x 3 percentage-closer filter softens the edge.
 * `lookShadowColor.rgb` is the map's shadow tint and `.a` how dark it goes; `lookShadowParams.x` is the receiver bias. Off (`lookShadowOn` 0) the term is the identity.
 */
export function lookShadowChunk(): TerrainChunk {
  return {
    glsl: `uniform mat4 lookShadowMatrix;
uniform vec4 lookShadowDepth;
uniform vec4 lookShadowColor;
uniform vec4 lookShadowParams;
uniform sampler2D lookShadowMap;
float lookShadowDepthAt(vec2 uv) {
  vec4 t = textureLod(lookShadowMap, uv, 0.0);
  if (lookShadowDepth.w > 0.5) return dot(t, vec4(1.0 / (255.0 * 255.0 * 255.0), 1.0 / (255.0 * 255.0), 1.0 / 255.0, 1.0));
  return t.r;
}
vec3 lookShadow(vec3 col, vec3 world) {
  if (lookShadowOn < 0.5) return col;
  vec4 pl = lookShadowMatrix * vec4(world.x, world.z, -world.y, 1.0);
  vec3 clip = pl.xyz / pl.w;
  vec2 uv = clip.xy * 0.5 + 0.5;
  if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return col;
  float depth = clamp((pl.z + lookShadowDepth.x) / lookShadowDepth.y, 0.0, 1.0) - lookShadowParams.x;
  float lit = 0.0;
  for (int i = -1; i <= 1; i++) {
    for (int j = -1; j <= 1; j++) {
      lit += depth > lookShadowDepthAt(uv + vec2(float(i), float(j)) * lookShadowDepth.z) ? 0.0 : 1.0;
    }
  }
  lit /= 9.0;
  return mix(col, col * lookShadowColor.rgb, (1.0 - lit) * lookShadowColor.a);
}`,
    uniforms: ['lookShadowMatrix', 'lookShadowDepth', 'lookShadowColor', 'lookShadowParams'],
    samplers: ['lookShadowMap'],
  };
}

/**
 * WP-C: `vec3 lookCloud(vec3 col, vec2 groundXY)` returns `col` modulated by the scrolling cloud map when `lookCloudOn` is set.
 * EA maps `TSCloudMed.tga` by world position: u, v = (x, y) / (63 * MAP_XY_FACTOR / 2) = (x, y) / 315, plus an offset that slides at (-0.02, -0.03) per second
 * (`CloudMapTerrainTextureClass`, `TerrainShader2Stage::updateNoise1`); the result multiplies the lit terrain (a plain 1x modulation).
 */
export function lookCloudChunk(): TerrainChunk {
  return {
    glsl: `uniform sampler2D lookCloudTex;
vec3 lookCloud(vec3 col, vec2 groundXY) {
  if (lookCloudOn < 0.5) return col;
  // lookCloudTame (the 2050 environment look proof): 0 is EA's cloud map as it was; 1 spreads it over 2.4 times the ground and lets 30 percent of its contrast through, so it stops reading as dirt
  vec3 c = texture(lookCloudTex, groundXY / (315.0 * mix(1.0, 2.4, lookCloudTame)) + lookCloudOffset).rgb;
  return col * mix(c, vec3(1.0), 0.7 * lookCloudTame);
}`,
    uniforms: [], samplers: ['lookCloudTex'],
  };
}

/**
 * WP-C: `vec3 lookLightmap(vec3 col, vec2 grid)`. EA's third terrain stage, the "light map", IS the map's macro texture (`BaseHeightMap.cpp` 634: `LightMapTerrainTextureClass(m_macroTextureName)`,
 * default `TSNoiseUrb.tga`, 1 texel per 31.5 cells) and the terrain material already multiplies it just before this hook, so the hook stays the identity. What `useLightMap` switches is the
 * macro term itself: the light map subsystem (`clouds.ts`) sets the terrain material's `macroEnabled` through a world-uniform binder.
 */
export function lookLightmapChunk(): TerrainChunk {
  return { glsl: 'vec3 lookLightmap(vec3 col, vec2 grid) { return col; }', uniforms: [], samplers: [] };
}

/**
 * `vec3 lookPulseLight(vec3 base, vec3 world)`: the vertex light `base` with EA's dynamic lights (the FX lists' light pulses) added, clamped to 0..1 (`pulseLight.ts` is its TypeScript twin and
 * carries the references: `HeightMapRenderObjClass::doTheDynamicLight`, `W3DRoadBuffer::loadLit4PtSection`). The terrain and the roads multiply their texture by the result. With no pulse it is `base`.
 * `lookPulseA[i]` = (x, y, z, inner radius) of a pulse in sim units, `lookPulseB[i]` = (r, g, b, far range) with the colour and the range already scaled by the pulse's strength;
 * `lookPulseCount` of them are live (`lightPulses.ts` binds them each frame).
 */
export function lookPulseChunk(): TerrainChunk {
  return {
    glsl: `uniform vec4 lookPulseA[${MAX_GROUND_PULSES}];
uniform vec4 lookPulseB[${MAX_GROUND_PULSES}];
uniform float lookPulseCount;
vec3 lookPulseLight(vec3 base, vec3 world) {
  if (lookPulseCount < 0.5) return base;
  vec3 light = base;
  for (int i = 0; i < ${MAX_GROUND_PULSES}; i++) {
    if (float(i) >= lookPulseCount) break;
    vec3 d = world - lookPulseA[i].xyz;
    float dist = length(d);
    float inner = lookPulseA[i].w;
    float range = lookPulseB[i].w;
    if (dist >= range || inner < 0.1 || dist < 0.001) continue;
    float factor = clamp(1.0 - (dist - inner) / (range - inner), 0.0, 1.0);
    float shade = clamp(clamp(-d.z / dist, 0.0, 1.0) * factor, 0.0, 1.0);
    light += (shade + factor) * lookPulseB[i].rgb;
  }
  return clamp(light, 0.0, 1.0);
}`,
    uniforms: ['lookPulseA', 'lookPulseB', 'lookPulseCount'], samplers: [],
  };
}

/**
 * `vec3 lookBake(vec3 col, vec3 world)`: the baked ground shadows of the 2050 environment look proof (apps/game/src/render/envShadowMask.ts). One byte per texel of a whole-map mask, 255 where a
 * prop's shadow falls; `lookBakeMap` = (1 / extent, origin x, origin y, on) in sim units, `lookBakeColor` = tint rgb and darkness. Off (`lookBakeMap.w` 0, the value of an unset uniform) it is the
 * identity, so no other game's frame changes.
 */
export function lookBakeChunk(): TerrainChunk {
  return {
    glsl: `uniform sampler2D lookBakeMask;
uniform vec4 lookBakeMap;
uniform vec4 lookBakeColor;
vec3 lookBake(vec3 col, vec3 world) {
  if (lookBakeMap.w < 0.5) return col;
  vec2 uv = (world.xy - lookBakeMap.yz) * lookBakeMap.x;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return col;
  float s = texture(lookBakeMask, uv).r;
  return mix(col, col * lookBakeColor.rgb, s * lookBakeColor.a);
}`,
    uniforms: ['lookBakeMap', 'lookBakeColor'], samplers: ['lookBakeMask'],
  };
}

/** The shared uniforms, declared once at the top of the fragment shader. The names are fixed by P0. */
export const LOOK_SHARED_UNIFORMS_GLSL = `uniform float lookTime;
uniform float lookCloudOn;
uniform vec2 lookCloudOffset;
uniform float lookLightMapOn;
uniform float lookShadowOn;
uniform float lookCloudTame;`;
export const LOOK_SHARED_UNIFORM_NAMES = ['lookTime', 'lookCloudOn', 'lookCloudOffset', 'lookLightMapOn', 'lookShadowOn', 'lookCloudTame'] as const;

export interface TerrainChunks { shadow: TerrainChunk; cloud: TerrainChunk; lightmap: TerrainChunk; pulse: TerrainChunk; bake: TerrainChunk }
export function terrainChunks(): TerrainChunks {
  return { shadow: lookShadowChunk(), cloud: lookCloudChunk(), lightmap: lookLightmapChunk(), pulse: lookPulseChunk(), bake: lookBakeChunk() };
}

/** The chunks' GLSL in the order the shader declares them, the three uniform lists joined. */
export function spliceChunks(chunks: TerrainChunks): { glsl: string; uniforms: string[]; samplers: string[] } {
  const parts = [chunks.pulse, chunks.lightmap, chunks.cloud, chunks.shadow, chunks.bake];
  return { glsl: parts.map((c) => c.glsl).join('\n'), uniforms: parts.flatMap((c) => [...c.uniforms]), samplers: parts.flatMap((c) => [...c.samplers]) };
}
