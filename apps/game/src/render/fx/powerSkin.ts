// Owner: WP-A (Particles and FX). The skin a model wears while a power is on it (docs/client/power-looks.md): a pattern lit on the model's own surface. What it wears and how strongly is
// `packages/client/src/fx/powerLook.ts` (`PowerRuns.skin`, tested); this file is the shader and the switch.
//
// Built like the low-power look (render/offline.ts): one `MaterialPluginBase` on each PBR material of a model that has worn a skin, reading a few numbers per mesh at bind time from a CPU-side
// WeakMap. No clone, no texture, no extra draw call: a hundred units under a power cost a hundred sets of uniforms and the pattern's arithmetic on their own pixels.
//
// The plugin goes on every material of a model as the model is built (`dressMaterials`), with its shader code switched off by a define: a material that takes a plugin after it has been drawn
// loses its program and is not drawn at all until the new one is compiled, and a base that vanishes for a moment is no Blackout. Only a mesh that wears a skin gets the define, and Babylon keeps
// drawing the old program until the new one is ready (`allowShaderHotSwapping`). So a match without a power runs the shaders it always ran, and taking a skin off goes back to them, the exact
// original colour. A lost context rebuilds both from source like any other.
import { Constants, InstancedMesh, MaterialPluginBase, MultiMaterial, PBRMaterial, type AbstractMesh, type Material, type MaterialDefines, type Scene, type SubMesh, type UniformBuffer } from '@babylonjs/core';
import { SKIN, noSkin } from '@threat-command/client/fx/index';
import type { PowerSkin } from '@threat-command/client/fx/index';

/** A skin and where its model stands: what the shader needs of one view. */
export interface WornSkin extends PowerSkin {
  /** Babylon position of the model's foot, and its sim yaw. */
  x: number; y: number; z: number; yaw: number;
  /** Reach and height of the body. */
  r: number; h: number;
  /** The clock, in ticks, small enough for a float's phase. */
  time: number;
}
export const wornSkin = (): WornSkin => ({ ...noSkin(), x: 0, y: 0, z: 0, yaw: 0, r: 16, h: 14, time: 0 });

const WORN = new WeakMap<AbstractMesh, WornSkin>();
/** What a mesh wears now (QA and tests). */
export const wornBy = (m: AbstractMesh): WornSkin | undefined => WORN.get(m);

const noComments = (glsl: string): string => glsl.replace(/\/\/.*$/gm, '');

const PLUGIN = 'PowerSkin';
const NONE = wornSkin();

const FRAGMENT_HEAD = /* glsl */ `#ifdef POWER_SKIN
uniform vec4 pwState; uniform vec4 pwAt; uniform vec4 pwBody; uniform vec4 pwArgs; uniform vec4 pwTint;
#endif`;

const FRAGMENT_DEFS = /* glsl */ `#ifdef POWER_SKIN
float pwHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
#endif`;

// `k` which pattern, `amt` how strongly, `age` ticks on this object, `sd` its own number, `fl` a moment's flash; `lp` the point in the model's own frame (forward, up, left), `hg` its height as a
// share of the body, `uv` a flat pair of coordinates on whichever face this is, `rim` 1 at the silhouette
// (Babylon's shader processor cuts lines at a `;`, comments too: the comments come out of the text it is given)
const FRAGMENT_SKIN = noComments(/* glsl */ `#ifdef POWER_SKIN
if (pwState.y > 0.002) {
  float k = pwState.x; float amt = pwState.y; float age = pwState.z; float sd = pwState.w; float fl = pwArgs.w; float T = pwTint.w; vec3 tint = pwTint.rgb;
  vec3 rel = vPositionW - pwAt.xyz; float cy = cos(pwAt.w); float sy = sin(pwAt.w);
  vec3 lp = vec3(rel.x * cy - rel.z * sy, rel.y, -rel.x * sy - rel.z * cy);
  vec3 ln = vec3(normalW.x * cy - normalW.z * sy, normalW.y, -normalW.x * sy - normalW.z * cy);
  vec3 an = abs(ln); vec2 uv = an.y > max(an.x, an.z) ? lp.xz : (an.x > an.z ? vec2(lp.z, lp.y) : lp.xy);
  float hg = clamp(lp.y / pwBody.y, 0.0, 1.4);
  float face = abs(dot(normalize(normalW), viewDirectionW)); float rim = 1.0 - face; rim = rim * rim;
  float wpx = max(length(fwidth(rel)), 0.02);
  vec3 c = finalColor.rgb; float grey = dot(c, vec3(0.3, 0.59, 0.11));
  if (k < 1.5) { // plate: forged plates laid over the hull, molten in the seams; white where it is struck
    vec2 g = uv / vec2(16.0, 10.0); g.x += 0.5 * mod(floor(g.y), 2.0); vec2 f = fract(g); vec2 e = min(f, 1.0 - f) * vec2(16.0, 10.0); float d = min(e.x, e.y);
    float cell = pwHash(floor(g) + sd * 31.0); float beat = 0.62 + 0.38 * sin(T * 0.07 + cell * 5.0 + sd * 6.0);
    float seam = 1.0 - smoothstep(0.18, 0.45 + wpx * 0.8, d); float halo = exp(-d * 0.75);
    vec3 hot = mix(vec3(1.0, 0.33, 0.05), vec3(1.0, 0.80, 0.42), clamp(beat * 0.35 + fl + pwArgs.x * 0.40, 0.0, 1.0));
    float hold = 0.42 + 0.58 * max(fl, pwArgs.x);
    c = mix(c, c * (0.72 + 0.14 * cell), amt * (1.0 - fl));
    c += amt * hot * (seam * 0.95 * beat * hold + halo * 0.13 * beat + rim * (0.80 + 0.6 * pwArgs.x));
    c += amt * fl * vec3(1.0, 0.62, 0.25) * (0.28 + rim * 0.9);
  } else if (k < 2.5) { // wave: one beat runs through the whole army, out from its middle; between beats a thin cold edge
    float d = length(vPositionW.xz - pwArgs.xy); float front = age * 15.0; float first = exp(-abs(d - front) / 26.0) * step(age, 90.0);
    float w = fract((d - T * 5.2) / 420.0); float band = smoothstep(0.93, 0.988, w) * (1.0 - smoothstep(0.988, 1.0, w)) * smoothstep(40.0, 75.0, age);
    float hard = rim * rim; // only the outline: the hull keeps its own colours, a shade cooler
    c = mix(c, c * vec3(0.70, 0.88, 0.98), 0.55 * amt);
    c += amt * tint * (hard * 1.25 + rim * 0.18) + amt * mix(tint, vec3(1.0), 0.45) * (band * (0.34 + rim * 1.1) + first * 1.3);
  } else if (k < 3.5) { // notice: a black monolith edged in red, a line of red reading down it
    float bar = 1.0 - smoothstep(0.0, 0.07, abs(fract(hg * 0.8 + T * 0.012) - 0.5) - 0.02);
    c = mix(c, vec3(grey) * vec3(0.34, 0.20, 0.20), 0.80 * amt);
    c += amt * tint * (rim * 1.9 + bar * 0.55 + 0.05) + amt * fl * vec3(1.0, 0.55, 0.45) * (0.35 + rim);
  } else if (k < 4.5) { // seized: dead grey with red bands across it; each strike lights them
    float s = fract((lp.x + lp.z + lp.y * 1.2) / 19.0); float band = smoothstep(0.0, 0.05, s) * (1.0 - smoothstep(0.42, 0.47, s));
    c = mix(c, vec3(grey) * 0.62, 0.75 * amt); c += amt * tint * (band * (0.13 + 0.55 * fl) + rim * (0.35 + 0.8 * fl)) + amt * fl * 0.10;
  } else if (k < 5.5) { // print: hard lines climb the walls, white at the head, red where they have been
    float y1 = fract(T / 26.0 + sd); float y2 = fract(T / 26.0 + sd + 0.5); float h1 = hg / 1.15;
    float l1 = exp(-abs(h1 - y1) * pwBody.y * 0.42); float l2 = exp(-abs(h1 - y2) * pwBody.y * 0.42);
    float t1 = step(h1, y1) * exp(-(y1 - h1) * 4.5); float t2 = step(h1, y2) * exp(-(y2 - h1) * 4.5);
    c = mix(c, c * 0.72, amt); c += amt * (vec3(1.0, 0.50, 0.40) * (l1 + l2) * 0.72 + tint * ((t1 + t2) * 0.30 + rim * 0.70)) + amt * fl * tint * 0.5;
  } else if (k < 6.5) { // siren: the lamp turning on the roof lights one side and then the next; the furnace glows at the foot
    float ang = atan(lp.z, lp.x); float turn = max(0.0, cos(ang - pwArgs.x)); float turn2 = max(0.0, -cos(ang - pwArgs.x)); turn = pow(turn, 7.0) + pow(turn2, 7.0);
    float foot = 1.0 - clamp(hg * 1.5, 0.0, 1.0);
    c += amt * tint * (turn * 0.95 + foot * foot * 0.55 + rim * 0.35) + amt * fl * vec3(1.0, 0.70, 0.35) * 0.7;
  } else if (k < 7.5) { // glitch: lights out, and the intruder's own noise crawling over the walls
    float st = pwArgs.x; float n; float step3 = floor(T / 3.0);
    if (st < 0.5) { vec2 q = floor(uv / vec2(11.0, 3.2)); n = step(0.70, pwHash(q + vec2(step3 * 1.7, sd * 9.0))) * (0.5 + 0.5 * pwHash(q.yx + step3)); }
    else if (st < 1.5) { vec2 q = abs(fract(uv / 7.0 + vec2(0.0, T * 0.012)) - 0.5) * 7.0; float gl = 1.0 - smoothstep(0.25, 0.55 + wpx, min(q.x, q.y)); n = gl * (0.45 + 0.75 * step(0.86, fract(hg * 0.7 - T * 0.02))); }
    else if (st < 2.5) { vec2 q = floor(uv / 1.9); n = step(0.62, pwHash(q + floor(T / 2.0) * 3.1)) * step(0.35, pwHash(floor(uv / 9.0) + step3)); }
    else { float z = uv.x + 3.2 * sin(uv.y * 0.55 + sd * 9.0 + step3 * 1.3) + 1.6 * sin(uv.y * 1.7 + step3 * 2.1); n = 1.0 - smoothstep(0.35, 0.95 + wpx, abs(fract(z / 17.0) - 0.5) * 17.0 * 0.35); n *= 0.55 + 0.6 * pwHash(vec2(step3, sd)); }
    float slip = step(0.90, pwHash(vec2(floor(lp.y / 4.0), step3 + sd * 7.0)));
    c = mix(c, vec3(grey) * 0.34, amt); c += amt * (tint * (n * 0.95 + rim * 0.65) + mix(tint, vec3(1.0), 0.5) * slip * 0.40) + amt * fl * tint * 0.9;
  } else if (k < 8.5) { // flash: the whole model in light, draining away
    c = mix(c, mix(tint, vec3(1.0), 0.55 * amt), clamp(amt * (0.75 + rim), 0.0, 1.0));
  } else if (k < 9.5) { // overheat: the core burns through the walls, white at the heart
    float wob = 0.5 + 0.5 * sin(uv.x * 0.42 + sd * 8.0 + T * 0.11) * sin(uv.y * 0.36 - T * 0.16);
    float heart = clamp(1.15 - abs(hg - 0.55) * 1.7, 0.0, 1.0) * (0.45 + 0.55 * wob);
    vec3 hot = mix(vec3(0.95, 0.10, 0.03), vec3(1.0, 0.82, 0.58), clamp(heart * amt * 1.1 - 0.15 + fl, 0.0, 1.0));
    c = mix(c, c * 0.75, amt); c += amt * hot * (heart * 0.95 + rim * 0.8) + amt * fl * tint * 0.35;
  } else if (k < 10.5) { // dim: drawn down to an ember for a breath
    c = mix(c, vec3(grey) * 0.30, 0.85 * amt); c += amt * tint * rim * 0.9;
  } else { // lattice: hard light, a net of cells with a bright edge
    vec2 hp = uv / 7.5; vec2 hs = vec2(1.0, 1.7320508); vec2 ha = mod(hp, hs) - hs * 0.5; vec2 hb = mod(hp - hs * 0.5, hs) - hs * 0.5; vec2 gv = abs(dot(ha, ha) < dot(hb, hb) ? ha : hb);
    float he = max(dot(gv, normalize(hs)), gv.x); float net = smoothstep(0.40 - wpx * 0.03, 0.48, he); float run = smoothstep(0.86, 1.0, sin(lp.x * 0.12 - T * 0.16));
    c = mix(c, c * 0.65 + tint * 0.16, amt); c += amt * (tint * (net * 0.75 + rim * 0.8) + mix(tint, vec3(1.0), 0.6) * run * 0.35 * (0.4 + net)) + amt * fl * mix(tint, vec3(1.0), 0.5) * 0.8;
  }
  finalColor.rgb = c;
}
#endif`);

class PowerSkinPlugin extends MaterialPluginBase {
  constructor(material: PBRMaterial) {
    super(material, PLUGIN, 260, { POWER_SKIN: false });
    this.registerForExtraEvents = true; // `hardBindForSubMesh` is not called without it
    this._enable(true);
  }
  override getClassName(): string { return 'PowerSkinPlugin'; }
  override prepareDefines(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh): void { defines.POWER_SKIN = WORN.has(mesh); }
  override getUniforms(): { ubo?: { name: string; size?: number; type?: string }[]; fragment?: string } {
    return { ubo: ['pwState', 'pwAt', 'pwBody', 'pwArgs', 'pwTint'].map((name) => ({ name, size: 4, type: 'vec4' })), fragment: FRAGMENT_HEAD };
  }
  /** Per draw, not per material: a shared material is bound again for each mesh that wears it (render/offline.ts). */
  override hardBindForSubMesh(ub: UniformBuffer, _scene: Scene, _engine: unknown, subMesh: SubMesh): void {
    const w = WORN.get(subMesh.getRenderingMesh()) ?? NONE;
    const fx = subMesh.effect;
    if (ub.useUbo) {
      ub.updateFloat4('pwState', w.kind, w.amount, w.age, w.seed);
      if (w.amount <= 0) return;
      ub.updateFloat4('pwAt', w.x, w.y, w.z, w.yaw); ub.updateFloat4('pwBody', w.r, w.h, 0, 0); ub.updateFloat4('pwArgs', w.a, w.b, w.c, w.flash); ub.updateFloat4('pwTint', w.rgb[0], w.rgb[1], w.rgb[2], w.time);
    } else if (fx != null) {
      fx.setFloat4('pwState', w.kind, w.amount, w.age, w.seed);
      if (w.amount <= 0) return;
      fx.setFloat4('pwAt', w.x, w.y, w.z, w.yaw); fx.setFloat4('pwBody', w.r, w.h, 0, 0); fx.setFloat4('pwArgs', w.a, w.b, w.c, w.flash); fx.setFloat4('pwTint', w.rgb[0], w.rgb[1], w.rgb[2], w.time);
    }
  }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    return shaderType === 'fragment' ? { CUSTOM_FRAGMENT_DEFINITIONS: FRAGMENT_DEFS, CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: FRAGMENT_SKIN } : null;
  }
}

function pbrsOf(m: Material | null | undefined, out: PBRMaterial[] = []): PBRMaterial[] {
  if (m instanceof PBRMaterial) out.push(m);
  else if (m instanceof MultiMaterial) for (const s of m.subMaterials) pbrsOf(s, out);
  return out;
}
export const hasPowerSkin = (m: Material): boolean => m.pluginManager?.getPlugin(PLUGIN) != null;

/** Makes these materials ready to wear a skin (once each). Best before their first draw. */
export function dressMaterials(mats: readonly Material[]): void {
  for (const m of mats) for (const mat of pbrsOf(m)) if (!hasPowerSkin(mat)) new PowerSkinPlugin(mat);
}

/** The mesh's program is chosen again: with the pattern in it, or without. */
function redress(m: AbstractMesh): void {
  for (const mat of pbrsOf(m.material)) { if (!hasPowerSkin(mat)) new PowerSkinPlugin(mat); mat.markAsDirty(Constants.MATERIAL_MiscDirtyFlag); }
}

/** One view's skin. The meshes are looked up again a few times a second (the parts of a model arrive late), not every frame. */
export class PowerSkinSwap {
  readonly worn = wornSkin();
  private meshes: readonly AbstractMesh[] = [];
  private listedAt = -1e9;
  private on = false;

  get active(): boolean { return this.on; }

  wear(meshesOf: () => readonly AbstractMesh[], nowMs: number): void {
    if (this.on && nowMs - this.listedAt < 400) return;
    this.meshes = meshesOf();
    this.listedAt = nowMs;
    this.on = true;
    for (const m of this.meshes) if (!(m instanceof InstancedMesh) && !WORN.has(m)) { WORN.set(m, this.worn); redress(m); }
  }

  off(): void {
    if (!this.on) return;
    this.on = false; this.worn.amount = 0; this.worn.kind = SKIN.none;
    for (const m of this.meshes) if (WORN.delete(m) && !m.isDisposed()) redress(m);
    this.meshes = [];
  }
}
