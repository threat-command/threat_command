// SPDX-License-Identifier: GPL-3.0-or-later
// Derived from EA's GeneralsMD module and INI file structure (the module map and file-kind tables) (Command & Conquer Generals Zero Hour source, Copyright 2025 Electronic Arts Inc., GPL-3.0-or-later with additional terms).
// Modified: ported to TypeScript. See LICENSE and NOTICE.
// Milestone 2 phase-0 contracts (docs/plans/milestone-2.md section 5.2). Types only, plus FILE_OF_KIND.
// Implementations: moduleMap.ts (WP-C), source/ ledger.ts cursor.ts buildRuleset.ts (WP-A),
// map/ (WP-B), inventory/ (WP-C).
import type { CsfTable, IniBlock, IniField, Vfs } from '@threat-command/formats';
import type { RulesKindV3, RulesFileV0, RulesFileV2, RulesFileV3, UnmappedEntryV0, SkinUnmappedFileV0, ProvenanceFileV0, RulesReportV0, DispositionV0 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import type { SkirmishAiLedgerRow } from './map/skirmishAi';

// ── module map (WP-C owns the table) ─────────────────────────────────────────────
export type ModuleSlot = 'behavior' | 'body' | 'draw' | 'clientUpdate';
export type ModuleInterface = 'update' | 'die' | 'damage' | 'create' | 'collide' | 'body' | 'contain'
  | 'upgrade' | 'specialPower' | 'destroy' | 'draw' | 'clientUpdate';
export interface ModuleMapRow {
  zh: string;                          // EA module name, case-sensitive ('SlowDeathBehavior')
  slot: ModuleSlot;
  interfaces: readonly ModuleInterface[];   // EA getInterfaceMask(), resolved through the class hierarchy
  isAi: boolean;                       // EA isAiModuleData()
  type: string;                        // engine component type: 'family' or 'family.variant'
  domain: 'rules' | 'skin';
  status: 'unported' | 'partial' | 'ported' | 'native';   // v1: the M4 component set is ported or partial (a native mapper exists), everything else unported
  effort: 'S' | 'M' | 'L' | 'XL';      // from EA LOC: ≤150, ≤400, ≤900, >900
  eaLoc: number; source: string;       // EA .cpp, relative to GeneralsMD/Code
  cards: readonly string[];            // docs/units card stems that rely on this component
  /** Why a `partial` row is partial (Milestone 6b integration: every registered factory is ported or partial, and a partial one says what is missing). */
  note?: string;
}
export type ModuleLookup = (zh: string) => ModuleMapRow | undefined;

// ── resolved source (WP-A) ───────────────────────────────────────────────────────
export type EntryKind = 'object' | 'weapon' | 'armor' | 'locomotor' | 'upgrade' | 'science' | 'specialPower'
  | 'commandSet' | 'command' | 'objectCreationList' | 'faction' | 'gameData' | 'crateData';
export const FILE_OF_KIND: { readonly [K in EntryKind]: Exclude<RulesKindV3, 'skirmishAi'> } = {
  object: 'objects', weapon: 'weapons', armor: 'armors', locomotor: 'locomotors', upgrade: 'upgrades',
  science: 'sciences', specialPower: 'specialPowers', commandSet: 'commandSets', command: 'commands',
  objectCreationList: 'objectCreationLists', faction: 'factions', gameData: 'gameData', crateData: 'crates',
};
/** A ruleset file at either schema. */
export type RulesFile = RulesFileV0 | RulesFileV2 | RulesFileV3;
export interface Sourced<T> { node: T; file: string }        // IniField/IniBlock carry their own line numbers
export interface PropertyRef { file: string; line: number; key: string; store: string }
export interface ResolvedModule { slot: ModuleSlot; zh: string; tag: string; block: Sourced<IniBlock>; inherited: boolean }
export interface ResolvedEntry {
  kind: EntryKind;
  name: string;                         // as defined (case kept); the id is 'zh.' + name
  source: { file: string; line: number; endLine: number };
  copiedFrom: string | null;
  redefinedAt: { file: string; line: number }[];
  builtin: boolean;                     // Upgrade_Veterancy_*: created in code, no source block
  /** Effective top-level fields in effect order: last-wins keys keep their winning occurrence only;
   *  sequence keys (KindOf, WeaponBonus, Armor …) keep every occurrence; keyed keys (Locomotor) keep the winner per key. */
  fields: readonly Sourced<IniField>[];
  /** Effective nested non-module blocks in order (WeaponSet, ArmorSet, Prerequisites, UnitSpecificSounds, OCL nuggets …). */
  blocks: readonly Sourced<IniBlock>[];
  /** Objects: effective modules after copy-clearing, in EA module order. Other kinds: []. */
  modules: readonly ResolvedModule[];
}
export interface RulesSource {
  entries: readonly ResolvedEntry[];    // sorted by kind (EntryKind order above), then name (UTF-16)
  properties: readonly PropertyRef[];   // every field line inside every loaded rules block, once
  superseded: readonly PropertyRef[];   // lines the game overrides or clears for at least one entry: last-wins losers,
                                        // copied modules and sets an entry clears, definitions a later one replaces
  diagnostics: Diagnostic[];
}

// ── property ledger and cursors (WP-A) ──────────────────────────────────────────
export interface PropertyLedger {
  mark(file: string, line: number, d: DispositionV0): void;   // any number of times, from any entry
  summary(source: RulesSource): { total: number; by: Record<DispositionV0, number>; unaccounted: PropertyRef[] };
}
export interface BlockCursor {
  /** last effective field with this key (case-insensitive); marks it native */
  take(key: string): IniField | undefined;
  /** every effective field with this key, in order; marks them native */
  takeAll(key: string): IniField[];
  /** child blocks of this type, as cursors; marks nothing until their own take/rest */
  blocks(type: string): BlockCursor[];
  /** child blocks whose type is any of `types`, in source order (an object creation list's nuggets); same claiming as `blocks` */
  childBlocks(types: readonly string[]): BlockCursor[];
  readonly header: readonly string[];   // block type and args
  /** every field and child block not yet taken, verbatim, split by domain; marks them unmapped / skin */
  rest(domain: (keyOrBlockType: string, isBlock: boolean) => 'rules' | 'skin'): { rules: UnmappedEntryV0[]; skin: UnmappedEntryV0[] };
}
export interface EntryCursor extends BlockCursor {
  readonly entry: ResolvedEntry;
  /**
   * v1: a cursor over the module's own fields and nested blocks, for component mappers that take native fields
   * (including fields of nested blocks such as `Turret`). The caller finishes with `rest`.
   */
  moduleCursor(m: ResolvedModule): BlockCursor;
  /** verbatim module minus `taken` keys, marked unmapped (rules) or skin by the module's domain */
  module(m: ResolvedModule, takenKeys: readonly string[]): { taken: IniField[]; unmapped: UnmappedEntryV0[] };
}

// ── mappers (WP-B) ───────────────────────────────────────────────────────────────
export interface IdIndex { has(kind: EntryKind, name: string): boolean; caseInsensitive(kind: EntryKind, name: string): string | undefined }
/** The PlayerTemplate an object's `Side` belongs to: `id` is the faction entry id ('zh.' + template name), `baseSide` its engine base side. */
export interface SideTemplate { id: string; baseSide: string }
export interface MapContext {
  text: CsfTable | null; ids: IdIndex; modules: ModuleLookup; diag(d: Diagnostic): void; unresolved(field: string, target: string): void;
  /** Side -> faction template, first template declaring the side (case-insensitive). Optional: without it objects map to faction 'unknown'. `createSideLookup` in map/factions builds it. */
  sideTemplate?(side: string): SideTemplate | undefined;
  /** Which ruleset schema to write: 1 (default) maps components and the v1 weapon and locomotor fields, 0 reproduces gen.rules/0 (used to build v0 packs for migration tests), 2 maps the Milestone 5 natives and components, 3 the Milestone 6 ones (AIData and vision globals, the M6 component set, the skirmish AI), 4 the Milestone 6b ones (the M6b component set, the special-power view fields, the faction purchase sets, the DeliverPayload creation-list step). */
  rulesSchema?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  /**
   * The bind-pose bones of a model (`BoneLookup`), for the dock and exit geometry of schema 2. Absent: geometry is `null`
   * (the model cannot be consulted), the case of `threat-command migrate-rules --to 2` without `--data`.
   */
  bones?: BoneLookup;
  /** Schema 3: where the gameData mapper leaves the AIData `SideInfo` and `SkirmishBuildList` blocks for the skirmish AI builder. */
  skirmishSource?: SkirmishSourceCollector;
  /** Schema 4: the `OuterBeamWidth` of the object's `W3DLaserDraw` (the Particle Uplink Cannon's damage radius comes from its `ParticleBeamLaserName` object's beam); undefined when it has none. */
  laserOuterWidth?(object: string): number | undefined;
}
/**
 * The AIData blocks the gameData mapper hands the skirmish AI builder (Milestone 6): each `SideInfo <side>` and `SkirmishBuildList <side>`
 * block as a cursor plus where it is written. Filled while `gameData` is mapped, read once afterwards; every cursor must get a `rest`.
 */
export interface SkirmishSourceBlock { cursor: BlockCursor; file: string; line: number; endLine: number }
export interface SkirmishSourceCollector { sideInfo: SkirmishSourceBlock[]; buildLists: SkirmishSourceBlock[] }
export interface Point3 { x: number; y: number; z: number }
/** Bone name (lower case) to its position in the model's own space at the bind pose (EA `getPristineBonePositions`). */
export type ModelBones = ReadonlyMap<string, Point3>;
/** `model` is an INI model name, lower case. undefined: no such model, or it has no hierarchy. */
export type BoneLookup = (model: string) => ModelBones | undefined;
/** Per store: every key / block type EA's parse table accepts → where it goes (plan section 6.5). */
export type KeyDomain = 'native' | 'rules' | 'skin';
export type DomainTable = { readonly [K in EntryKind]: { readonly keys: Readonly<Record<string, KeyDomain>>; readonly blocks: Readonly<Record<string, KeyDomain>> } };
export interface Mapped { entry: { id: string }; skin: UnmappedEntryV0[] }
export type Mapper = (cur: EntryCursor, ctx: MapContext) => Mapped;
export type MapperTable = { readonly [K in EntryKind]: Mapper };

// ── assembly (WP-A) ──────────────────────────────────────────────────────────────
export interface RulesetBuild {
  files: ReadonlyMap<RulesKindV3, RulesFile>;
  skinUnmapped: SkinUnmappedFileV0; provenance: ProvenanceFileV0; report: RulesReportV0;
  /** Schema 3: the skirmish AI of each faction in numbers, with the kinds no interpreter implements (the import prints it). */
  ai?: SkirmishAiLedgerRow[];
}

// ── inventory (WP-C) ─────────────────────────────────────────────────────────────
export interface InventoryRow { zh: string; slot: ModuleSlot; declarations: number; objects: string[]; effectiveObjects: number; reachable: { allPlayable: number; usaChina: number }; row: ModuleMapRow | undefined }
/** `fieldKeys`: top-level field keys (`block: false`) and block types, module slots included (`block: true`), per store (an EntryKind),
 *  counted over effective entries. `generator` and `profile` are header text only. */
export interface Inventory {
  fingerprint: string; generator: string; profile: string; totals: Record<string, number>; rows: InventoryRow[];
  fieldKeys: { store: string; key: string; block: boolean; count: number; domain: KeyDomain | 'unknown' }[]; missingRows: string[];
}
