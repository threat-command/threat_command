// Owner: WP-A (Milestone 6b). `weaponBonus`: EA `WeaponBonusUpdate.cpp` (Frenzy: `Frenzy_InvisibleMarker_Level1..3`, 10, 20 and 30 s of `FRENZY_ONE`, `FRENZY_TWO`, `FRENZY_THREE`). The marker
// object, made by the Frenzy power's creation list, gives every living ally within `BonusRange` of it a temporary weapon-bonus condition when it wakes, and each occupant of such a
// container too, then sleeps `BonusDelay`. Docs: docs/components/weapon-bonus-update.md.
//
// The bonus lives on the target (`CombatWeaponsSlot.doTempWeaponBonus`, EA `TempWeaponBonusHelper`), so it outlasts the marker, which deletes itself a tick later.

import type { Component, ComponentFactory, ObjectId, SimObject, UpdateContext, World } from '../../contracts';
import { moduleKey, weaponsOf } from '../../combat/slots';
import { effectivelyDead } from '../../heal/wake';

interface WeaponBonusRuntime {
  requiredAffectKindOf: readonly string[];
  forbiddenAffectKindOf: readonly string[];
  bonusDurationTicks: number;
  bonusDelayTicks: number;
  bonusRange: number;
  bonusConditionType: string;
}

/** EA `isKindOfMulti(required, forbidden)`: every required kind, no forbidden one. */
export const kindsMatch = (o: SimObject, required: readonly string[], forbidden: readonly string[]): boolean =>
  required.every((k) => o.template.kinds.includes(k)) && !forbidden.some((k) => o.template.kinds.includes(k));

function giveBonus(world: World, o: SimObject, cfg: WeaponBonusRuntime): void {
  weaponsOf(o)?.doTempWeaponBonus(cfg.bonusConditionType, cfg.bonusDurationTicks);
  void world;
}

export const weaponBonusFactory: ComponentFactory = {
  type: 'weaponBonus',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as WeaponBonusRuntime;
    const world = ctx.world;
    return {
      type: 'weaponBonus',
      key: moduleKey(obj, ctx, 'weaponBonus'),
      update(c: UpdateContext) {
        void c;
        const found = world.services.partition.inRange(obj.pos, cfg.bonusRange, 'center2d', (o) => world.relationship(obj.owner, o.owner) === 'allies' && !effectivelyDead(o));
        for (const o of found) {
          if (kindsMatch(o, cfg.requiredAffectKindOf, cfg.forbiddenAffectKindOf)) giveBonus(world, o, cfg);
          const contain = o.slots.contain;
          if (contain !== undefined) {
            const ids: ObjectId[] = [...contain.passengers()];
            for (const id of ids) {
              const p = world.get(id);
              if (p !== undefined && kindsMatch(p, cfg.requiredAffectKindOf, cfg.forbiddenAffectKindOf)) giveBonus(world, p, cfg);
            }
          }
        }
        return cfg.bonusDelayTicks < 1 ? 1 : cfg.bonusDelayTicks; // UPDATE_SLEEP(m_bonusDelay)
      },
      writeHash() {},
    };
  },
};

export const weaponBonusFactories: readonly ComponentFactory[] = [weaponBonusFactory];
