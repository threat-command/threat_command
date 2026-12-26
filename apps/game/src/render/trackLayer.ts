// Owner: WP-B (Models in motion, shadows, special draws and road junctions). Tread marks (192 draw modules): the ring buffer of edges of each tracked unit (`render/trackMarks.ts`, a port of
// `W3DTerrainTracks`) drawn on the terrain in one dynamic mesh per picture. Off on Low detail (`MaxTankTrackEdges` 0).
//
// Seam: P0 gave `TerrainDecals.addTrackEdge` for WP-C's decal layer to keep the edges per object (`trackEdges`, counted). That layer draws scorch marks only, never tread geometry, so this
// subsystem always draws the marks itself and also forwards each new edge to the decal layer's books. (It once stopped drawing as soon as a non-counting decal layer was installed, which
// left tanks with no marks at all: the marks were handed to a layer that draws none.)
import { Constants, Mesh, ShaderMaterial, Texture, VertexData, type Scene } from '@babylonjs/core';
import type { LookFrame, LookSubsystem } from '@threat-command/client/look/contracts';
import type { LookSceneContext, LookSceneFactory } from '@threat-command/client/look/worldLook';
import { DEFAULT_TRACK_SPACING, DEFAULT_TRACK_WIDTH, TrackMarks } from '@threat-command/client/render/trackMarks';
import type { GroundSample } from '@threat-command/client/render/trackMarks';
import { attachLookB, frameLookB } from './lookB';
import { lookLink } from './lookLink';

/** EA passes `1.0 * MAP_XY_FACTOR` as the distance between edges. */
const EDGE_LENGTH = 10;
const MAX_VERTS = 60000;

const VERTEX = `#version 300 es
precision highp float;
in vec3 position;
in vec2 uv;
in vec4 color;
uniform mat4 worldViewProjection;
out vec2 vUv;
out vec4 vColor;
void main() { gl_Position = worldViewProjection * vec4(position, 1.0); vUv = uv; vColor = color; }`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
uniform sampler2D pic;
out vec4 fragColor;
void main() { vec4 t = texture(pic, vUv); fragColor = vec4(t.rgb * vColor.rgb, t.a * vColor.a); }`;

interface Layer { mesh: Mesh; material: ShaderMaterial; texture: Texture; pos: Float32Array; uv: Float32Array; col: Float32Array; count: number }
interface Tracked { marks: TrackMarks; path: string }

export const createTracksSubsystem: LookSceneFactory = (ctx) => {
  attachLookB(ctx);
  return new Tracks(ctx);
};

class Tracks implements LookSubsystem {
  readonly id = 'tracks' as const;
  private readonly tracked = new Map<number, Tracked>();
  private readonly layers = new Map<string, Layer>();
  private readonly loading = new Set<string>();
  private readonly scene: Scene;
  private edgesDrawn = 0;

  constructor(private readonly ctx: LookSceneContext) { this.scene = ctx.scene; }

  private layer(path: string, blob: string): Layer {
    const have = this.layers.get(path);
    if (have) return have;
    const material = new ShaderMaterial(`tracks:${path}`, this.scene, { vertexSource: VERTEX, fragmentSource: FRAGMENT }, { attributes: ['position', 'uv', 'color'], uniforms: ['worldViewProjection'], samplers: ['pic'] });
    const texture = new Texture(blob, this.scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
    texture.hasAlpha = true;
    texture.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    texture.wrapV = Constants.TEXTURE_WRAP_ADDRESSMODE;
    material.setTexture('pic', texture);
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.alphaMode = Constants.ALPHA_COMBINE;
    material.needAlphaBlending = (): boolean => true;
    material.zOffset = -1;
    const mesh = new Mesh(`tracks:${path}`, this.scene);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.alphaIndex = 4;
    mesh.material = material;
    const vd = new VertexData();
    vd.positions = new Float32Array(MAX_VERTS * 3);
    vd.uvs = new Float32Array(MAX_VERTS * 2);
    vd.colors = new Float32Array(MAX_VERTS * 4);
    vd.indices = [0, 0, 0];
    vd.applyToMesh(mesh, true);
    mesh.setEnabled(false);
    const l: Layer = { mesh, material, texture, pos: new Float32Array(MAX_VERTS * 3), uv: new Float32Array(MAX_VERTS * 2), col: new Float32Array(MAX_VERTS * 4), count: 0 };
    this.layers.set(path, l);
    return l;
  }

  update(frame: LookFrame): void {
    frameLookB(this.ctx, frame);
    const units = lookLink.units;
    const lod = frame.lod;
    const maxEdges = lod.id === 'low' ? 0 : lod.maxTankTrackEdges > 0 ? lod.maxTankTrackEdges : 100;
    const heightAt = frame.camera.heightAt;
    const ground = (x: number, y: number): GroundSample => {
      const e = 4;
      const dx = (heightAt(x + e, y) - heightAt(x - e, y)) / (2 * e);
      const dy = (heightAt(x, y + e) - heightAt(x, y - e)) / (2 * e);
      const l = Math.hypot(dx, dy, 1);
      return { z: heightAt(x, y), nx: -dx / l, ny: -dy / l, nz: 1 / l };
    };
    const limits = { maxEdges, opaqueEdges: lod.maxTankTrackOpaqueEdges > 0 ? lod.maxTankTrackOpaqueEdges : 25, fadeMs: ((lod.maxTankTrackFadeTicks > 0 ? lod.maxTankTrackFadeTicks : 900) * 1000) / 30 };
    const seen = new Set<number>();
    if (units !== null && maxEdges > 0) {
      units.forEachSkinned((id, skin, template, root, ghost) => {
        const part = template.unit.visualStates.parts.find((p) => p.trackMarks !== null && p.trackMarks.asset !== null);
        const path = part?.trackMarks?.asset;
        if (path === undefined || path === null) return;
        seen.add(id);
        let t = this.tracked.get(id);
        if (t === undefined) {
          // the mark is as wide as the distance between the TREADFX bones plus one tread (`computeTrackSpacing`)
          const a = skin.boneNode('treadfx01');
          const b = skin.boneNode('treadfx02');
          let width = DEFAULT_TRACK_SPACING;
          if (a !== null && b !== null) {
            a.computeWorldMatrix(true); b.computeWorldMatrix(true);
            width = a.getAbsolutePosition().subtract(b.getAbsolutePosition()).length() + DEFAULT_TRACK_WIDTH;
          }
          t = { marks: new TrackMarks(width, EDGE_LENGTH, limits), path };
          this.tracked.set(id, t);
          if (!this.layers.has(path) && !this.loading.has(path)) {
            this.loading.add(path);
            void template.textureBlob(path).then((blob) => { if (blob !== null) this.layer(path, blob); });
          }
        }
        t.marks.setLimits(limits);
        const x = root.position.x;
        const y = -root.position.z;
        const pose = this.ctx.poseOf(id);
        const hidden = ghost || pose === undefined || pose.masked || pose.contained || pose.dead;
        if (hidden) t.marks.addCap(x, y, ground, frame.nowMs);
        else if (!pose.airborne) {
          if (t.marks.addEdge(x, y, ground, frame.nowMs)) this.ctx.decals.addTrackEdge(id, x, y, root.rotation.y, t.marks.width, 1, frame.tick);
        } else t.marks.addCap(x, y, ground, frame.nowMs);
      });
    }
    // marks fade; a unit that is gone leaves its marks to fade
    for (const [id, t] of this.tracked) {
      t.marks.update(frame.nowMs);
      if (!seen.has(id) && t.marks.edges.length === 0) this.tracked.delete(id);
    }
    // the mesh
    for (const l of this.layers.values()) l.count = 0;
    for (const t of this.tracked.values()) {
      const l = this.layers.get(t.path);
      if (l === undefined || t.marks.edges.length < 2) continue;
      t.marks.edges.forEach((e, i) => {
        if (l.count + 2 > MAX_VERTS) return;
        const a = t.marks.opacityOf(i);
        for (const side of [0, 1]) {
          const k = l.count++;
          l.pos[k * 3] = side === 0 ? e.lx : e.rx;
          l.pos[k * 3 + 1] = side === 0 ? e.lz : e.rz;
          l.pos[k * 3 + 2] = -(side === 0 ? e.ly : e.ry);
          l.uv[k * 2] = side;
          l.uv[k * 2 + 1] = e.v;
          l.col[k * 4] = 0.8; l.col[k * 4 + 1] = 0.8; l.col[k * 4 + 2] = 0.8; l.col[k * 4 + 3] = a;
        }
      });
    }
    this.edgesDrawn = 0;
    for (const l of this.layers.values()) {
      l.mesh.setEnabled(l.count >= 4);
      if (l.count < 4) continue;
      this.edgesDrawn += l.count / 2;
      // triangle strips per unit would need breaks; indices are rebuilt per frame from each unit's run
      const idx: number[] = [];
      let base = 0;
      for (const t of this.tracked.values()) {
        if (this.layers.get(t.path) !== l || t.marks.edges.length < 2) continue;
        const n = t.marks.edges.length;
        for (let i = 0; i + 1 < n; i++) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        base += n * 2;
      }
      l.mesh.updateVerticesData('position', l.pos.subarray(0, l.count * 3));
      l.mesh.updateVerticesData('uv', l.uv.subarray(0, l.count * 2));
      l.mesh.updateVerticesData('color', l.col.subarray(0, l.count * 4));
      l.mesh.setIndices(idx);
    }
  }

  counters(): Readonly<Record<string, number>> {
    let edges = 0;
    for (const t of this.tracked.values()) edges += t.marks.edges.length;
    return { tracked: this.tracked.size, edges, drawnEdges: this.edgesDrawn, layers: this.layers.size };
  }

  dispose(): void {
    for (const l of this.layers.values()) { l.mesh.dispose(); l.material.dispose(); l.texture.dispose(); }
    this.layers.clear();
    this.tracked.clear();
  }
}
