// The placement label that follows the pointer (ui/placementLabel.ts): near the window's right edge it goes to the pointer's left, so a long reason (a Mesh node out of reach) is
// never cut off by the window.
import { describe, expect, it } from 'vitest';
import { flipLeft } from '../src/ui/placementLabel';

describe('the placement label near the right edge', () => {
  it('stays right of the pointer while it fits, and goes left when it would run past the edge', () => {
    // 1440 wide: a 330 px label at x 1000 ends at 1348, inside the 8 px margin; at x 1100 it would end at 1448
    expect(flipLeft(1000, 330, 1440)).toBe(false);
    expect(flipLeft(1100, 330, 1440)).toBe(true);
    // a 390 px phone: the same label flips from x 40 on
    expect(flipLeft(30, 330, 390)).toBe(false);
    expect(flipLeft(40, 330, 390)).toBe(true);
  });

  it('never flips before it has a width (hidden, or not laid out)', () => expect(flipLeft(1430, 0, 1440)).toBe(false));
});
