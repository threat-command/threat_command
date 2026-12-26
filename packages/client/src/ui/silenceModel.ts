// The Argent Hush's silence as the player reads it (docs/components/silence.md; the snapshot's v12 silence byte): a mark over every silenced object, for its owner and for the player who
// pulsed alike, and the reason a silenced unit's ability button is greyed. The sim decides who is silenced and for how long; this only words and gates it. Pure.

export interface SilenceFacts { silenced?: number; ghost: boolean; dead: boolean; contained: boolean; masked: boolean; obscured?: boolean }

/** Whether the object wears the silence mark: it is silenced now and drawn as itself (not a fogged memory, a dead body, a passenger, a hole or a shape under a shield). */
export function silenceCue(f: SilenceFacts): boolean {
  return (f.silenced ?? 0) > 0 && !f.ghost && !f.dead && !f.contained && !f.masked && f.obscured !== true;
}

/** The greyed button's reason and the refusal on the message line: "Silenced: 4 s left". */
export function silenceReason(seconds: number): string {
  return `Silenced: ${Math.max(1, Math.ceil(seconds))} s left`;
}

/** The mark's size on screen in CSS pixels (the hidden cue's, so the two read as one family), and how far above the hidden cue it stands when a unit wears both. */
export const SILENCE_CUE_PX = 20;
export const SILENCE_STACK_PX = 24;
/** The mark's rim and the pulse ring: Argent's lamp, so the cause (an Argent pulse) and the effect read as one. */
export const SILENCE_RIM = '#6fd3ec';
