// The shaders of the 2050 post-processing stack (packages/client/src/look/postLook.ts). The stack is folded into the shroud pass so it costs no full-size render target: the composite
// below is appended to the shroud shader (`shroudMain` is the shroud's own `main`, renamed), and bloom is three small passes that run before it.
//
//   scene (the camera's one full-size target, as ever)
//     -> postExtract   reads the scene, writes the bright parts at a quarter of the size each way
//     -> postBlur      horizontal, quarter size
//     -> postBlur      vertical, quarter size
//     -> shroud        reads the scene again (the first pass's input) and the blurred highlights, composites, writes to the screen
//
// Without bloom the stack is the shroud pass alone with a 1x1 black stand-in on the bloom sampler.

/** Bloom's downsized targets are this fraction of the render size on each side (1/16 of the pixels). */
export const BLOOM_SCALE = 0.25;
/** How far the blur's taps reach, in texels of the quarter-size target (1: the plain 9-tap kernel). */
export const BLOOM_SPREAD = 1.75;

/** The shroud shader's depth decode, for the passes that read the terrain depth map (the extract pass here). */
const DEPTH_DECODE_GLSL = /* glsl */ `
uniform sampler2D depthSampler;
uniform vec3 depthEncoding; // x: 1 when the depth map holds packed non-linear depth, y: near, z: far
float viewDepth(vec4 d) {
  if (depthEncoding.x < 0.5) return abs(d.r);
  float fc = dot(d, vec4(1.0 / (255.0 * 255.0 * 255.0), 1.0 / (255.0 * 255.0), 1.0 / 255.0, 1.0));
  if (fc > 0.9999) return 0.0;
  float n = depthEncoding.y;
  float f = depthEncoding.z;
  return 2.0 * f * n / ((f + n) - (2.0 * fc - 1.0) * (f - n));
}
`;

/**
 * Bloom's source mask: how clear the ground under a pixel is (0 dark, frosted or only remembered, 1 clear), from the same terrain depth and shroud texture the shroud pass reads. Each tap of the
 * extract pass is multiplied by it BEFORE the blur, so a flash standing in fog or under a frosted shield puts no light into the blurred image at all, and nothing can spill from it into clear pixels
 * beside it. (Multiplying by the receiving pixel's own value, as the composite also does, cannot stop that: the clear pixel next to the fog edge is clear.)
 */
export const FOG_VISIBILITY_GLSL = /* glsl */ `
uniform sampler2D shroudSampler;
uniform vec3 camPos;
uniform vec3 camRight;
uniform vec3 camUp;
uniform vec3 camFwd;
uniform vec2 tanFov;
uniform vec4 shroudMap;
uniform vec4 litParams;
uniform float litOn;
uniform float openOn;
uniform float enabled;
float fogVisibility(vec2 uv) {
  if (enabled < 0.5) return 1.0;
  float z = viewDepth(texture2D(depthSampler, uv));
  if (z < 0.01 || z > 60000.0) return 1.0;
  vec2 ndc = uv * 2.0 - 1.0;
  vec3 wp = camPos + (camFwd + camRight * (ndc.x * tanFov.x) + camUp * (ndc.y * tanFov.y)) * z;
  vec2 g = (vec2(wp.x, -wp.z) - shroudMap.zw) * shroudMap.xy;
  float inGrid = step(0.0, g.x) * step(0.0, g.y) * step(g.x, 1.0) * step(g.y, 1.0);
  float m = inGrid > 0.5 ? texture2D(shroudSampler, g).r : 0.0;
  float vis = m;
  if (openOn > 0.5) {
    float ob = inGrid * clamp((1.0 - m) / max(1.0 - litParams.w, 0.001), 0.0, 1.0);
    vis = 1.0 - smoothstep(0.15, 0.6, ob);
  } else if (litOn > 0.5) {
    float fv = max(litParams.w, 0.001);
    float t0 = clamp(m / fv, 0.0, 1.0);
    float t1 = clamp((m - fv) / max(1.0 - fv, 0.001), 0.0, 1.0);
    float level = mix(mix(litParams.x, litParams.y, t0), 1.0, t1);
    vis = clamp((level - litParams.x) / max(1.0 - litParams.x, 0.001), 0.0, 1.0);
  }
  return smoothstep(0.9, 1.0, vis); // only ground in full view lights the bloom: remembered ground does not
}
`;

export const POST_EXTRACT_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec4 extractParams; // x threshold, y knee, zw one texel of the scene
${DEPTH_DECODE_GLSL}
${FOG_VISIBILITY_GLSL}
// the part of a colour that spills: its whole colour, weighted by how far its brightest channel is above the threshold (a soft edge, 2 x knee wide), and by how clear the ground under it is.
// Light-coloured ground and walls stay under the threshold, a flash, a fire or a lit panel saturates a channel and clears it
vec3 spill(vec2 uv) {
  vec3 c = min(texture2D(textureSampler, uv).rgb, vec3(3.0));
  float b = max(max(c.r, c.g), c.b);
  float k = max(extractParams.y, 0.0001);
  float w = smoothstep(extractParams.x - k, extractParams.x + k, b);
  if (w <= 0.0) return vec3(0.0);
  return c * w * fogVisibility(uv);
}
void main(void) {
  // four bilinear taps one scene texel out from the centre: together the 4x4 block this target texel stands for
  vec2 o = extractParams.zw;
  vec3 acc = spill(vUV + vec2(-o.x, -o.y)) + spill(vUV + vec2(o.x, -o.y)) + spill(vUV + vec2(-o.x, o.y)) + spill(vUV + vec2(o.x, o.y));
  gl_FragColor = vec4(acc * 0.25, 1.0);
}
`;

export const POST_BLUR_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 blurStep; // one texel of this target along the pass's axis, times the spread
void main(void) {
  // a 9-tap Gaussian in five bilinear taps
  vec3 c = texture2D(textureSampler, vUV).rgb * 0.2270270270;
  c += (texture2D(textureSampler, vUV + blurStep * 1.3846153846).rgb + texture2D(textureSampler, vUV - blurStep * 1.3846153846).rgb) * 0.3162162162;
  c += (texture2D(textureSampler, vUV + blurStep * 3.2307692308).rgb + texture2D(textureSampler, vUV - blurStep * 3.2307692308).rgb) * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}
`;

/** Appended to the shroud shader (which defines `viewDepth`, `gShroud`, `shroudMain` and the samplers `textureSampler`, `depthSampler`). */
export const POST_COMPOSITE_GLSL = /* glsl */ `
uniform sampler2D bloomSampler;
uniform vec4 postFlags;   // x bloom, y grade, z vignette, w grain (0 or 1)
uniform vec4 postMix;     // x ambient occlusion on, y grain seed, z grain amplitude, w vignette strength
uniform vec4 postAo;      // x radius in depth texels, y strength, z tan(fov/2) in y, w the 3D view's height in pixels
uniform sampler2D contactSampler; // the depth map of everything standing (terrain, props, units), the same size and encoding as depthSampler
uniform vec4 postContact; // x on, y strength, z world radius, w unused
uniform vec2 contactFade; // the height above the ground (world units) where a surface's own shading starts to fade and where it is gone
uniform float bloomStrength;
uniform float postSharp;  // contrast-adaptive sharpening strength, 0 off
uniform vec4 gradeA;      // rgb gain, w filmic amount
uniform vec4 gradeB;      // rgb lift, w saturation
uniform vec3 gradeGamma;
uniform vec3 gradeShadow;
uniform vec3 gradeHigh;
uniform vec2 postSize;    // the 3D view's size in pixels
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
// the terrain's own relief: how far the ground around a point sits nearer the camera than the plane through it (a valley, the foot of a cliff, a river bank). It reads the terrain depth map the
// shroud draws anyway, as the second difference of inverse depth along four axes (zero on any flat or tilted plane, so the camera's pitch does not shade the ground). What stands on the ground
// is not in that map, so it is not in this occlusion.
float terrainRelief() {
  // everything is read at whole depth-texel steps from the texel this pixel sits in: the map is half the size and read nearest, so offsets that fall between texels would put the rounding
  // of the depth into the answer as lines and speckle
  vec2 c0 = (floor(vUV * depthSize) + 0.5) / depthSize;
  float z = viewDepth(texture2D(depthSampler, c0));
  if (z < 0.01 || z > 60000.0) return 0.0;
  float r = floor(postAo.x + 0.5);
  float izc = 1.0 / z;
  float wr = max(r * z * 2.0 * postAo.z / max(depthSize.y, 1.0), 0.001);
  float occ = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 dir = i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(0.0, 1.0) : i == 2 ? vec2(1.0, 1.0) : vec2(1.0, -1.0);
    vec2 o = dir * r / depthSize;
    float z1 = viewDepth(texture2D(depthSampler, c0 + o));
    float z2 = viewDepth(texture2D(depthSampler, c0 - o));
    if (z1 < 0.01 || z2 < 0.01 || z1 > 60000.0 || z2 > 60000.0) continue; // the edge of the map: nothing to compare with
    float d = 0.5 * (1.0 / z1 + 1.0 / z2) - izc; // above zero: the ground to both sides is nearer than a plane through this point
    occ += clamp(d * z * z / (wr * length(dir)) * 0.8, 0.0, 1.0);
  }
  return occ * 0.25;
}
// the relief shading of a pixel, only where the ground is clear: unexplored, remembered and frosted ground show no shape of the terrain. QA mode 6 paints exactly this
float reliefShade() {
  return gShroud > 0.01 ? terrainRelief() * gShroud : 0.0;
}
// Contact shading: the soft darkening where things meet the ground. The terrain depth map gives the ground under every pixel and the contact map the first surface; the difference along the
// pixel's ray is its height above the ground, so every tap is measured against flat ground (a slope shades nothing) and what counts is only the standing things: a wall's foot, a trunk, a
// hull's sides, and the ground they stand on. Taps that sit further than the radius away in the world occlude nothing (the roof edge does not shade the field behind it). The shade fades out
// over a few units of height, so a roof, a canopy and a unit's body keep their own colour and units stay readable.
vec3 contactDir(vec2 uv) {
  vec2 n = uv * 2.0 - 1.0;
  return camFwd + camRight * (n.x * tanFov.x) + camUp * (n.y * tanFov.y);
}
float contactShade() {
  vec2 c0 = (floor(vUV * depthSize) + 0.5) / depthSize;
  float zs = viewDepth(texture2D(contactSampler, c0));
  float zt = viewDepth(texture2D(depthSampler, c0));
  if (zs < 0.01 || zt < 0.01 || zs > 60000.0 || zt > 60000.0) return 0.0;
  vec3 d0 = contactDir(c0);
  float h0 = max((zt - zs) * -d0.y, 0.0);
  float fade = 1.0 - smoothstep(contactFade.x, contactFade.y, h0);
  if (fade <= 0.0) return 0.0;
  vec2 xz0 = d0.xz * zs;
  float R = postContact.z;
  float rTex = clamp(R * depthSize.y / (2.0 * postAo.z * zs), 1.5, 36.0);
  // two rings of eight taps, the outer turned half a step: a fixed pattern (a turn per pixel read as grain), soft because the shade is wide
  float spin = 0.0;
  float occ = 0.0;
  for (int i = 0; i < 16; i++) {
    float fi = float(i);
    float ring = i < 8 ? 0.55 : 1.0;
    float r = ring * rTex;
    float a = (i < 8 ? fi : fi - 8.0 + 0.5) * 0.7853982 + spin;
    vec2 o = floor(vec2(cos(a), sin(a)) * r + 0.5) / depthSize;
    vec2 uv = c0 + o;
    float z1 = viewDepth(texture2D(contactSampler, uv));
    float t1 = viewDepth(texture2D(depthSampler, uv));
    if (z1 < 0.01 || t1 < 0.01 || z1 > 60000.0 || t1 > 60000.0) continue;
    vec3 d1 = contactDir(uv);
    float h1 = max((t1 - z1) * -d1.y, 0.0);
    vec2 dxz = d1.xz * z1 - xz0;
    float dh = h1 - h0;
    float dist = sqrt(dot(dxz, dxz) + dh * dh);
    if (dist < 0.05 || dist > R) continue;
    float f = 1.0 - dist / R;
    occ += max(dh / dist - 0.12, 0.0) * f * f;
  }
  return clamp(occ / 16.0 * 16.0, 0.0, 1.0) * fade;
}
// contrast-adaptive sharpening of the scene (AMD CAS style): each channel's sharpening weight shrinks where the neighbourhood is already near black or white, so edges gain crispness without ringing.
// Returns what to add to the scene's own colour; the caller scales it by how clear the ground is, so fog and frost carry none of it
vec3 sharpenDelta(float strength) {
  vec2 px = 1.0 / max(postSize, vec2(1.0));
  vec3 e = texture2D(textureSampler, vUV).rgb;
  vec3 a = texture2D(textureSampler, vUV + vec2(0.0, -px.y)).rgb;
  vec3 b = texture2D(textureSampler, vUV + vec2(-px.x, 0.0)).rgb;
  vec3 c = texture2D(textureSampler, vUV + vec2(px.x, 0.0)).rgb;
  vec3 d = texture2D(textureSampler, vUV + vec2(0.0, px.y)).rgb;
  vec3 mn = min(min(min(a, b), min(c, d)), e);
  vec3 mx = max(max(max(a, b), max(c, d)), e);
  vec3 w = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(0.0001)), 0.0, 1.0)) * (-1.0 / mix(8.0, 5.0, strength));
  return (e + (a + b + c + d) * w) / (1.0 + 4.0 * w) - e;
}
// a filmic-STYLE curve on display colours (the scene target is LDR, so this is not HDR tone mapping): a soft shoulder that rolls the glow's excess off, then an S through the midtones
vec3 filmicCurve(vec3 x, float amount) {
  // the shoulder starts low and its ceiling is under white (0.97), so a display value of 1.0 lands near 0.89 (about 226/255) and a lit unit panel keeps its detail instead of clipping
  const float knee = 0.72;
  const float ceil = 0.97;
  vec3 t = max(x - knee, vec3(0.0));
  vec3 y = min(x, vec3(knee)) + (ceil - knee) * (1.0 - exp(-t / (ceil - knee)));
  vec3 s = y * y * (3.0 - 2.0 * y);
  return mix(y, s, amount);
}
void main(void) {
  if (debugMode > 4.5 && debugMode < 5.5) { gl_FragColor = vec4(texture2D(bloomSampler, vUV).rgb, 1.0); return; } // QA: 5 paints the blurred highlights
  shroudMain();
  if (debugMode > 5.5 && debugMode < 6.5) { gl_FragColor = vec4(vec3(reliefShade() * 4.0), 1.0); return; } // QA: 6 paints the terrain relief the composite would shade, after the fog gate
  if (debugMode > 6.5 && debugMode < 7.5) { gl_FragColor = vec4(vec3(gShroud > 0.01 ? contactShade() : 0.0), 1.0); return; } // QA: 7 paints the contact shade
  if (debugMode > 0.5) { gl_FragColor = gOut; return; }
  vec3 c = gOut.rgb;
  float a = gOut.a;
  if (postMix.x > 0.5) {
    c *= 1.0 - postAo.y * reliefShade();
  }
  if (postContact.x > 0.5 && gShroud > 0.01) c *= 1.0 - postContact.y * contactShade() * gShroud;
  if (postSharp > 0.0 && gShroud > 0.01) c += sharpenDelta(postSharp) * gShroud;
  if (postFlags.x > 0.5) c += texture2D(bloomSampler, vUV).rgb * bloomStrength * gShroud;
  if (postFlags.y > 0.5) {
    c = filmicCurve(max(c, vec3(0.0)), gradeA.w);
    c *= gradeA.rgb;
    c = c + gradeB.rgb * (1.0 - clamp(c, 0.0, 1.0));
    c = pow(max(c, vec3(0.0)), 1.0 / gradeGamma);
    float l = luma(c);
    c += gradeShadow * (1.0 - smoothstep(0.0, 0.5, l)) + gradeHigh * smoothstep(0.45, 1.0, l);
    c = mix(vec3(luma(c)), c, gradeB.w);
  } else if (postFlags.x > 0.5) {
    c = min(c, vec3(1.0)); // glow alone: the frame stays within the display's range
  }
  if (postFlags.z > 0.5) {
    vec2 q = (vUV - 0.5) * vec2(postSize.x / max(postSize.y, 1.0), 1.0);
    c *= 1.0 - postMix.w * smoothstep(0.32, 1.0, length(q));
  }
  if (postFlags.w > 0.5) {
    float n = hash12(gl_FragCoord.xy + vec2(postMix.y * 37.0, postMix.y * 91.0)) - 0.5;
    float l = luma(c);
    // heaviest in the shadows and mid-tones, fading out by 0.8 so a bright unit panel or white wall gets almost none
    c += n * postMix.z * (1.0 - smoothstep(0.35, 0.8, l)) * (0.5 + 0.5 * smoothstep(0.0, 0.25, l));
  }
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), a);
}
`;
