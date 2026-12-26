// A free weapon-set toggle (the Thresher's flak mode): one press selects the alternate weapon set, the next returns to the standard one.
import type { WeaponModeConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, ObjectView, SimObject, World } from '../contracts';
import { moduleKey, weaponsOf } from './slots';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';

class WeaponMode implements Component, SpecialPowerUpdate {
  readonly type = 'weaponMode';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: WeaponModeConfig, private readonly world: World) {}

  serves(power: string): boolean { return power === this.cfg.specialPower; }

  // The weapon-set flag is already saved and hashed by the weapons component. No second copy of the mode state.
  active(): boolean { return this.obj.slots.weapons?.hasWeaponSetCondition?.(this.cfg.weaponSetCondition) === true; }

  verdict(): CommandRejectReason | null {
    const { obj } = this;
    return obj.containedBy !== null || hasStatus(obj.status, 'underConstruction') || hasStatus(obj.status, 'dying') || hasStatus(obj.status, 'destroyed') ? 'sourceDisabled' : null;
  }

  initiate(power: string): boolean {
    if (this.verdict() !== null) return false;
    const weapons = weaponsOf(this.obj);
    if (weapons === undefined) return false;
    weapons.setWeaponSetCondition(this.cfg.weaponSetCondition, !this.active(), true); // a gun in the same slot keeps its shot timer across the switch
    this.world.powers.slotsOf(this.obj).find((slot) => slot.def.id === power)?.markTriggered();
    return true;
  }

  writeHash(): void {} // The weapons component hashes the flag and the gun state.
}

export function weaponModeOf(o: SimObject | ObjectView): WeaponMode | undefined {
  for (const c of o.components) if (c instanceof WeaponMode) return c;
  return undefined;
}

export const weaponModeFactory: ComponentFactory = {
  type: 'weaponMode', phase: 'normal', status: 'ported',
  create(obj, config, ctx): Component {
    const mode = new WeaponMode(moduleKey(obj, ctx, 'weaponMode'), obj, config as WeaponModeConfig, ctx.world);
    addSpecialPowerUpdate(obj, mode);
    return mode;
  },
};

persistClasses(WeaponMode);
