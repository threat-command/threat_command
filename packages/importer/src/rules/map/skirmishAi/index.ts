// The `skirmishAi` kind (gen.rules/3, plan 7.3 item 4, decision M6-S1): per playable faction, the `AIData` side info and build list, the team templates and
// the compiled skirmish scripts, so the sim's AI player is driven by data and the engine never sees a Zero Hour name.
//
// Inputs: the `SideInfo <side>` and `SkirmishBuildList <side>` blocks the gameData mapper left in `ctx.skirmishSource` (cursors, so the property ledger sees
// every line), `SkirmishScripts.scb` read by @threat-command/formats, the mapped object and faction entries (kinds, sides) and the id index. Faction `zh.Faction<X>`
// pairs with the script list `Skirmish<X>`; its AIData blocks are those named like the faction's side.
import type { ScbFile } from '@threat-command/formats';
import type { AiBuildEntryV3, AiTeamV3, ProvenanceEntryV0, SkirmishAiEntryV3, UnmappedEntryV0 } from '@threat-command/packs';
import type { Diagnostic } from '../../../contracts';
import type { EntryKind, IdIndex, MapContext, SkirmishSourceBlock, SkirmishSourceCollector } from '../../contracts';
import { Reader } from '../reader';
import type { Where } from '../reader';
import { scanReal } from '../tokens';
import { compileList } from './scripts';
import type { ScriptDiag } from './scripts';
import { compileTeam, teamOwner } from './teams';

export interface SkirmishAiInputs {
  /** The parsed `SkirmishScripts.scb`, or null when the install has none (no scripts, teams or script-driven behaviour; the AIData is still read). */
  scb: ScbFile | null;
  collected: SkirmishSourceCollector;
  /** Every mapped object entry: its id and engine kinds (the command centre anchors a build list). */
  objects: readonly { id: string; kinds: readonly string[] }[];
  /** Every mapped faction: its id and its side (`america`; the AIData blocks are keyed by it). */
  factions: readonly { id: string; side: string }[];
  ids: IdIndex;
  diag(d: Diagnostic): void;
  /** The ruleset schema being written (5 gives the nine GLA kinds their rows, 6 resolves command-button names to ids). */
  schema?: number;
}

/** What the import prints and the report keeps per faction (the "ledger" of unsupported kinds, plan 7.3 item 4). */
export interface SkirmishAiLedgerRow {
  faction: string;
  scripts: number;
  teams: number;
  buildEntries: number;
  unsupported: { kind: string; scripts: number }[];
}

export interface SkirmishAiBuild {
  entries: SkirmishAiEntryV3[];
  provenance: ProvenanceEntryV0[];
  ledger: SkirmishAiLedgerRow[];
}

const where: Where = { kind: 'gameData' satisfies EntryKind, name: 'GameData', file: 'data/ini/default/aidata.ini' };

interface SideParsed {
  gatherers: { easy: number; normal: number; hard: number };
  baseDefense: string | null;
  skillSets: string[][];
  unmapped: UnmappedEntryV0[];
  block: SkirmishSourceBlock;
}

function mapContext(inputs: SkirmishAiInputs): MapContext {
  return { text: null, ids: inputs.ids, modules: () => undefined, diag: inputs.diag, unresolved: () => undefined, rulesSchema: 3 };
}

function resolver(ids: IdIndex, kind: EntryKind): (name: string) => string | undefined {
  return (name) => {
    if (ids.has(kind, name)) return `zh.${name}`;
    const ci = ids.caseInsensitive(kind, name);
    return ci === undefined ? undefined : `zh.${ci}`;
  };
}

const key = (s: string): string => s.toLowerCase();

/** A `SideInfo <side>` block: gatherer counts per difficulty, the first base defence structure and the skill sets. */
function readSideInfo(b: SkirmishSourceBlock, ctx: MapContext, object: (n: string) => string | undefined, science: (n: string) => string | undefined): SideParsed {
  const w: Where = { ...where, file: b.file };
  const r = new Reader(b.cursor, ctx, w);
  const gatherers = { easy: r.int('ResourceGatherersEasy', 0), normal: r.int('ResourceGatherersNormal', 0), hard: r.int('ResourceGatherersHard', 0) };
  const defence = r.word('BaseDefenseStructure1');
  let baseDefense: string | null = null;
  if (defence !== undefined) {
    baseDefense = object(defence) ?? null;
    if (baseDefense === null) ctx.diag({ severity: 'warning', code: 'dead-ref', message: `SideInfo ${b.cursor.header[1]}: BaseDefenseStructure1 "${defence}" is not an object`, file: b.file });
  }
  const skillSets: string[][] = [];
  for (let i = 1; i <= 5; i++) {
    for (const set of b.cursor.blocks(`SkillSet${i}`)) {
      const names: string[] = [];
      for (const f of set.takeAll('Science')) {
        const name = f.values[0];
        if (name === undefined) continue;
        const id = science(name);
        if (id === undefined) ctx.diag({ severity: 'warning', code: 'dead-ref', message: `SideInfo ${b.cursor.header[1]} SkillSet${i}: no science named "${name}"`, file: b.file });
        names.push(id ?? `zh.${name}`);
      }
      const left = set.rest(() => 'rules').rules;
      skillSets.push(names);
      if (left.length > 0) ctx.diag({ severity: 'info', code: 'ai-skillset-leftover', message: `SideInfo ${b.cursor.header[1]} SkillSet${i} has lines the compiler does not read`, file: b.file });
    }
  }
  const left = b.cursor.rest(() => 'rules').rules;
  return { gatherers, baseDefense, skillSets, unmapped: left.length > 0 ? [{ block: b.cursor.header.join(' '), entries: left }] : [], block: b };
}

const COORD = /^([XY]):(.+)$/i;

/** `Location = X:501.22 Y:546.25` (INI::parseCoord2D). */
function readLocation(tokens: readonly string[], ctx: MapContext, file: string, what: string): { x: number; y: number } {
  const out = { x: 0, y: 0 };
  for (const tok of tokens) {
    const m = COORD.exec(tok);
    const v = m ? scanReal(m[2]) : undefined;
    if (!m || v === undefined) {
      ctx.diag({ severity: 'error', code: 'bad-value', message: `${what}: Location token "${tok}" is not X:n or Y:n`, file });
      continue;
    }
    if (m[1]!.toUpperCase() === 'X') out.x = v;
    else out.y = v;
  }
  return out;
}

interface BuildParsed { entries: AiBuildEntryV3[]; unmapped: UnmappedEntryV0[]; block: SkirmishSourceBlock }

/** A `SkirmishBuildList <side>` block: its `Structure <template>` entries, positions relative to the command centre of the list. */
function readBuildList(
  b: SkirmishSourceBlock, ctx: MapContext, object: (n: string) => string | undefined, isCommandCenter: (id: string) => boolean,
): BuildParsed {
  const w: Where = { ...where, file: b.file };
  const raw: { template: string; at: { x: number; y: number }; angleDeg: number; rebuilds: number; initiallyBuilt: boolean; automatic: boolean }[] = [];
  const unmapped: UnmappedEntryV0[] = [];
  for (const st of b.cursor.blocks('Structure')) {
    const name = st.header[1] ?? '';
    const r = new Reader(st, ctx, w);
    const id = object(name);
    const loc = st.take('Location');
    const at = readLocation(loc?.values ?? [], ctx, b.file, `${b.cursor.header.join(' ')} / Structure ${name}`);
    const entry = {
      at,
      rebuilds: r.int('Rebuilds', 0),
      angleDeg: r.real('Angle', 0),
      initiallyBuilt: r.bool('InitiallyBuilt', false),
      automatic: r.bool('AutomaticallyBuild', true),
    };
    const left = st.rest(() => 'rules').rules;
    if (left.length > 0) unmapped.push({ block: st.header.join(' '), entries: left });
    if (id === undefined) {
      ctx.diag({ severity: 'warning', code: 'dead-ref', message: `${b.cursor.header.join(' ')}: Structure "${name}" is not an object; the game skips it`, file: b.file });
      continue;
    }
    raw.push({ template: id, ...entry });
  }
  const rest = b.cursor.rest(() => 'rules').rules;
  if (rest.length > 0) unmapped.push(...rest);
  // AISkirmishPlayer::adjustBuildList translates every entry so the list's command centre (the last one, AISkirmishPlayer.cpp:1005-1012) lies on
  // the real one: positions are stored relative to it
  let anchor = { x: 0, y: 0 };
  const cc = [...raw].reverse().find((e) => isCommandCenter(e.template));
  if (cc !== undefined) anchor = cc.at;
  else ctx.diag({ severity: 'warning', code: 'ai-no-command-center', message: `${b.cursor.header.join(' ')} has no command centre entry; positions stay absolute`, file: b.file });
  const entries: AiBuildEntryV3[] = raw.map((e) => ({
    template: e.template,
    pos: { x: round(e.at.x - anchor.x), y: round(e.at.y - anchor.y) },
    angleDeg: e.angleDeg,
    rebuilds: e.rebuilds,
    initiallyBuilt: e.initiallyBuilt,
    automatic: e.automatic,
  }));
  return { entries, unmapped, block: b };
}

/** The INI writes positions with two decimals; the subtraction of two of them is rounded to four so double noise does not leak into the pack. */
const round = (v: number): number => Math.round(v * 1e4) / 1e4;

export function buildSkirmishAi(inputs: SkirmishAiInputs): SkirmishAiBuild {
  const ctx = mapContext(inputs);
  const object = resolver(inputs.ids, 'object');
  const upgrade = resolver(inputs.ids, 'upgrade');
  const science = resolver(inputs.ids, 'science');
  const specialPower = resolver(inputs.ids, 'specialPower');
  // gen.rules/6: a plan's command-button names become ruleset ids (an exact match only, as the sim's lookup was)
  const command = (name: string): string | undefined => (inputs.ids.has('command', name) ? `zh.${name}` : undefined);
  const kindsOf = new Map(inputs.objects.map((o) => [o.id, o.kinds] as const));
  const isCommandCenter = (id: string): boolean => kindsOf.get(id)?.includes('commandCenter') ?? false;

  // every AIData block is read once, whether or not a faction uses it, so no line stays unaccounted
  const sides = new Map<string, SideParsed>();
  for (const b of inputs.collected.sideInfo) {
    const parsed = readSideInfo(b, ctx, object, science);
    const side = key(b.cursor.header[1] ?? '');
    // the game keeps one SideInfo per side and lets a later block override the fields it names (AI::parseSideInfo)
    sides.set(side, parsed);
  }
  const lists = new Map<string, BuildParsed>();
  for (const b of inputs.collected.buildLists) {
    const parsed = readBuildList(b, ctx, object, isCommandCenter);
    const side = key(b.cursor.header[1] ?? '');
    if (!lists.has(side)) lists.set(side, parsed); // the game uses the first list of a side (AISkirmishPlayer::newMap)
    else inputs.diag({ severity: 'info', code: 'ai-duplicate-build-list', message: `a second SkirmishBuildList for ${b.cursor.header[1]} is ignored, as the game does`, file: b.file });
  }

  const entries: SkirmishAiEntryV3[] = [];
  const provenance: ProvenanceEntryV0[] = [];
  const ledger: SkirmishAiLedgerRow[] = [];
  const scb = inputs.scb;
  if (scb === null) {
    inputs.diag({ severity: 'warning', code: 'ai-no-scripts', message: 'the install has no Data/Scripts/SkirmishScripts.scb: skirmishAi.json is empty' });
    return { entries, provenance, ledger };
  }

  const factions = [...inputs.factions].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const faction of factions) {
    const suffix = faction.id.replace(/^zh\.Faction/, '');
    const listName = `Skirmish${suffix}`;
    const at = scb.playerNames.indexOf(listName);
    if (at < 0) continue; // observer, civilian, boss: no skirmish scripts
    const list = scb.lists[at]!;
    const side = sides.get(key(faction.side));
    const build = lists.get(key(faction.side));
    if (side === undefined) inputs.diag({ severity: 'warning', code: 'ai-no-side-info', message: `AIData has no SideInfo for ${faction.side} (${faction.id}); gatherers are 0` });
    if (build === undefined) inputs.diag({ severity: 'warning', code: 'ai-no-build-list', message: `AIData has no SkirmishBuildList for ${faction.side} (${faction.id}); the AI builds nothing` });

    const sink = (d: ScriptDiag): void => inputs.diag({ ...d, file: 'data/scripts/skirmishscripts.scb' });
    const compiled = compileList(list, {
      listName,
      v5: (inputs.schema ?? 3) >= 5,
      env: {
        object, upgrade, science, specialPower, ...((inputs.schema ?? 3) >= 6 ? { command } : {}),
        faction: (s) => inputs.factions.find((f) => key(f.side) === key(s))?.id,
        dead: (what, name) => inputs.diag({ severity: 'warning', code: 'ai-dead-ref', message: `${listName}: no ${what} named "${name}" in the install; the game skips it`, file: 'data/scripts/skirmishscripts.scb' }),
      },
      diag: sink,
    });

    const teams: AiTeamV3[] = scb.teams.filter((d) => teamOwner(d) === listName).map((d) => compileTeam(d, {
      object,
      dead: (what, name) => inputs.diag({ severity: 'warning', code: 'ai-dead-ref', message: `${listName}: team unit "${name}" is not an ${what}; the game skips it`, file: 'data/scripts/skirmishscripts.scb' }),
    }));
    const scriptNames = new Set(compiled.scripts.map((s) => s.name));
    for (const t of teams) {
      for (const [field, ref] of [['teamProductionCondition', t.productionCondition], ['teamOnCreateScript', t.onCreate], ['teamOnDestroyedScript', t.onDestroyed], ['teamOnIdleScript', t.onIdle],
        ...t.genericHooks.map((h) => ['teamGenericScriptHook', h] as const)] as const) {
        if (ref !== null && ref !== undefined && !scriptNames.has(ref)) {
          inputs.diag({ severity: 'warning', code: 'ai-dangling-script', message: `${listName}: team "${t.name}" ${field} names the script "${ref}", which the list does not define`, file: 'data/scripts/skirmishscripts.scb' });
        }
      }
    }

    const unmapped = [...(side?.unmapped ?? []), ...(build?.unmapped ?? [])];
    const entry: SkirmishAiEntryV3 = {
      id: faction.id,
      sideInfo: side === undefined
        ? { gatherers: { easy: 0, normal: 0, hard: 0 }, baseDefense: null, skillSets: [] }
        : { gatherers: side.gatherers, baseDefense: side.baseDefense, skillSets: side.skillSets },
      buildList: build?.entries ?? [],
      teams,
      scripts: compiled.scripts,
      objectLists: compiled.objectLists,
      attackPrioritySets: compiled.attackPrioritySets,
      unsupported: compiled.unsupported,
      unmapped,
    };
    entries.push(entry);
    const loc = build?.block ?? side?.block;
    provenance.push({
      kind: 'skirmishAi', id: faction.id, file: loc?.file ?? where.file, line: loc?.line ?? 0, endLine: loc?.endLine ?? 0, copiedFrom: null, redefinedAt: [], components: [],
    });
    ledger.push({ faction: faction.id, scripts: compiled.scripts.length, teams: teams.length, buildEntries: entry.buildList.length, unsupported: compiled.unsupported });
  }
  return { entries, provenance, ledger };
}

