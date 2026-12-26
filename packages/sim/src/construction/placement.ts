// Placement legality (EA `BuildAssistant::isLocationLegalToBuild`, BuildAssistant.cpp:496-1066), docs/components/placement.md.
// Checks run in EA's order: map edge, shroud, object overlap (plus factory exit lanes), supply border, clear path, terrain.

import type { BuildCheck, ExitLane, Geometry, LegalBuildCode, PlacementBlocker, PlacementExplanation, SimObject, TemplateDef, Vec2, World } from '../contracts';
import { PATH_CELL_CLIFF, PATH_CELL_IMPASSABLE, PATH_CELL_WATER } from '../contracts';
import { hasStatus } from '../core/status';
import { cos, sin } from '../move/trig';
import { expandFootprint, geomCollides } from './geom';
import { cellTypeAt, groundHeight, isImmobileKind, isRemovableForConstruction, isStructure, pathfinderOf } from './queries';
import type { LocomotionImpl } from '../move/locomotion';

/** `MAP_XY_FACTOR`: world units between height samples; the terrain check samples at this resolution (and at three times it first). */
const SAMPLE_RESOLUTION = 10;

const boundingCircle = (g: Geometry): number => (g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius);

/** Calls `fn` at each sample across the footprint (EA `iterateFootprint`); circles skip samples outside the circle. */
export function iterateFootprint(g: Geometry, yaw: number, x: number, y: number, resolution: number, fn: (px: number, py: number) => void): void {
  const circle = g.shape !== 'box';
  const halfH = circle ? boundingCircle(g) : g.minorRadius;
  const halfW = circle ? boundingCircle(g) : g.majorRadius;
  const c = cos(yaw);
  const s = sin(yaw);
  for (let ly = -halfH; ly < halfH + resolution; ly += resolution) {
    const yy = ly > halfH ? halfH : ly;
    for (let lx = -halfW; lx < halfW + resolution; lx += resolution) {
      const xx = lx > halfW ? halfW : lx;
      const wx = x + xx * c - yy * s;
      const wy = y + xx * s + yy * c;
      if (circle && Math.sqrt((wx - x) * (wx - x) + (wy - y) * (wy - y)) > halfW) continue;
      fn(wx, wy);
    }
  }
}

/** Objects whose footprint overlaps the geometry placed at (x, y, yaw): EA `iteratePotentialCollisions`. */
export function potentialCollisions(world: World, g: Geometry, x: number, y: number, yaw: number): SimObject[] {
  const near = world.services.partition.inRange({ x, y, z: 0 }, boundingCircle(g), 'boundingCircle2d');
  return near.filter((o) => !hasStatus(o.status, 'destroyed') && geomCollides(x, y, g, yaw, o.pos.x, o.pos.y, o.geometry, o.yaw));
}

const asBox = (g: Geometry, major: number, minor: number): Geometry => ({ shape: 'box', majorRadius: major, minorRadius: minor, height: 40 });

/** The factory exit lane of a `g`-shaped building with `exit` width placed at (x, y, yaw), as the build assistant tests it (BuildAssistant.cpp:774-899). */
function laneOf(g: Geometry, exit: number, x: number, y: number, yaw: number): ExitLane {
  const offset = g.majorRadius + exit / 2;
  return { x: x + cos(yaw) * offset, y: y + sin(yaw) * offset, yaw, halfLen: exit / 2, halfWid: g.shape === 'box' ? g.minorRadius : exit / 2 };
}

/**
 * Exit-lane and bib overlap (BuildAssistant.cpp:774-899). With `out` null it stops at the first overlap, as before; with a list it goes on and records every neighbour in the way
 * (the verdict is the same either way).
 */
function exitLanesClear(world: World, build: TemplateDef, x: number, y: number, yaw: number, ownLane: boolean, out: PlacementBlocker[] | null = null): boolean {
  const g = build.geometry;
  const range = 2 * (g.majorRadius + g.minorRadius);
  const near = world.services.partition.inRange({ x, y, z: 0 }, range, 'boundingCircle2d', (o) => isStructure(o));
  const myExit = ownLane ? build.factoryExitWidth : 0;
  const myExtra = build.factoryExtraBibWidth;

  const myBounds = g.shape === 'box' ? asBox(g, g.majorRadius + myExtra, g.minorRadius + myExtra) : asBox(g, g.majorRadius + myExtra, g.majorRadius + myExtra);
  const myGeom: Geometry = { shape: g.shape, majorRadius: myExit / 2, minorRadius: g.shape === 'box' ? g.minorRadius : g.majorRadius, height: g.height };
  const checkMyExit = myExit > 0;
  const myOffset = g.majorRadius + myExit / 2;
  const myExitX = x + cos(yaw) * myOffset;
  const myExitY = y + sin(yaw) * myOffset;

  let clear = true;
  /** Records a blocker; true when the caller should stop at once (no list asked for). */
  const fail = (id: number, kind: PlacementBlocker['kind'], lane?: ExitLane): boolean => {
    clear = false;
    if (out === null) return true;
    out.push(lane === undefined ? { id, kind } : { id, kind, lane });
    return false;
  };

  for (const them of near) {
    if (isRemovableForConstruction(them)) continue;
    const tg = them.geometry;
    const hisExit = them.template.factoryExitWidth;
    const hisExtra = them.template.factoryExtraBibWidth;
    const hisBounds = tg.shape === 'box' ? asBox(tg, tg.majorRadius + hisExtra, tg.minorRadius + myExtra) : asBox(tg, tg.majorRadius + hisExtra, tg.majorRadius + hisExtra); // EA adds `myExtraWidth` to his minor radius (BuildAssistant.cpp:851)
    const hisGeom: Geometry = { shape: tg.shape, majorRadius: hisExit / 2, minorRadius: tg.shape === 'box' ? tg.minorRadius : tg.majorRadius, height: tg.height };
    const checkHisExit = hisExit > 0;
    const hisOffset = tg.majorRadius + hisExit / 2;
    const hisExitX = them.pos.x + cos(them.yaw) * hisOffset;
    const hisExitY = them.pos.y + sin(them.yaw) * hisOffset;

    if (geomCollides(them.pos.x, them.pos.y, hisBounds, them.yaw, x, y, myBounds, yaw)) { if (fail(them.id, 'footprint')) return false; continue; }
    if (!checkMyExit && !checkHisExit && hisExtra === 0 && myExtra === 0) continue;
    if (!isImmobileKind(them)) continue;
    if (checkMyExit && geomCollides(them.pos.x, them.pos.y, hisBounds, them.yaw, myExitX, myExitY, myGeom, yaw)) { if (fail(them.id, 'ownLane')) return false; }
    const hisLane = checkHisExit ? laneOf(tg, hisExit, them.pos.x, them.pos.y, them.yaw) : undefined;
    if (checkHisExit && geomCollides(hisExitX, hisExitY, hisGeom, them.yaw, x, y, myBounds, yaw)) { if (fail(them.id, 'theirLane', hisLane)) return false; continue; }
    if (checkMyExit && checkHisExit && geomCollides(hisExitX, hisExitY, hisGeom, them.yaw, myExitX, myExitY, myGeom, yaw)) { if (fail(them.id, 'theirLane', hisLane)) return false; }
  }
  return clear;
}

/** `isLocationClearOfObjects` (BuildAssistant.cpp:666-901). `out` collects who is in the way (see `exitLanesClear`). */
function clearOfObjects(world: World, builder: SimObject | null, build: TemplateDef, x: number, y: number, yaw: number, onlyEnemies: boolean, ownLane: boolean, out: PlacementBlocker[] | null = null): LegalBuildCode {
  let blocked = false;
  /** True when the caller should stop at once. */
  const fail = (id: number): boolean => { blocked = true; if (out === null) return true; out.push({ id, kind: 'footprint' }); return false; };
  for (const them of potentialCollisions(world, build.geometry, x, y, yaw)) {
    const rel = builder === null ? 'neutral' : world.relationship(builder.owner, them.owner);
    if (rel === 'allies' && hasStatus(them.status, 'usingAbility')) { if (fail(them.id)) return 'objectsInTheWay'; continue; } // busy allies do not get shoved (patch 1.01)
    if (isRemovableForConstruction(them)) continue;
    if (them.template.kinds.includes('mine') || them.template.kinds.includes('inert')) continue; // you can build on mines and inert effects
    if (isImmobileKind(them)) {
      if (onlyEnemies && builder !== null && rel !== 'enemies') continue;
      if (fail(them.id)) return 'objectsInTheWay';
      continue;
    }
    if ((them.disabled[0] ?? 0) !== 0) { if (fail(them.id)) return 'objectsInTheWay'; continue; } // a disabled unit cannot move out of the way
    if (builder !== null && rel === 'enemies') { if (fail(them.id)) return 'objectsInTheWay'; continue; }
  }
  if (onlyEnemies) return blocked ? 'objectsInTheWay' : 'ok';
  const lanesClear = exitLanesClear(world, build, x, y, yaw, ownLane, out);
  return blocked || !lanesClear ? 'objectsInTheWay' : 'ok';
}

/** The supply-source border check (BuildAssistant.cpp:968-994). */
function tooCloseToSupplies(world: World, build: TemplateDef, x: number, y: number, yaw: number, out: PlacementBlocker[] | null = null): boolean {
  const border = world.gameData.supplyBuildBorder;
  if (!build.kinds.includes('cannotBuildNearSupplies') || !(border > 0)) return false;
  const range = boundingCircle(build.geometry) + border * 2;
  const near = world.services.partition.closest({ x, y, z: 0 }, range, 'boundingCircle2d', (o) => o.template.kinds.includes('supplySource') && !hasStatus(o.status, 'destroyed'));
  if (near === null) return false;
  const hit = geomCollides(x, y, build.geometry, yaw, near.pos.x, near.pos.y, expandFootprint(near.geometry, border), near.yaw);
  if (hit) out?.push({ id: near.id, kind: 'supply' });
  return hit;
}

/** Terrain restrictions: cells that are water, cliff or off-grid, the map edge margin, and the height spread (BuildAssistant.cpp:1016-1063). */
function terrainCode(world: World, build: TemplateDef, x: number, y: number, yaw: number): LegalBuildCode {
  const ext = world.map.extent;
  const margin = world.gameData.minDistFromEdgeOfMapForBuild;
  const hasGrid = pathfinderOf(world) !== null;
  // persist: transient - the result of one placement check
  let restricted = false;
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  const sample = (px: number, py: number): void => {
    const cell = cellTypeAt(world, px, py);
    if (cell === null ? hasGrid : cell === PATH_CELL_WATER || cell === PATH_CELL_CLIFF || cell === PATH_CELL_IMPASSABLE) restricted = true;
    const z = groundHeight(world, px, py);
    if (z < lo) lo = z;
    if (z > hi) hi = z;
    if (margin > 0 && (px < ext.lo.x + margin || px > ext.hi.x - margin || py < ext.lo.y + margin || py > ext.hi.y - margin)) restricted = true;
  };
  const allowed = world.gameData.allowedHeightVariationForBuilding;
  for (const res of [3 * SAMPLE_RESOLUTION, SAMPLE_RESOLUTION]) {
    iterateFootprint(build.geometry, yaw, x, y, res, sample);
    if (restricted) return 'restrictedTerrain';
    if (hi - lo > allowed) return 'notFlatEnough';
  }
  return 'ok';
}

/**
 * Where the clear-path check asks to get to: the spot itself and, where a 2050 wreck stands on it, the ground just past the wreck on each side. A wreck is an obstacle to the
 * pathfinder, but it is gone as soon as the order to build there is given, so it must not refuse the order.
 */
function pathTargets(world: World, pos: Vec2): Vec2[] {
  const here: Geometry = { shape: 'box', majorRadius: 1, minorRadius: 1, height: 1 };
  const reach = potentialCollisions(world, here, pos.x, pos.y, 0)
    .filter((o) => o.template.kinds.includes('wreck') && isRemovableForConstruction(o))
    .reduce((r, o) => Math.max(r, boundingCircle(o.geometry) + 15), 0);
  const to = { x: pos.x, y: pos.y };
  return reach === 0 ? [to] : [to, { x: pos.x - reach, y: pos.y }, { x: pos.x + reach, y: pos.y }, { x: pos.x, y: pos.y - reach }, { x: pos.x, y: pos.y + reach }];
}

/**
 * Whether `template` may be placed at `pos`. `flags` are EA's option bits. Without `terrain`, `clearPath`, ... the matching
 * check is skipped. The `shroud` check is EA's `SHROUD_REVEALED` (BuildAssistant.cpp:925): the cell at the position must be clear for the builder's
 * owner. It is the first check after the map edge (so the other codes cannot be used to probe shrouded ground) and applies to human players only,
 * because EA's skirmish AI does not pass the flag (Milestone 6 decision M6-D9). `out`, when given, receives the objects responsible for an `objectsInTheWay` / `tooCloseToSupplies`
 * (nothing else changes: the verdict is the same with or without it).
 */
export function isLegalToBuild(world: World, builder: SimObject | null, templateId: string, pos: Vec2, yaw: number, flags: readonly BuildCheck[], out: PlacementBlocker[] | null = null): LegalBuildCode {
  const build = world.content.template(templateId);
  if (build === undefined) return 'genericFailure';

  const full = world.map.fullExtent;
  if (pos.x < full.lo.x || pos.x > full.hi.x || pos.y < full.lo.y || pos.y > full.hi.y) return 'restrictedTerrain'; // never off the map

  if (flags.includes('shroud') && builder !== null && world.players[builder.owner]?.type === 'human') {
    const v = world.vision;
    const cx = Math.floor((pos.x - world.map.extent.lo.x) / v.cellSize);
    const cy = Math.floor((pos.y - world.map.extent.lo.y) / v.cellSize);
    if (v.cell(builder.owner, cx, cy) !== 'clear') return 'shroud';
  }

  if (flags.includes('noOverlap') || flags.includes('noEnemyOverlap')) {
    // EA compares the whole option word with NO_ENEMY_OBJECT_OVERLAP, so "enemies only" holds only when that is the single flag.
    const onlyEnemies = flags.length === 1 && flags[0] === 'noEnemyOverlap';
    const code = clearOfObjects(world, builder, build, pos.x, pos.y, yaw, onlyEnemies, !flags.includes('ownDoorMayBeBlocked'), out);
    if (code !== 'ok') return code;
  }

  if (tooCloseToSupplies(world, build, pos.x, pos.y, yaw, out)) return 'tooCloseToSupplies';

  if (flags.includes('clearPath') && builder !== null && !isImmobileKind(builder)) {
    const pf = pathfinderOf(world);
    if (pf !== null) {
      const loco = builder.slots.locomotion as LocomotionImpl | undefined;
      if (builder.slots.ai === undefined || loco === undefined) return 'noClearPath';
      const from = { x: builder.pos.x, y: builder.pos.y };
      if (!pathTargets(world, pos).some((to) => pf.reachable(from, to, loco.surfaces))) return 'noClearPath';
    }
  }

  if (flags.includes('terrain')) {
    const code = terrainCode(world, build, pos.x, pos.y, yaw);
    if (code !== 'ok') return code;
  }
  return 'ok';
}

/** `isLegalToBuild` with the reasons: the code, the objects in the way and the ghost's own exit lane (null for a template without one). Read-only; for the placement ghost. */
export function explainPlacement(world: World, builder: SimObject | null, templateId: string, pos: Vec2, yaw: number, flags: readonly BuildCheck[]): PlacementExplanation {
  const blockers: PlacementBlocker[] = [];
  const code = isLegalToBuild(world, builder, templateId, pos, yaw, flags, blockers);
  const build = world.content.template(templateId);
  const ownLane = build !== undefined && build.factoryExitWidth > 0 ? laneOf(build.geometry, build.factoryExitWidth, pos.x, pos.y, yaw) : null;
  const wanted = code === 'objectsInTheWay' || code === 'tooCloseToSupplies';
  // the overlap test and the bib/lane test can both name the same object for the same reason
  const unique = blockers.filter((b, i) => blockers.findIndex((c) => c.id === b.id && c.kind === b.kind) === i);
  return { code, blockers: wanted ? unique : [], ownLane };
}
