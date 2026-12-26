import type { MapBiomeV0, MapGenSettingsV0, MapPaletteV0 } from '@threat-command/packs';
import type { MapSrcFolder } from '../../source/folder';
export interface GenerateInputsV100 {
    settings: MapGenSettingsV0;
    palette: MapPaletteV0;
    biome: MapBiomeV0;
    /** `meta.id`, `title`, `author`; defaults are derived from the settings. */
    id?: string;
    title?: string;
    author?: string;
}
export declare function generateV100(inp: GenerateInputsV100): MapSrcFolder;
