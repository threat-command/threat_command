// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): fixtures for WP-A's client tests. Add-only: nobody else edits this file.
// Filled by WP-A: synthetic particle systems, FX lists, object bindings and the context the runtime needs, built in the test (nothing from the install).
import { CONDITION_WORDS, conditionBit } from '@threat-command/packs/sim';
import type { DamageFxV0, FxListV0, FxListsV0, FxNuggetV0, ObjectFxV0, ParticleSystemV0, ParticlesV0 } from '@threat-command/packs';
import { CountingTerrainDecals } from '../../src/look/contracts';
import type { BonePoint, LookAudio, LookCameraSeam, LookPose, LookSnapshot, ShakeKind } from '../../src/look/contracts';
import type { FxContext, FxDocs, LightPulse } from '../../src/fx/types';

/** A particle system with EA's zero defaults; override what a test cares about. Ranges `[v, v]` draw exactly `v`, whatever the RNG. */
export function system(over: Partial<ParticleSystemV0> & { id: string }): ParticleSystemV0 {
  return {
    priority: 'weaponExplosion', oneShot: false, blend: 'alpha', kind: 'particle', particleName: 'EXTest.tga', texture: 'textures/extest.png',
    angleZ: [0, 0], angularRateZ: [0, 0], angularDamping: [1, 1], velocityDamping: [1, 1], lifetime: [30, 30], systemLifetime: 0,
    size: [1, 1], startSizeRate: [0, 0], sizeRate: [0, 0], sizeRateDamping: [1, 1], colorScale: [0, 0],
    burstDelay: [0, 0], burstCount: [1, 1], initialDelay: [0, 0], gravity: 0, drift: [0, 0, 0],
    alphaKeys: [{ range: [1, 1], frame: 0 }], colorKeys: [{ rgb: [255, 255, 255], frame: 0 }],
    velocity: { kind: 'none' }, volume: { kind: 'point' }, hollow: false, groundAligned: false, emitAboveGroundOnly: false, particleUpTowardsEmitter: false,
    slaveSystem: null, slaveOffset: [0, 0, 0], attachedSystem: null,
    wind: { motion: 'unused', angleChange: [0.15, 0.45], pingPongStart: [0, Math.PI / 4], pingPongEnd: [2 * Math.PI - Math.PI / 4, 2 * Math.PI] },
    ...over,
  };
}

export const particles = (...systems: ParticleSystemV0[]): ParticlesV0 => ({ schema: 'gen.particles/0', systems: [...systems].sort((a, b) => (a.id.toLowerCase() < b.id.toLowerCase() ? -1 : 1)) });
export const fxLists = (...lists: FxListV0[]): FxListsV0 => ({ schema: 'gen.fx/0', lists: [...lists].sort((a, b) => (a.id.toLowerCase() < b.id.toLowerCase() ? -1 : 1)) });
export const spawnNugget = (system: string, over: Partial<Extract<FxNuggetV0, { type: 'particles' }>> = {}): FxNuggetV0 => ({
  type: 'particles', system, count: 1, offset: [0, 0, 0], radius: [0, 0], height: [0, 0], delay: [-1, -1], rotate: [0, 0, 0],
  orientToObject: false, ricochet: false, attachToObject: false, createAtGroundHeight: false, useCallersRadius: false, ...over,
});

export const noneByVet = { regular: null, veteran: null, elite: null, heroic: null };
export function objectFx(over: Partial<ObjectFxV0> = {}): ObjectFxV0 {
  return { schema: 'gen.object-fx/0', weapons: [], objects: [], debris: [], ...over };
}
export function binding(object: string, over: Partial<ObjectFxV0['objects'][number]> = {}): ObjectFxV0['objects'][number] {
  return { object, die: [], transitions: [], bones: [], fireBones: [], particleDraws: [], slowDeath: [], damageFx: [], animatedParticleBones: false, sway: false, laser: null, ...over };
}
export const docs = (over: Partial<FxDocs> = {}): FxDocs => ({ particles: null, fxLists: null, damage: null, objects: null, ...over });
export const damageDocs = (d: DamageFxV0): DamageFxV0 => d;

export function bits(...names: string[]): Uint32Array {
  const w = new Uint32Array(CONDITION_WORDS);
  for (const n of names) { const b = conditionBit(n); w[b >> 5] = ((w[b >> 5] as number) | (1 << (b & 31))) >>> 0; }
  return w;
}
export function pose(id: number, over: Partial<LookPose> = {}): LookPose {
  return {
    id, template: 'zh.Tank', owner: 1, x: 100, y: 200, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: bits(), health: 100, veterancy: 'regular', dead: false, airborne: false,
    ghost: false, masked: false, contained: false, aflame: false, construction: -1, ...over,
  };
}
export function snapshot(tick: number, ...poses: LookPose[]): LookSnapshot {
  const cur = new Map(poses.map((p) => [p.id, p]));
  return { tick, cur, prev: cur, kindsOf: () => [] };
}

/** Everything the runtime calls out to, recorded. */
export interface Recorded {
  sounds: { event: string; at: { x: number; y: number; z?: number } | undefined }[];
  shakes: { kind: ShakeKind; at: { x: number; y: number } | undefined }[];
  lights: LightPulse[];
  diag: string[];
  ocl: { id: string; at: { x: number; y: number; z: number }; object: number | null }[];
  decals: CountingTerrainDecals;
}
export function context(over: { bones?: Map<number, BonePoint>; state?: (id: number) => 'live' | 'hidden' | 'gone'; ground?: (x: number, y: number) => number } = {}): { ctx: FxContext; rec: Recorded } {
  const rec: Recorded = { sounds: [], shakes: [], lights: [], diag: [], ocl: [], decals: new CountingTerrainDecals() };
  const audio: LookAudio = {
    playEvent: (event, at) => void rec.sounds.push({ event, at }),
    music: { play() {}, stop() {}, setVolume() {}, onEnded() {} },
  };
  const camera: LookCameraSeam = { shake: (kind, at) => void rec.shakes.push({ kind, at }) };
  const ctx: FxContext = {
    bones: {
      locate(id, _bone, out) {
        const b = over.bones?.get(id);
        if (b === undefined) return null;
        const r = out ?? { x: 0, y: 0, z: 0, yaw: 0 };
        r.x = b.x; r.y = b.y; r.z = b.z; r.yaw = b.yaw;
        return r;
      },
    },
    decals: rec.decals, audio, camera, lights: { add: (p) => void rec.lights.push(p) },
    groundHeight: over.ground ?? (() => 0), viewer: 1, objectState: over.state ?? (() => 'live'), diag: (l) => void rec.diag.push(l),
    ocl: (id, at, object) => void rec.ocl.push({ id, at, object }),
  };
  return { ctx, rec };
}
