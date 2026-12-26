// The quiet opening (docs/decisions.md "No rush: no shooting outside the own ground"): while a game's no-rush window lasts, a computer player's units do not auto-acquire an enemy that is
// not on that player's own ground. The skirmish AI registers its `NoRush` here when it is made; `canAutoTarget` asks. Combat holds no reference to the AI itself.
import type { PlayerIndex, SimObject, Vec2, World } from '../contracts';

/** What `canAutoTarget` needs from a computer player's no-rush gate. */
export interface QuietGate {
  /** Whether a spot is the computer player's own ground. */
  ownsGround(pos: Vec2): boolean;
}

// persist: setup - filled when the controllers are made (aiplayer/index.ts), like the AI debug lookup
const gates = new WeakMap<object, Map<PlayerIndex, QuietGate>>();

export function registerQuietGate(players: object, player: PlayerIndex, gate: QuietGate): void {
  let map = gates.get(players);
  if (map === undefined) {
    map = new Map();
    gates.set(players, map);
  }
  map.set(player, gate);
}

/**
 * True when the seeker's owner is a computer player inside its no-rush window and the candidate is another computer player's object standing outside the seeker owner's own ground.
 * The person's units are never held back by this and are always answered (the window restrains only the computers); an enemy on the seeker owner's own ground is answered too.
 */
export function quietOpeningForbids(world: World, seeker: SimObject, candidate: SimObject): boolean {
  if (world.noRushTicks === null || world.tick >= world.noRushTicks) return false;
  const gate = gates.get(world.players)?.get(seeker.owner);
  if (gate === undefined) return false;
  if (world.players[candidate.owner]?.type === 'human') return false;
  return !gate.ownsGround(candidate.pos);
}
