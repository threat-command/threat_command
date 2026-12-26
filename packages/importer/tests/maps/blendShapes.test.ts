import { describe, expect, it } from 'vitest';
import { blendShape } from '../../src/maps/blendShapes';
import { blendDesc } from './rawFixture';

// Corner masks: bit i = alpha 255 at corner i (0 = (x,y), 1 = (x+1,y), 2 = (x+1,y+1), 3 = (x,y+1)); values worked out by hand
// from WorldHeightMap::getAlphaUVData.
const shape = (o: Parameters<typeof blendDesc>[0]) => blendShape(blendDesc(o));

describe('blend shapes (getAlphaUVData)', () => {
  it('horizontal: corners {1,2}; inverted {0,3}', () => {
    expect(shape({ blendNdx: 0, horiz: 1 })).toEqual({ corners: 0b0110, flip: false, edgeClass: false });
    expect(shape({ blendNdx: 0, horiz: 1, inverted: 1 })).toEqual({ corners: 0b1001, flip: false, edgeClass: false });
  });
  it('horizontal: bit 1 of inverted forces the flip, bit 0 picks the corners', () => {
    expect(shape({ blendNdx: 0, horiz: 1, inverted: 2 })).toEqual({ corners: 0b0110, flip: true, edgeClass: false });
    expect(shape({ blendNdx: 0, horiz: 1, inverted: 3 })).toEqual({ corners: 0b1001, flip: true, edgeClass: false });
  });
  it('vertical: corners {2,3}; inverted {0,1}; forced flip', () => {
    expect(shape({ blendNdx: 0, vert: 1 })).toEqual({ corners: 0b1100, flip: false, edgeClass: false });
    expect(shape({ blendNdx: 0, vert: 1, inverted: 1 })).toEqual({ corners: 0b0011, flip: false, edgeClass: false });
    expect(shape({ blendNdx: 0, vert: 1, inverted: 2 })).toEqual({ corners: 0b1100, flip: true, edgeClass: false });
  });
  it('right diagonal: uninverted {2} with flip, inverted {1}; long adds the neighbours', () => {
    expect(shape({ blendNdx: 0, rightDiagonal: 1 })).toEqual({ corners: 0b0100, flip: true, edgeClass: false });
    expect(shape({ blendNdx: 0, rightDiagonal: 1, longDiagonal: 1 })).toEqual({ corners: 0b1110, flip: true, edgeClass: false });
    expect(shape({ blendNdx: 0, rightDiagonal: 1, inverted: 1 })).toEqual({ corners: 0b0010, flip: false, edgeClass: false });
    expect(shape({ blendNdx: 0, rightDiagonal: 1, inverted: 1, longDiagonal: 1 })).toEqual({ corners: 0b0111, flip: false, edgeClass: false });
  });
  it('left diagonal: uninverted {3}, inverted {0} with flip; long adds the neighbours', () => {
    expect(shape({ blendNdx: 0, leftDiagonal: 1 })).toEqual({ corners: 0b1000, flip: false, edgeClass: false });
    expect(shape({ blendNdx: 0, leftDiagonal: 1, longDiagonal: 1 })).toEqual({ corners: 0b1101, flip: false, edgeClass: false });
    expect(shape({ blendNdx: 0, leftDiagonal: 1, inverted: 1 })).toEqual({ corners: 0b0001, flip: true, edgeClass: false });
    expect(shape({ blendNdx: 0, leftDiagonal: 1, inverted: 1, longDiagonal: 1 })).toEqual({ corners: 0b1011, flip: true, edgeClass: false });
  });
  it('a custom edge class draws no alpha and never flips', () => {
    expect(shape({ blendNdx: 0, horiz: 1, inverted: 3, customBlendEdgeClass: 0 })).toEqual({ corners: 0, flip: false, edgeClass: true });
  });
  it('a descriptor with no shape flag blends nothing', () => {
    expect(shape({ blendNdx: 0 })).toEqual({ corners: 0, flip: false, edgeClass: false });
  });
});
