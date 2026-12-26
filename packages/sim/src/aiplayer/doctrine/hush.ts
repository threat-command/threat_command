// The Hush's pulse rule (docs/components/silence.md; the power token `silence`, abilities.ts 'silence'). The Hush presses its pulse when the enemy objects it would silence within its radius
// are worth paying for: the enemy objects that hold a unit ability (an `Ability_` power of a unit or building) or that are the source of an `aura` node, perceived now, within
// `SILENCE_RADIUS` of the Hush, add up to `SILENCE_VALUE` credits or more. Nothing in reach, or only things that do nothing to a silence, is never a press.
// The Hush goes back to its team's order (no toggle): a pulse is one press. No random draw; the scan is over `foes`, which is in ascending id.

import type { Command, ObjectView, SpecialPowerDef } from '../../contracts';
import { isAlive } from '../objects';
import type { AiPlayer } from '../player';
import { costOf, near } from './kilnShared';
import { perceives } from './threat';

/** The Hush's pulse radius (the `silence` component's `radius` in abilities.json). */
export const SILENCE_RADIUS = 200;
/** Credits of enemy ability holders and aura sources in the radius that make a press worth it: about one Mantis. */
export const SILENCE_VALUE = 400;

/** Whether a silence stops something on `o`: an aura node it is the source of, or a unit or building ability it hosts (the `Ability_` powers, not the player's `Power_` ones). */
export function holdsSilenced(o: ObjectView): boolean {
  return o.template.components.some((c) => {
    if (c.type === 'aura') return true;
    const cfg = (c as { config?: { specialPower?: unknown } }).config;
    return c.type === 'power.ability' && typeof cfg?.specialPower === 'string' && cfg.specialPower.includes('.Ability_');
  });
}

/** `silence`: a press when the enemy ability holders and aura sources in the Hush's radius are worth `SILENCE_VALUE` or more. */
export function silenceOrder(ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, foes: readonly ObjectView[]): Command | null {
  let value = 0;
  for (const o of foes) {
    if (!isAlive(o) || !perceives(o) || !near(o.pos, src.pos, SILENCE_RADIUS) || !holdsSilenced(o)) continue;
    value += costOf(ai, o);
  }
  if (value < SILENCE_VALUE) return null;
  return { type: 'specialPower', player: ai.player, objects: [src.id], power: def.id };
}
