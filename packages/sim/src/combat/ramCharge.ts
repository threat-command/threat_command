// Owner: 2050 (FI-6b-5, docs/components/ram-charge.md). `ramCharge`: the Kiln Ram's power. A special power with no target: for `seconds` (3) the Ram runs at `speedFactor` (2) times its top speed and its crusher level is
// `crusherLevel` (2), so it crushes the enemy ground vehicles of a crushable level below that (the light ones, 1) that lie in front of its nose. The reload (30 s) is the power's own.
//
// Three seams, all behind a 2050 component (a Zero Hour world registers none of them, so its hashes cannot move):
//   - the speed factor on the locomotors (`Locomotor.setSpeedFactor`). It multiplies the top speed BEFORE the caps (`capSpeedPercent`: the Breaker's tether pin, the wreck tow), so a pinned or towing Ram
//     charges no faster than its cap allows;
//   - the object-level crusher level (`setCrusherLevelOverride`, on the object's `ext`), which `crusherLevelOf` reads in place of the template's while it is set;
//   - the crush itself: the Anvil's blade scan (`crush/blade.ts`, `crushAhead`) once a tick, over the enemy ground vehicles. Vehicle-on-vehicle crushing is otherwise not ported, so an uncharged Ram crushes none.
//
// State (saved, hashed only while charging): the tick the charge ends. The locomotors' factor and the crusher level are saved with the object they sit on. No random draw: candidates are taken in ascending id.

import type { RamChargeConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, PowerSlot, PowerTarget, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { crushAhead } from '../crush/blade';
import { crusherLevelOf, setCrusherLevelOverride } from '../crush/squish';
import { hasStatus } from '../core/status';
import type { LocomotionImpl } from '../move/locomotion';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;

/** What the charge crushes: ground vehicles (an aircraft overhead and a structure are never run down). */
const VEHICLE_KINDS: readonly string[] = ['vehicle'];
const onTheGround = (o: SimObject): boolean => o.layer === 'ground' && o.slots.physics?.isAirborne() !== true && !o.template.kinds.includes('aircraft');

export class RamCharge implements Component, SpecialPowerUpdate {
  readonly type = 'ramCharge';
  /** The tick the charge ends; 0 while there is none. */
  private until = 0;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: RamChargeConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  charging(): boolean {
    return this.until !== 0;
  }

  /** The press is refused while charging, dead, under construction or inside something. The reload starts on `markTriggered`, so a refused press costs nothing. */
  targetVerdict(_power: string, _target: PowerTarget): 'invalidTarget' | null {
    const { obj } = this;
    return this.until !== 0 || obj.containedBy !== null || gone(obj) ? 'invalidTarget' : null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { obj, world, cfg } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    this.until = world.tick + Math.max(1, Math.round(cfg.seconds * TICKS_PER_SECOND));
    this.setSpeed(cfg.speedFactor);
    setCrusherLevelOverride(obj, cfg.crusherLevel);
    world.wake(obj, this);
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered();
    return true;
  }

  private setSpeed(factor: number): void {
    const loco = this.obj.slots.locomotion as LocomotionImpl | undefined;
    if (loco === undefined) return;
    for (const l of loco.set.locomotors) l.setSpeedFactor(factor);
  }

  private end(): void {
    this.until = 0;
    this.setSpeed(1);
    setCrusherLevelOverride(this.obj, null);
  }

  update(ctx: UpdateContext): Sleep {
    const { obj, world, cfg } = this;
    if (this.until === 0) return SLEEP_FOREVER;
    if (gone(obj) || ctx.tick >= this.until) { this.end(); return SLEEP_FOREVER; }
    if ((obj.disabled[0] ?? 0) === 0) crushAhead(world, obj, crusherLevelOf(obj), cfg.reach, VEHICLE_KINDS, onTheGround);
    return 1;
  }

  onDie(_ctx: Ctx, _info: DeathInfo): void {
    if (this.until !== 0) this.end();
  }

  writeHash(h: HashWriter): void {
    if (this.until !== 0) h.u32(this.until);
  }
}

export const ramChargeFactory: ComponentFactory = {
  type: 'ramCharge',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const charge = new RamCharge(moduleKey(obj, ctx, 'ramCharge'), obj, config as RamChargeConfig, ctx.world);
    addSpecialPowerUpdate(obj, charge);
    return charge;
  },
};

export const ramChargeFactories: readonly ComponentFactory[] = [ramChargeFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The end tick is its own state and is saved.
persistClasses(RamCharge);
