// The placement ghost's footprint marker is the footprint and nothing more (render/ghostRules.ts): exactly its radii wide, a flat slab, never a room as tall as the building.
import { describe, expect, it } from 'vitest';
import { GHOST_SLAB_HEIGHT, ghostBox } from '../src/render/ghostRules';

describe('ghostBox', () => {
  it('a box footprint is drawn exactly as wide and deep as the footprint, along the heading and across it', () => {
    expect(ghostBox({ shape: 'box', majorRadius: 46, minorRadius: 40 })).toEqual({ shape: 'box', width: 92, depth: 80, height: GHOST_SLAB_HEIGHT });
  });

  it('is a flat slab however tall the building is: a Command Hub\'s 50 units do not make the marker 50 tall', () => {
    expect(GHOST_SLAB_HEIGHT).toBeLessThanOrEqual(3);
    for (const g of [{ shape: 'box' as const, majorRadius: 60, minorRadius: 70 }, { shape: 'cylinder' as const, majorRadius: 20, minorRadius: 20 }]) expect(ghostBox(g).height).toBe(GHOST_SLAB_HEIGHT);
  });

  it('a round footprint is a disc of its diameter', () => {
    expect(ghostBox({ shape: 'cylinder', majorRadius: 20, minorRadius: 20 })).toEqual({ shape: 'disc', width: 40, depth: 40, height: GHOST_SLAB_HEIGHT });
    expect(ghostBox({ shape: 'sphere', majorRadius: 8, minorRadius: 8 }).width).toBe(16);
  });
});
