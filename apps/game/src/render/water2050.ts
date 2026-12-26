// The 2050 game's water (docs/client/water-2050.md), chosen per game like its light (light2050.ts): the 2050 game draws lakes and rivers with the realistic look of
// @threat-command/client/map/water2050*, the Zero Hour game keeps EA's water exactly as it was. `?water=zh` in the 2050 game draws EA's look instead (a look or cost comparison).
import type { WaterStyle } from '@threat-command/client/map/water';

/** The water look of a game: '2050' only for the 2050 game, and there unless the URL asks for EA's (`?water=zh`). */
export function waterStyleFor(game: '2050' | 'zh', params: URLSearchParams): WaterStyle {
  if (game !== '2050') return 'zh';
  return params.get('water') === 'zh' ? 'zh' : '2050';
}
