// The war factory's role of the `objective` component (docs/components/objective.md, docs/plans/2050-objectives-build.md section 2): while a player holds it, every `periodSeconds` it makes
// that player's faction group and sends it to the factory's rally point. Nobody holding it (player 0, also a holder who was eliminated and sent it back) it makes nothing.
//   - The clock starts when a player takes the structure (a capture, a recapture, a map that places it held) and starts over at every change of holder. Going back to neutral stops it.
//   - The group is the faction row's `default`, unless the holder owns a general's player upgrade that has a `byGeneral` entry: that entry wins, even an empty one.
//   - The units are made at the factory and set down on plain ground beside its exit with the same search the powers use (`ocl/runtime.ts` `findUnitSpot`), so they never stand in a building,
//     on water or a cliff, or on one another. With a production exit module they then walk to the natural rally point and on to the rally point `setRally` gave; without one they stay beside it.
//   - The door: a release raises the `door1Opening` condition, as a production building does for a unit leaving, and drops it `FACTORY_DOOR_TICKS` later (the length of the model's one door clip, which
//     the art plays once while the condition holds; a period shorter than that drops it the tick before the next release, so each release has its own opening). An eliminated holder (the structure goes back to player 0) shuts it at once.
// State: the tick of the next group (-1 while unheld) and, while the door is up, the tick it drops: hashed and saved (the door tick only while it is set, so a factory that has not yet released hashes
// as before). Nothing is drawn from the random stream. No other object type is touched, so a world without a factory hashes as before.

import type { ObjectiveConfig, ObjectiveSpawnGroup, ObjectiveSpawnRow } from '@threat-command/packs/sim';
import type { Ctx, HashWriter, ObjectId, PlayerIndex, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { setCondition } from '../core/status';
import { findUnitSpot, groundHeight, placeObject, unitSpot, UNIT_SPOT_REACH } from '../ocl/runtime';
import { persistClasses } from '../persist/registry';
import type { ObjectiveRoleBehaviour } from './index';

/** The period when the config gives none (solar.io's design: every 60 s). */
export const FACTORY_DEFAULT_PERIOD_SECONDS = 60;

/** How long the door condition stays up after a release: the model's `warfactory.door` clip is 4.83 s long (145 ticks), played once. */
export const FACTORY_DOOR_TICKS = 145;

/**
 * The group a player's holding of a factory sends: the row of the holder's faction (matched by faction id, or by side name as `periodicSpawn` does), and in it the `byGeneral` entry of the first
 * general whose player upgrade the holder owns (a general is a player upgrade, so `general` names that upgrade id), else the row's `default`. No row for the faction: nothing.
 */
export function factoryGroupFor(world: World, owner: PlayerIndex, spawns: readonly ObjectiveSpawnRow[]): readonly ObjectiveSpawnGroup[] {
  const player = world.players[owner];
  if (player === undefined || owner === 0) return [];
  const side = world.content.factions.get(player.faction)?.side;
  const row = spawns.find((r) => r.faction === player.faction || (side !== undefined && r.faction.toLowerCase() === side.toLowerCase()));
  if (row === undefined) return [];
  for (const g of row.byGeneral) if (player.upgrades.has(g.general)) return g.groups;
  return row.default;
}

class FactoryRole implements ObjectiveRoleBehaviour {
  /** The tick the next group is made, or -1 while nobody holds the structure. */
  private nextTick = -1;
  /** The tick the door condition drops, or -1 while the door is shut. */
  private doorClosesTick = -1;
  private readonly periodTicks: number;

  constructor(private readonly obj: SimObject, private readonly cfg: ObjectiveConfig) {
    this.periodTicks = Math.max(1, Math.round((cfg.periodSeconds ?? FACTORY_DEFAULT_PERIOD_SECONDS) * TICKS_PER_SECOND));
  }

  /** A new holder starts the clock over; no holder stops it. The component wakes itself afterwards to sleep until the tick. */
  onOwnerChanged(ctx: Ctx, _from: PlayerIndex, to: PlayerIndex): void {
    this.nextTick = to === 0 ? -1 : ctx.tick + this.periodTicks;
  }

  update(ctx: UpdateContext): Sleep {
    if (this.doorClosesTick >= 0 && ctx.tick >= this.doorClosesTick) this.closeDoor();
    if (this.obj.owner === 0) {
      this.nextTick = -1;
      this.closeDoor();
      return SLEEP_FOREVER;
    }
    // held when it was made (a map places it owned): the clock starts at its first update
    if (this.nextTick < 0) this.nextTick = ctx.tick + this.periodTicks;
    if (ctx.tick < this.nextTick) return this.untilWake(ctx.tick);
    this.nextTick = ctx.tick + this.periodTicks;
    this.release(ctx.world, ctx.tick);
    return this.untilWake(ctx.tick);
  }

  /** Ticks to the next thing to do: the next group, or the door dropping if that comes first. */
  private untilWake(tick: number): number {
    const group = this.nextTick - tick;
    return this.doorClosesTick >= 0 ? Math.min(group, this.doorClosesTick - tick) : group;
  }

  private closeDoor(): void {
    if (this.doorClosesTick < 0) return;
    setCondition(this.obj.conditions, 'door1Opening', false);
    this.doorClosesTick = -1;
  }

  private release(world: World, tick: number): void {
    const me = this.obj;
    const made: ObjectId[] = [];
    for (const group of factoryGroupFor(world, me.owner, this.cfg.spawns ?? [])) {
      if (world.content.template(group.template) === undefined) continue;
      for (let n = 0; n < group.count; n++) {
        const unit = world.create(group.template, me.owner, { x: me.pos.x, y: me.pos.y, z: me.pos.z }, me.yaw);
        world.buildComplete(unit);
        unit.producer = me.id;
        // the exit module puts the unit at its create point and gives it the path to the rally point; without one it stays beside the factory
        const exit = me.slots.exit;
        if (exit !== undefined && exit.reserveDoor(unit.template) !== null) exit.exitObject(unit, 0);
        const at = { x: unit.pos.x, y: unit.pos.y, z: unit.pos.z };
        const where = findUnitSpot(world, unit, at, { ...unitSpot(world, unit, at, made), maxRadius: UNIT_SPOT_REACH, startAngle: 0 });
        if (where !== null && (where.x !== at.x || where.y !== at.y)) placeObject(world, unit, where.x, where.y, unit.layer === 'ground' ? groundHeight(world, where.x, where.y) : unit.pos.z);
        made.push(unit.id);
      }
    }
    if (made.length > 0) {
      setCondition(me.conditions, 'door1Opening');
      // a period shorter than the clip (under 145 ticks) shuts the door the tick before the next group, so the art's door plays once per release instead of staying up through two
      this.doorClosesTick = Math.max(tick + 1, Math.min(tick + FACTORY_DOOR_TICKS, this.nextTick - 1));
    }
  }

  writeHash(h: HashWriter): void {
    h.i32(this.nextTick);
    if (this.doorClosesTick >= 0) h.i32(this.doorClosesTick);
  }
}

export function makeFactoryRole(obj: SimObject, cfg: ObjectiveConfig): ObjectiveRoleBehaviour {
  return new FactoryRole(obj, cfg);
}

persistClasses(FactoryRole);
