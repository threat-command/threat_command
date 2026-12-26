// Owner: WP-A. `productionExit.default`, `.queue` and `.supplyCenter`: where a produced unit appears and the path it follows
// (EA DefaultProductionExitUpdate.cpp, QueueProductionExitUpdate.cpp, SupplyCenterProductionExitUpdate.cpp; plan 3.3, 6.4).
// The rally point is per producer and set by `setRally`. Spec: docs/components/production-exit.md.
//
// The queue exit's exit delay is kept as a tick stamp (`nextExitTick`), not decremented by an update: EA decrements it in
// the exit module's own update, whose order against the production update inside a frame is not fixed, and the plan's oracle
// is "ExitDelay ticks apart". With the stamp two units leave exactly `exitDelayTicks` ticks apart whatever the module order.

import type { Component, ComponentFactory, HashWriter, SimObject, TemplateDef, Vec2, Vec3, World } from '../contracts';
import { groundHeight } from '../combat/geom';
import { cos, sin } from '../math/dmath';
import { claimAirSpot } from '../path/airSpots';
import type { ExitRuntime } from './runtime';
import { inertComponent } from './production';
import { persistClasses } from '../persist/registry';

interface Point3 { x: number; y: number; z: number }

interface ExitCommon { unitCreatePoint: Point3; naturalRallyPoint: Point3 }
export interface DefaultExitConfig extends ExitCommon { useSpawnRallyPoint?: boolean }
export interface QueueExitConfig extends ExitCommon { exitDelayTicks: number; initialBurst: number; allowAirborneCreation: boolean }
export type SupplyCenterExitConfig = ExitCommon;

const isPoint = (p: unknown): p is Point3 => typeof p === 'object' && p !== null && typeof (p as Point3).x === 'number';
const isExitConfig = (c: unknown): c is ExitCommon => typeof c === 'object' && c !== null && isPoint((c as ExitCommon).unitCreatePoint) && isPoint((c as ExitCommon).naturalRallyPoint);

/** Object-local point to world (rotate by the producer's yaw, translate). */
function toWorld(obj: SimObject, p: Point3): Vec3 {
  const c = cos(obj.yaw);
  const s = sin(obj.yaw);
  return { x: obj.pos.x + p.x * c - p.y * s, y: obj.pos.y + p.x * s + p.y * c, z: obj.pos.z + p.z };
}

/** The pathfinder additions of WP-B (plan 5.4), used when present: `adjustDestination` snaps a rally goal to a reachable cell. */
interface AdjustingPathfinder { adjustDestination?(obj: SimObject, goal: Vec2): Vec2 | null | undefined }

abstract class Exit implements Component, ExitRuntime {
  abstract readonly type: string;
  protected rallyPoint: Vec2 | null = null;

  constructor(readonly key: string, protected readonly obj: SimObject, protected readonly cfg: ExitCommon, protected readonly world: World) {
    obj.slots.exit = this;
  }

  abstract reserveDoor(template: TemplateDef): number | null;

  setRally(pos: Vec2 | null): void {
    this.rallyPoint = pos === null ? null : { x: pos.x, y: pos.y };
  }

  rally(): Vec2 | null {
    return this.rallyPoint === null ? null : { x: this.rallyPoint.x, y: this.rallyPoint.y };
  }

  naturalRally(): Vec2 {
    const p = toWorld(this.obj, this.cfg.naturalRallyPoint);
    return { x: p.x, y: p.y };
  }

  createPoint(): Vec3 {
    const p = toWorld(this.obj, this.cfg.unitCreatePoint);
    return { x: p.x, y: p.y, z: groundHeight(this.world, p.x, p.y, this.obj.pos.z) };
  }

  /** Places the unit and gives it the exit path: the natural rally point, then the rally point when one is set (ground movers only). */
  exitObject(unit: SimObject, _door: number): void {
    const at = this.createPoint();
    unit.pos.x = at.x;
    unit.pos.y = at.y;
    unit.pos.z = at.z;
    unit.yaw = this.obj.yaw;
    this.world.services.partition.update(unit);
    const path: Vec2[] = [this.naturalRally()];
    const ground = unit.layer !== 'air' && unit.template.kinds.every((k) => k !== 'aircraft');
    if (this.rallyPoint !== null && ground) path.push(this.adjusted(unit, this.rallyPoint));
    else if (this.rallyPoint === null) this.extraPoint(path);
    // a 2050 aircraft comes to rest on a spot no other own aircraft holds (`path/airSpots.ts`), as a ground unit takes a free goal cell
    if (unit.template.kinds.includes('aircraft')) path[path.length - 1] = claimAirSpot(this.world, unit, path[path.length - 1] as Vec2);
    unit.slots.ai?.followPath(path, 'ai');
    this.afterExit(unit);
  }

  /** The queue exit repeats the natural rally point when no rally point exists, so Red Guards do not stack. */
  protected extraPoint(_path: Vec2[]): void {}
  protected afterExit(_unit: SimObject): void {}

  private adjusted(unit: SimObject, goal: Vec2): Vec2 {
    let pathfinder: AdjustingPathfinder | undefined;
    try {
      pathfinder = this.world.services.pathfinder as AdjustingPathfinder;
    } catch {
      return goal; // no pathfinder in this world
    }
    const snapped = pathfinder.adjustDestination?.(unit, goal);
    return snapped !== null && snapped !== undefined && typeof snapped.x === 'number' ? { x: snapped.x, y: snapped.y } : goal;
  }

  writeHash(h: HashWriter): void {
    h.bool(this.rallyPoint !== null);
    h.f64(this.rallyPoint?.x ?? 0);
    h.f64(this.rallyPoint?.y ?? 0);
    this.writeExtraHash(h);
  }

  protected writeExtraHash(_h: HashWriter): void {}
}

class DefaultExit extends Exit {
  readonly type = 'productionExit.default';
  reserveDoor(): number | null {
    return 0;
  }
}

/** DefaultProductionExitUpdate plus a produced harvester starting to gather (SupplyCenterProductionExitUpdate.cpp). */
class SupplyCenterExit extends Exit {
  readonly type = 'productionExit.supplyCenter';
  reserveDoor(): number | null {
    return 0;
  }
  protected override afterExit(unit: SimObject): void {
    unit.slots.supplyTruck?.startGathering();
  }
}

class QueueExit extends Exit {
  readonly type = 'productionExit.queue';
  /** First tick a unit may leave again. */
  private nextExitTick = 0;
  private burstLeft: number;

  constructor(key: string, obj: SimObject, private readonly queueCfg: QueueExitConfig, world: World) {
    super(key, obj, queueCfg, world);
    this.burstLeft = queueCfg.initialBurst;
  }

  /** EA `isFreeToExit`: still bursting, or no delay left. */
  reserveDoor(): number | null {
    return this.burstLeft > 0 || this.world.tick >= this.nextExitTick ? 0 : null;
  }

  override createPoint(): Vec3 {
    const p = toWorld(this.obj, this.queueCfg.unitCreatePoint);
    const ground = groundHeight(this.world, p.x, p.y, p.z);
    // A point above the ground is a flying creation (jets from an airfield); anything else is put on the terrain.
    return { x: p.x, y: p.y, z: p.z !== ground && !this.queueCfg.allowAirborneCreation ? ground : p.z };
  }

  protected override extraPoint(path: Vec2[]): void {
    path.push({ x: (path[0] as Vec2).x, y: (path[0] as Vec2).y });
  }

  protected override afterExit(unit: SimObject): void {
    // Units created in the air from an airborne producer inherit its velocity (QueueProductionExitUpdate.cpp:96).
    const mine = this.obj.slots.physics;
    const theirs = unit.slots.physics;
    if (mine !== undefined && theirs !== undefined && unit.layer === 'air' && mine.isAirborne()) {
      theirs.applyForce({ x: mine.velocity.x * theirs.mass, y: mine.velocity.y * theirs.mass, z: mine.velocity.z * theirs.mass });
    }
    this.nextExitTick = this.world.tick + this.queueCfg.exitDelayTicks;
    if (this.burstLeft > 0) this.burstLeft--;
  }

  protected override writeExtraHash(h: HashWriter): void {
    h.f64(this.nextExitTick);
    h.u32(this.burstLeft);
  }
}

function exitFactory<C extends ExitCommon>(type: string, build: (key: string, obj: SimObject, cfg: C, world: World) => Component): ComponentFactory {
  return {
    type,
    phase: 'normal',
    status: 'ported',
    create(obj, config, ctx) {
      const key = ctx.template.components.find((c) => c.type === type)?.key ?? type;
      if (!isExitConfig(config)) return inertComponent(type, key);
      return build(key, obj, config as C, ctx.world);
    },
  };
}

export const defaultExitFactory = exitFactory<DefaultExitConfig>('productionExit.default', (k, o, c, w) => new DefaultExit(k, o, c, w));
export const supplyCenterExitFactory = exitFactory<SupplyCenterExitConfig>('productionExit.supplyCenter', (k, o, c, w) => new SupplyCenterExit(k, o, c, w));
export const queueExitFactory = exitFactory<QueueExitConfig>('productionExit.queue', (k, o, c, w) =>
  new QueueExit(k, o, { ...c, initialBurst: c.initialBurst ?? 0, exitDelayTicks: c.exitDelayTicks ?? 0, allowAirborneCreation: c.allowAirborneCreation ?? false }, w));

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Exit, DefaultExit, SupplyCenterExit, QueueExit);
