import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import { PAD_MARGIN } from '../geometry';
import type { Frame, ResolvedSettings } from './frame';
import type { SymGroup } from './symmetry';
export { PAD_MARGIN };
/** The least distance between two starts, in pad radii, and from a start to the map edge (pad radius plus this margin). */
export declare const MIN_SPACING_PADS = 3;
export declare const EDGE_MARGIN = 100;
export interface Starts {
    /** In player order: player p (1-based) is `starts[p - 1]`. */
    starts: PtV0[];
    /** The start the position is the image of (its orbit representative), and the element of G that maps the representative to it. */
    rep: number[];
    elem: number[];
    /** Team index per player, or null. */
    teams: (number | null)[];
    padRadius: number;
}
export declare function placeStarts(g: SymGroup, f: Frame, palette: MapPaletteV0, rng: Rng, s: Pick<ResolvedSettings, 'players' | 'teams'>): Starts;
