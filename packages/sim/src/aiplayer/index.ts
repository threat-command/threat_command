// The skirmish AI player: a controller per computer player, driven by the compiled `SkirmishAiDef` of its faction (decision M6-S1). Spec: docs/components/skirmish-ai.md.

import type { ControllerFactory } from '../contracts';
import { registerQuietGate } from '../combat/quietOpening';
import { registerAiPlayer } from './debug';
import { AiPlayer } from './player';
import { withDoctrine } from './doctrine';
import { aiPlanKey } from '../content/skirmishAi';

export { aiControllerOf, aiDebug } from './debug';
export { AiPlayer } from './player';
export { AI_LEVEL_ASSIST } from './levels';
export { DOCTRINE_FEATURES, withDoctrine } from './doctrine';

/**
 * Builds the controller of a computer player from `world.content.skirmishAi.get(faction)`; a faction without a plan gets none (the fixture's demo controller answers those).
 * The controller keeps no reference to the world: everything it knows it reads from the view it is handed each tick.
 */
export const skirmishControllers: ControllerFactory = (player, config, world) => {
  const state = world.players[player];
  if (state === undefined) return null;
  // a 2050 player that owns a general's upgrade plays that general's plan (the plan's data is the overlay); a general with no plan of its own plays the faction's (a faction without generals has none to look up)
  const general = world.content.factions.get(state.faction)?.generals?.find((g) => state.upgrades.has(g.upgrade));
  let def = (general === undefined ? undefined : world.content.skirmishAi.get(aiPlanKey(state.faction, general.upgrade))) ?? world.content.skirmishAi.get(state.faction);
  if (def === undefined) return null;
  // balance harness only: `classic` plays the hand-written plan (no doctrine block), `doctrine` forces features on. Neither is set in a game or a scenario.
  if (config.classic === true) { if (def.doctrine !== undefined) { const { doctrine: _dropped, ...plain } = def; def = plain; } } else if (config.doctrine !== undefined) def = withDoctrine(def, config.doctrine);
  const ai = new AiPlayer(player, config.difficulty, def, config.teamSizePct);
  registerAiPlayer(world.players, ai);
  registerQuietGate(world.players, player, ai.noRush);
  return ai;
};
