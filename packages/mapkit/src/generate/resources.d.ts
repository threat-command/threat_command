import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import type { ArcPair, LaneGraph } from './lanes';
import type { ObjectSink } from './objects';
import type { ResolvedSettings } from './frame';
import type { SymGroup } from './symmetry';
import type { Starts } from './starts';
/** Offset of a site from its lane's centre line; inside the cleared floor. */
export declare const SITE_OFFSET = 30;
/** A point `d` along a polyline offset sideways: positive is to the right of the direction of travel. */
export declare function beside(poly: readonly PtV0[], d: number, side: number): PtV0;
/** The starts that stand for their orbit: every start for a Wild map, otherwise the representatives (the sink copies each item to its images). */
export declare function reps(g: SymGroup, n: number, st: Starts): number[];
export declare function arcsOf(lg: LaneGraph, start: number): {
    next: ArcPair | undefined;
    prev: ArcPair | undefined;
};
export declare function placeResources(g: SymGroup, palette: MapPaletteV0, st: Starts, lg: LaneGraph, s: ResolvedSettings, rng: Rng, sink: ObjectSink): PtV0[];
