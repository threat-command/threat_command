// Draws the 2050 Canopy's hard-light domes (docs/components/dome-shield.md R6, R7). What is drawn and when is `packages/client/src/render/domeLook.ts` (pure, tested); this puts it on
// the screen. Two thin-instanced meshes hold every dome on the map, so the cost does not grow with the number of draws:
//   - the shell: a geodesic half sphere of 160 flat panels (480 vertices), squashed to a low canopy. Only the near side is drawn (the far side is discarded per pixel), so there is one
//     layer of seams over the units, never two. The panels are almost clear; the seams and the silhouette carry the owner's colour. Low charge drops panels out and makes the seams
//     flicker; a soaked hit lights the panels round the point and sends a ripple over the shell; a break throws the panels outward and down; a restore builds them up from the ground.
//   - the foot: a thin ring on the ground at the radius, solid while the dome stands, dashed and dim while it is down and recharging.
// Blending is premultiplied: the seams cover a little (so they read on bright sand as well as dark rock) and add a little light; the panels cover almost nothing, so a unit under the
// dome is drawn as it would be without it. Neither writes depth. Cost with six domes: two draw calls, 2,880 shell and 1,152 ring vertices, and per frame six domes' worth of 24 floats
// copied into buffers made once (no allocation).
import { Constants, Mesh, ShaderMaterial, Vector3, VertexData } from '@babylonjs/core';
import type { Scene } from '@babylonjs/core';
import type { DomeView, SimEvent } from '@threat-command/sim';
import { DOME_LOOK, DOME_VEC4, DomeTracker, domeGeometry, domeInstances, type DomeInstances, type DomePlace } from '@threat-command/client/render/domeLook';
import type { SnapshotStore } from '../sim/snapshotStore';

/** What the layer reads of the snapshot store: the two latest ticks' poses and where the frame falls between them. */
export type DomeStore = Pick<SnapshotStore, 'prev' | 'cur' | 'tick' | 'alpha'>;

const HASH = /* glsl */ `
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
`;

const SHELL_VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position;
in vec3 bary;
in vec4 facet;
in vec4 iCentre;
in vec4 iTint;
in vec4 iHitA;
in vec4 iHitB;
in vec4 iState;
in vec4 iMisc;
uniform mat4 viewProjection;
uniform float uHeight;
uniform float uCalm;
out vec3 vUnit;
out vec3 vBary;
out vec4 vFacet;
out vec3 vWorld;
out vec3 vNormal;
out vec4 vTint;
out vec4 vHitA;
out vec4 vHitB;
out vec4 vState;
out float vSeed;
out float vBoost;
out float vVis;
out float vArrive;
const float SHATTER = ${DOME_LOOK.shatterSeconds.toFixed(3)};
const float RESTORE = ${DOME_LOOK.restoreSeconds.toFixed(3)};
void main() {
  vec3 p = position;
  vec3 c = facet.xyz;
  float seed = facet.w;
  float vis = 1.0;
  float arrive = 0.0;
  float br = iState.x;
  if (br >= 0.0) {
    // the break: each panel flies out along its own direction, tumbles down and shrinks to its centre
    float k = clamp(br / SHATTER, 0.0, 1.0);
    float e = 1.0 - (1.0 - k) * (1.0 - k);
    if (uCalm < 0.5) p = c + (p - c) * (1.0 - 0.7 * k) + c * (0.5 * e * (0.5 + seed)) + vec3(0.0, -0.7 * k * k, 0.0);
    vis = 1.0 - k * k;
  } else if (iState.y >= 0.0) {
    // the restore: panels arrive from just outside the shell, the lowest first, each with a flash on arrival
    float since = iState.y - c.y * RESTORE * 0.45;
    float k = clamp(since / (RESTORE * 0.55), 0.0, 1.0);
    float e = 1.0 - (1.0 - k) * (1.0 - k) * (1.0 - k);
    if (uCalm < 0.5) p = c * (1.0 + 0.3 * (1.0 - e)) + (p - c) * e;
    vis = e;
    arrive = k < 1.0 ? 0.35 * k : exp(-(since - RESTORE * 0.55) * 8.0);
  }
  // sheared onto the ground's plane: the foot lies on the slope, the shell stays upright
  vec3 local = vec3(p.x, p.y * uHeight, p.z) * iCentre.w;
  local.y += iMisc.z * local.x + iMisc.w * local.z;
  vec3 world = iCentre.xyz + local;
  gl_Position = viewProjection * vec4(world, 1.0);
  vUnit = position;
  vBary = bary;
  vFacet = facet;
  vWorld = world;
  // the squashed shell's normal at the panel's centre (a sphere squashed by h in y has its normals stretched by 1/h)
  vNormal = vec3(c.x, c.y / uHeight, c.z);
  vTint = iTint;
  vHitA = iHitA;
  vHitB = iHitB;
  vState = iState;
  vSeed = iMisc.x;
  vBoost = iMisc.y > 1.5 ? 1.0 : 0.0;
  vVis = vis;
  vArrive = arrive;
}
`;

const SHELL_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform vec3 uCam;
uniform float uTime;
uniform float uCalm;
in vec3 vUnit;
in vec3 vBary;
in vec4 vFacet;
in vec3 vWorld;
in vec3 vNormal;
in vec4 vTint;
in vec4 vHitA;
in vec4 vHitB;
in vec4 vState;
in float vSeed;
in float vBoost;
in float vVis;
in float vArrive;
out vec4 fragColor;
const float HIT = ${DOME_LOOK.hitSeconds.toFixed(3)};
${HASH}
// the seams: crisp at any zoom (the width is in pixels, from the screen-space slope of the corner weights)
float seam(vec3 b, float px) {
  vec3 w = fwidth(b) * px;
  vec3 a = smoothstep(w * 0.5, w * 1.5, b);
  return 1.0 - min(min(a.x, a.y), a.z);
}
// a soaked hit: the panels round the point light whole (hard light, not a glow), a ripple runs out over the shell
float hitLight(vec4 h, float power) {
  if (h.w < 0.0) return 0.0;
  float age = h.w;
  float panel = (1.0 - smoothstep(0.16, 0.46, length(vFacet.xyz - h.xyz))) * exp(-age * 4.0); // still a third as bright 0.3 s on: long enough to see at game speed
  float ring = 0.0;
  if (uCalm < 0.5) {
    float r = age * 2.4;
    float d = length(vUnit - h.xyz);
    ring = exp(-pow((d - r) / 0.09, 2.0)) * (1.0 - age / HIT);
  }
  return (panel + ring) * power;
}
void main() {
  if (vVis <= 0.004) discard;
  vec3 n = normalize(vNormal);
  vec3 v = normalize(uCam - vWorld);
  float ndv = dot(n, v);
  if (ndv < -0.02) discard; // the far side of the shell: one layer over the units, never two
  float charge = vTint.a;
  float fs = vFacet.w;
  // low charge: the shell thins, panels drop out and come back, the seams flicker (held still for reduced motion)
  float low = 1.0 - smoothstep(0.05, 0.4, charge);
  float tick = uCalm > 0.5 ? 0.0 : floor(uTime * 7.0 + fs * 3.0);
  float keep = 1.0;
  if (low > 0.0 && vState.x < 0.0) keep = step(hash11(fs * 917.0 + vSeed * 131.0 + tick * 3.7), 1.0 - 0.65 * low);
  float flick = uCalm > 0.5 ? 1.0 - 0.3 * low : 1.0 - low * (0.25 + 0.25 * sin(uTime * 19.0 + vSeed * 40.0 + fs * 9.0));
  float strength = mix(0.3, 1.0, smoothstep(0.0, 0.8, charge)) * (1.0 + 0.35 * vBoost);
  float fres = pow(1.0 - clamp(ndv, 0.0, 1.0), 3.0);
  // doubled (Stand Fast): thicker, whiter seams and a stronger shell, so the doubled pool reads at a glance
  float s = seam(vBary, mix(0.7, 1.25, charge) * (1.0 + 0.8 * vBoost));
  // hard light: a flat panel turned towards the sun catches it whole, so the shell reads as plates, not as a wire frame
  float catchLight = pow(max(dot(n, normalize(vec3(-0.45, 0.8, 0.4))), 0.0), 12.0) * (0.5 + fs);
  // the foot of the shell is a hard edge, the crown the faintest part
  float foot = 1.0 - smoothstep(0.0, 0.06, vUnit.y);
  vec3 tint = vTint.rgb;
  vec3 lit = mix(tint, vec3(1.0), 0.5 + 0.2 * vBoost);
  float hit = hitLight(vHitA, vState.z) + hitLight(vHitB, vState.w);
  // coverage (alpha) and light (rgb), premultiplied
  // the crown (over the units) is the faintest part; the seams and panels gain towards the silhouette, where they hide nothing
  float panelA = (0.018 + 0.03 * fs + 0.16 * fres + 0.14 * catchLight) * strength * keep;
  float seamA = s * (0.28 + 0.6 * fres) * strength * keep * flick;
  float footA = foot * 0.55 * strength;
  float hitA = min(hit, 1.0) * 0.85;
  float arrive = vArrive * 0.45;
  float breakFlash = vState.x >= 0.0 ? exp(-vState.x * 9.0) * 0.9 : 0.0;
  float a = clamp(panelA + seamA * 0.7 + footA * 0.6 + hitA * 0.5 + (arrive + breakFlash) * 0.25, 0.0, 0.85) * vVis;
  vec3 rgb = (tint * panelA * 1.1 + lit * (seamA + footA) + mix(lit, vec3(1.0), 0.4) * hitA * 1.6 + lit * (arrive + breakFlash)) * vVis;
  fragColor = vec4(rgb, a);
}
`;

const RING_VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position;
in vec2 uv;
in vec4 iCentre;
in vec4 iTint;
in vec4 iState;
in vec4 iMisc;
uniform mat4 viewProjection;
out vec2 vUv;
out vec4 vTint;
out vec4 vState;
out vec4 vMisc;
void main() {
  vec3 local = vec3(position.x, 0.0, position.z) * iCentre.w;
  vec3 world = iCentre.xyz + vec3(local.x, 1.2 + iMisc.z * local.x + iMisc.w * local.z, local.z);
  gl_Position = viewProjection * vec4(world, 1.0);
  vUv = uv;
  vTint = iTint;
  vState = iState;
  vMisc = iMisc;
}
`;

const RING_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform float uTime;
uniform float uCalm;
in vec2 vUv;
in vec4 vTint;
in vec4 vState;
in vec4 vMisc;
out vec4 fragColor;
const float SHATTER = ${DOME_LOOK.shatterSeconds.toFixed(3)};
void main() {
  float charge = vTint.a;
  float down = vState.x >= 0.0 ? 1.0 : 0.0;
  // a lost carrier leaves nothing behind once its panels are gone
  float gone = vMisc.y > 0.5 && vMisc.y < 1.5 ? 1.0 : 0.0;
  float boost = vMisc.y > 1.5 ? 1.0 : 0.0;
  float fade = gone > 0.5 ? clamp(1.0 - vState.x / SHATTER, 0.0, 1.0) : 1.0;
  float d = abs(vUv.y - 0.5);
  float w = fwidth(vUv.y) * (1.0 + 1.2 * boost);
  // doubled: the foot is a thicker line with a second, thin one just inside it
  float core = 1.0 - smoothstep(w * 0.8, w * 1.8, d);
  core = max(core, boost * (1.0 - smoothstep(w * 0.3, w * 0.9, abs(vUv.y - 0.22))) * 0.8);
  float glow = exp(-d * 9.0) * 0.35;
  float dash = 1.0;
  if (down > 0.5) {
    float u = fract(vUv.x * 36.0 - (uCalm > 0.5 ? 0.0 : uTime * 0.08));
    dash = step(u, 0.45);
  }
  float strength = down > 0.5 ? 0.42 : mix(0.45, 1.0, smoothstep(0.0, 0.8, charge));
  float flash = vState.x >= 0.0 ? exp(-vState.x * 7.0) : 0.0;
  if (vState.y >= 0.0) flash = max(flash, exp(-vState.y * 6.0));
  vec3 lit = mix(vTint.rgb, vec3(1.0), 0.45);
  float a = clamp((core * 0.8 + glow * 0.4) * dash * strength + flash * glow, 0.0, 0.9) * fade;
  fragColor = vec4(lit * ((core + glow) * dash * strength + flash * (glow + core)) * fade, a);
}
`;

const RING_SEGMENTS = 96;

/** The Canopy domes: one call a frame with the latest tick's list and the frame's events. */
export class DomeLayer {
  private readonly tracker = new DomeTracker();
  private readonly data: DomeInstances = domeInstances();
  private readonly shell: Mesh;
  private readonly ring: Mesh;
  private readonly shellMat: ShaderMaterial;
  private readonly ringMat: ShaderMaterial;
  private readonly camPos = new Vector3();
  /** The two meshes and the instance buffers each reads, made once (the frame loop allocates nothing). */
  private readonly parts: { mesh: Mesh; buffers: readonly string[] }[];
  private motionQuery: MediaQueryList | null = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  private store: DomeStore | null = null;
  private alpha = 1;
  private heightAt: (x: number, y: number) => number = () => 0;
  private colorOf: (owner: number) => string | null | undefined = () => null;
  /** Made once: reads the fields above, set at each frame. */
  private readonly place: DomePlace = {
    carrierAt: (id, out) => {
      const cur = this.store?.cur.get(id);
      if (cur === undefined) return false;
      const prev = this.store?.prev.get(id);
      const a = this.alpha;
      out.x = prev === undefined ? cur.x : prev.x + (cur.x - prev.x) * a;
      out.y = prev === undefined ? cur.y : prev.y + (cur.y - prev.y) * a;
      return true;
    },
    heightAt: (x, y) => this.heightAt(x, y),
    colorOf: (owner) => this.colorOf(owner),
  };
  /** CPU time of the last frame's call in milliseconds (QA: the frame cost). */
  lastMs = 0;

  constructor(private readonly scene: Scene) {
    const g = domeGeometry();
    const shell = new Mesh('canopy-dome-shell', scene);
    const vd = new VertexData();
    vd.positions = g.positions;
    vd.indices = Array.from({ length: g.panels * 3 }, (_, i) => i);
    vd.applyToMesh(shell, false);
    shell.setVerticesData('bary', g.bary, false, 3);
    shell.setVerticesData('facet', g.facet, false, 4);
    this.shell = shell;
    this.shellMat = new ShaderMaterial('canopy-dome-shell', scene, { vertexSource: SHELL_VERTEX, fragmentSource: SHELL_FRAGMENT }, {
      attributes: ['position', 'bary', 'facet', 'iCentre', 'iTint', 'iHitA', 'iHitB', 'iState', 'iMisc'], uniforms: ['viewProjection', 'uHeight', 'uCalm', 'uCam', 'uTime'], needAlphaBlending: true,
    });
    this.shellMat.setFloat('uHeight', DOME_LOOK.heightRatio);

    // the foot: an annulus a little either side of the radius, v across it (0 inside, 1 outside), u round it
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= RING_SEGMENTS; i++) {
      const t = i / RING_SEGMENTS;
      const a = t * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      pos.push(c * 0.965, 0, s * 0.965, c * 1.035, 0, s * 1.035);
      uv.push(t, 0, t, 1);
      if (i < RING_SEGMENTS) { const o = i * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    }
    const ring = new Mesh('canopy-dome-foot', scene);
    const rd = new VertexData();
    rd.positions = pos;
    rd.uvs = uv;
    rd.indices = idx;
    rd.applyToMesh(ring, false);
    this.ring = ring;
    this.ringMat = new ShaderMaterial('canopy-dome-foot', scene, { vertexSource: RING_VERTEX, fragmentSource: RING_FRAGMENT }, {
      attributes: ['position', 'uv', 'iCentre', 'iTint', 'iState', 'iMisc'], uniforms: ['viewProjection', 'uCalm', 'uTime'], needAlphaBlending: true,
    });

    const max = DOME_LOOK.maxDomes;
    // Babylon caps thinInstanceCount at the matrix buffer's size, so one must exist (identity; the shaders never read it)
    const ident = new Float32Array(max * 16);
    for (let i = 0; i < max; i++) { ident[i * 16] = 1; ident[i * 16 + 5] = 1; ident[i * 16 + 10] = 1; ident[i * 16 + 15] = 1; }
    this.parts = [{ mesh: shell, buffers: ['iCentre', 'iTint', 'iHitA', 'iHitB', 'iState', 'iMisc'] }, { mesh: ring, buffers: ['iCentre', 'iTint', 'iState', 'iMisc'] }];
    for (const { mesh, buffers } of this.parts) {
      const mat = mesh === shell ? this.shellMat : this.ringMat;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.alphaMode = Constants.ALPHA_PREMULTIPLIED;
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.doNotSyncBoundingInfo = true;
      mesh.thinInstanceSetBuffer('matrix', ident, 16, true);
      for (const b of buffers) mesh.thinInstanceSetBuffer(b, this.buffer(b), DOME_VEC4, false);
      mesh.thinInstanceCount = 0;
      mesh.setEnabled(false);
    }
    ring.alphaIndex = 991; // with the ground fields, before the particles
    shell.alphaIndex = 1190; // after the particles under it, before Blind's dome
  }

  private buffer(name: string): Float32Array {
    const d = this.data;
    switch (name) {
      case 'iCentre': return d.centre;
      case 'iTint': return d.tint;
      case 'iHitA': return d.hitA;
      case 'iHitB': return d.hitB;
      case 'iState': return d.state;
      default: return d.misc;
    }
  }

  /**
   * One render frame: the latest tick's domes (`SimClient.domes`), the events drained this frame, the snapshot store, `nowMs` (performance.now), the ground and the owners' colours. A dome
   * is drawn where its carrier is drawn, between the last two ticks, so it glides with the vehicle instead of stepping a tick at a time.
   */
  frame(domes: readonly DomeView[], events: readonly SimEvent[], store: DomeStore, nowMs: number, heightAt: (x: number, y: number) => number, colorOf: (owner: number) => string | null | undefined): void {
    const t0 = performance.now();
    const now = nowMs / 1000;
    this.tracker.sync(domes, now, store.tick);
    for (const e of events) this.tracker.event(e, now);
    this.store = store;
    this.alpha = store.alpha(nowMs);
    this.heightAt = heightAt;
    this.colorOf = colorOf;
    const n = this.tracker.size === 0 ? 0 : this.tracker.write(this.data, now, this.place);
    const on = n > 0;
    for (const { mesh, buffers } of this.parts) {
      if (mesh.isEnabled() !== on) mesh.setEnabled(on);
      mesh.thinInstanceCount = n;
      if (on) for (const b of buffers) mesh.thinInstanceBufferUpdated(b);
    }
    if (on) {
      const cam = this.scene.activeCamera;
      if (cam !== null) this.camPos.copyFrom(cam.globalPosition);
      const calm = this.motionQuery?.matches === true ? 1 : 0;
      const time = now % 3600;
      this.shellMat.setVector3('uCam', this.camPos);
      this.shellMat.setFloat('uTime', time);
      this.shellMat.setFloat('uCalm', calm);
      this.ringMat.setFloat('uTime', time);
      this.ringMat.setFloat('uCalm', calm);
    }
    this.lastMs = performance.now() - t0;
  }

  /** Domes drawn in the last frame (QA). */
  get drawn(): number { return this.tracker.count; }

  dispose(): void {
    this.shell.dispose();
    this.ring.dispose();
    this.shellMat.dispose();
    this.ringMat.dispose();
  }
}
