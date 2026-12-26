// Shared harness for the Act 2 defending-base witnesses (act2BaseAi.test.ts): one computer defender (Kiln on Marrowdyke for mission 2.1, Null Directive on Coldwater Basin for 2.5)
// against one Fray seat, on the real core map with only those two starts played, measured as a player would see it: what the defender builds, what it spends, whether it fights
// intruders in its base, and whether it takes the fight to the Fray base.
import { hasStatus } from '@threat-command/sim';
import type { SimObject, World } from '@threat-command/sim';
import { loadMap } from '../cli/balance/match';
import { setupAiMatch } from '../cli/mapAi';
import type { AiDifficulty } from '../cli/mapAi';
import { U2050_FACTIONS } from '../cli/u2050Host';
import type { U2050FactionName } from '../cli/u2050Host';
import { classOf } from '../../client/src/ui/endStats';

export interface BaseSpec {
  slug: 'marrowdyke' | 'coldwater';
  defender: U2050FactionName;
  /** The Fray seat's start number (the defender sits at start 1). */
  frayStart: number;
  /** 'easy' or 'normal': a Fray computer; 'idle': a Fray seat with its start building and units but no controller (a player who has not started). */
  fray: AiDifficulty | 'idle';
  seed: number;
  minutes: number;
  /** Game minute at which four Fray Slings are dropped inside the defender's base, or null for none. */
  intruders: number | null;
  /** Called after every tick (diagnostics). */
  onTick?: (world: World, tick: number) => void;
}
export interface BaseReport {
  /** Defender's standing structures and units (not under construction, not dying) at the end of each game minute, index 0 = minute 1. */
  structures: number[]; units: number[]; bank: number[];
  /** Defender's cumulative `build` and `train` commands. */
  builds: number; trains: number;
  /** Objects of the Fray seat the defender's units destroyed, and the game second of the first. */
  frayKills: number; firstFrayKillAt: number | null;
  /** Game second a defender unit first stood nearer the Fray start than its own start (the enemy half), or null. */
  enemyHalfAt: number | null;
  /** The Fray seat's structure count at the end, and its peak. */
  frayStructuresEnd: number; frayStructuresPeak: number;
  /** Intruder drop: how many were dropped, how many the defender killed, and the game seconds after the drop at which the first and the last of those died (null: none). */
  intruders: { dropped: number; killed: number; firstDeathAfter: number | null; lastDeathAfter: number | null };
  /** The first game second the defender had no structure standing, or null. */
  defenderGoneAt: number | null;
}

const TPS = 30;
const live = (o: SimObject): boolean => !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying') && !hasStatus(o.status, 'underConstruction');

export async function playBase(spec: BaseSpec): Promise<BaseReport> {
  const c = await loadMap({ kind: 'core', slug: spec.slug });
  // player 1 is the defender at start 1, player 2 the Fray seat at `frayStart`
  const F = 2;
  const { world } = setupAiMatch(c, {
    game: '2050', seed: spec.seed, seats: [1, spec.frayStart], factions: [U2050_FACTIONS[spec.defender], U2050_FACTIONS.Fray], cash: 10000,
    difficulties: ['normal', spec.fray === 'idle' ? 'easy' : spec.fray],
    ...(spec.fray === 'idle' ? { idle: [F] } : {}),
  });
  const own = c.map.startPositions[0] as readonly number[];
  const foe = c.map.startPositions[spec.frayStart - 1] as readonly number[];
  const near = (o: SimObject, p: readonly number[]): number => Math.hypot(o.pos.x - (p[0] as number), o.pos.y - (p[1] as number));

  const rep: BaseReport = { structures: [], units: [], bank: [], builds: 0, trains: 0, frayKills: 0, firstFrayKillAt: null, enemyHalfAt: null, frayStructuresEnd: 0, frayStructuresPeak: 0, intruders: { dropped: 0, killed: 0, firstDeathAfter: null, lastDeathAfter: null }, defenderGoneAt: null };
  const intruderIds = new Set<number>();
  let dropTick = -1;
  let logged = 0;
  const structuresOf = (w: World, p: number): number => w.objects().filter((o) => o.owner === p && o.template.kinds.includes('structure') && live(o)).length;
  const limit = Math.round(spec.minutes * 60 * TPS);
  for (let t = 1; t <= limit; t++) {
    if (spec.intruders !== null && t === Math.round(spec.intruders * 60 * TPS) && structuresOf(world, 1) > 0) {
      dropTick = t;
      for (let i = 0; i < 4; i++) world.enqueue({ type: 'debug.spawn', player: F, template: 'u2050.Sling', owner: F, pos: { x: own[0] as number + 150 + 40 * i, y: own[1] as number + 250, z: 0 }, yaw: 0 } as never);
    }
    const r = world.step();
    spec.onTick?.(world, t);
    const log = world.commandLog();
    for (const { command } of log.slice(logged)) if (command.player === 1) { if (command.type === 'build') rep.builds++; if (command.type === 'train') rep.trains++; }
    logged = log.length;
    if (dropTick > 0 && t === dropTick + 1) for (const o of world.objects()) if (o.owner === F && o.template.id === 'u2050.Sling' && near(o, own) < 500) intruderIds.add(o.id);
    for (const e of r.events as readonly { type: string; victim?: number; killer?: number | null }[]) {
      if (e.type !== 'objectDied' || e.victim === undefined) continue;
      // an intruder dead of any cause counts (only the defender can reach it: the idle Fray seat has no controller to move it away)
      if (intruderIds.has(e.victim)) {
        rep.intruders.killed++;
        const after = (t - dropTick) / TPS;
        rep.intruders.firstDeathAfter ??= after;
        rep.intruders.lastDeathAfter = after;
      }
      const killer = e.killer == null ? undefined : world.get(e.killer);
      if (killer?.owner === 1 && world.get(e.victim)?.owner === F) {
        rep.frayKills++;
        rep.firstFrayKillAt ??= t / TPS;
      }
    }
    if (t % TPS === 0 && rep.enemyHalfAt === null) {
      for (const o of world.objects()) if (o.owner === 1 && live(o) && classOf(o.template.kinds) === 'unit' && near(o, foe) < near(o, own)) { rep.enemyHalfAt = t / TPS; break; }
    }
    if (t % TPS === 0 && rep.defenderGoneAt === null && t > 60 * TPS && structuresOf(world, 1) === 0) rep.defenderGoneAt = t / TPS;
    if (t % (60 * TPS) === 0) {
      const objs = world.objects();
      rep.structures.push(objs.filter((o) => o.owner === 1 && o.template.kinds.includes('structure') && live(o)).length);
      rep.units.push(objs.filter((o) => o.owner === 1 && classOf(o.template.kinds) === 'unit' && live(o)).length);
      rep.bank.push(Math.round(world.players[1]?.money ?? 0));
      rep.frayStructuresPeak = Math.max(rep.frayStructuresPeak, structuresOf(world, F));
    }
  }
  rep.intruders.dropped = intruderIds.size;
  rep.frayStructuresEnd = structuresOf(world, F);
  return rep;
}
