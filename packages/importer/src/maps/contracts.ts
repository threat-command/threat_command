// Map import contracts (Milestone 3 plan section 5.4). Browser-safe.
import type { CsfTable, Deflate, Vfs } from '@threat-command/formats';
import type { MapLookV0, MapV3 } from '@threat-command/packs';
import type { Diagnostic, GameData } from '../contracts';
import type { ConversionSession } from '../pipeline/session';

export interface MapListing { id: string; vfsPath: string; label: string | null; official: boolean; skirmish: boolean; players: number;
  /** playable world units x, y (the index entry's `size`) */ size: [number, number] }
/** `text` is the localisation table (null when the install has none); same type the unit catalog takes. */
export type ListMapsFn = (vfs: Vfs, text: CsfTable | null, opts?: { scope: 'official' | 'all' }) => Promise<{ maps: MapListing[]; diagnostics: Diagnostic[] }>;

export interface ConvertedMap {
  id: string;
  files: Map<string, Uint8Array>;                    // pack-qualified: 'zh-maps/maps/<slug>/map.json', 'zh-skin/terrain/<key>.png', …
  map: MapV3; look: MapLookV0;
  objectIds: string[];                               // distinct ruleset ids placed, sorted (the viewer converts their visual states)
  diagnostics: Diagnostic[];
}
export interface ConvertMapOptions { session?: ConversionSession; deflate?: Deflate; skip?: ReadonlySet<string> }
export type ConvertMapFn = (data: GameData, id: string, opts?: ConvertMapOptions) => Promise<ConvertedMap>;
