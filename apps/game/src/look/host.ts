// Owner: P0 (Look milestone phase 0), frozen after it. `LookHost` (docs/plans/milestone-look.md 9 item 6): the one object `app.ts` creates for the whole look pass. It owns the effect event
// bus, the shared seams (bones, terrain decals, audio, camera shake, world uniforms) and the registered subsystems, and calls them once per render frame:
//
//     host.frame({ dt, nowMs, tick, alpha, camera, snapshot, simEvents, viewer })
//
// A frame derives the look events (look/bus.ts) between the poses of the last frame it saw and the latest ones, emits the sim events and the derived events on the bus in order, calls
// `update(frame)` on every subsystem that is switched on (timing each one, so a budget breach names its owner), then applies the world uniforms. A subsystem that throws is reported once
// and switched off for the rest of the session: one package's bug does not stop the game.
import type { Engine, Scene } from '@babylonjs/core';
import type { SimEvent } from '@threat-command/sim';
import { LookBus, deriveLookEvents } from '@threat-command/client/look/bus';
import { LOOK_SUBSYSTEMS, originBoneLocator, ownerOfSubsystem } from '@threat-command/client/look/contracts';
import { BarrelCycle } from '@threat-command/client/fx/muzzle';
import type {
  BoneLocator, LookAudio, LookCamera, LookCameraSeam, LookEvent, LookFrame, LookLod, LookMapInfo, LookPose, LookSnapshot, LookSubsystem, LookSubsystemId, TerrainDecals,
} from '@threat-command/client/look/contracts';
import { DEFAULT_LOOK_LOD } from '@threat-command/client/look/contracts';
import { isLookOn } from '@threat-command/client/look/params';
import type { LookToggles } from '@threat-command/client/look/params';
import { WorldLookUniforms } from '@threat-command/client/look/worldLook';
import { createTerrainDecals } from '../render/terrainDecals';
import type { LookSceneContext, LookSceneFactory } from '@threat-command/client/look/worldLook';

export interface LookHostOptions {
  scene: Scene;
  engine: Engine;
  toggles: LookToggles;
  lod?: LookLod;
  audio: LookAudio;
  camera: LookCameraSeam;
  /** The diagnostics drawer. */
  diag(line: string): void;
  /** The unit layer's bone locator (WP-B implements it in the unit layer); null or absent while it has none: every bone is then the object origin. */
  boneSource?: () => BoneLocator | null;
  /** A player's colour (`App.colorOf`). */
  colorOf?: (owner: number) => string;
  /** The factories to build subsystems from (`registry.ts`); tests pass their own. */
  factories?: readonly { id: LookSubsystemId; create: LookSceneFactory }[];
}

export interface LookFrameInput {
  dt: number;
  nowMs: number;
  tick: number;
  alpha: number;
  camera: LookCamera;
  snapshot: LookSnapshot;
  /** The sim events drained since the last frame, already filtered for the viewer. */
  simEvents: readonly SimEvent[];
  viewer: number;
}

export interface SubsystemReport {
  id: LookSubsystemId;
  owner: string;
  stub: boolean;
  enabled: boolean;
  /** `?look=-id` switched it off, or it threw and was switched off. */
  disabledBy: 'param' | 'error' | null;
  lastMs: number;
  avgMs: number;
  totalMs: number;
  frames: number;
  counters: Record<string, number>;
}

export interface LookReport {
  frames: number;
  tick: number;
  lod: string;
  /** Switched off by `?look=` and the names in it that are not subsystems. */
  off: string[];
  unknownToggles: string[];
  subsystems: SubsystemReport[];
  /** Events seen on the bus, by type, since the map changed. */
  events: Record<string, number>;
  busHandlers: number;
  decals: { scorches: number; trackEdges: number };
  worldMaterials: number;
  /** The sum of the subsystems' average milliseconds per frame. */
  addedMs: number;
}

interface Entry {
  sub: LookSubsystem;
  disabledBy: 'param' | 'error' | null;
  lastMs: number;
  totalMs: number;
  frames: number;
  ema: number;
}

export class LookHost implements LookSceneContext {
  readonly bus: LookBus;
  readonly scene: Scene;
  readonly engine: Engine;
  readonly world = new WorldLookUniforms();
  readonly audio: LookAudio;
  readonly camera: LookCameraSeam;
  private readonly origin: BoneLocator;
  private readonly boneSource: () => BoneLocator | null;
  /** Where a bone of an object's current model is: WP-B's locator when the unit layer has one, else the object origin. */
  get bones(): BoneLocator { return this.boneSource() ?? this.origin; }
  /** The terrain decal layer (WP-C hosts it in `render/terrainDecals.ts`). */
  decals: TerrainDecals = createTerrainDecals();
  readonly colorOf?: (owner: number) => string;
  readonly toggles: LookToggles;
  private readonly entries: Entry[] = [];
  private readonly diagnostic: (line: string) => void;
  private poses: ReadonlyMap<number, LookPose> = new Map();
  private lastCur: ReadonlyMap<number, LookPose> | null = null;
  private lod: LookLod;
  private map: LookMapInfo | null = null;
  private frameCount = 0;
  private lastTick = 0;
  private readonly eventCounts: Record<string, number> = {};

  constructor(opts: LookHostOptions) {
    this.scene = opts.scene;
    this.engine = opts.engine;
    this.toggles = opts.toggles;
    this.audio = opts.audio;
    this.camera = opts.camera;
    this.lod = opts.lod ?? DEFAULT_LOOK_LOD;
    this.diagnostic = opts.diag;
    this.bus = new LookBus((m) => this.diag(m));
    this.origin = originBoneLocator((id) => this.poses.get(id));
    this.boneSource = opts.boneSource ?? (() => null);
    if (opts.colorOf !== undefined) this.colorOf = opts.colorOf;
    for (const f of opts.factories ?? []) this.registerFactory(f.id, f.create);
    for (const bad of this.toggles.unknown) this.diag(`?look=: "${bad}" is not a look subsystem`);
  }

  private readonly cycle = new BarrelCycle();
  private numbered(e: LookEvent): LookEvent {
    if (e.type !== 'weaponFired') return e;
    const count = this.bones.barrels?.(e.source) ?? 0;
    return count > 1 ? { ...e, barrel: this.cycle.take(e.source, e.slot, count, e.barrel) } : e;
  }

  diag(line: string): void { this.diagnostic(line); }
  isOn(id: LookSubsystemId): boolean { return isLookOn(this.toggles, id); }
  poseOf(id: number): LookPose | undefined { return this.poses.get(id); }

  /** Creates and registers the subsystem of a factory; a factory that returns null (no data for it) registers nothing. */
  registerFactory(id: LookSubsystemId, create: LookSceneFactory): void {
    if (!this.isOn(id)) { this.entries.push({ sub: disabledStub(id), disabledBy: 'param', lastMs: 0, totalMs: 0, frames: 0, ema: 0 }); return; }
    let sub: LookSubsystem | null = null;
    try { sub = create(this); } catch (e) { this.diag(`look ${id}: could not start: ${e instanceof Error ? e.message : String(e)}`); }
    if (sub !== null) this.register(sub);
  }

  /** Registers a subsystem. Its id must be a subsystem id and unique; one switched off by `?look=` is kept but never called. */
  register(sub: LookSubsystem): void {
    if (this.entries.some((e) => e.sub.id === sub.id)) throw new Error(`look subsystem "${sub.id}" is registered twice`);
    if (!LOOK_SUBSYSTEMS.some((s) => s.id === sub.id)) throw new Error(`"${sub.id}" is not a look subsystem id`);
    const off = !this.isOn(sub.id);
    this.entries.push({ sub, disabledBy: off ? 'param' : null, lastMs: 0, totalMs: 0, frames: 0, ema: 0 });
    if (!off) { sub.lodChanged?.(this.lod); sub.mapChanged?.(this.map); }
  }

  /** The map being shown (null: none). Subsystems are told. */
  setMap(map: LookMapInfo | null): void {
    this.map = map;
    this.decals.clear();
    this.cycle.clear();
    for (const k of Object.keys(this.eventCounts)) delete this.eventCounts[k];
    this.lastCur = null;
    for (const e of this.live()) this.guard(e, () => e.sub.mapChanged?.(map));
  }

  setLod(lod: LookLod): void {
    this.lod = lod;
    for (const e of this.live()) this.guard(e, () => e.sub.lodChanged?.(lod));
  }

  get currentLod(): LookLod { return this.lod; }

  /** After a context loss and restore (the graphics recovery calls this once the context holds still): each subsystem rebuilds the GPU objects Babylon cannot restore itself. A throw switches that subsystem off, like any other callback. */
  graphicsRestored(): void {
    for (const e of this.live()) this.guard(e, () => e.sub.graphicsRestored?.());
  }

  private live(): Entry[] { return this.entries.filter((e) => e.disabledBy === null); }

  private guard(e: Entry, fn: () => void): void {
    try { fn(); } catch (err) {
      e.disabledBy = 'error';
      this.diag(`look ${e.sub.id} stopped: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** One render frame. Call after the snapshot store has been read for this frame and before the world uniforms are needed (`apply` runs at the end). */
  frame(input: LookFrameInput): void {
    this.frameCount++;
    this.lastTick = input.tick;
    this.poses = input.snapshot.cur;
    // a twin-barrel gun's shots alternate its barrels: the sim names barrel 0 for every shot of a 2050 object, so the client counts them (`BarrelCycle`)
    const events: LookEvent[] = input.simEvents.map((e) => this.numbered(e));
    // the derived events cover everything between the last frame's poses and these, so a tick skipped between two frames is not lost
    const cur = input.snapshot.cur;
    if (this.lastCur !== null && this.lastCur !== cur) events.push(...deriveLookEvents(input.tick, this.lastCur, cur, input.simEvents));
    this.lastCur = cur;
    for (const e of events) {
      this.eventCounts[e.type] = (this.eventCounts[e.type] ?? 0) + 1;
      this.bus.emit(e);
    }
    const frame: LookFrame = {
      dt: input.dt, nowMs: input.nowMs, tick: input.tick, alpha: input.alpha, camera: input.camera, snapshot: input.snapshot, eventsOfTick: events, viewer: input.viewer, map: this.map, lod: this.lod,
    };
    for (const e of this.entries) {
      if (e.disabledBy !== null) continue;
      const t0 = performance.now();
      this.guard(e, () => e.sub.update(frame));
      const ms = performance.now() - t0;
      e.lastMs = ms;
      e.totalMs += ms;
      e.frames++;
      e.ema = e.frames === 1 ? ms : e.ema * 0.95 + ms * 0.05;
    }
    this.world.apply();
  }

  /** What `__game.look()` reports. */
  report(): LookReport {
    const subsystems: SubsystemReport[] = this.entries.map((e) => ({
      id: e.sub.id, owner: ownerOfSubsystem(e.sub.id), stub: e.sub.stub === true, enabled: e.disabledBy === null, disabledBy: e.disabledBy, lastMs: round(e.lastMs), avgMs: round(e.ema),
      totalMs: round(e.totalMs), frames: e.frames, counters: { ...(e.sub.counters?.() ?? {}) },
    }));
    return {
      frames: this.frameCount, tick: this.lastTick, lod: this.lod.id, off: [...this.toggles.off], unknownToggles: [...this.toggles.unknown], subsystems, events: { ...this.eventCounts },
      busHandlers: this.bus.size, decals: this.decals.counters(), worldMaterials: this.world.materialCount, addedMs: round(subsystems.reduce((n, s) => n + s.avgMs, 0)),
    };
  }

  dispose(): void {
    for (const e of this.entries) { try { e.sub.dispose(); } catch { /* disposing must not throw */ } }
    this.entries.length = 0;
  }
}

const round = (n: number): number => Math.round(n * 1000) / 1000;
function disabledStub(id: LookSubsystemId): LookSubsystem {
  return { id, stub: true, update: () => undefined, dispose: () => undefined };
}
