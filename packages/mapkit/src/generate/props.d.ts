import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import type { Rng } from '@threat-command/sim';
import type { Frame, ResolvedSettings } from './frame';
import type { ObjectSink } from './objects';
import type { SymGroup } from './symmetry';
import type { Terrain } from './height';
import type { WaterResult } from './water';
/** Props are capped well under the analyser's soft object budget (2,000) so supplies and tech never push a map over it. */
export declare const PROP_CAP = 1200;
export declare function placeProps(g: SymGroup, f: Frame, palette: MapPaletteV0, biome: string, s: ResolvedSettings, t: Terrain, w: WaterResult, padRadius: number, avoid: readonly PtV0[], rng: Rng, sink: ObjectSink): number;
