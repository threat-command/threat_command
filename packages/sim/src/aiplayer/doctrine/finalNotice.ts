// Final Notice as an escape and a breach (docs/plans/2050-generals-null-build.md 1.7, slice N10; the power is `power.finalNotice`, the sim side is combat/finalNotice.ts): the Null capstone covers one
// own `finalNotice` object (the Decree) for its seconds: it cannot be targeted, takes no damage and walks through units. The pass looks at the side's Decrees in ascending id and presses on the first
// that is not covered and
//   - is in a fight with less than half its health left (it would die; the notice saves it), or
//   - stands within reach of two or more perceived enemy defences (armed structures; their longest ground range), where the cover lets it walk in unharmed.
// The press goes through the sim's own verdict on the target. It is followed in the same tick by an attack-move of the Decree to the nearest perceived enemy structure, and the pass holds the unit
// (no team order reaches it) until the notice is over, then sends it back to its team. Never on cooldown alone: a healthy Decree away from guns, or one hurt with nobody to fight, gets nothing.
// State (saved, hashed only while a mission is open): the open missions (unit, start). No random draw; Decrees and structures in ascending id, squared distances.

import type { Command, HashWriter, ObjectId, ObjectView, SimObject, Vec2 } from '../../contracts';
import { noticeRuns } from '../../combat/finalNotice';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction } from '../objects';
import type { AiPlayer } from '../player';
import { SCAN_TICKS } from './abilities';
import { byId, dist2, hasComponent, isEngaged } from './kilnShared';
import { capstoneDefs, readyModules } from './nullShared';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { groundRangeOf } from './taps';
import { enemyObjects, perceives } from './threat';

/** A Decree under this share of its health, in a fight, is worth covering. */
export const HURT_SHARE = 0.5;
/** This many enemy defences with the Decree in their reach are enough on their own. */
export const MIN_DEFENCES = 2;
/** A mission waits this many ticks for the press to take before it asks whether the notice runs (the order is run on the next tick). */
const SETTLE_TICKS = 3;
/** No mission lasts longer than this (the longest notice is far shorter; this only frees a unit the sim never covered). */
const MAX_TICKS = 900;

interface Mission { unit: ObjectId; start: number }

const healthShare = (o: ObjectView): number => {
  const b = o.slots.body as { health: number; maxHealth: number } | undefined;
  return b === undefined || b.maxHealth <= 0 ? 1 : b.health / b.maxHealth;
};
const covered = (o: ObjectView): boolean => noticeRuns(o as unknown as SimObject);

/** The perceived enemy structures that shoot ground units, in id order. */
function enemyDefences(ai: AiPlayer): ObjectView[] {
  return enemyObjects(ai).filter((o) => isStructure(o) && isAlive(o) && !isUnderConstruction(o) && perceives(o) && groundRangeOf(ai, o) > 0).sort(byId);
}

/** How many of `defences` have `p` within their reach. */
export function defencesReaching(ai: AiPlayer, defences: readonly ObjectView[], p: Vec2): number {
  let n = 0;
  for (const d of defences) {
    const r = groundRangeOf(ai, d);
    if (dist2(d.pos, p) <= r * r) n++;
  }
  return n;
}

/** Whether a Decree is worth covering now. */
export function noticeWanted(ai: AiPlayer, u: ObjectView, defences: readonly ObjectView[]): boolean {
  if (isEngaged(u) && healthShare(u) < HURT_SHARE) return true;
  return defencesReaching(ai, defences, u.pos) >= MIN_DEFENCES;
}

/** The nearest perceived enemy structure to `from`, or null. */
function nearestStructure(ai: AiPlayer, from: Vec2): ObjectView | null {
  let best: ObjectView | null = null;
  let bestD = Infinity;
  for (const o of enemyObjects(ai)) {
    if (!isStructure(o) || !isAlive(o) || isUnderConstruction(o) || !perceives(o)) continue;
    const d = dist2(o.pos, from);
    if (d < bestD) { best = o; bestD = d; }
  }
  return best;
}

/** The pass: see the file header. */
export class FinalNoticePass implements DoctrinePass {
  readonly name = 'finalNotice';
  private open: Mission[] = [];

  holds(id: ObjectId): boolean {
    return this.open.some((m) => m.unit === id);
  }

  missions(): readonly PassMission[] {
    return this.open.map((m) => ({ pass: this.name, unit: m.unit, start: m.start }));
  }

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    if (this.open.length > 0) this.advance(ctx);
    const defs = capstoneDefs(ai, 'power.finalNotice', null);
    if (defs.length === 0) return;
    const modules = readyModules(ai, defs, ctx.refused).filter((m) => (m.host.id + tick) % SCAN_TICKS === 0);
    if (modules.length === 0) return;
    const decrees = ai.tv.mine.filter((o) => isAlive(o) && !isUnderConstruction(o) && hasComponent(o, 'finalNotice') && o.containedBy === null && !this.holds(o.id) && !covered(o)).sort(byId);
    if (decrees.length === 0) return;
    const defences = enemyDefences(ai);
    for (const m of modules) {
      for (const u of decrees) {
        if (ai.w.queries.powerTargetVerdict(ai.player, m.host, m.def.id, u) !== null || !noticeWanted(ai, u, defences)) continue;
        const press: Command = { type: 'specialPower', player: ai.player, objects: [m.host.id], power: m.def.id, target: u.id };
        ctx.issue(press);
        ai.emit({ type: 'aiRule', player: ai.player, rule: 'finalNotice', source: m.host.id });
        this.open.push({ unit: u.id, start: tick });
        const at = nearestStructure(ai, u.pos);
        if (at !== null) ctx.issue({ type: 'attackMove', player: ai.player, objects: [u.id], to: { x: Math.round(at.pos.x), y: Math.round(at.pos.y) } });
        return; // one press: the timer is the player's
      }
    }
  }

  /** Ends the missions whose notice is over (a refused press never covered the unit, so it ends the same way) or whose Decree is gone. */
  private advance(ctx: PassContext): void {
    for (const m of [...this.open].sort((a, b) => a.unit - b.unit)) {
      const u = ctx.ai.tv.mineById.get(m.unit);
      if (u === undefined || !isAlive(u)) { this.open = this.open.filter((x) => x !== m); continue; }
      const over = ctx.tick - m.start >= MAX_TICKS || (ctx.tick - m.start >= SETTLE_TICKS && !covered(u));
      if (!over) continue;
      this.open = this.open.filter((x) => x !== m);
      ctx.rejoin(u.id);
    }
  }

  writeHash(h: HashWriter): void {
    if (this.open.length === 0) return;
    h.u32(this.open.length);
    for (const m of [...this.open].sort((a, b) => a.unit - b.unit)) { h.u32(m.unit); h.i32(m.start); }
  }
}

persistClasses(FinalNoticePass);
