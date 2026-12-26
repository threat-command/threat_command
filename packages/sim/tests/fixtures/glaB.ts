// WP-B's extension of `fixture:gla` (GLA milestone): containers, riders and transports. `extendWithB(ruleset)` only ADDS (it never edits an earlier template); `glaEngine.ts` applies it. Literal values
// chosen by hand, never read from Zero Hour data; each synthetic scenario derives its numbers from them (the descriptions in scripts/make-gla-b-scenarios.mjs state the arithmetic).
// Ids start `fxgb.` so they sort AFTER every `fxg.` template: the compiled template indices (hashed per object) of the phase 0 fixture, and of every scenario recorded on it, do not move.
//
//   fxgb.Tunnel        a `container.tunnel` with one exit path (start 40 / end 60 in front of it), 150 ticks to full heal (TimeForFullHeal 5,000 ms)
//   fxgb.Rebel         a 100 HP rifleman that takes one transport slot (fxg.Rebel takes none: it is for the tunnels); fxgb.Terrorist the same
//   fxgb.Wounded       a 100 HP Rebel that starts at 1 HP (the tunnel's heal, a single tunnel: max/150 per tick)
//   fxgb.Kell          a 100 HP hero infantry (the bike's second rider); fxgb.Gunner a Rebel whose rifle doubles under the `playerUpgrade` bonus
//   fxgb.Bike          a `container.riderChange` Combat Bike: Rebel (RIDER2, sniper-less rifle set), Kell (RIDER3, his command set) and Terrorist (RIDER5, SET_SLUGGISH); scuttle 45 ticks (1,500 ms)
//   fxgb.Bus           a `container.transport` + `body.undead` (400 / 650 HP) + `slowDeath.battleBus`; `fxgb.BonusBus` is the same with WeaponBonusPassedToPassengers
//   fxgb.Smasher       a tank whose one shot is 500 (a first-life killer: 400 HP bus, 500 raw)
//   fxgb.Nexus         a continuous-spawn nexus (5 at once, 10 in all), `fxgb.Member` its mob member (reclaimable orphans, for scenarios that place the members)
//   fxgb.ToxinTruck    fires `fxgb.ToxinSpray` (a 3-tick shot) from its SECONDARY slot; after 4 shots a puddle (`fxgb.PoisonField`) appears, 10 s of life per second fired
//   fxgb.Victim        a 400 HP vehicle with no weapon (the target of a snipe and of the spray)

import type { RulesetInput } from '../../src';
import { mobMemberConfig, riderChangeConfig, spawnAfterCooldownConfig, transportV5Config, tunnelConfig, undeadConfig, battleBusConfig } from './gla';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const p3 = (x: number, y: number, z = 0) => ({ x, y, z });
const body = (type: 'body.active' | 'body.structure' | 'body.undead', hp: number, extra: Record<string, unknown> = {}, initial = hp) => ({
  key: 'body', type, config: { maxHealth: hp, initialHealth: initial, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0, ...extra },
});
const die = { key: 'die', type: 'death.destroy', config: {} };
const mux = (triggeredBy: string[] = [], conflictsWith: string[] = []) => ({ triggeredBy, conflictsWith, removesUpgrades: [], requiresAllTriggers: false });
const aiCommon = { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };
const ai = { key: 'ai', type: 'ai.basic', config: aiCommon };
const physics = (mass = 1) => ({ key: 'physics', type: 'physics', config: { mass } });
const oneSet = (weapon: string | null, extra: { conditions?: string[]; slot?: string } = {}) => ({
  key: '', conditions: extra.conditions ?? [], weapons: weapon === null ? [] : [{ slot: extra.slot ?? 'primary', ref: weapon }],
});

const structure = (id: string, hp: number, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 30 },
  vision: { range: 200 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  buildCompletion: 'placedByPlayer',
  ...extra,
  kinds: ['selectable', 'structure', 'immobile', ...(extra.kinds ?? [])],
  components: [body('body.structure', hp), ...(extra.components ?? []), die],
});

const mobile = (id: string, hp: number, loco: string, extra: Partial<Obj> & { initialHealth?: number; mass?: number; bodyType?: 'body.active' | 'body.undead'; bodyExtra?: Record<string, unknown>; noDie?: boolean }): Obj => {
  const { initialHealth, mass, bodyType, bodyExtra, noDie, ...rest } = extra;
  return {
    id,
    geometry: { shape: 'sphere', majorRadius: 6, minorRadius: 6, height: 8 },
    vision: { range: 150 },
    armorSets: [{ key: '', conditions: [], armor: ARMOR }],
    locomotorSets: [{ set: 'normal', refs: [loco] }],
    ...rest,
    kinds: ['selectable', ...(rest.kinds ?? ['vehicle'])],
    components: [body(bodyType ?? 'body.active', hp, bodyExtra ?? {}, initialHealth ?? hp), ...(rest.components ?? []), physics(mass ?? 1), ...(noDie === true ? [] : [die])],
  };
};

const infantry = (id: string, hp: number, extra: Partial<Obj> & { initialHealth?: number }): Obj =>
  mobile(id, hp, 'fx.LegsLoco', { kinds: ['infantry', 'canAttack'], weaponSets: [oneSet('fx.RifleGun')], components: [ai], transportSlots: 1, ...extra });

const ocl = (id: string, object: string) => ({
  id,
  steps: [{
    kind: 'createObject', objects: [object], count: 1, disposition: ['likeExisting'], dispositionIntensity: 0, offset: p3(0, 0), minHealthPercent: 100, maxHealthPercent: 100,
    minLifetimeMs: 0, maxLifetimeMs: 0, containInsideSourceObject: false, inheritsVeterancy: false, skipIfSignificantlyAirborne: false, requiresLivePlayer: false, preserveLayer: true,
    invulnerableTimeMs: 0, spreadFormation: false,
  }],
});

/** The Combat Bike's rider rows: the base fixture's `riderChangeConfig` with a Kell row (RIDER3, his command set) and the others' command sets. */
export const bikeConfig = {
  ...riderChangeConfig,
  riders: [
    { index: 2, template: 'fxgb.Rebel', modelCondition: 'rider2', weaponSetFlag: 'weaponRider2', status: 'rider2', commandSet: 'fxgb.BikeRebelSet', locomotorSet: 'normal' },
    { index: 3, template: 'fxgb.Kell', modelCondition: 'rider3', weaponSetFlag: 'weaponRider3', status: 'rider3', commandSet: 'fxgb.BikeKellSet', locomotorSet: 'normal' },
    { index: 5, template: 'fxgb.Terrorist', modelCondition: 'rider5', weaponSetFlag: 'weaponRider5', status: 'rider5', commandSet: null, locomotorSet: 'sluggish' },
  ],
};

/** The Battle Bus: the P0 fixture's configs with a 1,000 ms (30 tick) destruction delay and no variance, a 1,000 ms empty-hulk delay, and passengers that fire. */
const busTransport = (over: Record<string, unknown> = {}) => ({ ...transportV5Config, containMax: 5, allowInsideKindOf: ['infantry'], passengersAllowedToFire: true, initialPayload: null, ...over });
const busDeath = { ...battleBusConfig, destructionDelayMs: 1000, destructionDelayVarianceMs: 0, throwForce: 100, percentDamageToPassengers: 50, emptyHulkDestructionDelayMs: 1000 };

export function extendWithB(r: RulesetInput): RulesetInput {
  const chassis = (id: string, hp: number, weapon: string | null, extra: Partial<Obj> = {}): Obj =>
    mobile(id, hp, 'fx.TreadLoco', { kinds: ['vehicle', 'canAttack'], weaponSets: [oneSet(weapon)], components: [ai], ...extra });
  const objects: Obj[] = [
    // ── tunnels ──
    structure('fxgb.Tunnel', 300, {
      geometry: { shape: 'box', majorRadius: 15, minorRadius: 15, height: 10 },
      components: [{
        key: 'tunnel', type: 'container.tunnel',
        config: { ...tunnelConfig, numberOfExitPaths: 1, exitPaths: [{ start: p3(40, 0), end: p3(60, 0) }] },
      }],
    }),
    infantry('fxgb.Rebel', 100, {}),
    infantry('fxgb.Terrorist', 100, {}),
    infantry('fxgb.Wounded', 100, { initialHealth: 1 }),
    infantry('fxgb.Kell', 100, { kinds: ['infantry', 'canAttack', 'hero'] }),
    infantry('fxgb.Gunner', 100, { weaponSets: [oneSet('fxgb.BonusRifle')] }),
    // ── the Combat Bike ──
    mobile('fxgb.Bike', 120, 'fxgb.WheelsLoco', {
      kinds: ['vehicle', 'canAttack'],
      commandSet: 'fxgb.BikeEmptySet',
      locomotorSets: [{ set: 'normal', refs: ['fxgb.WheelsLoco'] }, { set: 'sluggish', refs: ['fxgb.SluggishLoco'] }],
      weaponSets: [oneSet(null), oneSet('fxgb.BikeGun', { conditions: ['weaponRider2'] }), oneSet('fxg.SnipeGun', { conditions: ['weaponRider3'] })],
      components: [ai, { key: 'ride', type: 'container.riderChange', config: { ...bikeConfig, initialPayload: { object: 'fxgb.Rebel', count: 1 } } }],
    }),
    // ── the Battle Bus ──
    ...(['fxgb.Bus', 'fxgb.BonusBus'] as const).map((id) => mobile(id, 400, 'fx.TreadLoco', {
      kinds: ['vehicle', 'canAttack'],
      bodyType: 'body.undead',
      noDie: true, // the bus dies through its slow death (a `death.destroy` would remove it at once)
      bodyExtra: { secondLifeMaxHealth: undeadConfig.secondLifeMaxHealth },
      mass: 100,
      armorSets: [{ key: '', conditions: [], armor: ARMOR }, { key: 'secondLife', conditions: ['secondLife'], armor: 'fxgb.BusSecondArmor' }],
      weaponSets: [oneSet('fxgb.BusHolderGun')], // a gun that only targets aircraft: the sim keeps an object's weapon-bonus conditions in its weapons, so a bus that passes them on needs one
      components: [
        ai,
        { key: 'ride', type: 'container.transport', config: busTransport(id === 'fxgb.BonusBus' ? { weaponBonusPassedToPassengers: true } : {}) },
        { key: 'busdie', type: 'slowDeath.battleBus', config: busDeath },
        { key: 'u.bonus', type: 'upgrade.weaponBonus', config: mux(['fxgb.UpgradeBusBonus']) },
      ],
    })),
    // never picks a target itself: a scenario times its shots by the order
    chassis('fxgb.Smasher', 400, 'fxgb.SmasherGun', { components: [{ key: 'ai', type: 'ai.basic', config: { ...aiCommon, autoAcquire: { ...aiCommon.autoAcquire, whenIdle: false } } }] }),
    chassis('fxgb.Victim', 400, null),
    // ── the mob ──
    mobile('fxgb.Nexus', 600, 'fx.LegsLoco', {
      kinds: ['infantry', 'selectable', 'canAttack'],
      weaponSets: [oneSet('fxgb.MobGun')],
      components: [
        ai,
        {
          key: 'spawn', type: 'spawn',
          config: {
            slavesHaveFreeWill: true, spawnedRequireSpawner: true, spawnNumber: 10, spawnReplaceDelayMs: 30000, spawnTemplates: ['fxgb.Member'], oneShot: false, canReclaimOrphans: true,
            aggregateHealth: true, exitByBudding: false, initialBurst: 5,
          },
        },
        { key: 'exit', type: 'productionExit.queue', config: { unitCreatePoint: p3(20, 0), naturalRallyPoint: p3(40, 0), exitDelayMs: 300, initialBurst: 5, allowAirborneCreation: false } },
      ],
    }),
    infantry('fxgb.Member', 60, { weaponSets: [oneSet('fxgb.MobGun')], components: [ai, { key: 'mob', type: 'mobMemberSlaved', config: mobMemberConfig }] }),
    // ── the Toxin Truck ──
    chassis('fxgb.ToxinTruck', 120, null, {
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'secondary', ref: 'fxgb.ToxinSpray' }] }],
      components: [ai, { key: 'puddle', type: 'spawnAfterCooldown', config: { ...spawnAfterCooldownConfig, ...mux([], ['fxgb.UpgradeBeta']), ocl: 'fxgb.OclPoison' } }],
    }),
    {
      id: 'fxgb.PoisonField', kinds: ['debris'], geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 },
      components: [{ key: 'body', type: 'body.inactive', config: { maxHealth: 1, initialHealth: 1, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } }, { key: 'life', type: 'lifetime', config: { minLifetimeMs: 10000, maxLifetimeMs: 10000 } }, die],
    },
  ];
  return {
    ...r,
    objects: [...(r.objects ?? []), ...objects],
    weapons: [
      ...(r.weapons ?? []),
      { id: 'fxgb.BikeGun', damage: { primary: 6, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'smallArms', deathType: 'normal' }, range: 100, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 500, max: 500 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      { id: 'fxgb.BusHolderGun', damage: { primary: 1, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'smallArms', deathType: 'normal' }, range: 100, minRange: 0, projectile: null, projectileSpeed: 400, delayBetweenShotsMs: { min: 500, max: 500 }, clipSize: 0, clipReloadMs: 0, targets: ['airborneVehicle'], bonuses: [] },
      { id: 'fxgb.SmasherGun', damage: { primary: 500, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' }, range: 150, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      { id: 'fxgb.ToxinSpray', damage: { primary: 1, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'smallArms', deathType: 'normal' }, range: 100, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 100, max: 100 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      { id: 'fxgb.MobGun', damage: { primary: 3, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'smallArms', deathType: 'normal' }, range: 100, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 500, max: 500 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      // the Rebel's rifle with a `playerUpgrade` bonus: a bus that passes its bonus on doubles it (plan: WeaponBonusPassedToPassengers)
      { id: 'fxgb.BonusRifle', damage: { primary: 5, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'smallArms', deathType: 'normal' }, range: 100, minRange: 0, projectile: null, projectileSpeed: 400, delayBetweenShotsMs: { min: 500, max: 500 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [{ condition: 'playerUpgrade', field: 'damage', percent: 200 }] },
    ],
    armors: [...(r.armors ?? []), { id: 'fxgb.BusSecondArmor', damagePercent: { armorPiercing: 50, smallArms: 50, normal: 50, unresistable: 100 } }],
    locomotors: [
      ...(r.locomotors ?? []),
      { id: 'fxgb.WheelsLoco', surfaces: ['ground'], speed: 90, acceleration: 600, braking: 900, turnRateDegPerSec: 360, appearance: 'treads', zAxis: 'noZMotiveForce' },
      { id: 'fxgb.SluggishLoco', surfaces: ['ground'], speed: 15, acceleration: 600, braking: 900, turnRateDegPerSec: 360, appearance: 'treads', zAxis: 'noZMotiveForce' },
    ],
    upgrades: [
      ...(r.upgrades ?? []),
      { id: 'fxgb.UpgradeBusBonus', type: 'object', cost: { money: 0, buildTimeSec: 1 } },
      { id: 'fxgb.UpgradeBeta', type: 'object', cost: { money: 0, buildTimeSec: 1 } },
    ],
    commandSets: [
      ...(r.commandSets ?? []),
      { id: 'fxgb.BikeEmptySet', slots: [{ slot: 14, command: 'fx.CmdSell' }] },
      { id: 'fxgb.BikeRebelSet', slots: [{ slot: 1, command: 'fx.CmdRally' }] },
      { id: 'fxgb.BikeKellSet', slots: [{ slot: 2, command: 'fx.CmdRally' }] },
    ],
    objectCreationLists: [...(r.objectCreationLists ?? []), ocl('fxgb.OclPoison', 'fxgb.PoisonField')],
  };
}
