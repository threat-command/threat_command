// The Sling's bunker-buster rule (Buzz item 0mt0teze0wp2; docs/components/scrap.md "scrap as ammunition"). A doctrine pass (passes.ts), a short mission, keyed on the engine mechanic and never on a unit:
// a unit whose weapon has a bunker-buster (`bunkerBusterOf`).
//
// Why: the buster replaces the ordinary shell only when the shot's victim is a non-wreck structure and the owner holds the buster's price. A team's hunt or attack-move gives the unit no victim of
// its own: it auto-acquires, and auto-acquire takes a unit before a building, so with enemy units about the Sling never shoots a structure and the scrap sits unspent (21 aiFray matches, 23 Slings, 0 busters).
//
//   start   a free unit, alive and finished, with the buster's price in hand, looks once in `SCAN_TICKS` at its own offset for the nearest visible enemy structure within the weapon's range (a wreck,
//           an object under construction, or an immortal body is not one). The unit is ordered to attack that structure itself (`attackObject`: the order holds its victim, and the
//           unit walks into range, outside the weapon's minimum range, as any attack order does).
//   hold    the unit takes no order of its team (`holds`) while the mission is open.
//   end     when the structure is gone or no longer visible, when the owner cannot pay the buster, when `MAX_TICKS` have passed, or when the sim refuses the order (the unit then waits `COOLDOWN_TICKS`).
//           The unit goes back to its team's order (`ctx.rejoin`), so a wave is not dissolved.
//
// State (saved with the doctrine, hashed only while a mission or a cooldown is open): the missions and the cooldowns. No random draw; scans in ascending id, squared distances.

import type { HashWriter, ObjectId, ObjectView, WeaponDef } from '../../contracts';
import { bunkerBusterOf, scrapPerShotOf } from '../../combat/data';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import { canPress, dist2, isDisabled } from './kilnShared';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { enemyObjects, perceives } from './threat';

/** A unit looks for a structure once in this many ticks (at its own offset). */
export const SCAN_TICKS = 15;
/** A structure is taken from this far beyond the buster's range: the order walks the unit in (world units). */
export const APPROACH = 300;
/** A mission still open after this many ticks (30 s) is closed: the structure is out of reach, or the unit is held up. */
export const MAX_TICKS = 900;
/** A unit whose order was refused is given no mission for this long (10 s). */
export const COOLDOWN_TICKS = 300;

interface Mission { unit: ObjectId; target: ObjectId; start: number }
interface Cooldown { unit: ObjectId; until: number }

/** The unit's bunker-buster and its range, from the weapons of its default set, or null for a unit without one. */
function busterOf(ai: AiPlayer, u: ObjectView): { buster: WeaponDef; price: number } | null {
  const sets = u.template.weaponSets ?? [];
  const set = sets.find((s) => s.key === '') ?? sets[0];
  for (const w of set?.weapons ?? []) {
    const def = ai.w.content.weapons?.get(w.ref);
    const id = def === undefined ? null : bunkerBusterOf(def);
    const buster = id === null ? undefined : ai.w.content.weapons?.get(id);
    const price = buster === undefined ? 0 : scrapPerShotOf(buster);
    if (buster !== undefined && price > 0) return { buster, price };
  }
  return null;
}

/** Whether the structure is one the buster is for: finished, alive, not a wreck, and not one the sim keeps untouchable. */
const fitsBuster = (b: ObjectView): boolean =>
  isStructure(b) && perceives(b) && !isUnderConstruction(b) && b.containedBy === null && !b.template.kinds.includes('wreck') &&
  !b.template.components.some((c) => c.type === 'body.immortal');

export class SlingBusterPass implements DoctrinePass {
  readonly name = 'slingBuster';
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

  private end(ctx: PassContext, m: Mission, refused: boolean): void {
    this.open = this.open.filter((x) => x !== m);
    if (refused) this.cooldowns.push({ unit: m.unit, until: ctx.tick + COOLDOWN_TICKS });
    const u = ctx.ai.tv.mineById.get(m.unit);
    if (u !== undefined && isAlive(u)) ctx.rejoin(u.id);
  }

  private advance(ctx: PassContext): void {
    const ai = ctx.ai;
    const scrap = ai.w.players[ai.player]?.scrap ?? 0;
    for (const m of [...this.open].sort((a, b) => a.unit - b.unit)) {
      const u = ai.tv.mineById.get(m.unit);
      if (u === undefined || !isAlive(u)) { this.open = this.open.filter((x) => x !== m); continue; }
      if (ctx.refused(m.unit)) { this.end(ctx, m, true); continue; }
      const target = ai.w.get(m.target);
      const gun = busterOf(ai, u);
      if (target === undefined || !fitsBuster(target) || ai.w.vision.sightOf(ai.player, target) !== 'visible' || gun === null || scrap < gun.price ||
          ctx.tick - m.start >= MAX_TICKS) this.end(ctx, m, false);
    }
  }

  private start(ctx: PassContext): void {
    const ai = ctx.ai;
    const scrap = ai.w.players[ai.player]?.scrap ?? 0;
    if (scrap <= 0) return;
    let foes: ObjectView[] | null = null;
    for (const u of [...ai.tv.mine].sort((a, b) => a.id - b.id)) {
      if ((u.id + ctx.tick) % SCAN_TICKS !== 0 || !isUnit(u) || !canPress(u) || isDisabled(u) || u.layer !== 'ground') continue;
      if (this.holds(u.id) || this.cooldowns.some((c) => c.unit === u.id)) continue;
      const gun = busterOf(ai, u);
      if (gun === null || scrap < gun.price) continue;
      if (ai.doctrine.abilities.passes.some((p) => p !== this && p.holds(u.id))) continue; // another pass has the unit
      foes ??= enemyObjects(ai).filter((o) => isStructure(o) && fitsBuster(o) && ai.w.vision.sightOf(ai.player, o) === 'visible').sort((a, b) => a.id - b.id);
      const reach = (gun.buster.range + APPROACH) * (gun.buster.range + APPROACH);
      let best: ObjectView | null = null;
      let bestD = Infinity;
      for (const o of foes) {
        const d = dist2(o.pos, u.pos);
        if (d <= reach && d < bestD) { best = o; bestD = d; }
      }
      if (best === null) continue;
      this.open.push({ unit: u.id, target: best.id, start: ctx.tick });
      ctx.issue({ type: 'attackObject', player: ai.player, objects: [u.id], target: best.id });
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
persistClasses(SlingBusterPass);
