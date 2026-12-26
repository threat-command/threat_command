// The Kiln's Conscription rule (FI-7 K2, docs/plans/2050-fi7-powers.md section 4; the power is a `power.spawn` that makes two Levy batches beside an own Drill Yard or Hive).
// The power's own verdict (`powerTargetVerdict`: an own, finished Drill Yard or Hive) picks the candidates, so the rule never names a structure. Two cases press it:
//   defence   enemy units worth at least `MIN_ENEMY_VALUE` stand within `HOME_REACH` of an own structure: the candidate nearest to the middle of those units gets the Levies;
//   forward   no such threat, but a forward Hive (a unit, not a structure) has at least `MIN_ENGAGED` own engaged units within `ENGAGED_RADIUS` of it, itself included: the Levies join that fight.
// A pass of the seam (passes.ts): it keeps no state, so it writes nothing to the hash, reserves no unit and draws no random number. Scans run in ascending object id, distances are squared, ties go
// to the lower id.
import type { ObjectView, SpecialPowerDef } from '../../contracts';
import type { HashWriter } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import { shieldHides } from '../world';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { SCAN_TICKS } from './abilities';
import { perceives } from './threat';

/** The power's mechanic (`token` of the template in tools/content/archetypes/abilities.json). */
const POWER = 'conscription';
/** Enemy units worth at least this much (their build cost) near the AI's structures are a threat worth the Levies. */
export const MIN_ENEMY_VALUE = 800;
/** An enemy unit counts as near when it is within this distance of one of the AI's own structures. */
export const HOME_REACH = 700;
/** A forward Hive's team is engaged when this many own units (the Hive included) are in a fight within `ENGAGED_RADIUS` of it. */
export const MIN_ENGAGED = 3;
export const ENGAGED_RADIUS = 300;

const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const isDisabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;
const byId = (a: { id: number }, b: { id: number }): number => a.id - b.id;

const engaged = (u: ObjectView): boolean => {
  const brain = u.slots.ai;
  return brain !== undefined && (brain.engagedVictim !== undefined ? brain.engagedVictim() : (brain.currentVictim?.() ?? null)) != null;
};

/** The own object the Levies go to, or null: the candidates are the sim's own targets of the power. */
function chooseTarget(ctx: PassContext, host: ObjectView, def: SpecialPowerDef): ObjectView | null {
  const ai = ctx.ai;
  const mine = [...ai.tv.mine].sort(byId);
  const candidates = mine.filter((o) => isAlive(o) && !isUnderConstruction(o) && ai.w.queries.powerTargetVerdict(ai.player, host, def.id, o) === null);
  if (candidates.length === 0) return null;
  const structures = mine.filter((o) => isStructure(o) && isAlive(o) && !isUnderConstruction(o));

  // defence: the enemy's value near home
  let value = 0;
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (const o of [...ai.w.objects()].sort(byId)) {
    if (o.owner === ai.player || o.owner === 0 || !isUnit(o) || !perceives(o) || ai.w.relationship(ai.player, o.owner) !== 'enemies' || shieldHides(ai, o)) continue;
    if (!structures.some((s) => dist2(s.pos, o.pos) <= HOME_REACH * HOME_REACH)) continue;
    value += ai.w.queries.calcCostToBuild(o.owner, o.template);
    n++;
    sx += o.pos.x;
    sy += o.pos.y;
  }
  if (value >= MIN_ENEMY_VALUE && n > 0) {
    const at = { x: sx / n, y: sy / n };
    let best: ObjectView | null = null;
    let bestD = Infinity;
    for (const c of candidates) {
      const d = dist2(c.pos, at);
      if (d < bestD) { best = c; bestD = d; }
    }
    return best;
  }

  // forward: a Hive whose fight is on
  const fighters = mine.filter((u) => isUnit(u) && isAlive(u) && !isUnderConstruction(u) && u.containedBy === null && engaged(u));
  for (const c of candidates) {
    if (!isUnit(c)) continue;
    if (fighters.filter((u) => dist2(u.pos, c.pos) <= ENGAGED_RADIUS * ENGAGED_RADIUS).length >= MIN_ENGAGED) return c;
  }
  return null;
}

export class ConscriptionPass implements DoctrinePass {
  readonly name = 'conscription';

  update(ctx: PassContext): void {
    const ai = ctx.ai;
    const defs: SpecialPowerDef[] = [...ai.w.content.specialPowers.values()].filter((d) => d.power === POWER).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const def of defs) {
      if (def.requiredScience !== null && ai.w.players[ai.player]?.sciences.has(def.requiredScience) !== true) continue;
      const slots = [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id);
      for (const slot of slots) {
        const host = slot.object;
        if ((host.id + ctx.tick) % SCAN_TICKS !== 0 || !slot.isReady() || ctx.backedOff(host.id)) continue;
        if (!isAlive(host) || isUnderConstruction(host) || host.containedBy !== null || isDisabled(host)) continue;
        const target = chooseTarget(ctx, host, def);
        if (target !== null) {
          ctx.issue({ type: 'specialPower', player: ai.player, objects: [host.id], power: def.id, target: target.id });
          return;
        }
      }
    }
  }

  writeHash(_h: HashWriter): void {}
  holds(): boolean { return false; }
  missions(): readonly PassMission[] { return []; }
}

persistClasses(ConscriptionPass);
