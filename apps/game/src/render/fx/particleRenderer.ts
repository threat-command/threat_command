// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): draws the FX manager's buckets as thin-instanced billboards, one batch per (texture, blend); additive, alpha, alpha-test and multiply.
// Filled by WP-A. The `particles` subsystem: reads the FX documents of the install through the data source, creates the manager, the FX player and the dispatcher, feeds the dispatcher the effect events of each
// frame, steps the manager once per new logic tick and draws its buckets. One unit quad per (texture, blend, kind) with per-instance position, size, angle and colour; the vertex shader billboards it
// (`PointGroupClass`, W3D's own batching, is the same thing). Blends are EA's presets: additive adds texture times colour, alpha blends by the texture's and the particle's alpha, alpha-test discards under
// 0.375 and writes depth, multiply multiplies the framebuffer. Particles draw last of the transparent things and never write depth (except alpha-test), as in W3DParticleSystemManager::doParticles.
import { Constants, Mesh, ShaderMaterial, VertexData } from '@babylonjs/core';
import type { Texture } from '@babylonjs/core';
import type { Scene } from '@babylonjs/core';
import { PARTICLE_STRIDE, createFxDispatcher, createFxManager, createFxPlayer, parseFieldLooks, priorityIndex } from '@threat-command/client/fx/index';
import type { FxContext, FxDispatcher, FxDocs, FxManager, FxPlayer, LightPulse, ParticleBucket } from '@threat-command/client/fx/index';
import type { BoneLocator, LookFrame, LookLod, LookMapInfo, LookSnapshot, LookSubsystem } from '@threat-command/client/look/contracts';
import type { LookSceneContext, LookSceneFactory } from '@threat-command/client/look/worldLook';
import type { DamageFxV0, FxListsV0, ObjectFxV0, ParticlesV0 } from '@threat-command/packs';
import { fxDataSource, fxShared } from './fxData';
import type { FxDataSource } from './fxData';
import { FieldRenderer } from './fieldRenderer';
import { StrikeRenderer } from './strikeRenderer';
import { BLAST_PUSH, applyBlastLook, blastLookOn } from './blastLook';
import { StreakRenderer } from './streakRenderer';
import { TextureCache } from './textures';

const VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec2 position;
in vec2 uv;
in vec4 iPosSize;
in vec4 iColor;
in float iAngle;
uniform mat4 viewProjection;
uniform mat4 view;
uniform float uGround;
uniform float uPush;
out vec2 vUv;
out vec4 vColor;
void main() {
  float c = cos(iAngle);
  float s = sin(iAngle);
  vec2 r = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
  vec3 world;
  if (uGround > 0.5) {
    // ground aligned: lies flat, and EA's flat quad is twice the size of a billboard of the same size (PointGroupClass::Update_Arrays)
    world = iPosSize.xyz + vec3(r.x, 0.0, -r.y) * (iPosSize.w * 2.0);
  } else {
    vec3 right = vec3(view[0][0], view[1][0], view[2][0]);
    vec3 up = vec3(view[0][1], view[1][1], view[2][1]);
    world = iPosSize.xyz + (right * r.x + up * r.y) * iPosSize.w;
    // uPush (the 2050 blast look only, 0 otherwise): a large sprite is lifted by a fraction of its size, so that its lower edge is not cut off by the ground it stands on (a flat billboard
    // that dips below the ground shows as a fireball sliced along a horizontal line)
    world.y += uPush * 0.45 * iPosSize.w * clamp((iPosSize.w - 8.0) / 16.0, 0.0, 1.0);
  }
  gl_Position = viewProjection * vec4(world, 1.0);
  vUv = uv;
  vColor = iColor;
}
`;

const fragment = (blend: ParticleBucket['blend']): string => /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D tex;
in vec2 vUv;
in vec4 vColor;
out vec4 fragColor;
void main() {
  vec4 t = texture(tex, vUv);
${blend === 'additive' ? '  fragColor = vec4(t.rgb * vColor.rgb, 1.0);'
  : blend === 'multiply' ? '  fragColor = vec4(t.rgb * vColor.rgb, 1.0);'
  : blend === 'alphaTest' ? '  float a = t.a * vColor.a;\n  if (a < 0.375) discard;\n  fragColor = vec4(t.rgb * vColor.rgb, 1.0);'
  : '  fragColor = vec4(t.rgb * vColor.rgb, t.a * vColor.a);'}
}
`;

interface Slot {
  mesh: Mesh;
  mat: ShaderMaterial;
  capacity: number;
  posSize: Float32Array; color: Float32Array; angle: Float32Array;
  used: boolean;
}

/** One thin-instanced quad mesh per (texture, blend, kind, ground) bucket. */
export class ParticleBuckets {
  private readonly slots = new Map<string, Slot>();
  private readonly mats = new Map<string, ShaderMaterial>();
  private order = 0;
  drawn = 0;
  drawCalls = 0;
  constructor(private readonly scene: Scene, private readonly textures: TextureCache, private readonly push = 0) {}

  private material(blend: ParticleBucket['blend'], ground: boolean): ShaderMaterial {
    const key = `${blend}|${ground}`;
    let m = this.mats.get(key);
    if (m !== undefined) return m;
    m = new ShaderMaterial(`fx-${key}`, this.scene, { vertexSource: VERTEX, fragmentSource: fragment(blend) }, {
      attributes: ['position', 'uv', 'iPosSize', 'iColor', 'iAngle'], uniforms: ['viewProjection', 'view', 'uGround', 'uPush'], samplers: ['tex'], needAlphaBlending: blend !== 'alphaTest',
    });
    m.backFaceCulling = false;
    m.setFloat('uGround', ground ? 1 : 0);
    m.setFloat('uPush', this.push);
    // additive adds (ONE, ONE); alpha blends (SRC_ALPHA, ONE_MINUS_SRC_ALPHA); multiply is (ZERO, SRC_COLOR); alpha-test writes depth and does not blend
    m.alphaMode = blend === 'additive' ? Constants.ALPHA_ONEONE : blend === 'multiply' ? Constants.ALPHA_MULTIPLY : Constants.ALPHA_COMBINE;
    m.disableDepthWrite = blend !== 'alphaTest';
    this.mats.set(key, m);
    return m;
  }

  private slot(key: string, b: ParticleBucket, texture: Texture): Slot {
    let s = this.slots.get(key);
    if (s === undefined) {
      const mesh = new Mesh(`fx-bucket-${key}`, this.scene);
      const vd = new VertexData();
      vd.positions = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
      vd.indices = [0, 1, 2, 0, 2, 3];
      vd.applyToMesh(mesh);
      mesh.setVerticesData('uv', [0, 1, 1, 1, 1, 0, 0, 0], false);
      // the shader reads the corner as a 2D vector
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.doNotSyncBoundingInfo = true;
      mesh.alphaIndex = 1000 + this.order++;
      const mat = this.material(b.blend, b.groundAligned);
      mesh.material = mat;
      s = { mesh, mat, capacity: 0, posSize: new Float32Array(0), color: new Float32Array(0), angle: new Float32Array(0), used: false };
      this.slots.set(key, s);
    }
    s.mat.setTexture('tex', texture);
    return s;
  }

  /** Writes the buckets into the instance buffers. `forward` is the camera's view direction in Babylon space (volume particles are stacked along it). */
  update(buckets: readonly ParticleBucket[], forward: { x: number; y: number; z: number }): void {
    for (const s of this.slots.values()) s.used = false;
    this.drawn = 0;
    this.drawCalls = 0;
    for (const b of buckets) {
      if (b.texture === null) continue;
      const tex = this.textures.get(b.texture);
      if (tex === null) continue;
      const key = `${b.texture}|${b.blend}|${b.kind}|${b.groundAligned}`;
      const layers = b.kind === 'volumeParticle' ? 6 : 1;
      const need = b.count * layers;
      const s = this.slot(key, b, tex);
      if (s.capacity < need) {
        const cap = Math.max(256, need * 2);
        s.posSize = new Float32Array(cap * 4); s.color = new Float32Array(cap * 4); s.angle = new Float32Array(cap);
        s.capacity = cap;
        // Babylon caps `thinInstanceCount` at the size of the matrix buffer, so one (identity, never read by the shader) must exist
        const ident = new Float32Array(cap * 16);
        for (let i = 0; i < cap; i++) { ident[i * 16] = 1; ident[i * 16 + 5] = 1; ident[i * 16 + 10] = 1; ident[i * 16 + 15] = 1; }
        s.mesh.thinInstanceSetBuffer('matrix', ident, 16, true);
        s.mesh.thinInstanceSetBuffer('iPosSize', s.posSize, 4, false);
        s.mesh.thinInstanceSetBuffer('iColor', s.color, 4, false);
        s.mesh.thinInstanceSetBuffer('iAngle', s.angle, 1, false);
      }
      const d = b.data;
      let n = 0;
      for (let i = 0; i < b.count; i++) {
        const o = i * PARTICLE_STRIDE;
        for (let k = 0; k < layers; k++) {
          // sim (x, y, z) is Babylon (x, z, -y); a stack of volume layers runs along the view direction
          const off = layers === 1 ? 0 : (k - (layers - 1) / 2) * 0.12 * (d[o + 3] as number);
          s.posSize[n * 4] = (d[o] as number) + forward.x * off; s.posSize[n * 4 + 1] = (d[o + 2] as number) + forward.y * off; s.posSize[n * 4 + 2] = -(d[o + 1] as number) + forward.z * off; s.posSize[n * 4 + 3] = d[o + 3] as number;
          s.color[n * 4] = d[o + 5] as number; s.color[n * 4 + 1] = d[o + 6] as number; s.color[n * 4 + 2] = d[o + 7] as number; s.color[n * 4 + 3] = (d[o + 8] as number) / (layers === 1 ? 1 : Math.sqrt(layers));
          s.angle[n] = d[o + 4] as number;
          n++;
        }
      }
      s.mesh.thinInstanceCount = n;
      s.mesh.thinInstanceBufferUpdated('iPosSize');
      s.mesh.thinInstanceBufferUpdated('iColor');
      s.mesh.thinInstanceBufferUpdated('iAngle');
      s.mesh.setEnabled(true);
      s.used = true;
      this.drawn += n;
      this.drawCalls++;
    }
    for (const s of this.slots.values()) if (!s.used) { s.mesh.thinInstanceCount = 0; s.mesh.setEnabled(false); }
  }

  get meshes(): number { return this.slots.size; }

  dispose(): void {
    for (const s of this.slots.values()) s.mesh.dispose();
    for (const m of this.mats.values()) m.dispose();
    this.slots.clear();
    this.mats.clear();
  }
}

type Phase = 'idle' | 'loading' | 'ready' | 'none';
/** The high preset's particle cap: a field's power sprites are drawn in full at it and thin in proportion below it (the quality governor's particle share). */
const FULL_PARTICLES = 3000;
const fieldDensity = (lod: LookLod): number => Math.min(1, Math.max(0.2, lod.maxParticleCount / FULL_PARTICLES));
/** The skin's field looks (`gen.field-looks/0`): the engine-generic pack has it, the Zero Hour import does not. */
const FIELDS_FILE = 'fx/fields.json';

/** The `particles` subsystem: creates the manager and the dispatcher once the install's FX documents are in, steps them once per new tick, draws the buckets. */
class ParticlesSubsystem implements LookSubsystem {
  readonly id = 'particles' as const;
  private phase: Phase = 'idle';
  private docs: FxDocs | null = null;
  private manager: FxManager | null = null;
  private player: FxPlayer | null = null;
  private dispatcher: FxDispatcher | null = null;
  private buckets: ParticleBuckets | null = null;
  private streaks: StreakRenderer | null = null;
  /** The ground fields of the munitions (`fx/fields.json`); null for a skin without them (the Zero Hour import). */
  private fields: FieldRenderer | null = null;
  /** The looks of the powers aimed at a place (strikeRenderer.ts), of the same skin. */
  private strikes: StrikeRenderer | null = null;
  private textures: TextureCache;
  private lod: LookLod | null = null;
  private groundHeight: (x: number, y: number) => number = () => 0;
  private viewer = 1;
  private snapshot: LookSnapshot | null = null;
  private readonly kindsOf = (template: string): readonly string[] => this.snapshot?.kindsOf(template) ?? [];
  private lastTick = -1;
  private note: string | null = null;
  private readonly shared;

  constructor(private readonly ctx: LookSceneContext) {
    this.textures = new TextureCache(ctx.scene, fxDataSource);
    this.shared = fxShared(ctx.scene);
  }

  mapChanged(_map: LookMapInfo | null): void {
    this.manager?.clear();
    this.player?.clear();
    this.dispatcher?.clear();
    this.fields?.clear();
    this.strikes?.clear();
    this.lastTick = -1;
  }

  lodChanged(lod: LookLod): void {
    this.lod = lod;
    this.manager?.configure({ maxParticles: lod.maxParticleCount, minPriority: Math.max(0, priorityIndex(lod.minParticlePriority)) });
    this.fields?.setDensity(fieldDensity(lod));
    this.strikes?.setDensity(fieldDensity(lod));
  }

  private begin(src: FxDataSource): void {
    this.phase = 'loading';
    void (async () => {
      try {
        const [p, f, d, o, fl] = await Promise.all([src.skinDoc('particles'), src.skinDoc('fxLists'), src.skinDoc('damageFx'), src.skinDoc('objectFx'), src.skinFile(FIELDS_FILE).catch(() => null)]);
        const raw: FxDocs = { particles: p as ParticlesV0 | null, fxLists: f as FxListsV0 | null, damage: d as DamageFxV0 | null, objects: o as ObjectFxV0 | null };
        const docs = blastLookOn() ? applyBlastLook(raw) : raw;
        if (docs.particles === null || docs.particles.systems.length === 0) { this.phase = 'none'; this.note = 'the install has no particle systems'; return; }
        this.docs = docs;
        this.build(docs);
        this.buildFields(fl);
        this.phase = 'ready';
        this.shared.live = true;
      } catch (e) {
        this.phase = 'none';
        this.note = e instanceof Error ? e.message : String(e);
        this.ctx.diag(`particles: ${this.note}`);
      }
    })();
  }

  private build(docs: FxDocs): void {
    const host = this.ctx;
    // the bones are the host's: the unit layer's locator answers a model's own node names (WP-B). Read at every call, never kept: the unit layer is made when a game starts, after these
    // documents load in the menu, so a locator kept here stayed the origin-only fallback for the whole game and every shot left the hull's centre, under the unit (2050 report 2026-10-24)
    const lights = { add: (p: LightPulse): void => { this.shared.pulses.push(p); this.shared.pulsesSeen++; } };
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    const fxctx: FxContext = {
      get bones(): BoneLocator { return host.bones; },
      decals: {
        addScorch: (x, y, radius, kind, tick, seed) => { if (host.isOn('scorch')) host.decals.addScorch(x, y, radius, kind, tick, seed); },
        addTrackEdge: (id, x, y, yaw, width, opacity, tick) => host.decals.addTrackEdge(id, x, y, yaw, width, opacity, tick),
        endTrack: (id) => host.decals.endTrack(id), clear: () => host.decals.clear(), counters: () => host.decals.counters(),
      },
      audio: host.audio, camera: { shake: (kind, at) => { if (host.isOn('cameraShake')) host.camera.shake(kind, at); } }, lights,
      groundHeight: (x, y) => self.groundHeight(x, y),
      get viewer(): number { return self.viewer; },
      objectState: (id) => self.dispatcher?.objectState(id) ?? 'gone',
      diag: (l) => host.diag(l),
    };
    const lod = this.lod;
    this.manager = createFxManager(docs, fxctx, { maxParticles: lod?.maxParticleCount ?? 3000, minPriority: lod === null ? 0 : Math.max(0, priorityIndex(lod.minParticlePriority)) });
    this.player = createFxPlayer(docs, this.manager, fxctx);
    this.dispatcher = createFxDispatcher(docs, this.player, this.manager, fxctx, { boneSystems: host.isOn('particles') });
    this.buckets = new ParticleBuckets(host.scene, this.textures, blastLookOn() ? BLAST_PUSH : 0);
    this.streaks = new StreakRenderer(host.scene, this.textures);
  }

  /** The field looks of the skin, when it has them: an unreadable document draws no fields and says why, and the rest of the FX go on. */
  private buildFields(bytes: Uint8Array | null): void {
    if (bytes === null) return;
    try {
      const looks = parseFieldLooks(JSON.parse(new TextDecoder().decode(bytes)));
      if (looks === null) { this.ctx.diag(`particles: ${FIELDS_FILE} is not a gen.field-looks/0 document`); return; }
      if (looks.rows.size > 0) {
        this.fields = new FieldRenderer(this.ctx.scene, this.textures, looks, this.ctx.colorOf);
        this.strikes = new StrikeRenderer(this.ctx.scene, this.textures, looks.sprites, this.ctx.colorOf);
        if (this.lod !== null) { this.fields.setDensity(fieldDensity(this.lod)); this.strikes.setDensity(fieldDensity(this.lod)); }
      }
    } catch (e) { this.ctx.diag(`particles: ${FIELDS_FILE}: ${e instanceof Error ? e.message : String(e)}`); }
  }

  update(frame: LookFrame): void {
    if (this.phase === 'idle') {
      const src = fxDataSource();
      if (src !== null && src.isOpen) this.begin(src);
      return;
    }
    if (this.phase !== 'ready' || this.manager === null || this.player === null || this.dispatcher === null || this.buckets === null || this.streaks === null) return;
    this.groundHeight = frame.camera.heightAt;
    this.viewer = frame.viewer;
    this.snapshot = frame.snapshot;
    if (frame.tick < this.lastTick) { this.manager.clear(); this.player.clear(); this.dispatcher.clear(); this.fields?.clear(); this.strikes?.clear(); }
    this.dispatcher.frame({ tick: frame.tick, snapshot: frame.snapshot, events: frame.eventsOfTick });
    this.manager.step(frame.tick);
    // the snapshot lets the player draw a flying munition at its projectile object (munitions.ts) and leave its trail
    this.player.step(frame.tick, frame.snapshot);
    this.lastTick = frame.tick;
    const cam = this.ctx.scene.activeCamera;
    const f = cam === null ? { x: 0, y: 0, z: -1 } : cam.getForwardRay(1).direction;
    this.buckets.update(this.manager.draw(frame.alpha), f);
    this.streaks.update(this.manager.streaks(frame.alpha), this.player.tracers(frame.tick, frame.alpha, frame.snapshot));
    this.fields?.update(frame.tick + frame.alpha, frame.snapshot.cur, frame.eventsOfTick, frame.camera.heightAt, f, frame.snapshot.prev, frame.alpha, this.kindsOf);
    if (this.fields !== null) this.strikes?.update(frame.tick + frame.alpha, frame.snapshot.cur, frame.snapshot.prev, frame.alpha, frame.eventsOfTick, this.fields.outbreaks, frame.camera.heightAt, f, this.kindsOf);
  }

  counters(): Readonly<Record<string, number>> {
    const m = this.manager;
    return {
      ready: this.phase === 'ready' ? 1 : 0,
      systems: m?.stats.systems ?? 0, particles: m?.stats.particles ?? 0, buckets: m?.stats.buckets ?? 0, drawn: this.buckets?.drawn ?? 0, drawCalls: this.buckets?.drawCalls ?? 0,
      meshes: this.buckets?.meshes ?? 0, stepMs: Math.round((m?.stats.stepMs ?? 0) * 1000) / 1000, created: m?.stats.created ?? 0, evicted: m?.stats.evicted ?? 0, dropped: m?.stats.dropped ?? 0,
      textures: this.textures.loaded, texturesFailed: this.textures.failed, played: this.dispatcher?.stats.played ?? 0, events: this.dispatcher?.stats.events ?? 0,
      lists: this.player?.stats.lists ?? 0, nuggets: this.player?.stats.nuggets ?? 0, tracers: this.player?.stats.tracers ?? 0, munitions: this.player?.stats.munitions ?? 0,
      persistent: this.dispatcher?.stats.persistent ?? 0,
      fields: this.fields?.fields ?? 0, fieldSprites: this.fields?.spritesDrawn ?? 0, swarmMotes: this.fields?.swarmMotes ?? 0,
      strikeBolts: this.strikes?.counts.bolts ?? 0, strikeRings: this.strikes?.counts.rings ?? 0, strikePatches: this.strikes?.counts.patches ?? 0, strikeSprites: this.strikes?.counts.sprites ?? 0,
    };
  }

  /** QA: the dispatcher and the manager (probes read the particles of a system, tests a bucket). */
  inspect(): { manager: FxManager | null; player: FxPlayer | null; dispatcher: FxDispatcher | null; docs: FxDocs | null; note: string | null } {
    return { manager: this.manager, player: this.player, dispatcher: this.dispatcher, docs: this.docs, note: this.note };
  }

  dispose(): void {
    this.shared.live = false;
    this.buckets?.dispose();
    this.streaks?.dispose();
    this.fields?.dispose();
    this.strikes?.dispose();
    this.textures.dispose();
    this.manager?.clear();
  }
}

/** The `particles` subsystem. The stub did nothing; this one draws once the install is open (with no data it stays idle and draws nothing, the old-pack rule). */
export const createParticlesSubsystem: LookSceneFactory = (ctx) => new ParticlesSubsystem(ctx);

