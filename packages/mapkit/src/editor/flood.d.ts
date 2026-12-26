import type { MapSrcFolder } from '../source/folder';
import type { Pt } from './types';
/** The outline, in world units, of the ground below `height` that is connected to `at` over the playable samples. */
export declare function floodOutline(f: MapSrcFolder, at: Pt, height: number, op?: string): Pt[];
