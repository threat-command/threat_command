// `npm run scenario -- <file|dir>... [--packs <dir>] [--record] [--trace <ref>] [--json]` (plan 10.2).
// Exit codes: 0 every expectation held (or the scenario was skipped), 1 an expectation or recorded hash failed
// (or a required real scenario was skipped under GEN_REAL_REQUIRED=1), 2 usage or I/O error.
// The runner itself is pure and lives in src/scenario; this file does the file system, the console and the exit code.

import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DOCTRINE_FEATURES, compileContent, hasStatus, logToScenarioCommands, parseScenario, realParts, rulesetFromFiles, mapRefsOf, refMapBuilder, runScenario, scenarioJson, stockMapBuilder, stockMapsOf, withRecordedHashes } from '@threat-command/sim';
import type { LibraryMap } from '@threat-command/sim';
import type { CheckpointCheck, CheckpointConformance, EnginePartsProvider, MapSource, ObjectId, RulesetInput, ScenarioResult, SimContent, World } from '@threat-command/sim';
import { loadStockMap } from './stockMaps';
import type { OverlayV1, ScenarioV0 } from '@threat-command/packs/sim';
import { validateOverlay, validateRosterFile } from '@threat-command/packs/sim';
import type { RosterInput } from '@threat-command/sim';

interface Args {
  inputs: string[];
  packs: string;
  /** Milestone 7: `--overlay <file>`, appended to every scenario's own `overlays`. */
  overlays: string[];
  record: boolean;
  trace: string | null;
  json: boolean;
  profile: boolean;
  /** `--events a,b`: print every event of these types as `t<tick> <json>` while the run goes. */
  events: Set<string> | null;
  /** `--replay`: run each scenario again from its own command log with the controllers off and require the same hashes (Milestone 6b determinism check). */
  replay: boolean;
  /** `--census N`: every N ticks print each player's money, structures and units by template (a balance and pacing aid for AI matches). */
  census: number;
  /** `--probe <module>`: a developer hook, the module's default export `(tick, world) => void` runs after every tick (investigations; nothing in a scenario run depends on it). */
  probe: string | null;
  /** `--map-refs <module>`: the module's default export `(ref) => Promise<LibraryMap | null>` supplies the maps of `{ ref, logicHash }` scenarios (gen.scenario/6), e.g. packages/mapkit/cli/mapRefs.ts. */
  mapRefs: string | null;
  /** Save/load stage 2: `--checkpoint N` runs the checkpoint conformance check at N ticks of every scenario (docs/plans/save-load.md section 10). */
  checkpoint: number;
  /** `--checkpoint-continue T`: how many ticks the restored world runs beside the original (default 300). */
  checkpointContinue: number;
  /** `--checkpoint-omit <componentType>.<field>`: mutation testing, the checkpoint leaves that field of every such component (or of its `$state` record) out. */
  checkpointOmit: string | null;
  /** `--checkpoint-probe <module>`: debugging, the module's default export `(original, restored, tick) => void` runs right after each restore. */
  checkpointProbe: string | null;
  /** `--checkpoint-at <t,t...>`: the checkpoint ticks themselves (instead of N spread over the run). */
  checkpointAt: number[] | null;
  /** `--doctrine <feature,...|all|none>`: switches those doctrine features on in every skirmish plan of the pack (docs/plans/2050-ai-roster.md); absent: the plans as the pack has them. */
  doctrine: string[] | null;
}

const USAGE = 'usage: npm run scenario -- <file|dir>... [--packs <dir>] [--overlay <file>]... [--record] [--trace <ref>] [--json] [--profile] [--replay] [--events <type,...>] [--census <ticks>] [--probe <module>] [--map-refs <module>] [--checkpoint <n> | --checkpoint-at <t,...>] [--checkpoint-continue <ticks>] [--checkpoint-omit <type>.<field>] [--checkpoint-probe <module>] [--doctrine <feature,...|all|none>]';

function parseArgs(argv: readonly string[]): Args | string {
  const args: Args = { inputs: [], packs: process.env.GEN_PACKS ?? 'packs', overlays: [], record: false, trace: null, json: false, profile: false, replay: false, events: null, census: 0, probe: null, mapRefs: null, checkpoint: 0, checkpointContinue: 300, checkpointOmit: null, checkpointProbe: null, checkpointAt: null, doctrine: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === '--packs' || a === '--trace' || a === '--events' || a === '--census' || a === '--overlay' || a === '--probe' || a === '--map-refs' || a === '--checkpoint' || a === '--checkpoint-continue' || a === '--checkpoint-omit' || a === '--checkpoint-probe' || a === '--checkpoint-at' || a === '--doctrine') {
      const v = argv[++i];
      if (v === undefined) return `${a} needs a value`;
      if (a === '--overlay') args.overlays.push(v);
      else if (a === '--packs') args.packs = v;
      else if (a === '--events') args.events = new Set(v.split(','));
      else if (a === '--census') args.census = Number(v);
      else if (a === '--probe') args.probe = v;
      else if (a === '--map-refs') args.mapRefs = v;
      else if (a === '--checkpoint') args.checkpoint = Number(v);
      else if (a === '--checkpoint-continue') args.checkpointContinue = Number(v);
      else if (a === '--checkpoint-omit') args.checkpointOmit = v;
      else if (a === '--doctrine') { const bad = v.split(',').filter((f) => v !== 'all' && v !== 'none' && !(DOCTRINE_FEATURES as readonly string[]).includes(f)); if (bad.length > 0) return `--doctrine: unknown feature ${bad.join(', ')}`; args.doctrine = v === 'all' ? [...DOCTRINE_FEATURES] : v === 'none' ? [] : v.split(','); }
      else if (a === '--checkpoint-probe') args.checkpointProbe = v;
      else if (a === '--checkpoint-at') { args.checkpointAt = v.split(',').map(Number); if (args.checkpoint <= 0) args.checkpoint = args.checkpointAt.length; }
      else args.trace = v;
    } else if (a === '--record') args.record = true;
    else if (a === '--json') args.json = true;
    else if (a === '--profile') args.profile = true;
    else if (a === '--replay') args.replay = true;
    else if (a === '--help' || a === '-h') return USAGE;
    else if (a.startsWith('--')) return `unknown option ${a}`;
    else args.inputs.push(a);
  }
  return args.inputs.length === 0 ? 'no scenario file or directory given' : args;
}

/** One line per player: money and the live objects by template (structures marked `S`, a count above one as `xN`). */
function printCensus(tick: number, world: World): void {
  for (const p of world.players) {
    const counts = new Map<string, number>();
    for (const o of world.objects()) {
      if (o.owner !== p.index || hasStatus(o.status, 'destroyed')) continue;
      const kinds = o.template.kinds;
      if (kinds.includes('projectile') || kinds.includes('inert')) continue;
      const key = `${kinds.includes('structure') ? 'S:' : ''}${o.template.id.replace(/^zh\./, '')}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const list = [...counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, n]) => (n > 1 ? `${k}x${n}` : k)).join(' ');
    console.log(`census t${tick} p${p.index} $${p.money}: ${list}`);
  }
}

function collect(path: string, out: string[]): void {
  const st = statSync(path);
  if (st.isDirectory()) {
    for (const name of readdirSync(path).sort()) collect(join(path, name), out);
  } else if (path.endsWith('.json')) {
    out.push(path);
  }
}

/** Reads an overlay file (relative to the working directory, as roster paths are) and checks its structure. */
function readOverlay(path: string): OverlayV1 {
  const doc: unknown = JSON.parse(readFileSync(resolve(path), 'utf8'));
  const errors = validateOverlay(doc).filter((i) => i.severity === 'error');
  if (errors.length > 0) throw new Error(errors.map((i) => `${i.at ?? ''}: ${i.message}`).join('; '));
  return doc as OverlayV1;
}

interface Resolved {
  content: SimContent;
  /** Milestone 7: the ruleset `content` was compiled from, for scenarios with overlays (they run on a private compile of it). */
  ruleset: RulesetInput;
  parts: EnginePartsProvider;
  /** Major version of a real pack's `gen.rules/N` (null for a fixture): a scenario that needs `^2` is skipped on a v1 pack. */
  rulesMajor: number | null;
}

type Outcome = { kind: 'ok'; resolved: Resolved } | { kind: 'skip'; reason: string } | { kind: 'error'; message: string };

const cache = new Map<string, Outcome>();

/**
 * Fixture rulesets live under tests/fixtures; the path is built at run time so the CLI project does not type-check into tests.
 * `fixture:<name>` loads `tests/fixtures/<name>Engine.ts`, which exports `<name>Ruleset()` and `<name>Parts` (mini, base, baseA ...).
 */
async function loadFixture(name: string): Promise<Outcome> {
  const file = resolve(import.meta.dirname, `../tests/fixtures/${name}Engine.ts`);
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name) || !existsSync(file)) return { kind: 'error', message: `unknown fixture ruleset "fixture:${name}"` };
  const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
  const ruleset = mod[`${name}Ruleset`] as (() => RulesetInput) | undefined;
  const parts = mod[`${name}Parts`] as EnginePartsProvider | undefined;
  if (ruleset === undefined || parts === undefined) return { kind: 'error', message: `fixture "${name}" must export ${name}Ruleset and ${name}Parts` };
  const input = ruleset();
  return { kind: 'ok', resolved: { content: compileContent(input), ruleset: input, parts, rulesMajor: null } };
}

/** Reads `<packs>/<pack>/rules/*.json` and runs it on the real engine parts (the same `realParts` the browser worker uses). */
/** `--doctrine`: the features to switch on in every plan of a real pack (null: leave the plans as they are). */
let doctrineOverride: string[] | null = null;

function loadReal(packs: string, pack: string): Outcome {
  const dir = join(packs, pack, 'rules');
  if (!existsSync(join(dir, 'objects.json'))) return { kind: 'skip', reason: `pack "${pack}" not found under ${packs}` };
  const files: Record<string, { entries: unknown[] }> = {};
  for (const kind of ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'specialPowers', 'skirmishAi']) {
    const file = join(dir, `${kind}.json`);
    if (existsSync(file)) files[kind] = JSON.parse(readFileSync(file, 'utf8')) as { entries: unknown[] };
  }
  if (doctrineOverride !== null && files['skirmishAi'] !== undefined) files['skirmishAi'] = { ...files['skirmishAi'], entries: files['skirmishAi'].entries.map((e) => ({ ...(e as object), doctrine: { features: doctrineOverride } })) };
  const major = /^gen\.rules\/(\d+)/.exec((files['objects'] as unknown as { schema?: string }).schema ?? '')?.[1];
  const input = rulesetFromFiles(files);
  return { kind: 'ok', resolved: { content: compileContent(input), ruleset: input, parts: realParts, rulesMajor: major === undefined ? null : Number(major) } };
}

async function resolvePack(sc: ScenarioV0, packs: string): Promise<Outcome> {
  const key = sc.ruleset.pack;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const out = key.startsWith('fixture:') ? await loadFixture(key.slice('fixture:'.length)) : loadReal(packs, key);
  cache.set(key, out);
  return out;
}

function printResult(r: ScenarioResult, file: string): void {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.id}  (${file})`);
  console.log(`      ended tick ${r.endTick} (${r.endReason}), winner ${r.winner ?? 'none'}, content ${r.contentHash}, final hash ${r.finalHash}`);
  for (const c of r.checks) console.log(`      ${c.ok ? 'ok  ' : 'FAIL'} ${c.check}: ${c.detail}`);
  if (r.hashCheck !== null) console.log(`      ${r.hashCheck.ok ? 'ok  ' : 'FAIL'} hashes: ${r.hashCheck.detail}`);
  for (const l of r.liveContent) console.log(`      overlay.apply at tick ${l.tick}: stack ${l.stackHash}, live diff ${l.liveDiffHash ?? 'empty (the content equals the start content)'}`);
  if (r.unported.length > 0) console.log(`      unported components: ${r.unported.join(', ')}`);
  if (!r.ok) console.log(`      events: ${JSON.stringify(r.eventCounts)}`);
}

async function main(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs(argv);
  if (typeof parsed === 'string') {
    console.error(parsed === USAGE ? USAGE : `${parsed}\n${USAGE}`);
    return 2;
  }
  doctrineOverride = parsed.doctrine;
  const files: string[] = [];
  for (const input of parsed.inputs) {
    try {
      collect(input, files);
    } catch (e) {
      console.error(`cannot read ${input}: ${(e as Error).message}`);
      return 2;
    }
  }
  if (files.length === 0) {
    console.error('no scenario files found');
    return 2;
  }

  const required = process.env.GEN_REAL_REQUIRED === '1';
  let failed = 0;
  let checkpointRuns = 0;
  let checkpointFailures = 0;
  let skipped = 0;
  const results: ScenarioResult[] = [];
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (e) {
      console.error(`cannot read ${file}: ${(e as Error).message}`);
      return 2;
    }
    const { scenario, errors } = parseScenario(text);
    if (scenario === null) {
      console.error(`invalid scenario ${file}:`);
      for (const e of errors) console.error(`  ${e.path || '(root)'}: ${e.message}`);
      return 2;
    }
    const resolved = await resolvePack(scenario, parsed.packs);
    if (resolved.kind === 'error') {
      console.error(`${file}: ${resolved.message}`);
      return 2;
    }
    if (resolved.kind === 'ok' && resolved.resolved.rulesMajor !== null) {
      // A scenario that needs `^N` of the ruleset schema cannot run on an older pack: skip it (a failure under GEN_REAL_REQUIRED, as for a missing pack).
      const needs = /^\^(\d+)/.exec(scenario.ruleset.schema)?.[1];
      if (needs !== undefined && resolved.resolved.rulesMajor < Number(needs)) {
        skipped++;
        console.log(`${required ? 'FAIL' : 'SKIP'}  ${scenario.id}  (${file}): the scenario needs ruleset schema ${scenario.ruleset.schema}, pack "${scenario.ruleset.pack}" is gen.rules/${resolved.resolved.rulesMajor} (import with a gen.rules/2 importer)`);
        if (required) failed++;
        continue;
      }
    }
    if (resolved.kind === 'skip') {
      skipped++;
      console.log(`${required ? 'FAIL' : 'SKIP'}  ${scenario.id}  (${file}): ${resolved.reason}`);
      if (required) failed++;
      continue;
    }
    // Stock maps come from the same pack directory as the ruleset; a scenario whose map is missing is skipped like a missing ruleset.
    const stock = new Map<string, MapSource>();
    let missingMap: string | null = null;
    for (const id of stockMapsOf(scenario.map)) {
      const m = await loadStockMap(parsed.packs, id);
      if (m === null) missingMap = id; else stock.set(id, m);
    }
    if (missingMap !== null) {
      skipped++;
      console.log(`${required ? 'FAIL' : 'SKIP'}  ${scenario.id}  (${file}): map "${missingMap}" not found under ${parsed.packs}/zh-maps (import with --maps official)`);
      if (required) failed++;
      continue;
    }
    // gen.scenario/6: a map named by `{ ref, logicHash }` comes from a map library (the map tools); the builder refuses a hash that differs, naming both
    const library = new Map<string, LibraryMap>();
    let missingRef: string | null = null;
    for (const r of mapRefsOf(scenario.map)) {
      if (parsed.mapRefs === null) {
        console.error(`${file}: the scenario names map ${r.ref}; pass --map-refs <module> (packages/mapkit/cli/mapRefs.ts resolves the core maps)`);
        return 2;
      }
      const resolveRef = ((await import(pathToFileURL(resolve(parsed.mapRefs)).href)) as { default: (ref: string) => Promise<LibraryMap | null> }).default;
      const found = await resolveRef(r.ref);
      if (found === null) missingRef = r.ref; else library.set(r.ref, found);
    }
    if (missingRef !== null) {
      skipped++;
      console.log(`${required ? 'FAIL' : 'SKIP'}  ${scenario.id}  (${file}): map "${missingRef}" is not in the map library`);
      if (required) failed++;
      continue;
    }
    const mapBuilder = refMapBuilder(library, stockMapBuilder(stock));
    // Milestone 6: a roster named by path is a committed file (content/rosters/*.json), read relative to the working directory (the repo root)
    const rosters: Record<string, RosterInput> = {};
    if (typeof scenario.roster === 'string') {
      const rosterFile = resolve(scenario.roster);
      try {
        const checked = validateRosterFile(JSON.parse(readFileSync(rosterFile, 'utf8')));
        if (!checked.ok || checked.value === undefined) throw new Error(checked.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
        rosters[scenario.roster] = checked.value;
      } catch (e) {
        console.error(`${file}: roster "${scenario.roster}": ${(e as Error).message}`);
        return 2;
      }
    }
    // Milestone 7: overlay files named by path (the scenario's `overlays`, the `stack` of an `overlay.apply`) and `--overlay`, read relative to the working directory
    const overlayFiles: Record<string, OverlayV1> = {};
    let extraOverlays: OverlayV1[] = [];
    try {
      const named = [...(scenario.overlays ?? []), ...scenario.commands.flatMap((c) => c.stack ?? [])];
      for (const entry of named) if (typeof entry === 'string' && overlayFiles[entry] === undefined) overlayFiles[entry] = readOverlay(entry);
      extraOverlays = parsed.overlays.map(readOverlay);
    } catch (e) {
      console.error(`${file}: overlay: ${(e as Error).message}`);
      return 2;
    }
    const trace = parsed.trace;
    const probe = parsed.probe === null ? null : ((await import(pathToFileURL(resolve(parsed.probe)).href)) as { default: (tick: number, world: World) => void }).default;
    let lastWorld: World | null = null;
    const tickMs: number[] = [];
    let last = performance.now();
    // Save/load stage 2: the checkpoint conformance check (`--checkpoint N`): N ticks spread over the run, the first early so a scenario that ends soon is still covered
    const checks: CheckpointCheck[] = [];
    const max = scenario.run.maxTicks;
    const cpTicks = parsed.checkpointAt !== null ? parsed.checkpointAt : parsed.checkpoint <= 0 ? [] : [...new Set([1, ...Array.from({ length: Math.max(0, parsed.checkpoint - 1) }, (_, i) => Math.max(2, Math.round((max * (0.1 + (0.8 * i) / Math.max(1, parsed.checkpoint - 2))))))])].filter((t) => t <= max).slice(0, parsed.checkpoint);
    const omitSpec = parsed.checkpointOmit;
    let omit: CheckpointConformance['omit'];
    if (omitSpec !== null) {
      const dot = omitSpec.lastIndexOf('.'); // the type has dots of its own (`body.active.health`)
      const type = omitSpec.slice(0, dot);
      const field = omitSpec.slice(dot + 1);
      const records = new WeakSet<object>();
      omit = {
        field,
        match(v: object): boolean {
          const c = v as { type?: unknown; writeHash?: unknown; $state?: unknown };
          if (c.type === type && typeof c.writeHash === 'function') {
            if (typeof c.$state === 'object' && c.$state !== null) records.add(c.$state);
            return true;
          }
          return records.has(v);
        },
      };
    }
    const cpProbe = parsed.checkpointProbe === null ? undefined : ((await import(pathToFileURL(resolve(parsed.checkpointProbe)).href)) as { default: (a: World, b: World, tick: number) => void }).default;
    const result = runScenario(scenario, {
      ...(cpTicks.length === 0 ? {} : { checkpoints: { ticks: cpTicks, continueTicks: parsed.checkpointContinue, ...(omit === undefined ? {} : { omit }), ...(cpProbe === undefined ? {} : { onRestored: cpProbe }), onResult: (c: CheckpointCheck) => checks.push(c), now: () => performance.now() } }),
      content: resolved.resolved.content,
      ruleset: resolved.resolved.ruleset,
      parts: resolved.resolved.parts,
      mapBuilder,
      rosters,
      overlayFiles,
      overlays: extraOverlays,
      onEvents: parsed.events === null ? undefined : (events, tick) => {
        for (const e of events) if (parsed.events?.has(e.type) === true) console.log(`t${tick} ${JSON.stringify(e)}`);
      },
      onTick: (tick: number, world: World, refs: ReadonlyMap<string, ObjectId>) => {
        lastWorld = world;
        if (parsed.profile) {
          const now = performance.now();
          tickMs.push(now - last);
          last = now;
        }
        if (parsed.census > 0 && tick % parsed.census === 0) printCensus(tick, world);
        if (probe !== null) probe(tick, world);
        if (trace === null) return;
        const id = refs.get(trace);
        const o = id === undefined ? undefined : world.get(id);
        if (o === undefined) return;
        const body = o.slots.body;
        console.log(`t${tick} ${trace} pos (${o.pos.x.toFixed(1)}, ${o.pos.y.toFixed(1)}, ${o.pos.z.toFixed(1)}) yaw ${o.yaw.toFixed(3)} ai ${o.slots.ai?.stateName() ?? '-'} hp ${body === undefined ? '-' : body.health.toFixed(0)}`);
      },
    });
    results.push(result);
    if (parsed.replay && lastWorld !== null) {
      // the live run's command log (the AI's commands included, source `ai`), replayed with the controllers off: every world hash must be the live one
      const index = new Map(scenario.players.map((p, i) => [i + 1, p.id]));
      const twin = {
        ...scenario,
        id: `${scenario.id}-replay`,
        run: { ...scenario.run, controllers: 'off' as const },
        commands: logToScenarioCommands((lastWorld as World).commandLog(), (i) => index.get(i) ?? scenario.players[0]?.id ?? ''),
        expect: [],
        hashes: { every: result.hashes.every, values: [...result.hashes.values] },
      };
      const again = runScenario(twin as never, {
        content: resolved.resolved.content, ruleset: resolved.resolved.ruleset, parts: resolved.resolved.parts, mapBuilder, rosters, overlayFiles, overlays: extraOverlays,
      });
      const same = again.hashCheck !== null && again.hashCheck.ok && again.finalHash === result.finalHash;
      console.log(`replay ${scenario.id}: controllers off, ${twin.commands.length} logged commands, ${again.hashCheck?.detail ?? 'no hashes'}; final hash ${again.finalHash} vs live ${result.finalHash}: ${same ? 'SAME' : 'DIFFERENT'}`);
      if (!same) {
        const bad: number[] = [];
        again.hashes.values.forEach((h, i) => { if (h !== result.hashes.values[i]) bad.push((i + 1) * result.hashes.every); });
        console.log(`  ${bad.length} of ${result.hashes.values.length} recorded hashes differ, ticks ${bad.slice(0, 12).join(', ')}${bad.length > 12 ? ' ...' : ''}`);
        failed++;
      }
    }
    if (parsed.profile && tickMs.length > 0) {
      const sorted = [...tickMs].sort((a, b) => a - b);
      const mean = tickMs.reduce((a, b) => a + b, 0) / tickMs.length;
      console.log(`profile ${result.id}: ${tickMs.length} ticks, mean ${mean.toFixed(3)} ms, p95 ${(sorted[Math.floor(sorted.length * 0.95)] as number).toFixed(3)} ms, max ${(sorted[sorted.length - 1] as number).toFixed(3)} ms (includes the runner's bookkeeping)`);
    }
    if (parsed.record) {
      writeFileSync(file, scenarioJson(withRecordedHashes(scenario, result)));
      console.log(`recorded ${result.hashes.values.length} hashes (every ${result.hashes.every}) into ${file}`);
    }
    if (!result.ok) failed++;
    if (!parsed.json) printResult(result, file);
    if (cpTicks.length > 0) {
      const bad = checks.filter((c) => !c.ok);
      const kb = Math.max(0, ...checks.map((c) => c.bytes)) / 1024;
      const restoreMs = Math.max(0, ...checks.map((c) => c.ms.restore));
      const checkpointMs = Math.max(0, ...checks.map((c) => c.ms.checkpoint));
      const ticks = checks.map((c) => `${c.tick}${c.ok ? '' : '!'}+${c.continued}`).join(' ');
      console.log(`      ${bad.length === 0 ? 'ok  ' : 'FAIL'} checkpoints: ${checks.length} of ${cpTicks.length} reached (tick+continued: ${ticks}); largest ${kb.toFixed(0)} KB, checkpoint ${checkpointMs.toFixed(0)} ms, restore ${restoreMs.toFixed(0)} ms`);
      for (const c of bad) console.log(`      FAIL checkpoint at tick ${c.tick}: ${c.failure} at tick ${c.at}: ${c.detail}`);
      if (bad.length > 0) checkpointFailures++;
      checkpointRuns++;
    }
  }
  if (parsed.json) console.log(JSON.stringify(results, null, 2));
  else console.log(`${results.filter((r) => r.ok).length} passed, ${failed} failed, ${skipped} skipped`);
  if (parsed.checkpoint > 0) console.log(`checkpoint conformance: ${checkpointRuns - checkpointFailures} of ${checkpointRuns} scenarios pass, ${checkpointFailures} fail`);
  return failed > 0 || checkpointFailures > 0 ? 1 : 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
    process.exitCode = 2;
  },
);
