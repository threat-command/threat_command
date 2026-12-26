// The timing and gain rules of the in-match music blend (one track ramping down while the next ramps up). Pure; `apps/game/src/audio/player.ts` applies them to its `<audio>` elements.

/** Equal-power gains for a blend `progress` (0..1) of the way through: `out` for the track leaving, `in` for the one arriving. `in² + out² = 1`, so the loudness holds steady through the middle (a linear ramp dips about 3 dB there). */
export function blendGains(progress: number): { out: number; in: number } {
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 1;
  return { out: Math.cos((p * Math.PI) / 2), in: Math.sin((p * Math.PI) / 2) };
}

/** How far through a blend of `durMs` we are after `elapsedMs` (0..1). A blend of no length is complete at once. */
export function blendProgress(elapsedMs: number, durMs: number): number {
  return durMs <= 0 ? 1 : Math.max(0, Math.min(1, elapsedMs / durMs));
}

/**
 * Whether the playing track is within `blendMs` of its end, which is when the next one must start so the two overlap. `elementDurationS` is what the audio element reports (it can be
 * Infinity or NaN until the browser knows the length); `knownDurationS` is the catalogue's length for the track, used then. A track no longer than the blend never asks for one.
 */
export function blendDue(positionS: number, elementDurationS: number, knownDurationS: number | null, blendMs: number): boolean {
  if (blendMs <= 0 || !Number.isFinite(positionS)) return false;
  const d = Number.isFinite(elementDurationS) && elementDurationS > 0 ? elementDurationS : knownDurationS !== null && knownDurationS > 0 ? knownDurationS : 0;
  if (d <= 0 || d * 1000 <= blendMs) return false;
  return d - positionS <= blendMs / 1000;
}
