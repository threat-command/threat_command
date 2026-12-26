// Owner: WP-C (Milestone 6). death.fireWeapon (EA `FireWeaponWhenDeadBehavior`, FireWeaponWhenDeadBehavior.cpp:60-105; docs/components/death-fire-weapon.md):
// when the object dies and the module is active, a temporary weapon is fired once at the object's position. The module is an UpgradeMux: active
// from the start (`startsActive`) or once a trigger upgrade is owned; a conflicting upgrade on the object or its player silences it.

import type { DeathFireWeaponConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, SimObject, UpgradeModuleHandle } from '../contracts';
import { isDieApplicable } from '../combat/death/common';
import { neutralBonus } from '../combat/bonuses';
import { dealWeaponDamage } from '../combat/radiusDamage';
import { runFireOcl } from '../combat/detonation';
import type { CombatService } from '../combat/runtime';
import { moduleKey } from '../combat/slots';
import { upgradeMask } from '../core/upgradeMux';
import { hasStatus } from '../core/status';
import { withState } from '../persist/registry';

export interface DeathBlastHandle {
  /** The blast radius of the weapon this object fires when it dies (0 when the module has none): the ground a power's falling missile will strike. */
  reach(): number;
}
// persist: shell - filled by the factory, so a load's rebuilt object registers its own handle
const blasts = new WeakMap<SimObject, DeathBlastHandle>();
export function deathBlastOf(o: SimObject): DeathBlastHandle | undefined {
  return blasts.get(o);
}

export const deathFireWeaponFactory: ComponentFactory = {
  type: 'death.fireWeapon',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as Partial<DeathFireWeaponConfig>;
    const key = moduleKey(obj, ctx, 'death.fireWeapon');
    // a config without the mux fields is the unconverted `{}` of an older ruleset: inert
    if (cfg.deathWeapon === undefined || !Array.isArray(cfg.triggeredBy)) return { type: 'death.fireWeapon', key, writeHash: () => {} };
    const triggers = cfg.triggeredBy;
    const st = {
      active: cfg.startsActive === true,
    };
    // EA constructor: `giveSelfUpgrade()` when the module starts active. A module with triggers is driven by the kernel mux; one without is active or never.
    const handle: UpgradeModuleHandle | undefined = triggers.length === 0
      ? undefined
      : {
        triggeredBy: triggers,
        conflictsWith: cfg.conflictsWith ?? [],
        requiresAll: cfg.requiresAllTriggers === true,
        removes: cfg.removesUpgrades ?? [],
        executed: st.active,
        apply: (): void => { st.active = true; },
        reset: (): void => { st.active = false; },
      };
    blasts.set(obj, { reach: () => (ctx.world.services.combat as CombatService).runtime.data.weapon(cfg.deathWeapon as string)?.primaryRadius ?? 0 });
    return withState({
      type: 'death.fireWeapon',
      key,
      ...(handle === undefined ? {} : { upgrade: handle }),
      onDie(c: Ctx, info: DeathInfo): void {
        if (!st.active || !isDieApplicable(cfg as DeathFireWeaponConfig, c.self, info.damage)) return;
        if (hasStatus(c.self.status, 'underConstruction')) return;
        // an upgrade the module conflicts with, on the object or on its player, silences it
        const mask = upgradeMask(c.world, c.self);
        if ((cfg.conflictsWith ?? []).some((u) => mask.has(u))) return;
        const rt = (c.world.services.combat as CombatService).runtime;
        const weapon = rt.data.weapon(cfg.deathWeapon as string);
        if (weapon === undefined) return;
        const o = c.self;
        // EA `createAndFireTempWeapon`: one shot at the corpse's position, no bonuses
        dealWeaponDamage(c.world, {
          weapon, bonus: neutralBonus(), sourceId: o.id, sourcePlayer: o.owner, victimId: null, pos: { x: o.pos.x, y: o.pos.y, z: o.pos.z }, selfIds: [o.id],
        });
        runFireOcl(c.world, weapon, o);
      },
      writeHash(h: HashWriter): void {
        h.bool(st.active);
        if (handle !== undefined) h.bool(handle.executed);
      },
    }, st);
  },
};
