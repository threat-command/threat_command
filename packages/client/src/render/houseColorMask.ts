// Shader-side team paint for authored unit models (decision T, docs/plans/skin2050-model-gaps.md).
// A part's base material carries `extras.gen = { teamColor: 'texture', teamMask: '<pack path of a greyscale PNG>' }`. The mask is
// 0..1 per texel (1 = team paint). This plugin runs EA's ZHCA remap (houseColor.ts recolorZhcaRgba: the texel's hue becomes the house
// colour's hue, saturation is multiplied by the house colour's, value is kept) on the albedo, on sRGB values, weighted by the mask.
// The colour is a uniform, so changing it makes no texture copies; a null colour sets weight 0 and the authored material is untouched.
// WebGL only (the engine has no WebGPUEngine), so GLSL only.
import { Material, MaterialPluginBase, ShaderLanguage, type BaseTexture, type UniformBuffer } from '@babylonjs/core';
import { MASK_FULL, rgbToHsv, type HouseColor } from './houseColor';
import { f32 } from './floatMath';

export const TEAM_MASK_PLUGIN_NAME = 'GenTeamMask';
const DEFINE = 'GEN_TEAM_MASK';

/** The fragment code, exported so a test can check what is injected without a GPU. */
export const TEAM_MASK_GLSL = {
  definitions: `
#ifdef ${DEFINE}
uniform sampler2D teamMaskSampler;
vec3 genRgbToHsv(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float d = mx - mn;
  float h = 0.0;
  if (d > 0.0) {
    if (mx == c.r) h = (c.g - c.b) / d;
    else if (mx == c.g) h = 2.0 + (c.b - c.r) / d;
    else h = 4.0 + (c.r - c.g) / d;
    h *= 60.0;
    if (h < 0.0) h += 360.0;
  }
  return vec3(h, mx > 0.0 ? d / mx : 0.0, mx);
}
vec3 genHsvToRgb(float h, float s, float v) {
  if (s <= 0.0) return vec3(v);
  float hh = mod(h, 360.0) / 60.0;
  float i = floor(hh);
  float f = hh - i;
  float p = v * (1.0 - s);
  float q = v * (1.0 - s * f);
  float t = v * (1.0 - s * (1.0 - f));
  if (i < 1.0) return vec3(v, t, p);
  if (i < 2.0) return vec3(q, v, p);
  if (i < 3.0) return vec3(p, v, t);
  if (i < 4.0) return vec3(p, q, v);
  if (i < 5.0) return vec3(t, p, v);
  return vec3(v, p, q);
}
#endif
`,
  // main(), after the albedo block: surfaceAlbedo is linear; EA's remap is on sRGB values.
  updateAlpha: `
#if defined(${DEFINE}) && defined(ALBEDO)
{
  float genMask = smoothstep(0.0, ${MASK_FULL.toFixed(1)}, texture2D(teamMaskSampler, vAlbedoUV + uvOffset).r) * vGenTeam.z;
  vec3 genSrgb = toGammaSpace(surfaceAlbedo);
  vec3 genHsv = genRgbToHsv(genSrgb);
  vec3 genPaint = genHsvToRgb(vGenTeam.x, genHsv.y * vGenTeam.y, genHsv.z);
  surfaceAlbedo = mix(surfaceAlbedo, toLinearSpace(genPaint), genMask);
}
#endif
`,
};

export class TeamMaskPlugin extends MaterialPluginBase {
  /** hue (degrees, 0 for grey), saturation, weight (0 = off). */
  private team: [number, number, number] = [0, 0, 0];
  private maskTexture: BaseTexture | null = null;

  constructor(material: Material) {
    super(material, TEAM_MASK_PLUGIN_NAME, 200, { [DEFINE]: false });
    this._enable(true);
  }

  override getClassName(): string { return 'TeamMaskPlugin'; }
  override isCompatible(shaderLanguage: ShaderLanguage): boolean { return shaderLanguage === ShaderLanguage.GLSL; }

  /** The mask this material paints with (null: no team paint, the define is off). */
  get mask(): BaseTexture | null { return this.maskTexture; }
  setMask(tex: BaseTexture): void {
    if (this.maskTexture === tex) return;
    this.maskTexture = tex;
    this.markAllDefinesAsDirty();
  }

  /** The uniform values as the shader sees them. */
  get uniform(): readonly [number, number, number] { return this.team; }
  /** A colour paints at weight 1; null switches the paint off (weight 0), which leaves the authored albedo exactly. */
  setColor(color: HouseColor | null): void {
    if (color === null) this.team = [0, 0, 0];
    else {
      const [h, s] = rgbToHsv(f32(((color >> 16) & 0xff) / 255), f32(((color >> 8) & 0xff) / 255), f32((color & 0xff) / 255));
      this.team = [h < 0 ? 0 : h, s, 1];
    }
    this._material.markAsDirty(Material.TextureDirtyFlag); // re-bind this material's uniforms on the next frame
  }

  override prepareDefines(defines: Record<string, unknown>): void { defines[DEFINE] = this.maskTexture !== null; }
  override isReadyForSubMesh(): boolean { return this.maskTexture === null || this.maskTexture.isReady(); }
  override hasTexture(tex: BaseTexture): boolean { return tex === this.maskTexture; }
  override getActiveTextures(list: BaseTexture[]): void { if (this.maskTexture) list.push(this.maskTexture); }
  override getSamplers(samplers: string[]): void { samplers.push('teamMaskSampler'); }
  override getUniforms(): { ubo: Array<{ name: string; size: number; type: string }>; fragment: string } {
    return { ubo: [{ name: 'vGenTeam', size: 4, type: 'vec4' }], fragment: `#ifdef ${DEFINE}\nuniform vec4 vGenTeam;\n#endif` };
  }
  override bindForSubMesh(ubo: UniformBuffer): void {
    if (!this.maskTexture) return;
    ubo.updateFloat4('vGenTeam', this.team[0], this.team[1], this.team[2], 0);
    ubo.setTexture('teamMaskSampler', this.maskTexture);
  }
  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== 'fragment') return null;
    return { CUSTOM_FRAGMENT_DEFINITIONS: TEAM_MASK_GLSL.definitions, CUSTOM_FRAGMENT_UPDATE_ALPHA: TEAM_MASK_GLSL.updateAlpha };
  }
}
