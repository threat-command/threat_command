import type { RawBlendTile } from '@threat-command/formats';

/*
 * The alpha pattern of a blend tile descriptor, transcribed once from EA's `WorldHeightMap::getAlphaUVData` and
 * `getExtraAlphaUVData` (WorldHeightMap.cpp ~1980 and ~2066; the two functions use the same rule for the alpha corners).
 *
 * Corners follow the cell: 0 = (x, y), 1 = (x+1, y), 2 = (x+1, y+1), 3 = (x, y+1). Bit i of `corners` means the blend
 * tile has alpha 255 at corner i; the other corners are 0. `flip` is "the descriptor wants the diagonal that joins
 * corners 1 and 3 instead of 0 and 2". The descriptor flags are applied in EA's order, so a descriptor with several
 * flags set ends up as EA would draw it (stock descriptors set exactly one).
 */

export const INVERTED_MASK = 1;
export const FLIPPED_MASK = 2;

export interface BlendShape {
  corners: number;
  flip: boolean;
  /** `customBlendEdgeClass >= 0`: EA draws no alpha blend for such a tile; the importer reports it (decision D9). */
  edgeClass: boolean;
}

export function blendShape(d: Pick<RawBlendTile, 'horiz' | 'vert' | 'rightDiagonal' | 'leftDiagonal' | 'inverted' | 'longDiagonal' | 'customBlendEdgeClass'>): BlendShape {
  const a = [false, false, false, false];
  let flip = false;
  const inverted = (d.inverted & INVERTED_MASK) !== 0;
  if (d.horiz !== 0) {
    // Horizontals don't need flipping unless forced because of a 3-way blend.
    flip = (d.inverted & FLIPPED_MASK) !== 0;
    if (inverted) { a[0] = a[3] = true; } else { a[1] = a[2] = true; }
  }
  if (d.vert !== 0) {
    flip = (d.inverted & FLIPPED_MASK) !== 0;
    if (inverted) { a[0] = a[1] = true; } else { a[2] = a[3] = true; }
  }
  if (d.rightDiagonal !== 0) {
    if (inverted) {
      a[1] = true;
      if (d.longDiagonal !== 0) { a[0] = true; a[2] = true; }
    } else {
      flip = true; // uninverted right diagonals need flipping
      a[2] = true;
      if (d.longDiagonal !== 0) { a[1] = true; a[3] = true; }
    }
  }
  if (d.leftDiagonal !== 0) {
    if (inverted) {
      flip = true; // inverted left diagonals need flipping
      a[0] = true;
      if (d.longDiagonal !== 0) { a[1] = true; a[3] = true; }
    } else {
      a[3] = true;
      if (d.longDiagonal !== 0) { a[0] = true; a[2] = true; }
    }
  }
  if (d.customBlendEdgeClass >= 0) return { corners: 0, flip: false, edgeClass: true };
  return { corners: (a[0] ? 1 : 0) | (a[1] ? 2 : 0) | (a[2] ? 4 : 0) | (a[3] ? 8 : 0), flip, edgeClass: false };
}
