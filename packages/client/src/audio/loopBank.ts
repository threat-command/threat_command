// The structures' idle hums (`<Stem>Ambient` events, docs/formats/audio.md "Loops"): which loops are audible right now. Pure, no Web Audio: the player (apps/game/src/audio/player.ts) starts
// and fades real sources from what this decides.
//
// A loop is a sound that belongs to one object and runs until the object stops it. Unlike a one-shot it cannot be admitted once by the sound budget and forgotten: the camera moves, so
// its distance gain, pan and even whether it is worth a channel change all the time. `update` is called a few times a second and works out, for every loop:
//   1. its distance gain (full volume within `minRange`, silent from `maxRange`; a `shrouded` event is silent over ground the viewer cannot see),
//   2. whether it is one of the NEAREST `limit` loops of its event (one voice per template: a base of five Reactors is one hum, from the closest),
//   3. whether it fits the ambient pool (`CHANNELS.ambient`): the loudest are kept, so a base's hum can never starve the world channels of a firefight.
// A loop that is not audible is paused by the player (its source is released) and resumes when it is audible again.
import { CHANNELS, DEFAULT_MAX_RANGE, DEFAULT_MIN_RANGE, MIN_SAMPLE_VOLUME, distanceGain } from './budget';
import type { VisibilityAt } from './budget';

export interface LoopSpec {
  /** The object the hum belongs to: the key a `loop.stop` finds it by. */
  id: number;
  /** The audio event id: the unit of `limit`. */
  key: string;
  at: { x: number; y: number };
  /** 0 names none: the budget's defaults. */
  minRange: number;
  maxRange: number;
  /** The event's own level (0..1.2). */
  volume: number;
  /** Simultaneous voices of this event; 0 means one. */
  limit: number;
  /** The event is `shrouded`-typed: silent over fogged or shrouded ground. */
  shrouded: boolean;
  files: readonly string[];
  movement?: true;
  rate?: number;
}

export const MOVEMENT_CHANNELS = 4;
/** Sim object ids are positive. One object can have both a positional field hum and a movement voice. */
export const loopKey = (object: number, movement?: true): number => movement === true ? -object : object;

export interface LoopEntry {
  readonly spec: LoopSpec;
  /** Distance gain at the last `update` (0 out of range, in the shroud or unelected). */
  gain: number;
  /** -1..1 */
  pan: number;
  /** Distance to the listener at the last `update`. */
  distance: number;
  /** Chosen to sound: in range, among the nearest of its event and inside the ambient pool. */
  audible: boolean;
  /** Scratch of one `update`: the gain before the election. */
  heard: number;
  /** Scratch of one `update`: fits the ambient pool. */
  pool: boolean;
}

/** A voice already sounding keeps its place against a rival this much farther away, so two hums at equal distance do not trade places every update. */
export const NEAREST_HYSTERESIS = 0.9;

export class LoopBank {
  private readonly loops = new Map<number, LoopEntry>();

  constructor(readonly channels: number = CHANNELS.ambient) {}

  get size(): number { return this.loops.size; }
  has(id: number): boolean { return this.loops.has(id); }
  get(id: number): LoopEntry | undefined { return this.loops.get(id); }
  entries(): IterableIterator<LoopEntry> { return this.loops.values(); }

  /** Registers a loop (silent until the next `update` elects it). An object that already has one keeps it. */
  add(spec: LoopSpec): LoopEntry {
    const have = this.loops.get(spec.id);
    if (have !== undefined) return have;
    const e: LoopEntry = { spec, gain: 0, pan: 0, distance: Infinity, audible: false, heard: 0, pool: false };
    this.loops.set(spec.id, e);
    return e;
  }

  /** Moves a loop's place (a munition in flight, a moving Static): its gain and pan follow at the next `update`. A loop not registered is ignored. */
  move(id: number, at: { x: number; y: number }, rate?: number): void {
    const e = this.loops.get(id);
    if (e === undefined) return;
    e.spec.at = at;
    if (rate !== undefined) e.spec.rate = rate;
  }

  remove(id: number): LoopEntry | undefined {
    const e = this.loops.get(id);
    this.loops.delete(id);
    return e;
  }

  clear(): void { this.loops.clear(); }

  /** Recomputes gain, pan and the shared ambient election. Returns true when the audible set changed. */
  update(listener: { x: number; y: number }, visibility: VisibilityAt | null, zoom = 200, yaw = 0): boolean {
    const zoomScale = Math.max(1, zoom / 200);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const groups = new Map<string, LoopEntry[]>();
    const candidates: LoopEntry[] = [];
    for (const e of this.loops.values()) {
      const s = e.spec;
      const dx = s.at.x - listener.x;
      const dy = s.at.y - listener.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const max = s.maxRange > 0 ? s.maxRange : DEFAULT_MAX_RANGE;
      const min = Math.min(s.minRange > 0 ? s.minRange : DEFAULT_MIN_RANGE, max);
      let g = d >= max ? 0 : distanceGain(d, min, max);
      if (s.movement === true) g /= zoomScale;
      if (g > 0 && s.shrouded && visibility !== null && visibility(s.at.x, s.at.y) !== 0) g = 0;
      if (!Number.isFinite(g) || g < MIN_SAMPLE_VOLUME) g = 0;
      e.distance = d;
      e.heard = g;
      e.gain = 0;
      e.pool = false;
      const pan = s.movement === true ? (dx * cos - dy * sin) / (700 * zoomScale) : dx / 700;
      e.pan = Math.max(-1, Math.min(1, pan));
      if (g > 0) {
        const group = groups.get(s.key);
        if (group === undefined) groups.set(s.key, [e]); else group.push(e);
      }
    }
    // Rank within each event before the shared cap. Only the best per-event candidates reach the global sort.
    const nearest = (e: LoopEntry): number => (e.audible ? NEAREST_HYSTERESIS : 1) * e.distance;
    const idOrder = (a: LoopEntry, b: LoopEntry): number => Math.abs(a.spec.id) - Math.abs(b.spec.id) || b.spec.id - a.spec.id;
    for (const group of groups.values()) {
      group.sort((a, b) => nearest(a) - nearest(b) || idOrder(a, b));
      for (const [i, e] of group.entries()) if (i < (e.spec.limit > 0 ? e.spec.limit : 1)) candidates.push(e);
    }
    const score = (e: LoopEntry): number => e.heard * (e.spec.movement === true ? e.spec.volume / (e.audible ? NEAREST_HYSTERESIS : 1) : 1);
    candidates.sort((a, b) => score(b) - score(a) || idOrder(a, b));
    let count = 0, movement = 0;
    for (const e of candidates) {
      if (count >= this.channels) break;
      if (e.spec.movement === true && movement >= MOVEMENT_CHANNELS) continue;
      e.pool = true;
      e.gain = e.heard;
      count++;
      if (e.spec.movement === true) movement++;
    }
    let changed = false;
    for (const e of this.loops.values()) {
      if (e.pool !== e.audible) changed = true;
      e.audible = e.pool;
      if (!e.audible) e.gain = 0;
    }
    return changed;
  }
}
