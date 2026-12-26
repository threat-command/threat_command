// Turncoat as an attack (docs/plans/2050-generals-fray-build.md 1.6, F10; the power is combat/turncoat.ts): the Ghost Cell capstone that switches up to `count` badly hurt enemy ground vehicles within
// `radius` of a point to the caster.
//
// The rule: a ready module of a `turncoat` power looks, once in `SCAN_TICKS` at its own offset, at the enemy ground vehicles (kind `vehicle`, not `aircraft`, finished, alive) under the power's
// `healthFraction` of their health (a third). Each of them is a candidate centre; a centre's count is the candidates within the power's radius of it. The centre with the most is pressed when that
// count is at least `TURN_MIN` (three), ties to the lowest id. The press goes through the sim's verdict first. A ready power alone, or one or two hurt vehicles, never presses.
//
// Stateless (no field, nothing hashed or saved beyond the class registration); no random draw; ids in ascending order, distances compared squared.

import type { HashWriter, ObjectId, ObjectView, Vec2 } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** Each module is looked at once in this many ticks, at its own offset. */
const SCAN_TICKS = 15;
/** At least this many hurt vehicles must stand in the circle for a press. */
export const TURN_MIN = 3;
/** The power's numbers when the module's config names none (the design's). */
const DEFAULT_RADIUS = 200;
const DEFAULT_FRACTION = 1 / 3;

const disabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;
const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

/** The module's `radius` and `healthFraction`, from its component config. */
function numbersOf(src: ObjectView): { radius: number; fraction: number } {
  const c = src.template.components.find((x) => x.type === 'power.turncoat') as unknown as { config?: { radius?: number; healthFraction?: number } } | undefined;
  return { radius: c?.config?.radius ?? DEFAULT_RADIUS, fraction: c?.config?.healthFraction ?? DEFAULT_FRACTION };
}

/** The best centre: a hurt vehicle's place with the most hurt vehicles within `radius`, or null when it has fewer than `TURN_MIN`. `hurt` is in ascending id order. */
export function bestTurncoat(hurt: readonly ObjectView[], radius: number): Vec2 | null {
  let best: Vec2 | null = null;
  let bestN = TURN_MIN - 1;
  for (const c of hurt) {
    let n = 0;
    for (const o of hurt) if (dist2(o.pos, c.pos) <= radius * radius) n++;
    if (n > bestN) {
      best = { x: c.pos.x, y: c.pos.y };
      bestN = n;
    }
  }
  return best;
}

/** The enemy ground vehicles under `fraction` of their health, as the power picks them (finished, alive, not aircraft). Ascending id. */
function hurtVehicles(ai: AiPlayer, fraction: number): ObjectView[] {
  const out: ObjectView[] = [];
  for (const o of ai.w.objects()) {
    if (o.owner === ai.player || o.owner === 0 || ai.w.relationship(ai.player, o.owner) !== 'enemies') continue;
    const kinds = o.template.kinds;
    const body = o.slots.body;
    if (!isAlive(o) || isUnderConstruction(o) || !kinds.includes('vehicle') || kinds.includes('aircraft') || body === undefined || !(body.maxHealth > 0) || !(body.health > 0)) continue;
    if (body.health < body.maxHealth * fraction) out.push(o);
  }
  return out.sort((a, b) => a.id - b.id);
}

/** The pass: see the file header. */
export class TurncoatPass implements DoctrinePass {
  readonly name = 'turncoat';

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const sciences = ai.w.players[ai.player]?.sciences;
    const defs = [...ai.w.content.specialPowers.values()].filter((d) => d.power === 'turncoat').sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const def of defs) {
      if (def.requiredScience !== null && sciences?.has(def.requiredScience) !== true) continue;
      for (const slot of [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id)) {
        const src = slot.object;
        if ((src.id + tick) % SCAN_TICKS !== 0 || !slot.isReady() || ctx.backedOff(src.id) || !isAlive(src) || isUnderConstruction(src) || src.containedBy !== null || disabled(src)) continue;
        const { radius, fraction } = numbersOf(src);
        const at = bestTurncoat(hurtVehicles(ai, fraction), radius);
        if (at === null || ai.w.queries.powerTargetVerdict(ai.player, src, def.id, at) !== null) continue;
        ctx.issue({ type: 'specialPower', player: ai.player, objects: [src.id], power: def.id, pos: at });
        ai.emit({ type: 'aiRule', player: ai.player, rule: 'turncoat', source: src.id });
      }
    }
  }

  /** Stateless: nothing to hash while idle, or ever. */
  writeHash(_h: HashWriter): void {}

  holds(_id: ObjectId): boolean {
    return false;
  }

  missions(): readonly PassMission[] {
    return [];
  }
}

persistClasses(TurncoatPass);
