// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): the types of the particle and FX runtime.
// Filled by WP-A. Pure TypeScript, no Babylon and no DOM (decision L-D2). The runtime steps once per logic tick, as EA does (ParticleSys.cpp:2930), and the renderer interpolates between ticks (L-D3).
import type { DamageFxV0, FxListsV0, ObjectFxV0, ParticlesV0 } from '@threat-command/packs';
import type { BoneLocator, LookAudio, LookCameraSeam, TerrainDecals } from '../look/contracts';

/** The skin documents the runtime reads. A null document is an old pack: that part of the runtime does nothing. */
export interface FxDocs { particles: ParticlesV0 | null; fxLists: FxListsV0 | null; damage: DamageFxV0 | null; objects: ObjectFxV0 | null }

/** A short-lived point light (FX `lightPulse` nuggets). The renderer keeps a pool of at most 8 and drops the oldest. Colour 0..255. */
export interface LightPulse { x: number; y: number; z: number; color: [number, number, number]; radius: number; increaseTicks: number; decreaseTicks: number; startTick: number }
export interface LightPulseSink { add(pulse: LightPulse): void }

/** How a tracer is drawn (`FxTracerLookV0`): the weapon looks of the engine-generic FX set. */
export type TracerLook = 'bolt' | 'shell' | 'missile' | 'beam' | 'flame' | 'pulse';

/**
 * A tracer (FX `tracer` nugget) that flies from `from` to `to` at `speed` units per tick, as a run of segments (one for a straight flight, several for one that arcs or curves). The streak
 * renderer draws them by `look` (`weaponLook.ts`).
 */
export interface TracerDraw {
  x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; width: number; r: number; g: number; b: number; a: number;
  look: TracerLook;
  /** Where this segment lies along the visible stretch of the tracer, 0 at its tail and 1 at its head. A straight tracer is one segment, 0 to 1. */
  f0: number; f1: number;
  /** How far through its life the tracer is, 0 when it is made and 1 when it expires (beams fade by it, flames thin by it). */
  life: number;
}

/** What the runtime needs from the game. Everything is a seam from `look/contracts.ts`, so the runtime stays testable in Node. */
export interface FxContext {
  bones: BoneLocator;
  decals: TerrainDecals;
  audio: LookAudio;
  camera: LookCameraSeam;
  lights: LightPulseSink;
  /** Terrain height under a sim point. */
  groundHeight(x: number, y: number): number;
  /** The viewer's player index. */
  viewer: number;
  /** Whether an object is drawn now (`live`), is out of sight or hidden (`hidden`: its systems stop emitting and keep their particles) or is gone (`gone`: they are destroyed). */
  objectState(id: number): 'live' | 'hidden' | 'gone';
  /** Reports a problem once (unknown FX or system name). */
  diag(line: string): void;
  /** Plays an object creation list's debris at a point (WP-B's debris runtime); absent while it has none. */
  ocl?(oclId: string, at: { x: number; y: number; z: number }, objectId: number | null): void;
}

/** 3x3 rotation, row major: `[r00 r01 r02 r10 ...]`; applied to column vectors. */
export type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

/** Where and how a system is created. */
export interface SpawnOptions {
  /** The logic tick the system is created on (an event's tick). The seed is derived from it, so any frame rate gives the same particles. */
  tick: number;
  /** `[tick, sourceId, templateIndex, ordinal]` for `fxSeed`; the dispatcher gives every spawn a distinct ordinal. */
  seedParts: readonly [number, number, number, number];
  /** World position of the system (its local translation). */
  at: { x: number; y: number; z: number };
  /** The system's local rotation (the object's matrix, then the nugget's RotateX/Y/Z). Identity when absent. */
  rotation?: Mat3;
  /** Attached to an object (and bone): the anchor pose comes from the bone locator every tick, `at` is then a local offset in the anchor's frame. */
  attach?: { objectId: number; bone: string | null };
  /** Ticks before the system starts (`setInitialDelay`); absent keeps the template's own initial delay. */
  initialDelay?: number;
  /** `useCallersRadius`: the sphere or cylinder volume gets this radius. */
  radiusOverride?: number;
  /** A persistence tag the dispatcher uses to stop systems of a state or a module (0 = none). */
  group?: number;
}

/** The particles of one (texture, blend, kind) bucket for the renderer: `count` records of `PARTICLE_STRIDE` floats in emission order, positions interpolated by `alpha`. */
export interface ParticleBucket {
  texture: string | null;
  blend: 'additive' | 'alpha' | 'alphaTest' | 'multiply';
  kind: 'particle' | 'volumeParticle';
  /** Ground-aligned quads lie flat on the terrain (the quad is twice as large as a billboard of the same size, PointGroupClass). */
  groundAligned: boolean;
  count: number;
  /** x y z size angle r g b a per particle (r g b a are 0..1). Valid up to `count * PARTICLE_STRIDE`; the array is reused between frames. */
  data: Float32Array;
}
export const PARTICLE_STRIDE = 9;

/** One streak system for the renderer: a ribbon through its particles, oldest first. */
export interface StreakDraw {
  texture: string | null;
  blend: ParticleBucket['blend'];
  count: number;
  /** x y z width r g b a per point (PARTICLE_STRIDE-like, `STREAK_STRIDE` floats). */
  data: Float32Array;
}
export const STREAK_STRIDE = 8;

export interface FxStats { systems: number; particles: number; buckets: number; stepMs: number; evicted: number; created: number; dropped: number }

/** What a bucket reader (QA, tests) sees of one particle. */
export interface ParticleView { x: number; y: number; z: number; size: number; angle: number; r: number; g: number; b: number; a: number }
