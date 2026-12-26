// The Babylon side of house colour: applies houseColor.ts to glTF materials flagged `extras.gen.teamColor`.
//   'mesh'    (a HOUSECOLOR mesh): the material's albedo becomes the colour (Recolor_Vertex_Material).
//   'texture' (a ZHC* texture):    the albedo texture is replaced by a recoloured copy (Recolor_Texture_One_Time), cached per (texture, colour).
//   'texture' with `extras.gen.teamMask` (an authored unit): the base texture is kept; a shader plugin recolours it where a greyscale mask
//             PNG says so (houseColorMask.ts), so a colour change makes no texture copy.
// `null` restores the authored material. This replaces Milestone 1's tint (decision D5).
import { resolvePackPath } from '@threat-command/packs';
import { Color3, Constants, PBRMaterial, RawTexture, type BaseTexture, type Material, type Scene, type Texture } from '@babylonjs/core';
import {
  houseColorMaterialColor, recolorZhcaRgba, recolorZhcdPalette, shouldRecolor, textureRemapFor, type HouseColor,
} from './houseColor';
import { decodePng, type RawImage } from '@threat-command/formats';
import { rawToRgba } from '../map/terrainInput';
import { materialExtras } from './materials';
import { TeamMaskPlugin } from './houseColorMask';
import { packRawBytes } from './textureBytes';
import { halveChannel } from './halveChannel';

/** `extras.gen.teamMask` of a material: the pack path of its team-paint mask, or null (Zero Hour materials have none). */
export function teamMaskPath(material: Material): string | null {
  const m = (materialExtras(material) as { gen?: { teamMask?: unknown } } | null | undefined)?.gen?.teamMask;
  return typeof m === 'string' && m !== '' ? m : null;
}

/** Every URL-like string a loaded texture can be recognised by (the glTF loader keeps the blob URL on the internal texture, not on the texture). */
export function textureUrls(tex: BaseTexture): string[] {
  const t = tex as { url?: string | null; name?: string };
  const internal = tex.getInternalTexture() as { url?: string | null } | null;
  return [t.url, internal?.url, t.name].filter((u): u is string => typeof u === 'string' && u !== '');
}

/**
 * The pack path a texture was loaded from. The glTF loader names the internal texture `data:` + the URI it was given ('pack:models/../textures/x.png'),
 * and a blob URL we returned from `preprocessUrlAsync` maps back through `blobPaths` when it appears.
 */
export function packPathOfTexture(tex: BaseTexture, blobPaths: ReadonlyMap<string, string>): string | null {
  for (const u of textureUrls(tex)) {
    const hit = blobPaths.get(u);
    if (hit) return hit;
    const m = /^(?:data:)?pack:(.+)$/.exec(u);
    if (m) { const p = resolvePackPath('_root', m[1] as string); if (p) return p; }
  }
  return null;
}

export type TeamColorKind = 'mesh' | 'texture';

/** How the colouriser finds the PNG bytes behind a loaded texture. */
export interface TextureAccess {
  /** Pack path of the image a Babylon texture was loaded from, or null when unknown. */
  pathOf(tex: BaseTexture): string | null;
  read(path: string): Promise<Uint8Array>;
}

interface Original { albedoColor: Color3; albedoTexture: BaseTexture | null }

/** `maskTextures`: mask images decoded into textures (one per mask path, however many colours are applied). */
export interface HouseColorStats { recolouredTextures: number; cacheHits: number; failures: string[]; maskTextures: number }

/** The red channel of RGBA bytes, one byte a texel. */
export function redChannel(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba.length >> 2);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = rgba[i] as number;
  return out;
}

/**
 * The red channel of a decoded 8-bit PNG, one byte a texel, without the RGBA copy `rawToRgba` makes (64 MB and a pass over 16.7 million texels for a 4096 x 4096 mask). A one-channel image
 * is returned as it is, not copied.
 */
export function redOfRaw(img: RawImage): Uint8Array {
  if (img.bitDepth !== 8) throw new RangeError(`expected an 8-bit image, got ${img.bitDepth}-bit`);
  const d = img.data as Uint8Array;
  if (img.channels === 1) return d;
  const n = img.width * img.height;
  const out = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += img.channels) out[i] = d[j] as number;
  return out;
}

/**
 * The largest side a team-paint mask is kept at, whatever its albedo's size, and the size used when the albedo is not known yet. The masks are authored at 4096 and the game albedos are
 * 2048 (`tools/ship/ship.config.json` `maxSize.game`); a mask only modulates the team-colour region, which is smooth-edged (smoothstep in houseColorMask.ts) and bilinearly filtered, so
 * 1024 shows no difference at game camera distances and is a quarter of the memory of 2048 (116 resident masks: about 603 MB at 2048 to about 150 MB at 1024 with mips).
 */
export const MASK_MAX_SIZE = 1024;

/**
 * The size a mask of `maskWidth` x `maskHeight` is stored at: halved (4096 to 2048 ...) while it is wider than the albedo it paints (or `MASK_MAX_SIZE`, which also bounds it when the albedo is larger) and
 * both sides stay whole with a width that is still a multiple of 4. A mask finer than its albedo cannot show: the colour only ever lands on albedo texels.
 */
export function maskStoredSize(maskWidth: number, maskHeight: number, albedoWidth: number | null): { width: number; height: number } {
  const cap = albedoWidth !== null && albedoWidth > 0 ? Math.min(albedoWidth, MASK_MAX_SIZE) : MASK_MAX_SIZE;
  let w = maskWidth, h = maskHeight;
  while (w > cap && w % 8 === 0 && h % 2 === 0) { w /= 2; h /= 2; }
  return { width: w, height: h };
}

export { halveChannel };

export class HouseColorizer {
  private readonly originals = new WeakMap<Material, Original>();
  private readonly decoded = new Map<string, Promise<{ width: number; height: number; rgba: Uint8Array }>>();
  private readonly recoloured = new Map<string, Promise<RawTexture | null>>();
  private readonly seq = new WeakMap<Material, number>();
  private readonly masks = new Map<string, Promise<RawTexture | null>>();
  private readonly plugins = new WeakMap<Material, TeamMaskPlugin>();
  readonly stats: HouseColorStats = { recolouredTextures: 0, cacheHits: 0, failures: [], maskTextures: 0 };

  constructor(private readonly scene: Scene, private readonly access: TextureAccess) {}

  /**
   * Applies (or, with a null/black colour, restores) the house colour on one material.
   * `okToChange` is the part's OkToChangeModelColor. Safe to call repeatedly; a later call wins over an earlier one still in flight.
   */
  async apply(material: Material, kind: TeamColorKind, color: HouseColor | null, okToChange = true): Promise<void> {
    if (!(material instanceof PBRMaterial)) return;
    const ticket = (this.seq.get(material) ?? 0) + 1;
    this.seq.set(material, ticket);
    let orig = this.originals.get(material);
    if (!orig) {
      orig = { albedoColor: material.albedoColor.clone(), albedoTexture: material.albedoTexture };
      this.originals.set(material, orig);
    }
    if (!shouldRecolor(okToChange, color) || color === null) {
      material.albedoColor = orig.albedoColor.clone();
      if (material.albedoTexture !== orig.albedoTexture) material.albedoTexture = orig.albedoTexture;
      this.plugins.get(material)?.setColor(null);
      return;
    }
    const maskPath = kind === 'texture' ? teamMaskPath(material) : null;
    if (maskPath !== null) {
      const mask = await this.maskTexture(maskPath, orig.albedoTexture);
      if (this.seq.get(material) !== ticket) return; // superseded while decoding
      if (!mask) return;
      let plugin = this.plugins.get(material);
      if (!plugin) { plugin = new TeamMaskPlugin(material); this.plugins.set(material, plugin); }
      plugin.setMask(mask);
      plugin.setColor(color);
      return;
    }
    if (kind === 'mesh') {
      const [r, g, b] = houseColorMaterialColor(color);
      material.albedoColor = new Color3(r, g, b);
      return;
    }
    const source = orig.albedoTexture;
    if (!source) return;
    const tex = await this.recolouredTexture(source, color);
    if (this.seq.get(material) !== ticket) return; // superseded while decoding
    if (tex) material.albedoTexture = tex;
  }

  /** The recoloured copy of `source` for `color`, or null when the texture is not a remappable ZHC texture. */
  private recolouredTexture(source: BaseTexture, color: HouseColor): Promise<RawTexture | null> {
    const path = this.access.pathOf(source);
    if (path === null) {
      this.stats.failures.push(`no pack path for texture ${source.name} [${textureUrls(source).join(' | ')}]`);
      return Promise.resolve(null);
    }
    const key = `${path}|${color & 0xffffff}`;
    const hit = this.recoloured.get(key);
    if (hit) { this.stats.cacheHits++; return hit; }
    const p = (async (): Promise<RawTexture | null> => {
      const remap = textureRemapFor(path);
      if (remap !== 'zhca' && remap !== 'zhcd') return null;
      const img = await this.decode(path);
      const data = remap === 'zhca' ? recolorZhcaRgba(img.rgba, color) : recolorZhcdPalette(img.rgba, img.width, color);
      const tex = new RawTexture(data, img.width, img.height, Constants.TEXTUREFORMAT_RGBA, this.scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
      tex.name = `${path}#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
      tex.hasAlpha = false; // EA forces alpha to opaque
      const s = source as Texture;
      tex.wrapU = s.wrapU; tex.wrapV = s.wrapV;
      this.stats.recolouredTextures++;
      return tex;
    })().catch((e) => {
      this.stats.failures.push(`${path}: ${e instanceof Error ? e.message : String(e)}`);
      this.recoloured.delete(key);
      return null;
    });
    this.recoloured.set(key, p);
    return p;
  }

  /** The mask image as a texture, decoded once per path and shared by every material and colour. */
  private maskTexture(path: string, like: BaseTexture | null): Promise<RawTexture | null> {
    const hit = this.masks.get(path);
    if (hit) return hit;
    const p = (async (): Promise<RawTexture | null> => {
      // decoded fresh and not kept in `decoded`: a 4096 x 4096 mask is 64 MB of RGBA, and keeping it for the life of the unit type held 80 MB of JS heap per mask (13 masks: 784 MB of
      // a 1606 MB heap in the XL 8-player soak; the 3.8 GB heap of solar.io's reports). Nothing reads a mask twice: the texture below is shared by every colour.
      const raw = await decodePng(await this.access.read(path));
      // invertY false, like glTF textures: the mask shares the albedo's UVs.
      // The shader reads only `.r` of the mask (houseColorMask.ts), so it is stored as one channel: a 4096 x 4096 mask with its mip chain is 85 MB as RGBA8 and 21 MB as R8, and a
      // match holds one per team-painted part (about 500 MB of the 2050 game's GPU memory before this). It is also stored no larger than the albedo it paints (2048 in the game build:
      // 5.6 MB on the GPU and 4 MB of bytes Babylon keeps to rebuild it after a context loss, against 22 MB and 16 MB at 4096). A width that is not a multiple of 4 would need row
      // padding: those keep RGBA.
      let tex: RawTexture;
      if (raw.width % 4 === 0) {
        let red = redOfRaw(raw);
        let { width, height } = raw;
        let albedoWidth: number | null = null;
        try { const sz = like?.getSize(); if (sz !== undefined && sz.width > 0) albedoWidth = sz.width; } catch { /* not loaded yet */ }
        const to = maskStoredSize(width, height, albedoWidth);
        while (width > to.width) { red = halveChannel(red, width, height); width >>= 1; height >>= 1; }
        tex = RawTexture.CreateRTexture(red, width, height, this.scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE); // (`CreateRTexture` defaults to a 32-bit float)
      } else {
        const img = rawToRgba(raw);
        tex = new RawTexture(img.data, img.width, img.height, Constants.TEXTUREFORMAT_RGBA, this.scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
      }
      tex.name = `${path}#mask`;
      const s = like as Texture | null;
      if (s) { tex.wrapU = s.wrapU; tex.wrapV = s.wrapV; }
      this.stats.maskTextures++;
      void packRawBytes(tex); // a mask is never written again: kept deflated, not whole (textureBytes.ts)
      return tex;
    })().catch((e) => {
      this.stats.failures.push(`${path}: ${e instanceof Error ? e.message : String(e)}`);
      this.masks.delete(path);
      return null;
    });
    this.masks.set(path, p);
    return p;
  }

  private decode(path: string): Promise<{ width: number; height: number; rgba: Uint8Array }> {
    let p = this.decoded.get(path);
    if (!p) {
      p = this.access.read(path).then(async (bytes) => {
        const img = rawToRgba(await decodePng(bytes));
        return { width: img.width, height: img.height, rgba: img.data };
      });
      this.decoded.set(path, p);
      p.catch(() => this.decoded.delete(path));
    }
    return p;
  }

  dispose(): void {
    for (const p of this.recoloured.values()) void p.then((t) => t?.dispose());
    this.recoloured.clear();
    for (const p of this.masks.values()) void p.then((t) => t?.dispose());
    this.masks.clear();
    this.decoded.clear();
  }
}
