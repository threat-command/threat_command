// Owner: WP-B (Models in motion, shadows, special draws and road junctions). The special draws: W3DLaserDraw (25), W3DProjectileStreamDraw (7) and W3DTracerDraw (plan 5.5). W3DRopeDraw and
// W3DPoliceCarDraw are carried as renderers by the importer and not drawn yet (one object and three objects).
//
//  * Lasers. The sim creates no laser objects, so the beam is drawn from the `weaponFired` event: from the fire bone of the barrel to the target, for the weapon's laser (the unit's
//    `weaponLasers` note, found by the importer from `LaserName`), for `MaxIntensityLifetime + FadeLifetime` frames. `NumBeams` overlapping ribbons from the inner to the outer width and colour,
//    `Segments` and `ArcHeight` bend it as `W3DLaserDraw::doDrawModule` does, the texture tiles along it and scrolls.
//  * Streams. A weapon with a `ProjectileStreamName` (the Dragon tank's flame, the toxin sprayers) draws a line through its live projectiles, oldest first, at most 20 and `MaxSegments` of them.
//    The sim keeps those ids inside the stream object and does not put them in the snapshot, so they are collected here from `projectileLaunched`.
//  * Tracers. An object whose draw is a tracer is drawn as a short bright streak behind it along its motion.
// All of it is ribbons of camera-facing quads, additive, one dynamic mesh per picture.
import { Constants, Mesh, ShaderMaterial, Texture, VertexData, Vector3, type Scene } from '@babylonjs/core';
import type { LookEventOf, LookFrame, LookSubsystem } from '@threat-command/client/look/contracts';
import type { LookSceneContext, LookSceneFactory } from '@threat-command/client/look/worldLook';
import { laserOfWeapon, streamOfWeapon } from '@threat-command/client/render/partNotes';
import type { LaserLook, StreamLook } from '@threat-command/client/render/partNotes';
import { arcPoint, laserLayers, laserWidthScale } from '@threat-command/client/render/beamMath';
import { attachLookB, frameLookB } from './lookB';
import { lookLink } from './lookLink';
import { ObjectiveLook } from './objectiveLook';

const MAX_VERTS = 24000;
const MAX_STREAM = 20;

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
uniform float hasPic;
out vec4 fragColor;
void main() {
  // additive, W3D's ONE / ONE: the picture times the layer's colour (the alpha of a layer only shapes its colour, see laserLayers); a picture with an alpha channel is premultiplied by it
  vec3 c = hasPic > 0.5 ? texture(pic, vUv).rgb * (texture(pic, vUv).a < 0.99 ? texture(pic, vUv).a : 1.0) : vec3(1.0 - abs(vUv.x - 0.5) * 2.0);
  fragColor = vec4(c * vColor.rgb, 1.0);
}`;

interface Batch { mesh: Mesh; material: ShaderMaterial; texture: Texture | null; pos: Float32Array; uv: Float32Array; col: Float32Array; idx: number[]; count: number }
interface LaserShot { source: number; slot: 'primary' | 'secondary' | 'tertiary'; barrel: number; look: LaserLook; target: number | null; end: [number, number, number]; bornMs: number; lifeMs: number; path: string }
interface Stream { source: number; slot: string; look: StreamLook; ids: number[]; path: string }

export const createBeamsSubsystem: LookSceneFactory = (ctx) => {
  attachLookB(ctx);
  return new Beams(ctx);
};

class Beams implements LookSubsystem {
  readonly id = 'beams' as const;
  private readonly lasers: LaserShot[] = [];
  private readonly streams = new Map<string, Stream>();
  private readonly batches = new Map<string, Batch>();
  private readonly blobs = new Map<string, string | null>();
  private readonly scene: Scene;
  private ribbons = 0;
  private readonly cam = new Vector3();
  /** The Drone Tower's drones and the Misfire Cannon's recoil (`objectiveLook.ts`): special draws of two structures, switched with the beams. */
  private readonly objectives: ObjectiveLook;

  constructor(private readonly ctx: LookSceneContext) {
    this.scene = ctx.scene;
    this.objectives = new ObjectiveLook(ctx);
    const bus = (ctx as unknown as { bus?: import('@threat-command/client/look/bus').LookBus }).bus;
    bus?.on('weaponFired', (e) => { this.onFired(e); if (this.ctx.isOn('beams')) this.objectives.onFired(e); });
    bus?.on('projectileLaunched', (e) => this.onLaunched(e));
  }

  private batch(path: string): Batch | null {
    const have = this.batches.get(path);
    if (have) return have;
    const blob = this.blobs.get(path);
    if (blob === undefined) return null; // still loading, or never asked
    const material = new ShaderMaterial(`beams:${path}`, this.scene, { vertexSource: VERTEX, fragmentSource: FRAGMENT }, { attributes: ['position', 'uv', 'color'], uniforms: ['worldViewProjection', 'hasPic'], samplers: ['pic'] });
    let texture: Texture | null = null;
    if (blob !== null) {
      texture = new Texture(blob, this.scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
      texture.hasAlpha = true;
      texture.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      texture.wrapV = Constants.TEXTURE_WRAP_ADDRESSMODE;
      material.setTexture('pic', texture);
    }
    material.setFloat('hasPic', blob === null ? 0 : 1);
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.alphaMode = Constants.ALPHA_ONEONE;
    material.needAlphaBlending = (): boolean => true;
    const mesh = new Mesh(`beams:${path}`, this.scene);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.alphaIndex = 20;
    mesh.material = material;
    const vd = new VertexData();
    vd.positions = new Float32Array(MAX_VERTS * 3);
    vd.uvs = new Float32Array(MAX_VERTS * 2);
    vd.colors = new Float32Array(MAX_VERTS * 4);
    vd.indices = [0, 0, 0];
    vd.applyToMesh(mesh, true);
    mesh.setEnabled(false);
    const b: Batch = { mesh, material, texture, pos: new Float32Array(MAX_VERTS * 3), uv: new Float32Array(MAX_VERTS * 2), col: new Float32Array(MAX_VERTS * 4), idx: [], count: 0 };
    this.batches.set(path, b);
    return b;
  }

  private want(path: string, template: import('./skin').SkinTemplate | undefined, texture: string | null): void {
    if (this.blobs.has(path)) return;
    this.blobs.set(path, null);
    if (texture === null || template === undefined) { this.batch(path); return; }
    void template.textureBlob(texture).then((blob) => {
      this.blobs.set(path, blob);
      this.batches.get(path)?.mesh.dispose();
      this.batches.delete(path);
      this.batch(path);
    });
    // until the picture arrives the beam is the plain gradient
    this.batch(path);
  }

  private onFired(e: LookEventOf<'weaponFired'>): void {
    const units = lookLink.units;
    if (units === null || !this.ctx.isOn('beams')) return;
    const s = units.skinOf(e.source);
    if (s === null) return;
    const laser = laserOfWeapon(s.template.notes, e.weapon);
    if (laser === null) return;
    const path = `${s.template.id}|${laser.object}`;
    this.want(path, s.template, laser.texture);
    let target: number | null = null;
    let end: [number, number, number] = [0, 0, 0];
    if (e.target.kind === 'object') {
      target = e.target.id;
      const p = this.ctx.poseOf(e.target.id);
      if (p !== undefined) end = [p.x, p.y, p.z + 6];
    } else end = [e.target.pos.x, e.target.pos.y, e.target.pos.z];
    const frames = Math.max(8, laser.maxIntensityFrames + laser.fadeFrames);
    this.lasers.push({ source: e.source, slot: e.slot, barrel: e.barrel, look: laser, target, end, bornMs: performance.now(), lifeMs: (frames / 30) * 1000, path });
    if (this.lasers.length > 200) this.lasers.shift();
  }

  private onLaunched(e: LookEventOf<'projectileLaunched'>): void {
    const units = lookLink.units;
    if (units === null || !this.ctx.isOn('beams')) return;
    const s = units.skinOf(e.source);
    if (s === null) return;
    const look = streamOfWeapon(s.template.notes, e.weapon);
    if (look === null) return;
    const key = `${e.source}|${e.weapon}`;
    let st = this.streams.get(key);
    if (st === undefined) {
      const path = `${s.template.id}|${look.object}`;
      this.want(path, s.template, look.texture);
      st = { source: e.source, slot: 'primary', look, ids: [], path };
      this.streams.set(key, st);
    }
    st.ids.push(e.projectile);
    while (st.ids.length > MAX_STREAM - 1) st.ids.shift();
  }

  update(frame: LookFrame): void {
    frameLookB(this.ctx, frame);
    this.objectives.update(this.ctx.isOn('beams'));
    for (const b of this.batches.values()) { b.count = 0; b.idx.length = 0; }
    this.ribbons = 0;
    const cam = this.scene.activeCamera;
    if (cam === null || !this.ctx.isOn('beams')) { for (const b of this.batches.values()) b.mesh.setEnabled(false); return; }
    this.cam.copyFrom(cam.globalPosition);
    const now = performance.now();
    // lasers
    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const l = this.lasers[i] as LaserShot;
      const age = now - l.bornMs;
      if (age > l.lifeMs) { this.lasers.splice(i, 1); continue; }
      const b = this.batch(l.path);
      if (b === null) continue;
      const start = this.ctx.bones.locate(l.source, `fx:${l.slot}:${l.barrel}`);
      if (start === null) continue;
      if (l.target !== null) { const p = this.ctx.poseOf(l.target); if (p !== undefined && !p.dead) l.end = [p.x, p.y, p.z + 6]; }
      this.addLaser(b, l, [start.x, start.y, start.z], age / 1000, frame.camera.heightAt);
    }
    // streams
    for (const [key, st] of this.streams) {
      st.ids = st.ids.filter((id) => this.ctx.poseOf(id) !== undefined && !(this.ctx.poseOf(id)?.dead ?? true));
      if (st.ids.length === 0) { if (!this.ctx.poseOf(st.source)) this.streams.delete(key); continue; }
      const b = this.batch(st.path);
      if (b === null) continue;
      const pts: [number, number, number][] = [];
      const from = this.ctx.bones.locate(st.source, 'fx:primary:0');
      if (from !== null) pts.push([from.x, from.y, from.z]);
      for (const id of st.ids) { const p = this.ctx.poseOf(id); if (p !== undefined) pts.push([p.x, p.y, p.z]); }
      const cap = st.look.maxSegments > 0 ? st.look.maxSegments + 1 : pts.length;
      this.addPolyline(b, pts.slice(-cap), st.look.width, [1, 1, 1, 1], st.look.tileFactor, (now / 1000) * st.look.scrollRate * 0.001 * 1000);
    }
    for (const b of this.batches.values()) {
      b.mesh.setEnabled(b.count >= 4);
      if (b.count < 4) continue;
      b.mesh.updateVerticesData('position', b.pos.subarray(0, b.count * 3));
      b.mesh.updateVerticesData('uv', b.uv.subarray(0, b.count * 2));
      b.mesh.updateVerticesData('color', b.col.subarray(0, b.count * 4));
      b.mesh.setIndices(b.idx);
    }
  }

  /** `W3DLaserDraw::doDrawModule`: the points of each segment (an arc of `arcHeight` when the laser has several segments), then one ribbon per layer from the outer to the inner. */
  private addLaser(b: Batch, l: LaserShot, start: [number, number, number], ageSec: number, heightAt: (x: number, y: number) => number): void {
    const look = l.look;
    const scale = laserWidthScale(look, ageSec * 30);
    if (scale <= 0) return;
    const layers = laserLayers(look);
    for (let seg = 0; seg < look.segments; seg++) {
      const p0 = look.arcHeight > 0 && look.segments > 1 ? arcPoint(start, l.end, look, seg, false, heightAt) : start;
      const p1 = look.arcHeight > 0 && look.segments > 1 ? arcPoint(start, l.end, look, seg, true, heightAt) : l.end;
      for (let k = layers.length - 1; k >= 0; k--) {
        const layer = layers[k] as { width: number; color: [number, number, number, number] };
        const width = Math.max(0.05, layer.width * scale);
        const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
        // a negative TilingScalar runs the picture the other way along the beam (the Crusader's laser has -3): keep the sign, only the size is bounded
        const raw = look.tile && look.texture !== null ? (len / Math.max(0.05, width)) * look.tilingScalar : 1;
        const tile = Math.abs(raw) < 0.01 ? 0.01 : raw;
        this.addPolyline(b, [p0, p1], width, [layer.color[0], layer.color[1], layer.color[2], layer.color[3] * Math.min(1, scale)], tile, (ageSec * look.scrollRate * 0.001));
      }
    }
  }

  private addPolyline(b: Batch, pts: [number, number, number][], width: number, color: [number, number, number, number], tile: number, scroll: number): void {
    if (pts.length < 2) return;
    this.ribbons++;
    // scene axes: sim (x, y, z) is (x, z, -y)
    const sc = (p: [number, number, number]): [number, number, number] => [p[0], p[2], -p[1]];
    const total = pts.reduce((n, p, i) => (i === 0 ? 0 : n + Math.hypot(p[0] - (pts[i - 1] as number[])[0]!, p[1] - (pts[i - 1] as number[])[1]!, p[2] - (pts[i - 1] as number[])[2]!)), 0) || 1;
    let run = 0;
    const first = b.count;
    for (let i = 0; i < pts.length; i++) {
      if (b.count + 2 > MAX_VERTS) return;
      const p = sc(pts[i] as [number, number, number]);
      const q = sc(pts[Math.min(pts.length - 1, i + 1)] as [number, number, number]);
      const r = sc(pts[Math.max(0, i - 1)] as [number, number, number]);
      let dx = q[0] - r[0], dy = q[1] - r[1], dz = q[2] - r[2];
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
      const vx = this.cam.x - p[0], vy = this.cam.y - p[1], vz = this.cam.z - p[2];
      let sx = dy * vz - dz * vy, sy = dz * vx - dx * vz, sz = dx * vy - dy * vx;
      const sl = Math.hypot(sx, sy, sz) || 1;
      const h = width / 2 / sl;
      sx *= h; sy *= h; sz *= h;
      if (i > 0) run += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1], pts[i]![2] - pts[i - 1]![2]);
      const v = (run / total) * tile + scroll;
      for (const side of [-1, 1]) {
        const k = b.count++;
        b.pos[k * 3] = p[0] + side * sx; b.pos[k * 3 + 1] = p[1] + side * sy; b.pos[k * 3 + 2] = p[2] + side * sz;
        b.uv[k * 2] = side < 0 ? 0 : 1; b.uv[k * 2 + 1] = v;
        b.col[k * 4] = color[0]; b.col[k * 4 + 1] = color[1]; b.col[k * 4 + 2] = color[2]; b.col[k * 4 + 3] = color[3];
      }
    }
    for (let i = 0; i + 1 < pts.length; i++) { const a = first + i * 2; b.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }

  counters(): Readonly<Record<string, number>> {
    const o = this.objectives.stats;
    return { lasers: this.lasers.length, streams: this.streams.size, ribbons: this.ribbons, batches: this.batches.size, droneTowers: o.towers, drones: o.drones, dronesOut: o.out, cannons: o.cannons, recoiling: o.recoiling };
  }

  dispose(): void {
    this.objectives.dispose();
    for (const b of this.batches.values()) { b.mesh.dispose(); b.material.dispose(); b.texture?.dispose(); }
    this.batches.clear();
  }
}
