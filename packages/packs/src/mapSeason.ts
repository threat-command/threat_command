// The season of a map (docs/formats/map-src.md "Season"): one word in the map's `meta`, look only. What each season looks like: seasonFlat.ts beside this for the flat pictures, packages/client/src/look/season.ts for the game.

/** The seasons a 2050 map can be drawn in (docs/formats/map-src.md "Season"). Look only: `summer` is the look every map had before seasons and the same as leaving the field out. */
export const MAP_SEASONS = ['summer', 'autumn', 'winter'] as const;
export type MapSeasonV0 = (typeof MAP_SEASONS)[number];
/** The season a document asks for: anything absent or unknown is summer. */
export const seasonOf = (v: unknown): MapSeasonV0 => (MAP_SEASONS as readonly unknown[]).includes(v) ? v as MapSeasonV0 : 'summer';
