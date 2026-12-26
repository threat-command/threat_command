import type { MapBiomeV0 } from '@threat-command/packs';
import type { Frame } from './frame';
import type { HeightFields } from './height';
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
export declare function paintTerrain(f: Frame, fields: HeightFields, padRadius: number, seed: number): Uint8Array;
