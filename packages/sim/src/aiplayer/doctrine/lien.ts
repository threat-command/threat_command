// The Lien's drain as a target rule (docs/plans/2050-generals-null-build.md 1.7, slice N10; the sim side is upkeep/lienDrain.ts). The Lien's gun does no damage: each shot at an enemy structure moves
// power from that structure's owner to the Lien's owner for a few seconds. Left to itself a unit shoots what its acquisition finds first, so this pass picks the structure:
//   - a perceived enemy structure within the Lien's weapon range now, finished, of an owner whose grid makes power (the drain takes nothing from a side with none);
//   - not one with two or more enemy defences (other armed structures) covering it, within each defence's own ground range: the Lien would drain under their guns;
//   - of those, the one with the most power output (the template's `energy.production`, plus a negative `powerUpkeep` draw), then the nearest, then the lower id.
// A Lien that is in the army or idle (no other pass holds it) is ordered to attack it, and the pass holds the unit (no team order undoes it) while that structure stays the best choice. When none is
// in reach, the target dies, or it stops being the best, the mission ends and the unit goes back to its team. A mission longer than `MAX_TICKS` ends and the unit rests `REST_TICKS` before a new one.
// State (saved, hashed only while set): the open missions (unit, target, start) and the resting units (unit, until). No random draw; units and structures in ascending id, squared distances.

import type { HashWriter, ObjectId, ObjectView, Vec2 } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction } from '../objects';
import type { AiPlayer } from '../player';
import { shieldHides } from '../world';
import { SCAN_TICKS } from './abilities';
import { byId, canPress, dist2, hasComponent, victimIdOf } from './kilnShared';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { groundRangeOf } from './taps';
import { enemyObjects, perceives } from './threat';

/** Two or more defences over a structure and the pass leaves it alone. */
export const MAX_DEFENCES = 1;
/** A mission ends after this long (30 s) and the unit rests before the next. */
export const MAX_TICKS = 900;
export const REST_TICKS = 150;
/** Ranges at or above this are map-wide (a superweapon), not a defence's reach. */
const MAP_WIDE_RANGE = 5000;

interface Mission { unit: ObjectId; target: ObjectId; start: number }
interface Rest { unit: ObjectId; until: number }

/** The longest weapon range of the unit (its drain gun), whatever the gun may aim at (0: none). */
function reachOf(ai: AiPlayer, o: ObjectView): number {
  let r = 0;
  for (const set of o.template.weaponSets ?? []) {
    for (const w of set.weapons) {
      const def = ai.w.content.weapons?.get(w.ref);
      if (def !== undefined && def.range < MAP_WIDE_RANGE) r = Math.max(r, def.range);
    }
  }
  return r;
}

/** The power a structure supplies: the production of its template (`energy.production`: the Core, the Reactor, the Fusion Plant) plus any negative `powerUpkeep` draw (it supplies that much). */
export function outputOf(o: ObjectView): number {
  const c = o.template.components.find((x) => x.type === 'powerUpkeep') as unknown as { config?: { draw?: number } } | undefined;
  const draw = c?.config?.draw ?? 0;
  return o.template.energy.production + (draw < 0 ? -draw : 0);
}

/** How many of `defences` other than `s` cover `s` with their own ground range. */
function covering(ai: AiPlayer, defences: readonly ObjectView[], s: ObjectView): number {
  let n = 0;
  for (const d of defences) {
    if (d.id === s.id) continue;
    const r = groundRangeOf(ai, d);
    if (dist2(d.pos, s.pos) <= r * r) n++;
  }
  return n;
}

/** The structure the Lien at `at` with `reach` should drain, or null. */
export function lienTarget(ai: AiPlayer, at: Vec2, reach: number, structures: readonly ObjectView[], defences: readonly ObjectView[]): ObjectView | null {
  let best: ObjectView | null = null;
  let bestOut = -1;
  let bestD = Infinity;
  for (const s of structures) {
    const d = dist2(s.pos, at);
    if (d > reach * reach) continue;
    if ((ai.w.players[s.owner]?.energyProduction ?? 0) <= 0) continue;
    if (covering(ai, defences, s) > MAX_DEFENCES) continue;
    const out = outputOf(s);
    if (out > bestOut || (out === bestOut && d < bestD)) { best = s; bestOut = out; bestD = d; }
  }
  return best;
}

/** The pass: see the file header. */
export class LienPass implements DoctrinePass {
  readonly name = 'lien';
  private open: Mission[] = [];
  private rests: Rest[] = [];

  holds(id: ObjectId): boolean {
    return this.open.some((m) => m.unit === id);
  }

  missions(): readonly PassMission[] {
    return this.open.map((m) => ({ pass: this.name, unit: m.unit, start: m.start }));
  }

  private end(ctx: PassContext, m: Mission, rest: boolean): void {
    this.open = this.open.filter((x) => x !== m);
    if (rest) this.rests.push({ unit: m.unit, until: ctx.tick + REST_TICKS });
    const u = ctx.ai.tv.mineById.get(m.unit);
    if (u !== undefined && isAlive(u)) ctx.rejoin(u.id);
  }

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    this.rests = this.rests.filter((r) => r.until > tick);
    const liens = ai.tv.mine.filter((o) => isAlive(o) && !isUnderConstruction(o) && hasComponent(o, 'lienDrain')).sort(byId);
    for (const m of [...this.open]) if (!liens.some((u) => u.id === m.unit)) this.open = this.open.filter((x) => x !== m);
    if (liens.length === 0) return;
    let structures: ObjectView[] | null = null;
    let defences: ObjectView[] = [];
    for (const u of liens) {
      if ((u.id + tick) % SCAN_TICKS !== 0) continue;
      const mission = this.open.find((m) => m.unit === u.id);
      if (mission === undefined && (this.rests.some((r) => r.unit === u.id) || !canPress(u) || ai.doctrine.abilities.passes.some((p) => p !== this && p.holds(u.id)))) continue;
      if (mission !== undefined && tick - mission.start >= MAX_TICKS) { this.end(ctx, mission, true); continue; }
      const reach = reachOf(ai, u);
      if (reach <= 0) continue;
      if (structures === null) {
        const foes = enemyObjects(ai).filter((o) => isAlive(o) && !isUnderConstruction(o) && perceives(o) && !shieldHides(ai, o));
        structures = foes.filter((o) => isStructure(o));
        defences = structures.filter((o) => groundRangeOf(ai, o) > 0);
      }
      const best = lienTarget(ai, u.pos, reach, structures, defences);
      if (best === null) { if (mission !== undefined) this.end(ctx, mission, false); continue; }
      if (mission !== undefined && mission.target === best.id) continue;
      if (mission !== undefined) this.open = this.open.filter((x) => x !== mission);
      this.open.push({ unit: u.id, target: best.id, start: mission === undefined ? tick : mission.start });
      if (victimIdOf(u) !== best.id || mission !== undefined) ctx.issue({ type: 'attackObject', player: ai.player, objects: [u.id], target: best.id });
    }
  }

  writeHash(h: HashWriter): void {
    if (this.open.length === 0 && this.rests.length === 0) return;
    h.u32(this.open.length);
    for (const m of [...this.open].sort((a, b) => a.unit - b.unit)) { h.u32(m.unit); h.u32(m.target); h.i32(m.start); }
    h.u32(this.rests.length);
    for (const r of this.rests) { h.u32(r.unit); h.i32(r.until); }
  }
}

persistClasses(LienPass);
