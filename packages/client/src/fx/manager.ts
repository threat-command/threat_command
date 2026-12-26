// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): `FxManager`: every live system, stepped once per logic tick.
// Filled by WP-A. `step(tick)` advances every live system exactly once per logic tick, whatever the render frame rate (mutation A-1), the way `ParticleSystemManager::update` does (ParticleSys.cpp:2928):
// systems in creation order (a slave comes before its master, since it is made inside the master's constructor), each one `ParticleSystem::update` (:1849): the initial delay, the wind, the transform of
// the object it is attached to, a burst when its delay is up, then every particle `Particle::update` (:358). `draw(alpha)` hands the renderer the buckets with positions interpolated between the last
// two ticks (L-D3, L-S10). Pure TypeScript: no Babylon, no DOM, no clock.
import type { ParticleBlendV0, ParticleKindV0, ParticleSystemV0 } from '@threat-command/packs';
import { MAX_KEYFRAMES, alphaRate, colorRate } from './keyframes';
import { PRIORITY_COUNT, PriorityQueues, priorityIndex } from './cap';
import type { Queued } from './cap';
import { emitPosition } from './emission';
import { createFxRng, fxSeed } from './rng';
import type { FxRng } from './rng';
import { SCALE_FACTOR, draw as drawRange, emitVelocity } from './velocity';
import { PARTICLE_STRIDE, STREAK_STRIDE } from './types';
import type { FxContext, FxDocs, FxStats, Mat3, ParticleBucket, ParticleView, SpawnOptions, StreakDraw } from './types';

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function mulMat(a: Mat3, b: Mat3): Mat3 {
  const o: number[] = new Array<number>(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = (a[r * 3] as number) * (b[c] as number) + (a[r * 3 + 1] as number) * (b[3 + c] as number) + (a[r * 3 + 2] as number) * (b[6 + c] as number);
  return o as unknown as Mat3;
}
/** `Matrix3D::Rotate_Z(yaw)`: the object's heading, counter-clockwise seen from above. */
export const rotZ = (a: number): Mat3 => { const c = Math.cos(a); const s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
export const rotX = (a: number): Mat3 => { const c = Math.cos(a); const s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
export const rotY = (a: number): Mat3 => { const c = Math.cos(a); const s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };

const BLENDS = { additive: 1, alpha: 2, alphaTest: 3, multiply: 4, none: 0 } as const;
const WIND_PINGPONG = 'pingPong';
/** A runaway guard: nothing in the stock data comes near it. */
const MAX_SYSTEMS = 6000;

/** A template ready to instantiate: the document row with its names resolved to indexes and its keyframes split into arrays. */
interface Tmpl {
  readonly doc: ParticleSystemV0;
  readonly index: number;
  readonly priority: number;
  readonly shader: number;
  readonly kind: ParticleKindV0;
  readonly alphaCount: number;
  readonly alphaLo: Float64Array; readonly alphaHi: Float64Array; readonly alphaFrames: Float64Array;
  readonly colorR: Float64Array; readonly colorG: Float64Array; readonly colorB: Float64Array; readonly colorFrames: Float64Array;
  /** `ColorScale` divided by 255 (ParticleSystem's constructor). */
  readonly colorScale: readonly [number, number];
  slave: Tmpl | null;
  attached: Tmpl | null;
  /** True when the template is drawn at all: a texture is named and found (the 6 absent from the install, the 2 heat-haze smudges and the unsupported drawable are not). */
  readonly drawn: boolean;
  readonly bucketKey: string;
}

class P implements Queued {
  qPrev: Queued | null = null; qNext: Queued | null = null; qList = -1; dead = false;
  x = 0; y = 0; z = 0; px = 0; py = 0; pz = 0;
  vx = 0; vy = 0; vz = 0; velDamping = 1;
  angle = 0; angularRate = 0; angularDamping = 1;
  lifetimeLeft = 0; createTick = 0;
  size = 0; sizeRate = 0; sizeRateDamping = 1;
  alpha = 0; alphaRate = 0; alphaTarget = 1;
  r = 0; g = 0; b = 0; rRate = 0; gRate = 0; bRate = 0; colorTarget = 1;
  colorScale = 0; windRandomness = 1; upTowardsEmitter = false; ex = 0; ey = 0; ez = 0;
  alphaValues = new Float64Array(MAX_KEYFRAMES); alphaFrames: Float64Array = new Float64Array(0);
  colorFrames: Float64Array = new Float64Array(0);
  personality = 0;
  /** The system this particle controls (PerParticleAttachedSystem). */
  controlled: Sys | null = null;
  sys: Sys | null = null;
}

class Sys {
  readonly particles: P[] = [];
  readonly rng: FxRng;
  // transforms: the local one (set by the creator) and the composite one (with the anchor), column-vector convention: world = R * local + T
  localR: Mat3; localT: [number, number, number];
  R: Mat3 = IDENTITY; T: [number, number, number] = [0, 0, 0];
  identity = true;
  /** `m_pos` and `m_lastPos`: where the anchor was this tick and last tick (emission is spread along the path between them). */
  pos: [number, number, number] = [0, 0, 0]; lastPos: [number, number, number] = [0, 0, 0]; firstPos = true;
  attach: SpawnOptions['attach'] | undefined;
  control: P | null = null;
  master: Sys | null = null;
  slave: Sys | null = null;
  delayLeft: number;
  burstDelayLeft = 0;
  lifetimeLeft: number;
  readonly forever: boolean;
  stopped = false; destroyed = false; shrouded = false; removed = false;
  sizeBonus = 0; personalityStore = 0;
  velCoeff = 1; countCoeff = 1; delayCoeff = 1; sizeCoeff = 1;
  windAngle = 0; windChange: number; windStart: number; windEnd: number; windToEnd = true;
  volume: ParticleSystemV0['volume']; slaveOffset: readonly [number, number, number];
  group: number;
  startTick: number;
  constructor(readonly handle: number, readonly tmpl: Tmpl, readonly opts: SpawnOptions, seed: number) {
    this.rng = createFxRng(seed);
    this.localR = opts.rotation ?? IDENTITY;
    this.localT = [opts.at.x, opts.at.y, opts.at.z];
    this.attach = opts.attach;
    const d = tmpl.doc;
    this.delayLeft = opts.initialDelay !== undefined ? Math.max(0, Math.trunc(opts.initialDelay)) : Math.max(0, Math.trunc(drawRange(d.initialDelay, this.rng)));
    this.forever = d.systemLifetime === 0;
    this.lifetimeLeft = d.systemLifetime;
    this.windChange = d.wind.angleChange[0];
    this.windStart = this.rng.real(d.wind.pingPongStart[0], d.wind.pingPongStart[1]);
    this.windEnd = this.rng.real(d.wind.pingPongEnd[0], d.wind.pingPongEnd[1]);
    this.windAngle = this.rng.real(this.windStart, this.windEnd);
    this.volume = opts.radiusOverride !== undefined && (d.volume.kind === 'sphere' || d.volume.kind === 'cylinder') ? { ...d.volume, radius: opts.radiusOverride } : d.volume;
    this.slaveOffset = d.slaveOffset;
    this.group = opts.group ?? 0;
    this.startTick = opts.tick;
  }
}

export interface FxManager {
  /** Starts a particle system by template name. Returns a handle, or 0 when the template is unknown (reported once). The system is made on `opts.tick`, whenever `step` gets there. */
  spawnSystem(template: string, opts: SpawnOptions): number;
  /** Stops a system from emitting; its particles finish their life (`ParticleSystem::stop`). */
  stopSystem(handle: number): void;
  /** Stops emitting and removes the system once its particles are gone (`ParticleSystem::destroy`). */
  destroySystem(handle: number): void;
  /** `destroySystem` for every system of a group. */
  destroyGroup(group: number): void;
  /** Whether the template exists. */
  hasTemplate(name: string): boolean;
  /** The template's index in the document (the `templateIndex` of `fxSeed`), or -1. */
  templateIndex(name: string): number;
  /** Advances to `tick`, one logic tick at a time. A tick already stepped is ignored. */
  step(tick: number): void;
  /** The buckets to draw, with positions `alpha` of the way from the previous tick's to this one's. Arrays are reused: read them before the next call. */
  draw(alpha: number): readonly ParticleBucket[];
  /** The streak systems to draw. */
  streaks(alpha: number): readonly StreakDraw[];
  readonly stats: FxStats;
  /** The tick last stepped (-1 before the first). */
  readonly tick: number;
  /** A new detail preset: the cap and the lowest priority made. Particles already alive stay. */
  configure(o: Partial<FxManagerOptions>): void;
  /** Every live particle as plain numbers (tests, QA). Positions are those of the latest tick. */
  snapshot(): { template: string; handle: number; particles: ParticleView[] }[];
  clear(): void;
}

export interface FxManagerOptions {
  /** `MaxParticleCount` of the detail preset. */
  maxParticles: number;
  /** `MinParticlePriority` of the preset as a priority index (`priorityIndex`); particles below it are not made. */
  minPriority?: number;
  /** `MaxFieldParticleCount` (GameData.ini, 30). */
  maxFieldParticles?: number;
}

const priorityOf = (p: ParticleSystemV0): number => Math.max(1, priorityIndex(p.priority));

function compile(doc: ParticleSystemV0, index: number): Tmpl {
  const n = MAX_KEYFRAMES;
  const alphaLo = new Float64Array(n); const alphaHi = new Float64Array(n); const alphaFrames = new Float64Array(n);
  doc.alphaKeys.forEach((k, i) => { alphaLo[i] = k.range[0]; alphaHi[i] = k.range[1]; alphaFrames[i] = k.frame; });
  const colorR = new Float64Array(n); const colorG = new Float64Array(n); const colorB = new Float64Array(n); const colorFrames = new Float64Array(n);
  doc.colorKeys.forEach((k, i) => { colorR[i] = k.rgb[0] / 255; colorG[i] = k.rgb[1] / 255; colorB[i] = k.rgb[2] / 255; colorFrames[i] = k.frame; });
  const name = doc.particleName.toLowerCase();
  const drawn = (doc.kind === 'particle' || doc.kind === 'streak' || doc.kind === 'volumeParticle') && doc.texture !== null && !name.startsWith('smud') && doc.blend !== 'none';
  return {
    doc, index, priority: priorityOf(doc), shader: BLENDS[doc.blend], kind: doc.kind, alphaCount: doc.alphaKeys.length, alphaLo, alphaHi, alphaFrames, colorR, colorG, colorB, colorFrames,
    colorScale: [doc.colorScale[0] / 255, doc.colorScale[1] / 255], slave: null, attached: null, drawn,
    bucketKey: `${doc.texture ?? ''}|${doc.blend}|${doc.kind === 'volumeParticle' ? 'v' : 'p'}|${doc.groundAligned ? 'g' : 'b'}`,
  };
}

export function createFxManager(docs: FxDocs, ctx: FxContext, opts: FxManagerOptions): FxManager {
  const byName = new Map<string, Tmpl>();
  const list: Tmpl[] = [];
  docs.particles?.systems.forEach((s, i) => { const t = compile(s, i); byName.set(s.id.toLowerCase(), t); list.push(t); });
  for (const t of list) {
    if (t.doc.slaveSystem !== null) t.slave = byName.get(t.doc.slaveSystem.toLowerCase()) ?? null;
    if (t.doc.attachedSystem !== null) t.attached = byName.get(t.doc.attachedSystem.toLowerCase()) ?? null;
  }
  const stats: FxStats = { systems: 0, particles: 0, buckets: 0, stepMs: 0, evicted: 0, created: 0, dropped: 0 };
  const queues = new PriorityQueues();
  const systems: Sys[] = [];
  const byHandle = new Map<number, Sys>();
  const pending: { tick: number; tmpl: Tmpl; opts: SpawnOptions; handle: number }[] = [];
  const warned = new Set<string>();
  let nextHandle = 1;
  let lastTick: number | null = null;
  let fieldParticles = 0;
  let maxParticles = opts.maxParticles;
  let minPriority = opts.minPriority ?? 0;
  let maxField = opts.maxFieldParticles ?? 30;
  let clock = 0;

  // ---- particle creation (ParticleSystem::createParticle, :1677) ------------------------------------------------------------------------------------------------

  function room(priority: number): boolean {
    if (priority < minPriority) return false;
    if (priority === priorityIndex('alwaysRender')) return true;
    const excess = queues.count - maxParticles;
    if (excess > 0) {
      const removed = queues.removeOldest(excess, priority, (q) => { killParticle(q as P); stats.evicted++; });
      if (removed !== excess) return false;
    }
    return maxParticles !== 0;
  }

  function killParticle(p: P): void {
    // the particle is out of the priority queues already when it is evicted; a natural death removes it here
    queues.remove(p);
    p.dead = true;
    const c = p.controlled;
    if (c !== null) { c.control = null; c.destroyed = true; if (c.slave !== null) c.slave.destroyed = true; p.controlled = null; }
  }

  // ---- generateParticleInfo (:1738) ---------------------------------------------------------------------------------------------------------------------------------

  const tmpPos: [number, number, number] = [0, 0, 0];
  function transformPoint(s: Sys, x: number, y: number, z: number, out: [number, number, number]): void {
    const R = s.R;
    out[0] = (R[0] as number) * x + (R[1] as number) * y + (R[2] as number) * z + s.T[0];
    out[1] = (R[3] as number) * x + (R[4] as number) * y + (R[5] as number) * z + s.T[1];
    out[2] = (R[6] as number) * x + (R[7] as number) * y + (R[8] as number) * z + s.T[2];
  }

  /**
   * Makes a particle from system `s`'s distribution (EA's generateParticleInfo + the `Particle` constructor); null when the cap or the ground test refuses it. `owner` is the system the particle
   * belongs to: `s` itself, or its slave, whose own life, size factor, angle, alpha and colour replace the master's (`mergeRelatedParticleSystems`).
   */
  function makeParticle(s: Sys, i: number, count: number, tick: number, owner: Sys): P | null {
    const d = s.tmpl.doc;
    const rng = s.rng;
    // NOTE: position is computed before velocity: OUTWARD velocity reads it
    const local = emitPosition(s.volume, d.hollow, rng);
    const vel = emitVelocity(d.velocity, s.volume, local, rng);
    let x = local[0]; let y = local[1]; let z = local[2];
    let vx = vel[0] * s.velCoeff; let vy = vel[1] * s.velCoeff; let vz = vel[2] * s.velCoeff;
    if (!s.identity) {
      if (s.firstPos) { s.lastPos[0] = s.pos[0]; s.lastPos[1] = s.pos[1]; s.lastPos[2] = s.pos[2]; s.firstPos = false; }
      const k = 1 - i / count;
      const ax = k * (s.pos[0] - s.lastPos[0]); const ay = k * (s.pos[1] - s.lastPos[1]); const az = k * (s.pos[2] - s.lastPos[2]);
      transformPoint(s, x, y, z, tmpPos);
      x = tmpPos[0] - ax; y = tmpPos[1] - ay; z = tmpPos[2] - az;
      const R = s.R;
      const rvx = (R[0] as number) * vx + (R[1] as number) * vy + (R[2] as number) * vz;
      const rvy = (R[3] as number) * vx + (R[4] as number) * vy + (R[5] as number) * vz;
      const rvz = (R[6] as number) * vx + (R[7] as number) * vy + (R[8] as number) * vz;
      vx = rvx; vy = rvy; vz = rvz;
    }
    if (d.emitAboveGroundOnly && z < ctx.groundHeight(x, y)) return null;
    const priority = s.tmpl.priority;
    if (priority === priorityIndex('areaEffect') && d.groundAligned && s.particles.length > 0 && fieldParticles > maxField) return null;
    if (!room(priority)) { stats.dropped++; return null; }
    const t = s.tmpl;
    const p = new P();
    p.sys = owner;
    p.x = p.px = x; p.y = p.py = y; p.z = p.pz = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.velDamping = drawRange(d.velocityDamping, rng);
    p.angularDamping = drawRange(d.angularDamping, rng);
    p.angle = drawRange(d.angleZ, rng);
    p.angularRate = drawRange(d.angularRateZ, rng);
    p.lifetimeLeft = Math.trunc(drawRange(d.lifetime, rng));
    p.size = drawRange(d.size, rng) * s.sizeCoeff;
    p.sizeRate = drawRange(d.sizeRate, rng) * s.sizeCoeff;
    p.sizeRateDamping = drawRange(d.sizeRateDamping, rng);
    // a running tally makes each successive particle start a bit bigger (or smaller), up to MAX_SIZE_BONUS
    p.size += s.sizeBonus;
    s.sizeBonus += drawRange(d.startSizeRate, rng);
    if (s.sizeBonus !== 0) s.sizeBonus = Math.min(s.sizeBonus, 50);
    for (let k = 0; k < t.alphaCount; k++) p.alphaValues[k] = rng.real(t.alphaLo[k] as number, t.alphaHi[k] as number);
    p.alphaFrames = t.alphaFrames;
    p.colorFrames = t.colorFrames;
    p.colorScale = rng.real(t.colorScale[0], t.colorScale[1]);
    p.windRandomness = rng.real(0.7, 1.3);
    p.upTowardsEmitter = d.particleUpTowardsEmitter;
    p.ex = s.T[0]; p.ey = s.T[1]; p.ez = s.T[2];
    p.createTick = tick;
    p.alpha = p.alphaValues[0] as number;
    p.alphaTarget = 1;
    p.alphaRate = alphaRate(p.alphaValues, p.alphaFrames, 1);
    p.r = t.colorR[0] as number; p.g = t.colorG[0] as number; p.b = t.colorB[0] as number;
    p.colorTarget = 1;
    p.rRate = colorRate(t.colorR, t.colorFrames, 1); p.gRate = colorRate(t.colorG, t.colorFrames, 1); p.bRate = colorRate(t.colorB, t.colorFrames, 1);
    if (owner !== s) mergeSlave(p, owner, tick);
    p.personality = owner.personalityStore++;
    queues.push(p, owner.tmpl.priority);
    owner.particles.push(p);
    stats.created++;
    return p;
  }

  /** `mergeRelatedParticleSystems`: the slave particle is a fresh master-like particle with the slave's own life, size factor, angle, alpha and colour, offset by `SlavePosOffset`. */
  function mergeSlave(p: P, slave: Sys, tick: number): void {
    const d = slave.tmpl.doc;
    const rng = slave.rng;
    p.lifetimeLeft = Math.trunc(drawRange(d.lifetime, rng));
    p.size *= drawRange(d.size, rng);
    p.sizeRate *= drawRange(d.sizeRate, rng);
    p.sizeRateDamping *= drawRange(d.sizeRateDamping, rng);
    p.angle = drawRange(d.angleZ, rng);
    p.angularRate = drawRange(d.angularRateZ, rng);
    p.angularDamping = drawRange(d.angularDamping, rng);
    const t = slave.tmpl;
    p.alphaValues.fill(0);
    for (let k = 0; k < t.alphaCount; k++) p.alphaValues[k] = rng.real(t.alphaLo[k] as number, t.alphaHi[k] as number);
    p.alphaFrames = t.alphaFrames;
    p.colorFrames = t.colorFrames;
    p.alpha = p.alphaValues[0] as number;
    p.alphaTarget = 1;
    p.alphaRate = alphaRate(p.alphaValues, p.alphaFrames, 1);
    p.r = t.colorR[0] as number; p.g = t.colorG[0] as number; p.b = t.colorB[0] as number;
    p.colorTarget = 1;
    p.rRate = colorRate(t.colorR, t.colorFrames, 1); p.gRate = colorRate(t.colorG, t.colorFrames, 1); p.bRate = colorRate(t.colorB, t.colorFrames, 1);
    p.colorScale = rng.real(t.colorScale[0], t.colorScale[1]);
    p.x += slave.slaveOffset[0]; p.y += slave.slaveOffset[1]; p.z += slave.slaveOffset[2];
    p.px = p.x; p.py = p.y; p.pz = p.z;
    p.createTick = tick;
  }

  // ---- system creation ---------------------------------------------------------------------------------------------------------------------------------------------

  function createSystem(tmpl: Tmpl, o: SpawnOptions, handle: number, seed: number, withSlaves: boolean, depth: number): Sys {
    const s = new Sys(handle, tmpl, o, seed);
    if (withSlaves && tmpl.slave !== null && depth < 4) {
      const slave = createSystem(tmpl.slave, { ...o, at: { x: 0, y: 0, z: 0 }, rotation: undefined, attach: undefined, initialDelay: 0, group: o.group ?? 0 }, 0, (seed ^ 0x9e3779b9) >>> 0, true, depth + 1);
      s.slave = slave;
      slave.master = s;
    }
    // registered at the end of the constructor, so a slave comes before its master in the list (friend_addParticleSystem)
    systems.push(s);
    if (handle !== 0) byHandle.set(handle, s);
    return s;
  }

  function spawnNow(req: { tick: number; tmpl: Tmpl; opts: SpawnOptions; handle: number }): void {
    createSystem(req.tmpl, req.opts, req.handle, fxSeed(...req.opts.seedParts), true, 0);
  }

  // ---- ParticleSystem::update (:1849) ---------------------------------------------------------------------------------------------------------------------------------

  function updateWind(s: Sys): void {
    const d = s.tmpl.doc.wind;
    if (d.motion === WIND_PINGPONG) {
      const span = s.windEnd - s.windStart;
      const half = span / 2;
      const diff = Math.abs(half - s.windAngle + s.windStart);
      let change = (1 - diff / half) * s.windChange;
      if (change < 0.005) change = 0.005;
      if (s.windToEnd) {
        s.windAngle += change;
        if (s.windAngle >= s.windEnd) { s.windToEnd = false; s.windChange = s.rng.real(d.angleChange[0], d.angleChange[1]); s.windStart = s.rng.real(d.pingPongStart[0], d.pingPongStart[1]); s.windEnd = s.rng.real(d.pingPongEnd[0], d.pingPongEnd[1]); }
      } else {
        s.windAngle -= change;
        if (s.windAngle <= s.windStart) { s.windToEnd = true; s.windChange = s.rng.real(d.angleChange[0], d.angleChange[1]); s.windStart = s.rng.real(d.pingPongStart[0], d.pingPongStart[1]); s.windEnd = s.rng.real(d.pingPongEnd[0], d.pingPongEnd[1]); }
      }
    } else if (d.motion === 'circular') {
      if (s.windChange === 0) s.windChange = s.rng.real(d.angleChange[0], d.angleChange[1]);
      s.windAngle += s.windChange;
      if (s.windAngle > 2 * Math.PI) s.windAngle -= 2 * Math.PI; else if (s.windAngle < 0) s.windAngle += 2 * Math.PI;
    }
  }

  const anchor = { x: 0, y: 0, z: 0, yaw: 0 };
  function updateTransform(s: Sys): boolean {
    // returns false when the system must be destroyed (its object is gone)
    s.shrouded = false;
    const a = s.attach;
    if (a !== undefined) {
      const state = ctx.objectState(a.objectId);
      if (state === 'gone') { s.destroyed = true; if (s.slave !== null) s.slave.destroyed = true; return false; }
      const at = state === 'live' ? ctx.bones.locate(a.objectId, a.bone, anchor) : null;
      if (at === null) { s.shrouded = true; } else {
        s.lastPos[0] = s.pos[0]; s.lastPos[1] = s.pos[1]; s.lastPos[2] = s.pos[2];
        s.pos[0] = anchor.x; s.pos[1] = anchor.y; s.pos[2] = anchor.z;
        const rz = rotZ(anchor.yaw);
        s.R = mulMat(rz, s.localR);
        // the bone offset is folded into the anchor: the local translation of an attached system is an offset in the anchor's frame
        const lt = s.localT;
        s.T = [anchor.x + (rz[0] as number) * lt[0] + (rz[1] as number) * lt[1], anchor.y + (rz[3] as number) * lt[0] + (rz[4] as number) * lt[1], anchor.z + lt[2]];
        s.identity = false;
      }
      return true;
    }
    s.R = s.localR;
    s.T = s.localT;
    s.identity = s.localR === IDENTITY && s.localT[0] === 0 && s.localT[1] === 0 && s.localT[2] === 0;
    return true;
  }

  function emitBurst(s: Sys, tick: number): void {
    const d = s.tmpl.doc;
    let count = Math.trunc(drawRange(d.burstCount, s.rng));
    count = Math.trunc(count * s.countCoeff);
    const slave = s.slave;
    for (let i = 0; i < count; i++) {
      const p = makeParticle(s, i, count, tick, s);
      if (p === null) continue;
      if (s.tmpl.attached !== null && systems.length < MAX_SYSTEMS) {
        const sub = createSystem(s.tmpl.attached, { tick, seedParts: [tick, s.handle, s.tmpl.index, p.personality], at: { x: 0, y: 0, z: 0 }, group: s.group }, 0, fxSeed(tick, s.handle, s.tmpl.index, p.personality + 0x1000), true, 0);
        sub.control = p;
        p.controlled = sub;
      }
      // the slave particle is a second draw of the master's distribution (generateParticleInfo(1, 1)), merged with the slave's data
      if (slave !== null) makeParticle(s, 1, 1, tick, slave);
    }
    s.burstDelayLeft = Math.trunc(Math.trunc(drawRange(d.burstDelay, s.rng)) * s.delayCoeff);
  }

  function updateParticles(s: Sys, tick: number): void {
    const d = s.tmpl.doc;
    const shader = s.tmpl.shader;
    const wind = d.wind.motion !== 'unused';
    const grav = d.gravity;
    const drift = d.drift;
    const ps = s.particles;
    let w = 0;
    for (let n = 0; n < ps.length; n++) {
      const p = ps[n] as P;
      if (p.dead) continue;
      p.px = p.x; p.py = p.y; p.pz = p.z;
      // Particle::update
      p.vz += grav;
      p.vx *= p.velDamping; p.vy *= p.velDamping; p.vz *= p.velDamping;
      p.x += p.vx + drift[0]; p.y += p.vy + drift[1]; p.z += p.vz + drift[2];
      if (wind) windForce(s, p);
      p.angle += p.angularRate;
      p.angularRate *= p.angularDamping;
      if (p.upTowardsEmitter) p.angle = angleBetweenUp(p.x - p.ex, p.y - p.ey) + Math.PI;
      p.size += p.sizeRate;
      p.sizeRate *= p.sizeRateDamping;
      const age = tick - p.createTick;
      if (shader !== BLENDS.additive) {
        p.alpha += p.alphaRate;
        if (p.alphaTarget < MAX_KEYFRAMES && (p.alphaFrames[p.alphaTarget] as number) !== 0) {
          if (age >= (p.alphaFrames[p.alphaTarget] as number)) {
            p.alpha = p.alphaValues[p.alphaTarget] as number;
            p.alphaTarget++;
            p.alphaRate = alphaRate(p.alphaValues, p.alphaFrames, p.alphaTarget);
          }
        } else p.alphaRate = 0;
        if (p.alpha < 0) p.alpha = 0; else if (p.alpha > 1) p.alpha = 1;
      }
      p.r += p.rRate; p.g += p.gRate; p.b += p.bRate;
      if (p.colorTarget < MAX_KEYFRAMES && (p.colorFrames[p.colorTarget] as number) !== 0) {
        if (age >= (p.colorFrames[p.colorTarget] as number)) {
          p.colorTarget++;
          const t = s.tmpl;
          p.rRate = colorRate(t.colorR, t.colorFrames, p.colorTarget); p.gRate = colorRate(t.colorG, t.colorFrames, p.colorTarget); p.bRate = colorRate(t.colorB, t.colorFrames, p.colorTarget);
        }
      } else { p.rRate = 0; p.gRate = 0; p.bRate = 0; }
      p.r += p.colorScale; p.g += p.colorScale; p.b += p.colorScale;
      if (p.r < 0) p.r = 0; else if (p.r > 1) p.r = 1;
      // EA tests the red channel again for the lower clamp of green (ParticleSys.cpp:462), so green is only ever clamped from above; ported as written
      if (p.r < 0) p.g = 0; else if (p.g > 1) p.g = 1;
      if (p.b < 0) p.b = 0; else if (p.b > 1) p.b = 1;
      let alive = true;
      if (p.lifetimeLeft !== 0 && --p.lifetimeLeft === 0) alive = false;
      else if (invisible(s.tmpl, p)) alive = false;
      if (!alive) { killParticle(p); continue; }
      ps[w++] = p;
    }
    ps.length = w;
  }

  function invisible(t: Tmpl, p: P): boolean {
    switch (t.shader) {
      case BLENDS.additive: return (p.colorFrames[p.colorTarget] ?? 0) === 0 && p.r + p.g + p.b <= 0.06;
      case BLENDS.alpha: return p.alpha < 0.02;
      case BLENDS.alphaTest: return false;
      case BLENDS.multiply: return (p.colorFrames[p.colorTarget] ?? 0) === 0 && p.r * p.g * p.b > 0.95;
      default: return true;
    }
  }

  function windForce(s: Sys, p: P): void {
    // Particle::doWindMotion: a push away along the wind angle, strongest within 75 units of the system, gone at 200
    const sx = s.localT[0] + (s.attach !== undefined ? s.pos[0] : 0);
    const sy = s.localT[1] + (s.attach !== undefined ? s.pos[1] : 0);
    const sz = s.localT[2] + (s.attach !== undefined ? s.pos[2] : 0);
    const dist = Math.hypot(p.x - sx, p.y - sy, p.z - sz);
    if (dist < 200) {
      let strength = 2 * p.windRandomness;
      if (dist > 75) strength *= 1 - (dist - 75) / (200 - 75);
      p.x += Math.cos(s.windAngle) * strength;
      p.y += Math.sin(s.windAngle) * strength;
    }
  }

  function updateSystem(s: Sys, tick: number): boolean {
    if (s.delayLeft > 0) {
      s.delayLeft--;
      if (s.delayLeft === 0) s.startTick = tick;
      return true;
    }
    if (s.tmpl.doc.wind.motion !== 'unused') updateWind(s);
    if (!updateTransform(s)) { updateParticles(s, tick); return s.particles.length > 0; }
    if (s.control !== null) {
      const c = s.control;
      s.T = [c.x, c.y, c.z];
      s.identity = false;
      s.lastPos = [s.pos[0], s.pos[1], s.pos[2]];
      s.pos = [c.x, c.y, c.z];
    }
    if (!s.destroyed && (s.forever || s.lifetimeLeft > 0) && !s.shrouded && !s.stopped && s.master === null) {
      if (s.burstDelayLeft === 0) emitBurst(s, tick); else s.burstDelayLeft--;
    }
    updateParticles(s, tick);
    if (s.destroyed && s.particles.length === 0) return false;
    if (!s.forever) {
      if (s.lifetimeLeft > 0) s.lifetimeLeft--;
      if (s.particles.length > 0) return true;
      if (s.lifetimeLeft === 0) return false;
    }
    return true;
  }

  function stepOne(tick: number): void {
    for (let i = 0; i < pending.length;) {
      const r = pending[i] as (typeof pending)[number];
      if (r.tick <= tick) { pending.splice(i, 1); if (systems.length < MAX_SYSTEMS) spawnNow(r); } else i++;
    }
    // EA walks a std::list, so a system made during the pass (a slave, one attached to a particle) is reached in the same pass
    let dead = 0;
    for (let i = 0; i < systems.length; i++) {
      const s = systems[i] as Sys;
      if (s.removed) continue;
      if (!updateSystem(s, tick)) {
        s.removed = true;
        dead++;
        byHandle.delete(s.handle);
        for (const p of s.particles) killParticle(p);
        s.particles.length = 0;
        if (s.master !== null) s.master.slave = null;
      }
    }
    if (dead > 0) { let w = 0; for (const s of systems) if (!s.removed) systems[w++] = s; systems.length = w; }
  }

  // ---- public ------------------------------------------------------------------------------------------------------------------------------------------------------------

  const buckets = new Map<string, { b: ParticleBucket; n: number }>();
  const streakOut: StreakDraw[] = [];

  return {
    stats,
    get tick(): number { return lastTick ?? -1; },
    configure(o) {
      if (o.maxParticles !== undefined) maxParticles = o.maxParticles;
      if (o.minPriority !== undefined) minPriority = o.minPriority;
      if (o.maxFieldParticles !== undefined) maxField = o.maxFieldParticles;
    },
    hasTemplate: (name) => byName.has(name.toLowerCase()),
    templateIndex: (name) => byName.get(name.toLowerCase())?.index ?? -1,
    spawnSystem(template, o) {
      const t = byName.get(template.toLowerCase());
      if (t === undefined) {
        if (!warned.has(template.toLowerCase())) { warned.add(template.toLowerCase()); ctx.diag(`fx: unknown particle system "${template}"`); }
        return 0;
      }
      const handle = nextHandle++;
      pending.push({ tick: o.tick, tmpl: t, opts: o, handle });
      return handle;
    },
    stopSystem(handle) { const s = byHandle.get(handle); if (s !== undefined) { s.stopped = true; if (s.slave !== null) s.slave.stopped = true; } else for (const r of pending) if (r.handle === handle) r.opts = { ...r.opts, initialDelay: 1e9 }; },
    destroySystem(handle) {
      const s = byHandle.get(handle);
      if (s !== undefined) { s.destroyed = true; if (s.slave !== null) s.slave.destroyed = true; return; }
      const i = pending.findIndex((r) => r.handle === handle);
      if (i >= 0) pending.splice(i, 1);
    },
    destroyGroup(group) {
      for (const s of systems) if (s.group === group && group !== 0) { s.destroyed = true; if (s.slave !== null) s.slave.destroyed = true; }
      for (let i = pending.length - 1; i >= 0; i--) if ((pending[i] as (typeof pending)[number]).opts.group === group && group !== 0) pending.splice(i, 1);
    },
    step(tick) {
      const t0 = typeof performance === 'undefined' ? 0 : performance.now();
      if (lastTick === null) {
        let first = tick;
        for (const r of pending) first = Math.min(first, r.tick);
        lastTick = first - 1;
      }
      if (tick <= lastTick) return;
      // a long gap (a hidden tab, a pause): the particles of the gap are gone anyway, so do not replay it
      if (tick - lastTick > 90) {
        lastTick = tick - 90;
        for (let i = pending.length - 1; i >= 0; i--) if ((pending[i] as (typeof pending)[number]).tick <= lastTick - 30) pending.splice(i, 1);
      }
      for (let t = lastTick + 1; t <= tick; t++) stepOne(t);
      lastTick = tick;
      fieldParticles = 0;
      for (const s of systems) if (s.tmpl.priority === priorityIndex('areaEffect') && s.tmpl.doc.groundAligned) fieldParticles += s.particles.length;
      stats.systems = systems.length;
      stats.particles = queues.count;
      stats.stepMs = (typeof performance === 'undefined' ? 0 : performance.now()) - t0;
      clock++;
    },
    draw(alpha) {
      for (const e of buckets.values()) e.n = 0;
      const a = Math.min(1, Math.max(0, alpha));
      for (const s of systems) {
        const t = s.tmpl;
        if (!t.drawn || t.kind === 'streak' || s.particles.length === 0) continue;
        let e = buckets.get(t.bucketKey);
        if (e === undefined) {
          const blend: ParticleBucket['blend'] = t.doc.blend === 'none' ? 'alpha' : t.doc.blend;
          e = { b: { texture: t.doc.texture, blend, kind: t.kind === 'volumeParticle' ? 'volumeParticle' : 'particle', groundAligned: t.doc.groundAligned, count: 0, data: new Float32Array(256 * PARTICLE_STRIDE) }, n: 0 };
          buckets.set(t.bucketKey, e);
        }
        const need = (e.n + s.particles.length) * PARTICLE_STRIDE;
        if (e.b.data.length < need) { const grown = new Float32Array(Math.max(need, e.b.data.length * 2)); grown.set(e.b.data.subarray(0, e.n * PARTICLE_STRIDE)); e.b.data = grown; }
        const data = e.b.data;
        let o = e.n * PARTICLE_STRIDE;
        let drawn = 0;
        for (const p of s.particles) {
          if (p.dead) continue;
          drawn++;
          data[o] = p.px + (p.x - p.px) * a; data[o + 1] = p.py + (p.y - p.py) * a; data[o + 2] = p.pz + (p.z - p.pz) * a;
          data[o + 3] = p.size; data[o + 4] = p.angle; data[o + 5] = p.r; data[o + 6] = p.g; data[o + 7] = p.b; data[o + 8] = p.alpha;
          o += PARTICLE_STRIDE;
        }
        e.n += drawn;
      }
      const out: ParticleBucket[] = [];
      for (const e of buckets.values()) { e.b.count = e.n; if (e.n > 0) out.push(e.b); }
      stats.buckets = out.length;
      return out;
    },
    streaks(alpha) {
      streakOut.length = 0;
      const a = Math.min(1, Math.max(0, alpha));
      for (const s of systems) {
        const t = s.tmpl;
        if (!t.drawn || t.kind !== 'streak' || s.particles.length < 2) continue;
        const n = s.particles.length;
        const data = new Float32Array(n * STREAK_STRIDE);
        let o = 0;
        for (let i = 0; i < n; i++) {
          const p = s.particles[i] as P;
          data[o] = p.px + (p.x - p.px) * a; data[o + 1] = p.py + (p.y - p.py) * a; data[o + 2] = p.pz + (p.z - p.pz) * a;
          data[o + 3] = p.size;
          // the oldest point has no colour and no alpha, which removes the scissor edge on the trailing end (W3DParticleSys.cpp:291)
          if (i === 0) { data[o + 4] = 0; data[o + 5] = 0; data[o + 6] = 0; data[o + 7] = 0; } else { data[o + 4] = p.r; data[o + 5] = p.g; data[o + 6] = p.b; data[o + 7] = p.alpha; }
          o += STREAK_STRIDE;
        }
        streakOut.push({ texture: t.doc.texture, blend: t.doc.blend === 'none' ? 'alpha' : t.doc.blend, count: n, data });
      }
      return streakOut;
    },
    snapshot() {
      return systems.map((s) => ({
        template: s.tmpl.doc.id, handle: s.handle,
        particles: s.particles.filter((p) => !p.dead).map((p) => ({ x: p.x, y: p.y, z: p.z, size: p.size, angle: p.angle, r: p.r, g: p.g, b: p.b, a: p.alpha })),
      }));
    },
    clear() {
      for (const s of systems) for (const p of s.particles) queues.remove(p);
      systems.length = 0;
      byHandle.clear();
      pending.length = 0;
      lastTick = null;
      fieldParticles = 0;
      buckets.clear();
      stats.systems = 0; stats.particles = 0; stats.buckets = 0;
      void clock;
    },
  };
}

/** `angleBetween(upVec, dir)` of ParticleSys.cpp: the angle from +Y to `(dx, dy)`, signed by the side. */
function angleBetweenUp(dx: number, dy: number): number {
  const len = Math.hypot(dx, dy);
  if (len === 0) return 0;
  const cos = Math.min(1, Math.max(-1, dy / len));
  const a = Math.acos(cos);
  return dx > 0 ? -a : a;
}

export { PRIORITY_COUNT, SCALE_FACTOR };
