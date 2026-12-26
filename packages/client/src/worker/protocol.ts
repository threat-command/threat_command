// Viewer <-> import worker protocol (docs/plans/milestone-1.md section 4.3).
import type { Diagnostic, LoadPlan, SkinDocId } from '@threat-command/importer';
import type { AudioEventsV0, MapIndexV0, SkinBindingsV0, UnitsFileV0 } from '@threat-command/packs';
import type { DirectoryInput } from '../data/directory';
import type { CacheRequest } from '../cache/fingerprint';

export type { DirectoryInput };

export type ToWorker =
  // `cache` turns the load cache on (src/cache): `version` names the importer build the page belongs to. Absent = import every time, as before.
  | { t: 'open'; reqId: number; zh: DirectoryInput; base: DirectoryInput | null; profile: 'stock' | 'installed'; cache?: CacheRequest }
  | { t: 'units'; reqId: number }
  | { t: 'convertUnit'; reqId: number; id: string }
  | { t: 'maps'; reqId: number }
  | { t: 'convertMap'; reqId: number; id: string }
  | { t: 'convertUnits'; reqId: number; ids: string[] }
  // Milestone 6: the install's audio catalogue (`gen.audio/0`, samples left in the install) and one sample as a playable WAV, on demand.
  | { t: 'audioCatalog'; reqId: number }
  | { t: 'audioSample'; reqId: number; path: string }
  // Look milestone (frozen after phase 0, so no package edits the protocol): any skin document the importer's registry builds (`key` for a keyed one such as a `.wnd` layout),
  // and any generated binary file of the skin pack (a texture, a music file) by its skin-pack-relative path.
  | { t: 'skinDoc'; reqId: number; doc: SkinDocId; key?: string }
  | { t: 'skinFile'; reqId: number; path: string };

export type FromWorker =
  | { t: 'opened'; reqId: number; plan: LoadPlan }
  | { t: 'units'; reqId: number; units: UnitsFileV0; bindings: SkinBindingsV0 }
  // `files` paths are relative to the SKIN pack root ('models/x.glb', 'visual-states/<id>.json', ...).
  // ArrayBuffers are transferred, not copied.
  | { t: 'unit'; reqId: number; id: string; files: [string, ArrayBuffer][]; diagnostics: Diagnostic[] }
  | { t: 'maps'; reqId: number; index: MapIndexV0 }
  // `files` paths are pack-qualified by the importer's pack names ('<maps pack>/maps/<slug>/map.json', '<skin pack>/terrain/<key>.png', ...).
  | { t: 'map'; reqId: number; id: string; files: [string, ArrayBuffer][]; objectIds: string[]; diagnostics: Diagnostic[] }
  // `files` paths are relative to the SKIN pack root, as for 'unit'.
  | { t: 'unitsConverted'; reqId: number; files: [string, ArrayBuffer][]; diagnostics: Diagnostic[] }
  | { t: 'audioCatalog'; reqId: number; events: AudioEventsV0 | null }
  | { t: 'audioSample'; reqId: number; path: string; bytes: ArrayBuffer | null }
  /** `json` is the document, or null when the registry has none for `doc` and `key`. */
  | { t: 'skinDoc'; reqId: number; doc: SkinDocId; key: string | null; json: unknown | null }
  | { t: 'skinFile'; reqId: number; path: string; bytes: ArrayBuffer | null }
  | { t: 'progress'; reqId: number; phase: string; done: number; total: number }
  | { t: 'error'; reqId: number; message: string };

/** Reply type that answers a request type. */
export type ReplyOf<T extends ToWorker> =
  T extends { t: 'open' } ? Extract<FromWorker, { t: 'opened' }>
  : T extends { t: 'units' } ? Extract<FromWorker, { t: 'units' }>
  : T extends { t: 'maps' } ? Extract<FromWorker, { t: 'maps' }>
  : T extends { t: 'convertMap' } ? Extract<FromWorker, { t: 'map' }>
  : T extends { t: 'convertUnits' } ? Extract<FromWorker, { t: 'unitsConverted' }>
  : T extends { t: 'audioCatalog' } ? Extract<FromWorker, { t: 'audioCatalog' }>
  : T extends { t: 'audioSample' } ? Extract<FromWorker, { t: 'audioSample' }>
  : T extends { t: 'skinDoc' } ? Extract<FromWorker, { t: 'skinDoc' }>
  : T extends { t: 'skinFile' } ? Extract<FromWorker, { t: 'skinFile' }>
  : Extract<FromWorker, { t: 'unit' }>;
