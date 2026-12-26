import type { SimContent } from '@threat-command/sim';
import type { MapBiomeV0, MapPaletteV0 } from '@threat-command/packs';
import type { AnalysisHost } from '../src/analyze';
export declare const loadPalette: (id: string) => MapPaletteV0;
export declare const loadBiome: (file: string) => MapBiomeV0;
/** The ruleset's templates, compiled once. */
export declare function fixtureContent(): SimContent;
export declare function fixtureHost(): AnalysisHost;
