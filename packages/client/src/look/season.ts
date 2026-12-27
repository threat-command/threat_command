// The seasons of the 2050 look (docs/formats/map-src.md, "Season"): what autumn and winter do to the ground, the trees, the water and the flat pictures of a map. A map names its season in
// `meta.season`; summer is no season at all, the look every map had before there were seasons, and draws exactly as it did. Pure numbers, no Babylon and no DOM, so it is tested in Node.
//
//   ?season=summer|autumn|winter    draws any 2050 map in a season, for checking a map before its season is saved (render only: the map, its hash and the sim do not change)
//
// A season is a look over whatever the map is made of, never another map: the paint, the objects and the sim stay the same, so a temperate and an arid map both have all three.
import { MAP_SEASONS, seasonOf, type MapSeasonV0 } from '@threat-command/packs';
// how much of a season each ground takes, and the colours of the flat pictures: shared with the map tools (packages/packs/src/seasonFlat.ts)
export { FLAT_SNOW, FLAT_WATER, SEASON_TAKE, seasonFlat, seasonTake, type ColdSeason } from '@threat-command/packs';

export type SeasonId = MapSeasonV0;

/** The season a 2050 map is drawn in: `?season=` when it names one, else the map's own. */
export function seasonFromSearch(search: string, own: unknown): SeasonId {
  const asked = new URLSearchParams(search).get('season');
  return asked !== null && (MAP_SEASONS as readonly string[]).includes(asked) ? asked as SeasonId : seasonOf(own);
}
export const seasonFromLocation = (own: unknown): SeasonId => seasonFromSearch(typeof location === 'undefined' ? '' : location.search, own);

/** What stands bare or turns: broad-leaved trees and bushes. Pines and clipped hedges keep their green all year. */
const EVERGREEN = /Pine|Fir|Spruce|Hedge/;
const LEAFY = /^u2050\.prop\.(Tree(?!Dead)|Bush|Hedge)/;

/**
 * The foliage code of a prop instance, carried in its colour's alpha (propTint.ts): 1 nothing grows on it, 1.25 needles, 2 to 3 leaves, the part after 2 being which colour of the autumn its
 * leaves have. Birches turn yellow, oaks anything from gold to crimson, bushes rust.
 */
export function foliageCode(template: string, roll: number): number {
  if (!LEAFY.test(template)) return 1;
  if (EVERGREEN.test(template)) return 1.25;
  const r = Math.min(0.999, Math.max(0, roll));
  if (template.includes('Birch')) return 2 + r * 0.3;
  if (template.includes('Bush')) return 2 + 0.3 + r * 0.5;
  return 2 + r;
}

/**
 * The low and high ground of a map for the winter look, from its height samples (`scale` world units a step): the 8th and 92nd percentile of the playable area, and how strongly the two are
 * told apart, 0 on ground whose heights differ by 12 units or less (rolling country keeps one snow) up to 1 from 30 units (a cliff's worth).
 */
export function groundLevels(heights: Uint8Array, samplesX: number, samplesY: number, border: number, scale: number): [low: number, high: number, strength: number] {
  const count = new Array<number>(256).fill(0);
  let total = 0;
  for (let y = border; y < samplesY - border; y++) for (let x = border; x < samplesX - border; x++) { count[heights[y * samplesX + x]!]!++; total++; }
  const at = (share: number): number => { let seen = 0; for (let h = 0; h < 256; h++) { seen += count[h]!; if (seen > total * share) return h * scale; } return 0; };
  const low = at(0.08);
  const high = at(0.92);
  const t = Math.max(0, Math.min(1, (high - low - 12) / 18));
  return [low, high, t * t * (3 - 2 * t)];
}
