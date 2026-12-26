// The Nanite Cloud rule (docs/plans/2050-fi7-powers.md section 4, S1, reworked 2026-11-25; a doctrine pass, docs/components/ai-doctrine-passes.md). The Argent superweapon makes a slow cloud object
// that, for 20 seconds, does 75 damage a second to every enemy soldier, machine and building on the ground under it (docs/components/drone-cloud.md), so the AI does two things with it:
//   fire    where the cloud will do the most. The best spot is the position of an enemy object with the most enemy value within `CLOUD_RADIUS` of it, of at least `MIN_VALUE`. An object's value is
//           the share of it the cloud can destroy in its 20 seconds (1,500 damage): its build cost times min(1, 1,500 / maximum health), a unit at half of that because it walks out of the cloud.
//           The cloud does its own damage, so no armed unit of the AI's has to be near. It presses the power's own button at that spot.
//   steer   every `STEER_TICKS`, each own cloud is sent after the greatest enemy value within `STEER_REACH` of it (the same value), and given a new order only when that spot lies more than `RETARGET`
//           from where it is already going. The order is the plain `move` a player gives the cloud. It flies 30 a second, so 20 seconds carry it 600 at most.
// The only read of the world is the enemy's and the AI's own objects in ascending id order; the arithmetic is + - * / and comparisons of squared distances. Ties go to the lower id (the first
// found, with a strict comparison). There is no random draw, and the pass keeps no state: a power that was pressed is not ready again until it has reloaded, and a cloud's own goal says where it is
// going. So nothing is saved or hashed. The sim's verdict is asked first: the module must be ready, powered, finished and not disabled, the same test every doctrine power press passes.

import type { Command, HashWriter, ObjectId, ObjectView, PowerSlot, SpecialPowerDef, Vec2 } from '../../contracts';
import { disabledBit } from '@threat-command/packs/sim';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction } from '../objects';
import type { AiPlayer } from '../player';
import { objectsOfPlayer } from '../world';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** The cloud does its damage within this distance of its middle (the power's radius). */
export const CLOUD_RADIUS = 225;
/** Enemy value (credits the cloud can destroy, see `worthOf`) inside the cloud before the power is pressed. */
export const MIN_VALUE = 1500;
/** What the cloud does to one object over its life: 75 a second for 20 seconds. */
export const CLOUD_DAMAGE = 1500;
/** The power is looked at once in this many ticks. */
const FIRE_TICKS = 30;
/** A cloud is looked at once in this many ticks (at the offset of its id). */
export const STEER_TICKS = 30;
/** How far from its place a cloud looks for the greatest enemy value (it flies 30 a second for 20 seconds). */
export const STEER_REACH = 300;
/** A cloud already going somewhere is not given a new order for a place this close to where it goes. */
const RETARGET = 60;
/** A unit walks out of the cloud, so it is worth this share of what the cloud could destroy of it. */
const UNIT_WEIGHT = 0.5;

const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const DISABLED_ANY = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0 || ((o.disabled[0] ?? 0) & (1 << disabledBit('unmanned'))) !== 0;

/** Whether an object is a nanite cloud: an aircraft that fires a periodic weapon at its own place (a ground field is no aircraft). */
export function isCloud(o: ObjectView): boolean {
  return o.template.kinds.includes('aircraft') && o.template.components.some((c) => c.type === 'fireWeapon.periodic');
}

/** The special powers of the rules that make a drone cloud (the kind `droneCloud`). */
function cloudPowers(ai: AiPlayer): SpecialPowerDef[] {
  const out: SpecialPowerDef[] = [];
  for (const def of ai.w.content.specialPowers.values()) if (def.power === 'droneCloud') out.push(def);
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The AI's finished, powered object that holds a ready module of the power, or undefined (the sim's own tests of a press that will be accepted). */
function readyHost(ai: AiPlayer, def: SpecialPowerDef): { slot: PowerSlot; object: ObjectView } | undefined {
  if (def.requiredScience !== null && ai.w.players[ai.player]?.sciences.has(def.requiredScience) !== true) return undefined;
  const view = ai.w.powers.viewOf(ai.player).find((v) => v.power === def.id);
  if (view === undefined || view.percent < 100 || view.paused || view.unpowered) return undefined;
  for (const slot of ai.w.powers.modulesOf(ai.player, def.id)) {
    const object = ai.tv.mineById.get(slot.object.id);
    if (object === undefined || !slot.isReady() || isUnderConstruction(object) || DISABLED_ANY(object)) continue;
    return { slot, object };
  }
  return undefined;
}

/** What an enemy object is worth to the cloud: its build cost times the share of its health the cloud destroys (all of it when it has 1,500 or less), a unit at half. */
export function worthOf(ai: AiPlayer, o: ObjectView): number {
  const cost = ai.w.queries.calcCostToBuild(o.owner, o.template);
  const max = o.slots.body?.maxHealth ?? 0;
  const share = max > CLOUD_DAMAGE ? CLOUD_DAMAGE / max : 1;
  return isStructure(o) ? cost * share : cost * share * UNIT_WEIGHT;
}

/** The enemy objects the cloud can damage: alive, finished, not carried, not an aircraft in the air. */
function targetsOf(ai: AiPlayer, enemy: number): ObjectView[] {
  return objectsOfPlayer(ai, enemy).filter((o) => isAlive(o) && !isUnderConstruction(o) && o.containedBy === null && !(o.template.kinds.includes('aircraft') && o.slots.physics?.isAirborne() === true));
}

/** The enemy value within `CLOUD_RADIUS` of `at`. */
function valueAt(ai: AiPlayer, targets: readonly ObjectView[], at: Vec2): number {
  let v = 0;
  for (const o of targets) if (dist2(o.pos, at) <= CLOUD_RADIUS * CLOUD_RADIUS) v += worthOf(ai, o);
  return v;
}

/** The best spot among the positions of `targets` within `reach` of `from` (all of them when `from` is null): the one with the greatest value; ties to the first, which is the lower id. */
function bestSpot(ai: AiPlayer, targets: readonly ObjectView[], from: Vec2 | null, reach: number): { at: Vec2; value: number } | null {
  let best: { at: Vec2; value: number } | null = null;
  for (const o of targets) {
    if (from !== null && dist2(o.pos, from) > reach * reach) continue;
    const value = valueAt(ai, targets, o.pos);
    if (best === null || value > best.value) best = { at: { x: o.pos.x, y: o.pos.y }, value };
  }
  return best;
}

export class DroneCloudPass implements DoctrinePass {
  readonly name = 'droneCloud';

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const enemy = ai.enemy.current();
    if (enemy === null) return;
    if (tick % FIRE_TICKS === 0) this.fire(ctx, enemy);
    this.steer(ctx, enemy);
  }

  /** Presses the power at the best spot. */
  private fire(ctx: PassContext, enemy: number): void {
    const { ai } = ctx;
    for (const def of cloudPowers(ai)) {
      const host = readyHost(ai, def);
      if (host === undefined) continue;
      const best = bestSpot(ai, targetsOf(ai, enemy), null, 0);
      if (best === null || best.value < MIN_VALUE) continue;
      const cmd: Command = { type: 'specialPower', player: ai.player, objects: [host.object.id], power: def.id, pos: { x: best.at.x, y: best.at.y } };
      ctx.issue(cmd);
      ai.emit({ type: 'aiRule', player: ai.player, rule: 'droneCloud', source: host.object.id });
      return;
    }
  }

  /** Sends each own cloud after the greatest enemy value within reach of it. */
  private steer(ctx: PassContext, enemy: number): void {
    const { ai, tick } = ctx;
    let targets: ObjectView[] | undefined;
    for (const c of ai.tv.mine) {
      if ((c.id + tick) % STEER_TICKS !== 0 || !isAlive(c) || !isCloud(c)) continue;
      targets ??= targetsOf(ai, enemy);
      const best = bestSpot(ai, targets, c.pos, STEER_REACH);
      if (best === null || best.value <= 0) continue;
      const goal = c.slots.ai?.goal();
      const going: Vec2 = goal !== undefined && goal.kind === 'move' ? goal.to : c.pos;
      if (dist2(going, best.at) <= RETARGET * RETARGET) continue;
      ctx.issue({ type: 'move', player: ai.player, objects: [c.id], to: { x: best.at.x, y: best.at.y } });
      ai.emit({ type: 'aiRule', player: ai.player, rule: 'cloudSteer', source: c.id });
    }
  }

  writeHash(_h: HashWriter): void { /* stateless */ }
  /** The cloud is steered by orders, not reserved: team orders never reach it (it is in no team). */
  holds(_id: ObjectId): boolean { return false; }
  missions(): readonly PassMission[] { return []; }
}

persistClasses(DroneCloudPass);
