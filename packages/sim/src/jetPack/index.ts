// `jetPack` (docs/components/jet-pack.md, docs/plans/NOMAD_JETPACK_2026-11-08.md): the Nomad's rocket pack. A 2050 engine extension with no Zero Hour counterpart: the sim registers the
// factory only for content that configures the type (parts/u2050.ts), so every other world keeps its hash.
//
// An update module that serves a special power (`addSpecialPowerUpdate`, behind a `power.ability` with `updateModuleStartsAttack`), like `specialAbility`. On `initiate(power, { pos })` it
// finds the landing spot with `findPositionAround` (infantry, ground surface, out to `landingSearchRadius`); none means the order is refused and the power is NOT spent. Otherwise the power is
// triggered (the recharge starts at the launch) and the unit flies, placing itself every tick (the pattern of the Chinook's rappel: no locomotion, no collisions):
//
//   lift     liftSeconds, straight up to `cruiseHeight` above the ground at the launch point             (model condition `jetAfterburner`)
//   cruise   `cruiseSpeed` a second in a straight line to the spot, holding `cruiseHeight` above the ground below (climbing or sinking at most `climbRate` a second)   (`jetExhaust`)
//   descent  from `descentStart` (2D) out, touching down after `descentSeconds`, then the spot is searched again (something may have moved there)   (`jetAfterburner`)
//
// In the air the unit is on layer `air` with status `airborneTarget` (anti-air can hit him, ground-only weapons cannot), `noCollisions`, `noAttack` (it does not fire), `inFlight` (the world
// refuses every order to it), disabled `held` (its locomotion and the rest sleep) and it is not stealthed; the module itself runs under every disabled flag, so an EMP does not stop the flight.
// A death in flight puts the body on the ground under him. The arithmetic is + - * / and `Math.sqrt` (exact in IEEE) and `dmath.atan2`, so a flight replays identically.

import type { CommandRejectReason, Component, ComponentFactory, Ctx, HashWriter, PowerSlot, PowerTarget, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { moduleKey } from '../combat/slots';
import { hasStatus, setCondition, setStatus } from '../core/status';
import { atan2 } from '../math/dmath';
import { pathfinderOf } from '../construction/queries';
import { groundHeight, placeObject } from '../ocl/runtime';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { findPositionAround } from '../spatial/findPosition';
import { parkAi } from '../specialAbility/busy';

/** The settings of a `jetPack` module (`@threat-command/packs/sim` `JetPackConfig`). */
export interface JetPackRuntimeConfig {
  specialPower: string | null;
  liftSeconds: number;
  cruiseHeight: number;
  cruiseSpeed: number;
  climbRate: number;
  descentStart: number;
  descentSeconds: number;
  landingSearchRadius: number;
  /** The farthest a target point may be from the unit (2D, world units). Absent: anywhere on the map. A point beyond it is refused in the verdict (`targetVerdict`) and in `initiate`. */
  maxRange?: number;
}

const IDLE = 0;
const LIFT = 1;
const CRUISE = 2;
const DESCENT = 3;

/** The 2D distance within which the cruise counts as having reached the start of the descent (float dust from the steps). */
const EPS = 1e-6;

/** The jet pack of an object, or undefined. */
export function jetPackOf(o: SimObject): JetPack | undefined {
  return o.components.find((c): c is JetPack => c.type === 'jetPack');
}

export class JetPack implements Component, SpecialPowerUpdate {
  readonly type = 'jetPack';
  private phase = IDLE;
  /** Ticks into the phase. */
  private t = 0;
  private startX = 0;
  private startY = 0;
  private startZ = 0;
  private liftZ = 0;
  private landX = 0;
  private landY = 0;
  private descentX = 0;
  private descentY = 0;
  private descentZ = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: JetPackRuntimeConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** True from the launch to the touchdown. */
  flying(): boolean {
    return this.phase !== IDLE;
  }

  /** The landing spot of the flight under way (undefined when he is not flying). */
  landing(): { x: number; y: number } | undefined {
    return this.phase === IDLE ? undefined : { x: this.landX, y: this.landY };
  }

  /** The free standing spot nearest `at` within the search radius, or null. */
  private spotNear(x: number, y: number): { x: number; y: number; z: number } | null {
    const { world, obj, cfg } = this;
    return findPositionAround(world, { x, y, z: groundHeight(world, x, y) }, { minRadius: 0, maxRadius: cfg.landingSearchRadius, startAngle: 0, ignore: obj.id, probe: obj.geometry });
  }

  /** The point a target names, or undefined. */
  private pointOf(target: PowerTarget): { x: number; y: number } | undefined {
    return target.pos ?? (target.obj === undefined ? undefined : this.world.get(target.obj)?.pos);
  }

  /** Whether `at` is farther from the unit than `maxRange` (never, when the pack has no range limit). */
  private beyondRange(at: { x: number; y: number }): boolean {
    const r = this.cfg.maxRange;
    if (r === undefined) return false;
    const dx = at.x - this.obj.pos.x;
    const dy = at.y - this.obj.pos.y;
    return dx * dx + dy * dy > r * r;
  }

  /** The verdict the sim, the control bar and the AI share for this power's target: a point beyond `maxRange` is `invalidTarget`. Everything else is the launch's own refusals (`initiate`). */
  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    const at = this.pointOf(target);
    return at !== undefined && this.beyondRange(at) ? 'invalidTarget' : null;
  }

  /** The point and the free spot a launch to `target` would use, or null when it would be refused (not idle or dying, no point, beyond `maxRange`, off the map, no free spot). */
  private launchSpot(target: PowerTarget): { at: { x: number; y: number }; spot: { x: number; y: number; z: number } } | null {
    const { world, obj } = this;
    if (this.phase !== IDLE || hasStatus(obj.status, 'dying') || hasStatus(obj.status, 'destroyed')) return null;
    const at = this.pointOf(target);
    if (at === undefined || this.beyondRange(at)) return null;
    const ext = world.map.fullExtent;
    if (at.x < ext.lo.x || at.x > ext.hi.x || at.y < ext.lo.y || at.y > ext.hi.y) return null; // "anywhere on the map", not beyond it
    const spot = this.spotNear(at.x, at.y);
    return spot === null ? null : { at, spot };
  }

  /** Whether a launch to `target` would start now: every check of `initiate` but the containment (the Razor's launch asks before it takes the Tick out of the Razor). */
  canLaunch(target: PowerTarget): boolean {
    return this.launchSpot(target) !== null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { world, obj, cfg } = this;
    if (obj.containedBy !== null) return false;
    const launch = this.launchSpot(target);
    if (launch === null) return false; // refused: the kernel does not start the recharge
    const { at, spot } = launch;
    this.landX = spot.x;
    this.landY = spot.y;
    this.startX = obj.pos.x;
    this.startY = obj.pos.y;
    this.startZ = obj.pos.z;
    this.liftZ = groundHeight(world, obj.pos.x, obj.pos.y) + cfg.cruiseHeight;
    this.phase = LIFT;
    this.t = 0;
    // the unit leaves the ground: its orders stop, its cell is released, it takes the air's statuses
    parkAi(obj);
    pathfinderOf(world)?.releaseGoal(obj);
    obj.slots.physics?.scrub();
    obj.yaw = atan2(spot.y - obj.pos.y, spot.x - obj.pos.x);
    obj.layer = 'air';
    setStatus(obj.status, 'airborneTarget', true);
    setStatus(obj.status, 'noCollisions', true);
    setStatus(obj.status, 'noAttack', true);
    setStatus(obj.status, 'inFlight', true);
    setStatus(obj.status, 'canStealth', false);
    setStatus(obj.status, 'stealthed', false);
    setStatus(obj.status, 'detected', false);
    world.setDisabled(obj, 'held', true);
    setCondition(obj.conditions, 'jetAfterburner', true);
    // the power recharges from the launch (the module triggers it, `updateModuleStartsAttack`)
    const slot = world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power);
    slot?.markTriggered({ x: at.x, y: at.y }, target.obj);
    world.wake(obj, this);
    return true;
  }

  update(ctx: UpdateContext): Sleep {
    const { obj, world, cfg } = this;
    if (this.phase === IDLE) return SLEEP_FOREVER;
    const liftTicks = Math.max(1, Math.round(cfg.liftSeconds * TICKS_PER_SECOND));
    if (this.phase === LIFT) {
      this.t++;
      placeObject(world, obj, this.startX, this.startY, this.startZ + ((this.liftZ - this.startZ) * this.t) / liftTicks);
      if (this.t >= liftTicks) {
        this.phase = CRUISE;
        this.t = 0;
        setCondition(obj.conditions, 'jetAfterburner', false);
        setCondition(obj.conditions, 'jetExhaust', true);
      }
      return 1;
    }
    if (this.phase === CRUISE) {
      const dx = this.landX - obj.pos.x;
      const dy = this.landY - obj.pos.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > cfg.descentStart + EPS) {
        const step = Math.min(cfg.cruiseSpeed / TICKS_PER_SECOND, d - cfg.descentStart);
        const x = obj.pos.x + (dx / d) * step;
        const y = obj.pos.y + (dy / d) * step;
        const climb = cfg.climbRate / TICKS_PER_SECOND;
        const want = groundHeight(world, x, y) + cfg.cruiseHeight;
        const z = obj.pos.z + Math.max(-climb, Math.min(climb, want - obj.pos.z));
        placeObject(world, obj, x, y, z);
        return 1;
      }
      this.phase = DESCENT;
      this.t = 0;
      this.descentX = obj.pos.x;
      this.descentY = obj.pos.y;
      this.descentZ = obj.pos.z;
      setCondition(obj.conditions, 'jetExhaust', false);
      setCondition(obj.conditions, 'jetAfterburner', true);
    }
    // descent
    const ticks = Math.max(1, Math.round(cfg.descentSeconds * TICKS_PER_SECOND));
    this.t++;
    const f = this.t / ticks;
    const groundAtSpot = groundHeight(world, this.landX, this.landY);
    placeObject(world, obj, this.descentX + (this.landX - this.descentX) * f, this.descentY + (this.landY - this.descentY) * f, this.descentZ + (groundAtSpot - this.descentZ) * f);
    if (this.t >= ticks) this.touchDown(ctx);
    return 1;
  }

  /** The feet reach the ground: the spot is searched again (a unit may have stopped there), the unit becomes an ordinary infantry man again. */
  private touchDown(_ctx: Ctx): void {
    const { world, obj } = this;
    const again = this.spotNear(this.landX, this.landY);
    const x = again?.x ?? this.landX;
    const y = again?.y ?? this.landY;
    this.finish(x, y);
    pathfinderOf(world)?.updatePos(obj);
    obj.slots.ai?.stop();
    obj.slots.locomotion?.clearGoal(); // a fresh claim of the cell it stands on
    world.emit({ type: 'jetPackLanded', object: obj.id, at: { x: obj.pos.x, y: obj.pos.y } });
  }

  /** Leaves the air: on the ground at (x, y), every flight flag off. */
  private finish(x: number, y: number): void {
    const { world, obj } = this;
    this.phase = IDLE;
    this.t = 0;
    obj.layer = 'ground';
    placeObject(world, obj, x, y, groundHeight(world, x, y));
    setStatus(obj.status, 'airborneTarget', false);
    setStatus(obj.status, 'noCollisions', false);
    setStatus(obj.status, 'noAttack', false);
    setStatus(obj.status, 'inFlight', false);
    setStatus(obj.status, 'canStealth', true); // the stealth module hides him again once he has stood still
    world.setDisabled(obj, 'held', false);
    setCondition(obj.conditions, 'jetAfterburner', false);
    setCondition(obj.conditions, 'jetExhaust', false);
  }

  /** Killed in the air: the body comes down where he was. */
  onDie(): void {
    if (this.phase === IDLE) return;
    this.finish(this.obj.pos.x, this.obj.pos.y);
  }

  writeHash(h: HashWriter): void {
    h.u8(this.phase);
    if (this.phase === IDLE) return;
    h.u32(this.t);
    h.f64(this.startX);
    h.f64(this.startY);
    h.f64(this.startZ);
    h.f64(this.liftZ);
    h.f64(this.landX);
    h.f64(this.landY);
    if (this.phase === DESCENT) {
      h.f64(this.descentX);
      h.f64(this.descentY);
      h.f64(this.descentZ);
    }
  }
}

const jetPackFactory: ComponentFactory = {
  type: 'jetPack',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: 'all', // an EMP or a jam does not stop a flight
  create(obj, config, ctx): Component {
    const jet = new JetPack(moduleKey(obj, ctx, 'jetPack'), obj, config as JetPackRuntimeConfig, ctx.world);
    addSpecialPowerUpdate(obj, jet);
    return jet;
  },
};

export const jetPackFactories: readonly ComponentFactory[] = [jetPackFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(JetPack);
