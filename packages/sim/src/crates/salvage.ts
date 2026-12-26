// Owner: WP-A. Salvage crates (GLA milestone) in EA order: armour set, weapon set, a level, then money; chances drawn from the logic stream; emits `salvaged`.
// Engine type: `crate.salvage`. EA: SalvageCrateCollide (SalvageCrateCollide.cpp:62-236). Spec: docs/components/salvage.md. Plan: docs/plans/milestone-gla.md sections 3.2, 5.5.
//
// A salvage crate is a neutral crate that a GLA unit's kill drops (`death.dropCrate` with `KilledByType = SALVAGER`, `KillerScience = SCIENCE_GLA`: already ported) and a `salvager` collects:
//   1. ARMOUR   an `armorSalvager` that is not at `CRATE_UPGRADE_TWO`: no chance roll ("if you can get it, you get it"). The first pickup sets ARMORSET_CRATE_UPGRADE_ONE (and the model condition), the second
//               swaps it for TWO.
//   2. WEAPON   a `weaponSalvager` not at `CRATEUPGRADE_TWO`, when the weapon chance passes (a 100 % chance draws nothing): ONE then TWO, as above.
//   3. LEVEL    a trainable unit below heroic, when the level chance passes (25 %): one level.
//   4. MONEY    otherwise: a draw between `MinMoney` and `MaxMoney` (the money chance is never tested; EA "just assumes" it), deposited for the collector's player.
// The common `CrateCollide` validity (`isValidToExecute`) is the M5 crate collide's; `SalvageCrateCollide` adds the `salvager` kind.

import type { CrateSalvageConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, SimObject } from '../contracts';
import { experienceOf, moduleKey } from '../combat/slots';
import { hasStatus, setCondition } from '../core/status';
import { raisedLevel, isValidCollector } from './collide';

/** `CrateSalvageConfig` after `convertUnits`: the chances are fractions (`*Percent` -> `*Fraction`, 1 = always). */
type SalvageRuntime = Omit<CrateSalvageConfig, 'weaponChancePercent' | 'levelChancePercent' | 'moneyChancePercent'> & {
  weaponChanceFraction: number;
  levelChanceFraction: number;
  moneyChanceFraction: number;
};

/** EA `testWeaponChance` / `testLevelChance`: "don't waste a random number for a 100%". */
function chancePasses(ctx: Ctx, chance: number): boolean {
  if (chance === 1) return true;
  return ctx.world.rng.real(0, 1) < chance;
}

/** What a pickup gave, for the `salvaged` event. */
export type SalvageKind = 'armor' | 'weapon' | 'level' | 'money';

function eligibleForArmor(other: SimObject): boolean {
  return other.template.kinds.includes('armorSalvager') && other.slots.body?.hasArmorSetCondition?.('crateUpgradeTwo') !== true;
}
function eligibleForWeapon(other: SimObject): boolean {
  return other.template.kinds.includes('weaponSalvager') && other.slots.weapons?.hasWeaponSetCondition?.('crateUpgradeTwo') !== true;
}
function eligibleForLevel(other: SimObject): boolean {
  const xp = experienceOf(other);
  return xp !== undefined && xp.trainable && xp.level !== 'heroic';
}

/** EA `doArmorSet`: ONE then TWO, flag and model condition together. */
function doArmorSet(other: SimObject): void {
  const body = other.slots.body;
  if (body?.hasArmorSetCondition?.('crateUpgradeOne') === true) {
    body.setArmorSetCondition('crateUpgradeOne', false);
    body.setArmorSetCondition('crateUpgradeTwo', true);
    setCondition(other.conditions, 'armorsetCrateupgradeOne', false);
    setCondition(other.conditions, 'armorsetCrateupgradeTwo');
  } else {
    body?.setArmorSetCondition('crateUpgradeOne', true);
    setCondition(other.conditions, 'armorsetCrateupgradeOne');
  }
}

/** EA `doWeaponSet` (+ `Object::setWeaponSetFlag`'s model condition): ONE then TWO. */
function doWeaponSet(other: SimObject): void {
  const weapons = other.slots.weapons;
  if (weapons?.hasWeaponSetCondition?.('crateUpgradeOne') === true) {
    weapons.setWeaponSetCondition('crateUpgradeOne', false);
    weapons.setWeaponSetCondition('crateUpgradeTwo', true);
    setCondition(other.conditions, 'weaponsetCrateupgradeOne', false);
    setCondition(other.conditions, 'weaponsetCrateupgradeTwo');
  } else {
    weapons?.setWeaponSetCondition('crateUpgradeOne', true);
    setCondition(other.conditions, 'weaponsetCrateupgradeOne');
  }
}

/**
 * EA `SalvageCrateCollide::executeCrateBehavior`. Returns what was given (the module has no failure: money is the fallback).
 * Exported for the unit tests, which drive it with a crate config and a collector.
 */
export function executeSalvage(ctx: Ctx, cfg: SalvageRuntime, other: SimObject): { kind: SalvageKind; amount: number } {
  if (eligibleForArmor(other)) {
    doArmorSet(other);
    return { kind: 'armor', amount: 0 };
  }
  if (eligibleForWeapon(other) && chancePasses(ctx, cfg.weaponChanceFraction)) {
    doWeaponSet(other);
    return { kind: 'weapon', amount: 0 };
  }
  if (eligibleForLevel(other) && chancePasses(ctx, cfg.levelChanceFraction)) {
    const xp = experienceOf(other);
    if (xp !== undefined) xp.setLevel(raisedLevel(xp.level, 1));
    return { kind: 'level', amount: 0 };
  }
  // doMoney: "Random value doesn't like to get a constant range"
  const money = cfg.minMoney !== cfg.maxMoney ? ctx.world.rng.int(cfg.minMoney, cfg.maxMoney) : cfg.minMoney;
  if (money > 0) ctx.world.services.economy.deposit(other.owner, money, 'crate');
  return { kind: 'money', amount: money > 0 ? money : 0 };
}

const salvageFactory: ComponentFactory = {
  type: 'crate.salvage',
  phase: 'normal',
  status: 'ported',
  create(obj, config, cctx): Component {
    const cfg = config as SalvageRuntime;
    return {
      type: 'crate.salvage',
      key: moduleKey(obj, cctx, 'crate.salvage'),
      onCollide(ctx: Ctx, other: SimObject): void {
        const crate = ctx.self;
        if (hasStatus(crate.status, 'destroyed')) return;
        if (!isValidCollector(ctx, cfg, crate, other)) return;
        if (!other.template.kinds.includes('salvager')) return; // "Only salvage units can pick up a Salvage crate"
        const given = executeSalvage(ctx, cfg, other);
        ctx.world.emit({ type: 'salvaged', crate: crate.id, by: other.id, kind: given.kind, amount: given.amount });
        ctx.world.emit({ type: 'crateCollected', crate: crate.id, by: other.id, kind: 'salvage' });
        ctx.world.destroy(crate.id);
      },
      writeHash(_h: HashWriter): void {},
    };
  },
};

export const salvageFactories: readonly ComponentFactory[] = [salvageFactory];
