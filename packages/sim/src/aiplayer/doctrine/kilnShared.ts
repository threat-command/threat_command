// What the Kiln ability rules share (harpoon.ts, vesper.ts, ramCharge.ts, claim.ts): small reads of the world and the order a power press is. The rules name no unit; each is keyed on the
// engine mechanic of the power it serves. Arithmetic is + - * / and squared distances; nothing here draws from the random stream.

import type { Command, ObjectId, ObjectView, SpecialPowerDef, Vec2 } from '../../contracts';
import { isAlive, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import { shieldHides } from '../world';

export const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
export const near = (a: Vec2, b: Vec2, r: number): boolean => dist2(a, b) <= r * r;
export const costOf = (ai: AiPlayer, o: ObjectView): number => ai.w.queries.calcCostToBuild(o.owner, o.template);
export const isDisabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;
export const hasComponent = (o: ObjectView, type: string): boolean => o.template.components.some((c) => c.type === type);
export const byId = (a: { readonly id: number }, b: { readonly id: number }): number => a.id - b.id;

/** The id of the object the unit is fighting, or null: its engagement's victim (a hunt's included), as the abilities registry reads it. */
export function victimIdOf(src: ObjectView): ObjectId | null {
  const brain = src.slots.ai;
  const t = brain?.engagedVictim !== undefined ? brain.engagedVictim() : (brain?.currentVictim?.() ?? null);
  return t === null || t === undefined || t.kind !== 'object' ? null : t.id;
}

/** Whether the unit is in a fight now. */
export const isEngaged = (src: ObjectView): boolean => victimIdOf(src) !== null;

/** Whether the unit is going somewhere (its locomotion is under way). */
export function isMoving(o: ObjectView): boolean {
  const s = o.slots.locomotion?.state();
  return s === 'moving' || s === 'waitingForPath';
}

/** A unit that can take a press now: alive, finished, free and not disabled. */
export const canPress = (src: ObjectView): boolean => isAlive(src) && isUnit(src) && src.containedBy === null && !isDisabled(src);

/** Whether the power's own button (the verdict `specialPower` gives an order of this player) takes `o` as its target: a rule offers only what the sim would accept. */
export const fitsTarget = (ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, o: ObjectView): boolean => !shieldHides(ai, o) && ai.w.queries.powerTargetVerdict(ai.player, src, def.id, o) === null;

/** The press of a power on an object, on a point, or on nothing. */
export function pressOf(ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, target?: ObjectView | Vec2): Command {
  const base = { type: 'specialPower' as const, player: ai.player, objects: [src.id], power: def.id };
  if (target === undefined) return base;
  if ('id' in target) return { ...base, target: target.id };
  return { ...base, pos: { x: Math.round(target.x), y: Math.round(target.y) } };
}

/** The slot of the unit's power, when it is ready now. */
export function readySlot(ai: AiPlayer, src: ObjectView, power: string): boolean {
  for (const slot of ai.w.powers.modulesOf(ai.player, power)) if (slot.object.id === src.id) return slot.isReady();
  return false;
}
