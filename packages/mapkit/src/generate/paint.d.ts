import type { MapBiomeV0 } from '@threat-command/packs';
import type { Frame } from './frame';
import type { SymGroup } from './symmetry';
import type { Terrain } from './height';
import type { WaterResult } from './water';
export declare function biomeTextures(b: MapBiomeV0): {
    type: string;
    tilesAcross: number;
}[];
export declare const SLOT: {
    readonly ground0: 0;
    readonly ground1: 1;
    readonly worn: 2;
    readonly rock: 3;
};
export declare function paintTerrain(g: SymGroup, f: Frame, t: Terrain, w: WaterResult, padRadius: number, seed: number): Uint8Array;
