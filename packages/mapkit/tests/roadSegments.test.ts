// Road polylines to runtime segment pairs (docs/plans/maps-2050.md 3.3): a corner turning the road by more than 60 degrees is angled at both its segments, an end that meets another road is
// joined, a continuing pair of segments is neither.
import { describe, expect, it } from 'vitest';
import { roadSegments } from '../src';

const road = (uid: string, points: [number, number][], tight = false): { uid: string; type: string; points: [number, number][]; tight: boolean } => ({ uid, type: 't', points, tight });

describe('roadSegments', () => {
  it('a straight polyline of three points is two segments, none angled, none joined', () => {
    const s = roadSegments([road('a', [[0, 0], [100, 0], [200, 0]])]);
    expect(s).toHaveLength(2);
    expect(s.every((x) => !x.angled[0] && !x.angled[1] && !x.join[0] && !x.join[1])).toBe(true);
    expect(s[1]!.from).toEqual([100, 0]);
  });
  it('a corner of 90 degrees is angled at both segments; one of 30 degrees is not', () => {
    const sharp = roadSegments([road('a', [[0, 0], [100, 0], [100, 100]])]);
    expect(sharp[0]!.angled).toEqual([false, true]);
    expect(sharp[1]!.angled).toEqual([true, false]);
    const gentle = roadSegments([road('a', [[0, 0], [100, 0], [187, 50]])]);
    expect(gentle[0]!.angled).toEqual([false, false]);
  });
  it('an end that meets another road (its end or its middle, within 2 units) is joined; an end in the open is not', () => {
    const s = roadSegments([road('a', [[0, 0], [100, 0]]), road('b', [[100, 1], [100, 100]]), road('c', [[50, 0], [50, -80]])]);
    expect(s[0]!.join).toEqual([false, true]); // a ends where b starts; its start is in the open
    expect(s[1]!.join).toEqual([true, false]); // b starts on a's end
    expect(s[2]!.join).toEqual([true, false]); // c starts on a's middle (a T)
  });
  it('the tight flag follows the road', () => {
    expect(roadSegments([road('a', [[0, 0], [100, 0]], true)])[0]!.tight).toBe(true);
  });
});
