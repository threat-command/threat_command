// Scrap Rain, the Fray's level 1 power (FI-7 R1, docs/plans/2050-fi7-powers.md section 4; the piles are `wreck` objects made by `power.spawn`, docs/components/scrap.md).
//
// The rule: when the side holds less than `SCRAP_BELOW` scrap and owns a finished gatherer (an object with `scrapGather`, or a `scrapSweep` carrier), the AI drops the rain at the free spot
// nearest its fitting place (the finished structure the rules' `scrapKits` name in `fitAt`: the Chop Shop) within `REACH` of it, so the gatherers have piles to take near home. A spot is free
// when no structure of any side stands within `CLEAR` of its edge and the sim's verdict accepts it (`powerTargetVerdict`); candidates are ring points at `RINGS` distances in eight directions,
// tried nearest ring first and the direction list in order, so the same layout gives the same spot. A refused or not-ready press waits: the pass looks every `LOOK_TICKS` ticks only.
//
// Stateless (no field, nothing hashed or saved beyond the class registration); no random draw; the scan is in ascending object id and distances are compared squared.

import type { ObjectView, Vec2 } from '../../contracts';
import type { HashWriter } from '../../contracts';
import { SPECIAL_POWER_NEUTRAL } from '@threat-command/packs/sim';
import { TICKS_PER_SECOND } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** The rain is wanted while the side holds less scrap than this. */
export const SCRAP_BELOW = 300;
/** The spot lies within this distance of the fitting place. */
export const REACH = 300;
/** A structure's edge is at least this far from the spot. */
export const CLEAR = 40;
/** The rings tried, nearest first (distance from the fitting place's centre). */
export const RINGS: readonly number[] = [120, 180, 240, 290];
/** The eight directions of a ring, in order (unit vectors, literal so no trig is needed). */
const DIRECTIONS: readonly Vec2[] = [
  { x: 1, y: 0 }, { x: 0.7071067811865476, y: 0.7071067811865476 }, { x: 0, y: 1 }, { x: -0.7071067811865476, y: 0.7071067811865476 },
  { x: -1, y: 0 }, { x: -0.7071067811865476, y: -0.7071067811865476 }, { x: 0, y: -1 }, { x: 0.7071067811865476, y: -0.7071067811865476 },
];
/** A structure's centre this near a spot is looked at (the largest footprint plus `CLEAR`). */
const STRUCTURE_SCAN = 200;
/** The pass looks this often (a second). */
export const LOOK_TICKS = TICKS_PER_SECOND;

/** The special-power mechanic of the rain (`specialPowers.json` `power`). */
const SCRAP_RAIN_KIND = 'scrapRain';
const kindOf = (power: string): string => (Object.hasOwn(SPECIAL_POWER_NEUTRAL, power) ? SPECIAL_POWER_NEUTRAL[power]! : power);

const disabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;
const hasComponent = (o: ObjectView, type: string): boolean => o.template.components.some((c) => c.type === type);
const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

/** The templates kits are fitted at (`scrapKits.fitAt` of any unit template of the rules: the Chop Shop and the War Rig). */
function fittingTemplates(ai: AiPlayer): Set<string> {
  const out = new Set<string>();
  for (const t of ai.w.content.templates) {
    const kits = t.components.find((c) => c.type === 'scrapKits') as unknown as { config?: { fitAt?: readonly string[] } } | undefined;
    for (const f of kits?.config?.fitAt ?? []) out.add(f);
  }
  return out;
}

/** The spot the rain goes to, or null: the nearest free point around the fitting place that the sim accepts for `source`'s power. */
export function rainSpot(ai: AiPlayer, shop: ObjectView, source: ObjectView, power: string): Vec2 | null {
  for (const ring of RINGS) {
    if (ring > REACH) continue;
    for (const d of DIRECTIONS) {
      const spot = { x: shop.pos.x + d.x * ring, y: shop.pos.y + d.y * ring };
      const near = ai.w.queries.inRange({ x: spot.x, y: spot.y, z: 0 }, STRUCTURE_SCAN, 'center2d', (o) => isAlive(o) && isStructure(o));
      let free = true;
      for (const s of near) {
        const r = s.geometry.majorRadius + CLEAR;
        if (dist2(spot, s.pos) < r * r) { free = false; break; }
      }
      if (free && ai.w.queries.powerTargetVerdict(ai.player, source, power, spot) === null) return spot;
    }
  }
  return null;
}

/** The Scrap Rain rule: one pass of the seam, a class with no arguments (passes.ts). */
export class ScrapRainPass implements DoctrinePass {
  readonly name = 'scrapRain';

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    if (tick % LOOK_TICKS !== 0) return;
    if ((ai.w.players[ai.player]?.scrap ?? 0) >= SCRAP_BELOW) return;
    let slot: { def: { id: string }; object: { id: number } } | undefined;
    for (const def of ai.w.content.specialPowers.values()) {
      if (kindOf(def.power) !== SCRAP_RAIN_KIND) continue;
      if (def.requiredScience !== null && ai.w.players[ai.player]?.sciences.has(def.requiredScience) !== true) continue;
      for (const m of ai.w.powers.modulesOf(ai.player, def.id)) {
        const o = ai.tv.mineById.get(m.object.id);
        if (o === undefined || !isAlive(o) || isUnderConstruction(o) || disabled(o) || !m.isReady() || ctx.backedOff(o.id)) continue;
        slot = { def, object: o };
        break;
      }
      if (slot !== undefined) break;
    }
    if (slot === undefined) return;
    if (!ai.tv.mine.some((o) => isAlive(o) && !isUnderConstruction(o) && (hasComponent(o, 'scrapGather') || hasComponent(o, 'scrapSweep')))) return;
    const fit = fittingTemplates(ai);
    const shop = ai.tv.mine.find((o) => isAlive(o) && isStructure(o) && !isUnderConstruction(o) && fit.has(o.template.id));
    if (shop === undefined) return;
    const source = ai.tv.mineById.get(slot.object.id) as ObjectView;
    const spot = rainSpot(ai, shop, source, slot.def.id);
    if (spot === null) return;
    ctx.issue({ type: 'specialPower', player: ai.player, objects: [source.id], power: slot.def.id, pos: { x: spot.x, y: spot.y } });
  }

  /** The pass keeps no state. */
  writeHash(_h: HashWriter): void {}

  /** The pass reserves no unit: a press is one order to a structure. */
  holds(): boolean {
    return false;
  }

  /** A press is instantaneous, so the pass has no open mission. */
  missions(): readonly PassMission[] {
    return [];
  }
}

persistClasses(ScrapRainPass);
