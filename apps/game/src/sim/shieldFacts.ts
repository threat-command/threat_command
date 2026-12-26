// The 2050 base shields as the person's client is told them (docs/plans/base-shield.md, C1 and C2): where each standing shield is and whether it hides something from the person.
// Read from the world by the sim worker; a pure function of the world, so Node tests cover it.
//
// Hidden information: nothing here that the picture does not already show. A shield's place and size are what the blurred ground shows anyway; `broken` is reduced to the person's own
// bit (`cleared`), so whose scans cleared which shield for whom else is not told.
import type { DomeView, PlayerIndex, World } from '@threat-command/sim';
import { shieldKindFor, type ShieldMark } from '@threat-command/client/render/shieldLook';

/** The shields standing at the last step, in ascending building id, as `viewer` sees them; undefined on a map with the fog of war (vision mode `shroud`, every Zero Hour game). */
export function shieldMarksOf(world: Pick<World, 'content' | 'vision' | 'relationship'>, viewer: PlayerIndex | undefined): ShieldMark[] | undefined {
  if (world.content.gameData.vision.mode !== 'open') return undefined;
  const relation = (a: number, b: number): 'allies' | 'enemies' | 'neutral' => world.relationship(a as PlayerIndex, b as PlayerIndex);
  return (world.vision.shields?.() ?? []).map((s) => ({ cx: s.cx, cy: s.cy, r: s.r, owner: s.owner, kind: viewer === undefined ? 'cleared' : shieldKindFor(viewer, s.owner, s.broken, relation) }));
}

/**
 * 2050 damage domes (docs/components/dome-shield.md): the Canopy domes the viewer may be told of, ascending carrier id, each with its centre (world units, exact each tick), radius and charge (0..1).
 * Its own and the ones whose carrier it sees; a dome over ground it cannot see (under an enemy base shield) is not named. Undefined when there is none, so every other game's tick message is unchanged.
 */
export function domeMarksOf(world: Pick<World, 'vision' | 'get'>, viewer: PlayerIndex | undefined): DomeView[] | undefined {
  const out = (world.vision.domes?.() ?? []).filter((d) => {
    if (viewer === undefined || d.owner === viewer) return true;
    const carrier = world.get(d.id);
    return carrier !== undefined && world.vision.sightOf(viewer, carrier) === 'visible';
  });
  return out.length === 0 ? undefined : [...out];
}
