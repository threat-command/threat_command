// `threat-command migrate-rules --to 3` (Milestone 6 plan section 7.3 item 1, decision M6-D3): a gen.rules/2 pack to gen.rules/3.
// Lossless by construction, like the earlier steps: a v2 pack kept every line the v3 mappers need, verbatim in `unmapped`, so they run again over them.
//   - the 15 Milestone 6 module types a v2 pack names with an empty config (`flammable`, `stealth`, `parkingPlace` ...; 3,000+ components on the stock
//     install) are mapped from the lines left in their component's `unmapped`; the airfields' parking geometry needs the models' bones (`--data`);
//   - `gameData` gains `aiData` and `vision` from the `AIData` block and the fog keys its `unmapped` still holds (so these come from the pack itself);
//   - `skirmishAi.json` needs `SkirmishScripts.scb` of the install (`--data`): with it the entries come from a fresh build and the `SideInfo` and
//     `SkirmishBuildList` rows they consume leave the gameData leftovers, exactly as in a fresh import; without it the file is empty and the rows stay.
// With `--data` the result equals a fresh `threat-command import` byte for byte (acceptance criterion 4); without it the differences are the empty `skirmishAi.json`, the
// leftover AI rows and the airfields' empty geometry, and the log says so.
import type { IniBlock, IniEntry, IniField } from '@threat-command/formats';
import type { ComponentV0, GameDataEntryV2, GameDataEntryV3, ObjectEntryV2, RulesFileV2, RulesFileV3, RulesKindV3, SkirmishAiEntryV3, UnmappedEntryV0 } from '@threat-command/packs';
import { RULES_KINDS_V2, RULES_KINDS_V3, upgradeRulesFileV2 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { BlockCursorImpl } from './cursor';
import type { Child } from './cursor';
import type { BlockCursor, BoneLookup, EntryKind, IdIndex, MapContext, PropertyLedger } from './contracts';
import { FILE_OF_KIND } from './contracts';
import { COMPONENT_MAPPERS_V3, mapComponent } from './map/components/index';
import { restDomain } from './map/domains';
import { layered, mapAiData, mapVision } from './map/gameData';
import { Reader } from './map/reader';
import type { Where } from './map/reader';

export interface MigrateV3Input {
  /** The gen.rules/2 files by kind (all thirteen). */
  rules: ReadonlyMap<string, RulesFileV2>;
  /** The install's models' bones and the models each airfield draws (object id to default-state model names); absent without `--data`. */
  geometry?: { bones: BoneLookup; modelsOf: (objectId: string) => readonly string[] };
  /** What the install supplies (a fresh build's `skirmishAi` entries); absent without `--data`. */
  fromInstall?: { skirmishAi: readonly SkirmishAiEntryV3[] };
}

export interface MigrateV3Result {
  files: Map<RulesKindV3, RulesFileV3>;
  diagnostics: Diagnostic[];
  /** Components of a Milestone 6 type whose config is still empty after the migration (always 0: every one is mapped from its rows). */
  unmappedComponents: number;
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

/** The ids the pack defines, for the reference lookups made while remapping. */
function idIndexOf(files: ReadonlyMap<string, { entries: { id: string }[] }>): IdIndex {
  const exact = new Set<string>();
  const folded = new Map<string, string>();
  for (const kind of Object.keys(FILE_OF_KIND) as EntryKind[]) {
    for (const e of files.get(FILE_OF_KIND[kind])?.entries ?? []) {
      const name = e.id.startsWith('zh.') ? e.id.slice(3) : e.id;
      exact.add(`${kind}:${name}`);
      if (!folded.has(`${kind}:${name.toLowerCase()}`)) folded.set(`${kind}:${name.toLowerCase()}`, name);
    }
  }
  return {
    has: (kind, name) => exact.has(`${kind}:${name}`),
    caseInsensitive: (kind, name) => folded.get(`${kind}:${name.toLowerCase()}`),
  };
}

function migrateComponent(c: ComponentV0, ctx: MapContext, w: Where, models: () => readonly string[]): ComponentV0 {
  if (!COMPONENT_MAPPERS_V3[c.type] || Object.keys(c.config).length > 0) return c;
  const block = c.unmapped[0];
  const header = typeof block === 'object' ? block.block.split(' ') : [];
  const entries: UnmappedEntryV0[] = typeof block === 'object' ? [...block.entries] : [];
  const mapped = mapComponent(c.type, cursorOver(header, entries), ctx, w, models);
  if (!mapped) return c;
  return { key: c.key, type: c.type, config: mapped.config as unknown as ComponentV0['config'], unmapped: mapped.unmapped };
}

function migrateGameData(e: GameDataEntryV2, ctx: MapContext, consumeSkirmish: boolean): GameDataEntryV3 {
  const w: Where = { kind: 'gameData', name: e.id.replace(/^zh\./, ''), file: 'migrate' };
  const cur = cursorOver(['GameData', e.id], e.unmapped);
  const aiBlocks = cur.blocks('AIData');
  const aiData = mapAiData(new Reader(layered(aiBlocks), ctx, w));
  const vision = mapVision(new Reader(cur, ctx, w), ctx, w);
  const leftovers: UnmappedEntryV0[] = [];
  if (consumeSkirmish) {
    for (const b of aiBlocks) for (const type of ['SideInfo', 'SkirmishBuildList']) for (const side of b.blocks(type)) side.rest(() => 'rules');
  }
  const rest = cur.rest(restDomain('gameData'));
  leftovers.push(...rest.rules);
  for (const b of aiBlocks) {
    const left = b.rest(() => 'rules').rules;
    if (left.length > 0) leftovers.push({ block: b.header.join(' '), entries: left });
  }
  const { unmapped: _old, ...head } = e;
  return { ...head, aiData, vision, unmapped: leftovers };
}

export function migrateRulesV2ToV3(input: MigrateV3Input): MigrateV3Result {
  const diagnostics: Diagnostic[] = [];
  const ctx: MapContext = {
    text: null,
    ids: idIndexOf(input.rules),
    modules: () => undefined,
    diag: (d) => diagnostics.push(d),
    unresolved: () => undefined,
    rulesSchema: 3,
    ...(input.geometry ? { bones: input.geometry.bones } : {}),
  };
  const modelsOf = input.geometry?.modelsOf ?? ((): readonly string[] => []);
  const files = new Map<RulesKindV3, RulesFileV3>();
  for (const kind of RULES_KINDS_V2) {
    const file = input.rules.get(kind);
    if (file === undefined) throw new Error(`migrate-rules --to 3: the gen.rules/2 pack has no ${kind}.json`);
    const up = upgradeRulesFileV2(file);
    if (kind === 'objects') {
      up.entries = (file.entries as ObjectEntryV2[]).map((o) => {
        const w: Where = { kind: 'object', name: o.id.replace(/^zh\./, ''), file: 'migrate' };
        let cache: readonly string[] | undefined;
        const models = (): readonly string[] => (cache ??= modelsOf(o.id));
        return { ...o, components: o.components.map((c) => migrateComponent(c, ctx, w, models)) };
      });
    } else if (kind === 'gameData') {
      up.entries = (file.entries as GameDataEntryV2[]).map((g) => migrateGameData(g, ctx, input.fromInstall !== undefined));
    }
    files.set(kind, up);
  }
  const skirmishAi: SkirmishAiEntryV3[] = input.fromInstall === undefined ? [] : [...input.fromInstall.skirmishAi].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  files.set('skirmishAi', { schema: 'gen.rules/3', kind: 'skirmishAi', entries: skirmishAi });
  if (files.size !== RULES_KINDS_V3.length) throw new Error('migrate-rules --to 3: a kind is missing from the result');

  let unmappedComponents = 0;
  for (const o of (files.get('objects')?.entries ?? []) as ObjectEntryV2[]) {
    // `squish` has no fields: its config is legitimately empty
    for (const c of o.components) if (COMPONENT_MAPPERS_V3[c.type] && c.type !== 'squish' && Object.keys(c.config).length === 0) unmappedComponents++;
  }
  if (input.fromInstall === undefined) {
    diagnostics.push({
      severity: 'warning', code: 'migrate-v3-no-data',
      message: 'no --data: skirmishAi.json is empty (it needs SkirmishScripts.scb), the AIData side info and build lists stay in gameData\'s leftovers, and the airfields\' parking geometry is absent',
    });
  }
  return { files, diagnostics, unmappedComponents };
}
