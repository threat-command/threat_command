import type { MapSrcRoadV0 } from '@threat-command/packs';
import type { Frame, ResolvedSettings } from './frame';
import type { LaneGraph } from './lanes';
import type { WaterResult } from './water';
export declare const ROAD_SPACING = 40;
export declare const DEFAULT_ROAD_TYPE = "generic.road.Dirt";
export declare function buildRoads(f: Frame, lg: LaneGraph, s: ResolvedSettings, w: WaterResult, type: string, uidStart?: number): MapSrcRoadV0[];
