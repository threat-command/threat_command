// The 2050 base shield as drawn (docs/plans/base-shield.md C1 and C2): which shields blur, where the rims sit, the minimap's frost, the dots under a shield and the label over one.
import { describe, expect, it } from 'vitest';
import { MAX_DRAWN_SHIELDS, minimapShieldPixels, shieldKey, shieldKindFor, shieldUniforms, type ShieldMark } from '../../src/render/shieldLook';
import { minimapMarks, type MinimapPose } from '../../src/ui/minimapModel';
import { ENTER_CURSOR_LABEL, SHIELD_CURSOR } from '../../src/ui/glaModel';

// players 1 and 3 are allies; 2 is everyone's enemy
const relation = (a: number, b: number): 'allies' | 'enemies' | 'neutral' => (a === b || (a !== 2 && b !== 2) ? 'allies' : 'enemies');

describe('shieldKindFor', () => {
  it("one's own and an ally's shield are seen through; an enemy's blurs until the viewer's side clears it", () => {
    expect(shieldKindFor(1, 1, 0, relation)).toBe('friend');
    expect(shieldKindFor(1, 3, 0, relation)).toBe('friend');
    expect(shieldKindFor(1, 2, 0, relation)).toBe('enemy');
    expect(shieldKindFor(1, 2, 0b10, relation)).toBe('cleared'); // bit 1: broken for player 1
    expect(shieldKindFor(1, 2, 0b1000, relation)).toBe('enemy'); // broken for player 3 only: still an enemy shield to player 1
  });
});

describe('shieldUniforms', () => {
  it('a radius-10 shield on cell (15, 19) of 40-unit cells: centre (620, 780), rim at the outer edge of its last cell, 420', () => {
    const { data, count } = shieldUniforms([{ cx: 15, cy: 19, r: 10, owner: 2, kind: 'enemy' }], 40);
    expect(count).toBe(1);
    expect([...data.slice(0, 4)]).toEqual([620, 780, 420, 0]);
    expect(data.length).toBe(MAX_DRAWN_SHIELDS * 4);
  });
  it('enemy shields come first, so they keep their rims when there are more shields than fit', () => {
    const marks: ShieldMark[] = [{ cx: 1, cy: 1, r: 2, owner: 1, kind: 'friend' }, { cx: 5, cy: 5, r: 2, owner: 2, kind: 'cleared' }, { cx: 9, cy: 9, r: 2, owner: 2, kind: 'enemy' }];
    const { data, count } = shieldUniforms(marks, 10, 2);
    expect(count).toBe(2);
    expect([data[3], data[7]]).toEqual([0, 1]); // enemy, then cleared; the friend's ring is the one left out
    expect([data[0], data[4]]).toEqual([95, 55]);
  });
  it('the key changes when a shield appears, goes or changes kind, and says off on a fog-of-war map', () => {
    const a: ShieldMark = { cx: 1, cy: 2, r: 3, owner: 2, kind: 'enemy' };
    expect(shieldKey(null)).toBe('off');
    expect(shieldKey([])).not.toBe(shieldKey([a]));
    expect(shieldKey([a])).not.toBe(shieldKey([{ ...a, kind: 'cleared' }]));
  });
});

describe('minimapShieldPixels', () => {
  it('frosts the obscured cells (fogged on an open map), north up, and leaves clear ones transparent', () => {
    // 2 x 2 cells, only (1, 0) obscured: the bottom row of the map is the canvas's last row
    const px = minimapShieldPixels(new Uint8Array([0, 1, 0, 0]), 2, 2);
    expect([...px.slice(12, 16)]).toEqual([212, 226, 236, 110]);
    expect([px[3], px[7], px[11]]).toEqual([0, 0, 0]);
  });
});

describe('minimapMarks on an open map', () => {
  const grid = { cellsX: 4, cellsY: 4, cellSize: 10, cells: new Uint8Array(16).fill(1) }; // every cell obscured
  const tank: MinimapPose = { id: 7, owner: 2, x: 15, y: 15, structure: true, ghost: false, contained: false, dead: false, projectile: false, obscured: true };
  it('an obscured enemy object is a plain dot, the same size whatever it is', () => {
    expect(minimapMarks([tank], 1, relation, grid, true)).toEqual([{ id: 7, owner: 2, x: 15, y: 15, relation: 'enemy', structure: false, ghost: false, obscured: true }]);
  });
  it('a visible enemy on an open map is a mark wherever it stands (the sim sent it, so the viewer sees it)', () => {
    const seen = { ...tank, obscured: false };
    expect(minimapMarks([seen], 1, relation, grid, true).map((m) => m.id)).toEqual([7]);
  });
  it('the fog of war is untouched: without `open` an enemy on fogged ground is no mark', () => {
    expect(minimapMarks([{ ...tank, obscured: undefined }], 1, relation, grid)).toEqual([]);
  });
});

describe('the label over a shape under an enemy shield', () => {
  it('says why it is no target, as the sim refusal does', () => {
    expect(SHIELD_CURSOR).toEqual({ kind: 'shield', label: 'Hidden by a base shield', valid: false, reason: 'targetNotVisible' });
    expect(ENTER_CURSOR_LABEL.shield).toBe('Hidden by a base shield');
  });
});
