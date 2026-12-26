// Owner: WP-A (Particles and FX). Draws the ground fields of the munitions (docs/plans/2050-projectiles.md decision 3.6): burning ground, a heat zone, a corrosive pool, a fire wall segment.
// What is drawn and when is `packages/client/src/fx/fieldLook.ts` (pure, tested); this file puts it on the screen. Each field is two things:
//   - a patch on the ground, a mesh that follows the terrain under the field, with a shader of its look: charred ground with ember cells and a flickering rim (fire, wall), cracked
//     ground glowing from within with heat rings running out (heat), a lobed pool of acid with a crusted rim, a moving sheen and bubbles that rise and pop (corrosive);
//   - sprites over it, thin-instanced billboards like every other particle: flame tongues, embers, heat haze, smoke or acid vapour.
// The patch blends premultiplied: its alpha darkens the ground (char, the pool's body) and its colour adds light (embers, glow), in one pass. It is drawn over the terrain and the scorch
// marks (alphaIndex 990, after the decals' 5) and before the particles (1000 on), and never writes depth, so units on the field stand in it.
// A field goes the frame its object leaves the snapshot: its lifetime ran out, it died, or it went under the shroud. Nothing of it stays behind.
//
// FI-7 slice E, the 2050 powers, each in its faction's look (fieldLook.ts says what and when):
//   cloud      Argent: the Nanite Cloud. The swarm itself is swarmRenderer.ts (thousands of motes on the GPU); the patch under it is its edge, a line in the owner's colour at the damage
//              radius with nanites crawling along the inside of it, and the light shade the flock throws, running with its waves. The patch follows the cloud as it flies.
//   blind      Argent: a low dome of jamming light (fresnel edge, scan bands rising) over a ground rim and a hex lattice whose cells strobe; a white flash fills it at the cast.
//   smoke      Kiln: a soot band under each segment with embers in it; the wall itself is the sprites.
//   bore       Kiln: the lane from A to B, as wide as the collapse reaches: hazard-striped edges and chevrons running to B ahead of the charge, a molten seam cooling behind it, a
//              glowing crater at A while it drills. A building it brings down throws up a plume (sprites).
//   contagion  drawn by the strike looks (strikeRenderer.ts), from what this tracker knows of it (`outbreaks`)
// Cost: one patch mesh per field (a cloud's vertices are re-laid only when it has moved, in place), one draw call and no work per mote for a cloud's swarm, one dome mesh per Blind, no texture of their own (the sprites use the pack's existing
// sprites), and a bounded number of sprites per field that thins with the quality governor's particle share.
import { Constants, Mesh, MeshBuilder, ShaderMaterial, Vector3, VertexBuffer, VertexData } from '@babylonjs/core';
import type { Scene } from '@babylonjs/core';
import { BORE_CHEVRON, DOME_HEIGHT, FIELD_SPRITE_LAYERS, FieldTracker, PATCH_LIFT, burstSprites, fieldEnvelope, fieldPatch, fieldSpriteBuckets, lanePatch } from '@threat-command/client/fx/index';
import type { BoreLine, FieldLookKind, FieldLooks, FieldPatch, FieldSink, FieldSpriteLayer, LiveField, Outbreaks, ParticleBucket } from '@threat-command/client/fx/index';
import type { LookEvent, LookPose } from '@threat-command/client/look/contracts';
import { ParticleBuckets } from './particleRenderer';
import { SwarmRenderer } from './swarmRenderer';
import type { TextureCache } from './textures';

const VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position;
in vec2 uv;
uniform mat4 worldViewProjection;
out vec2 vLocal;
void main() {
  gl_Position = worldViewProjection * vec4(position, 1.0);
  vLocal = uv;
}
`;

const NOISE = /* glsl */ `
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i); float b = hash21(i + vec2(1.0, 0.0)); float c = hash21(i + vec2(0.0, 1.0)); float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
`;

/** The fragment shader of a look. `vLocal` is the field-local position (centre 0, radius 1); `w` is the same in world units, so a big field has more detail rather than bigger blotches. */
function fragment(look: FieldLookKind): string {
  const body: Record<FieldLookKind, string> = {
    // charred ground: a ragged disc, darker at the middle; ember cells that drift and flicker; a bright line where the fire eats outward
    fire: /* glsl */ `
  float edgeN = fbm(w * 0.08 + uSeed * 13.0);
  float shape = d / max(uSpread, 0.05) + (edgeN - 0.5) * 0.55;
  float burnt = 1.0 - smoothstep(0.72, 1.0, shape);
  // a marked field (uEdge): a line at the reach of its fire, which goes from orange to a dull red as the field dies down but never fades out
  float aa = 2.5 / uRadius;
  float line = uEdge * (1.0 - smoothstep(aa * 0.5, aa * 1.6, abs(d / max(uSpread, 0.05) + (edgeN - 0.5) * 0.08 - 0.94)));
  if (burnt <= 0.002 && line <= 0.002) discard;
  float charA = burnt * (0.42 + 0.3 * (1.0 - clamp(shape, 0.0, 1.0))) * (0.45 + 0.55 * uStrength);
  float cells = fbm(w * 0.2 + vec2(0.0, -uTime * 0.035) + uSeed * 7.0);
  float flick = 0.65 + 0.35 * sin(uTime * 0.4 + cells * 14.0);
  float hot = smoothstep(0.48, 0.78, cells) * flick;
  float core = 1.0 - smoothstep(0.0, 0.8, shape);
  vec3 glow = mix(vec3(0.75, 0.16, 0.02), vec3(1.0, 0.6, 0.16), hot) * (hot * 0.95 + core * 0.4);
  // the burning edge: broken into tongues by its own noise rather than a ring, each flaring on its own
  float rim = smoothstep(0.5, 0.82, shape) * (1.0 - smoothstep(0.82, 1.0, shape));
  float tongues = smoothstep(0.42, 0.68, fbm(w * 0.16 + vec2(uTime * 0.02, 0.0) + uSeed * 3.0));
  glow += vec3(1.0, 0.42, 0.06) * rim * tongues * (0.4 + 0.35 * sin(uTime * 0.55 + edgeN * 24.0));
  vec3 edgeCol = mix(vec3(0.85, 0.1, 0.02), vec3(1.0, 0.68, 0.2), uStrength);
  fragColor = vec4(vec3(0.05, 0.035, 0.025) * charA + glow * burnt * uStrength + edgeCol * line * max(uStrength, 0.6), max(charA, line * 0.55));`,
    // superheated ground: no flame, but the earth glows from within, brightest at the middle; a web of glowing cracks; rings of heat running outward; a slow pulse
    heat: /* glsl */ `
  float n = fbm(w * 0.05 + uSeed * 5.0);
  float shape = d / max(uSpread, 0.05) + (n - 0.5) * 0.3;
  float disc = 1.0 - smoothstep(0.6, 1.0, shape);
  if (disc <= 0.002) discard;
  float inner = pow(1.0 - clamp(shape, 0.0, 1.0), 1.4);
  float crackN = fbm(w * 0.11 + uSeed * 3.0);
  float crack = 1.0 - smoothstep(0.0, 0.045, abs(crackN - 0.5));
  float rings = smoothstep(0.55, 1.0, sin(shape * 20.0 - uTime * 0.22)) * (1.0 - shape);
  float pulse = 0.85 + 0.15 * sin(uTime * 0.21 + uSeed * 6.0);
  vec3 hotCol = mix(vec3(0.55, 0.07, 0.02), vec3(1.0, 0.42, 0.08), inner);
  vec3 glow = hotCol * (inner * 0.75 + rings * 0.22) * pulse + vec3(1.0, 0.7, 0.3) * crack * inner * 0.9;
  float bake = disc * 0.22 * (0.5 + 0.5 * uStrength);
  fragColor = vec4(vec3(0.08, 0.03, 0.02) * bake + glow * disc * uStrength, bake);`,
    // a pool of acid: a lobed body of liquid with a fairly crisp edge, darker and greener where it is deep, a crusted olive rim, a sheen that drifts, bubbles that swell and pop
    corrosive: /* glsl */ `
  float n = fbm(w * 0.06 + uSeed * 9.0);
  float shape = d / max(uSpread, 0.05) + (n - 0.5) * 0.45;
  float pool = 1.0 - smoothstep(0.8, 0.9, shape);
  if (pool <= 0.002) discard;
  vec3 liquid = mix(vec3(0.6, 0.82, 0.14), vec3(0.3, 0.5, 0.05), smoothstep(0.0, 0.75, 1.0 - shape));
  float sheen = fbm(w * 0.14 + vec2(uTime * 0.02, -uTime * 0.015) + uSeed);
  liquid += vec3(0.28, 0.3, 0.12) * smoothstep(0.6, 0.78, sheen);
  vec2 g = w * 0.22 + uSeed * 3.0;
  vec2 id = floor(g); vec2 f = fract(g) - 0.5;
  float h = hash21(id);
  float life = fract(uTime * 0.018 + h * 7.0);
  vec2 o = (vec2(hash21(id + 3.1), hash21(id + 7.7)) - 0.5) * 0.45;
  float br = 0.06 + 0.2 * life;
  float bd = length(f - o);
  float bubble = step(0.5, h) * (1.0 - smoothstep(0.8, 1.0, life)) * (1.0 - smoothstep(0.75, 0.82, shape));
  float ringB = smoothstep(br - 0.05, br - 0.015, bd) * (1.0 - smoothstep(br - 0.015, br, bd));
  float body = 1.0 - smoothstep(br - 0.05, br - 0.02, bd);
  liquid = mix(liquid, vec3(0.42, 0.62, 0.08), body * bubble * 0.5);
  liquid += vec3(0.5, 0.6, 0.25) * ringB * bubble;
  float rim = smoothstep(0.58, 0.86, shape);
  vec3 col = mix(liquid, vec3(0.22, 0.25, 0.06), rim * 0.75);
  float a = pool * (0.86 - 0.12 * rim) * uStrength;
  fragColor = vec4(col * a * 1.05, a);`,
    wall: '',
    // Argent's Nanite Cloud on the ground: the edge of its damage as a line in the owner's colour (dark under it, so it holds on snow), nanites crawling round inside the edge, a light shade
    // that streams with the flock, and the ring the arrival throws out. Nothing here covers what stands in it
    cloud: /* glsl */ `
  float r = d / max(uSpread, 0.05);
  if (r > 1.03) discard;
  float far = r * uRadius;
  float aa = max(fwidth(far), 0.05);
  float inside = 1.0 - smoothstep(0.97, 1.0, r);
  vec2 flow = w * 0.011 + vec2(uTime * 0.0065, -uTime * 0.0048);
  float n = fbm(flow + uSeed);
  float bands = smoothstep(0.42, 0.68, fbm(w * 0.021 + vec2(n * 2.6, -n * 2.2) + vec2(-uTime * 0.012, uTime * 0.009)));
  float shade = inside * (0.13 + 0.23 * bands) * uStrength;
  // the crawl: cells in rings round the edge, every ring its own way, each cell lit on its own beat; thick at the edge, a stray here and there toward the middle
  float ang = atan(vLocal.y, vLocal.x) / 6.2831853 + 0.5;
  float cell = 2.6;
  float row = floor(far / cell);
  float ringN = max(8.0, floor(6.2831853 * (row + 0.5)));
  float along = ang * ringN + (hash21(vec2(row, 3.7)) < 0.7 ? 1.0 : -1.0) * uTime * (0.05 + 0.12 * hash21(vec2(row, 9.1)));
  float idA = mod(floor(along), ringN);
  float h = hash21(vec2(idA * 0.37 + 1.0, row * 1.31 + 2.0));
  float edge = smoothstep(0.80, 0.99, r);
  float dense = mix(0.03, 0.80, edge * edge);
  vec2 cp = vec2(fract(along) - 0.5 - 0.30 * (fract(h * 91.7) - 0.5), fract(far / cell) - 0.5 - 0.55 * (fract(h * 37.3) - 0.5));
  float body = 1.0 - smoothstep(0.10, 0.30, length(cp * vec2(0.62, 1.5)));
  float beat = 0.5 + 0.5 * sin(uTime * (0.18 + 0.35 * h) + h * 57.0);
  float mote = step(h, dense) * body * inside;
  // the line itself
  float off = abs(far - (uRadius - 2.0));
  float under = 1.0 - smoothstep(2.6, 5.4 + aa, off);
  float line = 1.0 - smoothstep(1.4, 1.9 + aa, off);
  float run = 0.72 + 0.28 * sin(ang * 6.2831853 * 5.0 - uTime * 0.09);
  float hold = 0.45 + 0.55 * uStrength;
  // the arrival
  float front = uAge < 0.0 ? 1.0 : 1.0 - pow(1.0 - clamp((uAge - 8.0) / 18.0, 0.0, 1.0), 2.0);
  float wave = uAge < 8.0 || uAge > 30.0 ? 0.0 : (1.0 - smoothstep(0.0, 0.045, front - d)) * step(d, front) * (1.0 - smoothstep(0.80, 1.0, front)) * smoothstep(0.10, 0.35, front);
  vec3 own = mix(uOwner, vec3(1.0), 0.18);
  vec3 col = own * line * run * hold * 0.95 + mix(own, vec3(1.0), 0.45) * mote * beat * beat * (0.35 + 0.55 * edge) * uStrength + mix(own, vec3(1.0), 0.6) * wave * 0.9;
  float a = max(max(shade, under * 0.42 * hold), max(line * 0.75 * hold, mote * 0.45 * uStrength));
  fragColor = vec4(col + vec3(0.05, 0.06, 0.08) * shade, a);`,
    // Argent's Blind on the ground: a crisp pale rim, a hex lattice whose cells strobe, the area a little dimmer, the cast's flash
    blind: /* glsl */ `
  float r = d / max(uSpread, 0.05);
  if (r > 1.05) discard;
  float aa = 2.5 / uRadius;
  float rim = 1.0 - smoothstep(aa * 0.5, aa * 1.6, abs(r - 1.0));
  float rim2 = (1.0 - smoothstep(0.0, aa, abs(r - 0.955))) * 0.45;
  vec2 hp = w / 16.0;
  vec2 hs = vec2(1.0, 1.7320508);
  vec2 ha = mod(hp, hs) - hs * 0.5;
  vec2 hb = mod(hp - hs * 0.5, hs) - hs * 0.5;
  vec2 gv = dot(ha, ha) < dot(hb, hb) ? ha : hb;
  vec2 hid = hp - gv;
  vec2 ag = abs(gv);
  float he = max(dot(ag, normalize(hs)), ag.x);
  float inside = 1.0 - smoothstep(0.92, 1.0, r);
  float lattice = smoothstep(0.44, 0.49, he) * 0.09 * inside;
  float strobe = step(0.92, hash21(hid + floor(uTime * 0.3))) * (1.0 - smoothstep(0.38, 0.46, he)) * 0.3 * inside;
  float flash = uAge < 0.0 ? 0.0 : exp(-uAge * 0.15) * inside;
  vec3 pale = vec3(0.78, 0.93, 1.0);
  fragColor = vec4(pale * (rim + rim2 + lattice + strobe + flash * 1.2) * uStrength, (1.0 - smoothstep(0.96, 1.0, r)) * 0.16 * uStrength);`,
    // Kiln's Smoke Line on the ground: a ragged soot band with embers glowing in it
    smoke: /* glsl */ `
  float n = fbm(w * 0.06 + uSeed * 4.0);
  float shape = d / max(uSpread, 0.05) + (n - 0.5) * 0.5;
  float band = 1.0 - smoothstep(0.55, 1.0, shape);
  if (band <= 0.002) discard;
  float soot = band * 0.4 * uStrength;
  float cells = fbm(w * 0.25 + uSeed * 2.0 + vec2(0.0, uTime * 0.01));
  float ember = smoothstep(0.62, 0.8, cells) * (1.0 - smoothstep(0.0, 0.6, shape)) * (0.6 + 0.4 * sin(uTime * 0.3 + cells * 20.0));
  fragColor = vec4(vec3(0.09, 0.08, 0.06) * soot + vec3(1.0, 0.55, 0.12) * ember * 0.5 * uStrength, soot);`,
    // Fray's Contagion where it was cast: the ring running out to the infection radius, the radius dashed for a moment, then a spore stain
    contagion: '', // drawn whole by the strike looks (strikeRenderer.ts)
    // Kiln's Deep Bore: vLocal is (distance along the line from A in world units, offset across it with the lane's edges at -1 and 1)
    bore: /* glsl */ `
  float s = vLocal.x;
  float v = vLocal.y;
  float av = abs(v);
  float aa = 2.5 / uRadius;
  float within = 1.0 - step(1.0, av);
  // ahead of the charge, to B: hazard-striped edges, chevrons running to B, a bar across the end
  float ahead = smoothstep(uHead - 4.0, uHead + 4.0, s) * (1.0 - smoothstep(uLen, uLen + 1.0, s)) * uKnown;
  float stripes = step(0.5, fract((s + v * uRadius) / 12.0));
  float band = smoothstep(0.86 - aa, 0.86, av) * (1.0 - smoothstep(1.0, 1.0 + aa, av));
  float chev = fract((s + av * uRadius * ${glf(BORE_CHEVRON.trail)}) / ${glf(BORE_CHEVRON.every)} - uTime * ${glf(BORE_CHEVRON.speed)}); // boreChevronPhase
  float chevron = smoothstep(0.0, 0.04, chev) * (1.0 - smoothstep(0.17, 0.21, chev)) * (1.0 - smoothstep(0.5, 0.56, av));
  float cap = (1.0 - smoothstep(1.5, 3.5, abs(s - uLen))) * within * uKnown;
  vec3 amber = vec3(0.95, 0.77, 0.26);
  vec3 col = amber * ((band * stripes * 0.95 + chevron * 0.85 + within * 0.04) * ahead + cap);
  float alpha = (band * (1.0 - stripes) * 0.7 + within * 0.06) * ahead + cap * 0.3;
  // behind it: the seam it opened, white-hot just behind the charge and cooling toward A, the earth heaved up either side
  float behind = (1.0 - smoothstep(uHead - 2.0, uHead + 2.0, s)) * step(-2.0, s);
  float n = fbm(vec2(s * 0.08, v * 2.5) + uSeed);
  float heat = exp(-max(0.0, uHead - s) / 70.0);
  float seam = 1.0 - smoothstep(0.06, 0.13, av + (n - 0.5) * 0.08);
  float heave = 1.0 - smoothstep(0.18, 0.42, av + (n - 0.5) * 0.25);
  vec3 hot = mix(vec3(0.5, 0.08, 0.02), vec3(1.0, 0.72, 0.3), heat);
  col += behind * (hot * seam * (0.2 + 0.9 * heat) * (0.8 + 0.2 * sin(uTime * 0.6 + s * 0.15)) + vec3(0.07, 0.05, 0.035) * heave * 0.5);
  alpha += behind * heave * 0.5;
  // A: the crater, glowing while the charge drills in (uDrill 0..1, -1 once it moves), a scar after
  float da = length(vec2(s, v * uRadius));
  float crater = 1.0 - smoothstep(10.0, 22.0, da);
  float drilling = step(0.0, uDrill);
  float ringA = (1.0 - smoothstep(0.0, 2.0, abs(da - (12.0 + 14.0 * uDrill)))) * drilling;
  col += vec3(1.0, 0.5, 0.1) * (crater * (0.3 + 0.7 * uDrill) * (0.75 + 0.25 * sin(uTime * 0.9)) + ringA * 0.8) * drilling;
  alpha += crater * 0.5;
  if (alpha <= 0.002 && dot(col, col) <= 0.00001) discard;
  fragColor = vec4(col * uStrength, min(1.0, alpha) * uStrength);`,
  };
  const pick: Record<FieldLookKind, FieldLookKind> = { fire: 'fire', wall: 'fire', heat: 'heat', corrosive: 'corrosive', cloud: 'cloud', blind: 'blind', smoke: 'smoke', contagion: 'contagion', bore: 'bore' };
  return /* glsl */ `#version 300 es
precision highp float;
uniform float uTime;
uniform float uStrength;
uniform float uSpread;
uniform float uSeed;
uniform float uRadius;
uniform float uAge;
uniform float uLen;
uniform float uHead;
uniform float uDrill;
uniform float uKnown;
uniform float uEdge;
uniform vec3 uOwner;
in vec2 vLocal;
out vec4 fragColor;
${NOISE}
void main() {
  vec2 w = vLocal * uRadius;
  float d = length(vLocal);
${body[pick[look]]}
}
`;
}

/** A number as GLSL writes a float. */
function glf(n: number): string { return n.toFixed(4); }

/** Blind's dome: a fresnel edge, scan bands rising, the cast's flash; additive. `vH` is the height on the unit hemisphere. */
const DOME_VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position;
in vec3 normal;
uniform mat4 worldView;
uniform mat4 worldViewProjection;
out vec3 vViewNormal;
out vec3 vViewPos;
out float vH;
void main() {
  vec4 p = vec4(position, 1.0);
  vViewPos = (worldView * p).xyz;
  vViewNormal = mat3(worldView) * normal;
  vH = clamp(position.y, 0.0, 1.0);
  gl_Position = worldViewProjection * p;
}
`;
const DOME_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform float uTime;
uniform float uStrength;
uniform float uAge;
in vec3 vViewNormal;
in vec3 vViewPos;
in float vH;
out vec4 fragColor;
void main() {
  vec3 n = normalize(vViewNormal);
  vec3 v = normalize(-vViewPos);
  float fres = pow(1.0 - abs(dot(n, v)), 2.4);
  float band = smoothstep(0.86, 1.0, sin(vH * 34.0 - uTime * 0.22)) * 0.3;
  float flash = uAge < 0.0 ? 0.0 : exp(-uAge * 0.18);
  vec3 col = mix(vec3(0.44, 0.83, 0.93), vec3(0.9, 0.97, 1.0), fres);
  float a = (0.035 + 0.55 * fres + band * (0.3 + 0.7 * fres) + flash * 0.55) * uStrength * (0.65 + 0.35 * (1.0 - vH));
  fragColor = vec4(col * a, 1.0);
}
`;

interface Patch {
  mesh: Mesh; mat: ShaderMaterial; look: FieldLookKind;
  /** A cloud's patch moves with it: where it was last laid. A bore's is rebuilt when its line changes (`key`). */
  at: { x: number; y: number }; key: string;
  /** Blind's dome. */
  dome: Mesh | null; domeMat: ShaderMaterial | null;
  /** A cloud's vertices (Babylon space), written in place as it flies; null for a field that stays put. */
  laid: Float32Array | null;
}
/** The colour of a side the renderer was not told of: Argent's cyan. */
const NO_SIDE = '#70d4ed';

/** The grid step of a moving cloud's patch (coarser than a field's: it is re-laid as the cloud flies). */
const CLOUD_STEP = 10;
const boreKey = (l: BoreLine): string => (l.known ? `${l.ax}|${l.ay}|${l.bx}|${l.by}` : `~${l.ax}|${l.ay}|${Math.floor(l.len / 12)}`);

/** Draws the fields of each frame: their ground patches and their sprites. */
export class FieldRenderer {
  private readonly tracker: FieldTracker;
  private readonly patches = new Map<number, Patch>();
  /**
   * One `ParticleBuckets` per sprite layer. A `ParticleBuckets` shares one material between the buckets of a blend and sets each bucket's texture on it, so of two additive buckets with
   * different textures both draw with the one set last (the flames came out as squares of the haze's texture). A layer each keeps every texture on a material of its own.
   */
  private readonly sprites = new Map<FieldSpriteLayer, ParticleBuckets>();
  private readonly reuse = new Map<FieldSpriteLayer, ParticleBucket>();
  /** Fields drawn in the last frame (QA). */
  fields = 0;
  /** The quality's particle share (lod.maxParticleCount over the high preset's): a power's sprites thin with it. */
  private density = 1;
  private readonly swarms: SwarmRenderer;
  private readonly sides = new Map<number, { hex: string; rgb: Vector3 }>();

  /** `colorOf`: a player's colour, `#rrggbb`. */
  constructor(private readonly scene: Scene, textures: TextureCache, private readonly looks: FieldLooks, private readonly colorOf: (owner: number) => string = () => NO_SIDE) {
    this.tracker = new FieldTracker(looks);
    this.swarms = new SwarmRenderer(scene);
    for (const layer of FIELD_SPRITE_LAYERS) this.sprites.set(layer, new ParticleBuckets(scene, textures));
  }

  /** The quality governor's particle share, 0..1 (`ParticlesSubsystem.lodChanged`). */
  setDensity(d: number): void { this.density = Math.min(1, Math.max(0.2, d)); }

  /**
   * One render frame: `time` is the logic tick with the frame's fraction; `forward` the camera's view direction in Babylon space; `prev` and `alpha` the snapshot before `cur` and where
   * the frame falls between them (a moving field is drawn between its two places).
   */
  update(time: number, cur: ReadonlyMap<number, LookPose>, events: readonly LookEvent[], ground: (x: number, y: number) => number, forward: { x: number; y: number; z: number }, prev?: ReadonlyMap<number, LookPose>, alpha = 1, kindsOf?: (template: string) => readonly string[]): void {
    const live = this.tracker.sync(cur, events, { prev, alpha, kindsOf });
    this.fields = live.length;
    const seen = new Set<number>();
    this.swarms.begin();
    for (const f of live) {
      if (f.look === 'contagion') continue; // the strike looks draw it (`outbreaks`)
      seen.add(f.id);
      let p = this.patches.get(f.id);
      if (p !== undefined && f.line !== null && p.key !== boreKey(f.line)) { this.drop(p); this.patches.delete(f.id); p = undefined; }
      p ??= this.make(f, ground);
      const age = f.born === null ? null : time - f.born;
      const env = fieldEnvelope(f.look, age, f.lifetime, f.fade);
      p.mat.setFloat('uTime', time);
      p.mat.setFloat('uStrength', env.strength);
      p.mat.setFloat('uSpread', env.spread);
      p.mat.setFloat('uAge', age ?? -1);
      if (f.look === 'cloud') {
        if (Math.hypot(f.x - p.at.x, f.y - p.at.y) > 0.75) this.follow(p, f, ground);
        f.bites?.frame(time, f.x, f.y, f.radius, cur, prev, alpha);
        const side = this.sideOf(f.owner);
        p.mat.setVector3('uOwner', side);
        this.swarms.draw(f, time, age, this.density, side, ground);
      }
      if (f.line !== null) {
        p.mat.setFloat('uLen', f.line.len);
        p.mat.setFloat('uHead', f.line.head);
        p.mat.setFloat('uKnown', f.line.known ? 1 : 0);
        p.mat.setFloat('uDrill', age !== null && age < f.drill ? age / Math.max(1, f.drill) : -1);
      }
      if (p.dome !== null && p.domeMat !== null) {
        const R = f.radius * env.spread;
        p.dome.position.set(f.x, ground(f.x, f.y), -f.y);
        p.dome.scaling.set(R, f.radius * DOME_HEIGHT * env.spread, R);
        p.domeMat.setFloat('uTime', time);
        p.domeMat.setFloat('uStrength', env.strength);
        p.domeMat.setFloat('uAge', age ?? -1);
      }
    }
    this.swarms.end();
    for (const [id, p] of this.patches) if (!seen.has(id)) { this.drop(p); this.patches.delete(id); }
    const t = this.tracker;
    this.seeds.length = 0;
    for (const f of live) if (f.look === 'contagion') this.seeds.push({ id: f.id, x: f.x, y: f.y, radius: f.radius, age: f.born === null ? null : time - f.born });
    const extra = t.bursts.length > 0 ? (sink: FieldSink): void => burstSprites(t.bursts, time, ground, sink) : undefined;
    fieldSpriteBuckets(live, time, ground, this.looks.sprites, this.reuse, { density: this.density, extra });
    for (const layer of FIELD_SPRITE_LAYERS) {
      const b = this.reuse.get(layer);
      (this.sprites.get(layer) as ParticleBuckets).update(b !== undefined && b.count > 0 ? [b] : [], forward);
    }
  }

  private readonly seeds: { id: number; x: number; y: number; radius: number; age: number | null }[] = [];
  /** What the tracker knows of the contagion, for the strike looks. */
  get outbreaks(): Outbreaks { return { seeds: this.seeds, infected: this.tracker.infected, arcs: this.tracker.arcs }; }

  /** sim (x, y, z) is Babylon (x, z, -y) */
  private static babylon(g: FieldPatch): number[] {
    const pos: number[] = new Array<number>(g.positions.length);
    for (let i = 0; i < g.count; i++) { pos[i * 3] = g.positions[i * 3] as number; pos[i * 3 + 1] = g.positions[i * 3 + 2] as number; pos[i * 3 + 2] = -(g.positions[i * 3 + 1] as number); }
    return pos;
  }

  /** A player's colour as the shaders take it. A material keeps the vector it is given, not a copy, so each player has one of its own. */
  private sideOf(owner: number): Vector3 {
    const hex = this.colorOf(owner);
    let s = this.sides.get(owner);
    if (s === undefined) { s = { hex: '', rgb: new Vector3() }; this.sides.set(owner, s); }
    if (s.hex !== hex) {
      s.hex = hex;
      const v = parseInt((/^#[0-9a-f]{6}/i.test(hex) ? hex : NO_SIDE).slice(1, 7), 16);
      s.rgb.set(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
    }
    return s.rgb;
  }

  /** A cloud's patch to where it is now: the same grid slid along, the ground's heights under it. Written in place: a cloud in flight does this every frame. */
  private follow(p: Patch, f: LiveField, ground: (x: number, y: number) => number): void {
    const v = p.laid;
    if (v === null) return;
    const dx = f.x - p.at.x; const dy = f.y - p.at.y;
    for (let i = 0; i < v.length; i += 3) {
      const x = (v[i] as number) + dx; const y = -(v[i + 2] as number) + dy;
      v[i] = x; v[i + 1] = ground(x, y) + PATCH_LIFT; v[i + 2] = -y;
    }
    p.mesh.updateVerticesData(VertexBuffer.PositionKind, v);
    p.at.x = f.x; p.at.y = f.y;
  }

  private make(f: LiveField, ground: (x: number, y: number) => number): Patch {
    const moving = f.look === 'cloud';
    const g = f.line !== null ? lanePatch(f.line, f.radius, ground) : moving ? fieldPatch(f, ground, CLOUD_STEP, false) : fieldPatch(f, ground);
    const mesh = new Mesh(`fx-field-${f.id}`, this.scene);
    const vd = new VertexData();
    const positions = FieldRenderer.babylon(g);
    const laid = moving ? new Float32Array(positions) : null;
    vd.positions = laid ?? positions;
    vd.indices = g.indices;
    vd.uvs = g.local;
    vd.applyToMesh(mesh, moving);
    mesh.isPickable = false;
    mesh.alphaIndex = 990;
    const mat = new ShaderMaterial(`fx-field-${f.look}`, this.scene, { vertexSource: VERTEX, fragmentSource: fragment(f.look) }, {
      attributes: ['position', 'uv'], uniforms: ['worldViewProjection', 'uTime', 'uStrength', 'uSpread', 'uSeed', 'uRadius', 'uAge', 'uLen', 'uHead', 'uDrill', 'uKnown', 'uEdge', 'uOwner'], needAlphaBlending: true,
    });
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.zOffset = -3;
    mat.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    mat.setFloat('uSeed', f.seed * 97.0);
    mat.setFloat('uRadius', f.radius);
    mat.setFloat('uEdge', f.edge === true ? 1 : 0);
    for (const u of ['uAge', 'uDrill']) mat.setFloat(u, -1);
    for (const u of ['uLen', 'uHead', 'uKnown']) mat.setFloat(u, 0);
    mesh.material = mat;
    let dome: Mesh | null = null;
    let domeMat: ShaderMaterial | null = null;
    if (f.look === 'blind') {
      dome = MeshBuilder.CreateSphere(`fx-field-dome-${f.id}`, { diameter: 2, segments: 24, slice: 0.5 }, this.scene);
      dome.isPickable = false;
      dome.alphaIndex = 1200;
      domeMat = new ShaderMaterial('fx-field-dome', this.scene, { vertexSource: DOME_VERTEX, fragmentSource: DOME_FRAGMENT }, {
        attributes: ['position', 'normal'], uniforms: ['worldView', 'worldViewProjection', 'uTime', 'uStrength', 'uAge'], needAlphaBlending: true,
      });
      domeMat.backFaceCulling = false;
      domeMat.disableDepthWrite = true;
      domeMat.alphaMode = Constants.ALPHA_ONEONE;
      dome.material = domeMat;
    }
    const p: Patch = { mesh, mat, look: f.look, at: { x: f.x, y: f.y }, key: f.line === null ? '' : boreKey(f.line), dome, domeMat, laid };
    this.patches.set(f.id, p);
    return p;
  }

  private drop(p: Patch): void { p.mesh.dispose(); p.mat.dispose(); p.dome?.dispose(); p.domeMat?.dispose(); }

  /** Sprites drawn in the last frame (QA). */
  get spritesDrawn(): number { let n = 0; for (const b of this.sprites.values()) n += b.drawn; return n; }
  get patchCount(): number { return this.patches.size; }
  /** Motes of the nanite clouds drawn in the last frame (QA). */
  get swarmMotes(): number { return this.swarms.motes; }

  clear(): void {
    for (const p of this.patches.values()) this.drop(p);
    this.patches.clear();
    this.swarms.clear();
    this.tracker.clear();
    this.fields = 0;
    for (const b of this.sprites.values()) b.update([], { x: 0, y: 0, z: -1 });
  }

  dispose(): void {
    this.swarms.dispose();
    for (const p of this.patches.values()) this.drop(p);
    this.patches.clear();
    for (const b of this.sprites.values()) b.dispose();
  }
}
