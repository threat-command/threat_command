// Shared sim names (phase 0, final). Engine model-condition and object-status names, in BIT ORDER.
// Pure data: no imports. The sim, the importer's visual-state mapper and the client all index conditions by
// these positions, so the order must never change; new names are appended only (and that is a schema bump).

/**
 * The 117 model-condition names of `ModelConditionFlags::s_bitNameList` in bit order, spelled the engine
 * way (lower camel case). Bit `i` lives in word `i >> 5`, mask `1 << (i & 31)` of a 4 x u32 set.
 */
export const MODEL_CONDITIONS = [
  'toppled', 'frontCrushed', 'backCrushed', 'damaged', 'reallyDamaged', 'rubble',
  'specialDamaged', 'night', 'snow', 'parachuting', 'garrisoned', 'enemyNear',
  'weaponsetVeteran', 'weaponsetElite', 'weaponsetHero', 'weaponsetCrateupgradeOne', 'weaponsetCrateupgradeTwo', 'weaponsetPlayerUpgrade',
  'door1Opening', 'door1Closing', 'door1WaitingOpen', 'door1WaitingToClose', 'door2Opening', 'door2Closing',
  'door2WaitingOpen', 'door2WaitingToClose', 'door3Opening', 'door3Closing', 'door3WaitingOpen', 'door3WaitingToClose',
  'door4Opening', 'door4Closing', 'door4WaitingOpen', 'door4WaitingToClose', 'attacking', 'preattackA',
  'firingA', 'betweenFiringShotsA', 'reloadingA', 'preattackB', 'firingB', 'betweenFiringShotsB',
  'reloadingB', 'preattackC', 'firingC', 'betweenFiringShotsC', 'reloadingC', 'turretRotate',
  'postCollapse', 'moving', 'dying', 'awaitingConstruction', 'partiallyConstructed', 'activelyBeingConstructed',
  'prone', 'freefall', 'activelyConstructing', 'constructionComplete', 'radarExtending', 'radarUpgraded',
  'panicking', 'aflame', 'smoldering', 'burned', 'docking', 'dockingBeginning',
  'dockingActive', 'dockingEnding', 'carrying', 'flooded', 'loaded', 'jetAfterburner',
  'jetExhaust', 'packing', 'unpacking', 'deployed', 'overWater', 'powerPlantUpgraded',
  'climbing', 'sold', 'rappelling', 'armed', 'powerPlantUpgrading', 'specialCheering',
  'continuousFireSlow', 'continuousFireMean', 'continuousFireFast', 'raisingFlag', 'captured', 'explodedFlailing',
  'explodedBouncing', 'splatted', 'usingWeaponA', 'usingWeaponB', 'usingWeaponC', 'preOrder',
  'centerToLeft', 'leftToCenter', 'centerToRight', 'rightToCenter', 'rider1', 'rider2',
  'rider3', 'rider4', 'rider5', 'rider6', 'rider7', 'rider8',
  'stunnedFlailing', 'stunned', 'secondLife', 'jammed', 'armorsetCrateupgradeOne', 'armorsetCrateupgradeTwo',
  'user1', 'user2', 'disguised',
] as const;

export type ModelConditionName = (typeof MODEL_CONDITIONS)[number];

/** Number of u32 words in a model-condition set (4 x 32 = 128 bits for 117 names). */
export const CONDITION_WORDS = 4;

/**
 * Engine-internal object status flags (a subset of EA's `OBJECT_STATUS_*`), in bit order. Bit `i` lives in
 * word `i >> 5` of a 2 x u32 set (up to 64 names; 32 are used, the rest are reserved for M5/M6).
 */
export const STATUS_NAMES = [
  'destroyed', 'dying', 'canAttack', 'underConstruction', 'unselectable', 'noCollisions', 'noAttack',
  'airborneTarget', 'parachuting', 'repulsor', 'hijacked', 'aflame', 'burned', 'wet', 'isFiring', 'isAttacking',
  'isAiming', 'braking', 'stealthed', 'detected', 'canStealth', 'sold', 'undergoingRepair', 'reconstructing',
  'masked', 'usingAbility', 'noAttackFromAi', 'ignoringStealth', 'isCarBomb', 'immobile', 'disguised', 'deployed',
  // Milestone 6 (append-only): an aircraft sits in a parking slot of an airfield
  'parked',
  // Milestone 6b (append-only): the Avenger's faerie fire mark (a weapon-bonus condition for attackers), a garrisoned building has occupants, an armed mine
  'faerieFire', 'garrisoned', 'mineArmed',
  // GLA milestone (append-only): a sticky bomb sits on the object (`BoobyTrapped`), it was taken by infantry after its pilot was killed, and the Combat Bike's riders (`STATUS_RIDER1..8`)
  'boobyTrapped', 'captured', 'rider1', 'rider2', 'rider3', 'rider4', 'rider5', 'rider6', 'rider7', 'rider8',
  // 2050 (append-only): a jet-pack flight is under way (`jetPack`): the object takes no orders until it lands
  'inFlight',
  // 2050 (append-only, FI-6a-10): an aircraft is on a line run (`lineRun`): the object takes no orders until the run ends
  'lineRun',
  // 2050 (append-only, FI-6b-6): the Static's Faraday field covers the object: `World.setDisabled` does not set hacked, emp, paralyzed or subdued on it
  'faraday',
  // 2050 (append-only, FI-6c-10): a vehicle a Nomad's Resurrect rebuilt from a wreck (80% weapon damage, the `junk` weapon-bonus condition)
  'junk',
  // 2050 (append-only, FI-7 S1): the Drone Cloud covers the object: every damage type counts at least 100 percent against it (armour is ignored, a weakness stays)
  'stripped',
  // 2050 (append-only, FI-7 S3): a soldier the Fray's Contagion has infected: it takes damage each second and may pass the virus on (`contagion`)
  'infected',
  // 2050 (append-only, FI-7 V): an Argent Blind power reaches the object: its sight (shroud-clearing range) is cut while it stands (the vision hook, docs/components/vision-hook.md)
  'blinded',
  // 2050 (append-only, Argent Hush pulse): the object is silenced for a few seconds: it cannot start a unit ability and any aura it is the source of gives nothing (combat/silence.ts)
  'silenced',
] as const;

export type StatusName = (typeof STATUS_NAMES)[number];

/** Number of u32 words in an object-status set. */
export const STATUS_WORDS = 2;

const CONDITION_INDEX: ReadonlyMap<string, number> = new Map(MODEL_CONDITIONS.map((n, i) => [n, i]));
const STATUS_INDEX: ReadonlyMap<string, number> = new Map(STATUS_NAMES.map((n, i) => [n, i]));

/** Bit index of a model condition. Throws on an unknown name (a programming error, never data). */
export function conditionBit(name: string): number {
  const i = CONDITION_INDEX.get(name);
  if (i === undefined) throw new Error(`unknown model condition "${name}"`);
  return i;
}

/** Bit index of an object status. Throws on an unknown name. */
export function statusBit(name: string): number {
  const i = STATUS_INDEX.get(name);
  if (i === undefined) throw new Error(`unknown object status "${name}"`);
  return i;
}

/**
 * The disabled types: the 13 of EA `DisabledTypes.cpp`, in bit order (Milestone 5), then the GLA milestone's `sabotaged`. An object is disabled while any bit is set;
 * the scheduler skips the updates of a disabled object unless the module's processable set intersects its flags
 * (docs/components/disabled.md). Append-only, like the other name lists.
 */
export const DISABLED_NAMES = [
  'default', 'hacked', 'emp', 'held', 'paralyzed', 'unmanned', 'underpowered', 'freefall', 'awestruck', 'brainwashed',
  'subdued', 'scriptDisabled', 'scriptUnderpowered',
  // GLA milestone (append-only): production paused by a Saboteur
  'sabotaged',
] as const;

export type DisabledName = (typeof DISABLED_NAMES)[number];

/** Number of u32 words in an object's disabled set (14 names fit one word). */
export const DISABLED_WORDS = 1;

const DISABLED_INDEX: ReadonlyMap<string, number> = new Map(DISABLED_NAMES.map((n, i) => [n, i]));

/** Bit index of a disabled type. Throws on an unknown name. */
export function disabledBit(name: string): number {
  const i = DISABLED_INDEX.get(name);
  if (i === undefined) throw new Error(`unknown disabled type "${name}"`);
  return i;
}

/** Mask (word 0) of a list of disabled types. */
export function disabledMask(names: readonly string[]): number {
  let m = 0;
  for (const n of names) m |= 1 << disabledBit(n);
  return m >>> 0;
}
