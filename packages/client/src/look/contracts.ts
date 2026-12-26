// Owner: P0 (Look milestone phase 0), frozen after it. The contracts every look package builds on (docs/plans/milestone-look.md sections 5.1, 5.4, 9 item 6).
// Pure types and small pure helpers: no Babylon, no DOM, so the packages' runtimes (`@threat-command/client/fx`, the procedural motion, the music director) stay testable in Node.
//
// The shape of the milestone:
//   * the game's frame loop calls `LookHost.frame(...)` once per render frame (apps/game/src/look/host.ts). The host derives the effect events (look/bus.ts) from the sim's events
//     plus the snapshot bits, and hands each registered subsystem a `LookFrame`;
//   * a subsystem is created by a factory the package owns (apps/game/src/look/registry.ts lists them, once), registered under one of the ids below, and can be switched off by
//     `?look=-<id>` for profiling and for the mutation probes;
//   * the seams a package needs from another package or from the game (bone positions, terrain decals, audio, camera shake) are interfaces here, with a P0 implementation that does
//     the safe thing, so nobody edits `app.ts` or the worker protocol after phase 0.
import type { SimEvent } from '@threat-command/sim';
import type { LodPresetV0 } from '@threat-command/packs';

export type LookOwner = 'A' | 'B' | 'C' | 'D';

/**
 * Every look subsystem, with the package that owns it. The id is what `?look=-id` switches off and what `__game.look()` reports. An id with a factory in
 * `apps/game/src/look/registry.ts` is a per-frame object; the others (`scorch`, `cameraShake`, `procedural`, `transitions`, `muzzle`, `sway`, `junctions`) are switches the
 * owner's code reads through `LookHostContext.isOn(id)` where the work happens (the dispatcher, the unit layer, the road layer).
 */
export const LOOK_SUBSYSTEMS = [
  // WP-A: particles and FX
  { id: 'particles', owner: 'A' }, { id: 'lightPulses', owner: 'A' }, { id: 'scorch', owner: 'A' }, { id: 'cameraShake', owner: 'A' },
  // WP-B: models in motion, shadows, special draws, road junctions
  { id: 'procedural', owner: 'B' }, { id: 'transitions', owner: 'B' }, { id: 'muzzle', owner: 'B' }, { id: 'shadows', owner: 'B' }, { id: 'decalShadows', owner: 'B' },
  { id: 'tracks', owner: 'B' }, { id: 'debris', owner: 'B' }, { id: 'sway', owner: 'B' }, { id: 'beams', owner: 'B' }, { id: 'junctions', owner: 'B' },
  // WP-C: world look and music
  { id: 'objectLight', owner: 'C' }, { id: 'sky', owner: 'C' }, { id: 'water', owner: 'C' }, { id: 'clouds', owner: 'C' }, { id: 'lightMap', owner: 'C' }, { id: 'snow', owner: 'C' },
  { id: 'music', owner: 'C' },
  // the 2050 environment look proof (docs/plans/environment-look.md P0): five slices behind `?envlook=proof`, each switched off alone with `?look=-envLit` and so on (look/envLook.ts)
  { id: 'envLit', owner: 'C' }, { id: 'mapdecals', owner: 'C' }, { id: 'envClouds', owner: 'C' }, { id: 'envShadows', owner: 'C' }, { id: 'envGround', owner: 'C' }, { id: 'envDecor', owner: 'C' },
  // the ground cover (map/groundCover.ts): grass tufts, wildflowers, weeds, stubble, pebbles and twigs from the terrain paint; on in every 2050 game, `?look=-groundCover` switches it off
  { id: 'groundCover', owner: 'C' },
  // the 2050 atmosphere (look/atmosphere.ts): fog, sky, sun and ground light behind `?atmos=clear|golden|haze`; `?look=-atmos` switches it off
  { id: 'atmos', owner: 'C' },
  // the 2050 post-processing stack and its shared colour grade: six slices behind `?postlook=proof`, each switched off alone with `?look=-postBloom` and so on (look/postLook.ts)
  { id: 'postBloom', owner: 'C' }, { id: 'postGrade', owner: 'C' }, { id: 'postVignette', owner: 'C' }, { id: 'postGrain', owner: 'C' }, { id: 'postAO', owner: 'C' }, { id: 'postContact', owner: 'C' }, { id: 'postDof', owner: 'C' }, { id: 'postSharpen', owner: 'C' }, { id: 'postAniso', owner: 'C' },
] as const;
export type LookSubsystemId = (typeof LOOK_SUBSYSTEMS)[number]['id'];
export const LOOK_SUBSYSTEM_IDS: readonly LookSubsystemId[] = LOOK_SUBSYSTEMS.map((s) => s.id);
export const ownerOfSubsystem = (id: LookSubsystemId): LookOwner => LOOK_SUBSYSTEMS.find((s) => s.id === id)!.owner;

// ---- the frame ----

/** The fields of an object's pose the look systems read: a subset of the game's `Pose`, so a `Pose` is assignable. Positions are sim units (x, y ground, z up), angles radians. */
export interface LookPose {
  readonly id: number;
  readonly template: string;
  readonly owner: number;
  readonly x: number; readonly y: number; readonly z: number;
  readonly yaw: number;
  readonly turretYaw: readonly [number, number];
  readonly turretPitch: readonly [number, number];
  /** The model-condition bits (`CONDITION_WORDS` words; `conditionBit(name)` of `@threat-command/packs/sim` gives a name's bit). */
  readonly conditions: Uint32Array;
  readonly health: number;
  readonly veterancy: string;
  readonly dead: boolean;
  readonly airborne: boolean;
  /** A last-seen picture of a structure in the fog: no effects are made for a ghost. */
  readonly ghost: boolean;
  readonly masked: boolean;
  readonly contained: boolean;
  readonly aflame: boolean;
  readonly construction: number;
}

/** The two latest snapshots, read only. `cur` and `prev` are keyed by object id; an object that is new has no `prev`. */
export interface LookSnapshot {
  readonly tick: number;
  readonly cur: ReadonlyMap<number, LookPose>;
  readonly prev: ReadonlyMap<number, LookPose>;
  /** The kind-of list of a template (`structure`, `vehicle`, `infantry`, `projectile` ...); empty for an unknown template. */
  kindsOf(template: string): readonly string[];
}

export interface LookCamera {
  /** The ground point the camera looks at (sim x, y) and its yaw, as `CameraState`. */
  readonly x: number; readonly y: number; readonly yaw: number;
  /** Distance along the view ray (`CameraState.zoom`). */
  readonly zoom: number;
  /** The render target in pixels (what `__game.capture()` returns). */
  readonly width: number; readonly height: number;
  /** Terrain height under a sim point (0 on the flat plain). */
  heightAt(x: number, y: number): number;
  /** The ground point (sim x, y) under a canvas pixel, or null above the horizon. */
  groundAt(px: number, py: number): { x: number; y: number } | null;
}

export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'night';

/** What a subsystem needs to know about the map being shown. Null before any map. */
export interface LookMapInfo {
  readonly id: string;
  readonly timeOfDay: TimeOfDay;
  /** `#aarrggbb` of the map's `look.shadowColor`, or null. */
  readonly shadowColor: string | null;
  readonly snowy: boolean;
  /** Playable extent in sim units. */
  readonly width: number; readonly height: number;
}

export interface LookFrame {
  /** Seconds since the previous render frame, clamped to 0.1. */
  readonly dt: number;
  /** `performance.now()`-style milliseconds of this render frame. */
  readonly nowMs: number;
  /** The latest logic tick the client holds. Under `?freeze=<tick>` it stops moving. */
  readonly tick: number;
  /** 0..1 between the previous and the current snapshot: where in the tick the render frame falls. */
  readonly alpha: number;
  readonly camera: LookCamera;
  readonly snapshot: LookSnapshot;
  /** The effect events of this frame, in order: the viewer's sim events drained since the last frame, then the events derived from the snapshot bits (look/bus.ts). */
  readonly eventsOfTick: readonly LookEvent[];
  readonly viewer: number;
  readonly map: LookMapInfo | null;
  /** The detail preset in force (`?lod=`, the options screen, or the automatic step-down). */
  readonly lod: LookLod;
}

/** The detail preset: a row of `gen.lod/0`. */
export type LookLod = LodPresetV0;

// ---- the effect events ----

/** Events derived from the snapshot bits, beside the sim's own. `look.` keeps them apart from `SimEvent` types. */
export type LookDerivedEvent =
  /** Model-condition bits of an object changed between the two snapshots; `entered` and `left` are condition names (`reallyDamaged`, `rubble`, `night`, `moving`, ...). */
  | { type: 'look.conditionChanged'; tick: number; id: number; template: string; owner: number; entered: readonly string[]; left: readonly string[] }
  /** An object is in `cur` and was not in `prev`. */
  | { type: 'look.objectAppeared'; tick: number; id: number; template: string; owner: number; x: number; y: number; z: number }
  /** An object was in `prev` and is gone from `cur` without an `objectDied` this frame (it left sight, or was removed). */
  | { type: 'look.objectVanished'; tick: number; id: number; template: string; owner: number; x: number; y: number; z: number }
  /** A structure became a fog ghost (it is no longer seen) or live again. */
  | { type: 'look.sightChanged'; tick: number; id: number; template: string; ghost: boolean };

export type LookEvent = SimEvent | LookDerivedEvent;
export type LookEventType = LookEvent['type'];
export type LookEventOf<T extends LookEventType> = Extract<LookEvent, { type: T }>;

// ---- subsystems ----

export interface LookHostContext {
  /** Positions of an object's bones (WP-B implements it in `skin.ts`; the P0 default returns the object origin). */
  readonly bones: BoneLocator;
  /** The scorch and tread-mark layer on the terrain (WP-C hosts it; A writes scorch, B writes tracks). */
  readonly decals: TerrainDecals;
  /** Sound for FX (`sound` nuggets, detonations). */
  readonly audio: LookAudio;
  /** The camera seam: view shake. */
  readonly camera: LookCameraSeam;
  /** Whether a subsystem is switched on (`?look=-id` turns it off). Code that has no per-frame object of its own reads its switch here. */
  isOn(id: LookSubsystemId): boolean;
  /** A player's colour as the game shows it now (`#rrggbb`, the options' palette applied); absent in a host without players. For an effect that belongs to a side. */
  colorOf?(owner: number): string;
  /** Where a subsystem reports a problem once (unknown FX name, missing texture): the diagnostics drawer. Never call it per frame. */
  diag(line: string): void;
}

export interface LookSubsystem {
  readonly id: LookSubsystemId;
  /** True for the P0 no-op stubs; `__game.look()` shows it so a package knows its subsystem is live. */
  readonly stub?: boolean;
  /** Called once when the map changes (a new game starts or the map is cleared: null). */
  mapChanged?(map: LookMapInfo | null): void;
  /** Called after a WebGL context loss and restore, once the context holds still: rebuild any GPU object this subsystem made that Babylon cannot restore by itself (a render target chosen against the old capabilities). CPU-side state stays. */
  graphicsRestored?(): void;
  /** Called when the detail preset changes. */
  lodChanged?(lod: LookLod): void;
  /** Called every render frame while the subsystem is switched on. */
  update(frame: LookFrame): void;
  /** Counters for `__game.look()` (live systems, particles, draw calls ...). Numbers only. */
  counters?(): Readonly<Record<string, number>>;
  dispose(): void;
}

/** A factory creates a subsystem, or null when the install has no data for it (the old-pack rule: that subsystem draws nothing and the HUD notes it). */
export type LookSubsystemFactory = (ctx: LookHostContext) => LookSubsystem | null;

/** The no-op subsystem a P0 stub factory returns. */
export function stubSubsystem(id: LookSubsystemId): LookSubsystem {
  return { id, stub: true, update: () => undefined, counters: () => ({}), dispose: () => undefined };
}

// ---- seams ----

export interface BonePoint {
  x: number; y: number; z: number; yaw: number;
  /** False when a bone was asked for and the model has none (the point is then the object's origin); absent when the locator does not say, and for the origin itself. */
  found?: boolean;
  /**
   * Set when a muzzle was asked for, the model has no such bone, and the locator worked one out from the model's own geometry (the barrel's or turret's far end along the aim, else the
   * body's forward-most point at turret height; `fx/muzzle.ts`). The point is then already where the shot leaves: the dispatcher adds no offset of its own.
   */
  derived?: 'barrel' | 'turret' | 'hull';
}

/**
 * Where a bone of an object's current model is, in sim space. WP-B implements it over `SkinTemplate` (the model's node transforms); the P0 default returns the object's own origin and yaw,
 * so a system attached to a bone is drawn at the object until B lands.
 */
export interface BoneLocator {
  /** The bone's world position and yaw; `bone` null means the object origin. Null when the object is not drawn (unknown id, hidden, fogged). The `out` object is reused when given. `aim` is the way the weapon points (radians, sim yaw): a locator that has to work a muzzle out for a model with no such bone uses it. */
  locate(objectId: number, bone: string | null, out?: BonePoint, aim?: number): BonePoint | null;
  /** How many muzzle points the object's art has (one per barrel of a twin-barrel gun); 0 or absent when the locator does not know. The look host alternates a weapon's shots over them. */
  barrels?(objectId: number): number;
}

/** The default locator: every bone is the object's origin. `poseOf` reads the latest pose. */
export function originBoneLocator(poseOf: (id: number) => LookPose | undefined): BoneLocator {
  return {
    locate(id, _bone, out) {
      const p = poseOf(id);
      if (p === undefined || p.masked || p.ghost) return null;
      const r = out ?? { x: 0, y: 0, z: 0, yaw: 0 };
      r.x = p.x; r.y = p.y; r.z = p.z; r.yaw = p.yaw;
      return r;
    },
  };
}

export type ScorchKind = 'scorch1' | 'scorch2' | 'scorch3' | 'scorch4' | 'shadowScorch' | 'random';

/** The terrain decal layer: scorch marks from FX (`terrainScorch` nuggets, A) and tread marks (B). WP-C hosts the layer in `apps/game/src/render/terrainDecals.ts`. */
export interface TerrainDecals {
  /** A scorch mark of `radius` sim units at (x, y). `seed` makes the choice of `random` repeatable. */
  addScorch(x: number, y: number, radius: number, kind: ScorchKind, tick: number, seed: number): void;
  /** One edge of the tread mark ring buffer of object `objectId`: the position and heading of the unit, the mark's width and its opacity at the start (0..1). */
  addTrackEdge(objectId: number, x: number, y: number, yaw: number, width: number, opacity: number, tick: number): void;
  /** Forgets the tread marks of an object (it died or left sight for good). */
  endTrack(objectId: number): void;
  clear(): void;
  counters(): { scorches: number; trackEdges: number };
}

/** The decal layer P0 ships: it keeps the counts so tests and `__game.look()` can see calls arrive, and draws nothing. */
export class CountingTerrainDecals implements TerrainDecals {
  scorches = 0;
  trackEdges = 0;
  readonly calls: { scorch: { x: number; y: number; radius: number; kind: ScorchKind }[]; track: { objectId: number; x: number; y: number }[] } = { scorch: [], track: [] };
  addScorch(x: number, y: number, radius: number, kind: ScorchKind): void {
    this.scorches++;
    if (this.calls.scorch.length < 64) this.calls.scorch.push({ x, y, radius, kind });
  }
  addTrackEdge(objectId: number, x: number, y: number): void {
    this.trackEdges++;
    if (this.calls.track.length < 64) this.calls.track.push({ objectId, x, y });
  }
  endTrack(): void {}
  clear(): void { this.scorches = 0; this.trackEdges = 0; this.calls.scorch.length = 0; this.calls.track.length = 0; }
  counters(): { scorches: number; trackEdges: number } { return { scorches: this.scorches, trackEdges: this.trackEdges }; }
}

/** The audio seam for FX. WP-C routes `playEvent` to the audio catalogue and the links; the P0 default records the call. */
export interface LookAudio {
  /** Plays an audio event (a `gen.audio/0` event id) at a sim position, or without one (UI and global sounds). */
  playEvent(eventId: string, at?: { x: number; y: number; z?: number }): void;
  /** The music channel (WP-C's director drives it): the shell and the game share one. */
  readonly music: MusicChannel;
  /** True when the game plays its own screens' music (the 2050 shell): a map being shown no longer ends the load screen's music, the shell's screens decide. */
  readonly screenMusic?: boolean;
}

/** A single streaming music channel. MP3 files are played as they are (decision L-D9). */
export interface MusicChannel {
  /** Starts a track (a `gen.music/0` track id), fading the current one out and the new one in when asked. A missing or undecodable track is skipped and `onEnded` is not called for it. */
  play(trackId: string, opts?: { fadeOutMs?: number; fadeInMs?: number }): void;
  stop(opts?: { fadeOutMs?: number }): void;
  /** Volume 0..1 of the music, the sound and the voice gains the options menu sets (persisted by the player). */
  setVolume(kind: 'music' | 'sound' | 'voice', volume: number): void;
  /** Called when the current track plays to its end (never when stopped or replaced). */
  onEnded(handler: (trackId: string) => void): void;
}

export type ShakeKind = 'subtle' | 'normal' | 'strong' | 'severe' | 'cineExtreme' | 'cineInsane';

export interface LookCameraSeam {
  /** `viewShake` nuggets: EA's `View::shake`, intensity by kind (apps/game/src/input/camera.ts `SHAKE_INTENSITY`). `at` lets the strength fall off with distance from the view. */
  shake(kind: ShakeKind, at?: { x: number; y: number }): void;
}

// ---- the options and the QA parameters ----

/** A detail preset used until `lod.json` is read: the High row of plan 3.1. */
export const DEFAULT_LOOK_LOD: LookLod = {
  id: 'high', maxParticleCount: 3000, useShadowVolumes: true, useShadowDecals: true, useCloudMap: true, useLightMap: true, showSoftWaterEdge: true,
  maxTankTrackEdges: 100, maxTankTrackOpaqueEdges: 25, maxTankTrackFadeTicks: 900, useBuildupScaffolds: true, useTreeSway: true, useEmissiveNightMaterials: true,
  textureReductionFactor: 0, sampleCount2d: 6, sampleCount3d: 24, streamCount: 2,
  minParticlePriority: 'none', minParticleSkipPriority: 'critical', particleSkipMask: 0, debrisSkipMask: 0,
};
