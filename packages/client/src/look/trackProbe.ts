// Owner: WP-B. The pixel probe of the tread marks (the tracks counterpart of P6): the pixels along the marks a moving tank left differ in luminance from the same frame with the marks hidden
// (`?look=-tracks`, or the track meshes made invisible for one frame). The browser side projects the mark edges to the screen, reads them with `__game.probe(points)` once with the marks
// and once without, and hands both pixel lists here. Pure, so it is shown to fail on a frame without marks (packages/client/tests/look/trackProbe.test.ts).
import { luma } from './probe';
import type { ProbeVerdict, Rgba } from './probe';

/** A mark pixel counts when its luminance moves by at least this much (0..1) between the frame with marks and the frame without. */
export const TRACK_MIN_LUMA_DELTA = 0.02;
/** At least this share of the sampled points must move: the marks are thin and fade, so part of every sampled edge is bare ground. */
export const TRACK_MIN_SHARE = 0.03;

export function expectTracksVisible(withMarks: readonly Rgba[], withoutMarks: readonly Rgba[], minDelta = TRACK_MIN_LUMA_DELTA, minShare = TRACK_MIN_SHARE): ProbeVerdict {
  const n = Math.min(withMarks.length, withoutMarks.length);
  let moved = 0;
  for (let i = 0; i < n; i++) if (Math.abs(luma(withMarks[i] as Rgba) - luma(withoutMarks[i] as Rgba)) >= minDelta) moved++;
  const share = n === 0 ? 0 : moved / n;
  return { ok: n > 0 && share >= minShare, measured: share, expected: `>= ${minShare} of the points along the marks differ in luminance by >= ${minDelta}` };
}
