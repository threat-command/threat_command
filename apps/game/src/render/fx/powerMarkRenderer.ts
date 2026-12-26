// Owner: WP-A (Particles and FX). Draws the marks round what a power touches, and the night of a Blackout (docs/client/power-looks.md). Which marks there are is
// `packages/client/src/fx/powerMarks.ts` (tested); this file is the two shaders.
//
// All marks are one thin-instanced quad batch: one draw call whatever powers run, one fixed buffer, no texture (every shape is worked out in the fragment shader, so nothing has to load and
// nothing to be rebuilt by hand after a lost context). Premultiplied: light that also covers a little of what is behind it, so it shows on snow and salt as well as on dark ground.
import { Constants, Mesh, ShaderMaterial, Vector3, Vector4, VertexData } from '@babylonjs/core';
import type { Scene } from '@babylonjs/core';
import { MARK, MARK_FLOATS, MARK_MAX, fieldPatch } from '@threat-command/client/fx/index';
import type { MarkBuffer, NightPlan } from '@threat-command/client/fx/index';

const VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position;
in vec4 iA; in vec4 iB; in vec4 iC; in vec4 iD;
uniform mat4 view; uniform mat4 viewProjection; uniform vec3 uEye;
flat out int vKind; out vec2 vQ; flat out vec4 vTint; flat out vec4 vArg; flat out vec3 vSize;
void main() {
  int k = int(iA.w + 0.5); vec2 q = position.xy; vec3 a = iA.xyz; vec3 p; vec3 up = vec3(0.0, 1.0, 0.0); vec3 toEye = normalize(uEye - a); float lift = 1.0;
  if (k == ${MARK.link} || k == ${MARK.arc}) {
    vec3 d = iB.xyz; vec3 side = normalize(cross(d, toEye) + vec3(1e-4, 0.0, 0.0)); p = a + d * (q.x + 0.5) + side * q.y * iB.w; vSize = vec3(length(d), iB.w, 0.0);
  } else if (k == ${MARK.pane}) {
    vec3 d = iB.xyz; p = a + d * (q.x + 0.5) + up * (q.y + 0.5) * iB.w; vSize = vec3(length(d), iB.w, dot(normalize(cross(d, up)), toEye));
  } else if (k == ${MARK.beam}) {
    vec3 side = normalize(cross(up, toEye)); p = a + side * q.x * iB.x + up * (q.y + 0.5) * iB.y; vSize = vec3(iB.xy, 0.0);
  } else if (k == ${MARK.sign} || k == ${MARK.sparks}) {
    vec3 rt = vec3(view[0][0], view[1][0], view[2][0]); vec3 uw = vec3(view[0][1], view[1][1], view[2][1]); p = a + rt * q.x * iB.x + uw * q.y * iB.y; vSize = vec3(iB.xy, 0.0); lift = k == ${MARK.sign} ? 60.0 : 12.0;
  } else {
    float c = cos(iB.z); float s = sin(iB.z); p = a + vec3(c, 0.0, -s) * q.x * iB.x + vec3(-s, 0.0, -c) * q.y * iB.y; vSize = vec3(iB.xy, 0.0); lift = min(9.0, 2.5 + 0.02 * iB.x);
  }
  gl_Position = viewProjection * vec4(p, 1.0);
  // its depth is that of a point nearer the eye: a flat mark is not cut by a rise in the ground, and a sign is never lost in its own building
  vec4 n = viewProjection * vec4(p + normalize(uEye - p) * lift, 1.0); gl_Position.z = n.z / n.w * gl_Position.w;
  vKind = k; vQ = q * 2.0; vTint = iC; vArg = iD;
}
`;

// Signs, 0..5: power, supply, production, defences, radar, cash (HACK_SIGNS). Plates, 0..3: the attacker's faction (HACK_STYLES)
const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
flat in int vKind; in vec2 vQ; flat in vec4 vTint; flat in vec4 vArg; flat in vec3 vSize;
uniform float uTime;
out vec4 fragColor;
float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a; vec2 ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
float hexd(vec2 p, float r) { p = abs(p); return max(dot(p, vec2(0.8660254, 0.5)), p.y) - r; }
float bolt(vec2 p) { return min(min(seg(p, vec2(0.14, 0.50), vec2(-0.20, -0.02)), seg(p, vec2(-0.20, -0.02), vec2(0.20, 0.04))), seg(p, vec2(0.20, 0.04), vec2(-0.12, -0.50))) - 0.085; }
float crate(vec2 p) { float o = abs(box(p, vec2(0.40, 0.34))) - 0.07; return min(o, min(seg(p, vec2(-0.40, 0.10), vec2(0.40, 0.10)) - 0.05, box(p - vec2(0.0, 0.02), vec2(0.08, 0.14)))); }
float gear(vec2 p) { float r = length(p); float a = atan(p.y, p.x); float tooth = 0.10 * smoothstep(-0.25, 0.25, cos(a * 8.0)); return max(r - 0.37 - tooth, 0.17 - r); }
float turret(vec2 p) { float body = box(p - vec2(-0.08, -0.26), vec2(0.34, 0.13)); float dome = max(length(p - vec2(-0.08, -0.10)) - 0.24, -0.10 - p.y); return min(min(body, dome), seg(p, vec2(0.02, 0.04), vec2(0.46, 0.34)) - 0.075); }
float radar(vec2 p) { vec2 c = p - vec2(-0.34, -0.34); float r = length(c); float a = atan(c.y, c.x); float w = max(abs(a - 0.7854) - 0.70, 0.0) * r; float d = min(abs(r - 0.36), min(abs(r - 0.60), abs(r - 0.84))) - 0.062; return min(max(d, w), r - 0.11); }
float coin(vec2 p) { float o = abs(length(p) - 0.42) - 0.065; float s = min(min(seg(p, vec2(0.14, 0.17), vec2(-0.12, 0.17)), seg(p, vec2(-0.14, 0.11), vec2(0.14, -0.11))), seg(p, vec2(0.12, -0.17), vec2(-0.14, -0.17))) - 0.05; return min(o, min(s, seg(p, vec2(0.0, 0.29), vec2(0.0, -0.29)) - 0.034)); }
void main() {
  vec2 q = vQ; vec3 tint = vTint.rgb; float al = vTint.a; float sd = vArg.y; float u = vArg.z; float v = vArg.w;
  vec2 P = q * 0.5 * vSize.xy; float px = max(length(fwidth(P)) * 0.7071, 1e-3); // world units, and how many of them one pixel is
  vec3 L = vec3(0.0); float A = 0.0; // light, and how much of what is behind it is covered
  float d = length(q);
  if (vKind == ${MARK.glow}) {
    float g = max(0.0, 1.0 - d); g = g * g * (1.0 + 0.5 * g); L = tint * g; A = g * 0.55;
  } else if (vKind == ${MARK.ring}) {
    float R = max(u, 0.02); float w = max(v, px / vSize.x * 3.0); float b = exp(-pow((d - R * (1.0 - w)) / w, 2.0) * 2.2); float in1 = d < R ? smoothstep(R * 0.35, R, d) * 0.28 : 0.0;
    float g = (b + in1) * (1.0 - smoothstep(0.96, 1.0, d)); L = mix(tint, vec3(1.0), 0.45 * b) * g; A = g * 0.5;
  } else if (vKind == ${MARK.beam}) {
    float y = q.y * 0.5 + 0.5; float x = q.x; float core = exp(-x * x * 26.0); float soft = exp(-x * x * 5.0) * (1.0 - smoothstep(0.8, 1.0, abs(x))); float fade = pow(1.0 - y, 1.25) * smoothstep(0.0, 0.03, y);
    if (v > 1.5) { // money going up a line: coins of light, faster than a building is tall
      float lane = floor((x + 1.0) * 1.5); float s = y * vSize.y / 26.0 - uTime * 0.22 + lane * 0.37 + sd; float f = fract(s); vec2 c = vec2((fract((x + 1.0) * 1.5) - 0.5) * vSize.x / 3.0, (f - 0.5) * 26.0);
      float dot1 = 1.0 - smoothstep(4.2 - px, 4.2 + px, length(c * vec2(1.0, 1.5))); float tail = (1.0 - smoothstep(0.6, 2.2, abs(c.x))) * smoothstep(-13.0, 2.0, c.y) * step(c.y, 2.0);
      float g = (dot1 + 0.45 * tail) * (1.0 - y); L = mix(tint, vec3(1.0, 0.95, 0.8), 0.5 * dot1) * g + tint * soft * fade * 0.25; A = min(1.0, g) * 0.7;
    } else {
      float run = 0.75 + 0.25 * sin(y * vSize.y * 0.07 + (u > 0.5 ? -uTime : uTime) * 0.9); float g = (core * 1.1 + soft * 0.42) * fade * run;
      L = mix(tint, vec3(1.0), 0.75 * core) * g; A = g * 0.45;
    }
  } else if (vKind == ${MARK.siren}) {
    float an = atan(q.y, q.x); float c1 = exp(-an * an / 0.10); float o = 3.14159265 - abs(an); float c2 = exp(-o * o / 0.10);
    float g = (c1 + 0.85 * c2) * pow(max(0.0, 1.0 - d), 1.15) * smoothstep(0.04, 0.22, d); L = mix(tint, vec3(1.0, 0.9, 0.7), 0.30 * g) * g * 1.55; A = g * 0.66;
  } else if (vKind == ${MARK.seal}) {
    float hw = 0.5 * vSize.x - 7.0; float b = box(P, vec2(hw - 8.0)) - 8.0; float band = 1.0 - smoothstep(4.0 - px, 4.0 + px, abs(b)); float st = fract((P.x + P.y) / 17.0); float stripe = smoothstep(0.0, 0.08, st) * (1.0 - smoothstep(0.50, 0.58, st));
    float in1 = b < 0.0 ? 1.0 : 0.0; float halo = exp(-max(0.0, abs(b) - 4.0) / 7.0) * (0.22 + 0.55 * u);
    L = tint * band * stripe * (0.85 + 0.5 * u) + tint * halo + tint * in1 * 0.55 * u; A = max(band * 0.86, max(halo * 0.4, in1 * (0.10 + 0.25 * u)));
  } else if (vKind == ${MARK.tape}) {
    float hw = 0.5 * vSize.x; vec2 r1 = vec2(P.x + P.y, P.y - P.x) * 0.70710678; float len = hw * 1.32;
    float o1 = u * 2.0; float o2 = u * 2.0 - 1.0; float w = max(3.6, px * 1.7);
    float t1 = (1.0 - smoothstep(w - px, w + px, abs(r1.y))) * (1.0 - smoothstep(len - px, len + px, abs(r1.x))) * step(r1.x / len * 0.5 + 0.5, o1);
    float t2 = (1.0 - smoothstep(w - px, w + px, abs(r1.x))) * (1.0 - smoothstep(len - px, len + px, abs(r1.y))) * step(r1.y / len * 0.5 + 0.5, o2);
    float s1 = step(0.42, fract(r1.x / 13.0)); float s2 = step(0.42, fract(r1.y / 13.0)); float t = max(t1, t2); float s = t2 > 0.5 ? s2 : s1;
    L = t * mix(vec3(0.03, 0.01, 0.01), tint * 1.05, s) + t * v * vec3(0.9, 0.45, 0.35); A = t * 0.96;
  } else if (vKind == ${MARK.frame}) {
    float hw = 0.5 * vSize.x - 3.0; float b = abs(box(P, vec2(hw))); float w = max(1.0, px * 0.9); float ln = 1.0 - smoothstep(w, w + px * 1.2, b); vec2 c = abs(P) / hw; float cor = smoothstep(0.62, 0.70, min(c.x, c.y));
    float g = ln * (0.55 + 0.9 * cor) + exp(-b / 5.0) * 0.30; L = mix(tint, vec3(1.0, 0.72, 0.62), 0.55 * ln * cor) * g; A = g * 0.45;
  } else if (vKind == ${MARK.sign}) {
    float jit = step(0.93, h1(floor(uTime / 3.0) + sd * 91.0)) * 0.10; vec2 p = q; p.x += jit * sign(sin(p.y * 13.0)); float pp = px / (0.5 * vSize.x); float plate; vec2 k = abs(p);
    if (v < 0.5) plate = max(max(k.x, k.y) - 0.80, (k.x + k.y) * 0.70710678 - 0.93);
    else if (v < 1.5) plate = hexd(p, 0.82);
    else if (v < 2.5) { float a = atan(p.y, p.x); plate = d - 0.80 - 0.07 * sin(a * 5.0 + sd * 9.0) - 0.05 * sin(a * 11.0 + 1.7); }
    else { float a = atan(p.y, p.x); plate = d - 0.80 - 0.07 * smoothstep(-0.3, 0.3, cos(a * 12.0)); }
    vec2 ip = p; float ic = u < 0.5 ? bolt(ip) : u < 1.5 ? crate(ip) : u < 2.5 ? gear(ip) : u < 3.5 ? turret(ip) : u < 4.5 ? radar(ip) : coin(ip);
    float body = 1.0 - smoothstep(-pp, pp, plate); float edge = (1.0 - smoothstep(0.055, 0.055 + pp * 1.6, abs(plate + 0.055))) * body; float icon = 1.0 - smoothstep(-pp, pp * 1.2, ic);
    float beat = 0.72 + 0.28 * sin(uTime * 0.35 + sd * 6.0); float halo = exp(-max(plate, 0.0) * 7.0) * (1.0 - body) * 0.45 * (1.0 - smoothstep(0.85, 1.0, d));
    L = body * vec3(0.015, 0.018, 0.022) + tint * edge * (0.85 + 0.3 * beat) + mix(tint, vec3(1.0), 0.42) * icon * body * (0.75 + 0.35 * beat) + tint * halo; A = max(body * 0.90, halo * 0.5);
  } else if (vKind == ${MARK.sparks}) {
    float g = 0.0; float hot = 0.0;
    for (int i = 0; i < 11; i++) {
      float n = float(i) + sd * 57.0; float a = h1(n) * 6.2831853; float sp = 0.45 + 0.55 * h1(n + 3.3); float r = sp * (1.0 - pow(1.0 - u, 2.2)) * 0.92;
      vec2 dir = vec2(cos(a), sin(a)); vec2 e = dir * r + vec2(0.0, 0.22 * u - 0.75 * u * u * sp); vec2 b = e - dir * (0.26 * (1.0 - u) + 0.02) + vec2(0.0, 0.10 * u);
      float w = seg(q, b, e) * 0.5 * vSize.x; float life = clamp(1.25 - u * (0.9 + 0.5 * h1(n + 7.7)), 0.0, 1.0); g += (1.0 - smoothstep(max(0.55, px * 0.55), max(0.55, px * 0.55) + px * 1.3, w)) * life; hot += exp(-w * 0.5) * life * 0.30;
    }
    float core = exp(-d * d * 22.0) * max(0.0, 1.0 - u * 2.6) * 1.6; g = min(g, 1.2); L = mix(tint, vec3(1.0), 0.65) * (g + core) + tint * hot; A = min(1.0, g + core) * 0.6;
  } else if (vKind == ${MARK.link}) {
    float t = q.x * 0.5 + 0.5; float w = abs(q.y) * 0.5 * vSize.y; float half1 = max(v > 0.5 ? 0.9 : 0.5, px * (v > 0.5 ? 0.55 : 0.8)); float core = 1.0 - smoothstep(half1, half1 + px * 0.9, w); float halo = exp(-w * 1.1) * 0.30;
    float along = t * vSize.x; float pulse = v > 0.5 ? 0.85 + 0.15 * sin(along * 0.2 - uTime * 0.5) : 0.60 + 1.2 * pow(0.5 + 0.5 * sin(along * 0.055 - uTime * 0.17 + sd * 6.28), 7.0);
    L = mix(tint * vec3(0.55, 0.90, 1.0), vec3(1.0), v > 0.5 ? 0.35 * core : 0.45 * core * max(0.0, pulse - 0.75)) * (core * 0.9 + halo) * pulse; A = core * 0.55 * min(1.0, pulse);
  } else if (vKind == ${MARK.clock}) {
    float R = 0.5 * vSize.x; float r = length(P); float an = fract(atan(P.x, P.y) / 6.2831853 + 1.0); float s = an * v; float gap = min(fract(s), 1.0 - fract(s)) / v * 6.2831853 * r; float w = 2.6;
    float ring = (1.0 - smoothstep(w - px, w + px, abs(r - (R - 6.0)))) * smoothstep(1.3 - px, 1.3 + px, gap); float cell = (floor(s) + 1.0) / v; float lit = step(cell, u + 0.5 / v);
    float halo = exp(-abs(r - (R - 6.0)) / 5.0) * 0.28 * lit; L = tint * ring * (lit > 0.5 ? 1.0 : 0.16) + tint * halo; A = ring * (lit > 0.5 ? 0.85 : 0.45);
  } else if (vKind == ${MARK.arc}) {
    float t = q.x * 0.5 + 0.5; float f = floor(uTime * 0.9); float y = q.y; float off = 0.0; float am = 0.52; float fr = 5.0;
    for (int i = 0; i < 4; i++) { float s = t * fr; float i0 = floor(s); float m = fract(s); float z = f * 7.0 + sd * 31.0 + float(i) * 17.0; off += am * (mix(h1(i0 + z), h1(i0 + 1.0 + z), m) - 0.5) * 2.0; am *= 0.5; fr *= 2.1; }
    off *= sin(3.14159 * t); float w = abs(y - off) * 0.5 * vSize.y; float on = step(t, u); float hw = max(0.7, px * 0.6); float core = 1.0 - smoothstep(hw, hw + px, w); float g = (core + exp(-w * 0.55) * 0.5) * on * (1.0 - smoothstep(0.85, 1.0, abs(y)));
    L = mix(tint, vec3(1.0), 0.7 * core) * g; A = core * on * 0.5;
  } else { // pane: red glass, or the light that runs up a wall
    float y = q.y * 0.5 + 0.5; float ex = (1.0 - abs(q.x)) * 0.5 * vSize.x; float top = (1.0 - y) * vSize.y; float hw = max(0.7, px * 0.7); float ln = 1.0 - smoothstep(hw, hw + px, min(ex, top)); float low = pow(1.0 - y, 2.2);
    float scan = exp(-abs(fract(y - uTime * 0.013 + 0.17 * v) - 0.5) * 24.0); float face = 0.35 + 0.65 * (1.0 - abs(vSize.z));
    float g = ln * 0.95 + (low * 0.42 + scan * 0.22 + 0.055) * face + u * (0.22 + 0.5 * low); L = mix(tint, vec3(1.0), 0.35 * ln + 0.4 * u) * g; A = min(0.8, ln * 0.5 + face * 0.16 + u * 0.2);
  }
  L *= al; A = clamp(A * al, 0.0, 1.0); if (A + L.r + L.g + L.b < 0.004) discard; fragColor = vec4(L, A);
}
`;

/** The marks: one draw call. */
export class PowerMarkRenderer {
  private mesh: Mesh | null = null;
  private mat: ShaderMaterial | null = null;
  private readonly parts = ['iA', 'iB', 'iC', 'iD'].map((name) => ({ name, data: new Float32Array(MARK_MAX * 4) }));
  private readonly eye = new Vector3();
  drawn = 0;

  constructor(private readonly scene: Scene) {}

  private build(): Mesh {
    const mesh = new Mesh('power-marks', this.scene);
    const vd = new VertexData();
    vd.positions = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
    vd.indices = [0, 1, 2, 0, 2, 3];
    vd.applyToMesh(mesh);
    mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.doNotSyncBoundingInfo = true;
    mesh.alphaIndex = 995; // on the ground patches (990), under the sprites (1000 on)
    const ident = new Float32Array(MARK_MAX * 16);
    for (let i = 0; i < MARK_MAX; i++) { ident[i * 16] = 1; ident[i * 16 + 5] = 1; ident[i * 16 + 10] = 1; ident[i * 16 + 15] = 1; }
    mesh.thinInstanceSetBuffer('matrix', ident, 16, true); // never read by the shader; Babylon caps the count at its size
    for (const p of this.parts) mesh.thinInstanceSetBuffer(p.name, p.data, 4, false);
    const mat = new ShaderMaterial('power-marks', this.scene, { vertexSource: VERTEX, fragmentSource: FRAGMENT }, { attributes: ['position', 'iA', 'iB', 'iC', 'iD'], uniforms: ['view', 'viewProjection', 'uEye', 'uTime'], needAlphaBlending: true });
    mat.backFaceCulling = false; mat.disableDepthWrite = true; mat.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    mesh.material = mat;
    this.mat = mat;
    return mesh;
  }

  update(marks: MarkBuffer, time: number): void {
    const n = marks.count;
    this.drawn = n;
    if (n === 0) { if (this.mesh !== null) { this.mesh.thinInstanceCount = 0; this.mesh.setEnabled(false); } return; }
    const mesh = (this.mesh ??= this.build());
    const src = marks.data;
    for (let k = 0; k < 4; k++) {
      const p = this.parts[k] as { name: string; data: Float32Array }; const out = p.data;
      for (let i = 0, s = k * 4, o = 0; i < n; i++, s += MARK_FLOATS, o += 4) { out[o] = src[s] as number; out[o + 1] = src[s + 1] as number; out[o + 2] = src[s + 2] as number; out[o + 3] = src[s + 3] as number; }
      mesh.thinInstanceBufferUpdated(p.name);
    }
    mesh.thinInstanceCount = n;
    mesh.setEnabled(true);
    const mat = this.mat as ShaderMaterial; const cam = this.scene.activeCamera;
    if (cam !== null) this.eye.copyFrom(cam.globalPosition);
    mat.setVector3('uEye', this.eye); mat.setFloat('uTime', time % 36000);
  }

  dispose(): void { this.mesh?.dispose(); this.mat?.dispose(); this.mesh = null; this.mat = null; }
}

// ---- the night of a Blackout ----

/** Spacing of the night's vertices: it lies over a whole base, so it follows the land more loosely than a field's patch and is drawn a little in front of it. */
const NIGHT_STEP = 14;
const NIGHT = new Vector4();
const MORE = new Vector4();

const NIGHT_VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position; in vec2 uv; uniform mat4 viewProjection; out vec2 vP;
void main() { gl_Position = viewProjection * vec4(position, 1.0); vP = uv; }
`;
const NIGHT_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 vP; uniform vec4 uNight; uniform vec4 uMore; uniform vec3 uTint; out vec4 fragColor;
float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  float front = uNight.x; float dark = uNight.z; float T = uNight.w; float run = uMore.x; float seed = uMore.y;
  float d = length(vP); float px = max(length(fwidth(vP)) * 0.7071, 0.01);
  // the edge runs out block by block, as a town's lights go, no two blocks at the same moment, and stops on the blocks: a hard stepped line that glows low while the cut lasts
  vec2 cell = floor(vP / 26.0); float block = h2(cell + seed) * 46.0; float rag = vn(vP / 34.0 + seed * 7.0) * 60.0 - 30.0;
  float at = d + block * 0.75 + rag * 0.5; float in1 = 1.0 - smoothstep(-6.0, 6.0, at - front); float edge = exp(-abs(at - front) / 11.0); float lip = edge * max(run, 0.30 + 0.10 * sin(T * 0.10));
  // the dark is not flat: it lies deepest in the middle and has a slow grain
  float a = in1 * dark * (0.80 - 0.12 * vn(vP / 90.0 + T * 0.004));
  vec2 g = abs(fract(vP / 26.0) - 0.5) * 26.0; float wire = 1.0 - smoothstep(0.5, 0.5 + px * 1.3, 13.0 - max(g.x, g.y));
  float gone = exp(-max(0.0, front - at) / 60.0) * in1 * run; // the grid shows for a moment behind the front as it is cut
  vec3 L = vec3(0.006, 0.010, 0.026) * a + (uTint * (lip * 0.95 + gone * wire * 0.85 + gone * 0.10) + vec3(1.0, 0.7, 0.6) * lip * lip * 0.35 * run) * dark;
  a = max(a, lip * 0.5 * dark); if (a < 0.004) discard; fragColor = vec4(L, a);
}
`;

/** One base's night: a patch of dark that hugs the land round its power plants. The units and buildings in it are not covered by it, only the ground: they stay as readable as they were. */
export class NightPatch {
  private readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  private arrived: number | null = null;

  constructor(scene: Scene, plan: NightPlan, ground: (x: number, y: number) => number, private readonly seed: number, tint: readonly [number, number, number]) {
    const g = fieldPatch({ x: plan.x, y: plan.y, radius: plan.reach }, ground, NIGHT_STEP, false);
    const mesh = new Mesh('power-night', scene);
    const vd = new VertexData(); const pos = new Float32Array(g.count * 3); const uv = new Float32Array(g.count * 2);
    for (let i = 0; i < g.count; i++) {
      const x = g.positions[i * 3] as number, y = g.positions[i * 3 + 1] as number;
      pos[i * 3] = x; pos[i * 3 + 1] = (g.positions[i * 3 + 2] as number) + 0.6; pos[i * 3 + 2] = -y; uv[i * 2] = x - plan.x; uv[i * 2 + 1] = y - plan.y;
    }
    vd.positions = pos; vd.uvs = uv; vd.indices = g.indices; vd.applyToMesh(mesh);
    mesh.isPickable = false; mesh.alphaIndex = 988; mesh.freezeWorldMatrix();
    const mat = new ShaderMaterial('power-night', scene, { vertexSource: NIGHT_VERTEX, fragmentSource: NIGHT_FRAGMENT }, { attributes: ['position', 'uv'], uniforms: ['viewProjection', 'uNight', 'uMore', 'uTint'], needAlphaBlending: true });
    mat.backFaceCulling = false; mat.disableDepthWrite = true; mat.zOffset = -4; mat.zOffsetUnits = -4; mat.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    mat.setVector3('uTint', new Vector3(tint[0], tint[1], tint[2]));
    mesh.material = mat;
    this.mesh = mesh; this.mat = mat;
  }

  show(front: number, reach: number, dark: number, time: number): void {
    this.mesh.setEnabled(dark > 0.003);
    const run = front < reach - 0.5 ? 1 : Math.max(0, 1 - (time - (this.arrived ??= time)) / 12);
    this.mat.setVector4('uNight', NIGHT.copyFromFloats(front, reach, dark, time % 36000));
    this.mat.setVector4('uMore', MORE.copyFromFloats(run, this.seed, 0, 0));
  }

  dispose(): void { this.mesh.dispose(); this.mat.dispose(); }
}
