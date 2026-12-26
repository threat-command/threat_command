// Treads, tyre lines and footprints behind 2050 units. The rules and the pool are in `packages/client/src/render/groundMarks.ts`; this file follows the drawn units (`UnitLayer.sync` hands each one in),
// lays their marks and draws the pool: one mesh, one draw call, one shader that makes the four patterns itself, no texture. A mark is uploaded once, when it is laid; its age, its fade and the pattern
// are the shader's work, so marks lying on the ground cost the CPU nothing. Off on Low detail. docs/client/ground-marks.md.
import { Buffer, Constants, Mesh, ShaderMaterial, SubMesh, Vector2, Vector3, VertexData, type AbstractEngine, type DataBuffer, type Scene, type TransformNode } from '@babylonjs/core';
import { MARK_STRIDE, MARK_STYLE, MarkPool, SURFACE, Wear, leavesMarks, printScale, takeOf, type MarkKind, type Seen, type Surface } from '@threat-command/client/render/groundMarks';
import { sunTowardSim } from '@threat-command/client/look/envLook';
import { footingOf, type Footing, type FootingPart } from './footing';
import { lookLink } from './lookLink';
import { MAP_DECAL_ALPHA_INDEX } from './mapDecals';
import type { Pose } from '../sim/snapshotStore';

/** Clear of the ground's small bumps between a mark's corners; the depth offset below does the rest. */
const RISE = 0.35;
/** A unit this far from the ground under it is on a deck or a ramp: its marks would lie on the ground below. (Over a crest at speed a vehicle leaves the ground for a moment; the snapshot calls it airborne then, and its trail has the gap a real one would.) */
const OFF_GROUND = 6;
/** A jump longer than this in one frame is not a drive (a unit set down, a restored view). */
const JUMP = 60;
/** A band is laid at least this often in a bend, radians. */
const BEND = 0.12;
/** Frames between tries to read a unit's art (it loads late, and a walker's stride shows only once it walks), and the tries before it is taken to leave no marks. */
const RETRY = 15;
const TRIES = 40;

const VERTEX = `#version 300 es
precision highp float;
in vec3 position; in vec4 mark; in vec4 tint; in float show;
uniform mat4 viewProjection; uniform vec3 uRing; // now, marks written, ring size
out vec3 vM; flat out int vKind; out vec3 vTint; out float vA; out float vAge; out vec2 vP;
void main() {
  float t = (uRing.x - tint.w) / mark.w;
  // the oldest tenth of a full ring fades before its slots are used again
  float behind = mod(uRing.y - 1.0 - float(gl_VertexID / 4), uRing.z) / uRing.z;
  float a = show * (1.0 - smoothstep(0.5, 1.0, t)) * (uRing.y > uRing.z * 0.9 ? 1.0 - smoothstep(0.9, 0.995, behind) : 1.0);
  vM = vec3(mark.xy, 0.0); vKind = int(mark.z + 0.5); vTint = tint.rgb; vA = a; vAge = t; vP = position.xz;
  gl_Position = t >= 1.0 || t < 0.0 || a <= 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : viewProjection * vec4(position, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vM; flat in int vKind; in vec3 vTint; in float vA; in float vAge; in vec2 vP;
uniform vec2 uSun; // toward the sun, scene x and z
out vec4 fragColor;
float h2(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
// how much of a pixel lies inside an edge at e, where x changes by w a pixel
float under(float x, float e, float w) { return 1.0 - smoothstep(e - w, e + w, x); }
void main() {
  float u = vM.x, v = vM.y, fu = max(fwidth(u), 0.02), fv = max(fwidth(v), 0.02);
  float press = 0.0, rim = 0.0; // pressed ground, and the lip of loose ground pushed up beside it
  // which way u and v run on the map, and so which wall of a print the sun strikes: the wall under the sun lies in its own shade, the one across from it is lit
  vec2 px = dFdx(vP), py = dFdy(vP); float det = px.x * py.y - px.y * py.x; det = abs(det) < 1e-9 ? 1e-9 : det;
  vec2 gu = vec2(py.y * dFdx(u) - px.y * dFdy(u), px.x * dFdy(u) - py.x * dFdx(u)) / det, gv = vec2(py.y * dFdx(v) - px.y * dFdy(v), px.x * dFdy(v) - py.x * dFdx(v)) / det;
  float su = dot(gu, uSun) / max(length(gu), 1e-5), sv = dot(gv, uSun) / max(length(gv), 1e-5), wall = 0.0;
  if (vKind == 0) {
    // a belt: a pressed band cut by cleats; from far the cleats blend into the band
    float au = abs(u), band = under(au, 0.84, fu), saw = abs(fract(v) - 0.5) * 2.0;
    float cut = mix(smoothstep(0.5 - fv * 2.0, 0.5 + fv * 2.0, saw), 0.5, smoothstep(0.35, 0.8, fv));
    press = band * (0.58 + 0.42 * cut);
    rim = under(au, 1.0, fu) * (1.0 - band) + band * (1.0 - cut) * 0.2;
    wall = band * smoothstep(0.35, 0.84, au) * sign(u) * su;
  } else if (vKind == 1) {
    // a tyre: a thin continuous line with a fine chevron
    float au = abs(u), band = under(au, 0.8, fu), saw = abs(fract(v + au * 0.45) - 0.5) * 2.0;
    float cut = mix(smoothstep(0.35 - fv * 2.0, 0.35 + fv * 2.0, saw), 0.65, smoothstep(0.3, 0.7, fv));
    press = band * (0.62 + 0.38 * cut);
    rim = under(au, 1.0, fu) * (1.0 - band) * 0.8;
    wall = band * smoothstep(0.2, 0.8, au) * sign(u) * su;
  } else if (vKind == 2) {
    // a boot: the sole and, behind it, the heel (v runs from the heel, 0, to the toe, 1)
    vec2 q = vec2(u, v * 2.0 - 1.0); float w = max(fu, fv * 2.0);
    float ball = length((q - vec2(0.0, 0.32)) / vec2(0.78, 0.62)), heel = length((q - vec2(0.0, -0.66)) / vec2(0.6, 0.3));
    // the ground it scuffs round the sole is what still shows from the height the game is played at
    press = max(max(under(ball, 1.0, w * 1.4), under(heel, 1.0, w * 2.2)), 0.5 * (1.0 - smoothstep(0.55, 1.0, length(q))));
    wall = press * (q.x * su + q.y * sv);
  } else {
    // a walker's pad: a deep blunt print with a lip round it
    vec2 q = vec2(u, v * 2.0 - 1.0); float w = max(fu, fv * 2.0), d = pow(pow(abs(q.x), 3.0) + pow(abs(q.y), 3.0), 1.0 / 3.0);
    float pad = under(d, 0.74, w); press = pad * (0.8 + 0.2 * under(abs(q.y - 0.1), 0.1, w));
    rim = under(d, 0.98, w) * (1.0 - pad);
    wall = pad * smoothstep(0.2, 0.74, d) * (q.x * su + q.y * sv) / max(d, 0.01);
  }
  // an old mark breaks up in patches, as wind and grass take it back
  float worn = smoothstep(0.5, 1.15, vAge), keep = smoothstep(worn * 1.35 - 0.5, worn * 1.35, vn(vP / 5.0) * 0.7 + vn(vP / 1.7) * 0.3);
  float a = vA * keep, dark = min(0.92, press * (1.0 + 0.45 * max(wall, 0.0))) * a, lift = (rim * 0.55 + max(-wall, 0.0) * 0.5) * a;
  if (dark + lift < 0.004) discard;
  // premultiplied: the pressed part covers the ground with the tint, the lip adds a little of its light
  fragColor = vec4(vTint * dark + vTint * lift * 1.3, dark + lift * 0.18);
}`;

/** What the unit layer knows of a drawn unit. */
export interface MarkedView { root: TransformNode; skin: { drawn: boolean; footingParts: readonly FootingPart[] } | null }
export interface MarkedInfo { kinds: readonly string[]; geometry: { majorRadius: number } }

interface Trail {
  /** The last edge or print, on the map. */
  x: number; y: number; yaw: number;
  /** Its corners in scene space, six numbers a lane, null before the first. */
  edge: number[] | null;
  template: string;
  /** Where the pattern is along the trail, and which foot is next. */
  v: number; side: 1 | -1;
  seen: number;
}

const RING = new Vector3();
const EVERYWHERE: Seen = () => true;
/** Pattern length along the trail, world units: one cleat, one chevron. */
const PITCH: Readonly<Record<'belt' | 'tyre', number>> = { belt: 2.7, tyre: 1.8 };

export class GroundMarks {
  readonly pool: MarkPool;
  private readonly wear = new Wear();
  private readonly trails = new Map<number, Trail>();
  private readonly footings = new Map<string, { at: Footing | null; tries: number; next: number }>();
  private readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  private readonly verts: Buffer;
  private readonly show: Buffer;
  private readonly engine: AbstractEngine;
  private readonly sub: SubMesh;
  private now = 0;
  private frame = 0;
  private seenRev: number | undefined;
  private seen: Seen = EVERYWHERE;
  /** QA: hides the marks without forgetting them (before and after pictures of one frame, the frame cost). */
  hidden = false;

  constructor(scene: Scene, cap?: number) {
    const pool = this.pool = new MarkPool(cap);
    this.engine = scene.getEngine();
    const mesh = this.mesh = new Mesh('ground-marks', scene);
    const vd = new VertexData();
    vd.positions = new Float32Array(pool.cap * 12);
    const idx = new Uint32Array(pool.cap * 6);
    for (let s = 0; s < pool.cap; s++) idx.set([s * 4, s * 4 + 1, s * 4 + 2, s * 4 + 1, s * 4 + 3, s * 4 + 2], s * 6);
    vd.indices = idx;
    vd.applyToMesh(mesh);
    // the buffers keep the pool's own arrays as their data, so Babylon refills them after a lost context; a new mark goes up on its own (`upload`)
    this.verts = new Buffer(this.engine, pool.verts, true, MARK_STRIDE);
    this.show = new Buffer(this.engine, pool.show, true, 1);
    mesh.setVerticesBuffer(this.verts.createVertexBuffer('position', 0, 3));
    mesh.setVerticesBuffer(this.verts.createVertexBuffer('mark', 3, 4));
    mesh.setVerticesBuffer(this.verts.createVertexBuffer('tint', 7, 4));
    mesh.setVerticesBuffer(this.show.createVertexBuffer('show', 0, 1));
    mesh.subMeshes = [];
    this.sub = new SubMesh(0, 0, pool.cap * 4, 0, 0, mesh, undefined, false);
    this.sub.setBoundingInfo(mesh.getBoundingInfo()); // a part of a mesh has no bounds of its own; the transparent sort asks for them
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.receiveShadows = false;
    mesh.alphaIndex = MAP_DECAL_ALPHA_INDEX + 1; // on the ground, the roads and the map's own decals; under the fields, the beams and the dust
    mesh.freezeWorldMatrix();
    const mat = this.mat = new ShaderMaterial('ground-marks', scene, { vertexSource: VERTEX, fragmentSource: FRAGMENT }, { attributes: ['position', 'mark', 'tint', 'show'], uniforms: ['viewProjection', 'uRing', 'uSun'], needAlphaBlending: true });
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.zOffset = -4;
    mat.zOffsetUnits = -4;
    mat.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    const sun = sunTowardSim(0); // along the ground, sim axes: north is scene -z
    mat.setVector2('uSun', new Vector2(sun[0], -sun[1]));
    mesh.material = mat;
    mesh.setEnabled(false);
  }

  /**
   * One drawn unit, once a frame: lays what it has covered since its last mark. `template` is what it is drawn as, so a decoy or a disguised unit leaves the marks of its picture. A unit not handed in
   * for a frame (out of sight, inside a transport) starts a new trail when it is back: nothing joins the two places it was seen at.
   */
  follow(pose: Pose, template: string, view: MarkedView, info: MarkedInfo | undefined, foreign: boolean): void {
    if (lookLink.frame?.lod.id === 'low' || info === undefined || !leavesMarks(pose)) return;
    let t = this.trails.get(pose.id);
    if (t === undefined || t.template !== template || Math.hypot(pose.x - t.x, pose.y - t.y) > JUMP) {
      t = { x: pose.x, y: pose.y, yaw: pose.yaw, edge: null, template, v: 0, side: 1, seen: this.frame };
      this.trails.set(pose.id, t);
      return;
    }
    t.seen = this.frame;
    const dx = pose.x - t.x, dy = pose.y - t.y, d = Math.hypot(dx, dy);
    if (d < 1) return;
    const foot = this.footing(template, view, info);
    if (foot === null) return;
    if (foot.kind === 'step') {
      if (d < foot.every / 2) return;
      this.print(t, pose, foot, dx / d, dy / d, info.kinds.includes('infantry') ? 'foot' : 'pad', foreign);
    } else {
      let bend = Math.abs(pose.yaw - t.yaw) % (Math.PI * 2);
      if (bend > Math.PI) bend = Math.PI * 2 - bend;
      // a mark ends under the middle of the hull, which hides the piece still to come
      if (t.edge !== null && d < Math.max(5, Math.min(14, info.geometry.majorRadius * 0.8)) && !(bend > BEND && d >= 3)) return;
      this.band(t, pose, foot, d, foreign);
    }
    t.x = pose.x; t.y = pose.y; t.yaw = pose.yaw;
  }

  /** The end of the frame: ages the marks by `dt` seconds of game time (0 while the game is paused), hides an enemy's where the viewer lost sight, and hands the new ones to the GPU. */
  update(dt: number, seen?: Seen, seenRev?: number): void {
    this.now += dt;
    this.seen = seen ?? EVERYWHERE;
    for (const [id, t] of this.trails) if (t.seen !== this.frame) this.trails.delete(id);
    this.frame++;
    const low = lookLink.frame?.lod.id === 'low';
    if (low && this.pool.head > 0) this.clear();
    const { pool } = this;
    if (seenRev === undefined || seenRev !== this.seenRev) {
      this.seenRev = seenRev;
      if (pool.look(this.now, this.seen)) this.upload(this.show, pool.show, 0, pool.show.length);
    }
    for (const [from, n] of pool.takeWritten()) {
      this.upload(this.verts, pool.verts, from * 4 * MARK_STRIDE, n * 4 * MARK_STRIDE);
      this.upload(this.show, pool.show, from * 4, n * 4);
    }
    const span = low || this.hidden ? null : pool.span(this.now);
    this.mesh.setEnabled(span !== null);
    if (span === null) return;
    this.sub.indexStart = span[0] * 6;
    this.sub.indexCount = span[1] * 6;
    this.mat.setVector3('uRing', RING.copyFromFloats(this.now, pool.head, pool.cap));
  }

  clear(): void {
    this.pool.clear();
    this.wear.clear();
    this.trails.clear();
    this.now = 0;
    this.mesh.setEnabled(false);
  }

  /** Marks alive and shown (tests and QA). */
  counters(): { alive: number; shown: number; trails: number } { return { ...this.pool.count(this.now), trails: this.trails.size }; }

  dispose(): void { this.mesh.dispose(); this.mat.dispose(); this.verts.dispose(); this.show.dispose(); }

  private upload(to: Buffer, data: Float32Array, from: number, count: number): void {
    const buffer = to.getBuffer() as DataBuffer | null;
    if (buffer !== null) this.engine.updateDynamicVertexBuffer(buffer, data.subarray(from, from + count), from * 4);
  }

  private footing(template: string, view: MarkedView, info: MarkedInfo): Footing | null {
    let f = this.footings.get(template);
    if (f === undefined) this.footings.set(template, f = { at: null, tries: 0, next: 0 });
    if (f.at !== null || f.tries >= TRIES || this.frame < f.next || view.skin === null || !view.skin.drawn) return f.at;
    f.next = this.frame + RETRY;
    f.tries++;
    f.at = footingOf(view.root, view.skin.footingParts, info.kinds.includes('infantry'));
    return f.at;
  }

  private heightAt(x: number, y: number, z: number): number { return lookLink.frame?.camera.heightAt(x, y) ?? z; }

  /** What the ground under the unit takes of a mark of this kind; 0 on a deck or a ramp above it. */
  private take(kind: MarkKind, pose: Pose, surface: Surface): number {
    return Math.abs(pose.z - this.heightAt(pose.x, pose.y, pose.z)) > OFF_GROUND ? 0 : takeOf(kind, surface);
  }

  private tint(surface: Surface, x: number, y: number): [number, number, number] {
    const c = SURFACE[surface].tint, l = lookLink.ground?.light(x, y);
    return l === undefined ? [c[0], c[1], c[2]] : [c[0] * l[0], c[1] * l[1], c[2] * l[2]];
  }

  private band(t: Trail, pose: Pose, foot: Extract<Footing, { kind: 'belt' | 'tyre' }>, d: number, foreign: boolean): void {
    const surface = lookLink.ground?.surface(pose.x, pose.y) ?? 'dirt', take = this.take(foot.kind, pose, surface);
    if (take === 0) { t.edge = null; return; }
    const nx = -Math.sin(pose.yaw), ny = Math.cos(pose.yaw);
    const edge: number[] = [];
    for (const lane of foot.lanes) for (const side of [-1, 1]) {
      const o = lane.offset + lane.half * side * 1.12, x = pose.x + nx * o, y = pose.y + ny * o; // the pattern leaves a margin for the lip
      edge.push(x, this.heightAt(x, y, pose.z) + RISE, -y);
    }
    const was = t.edge;
    t.edge = edge;
    if (was === null || was.length !== edge.length) return; // the first edge of a trail: there is nothing to join it to
    const v1 = t.v + d / PITCH[foot.kind], tint = this.tint(surface, pose.x, pose.y);
    foot.lanes.forEach((lane, i) => {
      const strength = this.wear.take(pose.x + nx * lane.offset, pose.y + ny * lane.offset, MARK_STYLE[foot.kind].strength * take, this.now);
      this.pool.add({ kind: foot.kind, corners: [...was.slice(i * 6, i * 6 + 6), ...edge.slice(i * 6, i * 6 + 6)], v0: t.v, v1, strength, tint, ax: t.x, ay: t.y, bx: pose.x, by: pose.y, foreign }, this.now, this.seen);
    });
    t.v = v1 % 1024;
  }

  /** One print under the foot that has just come down, turned the way the unit is going. */
  private print(t: Trail, pose: Pose, foot: Extract<Footing, { kind: 'step' }>, fx: number, fy: number, kind: 'foot' | 'pad', foreign: boolean): void {
    const side = t.side;
    t.side = side === 1 ? -1 : 1;
    const cx = pose.x - fy * foot.offset * side, cy = pose.y + fx * foot.offset * side;
    const surface = lookLink.ground?.surface(cx, cy) ?? 'dirt', take = this.take(kind, pose, surface);
    if (take === 0) return;
    const grow = printScale(kind, surface), h = foot.half * grow, l = foot.long * grow;
    const corners: number[] = [];
    for (const along of [-l, l]) for (const out of [-h, h]) {
      const x = cx + fx * along - fy * out, y = cy + fy * along + fx * out;
      corners.push(x, this.heightAt(x, y, pose.z) + RISE, -y);
    }
    const strength = this.wear.take(cx, cy, MARK_STYLE[kind].strength * take, this.now);
    this.pool.add({ kind, corners, v0: 0, v1: 1, strength, tint: this.tint(surface, cx, cy), ax: pose.x, ay: pose.y, bx: cx, by: cy, foreign }, this.now, this.seen);
  }
}
