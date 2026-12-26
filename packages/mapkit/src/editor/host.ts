// An analysis host from a game's engine kit (its ruleset and engine parts), for the places that cannot read files: the editor's worker builds one from the kit the sim worker loads.
// The same construction `packages/mapkit/cli/fixtureHost.ts` does in Node: a real world over the map, made by the game's own parts, with no objects spawned.

import { compileContent, createSim } from '@threat-command/sim';
import type { EnginePartsProvider, MapSource, PlayerSetup, RulesetInput, SimContent } from '@threat-command/sim';
import type { AnalysisHost } from '../analyze';

export interface EngineKit {
  ruleset(): RulesetInput;
  parts: EnginePartsProvider;
  /** The two sides the analysis world is made with (the AI plans are read from the ruleset, the sides only need to exist). */
  players: readonly PlayerSetup[];
}

export function analysisHostFromKit(kit: EngineKit): AnalysisHost {
  let content: SimContent | null = null;
  return {
    world(map: MapSource) {
      content ??= compileContent(kit.ruleset());
      const parts = kit.parts(map, content);
      const world = createSim({ seed: 1, content: parts.content ?? content, map, players: [...kit.players], factories: parts.factories, services: parts.services, debugCommands: true });
      parts.bind?.(world);
      return world;
    },
  };
}
