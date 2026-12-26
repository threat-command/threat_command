// Owner: WP-B (Models in motion, shadows, special draws and road junctions). Decal shadows (SHADOW_DECAL, 310 objects, plan 5.3): a textured quad per object draped on the terrain, coloured by the
// map's shadow colour, one dynamic mesh per picture. On Medium and High detail (`UseShadowDecals`), none on Low.
import { Constants, Mesh, ShaderMaterial, Texture, Vector4, VertexData, type Scene } from '@babylonjs/core';
import type { LookFrame, LookMapInfo, LookSubsystem } from '@threat-command/client/look/contracts';
import type { LookSceneContext, LookSceneFactory } from '@threat-command/client/look/worldLook';
import { DECAL_VERTS, decalColor, decalGrid, decalIndices, decalUvs, isDecalType } from '@threat-command/client/render/decalShadow';
import { attachLookB, frameLookB } from './lookB';
import { lookLink } from './lookLink';

const MAX_PER_PICTURE = 600;

const VERTEX = `#version 300 es
precision highp float;
in vec3 position;
in vec2 uv;
uniform mat4 worldViewProjection;
out vec2 vUv;
void main() { gl_Position = worldViewProjection * vec4(position, 1.0); vUv = uv; }`;
// a picture with an alpha channel is the shadow's opacity; one without is white where there is no shadow and dark where there is
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D pic;
uniform vec4 tint;
out vec4 fragColor;
void main() {
  vec4 t = texture(pic, vUv);
  float a = t.a < 0.99 ? t.a : 1.0 - dot(t.rgb, vec3(0.3333));
  // the map's shadow colour multiplies the ground: a fully shadowed pixel is ground * colour, a clear one is untouched (EA blends the decal as dest * source)
  fragColor = vec4(mix(vec3(1.0), tint.rgb, clamp(a, 0.0, 1.0) * tint.a), 1.0);
}`;

interface Picture { mesh: Mesh; material: ShaderMaterial; positions: Float32Array; count: number; texture: Texture }

export const createDecalShadowsSubsystem: LookSceneFactory = (ctx) => {
  attachLookB(ctx);
  return new DecalShadows(ctx);
};

class DecalShadows implements LookSubsystem {
  readonly id = 'decalShadows' as const;
  private readonly pictures = new Map<string, Picture>();
  private readonly loading = new Set<string>();
  private tint = decalColor(null);
  private drawn = 0;
  private readonly scene: Scene;

  constructor(private readonly ctx: LookSceneContext) { this.scene = ctx.scene; }

  mapChanged(map: LookMapInfo | null): void { this.tint = decalColor(map?.shadowColor ?? null); }

  private picture(path: string, blob: string): Picture {
    const have = this.pictures.get(path);
    if (have) return have;
    const material = new ShaderMaterial(`decal:${path}`, this.scene, { vertexSource: VERTEX, fragmentSource: FRAGMENT }, { attributes: ['position', 'uv'], uniforms: ['worldViewProjection', 'tint'], samplers: ['pic'] });
    const texture = new Texture(blob, this.scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
    texture.hasAlpha = true;
    texture.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    texture.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    material.setTexture('pic', texture);
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.alphaMode = Constants.ALPHA_MULTIPLY;
    material.needAlphaBlending = (): boolean => true;
    material.zOffset = -1;
    const mesh = new Mesh(`decals:${path}`, this.scene);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.material = material;
    mesh.alphaIndex = 5;
    const p: Picture = { mesh, material, positions: new Float32Array(MAX_PER_PICTURE * DECAL_VERTS * 3), count: 0, texture };
    const vd = new VertexData();
    vd.positions = Array.from(p.positions);
    const one = decalIndices();
    const uv1 = decalUvs();
    const idx: number[] = [];
    const uvs: number[] = [];
    for (let n = 0; n < MAX_PER_PICTURE; n++) {
      for (const i of one) idx.push(i + n * DECAL_VERTS);
      uvs.push(...uv1);
    }
    vd.indices = idx;
    vd.uvs = uvs;
    vd.applyToMesh(mesh, true);
    mesh.setEnabled(false);
    this.pictures.set(path, p);
    return p;
  }

  update(frame: LookFrame): void {
    frameLookB(this.ctx, frame);
    const units = lookLink.units;
    const on = frame.lod.useShadowDecals && frame.lod.id !== 'low' && units !== null;
    for (const p of this.pictures.values()) p.count = 0;
    this.drawn = 0;
    if (on && units !== null) {
      const c = frame.camera;
      const radius = Math.max(250, c.zoom * 1.2);
      units.forEachSkinned((id, _skin, template, root, ghost, hologram) => {
        const sh = template.shadow;
        if (ghost || hologram || !isDecalType(sh.type) || sh.texture === null) return;
        const x = root.position.x;
        const y = -root.position.z;
        if (Math.hypot(x - c.x, y - c.y) > radius) return;
        const pose = this.ctx.poseOf(id);
        if (pose !== undefined && (pose.dead || pose.contained || pose.masked)) return;
        const path = sh.texture;
        const have = this.pictures.get(path);
        if (have === undefined) {
          if (!this.loading.has(path)) {
            this.loading.add(path);
            void template.textureBlob(path).then((blob) => { if (blob !== null) this.picture(path, blob); });
          }
          return;
        }
        if (have.count >= MAX_PER_PICTURE) return;
        decalGrid(have.positions, have.count * DECAL_VERTS * 3, x, y, root.rotation.y, sh.size, sh.offset, c.heightAt);
        have.count++;
        this.drawn++;
      });
    }
    for (const p of this.pictures.values()) {
      p.mesh.setEnabled(p.count > 0);
      if (p.count === 0) continue;
      // scene axes: sim (x, y, z) is (x, z, -y)
      const n = p.count * DECAL_VERTS;
      const data = new Float32Array(MAX_PER_PICTURE * DECAL_VERTS * 3);
      for (let i = 0; i < n; i++) { data[i * 3] = p.positions[i * 3] as number; data[i * 3 + 1] = p.positions[i * 3 + 2] as number; data[i * 3 + 2] = -(p.positions[i * 3 + 1] as number); }
      for (let i = n; i < MAX_PER_PICTURE * DECAL_VERTS; i++) { data[i * 3] = data[(n - 1) * 3] as number; data[i * 3 + 1] = data[(n - 1) * 3 + 1] as number; data[i * 3 + 2] = data[(n - 1) * 3 + 2] as number; }
      p.mesh.updateVerticesData('position', data);
      p.material.setVector4('tint', new Vector4(this.tint.rgb[0], this.tint.rgb[1], this.tint.rgb[2], this.tint.alpha));
    }
  }

  counters(): Readonly<Record<string, number>> {
    return { decals: this.drawn, pictures: this.pictures.size };
  }

  dispose(): void {
    for (const p of this.pictures.values()) { p.mesh.dispose(); p.material.dispose(); p.texture.dispose(); }
    this.pictures.clear();
  }
}
