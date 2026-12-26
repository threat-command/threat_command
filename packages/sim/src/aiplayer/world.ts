// Reads of the world that several AI modules share: another player's objects, map areas and tokens, start positions and waypoint paths. All read-only.

import type { AreaToken, MapSource, MapWaypoint, ObjectView, PlayerIndex, PlayerToken, ReadonlyWorldView, Vec2 } from '../contracts';
import { isAlive } from './objects';
import type { AiPlayer } from './player';
import type { TeamRef } from './behaviours';

/** A player's live objects this tick (own objects come from the tick scan, others are filtered once and kept). */
export function objectsOfPlayer(ai: AiPlayer, player: PlayerIndex): readonly ObjectView[] {
  if (player === ai.player) return ai.tv.mine;
  let list = ai.tv.byPlayer.get(player);
  if (list === undefined) {
    list = [];
    for (const o of ai.w.objects()) if (o.owner === player && isAlive(o)) list.push(o);
    ai.tv.byPlayer.set(player, list);
  }
  return list;
}

/**
 * Whether an enemy base shield hides `o` from this player (open map, docs/plans/base-shield.md): the sim refuses a command that names such an object (`targetNotVisible`), so a rule that picks
 * an object to attack, capture, hack or tap leaves it out and goes to the place instead, where its own units open a hole. The AI still knows where everything is (it ignores the shroud, as
 * EA's does); this is the one place it behaves as the person it plays against must. A pure read, and nothing is read unless the ruleset is an open map.
 */
export function shieldHides(ai: AiPlayer, o: ObjectView): boolean {
  return ai.w.content.gameData.vision.mode === 'open' && ai.w.vision.sightOf(ai.player, o) === 'obscured';
}

/** `ScriptEngine::getPlayerFromAsciiString`: `<This Player>`, `<This Player's Enemy>`, neutral, or a player named by its faction. */
export function resolvePlayerToken(ai: AiPlayer, token: PlayerToken | undefined): PlayerIndex | null {
  if (token === undefined || token === 'this') return ai.player;
  if (token === 'enemy') return ai.enemy.current();
  if (token === 'neutral') return 0;
  const want = token.named.toLowerCase();
  const matches = (faction: string): boolean => {
    const f = faction.toLowerCase();
    return f === want || f.endsWith(want) || want.endsWith(f);
  };
  if (matches(ai.def.faction)) return ai.player;
  for (let i = 1; i < ai.w.players.length; i++) {
    const p = ai.w.players[i];
    if (p !== undefined && i !== ai.player && matches(p.faction)) return i;
  }
  return null;
}

/** The map area name an engine area token stands for: `[Skirmish]MyInnerPerimeter` is `InnerPerimeter<start index + 1>` of the AI's own start, and so on. */
export function areaNameOf(ai: AiPlayer, token: AreaToken | undefined, team: TeamRef = 'default'): string | null {
  if (token === undefined) return null;
  if (typeof token === 'object') return token.map;
  const own = token === 'myInner' || token === 'myOuter';
  const start = own ? ai.base.startIndex : ai.enemy.startIndexOf(ai.enemy.waveTarget(team));
  if (start < 0) return null;
  const kind = token === 'myInner' || token === 'enemyInner' ? 'InnerPerimeter' : 'OuterPerimeter';
  return `${kind}${start + 1}`;
}

export function areaPolygon(ai: AiPlayer, token: AreaToken | undefined, team: TeamRef = 'default'): readonly Vec2[] | null {
  const name = areaNameOf(ai, token, team);
  if (name === null) return null;
  return polygonNamed(ai.w, name);
}

export function polygonNamed(w: { readonly map: MapSource }, name: string): readonly Vec2[] | null {
  const a = w.map.areas?.find((x) => x.name === name);
  return a === undefined ? null : a.points;
}

/**
 * Centre of a polygon trigger (EA `PolygonTrigger::getCenterPoint`: the middle of the bounding box) and its radius. EA's `updateBounds` computes the half height as
 * `(hi.y + lo.y) / 2` (a sum, not a difference: PolygonTrigger.cpp:287), so the radius grows with the area's y coordinate; ported as is because the guard scan range uses it.
 * With `symmetric` (`gameData.symmetricFootprints`, 2050) the half height is `(hi.y - lo.y) / 2`, so point-mirrored areas get equal radii.
 */
export function polygonCenter(points: readonly Vec2[], symmetric = false): { center: Vec2; radius: number } {
  let loX = Number.POSITIVE_INFINITY;
  let loY = Number.POSITIVE_INFINITY;
  let hiX = Number.NEGATIVE_INFINITY;
  let hiY = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    if (p.x < loX) loX = p.x;
    if (p.y < loY) loY = p.y;
    if (p.x > hiX) hiX = p.x;
    if (p.y > hiY) hiY = p.y;
  }
  const halfWidth = (hiX - loX) / 2;
  const halfHeight = symmetric ? (hiY - loY) / 2 : (hiY + loY) / 2;
  return { center: { x: (loX + hiX) / 2, y: (loY + hiY) / 2 }, radius: Math.sqrt(halfHeight * halfHeight + halfWidth * halfWidth) };
}

/** The `player<N>Start` waypoints with their zero-based start index, in index order. */
export function startWaypoints(w: ReadonlyWorldView): { index: number; pos: Vec2 }[] {
  const out: { index: number; pos: Vec2 }[] = [];
  for (const wp of w.map.waypoints) {
    const m = /^player(\d+)start$/i.exec(wp.name);
    if (m !== null) out.push({ index: Number(m[1]) - 1, pos: { x: wp.pos.x, y: wp.pos.y } });
  }
  return out.sort((a, b) => a.index - b.index);
}

/** The start index (zero-based) whose waypoint is nearest to `pos`, or -1 when the map has none. */
export function nearestStart(w: ReadonlyWorldView, pos: Vec2): number {
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  for (const s of startWaypoints(w)) {
    const d = (s.pos.x - pos.x) * (s.pos.x - pos.x) + (s.pos.y - pos.y) * (s.pos.y - pos.y);
    if (d < bestD) {
      bestD = d;
      best = s.index;
    }
  }
  return best;
}

/** Waypoints carrying a path label, as the map stores them. */
export function pathWaypoints(w: { readonly map: MapSource }, label: string): readonly MapWaypoint[] {
  return w.map.waypoints.filter((wp) => wp.labels?.includes(label) === true);
}

/** `getClosestWaypointOnPath`: the waypoint of the labelled path nearest to `pos`, or undefined when the label names no path. */
export function closestOnPath(w: { readonly map: MapSource }, label: string, pos: Vec2): MapWaypoint | undefined {
  let best: MapWaypoint | undefined;
  let bestD = Number.POSITIVE_INFINITY;
  for (const wp of pathWaypoints(w, label)) {
    const d = (wp.pos.x - pos.x) * (wp.pos.x - pos.x) + (wp.pos.y - pos.y) * (wp.pos.y - pos.y);
    if (d < bestD) {
      bestD = d;
      best = wp;
    }
  }
  return best;
}

/** The positions from `from` along the waypoint links to the end of the path (the first link of each waypoint; a cycle is cut). */
export function walkPath(w: { readonly map: MapSource }, from: MapWaypoint): Vec2[] {
  const byName = new Map<string, MapWaypoint>();
  for (const wp of w.map.waypoints) byName.set(wp.name, wp);
  const out: Vec2[] = [];
  const seen = new Set<string>();
  let cur: MapWaypoint | undefined = from;
  while (cur !== undefined && !seen.has(cur.name)) {
    seen.add(cur.name);
    out.push({ x: cur.pos.x, y: cur.pos.y });
    const next: string | undefined = cur.links?.[0];
    cur = next === undefined ? undefined : byName.get(next);
  }
  return out;
}
