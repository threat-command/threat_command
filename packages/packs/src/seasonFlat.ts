// How a season colours a map's ground, as numbers with no renderer in them: how much of it each painted ground takes (the client's ground shader reads the same table), and the colours of the flat
// pictures of a map (the minimap, the editor's cards, the `preview.png` of a pack or a `.tcmap`), so all of them show one season the same way. Look only.
import type { MapSeasonV0 } from './mapSeason';

/** The seasons that draw something other than the plain look. */
export type ColdSeason = Exclude<MapSeasonV0, 'summer'>;

/** The last part of a terrain type's id: `u2050.terrain.DesertSand` is `DesertSand`. */
const nameOf = (type: string): string => type.slice(type.lastIndexOf('.') + 1);

/**
 * How much of a season each painted ground takes, 0..1. Winter: the snow that lies on it. Growing ground is white with the odd tuft through it, bare soil is half covered, and what people drive
 * and build on is swept, so roads, streets and base pads stay dark shapes on the white. Steep ground sheds its snow in the shader, so a cliff stays a dark wall. Autumn: the fallen leaves that
 * lie about on it (the turning of the grass follows the paint's own green); under 0, the low scrub of a desert, which turns rust and gold.
 */
export const SEASON_TAKE: Readonly<Record<ColdSeason, Readonly<Record<string, number>>>> = {
  winter: {
    Grass: 0.95, Meadow: 0.95, MossyGrass: 0.92, CropRows: 0.8, Stubble: 0.82, Loam: 0.62, Dirt: 0.5, Clay: 0.7, Path: 0.52, Gravel: 0.4, Paving: 0.26, Cobble: 0.28, CobbleOld: 0.34,
    Rock: 0.6, Cliff: 0.66, DesertSand: 0.86, DesertRock: 0.66, Sand: 0.72, Snow: 1, Ice: 0.36,
  },
  autumn: {
    Grass: 0.5, Meadow: 0.55, MossyGrass: 0.6, CropRows: 0.14, Stubble: 0.2, Loam: 0.4, Dirt: 0.32, Clay: 0.24, Path: 0.3, Gravel: 0.24, Paving: 0.2, Cobble: 0.22, CobbleOld: 0.3,
    Rock: 0.16, Cliff: 0.08, DesertSand: -0.9, DesertRock: -0.35, Sand: 0.05, Snow: 0, Ice: 0,
  },
};
const TAKE_ELSE: Readonly<Record<ColdSeason, number>> = { winter: 0.6, autumn: 0.2 };
export const seasonTake = (season: ColdSeason, type: string): number => SEASON_TAKE[season][nameOf(type)] ?? TAKE_ELSE[season];

type Rgb = readonly [number, number, number];
const mix3 = (a: Rgb, b: Rgb, t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** The snow of a flat picture (0..255): the lightest ground on it, but well short of the white that the view's frame and the markers are drawn in. */
export const FLAT_SNOW: Rgb = [164, 177, 196];
/** The water of a flat picture in a season. */
export const FLAT_WATER: Readonly<Record<ColdSeason, Rgb>> = { winter: [40, 72, 98], autumn: [48, 88, 110] };

/**
 * A ground's colour in a flat picture of the map (the minimap, the editor's previews) in a season: the mean colour of its paint (0..255 channels), under its share of snow in winter, its green
 * turned to straw and its leaves on it in autumn. The same rules the ground's shader follows, without the parts that vary from place to place.
 */
export function seasonFlat(season: MapSeasonV0, type: string, rgb: Rgb): [number, number, number] {
  if (season === 'summer') return [rgb[0], rgb[1], rgb[2]];
  const lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  const green = Math.min(1, Math.max(0, (rgb[1] - Math.max(rgb[0] * 0.96, rgb[2])) / 26));
  const take = seasonTake(season, type);
  if (season === 'winter') {
    const bare = mix3(mix3(rgb, [lum * 1.2, lum * 1.02, lum * 0.74], green * 0.9), [lum * 0.96, lum * 0.95, lum * 0.96], 0.4);
    return mix3(bare, FLAT_SNOW, nameOf(type) === 'Cliff' ? 0.12 : Math.min(1, Math.max(0, (take - 0.28) / 0.5)));
  }
  const turned = mix3(rgb, [lum * 1.5, lum * 1.14, lum * 0.5], green * 0.92);
  return take < 0 ? mix3(turned, [150, 84, 36], -take * 0.5) : mix3(turned, [156, 96, 36], take * 0.35);
}
