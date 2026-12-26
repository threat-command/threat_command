// One balance match: two computer players of chosen factions and difficulties on one map, stepped until the sim's own victory rule ends the game (gameOver: one side has no counting
// structure left) or the time limit passes. Built on `setupAiMatch` (mapAi.ts), so it plays exactly what `maps:ai` plays.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasStatus } from '@threat-command/sim';
import type { DoctrineFeature, SimEvent, SimObject, World } from '@threat-command/sim';
import { compile, decodeFolder, generateMap } from '../../src';
import type { CompiledMap } from '../../src';
import { loadBiome, loadPalette } from '../fixtureHost';
import { setupAiMatch } from '../mapAi';
import type { AiDifficulty } from '../mapAi';
import { U2050_FACTIONS, u2050Content } from '../u2050Host';
import type { U2050FactionName } from '../u2050Host';
import { classOf } from '../../../client/src/ui/endStats';
import { wavesOf } from './endgame';
import { STANDARD, generalKeyOf, hasGenerals, upgradesOfSpec } from './generals';
import { MatchRecorder } from './record';
import { useEnvOf } from './rosterUse';
import type { MinuteProbe, Recording } from './record';

export type ResourceLevel = 'low' | 'standard' | 'high';
/** A generated map may name the generator's `resources` level and `expansions` count (0..4); absent, the generator's own defaults (standard, 2) apply and the id carries no suffix. */
export type MapRef = { kind: 'gen'; seed: number; size: 'S' | 'M' | 'L' | 'XL'; resources?: ResourceLevel; expansions?: number } | { kind: 'core'; slug: string };
export const mapRefId = (m: MapRef): string => (m.kind === 'gen' ? `gen-${m.size}-${m.seed}${m.resources === undefined ? '' : `-res${m.resources}`}${m.expansions === undefined ? '' : `-exp${m.expansions}`}` : `core-${m.slug}`);

export interface MatchSpec {
  /** Player 1's and player 2's faction (player N starts at start N). */
  factions: [U2050FactionName, U2050FactionName];
  difficulties: [AiDifficulty, AiDifficulty];
  map: MapRef;
  simSeed: number;
  minutes: number;
  /** "No rush" window in minutes (the AIs start no aggression before it), or 0 for none. */
  noRushMinutes: number;
  /** Starting cash for each side; the game's own default when absent. */
  cash?: number;
  /** The skirmish mode of player 1 and player 2 (`aggressive`, `defensive`), or '' for none (the default: the harness grants no mode, as before). */
  modes?: [string, string];
  /** The general of player 1 and player 2 (a key of `content/games/2050.json` `setup.generals`), or '' for Standard or a faction without generals. Absent when neither side has one: the match is the one that never named generals. */
  generals?: [string, string];
  /** Player 1 and player 2 play the hand-written plan alone (the doctrine layer off), for RU7. Absent: the compiled plan. */
  classic?: [boolean, boolean];
  /** Doctrine features switched on for the sides that are not `classic`. Absent: the compiled plan decides. */
  doctrine?: DoctrineFeature[];
}
export const TICKS_PER_SECOND = 30;
/** A game that reached the time limit is scored on value destroyed; the sides are drawn when they are within this share of the value exchanged. */
export const TIMEOUT_DRAW_MARGIN = 0.02;

export type How = 'elimination' | 'timeout' | 'draw';
export interface Outcome {
  /** 1 or 2: the start (player number) that won, or null for a draw. */
  winner: 1 | 2 | null;
  how: How;
}

/** Who won. `gameOver` is the sim's own victory rule; with none, the limit decides on value killed (marked "timeout"). */
export function decideOutcome(rec: Recording): Outcome {
  if (rec.winners !== null) {
    if (rec.winners.length === 1) return { winner: rec.winners[0] as 1 | 2, how: 'elimination' };
    return { winner: null, how: 'draw' };
  }
  const [a, b] = rec.sides;
  const ka = a?.valueKilled ?? 0;
  const kb = b?.valueKilled ?? 0;
  const total = ka + kb;
  if (total === 0 || Math.abs(ka - kb) <= total * TIMEOUT_DRAW_MARGIN) return { winner: null, how: 'draw' };
  return { winner: ka > kb ? 1 : 2, how: 'timeout' };
}

export interface MatchResult {
  id: string;
  spec: MatchSpec;
  /** The command that plays only this match again. */
  command: string;
  map: { id: string; logicHash: string };
  outcome: Outcome;
  /** The game ended by the victory rule (false: the limit). */
  ended: boolean;
  ticks: number;
  seconds: number;
  recording: Recording;
  /** The sim's state hash at the end: the determinism witness. */
  stateHash: string;
}

const CORE = fileURLToPath(new URL('../../../../content/maps/core/', import.meta.url));
const mapCache = new Map<string, Promise<CompiledMap>>();
/** A compiled map by reference, cached per process. Generated maps use the 2050 game's own recipe (palette u2050, biome u2050.temperate, roads "some"). */
export function loadMap(ref: MapRef): Promise<CompiledMap> {
  const key = mapRefId(ref);
  let p = mapCache.get(key);
  if (p === undefined) {
    p = (async () => {
      if (ref.kind === 'gen') {
        const palette = loadPalette('u2050');
        // The AI and balance suites are tuned on the 1.9.0 map; moving them to the current generator is separate work.
        const folder = generateMap({ settings: { schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: ref.seed, biome: 'u2050.temperate', roads: 'some', size: ref.size, layout: 'star', ...(ref.resources === undefined ? {} : { resources: ref.resources }), ...(ref.expansions === undefined ? {} : { expansions: ref.expansions }) } as never, palette, biome: loadBiome('u2050.temperate'), version: '1.9.0' });
        return compile(folder, { palette });
      }
      const dir = join(CORE, ref.slug);
      const files: Record<string, Uint8Array> = {};
      for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
      const folder = await decodeFolder(files);
      return compile(folder, { palette: loadPalette(folder.doc.meta.requires.palette) });
    })();
    mapCache.set(key, p);
  }
  return p;
}

export function matchId(s: MatchSpec): string {
  return `${s.factions[0]}-${s.factions[1]}|${s.difficulties[0]}:${s.difficulties[1]}|${mapRefId(s.map)}|seed${s.simSeed}|${s.minutes}m${s.noRushMinutes > 0 ? `|norush${s.noRushMinutes}m` : ''}${modesOf(s) === '' ? '' : `|modes ${modesOf(s)}`}${generalsArgOf(s) === '' ? '' : `|generals ${generalsArgOf(s)}`}${classicOf(s) === '' ? '' : `|classic ${classicOf(s)}`}${s.doctrine === undefined ? '' : `|doctrine ${s.doctrine.join('+')}`}`;
}

/** The `--classic` text of a spec (`first`, `second`, `first,second`), empty when no side plays the hand-written plan. */
export const classicOf = (s: MatchSpec): string => [s.classic?.[0] === true ? 'first' : '', s.classic?.[1] === true ? 'second' : ''].filter((x) => x !== '').join(',');

/** The `--modes` text of a spec (`NullDirective=aggressive,...`), empty when no side has a mode. */
const modesOf = (s: MatchSpec): string => [0, 1].flatMap((i) => (s.modes?.[i] ? [`${s.factions[i]}=${s.modes[i]}`] : [])).join(',');

/** The `--generals` text of a spec (`Argent=skyward`), empty when no side has a general. Two sides of one faction with different generals (a mixed mirror) read `1:Argent=skyward,2:Argent=standard`, so the id still says which start had which. */
export const generalsArgOf = (s: MatchSpec): string => {
  const keys = [generalKeyOf(s, 0), generalKeyOf(s, 1)];
  if (keys[0] === '' && keys[1] === '') return '';
  if (s.factions[0] === s.factions[1] && keys[0] !== keys[1]) return keys.map((k, i) => `${i + 1}:${s.factions[i]}=${k === '' ? STANDARD : k}`).join(',');
  return [0, 1].flatMap((i) => (keys[i] === '' ? [] : [`${s.factions[i]}=${keys[i]}`])).filter((x, i, a) => a.indexOf(x) === i).join(',');
};

/** The CLI line that plays exactly this match (one pairing in the listed order, one map, one seed). */
export function commandFor(s: MatchSpec): string {
  const map = s.map.kind === 'gen' ? `--mapseeds ${s.map.seed} --mapsize ${s.map.size}${s.map.resources === undefined ? '' : ` --resources ${s.map.resources}`}${s.map.expansions === undefined ? '' : ` --expansions ${s.map.expansions}`}` : `--maps ${s.map.slug}`;
  return `npm run balance -- --pairings ${s.factions[0]}-${s.factions[1]} --starts as-listed --sides ${s.difficulties[0]}:${s.difficulties[1]} ${map} --simseeds ${s.simSeed} --minutes ${s.minutes}${s.noRushMinutes > 0 ? ` --no-rush ${s.noRushMinutes}` : ''}${s.cash === undefined ? '' : ` --cash ${s.cash}`}${` --modes ${modesOf(s) === '' ? 'none' : modesOf(s)}`}${generalsArgOf(s) === '' ? '' : ` --generals ${generalsArgOf(s)}`}${classicOf(s) === '' ? '' : ` --classic ${classicOf(s)}`}${s.doctrine === undefined ? '' : ` --doctrine ${s.doctrine.join(',')}`}`;
}

/** Optional looks at a match while it is played (the AI tests read the world at the end, and the events as they come). Nothing here changes the match. */
export interface MatchProbe {
  onEvents?: (events: readonly SimEvent[]) => void;
  onTick?: (world: World, tick: number) => void;
  onEnd?: (world: World, players: readonly number[]) => void;
}

export async function playMatch(spec: MatchSpec, probe: MatchProbe = {}): Promise<MatchResult> {
  const c = await loadMap(spec.map);
  if (c.map.startPositions.length !== 2) throw new Error(`balance plays 1v1: map ${c.id} has ${c.map.startPositions.length} starts`);
  const { world, ids, factionOf } = setupAiMatch(c, {
    game: '2050', seed: spec.simSeed, factions: spec.factions.map((f) => U2050_FACTIONS[f]), difficulties: spec.difficulties,
    cash: spec.cash ?? world2050Cash(),
    ...(upgradesOfSpec(spec) === undefined ? {} : { upgrades: upgradesOfSpec(spec) as string[][] }),
    ...(spec.classic === undefined ? {} : { classic: spec.classic }),
    ...(spec.doctrine === undefined ? {} : { doctrine: spec.doctrine }),
    ...(spec.noRushMinutes > 0 ? { noRushTicks: Math.round(spec.noRushMinutes * 60 * TICKS_PER_SECOND) } : {}),
  });
  const rec = new MatchRecorder(
    { kindsOf: (t) => world.content.template(t)?.kinds ?? [], costOf: (t) => world.content.template(t)?.cost.money ?? 0, relation: (a, b) => world.relationship(a, b), use: useEnvOf(world) },
    ids.map((p) => ({ player: p, faction: factionOf(p), ...(sideGeneral(spec, p - 1) === undefined ? {} : { general: sideGeneral(spec, p - 1) as string }) })),
  );
  rec.noteStartUpgrades(Object.fromEntries(ids.map((p) => [p, [...(world.players[p]?.upgrades ?? [])]])));
  const limit = Math.round(spec.minutes * 60 * TICKS_PER_SECOND);
  const minuteTicks = 60 * TICKS_PER_SECOND;
  let ticks = 0;
  let logged = 0;
  for (let t = 1; t <= limit; t++) {
    const r = world.step();
    ticks = t;
    const log = world.commandLog();
    rec.ingest(r.events as readonly SimEvent[], log.slice(logged));
    logged = log.length;
    probe.onEvents?.(r.events as readonly SimEvent[]);
    probe.onTick?.(world, t);
    const over = r.events.some((e) => e.type === 'gameOver');
    if (t % minuteTicks === 0 && !over) rec.sampleMinute(t / minuteTicks, probeMinute(world, ids));
    if (over) break;
  }
  probe.onEnd?.(world, ids);
  const recording = rec.result(ticks, Object.fromEntries(ids.map((p) => [p, world.players[p]?.sciencePurchasePoints ?? 0])), { waves: wavesOf(world.commandLog()), standing: probeMinute(world, ids) });
  return {
    id: matchId(spec), spec, command: commandFor(spec), map: { id: c.id, logicHash: c.logicHash }, outcome: decideOutcome(recording), ended: recording.winners !== null, ticks, seconds: ticks / TICKS_PER_SECOND,
    recording, stateHash: (world.hash() >>> 0).toString(16),
  };
}

/** The general a side's record names: its key, 'standard' for a faction with generals that plays none, and nothing for a faction without generals. */
const sideGeneral = (spec: MatchSpec, i: number): string | undefined => (hasGenerals(spec.factions[i] as U2050FactionName) ? generalKeyOf(spec, i as 0 | 1) || STANDARD : undefined);

/** What the world says about each side now: its supply centres and harvesters, whether a warehouse with stock lies within a harvester's reach, its bank and its spare power. */
export function probeMinute(world: World, players: readonly number[]): MinuteProbe[] {
  const objs = world.objects();
  const reachOf = reachCache.get(world) ?? reachCache.set(world, new Map()).get(world)!;
  const warehouses = objs.filter((o) => o.slots.dock?.kind === 'supplyWarehouse' && (o.slots.dock.boxesStored?.() ?? 0) > 0 && !isGone(o));
  return players.map((p) => {
    const mine = objs.filter((o) => o.owner === p && !isGone(o));
    const harvesters = mine.filter((o) => o.slots.supplyTruck !== undefined);
    const centres = mine.filter((o) => o.slots.dock?.kind === 'supplyCenter').length;
    const stock = harvesters.some((h) => {
      const scan = (h.slots.supplyTruck as { warehouseScanDistance?: () => number } | undefined)?.warehouseScanDistance?.() ?? 0;
      return warehouses.some((w) => world.relationship(p, w.owner) !== 'enemies' && (w.pos.x - h.pos.x) ** 2 + (w.pos.y - h.pos.y) ** 2 < scan * scan);
    });
    // the boxes a harvester could be sent to from the side's supply centres: stocked warehouses it is not at war with within the harvesters' scan distance of a centre. Null while no harvester has ever shown the distance.
    const scans = harvesters.map((h) => (h.slots.supplyTruck as { warehouseScanDistance?: () => number } | undefined)?.warehouseScanDistance?.() ?? 0);
    if (scans.length > 0) reachOf.set(p, Math.max(reachOf.get(p) ?? 0, ...scans));
    const reach = reachOf.get(p);
    const centreObjs = mine.filter((o) => o.slots.dock?.kind === 'supplyCenter');
    const stockLeft = reach === undefined ? null : centreObjs.length === 0 ? 0 : warehouses.reduce((n, w) => (world.relationship(p, w.owner) !== 'enemies' && centreObjs.some((c) => (w.pos.x - c.pos.x) ** 2 + (w.pos.y - c.pos.y) ** 2 < reach * reach) ? n + (w.slots.dock?.boxesStored?.() ?? 0) : n), 0);
    // the home stock (plan 2050-long-term-income-tuning step 0): the same count at the harvester's own, unscaled scan distance (the AI's is doubled), so a spent home dock reads 0 while a dock across the map still has boxes
    const home = reach === undefined ? undefined : reach / (world.players[p]?.type === 'computer' ? 2 : 1);
    const homeStock = home === undefined ? null : centreObjs.length === 0 ? 0 : warehouses.reduce((n, w) => (world.relationship(p, w.owner) !== 'enemies' && centreObjs.some((c) => (w.pos.x - c.pos.x) ** 2 + (w.pos.y - c.pos.y) ** 2 < home * home) ? n + (w.slots.dock?.boxesStored?.() ?? 0) : n), 0);
    const ps = world.players[p];
    // the army is what the side can fight with: the cost of its live units (the unit class of the stats, not structures or projectiles)
    const army = mine.reduce((n, o) => (classOf(o.template.kinds) === 'unit' ? n + o.template.cost.money : n), 0);
    // the victory rule's own count (victory/index.ts `countsForVictory`): a structure with `mpCountForVictory`, not destroyed or dying
    const victoryStructures = objs.filter((o) => o.owner === p && o.template.kinds.includes('structure') && o.template.kinds.includes('mpCountForVictory') && !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying')).length;
    return { player: p, centres, harvesters: harvesters.length, stock, stockLeft, homeStock, bank: ps?.money ?? 0, excess: (ps?.energyProduction ?? 0) - (ps?.energyConsumption ?? 0), army, victoryStructures };
  });
}
/** The largest warehouse scan distance each side's harvesters have shown, per world: a side with no harvester left still has a reach. */
const reachCache = new WeakMap<World, Map<number, number>>();
const isGone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');

/** What a 2050 skirmish starts each side with unless the setup screen says otherwise. */
const world2050Cash = (): number => u2050Content().gameData.defaultStartingCash;
