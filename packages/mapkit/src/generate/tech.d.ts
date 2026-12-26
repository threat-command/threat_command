import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import type { LaneGraph } from './lanes';
import type { ObjectSink } from './objects';
import type { ResolvedSettings } from './frame';
import type { SymGroup } from './symmetry';
export declare function placeTech(g: SymGroup, palette: MapPaletteV0, lg: LaneGraph, s: ResolvedSettings, sink: ObjectSink): PtV0[];
