// Owner: WP-B (Models in motion, shadows, special draws and road junctions). `TrackMarks = <texture>` of a draw module (192 in stock) as `trackMarks` of a v1 part (W3DModelDraw.cpp:1214,
// `W3DTerrainTracks.cpp`).
import type { TrackMarksV1 } from '@threat-command/packs';
import { textureKey } from '../../convert/textures';
import { text } from './fields';
import type { Fields } from './fields';

export function buildTrackMarks(fields: Fields): TrackMarksV1 | null {
  const name = text(fields, 'TrackMarks');
  if (name === null) return null;
  return { texture: name.toLowerCase(), asset: `textures/${textureKey(name)}.png` };
}
