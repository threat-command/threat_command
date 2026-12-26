// A dozer places a structure: EA `BuildAssistant::buildObjectNow` followed by `DozerAIUpdate::construct`
// (BuildAssistant.cpp:333-381, DozerAIUpdate.cpp:1632-1745), docs/components/construction.md.
//
// Order: the player must be able to make it and the location must be legal (human players only; the computer "just builds
// it"); removable objects in the footprint are destroyed and own or neutral movable units are told to step away; the
// dozer goes idle; the structure is created under construction, the cost is withdrawn, its footprint becomes an obstacle,
// it starts at one hit point awaiting construction, and the dozer gets a build task. Deviation: EA clears and shoves
// before checking legality, so a refused placement can still have moved units; this checks first and leaves no trace.

import type { CommandRejectReason, Geometry, SimObject, Vec2, World } from '../contracts';
import { setCondition, setStatus } from '../core/status';
import type { DozerController } from '../ai/dozer/controller';
import { TASK_BUILD } from '../ai/dozer/controller';
import { PI } from '../math/dmath';
import { cos, sin } from '../move/trig';
import { canPlaceBuild } from '../commands/availability';
import { registerFootprint } from './footprints';
import { isLegalToBuild, potentialCollisions } from './placement';
import { groundHeight, isRemovableForConstruction } from './queries';

export type ConstructResult = { ok: true; structure: number } | { ok: false; reason: CommandRejectReason };

/** `BuildAssistant::moveObjectsForConstruction`: false when something in the way cannot be moved. */
function moveObjectsForConstruction(world: World, templateId: string, pos: Vec2, yaw: number, owner: number): boolean {
  const build = world.content.template(templateId);
  if (build === undefined) return false;
  const g = build.geometry;
  const gi: Geometry = g.shape === 'box' ? g : { shape: 'box', majorRadius: g.majorRadius, minorRadius: g.majorRadius, height: 10 };
  const radius = Math.sqrt(gi.majorRadius * gi.majorRadius + gi.minorRadius * gi.minorRadius) * 1.4; // fudge the distance
  let anyUnmovable = false;
  for (const them of potentialCollisions(world, gi, pos.x, pos.y, yaw)) {
    if (them.template.kinds.includes('mine') || them.template.kinds.includes('inert')) continue; // you can build on mines
    if (them.template.kinds.includes('alwaysSelectable') || isRemovableForConstruction(them)) continue;
    const rel = world.relationship(owner, them.owner);
    if (rel === 'neutral' || rel === 'allies') {
      const ai = them.slots.ai;
      if (ai !== undefined) {
        // anywhere from half to one and a half building diameters away, in a random direction
        const varied = world.rng.real(0.5, 1.5) * radius;
        const dir = world.rng.real(-PI, PI);
        ai.moveTo({ x: pos.x + varied * cos(dir), y: pos.y + varied * sin(dir) });
      } else {
        anyUnmovable = true;
      }
    } else {
      anyUnmovable = true;
    }
  }
  return !anyUnmovable;
}

/**
 * `reconstruct` (GLA milestone, EA `isRebuild`): the hole's worker rebuilding a destroyed building (`RebuildHoleBehavior::update` -> `WorkerAIUpdate::construct(..., TRUE)`). EA skips
 * the capability and location checks, takes no money and starts the site with `OBJECT_STATUS_RECONSTRUCTING`; no removable is cleared and no unit is shoved (the hole kept the room).
 */
export function constructStructure(world: World, dozer: SimObject, ctl: DozerController, templateId: string, pos: Vec2, yaw: number, reconstruct = false): ConstructResult {
  const template = world.content.template(templateId);
  const owner = world.players[dozer.owner];
  if (template === undefined || owner === undefined) return { ok: false, reason: 'notBuildable' };
  const human = owner.type !== 'computer';

  if (human && !reconstruct) {
    const reason = canPlaceBuild(world, dozer, template);
    if (reason !== null) return { ok: false, reason };
    if (isLegalToBuild(world, dozer, templateId, pos, yaw, ['terrain', 'clearPath', 'noOverlap', 'shroud']) !== 'ok') return { ok: false, reason: 'illegalLocation' };
  }

  if (!reconstruct) {
    // clear what the structure replaces (shrubbery, rubble) and ask own units to step aside
    for (const them of potentialCollisions(world, template.geometry, pos.x, pos.y, yaw)) if (isRemovableForConstruction(them) && !them.template.kinds.includes('alwaysSelectable')) world.destroy(them.id);
    world.emit({ type: 'clearedForConstruction', footprint: { center: { x: pos.x, y: pos.y }, yaw, template: templateId } });
    if (!moveObjectsForConstruction(world, templateId, pos, yaw, dozer.owner) && human) return { ok: false, reason: 'illegalLocation' };

    ctl.stopFromAi();
  }

  const structure = world.create(templateId, dozer.owner, { x: pos.x, y: pos.y, z: groundHeight(world, pos.x, pos.y) }, yaw, { underConstruction: true, producer: dozer.id });
  if (reconstruct) setStatus(structure.status, 'reconstructing');
  structure.builder = dozer.id;
  registerFootprint(world, structure); // from now on units path around the site
  if (!reconstruct) world.services.economy.withdraw(dozer.owner, world.services.economy.calcCostToBuild(dozer.owner, template), 'build');
  world.emit({ type: 'constructionPlaced', builder: dozer.id, id: structure.id, template: templateId });

  structure.constructionPercent = 0;
  const body = structure.slots.body;
  if (body !== undefined) body.changeHealth(-body.health + 1); // newly constructed objects start at one hit point
  setCondition(structure.conditions, 'partiallyConstructed', false);
  setCondition(structure.conditions, 'activelyBeingConstructed', false);
  setCondition(structure.conditions, 'awaitingConstruction');
  ctl.newTask(TASK_BUILD, structure);
  return { ok: true, structure: structure.id };
}
