// Unbroken as a last stand (docs/plans/2050-generals-kiln-build.md, K14; the power is combat/unbroken.ts): the Ironclad capstone, for 20 seconds the player's vehicles cannot drop below 1 health.
//
// While the card is held and a module is ready, the AI looks at its own vehicles that carry the `unbroken` marker. The press waits for a fight that is going badly: own marked vehicles under `HURT_SHARE` of their
// health, each in a fight (it has a victim, or an armed enemy stands within `FIGHT_RANGE` of it), worth at least `UNBROKEN_VALUE` of build cost together. A healthy army, an idle hurt one, or a power that
// is ready and nothing more never presses it: the power is five minutes of reload. It does not press while the player's own Unbroken still runs. The power's reload is the only memory; the pass keeps
// no state, writes nothing to the hash, and saves nothing.
//
// Determinism: no random draw; objects in the order the world lists them; squared distances; the build costs are integers.

import type { Command, HashWriter, ObjectId, ObjectView, SpecialPowerDef } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import { costOf, dist2, hasComponent, isDisabled, isEngaged } from './kilnShared';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** Each module is looked at once in this many ticks, at its own offset. */
const SCAN_TICKS = 15;
/** A vehicle under this share of its health is in danger. */
export const HURT_SHARE = 0.5;
/** Build cost of the endangered vehicles in a fight that makes the press worth its reload. */
export const UNBROKEN_VALUE = 3000;
/** An armed enemy within this range of a vehicle makes it part of a fight even when it has no victim yet. */
export const FIGHT_RANGE = 500;

/** The Unbroken powers of the content, in id order, read once per content (a module-level cache, never saved or hashed). */
// persist: cache - per content, derived from the rules only (the same content gives the same list), rebuilt on demand after a load
const unbrokenDefs = new WeakMap<object, readonly SpecialPowerDef[]>();
function unbrokenDefsOf(ai: AiPlayer): readonly SpecialPowerDef[] {
  const key = ai.w.content.specialPowers;
  let defs = unbrokenDefs.get(key);
  if (defs === undefined) {
    defs = [...key.values()].filter((d) => d.power === 'unbroken').sort((a, b) => (a.id < b.id ? -1 : 1));
    unbrokenDefs.set(key, defs);
  }
  return defs;
}

/** The armed enemy units that are alive and out of a container, in the order the world lists them. */
function armedFoes(ai: AiPlayer): ObjectView[] {
  const out: ObjectView[] = [];
  for (const o of ai.w.objects()) {
    if (o.owner === ai.player || o.owner === 0 || ai.w.relationship(ai.player, o.owner) !== 'enemies') continue;
    if (!isAlive(o) || isUnderConstruction(o) || o.containedBy !== null || o.template.weaponSets === undefined || o.template.weaponSets.length === 0) continue;
    out.push(o);
  }
  return out;
}

/** True while the player's own Unbroken runs (`PlayerState.unbrokenUntil` is the first tick it is over). */
const running = (ai: AiPlayer): boolean => {
  const until = ai.w.players[ai.player]?.unbrokenUntil;
  return until !== undefined && ai.w.tick < until;
};

/** The build cost of the own marked vehicles under `HURT_SHARE` of their health that are in a fight. */
export function endangeredValue(ai: AiPlayer): number {
  const hurt = ai.tv.mine.filter((o) => {
    if (!isUnit(o) || isStructure(o) || !isAlive(o) || isUnderConstruction(o) || o.containedBy !== null || !hasComponent(o, 'unbroken')) return false;
    const b = o.slots.body as { health: number; maxHealth: number } | undefined;
    return b !== undefined && b.maxHealth > 0 && b.health < b.maxHealth * HURT_SHARE;
  });
  if (hurt.length === 0) return 0;
  const foes = armedFoes(ai);
  let value = 0;
  for (const v of hurt) {
    const inFight = isEngaged(v) || foes.some((e) => dist2(e.pos, v.pos) <= FIGHT_RANGE * FIGHT_RANGE);
    if (inFight) value += costOf(ai, v);
  }
  return value;
}

/** True when own vehicles worth `UNBROKEN_VALUE` are under half health in a fight and the power is not already running. */
export function unbrokenWanted(ai: AiPlayer): boolean {
  if (running(ai)) return false;
  return endangeredValue(ai) >= UNBROKEN_VALUE;
}

/** The pass: see the file header. */
export class UnbrokenPass implements DoctrinePass {
  readonly name = 'unbroken';

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const defs = unbrokenDefsOf(ai);
    if (defs.length === 0) return;
    const sciences = ai.w.players[ai.player]?.sciences;
    for (const def of defs) {
      if (def.requiredScience !== null && sciences?.has(def.requiredScience) !== true) continue; // the card is not held: a player could not press it
      const slots = [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id);
      for (const slot of slots) {
        const src = slot.object;
        if ((src.id + tick) % SCAN_TICKS !== 0 || !slot.isReady() || ctx.backedOff(src.id) || !isAlive(src) || isUnderConstruction(src) || src.containedBy !== null || isDisabled(src)) continue;
        if (!unbrokenWanted(ai)) return;
        const cmd: Command = { type: 'specialPower', player: ai.player, objects: [src.id], power: def.id };
        ctx.issue(cmd);
        ai.emit({ type: 'aiRule', player: ai.player, rule: 'unbroken', source: src.id });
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
persistClasses(UnbrokenPass);
