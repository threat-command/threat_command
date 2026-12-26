// What the challenge judge reads (docs/plans/challenges.md section 3): the latched counters of one run, built from the same per-frame feed the guided game's `FactsTracker` takes (the snapshot
// objects, the events since the last read, the outcome). Pure: the live client and the headless test feed it the same way. Owners come from the events first (`objectCreated`,
// `ownerChanged`, `objectReplaced`) because the snapshot is filtered by fog and an enemy HQ that dies out of sight may be missing from it; the snapshot is the fallback for objects that
// were there from the start.
import { TICKS_PER_SECOND } from '@threat-command/sim';
import type { SimEvent } from '@threat-command/sim';
import type { PoseLike } from '../firstGame/facts';

export type { PoseLike };

/** The templates the counters are read against, from the ruleset's `kinds` (`templateSetsOf`). */
export interface TemplateSets {
  /** Kind `structure`: what "a structure lost" counts. */
  structure: ReadonlySet<string>;
  /** Kind `commandCenter`: the HQ the Headhunter kills. */
  commandCenter: ReadonlySet<string>;
  /** Kind `objective`: the capturable map structures of the hold goal. */
  objective: ReadonlySet<string>;
}

export interface ChallengeInput extends TemplateSets {
  /** The current snapshot's objects, and the one before it. */
  cur: ReadonlyMap<number, PoseLike>;
  prev?: ReadonlyMap<number, PoseLike>;
  outcome: 'victory' | 'defeat' | null;
  /** The events since the last read. */
  events: readonly SimEvent[];
  /** The sim tick of this frame. */
  tick: number;
  /** The local player's index (1). */
  local: number;
  /** Objective structures on the compiled map (the hold needs all of them); 0 when the goal has none. */
  objectivesTotal: number;
  /** The hold goal's length in ticks; absent or 0 for any other goal. */
  holdTicks?: number;
}

/** The counters of a run. Everything but `objectivesHeld`, `objectivesTotal` and `holdStartedAt` is latched. */
export interface ChallengeFacts {
  tick: number;
  seconds: number;
  outcome: 'victory' | 'defeat' | null;
  /** The tick the outcome was first seen; the counters stop here. */
  endedAt: number | null;
  /** Units your production trained that died. */
  trainedLost: number;
  /** Your structures destroyed. */
  structuresLost: number;
  /** Enemy machines changed to you for good (not an override, a revert or a debug move; not a structure), each once. */
  machinesTaken: number;
  /** Ticks you spent in a brown-out tier of 1 or more. */
  brownoutTicks: number;
  /** The tick the first enemy HQ died, or null. */
  hqKilledAt: number | null;
  /** Objective structures that are yours now, and on the whole map. */
  objectivesHeld: number;
  objectivesTotal: number;
  /** The tick the current unbroken hold of every objective began, or null. */
  holdStartedAt: number | null;
  /** The tick the hold reached its length, or null. */
  holdCompletedAt: number | null;
}

/** The template sets from the ruleset's object entries (`rules['objects'].entries`). */
export function templateSetsOf(entries: readonly { id: string; kinds?: readonly string[] }[]): TemplateSets {
  const pick = (kind: string): Set<string> => new Set(entries.filter((e) => e.kinds?.includes(kind) === true).map((e) => e.id));
  return { structure: pick('structure'), commandCenter: pick('commandCenter'), objective: pick('objective') };
}

/** Owner changes that do not make a machine yours for good. */
const TEMPORARY = new Set(['override', 'revert', 'debug']);

interface Known { template: string; owner: number }

export class ChallengeTracker {
  private readonly known = new Map<number, Known>();
  private readonly trained = new Set<number>();
  private readonly dead = new Set<number>();
  private readonly taken = new Set<number>();
  private trainedLost = 0;
  private structuresLost = 0;
  private brownoutTicks = 0;
  private tier = 0;
  private lastTick = 0;
  private hqKilledAt: number | null = null;
  private holdStartedAt: number | null = null;
  private holdCompletedAt: number | null = null;
  private held = 0;
  private total = 0;
  private outcome: 'victory' | 'defeat' | null = null;
  private endedAt: number | null = null;

  /** Reads the game: adds the events to the latched counters and returns the facts. After the outcome is seen the counters stop. */
  facts(i: ChallengeInput): ChallengeFacts {
    if (this.endedAt !== null) return this.snapshot(this.endedAt);
    // what the snapshot shows is remembered: the map's own objects have no `objectCreated`, and an enemy HQ that dies out of sight leaves the snapshot, but not this record. The events then move owners.
    for (const [id, p] of i.prev ?? []) if (!this.known.has(id)) this.known.set(id, { template: p.template, owner: p.owner });
    for (const [id, p] of i.cur) if (!this.known.has(id)) this.known.set(id, { template: p.template, owner: p.owner });
    const look = (id: number): Known | undefined => this.known.get(id);
    for (const e of i.events) {
      switch (e.type) {
        case 'objectCreated': this.known.set(e.id, { template: e.template, owner: e.owner }); break;
        case 'objectReplaced': {
          const from = look(e.from);
          if (from !== undefined) this.known.set(e.to, { ...from });
          if (this.trained.has(e.from)) this.trained.add(e.to);
          break;
        }
        case 'unitProduced': {
          // the unit's own owner first: an enemy factory never trains yours
          const owner = look(e.id)?.owner ?? look(e.producer)?.owner;
          if (owner === i.local) this.trained.add(e.id);
          break;
        }
        case 'ownerChanged': {
          const template = look(e.id)?.template ?? '';
          this.known.set(e.id, { template, owner: e.to });
          // a machine: a template we know that is not a structure
          if (e.to === i.local && e.from > 0 && e.from !== i.local && !TEMPORARY.has(e.reason) && template !== '' && !i.structure.has(template)) this.taken.add(e.id);
          break;
        }
        case 'objectDied': {
          if (this.dead.has(e.victim)) break;
          this.dead.add(e.victim);
          const v = look(e.victim);
          if (v === undefined) break;
          if (v.owner === i.local) {
            if (this.trained.has(e.victim)) this.trainedLost++;
            if (i.structure.has(v.template)) this.structuresLost++;
          } else if (v.owner > 0 && this.hqKilledAt === null && i.commandCenter.has(v.template)) this.hqKilledAt = e.tick;
          break;
        }
        case 'brownoutTierChanged': if (e.player === i.local) this.setTier(e.tick, e.tier); break;
        case 'powerChanged': if (e.player === i.local) this.setTier(e.tick, e.brownoutTier ?? (e.brownOut ? 1 : 0)); break;
        default: break;
      }
    }
    this.setTier(i.tick, this.tier);

    // the snapshot is the truth about what it shows, after the events
    let held = 0;
    for (const [id, p] of i.cur) {
      this.known.set(id, { template: p.template, owner: p.owner });
      if (p.owner === i.local && p.dead !== true && i.objective.has(p.template)) held++;
    }
    this.held = held;
    this.total = i.objectivesTotal;
    const holdTicks = i.holdTicks ?? 0;
    if (holdTicks > 0 && i.objectivesTotal > 0 && this.holdCompletedAt === null) {
      if (held >= i.objectivesTotal) {
        this.holdStartedAt ??= i.tick;
        if (i.tick - this.holdStartedAt >= holdTicks) this.holdCompletedAt = this.holdStartedAt + holdTicks;
      } else this.holdStartedAt = null;
    }

    if (i.outcome !== null) { this.outcome = i.outcome; this.endedAt = i.tick; }
    return this.snapshot(i.tick);
  }

  /** Brown-out time up to `tick` at the old tier, then the new tier. */
  private setTier(tick: number, tier: number): void {
    const t = Math.max(tick, this.lastTick);
    if (this.tier >= 1) this.brownoutTicks += t - this.lastTick;
    this.lastTick = t;
    this.tier = tier;
  }

  private snapshot(tick: number): ChallengeFacts {
    return {
      tick, seconds: tick / TICKS_PER_SECOND, outcome: this.outcome, endedAt: this.endedAt, trainedLost: this.trainedLost, structuresLost: this.structuresLost, machinesTaken: this.taken.size,
      brownoutTicks: this.brownoutTicks, hqKilledAt: this.hqKilledAt, objectivesHeld: this.held, objectivesTotal: this.total, holdStartedAt: this.holdStartedAt, holdCompletedAt: this.holdCompletedAt,
    };
  }
}
