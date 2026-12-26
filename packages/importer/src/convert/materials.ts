import { W3D_SHADER, W3D_STAGE0_MAPPING, W3DTEXTURE_CLAMP_U, W3DTEXTURE_CLAMP_V, W3DVERTMAT_STAGE0_MAPPING_MASK } from '@threat-command/formats';
import type { GltfBuilder, GltfMaterial, W3dShader, W3dTextureRef, W3dVertexMaterial } from '@threat-command/formats';
import type { ConvertOptions, Diagnostic } from '../contracts';
import { diagInfo } from '../diagnostics';

/**
 * UV orientation (decided from evidence, see the comment at the top of w3dModel.ts): the file stores
 * V pointing up and the engine loads it as `1 - V`, so glTF TEXCOORD_0 (v = 0 at the top row of the
 * image) gets `1 - V`. This is the single switch; PNGs are written top row first.
 */
export const FLIP_V = true;

/** `alphaCutoff` for MASK materials: the engine's alpha-test reference 0x60 with GREATEREQUAL. */
export const ALPHA_CUTOFF = 0x60 / 255;

const SAMPLER_LINEAR = 9729;
const SAMPLER_LINEAR_MIPMAP_LINEAR = 9987;
const WRAP_REPEAT = 10497;
const WRAP_CLAMP = 33071;

/** Stage-0 mappings that consume the mesh's own texcoords (possibly transformed). The rest generate coordinates. */
const UV_BASED = new Set<number>([
  W3D_STAGE0_MAPPING.UV,
  W3D_STAGE0_MAPPING.LINEAR_OFFSET,
  W3D_STAGE0_MAPPING.SCALE,
  W3D_STAGE0_MAPPING.GRID,
  W3D_STAGE0_MAPPING.ROTATE,
  W3D_STAGE0_MAPPING.SINE_LINEAR_OFFSET,
  W3D_STAGE0_MAPPING.STEP_LINEAR_OFFSET,
  W3D_STAGE0_MAPPING.ZIGZAG_LINEAR_OFFSET,
]);

export function stage0Mapping(vm: W3dVertexMaterial | undefined): number {
  return vm ? vm.attributes & W3DVERTMAT_STAGE0_MAPPING_MASK : W3D_STAGE0_MAPPING.UV;
}

export function mappingUsesUv(mapping: number): boolean {
  return UV_BASED.has(mapping);
}

/** Opaque = source ONE, destination ZERO and no alpha test. */
export function isOpaqueShader(s: W3dShader | undefined): boolean {
  return !s || (s.srcBlend === W3D_SHADER.SRC_ONE && s.destBlend === W3D_SHADER.DEST_ZERO && s.alphaTest === 0);
}

export interface MaterialRequest {
  meshName: string;
  twoSided: boolean;
  shader: W3dShader | undefined;
  vm: W3dVertexMaterial | undefined;
  texture: W3dTextureRef | undefined;
  /** The mesh has texcoords for this pass. */
  hasUv: boolean;
  /** 0 for the first pass; extras.gen.pass is written for later passes. */
  pass: number;
}

function stem(name: string): string {
  return name.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');
}

function parseScroll(args: string): [number, number] | undefined {
  const u = /UPerSec\s*=\s*([-+0-9.eE]+)/i.exec(args);
  const v = /VPerSec\s*=\s*([-+0-9.eE]+)/i.exec(args);
  if (!u && !v) return undefined;
  return [u ? Number(u[1]) : 0, v ? Number(v[1]) : 0];
}

/**
 * Maps (shader, vertex material, texture) triples to glTF materials for one glb. Identical glTF
 * JSON is emitted once (deduplicated in first-seen order). Textures, images and samplers are cached.
 */
export class MaterialFactory {
  /** Texture names (as written in the W3D) that ended up on a material, first-seen order. */
  readonly textureNames: string[] = [];
  private readonly byJson = new Map<string, number>();
  private readonly textureByKey = new Map<string, number>();
  private readonly imageByUri = new Map<string, number>();
  private readonly samplerByKey = new Map<string, number>();

  constructor(
    private readonly b: GltfBuilder,
    private readonly opts: ConvertOptions,
    private readonly diagnostics: Diagnostic[],
  ) {}

  private textureIndex(ref: W3dTextureRef): number {
    const attrs = ref.info?.attributes ?? 0;
    const wrapS = attrs & W3DTEXTURE_CLAMP_U ? WRAP_CLAMP : WRAP_REPEAT;
    const wrapT = attrs & W3DTEXTURE_CLAMP_V ? WRAP_CLAMP : WRAP_REPEAT;
    const uri = this.opts.textureUri(ref.name);
    const key = `${uri}|${wrapS}|${wrapT}`;
    const known = this.textureByKey.get(key);
    if (known !== undefined) return known;
    let image = this.imageByUri.get(uri);
    if (image === undefined) {
      image = this.b.imageUri(uri, 'image/png');
      this.imageByUri.set(uri, image);
    }
    const samplerKey = `${wrapS}|${wrapT}`;
    let sampler = this.samplerByKey.get(samplerKey);
    if (sampler === undefined) {
      sampler = this.b.sampler({ magFilter: SAMPLER_LINEAR, minFilter: SAMPLER_LINEAR_MIPMAP_LINEAR, wrapS, wrapT });
      this.samplerByKey.set(samplerKey, sampler);
    }
    const index = this.b.texture({ source: image, sampler });
    this.textureByKey.set(key, index);
    return index;
  }

  /** The glTF material index for this request. */
  get(req: MaterialRequest): number {
    const { shader, vm } = req;
    const gen: Record<string, unknown> = {};
    const pbr: NonNullable<GltfMaterial['pbrMetallicRoughness']> = {};
    const mapping = stage0Mapping(vm);

    if (vm) {
      // glTF requires every factor in [0, 1]; a few stock materials have an opacity above 1 (1.0958 on EXBomb).
      const opacity = Number.isFinite(vm.opacity) ? Math.min(1, Math.max(0, vm.opacity)) : 1;
      if (opacity !== vm.opacity) this.diagnostics.push(diagInfo('opacity-clamped', `${req.meshName}: vertex material opacity ${vm.opacity} clamped to ${opacity}`));
      pbr.baseColorFactor = [vm.diffuse[0] / 255, vm.diffuse[1] / 255, vm.diffuse[2] / 255, opacity];
    }
    const wantsTexture = !!shader && shader.texturing === 1 && !!req.texture && req.texture.name !== '';
    if (wantsTexture && req.texture) {
      if (!mappingUsesUv(mapping)) {
        this.diagnostics.push(diagInfo('texgen-ignored', `${req.meshName}: stage-0 mapping 0x${mapping.toString(16)} generates coordinates; texture ${req.texture.name} not applied`));
      } else if (!req.hasUv) {
        this.diagnostics.push(diagInfo('texture-without-uv', `${req.meshName}: texture ${req.texture.name} has no texcoords; not applied`));
      } else {
        pbr.baseColorTexture = { index: this.textureIndex(req.texture) };
        if (!this.textureNames.includes(req.texture.name)) this.textureNames.push(req.texture.name);
      }
    }
    pbr.metallicFactor = 0;
    pbr.roughnessFactor = 1;

    const m: GltfMaterial = { pbrMetallicRoughness: pbr };
    if (vm && (vm.emissive[0] || vm.emissive[1] || vm.emissive[2])) {
      m.emissiveFactor = [vm.emissive[0] / 255, vm.emissive[1] / 255, vm.emissive[2] / 255];
    }

    // blend mode
    const src = shader?.srcBlend ?? W3D_SHADER.SRC_ONE;
    const dst = shader?.destBlend ?? W3D_SHADER.DEST_ZERO;
    const alphaTest = (shader?.alphaTest ?? 0) !== 0;
    if (src === W3D_SHADER.SRC_ONE && dst === W3D_SHADER.DEST_ZERO) {
      if (alphaTest) {
        m.alphaMode = 'MASK';
        m.alphaCutoff = ALPHA_CUTOFF;
      }
    } else {
      m.alphaMode = 'BLEND';
      if (src === W3D_SHADER.SRC_SRC_ALPHA && dst === W3D_SHADER.DEST_ONE_MINUS_SRC_ALPHA) {
        // plain alpha blend
      } else if (src === W3D_SHADER.SRC_ONE && dst === W3D_SHADER.DEST_ONE) {
        gen.blend = 'add';
      } else if (src === W3D_SHADER.SRC_ZERO && dst === W3D_SHADER.DEST_SRC_COLOR) {
        gen.blend = 'multiply';
      } else if (src === W3D_SHADER.SRC_ONE && dst === W3D_SHADER.DEST_ONE_MINUS_SRC_COLOR) {
        gen.blend = 'screen';
      } else {
        this.diagnostics.push(diagInfo('shader-unmapped', `${req.meshName}: blend src=${src} dst=${dst} has no direct glTF equivalent; using alpha blend`));
      }
      if (alphaTest) gen.alphaTest = true;
    }
    if (shader && shader.depthMask === 0) gen.depthWrite = false;
    if (req.twoSided) m.doubleSided = true;
    if (shader && shader.priGradient === W3D_SHADER.PRIGRADIENT_DISABLE) {
      m.extensions = { KHR_materials_unlit: {} };
      this.b.useExtension('KHR_materials_unlit');
    }

    const afterDot = req.meshName.slice(req.meshName.indexOf('.') + 1);
    if (afterDot.toUpperCase().startsWith('HOUSECOLOR')) gen.teamColor = 'mesh';
    else if (req.texture && stem(req.texture.name).toUpperCase().startsWith('ZHC')) gen.teamColor = 'texture';
    if (vm && mapping === W3D_STAGE0_MAPPING.LINEAR_OFFSET) {
      const scroll = parseScroll(vm.mapperArgs0);
      // Expressed in glTF texcoord space (per second), so the viewer can apply it as-is.
      if (scroll) gen.uvScroll = [scroll[0], FLIP_V && scroll[1] !== 0 ? -scroll[1] : scroll[1]];
    }
    if (req.pass > 0) gen.pass = req.pass;
    if (Object.keys(gen).length) m.extras = { gen };

    const json = JSON.stringify(m);
    const known = this.byJson.get(json);
    if (known !== undefined) return known;
    const index = this.b.material(m);
    this.byJson.set(json, index);
    return index;
  }
}
