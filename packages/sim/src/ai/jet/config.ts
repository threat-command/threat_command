// Owner: WP-B (Milestone 6). The `ai.jet` config as the content compiler hands it over (units converted: `*Ms` -> `*Ticks`, `*Percent` -> `*Fraction`).
// Defaults are EA's `JetAIUpdateModuleData` constructor (JetAIUpdate.cpp:1650), except `needsRunway`: a config without the key is a
// helicopter, as every `ai.jet` was before Milestone 6 (hand-built test content and gen.rules/1 packs carry no key).

export interface JetConfig {
  needsRunway: boolean;
  keepsParkingSpaceWhenAirborne: boolean;
  /** Share of its maximum health an out-of-ammo jet circling a dead airfield loses per second. */
  outOfAmmoDamagePerSecond: number;
  takeoffPauseTicks: number;
  minHeight: number;
  parkingOffset: number;
  sneakyOffsetWhenAttacking: number;
  attackLocomotorType: string;
  attackLocomotorPersistTicks: number;
  attackersMissPersistTicks: number;
  returnForAmmoLocomotorType: string;
  returnToBaseIdleTicks: number;
  /** 2050 (FI-6a-9): the aircraft may land anywhere (`JetControl.landAt`). Only the literal `true` turns it on; no Zero Hour content writes the key. */
  fieldLanding: boolean;
  /** 2050 (FI-6b-7, the Flint): out of ammo with no airfield slot within reach, it lands in the open near itself and reloads slowly (`JetControl.tryRoughField`). Needs `fieldLanding`. Only the literal `true` turns it on; no Zero Hour content writes the key. */
  roughField: boolean;
}

type Rec = Record<string, unknown>;

export function readJetConfig(config: unknown): JetConfig {
  const c: Rec = typeof config === 'object' && config !== null ? (config as Rec) : {};
  const num = (k: string, d: number): number => (typeof c[k] === 'number' && Number.isFinite(c[k] as number) ? (c[k] as number) : d);
  const bool = (k: string, d: boolean): boolean => (typeof c[k] === 'boolean' ? (c[k] as boolean) : d);
  const str = (k: string, d: string): string => (typeof c[k] === 'string' ? (c[k] as string) : d);
  return {
    needsRunway: c.needsRunway === true,
    keepsParkingSpaceWhenAirborne: bool('keepsParkingSpaceWhenAirborne', true),
    outOfAmmoDamagePerSecond: num('outOfAmmoDamagePerSecondFraction', 0),
    takeoffPauseTicks: num('takeoffPauseTicks', 0),
    minHeight: num('minHeight', 0),
    parkingOffset: num('parkingOffset', 0),
    sneakyOffsetWhenAttacking: num('sneakyOffsetWhenAttacking', 0),
    attackLocomotorType: str('attackLocomotorType', 'normal'),
    attackLocomotorPersistTicks: num('attackLocomotorPersistTicks', 0),
    attackersMissPersistTicks: num('attackersMissPersistTicks', 0),
    returnForAmmoLocomotorType: str('returnForAmmoLocomotorType', 'normal'),
    returnToBaseIdleTicks: num('returnToBaseIdleTicks', 0),
    fieldLanding: c.fieldLanding === true,
    roughField: c.roughField === true,
  };
}
