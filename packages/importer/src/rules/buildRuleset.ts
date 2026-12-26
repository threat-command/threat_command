// Turns a resolved RulesSource into the v0 ruleset files, skin leftovers, provenance and report. WP-A.
import type { CsfTable, IniField, ScbFile } from '@threat-command/formats';
import type { FactionEntryV0, ObjectEntryV2, ProvenanceEntryV0, RulesKindV3, SkinUnmappedFileV0 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { FILE_OF_KIND } from './contracts';
import type { BoneLookup, DomainTable, EntryKind, IdIndex, MapContext, MapperTable, ModuleLookup, ResolvedEntry, RulesFile, RulesSource, RulesetBuild, SkirmishSourceCollector } from './contracts';
import { createCursor } from './cursor';
import { deriveHooks } from './hooks';
import { createLedger } from './ledger';
import { MAPPERS, DOMAINS, createSideLookup } from './map/index';
import { buildSkirmishAi } from './map/skirmishAi';
import { byKindThenId, provenanceEntry, provenanceFile } from './provenance';
import { buildReport } from './report';

export interface BuildRulesetOptions {
  text: CsfTable | null;
  modules: ModuleLookup;
  mappers?: MapperTable;
  /** per-store key tables used to count keys no table knows (default: the real tables) */
  domains?: DomainTable;
  generator: { name: string; version: string };
  /** 6 (default) writes gen.rules/6, which adds `gameData.hooks` and resolves the AI plans' command-button names to ids; 5 writes gen.rules/5, the GLA schema; 4 writes the Milestone 6b schema; 3 writes the previous schema, 2 and 1 the ones before it, 0 the first (no component configs, no v1 fields, no gameData), for migration tests */
  schema?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  /** Schema 3: the parsed `SkirmishScripts.scb`; absent, `skirmishAi.json` is written empty (a warning says so). */
  scripts?: ScbFile | null;
  /** bind-pose bones of the models, for the dock and container geometry of schema 2 (absent: geometry is null) */
  bones?: BoneLookup;
}

const KINDS: readonly EntryKind[] = Object.keys(FILE_OF_KIND) as EntryKind[];
const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function idIndex(source: RulesSource): IdIndex {
  const exact = new Set<string>();
  const folded = new Map<string, string>();
  for (const e of source.entries) {
    exact.add(`${e.kind}:${e.name}`);
    if (!folded.has(`${e.kind}:${e.name.toLowerCase()}`)) folded.set(`${e.kind}:${e.name.toLowerCase()}`, e.name);
  }
  return {
    has: (kind, name) => exact.has(`${kind}:${name}`),
    caseInsensitive: (kind, name) => folded.get(`${kind}:${name.toLowerCase()}`),
  };
}

/** The `OuterBeamWidth` of an object's `W3DLaserDraw` module, looked up in the resolved source (case-insensitive name). */
function laserWidthOf(source: RulesSource): (object: string) => number | undefined {
  let byName: Map<string, ResolvedEntry> | undefined;
  return (name) => {
    byName ??= new Map(source.entries.filter((e) => e.kind === 'object').map((e) => [e.name.toLowerCase(), e]));
    const draw = byName.get(name.toLowerCase())?.modules.find((m) => m.zh.toLowerCase() === 'w3dlaserdraw');
    const f = draw?.block.node.entries.find((e): e is IniField => e.kind === 'field' && e.key.toLowerCase() === 'outerbeamwidth');
    const v = f?.values[0] === undefined ? undefined : Number.parseFloat(f.values[0]);
    return v === undefined || Number.isNaN(v) ? undefined : v;
  };
}

export function buildRuleset(source: RulesSource, opts: BuildRulesetOptions): RulesetBuild {
  const mappers = opts.mappers ?? MAPPERS;
  const domains = opts.domains ?? DOMAINS;
  const ledger = createLedger();
  const ids = idIndex(source);
  const diagnostics: Diagnostic[] = [...source.diagnostics];
  const unresolved: RulesetBuild['report']['unresolvedRefs'] = [];

  const schema = opts.schema ?? 6;
  const kinds = KINDS.filter((k) => k !== 'crateData' || schema >= 2);
  const entries = new Map<RulesKindV3, { id: string }[]>(kinds.map((k) => [FILE_OF_KIND[k], []]));
  const skirmishSource: SkirmishSourceCollector = { sideInfo: [], buildLists: [] };
  const skin: SkinUnmappedFileV0['entries'] = [];
  const provenance: ProvenanceEntryV0[] = [];
  const knownKeys = new Map<EntryKind, { keys: Set<string>; blocks: Set<string> }>(
    KINDS.map((k) => [k, { keys: new Set(Object.keys(domains[k]?.keys ?? {}).map((x) => x.toLowerCase())), blocks: new Set(Object.keys(domains[k]?.blocks ?? {}).map((x) => x.toLowerCase())) }]),
  );
  const unknown = new Set<string>();
  const noRow = new Set<string>();

  // factions first: objects take their faction and general from the side lookup built from them
  let sideTemplate: MapContext['sideTemplate'];
  const factionEntries: FactionEntryV0[] = [];
  // schema 0 and 1 predate Rank.ini and CrateData: a gameData entry loses its Rank blocks, the crates are left out (these builds exist for migration tests)
  const loaded = source.entries
    .filter((e) => (schema === 0 ? e.kind !== 'gameData' : true) && (schema >= 2 || e.kind !== 'crateData'))
    .map((e) => (schema < 2 && e.kind === 'gameData' ? { ...e, blocks: e.blocks.filter((b) => b.node.type.toLowerCase() !== 'rank') } : e));
  const ordered = [...loaded.filter((e) => e.kind === 'faction'), ...loaded.filter((e) => e.kind !== 'faction')];
  for (const entry of ordered) {
    if (entry.kind !== 'faction' && !sideTemplate) sideTemplate = createSideLookup(factionEntries);
    const pending: { field: string; target: string }[] = [];
    const ctx: MapContext = {
      text: opts.text,
      ids,
      modules: opts.modules,
      rulesSchema: schema,
      ...(schema >= 3 ? { skirmishSource } : {}),
      ...(opts.bones ? { bones: opts.bones } : {}),
      sideTemplate,
      ...(schema >= 4 ? { laserOuterWidth: laserWidthOf(source) } : {}),
      diag: (d) => diagnostics.push(d),
      unresolved: (field, target) => pending.push({ field, target }),
    };
    const mapped = mappers[entry.kind](createCursor(entry, ledger, opts.modules), ctx);
    const id = mapped.entry.id;
    const fileKind = FILE_OF_KIND[entry.kind];
    entries.get(fileKind)!.push(mapped.entry);
    if (entry.kind === 'faction') factionEntries.push(mapped.entry as FactionEntryV0);
    if (mapped.skin.length > 0) skin.push({ kind: fileKind, id, entries: mapped.skin });
    for (const p of pending) unresolved.push({ kind: fileKind, id, field: p.field, target: p.target });

    const components = (mapped.entry as { components?: { key: string }[] }).components;
    provenance.push(provenanceEntry(entry, id, Array.isArray(components) ? new Set(components.map((c) => c.key)) : null));

    // keys and block types no domain table lists
    const known = knownKeys.get(entry.kind)!;
    for (const f of entry.fields) {
      const k = `${entry.kind}:${f.node.key.toLowerCase()}`;
      if (!known.keys.has(f.node.key.toLowerCase()) && !unknown.has(k)) {
        unknown.add(k);
        diagnostics.push({ severity: 'warning', code: 'unknown-key', message: `${entry.kind} key ${f.node.key} is in no domain table`, file: f.file, line: f.node.line });
      }
    }
    for (const b of entry.blocks) {
      const k = `${entry.kind}:block:${b.node.type.toLowerCase()}`;
      if (!known.blocks.has(b.node.type.toLowerCase()) && !unknown.has(k)) {
        unknown.add(k);
        diagnostics.push({ severity: 'warning', code: 'unknown-key', message: `${entry.kind} block ${b.node.type} is in no domain table`, file: b.file, line: b.node.line });
      }
    }
    for (const m of entry.modules) if (!opts.modules(m.zh)) noRow.add(m.zh);
  }

  for (const s of source.superseded) ledger.mark(s.file, s.line, 'superseded');

  // the skirmish AI of each playable faction (schema 3): the AIData blocks gameData left behind, SkirmishScripts.scb and the mapped objects and factions
  let ai: ReturnType<typeof buildSkirmishAi> | undefined;
  if (schema >= 3) {
    ai = buildSkirmishAi({
      scb: opts.scripts ?? null,
      collected: skirmishSource,
      objects: (entries.get('objects') as ObjectEntryV2[]).map((o) => ({ id: o.id, kinds: o.kinds })),
      factions: (factionEntries as unknown as { id: string; side: string }[]).map((f) => ({ id: f.id, side: f.side })),
      ids,
      diag: (d) => diagnostics.push(d),
      schema,
    });
    provenance.push(...ai.provenance);
  }

  // gen.rules/6: the slots of `gameData.hooks` are the ids of the upgrades and objects this pack defines
  if (schema >= 6) {
    const hooks = deriveHooks((entries.get('upgrades') ?? []).map((e) => e.id), (entries.get('objects') ?? []).map((e) => e.id));
    for (const e of entries.get('gameData') ?? []) (e as { hooks?: unknown }).hooks = hooks;
  }

  const files = new Map<RulesKindV3, RulesFile>();
  for (const kind of kinds) {
    if (schema === 0 && kind === 'gameData') continue;
    const fileKind = FILE_OF_KIND[kind];
    files.set(fileKind, { schema: `gen.rules/${schema}`, kind: fileKind, entries: entries.get(fileKind)!.sort(byId) } as RulesFile);
  }
  if (ai !== undefined) files.set('skirmishAi', { schema: `gen.rules/${schema}`, kind: 'skirmishAi', entries: ai.entries } as RulesFile);
  const skinUnmapped: SkinUnmappedFileV0 = { schema: 'gen.skin-unmapped/0', entries: [...skin].sort(byKindThenId) };

  const report = buildReport({
    generator: opts.generator,
    source,
    ledger,
    entryCounts: new Map([...files].map(([k, f]) => [k, f.entries.length])),
    unresolved: unresolved.sort((a, b) => byKindThenId(a, b) || (a.field < b.field ? -1 : a.field > b.field ? 1 : 0)),
    moduleTypesWithoutRow: noRow.size,
    unknownKeys: unknown.size,
    diagnostics,
  });
  return { files, skinUnmapped, provenance: provenanceFile(provenance), report, ...(ai ? { ai: ai.ledger } : {}) };
}
