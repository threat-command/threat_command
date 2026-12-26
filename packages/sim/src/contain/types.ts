// Owner: WP-C. The shapes the container modules share (docs/components/contain.md). `OpenContainSlot` is what `obj.slots.contain`
// really holds: the contract's `ContainSlot` plus the members the enter / exit behaviours, the weapon gate and WP-A's
// `upgrade.passengersFire` use.

import type { ContainCoreConfig, ContainHelixConfig, ContainOverlordConfig, ContainTransportConfig } from '@threat-command/packs/sim';
import type { ContainSlot, SimObject } from '../contracts';

/** The container configs after `convertUnits`: `*Ms` fields are ticks, `*PerSec` fields per tick. */
type Converted<T> = Omit<T, 'exitDelayMs' | 'doorOpenTimeMs' | 'healthRegenPercentPerSec'> & {
  exitDelayTicks: number;
  doorOpenTimeTicks: number;
  healthRegenPercentPerTick?: number;
};

export type ContainCoreRuntimeConfig = Converted<ContainCoreConfig>;
export type ContainTransportRuntimeConfig = Converted<ContainTransportConfig>;
export type ContainOverlordRuntimeConfig = Converted<ContainOverlordConfig>;
export type ContainHelixRuntimeConfig = Converted<ContainHelixConfig>;

/** The eight gen.rules/5 `TransportContain` keys after `convertUnits` (`exitPitchRateDegPerSec` becomes `exitPitchRateRadPerTick`); each is optional and off when absent. */
export interface TransportKeysRuntime {
  goAggressiveOnExit: boolean;
  delayExitInAir: boolean;
  weaponBonusPassedToPassengers: boolean;
  scatterNearbyOnExit: boolean;
  orientLikeContainerOnExit: boolean;
  keepContainerVelocityOnExit: boolean;
  exitPitchRateRadPerTick: number;
  destroyRidersWhoAreNotFreeToExit: boolean;
  /** 2050 (the Fray Ark): a destroyed transport puts its riders out alive on free spots around the wreck, at the health they had (docs/components/transport-keys.md). */
  throwRidersClearOnDeath?: boolean;
}

export type ContainMode = 'transport' | 'overlord' | 'helix' | 'heal' | 'garrison' | 'tunnel' | 'riderChange';

export interface OpenContainSlot extends ContainSlot {
  /** `upgrade.passengersFire` (WP-A) turns passengers' fire on; EA `setPassengerAllowedToFire`. */
  setPassengersAllowedToFire(on: boolean): void;
  /** EA `isPassengerAllowedToFire(id)`: may this rider fire its weapons from inside? */
  passengerMayFire(rider: SimObject): boolean;
  /** EA `isExitBusy`: the exit delay of the last rider out has not run out. */
  isExitBusy(): boolean;
  /** EA `getAiFreeToExit`: false while the container still has to land. Asking starts the landing once. */
  isFreeToExit(): boolean;
  /** The `exit` command: one passenger is told to leave through the door. */
  exitOne(rider: SimObject): void;
  /** EA `exitObjectViaDoor`: removes the rider, places it at the exit path's start and sends it to the end. */
  exitObjectViaDoor(rider: SimObject): void;
  /** EA `onObjectWantsToEnterOrExit`. */
  setWanting(rider: SimObject, wants: 'enter' | 'exit' | null): void;
  /** Null Directive pilot P4 (`container.hackers`): riders inside take no damage from anything (`combat/body.ts`). Optional: every other container omits it. */
  ridersImmune?(): boolean;
  /** The container's mode, for the debug overlay and tests. */
  readonly mode: ContainMode;
  /** GLA milestone (WP-B), EA `removeAllContained`: everyone is put out at once, with no exit walk (a sniped Combat Bike, a sold last tunnel). Optional: older containers omit it. */
  evacuateInstantly?(): void;
  /** GLA milestone (WP-B), EA `processDamageToContained`: every rider takes `fraction` of its max health (the Battle Bus's undeath). Optional: older containers omit it. */
  processDamageToContained?(fraction: number): void;
  /** GLA milestone (WP-B): whether `rider` is in this container's list. A tunnel's list is the player's whole network, so a rider may be inside it while `containedBy` names another tunnel. */
  holds?(rider: SimObject): boolean;
  /** GLA milestone (WP-B): the weapon-bonus conditions this container hands to its riders (`WeaponBonusPassedToPassengers`); none when the key is off. */
  passedBonusConditions?(): readonly string[];
}
