// Stand Fast as a defence (docs/plans/2050-ai-roster-d2.md, A1b; the power is docs/components/stand-fast.md): the Hardlight capstone, every hard-light wall and every Canopy dome of the player at twice its health for 30 seconds.
//
// While the card is held and a module is ready, the AI looks at its own finished objects that carry the `standFast` marker (the walls of Hardline and the Projector, the Canopy), in ascending id order. One of them is
// under real attack when it is hurt (a wall under `WALL_HURT` of its health, a dome under `DOME_HURT` of its charge) and enemy units worth at least `ATTACK_VALUE` of build cost stand within `ATTACK_RANGE` of it. The press
// waits for that and for nothing else: the power is five minutes of reload, so it is not fired on cooldown, against an enemy that has not reached the defence, or for a wall that nobody is shooting.
// The power's own reload is the only memory: the pass keeps no state, writes nothing to the hash, and saves nothing.
//
// Determinism: no random draw; objects in ascending id order; squared distances; the build costs are integers.

import type { Command, HashWriter, ObjectId, ObjectView, SimObject, SpecialPowerDef } from '../../contracts';
import { domeViewOf } from '../../combat/dome';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import { isDisabled } from './kilnShared';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** Each module is looked at once in this many ticks, at its own offset. */
const SCAN_TICKS = 15;
/** A hard-light wall under this share of its health is under attack when the enemy stands by it. */
export const WALL_HURT = 0.7;
/** A Canopy dome under this share of its charge is under attack when the enemy stands by it. */
export const DOME_HURT = 0.6;
/** How far from the wall or dome an enemy unit counts. */
export const ATTACK_RANGE = 450;
/** Enemy value (build cost) within range that makes the attack real. */
export const ATTACK_VALUE = 1000;

/** The Stand Fast powers of the content, in id order, read once per content (a module-level cache, never saved or hashed). */
// persist: cache - per content, derived from the rules only (the same content gives the same list), rebuilt on demand after a load
const standDefs = new WeakMap<object, readonly SpecialPowerDef[]>();
function standDefsOf(ai: AiPlayer): readonly SpecialPowerDef[] {
  const key = ai.w.content.specialPowers;
  let defs = standDefs.get(key);
  if (defs === undefined) {
    defs = [...key.values()].filter((d) => d.power === 'standFast').sort((a, b) => (a.id < b.id ? -1 : 1));
    standDefs.set(key, defs);
  }
  return defs;
}

const marked = (o: ObjectView): boolean => o.components.some((c) => c.type === 'standFast');

/** How hurt a marked object is, against the share it must stay above: a dome by its charge, a wall by its health. */
function hurt(o: ObjectView): boolean {
  const dome = domeViewOf(o as unknown as SimObject);
  if (dome !== null) return dome.charge < DOME_HURT;
  const b = o.slots.body as { health: number; maxHealth: number } | undefined;
  return b !== undefined && b.maxHealth > 0 && b.health < b.maxHealth * WALL_HURT;
}

/** The enemy units that are alive and out of a container, in the order the world lists them. */
function enemyUnits(ai: AiPlayer): ObjectView[] {
  const out: ObjectView[] = [];
  for (const o of ai.w.objects()) {
    if (o.owner === ai.player || o.owner === 0 || ai.w.relationship(ai.player, o.owner) !== 'enemies') continue;
    if (!isAlive(o) || isUnderConstruction(o) || !isUnit(o) || isStructure(o) || o.containedBy !== null) continue;
    out.push(o);
  }
  return out;
}

/** True when a hurt wall or dome of the AI has enemy units worth `ATTACK_VALUE` within `ATTACK_RANGE` of it. */
export function standFastWanted(ai: AiPlayer): boolean {
  const walls = ai.tv.mine.filter((o) => isAlive(o) && !isUnderConstruction(o) && marked(o) && hurt(o)).sort((a, b) => a.id - b.id);
  if (walls.length === 0) return false;
  const foes = enemyUnits(ai);
  if (foes.length === 0) return false;
  for (const w of walls) {
    let value = 0;
    for (const e of foes) {
      const dx = w.pos.x - e.pos.x;
      const dy = w.pos.y - e.pos.y;
      if (dx * dx + dy * dy > ATTACK_RANGE * ATTACK_RANGE) continue;
      value += ai.w.queries.calcCostToBuild(e.owner, e.template);
      if (value >= ATTACK_VALUE) return true;
    }
  }
  return false;
}

/** The pass: see the file header. */
export class StandFastPass implements DoctrinePass {
  readonly name = 'standFast';

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const defs = standDefsOf(ai);
    if (defs.length === 0) return;
    const sciences = ai.w.players[ai.player]?.sciences;
    for (const def of defs) {
      if (def.requiredScience !== null && sciences?.has(def.requiredScience) !== true) continue; // the card is not held: a player could not press it
      const slots = [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id);
      for (const slot of slots) {
        const src = slot.object;
        if ((src.id + tick) % SCAN_TICKS !== 0 || !slot.isReady() || ctx.backedOff(src.id) || !isAlive(src) || isUnderConstruction(src) || src.containedBy !== null || isDisabled(src)) continue;
        if (!standFastWanted(ai)) continue;
        const cmd: Command = { type: 'specialPower', player: ai.player, objects: [src.id], power: def.id };
        ctx.issue(cmd);
        ai.emit({ type: 'aiRule', player: ai.player, rule: 'standFast', source: src.id });
        return; // one press: the timer is the player's, every module shares the reload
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
persistClasses(StandFastPass);
