// The ground relief of the 2050 environment look proof (docs/plans/environment-look.md E3, slice 4): normal and height pictures for three terrain types (grass, worn dirt, cliff), as one
// small texture array the terrain shader reads beside its colour array. Pure data and the packing: the shader is in terrainMaterial.ts, the pictures come from apps/game.
import type { RgbaImage } from '@threat-command/formats';
import type { MapLookV0 } from '@threat-command/packs';

/** What the terrain gets for the relief: one RGBA picture per type (rgb the tangent-space normal, +Y up the picture, a the height), the type ids they belong to, and the sun. */
export interface EnvGroundInput {
  /** The terrain type id of each picture, in the same order (`u2050.terrain.Grass`). */
  types: readonly string[];
  /** 512 px pictures, row 0 = top (north). */
  layers: readonly RgbaImage[];
  /** The unit vector from the ground toward the sun, sim axes (x east, y north, z up). */
  sun: readonly [number, number, number];
}

/** For each of a map's texture slots, the layer of the relief array that gives it relief, or -1 for a slot without (it is drawn exactly as before). */
export function reliefLayerOfSlots(textures: MapLookV0['textures'], types: readonly string[]): number[] {
  return textures.map((t) => types.indexOf(t.type));
}

/** `packSlotInfo`'s array with the relief layer of each slot written to the third channel as `layer + 1` (0: none). Returns the same array. */
export function withReliefLayers(slotInfo: Float32Array, layers: readonly number[]): Float32Array {
  layers.forEach((layer, i) => { if (layer >= 0 && i * 4 + 2 < slotInfo.length) slotInfo[i * 4 + 2] = layer + 1; });
  return slotInfo;
}
