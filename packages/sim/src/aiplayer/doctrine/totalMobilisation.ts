// Total Mobilisation as a surge (docs/plans/2050-generals-kiln-build.md, K14; the power is production/mobilise.ts): the Host capstone, for 45 seconds every Drill Yard, Hive and Forge Crawler makes free Levies.
//
// While the card is held and a module is ready, the AI presses when the free Levies would join something: a wave is gathering (a team of the AI's own has been built and waits in `teams.readyQueue` to be sent,
// its members worth at least `GATHER_VALUE` of build cost; a reinforcement is not a wave), or the base is attacked (armed enemy units worth at least `ATTACK_VALUE` of build cost stand within `ATTACK_RANGE` of one of its finished structures).
// It needs at least one finished producer that carries the `mobilise` marker, and it does not press while its own Mobilisation still runs. Ready and nothing else never presses it: the power is five
// minutes of reload. The power's reload is the only memory; the pass keeps no state, writes nothing to the hash, and saves nothing.
//
// Determinism: no random draw; objects in the order the world lists them; squared distances; the build costs are integers.

import type { Command, HashWriter, ObjectId, ObjectView, SpecialPowerDef } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import { costOf, dist2, hasComponent, isDisabled } from './kilnShared';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** Each module is looked at once in this many ticks, at its own offset. */
const SCAN_TICKS = 15;
/** An armed enemy this near a finished structure of the AI is at its base. */
export const ATTACK_RANGE = 600;
/** Enemy value (build cost) within range that makes the attack real. */
export const ATTACK_VALUE = 800;
/** Build cost of the members of a team waiting to be sent that makes it a wave worth feeding. */
export const GATHER_VALUE = 1500;

/** The Total Mobilisation powers of the content, in id order, read once per content (a module-level cache, never saved or hashed). */
// persist: cache - per content, derived from the rules only (the same content gives the same list), rebuilt on demand after a load
const mobiliseDefs = new WeakMap<object, readonly SpecialPowerDef[]>();
function mobiliseDefsOf(ai: AiPlayer): readonly SpecialPowerDef[] {
  const key = ai.w.content.specialPowers;
  let defs = mobiliseDefs.get(key);
  if (defs === undefined) {
    defs = [...key.values()].filter((d) => d.power === 'totalMobilisation').sort((a, b) => (a.id < b.id ? -1 : 1));
    mobiliseDefs.set(key, defs);
  }
  return defs;
}

const finished = (o: ObjectView): boolean => isAlive(o) && !isUnderConstruction(o);

/** True while the player's own Mobilisation runs. */
const running = (ai: AiPlayer): boolean => {
  const until = ai.w.players[ai.player]?.mobiliseUntil;
  return until !== undefined && ai.w.tick < until;
};

/** A team of the AI's own has been built and waits to be sent, its live members worth `GATHER_VALUE` or more. */
export function waveGathering(ai: AiPlayer): boolean {
  for (const q of ai.teams.readyQueue) {
    if (q.reinforcement || q.team === null) continue;
    let value = 0;
    for (const id of q.team.members) {
      const o = ai.tv.mineById.get(id);
      if (o !== undefined && finished(o)) value += costOf(ai, o);
    }
    if (value >= GATHER_VALUE) return true;
  }
  return false;
}

/** Armed enemy units worth `ATTACK_VALUE` or more stand near a finished structure of the AI. */
export function baseAttacked(ai: AiPlayer): boolean {
  const homes = ai.tv.mine.filter((o) => isStructure(o) && finished(o));
  if (homes.length === 0) return false;
  let value = 0;
  for (const e of ai.w.objects()) {
    if (e.owner === ai.player || e.owner === 0 || ai.w.relationship(ai.player, e.owner) !== 'enemies') continue;
    if (!finished(e) || !isUnit(e) || isStructure(e) || e.containedBy !== null || e.template.weaponSets === undefined || e.template.weaponSets.length === 0) continue;
    if (!homes.some((h) => dist2(h.pos, e.pos) <= ATTACK_RANGE * ATTACK_RANGE)) continue;
    value += costOf(ai, e);
    if (value >= ATTACK_VALUE) return true;
  }
  return false;
}

/** True when there is a producer to mobilise and a wave to feed or a base to hold, and the power is not already running. */
export function mobilisationWanted(ai: AiPlayer): boolean {
  if (running(ai)) return false;
  if (!ai.tv.mine.some((o) => finished(o) && !isDisabled(o) && hasComponent(o, 'mobilise'))) return false;
  return waveGathering(ai) || baseAttacked(ai);
}

/** The pass: see the file header. */
export class TotalMobilisationPass implements DoctrinePass {
  readonly name = 'totalMobilisation';

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const defs = mobiliseDefsOf(ai);
    if (defs.length === 0) return;
    const sciences = ai.w.players[ai.player]?.sciences;
    for (const def of defs) {
      if (def.requiredScience !== null && sciences?.has(def.requiredScience) !== true) continue; // the card is not held: a player could not press it
      const slots = [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id);
      for (const slot of slots) {
        const src = slot.object;
        if ((src.id + tick) % SCAN_TICKS !== 0 || !slot.isReady() || ctx.backedOff(src.id) || !isAlive(src) || isUnderConstruction(src) || src.containedBy !== null || isDisabled(src)) continue;
        if (!mobilisationWanted(ai)) return;
        const cmd: Command = { type: 'specialPower', player: ai.player, objects: [src.id], power: def.id };
        ctx.issue(cmd);
        ai.emit({ type: 'aiRule', player: ai.player, rule: 'totalMobilisation', source: src.id });
        return; // one press: the timer is the player's
      }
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
persistClasses(TotalMobilisationPass);
