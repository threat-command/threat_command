import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import type { Frame } from './frame';
export declare const PAD_MARGIN = 60;
export interface Starts {
    starts: PtV0[];
    padRadius: number;
}
export declare function placeStarts(f: Frame, palette: MapPaletteV0, rng: Rng): Starts;
