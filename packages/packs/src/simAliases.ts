// Neutral aliases for the engine tokens that name Zero Hour units (rules pass task K4, plan 3.3). The engine keeps its canonical names: the sim, its saves and the Zero Hour importer speak them.
// A gen.rules/6 ruleset may write the neutral alias instead; the sim canonicalises at compile time and the overlay descriptor lookup accepts the alias from schema 6 on.

/** Neutral component type to the engine's canonical one. */
export const COMPONENT_TYPE_ALIASES: Readonly<Record<string, string>> = {
  'ai.cargoLifter': 'ai.chinook',
  'container.rotorMount': 'container.helix',
  'container.roofMount': 'container.overlord',
  feedHijackPulse: 'leafletDrop',
  blastMissile: 'neutronMissile',
  orbitalBeam: 'particleUplinkCannon',
  'slowDeath.wreckBunker': 'slowDeath.battleBus',
  'slowDeath.blastMissile': 'slowDeath.neutronMissile',
  gunshipOrbit: 'spectreGunship',
  gunshipOrbitDeployment: 'spectreGunshipDeployment',
};

/** Neutral special power kind to the engine's canonical one. */
export const SPECIAL_POWER_ALIASES: Readonly<Record<string, string>> = {
  thermiteDrop: 'helixNapalmBomb',
  stealthCaptureBuilding: 'blackLotusCaptureBuilding',
  remoteDisableVehicle: 'blackLotusDisableVehicleHack',
  remoteStealCash: 'blackLotusStealCashHack',
  blightBomb: 'anthraxBomb',
  carpetStrike: 'chinaCarpetBomb',
  dropPods: 'paradropAmerica',
  feedHijack: 'leafletDrop',
  missileBarrage: 'scudStorm',
  orbitalLance: 'particleCannon',
  gunshipOverwatch: 'spectreGunship',
  blastMissileStrike: 'neutronMissile',
  thermobaricDrop: 'daisyCutter',
};

const invert = (m: Readonly<Record<string, string>>): Readonly<Record<string, string>> => Object.fromEntries(Object.entries(m).map(([neutral, canonical]) => [canonical, neutral]));

/** Canonical component type to its neutral alias (what the 2050 rules writer emits). */
export const COMPONENT_TYPE_NEUTRAL: Readonly<Record<string, string>> = invert(COMPONENT_TYPE_ALIASES);
/** Canonical special power kind to its neutral alias. */
export const SPECIAL_POWER_NEUTRAL: Readonly<Record<string, string>> = invert(SPECIAL_POWER_ALIASES);

export function canonicalComponentType(type: string): string {
  return Object.hasOwn(COMPONENT_TYPE_ALIASES, type) ? COMPONENT_TYPE_ALIASES[type]! : type;
}

export function canonicalSpecialPower(power: string): string {
  return Object.hasOwn(SPECIAL_POWER_ALIASES, power) ? SPECIAL_POWER_ALIASES[power]! : power;
}
