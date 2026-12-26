// The shroud renderer (Milestone 6 plan 7.4 item 2). One post-process pass multiplies the finished image by the viewer's shroud texture (one R8 texel per
// partition cell, linear filtering): 1 where the viewer sees, the fog level where it remembers, 0 in the dark. The world position of each pixel comes from a
// depth pass over the terrain only (cheap: patch meshes, one draw each), so terrain, water and everything standing on it are darkened by one rule, with no
// shader patched per material. An object taller than its footprint reads the terrain depth behind it, so a fog edge can sit up to a few cells from the tall
// object's true cell; the sim, not this picture, decides who sees what.
// Deviation from the plan's wording ("multiplied into the terrain, water and object shaders"): same result, one place.
import { fitTargetToRender } from './viewport';
import { readCaps } from './graphicsRecovery';
import type { GpuCaps, RecoveryTarget } from './graphicsRecovery';
import { Constants, Effect, PostProcess, RawTexture, Texture, Vector3, type Camera, type DepthRenderer, type Engine, type Scene } from '@babylonjs/core';
import type { ShroudGrid } from '@threat-command/sim';
import type { Atmosphere } from '@threat-command/client/look/atmosphere';
import type { LitStrength } from '@threat-command/client/look/envLook';
import { POST_TUNING, type PostPlan } from '@threat-command/client/look/postLook';
import { ContactDepth } from './contactDepth';
import { BLOOM_SCALE, BLOOM_SPREAD, POST_BLUR_FRAGMENT, POST_COMPOSITE_GLSL, POST_EXTRACT_FRAGMENT } from './postShaders';
import { rgba, shroudBytes, shroudMapping } from '@threat-command/client/render/shroudTexture';
import { MAX_DRAWN_SHIELDS, shieldKey, shieldUniforms, type ShieldMark } from '@threat-command/client/render/shieldLook';
import { DOME_OPACITY, DOME_SEE_THROUGH, shieldTints } from './shieldStyle';

const SHADER = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform sampler2D depthSampler;
uniform sampler2D shroudSampler;
uniform vec3 camPos;
uniform vec3 camRight;
uniform vec3 camUp;
uniform vec3 camFwd;
uniform vec2 tanFov;
uniform vec4 shroudMap;
uniform float enabled;
uniform float debugMode;
uniform vec4 litParams; // the lit map (2050 environment look proof): x unexplored level, y remembered level, z desaturation of the unexplored, w the fog byte as a fraction
uniform float litOn;
uniform vec3 depthEncoding; // x: 1 when the depth map holds packed non-linear depth (no float render target on this context), y: near, z: far
// the 2050 open map (docs/plans/base-shield.md): nothing is dark; an obscured cell (the grid's fogged byte) is drawn under its owner's energy dome instead
uniform float openOn;
uniform vec2 openMix; // x unused, y time in seconds (held still for reduced motion)
uniform vec2 screenSize; // the pass's render size in pixels
uniform vec4 shields[${MAX_DRAWN_SHIELDS}]; // centre x, y and radius in world units, kind (0 an enemy's, 1 an enemy's the viewer's side has cleared, 2 one's own or an ally's)
uniform float shieldCount;
uniform vec4 shieldTint[${MAX_DRAWN_SHIELDS}]; // the owner's colour per shield, same order as shields
uniform vec3 domeParams; // x the grid's cell size in world units, y how much of the ground shows through a dome, z how much of the frame the dome's surface covers (render/shieldStyle.ts)
uniform vec2 depthSize; // the depth map's size in texels
// the 2050 atmosphere (look/atmosphere.ts): exponential height fog integrated along the view ray, on the finished colour of every branch below
uniform float fogOn;
uniform vec4 fogShape; // x density at the base height, y falloff per unit of height, z base height, w the distance the fog starts at
uniform vec4 fogTint; // rgb haze colour, w the most of it that replaces the picture
// the share of the haze at the ground point wp, z along the view direction from the camera (the TypeScript mirror is fogAmount in look/atmosphere.ts)
float fogAmount(vec3 wp) {
  vec3 d = wp - camPos;
  float dist = length(d);
  float span = dist - fogShape.w;
  if (span <= 0.0) return 0.0;
  float dy = d.y / dist;
  float ys = camPos.y + fogShape.w * dy;
  float e0 = exp(clamp(-fogShape.y * (ys - fogShape.z), -60.0, 60.0));
  float k = fogShape.y * dy;
  float tau = abs(k * span) < 0.001 ? fogShape.x * e0 * span : fogShape.x * e0 * (1.0 - exp(clamp(-k * span, -60.0, 60.0))) / k;
  return min(1.0 - exp(-max(tau, 0.0)), fogTint.w);
}
vec3 withFog(vec3 c, vec3 wp) {
  if (fogOn < 0.5) return c;
  return mix(c, fogTint.rgb, fogAmount(wp));
}
float gShroud = 1.0; // how clear the ground under the pixel is, 0 dark or under a dome to 1 clear: the post stack scales its bloom by it
float viewDepth(vec4 d) {
  if (depthEncoding.x < 0.5) return abs(d.r);
  // the depth pass wrote gl_FragCoord.z packed into RGBA8; undo the packing, then the perspective projection (GL depth range 0..1)
  float fc = dot(d, vec4(1.0 / (255.0 * 255.0 * 255.0), 1.0 / (255.0 * 255.0), 1.0 / 255.0, 1.0));
  if (fc > 0.9999) return 0.0; // the clear colour: no terrain here
  float n = depthEncoding.y;
  float f = depthEncoding.z;
  return 2.0 * f * n / ((f + n) - (2.0 * fc - 1.0) * (f - n));
}
// ---- the base shield as an energy dome (render/shieldStyle.ts; solar.io, 2026-12-12). It reads 12 texels of the frame (the frost it replaced read 16) and one more of the grid near a rim.
// the frame's colour at a ground point (world x, height, sim y), through the camera: the pass's own ray construction run backwards
vec3 shFrameAt(vec2 g, float h) {
  vec3 d = vec3(g.x, h, -g.y) - camPos;
  float z = max(dot(d, camFwd), 0.01);
  vec2 suv = vec2(dot(d, camRight) / (z * tanFov.x), dot(d, camUp) / (z * tanFov.y)) * 0.5 + 0.5;
  return texture2D(textureSampler, clamp(suv, vec2(0.001), vec2(0.999))).rgb;
}
// one node of the lattice below: the frame at three points round it, a third of the spacing out, so a node is a patch of ground, not a point a unit can hit or miss
vec3 shNode(vec2 n, float h, float s) {
  float r = 0.33 * s;
  return (shFrameAt(n + vec2(0.0, r), h) + shFrameAt(n + vec2(0.866, -0.5) * r, h) + shFrameAt(n + vec2(-0.866, -0.5) * r, h)) / 3.0;
}
// the ground's colour read on a coarse world lattice (spacing s) and blended between its four nodes: a smooth low-pass of the picture, fixed to the ground, 12 texels
vec3 shLattice(vec2 sim, float h, float s) {
  vec2 q = sim / s - 0.5;
  vec2 i = floor(q);
  vec2 f = fract(q);
  f = f * f * (3.0 - 2.0 * f);
  vec3 a = shNode((i + 0.5) * s, h, s);
  vec3 b = shNode((i + vec2(1.5, 0.5)) * s, h, s);
  vec3 c = shNode((i + vec2(0.5, 1.5)) * s, h, s);
  vec3 e = shNode((i + 1.5) * s, h, s);
  return mix(mix(a, b, f.x), mix(c, e, f.x), f.y);
}
// a hex lattice of unit size: xy the point from its cell's centre, zw the centre
vec4 shHex(vec2 p) {
  vec2 s = vec2(1.0, 1.7320508);
  vec4 hc = floor(vec4(p, p - vec2(0.5, 0.8660254)) / s.xyxy) + 0.5;
  vec4 h = vec4(p - hc.xy * s, p - (hc.zw + 0.5) * s);
  return dot(h.xy, h.xy) < dot(h.zw, h.zw) ? vec4(h.xy, hc.xy * s) : vec4(h.zw, (hc.zw + 0.5) * s);
}
float shHexEdge(vec2 h) { h = abs(h); return 0.5 - max(dot(h, vec2(0.5, 0.8660254)), h.x); }
// the obscured ground (ob from the grid, 0..1) under an enemy's dome; wpp is the ground per pixel, h the ground's height
vec3 shieldDome(vec3 col, vec2 sim, float h, float ob, float wpp) {
  float cell = max(domeParams.x, 1.0);
  float seeThrough = domeParams.y;
  float t = openMix.y;
  // the enemy shield whose rim is nearest (signed: negative inside)
  float sd = 1e9;
  vec2 cen = vec2(0.0);
  float rad = 0.0;
  vec3 tint = vec3(0.7);
  for (int i = 0; i < ${MAX_DRAWN_SHIELDS}; i++) {
    if (float(i) >= shieldCount) break;
    vec4 s = shields[i];
    if (s.w > 0.5) continue;
    float e = length(sim - s.xy) - s.z;
    if (e < sd) { sd = e; cen = s.xy; rad = s.z; tint = shieldTint[i].rgb; }
  }
  bool listed = shieldCount < ${MAX_DRAWN_SHIELDS}.0;
  if (ob < 0.002 && (!listed || sd > 2.0 * cell)) return col;
  // the outer edge is the circle, not the cells' steps: in the outermost band the ground takes the grid's state one and a quarter cells in (radially), which lies in a covered
  // cell whatever the angle. A hole that reaches the rim cuts the band too, so it still reads as an opening
  float obE = ob;
  float rimGate = 0.0;
  float aa = wpp * 0.8;
  float inside = 1.0;
  if (listed) {
    inside = 1.0 - smoothstep(-aa, aa, sd);
    if (sd > -1.25 * cell && rad > 1.5 * cell) {
      vec2 dir = (sim - cen) / max(length(sim - cen), 0.001);
      vec2 uIn = (cen + dir * (rad - 1.25 * cell) - shroudMap.zw) * shroudMap.xy;
      float mIn = texture2D(shroudSampler, uIn).r;
      rimGate = smoothstep(0.15, 0.6, clamp((1.0 - mIn) / max(1.0 - litParams.w, 0.001), 0.0, 1.0));
      obE = rimGate;
    }
  }
  float fill = obE * inside;
  // lines: the rim on the circle (only where the ground just inside is obscured) and a hole's edge on the grid's half-way contour (ob's slope is about 1 / (0.3 cell) there)
  float rimW = 0.9 * wpp;
  float rim = (1.0 - smoothstep(rimW, rimW + aa, abs(sd))) * rimGate * (listed ? 1.0 : 0.0);
  float hw = 0.9 * wpp / (0.3 * cell);
  float holeLine = (1.0 - smoothstep(hw, hw + 0.8 * wpp / (0.3 * cell), abs(obE - 0.5))) * inside * step(0.002, ob + rimGate);
  // what shows through: the ground low-passed on a lattice fixed to it (a unit is a smudge that moves, a building a soft blob), partly greyed and its contrast cut round a dark
  // grey. seeThrough (0..1) is the one control: from 0 (a 40-unit lattice, 40% grey, contrast 0.8, the ground 90% over the glass) to 1 (24 units, 10% grey, full contrast, 97%)
  vec3 g = shLattice(sim, h, mix(40.0, 24.0, seeThrough));
  float gl = dot(g, vec3(0.299, 0.587, 0.114));
  vec3 seen = mix(vec3(0.26), mix(vec3(gl), g, mix(0.6, 0.9, seeThrough)), mix(0.8, 1.0, seeThrough));
  vec3 lit = mix(tint, vec3(1.0), 0.5);
  float rr = listed && rad > 0.0 ? clamp(length(sim - cen) / rad, 0.0, 1.0) : 0.5;
  float fres = rr * rr * rr; // the dome turns away towards the rim: more glass, less ground
  vec3 tintSoft = mix(vec3(dot(tint, vec3(0.299, 0.587, 0.114))), tint, 0.7);
  vec3 glass = tintSoft * (0.16 + 0.22 * fres) + vec3(0.06);
  vec3 dome = mix(glass, mix(seen, seen * tintSoft * 1.8, mix(0.15, 0.06, seeThrough)), mix(0.9, 0.97, seeThrough) * (1.0 - mix(0.5, 0.3, seeThrough) * fres));
  float hexSize = 30.0;
  vec4 hx = shHex(sim / hexSize);
  float edgeW = shHexEdge(hx.xy) * hexSize;
  float hexVis = smoothstep(5.0, 11.0, hexSize / wpp); // the grid fades out before it gets too fine to draw
  float hexLine = (1.0 - smoothstep(0.5 * wpp, 1.4 * wpp, edgeW)) * hexVis;
  float wave = 1.0 - smoothstep(0.0, 0.1, abs(fract(rr * 0.7 - t * 0.07) - 0.5) - 0.4); // a slow ring of light running outwards
  dome += lit * hexLine * (0.05 + 0.16 * fres + 0.08 * wave);
  vec2 hl = listed && rad > 0.0 ? (sim - cen) / rad - vec2(-0.38, 0.3) : vec2(9.0);
  dome += lit * 0.07 * exp(-dot(hl, hl) * 5.0); // a soft highlight up and to the left gives it volume
  vec3 c = mix(col, dome, fill * domeParams.z); // the surface is see-through, the rim and a hole's edge below are drawn at full strength
  c = mix(c, lit, 0.7 * holeLine);
  float glow = listed ? exp(-max(sd, 0.0) / max(5.0 * wpp, 6.0)) * step(0.0, sd) * rimGate : 0.0;
  c += tint * 0.2 * glow;
  c = mix(c, mix(lit, vec3(1.0), 0.35), 0.9 * rim);
  return c;
}
void main(void) {
  vec4 col = texture2D(textureSampler, vUV);
  float z = viewDepth(texture2D(depthSampler, vUV));
  // no terrain under the pixel (sky or void): the sky's own colour, no fog
  if (z < 0.01 || z > 60000.0) { gl_FragColor = col; return; }
  vec2 ndc = vUV * 2.0 - 1.0;
  vec3 wp = camPos + (camFwd + camRight * (ndc.x * tanFov.x) + camUp * (ndc.y * tanFov.y)) * z;
  // the shroud off (a sandbox without fog, the end screen's revealed map): the picture is untouched but for the haze
  if (enabled < 0.5) { gl_FragColor = vec4(withFog(col.rgb, wp), col.a); return; }
  vec2 sim = vec2(wp.x, -wp.z);
  if (debugMode > 0.5 && debugMode < 1.5) { gl_FragColor = vec4(fract(sim.x / 400.0), fract(sim.y / 400.0), 0.0, 1.0); return; }
  if (debugMode > 1.5 && debugMode < 2.5) { gl_FragColor = vec4(fract(z / 1000.0), fract(z / 100.0), 0.0, 1.0); return; }
  vec2 uv = (sim - shroudMap.zw) * shroudMap.xy;
  float m = 0.0;
  if (uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0) m = texture2D(shroudSampler, uv).r;
  gShroud = m;
  if (debugMode > 3.5) { gl_FragColor = vec4(texture2D(shroudSampler, vec2(0.5, 0.5)).r, texture2D(shroudSampler, vUV).r, texture2D(depthSampler, vUV).r / 5000.0, 1.0); return; }
  if (debugMode > 2.5) { gl_FragColor = vec4(m, uv, 1.0); return; }
  if (openOn > 0.5) {
    // the ground under the pixel from the four depth texels round it (perspective-correct: 1/z is what is linear across the screen). The depth map is half the render size and read
    // nearest, so one texel's depth spans many ground units where the view grazes the ground: a rim drawn from it broke into dashes along the far side of a shield
    vec2 dp = vUV * depthSize - 0.5;
    vec2 df = fract(dp);
    vec2 d0 = (floor(dp) + 0.5) / depthSize;
    vec2 dx = vec2(1.0 / depthSize.x, 0.0);
    vec2 dy = vec2(0.0, 1.0 / depthSize.y);
    float z00 = viewDepth(texture2D(depthSampler, d0));
    float z10 = viewDepth(texture2D(depthSampler, d0 + dx));
    float z01 = viewDepth(texture2D(depthSampler, d0 + dy));
    float z11 = viewDepth(texture2D(depthSampler, d0 + dx + dy));
    if (min(min(z00, z10), min(z01, z11)) > 0.01 && max(max(z00, z10), max(z01, z11)) < 60000.0) {
      z = 1.0 / mix(mix(1.0 / z00, 1.0 / z10, df.x), mix(1.0 / z01, 1.0 / z11, df.x), df.y);
      wp = camPos + (camFwd + camRight * (ndc.x * tanFov.x) + camUp * (ndc.y * tanFov.y)) * z;
      sim = vec2(wp.x, -wp.z);
      uv = (sim - shroudMap.zw) * shroudMap.xy;
      if (uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0) m = texture2D(shroudSampler, uv).r;
    }
    // 1 where the cell is obscured (the fog byte), 0 where it is clear; the linear filter softens a hole's edge over a cell
    float inGrid = step(0.0, uv.x) * step(0.0, uv.y) * step(uv.x, 1.0) * step(uv.y, 1.0); // off the grid nothing is obscured
    float ob = inGrid * clamp((1.0 - m) / max(1.0 - litParams.w, 0.001), 0.0, 1.0);
    // the linear filter puts a cell's edge at one half: pushed up, a hole's edge is soft over a third of a cell rather than a whole one
    ob = smoothstep(0.15, 0.6, ob);
    gShroud = 1.0 - ob;
    // the dome: the circle and its rim from the shield list, the holes from the grid. wpp is the ground per pixel across the ray at this depth (the ray's length times one pixel's angle)
    vec3 ray = camFwd + camRight * (ndc.x * tanFov.x) + camUp * (ndc.y * tanFov.y);
    float wpp = max(z * length(ray) * 2.0 * tanFov.y / max(screenSize.y, 1.0), 0.001);
    gl_FragColor = vec4(withFog(shieldDome(col.rgb, sim, wp.y, ob, wpp), wp), col.a);
    return;
  }
  if (litOn > 0.5) {
    // the unexplored ground is drawn darker and desaturated instead of black, the remembered ground between that and full light; what stands on it is the sim's to show, not this picture's
    float fv = max(litParams.w, 0.001);
    float t0 = clamp(m / fv, 0.0, 1.0);
    float t1 = clamp((m - fv) / max(1.0 - fv, 0.001), 0.0, 1.0);
    float level = mix(mix(litParams.x, litParams.y, t0), 1.0, t1);
    gShroud = clamp((level - litParams.x) / max(1.0 - litParams.x, 0.001), 0.0, 1.0);
    float grey = dot(col.rgb, vec3(0.299, 0.587, 0.114));
    float desat = (litParams.z * (1.0 - t0) + 0.25 * litParams.z * t0) * (1.0 - t1);
    gl_FragColor = vec4(withFog(mix(col.rgb, vec3(grey), desat) * level, wp), col.a);
    return;
  }
  gl_FragColor = vec4(withFog(col.rgb * m, wp), col.a);
}
`;

/** The shroud shader with the 2050 post stack's composite after it: `main` becomes `shroudMain` and the composite's own `main` calls it. */
export const POST_SHADER = SHADER.replace('void main(void) {', 'vec4 gOut = vec4(0.0);\nvoid shroudMain(void) {').replace(/gl_FragColor/g, 'gOut') + POST_COMPOSITE_GLSL;

const BASE_UNIFORMS = ['camPos', 'camRight', 'camUp', 'camFwd', 'tanFov', 'shroudMap', 'enabled', 'debugMode', 'litParams', 'litOn', 'depthEncoding', 'openOn', 'openMix', 'screenSize', 'shields', 'shieldCount', 'shieldTint', 'domeParams', 'depthSize', 'fogOn', 'fogShape', 'fogTint'];
const POST_UNIFORMS = ['postSharp', 'postFlags', 'postMix', 'postAo', 'postContact', 'contactFade', 'bloomStrength', 'gradeA', 'gradeB', 'gradeGamma', 'gradeShadow', 'gradeHigh', 'postSize'];

/**
 * The depth map is a fraction of the render size: the shader only needs the ground position under a pixel to look up a fog cell, which is many pixels wide, so at the screen's pixel
 * density (the 4548 x 2598 of a Retina window) a full-size 32-bit depth map and its depth buffer were about 95 MB of GPU memory for nothing. Half the width and height is a quarter
 * of that and moves a fog edge by under a pixel.
 */
export const DEPTH_SCALE = 0.5;

/**
 * The shader's `viewDepth` for a packed depth map, in TypeScript so its arithmetic is tested against Babylon's own projection matrix (`shroudDepth.test.ts`): the depth pass wrote
 * `gl_FragCoord.z` (the GL depth range 0..1 of a perspective projection with near `n` and far `f`); this is the distance along the view direction it came from.
 */
export function packedDepthToViewDistance(fragCoordZ: number, n: number, f: number): number {
  return (2 * f * n) / ((f + n) - (2 * fragCoordZ - 1) * (f - n));
}

export class ShroudLayer implements RecoveryTarget {
  readonly name = 'shroud';
  private depth!: DepthRenderer;
  private post!: PostProcess;
  /** The camera's post-processes in order: the final shroud pass alone, or bloom's extract and two blurs and then the shroud pass. */
  private chain: PostProcess[] = [];
  /** The 2050 post stack (null: the shroud pass is exactly what it was). */
  private plan: PostPlan | null = null;
  /** The depth map of everything standing, while the contact shading is on (null otherwise: no pass, no memory). */
  private contact: ContactDepth | null = null;
  /** What `chain` was built for: 0 no stack, 1 the stack in the shroud pass alone, 2 the stack with bloom. */
  private chainKey = 0;
  /** A 1x1 black texture bound on the bloom sampler whenever there is no bloom, so the sampler is never left on a dead or missing texture. */
  private standIn: RawTexture | null = null;
  private samples = 1;
  private tex: RawTexture | null = null;
  /** The last grid's bytes, kept to upload again into a new texture after the graphics were rebuilt. */
  private bytes: Uint8Array | null = null;
  private dims = { x: 0, y: 0 };
  private map: [number, number, number, number] = [1, 1, 0, 0];
  private on = false;
  private terrainCount = -1;
  /** True when this context cannot render to a float target: the depth map holds packed non-linear depth in RGBA8 and the shader decodes it. */
  packedDepth = false;
  /** How many times the GPU objects were built (1 at the start, one more per graphics recovery); QA and tests. */
  builds = 0;
  /** QA: 1 paints the reconstructed world position as colour, 2 the depth; 0 is the normal picture. */
  debugMode = 0;
  private resizeSub: unknown = null;
  /** The lit map of the 2050 environment look proof (`?envlook=proof`): the light level of ground nobody has seen and of remembered ground. Null: the unexplored ground is black, as it always was. */
  private lit: LitStrength | null = null;
  /** The remembered ground's multiplier byte as a fraction (`update`'s fogLevel / 255): where the shroud texture's value says "remembered". */
  private fogFraction = 127 / 255;
  /** The 2050 open map (docs/plans/base-shield.md): the rim uniforms of the standing shields, or null on a map with the fog of war (the picture is then exactly as it always was). */
  private open: { data: Float32Array; tints: Float32Array; count: number; cellSize: number; key: string } | null = null;
  /** How much of the ground shows through an enemy's dome, 0..1 (render/shieldStyle.ts); QA sets it in place to compare strengths. */
  domeSeeThrough = DOME_SEE_THROUGH;
  domeOpacity = DOME_OPACITY;
  /** The 2050 atmosphere's fog (`?atmos=`), or null: no fog, and the picture is exactly as it always was. Plain numbers kept here, set as uniforms at every apply, so a rebuilt pass has them again. */
  private fog: Atmosphere['fog'] | null = null;
  private motionQuery: MediaQueryList | null = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  constructor(private readonly scene: Scene, private readonly camera: Camera, private readonly engine: Engine) {
    Effect.ShadersStore['shroudFragmentShader'] = SHADER;
    Effect.ShadersStore['shroudPostFragmentShader'] = POST_SHADER;
    Effect.ShadersStore['postExtractFragmentShader'] = POST_EXTRACT_FRAGMENT;
    Effect.ShadersStore['postBlurFragmentShader'] = POST_BLUR_FRAGMENT;
    this.build(readCaps(engine));
  }

  /**
   * The depth pass and the post-process. Called at the start and again after a context loss: both own render targets whose type was chosen against the capabilities of the context
   * they were made on, and a post-process that was rebuilt against a dead context stays black. `rebuild` is this again, from the layer's own state (the grid bytes, the map, the switch).
   */
  private build(caps: GpuCaps): void {
    const engine = this.engine;
    this.builds++;
    this.packedDepth = !caps.floatRender && !caps.halfFloatRender;
    this.terrainCount = -1;
    if (this.packedDepth) {
      // non-linear depth (gl_FragCoord.z), packed into RGBA8 by Babylon's depth renderer (the type it picks when nothing can render to a float)
      this.depth = this.scene.enableDepthRenderer(this.camera, true, false, Texture.NEAREST_SAMPLINGMODE, false);
    } else {
      // camera-space Z in floats (32-bit where the context can, else 16): the distance along the view direction, which the shader walks along the pixel's ray
      this.depth = this.scene.enableDepthRenderer(this.camera, false, true, Texture.NEAREST_SAMPLINGMODE, true);
    }
    this.depth.useOnlyInActiveCamera = true;
    this.depth.getDepthMap().renderList = [];
    // Babylon sizes the depth map once, from the render size when it was made, and never again: after a window resize it kept the old size and aspect, the depth pass drew with that aspect
    // while the shader below rebuilds positions with the new one, and the fog was applied to the wrong ground. It follows the engine's render size from here on.
    this.fitDepthMap(engine);
    this.resizeSub = engine.onResizeObservable.add(() => this.fitDepthMap(engine));
    this.buildChain();
    this.syncContact();
  }

  /**
   * The camera's post-processes for the current plan. No stack: the shroud pass alone, as it always was. The stack: the same pass with the composite in its shader, and with bloom three small
   * passes before it (extract and two blurs, a quarter of the size each way), so the scene is still the camera's one full-size target. Bloom's blurred light is what the shroud pass takes as its
   * own input, the scene it reads from the first pass's input.
   */
  private buildChain(): void {
    const engine = this.engine;
    const plan = this.plan;
    this.chainKey = plan === null ? 0 : plan.bloom ? 2 : 1;
    const bloom = this.chainKey === 2;
    if (plan !== null && this.standIn === null) this.standIn = RawTexture.CreateRGBATexture(new Uint8Array([0, 0, 0, 255]), 1, 1, this.scene, false, false, Constants.TEXTURE_NEAREST_SAMPLINGMODE);
    const chain: PostProcess[] = [];
    let blurV: PostProcess | null = null;
    if (bloom) {
      const extract = new PostProcess('postExtract', 'postExtract', ['extractParams', 'camPos', 'camRight', 'camUp', 'camFwd', 'tanFov', 'shroudMap', 'litParams', 'litOn', 'openOn', 'enabled', 'depthEncoding'], ['depthSampler', 'shroudSampler'], 1.0, this.camera, Texture.BILINEAR_SAMPLINGMODE, engine, false);
      const blurH = new PostProcess('postBlurH', 'postBlur', ['blurStep'], [], BLOOM_SCALE, this.camera, Texture.BILINEAR_SAMPLINGMODE, engine, false);
      blurV = new PostProcess('postBlurV', 'postBlur', ['blurStep'], [], BLOOM_SCALE, this.camera, Texture.BILINEAR_SAMPLINGMODE, engine, false);
      extract.onApply = (effect: Effect) => {
        effect.setFloat4('extractParams', POST_TUNING.bloom.threshold, POST_TUNING.bloom.knee, 1 / Math.max(1, engine.getRenderWidth()), 1 / Math.max(1, engine.getRenderHeight()));
        this.applyFogUniforms(effect);
      };
      const bh = blurH;
      const bv = blurV;
      blurH.onApply = (effect: Effect) => effect.setFloat2('blurStep', BLOOM_SPREAD / Math.max(1, bh.width), 0);
      blurV.onApply = (effect: Effect) => effect.setFloat2('blurStep', 0, BLOOM_SPREAD / Math.max(1, bv.height));
      chain.push(extract, blurH, blurV);
    }
    const final = new PostProcess('shroud', plan === null ? 'shroud' : 'shroudPost', plan === null ? BASE_UNIFORMS : [...BASE_UNIFORMS, ...POST_UNIFORMS], plan === null ? ['depthSampler', 'shroudSampler'] : ['depthSampler', 'shroudSampler', 'bloomSampler', 'contactSampler'], bloom ? BLOOM_SCALE : 1.0,
      this.camera, Texture.BILINEAR_SAMPLINGMODE, engine, false);
    if (bloom) final.externalTextureSamplerBinding = true; // the scene is the first pass's input, bound below; the pass's own input is the blurred light
    chain.push(final);
    this.chain = chain;
    this.post = final;
    chain[0]!.samples = this.samples;
    const sceneSource = chain[0]!;
    final.onApply = (effect: Effect) => {
      this.refreshRenderList();
      const cam = this.camera as unknown as { position: Vector3; getTarget(): Vector3; fov: number; minZ: number; maxZ: number };
      const pos = cam.position;
      const fwd = cam.getTarget().subtract(pos).normalize();
      const right = Vector3.Cross(fwd, Vector3.Up()).normalize();
      const up = Vector3.Cross(right, fwd).normalize();
      const tanY = Math.tan(cam.fov / 2);
      const aspect = engine.getRenderWidth() / Math.max(1, engine.getRenderHeight());
      effect.setVector3('camPos', pos);
      effect.setVector3('camRight', right);
      effect.setVector3('camUp', up);
      effect.setVector3('camFwd', fwd);
      effect.setFloat2('tanFov', tanY * aspect, tanY);
      effect.setFloat4('shroudMap', this.map[0], this.map[1], this.map[2], this.map[3]);
      effect.setFloat('enabled', this.on && this.tex !== null ? 1 : 0);
      effect.setFloat('debugMode', this.debugMode);
      effect.setFloat('litOn', this.lit !== null ? 1 : 0);
      effect.setFloat4('litParams', this.lit?.unexplored ?? 0, this.lit?.fogged ?? 0, this.lit?.desaturate ?? 0, this.fogFraction);
      effect.setFloat('fogOn', this.fog !== null ? 1 : 0);
      if (this.fog !== null) {
        const f = this.fog;
        effect.setFloat4('fogShape', f.density, f.falloff, f.base, f.start);
        effect.setFloat4('fogTint', f.color[0], f.color[1], f.color[2], f.max);
      }
      effect.setFloat3('depthEncoding', this.packedDepth ? 1 : 0, cam.minZ, cam.maxZ);
      // the open map: on whenever the map is open, whatever the quality rung (it hides game information, so no rung may drop it); rebuilt with the pass after a context loss
      const open = this.open !== null;
      effect.setFloat('openOn', open ? 1 : 0);
      if (open) {
        effect.setFloat2('openMix', 0, this.reducedMotion() ? 0 : (performance.now() / 1000) % 3600);
        effect.setFloat2('screenSize', engine.getRenderWidth(), engine.getRenderHeight());
        effect.setFloat('shieldCount', this.open?.count ?? 0);
        effect.setArray4('shields', this.open?.data as unknown as number[]);
        effect.setArray4('shieldTint', this.open?.tints as unknown as number[]);
        effect.setFloat3('domeParams', this.open?.cellSize ?? 40, this.domeSeeThrough, this.domeOpacity);
        const ds = this.depth.getDepthMap().getSize();
        effect.setFloat2('depthSize', Math.max(1, ds.width), Math.max(1, ds.height));
      }
      effect.setTexture('depthSampler', this.depth.getDepthMap());
      if (this.tex !== null) effect.setTexture('shroudSampler', this.tex);
      if (this.plan !== null) {
        this.applyPostUniforms(effect, tanY);
        // the contact map where the shading is on; the terrain's own depth map stands in otherwise, so the sampler is never left unbound (postContact.x is 0 then, so it is not read)
        effect.setTexture('contactSampler', this.contact?.map ?? this.depth.getDepthMap());
        if (bloom && blurV !== null) {
          effect.setTextureFromPostProcess('textureSampler', sceneSource);
          effect.setTextureFromPostProcessOutput('bloomSampler', blurV);
        } else if (this.standIn !== null) {
          effect.setTexture('bloomSampler', this.standIn);
        }
      }
    };
  }

  /** What a pass needs to tell how clear the ground under a pixel is (the extract pass masks bloom's source with it): the camera, the shroud texture and mapping, the lit and open switches, the depth map. */
  private applyFogUniforms(effect: Effect): void {
    this.refreshRenderList();
    const cam = this.camera as unknown as { position: Vector3; getTarget(): Vector3; fov: number; minZ: number; maxZ: number };
    const pos = cam.position;
    const fwd = cam.getTarget().subtract(pos).normalize();
    const right = Vector3.Cross(fwd, Vector3.Up()).normalize();
    const up = Vector3.Cross(right, fwd).normalize();
    const tanY = Math.tan(cam.fov / 2);
    const aspect = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight());
    effect.setVector3('camPos', pos);
    effect.setVector3('camRight', right);
    effect.setVector3('camUp', up);
    effect.setVector3('camFwd', fwd);
    effect.setFloat2('tanFov', tanY * aspect, tanY);
    effect.setFloat4('shroudMap', this.map[0], this.map[1], this.map[2], this.map[3]);
    effect.setFloat('enabled', this.on && this.tex !== null ? 1 : 0);
    effect.setFloat('litOn', this.lit !== null ? 1 : 0);
    effect.setFloat4('litParams', this.lit?.unexplored ?? 0, this.lit?.fogged ?? 0, this.lit?.desaturate ?? 0, this.fogFraction);
    effect.setFloat3('depthEncoding', this.packedDepth ? 1 : 0, cam.minZ, cam.maxZ);
    effect.setFloat('openOn', this.open !== null ? 1 : 0);
    effect.setTexture('depthSampler', this.depth.getDepthMap());
    // a stand-in until the first grid arrives: the sampler is never left unbound (enabled is 0 then, so it is not read)
    if (this.tex !== null) effect.setTexture('shroudSampler', this.tex);
    else if (this.standIn !== null) effect.setTexture('shroudSampler', this.standIn);
  }

  /** The stack's uniforms for one frame. */
  private applyPostUniforms(effect: Effect, tanY: number): void {
    const p = this.plan;
    if (p === null) return;
    const t = POST_TUNING;
    const rw = this.engine.getRenderWidth();
    const rh = this.engine.getRenderHeight();
    const grade = p.grade;
    effect.setFloat('postSharp', p.sharpen);
    effect.setFloat4('postFlags', p.bloom ? 1 : 0, p.gradeOn ? 1 : 0, p.vignette ? 1 : 0, p.grain ? 1 : 0);
    effect.setFloat4('postMix', p.ao ? 1 : 0, this.reducedMotion() ? 0 : Math.floor(performance.now() / 1000 * 24) % 512, p.grain ? t.grain : 0, t.vignette);
    effect.setFloat4('postAo', t.ao.radiusTexels, t.ao.strength, tanY, rh);
    effect.setFloat4('postContact', p.contact && this.contact !== null ? 1 : 0, t.contact.strength, t.contact.radius, 0);
    effect.setFloat2('contactFade', t.contact.fadeFrom, t.contact.fadeTo);
    effect.setFloat('bloomStrength', t.bloom.strength);
    effect.setFloat4('gradeA', grade.gain[0], grade.gain[1], grade.gain[2], grade.filmic);
    effect.setFloat4('gradeB', grade.lift[0], grade.lift[1], grade.lift[2], grade.saturation);
    effect.setFloat3('gradeGamma', grade.gamma[0], grade.gamma[1], grade.gamma[2]);
    effect.setFloat3('gradeShadow', grade.shadowTint[0], grade.shadowTint[1], grade.shadowTint[2]);
    effect.setFloat3('gradeHigh', grade.highlightTint[0], grade.highlightTint[1], grade.highlightTint[2]);
    effect.setFloat2('postSize', rw, rh);
    const ds = this.depth.getDepthMap().getSize();
    effect.setFloat2('depthSize', Math.max(1, ds.width), Math.max(1, ds.height));
  }

  /** The post stack for this frame on (a plan) or off (null). Only a change in which passes exist rebuilds anything; the rest is uniforms from the next frame. */
  setPost(plan: PostPlan | null): void {
    this.plan = plan;
    this.syncContact();
    const key = plan === null ? 0 : plan.bloom ? 2 : 1;
    if (key === this.chainKey) return;
    // not in the middle of a frame: the passes are swapped before the next one is drawn
    this.scene.onBeforeRenderObservable.addOnce(() => {
      const want = this.plan === null ? 0 : this.plan.bloom ? 2 : 1;
      if (want === this.chainKey) return;
      this.disposeChain();
      this.buildChain();
    });
  }

  /** The contact depth pass exists exactly while the plan asks for the contact shading. Made and freed between frames. */
  private syncContact(): void {
    const want = this.plan?.contact === true;
    if (want === (this.contact !== null)) return;
    this.scene.onBeforeRenderObservable.addOnce(() => {
      const now = this.plan?.contact === true;
      if (now && this.contact === null) this.contact = new ContactDepth(this.scene, this.camera, this.engine, this.packedDepth, DEPTH_SCALE);
      else if (!now && this.contact !== null) { this.contact.dispose(); this.contact = null; }
    });
  }

  /** Whether the contact depth pass is in place (QA and tests). */
  get contactOn(): boolean { return this.contact !== null; }

  /** The kind of chain in place (QA and tests): 0 no stack, 1 the stack in the shroud pass, 2 with bloom. */
  get postChain(): number { return this.chainKey; }
  /** The camera's post-processes of this layer, in order (QA). */
  get postPassNames(): string[] { return this.chain.map((c) => c.name); }

  private disposeChain(): void {
    for (const pp of this.chain) {
      try { pp.dispose(this.camera); } catch { /* it may hold dead GL objects: the objects are gone either way */ }
    }
    this.chain = [];
  }

  private tearDown(): void {
    this.engine.onResizeObservable.remove(this.resizeSub as never);
    this.resizeSub = null;
    this.disposeChain();
    try { this.standIn?.dispose(); } catch { /* as above */ }
    this.standIn = null;
    this.contact?.dispose();
    this.contact = null;
    this.scene.disableDepthRenderer(this.camera);
  }

  /** Multisampled anti-aliasing of the scene, which this pass draws into (the adaptive quality ladder's MSAA rung); kept across a rebuild. */
  setSamples(samples: number): void {
    this.samples = samples;
    if (this.chain.length > 0) this.chain[0]!.samples = samples;
  }

  /** After a context loss and restore: new depth pass and post-process for the capabilities now, and the shroud texture uploaded again from the kept bytes. */
  rebuild(caps: GpuCaps): void {
    this.tearDown();
    try { this.tex?.dispose(); } catch { /* as above */ }
    this.tex = null;
    this.build(caps);
    if (this.bytes !== null) this.upload(this.bytes);
  }

  /** The depth map at a fraction of the engine's render size (a no-op when it already is). */
  fitDepthMap(engine: Engine): void {
    fitTargetToRender(this.depth.getDepthMap(), Math.ceil(engine.getRenderWidth() * DEPTH_SCALE), Math.ceil(engine.getRenderHeight() * DEPTH_SCALE));
  }

  /** The terrain patches (`terrain_*`) are what the depth pass draws; the list is rebuilt when their number changes (a map was loaded). */
  private refreshRenderList(): void {
    const meshes = this.scene.meshes.filter((m) => m.name.startsWith('terrain_'));
    if (meshes.length !== this.terrainCount) {
      this.terrainCount = meshes.length;
      this.depth.getDepthMap().renderList = meshes;
    }
  }

  /** Off: the picture is drawn untouched (the sandbox with no fog, the end screen's revealed map). */
  setEnabled(on: boolean): void {
    this.on = on;
  }

  get enabled(): boolean { return this.on; }

  /** The atmosphere's fog (null puts none back); changes the picture from the next frame, nothing is rebuilt. Applies whether or not the shroud itself is on. */
  setFog(fog: Atmosphere['fog'] | null): void { this.fog = fog; }

  /** The lit map (null puts the black back); changes the picture from the next frame, nothing is rebuilt. */
  setLit(lit: LitStrength | null): void { this.lit = lit; }
  get litStrength(): LitStrength | null { return this.lit; }

  /**
   * The open map on or off: `shields` from the sim worker each tick (null: a map with the fog of war). On, the grid's fogged cells are drawn under a dome instead of darkened and each shield gets
   * its rim; `cellSize` is the grid's. Rebuilds the uniforms only when the list changed.
   */
  setOpen(shields: readonly ShieldMark[] | null, cellSize: number, colorOf?: (owner: number) => string | null | undefined): void {
    if (shields === null) { this.open = null; return; }
    const colors = colorOf === undefined ? '' : shields.map((m) => colorOf(m.owner) ?? '').join(',');
    const key = `${cellSize}|${shieldKey(shields)}|${colors}`;
    if (this.open !== null && this.open.key === key) return;
    const tints = shieldTints(shields, colorOf ?? (() => null), MAX_DRAWN_SHIELDS);
    this.open = { ...shieldUniforms(shields, cellSize), tints, cellSize, key };
  }

  /** True while the open map's domes are drawn (QA). */
  get openMap(): boolean { return this.open !== null; }
  /** The rims drawn now (QA). */
  get openShields(): number { return this.open?.count ?? 0; }

  private reducedMotion(): boolean { return this.motionQuery?.matches === true; }

  /** The depth map's size (QA). */
  depthSize(): { width: number; height: number } { return this.depth.getDepthMap().getSize(); }

  /** A new grid from the snapshot. `fogLevel` is the byte fogged ground is multiplied by (`GlobalData.ini` FogAlpha). */
  update(grid: ShroudGrid, fogLevel: number, origin: { x: number; y: number } = { x: 0, y: 0 }): void {
    // RGBA, not R8: rows of an R8 upload are `cellsX` bytes wide, which a 4-byte unpack alignment garbles whenever the width is not a multiple of 4 (51 on Tournament Desert)
    const bytes = rgba(shroudBytes(grid, fogLevel));
    this.map = shroudMapping(grid, origin);
    this.fogFraction = Math.max(0, Math.min(255, Math.round(fogLevel))) / 255;
    this.bytes = bytes;
    if (this.tex === null || this.dims.x !== grid.cellsX || this.dims.y !== grid.cellsY) {
      this.tex?.dispose();
      this.tex = null;
      this.dims = { x: grid.cellsX, y: grid.cellsY };
    }
    this.upload(bytes);
  }

  /** Uploads the bytes of the current grid size into the shroud texture, making it first when there is none. */
  private upload(bytes: Uint8Array): void {
    if (this.tex === null) {
      this.tex = RawTexture.CreateRGBATexture(bytes, this.dims.x, this.dims.y, this.scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
      this.tex.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      this.tex.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    } else {
      this.tex.update(bytes);
    }
  }

  dispose(): void {
    this.tearDown();
    this.tex?.dispose();
  }
}
