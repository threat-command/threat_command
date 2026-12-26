import type { MapPaletteV0, MapSrcObjectV0, PtV0 } from '@threat-command/packs';
import type { Frame } from './frame';
import type { LaneGraph } from './lanes';
export declare function placeResources(f: Frame, palette: MapPaletteV0, starts: readonly PtV0[], g: LaneGraph, padRadius: number, expansions: number): MapSrcObjectV0[];
