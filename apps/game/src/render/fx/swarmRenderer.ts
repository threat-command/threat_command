// Owner: WP-A (Particles and FX). Draws the Nanite Cloud's motes (docs/client/fx.md "The Nanite Cloud"). What a mote is and where it goes is `packages/client/src/fx/swarmLook.ts`
// (`SWARM_MOTION`, tested as the text it is); this file puts it in a vertex shader and draws it.
//
// One thin-instanced quad a mote, all in one draw call a cloud. The instance buffers hold the motes' eight random numbers, written once and never again: every frame sets a few uniforms and
// nothing else, so a cloud costs the page the same whether it has 4,000 motes or 20,000, and allocates nothing. No texture: a mote's shape is worked out in the fragment shader, so there is
// nothing to load and nothing to rebuild by hand after a context loss (Babylon restores the buffers and the program itself).
//
// A mote is half a world unit wide, drawn along its own path on the screen and never under a pixel across: from the zoomed-out view a glinting fleck, close by a small swept machine with one
// lit eye. It is premultiplied: a flake of steel that covers what is behind it
// (so the swarm shows on snow and sand) with light added on top (so it shows on dark ground): a glint in the owner's colour when it turns, and an ember when it is carrying something off.
import { Constants, Mesh, ShaderMaterial, Vector2, Vector3, VertexData } from '@babylonjs/core';
import type { Scene } from '@babylonjs/core';
import { SWARM_IN, SWARM_MOTES, SWARM_MOTION, SWARM_OUT, SWARM_SLOTS, DIVE_SHARE, SPARK_SHARE, swarmBudget, swarmSeeds } from '@threat-command/client/fx/index';
import type { LiveField } from '@threat-command/client/fx/index';

/** The most the land's lean lifts or drops the edge of the swarm, world units. */
const LEAN_MAX = 60;

const VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec2 position;
in vec4 iA;
in vec4 iB;
uniform mat4 viewProjection;
uniform vec3 uCentre;
uniform vec2 uSlope;
uniform vec2 uScreen;
uniform vec2 uVel;
uniform float uTime;
uniform float uAge;
uniform float uLeft;
uniform float uSeed;
uniform float uRadius;
uniform vec4 uAt[${SWARM_SLOTS}];
uniform vec4 uSize[${SWARM_SLOTS}];
uniform vec3 uOwner;
out vec2 vP;
out vec4 vBody;
out vec3 vLight;
out vec3 vNear;
void motion(${SWARM_IN.map((n) => `float ${n}`).join(', ')}, ${SWARM_OUT.map((n) => `out float ${n}`).join(', ')}) {
${SWARM_MOTION}
}
// a mote's place on the screen, in clip space
vec4 place(float back, vec4 at, vec4 size, out vec3 share, out vec2 look) {
  float x; float y; float z; float a; float heat;
  motion(iA.x, iA.y, iA.z, iA.w, iB.x, iB.y, iB.z, iB.w, uTime - back, uAge < 0.0 ? -1.0 : max(0.0, uAge - back), uLeft + back, uSeed, uVel.x, uVel.y,
    at.x, at.y, at.z, size.x, size.y, at.w, x, y, z, a, heat);
  share = vec3(x, y, z);
  look = vec2(a, heat);
  // sim (x, y, z) is Babylon (x, z, -y); the ground under the swarm leans with the land
  float ground = clamp(uSlope.x * x + uSlope.y * y, -${LEAN_MAX.toFixed(1)}, ${LEAN_MAX.toFixed(1)});
  return viewProjection * vec4(uCentre.x + x * uRadius, uCentre.y + ground + z, uCentre.z - y * uRadius, 1.0);
}
void main() {
  float slot = iB.x < ${DIVE_SHARE.toFixed(2)} ? iB.x / ${DIVE_SHARE.toFixed(2)} : (iB.x - ${DIVE_SHARE.toFixed(2)}) / ${SPARK_SHARE.toFixed(2)};
  int s = min(${SWARM_SLOTS - 1}, int(slot * ${SWARM_SLOTS.toFixed(1)}));
  vec4 at = iB.x < ${(DIVE_SHARE + SPARK_SHARE).toFixed(2)} ? uAt[s] : vec4(0.0);
  vec4 size = iB.x < ${(DIVE_SHARE + SPARK_SHARE).toFixed(2)} ? uSize[s] : vec4(0.0);
  vec3 share; vec2 look; vec3 was; vec2 wasLook;
  vec4 p = place(0.0, at, size, share, look);
  vec4 q = place(1.3, at, size, was, wasLook);
  float alpha = look.x;
  if (alpha <= 0.003 || p.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vP = vec2(0.0); vBody = vec4(0.0); vLight = vec3(0.0); vNear = vec3(0.0); return; }
  bool spark = iB.x >= ${DIVE_SHARE.toFixed(2)} && iB.x < ${(DIVE_SHARE + SPARK_SHARE).toFixed(2)};
  // half width and half length on the screen: along the path the mote flew in the last moment
  vec2 half2 = uScreen * 0.5;
  float unit = length(vec3(viewProjection[0][0], viewProjection[1][0], viewProjection[2][0]));
  float px = unit / p.w * half2.x;
  float least = max(0.5, uScreen.y / 2500.0);
  float big = spark ? 0.20 : 0.24 + 0.26 * iB.z * iB.z;
  float hw = max(least, big * px);
  alpha *= min(1.0, 0.55 + 0.45 * big * px / least);
  vec2 d = q.w > 0.0 ? (p.xy / p.w - q.xy / q.w) * half2 : vec2(0.0);
  float len = length(d);
  vec2 dir = len > 0.05 ? d / len : vec2(1.0, 0.0);
  // near enough to be seen as a thing (over about two screen pixels to the side) it is a machine, not a streak
  float near = spark ? 0.0 : smoothstep(2.7, 4.2, hw / least);
  float hl = mix(hw * 1.35 + min(len * 0.42, hw * (spark ? 7.0 : 3.6)), hw * 1.75, near);
  vNear = vec3(near, hw, hl);
  vec2 off = dir * position.x * 2.0 * hl + vec2(-dir.y, dir.x) * position.y * 2.0 * hw;
  gl_Position = vec4(p.xy + off / half2 * p.w, p.zw);
  vP = position * 2.0;

  // steel, light on one side of the swarm's waves and dark on the other, as the motes turn together
  float turn = 0.5 + 0.5 * sin(5.0 * share.x + 3.4 * share.y - 0.115 * uTime + uSeed * 6.0);
  // (one in five is a dark one: they are what shows on snow and salt)
  float tone = clamp(0.25 + 0.55 * turn + 0.45 * (iA.w - 0.5), 0.0, 1.0) * (iB.w < 0.2 ? 0.0 : 1.0);
  vec3 steel = mix(vec3(0.07, 0.10, 0.14), vec3(0.64, 0.75, 0.84), tone);
  float own = 0.5 + 0.5 * sin(uTime * (0.16 + 0.30 * iB.y) + iB.z * 41.0);
  own = own * own; own = own * own; own = own * own;
  float sheen = turn * turn; sheen = sheen * sheen; sheen = sheen * sheen;
  float glint = 1.15 * own + 0.55 * sheen * step(0.45, iA.z);
  vec3 cold = iA.x < 0.36 ? mix(vec3(1.0), uOwner, 0.72) : vec3(0.74, 0.92, 1.0);
  vec3 ember = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.70, 0.34), iA.w);
  float heat = look.y;
  vBody = vec4(mix(steel, vec3(0.35, 0.16, 0.05), heat), spark ? 0.25 : 0.80) ;
  vBody.a *= alpha;
  vLight = (cold * glint * (1.0 - heat) + ember * heat * (spark ? 1.5 : 1.05)) * alpha;
}
`;
const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 vP;
in vec4 vBody;
in vec3 vLight;
in vec3 vNear;
out vec4 fragColor;
void main() {
  // far off: a fleck pointed at both ends, along its path
  float d = abs(vP.x) * 0.82 + vP.y * vP.y * 0.9;
  float shape = 1.0 - smoothstep(0.55, 1.0, d);
  vec3 body = vBody.rgb * (vP.y > 0.0 ? 1.14 : 0.80);
  vec3 light = vLight * shape;
  if (vNear.x > 0.0) {
    // near: a swept wing with a notched tail, one side in the light, a dark spine, and its light in one eye and along the leading edge
    float side = abs(vP.y);
    float nose = (0.46 * (1.0 - vP.x) - side) * vNear.y;
    float tail = (vP.x + 0.22 + 0.78 * side) * vNear.z;
    float wing = clamp(min(nose, tail) + 0.5, 0.0, 1.0);
    float rim = clamp(1.6 - nose, 0.0, 1.0);
    float spine = clamp(1.0 - side * vNear.y * 1.1, 0.0, 1.0);
    vec2 eye = vec2((vP.x - 0.08) * vNear.z, vP.y * vNear.y);
    float core = clamp(1.25 - length(eye) / (0.30 * vNear.y), 0.0, 1.0);
    vec3 hull = vBody.rgb * (vP.y > 0.0 ? 0.95 : 0.42) * (1.0 - 0.55 * spine) + vec3(0.30, 0.36, 0.40) * rim;
    vec3 lamp = vLight * (0.24 + 0.60 * rim) + (vLight * 1.4 + vec3(0.16, 0.32, 0.38) * vBody.a) * core;
    shape = mix(shape, wing, vNear.x);
    body = mix(body, hull, vNear.x);
    light = mix(light, lamp, vNear.x);
  }
  if (shape <= 0.004) discard;
  float a = vBody.a * shape;
  fragColor = vec4(body * a + light * shape, a);
}
`;

interface Swarm {
  mesh: Mesh; mat: ShaderMaterial;
  centre: Vector3; slope: Vector2; vel: Vector2;
  /** What it is feeding on, as the shader takes it (`SwarmBites.at` with the feet over the swarm's own ground, and `SwarmBites.size`). */
  bitesAt: number[]; bitesSize: number[];
  /** The clock of the last frame, for the smoothing of the base and the speed; negative before the first. */
  time: number;
  seen: boolean;
}

/** Draws the motes of every nanite cloud on the screen. */
export class SwarmRenderer {
  private readonly live = new Map<number, Swarm>();
  /** One finished cloud's mesh and program are kept, so the next cloud of the game starts without a compile. */
  private spare: Swarm | null = null;
  private seeds: { a: Float32Array; b: Float32Array } | null = null;
  private readonly screen = new Vector2(1, 1);
  /** Motes drawn in the last frame (QA). */
  motes = 0;

  constructor(private readonly scene: Scene) {}

  private make(): Swarm {
    if (this.spare !== null) { const s = this.spare; this.spare = null; s.time = -1; s.vel.set(0, 0); return s; }
    this.seeds ??= swarmSeeds(SWARM_MOTES);
    const mesh = new Mesh('fx-swarm', this.scene);
    const vd = new VertexData();
    vd.positions = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
    vd.indices = [0, 1, 2, 0, 2, 3];
    vd.applyToMesh(mesh);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    // over the ground patch and the ordinary particles, under the dome of Blind
    mesh.alphaIndex = 1150;
    // Babylon caps `thinInstanceCount` at the size of the matrix buffer, so one (identity, never read by the shader) must exist
    const ident = new Float32Array(SWARM_MOTES * 16);
    for (let i = 0; i < SWARM_MOTES; i++) { ident[i * 16] = 1; ident[i * 16 + 5] = 1; ident[i * 16 + 10] = 1; ident[i * 16 + 15] = 1; }
    mesh.thinInstanceSetBuffer('matrix', ident, 16, true);
    mesh.thinInstanceSetBuffer('iA', this.seeds.a, 4, true);
    mesh.thinInstanceSetBuffer('iB', this.seeds.b, 4, true);
    const mat = new ShaderMaterial('fx-swarm', this.scene, { vertexSource: VERTEX, fragmentSource: FRAGMENT }, {
      attributes: ['position', 'iA', 'iB'],
      uniforms: ['viewProjection', 'uCentre', 'uSlope', 'uScreen', 'uVel', 'uTime', 'uAge', 'uLeft', 'uSeed', 'uRadius', 'uAt', 'uSize', 'uOwner'], needAlphaBlending: true,
    });
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    mesh.material = mat;
    return { mesh, mat, centre: new Vector3(), slope: new Vector2(), vel: new Vector2(), bitesAt: new Array<number>(SWARM_SLOTS * 4).fill(0), bitesSize: new Array<number>(SWARM_SLOTS * 4).fill(0), time: -1, seen: true };
  }

  /** One cloud, one frame. `time` is the logic tick with the frame's fraction, `age` ticks since it was made (null: not known), `owner` its player's colour. */
  draw(f: LiveField, time: number, age: number | null, density: number, owner: Vector3, ground: (x: number, y: number) => number): void {
    let s = this.live.get(f.id);
    if (s === undefined) { s = this.make(); this.live.set(f.id, s); s.mat.setFloat('uSeed', f.seed); s.mat.setFloat('uRadius', f.radius); }
    // the ground the swarm flies over: the middle of five points under it, and the way the land leans, both eased so that a cliff under the cloud is not a jump
    const k = f.radius * 0.6;
    const mid = ground(f.x, f.y); const e = ground(f.x + k, f.y); const w = ground(f.x - k, f.y); const n = ground(f.x, f.y + k); const o = ground(f.x, f.y - k);
    const base = Math.max(mid, (mid * 2 + e + w + n + o) / 6);
    const ease = s.time < 0 ? 1 : Math.min(1, Math.max(0, time - s.time) / 9);
    s.time = time;
    s.seen = true;
    s.centre.set(f.x, s.centre.y + (base - s.centre.y) * ease, -f.y);
    s.slope.set(s.slope.x + ((e - w) / 1.2 - s.slope.x) * ease, s.slope.y + ((n - o) / 1.2 - s.slope.y) * ease);
    s.vel.set(s.vel.x + (f.vx / f.radius - s.vel.x) * ease * 0.6, s.vel.y + (f.vy / f.radius - s.vel.y) * ease * 0.6);
    const engine = this.scene.getEngine();
    this.screen.set(engine.getRenderWidth(), engine.getRenderHeight());
    const m = s.mat;
    m.setVector3('uCentre', s.centre);
    m.setVector2('uSlope', s.slope);
    m.setVector2('uVel', s.vel);
    m.setVector2('uScreen', this.screen);
    // a clock that stays small: a float in the shader has no room for the phase of a wave at tick 100,000
    m.setFloat('uTime', age ?? time % 7200);
    m.setFloat('uAge', age ?? -1);
    m.setFloat('uLeft', age === null ? 1e6 : f.lifetime - age);
    m.setVector3('uOwner', owner);
    const { bitesAt, bitesSize } = s;
    for (let i = 0; i < SWARM_SLOTS * 4; i++) { bitesAt[i] = f.bites === null ? 0 : f.bites.at[i] as number; bitesSize[i] = f.bites === null ? 0 : f.bites.size[i] as number; }
    for (let i = 0; i < SWARM_SLOTS * 4; i += 4) {
      const lean = s.slope.x * (bitesAt[i] as number) + s.slope.y * (bitesAt[i + 1] as number);
      bitesAt[i + 2] = (bitesAt[i + 2] as number) - s.centre.y - Math.min(LEAN_MAX, Math.max(-LEAN_MAX, lean));
    }
    m.setArray4('uAt', bitesAt);
    m.setArray4('uSize', bitesSize);
    s.mesh.thinInstanceCount = swarmBudget(density);
    s.mesh.setEnabled(true);
    this.motes += s.mesh.thinInstanceCount;
  }

  /** Before the frame's clouds are drawn. */
  begin(): void { this.motes = 0; for (const s of this.live.values()) s.seen = false; }

  /** After them: a cloud that was not drawn is gone, and every mote of it with it. */
  end(): void {
    for (const [id, s] of this.live) {
      if (s.seen) continue;
      this.live.delete(id);
      s.mesh.setEnabled(false);
      if (this.spare === null) this.spare = s; else SwarmRenderer.drop(s);
    }
  }

  private static drop(s: Swarm): void { s.mesh.dispose(); s.mat.dispose(); }

  clear(): void { this.begin(); this.end(); }

  dispose(): void {
    for (const s of this.live.values()) SwarmRenderer.drop(s);
    this.live.clear();
    if (this.spare !== null) { SwarmRenderer.drop(this.spare); this.spare = null; }
  }
}
