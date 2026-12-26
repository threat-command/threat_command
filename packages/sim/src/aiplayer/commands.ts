// Command handlers of the skirmish AI's unit orders (Milestone 6 plan 6.2): `hunt`, `guardArea`, `attackArea`, `followPath`, `setAttackPriority`. Every handler gives the order to
// the commanding player's own live objects, one by one, as the M4 group handlers do. Docs: docs/components/hunt.md, guard-area.md, skirmish-ai.md.

import type { Command, ObjectId, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { TeamPathRun, followPathAsTeamBehaviour } from '../ai/followPathTeam';
import { registerGuardArea } from '../ai/states/guardArea';
import { registerHunt } from '../ai/states/hunt';
import { sortedByDistance } from '../ai/group';
import { assignPriority } from './priority';
import { closestOnPath, walkPath } from './world';

const live = (w: World, ids: readonly ObjectId[]): SimObject[] =>
  ids.map((id) => w.get(id)).filter((o): o is SimObject => o !== undefined && !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying'));

/**
 * `followPath`: the units go to the waypoint of the labelled path nearest to the middle of the group and follow the links from there to the end of the path
 * (EA `groupFollowWaypointPath`, ScriptActions.cpp:1680). With `asGroup` (EA "as team") the units share one current waypoint, keep their offsets from the group's centre and
 * move at the slowest member's speed (`ai/followPathTeam.ts`).
 */
function followPath(w: World, c: Command): void {
  if (c.type !== 'followPath') return;
  const units = live(w, c.objects);
  if (units.length === 0) return;
  let x = 0;
  let y = 0;
  for (const u of units) {
    x += u.pos.x;
    y += u.pos.y;
  }
  const way = closestOnPath(w, c.path, { x: x / units.length, y: y / units.length });
  if (way === undefined) {
    w.emit({ type: 'commandRejected', player: c.player, commandType: c.type, objects: [...c.objects], reason: 'invalidTarget' });
    return;
  }
  const points = walkPath(w, way);
  if (c.asGroup !== true) {
    const end = points[points.length - 1];
    // `attack`: an army that walks the path ignores whoever shoots it (a plain follow never looks for a target), so it attack-moves to the path's end instead and fights what it meets
    if (c.attack === true && end !== undefined) for (const u of sortedByDistance(w, units.map((o) => o.id), end)) u.slots.ai?.attackMove({ x: end.x, y: end.y });
    else for (const u of units) u.slots.ai?.followPath(points, 'ai');
    return;
  }
  const cx = x / units.length;
  const cy = y / units.length;
  let speed = Number.POSITIVE_INFINITY;
  for (const u of units) speed = Math.min(speed, u.slots.locomotion?.maxSpeed?.() ?? Number.POSITIVE_INFINITY);
  const run = new TeamPathRun(points, units.map((u) => u.id), speed, w.players[units[0]?.owner ?? 0]?.type === 'computer', w);
  for (const u of units) u.slots.ai?.run(followPathAsTeamBehaviour(run, { x: u.pos.x - cx, y: u.pos.y - cy }), 'ai');
}

function setAttackPriority(w: World, c: Command): void {
  if (c.type !== 'setAttackPriority') return;
  for (const u of live(w, c.objects)) assignPriority(w, u.id, c.set);
}

/** Called from `parts/m6a.ts` `bind`. */
export function registerAiPlayerCommands(world: World): void {
  registerHunt(world); // hunt and attackArea
  registerGuardArea(world);
  world.registerCommandHandler('followPath', followPath);
  world.registerCommandHandler('setAttackPriority', setAttackPriority);
}
