// `npm run reports -- save <id> [--until <tick>] --out <file.tcsave>`: turns an issue report (docs/formats/report.md) into a save the game loads, so solar.io's exact game can be played
// again in a browser. The report keeps how the game started (the sim setup minus its big files and map bytes) and every command the sim applied. This rebuilds the 2050 setup
// screen's state, the map (generated again from its settings and checked against the report's logicHash), the sim setup and the ruleset (checked against the report's contentHash),
// replays the logged player commands through the real sim host (the controllers inside the rebuilt world issue the AI's again), and writes the save the save service would have written
// at that tick: `saveOf` of the host's own state. Without `--until` the world hash at the report's tick must equal the report's; with it the save is that many ticks in.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SIDE_KEYS, sideInfo } from '@threat-command/client/ui/skirmishChoice';
import type { SaveV1 } from '@threat-command/client/save/format';
import type { World } from '@threat-command/sim';
import type { ReportContext } from '../packages/client/src/report/model';
import { defaultForm, formFrom, settingsOf } from '../apps/game/src/editor/ui/generate';
import { BIOME_2050, generatedMapId, settingsOfForm } from '../apps/game/src/ui/theme2050/maps';
import { newSetup } from '../apps/game/src/ui/theme2050/setupModel';
import type { Setup2050 } from '../apps/game/src/ui/theme2050/setupModel';
import { saveOf } from '../apps/game/src/save/saveService';
import type { SimSetup, SkirmishReady, SkirmishSlotSetup } from '../apps/game/src/sim/protocol';
import type { Opening } from '../apps/game/src/sim/inProgress';
import { compileMap, host, rules2050, simSetupOf } from './testSaves/lib';

export interface ReportCommand { tick: number; source: 'player' | 'ai'; command: { type: string; player: number; [k: string]: unknown } }
export interface ReportInput { id: string; context: ReportContext; commands: readonly ReportCommand[] }
export interface Converted { save: SaveV1; tick: number; worldHash: string; reportHash: string; reportTick: number; hashMatches: boolean | null; contentHash: string; mapId: string; commandsUsed: number; ms: number }

const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
const SETTINGS_PATH = (c: ReportContext): Record<string, unknown> | null => {
  const m = (c.sim?.setup as { map?: { map?: { meta?: { lineage?: { generator?: { settings?: Record<string, unknown> } } } } } } | undefined)?.map?.map?.meta;
  return m?.lineage?.generator?.settings ?? null;
};

/** The setup screen's state for the report's game: a generated map, one slot per start, the report's cash, queue size and no-rush window. */
function setupOfReport(c: ReportContext, settings: Record<string, unknown>, slots: readonly SkirmishSlotSetup[], sk: Record<string, unknown>): Setup2050 {
  const players = settings['players'] as number;
  // The map's lineage keeps the settings as the generator resolved them (layout `auto` is recorded as the layout it chose, with `teams` and `baseExits` filled in); the page's id is
  // a hash of the form's own settings. Take the layout choice that gives the report's map id: `auto` first, then the recorded one.
  const base0 = formFrom(settings as never, defaultForm(settings['seed'] as number, BIOME_2050));
  const form = (['auto', settings['layout']] as const).map((layout) => ({ ...base0, layout: layout as never })).find((f) => c.map.id === null || generatedMapId(settingsOfForm(f, settingsOf)) === c.map.id) ?? base0;
  const base = newSetup({ source: 'generate', form }, players);
  const sideOf = (faction: string): string => SIDE_KEYS.find((k) => sideInfo(k).faction === faction) ?? SIDE_KEYS[0] ?? '';
  const model = slots.map((s, i) => ({ mode: s.kind === 'human' ? 'human' : (s.difficulty ?? 'normal'), side: sideOf(s.faction), color: s.color, start: s.start, i }));
  const rows = base.model.slots.map((_, i) => {
    const m = model[i];
    return m === undefined ? { mode: 'closed' as const, side: sideOf(slots[0]?.faction ?? ''), color: i, start: i + 1 } : { mode: m.mode as never, side: m.side as never, color: m.color, start: m.start };
  });
  const noRushTicks = typeof sk['noRushTicks'] === 'number' ? sk['noRushTicks'] : null;
  const queueLimit = typeof sk['queueLimit'] === 'number' ? sk['queueLimit'] : null;
  const cash = typeof sk['startingCash'] === 'number' ? sk['startingCash'] : base.model.cash;
  return {
    ...base,
    model: { ...base.model, slots: rows, cash, ...(queueLimit === null ? {} : { queueLimit }), ...(noRushTicks === null ? {} : { noRush: noRushTicks / 1800 }) },
    teams: rows.map((_, i) => slots[i]?.team ?? 0),
    modes: rows.map((_, i) => slots[i]?.mode ?? ''),
    // the general beside the mode: a drawn random one is already a key in the report's slot (its `generalHidden` flag stays in the slots the save carries)
    generals: rows.map((_, i) => slots[i]?.general ?? ''),
  };
}

/** Replays the report's game to `until` (default: the report's tick) and returns the save for that tick. Throws with the reason when the game cannot be rebuilt the same. */
export async function saveFromReport(r: ReportInput, opts: { until?: number; now?: Date } = {}): Promise<Converted> {
  const c = r.context;
  if (c.sim === null) throw new Error(`report ${r.id} has no sim: nothing to replay`);
  if (c.game !== '2050') throw new Error(`report ${r.id} is a ${c.game} game; only 2050 games convert`);
  const setupDoc = c.sim.setup as { seed?: number; skirmish?: Record<string, unknown> } | undefined;
  const sk = setupDoc?.skirmish;
  if (sk === undefined || !Array.isArray(sk['slots'])) throw new Error(`report ${r.id} has no skirmish slots in its setup`);
  const settings = SETTINGS_PATH(c);
  if (settings === null) throw new Error(`report ${r.id} is not on a generated map (no generator settings in its map); only generated maps convert`);
  const slots = sk['slots'] as SkirmishSlotSetup[];
  const until = opts.until ?? c.sim.tick;
  if (!Number.isInteger(until) || until < 1 || until > c.sim.tick) throw new Error(`--until must be a whole tick from 1 to ${c.sim.tick}`);
  const t0 = performance.now();

  const { roster } = rules2050(); // also sets the side keys the setup screen offers
  const setup = setupOfReport(c, settings, slots, sk);
  const form = (setup.map as { form: Parameters<typeof settingsOfForm>[0] }).form;
  const rebuilt = settingsOfForm(form, settingsOf);
  const mapId = generatedMapId(rebuilt);
  if (c.map.id !== null && mapId !== c.map.id) throw new Error(`the map settings of the report give map ${mapId}, the report played ${c.map.id}`);
  const compiled = await compileMap(setup);
  const wantLogic = (c.sim.setup as { map?: { map?: { meta?: { logicHash?: string } } } }).map?.map?.meta?.logicHash ?? c.map.logicHash;
  if (wantLogic !== undefined && wantLogic !== null && compiled.logicHash !== wantLogic) throw new Error(`the map is not the same map any more (logicHash ${compiled.logicHash}, the report has ${wantLogic}): the generator changed since build ${c.build.id}`);

  const prelude = sk['prelude'] as { ticks: number; difficulty: string; quiet?: boolean } | undefined;
  const seed = setupDoc?.seed ?? 61;
  const opening: Opening | null = prelude === undefined ? null : ({ ticks: prelude.ticks, difficulty: prelude.difficulty, seed, ...(prelude.quiet === true ? { quiet: true } : {}) } as Opening);
  // The sim setup: the page's own builder (ruleset and roster of this checkout), then the report's skirmish block verbatim (it is what the game ran with) over it. The report keeps
  // only the sizes of the ruleset and roster, so the contentHash check below is what says they are the same.
  const built = simSetupOf(setup, slots, compiled, opening);
  const simSetup = { ...built, seed, roster, skirmish: { ...(sk as object) } } as unknown as SimSetup;

  const x = host();
  x.h.handle({ t: 'init', setup: simSetup });
  const world = x.h.currentWorld as World | null;
  if (world === null) throw new Error(`the sim did not start: ${x.posted.filter((p) => p.t === 'error').map((p) => (p as { message: string }).message).join('; ')}`);
  const contentHash = (x.h.saveState().contentHash as string | null) ?? '';
  if (contentHash !== c.sim.contentHash) {
    throw new Error(`the ruleset is not the report's: contentHash ${contentHash}, the report has ${c.sim.contentHash} (build ${c.build.id}). The report's game cannot be rebuilt on this checkout; check out the report's build (or its rules and roster) and run again`);
  }

  const byTick = new Map<number, ReportCommand[]>();
  let used = 0;
  for (const cmd of r.commands) {
    if (cmd.source !== 'player' || cmd.tick > until) continue;
    byTick.set(cmd.tick, [...(byTick.get(cmd.tick) ?? []), cmd]);
    used++;
  }
  for (let t = 1; t <= until; t++) {
    for (const cmd of byTick.get(t) ?? []) world.enqueue(cmd.command as never, cmd.source as never);
    x.h.stepOnce(true);
  }
  if (x.h.tick !== until) throw new Error(`the replay stopped at tick ${x.h.tick}, not ${until}`);
  const worldHash = hex(world.hash());
  const hashMatches = until === c.sim.tick ? worldHash === c.sim.worldHash : null;
  if (hashMatches === false) throw new Error(`the replay reached world hash ${worldHash} at tick ${until}; the report has ${c.sim.worldHash}. The game was not rebuilt the same (build ${c.build.id})`);

  const state = x.h.saveState();
  const readyMsg = x.posted.find((p) => p.t === 'ready') as unknown as { skirmish?: SkirmishReady };
  const players = (readyMsg?.skirmish?.players ?? []).map((p, i) => ({ player: p.player, kind: p.kind, difficulty: p.difficulty, faction: p.faction, color: p.color, start: p.start, ...(slots[i]?.team === undefined ? {} : { team: slots[i]?.team }) }));
  const start = { kind: '2050.skirmish', map: { id: compiled.id, label: `Seed ${form.seed}`, logicHash: compiled.logicHash }, setup, slots, ...(opening === null ? {} : { prelude: opening }) };
  const cam = c.camera ?? { x: 0, y: 0, zoom: 800, yaw: 0 };
  const save = saveOf({
    state, start, view: { camera: { x: cam.x, y: cam.y, zoom: cam.zoom, yaw: cam.yaw }, selection: until === c.sim.tick ? c.selection.ids : [], groups: {} },
    game: '2050', kind: 'manual', title: `Report ${r.id.slice(0, 15)} @${until}`, players: players as never, now: opts.now ?? new Date(), build: c.build.id,
  });
  return { save, tick: until, worldHash, reportHash: c.sim.worldHash, reportTick: c.sim.tick, hashMatches, contentHash, mapId, commandsUsed: used, ms: Math.round(performance.now() - t0) };
}

export interface SaveArgs { id: string; until?: number; out: string }

export function parseSaveArgs(argv: readonly string[]): SaveArgs {
  const usage = 'usage: npm run reports -- save <id> [--until <tick>] --out <file.tcsave>';
  let id: string | undefined;
  let until: number | undefined;
  let out: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === '--until') { until = Number(argv[++i]); if (!Number.isInteger(until) || until < 1) throw new Error(`--until needs a whole tick. ${usage}`); }
    else if (a === '--out') out = argv[++i];
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}. ${usage}`);
    else id = a;
  }
  if (id === undefined || out === undefined) throw new Error(usage);
  return { id, out, ...(until === undefined ? {} : { until }) };
}

/** The CLI body: reads the report folder, converts, writes the file, prints what it reached. Returns the exit code. */
export async function main(argv: string[], reportDir: string, readReport: (dir: string, id: string) => { summary: { id: string; dir: string }; context: ReportContext }): Promise<number> {
  try {
    const a = parseSaveArgs(argv);
    const rep = readReport(reportDir, a.id);
    const commands = (JSON.parse(readFileSync(join(rep.summary.dir, 'commands.json'), 'utf8')) as { commands: ReportCommand[] }).commands;
    const r = await saveFromReport({ id: rep.summary.id, context: rep.context, commands }, a.until === undefined ? {} : { until: a.until });
    mkdirSync(dirname(a.out), { recursive: true });
    writeFileSync(a.out, JSON.stringify({ ...r.save, thumbnail: null }));
    console.log(`wrote ${a.out}`);
    console.log(`  report    ${rep.summary.id} (tick ${r.reportTick}, world hash ${r.reportHash})`);
    console.log(`  save      tick ${r.tick}, world hash ${r.worldHash}${r.hashMatches === null ? ' (before the report\'s tick: not comparable)' : ' = the report\'s'}, ${r.commandsUsed} player commands, map ${r.mapId}, content ${r.contentHash}, ${r.ms} ms`);
    console.log('  load it from the load screen (Import) in the 2050 game');
    return 0;
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return 1;
  }
}
