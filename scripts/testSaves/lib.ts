// Makes and checks the test saves (docs/qa/test-saves.md): the page's own start path run headless. A spec becomes the 2050 setup the screen would hold, its generated map, the slots the
// game starts with and an opening (`SkirmishSlotSetup`, `SkirmishSetup.prelude`); the worker host plays the opening exactly as the page's load screen waits for it; the save is the
// document the save service writes (`saveOf`, `stateOf`). Nothing here is a second implementation of a rule: every step calls the code the game runs, and the sim setup's `skirmish` block
// is the page's own builder (`rulesSkirmishOf`), so what the page sends for a setup-screen game is what a save here was made with.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile, decodeFolder, generateMap } from '@threat-command/mapkit';
import type { CompiledMap } from '@threat-command/mapkit';
import { CHECKPOINT_FORMAT } from '@threat-command/sim';
import type { MapPackInput, World } from '@threat-command/sim';
import type { RoadTypesV0 } from '@threat-command/packs';
import type { MissionStart } from '@threat-command/packs/sim';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { factionRowsOf, sideTable } from '@threat-command/client/content/sides';
import { unpackCheckpoint } from '@threat-command/client/save/pack';
import type { SaveV1 } from '@threat-command/client/save/format';
import { loadBiome, loadPalette } from '../../packages/mapkit/cli/fixtureHost';
import { readU2050Rules } from '../../packages/mapkit/cli/u2050Host';
import { simVersionHash } from '../../packages/client/src/dev/simVersionPlugin';
import { mapOfSave } from '../../apps/game/src/save/mapSource';
import { missionStartOf } from '../../apps/game/src/save/missionStart';
import { SimHost } from '../../apps/game/src/sim/simHost';
import type { FromSim, RestorePlan, RestoreResult, SimSaveState, SimSetup, SkirmishReady } from '../../apps/game/src/sim/protocol';
import { freshPlan, preludeDifficulty } from '../../apps/game/src/sim/inProgress';
import type { Opening } from '../../apps/game/src/sim/inProgress';
import { newSetup, victoryModeOf } from '../../apps/game/src/ui/theme2050/setupModel';
import { objectiveCountOf } from '../../apps/game/src/ui/theme2050/mapPreview';
import type { Setup2050 } from '../../apps/game/src/ui/theme2050/setupModel';
import { slotsForGame } from '../../apps/game/src/ui/theme2050/setupModel';
import { rulesSkirmishOf } from '../../apps/game/src/sim/rulesSkirmish';
import { contentSetOf } from '../../packages/client/src/content/contentSet';
import type { GeneralEntry, ModeEntry } from '../../packages/client/src/content/contentSet';
import { BIOME_2050, PALETTE_2050, generatedMapId, settingsOfForm } from '../../apps/game/src/ui/theme2050/maps';
import { defaultForm, settingsOf } from '../../apps/game/src/editor/ui/generate';
import type { GenerateForm } from '../../apps/game/src/editor/ui/generate';
import { saveOf } from '../../apps/game/src/save/saveService';
import type { SaveStart } from '../../apps/game/src/save/types';
import { openingCamera } from '../../apps/game/src/input/camera';
import type { SkirmishSlotSetup } from '../../apps/game/src/sim/protocol';
import type { TestSaveSpec } from './specs';

export const REPO = fileURLToPath(new URL('../../', import.meta.url));
/** Fixed, so regenerating an unchanged save writes the same bytes. */
export const SAVED_AT = '2026-10-26T12:00:00.000Z';
export const simVersion = (): string => simVersionHash(REPO);

const read = (rel: string): string => readFileSync(`${REPO}${rel}`, 'utf8');
let sidesDone = false;
let rulesCache: ReturnType<typeof readU2050Rules> | null = null;

/** The skirmish modes the 2050 page offers (`content/games/2050.json` `setup.modes`). */
export const modes2050 = (): readonly ModeEntry[] => contentSetOf(JSON.parse(read('content/games/2050.json'))).modes;
/** The generals the 2050 page offers (`content/games/2050.json` `setup.generals`). */
export const generals2050 = (): readonly GeneralEntry[] => contentSetOf(JSON.parse(read('content/games/2050.json'))).generals;

/** The ruleset and roster the 2050 page plays (`content/games/2050.json`), and the side keys of its setup screen. */
export function rules2050(): { files: ReturnType<typeof readU2050Rules>; roster: { objects: string[]; upgrades: string[] } } {
  rulesCache ??= readU2050Rules();
  if (!sidesDone) {
    const game = JSON.parse(read('content/games/2050.json')) as { setup: { sides: { key: string; faction: string }[] } };
    configureSides(sideTable(game.setup.sides, factionRowsOf(rulesCache['factions']?.entries ?? [])));
    sidesDone = true;
  }
  const r = JSON.parse(read('content/rosters/u2050-skirmish.json')) as { objects: string[]; upgrades: string[] };
  // the whole roster document, as the page passes it: its schema, id and description are part of the content hash
  return { files: rulesCache, roster: r };
}

/** The setup screen's state for a spec: the map form, one slot per start, the teams, the stage. */
export function setupOf(spec: TestSaveSpec): Setup2050 {
  rules2050();
  const form: GenerateForm = { ...defaultForm(spec.form.seed, BIOME_2050), ...spec.form, players: spec.slots.length, biome: BIOME_2050 };
  const base = newSetup({ source: 'generate', form }, spec.slots.length);
  const slots = spec.slots.map((s, i) => ({ mode: s.mode, side: s.side, color: i, start: i + 1 }));
  const teams = spec.slots.map((s) => s.team ?? 0);
  // the generals only when a spec names one, so a spec that names none makes the setup (and the save) it always did
  const generals = spec.slots.some((s) => s.general !== undefined) ? { generals: spec.slots.map((s) => s.general ?? '') } : {};
  return { ...base, ...generals, model: { ...base.model, slots, ...(spec.cash === undefined ? {} : { cash: spec.cash }), ...(spec.noRush === undefined ? {} : { noRush: spec.noRush }), ...(spec.queueLimit === undefined ? {} : { queueLimit: spec.queueLimit }) }, teams, stage: spec.minutes, ...(spec.quiet === true ? { quiet: true } : {}), ...(spec.victory === undefined || spec.victory === 'annihilation' ? {} : { victory: spec.victory }) };
}

/** The map of a setup, generated and compiled as the page's map worker does. */
export async function compileMap(setup: Setup2050, version?: string): Promise<CompiledMap> {
  if (setup.map.source !== 'generate') throw new Error('a test save plays a generated map');
  const settings = settingsOfForm(setup.map.form, settingsOf);
  const palette = loadPalette(PALETTE_2050);
  const roadTypes = JSON.parse(read('content/packs/u2050-world/roads.json')) as RoadTypesV0;
  const folder = generateMap({ settings, palette, biome: loadBiome(settings.biome), id: generatedMapId(settings), ...(version === undefined ? {} : { version }) });
  return compile(folder, { palette, roadTypes });
}

/** The sim setup `App.beginRulesSkirmishOn` sends for these choices: its `skirmish` block is the page's own builder (`rulesSkirmishOf`), not a copy of it. */
export function simSetupOf(setup: Setup2050, slots: SkirmishSlotSetup[], c: CompiledMap, opening: Opening | null, mission?: MissionStart): SimSetup {
  const { files, roster } = rules2050();
  const map: MapPackInput = c.mapInput();
  return {
    kind: 'rules', seed: opening?.seed ?? 61, files, spawns: [], map, roster,
    skirmish: rulesSkirmishOf({
      slots, startingCash: setup.model.cash, modes: modes2050(), generals: generals2050(), prelude: opening,
      ...(mission === undefined ? {} : { mission }),
      ...(setup.model.queueLimit === undefined ? {} : { queueLimit: setup.model.queueLimit }),
      ...(setup.model.noRush === undefined ? {} : { noRush: setup.model.noRush }),
      // ways to win: the shell's rule (a Domination pick on a map with no objectives plays as Annihilation); a setup without a choice sends what it always did
      ...(setup.victory === undefined ? {} : { victoryMode: victoryModeOf(setup, objectiveCountOf(c.map, loadPalette(PALETTE_2050))) }),
    }),
  };
}

/** The start descriptor the 2050 shell leaves on the App (`pendingStart`) and the save carries. */
export function startOf(setup: Setup2050, slots: SkirmishSlotSetup[], c: CompiledMap, opening: Opening, mission?: MissionStart): SaveStart {
  const form = (setup.map as { form: GenerateForm }).form;
  return { kind: '2050.skirmish', map: { id: c.id, label: `Seed ${form.seed}`, logicHash: c.logicHash }, setup, slots, prelude: opening, ...(mission === undefined ? {} : { mission }) };
}

export function host(): { h: SimHost; posted: FromSim[] } {
  const posted: FromSim[] = [];
  const v = simVersion();
  return { h: new SimHost({ now: () => performance.now(), simVersion: v }, (m) => void posted.push(m)), posted };
}

export const restoredOf = (posted: FromSim[]): RestoreResult | undefined => (posted.find((p) => p.t === 'restored') as { result: RestoreResult } | undefined)?.result;

function pumpUntilDone(h: SimHost): void {
  for (let i = 0; i < 10_000_000 && h.isRestoring; i++) h.pump(performance.now());
}

/** What the field holds for one player: for the docs and for the sanity checks. */
export interface SideFacts { player: number; faction: string; type: string; structures: number; units: number; armed: number; money: number; rank: number; sciences: number; upgrades: number; topStructures: string[]; topUnits: string[] }

export function factsOf(w: World): SideFacts[] {
  const out: SideFacts[] = [];
  for (let p = 1; p < w.players.length; p++) {
    const me = w.players[p];
    if (me === undefined) continue;
    const mine = w.objects().filter((o) => o.owner === p && !o.template.kinds.includes('projectile'));
    const structures = mine.filter((o) => o.template.kinds.includes('structure'));
    const units = mine.filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('selectable'));
    const count = (list: typeof mine): string[] => {
      const m = new Map<string, number>();
      for (const o of list) m.set(o.template.id, (m.get(o.template.id) ?? 0) + 1);
      return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => `${n} ${id.replace(/^u2050\./, '')}`);
    };
    out.push({
      player: p, faction: me.faction.replace(/^u2050\.Faction/, ''), type: me.type, structures: structures.length, units: units.length,
      armed: units.filter((o) => o.template.kinds.includes('canAttack')).length, money: Math.round(me.money), rank: me.rankLevel, sciences: me.sciences.size, upgrades: me.upgrades.size,
      topStructures: count(structures), topUnits: count(units),
    });
  }
  return out;
}

export interface Made { save: SaveV1; spec: TestSaveSpec; opening: Opening; wipes: { seed: number; at: number }[]; facts: SideFacts[]; ms: number; tick: number; mapLabel: string; logicHash: string }

/** Plays the opening of a spec (the next seed after a wiped one, up to `tries`) and writes the save. */
export async function makeSave(spec: TestSaveSpec, say: (s: string) => void = () => undefined, tries = 24): Promise<Made> {
  const setup = setupOf(spec);
  const c = await compileMap(setup, spec.mapVersion);
  const slots = slotsForGame(setup, () => 0, modes2050(), generals2050());
  const difficulty = preludeDifficulty(slots);
  const ticks = spec.minutes * 1800;
  const wipes: { seed: number; at: number }[] = [];
  for (let n = 0; n < tries; n++) {
    const opening: Opening = { ticks, difficulty, seed: spec.seed + n, ...(spec.quiet === true ? { quiet: true } : {}) };
    const t0 = performance.now();
    const x = host();
    x.h.handle({ t: 'init', setup: simSetupOf(setup, slots, c, opening), restore: freshPlan(ticks) });
    pumpUntilDone(x.h);
    const r = restoredOf(x.posted);
    const ms = Math.round(performance.now() - t0);
    if (r === undefined) throw new Error(`${spec.id}: no restored message: ${x.posted.filter((p) => p.t === 'error').map((p) => (p as { message: string }).message).join('; ')}`);
    if (!r.ok) { say(`  seed ${opening.seed}: ${r.message} (${ms} ms)`); wipes.push({ seed: opening.seed, at: r.tick }); continue; }
    const world = x.h.currentWorld as World;
    const facts = factsOf(world);
    const me = facts[0] as SideFacts;
    const need = spec.minutes <= 5 ? { s: 5, a: 4 } : spec.minutes <= 12 ? { s: 6, a: 6 } : { s: 7, a: 8 };
    const weakest = facts.reduce((a, b) => (b.structures < a.structures ? b : a));
    if (spec.minutes >= 8 && weakest.structures < 3) { say(`  seed ${opening.seed}: player ${weakest.player} is nearly gone (${weakest.structures} structures), trying the next seed`); wipes.push({ seed: opening.seed, at: r.tick }); continue; }
    if (me.structures < need.s || me.armed < need.a) { say(`  seed ${opening.seed}: the person's side is thin (${me.structures} structures, ${me.armed} armed units; wanted ${need.s} and ${need.a}), trying the next seed`); wipes.push({ seed: opening.seed, at: r.tick }); continue; }
    const state: SimSaveState = x.h.saveState();
    const readyMsg = x.posted.find((p) => p.t === 'ready') as unknown as { map: { width: number; height: number }; skirmish?: SkirmishReady };
    const ready = readyMsg.skirmish;
    const players = (ready?.players ?? []).map((p, i) => ({ player: p.player, kind: p.kind, difficulty: p.difficulty, faction: p.faction, color: p.color, start: p.start, ...(slots[i]?.team === undefined ? {} : { team: slots[i]?.team }) }));
    const start = startOf(setup, slots, c, opening);
    const at = ready?.focus ?? { x: 0, y: 0 };
    const camera = openingCamera(at, { minX: 0, minY: 0, maxX: readyMsg.map.width, maxY: readyMsg.map.height }, 0.8, 16 / 9);
    const save = saveOf({
      state, start, view: { camera, selection: [], groups: {} }, game: '2050', kind: 'manual', title: spec.title, players: players as never, now: new Date(SAVED_AT), build: null,
    });
    // No `sim.state`: a checkpoint names the sim's functions by a hash of their source, which differs between the bundlers that built the game (the dev server, the production build, this
    // script), so a checkpoint made here is refused in the page and the load replays anyway. The log is the whole save, and smaller.
    return { save, spec, opening, wipes, facts, ms, tick: state.tick, mapLabel: `Seed ${(setup.map as { form: GenerateForm }).form.seed}`, logicHash: c.logicHash };
  }
  throw new Error(`${spec.id}: no seed reached ${spec.minutes}:00 with the person's side standing (${wipes.map((w) => `${w.seed}@${w.at}`).join(', ')})`);
}

/** The sim setup of a saved game, rebuilt from its start descriptor the way the shell's load does (the saved map source when it has one, else the map generated again; it must have the save's logicHash). */
export async function simSetupOfSave(save: SaveV1): Promise<SimSetup> {
  const st = save.start as unknown as { setup: Setup2050; slots: SkirmishSlotSetup[]; map: { logicHash: string | null }; prelude?: Opening };
  const c = await mapOfSave(save.start, st.map.logicHash, async (files) => compile(await decodeFolder(files), { palette: loadPalette(PALETTE_2050), roadTypes: JSON.parse(read('content/packs/u2050-world/roads.json')) as RoadTypesV0 }), (version) => compileMap(st.setup, version));
  if (st.map.logicHash !== null && c.logicHash !== st.map.logicHash) throw new Error(`the map of ${save.meta.title} is not the same map any more (logicHash ${c.logicHash}, the save has ${st.map.logicHash})`);
  return simSetupOf(st.setup, st.slots, c, st.prelude ?? null, missionStartOf(save.start) ?? undefined);
}

export async function planOf(save: SaveV1, withState: boolean): Promise<RestorePlan> {
  const plan: RestorePlan = { tick: save.sim.tick, log: save.sim.log as never, pending: save.sim.pending as never, checkpoints: save.sim.checkpoints, hash: save.sim.hash, controllersHash: save.sim.controllersHash, contentHash: save.sim.contentHash };
  const s = save.sim.state;
  if (!withState || s === undefined) return plan;
  const checkpoints = [];
  for (const cp of s.checkpoints) checkpoints.push({ tick: cp.tick, json: await unpackCheckpoint(cp.data) });
  return { ...plan, state: { simVersion: s.simVersion, format: CHECKPOINT_FORMAT, checkpoints } };
}

/** Loads a save into a new host, the worker's way: by its checkpoint, or (`withState` false) by replaying its log. */
export async function loadSave(save: SaveV1, withState: boolean): Promise<{ result: RestoreResult | undefined; h: SimHost; ms: number }> {
  const setup = await simSetupOfSave(save);
  const plan = await planOf(save, withState);
  const x = host();
  const t0 = performance.now();
  x.h.handle({ t: 'init', setup, restore: plan });
  pumpUntilDone(x.h);
  return { result: restoredOf(x.posted), h: x.h, ms: Math.round(performance.now() - t0) };
}
