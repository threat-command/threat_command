// The height a ground object stands at (Milestone 3b; EA `TerrainLogic::alignOnTerrain`, `getLayerHeight`).
//
// On the ground that is the terrain. On a bridge layer it is the deck plane plus `BRIDGE_STAND_RAISE`: EA adds 2.5 "for bridges that are too high" (the deck
// surface of the models sits above the plane through the end points), so a unit on a bridge stands on the road, not in it.

import type { Terrain } from '../contracts';

export const BRIDGE_STAND_RAISE = 2.5;

/** Where a ground object on `layer` rests at (x, y). The terrain wherever the layer's deck is not above it. */
export function standHeight(terrain: Terrain, x: number, y: number, layer: number): number {
  const ground = terrain.heightAt(x, y);
  if (layer === 0 || terrain.layerHeightAt === undefined) return ground;
  const deck = terrain.layerHeightAt(x, y, layer, true);
  return deck > ground ? deck + BRIDGE_STAND_RAISE : ground;
}
