// Component config shapes of the 2050 game (docs/plans/2050-originality.md section 15), additive to gen.rules/6. Zero Hour content never names these types.
//
// `powerUpkeep` (docs/components/power-upkeep.md): a living object adds `draw` to its owner's power demand; a negative draw adds to the supply instead (the Null Directive's Herald).
// The sim registers the factory only for content that configures the type, so a ruleset without it keeps its world hashes.
//
// `lattice` (docs/components/lattice.md): the Sentinel's Lattice Protocol, damage shared among the owner's online Sentinels within `range` while the owner holds `requiresUpgrade`.
// `heraldField` (docs/components/power-upkeep.md, "The Herald's field"): units of the owner within `range` of the object keep full fire rate in a tier-2 brown-out; the field is re-read every `scanTicks`.
// `coverShield` (docs/components/cover-shield.md): the Phalanx's shield, a direct shot at a friend within `radius` behind it is taken by the Phalanx when the shooter is inside its front `arcDegrees`.
// `power.blackout` (docs/components/blackout.md): the Null Directive's superweapon, enemy power off everywhere for `seconds`, and every enemy object in `categories` off with it.
// `jetPack` (docs/components/jet-pack.md): the Nomad's rocket pack, a lift, a straight cruise at `cruiseHeight`, a descent and a landing search at the target of the special power `specialPower`.
// `heat` (docs/components/heat.md): Kiln's signature rule. Every shot adds heat, heat cools while the object is quiet, hotter fire hits harder, and an object at its cap burns itself and the owner's heat objects near it.
// `wreck`, `wreckOnDeath`, `scrapGather`, `scrapKits` (docs/components/scrap.md): Fray's signature rule. A destroyed vehicle or structure leaves a wreck that blocks movement and holds scrap, a Tinker collects the scrap, and scrap buys kits.
// `tap` (docs/components/tap.md): the hackers' field role. A hacker enters an enemy structure and stays; the Tap's effect is Argent's shell, Kiln's siphon, Fray's disable or the Null Directive's power theft.
// `aura` (docs/components/mesh.md): Argent's Mesh. A joined node gives its owner's units near it a weapon condition; a node joins only within `reach` of the owner's anchor object.
// `ai.flyingHarvester` (docs/components/flying-harvester.md): the Argent Ferry's supply AI. The supply truck machine on a hovering aircraft, with the Logistics AI boost; it carries no passengers and drops no ropes. Its config is the supply-truck config plus the boost.
// All of them are registered by the sim only for content that configures them.
//
// Pure: type-only imports.

import type { ComponentConfigValidation, Desc } from './simComponents.ts';
import { validateWithDescriptor } from './simComponents.ts';
import { STATUS_NAMES } from './simConditions.ts';
import { COMPONENT_CONFIG_DESCRIPTORS_V2, extend, mux } from './simComponentsV2.ts';
import type { UpgradeMuxConfig } from './simComponentsV2.ts';

export const SIM_COMPONENT_TYPES_U2050 = ['powerUpkeep', 'lattice', 'heraldField', 'coverShield', 'power.blackout', 'jetPack', 'heat', 'wreck', 'wreckOnDeath', 'scrapGather', 'scrapKits', 'aura', 'tap', 'scorchField', 'wreckTow', 'scrapSweep', 'wreckCover', 'ai.flyingHarvester', 'eatWreck', 'pierce', 'chain', 'brace', 'plow', 'shield', 'overwatch', 'blink', 'override', 'recall', 'projector', 'perch', 'meshReload', 'lineRun', 'loiter', 'exchange', 'crushBlade', 'holdToClaim', 'upgrade.baseShield', 'shieldBreaker', 'tether', 'ramCharge', 'unpack', 'pack', 'flashover', 'silence', 'garrisonSurvive', 'latch', 'launchPassenger', 'resurrect', 'power.lineSpawn', 'bore', 'contagion', 'slowField', 'power.dropSite', 'power.recallUnits', 'visionHook', 'power.heatSet', 'power.thermalPurge', 'chargeRider', 'power.scrapRepair', 'ghost', 'power.nullCard', 'hardLight', 'escortLaser', 'interceptorDefense', 'aaPointDefense', 'dropCover', 'upgrade.ablativeLayer', 'domeShield', 'power.strikeCorridor', 'strikeRun', 'power.totalNetwork', 'power.standFast', 'standFast', 'objective', 'strikeSight', 'poweredWeaponMode', 'weaponMode', 'crowd', 'infantryPass', 'frontShield', 'drillFeed', 'auditMark', 'heatDraw', 'kilnFire', 'upgrade.speed', 'unbroken', 'mobilise', 'power.unbroken', 'power.totalMobilisation', 'finalNotice', 'power.finalNotice', 'lienDrain', 'wreckRepair', 'wreckGuise', 'mirage', 'campSnare', 'tickRestock', 'scrapPrice', 'power.scrapDetonation', 'power.turncoat'] as const;
export type SimComponentTypeU2050 = (typeof SIM_COMPONENT_TYPES_U2050)[number];

export function isSimComponentTypeU2050(type: string): type is SimComponentTypeU2050 {
  return (SIM_COMPONENT_TYPES_U2050 as readonly string[]).includes(type);
}

/** `powerUpkeep`: the power an object draws while it lives (an integer; negative = it supplies that much). */
export interface PowerUpkeepConfig {
  draw: number;
}

/** `poweredWeaponMode`: a toggle that selects a weapon set while its owner can pay the flat surcharge. */
export interface PoweredWeaponModeConfig {
  specialPower: string | null;
  extraDraw: number;
  weaponSetCondition: string;
}


/** `weaponMode`: a free toggle (no power cost) that selects a weapon set by a flag; one press turns it on, the next turns it off. */
export interface WeaponModeConfig {
  specialPower: string | null;
  weaponSetCondition: string;
}

/** `lattice`: damage to the object is shared equally among it and every other online object with the component, of the same owner, within `range` of it, while the owner holds `requiresUpgrade`. */
export interface LatticeConfig {
  range: number;
  requiresUpgrade: string;
}

/** `heraldField`: objects of the owner with `powerUpkeep` within `range` keep full fire rate in a tier-2 brown-out; `scanTicks` is how often the field is re-read (a death or disable ends it at once). */
export interface HeraldFieldConfig {
  range: number;
  scanTicks: number;
}

/** `coverShield`: a direct shot at a friend of the owner within `radius` of the object is taken by the object when the shooter is inside its front `arcDegrees` and nearer than the friend. */
export interface CoverShieldConfig {
  radius: number;
  arcDegrees: number;
}

/** `hardLight` (docs/components/hard-light.md): a wall that takes the direct shots of enemies whose line to the victim crosses its footprint. Nothing to configure. */
export type HardLightConfig = Record<string, never>;

/** `dropCover` (docs/components/drop-cover.md): the Comet's sortie rule. It cannot be targeted or damaged from take-off until its first bomb leaves, and is covered again on its next sortie. Nothing to configure. */
export type DropCoverConfig = Record<string, never>;
/**
 * `infantryPass` (the Tank Trap, docs/components/infantry-pass.md): the footprint cells of this structure are rubble cells of the pathfinder, not obstacle cells: a mover whose locomotor lists the
 * surface (the infantry's) walks through them, every other ground mover is stopped as by any structure. Nothing to configure.
 */
export type InfantryPassConfig = Record<string, never>;
/**
 * `upgrade.ablativeLayer` (docs/components/ablative-layer.md; Ablative Airframes): an aircraft that holds the triggering upgrade carries a layer worth `layerPercent` percent of its maximum health. The layer
 * soaks that many points of damage that armour applies to (healing and unresistable damage pass), then is gone; it is renewed whenever the aircraft rearms at its airfield.
 */
export interface AblativeLayerConfig extends UpgradeMuxConfig { layerPercent: number }

/** One thing the Blackout switches off besides the grid: every enemy object with any of the kinds or any of the components (the hack's categories, `power.hackPower`). */
export interface BlackoutCategoryConfig { id: string; anyKind: string[]; anyComponent: string[] }

/**
 * `power.blackout`: a special power with no target. On launch every enemy of the owner (never the owner, an ally or a neutral) loses its power for `seconds` (the economy's power
 * sabotage: supply ratio 0, brown-out, radar dark, `powered` objects offline, a tiered faction at tier 3) and every finished enemy object in `categories` is switched off for the same
 * time whether or not it needs power (a Kiln turret, a Fray flak nest). A second launch while it runs extends it to the later end.
 */
export interface PowerBlackoutConfig {
  specialPower: string | null;
  startsPaused: boolean;
  scriptedSpecialPowerOnly: boolean;
  seconds: number;
  categories: BlackoutCategoryConfig[];
}

/**
 * `jetPack`: serves the special power `specialPower` (behind a `power.ability` that lets the module trigger it). The unit lifts for `liftSeconds` to `cruiseHeight` above the ground, flies
 * at `cruiseSpeed` units a second (climbing or sinking at most `climbRate` a second) to the landing spot, starts its descent `descentStart` units (2D) from the spot, touches down after
 * `descentSeconds`. The landing spot is the first free standing place within `landingSearchRadius` of the target; there is none = the order is refused.
 */
export interface JetPackConfig {
  specialPower: string | null;
  liftSeconds: number;
  cruiseHeight: number;
  cruiseSpeed: number;
  climbRate: number;
  descentStart: number;
  descentSeconds: number;
  landingSearchRadius: number;
  /** Optional: the farthest a target point may be from the unit (world units); a point beyond it is refused `invalidTarget` in the power's verdict. Absent: anywhere on the map. */
  maxRange?: number;
}

/**
 * `heat`: heat is counted in points, 0 to `cap`. Every shot of the object adds `perShot`. After `coolDelaySeconds` without a shot it cools `coolPerSecond` a second. Heat at or above a fraction
 * `tiers[i]` of the cap turns on the weapon bonus condition `heat<i+1>` (the ruleset's weapon bonus table turns it into damage). Reaching the cap overheats the object: it takes `burnPerSecond`
 * damage a second until its heat has cooled to `resumeFraction` of the cap, and every other object of its owner with `heat` within `splashRadius` takes `splashShare` of that damage, plus
 * `crowdStep` more for each other overheated object of the owner within the same radius (at most the whole burn). With the owner's `coolantUpgrade` all the burn and the splash is halved
 * (`coolantFactor`); with `heatSinkUpgrade` the cap grows by the fraction `heatSinkCap`. With the owner's `coolUpgrade` the object's overheat burns nothing: no damage to itself, no share to its neighbours.
 */
export interface HeatConfig {
  cap: number;
  perShot: number;
  coolPerSecond: number;
  coolDelaySeconds: number;
  resumeFraction: number;
  tiers: number[];
  burnPerSecond: number;
  splashRadius: number;
  splashShare: number;
  crowdStep: number;
  coolantUpgrade: string;
  coolantFactor: number;
  heatSinkUpgrade: string;
  heatSinkCap: number;
  /** An upgrade of the owner that makes this object take no burn of its own and give no splash (Kiln's Defensive mode, Cool defences); '' = none. */
  coolUpgrade: string;
  /** Optional (Kiln generals): the per-player factor (`playerFactorNamed`) that sets the heat a new object is born with, as a fraction of its cap. `heat.start` (infantry), `heat.start.plant` (Ram, Brand). Absent: born cold. */
  startFactor?: string;
  /** Optional: the share of health damage a vehicle at its cap shrugs off, times `heat.armour` and its heat fraction (default 0.2 when the factor is named). Between 0 and 1. */
  armourAtCap?: number;
  /** Optional: the extra share a `deployed` object at its cap shrugs off, times its heat fraction, for any player (the dug-in Crucible, first value 0.3). Between 0 and 1. */
  deployedArmourAtCap?: number;
}

/**
 * `wreck` (on the wreck object itself): it lives `lifetimeSeconds` plus a share of `lifetimeSpanSeconds` (the object's id picks it, so a game replays) and is removed early when its health falls below
 * `breakFraction` of its maximum. Its scrap is set by the object that left it (`wreckOnDeath`).
 */
/** `startScrap` (FI-7 R1, Scrap Rain): the scrap the object holds when it is made, for a pile that is not left by a death; absent means none (a `wreckOnDeath` wreck is filled by its creator). */
export interface WreckConfig { lifetimeSeconds: number; lifetimeSpanSeconds: number; breakFraction: number; startScrap?: number }
/** `wreckOnDeath`: when the object dies it leaves the neutral object `wreck`, holding `scrapFraction` of the object's cost in scrap. */
export interface WreckOnDeathConfig { wreck: string; scrapFraction: number }
/**
 * `scrapGather`: the object takes scrap from a wreck once within `reach` of its edge, `perSecond` a second, into its owner's scrap. A computer player's idle object takes the nearest wreck with scrap
 * within `autoRadius`. Each take also pays its owner `floor(taken x moneyPerScrap)` money (salvage for money, any faction's wreck).
 */
export interface ScrapGatherConfig {
  reach: number; perSecond: number; autoRadius: number; moneyPerScrap: number;
  /**
   * Picking the bones of empty supply docks (docs/plans/2050-long-term-income.md section 3.3). The three go together. An empty supply dock (no stock, never deleted) is a scrap source for this object:
   * it takes `dockTake` scrap every `dockSeconds` seconds there (so `dockSeats` of them take the dock's 5 a second between them) and `moneyPerScrap` of it as money. A dock seats `dockSeats` of them.
   */
  dockTake?: number; dockSeconds?: number; dockSeats?: number;
}
/** `scrapKits`: the kits (object upgrades) the object takes for scrap, each at its price. */
export interface ScrapKitsConfig { kits: { upgrade: string; scrap: number }[]; fitAt: string[]; fitRange: number }
/**
 * `aura` (docs/components/mesh.md): a node that gives its owner's units within `radius` the weapon bonus condition `condition`. The node joins the owner's network only while an
 * object of the template `anchor` (the Command Hub) stands within `reach` of it; an unjoined node gives nothing, and the anchor itself always joins.
 */
/**
 * `tap` (docs/components/tap.md): a hacker's field role. `effect` is `shell` (Argent), `siphon` (Kiln), `disable` (Fray) or `power` (Null Directive); the rest are that effect's numbers
 * (`ratePerSecond`, `disableSeconds` and `cooldownSeconds`, `periodTicks` and `radius`, `percent`), `limit` the Taps a player may hold, `flushRange` how near an owner's structure a hacker must stand to flush
 * enemy Taps (no upgrade is needed), and `markScanTicks` how often the owner's detectors are looked at.
 */
export interface TapConfig { effect: 'shell' | 'siphon' | 'disable' | 'power'; limit: number; flushRange: number; markScanTicks: number; ratePerSecond: number; disableSeconds: number; cooldownSeconds: number; periodTicks: number; radius: number; percent: number; idleDraw?: number; slowPercent?: number }
/**
 * `scorchField` (docs/components/scorch.md): Kiln's Defensive mode (Cool defences). While the owner holds `requiresUpgrade` and the object stands finished and online, it fires the radius weapon `weapon` at its own
 * position whenever the weapon is ready (the Zero Hour fire field machinery, no lifetime).
 */
export interface ScorchFieldConfig { weapon: string; requiresUpgrade: string }
/**
 * `escortLaser` (the Argent Vigil, docs/components/escort-laser.md): a point-defence laser that guards its neighbours. Same fields as the Zero Hour laser; it shoots down an enemy projectile of a
 * listed kind only when the shot is aimed at ANOTHER friendly unit within `scanRange` (never one aimed at its own carrier or at the ground).
 */
export interface EscortLaserConfig { weapon: string | null; primaryTargetTypes: string[]; secondaryTargetTypes: string[]; scanRateMs: number; scanRange: number; predictTargetVelocityFactor: number }
/**
 * `interceptorDefense` (the Argent Interceptor, docs/components/interceptor-defense.md): point defence paid for with the carrier's own missiles. The laser's fields plus `slot`, the weapon slot whose
 * clip pays: every shot spends one round of it. It shoots down an enemy projectile of a listed kind aimed at the carrier or at a friendly unit or building within `scanRange`.
 */
export interface InterceptorDefenseConfig { weapon: string | null; primaryTargetTypes: string[]; secondaryTargetTypes: string[]; scanRateMs: number; scanRange: number; predictTargetVelocityFactor: number; slot: 'primary' | 'secondary' | 'tertiary' }
/**
 * `aaPointDefense` (the Argent Lumen and the Null Directive Packet, docs/components/aa-point-defense.md): the second job of an anti-air unit. The Interceptor's guard rule with `slot` null for a free shot
 * (a weapon with no clip) or a weapon slot whose clip pays, working only while no enemy aircraft is within `clearRange` of the carrier.
 */
export interface AaPointDefenseConfig { weapon: string | null; primaryTargetTypes: string[]; secondaryTargetTypes: string[]; scanRateMs: number; scanRange: number; predictTargetVelocityFactor: number; slot: 'primary' | 'secondary' | 'tertiary' | null; clearRange: number }
/**
 * `domeShield` (the Argent Canopy, docs/components/dome-shield.md): a hard-light dome of `radius` over the carrier and the friends near it. One pool of `capacity` points, shared by everything under
 * it, soaks the weapon damage enemies aim at them (after the victim's armour) before it reaches health; it recharges `rechargePerSecond` a second once `delaySeconds` have passed without a dent. An
 * enemy projectile whose template kinds include one of `interceptKinds` is stopped the moment it is inside the dome and costs the pool `interceptCost`; with the pool empty the dome stops nothing.
 */
export interface DomeShieldConfig { radius: number; capacity: number; rechargePerSecond: number; delaySeconds: number; interceptCost: number; interceptKinds: string[] }
/**
 * `wreckTow` (the Tinker; Fray's Defensive mode, docs/components/wreck-tow.md): while the owner holds `requiresUpgrade`, `towWreck` walks it to a wreck and, within `reach` of the wreck's edge, hitches
 * it: the wreck leaves the pathfinder, drags `gap` behind the Tinker and the Tinker moves at `speedPercent` of its speed. `releaseWreck` sets it down where it hangs if the ground is clear.
 */
export interface WreckTowConfig {
  /** The upgrade the owner needs to tow (the Tinker's Defensive grant); absent: no gate (the Bandit). */
  requiresUpgrade?: string;
  reach: number;
  /** The speed of the tower while it tows, in percent of its top speed (read by the sim as `speedFraction`, after the unit conversion). */
  speedPercent: number;
  gap: number;
  /** Tow Winch: with this upgrade the owner's tow runs at `winchSpeedPercent`. Both or neither. */
  winchUpgrade?: string;
  winchSpeedPercent?: number;
  /** Yield: a wreck set down within `deliverRange` of a finished object of the owner's whose template is in `deliverAt` is broken up for `yieldFactor` times its scrap, plus `moneyPerScrap` money on that amount. All four together. */
  deliverAt?: string[];
  deliverRange?: number;
  yieldFactor?: number;
  moneyPerScrap?: number;
  /** FI-6c-5: the tow also takes an own ground vehicle that is disabled (any type), drags it like a wreck and sets it down anywhere. Its disable runs on and nothing is repaired. */
  ownDisabled?: boolean;
}
/** `scrapSweep` (the War Rig): every `scanTicks` it takes `perSecond` scrap a second (and `moneyPerScrap` of it as money) from every wreck whose edge is within `radius`, moving or still, with no order. */
export interface ScrapSweepConfig { radius: number; perSecond: number; moneyPerScrap: number; scanTicks: number }
/** `wreckCover` (every 2050 infantry object): every `scanTicks` the armour-set condition `cover` is on while a wreck's edge is within `radius`, and off otherwise. */
export interface WreckCoverConfig { radius: number; scanTicks: number }
/**
 * `aura`: a node sets the weapon bonus condition `condition` on the weapon objects within `radius` of it. Argent's Mesh (docs/components/mesh.md) and, with the optional fields, the Hush's jam and the Sensor stake (docs/components/aura.md).
 * - `anchor` + `reach`: the node joins while a live object of the template `anchor` of its owner stands within `reach` (the Mesh). `anchors` is the same with a list of templates. With neither, the node is always joined.
 * - `side`: whose weapons it sets the condition on: `own` (the default) or `enemy` (the owner's enemies').
 * - `affectKinds`: when present, only objects that carry every one of these kinds are set (the Hush: structure and canAttack).
 */
/**
 * `pierce` (docs/components/pierce-chain.md): every health-damage shot of the object goes on past its victim in a straight line for `length`, hitting up to `count` victims in all (the victim included):
 * enemies of any of `kinds` whose centre is within `width / 2` of the line (plus their own radius). `chain`: the same shots jump from a flying victim to the nearest enemy aircraft within `radius` of
 * the last one hit, up to `count` victims in all; the nth hit does `1 - falloff * (n - 1)` of the damage (a fraction: a key ending in `Percent` is converted to a multiplier on load).
 */
export interface PierceConfig { count: number; width: number; length: number; kinds: string[] }
export interface ChainConfig { count: number; radius: number; falloff: number }
/**
 * `brace` (docs/components/brace-aegis.md): a toggle served by the special power `specialPower`. Braced, the object cannot move (a move order first stands it up for `standUpSeconds`) and a direct
 * shot from an enemy inside its front `arcDegrees` does nothing; area, flame and poison damage still hurt it.
 */
export interface BraceConfig { specialPower: string | null; arcDegrees: number; standUpSeconds: number }
/**
 * `plow` (a Fray scrap refit, the Magpie's Plow, tools/content/assignments.json): while the object holds `upgrade`, damage from a shooter inside its front arc (`arcDegrees`) is
 * `damagePercent` of what it would be (the sides and rear are unchanged; read by the sim as `damageFraction`). `upgrade` is the upgrade id, or null on a template that is not yet fitted.
 */
export interface PlowConfig { upgrade: string | null; arcDegrees: number; damagePercent: number }
/**
 * `shield` (the Sabre's Aegis, docs/components/brace-aegis.md): a pool of `capacity` absorbs weapon damage (after armour) before health. It recharges `rechargePerSecond` a second once
 * `delaySeconds` have passed without damage.
 */
export interface ShieldConfig { capacity: number; rechargePerSecond: number; delaySeconds: number }
/**
 * `overwatch` (the Lancer, docs/components/overwatch.md): a toggle served by the special power `specialPower`. On, the object fires at aircraft and at the ground objects of the kinds in `groundKinds` (the
 * Lancer: vehicles) and at nothing else, any order switches it off, and after `primeSeconds` without a shot its next shot has the weapon bonus condition `primedCondition`.
 */
export interface OverwatchConfig { specialPower: string | null; primeSeconds: number; primedCondition: string; groundKinds: string[] }
/**
 * `blink` (the Wraith, docs/components/blink-override.md): a position power served by `specialPower`. The object is placed at a point within `range` that its owner can see now and a unit of its
 * own shape could stand on, over whatever lies between.
 */
export interface BlinkConfig { specialPower: string | null; range: number }
/**
 * `override` (the Wraith, docs/components/blink-override.md): an object power served by `specialPower`. An enemy object within `range` that carries every kind of `requireKinds` and none of
 * `excludeKinds` changes to the caster's owner for `seconds` and then changes back.
 */
export interface OverrideConfig { specialPower: string | null; range: number; seconds: number; requireKinds: string[]; excludeKinds: string[]; auto?: number; reloadSeconds?: number }
/**
 * `holdToClaim` (the Kiln Levy, docs/components/hold-to-claim.md): an object power served by `specialPower`, ordered at a neutral finished structure. The Levy goes inside (when the structure
 * takes a garrison) or to within `standRange` of its edge. Every `scanTicks` the claim gains `scanTicks` of progress while own Levies stand still there and no enemy infantry is within
 * `contestRange` (times `crewsFactor` once the owner holds `crewsUpgrade`); a contest pauses it and nobody present drains it. At `seconds` the structure is the owner's for good.
 */
export interface HoldToClaimConfig {
  specialPower: string | null; seconds: number; standRange: number; contestRange: number; scanTicks: number; crewsUpgrade: string; crewsFactor: number; excludeKinds: string[];
}
/**
 * `unpack` and `pack` (the Kiln Hive and the Drill Yard it makes, docs/components/pack-unpack.md; 6c's Caravans reuse them): a no-target power served by `specialPower` that, after `seconds`, replaces the
 * object by another one of the same owner, place and heading (`replaceObject`). `into` names the template it becomes; null means the template the object was made from (its saved `carried`). `unpack`
 * turns a vehicle into a structure and needs a legal footprint where it stands (the build radius is not asked); `pack` turns a structure back into a vehicle. With `always` false, `pack` works only
 * on an object that an unpack made (the saved `packable` flag): a structure built in the base does not pack. `fastUpgrade` (Quick Hitch, FI-6c-13a): while the owner holds
 * that player upgrade the change takes half `seconds`; absent or null, it takes all of them. `carry` (FI-6c-13b, the Hideout): a structure that packs keeps what an id change would lose, the remaining time of every power it
 * hosts and its object upgrades, in the Caravan, and gives it back to the structure it unpacks into; absent or false, nothing is kept.
 */
export interface PackConfig { specialPower: string | null; into: string | null; seconds: number; always: boolean; fastUpgrade?: string | null; carry?: boolean }
/**
 * `recall` (the Mender, docs/components/recall-projector.md): a no-target power served by `specialPower`. The infantry the object carries are put out at the exit of the nearest own finished
 * building that carries every kind of `destinationKinds` (the Muster Point), around its exit point out to `spread`.
 */
/**
 * `latch` (the Tick, docs/components/latch.md): the enter-collide kind `latch` (a Tick goes onto an enemy ground vehicle and clamps on) and a no-target power served by `specialPower` that blows the
 * latched Tick (Detonate). `seconds` is how long the Tick holds before it detonates by itself. The vehicle is disabled while the Tick holds. `landRange` (6c-9): a thrown Tick that lands
 * within this distance of an enemy ground vehicle's body latches onto it; otherwise it lands free.
 */
export interface LatchConfig { specialPower: string | null; seconds: number; landRange: number }
/**
 * `launchPassenger` (the Razor, docs/components/launch-passenger.md, FI-6c-9): a no-target-but-a-point power served by `specialPower` that throws the Tick riding inside the object. The Tick's own
 * `jetPack` (buttonless, `maxRange`) carries it to the point; on landing its `latch` decides whether it clamps on.
 */
export interface LaunchPassengerConfig { specialPower: string | null }
export interface RecallConfig { specialPower: string | null; destinationKinds: string[]; spread: number }
/**
 * `projector` (the Vigil, docs/components/recall-projector.md): a no-target power served by `specialPower`. A `wall` object of the caster's owner appears `forward` ahead of it, across its
 * heading, when its footprint is clear.
 */
export interface ProjectorConfig { specialPower: string | null; wall: string; forward: number }
/**
 * `tether` (the Breaker's harpoon, docs/components/tether.md): an object power served by `specialPower`. An enemy object that carries one of `anyKinds` (none listed: any) and none of `excludeKinds`,
 * within `range` of the caster and visible to its owner, is linked to the caster for `seconds`. Mode `pin`: a ground vehicle cannot move (it can still fire) and a helicopter is dragged to the
 * ground and held there (an aircraft that needs a runway is refused); mode `pull`: one infantry unit is moved to the caster at `pullSpeed` a second and stops at the first blocked point. The link
 * breaks when the caster dies or is disabled, when the caster is more than `leash` from its target, or at the end. `auto` (the Snare Post): a scan period in ticks; with it, and no power, the object itself
 * pins the nearest visible enemy ground object of the kinds within `range` every time its `reloadSeconds` reload is over.
 */
export interface TetherConfig { specialPower: string | null; mode: 'pin' | 'pull'; range: number; seconds: number; leash: number; pullSpeed: number; anyKinds: string[]; excludeKinds: string[]; auto?: number; reloadSeconds?: number }
/**
 * `flashover` (the Vesper, docs/components/flashover.md): an object power served by `specialPower`. An enemy object that is visible to the caster's owner and within `range` of the caster is
 * marked for `seconds`; while it is marked, the shots of `heat` objects aimed at it build no heat.
 */
export interface FlashoverConfig { specialPower: string | null; range: number; seconds: number }
/**
 * `auditMark` (the Audit, docs/skins/2050/null-directive.md): an object power served by `specialPower`. A visible enemy object within `range` of the caster is marked for `seconds`;
 * while it is marked, damage the marking player deals to it is raised by `percent` (combat/audit.ts).
 */
export interface AuditMarkConfig { specialPower: string | null; range: number; seconds: number; percent: number }
/** `frontShield` (the Auger, combat/frontShield.ts): while its order or fight is a structure, direct damage from inside its front arc (`arcDegrees`) is cut by `percent`. */
export interface FrontShieldConfig { percent: number; arcDegrees: number }
/** `drillFeed` (the Auger, upkeep/drillFeed.ts): each shot at a structure adds `supply` power to its owner for `seconds` after the last one. */
export interface DrillFeedConfig { supply: number; seconds: number }
/**
 * `silence` (the Argent Hush, docs/components/silence.md): an object power served by `specialPower` with no target. When pressed, every enemy object within `radius` of the caster
 * (2D) takes the `silenced` status for `seconds`: it cannot start a unit ability, and an aura it is the source of gives nothing. Abilities already running finish; weapons, movement and production are not touched.
 */
export interface SilenceConfig { specialPower: string | null; radius: number; seconds: number }
/**
 * `resurrect` (the Nomad, docs/components/resurrect.md): an object power served by `specialPower`. A ground-vehicle wreck of any faction within `range` of the caster, with a recorded template
 * and not towed, is rebuilt after a `channelSeconds` channel (broken by a move, a disable, the caster's death, or the wreck going) as that vehicle, owned by the caster's owner, at
 * `healthFraction` of its health, with the `junk` status and weapon-bonus condition. `refuseKinds` are template kinds that are never rebuilt.
 */
export interface ResurrectConfig { specialPower: string | null; range: number; channelSeconds: number; healthFraction: number; refuseKinds: string[] }
/**
 * `eatWreck` (the Magpie, docs/components/eat-wreck.md): an object power served by `specialPower`. Ordered onto a wreck that a Tinker could strip (it still holds scrap, is not on a hitch, is
 * visible to the caster's owner) the caster drives to within `reach` of it, works for `workSeconds`, and then the wreck is gone and the caster regains `healthFraction` of its full health. The
 * scrap left in the wreck is lost. Another order, a move, a disable or the caster's death cancels it and the wreck stays. A caster at full health is refused.
 */
export interface EatWreckConfig { specialPower: string | null; reach: number; workSeconds: number; healthFraction: number }
/**
 * `power.lineSpawn` (FI-7 F1): a line-target power. It makes objects of `template` along the drawn line: `count` of them evenly from A to B, or one every `spacing` from A (exactly one of the two is
 * set). Object `i` appears `i x stepTicks` ticks after the press (0: all at once), each turned to the line's direction, for the caster's owner.
 */
export interface LineSpawnConfig {
  specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean;
  template: string; count?: number; spacing?: number; stepTicks: number;
}
/**
 * `bore` (FI-7 S2, the Fusion Silo's Deep Bore, docs/components/bore.md): the power `specialPower` names a line, A to B. A trail object of `template` is made at A, and the charge drills in
 * for `drillSeconds`, then travels to B at `speed` units a second. Every structure the path passes within `reach` of takes one hit from the weapon `weapon`, once per run; every ground unit it passes loses `unitFraction` of its maximum health, once per run.
 */
export interface BoreConfig { specialPower: string | null; template: string; weapon: string; drillSeconds: number; speed: number; reach: number; unitFraction: number }
/**
 * `crowd` (Kiln Levy and Ram, docs/components/crowd.md): every `scanMs` the object counts the other living objects of its own template and owner within `radius` (centre to centre) and turns on the weapon bonus
 * condition `crowd<n>` for the highest step `n` whose `steps[n - 1]` it reaches (the others needed), and off the rest. The ruleset's weapon bonus table turns each condition into damage.
 */
export interface CrowdConfig { radius: number; scanMs: number; steps: number[] }

/**
 * `contagion` (FI-7 S3, docs/components/contagion.md): the seed helper of the Fray's Contagion power. It is a computer virus: it infects the machines (kind `vehicle` or `machine`: vehicles, aircraft, drones, robots; never soldiers or
 * structures) of an enemy or a neutral within `radius`. An infected machine is shut down for `disableSeconds` (0 for no shutdown; a Faraday field stops it), takes `damagePerSecond` unresistable damage each
 * second for `durationSeconds` and each second infects up to `spreadPerSecond` uninfected machines within `spreadRange` of it, until generation `maxGenerations`. A machine is infected at most once; one inside
 * a building or a transport neither catches nor spreads it.
 */
/** `slowField` (Kiln Pyre Slag, docs/components/slow-field.md): the helper of a molten patch. Every `scanMs` it caps the locomotors of each enemy ground vehicle within `radius` at `speedPercent` of their top speed and frees those that left. */
export interface SlowFieldConfig { radius: number; speedPercent: number; scanMs: number }
export interface ContagionConfig { radius: number; damagePerSecond: number; durationSeconds: number; spreadRange: number; spreadPerSecond: number; maxGenerations: number; disableSeconds: number }
/**
 * `power.dropSite` (FI-7 A1, docs/components/drop-site.md): the target condition of a point power whose creation list (`power.spawn`) lands a structure. It makes nothing itself. The power's target
 * must be a legal spot for `template` (the terrain and the overlap, not the build radius), and the press is refused `illegalLocation` otherwise, so the control bar, the sim and the AI agree.
 */
export interface DropSiteConfig { specialPower: string | null; template: string }
/**
 * `power.recallUnits` (FI-7 A3, docs/components/recall-units.md): the Argent Recall. The button (option `needSelection:<max>`, no cursor) sends the player's selection as `PowerTarget.objs`; the
 * verdict refuses unless every id is an own, alive, uncontained ground unit or infantry (at most `maxUnits`, no repeats) and an own finished `hubTemplate` stands. Each unit is then placed with
 * `teleportTo` at the first free standing point within `spread` of the exit (else the centre) of the nearest such hub.
 */
export interface RecallUnitsConfig { specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean; maxUnits: number; hubTemplate: string; spread: number }
/**
 * The selection target (FI-7 A3): a power button with the option `needSelection:<max>` takes the player's selected objects as `objs`, at most `max` of them, and no position. `selectionCapOf` reads
 * the option; the sim, the AI and the client all read it through this one function.
 */
export const SELECTION_TARGET_OPTION = 'needSelection';
// the three option readers below run in the AI's per-tick power checks: a prefix built once, not a template string per option per call
const SELECTION_TARGET_PREFIX = 'needSelection:';
export function selectionCapOf(options: readonly string[]): number | null {
  for (const o of options) {
    if (!o.startsWith(SELECTION_TARGET_PREFIX)) continue;
    const max = Number(o.slice(SELECTION_TARGET_OPTION.length + 1));
    return Number.isInteger(max) && max > 0 ? max : null;
  }
  return null;
}
/**
 * `power.heatSet` (FI-7 K1, docs/components/heat-set.md): a point power that sets the heat of the owner's objects with `heat` inside `radius` of the target. `zero` takes them to no heat
 * (Coolant Burst); `nearCap` takes them to the cap less one shot's heat (Stoke), so their next shot overheats them.
 */
export interface HeatSetConfig { specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean; radius: number; mode: 'zero' | 'nearCap' }
/** `chargeRider` (Kiln Breaker Thermite Charge, docs/components/special-ability.md): the helper object a `specialAbility` plants on a target; it rides the target, `offsetZ` above it, and goes with it when the target dies. */
export interface ChargeRiderConfig { offsetZ: number }
/** `power.thermalPurge`: a self-centred blast whose weapon damage is multiplied by the caster's spent heat. */
export interface ThermalPurgeConfig { specialPower: string; weapon: string }
/**
 * `power.scrapRepair` (FI-7 R1, Bolt-on): a point-target power paid in scrap. For `durationSeconds` after the press, the owner's objects of kind `kind` within `radius` of the point are
 * healed, each at `healFractionPerSecond` of its maximum health a second, and every `healthPerScrap` health restored costs 1 scrap. The run stops when the scrap runs out. A press is refused
 * (`cannotAfford`) while the owner holds less than `minScrap`.
 */
export interface ScrapRepairConfig {
  specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean;
  radius: number; durationSeconds: number; healFractionPerSecond: number; healthPerScrap: number; minScrap: number; kind: string;
}
/**
 * `power.nullCard` (FI-7 N, docs/components/null-cards.md): the Null Directive's three player-level power cards, a special power with no target. `effect` picks the card:
 *   leanDraw  the player's units (not structures) draw half their upkeep for `seconds`;
 *   overclock the player's power output is doubled for `seconds`, then its power plants are offline (output 0) for `offlineSeconds`.
 * A second launch of Lean Draw while it runs keeps the later end; Overclock is refused until its offline time is over. `offlineSeconds` is 0 for the other two.
 */
export interface PowerNullCardConfig {
  specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean;
  effect: 'leanDraw' | 'overclock' | 'printSurge' | 'foreclosure'; seconds: number; offlineSeconds: number;
  /** `foreclosure` only (required there, refused for the others): the share of its maximum health, 0 to 100, each unpowered enemy structure loses every second. */
  percentPerSecond?: number;
}
// `power.nullCard` effects added by the Null Directive generals: `printSurge` (for `seconds` the owner's producers marked `printSurge` print their front unit entry four times as fast;
// `PlayerState.printSurgeUntil`) and `foreclosure` (for `seconds` every unpowered enemy structure loses `percentPerSecond` of its health each second; `PlayerState.foreclosureUntil`).
// Both have `offlineSeconds` 0. A second launch while one runs keeps the later end.
/**
 * `finalNotice` (the Decree): marks an object the owner's `power.finalNotice` can cover. While its notice runs the object cannot be chosen as a target, takes no weapon or field damage and
 * walks through units. No settings; the end tick is the component's own state.
 */
export type FinalNoticeConfig = Record<string, never>;
/** `power.finalNotice` (the Null capstone): targets one of the owner's `finalNotice` objects; for `seconds` it is untargetable, undamageable and walks through units. */
export interface PowerFinalNoticeConfig { specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean; seconds: number }
/**
 * `lienDrain` (the Lien): each shot of the object's weapon at an enemy structure holds a drain of `floor(drain × tap.take)` power, moved from the structure's owner to the Lien's owner, for `seconds`
 * after the shot. Same seam as `drillFeed`.
 */
export interface LienDrainConfig { drain: number; seconds: number }
/**
 * `perch` (the Mantis,docs/components/perch.md): a toggle served by the special power `specialPower`. A press lands the aircraft at a legal spot within `searchRadius` of where it is (the jet
 * controller's `landAt`, which needs the `ai.jet` config `fieldLanding`); landed it is a ground target and carries the weapon bonus condition `condition`. The next press lifts it.
 */
export interface PerchConfig { specialPower: string | null; searchRadius: number; condition: string }
/**
 * The line target (FI-6a-10, docs/components/line-run.md): a power button with the option `needTargetLine:<max>` takes a drawn line, `pos` to `to`, at most `max` long. `lineCapOf` reads the
 * option; the sim, the AI and the client all read it through this one function.
 */
export const LINE_TARGET_OPTION = 'needTargetLine';
const LINE_TARGET_PREFIX = 'needTargetLine:';
export function lineCapOf(options: readonly string[]): number | null {
  for (const o of options) {
    if (!o.startsWith(LINE_TARGET_PREFIX)) continue;
    const max = Number(o.slice(LINE_TARGET_OPTION.length + 1));
    return Number.isFinite(max) && max > 0 ? max : null;
  }
  return null;
}
/**
 * The own-object target (FI-7 K2, Conscription): a power button with the option `needTargetOwnObject:<id>,<id>` takes one object of the caster's own, whose template is one of the listed ids.
 * `ownTargetsOf` reads the option (null when the button has none); the sim's verdict and the client's cursor both read it through this one function.
 */
export const OWN_TARGET_OPTION = 'needTargetOwnObject';
const OWN_TARGET_PREFIX = 'needTargetOwnObject:';
export function ownTargetsOf(options: readonly string[]): readonly string[] | null {
  for (const o of options) {
    if (!o.startsWith(OWN_TARGET_PREFIX)) continue;
    const ids = o.slice(OWN_TARGET_OPTION.length + 1).split(',').filter((x) => x !== '');
    return ids.length > 0 ? ids : null;
  }
  return null;
}
/**
 * `lineRun` (the Comet, docs/components/line-run.md): the power `specialPower` names a line, A to B. The aircraft flies to `leadIn` short of A on the line, then straight along it at attack speed
 * (the `supersonic` locomotor set; its damage rule is the Comet's sortie rule, `dropCover`) and drops `bombs` bombs of its `slot` weapon, evenly from A to B, each at its own point on the line. It refuses orders
 * (`busy`) from the press until B, then goes home. It is within `arriveWithin` of the lead-in point when the run starts.
 */
export interface LineRunConfig { specialPower: string | null; slot: 'primary' | 'secondary' | 'tertiary'; bombs: number; leadIn: number; arriveWithin: number }
/**
 * `power.strikeCorridor` (the Skyward capstone Strike Corridor, docs/components/strike-corridor.md): a line-target power hosted on a structure. The press makes `count` aircraft of `template`
 * where the straight line back from the line's start leaves the map, one every `stepTicks`, each carrying a `strikeRun` that flies the line and bombs along it. Bomb points lie every `spacing` along the line from A;
 * the aircraft share them in turn (aircraft k takes points k, k + count, ...). A line shorter than `minLength` is refused here; a line longer than `maxLength` is refused here and, with the
 * button option `needTargetLine:<max>`, by the command layer first. `radius` is the blast the weapon in `slot` makes (the client draws the bombed strip from it).
 */
export interface StrikeCorridorConfig {
  specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean;
  template: string; count: number; stepTicks: number; spacing: number; minLength: number; maxLength: number;
  /** The most aircraft `count` may name (default 8: Strike Corridor's own number). */
  maxCount?: number;
}
/**
 * `strikeRun` (the Strike Corridor's aircraft): flies the line the power gives it (`begin`) straight on to where it leaves the map, dropping one bomb of its `slot` weapon at each of its bomb
 * points the moment its progress along the line reaches the point, and is removed at the edge. It refuses orders (the `lineRun` status) from the first tick. The sortie rule (`dropCover`) is its
 * own component.
 */
export interface StrikeRunConfig { slot: 'primary' | 'secondary' | 'tertiary' }
/**
 * `power.totalNetwork` (the Netrunner capstone Total Network, docs/components/total-network.md): no target. For `seconds` every unit of the casting player counts as linked to the Mesh wherever
 * it is (`PlayerState.totalNetworkUntil`, read by `combat/aura.ts`). Launched while it runs, it keeps the later end.
 */
export interface TotalNetworkConfig { specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean; seconds: number }
/**
 * `power.standFast` (the Hardlight capstone Stand Fast, docs/components/stand-fast.md): no target. For `seconds` every hard-light wall and dome of the casting player (the objects that carry
 * `standFast`) has twice its health (`PlayerState.standFastUntil`, read by `combat/standFast.ts`). Launched while it runs, it keeps the later end.
 */
export interface StandFastPowerConfig { specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean; seconds: number }
/**
 * `standFast` (docs/components/stand-fast.md): marks an object Stand Fast doubles. `target` `health` doubles the object's own maximum and current health (a hard-light wall); `dome` doubles the
 * capacity and the charge of the `domeShield` it carries (the Canopy: its own health stays). Absent from every object that is not a hard-light wall or dome.
 */
export interface StandFastConfig { target: 'health' | 'dome' }
/**
 * `heatDraw` (the Kiln Stoker, docs/plans/2050-generals-kiln-build.md K5): each second the object takes up to `perSecond` heat from every heat object of its owner within `radius`, into its own heat,
 * never past its cap.
 */
export interface HeatDrawConfig { perSecond: number; radius: number }
/**
 * `kilnFire` (K3): marks a Kiln fire-field object. At creation its lifetime is multiplied by the owner's `fire.duration` factor, each pulse's radius by `fire.radius`, and with `fire.friendlyHeat` named
 * the owner's heat objects inside it are fed heat. The optional names say which per-player factors it reads; each defaults to the factor of that name.
 */
export interface KilnFireConfig { durationFactor?: string; radiusFactor?: string; friendlyHeatFactor?: string }
/** `upgrade.speed` (K4): an object that holds the triggering upgrade moves at `factor` times its speed (a separate locomotor factor from the Ram's Charge). `factor` is above 0. */
export interface UpgradeSpeedConfig extends UpgradeMuxConfig { factor: number }
/** `wreckRepair` (the Fray Heap, F5): while within `radius` of a wreck the object heals `healPercent` of its maximum health a second and drains `scrapPerSecond` scrap a second from that wreck (lost, not banked). */
export interface WreckRepairConfig { radius: number; healPercent: number; scrapPerSecond: number }
/** `wreckGuise` (Fray ground units, F6): while covered by its owner's running `mirage` the object's `slots.disguise` holds `{ template, player: 0 }`, so an enemy sees a neutral scrap heap. `template` is the wreck it imitates. */
export interface WreckGuiseConfig { template: string }
/**
 * `mirage` (the Mirage truck, F6): every `scanTicks` it covers each of its owner's `wreckGuise` units within `radius` (times the owner's `radiusFactor` factor, when named) that has not fired for `quietSeconds` and moves at no more than
 * `maxSpeedPercent` of its top speed.
 */
export interface MirageConfig { radius: number; scanTicks: number; quietSeconds: number; maxSpeedPercent: number; radiusFactor?: string }
/** `campSnare` (the Fray Camp, F5): once built (unpacking included) and while `requiresUpgrade` is held, makes one `template` beside the Camp, `offset` away, while the owner's `template` objects number fewer than its Camps. */
export interface CampSnareConfig { template: string; requiresUpgrade: string; offset: number }
/** `tickRestock` (the Fray Buzzard, F5): every `seconds` (times the owner's `intervalFactor` factor, when named) it puts a new `template` aboard, free, while it carries fewer than `max`. */
export interface TickRestockConfig { template: string; seconds: number; max: number; intervalFactor?: string }
/** `scrapPrice` (F4 reads it): the object is bought with `scrap` scrap from the owner's bank and no money. */
export interface ScrapPriceConfig { scrap: number }
/** `power.scrapDetonation` (Ghost Cell capstone, F7): a point-target power hosted on a structure. Every wreck within `radius` of the point, in ascending id order, takes a blast of `damage` in `damageRadius` that hurts enemies only, then is destroyed. */
export interface ScrapDetonationPowerConfig { specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean; radius: number; damage: number; damageRadius: number }
/** `power.turncoat` (Ghost Cell capstone, F7): a point-target power. Up to `count` enemy ground vehicles within `radius` of the point and below `healthFraction` of their health (lowest fraction first, ties by id) change owner. */
export interface TurncoatPowerConfig { specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean; radius: number; count: number; healthFraction: number }
/** `unbroken` (K6): marks a vehicle the owner's Unbroken power keeps at 1 health or more while `PlayerState.unbrokenUntil` runs. No settings. */
export type UnbrokenConfig = Record<string, never>;
/** `mobilise` (K6): marks a producer (Drill Yard, Hive, Forge Crawler) that makes one free batch of `template` at its exit every build time of `template` while `PlayerState.mobiliseUntil` runs. */
export interface MobiliseConfig { template: string }
/** `power.unbroken` (the Ironclad capstone): no target. For `seconds` the owner's `unbroken` vehicles cannot drop below 1 health (`PlayerState.unbrokenUntil`). Launched while it runs, it keeps the later end. */
export interface UnbrokenPowerConfig { specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean; seconds: number }
/** `power.totalMobilisation` (the Host capstone): no target. For `seconds` the owner's `mobilise` producers make free batches (`PlayerState.mobiliseUntil`). Launched while it runs, it keeps the later end. */
export interface TotalMobilisationPowerConfig { specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean; seconds: number }
/**
 * `meshReload` (the Shrike, docs/components/perch.md): in the air and inside the Mesh (the weapon bonus condition `condition`) the object regains one round of its first non-full clip every
 * `intervalSeconds`.
 */
export interface MeshReloadConfig { intervalSeconds: number; condition: string }
/**
 * `loiter` (the Shade's loitering munition, docs/components/loiter.md): the object hangs where it was made for at most `lifetimeSeconds`. Every `scanTicks` it looks for the nearest enemy ground
 * unit (not a structure, not an aircraft) its owner sees within `radius`; the first it finds, it fires `slot` at and is gone. At the end of its life it is gone with no blast.
 */
/**
 * `exchange` (the Drop Pad, docs/components/exchange.md): every `periodSeconds` a finished, online building pays its owner `rate` money for each point of the owner's power surplus (production less
 * consumption); `source` names what is converted (`power`). With `source: 'scrap'` (the Chop Shop, FI-6c-12; first the Scrapyard, cut with card C6) a toggle turns on a sale of up to `perSecond` scrap a second above `reserve`, `rate` money each.
 */
/**
 * `upgrade.baseShield` (docs/plans/base-shield.md; Base Stealth): a main building that holds the triggering object upgrade covers the ground within `radius` world units of it (the discrete circle of
 * `ceil(radius / cell size)` cells round its cell) with a shield: its enemies see that ground obscured, and cannot target what is in it, unless one of their units looks at the cell or a
 * `shieldBreaker` clears the shield for them. The shield is lost with the building (destroyed, sold) and on capture (the upgrade is removed). Only for content that sets `gameData.vision.mode` to `open`.
 */
export interface BaseShieldConfig extends UpgradeMuxConfig { radius: number }
/** `shieldBreaker` (Satellite Scan's eye, Signals Intercept's relay): while the object lives, `area` clears every enemy shield whose circle overlaps its own look circle, `all` every enemy shield, for its owner and allies. */
export interface ShieldBreakerConfig { scope: 'area' | 'all' }
/** `strikeSight` (the Nanite Cloud's swarm, the Contagion seed): while the object lives it says where its superweapon strikes: a circle of `radius` round it. The hole it opens in an enemy base shield (vision/index.ts) is `radius` times `gameData.vision.strikeHoleScale`, and stays open `unlookPersistDurationMs` after the object is gone. */
export interface StrikeSightConfig { radius: number }
/**
 * `crushBlade` (the Anvil's dozer blade, docs/components/crush-blade.md): every `scanTicks` the object crushes each structure of `kinds` (`defensiveWall`, `wreck`) that is not an ally's, has a crushable level below its own crusher level and lies
 * within `reach` ahead of its nose across the width of its hull. A wall dies of crush damage; a wreck is removed.
 */
export interface CrushBladeConfig { reach: number; scanTicks: number; kinds: string[] }
/**
 * `ramCharge` (the Ram, docs/components/ram-charge.md): a no-target power served by `specialPower`. For `seconds` the object runs at `speedFactor` times its top speed (the speed caps of a tether or a wreck tow
 * still hold) and its crusher level is `crusherLevel`: each tick it crushes the enemy ground vehicles of a crushable level below that which lie `reach` ahead of its nose across its hull.
 */
export interface RamChargeConfig { specialPower: string | null; seconds: number; speedFactor: number; crusherLevel: number; reach: number }
/**
 * `garrisonSurvive` (the Fray infantry, FI-6c-2, docs/components/garrison-survive.md): the unit is put out alive at the edge of a building that falls with it inside, and, while its owner holds the
 * player upgrade `clearImmuneUpgrade` (Hard Cover), garrison-clearing damage (`killGarrisoned`) does not kill it. An empty id means no immunity.
 */
export interface GarrisonSurviveConfig { clearImmuneUpgrade: string }
export interface ExchangeConfig {
  source: 'power' | 'scrap' | 'heat' | 'lease';
  periodSeconds: number;
  /** `power`: money per point of surplus. `scrap`: money per scrap sold. `heat`: money paid each second the toggle is on (whole money). `lease`: money for each period (a whole number). */
  rate: number;
  /** `scrap` only: the scrap the owner keeps; only what is above it is sold. */
  reserve?: number;
  /** `power` only: the most points of surplus counted in one payment. Absent: no cap. */
  surplusCap?: number;
  /** `scrap` only: the most scrap sold a second while the toggle is on. */
  perSecond?: number;
  /** `heat` only: the heat the object's `heat` component gains each second the toggle is on (Kiln's Overdrive); the owner's Coolant scales it by the heat component's `coolantFactor`. */
  heatPerSecond?: number;
  /** The special power that turns the source on and off (a no-target toggle, off at the start). `scrap` always has a toggle; any other source has one once this is set, and is automatic without it. */
  specialPower?: string | null;
  /** A toggled source: the most toggles on at once for one owner, over all its exchange buildings. A press to turn on past it is refused. Absent: no limit. */
  limit?: number;
  /** A toggled source: the player upgrade that unlocks the toggle. Until the owner holds it a press to turn on is refused. Absent or empty: no lock. */
  requiresUpgrade?: string;
}
/**
 * `visionHook` (FI-7 V, docs/components/vision-hook.md): registers one object with the vision service's 2050-only hook. Exactly one of `blind` (the sight factor of an object carrying the `blinded` status,
 * above 0 and below 1: its shroud-clearing range is multiplied by it) and `band` (the radius of a no-clear band centred on the object: no player's lookers clear the cells it touches while it stands).
 */
export interface VisionHookConfig { blind?: number; band?: number }
export interface LoiterConfig { radius: number; lifetimeSeconds: number; scanTicks: number; slot: 'primary' | 'secondary' | 'tertiary' }
/**
 * `ghost` (FI-7 R2, the Fray's Ghost Army, docs/components/ghost.md): a decoy vehicle with no weapon and no collision. It drives toward the nearest enemy structure for `lifetimeSeconds`, and
 * vanishes at the end of that or when an enemy object that is not a ghost comes within `scoutRadius`. It re-checks every `scanTicks`.
 */
export interface GhostConfig { lifetimeSeconds: number; scoutRadius: number; scanTicks: number }
/**
 * An aura sets the weapon bonus condition `condition` on the objects it reaches, or (FI-6b-6) the object status `status` instead; exactly one of the two. `reachFactor` (optional, a Mesh
 * condition aura only) names a second per-player factor (`playerFactor`) that scales this node's reach and radius on top of `mesh.reach`: the node opts in, so a card can widen one node
 * (the Stratos) and leave every other Mesh node alone. `via` (optional, on a node that joins through anchors) names templates of nodes it may also join through: a live node of one of them
 * within `reach`, itself joined through an anchor (the Kite carries the Mesh one hop past a Relay Pylon). One hop only: a node reached through `via` is never itself a way in.
 */
export interface AuraConfig { condition?: string; status?: string; radius: number; reach?: number; anchor?: string; anchors?: string[]; via?: string[]; side?: 'own' | 'enemy'; affectKinds?: string[]; reachFactor?: string }

/** One group a factory sends: `count` objects of `template`. */
export interface ObjectiveSpawnGroup { template: string; count: number }
/** One faction's groups for the factory: the `default`, and a row for each general that has its own (it wins when the holder is that general). */
export interface ObjectiveSpawnRow { faction: string; default: ObjectiveSpawnGroup[]; byGeneral: { general: string; groups: ObjectiveSpawnGroup[] }[] }
/**
 * `objective` (docs/components/objective.md): a capturable map structure (the cannon, the drone tower, the war factory, the solar tower); `role` says which. While nobody holds it (player 0) and
 * `hostileWhileUnheld` is set it auto-targets the units and structures of every player. Once held, `hostileWhenHeld` says whom it fires on: `enemies` (the holder's enemies; the default) or
 * `nonAllies` (every player that is not the holder or an ally of the holder). `heldWeaponSetFlag` names a weapon-set condition that is on exactly while a player holds it, so a second weapon set
 * can replace the unheld one on capture (the cannon); null keeps the same weapons (the drone tower). `claimSeconds` is how long a Levy's claim takes here (absent: the Levy's own). `periodSeconds` and `spawns` are the factory's and are read by the factory role only.
 */
export interface ObjectiveConfig {
  role: 'cannon' | 'droneTower' | 'factory' | 'solar';
  hostileWhileUnheld: boolean;
  hostileWhenHeld?: 'enemies' | 'nonAllies';
  heldWeaponSetFlag: string | null;
  /** How long a Levy's hold-to-claim takes on this structure, in seconds; absent means the Levy's own `seconds`. */
  claimSeconds?: number;
  periodSeconds?: number;
  spawns?: ObjectiveSpawnRow[];
}

export const COMPONENT_CONFIG_DESCRIPTORS_U2050: { readonly [T in SimComponentTypeU2050]: Desc } = {
  'powerUpkeep': { k: 'obj', props: { draw: { k: 'num' } }, optional: [] },
  'lattice': { k: 'obj', props: { range: { k: 'num' }, requiresUpgrade: { k: 'str' } }, optional: [] },
  'heraldField': { k: 'obj', props: { range: { k: 'num' }, scanTicks: { k: 'num' } }, optional: [] },
  'coverShield': { k: 'obj', props: { radius: { k: 'num' }, arcDegrees: { k: 'num' } }, optional: [] },
  'power.blackout': {
    k: 'obj', optional: [],
    props: {
      specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' }, seconds: { k: 'num' },
      categories: { k: 'arr', of: { k: 'obj', optional: [], props: { id: { k: 'str' }, anyKind: { k: 'arr', of: { k: 'str' } }, anyComponent: { k: 'arr', of: { k: 'str' } } } } },
    },
  },
  'jetPack': {
    k: 'obj', optional: ['maxRange'],
    props: {
      specialPower: { k: 'nullable', of: { k: 'str' } }, liftSeconds: { k: 'num' }, cruiseHeight: { k: 'num' }, cruiseSpeed: { k: 'num' }, climbRate: { k: 'num' },
      descentStart: { k: 'num' }, descentSeconds: { k: 'num' }, landingSearchRadius: { k: 'num' }, maxRange: { k: 'num' },
    },
  },
  'heat': {
    k: 'obj', optional: ['startFactor', 'armourAtCap', 'deployedArmourAtCap'],
    props: {
      cap: { k: 'num' }, perShot: { k: 'num' }, coolPerSecond: { k: 'num' }, coolDelaySeconds: { k: 'num' }, resumeFraction: { k: 'num' }, tiers: { k: 'arr', of: { k: 'num' } },
      burnPerSecond: { k: 'num' }, splashRadius: { k: 'num' }, splashShare: { k: 'num' }, crowdStep: { k: 'num' }, coolantUpgrade: { k: 'str' }, coolantFactor: { k: 'num' },
      heatSinkUpgrade: { k: 'str' }, heatSinkCap: { k: 'num' }, coolUpgrade: { k: 'str' },
      startFactor: { k: 'str' }, armourAtCap: { k: 'num' }, deployedArmourAtCap: { k: 'num' },
    },
  },
  'wreck': { k: 'obj', props: { lifetimeSeconds: { k: 'num' }, lifetimeSpanSeconds: { k: 'num' }, breakFraction: { k: 'num' }, startScrap: { k: 'num' } }, optional: ['startScrap'] },
  'wreckOnDeath': { k: 'obj', props: { wreck: { k: 'str' }, scrapFraction: { k: 'num' } }, optional: [] },
  'scrapGather': { k: 'obj', props: { reach: { k: 'num' }, perSecond: { k: 'num' }, autoRadius: { k: 'num' }, moneyPerScrap: { k: 'num' }, dockTake: { k: 'num' }, dockSeconds: { k: 'num' }, dockSeats: { k: 'num' } }, optional: ['dockTake', 'dockSeconds', 'dockSeats'] },
  'scrapKits': { k: 'obj', props: { kits: { k: 'arr', of: { k: 'obj', optional: [], props: { upgrade: { k: 'str' }, scrap: { k: 'num' } } } }, fitAt: { k: 'arr', of: { k: 'str' } }, fitRange: { k: 'num' } }, optional: [] },
  'tap': {
    k: 'obj', optional: ['idleDraw', 'slowPercent'],
    props: {
      effect: { k: 'str' }, limit: { k: 'num' }, flushRange: { k: 'num' }, markScanTicks: { k: 'num' },
      ratePerSecond: { k: 'num' }, disableSeconds: { k: 'num' }, cooldownSeconds: { k: 'num' }, periodTicks: { k: 'num' }, radius: { k: 'num' }, percent: { k: 'num' }, idleDraw: { k: 'num' }, slowPercent: { k: 'num' },
    },
  },
  'scorchField': { k: 'obj', props: { weapon: { k: 'str' }, requiresUpgrade: { k: 'str' } }, optional: [] },
  'wreckTow': { k: 'obj', props: { requiresUpgrade: { k: 'str' }, reach: { k: 'num' }, speedPercent: { k: 'num' }, gap: { k: 'num' }, winchUpgrade: { k: 'str' }, winchSpeedPercent: { k: 'num' }, deliverAt: { k: 'arr', of: { k: 'str' } }, deliverRange: { k: 'num' }, yieldFactor: { k: 'num' }, moneyPerScrap: { k: 'num' }, ownDisabled: { k: 'bool' } }, optional: ['requiresUpgrade', 'winchUpgrade', 'winchSpeedPercent', 'deliverAt', 'deliverRange', 'yieldFactor', 'moneyPerScrap', 'ownDisabled'] },
  'scrapSweep': { k: 'obj', props: { radius: { k: 'num' }, perSecond: { k: 'num' }, moneyPerScrap: { k: 'num' }, scanTicks: { k: 'num' } }, optional: [] },
  'wreckCover': { k: 'obj', props: { radius: { k: 'num' }, scanTicks: { k: 'num' } }, optional: [] },
  'aura': { k: 'obj', props: { condition: { k: 'str' }, status: { k: 'str' }, radius: { k: 'num' }, reach: { k: 'num' }, anchor: { k: 'str' }, anchors: { k: 'arr', of: { k: 'str' } }, via: { k: 'arr', of: { k: 'str' } }, side: { k: 'str' }, affectKinds: { k: 'arr', of: { k: 'str' } }, reachFactor: { k: 'str' } }, optional: ['condition', 'status', 'reach', 'anchor', 'anchors', 'via', 'side', 'affectKinds', 'reachFactor'] },
  'ai.flyingHarvester': COMPONENT_CONFIG_DESCRIPTORS_V2['ai.chinook'],
  'pierce': { k: 'obj', props: { count: { k: 'num' }, width: { k: 'num' }, length: { k: 'num' }, kinds: { k: 'arr', of: { k: 'str' } } }, optional: [] },
  'chain': { k: 'obj', props: { count: { k: 'num' }, radius: { k: 'num' }, falloff: { k: 'num' } }, optional: [] },
  'brace': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, arcDegrees: { k: 'num' }, standUpSeconds: { k: 'num' } }, optional: [] },
  'plow': { k: 'obj', props: { upgrade: { k: 'nullable', of: { k: 'str' } }, arcDegrees: { k: 'num' }, damagePercent: { k: 'num' } }, optional: [] },
  'shield': { k: 'obj', props: { capacity: { k: 'num' }, rechargePerSecond: { k: 'num' }, delaySeconds: { k: 'num' } }, optional: [] },
  'overwatch': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, primeSeconds: { k: 'num' }, primedCondition: { k: 'str' }, groundKinds: { k: 'arr', of: { k: 'str' } } }, optional: [] },
  'blink': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, range: { k: 'num' } }, optional: [] },
  'override': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, range: { k: 'num' }, seconds: { k: 'num' }, requireKinds: { k: 'arr', of: { k: 'str' } }, excludeKinds: { k: 'arr', of: { k: 'str' } } }, optional: [] },
  'holdToClaim': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, seconds: { k: 'num' }, standRange: { k: 'num' }, contestRange: { k: 'num' }, scanTicks: { k: 'num' }, crewsUpgrade: { k: 'str' }, crewsFactor: { k: 'num' }, excludeKinds: { k: 'arr', of: { k: 'str' } } }, optional: [] },
  'recall': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, destinationKinds: { k: 'arr', of: { k: 'str' } }, spread: { k: 'num' } }, optional: [] },
  'tether': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, mode: { k: 'str' }, range: { k: 'num' }, seconds: { k: 'num' }, leash: { k: 'num' }, pullSpeed: { k: 'num' }, anyKinds: { k: 'arr', of: { k: 'str' } }, excludeKinds: { k: 'arr', of: { k: 'str' } }, auto: { k: 'num' }, reloadSeconds: { k: 'num' } }, optional: ['auto', 'reloadSeconds'] },
  'perch': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, searchRadius: { k: 'num' }, condition: { k: 'str' } }, optional: [] },
  'meshReload': { k: 'obj', props: { intervalSeconds: { k: 'num' }, condition: { k: 'str' } }, optional: [] },
  'crushBlade': { k: 'obj', props: { reach: { k: 'num' }, scanTicks: { k: 'num' }, kinds: { k: 'arr', of: { k: 'str' } } }, optional: [] },
  'ramCharge': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, seconds: { k: 'num' }, speedFactor: { k: 'num' }, crusherLevel: { k: 'num' }, reach: { k: 'num' } }, optional: [] },
  'exchange': { k: 'obj', props: { source: { k: 'str' }, periodSeconds: { k: 'num' }, rate: { k: 'num' }, reserve: { k: 'num' }, perSecond: { k: 'num' }, surplusCap: { k: 'num' }, heatPerSecond: { k: 'num' }, specialPower: { k: 'nullable', of: { k: 'str' } }, limit: { k: 'num' }, requiresUpgrade: { k: 'str' } }, optional: ['reserve', 'perSecond', 'surplusCap', 'heatPerSecond', 'specialPower', 'limit', 'requiresUpgrade'] },
  'loiter': { k: 'obj', props: { radius: { k: 'num' }, lifetimeSeconds: { k: 'num' }, scanTicks: { k: 'num' }, slot: { k: 'str' } }, optional: [] },
  'projector': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, wall: { k: 'str' }, forward: { k: 'num' } }, optional: [] },
  'unpack': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, into: { k: 'nullable', of: { k: 'str' } }, seconds: { k: 'num' }, always: { k: 'bool' }, fastUpgrade: { k: 'nullable', of: { k: 'str' } }, carry: { k: 'bool' } }, optional: ['fastUpgrade', 'carry'] },
  'pack': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, into: { k: 'nullable', of: { k: 'str' } }, seconds: { k: 'num' }, always: { k: 'bool' }, fastUpgrade: { k: 'nullable', of: { k: 'str' } }, carry: { k: 'bool' } }, optional: ['fastUpgrade', 'carry'] },
  'lineRun': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, slot: { k: 'str' }, bombs: { k: 'num' }, leadIn: { k: 'num' }, arriveWithin: { k: 'num' } }, optional: [] },
  'upgrade.baseShield': extend(mux, { radius: { k: 'num' } }),
  'shieldBreaker': { k: 'obj', props: { scope: { k: 'str' } }, optional: [] },
  'flashover': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, range: { k: 'num' }, seconds: { k: 'num' } }, optional: [] },
  'auditMark': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, range: { k: 'num' }, seconds: { k: 'num' }, percent: { k: 'num' } }, optional: [] },
  'frontShield': { k: 'obj', props: { percent: { k: 'num' }, arcDegrees: { k: 'num' } }, optional: [] },
  'drillFeed': { k: 'obj', props: { supply: { k: 'num' }, seconds: { k: 'num' } }, optional: [] },
  'silence': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, radius: { k: 'num' }, seconds: { k: 'num' } }, optional: [] },
  'garrisonSurvive': { k: 'obj', props: { clearImmuneUpgrade: { k: 'str' } }, optional: [] },
  'latch': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, seconds: { k: 'num' }, landRange: { k: 'num' } }, optional: [] },
  'launchPassenger': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } } }, optional: [] },
  'power.thermalPurge': { k: 'obj', props: { specialPower: { k: 'str' }, weapon: { k: 'str' } }, optional: [] },
  'chargeRider': { k: 'obj', props: { offsetZ: { k: 'num' } }, optional: [] },
  'power.heatSet': {
    k: 'obj', optional: [],
    props: {
      specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' },
      radius: { k: 'num' }, mode: { k: 'str' },
    },
  },
  'eatWreck': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, reach: { k: 'num' }, workSeconds: { k: 'num' }, healthFraction: { k: 'num' } }, optional: [] },
  'resurrect': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, range: { k: 'num' }, channelSeconds: { k: 'num' }, healthFraction: { k: 'num' }, refuseKinds: { k: 'arr', of: { k: 'str' } } }, optional: [] },
  'bore': {
    k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, template: { k: 'str' }, weapon: { k: 'str' }, drillSeconds: { k: 'num' }, speed: { k: 'num' }, reach: { k: 'num' }, unitFraction: { k: 'num' } }, optional: [],
  },
  'visionHook': { k: 'obj', props: { blind: { k: 'num' }, band: { k: 'num' } }, optional: ['blind', 'band'] },
  'power.lineSpawn': {
    k: 'obj', optional: ['count', 'spacing'],
    props: {
      specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' },
      template: { k: 'str' }, count: { k: 'num' }, spacing: { k: 'num' }, stepTicks: { k: 'num' },
    },
  },
  'slowField': { k: 'obj', props: { radius: { k: 'num' }, speedPercent: { k: 'num' }, scanMs: { k: 'num' } }, optional: [] },
  'contagion': { k: 'obj', props: { radius: { k: 'num' }, damagePerSecond: { k: 'num' }, durationSeconds: { k: 'num' }, spreadRange: { k: 'num' }, spreadPerSecond: { k: 'num' }, maxGenerations: { k: 'num' }, disableSeconds: { k: 'num' } }, optional: [] },
  'power.dropSite': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, template: { k: 'str' } }, optional: [] },
  'power.recallUnits': {
    k: 'obj', optional: [],
    props: {
      specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' },
      maxUnits: { k: 'num' }, hubTemplate: { k: 'str' }, spread: { k: 'num' },
    },
  },
  'power.scrapRepair': {
    k: 'obj', optional: [],
    props: {
      specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' },
      radius: { k: 'num' }, durationSeconds: { k: 'num' }, healFractionPerSecond: { k: 'num' }, healthPerScrap: { k: 'num' }, minScrap: { k: 'num' }, kind: { k: 'str' },
    },
  },
  'ghost': { k: 'obj', props: { lifetimeSeconds: { k: 'num' }, scoutRadius: { k: 'num' }, scanTicks: { k: 'num' } }, optional: [] },
  'power.nullCard': {
    k: 'obj', optional: ['percentPerSecond'],
    props: {
      specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' },
      effect: { k: 'str' }, seconds: { k: 'num' }, offlineSeconds: { k: 'num' }, percentPerSecond: { k: 'num' },
    },
  },
  'hardLight': { k: 'obj', props: {}, optional: [] },
  'escortLaser': {
    k: 'obj', optional: [],
    props: {
      weapon: { k: 'nullable', of: { k: 'str' } }, primaryTargetTypes: { k: 'arr', of: { k: 'str' } }, secondaryTargetTypes: { k: 'arr', of: { k: 'str' } },
      scanRateMs: { k: 'num' }, scanRange: { k: 'num' }, predictTargetVelocityFactor: { k: 'num' },
    },
  },
  'interceptorDefense': {
    k: 'obj', optional: [],
    props: {
      weapon: { k: 'nullable', of: { k: 'str' } }, primaryTargetTypes: { k: 'arr', of: { k: 'str' } }, secondaryTargetTypes: { k: 'arr', of: { k: 'str' } },
      scanRateMs: { k: 'num' }, scanRange: { k: 'num' }, predictTargetVelocityFactor: { k: 'num' }, slot: { k: 'str' },
    },
  },
  'aaPointDefense': {
    k: 'obj', optional: [],
    props: {
      weapon: { k: 'nullable', of: { k: 'str' } }, primaryTargetTypes: { k: 'arr', of: { k: 'str' } }, secondaryTargetTypes: { k: 'arr', of: { k: 'str' } },
      scanRateMs: { k: 'num' }, scanRange: { k: 'num' }, predictTargetVelocityFactor: { k: 'num' }, slot: { k: 'nullable', of: { k: 'str' } }, clearRange: { k: 'num' },
    },
  },
  'dropCover': { k: 'obj', props: {}, optional: [] },
  'upgrade.ablativeLayer': extend(mux, { layerPercent: { k: 'num' } }),
  'domeShield': {
    k: 'obj', optional: [],
    props: {
      radius: { k: 'num' }, capacity: { k: 'num' }, rechargePerSecond: { k: 'num' }, delaySeconds: { k: 'num' }, interceptCost: { k: 'num' }, interceptKinds: { k: 'arr', of: { k: 'str' } },
    },
  },
  'power.strikeCorridor': {
    k: 'obj', optional: ['maxCount'],
    props: {
      specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' },
      template: { k: 'str' }, count: { k: 'num' }, stepTicks: { k: 'num' }, spacing: { k: 'num' }, minLength: { k: 'num' }, maxLength: { k: 'num' }, maxCount: { k: 'num' },
    },
  },
  'strikeRun': { k: 'obj', props: { slot: { k: 'str' } }, optional: [] },
  'power.totalNetwork': {
    k: 'obj', optional: [],
    props: { specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' }, seconds: { k: 'num' } },
  },
  'power.standFast': {
    k: 'obj', optional: [],
    props: { specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' }, seconds: { k: 'num' } },
  },
  'standFast': { k: 'obj', props: { target: { k: 'str' } }, optional: [] },
  'objective': {
    k: 'obj', optional: ['hostileWhenHeld', 'claimSeconds', 'periodSeconds', 'spawns'],
    props: {
      role: { k: 'enum', values: ['cannon', 'droneTower', 'factory', 'solar'] }, hostileWhileUnheld: { k: 'bool' }, hostileWhenHeld: { k: 'enum', values: ['enemies', 'nonAllies'] },
      heldWeaponSetFlag: { k: 'nullable', of: { k: 'str' } }, claimSeconds: { k: 'num' }, periodSeconds: { k: 'num' },
      spawns: {
        k: 'arr', of: {
          k: 'obj', optional: [],
          props: {
            faction: { k: 'str' },
            default: { k: 'arr', of: { k: 'obj', optional: [], props: { template: { k: 'str' }, count: { k: 'num' } } } },
            byGeneral: { k: 'arr', of: { k: 'obj', optional: [], props: { general: { k: 'str' }, groups: { k: 'arr', of: { k: 'obj', optional: [], props: { template: { k: 'str' }, count: { k: 'num' } } } } } } },
          },
        },
      },
    },
  },
  'strikeSight': { k: 'obj', props: { radius: { k: 'num' } }, optional: [] },
  'poweredWeaponMode': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, extraDraw: { k: 'num' }, weaponSetCondition: { k: 'str' } }, optional: [] },
  'infantryPass': { k: 'obj', props: {}, optional: [] },
  'weaponMode': { k: 'obj', props: { specialPower: { k: 'nullable', of: { k: 'str' } }, weaponSetCondition: { k: 'str' } }, optional: [] },
  'crowd': { k: 'obj', props: { radius: { k: 'num' }, scanMs: { k: 'num' }, steps: { k: 'arr', of: { k: 'num' } } }, optional: [] },
  'heatDraw': { k: 'obj', props: { perSecond: { k: 'num' }, radius: { k: 'num' } }, optional: [] },
  'kilnFire': { k: 'obj', props: { durationFactor: { k: 'str' }, radiusFactor: { k: 'str' }, friendlyHeatFactor: { k: 'str' } }, optional: ['durationFactor', 'radiusFactor', 'friendlyHeatFactor'] },
  'upgrade.speed': extend(mux, { factor: { k: 'num' } }),
  'unbroken': { k: 'obj', props: {}, optional: [] },
  'wreckRepair': { k: 'obj', props: { radius: { k: 'num' }, healPercent: { k: 'num' }, scrapPerSecond: { k: 'num' } }, optional: [] },
  'wreckGuise': { k: 'obj', props: { template: { k: 'str' } }, optional: [] },
  'mirage': { k: 'obj', props: { radius: { k: 'num' }, scanTicks: { k: 'num' }, quietSeconds: { k: 'num' }, maxSpeedPercent: { k: 'num' }, radiusFactor: { k: 'str' } }, optional: ['radiusFactor'] },
  'campSnare': { k: 'obj', props: { template: { k: 'str' }, requiresUpgrade: { k: 'str' }, offset: { k: 'num' } }, optional: [] },
  'tickRestock': { k: 'obj', props: { template: { k: 'str' }, seconds: { k: 'num' }, max: { k: 'num' }, intervalFactor: { k: 'str' } }, optional: ['intervalFactor'] },
  'scrapPrice': { k: 'obj', props: { scrap: { k: 'num' } }, optional: [] },
  'power.scrapDetonation': {
    k: 'obj', optional: [],
    props: { specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' }, radius: { k: 'num' }, damage: { k: 'num' }, damageRadius: { k: 'num' } },
  },
  'power.turncoat': {
    k: 'obj', optional: [],
    props: { specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' }, radius: { k: 'num' }, count: { k: 'num' }, healthFraction: { k: 'num' } },
  },
  'mobilise': { k: 'obj', props: { template: { k: 'str' } }, optional: [] },
  'power.unbroken': {
    k: 'obj', optional: [],
    props: { specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' }, seconds: { k: 'num' } },
  },
  'power.totalMobilisation': {
    k: 'obj', optional: [],
    props: { specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' }, seconds: { k: 'num' } },
  },
  'finalNotice': { k: 'obj', props: {}, optional: [] },
  'power.finalNotice': {
    k: 'obj', optional: [],
    props: { specialPower: { k: 'nullable', of: { k: 'str' } }, startsPaused: { k: 'bool' }, scriptedSpecialPowerOnly: { k: 'bool' }, seconds: { k: 'num' } },
  },
  'lienDrain': { k: 'obj', props: { drain: { k: 'num' }, seconds: { k: 'num' } }, optional: [] },
};

export function validateComponentConfigU2050(type: string, config: unknown): ComponentConfigValidation {
  if (!isSimComponentTypeU2050(type)) return { ok: false, errors: [{ path: '', message: `not a 2050 component type: ${type}` }] };
  if (typeof config !== 'object' || config === null || Array.isArray(config)) return { ok: false, errors: [{ path: '', message: 'expected an object' }] };
  const base = validateWithDescriptor(COMPONENT_CONFIG_DESCRIPTORS_U2050[type], config);
  if (!base.ok) return base;
  if (type === 'weaponMode' && (config as WeaponModeConfig).weaponSetCondition.trim() === '') return { ok: false, errors: [{ path: 'weaponSetCondition', message: 'expected a nonempty condition' }] };
  if (type === 'poweredWeaponMode') {
    const c = config as PoweredWeaponModeConfig;
    if (!Number.isSafeInteger(c.extraDraw) || c.extraDraw < 1) return { ok: false, errors: [{ path: 'extraDraw', message: 'expected a positive integer' }] };
    if (c.weaponSetCondition.trim() === '') return { ok: false, errors: [{ path: 'weaponSetCondition', message: 'expected a nonempty condition' }] };
  }
  if (type === 'crowd') {
    const c = config as unknown as CrowdConfig;
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (!(c.scanMs > 0)) return { ok: false, errors: [{ path: 'scanMs', message: 'expected a positive number' }] };
    if (c.steps.length === 0 || c.steps.some((n, i) => !Number.isInteger(n) || n < 1 || (i > 0 && n <= c.steps[i - 1]!))) return { ok: false, errors: [{ path: 'steps', message: 'expected a nonempty list of rising positive integers' }] };
  }
  if (type === 'powerUpkeep' && !Number.isInteger((config as { draw?: unknown }).draw)) return { ok: false, errors: [{ path: 'draw', message: 'expected an integer' }] };
  if (type === 'lattice' && !((config as { range: number }).range > 0)) return { ok: false, errors: [{ path: 'range', message: 'expected a positive number' }] };
  if (type === 'heraldField') {
    const c = config as { range: number; scanTicks: number };
    if (!(c.range > 0)) return { ok: false, errors: [{ path: 'range', message: 'expected a positive number' }] };
    if (!Number.isInteger(c.scanTicks) || c.scanTicks < 1) return { ok: false, errors: [{ path: 'scanTicks', message: 'expected an integer of at least 1' }] };
  }
  if (type === 'coverShield') {
    const c = config as { radius: number; arcDegrees: number };
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (!(c.arcDegrees > 0 && c.arcDegrees <= 360)) return { ok: false, errors: [{ path: 'arcDegrees', message: 'expected a number above 0 and at most 360' }] };
  }
  if (type === 'jetPack') {
    const c = config as unknown as Record<string, number>;
    for (const f of ['liftSeconds', 'cruiseHeight', 'cruiseSpeed', 'climbRate', 'descentSeconds', 'landingSearchRadius']) {
      if (!((c[f] as number) > 0)) return { ok: false, errors: [{ path: f, message: 'expected a positive number' }] };
    }
    if (!((c['descentStart'] as number) >= 0)) return { ok: false, errors: [{ path: 'descentStart', message: 'expected a number of at least 0' }] };
    if (c['maxRange'] !== undefined && !((c['maxRange'] as number) > 0)) return { ok: false, errors: [{ path: 'maxRange', message: 'expected a positive number' }] };
  }
  if (type === 'heat') {
    const c = config as unknown as HeatConfig;
    for (const f of ['cap', 'perShot']) if (!((c as unknown as Record<string, number>)[f]! > 0)) return { ok: false, errors: [{ path: f, message: 'expected a positive number' }] };
    for (const f of ['coolPerSecond', 'coolDelaySeconds', 'burnPerSecond', 'splashRadius', 'splashShare', 'crowdStep', 'heatSinkCap']) {
      if (!((c as unknown as Record<string, number>)[f]! >= 0)) return { ok: false, errors: [{ path: f, message: 'expected a number of at least 0' }] };
    }
    if (!(c.resumeFraction >= 0 && c.resumeFraction < 1)) return { ok: false, errors: [{ path: 'resumeFraction', message: 'expected a number from 0 up to, not including, 1' }] };
    if (!(c.coolantFactor >= 0 && c.coolantFactor <= 1)) return { ok: false, errors: [{ path: 'coolantFactor', message: 'expected a number from 0 to 1' }] };
    if (c.startFactor !== undefined && (typeof c.startFactor !== 'string' || c.startFactor === '')) return { ok: false, errors: [{ path: 'startFactor', message: 'expected a factor name' }] };
    for (const f of ['armourAtCap', 'deployedArmourAtCap'] as const) {
      const v = c[f];
      if (v !== undefined && !(v >= 0 && v <= 1)) return { ok: false, errors: [{ path: f, message: 'expected a number from 0 to 1' }] };
    }
    if (c.tiers.some((t, i) => !(t > 0 && t < 1) || (i > 0 && t <= (c.tiers[i - 1] as number)))) return { ok: false, errors: [{ path: 'tiers', message: 'expected fractions of the cap above 0 and below 1, rising' }] };
  }
  if (type === 'wreck') {
    const c = config as unknown as WreckConfig;
    if (!(c.lifetimeSeconds > 0)) return { ok: false, errors: [{ path: 'lifetimeSeconds', message: 'expected a positive number' }] };
    if (!(c.lifetimeSpanSeconds >= 0)) return { ok: false, errors: [{ path: 'lifetimeSpanSeconds', message: 'expected a number of at least 0' }] };
    if (!(c.breakFraction >= 0 && c.breakFraction < 1)) return { ok: false, errors: [{ path: 'breakFraction', message: 'expected a number from 0 up to, not including, 1' }] };
    if (c.startScrap !== undefined && !(c.startScrap >= 0)) return { ok: false, errors: [{ path: 'startScrap', message: 'expected a number of at least 0' }] };
  }
  if (type === 'wreckOnDeath') {
    const c = config as unknown as WreckOnDeathConfig;
    if (c.wreck === '') return { ok: false, errors: [{ path: 'wreck', message: 'expected a template id' }] };
    if (!(c.scrapFraction >= 0)) return { ok: false, errors: [{ path: 'scrapFraction', message: 'expected a number of at least 0' }] };
  }
  if (type === 'scrapGather') {
    const c = config as unknown as ScrapGatherConfig;
    if (!Number.isInteger(c.perSecond) || c.perSecond < 1) return { ok: false, errors: [{ path: 'perSecond', message: 'expected an integer of at least 1' }] };
    if (!(c.reach > 0)) return { ok: false, errors: [{ path: 'reach', message: 'expected a positive number' }] };
    if (!(c.autoRadius >= 0)) return { ok: false, errors: [{ path: 'autoRadius', message: 'expected a number of at least 0' }] };
    if (!(c.moneyPerScrap >= 0)) return { ok: false, errors: [{ path: 'moneyPerScrap', message: 'expected a number of at least 0' }] };
    const dock = [c.dockTake, c.dockSeconds, c.dockSeats].filter((v) => v !== undefined).length;
    if (dock !== 0 && dock !== 3) return { ok: false, errors: [{ path: 'dockTake', message: 'dockTake, dockSeconds and dockSeats go together' }] };
    for (const k of ['dockTake', 'dockSeconds', 'dockSeats'] as const) {
      if (c[k] !== undefined && !(Number.isInteger(c[k]) && (c[k] as number) >= 1)) return { ok: false, errors: [{ path: k, message: 'expected an integer of at least 1' }] };
    }
  }
  if (type === 'wreckTow') {
    const c = config as unknown as WreckTowConfig;
    if (c.requiresUpgrade === '') return { ok: false, errors: [{ path: 'requiresUpgrade', message: 'expected an upgrade id' }] };
    if (!(c.reach > 0)) return { ok: false, errors: [{ path: 'reach', message: 'expected a positive number' }] };
    if (!(c.speedPercent > 0 && c.speedPercent <= 100)) return { ok: false, errors: [{ path: 'speedPercent', message: 'expected a number above 0 up to 100' }] };
    if (!(c.gap >= 0)) return { ok: false, errors: [{ path: 'gap', message: 'expected a number of at least 0' }] };
    if ((c.winchUpgrade === undefined) !== (c.winchSpeedPercent === undefined)) return { ok: false, errors: [{ path: 'winchUpgrade', message: 'winchUpgrade and winchSpeedPercent go together' }] };
    if (c.winchSpeedPercent !== undefined && !(c.winchSpeedPercent > 0 && c.winchSpeedPercent <= 100)) return { ok: false, errors: [{ path: 'winchSpeedPercent', message: 'expected a number above 0 up to 100' }] };
    const yields = [c.deliverAt, c.deliverRange, c.yieldFactor, c.moneyPerScrap].filter((v) => v !== undefined).length;
    if (yields !== 0 && yields !== 4) return { ok: false, errors: [{ path: 'deliverAt', message: 'deliverAt, deliverRange, yieldFactor and moneyPerScrap go together' }] };
    if (c.deliverRange !== undefined && !(c.deliverRange > 0)) return { ok: false, errors: [{ path: 'deliverRange', message: 'expected a positive number' }] };
    if (c.yieldFactor !== undefined && !(c.yieldFactor >= 0)) return { ok: false, errors: [{ path: 'yieldFactor', message: 'expected a number of at least 0' }] };
    if (c.moneyPerScrap !== undefined && !(c.moneyPerScrap >= 0)) return { ok: false, errors: [{ path: 'moneyPerScrap', message: 'expected a number of at least 0' }] };
  }
  if (type === 'scrapSweep') {
    const c = config as unknown as ScrapSweepConfig;
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (!Number.isInteger(c.perSecond) || c.perSecond < 1) return { ok: false, errors: [{ path: 'perSecond', message: 'expected an integer of at least 1' }] };
    if (!(c.moneyPerScrap >= 0)) return { ok: false, errors: [{ path: 'moneyPerScrap', message: 'expected a number of at least 0' }] };
    if (!Number.isInteger(c.scanTicks) || c.scanTicks < 1) return { ok: false, errors: [{ path: 'scanTicks', message: 'expected an integer of at least 1' }] };
  }
  if (type === 'wreckCover') {
    const c = config as unknown as WreckCoverConfig;
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (!Number.isInteger(c.scanTicks) || c.scanTicks < 1) return { ok: false, errors: [{ path: 'scanTicks', message: 'expected an integer of at least 1' }] };
  }
  if (type === 'scrapKits') {
    const c = config as unknown as ScrapKitsConfig;
    if (c.fitAt.length === 0) return { ok: false, errors: [{ path: 'fitAt', message: 'expected at least one template or role to fit beside' }] };
    if (!(c.fitRange > 0)) return { ok: false, errors: [{ path: 'fitRange', message: 'expected a positive number' }] };
    for (let i = 0; i < c.kits.length; i++) {
      const k = c.kits[i] as { scrap: number };
      if (!Number.isInteger(k.scrap) || k.scrap < 1) return { ok: false, errors: [{ path: `kits.${i}.scrap`, message: 'expected an integer of at least 1' }] };
    }
  }
  if (type === 'upgrade.ablativeLayer' && !((config as unknown as AblativeLayerConfig).layerPercent > 0)) return { ok: false, errors: [{ path: 'layerPercent', message: 'expected a positive number' }] };
  if (type === 'upgrade.baseShield' && !((config as unknown as BaseShieldConfig).radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
  if (type === 'shieldBreaker') {
    const c = config as unknown as ShieldBreakerConfig;
    if (c.scope !== 'area' && c.scope !== 'all') return { ok: false, errors: [{ path: 'scope', message: 'expected area or all' }] };
  }
  if (type === 'strikeSight' && !((config as unknown as StrikeSightConfig).radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
  if (type === 'aura') {
    const c = config as unknown as AuraConfig;
    if (c.condition === '') return { ok: false, errors: [{ path: 'condition', message: 'expected a condition name' }] };
    if (c.status === '' || (c.status !== undefined && !(STATUS_NAMES as readonly string[]).includes(c.status))) return { ok: false, errors: [{ path: 'status', message: 'expected an object status name' }] };
    if ((c.condition === undefined) === (c.status === undefined)) return { ok: false, errors: [{ path: 'condition', message: 'expected exactly one of condition and status' }] };
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (c.reach !== undefined && !(c.reach >= 0)) return { ok: false, errors: [{ path: 'reach', message: 'expected a number of at least 0' }] };
    if (c.anchor === '') return { ok: false, errors: [{ path: 'anchor', message: 'expected a template id' }] };
    if ((c.anchor !== undefined || c.anchors !== undefined) && c.reach === undefined) return { ok: false, errors: [{ path: 'reach', message: 'an anchored aura needs a reach' }] };
    if (c.via !== undefined && (c.via.length === 0 || c.via.some((t) => t === ''))) return { ok: false, errors: [{ path: 'via', message: 'expected template ids' }] };
    if (c.via !== undefined && c.anchor === undefined && c.anchors === undefined) return { ok: false, errors: [{ path: 'via', message: 'a node joins through other nodes only when it also has an anchor' }] };
    if (c.side !== undefined && c.side !== 'own' && c.side !== 'enemy') return { ok: false, errors: [{ path: 'side', message: 'expected own or enemy' }] };
    if (c.reachFactor === '') return { ok: false, errors: [{ path: 'reachFactor', message: 'expected a factor name' }] };
    if (c.reachFactor !== undefined && c.condition !== 'mesh') return { ok: false, errors: [{ path: 'reachFactor', message: 'only a Mesh (condition mesh) aura reads a reach factor' }] };
  }
  if (type === 'pierce') {
    const c = config as unknown as PierceConfig;
    if (!Number.isInteger(c.count) || c.count < 2) return { ok: false, errors: [{ path: 'count', message: 'expected an integer of at least 2 (the victim counts)' }] };
    if (!(c.width > 0)) return { ok: false, errors: [{ path: 'width', message: 'expected a positive number' }] };
    if (!(c.length > 0)) return { ok: false, errors: [{ path: 'length', message: 'expected a positive number' }] };
    if (c.kinds.length === 0) return { ok: false, errors: [{ path: 'kinds', message: 'expected at least one kind' }] };
  }
  if (type === 'chain') {
    const c = config as unknown as ChainConfig;
    if (!Number.isInteger(c.count) || c.count < 2) return { ok: false, errors: [{ path: 'count', message: 'expected an integer of at least 2 (the first target counts)' }] };
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (!(c.falloff >= 0 && c.falloff * (c.count - 1) < 1)) return { ok: false, errors: [{ path: 'falloff', message: 'expected a fraction at least 0 that leaves the last hit above 0' }] };
  }
  if (type === 'brace') {
    const c = config as unknown as BraceConfig;
    if (!(c.arcDegrees > 0 && c.arcDegrees <= 360)) return { ok: false, errors: [{ path: 'arcDegrees', message: 'expected a number above 0 and at most 360' }] };
    if (!(c.standUpSeconds >= 0)) return { ok: false, errors: [{ path: 'standUpSeconds', message: 'expected a number of at least 0' }] };
  }
  if (type === 'plow') {
    const c = config as unknown as PlowConfig;
    if (!(c.arcDegrees > 0 && c.arcDegrees <= 360)) return { ok: false, errors: [{ path: 'arcDegrees', message: 'expected a number above 0 and at most 360' }] };
    if (!(c.damagePercent >= 0 && c.damagePercent <= 100)) return { ok: false, errors: [{ path: 'damagePercent', message: 'expected a number from 0 to 100' }] };
  }
  if (type === 'shield') {
    const c = config as unknown as ShieldConfig;
    if (!(c.capacity > 0)) return { ok: false, errors: [{ path: 'capacity', message: 'expected a positive number' }] };
    if (!(c.rechargePerSecond >= 0)) return { ok: false, errors: [{ path: 'rechargePerSecond', message: 'expected a number of at least 0' }] };
    if (!(c.delaySeconds >= 0)) return { ok: false, errors: [{ path: 'delaySeconds', message: 'expected a number of at least 0' }] };
  }
  if (type === 'domeShield') {
    const c = config as unknown as DomeShieldConfig;
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (!(c.capacity > 0)) return { ok: false, errors: [{ path: 'capacity', message: 'expected a positive number' }] };
    if (!(c.rechargePerSecond >= 0)) return { ok: false, errors: [{ path: 'rechargePerSecond', message: 'expected a number of at least 0' }] };
    if (!(c.delaySeconds >= 0)) return { ok: false, errors: [{ path: 'delaySeconds', message: 'expected a number of at least 0' }] };
    if (!(c.interceptCost >= 0)) return { ok: false, errors: [{ path: 'interceptCost', message: 'expected a number of at least 0' }] };
  }
  if (type === 'standFast') {
    const target = (config as unknown as StandFastConfig).target;
    if (target !== 'health' && target !== 'dome') return { ok: false, errors: [{ path: 'target', message: 'expected "health" or "dome"' }] };
  }
  if (type === 'power.standFast' && !((config as unknown as StandFastPowerConfig).seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
  if (type === 'overwatch') {
    const c = config as unknown as OverwatchConfig;
    if (!(c.primeSeconds > 0)) return { ok: false, errors: [{ path: 'primeSeconds', message: 'expected a positive number' }] };
    if (c.primedCondition === '') return { ok: false, errors: [{ path: 'primedCondition', message: 'expected a condition name' }] };
  }
  if (type === 'blink') {
    const c = config as unknown as BlinkConfig;
    if (!(c.range > 0)) return { ok: false, errors: [{ path: 'range', message: 'expected a positive number' }] };
  }
  if (type === 'override') {
    const c = config as unknown as OverrideConfig;
    if (!(c.range > 0)) return { ok: false, errors: [{ path: 'range', message: 'expected a positive number' }] };
    if (!(c.seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
  }
  if (type === 'holdToClaim') {
    const c = config as unknown as HoldToClaimConfig;
    if (!(c.seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
    if (!(c.standRange > 0)) return { ok: false, errors: [{ path: 'standRange', message: 'expected a positive number' }] };
    if (!(c.contestRange > 0)) return { ok: false, errors: [{ path: 'contestRange', message: 'expected a positive number' }] };
    if (!Number.isInteger(c.scanTicks) || c.scanTicks < 1) return { ok: false, errors: [{ path: 'scanTicks', message: 'expected a whole number of at least 1' }] };
    if (!(c.crewsFactor >= 1)) return { ok: false, errors: [{ path: 'crewsFactor', message: 'expected a number of at least 1' }] };
  }
  if (type === 'unpack' || type === 'pack') {
    const c = config as unknown as PackConfig;
    if (!(c.seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
    if (c.into !== null && c.into.length === 0) return { ok: false, errors: [{ path: 'into', message: 'expected a template id or null' }] };
    if (c.fastUpgrade !== undefined && c.fastUpgrade !== null && c.fastUpgrade.length === 0) return { ok: false, errors: [{ path: 'fastUpgrade', message: 'expected an upgrade id or null' }] };
  }
  if (type === 'recall') {
    const c = config as unknown as RecallConfig;
    if (c.destinationKinds.length === 0) return { ok: false, errors: [{ path: 'destinationKinds', message: 'expected at least one kind' }] };
    if (!(c.spread >= 0)) return { ok: false, errors: [{ path: 'spread', message: 'expected zero or a positive number' }] };
  }
  if (type === 'projector') {
    const c = config as unknown as ProjectorConfig;
    if (c.wall === '') return { ok: false, errors: [{ path: 'wall', message: 'expected a template id' }] };
    if (!(c.forward > 0)) return { ok: false, errors: [{ path: 'forward', message: 'expected a positive number' }] };
  }
  if (type === 'latch') {
    const c = config as unknown as LatchConfig;
    if (!(c.seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
    if (!(c.landRange > 0)) return { ok: false, errors: [{ path: 'landRange', message: 'expected a positive number' }] };
  }
  if (type === 'bore') {
    const c = config as unknown as BoreConfig;
    if (c.template === '') return { ok: false, errors: [{ path: 'template', message: 'expected a template id' }] };
    if (c.weapon === '') return { ok: false, errors: [{ path: 'weapon', message: 'expected a weapon id' }] };
    if (!(c.drillSeconds >= 0)) return { ok: false, errors: [{ path: 'drillSeconds', message: 'expected zero or a positive number' }] };
    if (!(c.speed > 0)) return { ok: false, errors: [{ path: 'speed', message: 'expected a positive number' }] };
    if (!(c.reach > 0)) return { ok: false, errors: [{ path: 'reach', message: 'expected a positive number' }] };
    if (!(c.unitFraction >= 0 && c.unitFraction <= 1)) return { ok: false, errors: [{ path: 'unitFraction', message: 'expected a fraction from 0 to 1' }] };
  }
  if (type === 'slowField') {
    const c = config as unknown as SlowFieldConfig;
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (!(c.speedPercent > 0 && c.speedPercent < 100)) return { ok: false, errors: [{ path: 'speedPercent', message: 'expected a percent above 0 and below 100' }] };
    if (!(c.scanMs > 0)) return { ok: false, errors: [{ path: 'scanMs', message: 'expected a positive number' }] };
  }
  if (type === 'contagion') {
    const c = config as unknown as ContagionConfig;
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (!(c.damagePerSecond > 0)) return { ok: false, errors: [{ path: 'damagePerSecond', message: 'expected a positive number' }] };
    if (!Number.isInteger(c.durationSeconds) || c.durationSeconds < 1) return { ok: false, errors: [{ path: 'durationSeconds', message: 'expected an integer of at least 1' }] };
    if (!(c.spreadRange >= 0)) return { ok: false, errors: [{ path: 'spreadRange', message: 'expected zero or more' }] };
    if (!Number.isInteger(c.spreadPerSecond) || c.spreadPerSecond < 0) return { ok: false, errors: [{ path: 'spreadPerSecond', message: 'expected an integer of zero or more' }] };
    if (!Number.isInteger(c.maxGenerations) || c.maxGenerations < 0) return { ok: false, errors: [{ path: 'maxGenerations', message: 'expected an integer of zero or more' }] };
    if (!(c.disableSeconds >= 0)) return { ok: false, errors: [{ path: 'disableSeconds', message: 'expected zero or more' }] };
  }
  if (type === 'power.recallUnits') {
    const c = config as unknown as RecallUnitsConfig;
    if (!Number.isInteger(c.maxUnits) || c.maxUnits < 1) return { ok: false, errors: [{ path: 'maxUnits', message: 'expected an integer of at least 1' }] };
    if (c.hubTemplate === '') return { ok: false, errors: [{ path: 'hubTemplate', message: 'expected a template id' }] };
    if (!(c.spread >= 0)) return { ok: false, errors: [{ path: 'spread', message: 'expected zero or a positive number' }] };
  }
  if (type === 'visionHook') {
    const c = config as unknown as VisionHookConfig;
    if ((c.blind === undefined) === (c.band === undefined)) return { ok: false, errors: [{ path: 'blind', message: 'expected exactly one of blind and band' }] };
    if (c.blind !== undefined && !(c.blind > 0 && c.blind < 1)) return { ok: false, errors: [{ path: 'blind', message: 'expected a sight factor above 0 and below 1' }] };
    if (c.band !== undefined && !(c.band > 0)) return { ok: false, errors: [{ path: 'band', message: 'expected a positive radius' }] };
  }
  if (type === 'power.lineSpawn') {
    const c = config as unknown as LineSpawnConfig;
    if (c.template === '') return { ok: false, errors: [{ path: 'template', message: 'expected a template id' }] };
    if ((c.count === undefined) === (c.spacing === undefined)) return { ok: false, errors: [{ path: 'count', message: 'expected exactly one of count and spacing' }] };
    if (c.count !== undefined && (!Number.isInteger(c.count) || c.count < 1)) return { ok: false, errors: [{ path: 'count', message: 'expected an integer of at least 1' }] };
    if (c.spacing !== undefined && !(c.spacing > 0)) return { ok: false, errors: [{ path: 'spacing', message: 'expected a positive number' }] };
    if (!Number.isInteger(c.stepTicks) || c.stepTicks < 0) return { ok: false, errors: [{ path: 'stepTicks', message: 'expected an integer of zero or more' }] };
  }
  if (type === 'power.dropSite' && (config as unknown as DropSiteConfig).template === '') return { ok: false, errors: [{ path: 'template', message: 'expected a template id' }] };
  if (type === 'power.heatSet') {
    const c = config as unknown as HeatSetConfig;
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (c.mode !== 'zero' && c.mode !== 'nearCap') return { ok: false, errors: [{ path: 'mode', message: "expected 'zero' or 'nearCap'" }] };
  }
  if (type === 'power.scrapRepair') {
    const c = config as unknown as ScrapRepairConfig;
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (!(c.durationSeconds > 0)) return { ok: false, errors: [{ path: 'durationSeconds', message: 'expected a positive number' }] };
    if (!(c.healFractionPerSecond > 0)) return { ok: false, errors: [{ path: 'healFractionPerSecond', message: 'expected a positive number' }] };
    if (!(c.healthPerScrap > 0)) return { ok: false, errors: [{ path: 'healthPerScrap', message: 'expected a positive number' }] };
    if (!(c.minScrap >= 0)) return { ok: false, errors: [{ path: 'minScrap', message: 'expected a number of at least 0' }] };
    if (c.kind === '') return { ok: false, errors: [{ path: 'kind', message: 'expected an object kind' }] };
  }
  if (type === 'power.nullCard') {
    const c = config as unknown as PowerNullCardConfig;
    if (!['leanDraw', 'overclock', 'printSurge', 'foreclosure'].includes(c.effect)) return { ok: false, errors: [{ path: 'effect', message: 'expected leanDraw, overclock, printSurge or foreclosure' }] };
    if (!Number.isInteger(c.seconds) || c.seconds < 1) return { ok: false, errors: [{ path: 'seconds', message: 'expected an integer of at least 1' }] };
    if (!Number.isInteger(c.offlineSeconds) || c.offlineSeconds < 0) return { ok: false, errors: [{ path: 'offlineSeconds', message: 'expected an integer of zero or more' }] };
    if (c.effect === 'overclock' ? c.offlineSeconds < 1 : c.offlineSeconds !== 0) return { ok: false, errors: [{ path: 'offlineSeconds', message: 'Overclock needs an offline time of at least 1 second; the other cards have none' }] };
  }
  if (type === 'power.nullCard') {
    const c = config as unknown as PowerNullCardConfig;
    if (c.effect === 'foreclosure' ? !(c.percentPerSecond !== undefined && c.percentPerSecond > 0 && c.percentPerSecond <= 100) : c.percentPerSecond !== undefined) return { ok: false, errors: [{ path: 'percentPerSecond', message: 'Foreclosure needs a share above 0 and at most 100; the other cards have none' }] };
  }
  if (type === 'power.finalNotice' && !(Number.isInteger((config as unknown as PowerFinalNoticeConfig).seconds) && (config as unknown as PowerFinalNoticeConfig).seconds >= 1)) return { ok: false, errors: [{ path: 'seconds', message: 'expected an integer of at least 1' }] };
  if (type === 'lienDrain') {
    const c = config as unknown as LienDrainConfig;
    if (!(Number.isInteger(c.drain) && c.drain >= 1)) return { ok: false, errors: [{ path: 'drain', message: 'expected an integer of at least 1' }] };
    if (!(c.seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
  }
  if (type === 'resurrect') {
    const c = config as unknown as ResurrectConfig;
    if (!(c.range > 0)) return { ok: false, errors: [{ path: 'range', message: 'expected a positive number' }] };
    if (!(c.channelSeconds > 0)) return { ok: false, errors: [{ path: 'channelSeconds', message: 'expected a positive number' }] };
    if (!(c.healthFraction > 0 && c.healthFraction <= 1)) return { ok: false, errors: [{ path: 'healthFraction', message: 'expected a number above 0 and at most 1' }] };
  }
  if (type === 'eatWreck') {
    const c = config as unknown as EatWreckConfig;
    if (!(c.reach > 0)) return { ok: false, errors: [{ path: 'reach', message: 'expected a positive number' }] };
    if (!(c.workSeconds > 0)) return { ok: false, errors: [{ path: 'workSeconds', message: 'expected a positive number' }] };
    if (!(c.healthFraction > 0 && c.healthFraction <= 1)) return { ok: false, errors: [{ path: 'healthFraction', message: 'expected a number above 0 and at most 1' }] };
  }
  if (type === 'flashover') {
    const c = config as unknown as FlashoverConfig;
    if (!(c.range > 0)) return { ok: false, errors: [{ path: 'range', message: 'expected a positive number' }] };
    if (!(c.seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
  }
  if (type === 'auditMark') {
    const c = config as unknown as AuditMarkConfig;
    if (!(c.range > 0)) return { ok: false, errors: [{ path: 'range', message: 'expected a positive number' }] };
    if (!(c.seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
    if (!(c.percent > 0)) return { ok: false, errors: [{ path: 'percent', message: 'expected a positive number' }] };
  }
  if (type === 'frontShield') {
    const c = config as unknown as FrontShieldConfig;
    if (!(c.percent > 0 && c.percent < 100)) return { ok: false, errors: [{ path: 'percent', message: 'expected a number above 0 and below 100' }] };
    if (!(c.arcDegrees > 0 && c.arcDegrees <= 360)) return { ok: false, errors: [{ path: 'arcDegrees', message: 'expected a number above 0 and at most 360' }] };
  }
  if (type === 'drillFeed') {
    const c = config as unknown as DrillFeedConfig;
    if (!(c.supply > 0)) return { ok: false, errors: [{ path: 'supply', message: 'expected a positive number' }] };
    if (!(c.seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
  }
  if (type === 'silence') {
    const c = config as unknown as SilenceConfig;
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (!(c.seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
  }
  if (type === 'tether') {
    const c = config as unknown as TetherConfig;
    if (c.mode !== 'pin' && c.mode !== 'pull') return { ok: false, errors: [{ path: 'mode', message: 'expected pin or pull' }] };
    if (!(c.range > 0)) return { ok: false, errors: [{ path: 'range', message: 'expected a positive number' }] };
    if (!(c.seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
    if (!(c.leash >= c.range)) return { ok: false, errors: [{ path: 'leash', message: 'expected a number of at least the range' }] };
    if (!(c.pullSpeed >= 0)) return { ok: false, errors: [{ path: 'pullSpeed', message: 'expected zero or a positive number' }] };
    if (c.auto !== undefined && !(Number.isInteger(c.auto) && c.auto > 0)) return { ok: false, errors: [{ path: 'auto', message: 'expected a whole number of ticks above zero' }] };
    if (c.reloadSeconds !== undefined && !(c.reloadSeconds >= 0)) return { ok: false, errors: [{ path: 'reloadSeconds', message: 'expected zero or a positive number' }] };
    if (c.auto !== undefined && c.specialPower !== null) return { ok: false, errors: [{ path: 'auto', message: 'an auto tether has no power slot' }] };
  }
  if (type === 'perch') {
    const c = config as unknown as PerchConfig;
    if (!(c.searchRadius > 0)) return { ok: false, errors: [{ path: 'searchRadius', message: 'expected a positive number' }] };
    if (c.condition === '') return { ok: false, errors: [{ path: 'condition', message: 'expected a condition name' }] };
  }
  if (type === 'lineRun') {
    const c = config as unknown as LineRunConfig;
    if (!['primary', 'secondary', 'tertiary'].includes(c.slot)) return { ok: false, errors: [{ path: 'slot', message: 'expected primary, secondary or tertiary' }] };
    if (!Number.isInteger(c.bombs) || c.bombs < 2) return { ok: false, errors: [{ path: 'bombs', message: 'expected an integer of at least 2' }] };
    if (!(c.leadIn >= 0)) return { ok: false, errors: [{ path: 'leadIn', message: 'expected zero or a positive number' }] };
    if (!(c.arriveWithin > 0)) return { ok: false, errors: [{ path: 'arriveWithin', message: 'expected a positive number' }] };
  }
  if (type === 'power.strikeCorridor') {
    const c = config as unknown as StrikeCorridorConfig;
    if (c.template === '') return { ok: false, errors: [{ path: 'template', message: 'expected a template id' }] };
    if (c.maxCount !== undefined && (!Number.isInteger(c.maxCount) || c.maxCount < 1 || c.maxCount > 32)) return { ok: false, errors: [{ path: 'maxCount', message: 'expected an integer from 1 to 32' }] };
    const cap = c.maxCount ?? 8;
    if (!Number.isInteger(c.count) || c.count < 1 || c.count > cap) return { ok: false, errors: [{ path: 'count', message: `expected an integer from 1 to ${cap}` }] };
    if (!Number.isInteger(c.stepTicks) || c.stepTicks < 0) return { ok: false, errors: [{ path: 'stepTicks', message: 'expected an integer of zero or more' }] };
    if (!(c.spacing > 0)) return { ok: false, errors: [{ path: 'spacing', message: 'expected a positive number' }] };
    if (!(c.minLength > 0) || !(c.maxLength > c.minLength)) return { ok: false, errors: [{ path: 'maxLength', message: 'expected 0 < minLength < maxLength' }] };
    if (Math.floor(c.maxLength / c.spacing + 1e-9) + 1 > 64) return { ok: false, errors: [{ path: 'spacing', message: 'expected at most 64 bomb points on the longest line' }] };
  }
  if (type === 'interceptorDefense') {
    const c = config as unknown as InterceptorDefenseConfig;
    if (!['primary', 'secondary', 'tertiary'].includes(c.slot)) return { ok: false, errors: [{ path: 'slot', message: 'expected primary, secondary or tertiary' }] };
    if (!(c.scanRange > 0)) return { ok: false, errors: [{ path: 'scanRange', message: 'expected a positive number' }] };
  }
  if (type === 'aaPointDefense') {
    const c = config as unknown as AaPointDefenseConfig;
    if (c.slot !== null && !['primary', 'secondary', 'tertiary'].includes(c.slot)) return { ok: false, errors: [{ path: 'slot', message: 'expected null, primary, secondary or tertiary' }] };
    if (!(c.scanRange > 0)) return { ok: false, errors: [{ path: 'scanRange', message: 'expected a positive number' }] };
    if (!(c.clearRange > 0)) return { ok: false, errors: [{ path: 'clearRange', message: 'expected a positive number' }] };
  }
  if (type === 'strikeRun') {
    const c = config as unknown as StrikeRunConfig;
    if (!['primary', 'secondary', 'tertiary'].includes(c.slot)) return { ok: false, errors: [{ path: 'slot', message: 'expected primary, secondary or tertiary' }] };
  }
  for (const power of ['power.unbroken', 'power.totalMobilisation'] as const) {
    if (type === power && !((config as unknown as UnbrokenPowerConfig).seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
  }
  const pos = (path: string, v: unknown) => (v as number) > 0 ? null : { ok: false as const, errors: [{ path, message: 'expected a positive number' }] };
  if (type === 'wreckRepair') {
    const c = config as unknown as WreckRepairConfig;
    const bad = pos('radius', c.radius) ?? pos('healPercent', c.healPercent) ?? pos('scrapPerSecond', c.scrapPerSecond);
    if (bad) return bad;
    if (c.healPercent > 100) return { ok: false, errors: [{ path: 'healPercent', message: 'expected a number above 0 up to 100' }] };
  }
  if (type === 'wreckGuise' && (config as unknown as WreckGuiseConfig).template === '') return { ok: false, errors: [{ path: 'template', message: 'expected a template id' }] };
  if (type === 'mirage') {
    const c = config as unknown as MirageConfig;
    const bad = pos('radius', c.radius) ?? pos('quietSeconds', c.quietSeconds);
    if (bad) return bad;
    if (!Number.isInteger(c.scanTicks) || c.scanTicks < 1) return { ok: false, errors: [{ path: 'scanTicks', message: 'expected an integer of at least 1' }] };
    if (!(c.maxSpeedPercent > 0 && c.maxSpeedPercent <= 100)) return { ok: false, errors: [{ path: 'maxSpeedPercent', message: 'expected a number above 0 up to 100' }] };
    if (c.radiusFactor !== undefined && c.radiusFactor === '') return { ok: false, errors: [{ path: 'radiusFactor', message: 'expected a factor name' }] };
  }
  if (type === 'campSnare') {
    const c = config as unknown as CampSnareConfig;
    if (c.template === '') return { ok: false, errors: [{ path: 'template', message: 'expected a template id' }] };
    if (c.requiresUpgrade === '') return { ok: false, errors: [{ path: 'requiresUpgrade', message: 'expected an upgrade id' }] };
    if (!(c.offset >= 0)) return { ok: false, errors: [{ path: 'offset', message: 'expected zero or a positive number' }] };
  }
  if (type === 'tickRestock') {
    const c = config as unknown as TickRestockConfig;
    if (c.template === '') return { ok: false, errors: [{ path: 'template', message: 'expected a template id' }] };
    const bad = pos('seconds', c.seconds);
    if (bad) return bad;
    if (!Number.isInteger(c.max) || c.max < 1) return { ok: false, errors: [{ path: 'max', message: 'expected an integer of at least 1' }] };
    if (c.intervalFactor !== undefined && c.intervalFactor === '') return { ok: false, errors: [{ path: 'intervalFactor', message: 'expected a factor name' }] };
  }
  if (type === 'scrapPrice') {
    const c = config as unknown as ScrapPriceConfig;
    if (!Number.isInteger(c.scrap) || c.scrap < 1) return { ok: false, errors: [{ path: 'scrap', message: 'expected an integer of at least 1' }] };
  }
  if (type === 'power.scrapDetonation') {
    const c = config as unknown as ScrapDetonationPowerConfig;
    const bad = pos('radius', c.radius) ?? pos('damage', c.damage) ?? pos('damageRadius', c.damageRadius);
    if (bad) return bad;
  }
  if (type === 'power.turncoat') {
    const c = config as unknown as TurncoatPowerConfig;
    const bad = pos('radius', c.radius);
    if (bad) return bad;
    if (!Number.isInteger(c.count) || c.count < 1) return { ok: false, errors: [{ path: 'count', message: 'expected an integer of at least 1' }] };
    if (!(c.healthFraction > 0 && c.healthFraction <= 1)) return { ok: false, errors: [{ path: 'healthFraction', message: 'expected a number above 0 up to 1' }] };
  }
  if (type === 'heatDraw') {
    const c = config as unknown as HeatDrawConfig;
    if (!(c.perSecond > 0)) return { ok: false, errors: [{ path: 'perSecond', message: 'expected a positive number' }] };
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
  }
  if (type === 'kilnFire') {
    const c = config as unknown as Record<string, unknown>;
    for (const f of ['durationFactor', 'radiusFactor', 'friendlyHeatFactor']) if (c[f] !== undefined && (typeof c[f] !== 'string' || c[f] === '')) return { ok: false, errors: [{ path: f, message: 'expected a factor name' }] };
  }
  if (type === 'upgrade.speed' && !((config as unknown as UpgradeSpeedConfig).factor > 0)) return { ok: false, errors: [{ path: 'factor', message: 'expected a number above 0' }] };
  if (type === 'mobilise' && (config as unknown as MobiliseConfig).template === '') return { ok: false, errors: [{ path: 'template', message: 'expected a template id' }] };
  if (type === 'power.totalNetwork' && !((config as unknown as TotalNetworkConfig).seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
  if (type === 'meshReload') {
    const c = config as unknown as MeshReloadConfig;
    if (!(c.intervalSeconds > 0)) return { ok: false, errors: [{ path: 'intervalSeconds', message: 'expected a positive number' }] };
    if (c.condition === '') return { ok: false, errors: [{ path: 'condition', message: 'expected a condition name' }] };
  }
  if (type === 'crushBlade') {
    const c = config as unknown as CrushBladeConfig;
    if (!(c.reach > 0)) return { ok: false, errors: [{ path: 'reach', message: 'expected a positive number' }] };
    if (!(c.scanTicks >= 1)) return { ok: false, errors: [{ path: 'scanTicks', message: 'expected at least 1' }] };
    if (c.kinds.length === 0) return { ok: false, errors: [{ path: 'kinds', message: 'expected at least one kind' }] };
  }
  if (type === 'ramCharge') {
    const c = config as unknown as RamChargeConfig;
    if (!(c.seconds > 0)) return { ok: false, errors: [{ path: 'seconds', message: 'expected a positive number' }] };
    if (!(c.speedFactor > 0)) return { ok: false, errors: [{ path: 'speedFactor', message: 'expected a positive number' }] };
    if (!Number.isInteger(c.crusherLevel) || c.crusherLevel < 1) return { ok: false, errors: [{ path: 'crusherLevel', message: 'expected an integer of at least 1' }] };
    if (!(c.reach >= 0)) return { ok: false, errors: [{ path: 'reach', message: 'expected zero or a positive number' }] };
  }
  if (type === 'exchange') {
    const c = config as unknown as ExchangeConfig;
    if (c.source !== 'power' && c.source !== 'scrap' && c.source !== 'heat' && c.source !== 'lease') return { ok: false, errors: [{ path: 'source', message: 'expected power, scrap, heat or lease' }] };
    if (c.source === 'heat') {
      if (!(c.heatPerSecond !== undefined && c.heatPerSecond > 0)) return { ok: false, errors: [{ path: 'heatPerSecond', message: 'a heat exchange needs a positive heatPerSecond' }] };
      if (c.specialPower == null) return { ok: false, errors: [{ path: 'specialPower', message: 'a heat exchange is a toggle: name its specialPower' }] };
    }
    if (c.source === 'scrap') {
      if (!(c.reserve !== undefined && c.reserve >= 0)) return { ok: false, errors: [{ path: 'reserve', message: 'a scrap exchange needs a reserve of zero or more' }] };
      if (!(c.perSecond !== undefined && c.perSecond > 0)) return { ok: false, errors: [{ path: 'perSecond', message: 'a scrap exchange needs a positive perSecond' }] };
    }
    if (!(c.periodSeconds > 0)) return { ok: false, errors: [{ path: 'periodSeconds', message: 'expected a positive number' }] };
    if (!(c.rate > 0)) return { ok: false, errors: [{ path: 'rate', message: 'expected a positive number' }] };
    if (c.limit !== undefined && (!Number.isInteger(c.limit) || c.limit < 1)) return { ok: false, errors: [{ path: 'limit', message: 'expected an integer of at least 1' }] };
    if ((c.limit !== undefined || c.requiresUpgrade !== undefined) && c.source !== 'scrap' && c.source !== 'lease' && c.specialPower == null) return { ok: false, errors: [{ path: 'specialPower', message: 'a limit or an upgrade lock needs a toggle: name its specialPower' }] };
  }
  if (type === 'ghost') {
    const c = config as unknown as GhostConfig;
    if (!(c.lifetimeSeconds > 0)) return { ok: false, errors: [{ path: 'lifetimeSeconds', message: 'expected a positive number' }] };
    if (!(c.scoutRadius >= 0)) return { ok: false, errors: [{ path: 'scoutRadius', message: 'expected a number of at least 0' }] };
    if (!(c.scanTicks >= 1)) return { ok: false, errors: [{ path: 'scanTicks', message: 'expected at least 1' }] };
  }
  if (type === 'loiter') {
    const c = config as unknown as LoiterConfig;
    if (!(c.radius > 0)) return { ok: false, errors: [{ path: 'radius', message: 'expected a positive number' }] };
    if (!(c.lifetimeSeconds > 0)) return { ok: false, errors: [{ path: 'lifetimeSeconds', message: 'expected a positive number' }] };
    if (!(c.scanTicks >= 1)) return { ok: false, errors: [{ path: 'scanTicks', message: 'expected at least 1' }] };
    if (!['primary', 'secondary', 'tertiary'].includes(c.slot)) return { ok: false, errors: [{ path: 'slot', message: 'expected primary, secondary or tertiary' }] };
  }
  if (type === 'tap') {
    const c = config as unknown as TapConfig;
    if (!['shell', 'siphon', 'disable', 'power'].includes(c.effect)) return { ok: false, errors: [{ path: 'effect', message: 'expected shell, siphon, disable or power' }] };
    if (!Number.isInteger(c.limit) || c.limit < 1) return { ok: false, errors: [{ path: 'limit', message: 'expected an integer of at least 1' }] };
    for (const f of ['flushRange', 'markScanTicks', 'ratePerSecond', 'disableSeconds', 'cooldownSeconds', 'periodTicks', 'radius', 'percent'] as const) {
      if (!(c[f] >= 0)) return { ok: false, errors: [{ path: f, message: 'expected a number of at least 0' }] };
    }
    if (c.idleDraw !== undefined && !(Number.isInteger(c.idleDraw) && c.idleDraw >= 0)) return { ok: false, errors: [{ path: 'idleDraw', message: 'expected an integer of at least 0' }] };
    if (c.slowPercent !== undefined && !(c.slowPercent >= 0 && c.slowPercent < 100)) return { ok: false, errors: [{ path: 'slowPercent', message: 'expected a number from 0 to under 100' }] };
  }
  if (type === 'objective') {
    const c = config as unknown as ObjectiveConfig;
    if (c.heldWeaponSetFlag === '') return { ok: false, errors: [{ path: 'heldWeaponSetFlag', message: 'expected a weapon-set condition name or null' }] };
    if (c.claimSeconds !== undefined && !(c.claimSeconds > 0)) return { ok: false, errors: [{ path: 'claimSeconds', message: 'expected a positive number' }] };
    if (c.periodSeconds !== undefined && !(c.periodSeconds > 0)) return { ok: false, errors: [{ path: 'periodSeconds', message: 'expected a positive number' }] };
    const groups = (c.spawns ?? []).flatMap((r) => [...r.default, ...r.byGeneral.flatMap((g) => g.groups)]);
    if (groups.some((g) => g.template === '' || !Number.isInteger(g.count) || g.count < 1)) return { ok: false, errors: [{ path: 'spawns', message: 'expected a template id and a count of at least 1 in every group' }] };
  }
  if (type === 'power.blackout') {
    const seconds = (config as { seconds: number }).seconds;
    if (!Number.isInteger(seconds) || seconds < 1) return { ok: false, errors: [{ path: 'seconds', message: 'expected an integer of at least 1' }] };
  }
  return base;
}
