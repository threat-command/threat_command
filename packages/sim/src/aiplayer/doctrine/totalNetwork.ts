// Total Network as an attack (docs/plans/2050-ai-roster-d2.md, A1c; the power is docs/components/total-network.md): the Netrunner capstone, for 30 seconds every unit of the player counts as linked to the Mesh.
//
// While the card is held and a module is ready, the AI looks for an army fighting outside the Mesh: the wave `waveOf` (relayDrop.ts) finds, armed own units within 250 of each other, none of which carries the
// Mesh range now, with one of them engaged. It presses when that wave is at least `NETWORK_UNITS` strong and worth at least `NETWORK_VALUE` of build cost, so a skirmish of three units, or an army standing
// inside its Mesh, never spends the power: it is not fired on cooldown. The power's own reload (4 minutes) is the only memory; the pass keeps no state, writes nothing to the hash and saves nothing.
//
// Determinism: no random draw; the wave is the relay rule's (ascending ids, squared distances); the build costs are integers.

import type { Command, HashWriter, ObjectId, SpecialPowerDef } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction } from '../objects';
import { isDisabled } from './kilnShared';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { waveOf } from './relayDrop';

/** Each module is looked at once in this many ticks, at its own offset. */
const SCAN_TICKS = 15;
/** The fewest units of the wave outside the Mesh that make the power worth its reload. */
export const NETWORK_UNITS = 5;
/** The wave's build cost that makes it an army of real size. */
export const NETWORK_VALUE = 3000;

/** The Total Network powers of the content, in id order, read once per content (a module-level cache, never saved or hashed). */
// persist: cache - per content, derived from the rules only (the same content gives the same list), rebuilt on demand after a load
const networkDefs = new WeakMap<object, readonly SpecialPowerDef[]>();
function networkDefsOf(ai: AiPlayer): readonly SpecialPowerDef[] {
  const key = ai.w.content.specialPowers;
  let defs = networkDefs.get(key);
  if (defs === undefined) {
    defs = [...key.values()].filter((d) => d.power === 'totalNetwork').sort((a, b) => (a.id < b.id ? -1 : 1));
    networkDefs.set(key, defs);
  }
  return defs;
}

/** True when an army of real size is fighting outside the Mesh. */
export function totalNetworkWanted(ai: AiPlayer): boolean {
  const wave = waveOf(ai);
  if (wave === null || wave.units.length < NETWORK_UNITS) return false;
  let value = 0;
  for (const u of wave.units) value += ai.w.queries.calcCostToBuild(u.owner, u.template);
  return value >= NETWORK_VALUE;
}

/** The pass: see the file header. */
export class TotalNetworkPass implements DoctrinePass {
  readonly name = 'totalNetwork';

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const defs = networkDefsOf(ai);
    if (defs.length === 0) return;
    const sciences = ai.w.players[ai.player]?.sciences;
    for (const def of defs) {
      if (def.requiredScience !== null && sciences?.has(def.requiredScience) !== true) continue; // the card is not held: a player could not press it
      const slots = [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id);
      for (const slot of slots) {
        const src = slot.object;
        if ((src.id + tick) % SCAN_TICKS !== 0 || !slot.isReady() || ctx.backedOff(src.id) || !isAlive(src) || isUnderConstruction(src) || src.containedBy !== null || isDisabled(src)) continue;
        if (!totalNetworkWanted(ai)) return;
        const cmd: Command = { type: 'specialPower', player: ai.player, objects: [src.id], power: def.id };
        ctx.issue(cmd);
        ai.emit({ type: 'aiRule', player: ai.player, rule: 'totalNetwork', source: src.id });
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
persistClasses(TotalNetworkPass);
