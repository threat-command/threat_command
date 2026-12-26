// Owner: render. Draws the looks of the powers aimed at a place (packages/client/src/fx/strikeLook.ts says what there is at each moment). Three primitives and the field sprites:
//  * bolts: one mesh, a strip of twelve steps instanced per bolt, bent into lightning and widened toward the camera in its vertex shader; one draw call whatever the number;
//  * rings: one instanced quad with the ring in its fragment shader; one draw call;
//  * ground patches: a mesh laid on the terrain per patch, a shader per kind; a handful at once.
// Buffers are made once at a fixed size and only written in place, nothing is allocated per frame, and there is no texture or render target of its own, so a lost context comes back with the scene.
import { Constants, Mesh, ShaderMaterial, Vector2, VertexData } from '@babylonjs/core';
import type { Scene } from '@babylonjs/core';
import { FIELD_SPRITE_LAYERS, PATCH_LIFT, fieldPatch, fieldSpriteBuckets } from '@threat-command/client/fx/index';
import type { FieldSink, FieldSpriteLayer, FieldLooks, Outbreaks, ParticleBucket, Rgb3, StrikePatchKind, StrikeSink } from '@threat-command/client/fx/index';
import { StrikeTracker } from '@threat-command/client/fx/index';
import type { LookEvent, LookPose } from '@threat-command/client/look/contracts';
import { ParticleBuckets } from './particleRenderer';
import type { TextureCache } from './textures';

export const BOLT_CAPACITY = 1600;
export const RING_CAPACITY = 256;
const BOLT_STEPS = 12;
/** The colour of a side the renderer was not told of: Argent's cyan. */
const NO_SIDE = '#70d4ed';

const BOLT_VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec2 position;
in vec4 iA; in vec4 iB; in vec4 iC; in vec4 iD;
uniform mat4 viewProjection; uniform mat4 projection; uniform float uTime; uniform vec2 uScreen;
out float vSide; out float vT; out vec4 vColor; out float vMode; out float vSeed;
float h(float n) { return fract(sin(n) * 43758.5453); }
vec3 along(float t) {
  vec3 p = mix(iA.xyz, iB.xyz, t);
  if (iD.x > 0.0) {
    vec3 d = normalize(iB.xyz - iA.xyz + vec3(1e-4));
    vec3 n1 = normalize(cross(d, abs(d.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)));
    vec3 n2 = cross(d, n1);
    float s = iD.y * 91.7 + floor(t * ${BOLT_STEPS}.0 + 0.5) * 7.3 + floor(uTime * 0.5) * 3.1;
    p += (n1 * (h(s) - 0.5) + n2 * (h(s + 17.0) - 0.5)) * 2.0 * iD.x * min(1.0, 3.0 * min(t, 1.0 - t));
  }
  return p;
}
void main() {
  float t = position.x;
  vec4 c0 = viewProjection * vec4(along(t), 1.0);
  float e = t > 0.99 ? -1.0 : 1.0;
  vec4 c1 = viewProjection * vec4(along(t + e / ${BOLT_STEPS}.0), 1.0);
  vec2 s0 = c0.xy / c0.w * uScreen; vec2 s1 = c1.xy / c1.w * uScreen;
  vec2 d = (s1 - s0) * e; d = length(d) < 1e-3 ? vec2(1.0, 0.0) : normalize(d);
  float px = iA.w * 0.5 * projection[1][1] * uScreen.y / c0.w;
  float taper = iD.z > 0.5 && iD.z < 1.5 ? 0.25 + 0.75 * t : 1.0;
  float half_ = max(px * taper, 1.1);
  gl_Position = c0;
  gl_Position.xy += vec2(-d.y, d.x) * position.y * half_ / uScreen * c0.w;
  vSide = position.y; vT = t; vColor = iC; vMode = iD.z; vSeed = iD.y;
}
`;
const BOLT_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in float vSide; in float vT; in vec4 vColor; in float vMode; in float vSeed;
uniform float uTime;
out vec4 fragColor;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  if (vMode > 2.5) { // a tongue of flame: broad at the foot, torn to points at the top, the tears climbing it
    float up = uTime * 0.075;
    float tear = n2(vec2(vSide * 1.6 + vSeed, vT * 2.4 - up)) * 0.62 + n2(vec2(vSide * 3.6 + vSeed * 2.0, vT * 5.5 - up * 2.1)) * 0.38;
    float sway = (n2(vec2(vSeed, vT * 1.6 - up)) - 0.5) * 0.9 * vT;
    float body = (1.0 - abs(vSide + sway) * (0.75 + 0.7 * vT)) * (1.0 - vT * vT) + (tear - 0.55) * (0.5 + 1.1 * vT);
    float f = smoothstep(0.08, 0.5, body) * smoothstep(0.0, 0.1 + 0.16 * n2(vec2(vSide * 2.4 + vSeed * 3.0, up * 1.6)), vT) * (1.0 - smoothstep(0.85, 1.0, vT)) * (1.0 - smoothstep(0.75, 1.0, abs(vSide)));
    float hot = smoothstep(0.45, 1.05, body) * (1.0 - 0.6 * vT);
    fragColor = vec4(vColor.rgb * vec3(1.0, 0.62 + 0.5 * hot, 0.5 + 0.7 * hot) * f * (0.42 + 0.4 * hot) + vec3(0.2, 0.1, 0.025) * hot * hot * f * vColor.r, 1.0);
    return;
  }
  if (vMode > 1.5) { fragColor = vec4(vColor.rgb, 1.0); return; }
  float v = abs(vSide);
  float core = 1.0 - smoothstep(0.1, 0.34, v);
  float halo = pow(1.0 - v, 2.0);
  float k = vMode > 0.5 ? vT * vT : 1.0;
  float lum = max(vColor.r, max(vColor.g, vColor.b));
  fragColor = vec4((vColor.rgb * halo * 0.85 + (vColor.rgb * 0.35 + vec3(lum) * 0.65) * core) * k, 1.0);
}
`;
const RING_VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec2 position;
in vec4 iA; in vec4 iC;
uniform mat4 viewProjection;
out vec2 vP; out vec4 vColor;
void main() {
  vP = position; vColor = iC;
  gl_Position = viewProjection * vec4(iA.x + position.x * iA.w, iA.y, iA.z + position.y * iA.w, 1.0);
}
`;
const RING_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 vP; in vec4 vColor;
out vec4 fragColor;
void main() {
  float d = length(vP);
  float inner = vColor.a;
  float k;
  if (inner < 0.0) k = pow(max(0.0, 1.0 - d), 1.6);
  else { float aa = fwidth(d) * 1.5; float mid = mix(inner, 1.0, 0.72); k = smoothstep(inner - 0.001, mid, d) * (1.0 - smoothstep(1.0 - max(aa, (1.0 - inner) * 0.2), 1.0, d)); }
  if (k <= 0.002) discard;
  fragColor = vec4(vColor.rgb * k, 1.0);
}
`;

const PATCH_VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position; in vec2 uv;
uniform mat4 worldViewProjection;
out vec2 vLocal;
void main() { gl_Position = worldViewProjection * vec4(position, 1.0); vLocal = uv; }
`;
/** `p` is the place in the patch (centre 0, edge 1), `w` the same in world units, `d` the distance from the centre, `t` the age in ticks. Colours are premultiplied. */
const PATCH_BODY: Record<StrikePatchKind, string> = {
  contagion: /* glsl */ `
  // the ground itself glitches: square cells light as the wave passes and go on failing at random behind it
  vec2 cell = floor(w / 7.0); vec2 in7 = fract(w / 7.0);
  float cd = length((cell + 0.5) * 7.0) / uRadius;
  float front = 1.0 - pow(1.0 - clamp(t / 20.0, 0.0, 1.0), 3.0);
  float rnd = hash21(cell + 3.7);
  float lit = step(cd, front) * (1.0 - smoothstep(0.82, 1.0, cd + (rnd - 0.5) * 0.3));
  if (lit <= 0.002) discard;
  float behind = exp(-max(0.0, front - cd) * 5.0) * (1.0 - smoothstep(18.0, 40.0, t));
  float flick = step(0.80, hash21(cell + floor(t / 5.0) * 1.31)) * (0.35 + 0.65 * hash21(cell * 1.7 + floor(t / 5.0)));
  float frame = step(0.12, in7.x) * step(0.12, in7.y);
  float scan = 0.75 + 0.25 * sin(w.y * 0.9 - t * 0.5);
  float glow = (behind * 1.1 + flick * 0.75) * frame * scan * lit * uStrength;
  float dark = lit * (0.34 + 0.2 * rnd) * uStrength * smoothstep(0.0, 8.0, t);
  col = vec3(0.36, 1.0, 0.06) * glow + vec3(0.02, 0.07, 0.01) * dark;
  a = max(dark, glow * 0.5);`,
  frost: /* glsl */ `
  // ice running out over the ground behind the front: feathered crystals, white at the edge, blue in the body
  float n = fbm(w * 0.045); float front = 1.0 - pow(1.0 - clamp(t / 17.0, 0.0, 1.0), 3.0);
  float edge = d + (n - 0.5) * 0.28;
  float ice = smoothstep(0.0, 0.05, front * 0.97 - edge);
  if (ice <= 0.002) discard;
  float veins = 1.0 - smoothstep(0.0, 0.09, abs(fbm(w * 0.11 + 9.0) - 0.5));
  float grain = vnoise(w * 0.55);
  float rim = smoothstep(0.16, 0.0, front * 0.97 - edge) * (1.0 - smoothstep(14.0, 40.0, t));
  float melt = smoothstep(0.0, 0.35, uStrength * 1.35 - n * 0.6);
  a = ice * melt * (0.34 + 0.2 * grain + 0.34 * veins);
  col = mix(vec3(0.46, 0.72, 0.92), vec3(0.95, 1.0, 1.0), clamp(veins * 0.8 + grain * 0.35, 0.0, 1.0)) * a + vec3(0.7, 1.0, 1.2) * rim * ice;`,
  stoke: /* glsl */ `
  // the heat closes in from the edge; the ground it has crossed chars and splits, and the splits glow
  float front = clamp(t / 14.0, 0.0, 1.0); front *= front;
  float n = fbm(w * 0.05 + 4.0);
  float hot = smoothstep(0.0, 0.08, d - (1.0 - front)) * (1.0 - smoothstep(0.8, 1.0, d + (n - 0.5) * 0.3));
  if (hot <= 0.002) discard;
  float c1 = abs(fbm(w * 0.062 + 2.0) - 0.5); float c2 = abs(fbm(w * 0.13 + 31.0) - 0.5);
  float crack = (1.0 - smoothstep(0.0, 0.034, c1)) + 0.6 * (1.0 - smoothstep(0.0, 0.03, c2));
  float beat = 0.72 + 0.28 * sin(uTime * 0.28 - d * 7.0);
  float heat = crack * beat * uStrength * (1.0 - 0.45 * d);
  float wave = exp(-abs(d - (1.0 - front)) * 16.0) * (1.0 - smoothstep(12.0, 20.0, t));
  float ch = hot * 0.5 * smoothstep(0.0, 0.5, uStrength) * (0.6 + 0.4 * n);
  float bed = (1.0 - d) * 0.26 * uStrength * beat;
  col = vec3(0.05, 0.025, 0.015) * ch + (vec3(1.5, 0.5, 0.07) * heat + vec3(0.95, 0.27, 0.03) * bed + vec3(1.5, 0.65, 0.14) * wave) * hot;
  a = max(ch, clamp(heat, 0.0, 1.0) * hot * 0.7);`,
  sweep: /* glsl */ `
  // a radar plate: a turning beam with a long tail, three range rings and a cross-hair, faint enough to fight over
  float grown = 1.0 - pow(1.0 - clamp(t / 14.0, 0.0, 1.0), 3.0);
  if (d > grown) discard;
  float ang = atan(p.y, p.x);
  float behind = mod(t * 0.075 - ang, 6.28318);
  float beam = pow(1.0 - behind / 6.28318, 5.0);
  float lead = 1.0 - smoothstep(0.0, 0.035, behind);
  float px = 1.6 / uRadius;
  float rings = 0.0;
  for (int i = 1; i <= 3; i++) rings += 1.0 - smoothstep(px, px * 2.2, abs(d - float(i) * 0.31));
  float cross_ = (1.0 - smoothstep(px * 0.6, px * 1.6, min(abs(p.x), abs(p.y))));
  float spokes = 1.0 - smoothstep(0.0, 0.5, abs(fract(d * 22.0) - 0.5) * 2.0);
  float k = (beam * (0.42 + 0.16 * spokes) + lead * 0.8 + rings * (0.16 + 0.5 * beam) + cross_ * 0.12) * uStrength;
  col = vec3(0.16, 0.78, 0.95) * k;
  a = k * 0.35;`,
};
const patchFragment = (kind: StrikePatchKind): string => /* glsl */ `#version 300 es
precision highp float;
uniform float uTime; uniform float uAge; uniform float uStrength; uniform float uRadius;
in vec2 vLocal;
out vec4 fragColor;
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
void main() {
  vec2 p = vLocal; vec2 w = p * uRadius; float d = length(p); float t = uAge;
  if (d > 1.0) discard;
  vec3 col = vec3(0.0); float a = 0.0;
${PATCH_BODY[kind]}
  fragColor = vec4(col, clamp(a, 0.0, 1.0));
}
`;

/** Instances of one mesh whose attributes are plain float arrays written in place. */
class Instances {
  readonly mesh: Mesh;
  private readonly data: { name: string; buf: Float32Array }[];
  n = 0;
  constructor(scene: Scene, name: string, positions: number[], indices: number[], attrs: readonly string[], readonly capacity: number, readonly mat: ShaderMaterial, alphaIndex: number) {
    this.mesh = new Mesh(name, scene);
    const vd = new VertexData();
    // the shaders read a 2D corner; Babylon wants three numbers a vertex
    vd.positions = positions; vd.indices = indices; vd.applyToMesh(this.mesh);
    this.mesh.isPickable = false; this.mesh.alwaysSelectAsActiveMesh = true; this.mesh.doNotSyncBoundingInfo = true; this.mesh.alphaIndex = alphaIndex;
    this.mesh.material = mat;
    // `thinInstanceCount` is capped at the size of the matrix buffer, so one (never read by the shader) must exist
    const ident = new Float32Array(capacity * 16);
    for (let i = 0; i < capacity; i++) { ident[i * 16] = 1; ident[i * 16 + 5] = 1; ident[i * 16 + 10] = 1; ident[i * 16 + 15] = 1; }
    this.mesh.thinInstanceSetBuffer('matrix', ident, 16, true);
    this.data = attrs.map((a) => ({ name: a, buf: new Float32Array(capacity * 4) }));
    for (const d of this.data) this.mesh.thinInstanceSetBuffer(d.name, d.buf, 4, false);
    this.mesh.thinInstanceCount = 0;
    this.mesh.setEnabled(false);
  }
  put(attr: number, i: number, a: number, b: number, c: number, d: number): void { const f = (this.data[attr] as { buf: Float32Array }).buf; const o = i * 4; f[o] = a; f[o + 1] = b; f[o + 2] = c; f[o + 3] = d; }
  end(): void {
    this.mesh.setEnabled(this.n > 0);
    this.mesh.thinInstanceCount = this.n;
    if (this.n > 0) for (const d of this.data) this.mesh.thinInstanceBufferUpdated(d.name);
  }
  dispose(): void { this.mesh.dispose(); this.mat.dispose(); }
}

interface Patch { mesh: Mesh; mat: ShaderMaterial; seen: boolean }

/** Draws the strike powers of each frame. */
export class StrikeRenderer implements StrikeSink {
  readonly tracker = new StrikeTracker();
  private readonly bolts: Instances;
  private readonly rings: Instances;
  private readonly patches = new Map<string, Patch>();
  private readonly sprites = new Map<FieldSpriteLayer, ParticleBuckets>();
  private readonly reuse = new Map<FieldSpriteLayer, ParticleBucket>();
  private readonly screen = new Vector2(1, 1);
  private readonly sides = new Map<number, { hex: string; rgb: Rgb3 }>();
  private density = 1;
  private time = 0;
  private ground: (x: number, y: number) => number = () => 0;
  private spriteSink: FieldSink | null = null;

  constructor(private readonly scene: Scene, textures: TextureCache, private readonly textureNames: FieldLooks['sprites'], private readonly colorOf: (owner: number) => string = () => NO_SIDE) {
    const additive = (name: string, vertex: string, frag: string, attributes: string[], uniforms: string[]): ShaderMaterial => {
      const m = new ShaderMaterial(name, scene, { vertexSource: vertex, fragmentSource: frag }, { attributes: ['position', ...attributes], uniforms, needAlphaBlending: true });
      m.backFaceCulling = false; m.disableDepthWrite = true; m.alphaMode = Constants.ALPHA_ONEONE;
      return m;
    };
    const pos: number[] = []; const idx: number[] = [];
    for (let i = 0; i <= BOLT_STEPS; i++) { pos.push(i / BOLT_STEPS, -1, 0, i / BOLT_STEPS, 1, 0); if (i > 0) { const o = i * 2; idx.push(o - 2, o - 1, o, o - 1, o + 1, o); } }
    this.bolts = new Instances(scene, 'fx-strike-bolts', pos, idx, ['iA', 'iB', 'iC', 'iD'], BOLT_CAPACITY, additive('fx-strike-bolt', BOLT_VERTEX, BOLT_FRAGMENT, ['iA', 'iB', 'iC', 'iD'], ['viewProjection', 'projection', 'uTime', 'uScreen']), 1160);
    this.rings = new Instances(scene, 'fx-strike-rings', [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], [0, 1, 2, 0, 2, 3], ['iA', 'iC'], RING_CAPACITY, additive('fx-strike-ring', RING_VERTEX, RING_FRAGMENT, ['iA', 'iC'], ['viewProjection']), 995);
    this.rings.mat.zOffset = -6;
    for (const layer of FIELD_SPRITE_LAYERS) this.sprites.set(layer, new ParticleBuckets(scene, textures));
  }

  /** The quality governor's particle share, 0..1. */
  setDensity(d: number): void { this.density = Math.min(1, Math.max(0.2, d)); }

  update(time: number, cur: ReadonlyMap<number, LookPose>, prev: ReadonlyMap<number, LookPose> | undefined, alpha: number, events: readonly LookEvent[], outbreaks: Outbreaks, ground: (x: number, y: number) => number, forward: { x: number; y: number; z: number }, kindsOf: (template: string) => readonly string[]): void {
    this.time = time; this.ground = ground;
    this.bolts.n = 0; this.rings.n = 0;
    for (const p of this.patches.values()) p.seen = false;
    fieldSpriteBuckets([], time, ground, this.textureNames, this.reuse, { extra: (sink) => {
      this.spriteSink = sink;
      this.tracker.frame(events, outbreaks, { time, cur, prev, alpha, ground, density: this.density, kindsOf, side: this.side }, this);
      this.spriteSink = null;
    } });
    const e = this.scene.getEngine();
    this.screen.set(e.getRenderWidth(), e.getRenderHeight());
    this.bolts.mat.setFloat('uTime', time);
    this.bolts.mat.setVector2('uScreen', this.screen);
    this.bolts.end(); this.rings.end();
    for (const [k, p] of this.patches) if (!p.seen) { p.mesh.dispose(); p.mat.dispose(); this.patches.delete(k); }
    for (const layer of FIELD_SPRITE_LAYERS) {
      const b = this.reuse.get(layer);
      (this.sprites.get(layer) as ParticleBuckets).update(b !== undefined && b.count > 0 ? [b] : [], forward);
    }
  }

  private readonly side = (owner: number): Rgb3 => {
    const hex = this.colorOf(owner);
    const have = this.sides.get(owner);
    if (have !== undefined && have.hex === hex) return have.rgb;
    const n = parseInt((/^#[0-9a-f]{6}/i.test(hex) ? hex : NO_SIDE).slice(1, 7), 16);
    const rgb: Rgb3 = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    this.sides.set(owner, { hex, rgb });
    return rgb;
  };

  // ---- StrikeSink (sim x, y, z is Babylon x, z, -y) ----
  push(layer: FieldSpriteLayer, x: number, y: number, z: number, size: number, angle: number, r: number, g: number, b: number, a: number): void { this.spriteSink?.push(layer, x, y, z, size, angle, r, g, b, a); }
  bolt(mode: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number, r: number, g: number, b: number, jag = 0, seed = 0): void {
    const s = this.bolts;
    if (s.n >= s.capacity || r + g + b <= 0.004) return;
    const i = s.n++;
    s.put(0, i, ax, az, -ay, width); s.put(1, i, bx, bz, -by, 0); s.put(2, i, r, g, b, 1); s.put(3, i, jag, seed % 97, mode, 0);
  }
  ring(x: number, y: number, z: number, radius: number, inner: number, r: number, g: number, b: number): void {
    const s = this.rings;
    if (s.n >= s.capacity || radius <= 0 || r + g + b <= 0.004) return;
    const i = s.n++;
    s.put(0, i, x, z, -y, radius); s.put(1, i, r, g, b, inner);
  }
  patch(key: string, kind: StrikePatchKind, x: number, y: number, radius: number, t: number, strength: number): void {
    let p = this.patches.get(key);
    if (p === undefined) { p = this.lay(kind, x, y, radius); this.patches.set(key, p); }
    p.seen = true;
    p.mat.setFloat('uTime', this.time); p.mat.setFloat('uAge', t); p.mat.setFloat('uStrength', strength);
  }

  private lay(kind: StrikePatchKind, x: number, y: number, radius: number): Patch {
    const g = fieldPatch({ x, y, radius }, this.ground, radius > 140 ? 10 : 7);
    const mesh = new Mesh(`fx-strike-${kind}`, this.scene);
    const pos = new Array<number>(g.count * 3);
    for (let i = 0; i < g.count; i++) { pos[i * 3] = g.positions[i * 3] as number; pos[i * 3 + 1] = (g.positions[i * 3 + 2] as number) + PATCH_LIFT; pos[i * 3 + 2] = -(g.positions[i * 3 + 1] as number); }
    const vd = new VertexData();
    vd.positions = pos; vd.indices = g.indices; vd.uvs = g.local; vd.applyToMesh(mesh);
    mesh.isPickable = false; mesh.alphaIndex = 991;
    const mat = new ShaderMaterial(`fx-strike-${kind}`, this.scene, { vertexSource: PATCH_VERTEX, fragmentSource: patchFragment(kind) }, { attributes: ['position', 'uv'], uniforms: ['worldViewProjection', 'uTime', 'uAge', 'uStrength', 'uRadius'], needAlphaBlending: true });
    mat.backFaceCulling = false; mat.disableDepthWrite = true; mat.zOffset = -4; mat.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    mat.setFloat('uRadius', radius);
    mesh.material = mat;
    return { mesh, mat, seen: true };
  }

  /** Drawn in the last frame (QA). */
  get counts(): { bolts: number; rings: number; patches: number; sprites: number } { let n = 0; for (const b of this.sprites.values()) n += b.drawn; return { bolts: this.bolts.n, rings: this.rings.n, patches: this.patches.size, sprites: n }; }

  clear(): void {
    this.tracker.clear();
    for (const p of this.patches.values()) { p.mesh.dispose(); p.mat.dispose(); }
    this.patches.clear();
    this.bolts.n = 0; this.rings.n = 0; this.bolts.end(); this.rings.end();
    for (const b of this.sprites.values()) b.update([], { x: 0, y: 0, z: -1 });
  }

  dispose(): void { this.clear(); this.bolts.dispose(); this.rings.dispose(); for (const b of this.sprites.values()) b.dispose(); }
}
