// Test helpers for the rules mappers (WP-B): a ResolvedEntry built from a few lines of INI text, a faithful test-only
// implementation of the EntryCursor contract (the real createCursor is WP-A's), and a MapContext with an id index,
// a string table and a synthetic module map. No game data and no inheritance: the entry is exactly what the text says.
import { parseIni } from '@threat-command/formats';
import type { CsfTable, IniBlock, IniEntry, IniField, IniSyntax } from '@threat-command/formats';
import type { DispositionV0, UnmappedEntryV0 } from '@threat-command/packs';
import type { Diagnostic } from '../../../src/contracts';
import type {
  BlockCursor, BoneLookup, EntryCursor, EntryKind, Mapped, MapContext, ModuleMapRow, ResolvedEntry, ResolvedModule, SideTemplate, SkirmishSourceCollector, Sourced,
} from '../../../src/rules/contracts';
import { MAPPERS } from '../../../src/rules/map/index';

const FILE = 'data/ini/test.ini';
const MODULE_SLOTS: Readonly<Record<string, ResolvedModule['slot']>> = { behavior: 'behavior', body: 'body', draw: 'draw', clientupdate: 'clientUpdate' };

/** Resolved entry from INI text: the first top-level block (`Object Name ... End`). Modules are the Behavior/Body/Draw/ClientUpdate blocks. */
export function entryFrom(kind: EntryKind, text: string, opts: { builtin?: boolean; name?: string; syntax?: IniSyntax } = {}): ResolvedEntry {
  const doc = parseIni(text, FILE, opts.syntax);
  expectNoParseErrors(doc.diagnostics.map((d) => `${d.line}: ${d.message}`));
  const block = doc.blocks[0];
  if (!block) throw new Error('entryFrom: no block in the text');
  const fields: Sourced<IniField>[] = [];
  const blocks: Sourced<IniBlock>[] = [];
  const modules: ResolvedModule[] = [];
  for (const e of block.entries) {
    if (e.kind === 'field') { fields.push({ node: e, file: FILE }); continue; }
    const slot = MODULE_SLOTS[e.type.toLowerCase()];
    if (slot && kind === 'object') modules.push({ slot, zh: e.args[0] ?? '', tag: e.args[1] ?? '', block: { node: e, file: FILE }, inherited: false });
    else blocks.push({ node: e, file: FILE });
  }
  return {
    kind, name: opts.name ?? block.args[0] ?? '', source: { file: FILE, line: block.line, endLine: block.endLine },
    copiedFrom: null, redefinedAt: [], builtin: opts.builtin ?? false, fields, blocks, modules,
  };
}

function expectNoParseErrors(errors: string[]): void {
  if (errors.length > 0) throw new Error(`test INI does not parse: ${errors.join('; ')}`);
}

// ── cursor ────────────────────────────────────────────────────────────────────

export type Marks = Map<string, Set<DispositionV0>>;
const lineKey = (file: string, line: number): string => `${file}:${line}`;

class Node implements BlockCursor {
  private readonly used = new Set<IniEntry>();
  constructor(
    private readonly entries: readonly IniEntry[],
    private readonly file: string,
    readonly header: readonly string[],
    private readonly marks: Marks,
  ) {}

  private mark(line: number, d: DispositionV0): void {
    const k = lineKey(this.file, line);
    let s = this.marks.get(k);
    if (!s) this.marks.set(k, (s = new Set()));
    s.add(d);
  }
  private markTree(e: IniEntry, d: DispositionV0): void {
    if (e.kind === 'field') this.mark(e.line, d);
    else for (const c of e.entries) this.markTree(c, d);
  }
  private fieldsOf(key: string): IniField[] {
    return this.entries.filter((e): e is IniField => e.kind === 'field' && e.key.toLowerCase() === key.toLowerCase());
  }

  take(key: string): IniField | undefined {
    const all = this.fieldsOf(key);
    for (const f of all) { this.used.add(f); this.mark(f.line, 'native'); }
    return all[all.length - 1];
  }
  takeAll(key: string): IniField[] {
    const all = this.fieldsOf(key);
    for (const f of all) { this.used.add(f); this.mark(f.line, 'native'); }
    return all;
  }
  blocks(type: string): BlockCursor[] {
    return this.childBlocks([type]);
  }
  childBlocks(types: readonly string[]): BlockCursor[] {
    const wanted = types.map((t) => t.toLowerCase());
    const out: BlockCursor[] = [];
    for (const e of this.entries) {
      if (e.kind === 'block' && wanted.includes(e.type.toLowerCase())) {
        this.used.add(e);
        out.push(new Node(e.entries, this.file, [e.type, ...e.args], this.marks));
      }
    }
    return out;
  }
  rest(domain: (keyOrBlockType: string, isBlock: boolean) => 'rules' | 'skin'): { rules: UnmappedEntryV0[]; skin: UnmappedEntryV0[] } {
    const out = { rules: [] as UnmappedEntryV0[], skin: [] as UnmappedEntryV0[] };
    for (const e of this.entries) {
      if (this.used.has(e)) continue;
      this.used.add(e);
      const d = domain(e.kind === 'field' ? e.key : e.type, e.kind === 'block');
      this.markTree(e, d === 'skin' ? 'skin' : 'unmapped');
      out[d].push(verbatim(e));
    }
    return out;
  }
}

function verbatim(e: IniEntry): UnmappedEntryV0 {
  if (e.kind === 'field') return e.values.length === 0 ? e.key : `${e.key} ${e.values.join(' ')}`;
  return { block: [e.type, ...e.args].join(' '), entries: e.entries.map(verbatim) };
}

export interface TestCursor { cursor: EntryCursor; marks: Marks; unaccounted(): string[] }

/** A cursor over `entry`. `modules` decides whether a module's lines count as skin or unmapped, as the real cursor must. */
export function createTestCursor(entry: ResolvedEntry, modules: (zh: string) => ModuleMapRow | undefined = () => undefined): TestCursor {
  const marks: Marks = new Map();
  const top: IniEntry[] = [...entry.fields.map((f) => f.node), ...entry.blocks.map((b) => b.node)].sort((a, b) => a.line - b.line);
  const node = new Node(top, entry.source.file, [entry.name], marks);
  const cursor: EntryCursor = {
    entry,
    header: node.header,
    take: (k) => node.take(k),
    takeAll: (k) => node.takeAll(k),
    blocks: (t) => node.blocks(t),
    childBlocks: (t) => node.childBlocks(t),
    rest: (d) => node.rest(d),
    moduleCursor: (m) => new Node(m.block.node.entries, m.block.file, [m.block.node.type, ...m.block.node.args], marks),
    module(m, takenKeys) {
      const lower = new Set(takenKeys.map((k) => k.toLowerCase()));
      const taken: IniField[] = [];
      const left: IniEntry[] = [];
      for (const e of m.block.node.entries) {
        if (e.kind === 'field' && lower.has(e.key.toLowerCase())) { taken.push(e); setMark(marks, m.block.file, e.line, 'native'); } else left.push(e);
      }
      const d: DispositionV0 = modules(m.zh)?.domain === 'skin' ? 'skin' : 'unmapped';
      for (const e of left) markAll(marks, m.block.file, e, d);
      const unmapped: UnmappedEntryV0[] = left.length === 0 ? [] : [{ block: [m.block.node.type, ...m.block.node.args].join(' '), entries: left.map(verbatim) }];
      return { taken, unmapped };
    },
  };
  const lines = allLines(entry); // snapshot: tests may rig the entry after the cursor is built
  return {
    cursor, marks,
    unaccounted: () => lines.filter((l) => !marks.has(lineKey(entry.source.file, l.line))).map((l) => `${l.line} ${l.key}`),
  };
}

function setMark(marks: Marks, file: string, line: number, d: DispositionV0): void {
  const k = lineKey(file, line);
  let s = marks.get(k);
  if (!s) marks.set(k, (s = new Set()));
  s.add(d);
}
function markAll(marks: Marks, file: string, e: IniEntry, d: DispositionV0): void {
  if (e.kind === 'field') setMark(marks, file, e.line, d);
  else for (const c of e.entries) markAll(marks, file, c, d);
}

/** Every field line in the entry, at any depth, modules included. */
function allLines(entry: ResolvedEntry): { line: number; key: string }[] {
  const out: { line: number; key: string }[] = [];
  const walk = (e: IniEntry): void => {
    if (e.kind === 'field') out.push({ line: e.line, key: e.key });
    else e.entries.forEach(walk);
  };
  entry.fields.forEach((f) => walk(f.node));
  entry.blocks.forEach((b) => walk(b.node));
  entry.modules.forEach((m) => walk(m.block.node));
  return out;
}

// ── context ───────────────────────────────────────────────────────────────────

const row = (zh: string, slot: ModuleMapRow['slot'], type: string, domain: ModuleMapRow['domain'], interfaces: ModuleMapRow['interfaces']): ModuleMapRow => ({
  zh, slot, interfaces, isAi: false, type, domain, status: 'unported', effort: 'S', eaLoc: 100, source: 'x.cpp', cards: [],
});

/** The synthetic module map the tests use. */
export const TEST_MODULES: readonly ModuleMapRow[] = [
  row('ActiveBody', 'body', 'body.active', 'rules', ['body']),
  row('StructureBody', 'body', 'body.structure', 'rules', ['body']),
  row('InactiveBody', 'body', 'body.inactive', 'rules', ['body']),
  row('SlowDeathBehavior', 'behavior', 'slowDeath.basic', 'rules', ['update', 'die']),
  row('PhysicsBehavior', 'behavior', 'physics', 'rules', ['update']),
  row('DestroyDie', 'behavior', 'death.destroy', 'rules', ['die']),
  row('FXListDie', 'behavior', 'presentation.deathFx', 'skin', ['die']),
  row('W3DModelDraw', 'draw', 'renderer.model', 'skin', ['draw']),
];

export interface CtxOptions {
  /** defined names per kind */
  ids?: Partial<Record<EntryKind, readonly string[]>>;
  /** CSF labels; omit for "no string table" */
  text?: Readonly<Record<string, string>> | null;
  modules?: readonly ModuleMapRow[];
  sides?: Readonly<Record<string, SideTemplate>>;
  /** 0 reproduces gen.rules/0 mapping; default 1; 2 maps the Milestone 5 natives and components */
  rulesSchema?: 0 | 1 | 2 | 3 | 4 | 5;
  /** bind-pose bones of the models (dock and container geometry of schema 2) */
  bones?: BoneLookup;
  /** schema 3: where the gameData mapper leaves the AIData SideInfo and SkirmishBuildList blocks */
  skirmishSource?: SkirmishSourceCollector;
  /** schema 4: the `OuterBeamWidth` of a laser object's W3DLaserDraw */
  laserOuterWidth?: (object: string) => number | undefined;
}

export interface TestCtx { ctx: MapContext; diags: Diagnostic[]; unresolved: { field: string; target: string }[] }

export function makeCtx(opts: CtxOptions = {}): TestCtx {
  const ids = opts.ids ?? {};
  const diags: Diagnostic[] = [];
  const unresolved: { field: string; target: string }[] = [];
  const rows = new Map((opts.modules ?? TEST_MODULES).map((r) => [r.zh, r]));
  const text = opts.text === undefined || opts.text === null ? null : csf(opts.text);
  const sides = opts.sides ?? {};
  const ctx: MapContext = {
    text,
    ids: {
      has: (kind, name) => (ids[kind] ?? []).includes(name),
      caseInsensitive: (kind, name) => (ids[kind] ?? []).find((n) => n.toLowerCase() === name.toLowerCase() && n !== name),
    },
    modules: (zh) => rows.get(zh),
    diag: (d) => { diags.push(d); },
    unresolved: (field, target) => { unresolved.push({ field, target }); },
    sideTemplate: (side) => sides[side.toLowerCase()],
    rulesSchema: opts.rulesSchema ?? 1,
    ...(opts.bones ? { bones: opts.bones } : {}),
    ...(opts.skirmishSource ? { skirmishSource: opts.skirmishSource } : {}),
    ...(opts.laserOuterWidth ? { laserOuterWidth: opts.laserOuterWidth } : {}),
  };
  return { ctx, diags, unresolved };
}

function csf(labels: Readonly<Record<string, string>>): CsfTable {
  const m = new Map(Object.entries(labels).map(([k, v]) => [k.toLowerCase(), v]));
  return { language: 0, size: m.size, get: (k) => m.get(k.toLowerCase()) };
}

// ── run ───────────────────────────────────────────────────────────────────────

export interface Run<E> extends TestCtx { entry: E; skin: UnmappedEntryV0[]; unaccounted: string[]; marks: Marks }

/** Maps the first block of `text` as `kind` with the real mapper. `kind` entries are returned typed by the caller. */
export function runMapper<E = Record<string, any>>(kind: EntryKind, text: string, opts: CtxOptions & { builtin?: boolean; mapper?: typeof MAPPERS; syntax?: IniSyntax } = {}): Run<E> {
  const entry = entryFrom(kind, text, { builtin: opts.builtin, ...(opts.syntax ? { syntax: opts.syntax } : {}) });
  const c = makeCtx(opts);
  const t = createTestCursor(entry, c.ctx.modules);
  const mapped: Mapped = (opts.mapper ?? MAPPERS)[kind](t.cursor, c.ctx);
  return { ...c, entry: mapped.entry as E, skin: mapped.skin, unaccounted: t.unaccounted(), marks: t.marks };
}

/** Diagnostics of one code. */
export const withCode = (diags: readonly Diagnostic[], code: string): Diagnostic[] => diags.filter((d) => d.code === code);
