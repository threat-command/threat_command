// A pond or river whose ground is all at or above its level floods nothing, so it draws nothing: the status line says so, with the numbers that fix it.
import type { EditCommand, Pt } from '@threat-command/mapkit';

/** The sentence to add to the status after a `water.add`, or '' when some ground inside is below the level (so the water shows). */
export function dryWaterNote(c: EditCommand, heightAt: (x: number, y: number) => number): string {
  if (c.op !== 'water.add') return '';
  const pts: Pt[] = c.args.points;
  if (pts.length === 0) return '';
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  const lowest = Math.min(...pts.map((p) => heightAt(p[0], p[1])), heightAt(cx, cy));
  return lowest < c.args.height ? '' : `. The ground here is at ${Math.round(lowest)} or higher, above the water level ${c.args.height}, so nothing floods: lower the ground or raise the Water level`;
}
