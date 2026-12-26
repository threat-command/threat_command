// The Skitter's Hop where the ground path is blocked (FI-6c-AI R6, docs/plans/fi-6c-ai.md; the power is `hop`, a jet pack on a vehicle: docs/components/jet-pack.md `maxRange`).
//
// A Skitter whose goal (the team's order the unit is carrying out, or the victim it is engaged with) cannot be reached on the ground from where it stands picks a landing point within `HOP_REACH`,
// nearer the goal than the unit is, from which the goal can be reached, and presses Hop there. With no such point it does nothing. Every point goes through the power's own verdict
// (`powerTargetVerdict`), so the sim accepts what the rule picks. While the unit is in the air it takes no order of its team (`holds`); when the hold ends the goal is given to it again.
//
// Determinism: no random draw; ids in ascending order, each unit at its own slot of the scan interval; squared distances; the eight landing points are constants (no trigonometry).
// State: `held`, saved with the doctrine (persistClasses) and hashed only while a unit is held, so a game in which no Skitter ever hops hashes as before.

import type { Command, HashWriter, ObjectId, ObjectView, SpecialPowerDef, Vec2 } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction, isUnit } from '../objects';
import { isDisabled } from './kilnShared';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** Each unit is looked at once in this many ticks, at its own offset: the interval of `Abilities` (abilities.ts `SCAN_TICKS`, not imported: abilities.ts imports the pass list, which imports this file). */
const SCAN_TICKS = 15;
/** The Hop's reach (the power's `maxRange`): a landing point is looked for within this of the unit. */
export const HOP_REACH = 250;
/** The distances along each direction a landing point is tried at, farthest first (ties in the score go to the first). */
const HOP_STEPS: readonly number[] = [250, 200, 150, 100];
/** The directions tried, as unit vectors turned 0, 30 and 60 degrees either side of the line to the goal: [cos, sin] of the turn. */
const TURNS: readonly (readonly [number, number])[] = [
  [1, 0], [0.8660254037844386, 0.5], [0.8660254037844386, -0.5], [0.5, 0.8660254037844386], [0.5, -0.8660254037844386],
];
/** A unit that has pressed Hop takes no team order for this long (it is in the air for about 40 ticks); then its goal is given to it again. */
export const HOP_HOLD_TICKS = 90;

/** A held unit: when the hold ends, and the order that sends it on again (null: none to give). */
interface Held {
  until: number;
  order: Command | null;
}

/** Where the unit is going, and the order that goes there: its victim, or its own goal. Null when it has none (idle, guarding). */
function goalOf(ai: AiPlayer, src: ObjectView): { at: Vec2; order: Command; victim: boolean } | null {
  const brain = src.slots.ai;
  if (brain === undefined) return null;
  const t = brain.engagedVictim !== undefined ? brain.engagedVictim() : (brain.currentVictim?.() ?? null);
  if (t !== null && t !== undefined && t.kind === 'object') {
    const v = ai.w.get(t.id);
    if (v !== undefined && isAlive(v) && v.owner !== ai.player && ai.w.relationship(ai.player, v.owner) === 'enemies') {
      return { at: v.pos, order: { type: 'attackObject', player: ai.player, objects: [src.id], target: v.id }, victim: true };
    }
  }
  const g = brain.goal();
  switch (g.kind) {
    case 'move': return { at: g.to, order: { type: 'move', player: ai.player, objects: [src.id], to: { x: g.to.x, y: g.to.y } }, victim: false };
    case 'attackMove': return { at: g.to, order: { type: 'attackMove', player: ai.player, objects: [src.id], to: { x: g.to.x, y: g.to.y } }, victim: false };
    case 'attackObject': {
      const v = ai.w.get(g.target);
      return v === undefined || !isAlive(v) ? null : { at: v.pos, order: { type: 'attackObject', player: ai.player, objects: [src.id], target: v.id }, victim: true };
    }
    default: return null;
  }
}

const d2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

/** The landing point nearest the goal that the power accepts and from which the goal is reachable on the ground, or null. */
function landingPoint(ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, goal: Vec2): Vec2 | null {
  const dx = goal.x - src.pos.x;
  const dy = goal.y - src.pos.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (!(len > 0)) return null;
  const ux = dx / len;
  const uy = dy / len;
  const here = d2(src.pos, goal);
  let best: Vec2 | null = null;
  let bestD = here;
  for (const step of HOP_STEPS) {
    for (const [c, s] of TURNS) {
      const p: Vec2 = { x: src.pos.x + (ux * c - uy * s) * step, y: src.pos.y + (ux * s + uy * c) * step };
      const d = d2(p, goal);
      if (!(d < bestD)) continue;
      if (ai.w.queries.powerTargetVerdict(ai.player, src, def.id, p) !== null || !ai.w.queries.reachable(p, goal, ['ground'])) continue;
      best = p;
      bestD = d;
    }
  }
  return best;
}

/** The pass: see the file header. */
export class HopPass implements DoctrinePass {
  readonly name = 'hop';
  /** Skitters in the air after a press, by id. */
  held = new Map<ObjectId, Held>();

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    for (const id of [...this.held.keys()].sort((a, b) => a - b)) {
      const h = this.held.get(id) as Held;
      if (tick < h.until) continue;
      this.held.delete(id);
      const u = ai.tv.mineById.get(id);
      if (u !== undefined && isAlive(u) && u.containedBy === null && h.order !== null) ctx.issue(h.order);
    }
    const defs = [...ai.w.content.specialPowers.values()].filter((d) => d.power === 'hop').sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const def of defs) {
      const slots = [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id);
      for (const slot of slots) {
        const src = slot.object;
        if ((src.id + tick) % SCAN_TICKS !== 0 || this.held.has(src.id) || !slot.isReady() || ctx.backedOff(src.id)) continue;
        if (!isUnit(src) || !isAlive(src) || isUnderConstruction(src) || src.containedBy !== null || src.layer === 'air' || isDisabled(src)) continue;
        const goal = goalOf(ai, src);
        if (goal === null) continue;
        const range = src.slots.weapons?.maxRange() ?? 0;
        if (goal.victim && d2(src.pos, goal.at) <= range * range) continue; // a victim already in gun range: no need to cross
        if (ai.w.queries.reachable(src.pos, goal.at, ['ground'])) continue;
        const to = landingPoint(ai, src, def, goal.at);
        if (to === null) continue;
        ctx.issue({ type: 'specialPower', player: ai.player, objects: [src.id], power: def.id, pos: { x: to.x, y: to.y } });
        this.held.set(src.id, { until: tick + HOP_HOLD_TICKS, order: goal.order });
        ai.emit({ type: 'aiRule', player: ai.player, rule: 'skitterHop', source: src.id });
      }
    }
  }

  writeHash(h: HashWriter): void {
    if (this.held.size === 0) return;
    h.u32(this.held.size);
    for (const id of [...this.held.keys()].sort((a, b) => a - b)) {
      const e = this.held.get(id) as Held;
      h.i32(id);
      h.i32(e.until);
      h.str(JSON.stringify(e.order));
    }
  }

  holds(id: ObjectId): boolean {
    return this.held.has(id);
  }

  missions(): readonly PassMission[] {
    return [];
  }
}

persistClasses(HopPass);
