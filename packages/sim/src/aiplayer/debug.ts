// The `aiDebug` query: what the AI debug panel shows for one computer player (plan 7.1 "Debug"): its counters, flags and running timers, the number of the last launched wave,
// the teams in its queue and on the field, the structure it will build next and the script kinds it could not interpret. A pure read of the controller's state as the last tick left it.

import type { AiDebugView, PlayerIndex, ReadonlyWorldView } from '../contracts';
import type { AiPlayer } from './player';

/** The flag the skirmish scripts raise to send a wave (plan 3.2, 8): every rising edge of it is one launched wave. */
export const LAUNCH_FLAG = '_LAUNCH_ATTACK';

/** Controllers by the player array of the world they play in (the read-only view hands out the same array), set when the factory builds one. */
// persist: setup - the debug overlay's lookup of controllers, filled when they are made
const registry = new WeakMap<object, Map<PlayerIndex, AiPlayer>>();

export function registerAiPlayer(players: object, ai: AiPlayer): void {
  let map = registry.get(players);
  if (map === undefined) {
    map = new Map();
    registry.set(players, map);
  }
  map.set(ai.player, ai);
}

/** The controller of a computer player in this world, or undefined (tests of the doctrine reach its state through it; the game does not). */
export function aiControllerOf(world: ReadonlyWorldView, player: PlayerIndex): AiPlayer | undefined {
  return registry.get(world.players)?.get(player);
}

export function aiDebug(world: ReadonlyWorldView, player: PlayerIndex): AiDebugView | null {
  const ai = registry.get(world.players)?.get(player);
  if (ai === undefined) return null;
  const rules = ai.rules;
  const counters: { name: string; value: number }[] = [];
  const timers: { name: string; ticksLeft: number }[] = [];
  for (const name of [...rules.counters.keys()].sort()) {
    const c = rules.counters.get(name);
    if (c === undefined) continue;
    if (c.countdown) timers.push({ name, ticksLeft: Math.max(0, c.value) });
    else counters.push({ name, value: c.value });
  }
  const flags = [...rules.flags.keys()].sort().map((name) => ({ name, value: rules.flags.get(name) === true }));
  const teams: { name: string; instance: number; state: 'queued' | 'active'; members: number }[] = [];
  for (const inst of ai.teams.instances) {
    teams.push({ name: ai.teams.nameOf(inst), instance: inst.id, state: inst.active ? 'active' : 'queued', members: inst.members.length });
  }
  return {
    player,
    difficulty: ai.difficulty,
    counters,
    flags,
    timers,
    wave: rules.risen(LAUNCH_FLAG),
    teams,
    nextBuild: ai.base.nextBuild(),
    unsupportedKinds: ai.unsupportedKinds().sort(),
  };
}
