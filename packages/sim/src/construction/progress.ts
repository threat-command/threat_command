// Construction progress (EA `DozerActionDoActionState::update`, DozerAIUpdate.cpp:538-615), docs/components/construction.md.
// Each tick a dozer works at its action point the structure gains `100 / framesToBuild` percent and `maxHealth / framesToBuild`
// health. `framesToBuild` is recomputed every tick from the owner's power, so a brown-out slows a build in progress. The
// percent is a float32 that is added up tick by tick, so a 300-frame build can end a tick late (the scenarios allow +-1).

import type { SimObject, World } from '../contracts';
import { CONSTRUCTION_COMPLETE } from '../contracts';
import { setStatus } from '../core/status';

const f = Math.fround;

/**
 * Adds one tick of work to `structure`. Returns true on the tick it reaches 100 percent: the structure is then complete
 * (`World.completeConstruction`: power counted, `onBuildComplete`, upgrade modules, `constructionCompleted`).
 */
export function advanceConstruction(world: World, structure: SimObject, builder: SimObject): boolean {
  const frames = Math.max(1, world.services.economy.calcTimeToBuild(builder.owner, structure.template));
  structure.constructionPercent = f(structure.constructionPercent + f(100 / frames));
  structure.slots.body?.changeHealth(f(structure.slots.body.maxHealth / frames));
  if (structure.constructionPercent < 100) return false;
  setStatus(structure.status, 'reconstructing', false);
  world.completeConstruction(structure, builder);
  structure.constructionPercent = CONSTRUCTION_COMPLETE;
  return true;
}
