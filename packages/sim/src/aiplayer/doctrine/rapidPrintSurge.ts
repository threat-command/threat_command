// Rapid Print Surge as a push (docs/plans/2050-generals-null-build.md 1.7, slice N10; the card is `power.nullCard` effect `printSurge`, the sim side is production/production.ts and upkeep/cards.ts):
// for its seconds every producer marked `printSurge` (the Batch) prints its front unit entry four times as fast. A press is worth it when the print is the bottleneck of a wave, so the pass waits for
//   - two or more marked producers of the side, finished and enabled, that each have a unit entry queued (the surge speeds only the front unit entry of each), and
//   - a wave forming: a team of the side's own is being built or built and waiting to be sent (reinforcements do not count), and
//   - a brown-out of tier 0 or 1 (a surge at tier 2 or worse prints into a dead grid), and
//   - no surge running now.
// It never presses on cooldown alone: the idle side, one printing producer, a queue with no wave behind it, and a deep brown-out each get nothing. The power's own reload is the only memory: the
// pass keeps no state, writes nothing to the hash and saves nothing. Determinism: no random draw; objects in ascending id order; no distances.

import type { Command, HashWriter, ObjectId, ObjectView } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction } from '../objects';
import type { AiPlayer } from '../player';
import { SCAN_TICKS } from './abilities';
import { isDisabled } from './kilnShared';
import { capstoneDefs, readyModules } from './nullShared';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** At least this many marked producers must have a unit entry queued. */
export const MIN_PRODUCERS = 2;
/** The surge is not pressed at this brown-out tier or worse. */
export const MAX_TIER = 2;

/** True when a `production` component of the object carries the `printSurge` flag. */
const marked = (o: ObjectView): boolean => o.template.components.some((c) => c.type === 'production' && (c as unknown as { config?: { printSurge?: boolean } }).config?.printSurge === true);

/** Marked producers of the side that are finished, enabled and have a unit entry queued. */
export function printingProducers(ai: AiPlayer): ObjectView[] {
  return ai.tv.mine
    .filter((o) => isAlive(o) && !isUnderConstruction(o) && !isDisabled(o) && marked(o) && (o.slots.production?.entries().some((e) => e.kind === 'unit') ?? false))
    .sort((a, b) => a.id - b.id);
}

/** A team of the side is being built, or built and waiting to be sent (not a reinforcement). A build-queue entry with no team is a base order (a worker, a structure), not a wave. */
export function waveForming(ai: AiPlayer): boolean {
  if (ai.teams.buildQueue.some((q) => !q.reinforcement && q.team !== null)) return true;
  return ai.teams.readyQueue.some((q) => !q.reinforcement && q.team !== null);
}

/** Whether the surge is worth pressing now. */
export function surgeWanted(ai: AiPlayer, tick: number): boolean {
  const me = ai.w.players[ai.player];
  if (me === undefined) return false;
  if (me.printSurgeUntil !== undefined && tick < me.printSurgeUntil) return false;
  if ((me.brownoutTier ?? 0) >= MAX_TIER) return false;
  if (printingProducers(ai).length < MIN_PRODUCERS) return false;
  return waveForming(ai);
}

/** The pass: see the file header. */
export class RapidPrintSurgePass implements DoctrinePass {
  readonly name = 'rapidPrintSurge';

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const defs = capstoneDefs(ai, 'power.nullCard', 'printSurge');
    if (defs.length === 0) return;
    for (const m of readyModules(ai, defs, ctx.refused)) {
      if ((m.host.id + tick) % SCAN_TICKS !== 0) continue;
      if (!surgeWanted(ai, tick)) return;
      const cmd: Command = { type: 'specialPower', player: ai.player, objects: [m.host.id], power: m.def.id };
      ctx.issue(cmd);
      ai.emit({ type: 'aiRule', player: ai.player, rule: 'rapidPrintSurge', source: m.host.id });
      return; // one press: the timer is the player's
    }
  }

  /** Stateless: nothing to hash while idle, or ever. */
  writeHash(_h: HashWriter): void {}

  holds(_id: ObjectId): boolean {
    return false;
  }

  missions(): readonly PassMission[] {
    return [];
  }
}

// Registered for checkpoints like every pass: the doctrine saves the instance (it has no fields, so the save is empty).
persistClasses(RapidPrintSurgePass);
