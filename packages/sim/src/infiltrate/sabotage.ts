// The seven sabotage collides (the Saboteur; EA Sabotage*CrateCollide.cpp, 188-231 LOC each). Each is an `InfiltrateModule` of kind `sabotage` that accepts one building type of an enemy;
// `attachInfiltrate` merges the Saboteur's seven into one slot (the first module that accepts the target runs). On success the Saboteur is used up (`CrateCollide::onCollide` destroys the crate
// when the behaviour returns true) and `sabotaged` is emitted. Engine types: `infiltrate.powerPlant`, `.supplyCenter`, `.militaryFactory`, `.commandCenter`, `.superweapon`, `.internetCenter`,
// `.fakeBuilding`. Spec: docs/components/sabotage.md. Plan: docs/plans/milestone-gla.md sections 3.2, 5.7.
//
//   powerPlant       target `fsPower`: the owner has no power for `SabotagePowerDuration` (`economy.sabotagePower`, EA `setPowerSabotagedTillFrame`)
//   supplyCenter     target `fsSupplyCenter`: `StealCashAmount` (or what the owner has) moves from the owner to the Saboteur's owner
//   militaryFactory  target `fsBarracks`, `fsWarFactory` or `fsAirfield` (not an aircraft carrier): production paused for `SabotageDuration` (disabled type `sabotaged`)
//   commandCenter    target `commandCenter`: every special power of the building starts its recharge (EA `startPowerRecharge`)
//   superweapon      target `fsSuperweapon` or `fsStrategyCenter`: the same reset
//   internetCenter   target `fsInternetCenter`: disabled for `SabotageDuration` (its spy vision goes off with it) and the hackers inside are disabled too
//   fakeBuilding     target `fsFake`: it takes its full health in unresistable damage (death type `detonated`), which reveals and destroys it
// Deviations: the cash steal and the other effects have no floating text or EVA line (presentation); EA disables the spy vision of every Internet Center the owner has, the sim of the one
// that is hit (stock rules allow one Internet Center per player); `SabotageSupplyDropzone` has no gen.rules/5 type (no stock object carries it).

import type { Component, ComponentFactory, SimObject, World } from '../contracts';
import { moduleKey } from '../combat/slots';
import { bodyOf } from '../combat/slots';
import { makeDamageInfo, DAMAGE_UNRESISTABLE } from '../combat/damage';
import { disableUntil } from '../combat/timedDisable';
import { attachInfiltrate } from './slot';
import { crateRefusal, effectivelyDead, hasKind, isEnemy } from './crate';
import type { CrateRuntimeConfig } from './crate';

type Building = 'powerPlant' | 'supplyCenter' | 'militaryFactory' | 'commandCenter' | 'superweapon' | 'internetCenter' | 'fakeBuilding';

interface Spec {
  type: string;
  building: Building;
  /** Whether `other` is a building this module serves (after the base rules and the dead check). */
  serves(other: SimObject): boolean;
  /** The effect; returns the tick a timed effect ends (0 for an instant one). */
  apply(world: World, actor: SimObject, other: SimObject, cfg: SabotageRuntimeConfig): number;
}

type SabotageRuntimeConfig = CrateRuntimeConfig & { sabotagePowerDurationTicks?: number; stealCashAmount?: number; sabotageDurationTicks?: number };

/** EA `startPowerRecharge` for every special power module of the building. */
function resetPowers(world: World, other: SimObject): void {
  for (const slot of world.powers.slotsOf(other)) slot.startRecharge();
}

const SPECS: readonly Spec[] = [
  {
    type: 'infiltrate.powerPlant', building: 'powerPlant',
    serves: (o) => hasKind(o, 'fsPower'),
    apply(world, _actor, other, cfg) {
      const until = world.tick + (cfg.sabotagePowerDurationTicks ?? 0);
      world.services.economy.sabotagePower(other.owner, until);
      return until;
    },
  },
  {
    type: 'infiltrate.supplyCenter', building: 'supplyCenter',
    serves: (o) => hasKind(o, 'fsSupplyCenter'),
    apply(world, actor, other, cfg) {
      // "Check to see if they have the cash, otherwise, take the remainder!"
      const econ = world.services.economy;
      const have = world.players[other.owner]?.money ?? 0;
      const cash = Math.min(cfg.stealCashAmount ?? 0, have);
      if (cash > 0 && econ.withdraw(other.owner, cash, 'steal')) econ.deposit(actor.owner, cash, 'steal');
      return 0;
    },
  },
  {
    type: 'infiltrate.militaryFactory', building: 'militaryFactory',
    serves: (o) => !hasKind(o, 'aircraftCarrier') && (hasKind(o, 'fsBarracks') || hasKind(o, 'fsWarFactory') || hasKind(o, 'fsAirfield')),
    apply(world, _actor, other, cfg) {
      const until = world.tick + (cfg.sabotageDurationTicks ?? 0);
      disableUntil(world, other, 'sabotaged', until); // EA `setDisabledUntil( DISABLED_HACKED, frame )`; the sim keeps sabotage apart from the hackers' disable
      return until;
    },
  },
  {
    type: 'infiltrate.commandCenter', building: 'commandCenter',
    serves: (o) => hasKind(o, 'commandCenter'),
    apply(world, _actor, other) {
      resetPowers(world, other);
      return 0;
    },
  },
  {
    type: 'infiltrate.superweapon', building: 'superweapon',
    serves: (o) => hasKind(o, 'fsSuperweapon') || hasKind(o, 'fsStrategyCenter'),
    apply(world, _actor, other) {
      resetPowers(world, other);
      return 0;
    },
  },
  {
    type: 'infiltrate.internetCenter', building: 'internetCenter',
    serves: (o) => hasKind(o, 'fsInternetCenter'),
    apply(world, _actor, other, cfg) {
      const until = world.tick + (cfg.sabotageDurationTicks ?? 0);
      disableUntil(world, other, 'sabotaged', until); // the building's spy vision turns off with its disabled edge (battlePlan `spyVision.onDisabledEdge`)
      // "Disable all the hackers inside."
      for (const id of other.slots.contain?.passengers() ?? []) {
        const hacker = world.get(id);
        if (hacker !== undefined) disableUntil(world, hacker, 'hacked', until);
      }
      return until;
    },
  },
  {
    type: 'infiltrate.fakeBuilding', building: 'fakeBuilding',
    serves: (o) => hasKind(o, 'fsFake'),
    apply(_world, actor, other) {
      const body = bodyOf(other);
      if (body !== undefined) {
        body.attemptDamage(makeDamageInfo({ source: actor.id, sourcePlayer: actor.owner, damageType: DAMAGE_UNRESISTABLE, deathType: 'detonated', amount: body.maxHealth }));
      }
      return 0;
    },
  },
];

/** EA `isValidToExecute` of every sabotage collide: the base rules, "can't sabotage dead structures", the building type, and enemies only. */
function refusal(world: World, actor: SimObject, other: SimObject, cfg: CrateRuntimeConfig, spec: Spec): ReturnType<typeof crateRefusal> {
  const base = crateRefusal(world, actor, other, cfg);
  if (base !== null) return base;
  if (effectivelyDead(other)) return 'invalidTarget';
  if (!spec.serves(other)) return 'invalidTarget';
  if (!isEnemy(world, actor, other)) return 'invalidTarget'; // "Can only sabotage enemy buildings."
  return null;
}

function factoryFor(spec: Spec): ComponentFactory {
  return {
    type: spec.type,
    phase: 'normal',
    status: 'ported',
    create(obj, config, ctx): Component {
      const cfg = config as SabotageRuntimeConfig;
      const world = ctx.world;
      return {
        type: spec.type,
        key: moduleKey(obj, ctx, spec.type),
        onCreate() {
          attachInfiltrate(obj, {
            kind: 'sabotage',
            validate: (target) => refusal(world, obj, target, cfg, spec),
            execute(target) {
              const until = spec.apply(world, obj, target, cfg);
              world.emit({ type: 'sabotaged', target: target.id, by: obj.id, building: spec.building, until });
              world.destroy(obj.id); // `CrateCollide::onCollide`: the module returned true, the Saboteur is used up
              return true;
            },
          });
        },
        writeHash() {},
      };
    },
  };
}

export const sabotageFactories: readonly ComponentFactory[] = SPECS.map(factoryFor);
