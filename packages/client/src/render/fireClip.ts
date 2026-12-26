// How a 2050 soldier holds his aim while he fires (2050 report 2026-10-24: "they partially bend in half and then a bullet comes out of their foot"). Pure: no Babylon.
//
// The `firingA` condition is true for one tick per shot, and the art's firing state plays its `shoot` clip, which is nine seconds of standing, dropping to a knee, aiming and swaying. So each
// shot flicked the soldier to the start of that clip (the drop: a body folded forward), then back to idle. Now (1) the firing state plays only the span of the clip in which the aim is held
// (`unit-bindings.json` `muzzle.fire`, found by `tools/content/lib/glbClip.ts fireWindow`), and (2) the soldier keeps that state while his weapon is at work (a shot, the wait for the next one,
// a reload) and for `FIRE_HOLD_MS` after, so a burst, or a sniper's long wait, is one kneeling stance with the rifle up when each shot goes, not a flicker per bullet.
import { conditionBit } from '@threat-command/packs/sim';

/** The part of a soldier's firing clip to loop while he shoots: seconds into the clip. */
export interface FireClip { clip: string; from: number; to: number }

/** How long the aim is kept after the last shot, milliseconds. A rifle shoots every 0.3 to 0.45 s, a sniper every 4.5 to 6 s (he stands up between shots, as a soldier reloading would). */
export const FIRE_HOLD_MS = 1200;

// The conditions a weapon slot carries while it is at work: the tick of a shot, the wait for the next one (the whole 4.5 s of a sniper's delay), a clip reloading, the pre-attack delay.
const ENGAGED = ['A', 'B', 'C'].flatMap((slot) => [`firing${slot}`, `betweenFiringShots${slot}`, `reloading${slot}`, `preattack${slot}`]).map((n) => conditionBit(n));

/** Whether any weapon slot is at work (firing, waiting for its next shot, reloading or in its pre-attack) in the condition words: the soldier keeps his aim. */
export function engaged(words: ArrayLike<number>): boolean {
  return ENGAGED.some((b) => (((words[b >> 5] ?? 0) >>> (b & 31)) & 1) === 1);
}

/** A state is a firing state when one of its alternatives requires a `firing` condition. */
export function isFiringState(conditions: readonly (readonly string[])[]): boolean {
  return conditions.some((alt) => alt.some((n) => /^firing[ABC]$/.test(n)));
}

/** The index of the state that plays the fire clip (a firing state whose animation is `fire.clip`), or -1. */
export function fireStateIndex(states: readonly { conditions: readonly (readonly string[])[]; animations: readonly { clip: string; asset: string | null }[] }[], fire: FireClip | undefined | null): number {
  if (fire === undefined || fire === null) return -1;
  const want = fire.clip.toLowerCase();
  return states.findIndex((s) => isFiringState(s.conditions) && s.animations.some((a) => a.asset !== null && a.clip.toLowerCase() === want));
}

/** The frames of the clip's loop for the fire window, clamped to the clip's own range; null when the window is empty. `fps` is the clip's frame rate. */
export function fireFrames(fire: FireClip, fps: number, groupFrom: number, groupTo: number): { from: number; to: number } | null {
  const from = Math.max(groupFrom, fire.from * fps);
  const to = Math.min(groupTo, fire.to * fps);
  return to > from ? { from, to } : null;
}

/** Keeps the firing state for `FIRE_HOLD_MS` after the soldier was last at work. One per part. */
export class FireHold {
  private left = 0;
  /** `firing`: a weapon slot is at work this frame (`engaged`); `dtMs`: the frame's length. True while the aim is held (also on the frame of a shot). */
  step(firing: boolean, dtMs: number): boolean {
    if (firing) { this.left = FIRE_HOLD_MS; return true; }
    if (this.left <= 0) return false;
    this.left -= Math.max(0, dtMs);
    return this.left > 0;
  }
  reset(): void { this.left = 0; }
}
