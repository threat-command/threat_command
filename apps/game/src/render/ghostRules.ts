// The placement ghost's footprint marker, as data (solar.io, 2026-10-23: "the green/yellow/red boxes around buildings seem very large"). The marker is the structure's footprint on the ground
// and nothing more: exactly its radii wide, and a flat slab. It used to stand the footprint's own height (a Command Hub's 50 units), so a footprint 120 by 140 read as a tall tinted
// room around a building about as big as the box's floor.
import type { TemplateInfo } from '../sim/protocol';

/** How thick the slab is, world units: enough to read from the side and to clear the terrain's shading, nothing like a building. */
export const GHOST_SLAB_HEIGHT = 2;

export type GhostGeometry = Pick<TemplateInfo['geometry'], 'shape' | 'majorRadius' | 'minorRadius'>;

export interface GhostBox {
  shape: 'box' | 'disc';
  /** Across the heading (box) or the diameter (disc), world units: the footprint's own full length, never more. */
  width: number;
  depth: number;
  height: number;
}

export function ghostBox(g: GhostGeometry): GhostBox {
  if (g.shape === 'box') return { shape: 'box', width: g.majorRadius * 2, depth: g.minorRadius * 2, height: GHOST_SLAB_HEIGHT };
  return { shape: 'disc', width: g.majorRadius * 2, depth: g.majorRadius * 2, height: GHOST_SLAB_HEIGHT };
}
