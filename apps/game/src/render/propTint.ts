// The map props' tint mask (docs/plans/map-props-art.md 0, "Tint through a mask"): the real art's vertex colour red is the tint weight (1 on painted body, walls and roof, 0 on
// glass, tyres, chrome and windows) and green a shade the bake would have given (a tree's inner cards, the underside of a bridge deck). Babylon's own shaders multiply the albedo by
// vertex colour times instance colour, which would turn every untinted part black; this plugin replaces that product, in the vertex shader, with
//     mix(1, instance tint, R) * G
// so the albedo block's `surfaceAlbedo *= vColor.rgb` applies exactly the contract's tint. Without instances (a bridge piece) the tint is 1 and only the shade remains. Without
// vertex colours nothing changes (the define is off): the tint then applies in full, as the contract says for art without the attribute. WebGL only (GLSL), like the team mask.
// Lit windows (docs/plans/window-lighting.md): the shader never guesses glass. A page's window mask (extras.gen.windowMask, tools/skin-art/window_mask.py: R glass, G the window's rank,
// B height in it, A position across it) says where the windows are; nothing glows where the mask is 0.
import type { ColdSeason, SeasonId } from '@threat-command/client/look/season';
import { MaterialPluginBase, PBRBaseMaterial, ShaderLanguage, type BaseTexture, type Material, type UniformBuffer } from '@babylonjs/core';

export const PROP_TINT_PLUGIN_NAME = 'GenPropTint';
const DEFINE = 'GEN_PROP_TINT';
// PBR art (the real glTF) gets the second mode: where the art has no tint mask, the tint colours a texel by how much it looks like painted wall, not flat over the whole albedo.
const WALL_DEFINE = 'GEN_PROP_WALL';

/**
 * How much of the tint a texel takes: only near-vertical surfaces (the map root turns the Z-up world into the scene's Y-up, so a wall's world normal has a small y and a roof's a large one),
 * and of those only bright, low-saturation texels (painted siding); dark (glass, trim) and saturated (brick, awnings) keep their own colour. Linear albedo and the world normal's y in.
 */
export function wallWeight(albedo: readonly [number, number, number], normalY = 0): number {
  const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const hi = Math.max(albedo[0], albedo[1], albedo[2]);
  const lo = Math.min(albedo[0], albedo[1], albedo[2]);
  const lum = 0.2126 * albedo[0] + 0.7152 * albedo[1] + 0.0722 * albedo[2];
  const sat = hi > 1e-4 ? (hi - lo) / hi : 0;
  return smooth(WALL_LUM[0], WALL_LUM[1], lum) * (1 - smooth(WALL_SAT[0], WALL_SAT[1], sat)) * (1 - smooth(WALL_UP[0], WALL_UP[1], Math.abs(normalY)));
}
const WALL_LUM = [0.26, 0.5] as const;
const WALL_SAT = [0.18, 0.4] as const;
const WALL_UP = [0.3, 0.55] as const;
const WIN_DEFINE = 'GEN_PROP_WINDOWS';
// The seasons (look/season.ts): the props of a map with one take snow on what faces up, or turn their leaves. One of the two defines at most; neither in summer.
const SNOW_DEFINE = 'GEN_PROP_SNOW';
const AUTUMN_DEFINE = 'GEN_PROP_AUTUMN';
const f = (n: number): string => n.toFixed(3);

// The light of a lit room (linear, added after lighting, so it reads in full sun without being neon): every lit window is the same warm lamp yellow (solar.io 12/06: all yellow), only the brightness varies.
export const WINDOW_LIGHT = { warm: [1.05, 0.6, 0.2] } as const;
export const WINDOW_MASK_MIN = 0.004;

/**
 * What the fragment shader adds to a texel whose window-mask texel is `m` (R glass, G rank, B height 0..1, A across 0..1) for a building whose instance code is `code` (liveTown.ts
 * windowCode: 4 + seed * 256 + share): nothing where the mask has no glass or the window's rank is not lit, else the room's colour times a brightness, a ceiling gradient (brighter
 * towards the top), a darker frame within a tenth of the edge and, on about half the lit windows, curtains darkening the sides. The same arithmetic as `genWindowGlow` below.
 */
export function windowGlow(m: readonly [number, number, number, number], code: number): [number, number, number] {
  const fract = (x: number): number => x - Math.floor(x);
  const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  if (m[0] < WINDOW_MASK_MIN) return [0, 0, 0];
  const c = Math.round(code) - 4;
  const share = (c % 256) / 255;
  const seed = Math.floor(c / 256);
  if (!(fract(m[1] + fract(seed * 0.618034)) < share)) return [0, 0, 0];
  const h = fract(m[1] * 97.3 + seed * 0.37);
  const col = WINDOW_LIGHT.warm;
  const bright = 0.75 + 0.5 * fract(h * 13.7);
  const gradient = 0.55 + 0.45 * m[2];
  const edge = Math.min(Math.min(m[3], 1 - m[3]), Math.min(m[2], 1 - m[2]));
  const frame = 0.6 + 0.4 * smooth(0, 0.12, edge);
  const curtain = fract(h * 7.77) < 0.5 ? 1 - 0.55 * (1 - smooth(0.12, 0.28, Math.min(m[3], 1 - m[3]))) : 1;
  const k = bright * gradient * frame * curtain * m[0];
  return [col[0] * k, col[1] * k, col[2] * k];
}

/** The vertex code, exported so a test can check what is injected without a GPU. `colorUpdated` is the vertex colour after morphs; `instanceColor` the thin-instance tint. */
export const PROP_TINT_GLSL = {
  mainEnd: `
#if defined(${DEFINE}) && defined(${WALL_DEFINE})
vPropTint = vec3(1.0);
vPropUp = abs(normalize(mat3(finalWorld) * normalUpdated).y);
#if defined(INSTANCESCOLOR) && defined(INSTANCES)
vPropWin = instanceColor.a;
#else
vPropWin = 1.0;
#endif
#endif
#if defined(${DEFINE}) && defined(VERTEXCOLOR)
#if defined(INSTANCESCOLOR) && defined(INSTANCES)
vColor = vec4(mix(vec3(1.0), instanceColor.rgb, colorUpdated.r) * colorUpdated.g, 1.0);
#else
vColor = vec4(vec3(colorUpdated.g), 1.0);
#endif
#elif defined(${DEFINE}) && defined(${WALL_DEFINE}) && defined(INSTANCESCOLOR) && defined(INSTANCES)
vColor = vec4(1.0);
vPropTint = instanceColor.rgb;
#endif
`,
  vertexDefinitions: `
#if defined(${DEFINE}) && defined(${WALL_DEFINE})
varying vec3 vPropTint;
varying float vPropWin;
varying float vPropUp;
#endif
`,
  fragmentDefinitions: `
#if defined(${DEFINE}) && defined(${WALL_DEFINE})
varying vec3 vPropTint;
varying float vPropWin;
varying float vPropUp;
#endif
#if defined(${DEFINE}) && defined(${WALL_DEFINE}) && defined(${WIN_DEFINE}) && defined(ALBEDO)
uniform sampler2D propWinSampler;
// windowGlow() above: the window mask's texel (R glass, G rank, B height, A across) and the building's code (4 + seed * 256 + lit share 0 to 255)
vec3 genWindowGlow(vec4 m, float code) {
  if (m.r < ${WINDOW_MASK_MIN.toFixed(3)}) return vec3(0.0);
  float c = code - 4.0;
  float share = mod(c, 256.0) / 255.0;
  float seed = floor(c / 256.0);
  if (fract(m.g + fract(seed * 0.618034)) >= share) return vec3(0.0);
  float h = fract(m.g * 97.3 + seed * 0.37);
  vec3 col = vec3(${WINDOW_LIGHT.warm.map(f).join(', ')});
  float bright = 0.75 + 0.5 * fract(h * 13.7);
  float gradient = 0.55 + 0.45 * m.b;
  float edge = min(min(m.a, 1.0 - m.a), min(m.b, 1.0 - m.b));
  float frame = 0.6 + 0.4 * smoothstep(0.0, 0.12, edge);
  float curtain = fract(h * 7.77) < 0.5 ? 1.0 - 0.55 * (1.0 - smoothstep(0.12, 0.28, min(m.a, 1.0 - m.a))) : 1.0;
  return col * (bright * gradient * frame * curtain * m.r);
}
#endif
`,
  /** Declared only with a season: how much snow a texel has (the metal and gloss of a car under it are gone too), and a cheap value noise. */
  seasonDefinitions: `
#if defined(${WALL_DEFINE}) && (defined(${SNOW_DEFINE}) || defined(${AUTUMN_DEFINE}))
float gPropSnow = 0.0;
float genSeasonHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float genSeasonNoise(vec2 p) {
  vec2 i = floor(p); vec2 u = fract(p); u = u * u * (3.0 - 2.0 * u);
  return mix(mix(genSeasonHash(i), genSeasonHash(i + vec2(1.0, 0.0)), u.x), mix(genSeasonHash(i + vec2(0.0, 1.0)), genSeasonHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
#endif
`,
  /**
   * The season on a texel, after the paint (linear albedo). The instance's foliage code (season.ts foliageCode) says what grows on the prop: 1 nothing, 1.25 needles, 2 to 3 leaves and which
   * autumn colour they have; a leaf texel is a green one, so a trunk keeps its bark. A building's window code is above 3.5 and grows nothing.
   */
  seasonAlbedo: `
#if defined(${WALL_DEFINE}) && defined(${SNOW_DEFINE})
{
  float sLeafy = step(1.9, vPropWin) * step(vPropWin, 3.1);
  float sNeedle = step(1.2, vPropWin) * step(vPropWin, 1.4);
  float sLum = dot(surfaceAlbedo, vec3(0.2126, 0.7152, 0.0722));
  float sGreen = clamp((surfaceAlbedo.g - max(surfaceAlbedo.r * 0.9, surfaceAlbedo.b)) / max(surfaceAlbedo.g, 0.001) * 4.0, 0.0, 1.0);
  // leaves are gone: what is left of a crown is grey-brown twigs under hoar frost
  surfaceAlbedo = mix(surfaceAlbedo, vec3(0.115, 0.098, 0.088) * (0.45 + sLum * 7.0), sLeafy * sGreen);
  surfaceAlbedo = mix(surfaceAlbedo, surfaceAlbedo * vec3(0.80, 0.92, 1.02), sNeedle);
  float sN = genSeasonNoise(vPositionW.xz * 0.28) * 0.7 + genSeasonNoise(vPositionW.xz * 1.1) * 0.3;
  float sUp = normalize(vNormalW).y + (sN - 0.5) * 0.42;
  float sBare = smoothstep(0.34, 0.56, sUp);
  float sCrown = smoothstep(0.25, 0.95, sUp + (sLum - 0.08) * 2.0) * mix(0.72, 0.80, sNeedle);
  gPropSnow = mix(sBare, sCrown, max(sLeafy, sNeedle));
  surfaceAlbedo = mix(surfaceAlbedo, vec3(0.60, 0.66, 0.74), gPropSnow);
}
#endif
#if defined(${WALL_DEFINE}) && defined(${AUTUMN_DEFINE})
{
  float sLeafy = step(1.9, vPropWin) * step(vPropWin, 3.1);
  float sLum = dot(surfaceAlbedo, vec3(0.2126, 0.7152, 0.0722));
  float sGreen = clamp((surfaceAlbedo.g - max(surfaceAlbedo.r * 0.9, surfaceAlbedo.b)) / max(surfaceAlbedo.g, 0.001) * 4.0, 0.0, 1.0);
  float sT = clamp(vPropWin - 2.0 + (genSeasonNoise(vPositionW.xz * 0.30 + vPositionW.y * 0.2) - 0.5) * 0.22, 0.0, 1.0);
  // yellow, gold, orange, rust, crimson (each about as bright as the next: linear, unit luminance)
  vec3 sHue = sT < 0.25 ? mix(vec3(1.62, 0.92, 0.10), vec3(1.95, 0.78, 0.07), sT * 4.0)
            : sT < 0.55 ? mix(vec3(1.95, 0.78, 0.07), vec3(2.60, 0.60, 0.07), (sT - 0.25) / 0.30)
            : sT < 0.80 ? mix(vec3(2.60, 0.60, 0.07), vec3(2.75, 0.54, 0.16), (sT - 0.55) / 0.25)
            : mix(vec3(2.75, 0.54, 0.16), vec3(3.10, 0.42, 0.22), (sT - 0.80) / 0.20);
  surfaceAlbedo = mix(surfaceAlbedo, sHue * sLum * mix(1.75, 1.15, sT), sLeafy * sGreen);
}
#endif
`,
  seasonGloss: `
#if defined(${WALL_DEFINE}) && defined(${SNOW_DEFINE})
metallicRoughness.r *= 1.0 - gPropSnow;
metallicRoughness.g = mix(metallicRoughness.g, 0.92, gPropSnow);
#endif
`,
  /** After the albedo block: the tint reaches the texels in proportion to wallWeight (the same maths as the function above). */
  fragmentAlbedo: `
#if defined(${DEFINE}) && defined(${WALL_DEFINE})
{
  float pLum = dot(surfaceAlbedo, vec3(0.2126, 0.7152, 0.0722));
  float pHi = max(surfaceAlbedo.r, max(surfaceAlbedo.g, surfaceAlbedo.b));
  float pLo = min(surfaceAlbedo.r, min(surfaceAlbedo.g, surfaceAlbedo.b));
  float pSat = pHi > 0.0001 ? (pHi - pLo) / pHi : 0.0;
  float pW = smoothstep(${f(WALL_LUM[0])}, ${f(WALL_LUM[1])}, pLum) * (1.0 - smoothstep(${f(WALL_SAT[0])}, ${f(WALL_SAT[1])}, pSat)) * (1.0 - smoothstep(${f(WALL_UP[0])}, ${f(WALL_UP[1])}, vPropUp));
  surfaceAlbedo *= mix(vec3(1.0), vPropTint, pW);
}
#endif
`,
  /** Before the final colour: a lit window's light is emissive (it does not depend on the sun). The instance colour's alpha carries 4 + seed * 256 + share of a building with windows (liveTown.ts). */
  fragmentEmissive: `
#if defined(${DEFINE}) && defined(${WALL_DEFINE}) && defined(${WIN_DEFINE}) && defined(ALBEDO)
if (vPropWin > 3.5) {
  finalEmissive += genWindowGlow(texture2D(propWinSampler, vAlbedoUV + uvOffset), floor(vPropWin + 0.5));
}
#endif
`,
};

/** What the shader computes for one vertex, in plain numbers (the tests' reference, and the contract in one line). */
export function tintedAlbedoFactor(mask: number, shade: number, tint: readonly [number, number, number] | null): [number, number, number] {
  const t = tint ?? [1, 1, 1];
  return [(1 + (t[0] - 1) * mask) * shade, (1 + (t[1] - 1) * mask) * shade, (1 + (t[2] - 1) * mask) * shade];
}

export class PropTintPlugin extends MaterialPluginBase {
  /** Only a PBR material has the albedo hook; a StandardMaterial keeps the whole-part tint. */
  protected readonly wall: boolean;
  private windowTexture: BaseTexture | null = null;
  constructor(material: Material, more: Readonly<Record<string, boolean>> = {}) {
    super(material, PROP_TINT_PLUGIN_NAME, 210, { [DEFINE]: false, [WALL_DEFINE]: false, [WIN_DEFINE]: false, ...more });
    this.wall = material instanceof PBRBaseMaterial;
    this._enable(true);
  }

  override getClassName(): string { return 'PropTintPlugin'; }
  override isCompatible(shaderLanguage: ShaderLanguage): boolean { return shaderLanguage === ShaderLanguage.GLSL; }
  override prepareDefines(defines: Record<string, unknown>): void {
    defines[DEFINE] = true;
    defines[WALL_DEFINE] = this.wall;
    defines[WIN_DEFINE] = this.wall && this.windowTexture !== null;
  }

  /** The window mask of this material's texture page (null: no lit windows, the define is off). Linear data, the page's own UVs. */
  get windowMask(): BaseTexture | null { return this.windowTexture; }
  setWindowMask(tex: BaseTexture | null): void {
    if (this.windowTexture === tex) return;
    this.windowTexture = tex;
    this.markAllDefinesAsDirty();
  }
  override isReadyForSubMesh(): boolean { return this.windowTexture === null || this.windowTexture.isReady(); }
  override hasTexture(tex: BaseTexture): boolean { return tex === this.windowTexture; }
  override getActiveTextures(list: BaseTexture[]): void { if (this.windowTexture !== null) list.push(this.windowTexture); }
  override getSamplers(samplers: string[]): void { samplers.push('propWinSampler'); }
  override bindForSubMesh(ubo: UniformBuffer): void { if (this.windowTexture !== null) ubo.setTexture('propWinSampler', this.windowTexture); }
  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType === 'vertex') return { CUSTOM_VERTEX_DEFINITIONS: PROP_TINT_GLSL.vertexDefinitions, CUSTOM_VERTEX_MAIN_END: PROP_TINT_GLSL.mainEnd };
    // not conditional on `this.wall`: the manager asks for the injection points while the base constructor runs, before this class has set the field, and a plugin that answers null then is never asked again;
    // every fragment block is guarded by the GEN_PROP_WALL define anyway
    return { CUSTOM_FRAGMENT_DEFINITIONS: PROP_TINT_GLSL.fragmentDefinitions, CUSTOM_FRAGMENT_UPDATE_ALBEDO: PROP_TINT_GLSL.fragmentAlbedo, CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: PROP_TINT_GLSL.fragmentEmissive };
  }
}

/**
 * The same plugin on a map with a season: snow on what faces up, or leaves that turn. A class of its own, so a summer map's materials are handed the very code they were before there were seasons (the
 * manager asks a plugin for its code while the base constructor runs, before a field could say which season it is).
 */
class SeasonPropTintPlugin extends PropTintPlugin {
  constructor(material: Material, private readonly season: ColdSeason) { super(material, { [SNOW_DEFINE]: false, [AUTUMN_DEFINE]: false }); }
  override prepareDefines(defines: Record<string, unknown>): void {
    super.prepareDefines(defines);
    defines[SNOW_DEFINE] = this.wall && this.season === 'winter';
    defines[AUTUMN_DEFINE] = this.wall && this.season === 'autumn';
  }
  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    const code = super.getCustomCode(shaderType);
    if (shaderType === 'vertex' || code === null) return code;
    return {
      ...code, CUSTOM_FRAGMENT_DEFINITIONS: PROP_TINT_GLSL.fragmentDefinitions + PROP_TINT_GLSL.seasonDefinitions, CUSTOM_FRAGMENT_UPDATE_ALBEDO: PROP_TINT_GLSL.fragmentAlbedo + PROP_TINT_GLSL.seasonAlbedo,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: PROP_TINT_GLSL.seasonGloss,
    };
  }
}

/** Puts the plugin on a material once (a family material is shared by every variant and part, and lives as long as its map, so one season holds for its life). */
export function withPropTint(material: Material, season: SeasonId = 'summer'): Material {
  if (material.pluginManager?.getPlugin(PROP_TINT_PLUGIN_NAME) == null) { if (season === 'summer') new PropTintPlugin(material); else new SeasonPropTintPlugin(material, season); }
  return material;
}

/** The plugin of a material that has one. */
export function propTintOf(material: Material): PropTintPlugin | null {
  return (material.pluginManager?.getPlugin(PROP_TINT_PLUGIN_NAME) as PropTintPlugin | null | undefined) ?? null;
}
