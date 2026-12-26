// The 2050 bridge kit's Babylon side (docs/plans/map-props-art.md 3): the sheet of `bridgeKit2050.ts` painted once per page into a colour and an ORM texture, three materials
// (the PBR path the prop art and the units are lit through; the railing bars, soot and cracks alpha-TESTED so the depth and shadow passes honour their holes; the lamp lenses unlit),
// and each template's kit per damage state, made the first time it is asked for. The asphalt and paving it paints from are the world pack's own CC0 textures.
import { Color3, Constants, Material, PBRMaterial, RawTexture, StandardMaterial, VertexData, type Scene } from '@babylonjs/core';
import { decodePng } from '@threat-command/formats';
import type { PackSource } from '@threat-command/packs';
import { bridgeKitGeometry, paintBridgeSheet, SHEET_SIZE, type KitDamage, type KitGeometry, type KitPart, type KitSurface, type SheetSources } from './bridgeKit2050';
import type { BridgeKit, BridgeKitPart } from './bridgeLayer';

/** The bridge templates drawn from the code kit, and whether they carry the towers. */
export const CODE_KIT_TEMPLATES: Readonly<Record<string, { towers: boolean }>> = {
  'u2050.bridge.Span': { towers: false },
  'u2050.bridge.SpanTowers': { towers: true },
};

/** The pictures the sheet is painted from, in the world pack. */
export const SHEET_SOURCES = { asphalt: 'textures/asphalt-road.png', paving: 'terrain/u2050-paving.png' } as const;

async function rgbaOf(pack: PackSource, path: string): Promise<SheetSources['asphalt']> {
  if (!(await pack.has(path))) return null;
  const img = await decodePng(await pack.read(path));
  const src = img.data as Uint8Array;
  const c = img.channels;
  const rgba = new Uint8Array(img.width * img.height * 4);
  for (let i = 0; i < img.width * img.height; i++) {
    rgba[i * 4] = src[i * c] as number;
    rgba[i * 4 + 1] = src[i * c + (c > 2 ? 1 : 0)] as number;
    rgba[i * 4 + 2] = src[i * c + (c > 2 ? 2 : 0)] as number;
    rgba[i * 4 + 3] = 255;
  }
  return { width: img.width, height: img.height, rgba };
}

/** The painted sheet of a page: the same pictures paint the same sheet, so it is made once and shared by every map of the session. */
let painted: { key: string; sheet: Promise<{ color: Uint8Array; orm: Uint8Array }> } | null = null;

export class CodeBridgeKits {
  private readonly kits = new Map<string, BridgeKit>();
  private readonly textures: RawTexture[] = [];
  private readonly materials: Record<KitSurface, Material>;

  private constructor(private readonly scene: Scene, sheet: { color: Uint8Array; orm: Uint8Array }) {
    const tex = (data: Uint8Array, name: string): RawTexture => {
      // rows go up as v: row 0 of the data is v = 0, the same as the UVs the kit writes
      const t = new RawTexture(data, SHEET_SIZE, SHEET_SIZE, Constants.TEXTUREFORMAT_RGBA, scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
      t.name = name;
      t.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      t.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      t.anisotropicFilteringLevel = 4;
      this.textures.push(t);
      return t;
    };
    const color = tex(sheet.color, 'bridgeKit:color');
    const orm = tex(sheet.orm, 'bridgeKit:orm');
    const pbr = (name: string, cutout: boolean): PBRMaterial => {
      const m = new PBRMaterial(name, scene);
      m.albedoColor = Color3.White();
      m.albedoTexture = color;
      m.metallicTexture = orm;
      m.useAmbientOcclusionFromMetallicTextureRed = true;
      m.useRoughnessFromMetallicTextureGreen = true;
      m.useMetallnessFromMetallicTextureBlue = true;
      m.metallic = 1;
      m.roughness = 1;
      if (cutout) {
        color.hasAlpha = true;
        m.useAlphaFromAlbedoTexture = true;
        m.transparencyMode = Material.MATERIAL_ALPHATEST;
        m.alphaCutOff = 0.5;
        m.backFaceCulling = false;
      } else {
        // the sheet has an alpha channel (for the cut-outs): the solid surfaces must not alpha-test it, which would cost them the early depth test
        m.transparencyMode = Material.MATERIAL_OPAQUE;
      }
      return m;
    };
    const lamp = new StandardMaterial('bridgeKit:lamp', scene);
    // an unlit lens, its colour from the vertices (a StandardMaterial multiplies the emissive term by the vertex colour)
    lamp.diffuseColor = Color3.Black();
    lamp.specularColor = Color3.Black();
    lamp.emissiveColor = Color3.White();
    lamp.disableLighting = true;
    this.materials = { solid: pbr('bridgeKit:solid', false), cutout: pbr('bridgeKit:cutout', true), lamp };
  }

  /** Paints the sheet (once per session for the same pictures) and makes the materials. `pack` is the world pack the road textures come from; without them the sheet is painted in plain colours. */
  static async create(scene: Scene, pack: PackSource | null): Promise<CodeBridgeKits> {
    const key = pack === null ? 'plain' : `${SHEET_SOURCES.asphalt}|${SHEET_SOURCES.paving}`;
    if (painted === null || painted.key !== key) {
      const sheet = (async () => {
        const [asphalt, paving] = pack === null ? [null, null] : await Promise.all([rgbaOf(pack, SHEET_SOURCES.asphalt), rgbaOf(pack, SHEET_SOURCES.paving)]);
        return paintBridgeSheet({ asphalt, paving });
      })();
      painted = { key, sheet };
    }
    return new CodeBridgeKits(scene, await painted.sheet);
  }

  /** The kit of a template in a damage state, or null for a template the code kit does not draw. */
  kit(template: string, state: KitDamage): BridgeKit | null {
    const t = CODE_KIT_TEMPLATES[template];
    if (t === undefined) return null;
    const key = `${template}|${state}`;
    let k = this.kits.get(key);
    if (k === undefined) {
      k = this.toKit(bridgeKitGeometry(state, t.towers));
      this.kits.set(key, k);
    }
    return k;
  }

  private toKit(g: KitGeometry): BridgeKit {
    const parts = (list: readonly KitPart[]): BridgeKitPart[] => list.map((p) => {
      const vd = new VertexData();
      vd.positions = p.positions; vd.normals = p.normals; vd.uvs = p.uvs; vd.colors = p.colors; vd.indices = p.indices;
      return { vertexData: vd, material: this.materials[p.surface], ...(p.surface === 'lamp' ? { noShadow: true } : {}) };
    });
    return { from: parts(g.from), to: parts(g.to), segments: g.segments.map(parts), pier: parts(g.pier) };
  }

  dispose(): void {
    for (const m of Object.values(this.materials)) m.dispose();
    for (const t of this.textures) t.dispose();
    this.kits.clear();
  }
}
