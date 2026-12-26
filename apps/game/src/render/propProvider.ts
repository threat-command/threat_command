// The stand-in provider of the prop layer (docs/plans/map-props-art.md 6): turns the procedural parts of `propStandIns.ts` into Babylon vertex data and materials. One material per
// (family, surface), shared by every variant of the family (the stand-in of the real art's "one texture set per family, uploaded once"); the leaf-card surface is alpha-TESTED (a cut-out,
// not a blend), so the depth and shadow passes honour the card's holes. Real art is another `PropMeshProvider`; the layer does not change.
import { Color3, Material, PBRMaterial, RawTexture, StandardMaterial, Texture, VertexData, type Scene } from '@babylonjs/core';
import type { PropMeshProvider, PropVariantPart } from './propLayer';
import { buildStandInParts, buildWreckParts, leafCardPixels, type PropPart } from './propStandIns';

const LEAF_SIZE = 64;

export class StandInPropProvider implements PropMeshProvider {
  private readonly materials = new Map<string, Material>();
  private leaf: RawTexture | null = null;

  private material(part: PropPart, scene: Scene): Material {
    const key = `${part.family}|${part.surface}`;
    let m = this.materials.get(key);
    if (m !== undefined) return m;
    if (part.family === 'fixtures' && part.surface === 'solid') {
      // the poles, towers and blades are lit like the real art (the scene's sun and sky come through the PBR path), a plain satin paint
      const pbr = new PBRMaterial(`prop:${key}`, scene);
      pbr.albedoColor = Color3.White();
      pbr.metallic = 0.1;
      pbr.roughness = 0.7;
      pbr.backFaceCulling = false;
      this.materials.set(key, pbr);
      return pbr;
    }
    const std = new StandardMaterial(`prop:${key}`, scene);
    std.diffuseColor = Color3.White();
    if (part.surface === 'lamp') {
      // a lamp is its instance colour, lit or not by the sun: no diffuse, no specular, the colour comes in as the emissive term (a StandardMaterial multiplies it by vertex and instance colour)
      std.diffuseColor = Color3.Black();
      std.specularColor = Color3.Black();
      std.emissiveColor = Color3.White();
      std.backFaceCulling = false;
      this.materials.set(key, std);
      return std;
    }
    std.specularColor = new Color3(0.04, 0.04, 0.04);
    // the scene's ambient term is black for a StandardMaterial, so a face turned from the sun would draw black: a small constant lift stands for the sky's fill light (the real art's PBR material has its own)
    std.emissiveColor = new Color3(0.2, 0.21, 0.23);
    std.backFaceCulling = false;
    if (part.surface === 'leaf') {
      this.leaf ??= RawTexture.CreateRGBATexture(leafCardPixels(LEAF_SIZE), LEAF_SIZE, LEAF_SIZE, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
      this.leaf.hasAlpha = true;
      std.diffuseTexture = this.leaf;
      std.useAlphaFromDiffuseTexture = true;
      std.alphaCutOff = 0.45;
      std.transparencyMode = Material.MATERIAL_ALPHATEST;
    }
    this.materials.set(key, std);
    m = std;
    return m;
  }

  private convert(parts: readonly PropPart[], scene: Scene, wreck: string): PropVariantPart[] {
    return parts.map((p, i) => {
      const vd = new VertexData();
      vd.positions = p.positions;
      vd.normals = p.normals;
      vd.uvs = p.uvs;
      vd.indices = p.indices;
      vd.colors = p.colors;
      return { vertexData: vd, material: this.material(p, scene), tint: p.tint, name: p.role ?? `${wreck}${p.family}${p.surface}${i}`, ...(p.role === undefined ? {} : { role: p.role }), ...(p.pivot === undefined ? {} : { pivot: p.pivot }) };
    });
  }

  build(template: string, variant: number, scene: Scene): PropVariantPart[] { return this.convert(buildStandInParts(template, variant), scene, ''); }

  buildWreck(template: string, scene: Scene): PropVariantPart[] | null {
    const p = buildWreckParts(template);
    return p === null ? null : this.convert(p, scene, 'wreck-');
  }

  /** The materials made, by family and surface (the shared-atlas audit: one entry per family). */
  get materialKeys(): string[] { return [...this.materials.keys()]; }

  dispose(): void {
    for (const m of this.materials.values()) m.dispose(false, true);
    this.materials.clear();
    this.leaf = null;
  }
}
