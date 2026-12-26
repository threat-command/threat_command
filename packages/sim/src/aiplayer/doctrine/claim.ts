// The hold-to-claim rule and its claim mission (docs/components/hold-to-claim.md; FI-6b-AI of docs/plans/2050-faction-identity.md section 12). A doctrine pass (passes.ts), keyed on the
// `holdToClaim` component and never on a unit. The power sends its caster to a neutral, finished structure and the claim fills while an own claimer stands still beside it (or inside it) and no enemy
// infantry is near; at the end the structure is the claimer's for good. The pass only decides who goes where, and when to go home:
//
//   start   a unit with the component that is free, not in a fight, whose power is ready looks once in `SCAN_TICKS` at its own offset for a neutral structure the sim's own verdict takes
//           (`powerTargetVerdict`: finished, visible, neutral to it, not claimed by another player) that no armed enemy perceived by the AI stands within `DANGER` of and that no other mission has.
//           The reach is `FREE_REACH` for a unit that is in no team or whose team stands idle, and `MARCH_REACH` for a unit marching with its team; a unit whose team is in a fight, or whose
//           team has another unit on a mission, claims nothing (a wave must not dissolve for a tech building). The nearest structure is taken; ties go to the lower id.
//   hold    the unit takes no order of its team (`holds`) until the claim ends. It ends when the structure is the AI's, or has gone or been taken by someone else, after `MISSION_TICKS`, when an
//           armed enemy comes within `DANGER` of the structure (the claim would be lost with the unit), when it has stood idle beside the structure for `IDLE_TICKS`, or when the sim refuses the press (the unit then waits `COOLDOWN_TICKS`).
//   home    the unit goes back to its team's order (`ctx.rejoin`). A claimer inside the structure is first ordered out (the garrison keeps it otherwise).
//
// State (saved with the doctrine, hashed only while a mission, a cooldown or a refused structure is open). No random draw; scans in ascending id, squared distances.

import type { HoldToClaimConfig } from '@threat-command/packs/sim';
import type { HashWriter, ObjectId, ObjectView, SpecialPowerDef } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import { shieldHides } from '../world';
import { capabilityOf } from './capability';
import { canPress, dist2, isEngaged, near, pressOf, readySlot } from './kilnShared';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { capturersNeeded, CREW_RADIUS } from './objectives';
import { enemyObjects, perceives } from './threat';

/** The structure looked for, from a unit that is in no team or whose team is idle, and from one marching with its team (world units). */
export const FREE_REACH = 700;
export const MARCH_REACH = 350;
/** A structure with an armed enemy this close is left alone, and a claim whose structure gets one this close is dropped. */
export const DANGER = 300;
/** A mission that has lasted this long is dropped (the walk, the claim and slack: 90 s). */
export const MISSION_TICKS = 2700;
/** A unit whose press was refused, or a structure a claim was dropped on, is left alone this long (20 s). */
export const COOLDOWN_TICKS = 600;
/** A claimer that has stood idle outside beside its structure this long (40 s) without the claim ending gives it up: the claim is stalled (contested by something the AI does not see). */
export const IDLE_TICKS = 1200;
/** Ticks the unit has to leave a claimed structure before it is sent to its team regardless. */
const LEAVE_TICKS = 150;
const SCAN_TICKS = 15;

interface Mission {
  unit: ObjectId; building: ObjectId; start: number;
  /** The tick the unit was ordered out of the claimed structure, or -1. */
  leaving: number;
  /** The tick the unit began standing idle outside, or -1 while it walks or sits inside. */
  idle: number;
  /** The structure's owner when the mission began (0 when it was neutral; absent in a mission saved before an enemy's structure could be claimed, so 0). It decides when the mission is over, so it is hashed. */
  from?: number;
}
interface Cooldown { id: ObjectId; until: number }

/** The owner a structure has when nobody is inside it: a garrison gives it to its first occupant meanwhile, so the claim reads the base owner (combat/claims.ts). */
const baseOwnerOf = (b: ObjectView): number => (b.slots.garrison as unknown as { baseOwner?(): number } | undefined)?.baseOwner?.() ?? b.owner;

const claimCfg = (o: ObjectView): HoldToClaimConfig | undefined => (o.template.components.find((c) => c.type === 'holdToClaim') as unknown as { config?: HoldToClaimConfig } | undefined)?.config;

export class ClaimPass implements DoctrinePass {
  readonly name = 'claim';
  private open: Mission[] = [];
  /** Units whose press was refused. */
  private quiet: Cooldown[] = [];
  /** Structures a claim was dropped on. */
  private shunned: Cooldown[] = [];

  holds(id: ObjectId): boolean {
    return this.open.some((m) => m.unit === id);
  }

  missions(): readonly PassMission[] {
    return this.open.map((m) => ({ pass: this.name, unit: m.unit, start: m.start }));
  }

  update(ctx: PassContext): void {
    this.quiet = this.quiet.filter((c) => c.until > ctx.tick);
    this.shunned = this.shunned.filter((c) => c.until > ctx.tick);
    if (this.open.length > 0) this.advance(ctx);
    this.start(ctx);
  }

  private finish(ctx: PassContext, m: Mission): void {
    this.open = this.open.filter((x) => x !== m);
    const u = ctx.ai.tv.mineById.get(m.unit);
    if (u !== undefined && isAlive(u)) ctx.rejoin(u.id);
  }

  /** Armed enemies the AI perceives (a unit with a weapon), ascending id. */
  private armedFoes(ctx: PassContext): ObjectView[] {
    return enemyObjects(ctx.ai).filter((o) => isUnit(o) && perceives(o) && o.containedBy === null && capabilityOf(o.template, ctx.ai.w.content).weapons.length > 0);
  }

  private advance(ctx: PassContext): void {
    const ai = ctx.ai;
    const armed = this.armedFoes(ctx);
    for (const m of [...this.open].sort((a, b) => a.unit - b.unit)) {
      const u = ai.tv.mineById.get(m.unit);
      if (u === undefined || !isAlive(u)) { this.open = this.open.filter((x) => x !== m); continue; }
      const b = ai.w.get(m.building);
      if (m.leaving >= 0) {
        if (u.containedBy === null || ctx.tick - m.leaving >= LEAVE_TICKS) this.finish(ctx, m);
        continue;
      }
      if (ctx.refused(m.unit)) { this.shunned.push({ id: m.building, until: ctx.tick + COOLDOWN_TICKS }); this.quiet.push({ id: m.unit, until: ctx.tick + COOLDOWN_TICKS }); this.finish(ctx, m); continue; }
      if (b === undefined || !isAlive(b) || baseOwnerOf(b) !== (m.from ?? 0)) {
        if (b !== undefined && isAlive(b) && baseOwnerOf(b) === ai.player && u.containedBy === b.id) {
          m.leaving = ctx.tick;
          ctx.issue({ type: 'exit', player: ai.player, objects: [b.id], passenger: u.id });
        } else this.finish(ctx, m);
        continue;
      }
      const standing = u.containedBy === null && (u.slots.ai === undefined || u.slots.ai.isIdle());
      if (!standing) m.idle = -1;
      else if (m.idle < 0) m.idle = ctx.tick;
      const lost = ctx.tick - m.start >= MISSION_TICKS || (m.idle >= 0 && ctx.tick - m.idle >= IDLE_TICKS) || armed.some((e) => near(e.pos, b.pos, DANGER));
      if (lost) { this.shunned.push({ id: m.building, until: ctx.tick + COOLDOWN_TICKS }); this.finish(ctx, m); }
    }
  }

  /** The reach for a unit and whether it may leave its team now: null when it may not. */
  private reachOf(ctx: PassContext, u: ObjectView): number | null {
    const ai = ctx.ai;
    const team = ai.teams.teamOf(u.id);
    if (team === null) return FREE_REACH;
    if (ai.teams.membersOf(team).some((o) => o.id !== u.id && this.holds(o.id))) return null; // one claimer of a team at a time
    if (ai.teams.membersOf(team).some((o) => isEngaged(o))) return null;
    return ai.teams.isIdle(team) ? FREE_REACH : MARCH_REACH;
  }

  private start(ctx: PassContext): void {
    const ai = ctx.ai;
    let armed: ObjectView[] | null = null;
    let structures: ObjectView[] | null = null;
    for (const u of [...ai.tv.mine].sort((a, b) => a.id - b.id)) {
      const cfg = claimCfg(u);
      if (cfg === undefined || cfg.specialPower === null || (u.id + ctx.tick) % SCAN_TICKS !== 0) continue;
      if (!canPress(u) || isEngaged(u) || this.holds(u.id) || this.quiet.some((c) => c.id === u.id) || !readySlot(ai, u, cfg.specialPower)) continue;
      if (ai.doctrine.abilities.passes.some((p) => p !== this && p.holds(u.id))) continue; // another pass has the unit
      const reach = this.reachOf(ctx, u);
      if (reach === null) continue;
      const def = ai.w.content.specialPowers.get(cfg.specialPower);
      if (def === undefined) continue;
      armed ??= this.armedFoes(ctx);
      structures ??= [...ai.w.objects()].filter((o) => isStructure(o) && isAlive(o) && !isUnderConstruction(o) && this.claimable(ai, o)).sort((a, b) => a.id - b.id);
      let best: ObjectView | null = null;
      let bestCrew: ObjectView[] = [];
      let bestD = Number.POSITIVE_INFINITY;
      for (const s of structures) {
        const d = dist2(s.pos, u.pos);
        if (d > reach * reach || d >= bestD) continue;
        if (this.open.some((m) => m.building === s.id) || this.shunned.some((c) => c.id === s.id) || shieldHides(ai, s)) continue;
        if (armed.some((e) => near(e.pos, s.pos, DANGER)) || ai.w.queries.powerTargetVerdict(ai.player, u, def.id, s) !== null) continue;
        const crew = this.crewFor(ctx, u, s, def, reach);
        if (crew === null) continue;
        best = s;
        bestD = d;
        bestCrew = crew;
      }
      if (best === null) continue;
      for (const c of [u, ...bestCrew]) {
        this.open.push({ unit: c.id, building: best.id, start: ctx.tick, leaving: -1, idle: -1, from: baseOwnerOf(best) });
        ctx.issue(pressOf(ai, c, def, best));
      }
    }
  }

  /** A structure the pass may look at: nobody's, or an enemy's that is `capturable` (the sim's verdict, asked next, decides whether the button takes it; it takes no other structure of an enemy). */
  private claimable(ai: PassContext['ai'], o: ObjectView): boolean {
    const owner = baseOwnerOf(o);
    return owner === 0 || (owner !== ai.player && o.template.kinds.includes('capturable') && ai.w.relationship(ai.player, owner) === 'enemies');
  }

  /**
   * The other claimers sent with `u` at `s`: none when `s` will not shoot `u` long enough to matter (`capturersNeeded` is 1, as for every structure that has no gun); the nearest ready, free claimers
   * of the same power within `CREW_RADIUS` of `u` otherwise, as many as it says are needed together; null when there are too few, or when the shot has a blast (a crew dies together to it).
   */
  private crewFor(ctx: PassContext, u: ObjectView, s: ObjectView, def: SpecialPowerDef, reach: number): ObjectView[] | null {
    const ai = ctx.ai;
    const needed = capturersNeeded(ai, u, s);
    if (needed <= 1) return [];
    if (!Number.isFinite(needed)) return null;
    const mates: ObjectView[] = [];
    for (const m of ai.tv.mine) {
      const cfg = claimCfg(m);
      if (m.id === u.id || cfg === undefined || cfg.specialPower !== def.id || !near(m.pos, u.pos, CREW_RADIUS) || !canPress(m) || isEngaged(m) || this.holds(m.id) || this.quiet.some((c) => c.id === m.id)) continue;
      if (!readySlot(ai, m, def.id) || ai.doctrine.abilities.passes.some((p) => p !== this && p.holds(m.id)) || this.reachOf(ctx, m) === null || ai.w.queries.powerTargetVerdict(ai.player, m, def.id, s) !== null) continue;
      if (dist2(s.pos, m.pos) > reach * reach) continue;
      mates.push(m);
    }
    mates.sort((a, b) => dist2(a.pos, u.pos) - dist2(b.pos, u.pos) || a.id - b.id);
    return mates.length + 1 >= needed ? mates.slice(0, needed - 1) : null;
  }

  writeHash(h: HashWriter): void {
    if (this.open.length === 0 && this.quiet.length === 0 && this.shunned.length === 0) return;
    h.u32(this.open.length);
    for (const m of [...this.open].sort((a, b) => a.unit - b.unit)) { h.u32(m.unit); h.u32(m.building); h.i32(m.start); h.i32(m.leaving); h.i32(m.idle); h.u32(m.from ?? 0); }
    h.u32(this.quiet.length);
    for (const c of this.quiet) { h.u32(c.id); h.i32(c.until); }
    h.u32(this.shunned.length);
    for (const c of this.shunned) { h.u32(c.id); h.i32(c.until); }
  }
}
persistClasses(ClaimPass);
