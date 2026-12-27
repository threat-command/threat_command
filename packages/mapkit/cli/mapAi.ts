// `npm run maps:ai -- <source folder> [--minutes 15] [--palette fixture] [--seed N]` (docs/plans/maps-2050.md MK-12): the game's fixture AI against itself on a compiled map, headless,
// through the sim's own skirmish setup, one AI per start (every player an enemy of every other, as a skirmish sets them up). Reports what the AI did with the map: structures built,
// supply delivered, the share of attacking units that walked the generated approach paths, the first time each side reached an enemy's OuterPerimeter, and units stuck. Exit 1 when a
// gate condition fails.

import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createPathProbe, createSim, hasStatus, skirmishPlayerSetups, spawnMapObjects, startSkirmish, fromMapPack, AI_LEVEL_ASSIST } from '@threat-command/sim';
import type { DoctrineFeature, PlayerAssist, SimEvent, Vec2, World } from '@threat-command/sim';
import { compile, decodeFolder } from '../src';
import type { CompiledMap } from '../src';
import { pointInPolygon } from '../src/geometry';
import { fixtureContent, loadPalette } from './fixtureHost';
import { u2050Content, u2050FactionOf, u2050Parts } from './u2050Host';
import { skirmishParts } from '../../sim/tests/fixtures/skirmishEngine';
import { StatsTracker } from '../../client/src/ui/endStats';

/** A 2050 game gives every Easy AI smaller attack teams (`SMALL_TEAM_PCT` in apps/game `modeView.ts`); the headless match does the same so its Easy plays as the game's does. */
const EASY_TEAM_PCT = 70;
export type AiDifficulty = 'easy' | 'normal' | 'hard';
export interface AiMatchOptions {
  minutes?: number; seed?: number; difficulty?: AiDifficulty; cash?: number;
  /** The game to play: the sim's fixture (default) or the 2050 ruleset (Argent against Kiln). */ game?: 'fixture' | '2050';
  /** Balance harness: the faction id of each player, player 1 first (default: the game's alternating pair). */ factions?: readonly string[];
  /** Every player plays player 1's faction (when `factions` names none for them), so a map gate measures the map, not a faction pairing. */ mirror?: boolean;
  /** Balance harness: one difficulty per player, player 1 first (default: `difficulty` for everybody). */ difficulties?: readonly AiDifficulty[];
  /** Balance harness: player upgrades each player owns from tick 0, player 1 first (a skirmish mode is granted this way: `u2050.Upgrade_ModeAggressive`). */ upgrades?: readonly (readonly string[])[];
  /** Balance harness: per player, play the hand-written plan alone (no doctrine layer), player 1 first. */ classic?: readonly boolean[];
  /** Balance harness: the doctrine features switched on for every player that is not `classic`. Absent: the compiled plan decides. */ doctrine?: readonly DoctrineFeature[];
  /** The map starts that are played, in player order (player 1 sits at seats[0], player 2 at seats[1]); the rest of the map's starts stay empty, as a mission that names two sides leaves them. Default: every start. */ seats?: readonly number[];
  /** Players that get no controller: a seat that stands idle (a player the human has not started to play, or a seat left empty). */ idle?: readonly number[];
  /** Game setup "No rush": the AIs start no aggression before this tick. */ noRushTicks?: number;
}

export interface AiMatchReport {
  map: string; logicHash: string; minutes: number; seed: number;
  players: {
    player: number; structuresBuilt: number; unitsBuilt: number; moneyEarned: number; structuresLost: number; unitsLost: number;
    /** Structures standing inside this player's own InnerPerimeter at the end, and the most at any sample (a base that was destroyed has fewer at the end). */
    structuresInInner: number; peakStructuresInInner: number;
    /** Samples of this player's attacking units between the two outer perimeters: how many were within 120 units of an approach path (by role), and how many were elsewhere. */
    attackerSamples: number; onPath: { center: number; flank: number; backdoor: number }; offPath: number;
    /** Attacking ground units that rose `CLIMB` or more (they took a ramp up), and those of them that then came down as far again (they went over a top). Sampled every 5 s. */
    climbed: number; crossed: number;
    /** Game second the first of this player's units stood inside an enemy's OuterPerimeter, or null. */
    reachedEnemyOuterAt: number | null; /** The first enemy whose OuterPerimeter it reached. */ reachedEnemy?: number;
  }[];
  /** Game second one side was left standing, and who; null when the time limit came first. */
  finishedAt: number | null; winners: number[];
  stuck: number;
  /** What stood still: the owner, the template and where. */
  stuckUnits: { owner: number; template: string; at: [number, number]; second: number; /** A wall, cliff or water cell within 25 units: the map may be the cause. */ nearTerrain: boolean; /** The objects within 40 units (kind-less ids): a jam of units, or a structure or prop in the way. */ neighbours: string[] }[];
  gate: { ok: boolean; failures: string[] };
}

/** A rise or fall of this much is a change of level (vertical maps stand their levels about 43 apart; a swell of the ground is a few units). */
const CLIMB = 30;

const dist = (a: Vec2, b: Vec2): number => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
function nearSegments(p: Vec2, pts: readonly Vec2[], within: number): boolean {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as Vec2;
    const b = pts[i + 1] as Vec2;
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const l2 = vx * vx + vy * vy;
    const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2));
    if (dist(p, { x: a.x + vx * t, y: a.y + vy * t }) <= within) return true;
  }
  return pts.length === 1 && dist(p, pts[0] as Vec2) <= within;
}

/** The world of one headless AI match, started: one computer player per start of the map, every one an enemy of the others, as a skirmish sets them up. Shared by `runAiMatch` and the balance harness. */
export function setupAiMatch(c: CompiledMap, opts: AiMatchOptions = {}): { world: World; ids: number[]; factionOf: (p: number) => string } {
  const seed = opts.seed ?? 61;
  const is2050 = opts.game === '2050';
  const content = is2050 ? u2050Content() : fixtureContent();
  const map = fromMapPack(c.mapInput());
  const parts = (is2050 ? u2050Parts : skirmishParts)(map, content);
  const n = c.map.startPositions.length;
  const seats = opts.seats ?? Array.from({ length: n }, (_, i) => i + 1);
  const ids = seats.map((_, i) => i + 1);
  const baseFaction = (p: number): string => (is2050 ? u2050FactionOf(p) : p % 2 === 1 ? 'fx.AiUsa' : 'fx.AiChina');
  const factionOf = (p: number): string => opts.factions?.[p - 1] ?? baseFaction(opts.mirror === true ? 1 : p);
  const difficultyOf = (p: number): AiDifficulty => opts.difficulties?.[p - 1] ?? opts.difficulty ?? 'normal';
  const slots = ids.map((index) => ({ index, faction: factionOf(index), color: index, type: 'computer' as const, ...(opts.upgrades?.[index - 1] === undefined ? {} : { upgrades: opts.upgrades[index - 1] }) }));
  const players = skirmishPlayerSetups(content, slots, opts.cash ?? 10000).map((p) => ({ ...p, difficulty: difficultyOf(p.index), ...(is2050 && AI_LEVEL_ASSIST[difficultyOf(p.index)] !== undefined ? { assist: { ...AI_LEVEL_ASSIST[difficultyOf(p.index)] as PlayerAssist } } : {}) }));
  const world: World = createSim({ seed, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true, ...(opts.noRushTicks === undefined ? {} : { noRushTicks: opts.noRushTicks }) });
  parts.bind?.(world);
  for (const i of ids) {
    if (opts.idle?.includes(i) === true) continue;
    const ctl = parts.controllers?.(i, { difficulty: difficultyOf(i), ...(is2050 && difficultyOf(i) === 'easy' ? { teamSizePct: EASY_TEAM_PCT } : {}), ...(opts.classic?.[i - 1] === true ? { classic: true } : opts.doctrine === undefined ? {} : { doctrine: opts.doctrine }) }, world) ?? null;
    if (ctl !== null) world.addController(ctl);
  }
  spawnMapObjects(world, map);
  startSkirmish(world, ids.map((p) => ({ player: p, faction: factionOf(p), start: seats[p - 1] as number })));
  return { world, ids, factionOf };
}

export function runAiMatch(c: CompiledMap, opts: AiMatchOptions = {}): AiMatchReport {
  const minutes = opts.minutes ?? 15;
  const seed = opts.seed ?? 61;
  const n = c.map.startPositions.length;
  const { world, ids } = setupAiMatch(c, opts);
  const map = fromMapPack(c.mapInput());
  const stats = new StatsTracker((t) => world.content.template(t)?.kinds ?? [], (a, b) => world.relationship(a, b));
  const waypointsOf = (name: string): Vec2[] => {
    const first = c.map.waypoints.filter((w) => w.labels.includes(name));
    return first.map((w) => ({ x: w.position[0], y: w.position[1] }));
  };
  const area = (name: string): readonly (readonly [number, number])[] => c.map.areas.find((a) => a.name === name)?.points ?? [];
  const rep = ids.map((p) => ({
    player: p, structuresBuilt: 0, unitsBuilt: 0, moneyEarned: 0, structuresLost: 0, unitsLost: 0, structuresInInner: 0, peakStructuresInInner: 0,
    attackerSamples: 0, onPath: { center: 0, flank: 0, backdoor: 0 }, offPath: 0, climbed: 0, crossed: 0, reachedEnemyOuterAt: null as number | null,
  }));
  const lastPos = new Map<number, { x: number; y: number; since: number }>();
  const stuckIds = new Set<number>();
  // per unit: the lowest height since it was made, then, once it has climbed, the highest since
  const heights = new Map<number, { low: number; high: number | null; crossed: boolean }>();
  const stuckUnits: AiMatchReport['stuckUnits'] = [];
  const probe = createPathProbe(map);
  const nearTerrain = (p: Vec2): boolean => [[0, 0], [25, 0], [-25, 0], [0, 25], [0, -25], [18, 18], [-18, 18], [18, -18], [-18, -18]].some(([dx, dy]) => !probe.isClear(p.x + (dx as number), p.y + (dy as number)));
  const ticks = minutes * 60 * 30;
  let finishedAt: number | null = null;
  for (let t = 1; t <= ticks; t++) {
    const r = world.step();
    if (finishedAt === null && world.victory.winners() !== null) finishedAt = Math.round(t / 30);
    stats.ingest(r.events as readonly SimEvent[]);
    if (t % 150 !== 0) continue;
    for (const r2 of rep) r2.peakStructuresInInner = Math.max(r2.peakStructuresInInner, world.objects().filter((o) => o.owner === r2.player && o.template.kinds.includes('structure') && !hasStatus(o.status, 'destroyed') && pointInPolygon(o.pos, area(`InnerPerimeter${r2.player}`))).length);
    for (const o of world.objects()) {
      if (hasStatus(o.status, 'destroyed') || o.owner < 1 || o.owner > n) continue;
      const kinds = o.template.kinds;
      if (kinds.includes('structure') || kinds.includes('projectile') || kinds.includes('inert')) continue;
      const me = rep[o.owner - 1];
      const enemies = ids.filter((e) => e !== o.owner);
      if (me === undefined) continue;
      const pos = { x: o.pos.x, y: o.pos.y };
      const hitEnemy = me.reachedEnemyOuterAt === null ? enemies.find((e) => pointInPolygon(pos, area(`OuterPerimeter${e}`))) : undefined;
      if (hitEnemy !== undefined) { me.reachedEnemyOuterAt = Math.round(t / 30); me.reachedEnemy = hitEnemy; }
      const loco = o.slots.locomotion;
      const moving = loco !== undefined && loco.state() === 'moving';
      const prev = lastPos.get(o.id);
      if (moving && prev !== undefined && dist(prev, pos) < 1 && t - prev.since >= 1800 && !stuckIds.has(o.id)) { stuckIds.add(o.id); stuckUnits.push({ owner: o.owner, template: o.template.id, at: [Math.round(pos.x), Math.round(pos.y)], second: Math.round(t / 30), nearTerrain: nearTerrain(pos), neighbours: world.objects().filter((q) => q.id !== o.id && !hasStatus(q.status, 'destroyed') && dist(q.pos, pos) < 40).map((q) => `${q.template.id.replace('u2050.', '')}${q.owner === o.owner ? '' : `@${q.owner}`}`) }); }
      if (prev === undefined || dist(prev, pos) >= 1 || !moving) lastPos.set(o.id, { x: pos.x, y: pos.y, since: t });
      if (!kinds.includes('canAttack')) continue;
      if (!kinds.includes('aircraft') && !kinds.includes('harvester')) {
        const z = o.pos.z;
        const h = heights.get(o.id) ?? heights.set(o.id, { low: z, high: null, crossed: false }).get(o.id)!;
        if (h.high === null) { h.low = Math.min(h.low, z); if (z - h.low >= CLIMB) { h.high = z; me.climbed++; } }
        else { h.high = Math.max(h.high, z); if (!h.crossed && h.high - z >= CLIMB) { h.crossed = true; me.crossed++; } }
      }
      // an attacker on its way: outside both outer perimeters (inside the enemy's it has arrived and is fighting, inside its own it is at home)
      if (pointInPolygon(pos, area(`OuterPerimeter${o.owner}`)) || enemies.some((e) => pointInPolygon(pos, area(`OuterPerimeter${e}`)))) continue;
      me.attackerSamples++;
      let hit = false;
      for (const role of ['Center', 'Flank', 'Backdoor'] as const) {
        if (ids.some((t) => nearSegments(pos, waypointsOf(`${role}${t}`), 120))) { me.onPath[role.toLowerCase() as 'center' | 'flank' | 'backdoor']++; hit = true; break; }
      }
      if (!hit) me.offPath++;
    }
  }
  for (const r of rep) {
    const s = stats.statsOf(r.player);
    r.structuresBuilt = s.structuresBuilt; r.unitsBuilt = s.unitsBuilt; r.moneyEarned = s.moneyEarned; r.structuresLost = s.structuresLost; r.unitsLost = s.unitsLost;
    r.structuresInInner = world.objects().filter((o) => o.owner === r.player && o.template.kinds.includes('structure') && !hasStatus(o.status, 'destroyed') && pointInPolygon(o.pos, area(`InnerPerimeter${r.player}`))).length;
  }
  const failures: string[] = [];
  for (const r of rep) {
    if (r.structuresBuilt < 2) failures.push(`player ${r.player} built ${r.structuresBuilt} structures (needs the plan's power plant and barracks)`);
    if (r.peakStructuresInInner < 3) failures.push(`player ${r.player} never had more than ${r.peakStructuresInInner} structures inside InnerPerimeter${r.player}`);
    if (r.moneyEarned <= 0) failures.push(`player ${r.player} delivered no supply`);
    // in a free-for-all some players are destroyed at home before they can march: that is the game, not the map. A player still standing that never reached an enemy is a failure.
    const eliminated = r.structuresInInner === 0 && r.structuresLost > 0;
    if (n <= 2 && r.reachedEnemyOuterAt === null && !eliminated) failures.push(`player ${r.player} never reached an enemy OuterPerimeter in ${minutes} minutes`);
    if (r.attackerSamples >= 30 && r.onPath.center + r.onPath.flank + r.onPath.backdoor === 0) failures.push(`player ${r.player}'s attackers never walked a generated approach path`);
  }
  const marched = rep.filter((r) => r.reachedEnemyOuterAt !== null).length;
  // the fixture AI attacks late and a free-for-all ends before most of them march: two armies reaching an enemy (every one, for two players) shows the paths lead there
  const need = Math.min(n, 2);
  if (marched < need) failures.push(`only ${marched} of ${n} players reached an enemy OuterPerimeter (at least ${need} should)`);
  if (!rep.some((r) => r.onPath.center + r.onPath.flank + r.onPath.backdoor > 0)) failures.push('no attacker walked a generated approach path');
  // a unit jammed among its own base's buildings is the AI's traffic; one that stands still beside a cliff or water is the map's
  const mapStuck = stuckUnits.filter((u) => u.nearTerrain);
  if (mapStuck.length > 0) failures.push(`${mapStuck.length} units stood still for 60 s with a move order beside terrain: ${mapStuck.map((u) => `${u.template}@${u.at.join(',')}`).join(' ')}`);
  return { map: c.id, logicHash: c.logicHash, minutes, seed, players: rep, finishedAt, winners: [...(world.victory.winners() ?? [])], stuck: stuckIds.size, stuckUnits, gate: { ok: failures.length === 0, failures } };
}

/** The game a map is written for (`meta.game`: `fixture` or `u2050`) against the one `--game` plays. A fixture map holds `fx.*` templates, so under `--game 2050` it has no supply and a false gate failure; refuse it by name. Null when they match. */
export function gameMismatch(metaGame: string, game: 'fixture' | '2050'): string | null {
  const want = game === '2050' ? 'u2050' : 'fixture';
  return metaGame === want ? null : `this map is written for game "${metaGame}", not "${want}": run it with --game ${metaGame === 'u2050' ? '2050' : 'fixture'} (its objects would not exist in the other game's ruleset, which reads as "no supply")`;
}

/** `--factions`: `same` (the 2050 default: every player on player 1's faction), `alternate` (the game's alternating pair) or a comma list, player 1 first. */
export function factionOpts(arg: string | undefined, game: 'fixture' | '2050'): Pick<AiMatchOptions, 'factions' | 'mirror'> {
  if (arg === 'same' || (arg === undefined && game === '2050')) return { mirror: true };
  if (arg === undefined || arg === 'alternate') return {};
  return { factions: arg.split(',') };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const pos: string[] = [];
  const opt = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a.startsWith('--')) opt.set(a.slice(2), args[++i] ?? '');
    else pos.push(a);
  }
  if (pos[0] === undefined) { console.error('usage: npm run maps:ai -- <source folder> [--minutes 15] [--game fixture|2050] [--palette fixture|u2050] [--seed N] [--difficulty easy|normal|hard] [--factions same|alternate|a,b,...]'); process.exit(2); }
  const game = opt.get('game') === '2050' ? ('2050' as const) : ('fixture' as const);
  const dir = resolve(pos[0]);
  const files: Record<string, Uint8Array> = {};
  for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
  const palette = loadPalette(opt.get('palette') ?? (game === '2050' ? 'u2050' : 'fixture'));
  const src = await decodeFolder(files);
  const mismatch = gameMismatch(src.doc.meta.game, game);
  if (mismatch !== null) { console.error(mismatch); process.exit(2); }
  const c = await compile(src, { palette });
  const report = runAiMatch(c, { game, minutes: Number(opt.get('minutes') ?? 15), ...(opt.has('seed') ? { seed: Number(opt.get('seed')) } : {}), ...(opt.has('difficulty') ? { difficulty: opt.get('difficulty') as 'easy' | 'normal' | 'hard' } : {}), ...(opt.has('cash') ? { cash: Number(opt.get('cash')) } : {}), ...factionOpts(opt.get('factions'), game) });
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.gate.ok ? 0 : 1);
}

if (process.argv[1] !== undefined && /mapAi\.ts$/.test(process.argv[1])) void main();
