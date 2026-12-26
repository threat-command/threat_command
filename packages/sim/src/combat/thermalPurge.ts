// Thermal Purge is a no-target power. It spends the caster's heat as one blast, not a shot: it cannot add heat or retrigger the ordinary weapon.
import type { ThermalPurgeConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, PowerTarget, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { neutralBonus } from './bonuses';
import { emitWeaponDetonated } from './detonation';
import { heatOf } from './heat';
import { dealWeaponDamage } from './radiusDamage';
import { moduleKey } from './slots';

class ThermalPurge implements Component, SpecialPowerUpdate {
  readonly type = 'power.thermalPurge';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: ThermalPurgeConfig, private readonly world: World) {}

  onCreate(): void {
    this.world.powers.register(this.obj, this.cfg.specialPower, { initiate: (target) => this.initiate(this.cfg.specialPower, target) });
  }

  serves(power: string): boolean { return power === this.cfg.specialPower; }

  targetVerdict(_power: string, target: PowerTarget): 'invalidTarget' | null {
    const o = this.obj;
    if (target.obj !== undefined || target.pos !== undefined || o.containedBy !== null
      || hasStatus(o.status, 'underConstruction') || hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying')
      || (heatOf(o)?.heat ?? 0) <= 0) return 'invalidTarget';
    return null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { obj, world, cfg } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    const heat = heatOf(obj);
    const weapon = world.content.weapons?.get(cfg.weapon);
    if (heat === undefined || weapon === undefined) return false;
    const bonus = { ...neutralBonus(), damage: heat.heat };
    heat.setHeat(0);
    dealWeaponDamage(world, { weapon, bonus, sourceId: obj.id, sourcePlayer: obj.owner, victimId: null, pos: obj.pos, selfIds: [obj.id] });
    emitWeaponDetonated(world, weapon.id, obj.id, obj.pos);
    return true;
  }

  // The power kernel owns the timer; HeatBody owns the heat. The ability itself has no mutable state.
  writeHash(_h: HashWriter): void {}
}

export const thermalPurgeFactory: ComponentFactory = {
  type: 'power.thermalPurge', phase: 'normal', status: 'ported',
  create(obj, config, ctx): Component {
    const purge = new ThermalPurge(moduleKey(obj, ctx, 'power.thermalPurge'), obj, config as ThermalPurgeConfig, ctx.world);
    addSpecialPowerUpdate(obj, purge);
    return purge;
  },
};

persistClasses(ThermalPurge);
