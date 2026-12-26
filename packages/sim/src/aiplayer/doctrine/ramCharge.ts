// The Ram's charge rule (docs/components/ram-charge.md; FI-6b-AI of docs/plans/2050-faction-identity.md section 12). A doctrine pass (passes.ts), a short mission, keyed on the `ramCharge`
// component and never on a unit:
//
//   start   a unit with the component that is free, not charging, whose power is ready and that is in a fight (it has a victim), looks once in `SCAN_TICKS` at its own offset for a ground vehicle
//           of an enemy that the sim's charge would run down (its crushable level is below the charge's crusher level), that the AI perceives, within `RANGE` of it and inside `HALF_ARC` degrees
//           either side of its nose. The most costly such vehicle is the target; ties go to the lower id. The unit presses (no target) and is ordered to drive through the target's place.
//   hold    the unit takes no order of its team (`holds`) while the charge runs (the power's seconds, and `SLACK_TICKS` of slack). A charge only crushes what lies ahead of a moving nose, so the
//           order to drive is the point of the rule; a Ram that stood and fired would run down nothing.
//   end     at the end of the window, the unit goes back to its team's order (`ctx.rejoin`): a Ram pulled out of its wave for a charge must return to it, or waves dissolve. A refused press, a dead
//           unit or a disabled one ends it at once (a refusal also keeps the unit from a mission for `COOLDOWN_TICKS`).
//
// State (saved with the doctrine, hashed only while a mission or a cooldown is open): the missions and the cooldowns. No random draw; scans in ascending id, squared distances.

import type { HashWriter, ObjectId, ObjectView } from '../../contracts';
import { cos, PI } from '../../math/dmath';
import { persistClasses } from '../../persist/registry';
import type { RamChargeConfig } from '@threat-command/packs/sim';
import { inFrontArc } from '../../combat/coverShield';
import { isAlive, isUnit, silenceBlocksPower } from '../objects';
import { shieldHides } from '../world';
import { canPress, costOf, dist2, isEngaged, near, pressOf, readySlot } from './kilnShared';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { enemyObjects, perceives } from './threat';

/** The victim is looked for this far ahead of the unit (world units). */
export const RANGE = 200;
/** The victim lies within this many degrees either side of the nose. */
export const HALF_ARC = 30;
/** Ticks added to the charge's seconds before the unit goes back to its team. */
export const SLACK_TICKS = 30;
/** A unit whose press was refused is given no mission for this long (10 s). */
export const COOLDOWN_TICKS = 300;
/** How far past the victim's place the unit is ordered to drive (world units). */
const THROUGH = 60;
const SCAN_TICKS = 15;
const TICKS_PER_SECOND = 30;
const COS_HALF_ARC = cos(HALF_ARC * (PI / 180));

interface Mission { unit: ObjectId; target: ObjectId; start: number }
interface Cooldown { unit: ObjectId; until: number }

const chargeCfg = (o: ObjectView): RamChargeConfig | undefined => (o.template.components.find((c) => c.type === 'ramCharge') as unknown as { config?: RamChargeConfig } | undefined)?.config;
const charging = (o: ObjectView): boolean => (o.components.find((c) => c.type === 'ramCharge') as unknown as { charging?(): boolean } | undefined)?.charging?.() === true;
const onTheGround = (o: ObjectView): boolean => o.layer === 'ground' && !o.template.kinds.includes('aircraft') && o.slots.physics?.isAirborne() !== true;

export class RamChargePass implements DoctrinePass {
  readonly name = 'ramCharge';
  private open: Mission[] = [];
  private cooldowns: Cooldown[] = [];

  holds(id: ObjectId): boolean {
    return this.open.some((m) => m.unit === id);
  }

  missions(): readonly PassMission[] {
    return this.open.map((m) => ({ pass: this.name, unit: m.unit, start: m.start }));
  }

  update(ctx: PassContext): void {
    this.cooldowns = this.cooldowns.filter((c) => c.until > ctx.tick);
    if (this.open.length > 0) this.advance(ctx);
    this.start(ctx);
  }

  /** Ends a mission and sends the unit back to its team's order. */
  private end(ctx: PassContext, m: Mission, refused: boolean): void {
    this.open = this.open.filter((x) => x !== m);
    if (refused) this.cooldowns.push({ unit: m.unit, until: ctx.tick + COOLDOWN_TICKS });
    const u = ctx.ai.tv.mineById.get(m.unit);
    if (u !== undefined && isAlive(u)) ctx.rejoin(u.id);
  }

  private advance(ctx: PassContext): void {
    for (const m of [...this.open].sort((a, b) => a.unit - b.unit)) {
      const u = ctx.ai.tv.mineById.get(m.unit);
      if (u === undefined || !isAlive(u)) { this.open = this.open.filter((x) => x !== m); continue; }
      const cfg = chargeCfg(u);
      if (ctx.refused(m.unit)) { this.end(ctx, m, true); continue; }
      if (cfg === undefined || ctx.tick - m.start >= Math.round(cfg.seconds * TICKS_PER_SECOND) + SLACK_TICKS) this.end(ctx, m, false);
    }
  }

  private start(ctx: PassContext): void {
    const ai = ctx.ai;
    const foes = enemyObjects(ai).filter((o) => isUnit(o) && o.template.kinds.includes('vehicle') && onTheGround(o) && o.containedBy === null && perceives(o) && !shieldHides(ai, o));
    if (foes.length === 0) return;
    for (const u of [...ai.tv.mine].sort((a, b) => a.id - b.id)) {
      const cfg = chargeCfg(u);
      if (cfg === undefined || cfg.specialPower === null || (u.id + ctx.tick) % SCAN_TICKS !== 0) continue;
      if (!canPress(u) || silenceBlocksPower(u, cfg.specialPower) || this.holds(u.id) || this.cooldowns.some((c) => c.unit === u.id) || charging(u) || !isEngaged(u) || !readySlot(ai, u, cfg.specialPower)) continue;
      if (ai.doctrine.abilities.passes.some((p) => p !== this && p.holds(u.id))) continue; // another pass has the unit
      let best: ObjectView | null = null;
      let bestCost = -1;
      for (const o of foes) {
        if (!near(o.pos, u.pos, RANGE) || cfg.crusherLevel <= (o.template.crush?.crushableLevel ?? 0)) continue;
        if (!inFrontArc(u, o.pos.x - u.pos.x, o.pos.y - u.pos.y, dist2(o.pos, u.pos), COS_HALF_ARC)) continue;
        const c = costOf(ai, o);
        if (c > bestCost) { best = o; bestCost = c; }
      }
      if (best === null) continue;
      const def = ai.w.content.specialPowers.get(cfg.specialPower);
      if (def === undefined) continue;
      const d = Math.sqrt(dist2(best.pos, u.pos));
      const k = d > 0 ? THROUGH / d : 0;
      this.open.push({ unit: u.id, target: best.id, start: ctx.tick });
      ctx.issue(pressOf(ai, u, def));
      ctx.issue({ type: 'move', player: ai.player, objects: [u.id], to: { x: Math.round(best.pos.x + (best.pos.x - u.pos.x) * k), y: Math.round(best.pos.y + (best.pos.y - u.pos.y) * k) } });
    }
  }

  writeHash(h: HashWriter): void {
    if (this.open.length === 0 && this.cooldowns.length === 0) return;
    h.u32(this.open.length);
    for (const m of [...this.open].sort((a, b) => a.unit - b.unit)) { h.u32(m.unit); h.u32(m.target); h.i32(m.start); }
    h.u32(this.cooldowns.length);
    for (const c of this.cooldowns) { h.u32(c.unit); h.i32(c.until); }
  }
}
persistClasses(RamChargePass);
