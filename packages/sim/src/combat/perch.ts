// Owner: 2050 (FI-6a-9, docs/components/perch.md). `perch`: the Mantis's toggle. A press lands the gunship where it is (a legal spot within `searchRadius`, found with the shared
// `legalLandingSpot`) through the jet controller's `landAt`; standing there it is a ground target and carries the weapon bonus condition `condition` (the ruleset's weapon bonus table gives it
// +40 percent range). The next press, or any order that moves it, lifts it again (`takeOff`, or the controller's own take-off for the order).
//
// The component keeps one small phase and reads the rest from the controller: it is `landing` from the accepted press until the controller reports the aircraft down, `perched` while the
// controller says it stands, and idle again once it has lifted (or the landing was lost). The weapon condition is on exactly while the controller says the aircraft is landed.
//
// The control is a no-target special power (`power.ability` with `specialPower`). The verdict is `targetVerdict`, which `powerTargetVerdict` asks for the control bar, the sim and the AI alike: a
// press is refused while the aircraft is not free to land (not in the air, already landing or lifting) or no legal spot lies within `searchRadius`; a refused press does not start the reload.
// Landed, the press is always accepted (it lifts). No random draw: the spot search uses a fixed start angle. State (saved, hashed only while landing or perched): the phase.

import type { PerchConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, HashWriter, PowerSlot, PowerTarget, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { jetControlOf, legalLandingSpot } from '../ai/jet';
import type { JetControl } from '../ai/jet';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;

const IDLE = 0;
const LANDING = 1;
const PERCHED = 2;

export class Perch implements Component, SpecialPowerUpdate {
  readonly type = 'perch';
  private phase = IDLE;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: PerchConfig, private readonly world: World) {}

  /** A checkpoint load runs this on the rebuilt object: a perched unit keeps its weapon condition (the weapons slot saves it), a landing one is polled again. */
  onCreate(_ctx: Ctx): void {
    if (this.phase !== IDLE) this.world.wake(this.obj, this);
  }

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  private control(): JetControl | undefined {
    return jetControlOf(this.obj);
  }

  /** True while the aircraft stands on its perch. */
  perched(): boolean {
    return this.phase === PERCHED;
  }

  /** True from the accepted press until it stands. */
  landing(): boolean {
    return this.phase === LANDING;
  }

  targetVerdict(_power: string, _target: PowerTarget): CommandRejectReason | null {
    const { obj } = this;
    const control = this.control();
    if (control === undefined || obj.containedBy !== null || gone(obj)) return 'invalidTarget';
    if (control.isFieldLanded()) return control.isFieldRising() || control.isHeldDown() ? 'invalidTarget' : null; // landed: the press lifts, unless a harpoon holds it down
    if (!control.canFieldLand()) return 'invalidTarget';
    return legalLandingSpot(this.world, obj, obj.pos, this.cfg.searchRadius) === null ? 'invalidTarget' : null;
  }

  /** The press: land when in the air, lift when landed. */
  initiate(power: string, target: PowerTarget): boolean {
    const { obj, world } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    const control = this.control() as JetControl;
    if (control.isFieldLanded()) {
      control.takeOff();
      this.setPerched(false);
      this.phase = IDLE;
    } else {
      const spot = legalLandingSpot(world, obj, obj.pos, this.cfg.searchRadius);
      if (spot === null || !control.landAt(spot)) return false;
      this.phase = LANDING;
      world.wake(obj, this);
    }
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered();
    return true;
  }

  private setPerched(on: boolean): void {
    this.obj.slots.weapons?.setBonusCondition(this.cfg.condition, on);
  }

  update(_ctx: UpdateContext): Sleep {
    if (gone(this.obj)) { this.reset(); return SLEEP_FOREVER; }
    const control = this.control();
    if (control === undefined) { this.reset(); return SLEEP_FOREVER; }
    if (this.phase === LANDING) {
      if (control.isFieldLanded()) { this.phase = PERCHED; this.setPerched(true); return 1; }
      if (!control.isFieldLanding()) { this.phase = IDLE; return SLEEP_FOREVER; } // the landing was lost
      return 1;
    }
    if (this.phase === PERCHED) {
      if (!control.isFieldLanded()) { this.reset(); return SLEEP_FOREVER; } // an order lifted it
      return 1;
    }
    return SLEEP_FOREVER;
  }

  private reset(): void {
    this.phase = IDLE;
    this.setPerched(false);
  }

  onDie(): void { this.reset(); }

  writeHash(h: HashWriter): void {
    if (this.phase === IDLE) return;
    h.u8(this.phase);
  }
}

export const perchFactory: ComponentFactory = {
  type: 'perch',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const perch = new Perch(moduleKey(obj, ctx, 'perch'), obj, config as PerchConfig, ctx.world);
    addSpecialPowerUpdate(obj, perch);
    return perch;
  },
};

export const perchFactories: readonly ComponentFactory[] = [perchFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The phase is its own state and is saved; the controller's landed state and the weapon condition are saved with their owners.
persistClasses(Perch);
