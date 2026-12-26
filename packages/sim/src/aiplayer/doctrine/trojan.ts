// The Trojan's Detonate rule (docs/plans/fi-6c-ai.md, R7; a doctrine pass, docs/components/ai-doctrine-passes.md). A unit whose death weapon is armed from the start (a `death.fireWeapon`
// component with `startsActive`) and whose command set has a primary-slot `fireWeapon` button blows itself up on purpose when it is worth it: the enemy value within `BLAST` that the blast
// can still disable (not already disabled, not in a Faraday field) is at least `MIN_ENEMY` and at least 1.5 times the own value within `BLAST` (the unit itself left out). The blast
// disables its own side too, which is what the own value prices.
//
// Determinism: reads the world only, scans own units in id order at `(id + tick) % SCAN_TICKS`, integer and squared-distance arithmetic, no random draw. State: the tick before which a
// unit that was given the order (or refused it) is not asked again; saved with the doctrine (persistClasses) and hashed only while it holds an entry.

import type { BitWords, Command, HashWriter, ObjectId, ObjectView } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { hasStatus } from '../../core/status';
import { isAlive, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** A unit is checked once in this many ticks, at the offset of its id (the same cadence as `Abilities`; not imported from it, which lists the passes). */
const SCAN_TICKS = 15;
/** The blast's reach: the pulse the Trojan's death leaves disables everything within this distance. */
const BLAST = 120;
/** Enemy value (credits) below which no blast is worth the unit. */
const MIN_ENEMY = 1000;
/** After an order the unit is not asked again for this long (the blast kills it; an order that did not is retried after this). */
const ORDER_HOLD_TICKS = 60;
/** After the sim refuses the order the unit is not asked again for this long. */
const REFUSED_HOLD_TICKS = 300;

const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const isDisabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;
const costOf = (ai: AiPlayer, o: ObjectView): number => ai.w.queries.calcCostToBuild(o.owner, o.template);

/** Whether the unit blows itself on a button press: an armed death weapon and a primary `fireWeapon` button of its command set that the sim says is active now. */
function detonates(ai: AiPlayer, u: ObjectView): boolean {
  if (!u.template.components.some((c) => c.type === 'death.fireWeapon' && (c.config as { startsActive?: boolean } | null)?.startsActive === true)) return false;
  const set = u.commandSet === null ? undefined : ai.w.content.commandSets.get(u.commandSet);
  if (set === undefined) return false;
  for (const s of set.slots) {
    const cmd = ai.w.content.commands.get(s.command);
    if (cmd !== undefined && cmd.action === 'fireWeapon' && cmd.weaponSlot === 'primary') return ai.w.queries.buttonStatus(u, cmd).state === 'active';
  }
  return false;
}

/** The enemy and own value the blast of `u` would meet (see the file header). */
function blastValues(ai: AiPlayer, u: ObjectView): { enemy: number; own: number } {
  let enemy = 0;
  let own = 0;
  for (const o of ai.w.objects()) {
    if (o.id === u.id || !isAlive(o) || isUnderConstruction(o) || o.containedBy !== null || o.owner === 0 || dist2(o.pos, u.pos) > BLAST * BLAST) continue;
    if (o.owner === ai.player) own += costOf(ai, o);
    else if (ai.w.relationship(ai.player, o.owner) === 'enemies' && !isDisabled(o) && !hasStatus(o.status as unknown as BitWords, 'faraday')) enemy += costOf(ai, o);
  }
  return { enemy, own };
}

export class TrojanDetonate implements DoctrinePass {
  readonly name = 'trojan';
  /** Unit id to the tick before which it is not asked again. */
  readonly holdUntil = new Map<ObjectId, number>();

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    for (const id of [...this.holdUntil.keys()]) {
      const u = ai.tv.mineById.get(id);
      if (u === undefined || !isAlive(u)) this.holdUntil.delete(id);
      else if (ctx.refused(id)) this.holdUntil.set(id, tick + REFUSED_HOLD_TICKS);
    }
    for (const u of [...ai.tv.mine].sort((a, b) => a.id - b.id)) {
      if ((u.id + tick) % SCAN_TICKS !== 0 || !isUnit(u) || !isAlive(u) || isUnderConstruction(u) || u.containedBy !== null || isDisabled(u)) continue;
      if ((this.holdUntil.get(u.id) ?? 0) > tick || !detonates(ai, u)) continue;
      const { enemy, own } = blastValues(ai, u);
      if (enemy < MIN_ENEMY || 2 * enemy < 3 * own) continue;
      const cmd: Command = { type: 'fireWeapon', player: ai.player, objects: [u.id], slot: 'primary' };
      ctx.issue(cmd);
      ai.emit({ type: 'aiRule', player: ai.player, rule: 'trojanDetonate', source: u.id });
      this.holdUntil.set(u.id, tick + ORDER_HOLD_TICKS);
    }
  }

  writeHash(h: HashWriter): void {
    if (this.holdUntil.size === 0) return;
    h.u32(this.holdUntil.size);
    for (const id of [...this.holdUntil.keys()].sort((a, b) => a - b)) {
      h.u32(id);
      h.u32(this.holdUntil.get(id) ?? 0);
    }
  }

  /** The blast is one press, not a mission: nothing is reserved. */
  holds(_id: ObjectId): boolean { return false; }
  missions(): readonly PassMission[] { return []; }
}

persistClasses(TrojanDetonate);
