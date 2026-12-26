// The sound budget: which of the sounds asked for in a tick may play, which may take another's channel, and which are not worth a channel. A port of the behaviour of EA's
// `SoundManager::canPlayNow` (GameSounds.cpp:206) and `MilesAudioManager` (`doesViolateLimit` :1826, `findLowestPrioritySound` :1958, `killLowestPrioritySoundImmediately` :2051),
// with the channel counts of `AudioSettings.ini` (`SampleCount2D = 4`, `SampleCount3D = 25`, `StreamCount = 3`, `MinSampleVolume = 2`). Pure: the time, the listener and the shroud come in.
//
// The order of the original's checks, kept here:
//   1. a positional sound at or beyond its `MaxRange` from the listener is culled (a `critical` or `global` sound is not),
//   2. a positional sound of a `shrouded`-typed event is culled when the ground under it is not clear for the viewer,
//   3. an event already at its `Limit` of simultaneous instances is culled (an `interrupt` event takes the oldest instance's place instead),
//   4. a free channel of its pool plays it,
//   5. else the lowest-priority sound playing, if it is lower than this one, gives up its channel,
//   6. else it is culled.
// The unit of a limit is the EVENT (`SabreWeapon`), not the cue class ("fire"): one weapon cannot starve another.
import type { AudioPriorityV0 } from '@threat-command/packs';

/** `AudioPriority` of the original, lowest to critical. */
export const PRIORITY: Readonly<Record<AudioPriorityV0, number>> = { lowest: 0, low: 1, normal: 2, high: 3, critical: 4 };
export const CRITICAL = PRIORITY.critical;

/**
 * Channels per pool: `AudioSettings.ini` SampleCount3D (world sounds), SampleCount2D (UI, unit voices) and StreamCount (announcer speech). `ambient` is ours, not EA's: the structures' idle
 * loops (`loopBank.ts`, which keeps its own bookkeeping because a loop has no end for the budget to wait for), a pool of their own so a base's hum never takes a channel from a firefight.
 */
export const CHANNELS = { world: 25, ui: 4, speech: 3, ambient: 6 } as const;
export type Pool = keyof typeof CHANNELS;

/** `MinSampleVolume = 2` (percent): a sound quieter than this at the listener is not worth a channel. */
export const MIN_SAMPLE_VOLUME = 0.02;
/** A positional sound whose event names no range: full volume to here, silent from `DEFAULT_MAX_RANGE`. World units (the camera target is the listener). */
export const DEFAULT_MIN_RANGE = 300;
export const DEFAULT_MAX_RANGE = 3000;
/** How long a voice holds its channel before its buffer's real length is known (the sample is still being fetched or decoded). */
export const PENDING_HOLD_MS = 1500;

export type DropReason = 'distance' | 'quiet' | 'shroud' | 'limit' | 'channels';

export interface SoundRequest {
  /** The audio event identity: the unit of `limit` (an event id such as `SabreWeapon`, or `stand-in:fire`). */
  key: string;
  pool: Pool;
  /** 0 (lowest) to 4 (critical). */
  priority: number;
  /** Simultaneous instances of this key allowed; 0 is unlimited. */
  limit: number;
  /** Where it sounds; absent for UI and speech (2-D, never culled by distance). */
  at?: { x: number; y: number };
  minRange?: number;
  maxRange?: number;
  /** `global` type: heard from anywhere. */
  global?: boolean;
  /** `shrouded` type: not played over ground the viewer cannot currently see. */
  shrouded?: boolean;
  /** `interrupt` control: at its limit, replaces its oldest instance instead of being culled. */
  interrupt?: boolean;
}

export type Admission = { ok: true; handle: number; gain: number; kill: readonly number[] } | { ok: false; reason: DropReason };

interface Voice { handle: number; key: string; pool: Pool; priority: number; startedAt: number; endsAt: number }

/** Full volume within `min`, falling linearly to silence at `max` (the original's Miles 3-D sample distances). */
export function distanceGain(distance: number, min: number, max: number): number {
  if (distance <= min) return 1;
  if (distance >= max) return 0;
  return 1 - (distance - min) / (max - min);
}

/** The shroud byte under a point: 0 clear, 1 fogged, 2 shrouded (`ui/minimapModel.ts`). */
export type VisibilityAt = (x: number, y: number) => number;

export class SoundBudget {
  private voices: Voice[] = [];
  private next = 1;

  constructor(private readonly channels: Readonly<Record<Pool, number>> = CHANNELS) {}

  /** Decides one request. On success the voice is registered (so the next request in the same tick sees it) and the handles to stop are returned. */
  admit(req: SoundRequest, nowMs: number, listener: { x: number; y: number }, visibility: VisibilityAt | null = null): Admission {
    this.purge(nowMs);
    let gain = 1;
    if (req.at !== undefined && req.global !== true && req.priority < CRITICAL) {
      const max = req.maxRange !== undefined && req.maxRange > 0 ? req.maxRange : DEFAULT_MAX_RANGE;
      const min = Math.min(req.minRange !== undefined && req.minRange > 0 ? req.minRange : DEFAULT_MIN_RANGE, max);
      const d = Math.hypot(req.at.x - listener.x, req.at.y - listener.y);
      if (d >= max) return { ok: false, reason: 'distance' };
      if (req.shrouded === true && visibility !== null && visibility(req.at.x, req.at.y) !== 0) return { ok: false, reason: 'shroud' };
      gain = distanceGain(d, min, max);
      if (gain < MIN_SAMPLE_VOLUME) return { ok: false, reason: 'quiet' };
    }
    const kill: number[] = [];
    if (req.limit > 0) {
      const same = this.voices.filter((v) => v.key === req.key);
      if (same.length >= req.limit) {
        if (req.interrupt !== true) return { ok: false, reason: 'limit' };
        // the oldest instance gives way (`setHandleToKill`)
        const oldest = same[0] as Voice;
        kill.push(oldest.handle);
        this.voices = this.voices.filter((v) => v.handle !== oldest.handle);
      }
    }
    if (this.count(req.pool) >= this.channels[req.pool]) {
      const victim = this.lowest(req.pool, req.priority);
      if (victim === undefined) return { ok: false, reason: 'channels' };
      kill.push(victim.handle);
      this.voices = this.voices.filter((v) => v.handle !== victim.handle);
    }
    const handle = this.next++;
    this.voices.push({ handle, key: req.key, pool: req.pool, priority: req.priority, startedAt: nowMs, endsAt: nowMs + PENDING_HOLD_MS });
    return { ok: true, handle, gain, kill };
  }

  /** The sample's real length is known: the channel is held for that long from now. */
  setDuration(handle: number, nowMs: number, durationMs: number): void {
    const v = this.voices.find((x) => x.handle === handle);
    if (v !== undefined) v.endsAt = nowMs + durationMs;
  }

  /** A voice ended or was stopped; false when it was already gone (its channel was taken). */
  release(handle: number): boolean {
    const before = this.voices.length;
    this.voices = this.voices.filter((v) => v.handle !== handle);
    return this.voices.length !== before;
  }

  isLive(handle: number): boolean { return this.voices.some((v) => v.handle === handle); }
  count(pool: Pool): number { return this.voices.filter((v) => v.pool === pool).length; }
  countOf(key: string): number { return this.voices.filter((v) => v.key === key).length; }
  get total(): number { return this.voices.length; }

  /** Voices whose time has passed free their channel (a context that was suspended never fires `ended`). */
  private purge(nowMs: number): void {
    if (this.voices.some((v) => v.endsAt <= nowMs)) this.voices = this.voices.filter((v) => v.endsAt > nowMs);
  }

  /** The lowest-priority voice of the pool, strictly below `priority`; the oldest of equals. */
  private lowest(pool: Pool, priority: number): Voice | undefined {
    let best: Voice | undefined;
    for (const v of this.voices) {
      if (v.pool !== pool || v.priority >= priority) continue;
      if (best === undefined || v.priority < best.priority) best = v;
    }
    return best;
  }
}

/**
 * Death sounds that are only a fallback: EA plays a death sound once, through the object's FX list. When the FX list names no sound (most 2050 units) the death cue plays instead, unless an
 * FX sound already sounded near it a moment ago or does so within the grace. Pure bookkeeping of where and when FX sounds started.
 */
export class FxSoundLog {
  private readonly recent: { x: number; y: number; at: number }[] = [];

  note(at: { x: number; y: number } | undefined, nowMs: number): void {
    if (at === undefined) return;
    this.recent.push({ x: at.x, y: at.y, at: nowMs });
    if (this.recent.length > 64) this.recent.shift();
  }

  /** True when an FX sound started within `windowMs` of `nowMs` (before or after the cue was raised) within `radius` of `at`. */
  covered(at: { x: number; y: number } | undefined, sinceMs: number, untilMs: number, radius = 60): boolean {
    if (at === undefined) return false;
    return this.recent.some((r) => r.at >= sinceMs && r.at <= untilMs && Math.hypot(r.x - at.x, r.y - at.y) <= radius);
  }
}
