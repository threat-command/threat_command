// Owner: WP-A. The upgrade modules (plan 6.9, docs/components/upgrades.md): the 13 module types that are not power or radar
// (`power/` has those two), `onCreate.grantUpgrade` and `death.removeUpgrade`. The mux decides WHEN a module fires
// (`core/upgradeMux.ts`, `upgrades/mux.ts`); each effect here is what EA's `upgradeImplementation` does.
// `parts/a.ts` imports `upgradeFactories` and `registerUpgrades`.

import { MODEL_CONDITIONS } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, SimObject, World } from '../contracts';
import { isDieApplicable } from '../combat/death/common';
import type { DieMuxConfig } from '../combat/death/common';
import { upgradeMask } from '../core/upgradeMux';
import { setCondition, hasStatus } from '../core/status';
import { upgradeFactory } from './mux';
import type { MuxConfig } from './mux';
import { withState } from '../persist/registry';

// ---- the simple flag setters ---------------------------------------------------------------------------------------------

/** `ArmorUpgrade`: flags the body so the armour-set chooser takes the `playerUpgrade` set. */
const armorSet = upgradeFactory<MuxConfig>('upgrade.armorSet', (obj) => ({
  apply: () => obj.slots.body?.setArmorSetCondition('playerUpgrade', true),
}));

/** `WeaponSetUpgrade`: the `playerUpgrade` weapon-set flag. */
const weaponSet = upgradeFactory<MuxConfig>('upgrade.weaponSet', (obj) => ({
  apply: () => obj.slots.weapons?.setWeaponSetCondition('playerUpgrade', true),
}));

/**
 * `WeaponBonusUpgrade`: the `playerUpgrade` weapon-bonus condition. A 2050 trait card may name its own condition (`condition`, a row of `gameData.weaponBonuses`) so that two cards can give
 * different percents of one field; absent (every Zero Hour object) it is `playerUpgrade` as before.
 */
interface WeaponBonusConfig extends MuxConfig { condition?: string }
const weaponBonus = upgradeFactory<WeaponBonusConfig>('upgrade.weaponBonus', (obj, cfg) => ({
  apply: () => obj.slots.weapons?.setBonusCondition(cfg.condition ?? 'playerUpgrade', true),
}));

/** `LocomotorSetUpgrade`: the AI switches to the upgraded locomotor set. */
const locomotorSet = upgradeFactory<MuxConfig>('upgrade.locomotorSet', (obj) => ({
  apply: () => obj.slots.locomotion?.setUpgraded(true),
}));

/** `ExperienceScalarUpgrade`: adds to the experience scalar. */
interface ExperienceScalarConfig extends MuxConfig { addXPScalar: number }
const experienceScalar = upgradeFactory<ExperienceScalarConfig>('upgrade.experienceScalar', (obj, cfg) => ({
  apply(): void {
    const xp = obj.slots.experience;
    if (xp !== undefined) xp.scalar += cfg.addXPScalar;
  },
}));

/** `MaxHealthUpgrade`: raises the body's maximum by `addMaxHealth`, with the configured change type. */
interface MaxHealthConfig extends MuxConfig { addMaxHealth: number; changeType: 'sameCurrent' | 'preserveRatio' | 'addCurrent' }
const maxHealth = upgradeFactory<MaxHealthConfig>('upgrade.maxHealth', (obj, cfg) => ({
  apply(): void {
    const body = obj.slots.body;
    if (body !== undefined) body.setMaxHealth(body.maxHealth + cfg.addMaxHealth, cfg.changeType ?? 'sameCurrent');
  },
}));

/**
 * `CommandSetUpgrade`: the new command set, or the alternate one when the `triggerAlt` upgrade is owned by the player or the
 * object (CommandSetUpgrade.cpp:96-130).
 */
interface CommandSetConfig extends MuxConfig { commandSet: string | null; commandSetAlt: string | null; triggerAlt: string | null }
const commandSet = upgradeFactory<CommandSetConfig>('upgrade.commandSet', (obj, cfg, world) => ({
  apply(): void {
    const alt = cfg.triggerAlt !== null && cfg.triggerAlt !== undefined && upgradeMask(world, obj).has(cfg.triggerAlt);
    obj.commandSet = alt ? (cfg.commandSetAlt ?? null) : (cfg.commandSet ?? null);
  },
  members: {
    /**
     * 2050 generals (docs/plans/2050-generals-build.md): a swap triggered by a general's upgrade follows the structure's owner. The mux fires a module once, for the owner of the moment, so a captured
     * Foundry would keep the previous owner's general bar. On a change of owner the new owner's mask decides: it holds the general, the structure takes this swap; it does not, and the structure still
     * wears this swap, it goes back to the template's own set. A headquarters' Firewall swap (step I turns its button into step II, hacking-roster B8) follows its owner the same way. Every other
     * command-set module (all of Zero Hour's, whose triggers are no general's and no firewall step) is left to the mux as it always was.
     */
    onOwnerChanged(_ctx: Ctx, _from: number, _to: number): void {
      if (!isGeneralSwap(world, cfg) && !isFirewallSwap(obj, cfg)) return;
      const mask = upgradeMask(world, obj);
      if (cfg.triggeredBy.some((u) => mask.has(u))) obj.commandSet = cfg.commandSet ?? null;
      else if (obj.commandSet === (cfg.commandSet ?? null)) obj.commandSet = obj.template.commandSet;
    },
  },
}));

/** True when one of the module's triggers is a general's upgrade (`FactionDef.generals`): absent from every Zero Hour ruleset, so this is false for all of its modules. */
function isGeneralSwap(world: World, cfg: CommandSetConfig): boolean {
  for (const faction of world.content.factions.values()) {
    for (const g of faction.generals ?? []) if (cfg.triggeredBy.includes(g.upgrade)) return true;
  }
  return false;
}

/** True when the module is the headquarters' Firewall swap: one of its triggers is a firewall step of the hack power on the same object (`power.hackPower` `firewallUpgrades`). Zero Hour has none. */
function isFirewallSwap(obj: { template: { components: readonly { type: string; config: unknown }[] } }, cfg: CommandSetConfig): boolean {
  return obj.template.components.some((c) => c.type === 'power.hackPower' && (c.config as { firewallUpgrades?: readonly string[] }).firewallUpgrades?.some((u) => cfg.triggeredBy.includes(u)) === true);
}

/** `ObjectCreationUpgrade`: runs the creation list at the object. */
interface SpawnUpgradeConfig extends MuxConfig { ocl: string | null }
const spawn = upgradeFactory<SpawnUpgradeConfig>('upgrade.spawn', (obj, cfg, world) => ({
  apply(): void {
    if (cfg.ocl === null || cfg.ocl === undefined) return;
    world.services.ocl.run(cfg.ocl, { source: obj, pos: { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z }, yaw: obj.yaw, owner: obj.owner });
  },
}));

/** `ModelConditionUpgrade`: sets a model-condition bit. */
interface ModelConditionConfig extends MuxConfig { conditionFlag: string }
const modelCondition = upgradeFactory<ModelConditionConfig>('upgrade.modelCondition', (obj, cfg) => ({
  apply(): void {
    if ((MODEL_CONDITIONS as readonly string[]).includes(cfg.conditionFlag)) setCondition(obj.conditions, cfg.conditionFlag, true);
  },
}));

/**
 * `UnpauseSpecialPowerUpgrade` (UnpauseSpecialPowerUpgrade.cpp): lifts one pause of the object's module for the named power (`pauseCountdown(FALSE)`), so a power that
 * `StartsPaused` begins to count down once the upgrade is owned. Milestone 6b phase 0 wired it to the kernel (`world.powers`).
 */
interface UnpausePowerConfig extends MuxConfig { specialPower: string | null }
const unpausePower = upgradeFactory<UnpausePowerConfig>('upgrade.unpausePower', (obj, cfg, world) => {
  const st = {
    unpaused: null as string | null,
  };
  return withState({
    apply(): void {
      st.unpaused = cfg.specialPower ?? null;
      if (st.unpaused === null) return;
      for (const slot of world.powers.slotsOf(obj)) if (slot.def.id === st.unpaused) slot.pause(false);
    },
    hash: (h) => h.str(st.unpaused ?? ''),
  }, st);
});

/** `PassengersFireUpgrade`: the container lets its passengers fire. */
const passengersFire = upgradeFactory<MuxConfig>('upgrade.passengersFire', (obj) => ({
  apply: () => obj.slots.contain?.setPassengersAllowedToFire?.(true),
}));

/** `GrantScienceUpgrade`: the owner gets the science. */
interface GrantScienceConfig extends MuxConfig { grantScience: string | null }
const grantScience = upgradeFactory<GrantScienceConfig>('upgrade.grantScience', (obj, cfg, world) => ({
  apply(): void {
    if (cfg.grantScience !== null && cfg.grantScience !== undefined) world.services.economy.addScience(obj.owner, cfg.grantScience);
  },
}));

/**
 * `SubObjectsUpgrade`: model parts to show or hide. The sim keeps the resulting visibility (hashed) so the client's visual state
 * can read it with `subObjectVisibility`; nothing in the sim depends on it.
 */
interface SubObjectsConfig extends MuxConfig { showSubObjects: string[]; hideSubObjects: string[] }
export interface SubObjectsHolder { subObjectVisibility: ReadonlyMap<string, boolean> }
const subObjects = upgradeFactory<SubObjectsConfig>('upgrade.subObjects', (_obj, cfg) => {
  const visibility = new Map<string, boolean>();
  const members: Partial<Component> & SubObjectsHolder = { subObjectVisibility: visibility };
  return {
    apply(): void {
      for (const name of cfg.showSubObjects ?? []) visibility.set(name, true);
      for (const name of cfg.hideSubObjects ?? []) visibility.set(name, false);
    },
    hash(h): void {
      const names = [...visibility.keys()].sort();
      h.u32(names.length);
      for (const n of names) {
        h.str(n);
        h.bool(visibility.get(n) === true);
      }
    },
    members,
  };
});

/** Show/hide overrides of a part name accumulated over the object's `upgrade.subObjects` modules, in module order (a later module wins). */
export function subObjectVisibility(obj: SimObject): ReadonlyMap<string, boolean> {
  const out = new Map<string, boolean>();
  for (const c of obj.components) {
    const held = (c as Partial<SubObjectsHolder>).subObjectVisibility;
    if (held !== undefined) for (const [name, shown] of held) out.set(name, shown);
  }
  return out;
}

// ---- onCreate.grantUpgrade (EA GrantUpgradeCreate.cpp) --------------------------------------------------------------------

interface GrantUpgradeConfig { upgradeToGrant: string; exemptStatus: readonly string[] }

function grantUpgrade(world: World, obj: SimObject, upgrade: string): void {
  if (world.content.upgrades.get(upgrade)?.type === 'player') world.services.economy.addPlayerUpgrade(obj.owner, upgrade);
  else world.giveObjectUpgrade(obj, upgrade);
}

const grantUpgradeFactory: ComponentFactory = {
  type: 'onCreate.grantUpgrade',
  phase: 'normal',
  status: 'ported',
  create(_obj, config, ctx): Component {
    const key = ctx.template.components.find((c) => c.type === 'onCreate.grantUpgrade')?.key ?? 'onCreate.grantUpgrade';
    const cfg = config as Partial<GrantUpgradeConfig>;
    if (typeof cfg.upgradeToGrant !== 'string') return { type: 'onCreate.grantUpgrade', key, writeHash: () => {} };
    const exempt = cfg.exemptStatus ?? [];
    return {
      type: 'onCreate.grantUpgrade',
      key,
      /** Granted at creation unless the object is exempt while under construction (and is) (GrantUpgradeCreate.cpp:79-110). */
      onCreate(c: Ctx): void {
        if (exempt.includes('underConstruction') && !hasStatus(c.self.status, 'underConstruction')) grantUpgrade(c.world, c.self, cfg.upgradeToGrant as string);
      },
      onBuildComplete(c: Ctx): void {
        grantUpgrade(c.world, c.self, cfg.upgradeToGrant as string);
      },
      writeHash: () => {},
    };
  },
};

// ---- death.removeUpgrade (EA UpgradeDie.cpp) ------------------------------------------------------------------------------

interface RemoveUpgradeConfig extends DieMuxConfig { upgradeName: string | null }

/** On death, takes the named upgrade off the object's producer so it can be bought again (the Overlord's rider). */
const removeUpgradeFactory: ComponentFactory = {
  type: 'death.removeUpgrade',
  phase: 'normal',
  status: 'ported',
  create(_obj, config, ctx): Component {
    const key = ctx.template.components.find((c) => c.type === 'death.removeUpgrade')?.key ?? 'death.removeUpgrade';
    const cfg = config as Partial<RemoveUpgradeConfig>;
    if (!('upgradeName' in cfg)) return { type: 'death.removeUpgrade', key, writeHash: () => {} };
    return {
      type: 'death.removeUpgrade',
      key,
      onDie(c: Ctx, info: DeathInfo): void {
        if (cfg.upgradeName === null || cfg.upgradeName === undefined || !isDieApplicable(cfg, c.self, info.damage)) return;
        const producer = c.self.producer === null ? undefined : c.world.get(c.self.producer);
        if (producer !== undefined && producer.upgrades.has(cfg.upgradeName)) c.world.removeObjectUpgrade(producer, cfg.upgradeName);
      },
      writeHash: (_h: HashWriter) => {},
    };
  },
};

export const upgradeFactories: readonly ComponentFactory[] = [
  armorSet, weaponSet, commandSet, maxHealth, locomotorSet, experienceScalar, weaponBonus, spawn, modelCondition, subObjects, unpausePower,
  passengersFire, grantScience, grantUpgradeFactory, removeUpgradeFactory,
];

/** Upgrades have no commands of their own: researching one is the `upgrade` command of `commands/`. */
export function registerUpgrades(_world: World): void {}
