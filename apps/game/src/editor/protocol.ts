// Messages of the editor's map worker (docs/plans/maps-2050.md MK-10): compile, analyse and generate off the page thread. The worker holds no state between requests: the page sends
// the open map's source each time, so a stale answer is dropped by the page and the worker can never disagree with the document.
import type { MapAnalysis } from '@threat-command/mapkit';
import type { MapBiomeV0, MapGenSettingsV0, MapLookV1, MapPaletteV0, MapSrcV0 } from '@threat-command/packs';
import type { GeneratedMapResult } from '../maps/protocol';

/** A source folder as structured clone carries it (the PNG codec is not needed: the rasters go as they are in memory). */
export interface FolderPayload { doc: MapSrcV0; height: Uint16Array; paint: Uint8Array; passability: Uint8Array }

/** How much checking a compile also does. `fast` is the live set (connectivity, starts, budget, AI paths); `full` adds the ruleset's checks (content roles, the AI's build-list fit). */
export type Analyse = 'none' | 'fast' | 'full';

export type EditorRequest =
  | { id: number; kind: 'compile'; folder: FolderPayload; palette: MapPaletteV0; analyse: Analyse; /** Include the pack files (test-play needs them, the live check does not). */ pack: boolean }
  | { id: number; kind: 'generate'; settings: MapGenSettingsV0; palette: MapPaletteV0; biome: MapBiomeV0; mapId?: string; title?: string; author?: string };

export interface DerivedAiView {
  paths: { label: string; target: number; points: [number, number][] }[];
  areas: { name: string; points: [number, number][] }[];
  issues: string[];
}

export interface CompileResponse {
  kind: 'compile';
  logicHash: string; lookHash: string; sourceHash: string;
  look: MapLookV1;
  ai: DerivedAiView;
  /** Texture slots counted for the budget. */
  report: MapAnalysis | null;
  /** Present when the request asked for the pack. */
  result: GeneratedMapResult | null;
  ms: { compile: number; analyse: number };
}

export interface GenerateResponse {
  kind: 'generate';
  folder: FolderPayload;
  ms: number;
}

export type EditorResponse =
  | { id: number; ok: true; value: CompileResponse | GenerateResponse }
  | { id: number; ok: false; message: string };
