// `npm run bench:tick -- [save.tcsave] [--ticks N] [--nodes-x M] [--profile out.cpuprofile] [--json out.json] [--no-cache]`: the headless tick-time benchmark of the 2050 sim (docs/tools/bench-tick.md).
// Loads a save the way the game does (the same maker/loader code the test saves use), keeps every seat AI-driven, plays `--ticks` ticks (default 1800 = one game-minute) timing each `World.step`,
// and prints the object counts, the aura nodes by key, the per-tick wall time and the sim's real state hash at the last tick. Measurement only: nothing in packages/sim is touched.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Session } from 'node:inspector';
import { loadavg as osLoadavg } from 'node:os';
import { CHECKPOINT_FORMAT } from '@threat-command/sim';
import type { SimObject, World } from '@threat-command/sim';
import { parseSave } from '@threat-command/client/save/format';
import type { SaveV1 } from '@threat-command/client/save/format';
import type { RestorePlan, SimSetup } from '../../apps/game/src/sim/protocol';
import { hasStatus } from '../../packages/sim/src/core/status';
import { REPO, host, planOf, restoredOf, simSetupOfSave, simVersion } from '../testSaves/lib';
import type { SimHost } from '../../apps/game/src/sim/simHost';

const DEFAULT_SAVE = join(REPO, '.scratch/bench/bench-3v3-hard-late-6p.tcsave');
const hex8 = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');

interface Args { save: string; ticks: number; nodesX: number; profile: string | null; json: string | null; cache: boolean; sweepIters: number; hashEvery: number }

function parseArgs(argv: string[]): Args {
  const a: Args = { save: DEFAULT_SAVE, ticks: 1800, nodesX: 1, profile: null, json: null, cache: true, sweepIters: 25, hashEvery: 30 };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i] as string;
    if (v === '--ticks') a.ticks = Number(argv[++i]);
    else if (v === '--nodes-x') a.nodesX = Number(argv[++i]);
    else if (v === '--profile') a.profile = argv[++i] as string;
    else if (v === '--json') a.json = argv[++i] as string;
    else if (v === '--no-cache') a.cache = false;
    else if (v === '--sweep-iters') a.sweepIters = Number(argv[++i]);
    else if (v.startsWith('--')) throw new Error(`unknown option ${v}`);
    else a.save = v;
  }
  if (!(a.ticks >= 1) || !(a.nodesX >= 1)) throw new Error('--ticks and --nodes-x must be >= 1');
  return a;
}

interface Cache { key: string; tick: number; hash: string; controllersHash: string; contentHash: string; simVersion: string; format: number; checkpoint: string; checkpoints: [number, string][]; log: RestorePlan['log'] }

/** What the cached checkpoint is valid for: this save file, this sim build and the way the bench changes the setup. */
const cacheKeyOf = (path: string, sv: string): string => createHash('sha256').update(`${path}|${statSync(path).size}|${statSync(path).mtimeMs}|${sv}|bench-v1`).digest('hex').slice(0, 24);

interface Opened { h: SimHost; world: World; save: SaveV1; tickAtLoad: number; via: string; loadMs: number; seatsDriven: string }

/** Loads the save with every seat AI-driven. A save made by the "start in progress" path hands seat 1 to the person at its tick, and the bench keeps the controller on it. */
async function openWorld(path: string, useCache: boolean): Promise<Opened> {
  const save = parseSave(JSON.parse(readFileSync(path, 'utf8')));
  const setup: SimSetup = await simSetupOfSave(save);
  const sk = setup.skirmish;
  const pre = sk?.prelude;
  const T = save.sim.tick;
  const sv = simVersion();
  // always under .scratch/bench (gitignored), never next to the save: a committed test save stays untouched
  const cachePath = join(REPO, '.scratch/bench', `${basename(path)}.bench-cache.json`);
  let plan: RestorePlan;
  let seatsDriven = 'seat 1 has no controller (the save has no opening: seat 1 is a person)';
  if (sk !== undefined && pre !== undefined) {
    // the opening's controller stays on seat 1 for good: the handover tick moves out of reach, and the quiet opening's no-rush window (it was the handover tick) is kept as a plain no-rush window
    sk.noRushTicks = Math.max(sk.noRushTicks ?? 0, pre.quiet === true ? pre.ticks : 0);
    sk.prelude = { ticks: Number.MAX_SAFE_INTEGER, difficulty: pre.difficulty };
    seatsDriven = `every seat has a controller (seat 1 plays as the opening's ${pre.difficulty} controller; the save hands it to a person at tick ${pre.ticks})`;
    // fresh: nothing to check against the save's own hashes (they are the world after the handover); the checkpoints before the handover are still checked on the way
    plan = { ...(await planOf(save, false)), tick: T, log: [], pending: [], checkpoints: save.sim.checkpoints.filter(([t]) => t < pre.ticks), hash: '', controllersHash: '', contentHash: '', fresh: true };
  } else plan = await planOf(save, false);
  const key = cacheKeyOf(path, sv);
  if (useCache && existsSync(cachePath)) {
    const c = JSON.parse(readFileSync(cachePath, 'utf8')) as Cache;
    if (c.key === key && c.tick === T && c.log !== undefined) {
      plan = { tick: T, log: c.log, pending: [], checkpoints: plan.checkpoints, hash: c.hash, controllersHash: c.controllersHash, contentHash: c.contentHash, state: { simVersion: c.simVersion, format: c.format, checkpoints: [{ tick: T, json: c.checkpoint }] } };
    }
  }
  const x = host();
  const t0 = performance.now();
  x.h.handle({ t: 'init', setup, restore: plan });
  for (let i = 0; i < 100_000_000 && x.h.isRestoring; i++) x.h.pump(performance.now());
  const r = restoredOf(x.posted);
  const loadMs = Math.round(performance.now() - t0);
  if (r === undefined || !r.ok) throw new Error(`the save did not load: ${r === undefined ? x.posted.filter((p) => p.t === 'error').map((p) => (p as { message: string }).message).join('; ') || 'no result' : r.message}`);
  const world = x.h.currentWorld as World;
  if (world.tick !== T) throw new Error(`loaded to tick ${world.tick}, the save is at ${T}`);
  let via = r.via === 'checkpoint' ? 'cached checkpoint' : 'replay of the whole opening';
  if (r.fallback !== undefined) via += ` (fallback: ${r.fallback})`;
  if (useCache && r.via !== 'checkpoint') {
    const s = x.h.saveState();
    if (s.checkpoint !== null) {
      const c: Cache = { key, tick: s.tick, hash: s.hash, controllersHash: s.controllersHash, contentHash: s.contentHash as string, simVersion: sv, format: CHECKPOINT_FORMAT, checkpoint: s.checkpoint, checkpoints: plan.checkpoints, log: s.log };
      mkdirSync(join(REPO, '.scratch/bench'), { recursive: true });
      writeFileSync(cachePath, JSON.stringify(c));
    }
  }
  return { h: x.h, world, save, tickAtLoad: T, via, loadMs, seatsDriven };
}

const live = (o: SimObject): boolean => !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying') && !hasStatus(o.status, 'underConstruction');

interface AuraNode { o: SimObject; key: string; cfg: { radius: number; reach?: number; side?: string; anchor?: string; anchors?: string[]; condition?: string; status?: string } }

function auraNodes(world: World): AuraNode[] {
  const out: AuraNode[] = [];
  for (const o of world.objects()) {
    const c = o.components.find((k) => k.type === 'aura') as unknown as { cfg: AuraNode['cfg'] } | undefined;
    if (c === undefined) continue;
    out.push({ o, key: c.cfg.status !== undefined ? `status:${c.cfg.status}` : (c.cfg.condition as string), cfg: c.cfg });
  }
  return out;
}

interface Census { total: number; perPlayer: Record<number, number>; structures: number; auraByKey: Record<string, number>; auraByKeyOwner: Record<string, Record<number, number>> }

function census(world: World): Census {
  const perPlayer: Record<number, number> = {};
  let structures = 0;
  let total = 0;
  for (const o of world.objects()) {
    total++;
    perPlayer[o.owner] = (perPlayer[o.owner] ?? 0) + 1;
    if (o.template.kinds.includes('structure')) structures++;
  }
  const auraByKey: Record<string, number> = {};
  const auraByKeyOwner: Record<string, Record<number, number>> = {};
  for (const n of auraNodes(world)) {
    auraByKey[n.key] = (auraByKey[n.key] ?? 0) + 1;
    const m = (auraByKeyOwner[n.key] ??= {});
    m[n.o.owner] = (m[n.o.owner] ?? 0) + 1;
  }
  return { total, perPlayer, structures, auraByKey, auraByKeyOwner };
}

const q = (sorted: Float64Array, p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] as number;
interface Stats { n: number; min: number; mean: number; median: number; p95: number; p99: number; max: number; total: number }
function statsOf(xs: ArrayLike<number>): Stats {
  const s = Float64Array.from(xs as ArrayLike<number> as number[]).sort();
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum += s[i] as number;
  return { n: s.length, min: s[0] as number, mean: sum / s.length, median: q(s, 0.5), p95: q(s, 0.95), p99: q(s, 0.99), max: s[s.length - 1] as number, total: sum };
}
const fmt = (s: Stats): string => `n=${s.n} min ${s.min.toFixed(2)}, mean ${s.mean.toFixed(2)} ms, median ${s.median.toFixed(2)}, p95 ${s.p95.toFixed(2)}, p99 ${s.p99.toFixed(2)}, max ${s.max.toFixed(2)}, total ${(s.total / 1000).toFixed(2)} s`;

function perPlayerText(world: World, c: Census): string {
  const rows: string[] = [];
  for (let p = 1; p < world.players.length; p++) {
    const me = world.players[p];
    if (me === undefined) continue;
    rows.push(`    player ${p} ${me.faction.replace(/^u2050\.Faction/, '')} (${me.type}): ${c.perPlayer[p] ?? 0} objects${me.defeated === true ? ' (defeated)' : ''}`);
  }
  rows.push(`    neutral/map (owner 0): ${c.perPlayer[0] ?? 0} objects`);
  return rows.join('\n');
}

/** Extra nodes of the biggest aura key: `m - 1` copies of each existing node next to it (same template, same owner), through the sim's own debug.spawn, then one tick to apply them. */
function scaleNodes(world: World, m: number): { key: string; before: number; after: number; spawned: number } {
  const nodes = auraNodes(world);
  const counts = new Map<string, number>();
  for (const n of nodes) counts.set(n.key, (counts.get(n.key) ?? 0) + 1);
  const key = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (key === undefined) throw new Error('the save has no aura node to scale');
  const mine = nodes.filter((n) => n.key === key && live(n.o));
  let spawned = 0;
  for (const n of mine) {
    const ring = Math.max(8, Math.min(40, (n.cfg.reach ?? 80) * 0.4));
    for (let j = 1; j < m; j++) {
      const ang = j * 2.399963;
      const r = ring * (0.4 + 0.6 * ((j % 5) / 4));
      const pos = { x: n.o.pos.x + Math.cos(ang) * r, y: n.o.pos.y + Math.sin(ang) * r, z: n.o.pos.z };
      world.enqueue({ type: 'debug.spawn', player: n.o.owner, template: n.o.template.id, owner: n.o.owner, pos, yaw: 0 });
      spawned++;
    }
  }
  const before = counts.get(key) ?? 0;
  world.step({ hash: false });
  const after = auraNodes(world).filter((n) => n.key === key).length;
  return { key, before, after, spawned };
}

async function sweepTimes(world: World, iters: number): Promise<{ wall: Record<string, Stats>; cpu: Record<string, Stats> } | null> {
  let mod: { sweepAura?: (w: World, key: string) => void };
  try { mod = await import('../../packages/sim/src/combat/aura'); } catch { return null; }
  if (typeof mod.sweepAura !== 'function') return null;
  const keys = [...new Set(auraNodes(world).map((n) => n.key))];
  const out: Record<string, Stats> = {};
  const outCpu: Record<string, Stats> = {};
  for (const k of keys) {
    for (let i = 0; i < 3; i++) mod.sweepAura(world, k); // warm up
    const xs: number[] = [];
    const cs: number[] = [];
    for (let i = 0; i < iters; i++) { const c0 = process.cpuUsage(); const t0 = performance.now(); mod.sweepAura(world, k); xs.push(performance.now() - t0); const cu = process.cpuUsage(c0); cs.push((cu.user + cu.system) / 1000); }
    out[k] = statsOf(xs);
    outCpu[k] = statsOf(cs);
  }
  return { wall: out, cpu: outCpu };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  console.log(`bench:tick  save ${args.save}`);
  console.log(`  host load ${loadavg()}  node ${process.version}`);
  const o = await openWorld(args.save, args.cache);
  const { world } = o;
  console.log(`  loaded ${o.save.meta.title}: tick ${o.tickAtLoad} (${Math.floor(o.tickAtLoad / 1800)}:${String(Math.floor((o.tickAtLoad % 1800) / 30)).padStart(2, '0')}) by ${o.via} in ${(o.loadMs / 1000).toFixed(1)} s`);
  console.log(`  ${o.seatsDriven}`);
  let scale: ReturnType<typeof scaleNodes> | null = null;
  if (args.nodesX > 1) { scale = scaleNodes(world, args.nodesX); console.log(`  nodes x${args.nodesX}: ${scale.spawned} extra '${scale.key}' nodes spawned by debug.spawn (${scale.before} -> ${scale.after})`); }
  const c0 = census(world);
  console.log(`  start (tick ${world.tick}): ${c0.total} objects (${c0.structures} structures)\n${perPlayerText(world, c0)}`);
  console.log(`  aura nodes by key: ${JSON.stringify(c0.auraByKey)}  by owner: ${JSON.stringify(c0.auraByKeyOwner)}`);
  const sweeps = await sweepTimes(world, args.sweepIters);
  if (sweeps !== null) for (const [k, s] of Object.entries(sweeps.wall)) { const c = sweeps.cpu[k] as Stats; console.log(`  one sweepAura('${k}') alone, ${args.sweepIters} calls, ${c0.auraByKey[k]} nodes (every node runs one every 5 ticks): wall min ${s.min.toFixed(3)} median ${s.median.toFixed(3)} p95 ${s.p95.toFixed(3)} ms; cpu min ${c.min.toFixed(3)} median ${c.median.toFixed(3)} ms`); }

  const session = args.profile === null ? null : new Session();
  if (session !== null) { session.connect(); await post(session, 'Profiler.enable'); await post(session, 'Profiler.setSamplingInterval', { interval: 250 }); await post(session, 'Profiler.start'); }
  const gc = (globalThis as { gc?: () => void }).gc;
  gc?.();
  const dt = new Float64Array(args.ticks);
  const cpu = new Float64Array(args.ticks);
  const isHash = new Uint8Array(args.ticks);
  let trace = 0x811c9dc5;
  let over: number | null = null;
  const t0 = performance.now();
  for (let i = 0; i < args.ticks; i++) {
    const doHash = (world.tick + 1) % args.hashEvery === 0;
    const c0 = process.cpuUsage();
    const a = performance.now();
    const r = world.step({ hash: doHash });
    dt[i] = performance.now() - a;
    const cu = process.cpuUsage(c0);
    cpu[i] = (cu.user + cu.system) / 1000;
    if (doHash) { isHash[i] = 1; trace = Math.imul(trace ^ (r.hash as number), 0x01000193) >>> 0; }
    if (over === null && r.events.some((e) => e.type === 'gameOver')) over = world.tick;
  }
  const wall = performance.now() - t0;
  if (session !== null && args.profile !== null) {
    const prof = await post(session, 'Profiler.stop') as { profile: unknown };
    writeFileSync(args.profile, JSON.stringify(prof.profile));
    session.disconnect();
  }
  const finalHash = hex8(world.hash());
  const finalControllers = hex8(world.controllersHash());
  const c1 = census(world);
  const all = statsOf(dt);
  const allCpu = statsOf(cpu);
  const plain = statsOf(Array.from(dt).filter((_, i) => isHash[i] === 0));
  const withHash = statsOf(Array.from(dt).filter((_, i) => isHash[i] === 1));
  console.log(`  end (tick ${world.tick}): ${c1.total} objects (${c1.structures} structures)${over === null ? '' : `; the game was decided at tick ${over}`}\n${perPlayerText(world, c1)}`);
  console.log(`  aura nodes by key at end: ${JSON.stringify(c1.auraByKey)}`);
  console.log(`  host load ${loadavg()} (after)`);
  console.log(`TICK TIME  ${args.ticks} ticks (${(args.ticks / 30).toFixed(0)} s of game time), wall ${(wall / 1000).toFixed(2)} s`);
  console.log(`  all ticks (wall):    ${fmt(all)}`);
  console.log(`  all ticks (cpu):     ${fmt(allCpu)}`);
  console.log(`  ticks without hash:  ${fmt(plain)}`);
  console.log(`  ticks that hash (every ${args.hashEvery}): ${fmt(withHash)}`);
  console.log(`STATE HASH  tick ${world.tick}: world ${finalHash}  controllers ${finalControllers}  hash-trace (every ${args.hashEvery} ticks) ${hex8(trace)}`);
  if (args.json !== null) {
    writeFileSync(args.json, JSON.stringify({ save: args.save, ticks: args.ticks, nodesX: args.nodesX, scale, load: loadavg(), start: c0, end: c1, all, allCpu, plain, withHash, sweeps, finalHash, finalControllers, trace: hex8(trace), tick: world.tick }, null, 1));
  }
}

function loadavg(): string { return osLoadavg().map((x) => x.toFixed(1)).join(' '); }

function post(s: Session, method: string, params?: object): Promise<unknown> {
  return new Promise((res, rej) => { s.post(method, params ?? {}, (err, r) => (err === null ? res(r) : rej(err))); });
}

void main().catch((e) => { console.error(e instanceof Error ? e.stack : e); process.exit(1); });
