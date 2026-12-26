// An optional power-funded weapon set. The economy sheds it before publishing the new grid state.
import type { PoweredWeaponModeConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, ObjectView, PlayerIndex, SimObject, World } from '../contracts';
import { moduleKey, weaponsOf } from '../combat/slots';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';

class PoweredWeaponMode implements Component, SpecialPowerUpdate {
  readonly type = 'poweredWeaponMode';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: PoweredWeaponModeConfig, private readonly world: World) {}

  serves(power: string): boolean { return power === this.cfg.specialPower; }

  // The weapon-set flag is already saved and hashed by the weapons component. No second copy of the mode state.
  active(): boolean { return this.obj.slots.weapons?.hasWeaponSetCondition?.(this.cfg.weaponSetCondition) === true; }

  verdict(): CommandRejectReason | null {
    const { obj, world } = this;
    if (obj.containedBy !== null || hasStatus(obj.status, 'underConstruction') || hasStatus(obj.status, 'dying') || hasStatus(obj.status, 'destroyed')) return 'sourceDisabled';
    if (this.active()) return null; // Turning it off never requires spare power.
    const p = world.players[obj.owner];
    if (p === undefined || world.content.factions.get(p.faction)?.brownoutTiers === undefined) return 'underpowered';
    return !p.brownOut && p.energyProduction - p.energyConsumption >= this.cfg.extraDraw ? null : 'underpowered';
  }

  initiate(power: string): boolean {
    if (this.verdict() !== null) return false; // Recheck for sequential orders, including a multi-unit press.
    const weapons = weaponsOf(this.obj);
    if (weapons === undefined) return false;
    const on = !this.active();
    weapons.setWeaponSetCondition(this.cfg.weaponSetCondition, on, true);
    this.world.services.economy.upkeep(this.obj.owner, this.cfg.extraDraw, on); // Flat surcharge; Lean Draw halves base upkeep only.
    this.world.powers.slotsOf(this.obj).find((slot) => slot.def.id === power)?.markTriggered();
    return true;
  }

  /** Restores the weapon, returning the demand the caller must remove. Safe to call again after a shed, death or change of owner. */
  shed(): number {
    if (!this.active()) return 0;
    weaponsOf(this.obj)?.setWeaponSetCondition(this.cfg.weaponSetCondition, false, true);
    return this.cfg.extraDraw;
  }

  releaseEconomy(): void {
    const draw = this.shed();
    if (draw > 0) this.world.services.economy.upkeep(this.obj.owner, draw, false);
  }

  onDie(): void { this.releaseEconomy(); }

  writeHash(): void {} // The weapons component hashes the active flag and the rifle state.
}

export function poweredWeaponModeOf(o: SimObject | ObjectView): PoweredWeaponMode | undefined {
  for (const c of o.components) if (c instanceof PoweredWeaponMode) return c;
  return undefined;
}

/** A grid that falls short sheds every active discretionary mode before computing its final deficit. */
export function shedPoweredWeaponModes(world: World, owner: PlayerIndex): number {
  let shed = 0;
  for (const o of world.objectsOf(owner)) shed += poweredWeaponModeOf(o)?.shed() ?? 0;
  return shed;
}

export const poweredWeaponModeFactory: ComponentFactory = {
  type: 'poweredWeaponMode', phase: 'normal', status: 'ported',
  create(obj, config, ctx): Component {
    const mode = new PoweredWeaponMode(moduleKey(obj, ctx, 'poweredWeaponMode'), obj, config as PoweredWeaponModeConfig, ctx.world);
    addSpecialPowerUpdate(obj, mode);
    return mode;
  },
};

persistClasses(PoweredWeaponMode);
