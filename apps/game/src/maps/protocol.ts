// Messages of the map worker (generateWorker.ts) and what it returns.
import type { MapBiomeV0, MapGenSettingsV0, MapLookV1, MapPaletteV0, MapV4, RoadTypesV0 } from '@threat-command/packs';

export type MapRequest =
  | { id: number; kind: 'generate'; settings: MapGenSettingsV0; palette: MapPaletteV0; biome: MapBiomeV0; mapId?: string; version?: string; roadTypes?: RoadTypesV0 }
  /** A committed source folder (`map.json`, `height.png`, `paint.png`, `passability.png`), compiled as it is. */
  | { id: number; kind: 'source'; files: Record<string, Uint8Array>; palette: MapPaletteV0; roadTypes?: RoadTypesV0 };

export interface GeneratedMapResult {
  id: string;
  map: MapV4;
  look: MapLookV1;
  /** The runtime pack's files by pack path (`maps/<slug>/map.json`, `.../height.png`, `.../cells.png`, `roads.json`). */
  files: Record<string, Uint8Array>;
  /** North-first, one byte per sample: what `SimSetup.map` takes. */
  heights: Uint8Array;
  cliffs: Uint8Array;
  logicHash: string;
  lookHash: string;
  sourceHash: string;
  aiPaths: string[];
  aiIssues: string[];
  ms: { generate: number; compile: number };
  /** The map's source folder (map.json, height.png, paint.png, passability.png): what a save keeps so it can play this map after the generator changes. */
  source?: Record<string, Uint8Array>;
}

export type MapResponse = { id: number; ok: true; result: GeneratedMapResult } | { id: number; ok: false; message: string };
