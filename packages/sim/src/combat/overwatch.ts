// Owner: 2050 (FI-6a-6, docs/components/overwatch.md). `overwatch`: the Lancer's toggle. On, the object takes no ground target but a vehicle (the weapons component's `chooseFor` answers null for anything
// that is not an aircraft or of a `groundKinds` kind, so neither auto-acquisition nor an attack order brings it to fire at infantry, a building or the ground; card B2 added the vehicle), and after
// `primeSeconds` without a shot it is primed: the weapon bonus condition
// `primedCondition` (declared in the ruleset's weapon bonus table, +100 percent damage) is on until its next shot, which is the first thing the object fires after the wait.
//
// Any order switches it off: the AI slot reports a goal other than idle (a move, an attack, a guard order). Auto-acquisition does not give a goal, so it does not turn it off. The control is a
// no-target special power (`power.ability` with `specialPower`), like Brace: one press turns it on, the next turns it off. Turning it on stops what the object is doing.
//
// The seam is the weapons slot's `chooseFor`, wrapped in `onCreate` (the heat and lattice precedent): content that does not configure the type registers no factory (parts/u2050.ts), so no other
// world is touched. The bonus is read when the shot is fired, so a projectile carries the primed damage. State (saved, hashed only while on): the tick the wait began and the primed flag.
// The arithmetic is integer ticks and comparisons: no random draw.

import type { OverwatchConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, PowerSlot, PowerTarget, SimObject, Sleep, Target, UpdateContext, WeaponSlot, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { victimAntiMasks } from './weaponSet';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;

export class Overwatch implements Component, SpecialPowerUpdate {
  readonly type = 'overwatch';
  private on = false;
  /** The tick the wait began: the press, or the last shot seen. */
  private since = 0;
  private primed = false;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: OverwatchConfig, private readonly world: World) {}

  /** Wraps the weapons component's target choice (a checkpoint load runs this again on the rebuilt object). */
  onCreate(_ctx: Ctx): void {
    const slot = this.obj.slots.weapons as unknown as { chooseFor(t: Target): WeaponSlot | null } | undefined;
    if (slot === undefined) return;
    const choose = slot.chooseFor.bind(slot);
    slot.chooseFor = (target: Target): WeaponSlot | null => {
      if (this.on && !this.fires(target)) return null;
      return choose(target);
    };
  }

  /** The stance's targets: an aircraft (anything that is not on the ground), or a ground object of one of the configured kinds (the Lancer: a vehicle). Infantry, buildings and positions are refused. */
  private fires(target: Target): boolean {
    if (target.kind !== 'object') return false;
    const victim = this.world.get(target.id);
    if (victim === undefined) return false;
    if (!victimAntiMasks(victim).includes('ground')) return true;
    return this.cfg.groundKinds.some((k) => victim.template.kinds.includes(k));
  }

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  watching(): boolean {
    return this.on;
  }

  isPrimed(): boolean {
    return this.on && this.primed;
  }

  /** The press: on when off (stopping the object where it stands), off when on. Refused while dead or inside something. */
  initiate(power: string, _target: PowerTarget): boolean {
    const { obj, world } = this;
    if (obj.containedBy !== null || gone(obj)) return false;
    if (!this.on) {
      obj.slots.ai?.stop();
      obj.slots.locomotion?.clearGoal();
      this.on = true;
      this.since = world.tick;
      this.setPrimed(false);
      world.wake(obj, this);
    } else {
      this.turnOff();
    }
    const slot = world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power);
    slot?.markTriggered();
    return true;
  }

  private turnOff(): void {
    this.on = false;
    this.setPrimed(false);
  }

  private setPrimed(on: boolean): void {
    this.primed = on;
    this.obj.slots.weapons?.setBonusCondition(this.cfg.primedCondition, on);
  }

  update(ctx: UpdateContext): Sleep {
    if (gone(this.obj)) { this.turnOff(); return SLEEP_FOREVER; }
    if (!this.on) return SLEEP_FOREVER;
    const ai = this.obj.slots.ai;
    if (ai !== undefined && ai.goal().kind !== 'idle') { this.turnOff(); return SLEEP_FOREVER; }
    const last = (this.obj.slots.weapons as unknown as { lastShotTick(): number } | undefined)?.lastShotTick() ?? -1;
    if (last > this.since) {
      this.since = last;
      if (this.primed) this.setPrimed(false);
    }
    if (!this.primed && ctx.tick - this.since >= Math.round(this.cfg.primeSeconds * TICKS_PER_SECOND)) this.setPrimed(true);
    return 1;
  }

  onDie(): void { this.turnOff(); }

  writeHash(h: HashWriter): void {
    if (!this.on) return;
    h.u32(this.since);
    h.u8(this.primed ? 1 : 0);
  }
}

export const overwatchFactory: ComponentFactory = {
  type: 'overwatch',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const ow = new Overwatch(moduleKey(obj, ctx, 'overwatch'), obj, config as OverwatchConfig, ctx.world);
    addSpecialPowerUpdate(obj, ow);
    return ow;
  },
};

export const overwatchFactories: readonly ComponentFactory[] = [overwatchFactory];

/** The overwatch of an object, or undefined. */
export function overwatchOf(o: SimObject): Overwatch | undefined {
  return o.components.find((c): c is Overwatch => c instanceof Overwatch);
}

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The on flag, the wait tick and the primed flag are its own state and are saved; the wrapped `chooseFor` is a closure
// that `onCreate` makes again on the rebuilt object.
persistClasses(Overwatch);
