// A campaign mission on the page's start path, headless (docs/plans/campaign.md section 6, docs/plans/campaign-act1.md): the committed mission file, its map compiled by map kit with the
// 2050 palette, the slots the shell would send, played by `SimHost`. `landfallHost.ts` is this file with Landfall's name on it. Setup as in simHostMission.test.ts; the restore half is the worker's (`RestorePlan`, scripts/testSaves/lib.ts `loadSave`).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, decodeFolder } from '../../../../packages/mapkit/src';
import { loadPalette } from '../../../../packages/mapkit/cli/fixtureHost';
import { compileMission } from '../../../../packages/packs/src/mission';
import type { MissionDifficulty, MissionDoc, MissionStart } from '../../../../packages/packs/src/mission';
import { contentSetOf } from '../../../../packages/client/src/content/contentSet';
import { simVersionHash } from '../../../../packages/client/src/dev/simVersionPlugin';
import { CHECKPOINT_FORMAT } from '@threat-command/sim';
import type { World } from '@threat-command/sim';
import { bundledRulesFiles, nativeRulesSource } from '../../src/games/native2050';
import { UrlMapPackSource } from '../../src/games/placeholder2050';
import type { FromSim, RestorePlan, SimSaveState, SimSetup, SkirmishSlotSetup } from '../../src/sim/protocol';
import { SimHost } from '../../src/sim/simHost';
import { rulesSkirmishOf } from '../../src/sim/rulesSkirmish';

export const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const game = contentSetOf(JSON.parse(readFileSync(join(ROOT, 'content/games/2050.json'), 'utf8')) as Record<string, unknown>);
const rosterFile = JSON.parse(readFileSync(join(ROOT, 'content/rosters/u2050-skirmish.json'), 'utf8')) as { objects: string[]; upgrades: string[] };
const diskFetch = async (url: string) => {
  const path = url.replace(/\?.*$/, '').replace(/^\/@fs/, '');
  try {
    const buf = await readFile(path.startsWith(ROOT) ? path : join(ROOT, path.replace(/^\//, '')));
    return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
  } catch { return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }; }
};

/** The committed mission with this id, from whichever act folder holds it. */
export const missionDoc = (id: string): MissionDoc => {
  const root = join(ROOT, 'content/campaign');
  for (const act of readdirSync(root).filter((d) => /^act\d+$/.test(d)).sort()) {
    const file = join(root, act, `${id}.json`);
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as MissionDoc;
  }
  throw new Error(`no committed mission "${id}" under content/campaign/act*/`);
};

const mapCache = new Map<string, Awaited<ReturnType<typeof compile>>>();
/** A core map as the page compiles it: the map folder with the 2050 palette. */
export async function coreMap(slug: string): Promise<Awaited<ReturnType<typeof compile>>> {
  let m = mapCache.get(slug);
  if (m === undefined) {
    const dir = join(ROOT, 'content/maps/core', slug);
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    m = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
    mapCache.set(slug, m);
  }
  return m;
}

const FACTION: Record<string, string> = { argent: 'u2050.FactionArgent', kiln: 'u2050.FactionKiln', fray: 'u2050.FactionFray', 'null-directive': 'u2050.FactionNullDirective' };

export interface Options {
  /** A slot player's general overrides the file's (`pick` has no default). */
  general?: string;
  /** The person's side, for a mission with `sides` (default: the first). */
  side?: string;
  difficulty: MissionDifficulty;
  /** QA autopilot on slot 1 (`?autopilot=hard&autopilotHuman=1`): a controller plays the human slot. */
  autopilot?: boolean;
  /** The match seed (default 64): a winning script is checked on several. */
  seed?: number;
}

/** The sim setup the page sends for a mission: slot players only (the sim adds the script players), the mission carried in `skirmish.mission`. Generals go to the slots only when one is not Standard (Landfall's setup stays as it was). */
export async function missionSetupOf(id: string, o: Options): Promise<SimSetup> {
  const doc = missionDoc(id);
  const general = o.general ?? (doc.players.some((p) => p.kind === 'human' && p.general === 'pick') ? 'hardlight' : undefined);
  const side = doc.sides === undefined ? undefined : o.side ?? doc.sides[0];
  const start: MissionStart = { id: doc.id, difficulty: o.difficulty, mission: compileMission(doc, o.difficulty, general, side), ...(general === undefined ? {} : { general }), ...(side === undefined ? {} : { side }) };
  const slotPlayers = start.mission.players.filter((p) => p.kind !== 'script');
  const withGenerals = slotPlayers.some((p) => p.general !== 'standard');
  const slots: SkirmishSlotSetup[] = slotPlayers.map((p, i) => ({
    kind: p.kind === 'human' ? 'human' as const : 'ai' as const,
    difficulty: p.kind === 'ai' ? p.level : null,
    faction: FACTION[p.faction] ?? p.faction, color: i, start: (p as { start: number }).start, team: p.team,
    ...(withGenerals ? { general: p.general } : {}),
  }));
  const files = await nativeRulesSource(game.label, game.layout, new UrlMapPackSource(bundledRulesFiles(), diskFetch)).buildRules();
  const input = await coreMap(doc.map.core);
  return {
    kind: 'rules', seed: o.seed ?? 64, files, spawns: [], map: input.mapInput(), roster: { objects: rosterFile.objects, upgrades: rosterFile.upgrades },
    skirmish: {
      ...rulesSkirmishOf({ slots, startingCash: doc.setup.cash, modes: game.modes, generals: game.generals, ...(start.mission.setup.noRushMinutes === undefined ? {} : { noRush: start.mission.setup.noRushMinutes }), noSuperweapons: doc.setup.superweapons === 'none', mission: start }),
      ...(o.autopilot === true ? { autopilot: 'hard' as const, autopilotHuman: true } : {}),
    },
  };
}

/** A4 (docs/plans/campaign-rework.md): the first tick any slot-1 object lost health, from the `damaged` events of the tick messages; null until it happens. */
export interface FirstContact { tick: number | null; /** every `missionCamera` pan the mission asked for, in order (the page pans the camera to each) */ cameras: { tick: number; x: number; y: number }[] }

export interface Run { host: SimHost; world: World; messages: FromSim[]; contact: FirstContact }

/** A host whose messages land in `messages`, except the per-tick snapshots (a long match would hold them all) and all but the newest `ui`. The tick messages are read for the first damage to slot 1 (`contact`) and dropped. */
const hostOf = (messages: FromSim[], contact: FirstContact): SimHost => { const host: SimHost = new SimHost({ now: () => performance.now(), simVersion: simVersionHash(ROOT) }, (m) => {
  if (m.t === 'tick') {
    for (const e of m.events) if (e.type === 'missionCamera') contact.cameras.push({ tick: e.tick, x: e.x, y: e.y });
    if (contact.tick === null) for (const e of m.events) if (e.type === 'damaged' && e.amount > 0 && host.currentWorld?.get(e.victim)?.owner === 1) { contact.tick = e.tick; break; }
    return;
  }
  if (m.t === 'ui') { const at = messages.findIndex((x) => x.t === 'ui'); if (at >= 0) messages.splice(at, 1); }
  messages.push(m);
}); return host; };

export async function startMission(id: string, o: Options): Promise<Run> {
  const messages: FromSim[] = [];
  const contact: FirstContact = { tick: null, cameras: [] };
  const host = hostOf(messages, contact);
  host.handle({ t: 'init', setup: await missionSetupOf(id, o) });
  const errors = messages.filter((m) => m.t === 'error');
  if (errors.length > 0) throw new Error(`mission did not start: ${JSON.stringify(errors)}`);
  return { host, world: host.currentWorld!, messages, contact };
}

/** The `ui.mission` of the newest `ui` message (the panel's source). */
export const lastMission = (messages: FromSim[]) => ([...messages].reverse().find((m): m is Extract<FromSim, { t: 'ui' }> => m.t === 'ui'))?.ui.mission;
export const gameOverOf = (messages: FromSim[]) => messages.find((m): m is Extract<FromSim, { t: 'gameOver' }> => m.t === 'gameOver');

export const planOf = (s: SimSaveState, withState: boolean): RestorePlan => ({
  tick: s.tick, log: s.log, pending: s.pending, checkpoints: s.checkpoints, hash: s.hash, controllersHash: s.controllersHash, contentHash: s.contentHash as string,
  ...(withState && s.checkpoint !== null ? { state: { simVersion: s.simVersion, format: CHECKPOINT_FORMAT, checkpoints: [{ tick: s.tick, json: s.checkpoint }] } } : {}),
});

/** A load: a new host, the same setup, the plan fed as the worker does. */
export async function restoreMission(id: string, o: Options, plan: RestorePlan): Promise<Run & { result: Extract<FromSim, { t: 'restored' }>['result'] }> {
  const messages: FromSim[] = [];
  const contact: FirstContact = { tick: null, cameras: [] };
  const host = hostOf(messages, contact);
  host.handle({ t: 'init', setup: await missionSetupOf(id, o), restore: plan });
  for (let i = 0; i < 10_000_000 && host.isRestoring; i++) host.pump(performance.now());
  const restored = messages.find((m): m is Extract<FromSim, { t: 'restored' }> => m.t === 'restored');
  if (restored === undefined) throw new Error(`no restored message: ${JSON.stringify(messages.filter((m) => m.t === 'error'))}`);
  return { host, world: host.currentWorld!, messages, contact, result: restored.result };
}
