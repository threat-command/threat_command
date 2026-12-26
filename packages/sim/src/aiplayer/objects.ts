// Small predicates over the read-only object views an AI sees, and over templates. Pure.

import type { BitWords, ObjectView, SimContent, TemplateDef } from '../contracts';
import { isV4Content } from '../parts/m6bC';
import { hasBit } from '../core/status';
import { statusBit } from '@threat-command/packs/sim';

// Hot predicates: resolve the status bit once instead of a name lookup per call (hash-exact).
const DESTROYED = statusBit('destroyed');
const DYING = statusBit('dying');
const UNDER_CONSTRUCTION = statusBit('underConstruction');
const SOLD = statusBit('sold');
const SILENCED = statusBit('silenced');

const bits = (o: ObjectView): BitWords => o.status as unknown as BitWords;
export const isDestroyed = (o: ObjectView): boolean => hasBit(bits(o), DESTROYED);
export const isDying = (o: ObjectView): boolean => hasBit(bits(o), DYING);
export const isAlive = (o: ObjectView): boolean => !isDestroyed(o) && !isDying(o);
export const isUnderConstruction = (o: ObjectView): boolean => hasBit(bits(o), UNDER_CONSTRUCTION);
export const isSold = (o: ObjectView): boolean => hasBit(bits(o), SOLD);
/** Match the command bar's silence gate: an Ability_ press is blocked, a player's Power_ press is not. */
export const silenceBlocksPower = (o: ObjectView, power: string): boolean => hasBit(bits(o), SILENCED) && power.includes('.Ability_');
export const isStructure = (o: ObjectView): boolean => o.template.kinds.includes('structure');

const hasComponent = (t: TemplateDef, ...types: string[]): boolean => t.components.some((c) => types.includes(c.type));

/** EA `KINDOF_DOZER` (the fixture gives the kind; a template with the dozer AI counts too). */
export const isDozerTemplate = (t: TemplateDef): boolean => t.kinds.includes('dozer') || hasComponent(t, 'ai.dozer');
/** EA `KINDOF_HARVESTER`: supply trucks and Chinooks. */
export const isHarvesterTemplate = (t: TemplateDef): boolean => t.kinds.includes('harvester') || hasComponent(t, 'ai.supplyTruck', 'ai.chinook', 'ai.flyingHarvester');
export const isCommandCenterTemplate = (t: TemplateDef): boolean => t.kinds.includes('commandCenter');
/** EA `KINDOF_FS_POWER`, not a cash generator (the fixture has no kinds for it, so the energy it produces says the same). */
export const isPowerTemplate = (t: TemplateDef): boolean => (t.kinds.includes('fsPower') || t.energy.production > 0) && !t.kinds.includes('cashGenerator');
/** A moving thing that can belong to a team: not a structure, projectile, mine, crate or inert object. */
export const isUnitTemplate = (t: TemplateDef): boolean =>
  !t.kinds.includes('structure') && !t.kinds.includes('projectile') && !t.kinds.includes('mine') && !t.kinds.includes('inert') && !t.kinds.includes('crate')
  && (t.kinds.includes('vehicle') || t.kinds.includes('infantry') || t.kinds.includes('aircraft') || t.kinds.includes('boat') || t.kinds.includes('hero')
    || t.kinds.includes('dozer') || t.kinds.includes('harvester'));
export const isUnit = (o: ObjectView): boolean => isUnitTemplate(o.template);
export const canAttackTemplate = (t: TemplateDef): boolean => t.kinds.includes('canAttack');

// persist: cache - per content object, whether it is a v4 ruleset
const v4Cache = new WeakMap<object, boolean>();
/**
 * Whether the AI plays a gen.rules/4 ruleset (Milestone 6b). The 6b orders (powers, named garrisons, capture, command-button abilities, skill sets) act only there: an older
 * pack has none of the modules they need, and an AI that began to issue them would move the recorded hashes of every game on it (decision M6b-D2).
 */
export function isV4Ruleset(content: SimContent): boolean {
  let v = v4Cache.get(content);
  if (v === undefined) {
    v = isV4Content(content);
    v4Cache.set(content, v);
  }
  return v;
}
