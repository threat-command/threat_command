// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): ribbons between consecutive STREAK particles, and the short streaks of the `tracer` nugget and W3DTracerDraw (WP-B uses it too).
// Filled by WP-A: the ribbon renderer for STREAK particle systems and FX tracers, shared with WP-B's tracer draw (render/fx/streakRenderer.ts is A's).
// Filled by WP-A. A streak system draws a ribbon through its particles, oldest first (W3D's SegmentLineClass: `Set_LocsWidthsColors`); the oldest point has no colour, which removes the scissor edge on the
// trailing end. A tracer (the FX `tracer` nugget) is a two-point ribbon with a flat colour. The ribbon is expanded across the view direction in the vertex shader; one dynamic mesh per (texture, blend).
import { Color4, Constants, Mesh, RawTexture, ShaderMaterial, Vector3, VertexData } from '@babylonjs/core';
import type { Scene } from '@babylonjs/core';
import { STREAK_STRIDE } from '@threat-command/client/fx/index';
import type { StreakDraw, TracerDraw } from '@threat-command/client/fx/index';
import { LAYER_SIZE, expandTracer, layerPixels } from '@threat-command/client/fx/weaponLook';
import type { LookLayer } from '@threat-command/client/fx/weaponLook';
import type { TextureCache } from './textures';

const VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position;
in vec3 normal;   // the tangent of the ribbon here
in vec2 uv;       // along the ribbon, and which side
in vec2 uv2;      // the width
in vec4 color;
uniform mat4 viewProjection;
uniform vec3 camPos;
out vec2 vUv;
out vec4 vColor;
void main() {
  vec3 toCam = normalize(camPos - position);
  vec3 side = cross(normal, toCam);
  float l = length(side);
  side = l > 1e-5 ? side / l : vec3(0.0, 1.0, 0.0);
  vec3 p = position + side * (uv.y * uv2.x * 0.5);
  gl_Position = viewProjection * vec4(p, 1.0);
  vUv = vec2(uv.x, uv.y * 0.5 + 0.5);
  vColor = color;
}
`;

const fragment = (blend: StreakDraw['blend']): string => /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D tex;
in vec2 vUv;
in vec4 vColor;
out vec4 fragColor;
void main() {
  vec4 t = texture(tex, vUv);
${blend === 'additive' || blend === 'multiply' ? '  fragColor = vec4(t.rgb * vColor.rgb, 1.0);'
  : blend === 'alphaTest' ? '  float a = t.a * vColor.a;\n  if (a < 0.375) discard;\n  fragColor = vec4(t.rgb * vColor.rgb, 1.0);'
  : '  fragColor = vec4(t.rgb * vColor.rgb, t.a * vColor.a);'}
}
`;

interface Group { mesh: Mesh; mat: ShaderMaterial; used: boolean }

export class StreakRenderer {
  private readonly groups = new Map<string, Group>();
  private readonly white: RawTexture;
  /** The small procedural textures of the weapon looks (`weaponLook.ts`), made on first use. */
  private readonly layers = new Map<LookLayer, RawTexture>();
  ribbons = 0;
  constructor(private readonly scene: Scene, private readonly textures: TextureCache) {
    this.white = RawTexture.CreateRGBATexture(new Uint8Array([255, 255, 255, 255]), 1, 1, scene, false, false, Constants.TEXTURE_NEAREST_SAMPLINGMODE);
  }

  private layerTexture(layer: LookLayer): RawTexture {
    let t = this.layers.get(layer);
    if (t === undefined) {
      const [w, h] = LAYER_SIZE[layer];
      t = RawTexture.CreateRGBATexture(layerPixels(layer), w, h, this.scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
      t.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      t.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      t.name = `fx-look-${layer}`;
      this.layers.set(layer, t);
    }
    return t;
  }

  private group(key: string, blend: StreakDraw['blend']): Group {
    let g = this.groups.get(key);
    if (g !== undefined) return g;
    const mat = new ShaderMaterial(`fx-streak-${key}`, this.scene, { vertexSource: VERTEX, fragmentSource: fragment(blend) }, {
      attributes: ['position', 'normal', 'uv', 'uv2', 'color'], uniforms: ['viewProjection', 'camPos'], samplers: ['tex'], needAlphaBlending: blend !== 'alphaTest',
    });
    mat.backFaceCulling = false;
    mat.alphaMode = blend === 'additive' ? Constants.ALPHA_ONEONE : blend === 'multiply' ? Constants.ALPHA_MULTIPLY : Constants.ALPHA_COMBINE;
    mat.disableDepthWrite = blend !== 'alphaTest';
    const mesh = new Mesh(`fx-streak-${key}`, this.scene);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.alphaIndex = 1100;
    g = { mesh, mat, used: false };
    this.groups.set(key, g);
    return g;
  }

  update(streaks: readonly StreakDraw[], tracers: readonly TracerDraw[]): void {
    for (const g of this.groups.values()) g.used = false;
    this.ribbons = 0;
    const cam = this.scene.activeCamera;
    const camPos = cam === null || cam === undefined ? new Vector3(0, 0, 0) : cam.globalPosition;
    // collect points per group: position (Babylon space), tangent, side/width/u, colour
    const buckets = new Map<string, { blend: StreakDraw['blend']; texture: string | null; pos: number[]; tan: number[]; uv: number[]; uv2: number[]; col: number[]; idx: number[] }>();
    const bucket = (blend: StreakDraw['blend'], texture: string | null): NonNullable<ReturnType<typeof buckets.get>> => {
      const key = `${texture ?? 'white'}|${blend}`;
      let b = buckets.get(key);
      if (b === undefined) { b = { blend, texture, pos: [], tan: [], uv: [], uv2: [], col: [], idx: [] }; buckets.set(key, b); }
      return b;
    };
    const ribbon = (b: ReturnType<typeof bucket>, pts: { x: number; y: number; z: number; w: number; c: Color4 }[]): void => {
      const n = pts.length;
      if (n < 2) return;
      const base = b.pos.length / 3;
      for (let i = 0; i < n; i++) {
        const p = pts[i] as (typeof pts)[number];
        const a = pts[Math.max(0, i - 1)] as (typeof pts)[number];
        const c = pts[Math.min(n - 1, i + 1)] as (typeof pts)[number];
        let tx = c.x - a.x; let ty = c.y - a.y; let tz = c.z - a.z;
        const tl = Math.hypot(tx, ty, tz) || 1;
        tx /= tl; ty /= tl; tz /= tl;
        for (const side of [-1, 1]) {
          b.pos.push(p.x, p.y, p.z);
          b.tan.push(tx, ty, tz);
          b.uv.push(i / (n - 1), side);
          b.uv2.push(p.w, 0);
          b.col.push(p.c.r, p.c.g, p.c.b, p.c.a);
        }
        if (i < n - 1) {
          const o = base + i * 2;
          b.idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
        }
      }
      this.ribbons++;
    };
    for (const s of streaks) {
      const pts: Parameters<typeof ribbon>[1] = [];
      for (let i = 0; i < s.count; i++) {
        const o = i * STREAK_STRIDE;
        // sim (x, y, z) is Babylon (x, z, -y)
        pts.push({ x: s.data[o] as number, y: s.data[o + 2] as number, z: -(s.data[o + 1] as number), w: s.data[o + 3] as number, c: new Color4(s.data[o + 4], s.data[o + 5], s.data[o + 6], s.data[o + 7]) });
      }
      ribbon(bucket(s.blend, s.texture), pts);
    }
    // tracers draw by their look: a bullet's streak, a shell's glow, a missile's body and flare, a beam, a flame stream, a pulse (`weaponLook.ts`)
    for (const t of tracers) {
      for (const rb of expandTracer(t)) {
        // sim (x, y, z) is Babylon (x, z, -y)
        ribbon(bucket(rb.blend, `look:${rb.layer}`), rb.pts.map((p) => ({ x: p.x, y: p.z, z: -p.y, w: p.w, c: new Color4(p.r, p.g, p.b, p.a) })));
      }
    }
    for (const [key, b] of buckets) {
      const tex = b.texture === null ? this.white : b.texture.startsWith('look:') ? this.layerTexture(b.texture.slice(5) as LookLayer) : this.textures.get(b.texture);
      if (tex === null) continue;
      const g = this.group(key, b.blend);
      g.mat.setTexture('tex', tex);
      g.mat.setVector3('camPos', camPos);
      const vd = new VertexData();
      vd.positions = b.pos;
      vd.indices = b.idx;
      vd.normals = b.tan;
      vd.uvs = b.uv;
      vd.uvs2 = b.uv2;
      vd.colors = b.col;
      vd.applyToMesh(g.mesh, true);
      g.mesh.setEnabled(true);
      g.used = true;
    }
    for (const g of this.groups.values()) if (!g.used) g.mesh.setEnabled(false);
  }

  dispose(): void {
    for (const g of this.groups.values()) { g.mesh.dispose(); g.mat.dispose(); }
    this.groups.clear();
    this.white.dispose();
    for (const t of this.layers.values()) t.dispose();
    this.layers.clear();
  }
}
