// Which structures hum (the `loop.start` / `loop.stop` cues, docs/formats/audio.md "Loops"). Pure.
//
// Two sources feed one set. The sim's events say WHEN a structure becomes one that hums or stops being one (`cuesFor` calls `event`), and a sweep of the snapshot a few times a second
// (`sweep`) catches what no event announces: the structures standing at the start of a match or a loaded save, an enemy structure coming into sight, a structure going into or out of a
// brown-out (the snapshot carries the per-object `underpowered` flag of the `powered` structures; `powerChanged` is the player's, and says nothing of which structures it reaches).
// Both go through `LoopTracker`, which remembers who is humming, so a start is raised once and a stop only for a hum that was started.
//
// The hum belongs to the structure, not to its owner: the event is `everyone`-typed, so a captured Reactor keeps humming (the sweep sees the new owner's power state).
import { conditionBit } from '@threat-command/packs/sim';
import type { SimEvent } from '@threat-command/sim';
import type { AudioCue } from './cues';

/** What the tracker needs of an object: the fields of the client's `Pose`. */
export interface LoopObject {
  id: number;
  template: string;
  x: number;
  y: number;
  /** `CONSTRUCTION_COMPLETE` (-1) when finished; 0..100 while being built; below -1 while being sold. */
  construction: number;
  /** Dying or destroyed. */
  dead: boolean;
  /** A last-seen picture of a structure in the fog, not the live object. */
  ghost: boolean;
  /** The structure is `powered` and its owner is in a brown-out. */
  underpowered: boolean;
  /** The model-condition bits (the snapshot's own, `conditionBit(name)` of `@threat-command/packs/sim`). Absent reads as undamaged. */
  conditions?: Uint32Array;
}

/**
 * How a humming structure is doing, when that changes its hum. `damaged` is the sim's own `reallyDamaged` body state (health at or under `unitReallyDamagedThreshold`, 35 percent in the 2050
 * ruleset): the one the art shows as badly burning, not the first scratch (`damaged`, 70 percent). An upgraded state does not exist: none of the Core, Reactor or Fabricator has an upgrade of
 * its own (docs/audio-handoff.md "Structure hums"), and the snapshot carries no owned upgrades.
 */
export type LoopState = 'damaged';

const REALLY_DAMAGED_BIT = conditionBit('reallyDamaged');

/** How far an object must move before its hum is told where it is (world units; a sweep is a quarter second, a voice needs no finer place). */
export const MOVE_EPSILON = 4;

/** The state of a structure for its hum, or undefined for the plain one. The one place to read it from the snapshot. */
export function loopState(o: LoopObject): LoopState | undefined {
  const c = o.conditions;
  return c !== undefined && (((c[REALLY_DAMAGED_BIT >> 5] ?? 0) >>> (REALLY_DAMAGED_BIT & 31)) & 1) === 1 ? 'damaged' : undefined;
}

/**
 * The power gate, in one place: true when the structure should be silent for lack of power. Today it is the sim's per-object `underpowered` flag (set on the `powered` structures of a
 * player on the edge of a brown-out, cleared when it ends). When the snapshot gains a brown-out tier (the core lane's), this is the function that reads it.
 */
export function loopUnpowered(o: LoopObject): boolean {
  return o.underpowered;
}

/** A structure that hums: finished, standing, seen (not a ghost) and powered. */
export function loopWanted(o: LoopObject): boolean {
  return o.construction === -1 && !o.dead && !o.ghost && !loopUnpowered(o);
}

export interface LoopFeed {
  tracker: LoopTracker;
  /** The object as the latest snapshot has it, or undefined when it is not there (yet). */
  objectOf(id: number): LoopObject | undefined;
}

export class LoopTracker {
  /** Humming objects, the template each was started for (a stop names it) and the state of the hum it plays. */
  private readonly active = new Map<number, { template: string; state: LoopState | undefined; x: number; y: number }>();
  private readonly seen = new Set<number>();
  private readonly memo = new Map<string, boolean>();

  private readonly variantMemo = new Map<string, boolean>();

  /**
   * `hasLoop`: this template is a structure with an `<Stem>Ambient` event (asked once per template). `hasVariant`: the template also has a hum of its own for a state (asked once per
   * template and state); with none (or no function) the structure keeps its plain hum in that state, and nothing restarts.
   */
  constructor(private readonly hasLoop: (template: string) => boolean, private readonly hasVariant: (template: string, state: LoopState) => boolean = () => false) {}

  /** The state whose hum this object should play now: its state if the template has a hum for it, else the plain hum. */
  private stateOf(o: LoopObject): LoopState | undefined {
    const st = loopState(o);
    if (st === undefined) return undefined;
    const key = `${o.template}|${st}`;
    let v = this.variantMemo.get(key);
    if (v === undefined) { v = this.hasVariant(o.template, st); this.variantMemo.set(key, v); }
    return v ? st : undefined;
  }

  get size(): number { return this.active.size; }
  has(id: number): boolean { return this.active.has(id); }

  private canHum(template: string): boolean {
    let v = this.memo.get(template);
    if (v === undefined) { v = this.hasLoop(template); this.memo.set(template, v); }
    return v;
  }

  private startCue(o: LoopObject): AudioCue {
    const state = this.stateOf(o);
    return { name: 'loop.start', object: o.id, variant: o.template, at: { x: o.x, y: o.y }, structure: true, priority: 0, ...(state === undefined ? {} : { state }) };
  }

  /** The hum's remembered place: a moving object (a munition in flight, a Static) carries its hum with it (`sweep` raises `loop.move`). */
  private remember(o: LoopObject, state: LoopState | undefined): void {
    this.active.set(o.id, { template: o.template, state, x: o.x, y: o.y });
  }

  /** Starts the hum of one object if it should have one and has none; `complete` says the sim just reported it finished (the snapshot may lag behind the event). */
  private ensure(o: LoopObject | undefined, complete: boolean, out: AudioCue[]): void {
    if (o === undefined || this.active.has(o.id) || !this.canHum(o.template)) return;
    if (!(complete ? !o.dead && !o.ghost && !loopUnpowered(o) : loopWanted(o))) return;
    this.remember(o, this.stateOf(o));
    out.push(this.startCue(o));
  }

  /** Stops the hum of one object, if it has one. */
  stop(id: number, out: AudioCue[]): void {
    const entry = this.active.get(id);
    if (entry === undefined) return;
    this.active.delete(id);
    out.push({ name: 'loop.stop', object: id, variant: entry.template, priority: 0 });
  }

  /** The loop cues of one sim event. */
  event(e: SimEvent, feed: LoopFeed, out: AudioCue[]): void {
    switch (e.type) {
      case 'constructionCompleted': this.ensure(feed.objectOf(e.id), true, out); break;
      // a structure that starts finished (a map's starting base) is created complete; one under construction waits for `constructionCompleted`
      case 'objectCreated': this.ensure(feed.objectOf(e.id), false, out); break;
      // the owner changed (a capture): the hum stays, but the new owner's power state may differ
      case 'ownerChanged': {
        const o = feed.objectOf(e.id);
        if (o !== undefined && this.active.has(e.id) && !loopWanted(o)) this.stop(e.id, out);
        else this.ensure(o, false, out);
        break;
      }
      case 'objectDied': case 'objectDestroyed': case 'sold': this.stop(e.type === 'objectDied' ? e.victim : e.id, out); break;
      default: break;
    }
  }

  /** Brings the hums in line with the snapshot's objects: a start for each that should hum and does not, a stop for each humming object that is gone or should not. */
  sweep(objects: Iterable<LoopObject>, out: AudioCue[]): void {
    this.seen.clear();
    for (const o of objects) {
      if (!this.canHum(o.template) || !loopWanted(o)) continue;
      this.seen.add(o.id);
      const entry = this.active.get(o.id);
      const state = this.stateOf(o);
      if (entry === undefined) {
        this.remember(o, state);
        out.push(this.startCue(o));
      } else if (entry.state !== state) {
        // hurt, or repaired: the hum changes to the one for its state (the player fades the old one out and the new one in)
        entry.state = state;
        entry.x = o.x;
        entry.y = o.y;
        out.push({ name: 'loop.stop', object: o.id, variant: o.template, priority: 0 }, this.startCue(o));
      } else if (Math.abs(entry.x - o.x) > MOVE_EPSILON || Math.abs(entry.y - o.y) > MOVE_EPSILON) {
        // the object moved: its hum moves with it (the player re-places the voice; no restart)
        entry.x = o.x;
        entry.y = o.y;
        out.push({ name: 'loop.move', object: o.id, variant: o.template, at: { x: o.x, y: o.y }, priority: 0 });
      }
    }
    for (const [id, entry] of this.active) {
      if (this.seen.has(id)) continue;
      this.active.delete(id); // deleting the entry being visited is allowed
      out.push({ name: 'loop.stop', object: id, variant: entry.template, priority: 0 });
    }
  }

  /** Forgets every hum (a new game, a left screen) without raising stops: the player has stopped them already. */
  reset(): void {
    this.active.clear();
    this.seen.clear();
  }
}
