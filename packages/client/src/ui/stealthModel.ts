// Stealth rendering as data (Milestone 6b plan 7): a shimmer for the local player's own stealthed objects at their `stealthOpacity`, and an outline for enemy stealthed
// objects that are detected. An enemy stealthed object that is NOT detected is not in the snapshot at all (the sim's encoder drops it); this model never invents one.
export interface StealthFacts { owner: number; stealthOpacity: number; detected: boolean }

export interface StealthLook {
  /** 0..1 body opacity. */
  alpha: number;
  /** The own-stealth shimmer (a pulse on the body); the unit layer animates it. */
  shimmer: boolean;
  /** The detected-enemy outline is drawn. */
  outline: boolean;
}

/** An own object is stealthed while `stealthOpacity` is above 0 and below 255 (255 is fully visible, 0 is a non-stealthed object's value). */
export function stealthLook(f: StealthFacts, local: number): StealthLook {
  if (f.owner === local && f.stealthOpacity > 0 && f.stealthOpacity < 255) return { alpha: Math.max(0.25, f.stealthOpacity / 255), shimmer: true, outline: false };
  if (f.owner !== local && f.detected) return { alpha: 1, shimmer: false, outline: true };
  return { alpha: 1, shimmer: false, outline: false };
}

/**
 * Whether the viewer's own stealth object is hidden from the enemy right now, for the 2050 cue over the unit and the line on its plate (solar.io, 2026-11-14: "If units are supposed to be
 * invisible, there needs to be some type of indication that they are"). `hidden`: stealthed and no enemy detector sees it. `detected`: stealthed, but a detector sees it, so the
 * enemy can target it. Null for everything else: a stealth unit that moved or fired (no longer stealthed), and every object that is not the viewer's own (an ally's stealthed unit
 * also arrives with an opacity, but it is not the viewer's to read; the enemy's view of the unit never carries one). Pure.
 */
export type StealthCue = 'hidden' | 'detected';

export function stealthCue(f: StealthFacts, local: number): StealthCue | null {
  if (f.owner !== local || f.stealthOpacity <= 0 || f.stealthOpacity >= 255) return null;
  return f.detected ? 'detected' : 'hidden';
}

/** The cue's size on screen in CSS pixels, and its gap above the health bar's place (clear of the Mesh mark, which stands 1 px above the bar and is 8 px tall). */
export const STEALTH_CUE_PX = 20;
export const STEALTH_CUE_GAP_PX = 11;

export interface StealthLine {
  tone: 'hidden' | 'detected' | 'seen';
  /** The outline tag ("Hidden"). */
  tag: string;
  /** The plain sentence beside it. */
  text: string;
}

/**
 * The plate's stealth line for a selection: one entry per selected object of the viewer's that can stealth (its `stealthCue`). Null when the selection holds none. One unit says
 * its state; a group counts how many are hidden and how many a detector sees. Pure.
 */
export function stealthLine(cues: readonly (StealthCue | null)[]): StealthLine | null {
  if (cues.length === 0) return null;
  const hidden = cues.filter((c) => c === 'hidden').length;
  const detected = cues.filter((c) => c === 'detected').length;
  if (cues.length === 1) {
    if (hidden === 1) return { tone: 'hidden', tag: 'Hidden', text: 'The enemy cannot see it' };
    if (detected === 1) return { tone: 'detected', tag: 'Detected', text: 'An enemy detector can see it' };
    return { tone: 'seen', tag: 'Not hidden', text: 'The enemy can see it' };
  }
  if (detected > 0) return { tone: 'detected', tag: 'Detected', text: `${hidden} of ${cues.length} hidden, ${detected} detected` };
  return hidden === cues.length ? { tone: 'hidden', tag: 'Hidden', text: `All ${cues.length} hidden` } : { tone: 'seen', tag: 'Not hidden', text: `${hidden} of ${cues.length} hidden` };
}
