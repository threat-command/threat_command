// What the App needs of alternative unit art (a game whose models are not the Zero Hour install's): kept apart from placeholder2050.ts so the App does not import that module statically.
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import type { PilePlace, ShotPoints } from '@threat-command/client/fx/muzzle';
import type { PropArtSource } from '../render/propArt';
import type { Priority } from '@threat-command/client/content/download';

/** Art the App draws instead of the Zero Hour data's: `alias` maps a template to a unit id, `load` reads that unit. */
export interface AltSkins {
  readonly label: string;
  readonly alias: Readonly<Record<string, string>>;
  /** Engine world units per model unit, by template; a template without an entry draws at 1 (Zero Hour's art is authored in world units). */
  readonly scale?: Readonly<Record<string, number>>;
  /** The unit id of the wreck a template leaves when it dies, by template. */
  readonly wreck?: Readonly<Record<string, string>>;
  /** Radians about the up axis the art is turned on its footprint, by template (the wreck takes its template's); a template without an entry is not turned. */
  readonly turn?: Readonly<Record<string, number>>;
  /** Model units the art is shifted in its own frame (x forward, y up, z right), by template (`unit-bindings.json` `offset`): a model whose blocking part is off its bounding-box centre. */
  readonly offset?: Readonly<Record<string, readonly [number, number, number]>>;
  /** Per-axis multipliers on `scale` in the model's own axes (x, up, z), by template (`unit-bindings.json` `stretch`): art drawn at another shape than it was made in (a wall segment); a template without an entry is scaled evenly. */
  readonly stretch?: Readonly<Record<string, readonly [number, number, number]>>;
  /** A colour multiplier (linear RGB) on a template's art, by template (`unit-bindings.json` `tint`); a template without an entry draws untinted. */
  readonly tint?: Readonly<Record<string, readonly [number, number, number]>>;
  /** Where a shot leaves the art of an armed template, by template (`unit-bindings.json` `muzzle`); a template without an entry has no data. */
  readonly muzzle?: Readonly<Record<string, ShotPoints>>;
  /** Where the crate pile of a supply source stands on its deck, by template (`unit-bindings.json` `pile`). */
  readonly pile?: Readonly<Record<string, PilePlace>>;
  /** Templates that deliberately have no model (a repair field, an eye, a charge): drawn as nothing, not as the stand-in (`unit-bindings.json` `noModel`). */
  readonly noModel?: ReadonlySet<string>;
  /** `priority`: how soon its download is wanted (content/download.ts `PRIORITY`). */
  load(id: string, priority?: Priority): Promise<LoadedUnit>;
  /** How soon the running match wants each unit's art, replacing the last answer. Absent when the art is all in the bundle. */
  demand?(units: ReadonlyMap<string, Priority>): void;
  /** Start fetching a unit's art now (the build button was pressed). Absent when the art is all in the bundle already. */
  prefetch?(unitId: string): void;
  /** What fetching a unit's art costs, in bytes (0 when it has none); with `groupOf`, the planner of the load screen's art (content/preload.ts) reads it. Absent when the art is all in the bundle. */
  bytesOf?(unitId: string): number;
  /** The download a unit's art belongs to: units that share one report the same key and are counted once. */
  groupOf?(unitId: string): string;
  /** Fetches these units' art now, on the load screen, and reports the fraction done (0..1) as groups arrive. Absent when the art is all in the bundle. */
  preload?(unitIds: readonly string[], onProgress: (fraction: number, waiting?: { done: number; total: number; files?: { done: number; total: number } }) => void): Promise<void>;
  /** The release's map-prop art (docs/plans/map-props-art.md 0): the map layer draws it instead of the stand-ins where it has a template. Absent without a release. */
  readonly props?: PropArtSource;
}

/** A build button was pressed for `template`: tell the art source to start fetching the unit that stands in for it (DS-3). Nothing happens without alternative art or for a template it does not name. */
export function prefetchArtFor(alt: AltSkins | null, template: string): void {
  const unit = alt?.alias[template];
  if (alt !== null && unit !== undefined) alt.prefetch?.(unit);
}
