// Where the skirmish AI fires a superweapon (Milestone 6b WP-D, decision M6b-S1): `AIPlayer::computeSuperweaponTarget`, `getPlayerSuperweaponValue` and
// `getPlayerStructureBounds` (AIPlayer.cpp:1144-1383, 3785-3853) ported with EA's quirks AS WRITTEN, because the AI's choices are what a replay of the stock game shows:
//   Q1 only the x bounds are shrunk by the weapon radius (the y bounds keep the structures' extent);
//   Q2 the fine pass walks `pos.y` with the x index (`(x-5)`), so it searches a diagonal, not a square;
//   Q3 the grid is capped at 10 x 10 cells and walked in one of four directions picked by one random draw; a descending walk starts at index `count`, so it samples the high edge
//      and never the low one;
//   Q4 a player with no structure has degenerate bounds (0,0,0,0) and the whole map is scanned (the code's `!firstStructure` test is inverted against its comment);
//   Q5 ties in the fine pass are averaged: every equal-valued sample adds its position and the sum is divided by the count.
// The value of a spot is the summed build cost of the enemy's objects inside the radius, falling to half at the edge; a command center or a superweapon structure counts a tenth
// (nothing kills them), a unit or defence counts negative five times for a sneak attack, and a flying aircraft is not a target. Floats are float32, as in the game. The one
// random draw comes from the controller's own stream (decision M6-D1), not the logic stream.

import type { ObjectView, PlayerIndex, SpecialPowerDef, Vec2 } from '../contracts';
import { objectsOfPlayer } from './world';
import type { AiPlayer } from './player';

const f = Math.fround;
/** `PATHFIND_CELL_SIZE_F`. */
const CELL = 10;

export interface Bounds { loX: number; loY: number; hiX: number; hiY: number }

/** `getPlayerStructureBounds` (not conservative): the box of the player's structures, or all zeros for a player with none. */
export function playerStructureBounds(ai: AiPlayer, player: PlayerIndex): Bounds {
  let b: Bounds | null = null;
  for (const o of objectsOfPlayer(ai, player)) {
    if (!o.template.kinds.includes('structure')) continue;
    const x = f(o.pos.x);
    const y = f(o.pos.y);
    if (b === null) b = { loX: x, loY: y, hiX: x, hiY: y };
    else {
      if (b.loX > x) b.loX = x;
      if (b.loY > y) b.loY = y;
      if (b.hiX < x) b.hiX = x;
      if (b.hiY < y) b.hiY = y;
    }
  }
  return b ?? { loX: 0, loY: 0, hiX: 0, hiY: 0 };
}

const has = (o: ObjectView, kind: string): boolean => o.template.kinds.includes(kind);

/** `getPlayerSuperweaponValue`: the worth of hitting `center` with a weapon of `radius`, as EA's Int (truncated). */
export function superweaponValue(ai: AiPlayer, center: Vec2, player: PlayerIndex, radiusIn: number, includeMilitary: boolean): number {
  const radius = radiusIn < 4 * CELL ? 4 * CELL : radiusIn;
  const radSqr = f(radius * radius);
  let cash = 0;
  for (const o of objectsOfPlayer(ai, player)) {
    let negative = false;
    if (!includeMilitary) {
      if (has(o, 'fsBaseDefense') || has(o, 'techBaseDefense')) negative = true;
      else if ((has(o, 'vehicle') || has(o, 'infantry')) && !has(o, 'dozer') && !has(o, 'harvester')) negative = true;
    } else if (has(o, 'aircraft') && o.slots.physics?.isAirborne() === true) {
      continue; // "Don't target flying aircraft."
    }
    const dx = f(center.x - o.pos.x);
    const dy = f(center.y - o.pos.y);
    const d2 = f(f(dx * dx) + f(dy * dy));
    if (!(d2 < radSqr)) continue;
    const dist = f(Math.sqrt(d2));
    const factor = f(1 - f(dist / f(2 * radius)));
    let value = f(ai.w.queries.calcCostToBuild(player, o.template));
    if (has(o, 'commandCenter')) value = includeMilitary ? f(value / 10) : f(value * 5);
    if (has(o, 'fsSuperweapon')) value = includeMilitary ? f(value / 10) : f(value * 5);
    cash = negative ? f(cash - f(f(factor * value) * 5)) : f(cash + f(factor * value));
  }
  return Math.trunc(cash);
}

/** `value`: the worth of the spot (the fine pass's best `getPlayerSuperweaponValue`; 0 when nothing of the enemy's is in reach, -1 when nothing was sampled). */
export interface SuperweaponTarget { found: boolean; pos: Vec2; value: number }

/** `computeSuperweaponTarget` against `enemy` with a weapon of `weaponRadius`. Draws once from the controller's stream (the grid direction). */
export function computeSuperweaponTarget(ai: AiPlayer, power: SpecialPowerDef, enemy: PlayerIndex, weaponRadiusIn: number): SuperweaponTarget {
  let { loX, loY, hiX, hiY } = playerStructureBounds(ai, enemy);
  if (hiX === 0 && loX === 0 && hiY === 0 && loY === 0) {
    // "Degenerate bounds because he has no buildings. Don't give up, scan the whole map for the leftovers."
    const ext = ai.w.map.extent;
    loX = f(ext.lo.x); hiX = f(ext.hi.x); loY = f(ext.lo.y); hiY = f(ext.hi.y);
  }
  const weaponRadius = weaponRadiusIn < 1 ? 1 : f(weaponRadiusIn);
  loX = f(loX + weaponRadius);
  hiX = f(hiX - weaponRadius);
  if (hiX < loX) hiX = loX = f(f(hiX + loX) / 2);
  if (hiY < loY) hiY = loY = f(f(hiY + loY) / 2);
  const width = f(hiX - loX);
  const height = f(hiY - loY);
  let xCount = Math.ceil(f(width / weaponRadius)) + 1;
  let yCount = Math.ceil(f(height / weaponRadius)) + 1;
  if (xCount > 10) xCount = 10;
  if (yCount > 10) yCount = 10;

  const sneak = power.power === 'sneakAttack';
  const targetMilitaryUnits = !sneak;
  let xDelta = 1; let yDelta = 1; let xStart = 0; let yStart = 0;
  switch (ai.rng.int(1, 4)) {
    case 1: break;
    case 2: xDelta = -1; xStart = xCount; break;
    case 3: yDelta = -1; yStart = yCount; break;
    default: xDelta = -1; yDelta = -1; xStart = xCount; yStart = yCount; break;
  }

  let cash = -1;
  let best: Vec2 = { x: 0, y: 0 };
  let xIndex = xStart;
  for (let x = 0; x < xCount; x++, xIndex += xDelta) {
    let yIndex = yStart;
    for (let y = 0; y < yCount; y++, yIndex += yDelta) {
      const pos = { x: f(loX + f(f(width * xIndex) / xCount)), y: f(loY + f(f(height * yIndex) / yCount)) };
      const cur = superweaponValue(ai, pos, enemy, f(2 * weaponRadius), targetMilitaryUnits);
      if (cur > cash) { cash = cur; best = pos; }
    }
  }

  // Fine tune: Q2, the y offset uses the x index
  let veryBest: Vec2 = { x: 0, y: 0 };
  let count = 0;
  cash = -1;
  const step = f(weaponRadius / 10);
  for (let x = 0; x < 11; x++) {
    for (let y = 0; y < 11; y++) {
      const off = f((x - 5) * step);
      const pos = { x: f(best.x + off), y: f(best.y + off) };
      const cur = superweaponValue(ai, pos, enemy, weaponRadius, targetMilitaryUnits);
      if (cur > cash) {
        cash = cur;
        veryBest = pos;
        count = 1;
      } else if (cur === cash) {
        veryBest = { x: f(veryBest.x + pos.x), y: f(veryBest.y + pos.y) };
        count++;
      }
    }
  }
  if (count > 1) veryBest = { x: f(veryBest.x / count), y: f(veryBest.y / count) };
  return { found: cash > -1, pos: veryBest, value: cash };
}
