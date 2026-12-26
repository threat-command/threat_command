// The rules of the three powers the Kiln hero carries (docs/components/tether.md, flashover.md, jet-pack.md; FI-6b-AI of docs/plans/2050-faction-identity.md section 12). Each is keyed on the
// power's mechanic and reads the sim's own verdict, so it offers only what the sim takes. The abilities registry (abilities.ts) calls each for a ready source at its own offset in the scan interval.
//
//   yank       (`yank`, a `tether` in mode `pull`) pulls the most costly perceived enemy infantry unit that stands beyond the unit's own weapon range into it, when it is worth at least `YANK_VALUE`
//              and at least `YANK_FRIENDS` own armed units (the caster counted) stand within `FIGHT_RADIUS` of the caster, so that the unit lands in a kill zone. The sim excludes heroes.
//   flashover  (`flashover`) marks the enemy object that most own heat-bearing units are shooting now (a shot at a marked object builds no heat): at least `FLASH_SHOOTERS` shooters, or
//              `FLASH_SHOOTERS_DEAR` when the object costs `FLASH_DEAR` or more. Ties go to the costlier object, then the lower id.
//   grapple    (`grapple`, a `jetPack` with a range) flies the unit to a point. Escape: under `ESCAPE_HEALTH` of its health with an armed enemy within `ESCAPE_FOES`, it goes to the point of eight
//              directions `STEP` away that is farthest from the armed enemies it perceives (and farther than it stands). Rejoin: out of a fight itself, with an own unit that is fighting between
//              `RIDE_MIN` and the power's range away, and at least `FIGHT_FRIENDS` own armed units within `FIGHT_RADIUS` of that unit, it lands beside that unit. Every point goes through the
//              component's own `canLaunch` (a free spot, on the map, in range) and the power's verdict.
//
// After a press the unit goes back to its team's order (the registry's rejoin); yank and flashover leave it where it stands (`TOGGLES`). No random draw; scans in ascending id.

import type { Command, ObjectView, SpecialPowerDef, Vec2 } from '../../contracts';
import { isAlive, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import { capabilityOf } from './capability';
import { costOf, dist2, fitsTarget, hasComponent, isEngaged, near, pressOf, victimIdOf } from './kilnShared';
import { perceives } from './threat';

/** An enemy infantry unit is pulled when it costs at least this much (credits). */
export const YANK_VALUE = 150;
/** Own armed units (the caster included) that must stand near the caster for a pull to land its victim in a kill zone. */
export const YANK_FRIENDS = 2;
/** The radius round the caster (and round a unit the caster rejoins) in which own armed units count as the fight. */
export const FIGHT_RADIUS = 200;
/** Own units shooting one object for a mark, and the number when the object is dear. */
export const FLASH_SHOOTERS = 3;
export const FLASH_SHOOTERS_DEAR = 2;
export const FLASH_DEAR = 700;
/** The escape: health share, the armed enemy this close, and the length of the jump. */
export const ESCAPE_HEALTH = 0.4;
export const ESCAPE_FOES = 150;
export const STEP = 350;
/** The rejoin: the shortest jump worth a press, and the own units that make a fight. */
export const RIDE_MIN = 250;
export const FIGHT_FRIENDS = 2;
/** The longest jump the rule looks for when the power names no range (world units). */
const RIDE_MAX = 450;

const D = 0.7071067811865476;
/** The eight directions of the escape, in a fixed order (ties go to the first). */
const EIGHT: readonly (readonly [number, number])[] = [[1, 0], [D, D], [0, 1], [-D, D], [-1, 0], [-D, -D], [0, -1], [D, -D]];

const armedOwn = (o: ObjectView, ai: AiPlayer): boolean => isUnit(o) && isAlive(o) && o.containedBy === null && capabilityOf(o.template, ai.w.content).weapons.length > 0;
const weaponRange = (o: ObjectView): number => o.slots.weapons?.maxRange() ?? 0;

/** Own armed units within `FIGHT_RADIUS` of `at`, `except` not counted. */
function friendsNear(ai: AiPlayer, at: Vec2, except: number): number {
  let n = 0;
  for (const o of ai.tv.mine) if (o.id !== except && armedOwn(o, ai) && near(o.pos, at, FIGHT_RADIUS)) n++;
  return n;
}

/** `yank`: the most costly perceived enemy infantry unit out of the caster's weapon range that the verdict takes, with the caster's friends near. */
export function yankOrder(ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, foes: readonly ObjectView[]): Command | null {
  if (friendsNear(ai, src.pos, src.id) + 1 < YANK_FRIENDS) return null;
  const range = weaponRange(src);
  let best: ObjectView | null = null;
  let bestCost = YANK_VALUE - 1;
  for (const o of foes) {
    if (!isUnit(o) || !o.template.kinds.includes('infantry') || !perceives(o) || o.containedBy !== null || near(o.pos, src.pos, range)) continue;
    const c = costOf(ai, o);
    if (c > bestCost && fitsTarget(ai, src, def, o)) { best = o; bestCost = c; }
  }
  return best === null ? null : pressOf(ai, src, def, best);
}

/** `flashover`: the enemy object that most own heat-bearing units are shooting, when enough of them are. */
export function flashoverOrder(ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, foes: readonly ObjectView[]): Command | null {
  const shooters = new Map<number, number>();
  for (const u of ai.tv.mine) {
    if (!isUnit(u) || !isAlive(u) || !hasComponent(u, 'heat')) continue;
    const v = victimIdOf(u);
    if (v !== null) shooters.set(v, (shooters.get(v) ?? 0) + 1);
  }
  let best: ObjectView | null = null;
  let bestN = 0;
  let bestCost = -1;
  for (const o of foes) {
    const n = shooters.get(o.id) ?? 0;
    if (n === 0 || !perceives(o)) continue;
    const c = costOf(ai, o);
    if (n < (c >= FLASH_DEAR ? FLASH_SHOOTERS_DEAR : FLASH_SHOOTERS)) continue;
    if (n < bestN || (n === bestN && c <= bestCost) || !fitsTarget(ai, src, def, o)) continue;
    best = o;
    bestN = n;
    bestCost = c;
  }
  return best === null ? null : pressOf(ai, src, def, best);
}

interface JetView { canLaunch(target: { pos: Vec2 }): boolean; flying(): boolean }
const jetOf = (o: ObjectView): JetView | undefined => o.components.find((c) => c.type === 'jetPack') as unknown as JetView | undefined;

/** Whether the unit may jump to `at` now: the component takes it and the power's verdict does. */
export function jumpFits(ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, at: Vec2): boolean {
  const jet = jetOf(src);
  return jet !== undefined && !jet.flying() && jet.canLaunch({ pos: at }) && ai.w.queries.powerTargetVerdict(ai.player, src, def.id, at) === null;
}

/** `grapple`: out of a lost fight, else back into a won one. */
export function grappleOrder(ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, foes: readonly ObjectView[]): Command | null {
  if (!hasComponent(src, 'jetPack') || src.containedBy !== null) return null;
  const armed = foes.filter((o) => isUnit(o) && perceives(o) && o.containedBy === null && capabilityOf(o.template, ai.w.content).weapons.length > 0);
  const body = src.slots.body;
  if (body !== undefined && body.maxHealth > 0 && body.health < body.maxHealth * ESCAPE_HEALTH && armed.some((o) => near(o.pos, src.pos, ESCAPE_FOES))) {
    let best: Vec2 | null = null;
    let bestClear = -1;
    for (const [dx, dy] of EIGHT) {
      const p = { x: src.pos.x + dx * STEP, y: src.pos.y + dy * STEP };
      let clear = Number.POSITIVE_INFINITY;
      for (const e of armed) clear = Math.min(clear, dist2(e.pos, p));
      if (clear <= bestClear || !jumpFits(ai, src, def, p)) continue;
      best = p;
      bestClear = clear;
    }
    let here = Number.POSITIVE_INFINITY;
    for (const e of armed) here = Math.min(here, dist2(e.pos, src.pos));
    return best !== null && bestClear > here ? pressOf(ai, src, def, best) : null;
  }
  if (isEngaged(src)) return null;
  let to: ObjectView | null = null;
  let toD = Number.POSITIVE_INFINITY;
  for (const u of ai.tv.mine) {
    if (u.id === src.id || !armedOwn(u, ai) || !isEngaged(u)) continue;
    const d = dist2(u.pos, src.pos);
    if (d < RIDE_MIN * RIDE_MIN || d > RIDE_MAX * RIDE_MAX || d >= toD || friendsNear(ai, u.pos, src.id) < FIGHT_FRIENDS) continue;
    if (jumpFits(ai, src, def, u.pos)) { to = u; toD = d; }
  }
  return to === null ? null : pressOf(ai, src, def, to.pos);
}
