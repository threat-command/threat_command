// The Defensive mode's minute-five tells (identity plan section 6, FI-5 design 4.4; FI-5d): "a scout should be able to tell by minute five", and opponents are not told the mode.
// The tell is in the world: few objects of a Defensive player wear a look of their own. The Argent Relay Pylon's arc coil glows (Live Mesh: it carries an arc gun), the Kiln Blockhouse
// and Rotary Turret put out a heat-haze plume (Cool defences), the Fray Tinker carries a tow hitch (wreck walls). Visual only: nothing here changes what anything does.
//
// The contract with the content: the Defensive grant sets the model condition `MODE_LOOK_CONDITION` on those objects (an `upgrade.modelCondition` triggered by `Mode Defensive`,
// EA's free bit `user1`). The client draws the look exactly while the snapshot carries the bit, so a player sees it on any of these objects in view, own or enemy, and nothing else
// about the mode reaches the client. Pure, so Node tests cover it.
import { conditionBit } from '@threat-command/packs/sim';

export type ModeLookKind = 'arcCoil' | 'smog' | 'towHitch';

/** The model condition the Defensive grant sets on the objects below. */
export const MODE_LOOK_CONDITION = 'user1';

/** The object that wears each look. */
export const MODE_LOOKS: Readonly<Record<string, ModeLookKind>> = {
  'u2050.RelayPylon': 'arcCoil',
  'u2050.Blockhouse': 'smog',
  'u2050.RotaryTurret': 'smog',
  'u2050.Tinker': 'towHitch',
};

const BIT = conditionBit(MODE_LOOK_CONDITION);

/**
 * The look an object wears now: its own template (the object's real identity, never a disguise's) has one and its condition is on (or `forceAll`, the dev QA switch `?modelook=on`).
 * Never on a ghost, a dead object or a site, and never on a disguised one: a unit drawn as something else shows neither its own tell nor one the disguise's template would have.
 */
export function modeLookOf(template: string, conditions: Uint32Array, state: { ghost: boolean; dead: boolean; building: boolean; disguised: boolean }, forceAll = false): ModeLookKind | null {
  const kind = MODE_LOOKS[template];
  if (kind === undefined || state.ghost || state.dead || state.building || state.disguised) return null;
  const on = forceAll || (((conditions[BIT >> 5] ?? 0) >>> (BIT & 31)) & 1) === 1;
  return on ? kind : null;
}

/** What the unit layer knows of a drawn object (the snapshot's pose; `CONSTRUCTION_COMPLETE` is the sim's). */
export interface ModeLookPose { template: string; conditions: Uint32Array; ghost: boolean; dead: boolean; masked: boolean; contained: boolean; construction: number }

/**
 * The unit layer's decision, on one identity: the pose's own template and conditions, and `drawn` (glaModel `drawnAs`) only to know whether the object is disguised for this viewer
 * (`drawn.disguised`, or drawn as a template other than its own). A masked or contained object wears none either.
 */
export function modeLookForPose(pose: ModeLookPose, drawn: { template: string; disguised: boolean }, complete: number, forceAll = false): ModeLookKind | null {
  if (pose.masked || pose.contained) return null;
  const disguised = drawn.disguised || drawn.template !== pose.template;
  return modeLookOf(pose.template, pose.conditions, { ghost: pose.ghost, dead: pose.dead, building: pose.construction !== complete, disguised }, forceAll);
}

/** The arc coil's glow over time: a slow breath with a quick flicker, 0.55..1 (seconds in, intensity out). */
export function coilGlow(t: number): number {
  const breath = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 / 1.6);
  const flicker = Math.sin(t * 37) > 0.93 ? 0.25 : 0;
  return Math.min(1, 0.55 + 0.35 * breath + flicker);
}
