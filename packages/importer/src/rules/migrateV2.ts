// `threat-command migrate-rules --to 2` (Milestone 5 plan section 7 item 6, decision M5-D8): a gen.rules/1 pack to gen.rules/2.
// Lossless by construction, like the 0 -> 1 step in `migrate.ts`: a v1 pack kept every line the v2 mappers need, verbatim
// in `unmapped`, so the v2 mappers run again over them. What is new is rebuilt from those lines:
//   - object natives and the Milestone 5 component configs (the dock and container geometry needs the install's models);
//   - the economy keys of `gameData`;
//   - the creation lists' `steps[]` (debris leaves `unmapped` for the skin).
// What a v1 pack never held comes from the install, when `--data` is given: `Rank.ini` (the ranks), `CrateData` (the
// `crates` kind) and the bones. Without it ranks are empty, `crates` is an empty file and every dock and container
// `geometry` is `null`, each with a warning. With it the result equals a fresh v2 import byte for byte.
import type { IniBlock, IniEntry, IniField } from '@threat-command/formats';
import type {
  ComponentV0, CrateEntryV2, GameDataEntryV0, GameDataEntryV2, ObjectCreationListEntryV0, ObjectEntryV0, ObjectEntryV2, RankV2, RulesFileV0, RulesFileV2,
  RulesKindV0, RulesKindV2, UnmappedEntryV0,
} from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { BlockCursorImpl } from './cursor';
import type { Child } from './cursor';
import type { BlockCursor, BoneLookup, EntryKind, IdIndex, MapContext, PropertyLedger } from './contracts';
import { FILE_OF_KIND } from './contracts';
import { COMPONENT_MAPPERS_V2, mapComponent } from './map/components/index';
import { restDomain } from './map/domains';
import { mapEconomy } from './map/gameData';
import { mapOclSteps } from './map/objectCreationLists';
import { mapObjectNatives } from './map/objectNatives';
import type { Where } from './map/reader';

/** The kinds a gen.rules/1 pack holds: the eleven of M2 and `gameData`. */
export const V1_KINDS: readonly RulesKindV0[] = [
  'objects', 'weapons', 'armors', 'locomotors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands',
  'objectCreationLists', 'factions', 'gameData',
];

/** A parsed gen.rules/1 `rules/<kind>.json`. */
export type RulesFileV1Like = RulesFileV0;

export interface MigrateV2Input {
  /** The v1 files by kind. */
  rules: ReadonlyMap<string, RulesFileV1Like>;
  /** True when the install is available, so dock and exit bones can be read; false leaves every `geometry` null with a warning. */
  withGeometry: boolean;
  /** The install's bones and the models each dock and container object draws (object id to default-state model names). Needs `withGeometry`. */
  geometry?: { bones: BoneLookup; modelsOf: (objectId: string) => readonly string[] };
  /** `CrateData` and `Rank.ini` of the install; absent without `--data`. */
  fromInstall?: { crates: readonly CrateEntryV2[]; ranks: readonly RankV2[] };
}

export interface MigrateV2Result {
  /** gen.rules/2 files for the v1 kinds plus `crates`, entries in their original order. */
  files: Map<RulesKindV2, { schema: 'gen.rules/2'; kind: RulesKindV2; entries: { id: string }[] }>;
  /** Presentation lines the v2 mappers moved out of `unmapped` (creation list debris ...), to merge into the skin leftovers. */
  skin: { kind: RulesKindV2; id: string; entries: UnmappedEntryV0[] }[];
  diagnostics: Diagnostic[];
}

const NULL_LEDGER: PropertyLedger = {
  mark: () => undefined,
  summary: () => ({ total: 0, by: { native: 0, unmapped: 0, skin: 0, superseded: 0 }, unaccounted: [] }),
};

/** A verbatim line or block back into the parser's shapes (tokens never contain spaces, so splitting is lossless). */
function toEntry(e: UnmappedEntryV0): IniEntry {
  if (typeof e === 'string') {
    const [key = '', ...values] = e.split(' ');
    const field: IniField = { kind: 'field', key, values, line: 0 };
    return field;
  }
  const [type = '', ...args] = e.block.split(' ');
  const block: IniBlock = { kind: 'block', type, args, line: 0, endLine: 0, entries: e.entries.map(toEntry) };
  return block;
}

function cursorOver(header: readonly string[], entries: readonly UnmappedEntryV0[]): BlockCursor {
  const children: Child[] = entries.map((e) => ({ node: toEntry(e), file: 'migrate' }));
  return new BlockCursorImpl(header, children, NULL_LEDGER);
}

/** The ids the pack defines, for reference lookups made while remapping. Crate ids are all assumed present without the install. */
function idIndexOf(files: ReadonlyMap<string, { entries: { id: string }[] }>, crates: readonly { id: string }[] | undefined): IdIndex {
  const exact = new Set<string>();
  const folded = new Map<string, string>();
  const add = (kind: EntryKind, id: string): void => {
    const name = id.startsWith('zh.') ? id.slice(3) : id;
    exact.add(`${kind}:${name}`);
    if (!folded.has(`${kind}:${name.toLowerCase()}`)) folded.set(`${kind}:${name.toLowerCase()}`, name);
  };
  for (const kind of Object.keys(FILE_OF_KIND) as EntryKind[]) {
    if (kind === 'crateData') continue;
    for (const e of files.get(FILE_OF_KIND[kind])?.entries ?? []) add(kind, e.id);
  }
  for (const c of crates ?? []) add('crateData', c.id);
  return {
    has: (kind, name) => (kind === 'crateData' && crates === undefined ? true : exact.has(`${kind}:${name}`)),
    caseInsensitive: (kind, name) => folded.get(`${kind}:${name.toLowerCase()}`),
  };
}

function migrateComponent(c: ComponentV0, ctx: MapContext, w: Where, models: () => readonly string[]): ComponentV0 {
  // only the Milestone 5 types: the Milestone 4 configs are already complete and their lines are no longer in `unmapped`
  if (!COMPONENT_MAPPERS_V2[c.type]) return c;
  const block = c.unmapped[0];
  const header = typeof block === 'object' ? block.block.split(' ') : [];
  const entries: UnmappedEntryV0[] = typeof block === 'object' ? [...block.entries] : [];
  const mapped = mapComponent(c.type, cursorOver(header, entries), ctx, w, models);
  if (!mapped) return c;
  return { key: c.key, type: c.type, config: mapped.config as unknown as ComponentV0['config'], unmapped: mapped.unmapped };
}

function migrateObject(e: ObjectEntryV0, ctx: MapContext, modelsOf: (id: string) => readonly string[]): ObjectEntryV2 {
  const w: Where = { kind: 'object', name: e.id.replace(/^zh\./, ''), file: 'migrate' };
  const cur = cursorOver(['Object', e.id], e.unmapped);
  const natives = mapObjectNatives(cur, ctx, w);
  const { components, unmapped: _old, ...head } = e;
  let cache: readonly string[] | undefined;
  const models = (): readonly string[] => (cache ??= modelsOf(e.id));
  const migrated = components.map((c) => migrateComponent(c, ctx, w, models));
  const rest = cur.rest(restDomain('object'));
  return { ...head, ...natives, components: migrated, unmapped: rest.rules };
}

export function migrateRulesV1ToV2(input: MigrateV2Input): MigrateV2Result {
  const diagnostics: Diagnostic[] = [];
  const skin: MigrateV2Result['skin'] = [];
  const ctx: MapContext = {
    text: null,
    ids: idIndexOf(input.rules, input.fromInstall?.crates),
    modules: () => undefined,
    diag: (d) => diagnostics.push(d),
    unresolved: () => undefined,
    rulesSchema: 2,
    ...(input.geometry ? { bones: input.geometry.bones } : {}),
  };
  if (!input.withGeometry) diagnostics.push({ severity: 'warning', code: 'migrate-no-geometry', message: 'no --data given: every dock and container geometry is null (bones are not in a rules pack)' });
  if (!input.fromInstall) diagnostics.push({ severity: 'warning', code: 'migrate-no-crates-ranks', message: 'no --data given: rules/crates.json is empty and gameData.ranks is [] (CrateData and Rank.ini are not in a v1 pack)' });
  const modelsOf = input.geometry?.modelsOf ?? ((): readonly string[] => []);

  const files = new Map<RulesKindV2, { schema: 'gen.rules/2'; kind: RulesKindV2; entries: { id: string }[] }>();
  for (const kind of V1_KINDS) {
    const file = input.rules.get(kind);
    if (!file) throw new Error(`migrate-rules: the v1 pack has no rules/${kind}.json`);
    let entries: { id: string }[] = file.entries;
    if (kind === 'objects') {
      entries = (file.entries as ObjectEntryV0[]).map((e) => migrateObject(e, ctx, modelsOf));
    } else if (kind === 'objectCreationLists') {
      entries = (file.entries as ObjectCreationListEntryV0[]).map((e) => {
        const w: Where = { kind: 'objectCreationList', name: e.id.replace(/^zh\./, ''), file: 'migrate' };
        const out = mapOclSteps(cursorOver(['ObjectCreationList', e.id], e.unmapped), ctx, w);
        if (out.skin.length > 0) skin.push({ kind: 'objectCreationLists', id: e.id, entries: out.skin });
        return { id: e.id, steps: out.steps, unmapped: out.rules };
      });
    } else if (kind === 'gameData') {
      entries = (file.entries as GameDataEntryV0[]).map((e) => {
        const w: Where = { kind: 'gameData', name: e.id.replace(/^zh\./, ''), file: 'migrate' };
        const cur = cursorOver(['GameData', e.id], e.unmapped);
        const economy = mapEconomy(cur, ctx, w);
        const { unmapped: _old, ...head } = e;
        const rest = cur.rest(restDomain('gameData'));
        const v2: GameDataEntryV2 = { ...head, ...economy, ranks: [...(input.fromInstall?.ranks ?? [])], unmapped: rest.rules };
        return v2;
      });
    }
    files.set(kind, { schema: 'gen.rules/2', kind, entries });
  }
  files.set('crates', { schema: 'gen.rules/2', kind: 'crates', entries: [...(input.fromInstall?.crates ?? [])].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) });
  return { files, skin, diagnostics };
}

export type { RulesFileV2 };
