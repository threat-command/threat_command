// Shared set-up for the ways-to-win tests (docs/plans/ways-to-win.md section 7): u2050 worlds with any number of players, each with a headquarters and a second counting building.
import type { PlayerSetup, SimEvent, SimObject, VictoryRules } from '../../src';
import type { U2050World } from '../fixtures/u2050';
import { u2050World } from '../fixtures/u2050';
import type { VictoryMode } from '../../src';

const FACTIONS = ['u2050.FactionArgent', 'u2050.FactionKiln', 'u2050.FactionArgent', 'u2050.FactionKiln'];

/** `teams` names each player's team (1-based players, index 0 here is player 1): equal numbers are allies, different ones enemies. */
export function playersOf(teams: readonly number[]): PlayerSetup[] {
  return teams.map((team, i) => ({
    index: i + 1,
    faction: FACTIONS[i % FACTIONS.length] as string,
    color: i + 1,
    money: 0,
    relations: teams.flatMap((other, j) => (j > i ? [{ with: j + 1, relation: team === other ? ('allies' as const) : ('enemies' as const) }] : [])),
  }));
}

export interface WinWorld extends U2050World {
  /** Player's headquarters (a Command Hub) and its second counting building (a Foundry). */
  hq: Record<number, SimObject>;
  extra: Record<number, SimObject>;
}

export interface WinOpts { victoryMode?: VictoryMode; rules?: VictoryRules; noRushTicks?: number; extras?: boolean }

/** A world of `teams.length` players, each with a Command Hub and (unless `extras` is false) a Foundry, spread along the map. */
export function winWorld(teams: readonly number[], opts: WinOpts = {}): WinWorld {
  const g = u2050World(1, undefined, 300, opts.noRushTicks, playersOf(teams), undefined, {
    ...(opts.victoryMode === undefined ? {} : { victoryMode: opts.victoryMode }),
    ...(opts.rules === undefined ? {} : { rules: opts.rules }),
  });
  const hq: Record<number, SimObject> = {};
  const extra: Record<number, SimObject> = {};
  teams.forEach((_, i) => {
    hq[i + 1] = g.make('u2050.CommandHub', i + 1, 600 + i * 900, 600);
    if (opts.extras !== false) extra[i + 1] = g.make('u2050.Foundry', i + 1, 600 + i * 900, 1100);
  });
  return Object.assign(g, { hq, extra });
}

export const kill = (g: U2050World, ...os: SimObject[]): void => {
  for (const o of os) g.world.enqueue({ type: 'debug.kill', player: 1, objects: [o.id] });
};

export const defeats = (events: readonly SimEvent[]): { player: number; cause: string | undefined; tick: number }[] =>
  events.flatMap((e) => (e.type === 'playerDefeated' ? [{ player: e.player, cause: e.cause, tick: e.tick }] : []));

export const overs = (events: readonly SimEvent[]): { winners: number[]; cause: string | undefined; tick: number }[] =>
  events.flatMap((e) => (e.type === 'gameOver' ? [{ winners: e.winners, cause: e.cause, tick: e.tick }] : []));
