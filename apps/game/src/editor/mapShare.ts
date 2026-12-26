// The editor's map share codec: which game a `.tcmap` may be made for in this build.
import { createShareCodec } from '@threat-command/mapkit';
import type { MapPaletteV0 } from '@threat-command/packs';
import { PALETTE_2050 } from '../ui/theme2050/maps';

/**
 * The codec the editor's map library packs and checks `.tcmap` files with. A copy of a core map asks for the 2050 palette and a map
 * generated in the editor asks for the editor's own (placeholder) one; the editor opens both, so a file of either is one of ours. A map
 * that asks for any other palette was made for another game and is refused. `palette` is the one the editor compiles with.
 */
export function editorShareCodec(palette: MapPaletteV0): ReturnType<typeof createShareCodec> {
  return createShareCodec({ palette, palettes: new Set([palette.id, PALETTE_2050]) });
}
