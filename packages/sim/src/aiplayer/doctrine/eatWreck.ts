// The Magpie's Eat Wreck rule (Fray pass item 2; the power is scrap/eatWreck.ts, docs/components/eat-wreck.md). A doctrine pass (passes.ts), a mission, keyed on the `eatWreck` component and never
// on a unit:
//
//   start   a unit with the component that is free, whose power is ready and that is under `HURT` of its full health looks once in `SCAN_TICKS`, at its own offset, for the nearest wreck within
//           `RANGE` of it that the sim's own verdict accepts (visible, still holding scrap, not on a hitch). It is left alone while the unit is shooting at something that can shoot back and is
//           above `PRESS_ON` of its full health: a hurt tank in a fight it is winning keeps fighting. Ties go to the lower id. The unit presses on the wreck; the sim drives it there and works.
//   hold    the unit takes no order of its team (`holds`) while the mission is open: any other order would cancel the eating.
//   end     when the component is no longer busy (eaten, or cancelled), a refused press, or `MISSION_TICKS`; the unit then goes back to its team's order (`ctx.rejoin`). A refused press keeps
//           the unit from a mission for `COOLDOWN_TICKS`.
//
// State (saved with the doctrine, hashed only while a mission or a cooldown is open): the missions and the cooldowns. No random draw; scans in ascending id, squared distances.

import type { HashWriter, ObjectId, ObjectView } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import type { EatWreckConfig } from '@threat-command/packs/sim';
import { isAlive, silenceBlocksPower } from '../objects';
import { capabilityOf } from './capability';
import { byId, canPress, dist2, fitsTarget, near, pressOf, readySlot, victimIdOf } from './kilnShared';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** A usable wreck is looked for within this distance of the unit (world units). */
export const RANGE = 150;
/** A unit under this share of its full health wants to eat. */
export const HURT = 0.6;
/** A unit above this share of its full health that is shooting at something that can shoot back keeps shooting. */
export const PRESS_ON = 0.25;
/** A mission that has lasted this long is dropped (the walk, the work and slack: 30 s). */
export const MISSION_TICKS = 900;
/** Ticks the sim has to take the press before a component that is not busy is read as finished. */
export const PRESS_GRACE = 4;
/** A unit whose press was refused is given no mission for this long (10 s). */
export const COOLDOWN_TICKS = 300;
const SCAN_TICKS = 15;

interface Mission { unit: ObjectId; wreck: ObjectId; start: number }
interface Cooldown { unit: ObjectId; until: number }

const eatCfg = (o: ObjectView): EatWreckConfig | undefined => (o.template.components.find((c) => c.type === 'eatWreck') as unknown as { config?: EatWreckConfig } | undefined)?.config;
const eating = (o: ObjectView): boolean => (o.components.find((c) => c.type === 'eatWreck') as unknown as { busy?(): boolean } | undefined)?.busy?.() === true;
const isWreck = (o: ObjectView): boolean => o.components.some((c) => c.type === 'wreck');
const share = (o: ObjectView): number => {
  const b = o.slots.body;
  return b === undefined || !(b.maxHealth > 0) ? 1 : b.health / b.maxHealth;
};

export class EatWreckPass implements DoctrinePass {
  readonly name = 'eatWreck';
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
      if (ctx.refused(m.unit)) { this.end(ctx, m, true); continue; }
      if (ctx.tick - m.start >= MISSION_TICKS || (ctx.tick - m.start >= PRESS_GRACE && !eating(u))) this.end(ctx, m, false);
    }
  }

  private start(ctx: PassContext): void {
    const ai = ctx.ai;
    let wrecks: ObjectView[] | null = null;
    const taken = new Set(this.open.map((m) => m.wreck));
    for (const u of [...ai.tv.mine].sort(byId)) {
      const cfg = eatCfg(u);
      if (cfg === undefined || cfg.specialPower === null || (u.id + ctx.tick) % SCAN_TICKS !== 0 || silenceBlocksPower(u, cfg.specialPower)) continue;
      if (!canPress(u) || this.holds(u.id) || this.cooldowns.some((c) => c.unit === u.id) || eating(u) || share(u) >= HURT || !readySlot(ai, u, cfg.specialPower)) continue;
      if (ai.doctrine.abilities.passes.some((p) => p !== this && p.holds(u.id))) continue; // another pass has the unit
      if (share(u) > PRESS_ON) {
        const vid = victimIdOf(u);
        const victim = vid === null ? undefined : ai.w.get(vid);
        if (victim !== undefined && isAlive(victim) && capabilityOf(victim.template, ai.w.content).weapons.length > 0) continue; // a fight it is not losing yet
      }
      const def = ai.w.content.specialPowers.get(cfg.specialPower);
      if (def === undefined) continue;
      wrecks ??= [...ai.w.objects()].filter((o) => isAlive(o) && isWreck(o)).sort(byId);
      let best: ObjectView | null = null;
      let bestD = Number.POSITIVE_INFINITY;
      for (const w of wrecks) {
        if (taken.has(w.id) || !near(w.pos, u.pos, RANGE)) continue;
        const d = dist2(w.pos, u.pos);
        if (d >= bestD || !fitsTarget(ai, u, def, w)) continue;
        best = w;
        bestD = d;
      }
      if (best === null) continue;
      taken.add(best.id);
      this.open.push({ unit: u.id, wreck: best.id, start: ctx.tick });
      ctx.issue(pressOf(ai, u, def, best));
    }
  }

  writeHash(h: HashWriter): void {
    if (this.open.length === 0 && this.cooldowns.length === 0) return;
    h.u32(this.open.length);
    for (const m of [...this.open].sort((a, b) => a.unit - b.unit)) { h.u32(m.unit); h.u32(m.wreck); h.i32(m.start); }
    h.u32(this.cooldowns.length);
    for (const c of this.cooldowns) { h.u32(c.unit); h.i32(c.until); }
  }
}
persistClasses(EatWreckPass);
