// Foreclosure as a finisher (docs/plans/2050-generals-null-build.md 1.7, slice N10; the card is `power.nullCard` effect `foreclosure`, the sim side is upkeep/foreclosure.ts): for its seconds every
// unpowered enemy structure loses a share of its health each second. It only hurts what has no power, so the pass presses it when that is a lot or about to be:
//   - three or more finished enemy structures are unpowered now (switched off by their owner's brown-out, or their owner's power is cut: a Blackout, a hack, a sabotage), or
//   - the side's own Blackout began within the last 2 s and at least one enemy structure is unpowered (the Grid general's Blackout then Foreclosure; the guard keeps a Blackout that cut nothing from
//     spending the card), and
//   - no Foreclosure is running now.
// It never presses on cooldown alone. State (saved, hashed only while set): the tick of the side's last Blackout launch, kept for the 2 s window only. No random draw; objects in the world's order.

import { disabledBit } from '@threat-command/packs/sim';
import type { Command, HashWriter, ObjectId, ObjectView } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction } from '../objects';
import type { AiPlayer } from '../player';
import { SCAN_TICKS } from './abilities';
import { capstoneDefs, readyModules } from './nullShared';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { enemyObjects, perceives } from './threat';

/** This many unpowered enemy structures are enough on their own. */
export const MIN_UNPOWERED = 3;
/** After the side's own Blackout the rule keeps looking for this long (2 s). */
export const BLACKOUT_WINDOW_TICKS = 60;

const UNDERPOWERED_BIT = 1 << disabledBit('underpowered');

/** Whether an enemy structure has no power now: switched off for want of it, or its owner's power is cut (what `foreclosureStep` strikes). */
function unpowered(ai: AiPlayer, o: ObjectView, tick: number): boolean {
  if (((o.disabled[0] ?? 0) & UNDERPOWERED_BIT) !== 0) return true;
  const until = ai.w.players[o.owner]?.powerSabotagedUntil ?? 0;
  return until !== 0 && tick < until;
}

/** How many finished enemy structures are unpowered now. */
export function unpoweredEnemyStructures(ai: AiPlayer, tick: number): number {
  let n = 0;
  for (const o of enemyObjects(ai)) if (isStructure(o) && isAlive(o) && !isUnderConstruction(o) && perceives(o) && unpowered(ai, o, tick)) n++;
  return n;
}

/** The pass: see the file header. */
export class ForeclosurePass implements DoctrinePass {
  readonly name = 'foreclosure';
  /** The tick of the side's last Blackout launch, or null (saved; hashed while set). */
  private blackoutAt: number | null = null;

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    for (const e of ai.ctx.events ?? []) if (e.type === 'blackoutStarted' && e.by === ai.player) this.blackoutAt = e.tick;
    if (this.blackoutAt !== null && tick - this.blackoutAt > BLACKOUT_WINDOW_TICKS) this.blackoutAt = null;
    const defs = capstoneDefs(ai, 'power.nullCard', 'foreclosure');
    if (defs.length === 0) return;
    const until = ai.w.players[ai.player]?.foreclosureUntil;
    if (until !== undefined && tick < until) return;
    for (const m of readyModules(ai, defs, ctx.refused)) {
      if ((m.host.id + tick) % SCAN_TICKS !== 0 && this.blackoutAt === null) continue; // the Blackout window is 2 s, shorter than a scan: look at every tick inside it
      const n = unpoweredEnemyStructures(ai, tick);
      if (n < MIN_UNPOWERED && !(this.blackoutAt !== null && n >= 1)) return;
      const cmd: Command = { type: 'specialPower', player: ai.player, objects: [m.host.id], power: m.def.id };
      ctx.issue(cmd);
      ai.emit({ type: 'aiRule', player: ai.player, rule: 'foreclosure', source: m.host.id });
      this.blackoutAt = null;
      return; // one press: the timer is the player's
    }
  }

  writeHash(h: HashWriter): void {
    if (this.blackoutAt !== null) h.u32(this.blackoutAt);
  }

  holds(_id: ObjectId): boolean {
    return false;
  }

  missions(): readonly PassMission[] {
    return [];
  }
}

persistClasses(ForeclosurePass);
