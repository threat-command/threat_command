import type { Diagnostic } from '../contracts';
import { diagWarning } from '../diagnostics';

/*
 * Condition and flag lists. The INI spells these in SNAKE_CASE ("WEAPONSET_PLAYER_UPGRADE"); the engine
 * uses lower camel case ("weaponsetPlayerUpgrade"). List syntax is `BitFlags::parse` / `INI::parseBitString32`:
 *   NONE            empty set
 *   A B C           the set {A,B,C} (the first plain name discards what was there before)
 *   +A -B           add / remove relative to the existing set; may not be mixed with plain names
 */

/** `ModelConditionFlags::s_bitNameList` (BitFlags.cpp), in bit order. ALLOW_SURRENDER is not defined in the shipped game. */
export const MODEL_CONDITION_NAMES: readonly string[] = [
  'TOPPLED', 'FRONTCRUSHED', 'BACKCRUSHED', 'DAMAGED', 'REALLYDAMAGED', 'RUBBLE', 'SPECIAL_DAMAGED', 'NIGHT', 'SNOW',
  'PARACHUTING', 'GARRISONED', 'ENEMYNEAR', 'WEAPONSET_VETERAN', 'WEAPONSET_ELITE', 'WEAPONSET_HERO',
  'WEAPONSET_CRATEUPGRADE_ONE', 'WEAPONSET_CRATEUPGRADE_TWO', 'WEAPONSET_PLAYER_UPGRADE',
  'DOOR_1_OPENING', 'DOOR_1_CLOSING', 'DOOR_1_WAITING_OPEN', 'DOOR_1_WAITING_TO_CLOSE',
  'DOOR_2_OPENING', 'DOOR_2_CLOSING', 'DOOR_2_WAITING_OPEN', 'DOOR_2_WAITING_TO_CLOSE',
  'DOOR_3_OPENING', 'DOOR_3_CLOSING', 'DOOR_3_WAITING_OPEN', 'DOOR_3_WAITING_TO_CLOSE',
  'DOOR_4_OPENING', 'DOOR_4_CLOSING', 'DOOR_4_WAITING_OPEN', 'DOOR_4_WAITING_TO_CLOSE',
  'ATTACKING', 'PREATTACK_A', 'FIRING_A', 'BETWEEN_FIRING_SHOTS_A', 'RELOADING_A',
  'PREATTACK_B', 'FIRING_B', 'BETWEEN_FIRING_SHOTS_B', 'RELOADING_B',
  'PREATTACK_C', 'FIRING_C', 'BETWEEN_FIRING_SHOTS_C', 'RELOADING_C',
  'TURRET_ROTATE', 'POST_COLLAPSE', 'MOVING', 'DYING', 'AWAITING_CONSTRUCTION', 'PARTIALLY_CONSTRUCTED',
  'ACTIVELY_BEING_CONSTRUCTED', 'PRONE', 'FREEFALL', 'ACTIVELY_CONSTRUCTING', 'CONSTRUCTION_COMPLETE',
  'RADAR_EXTENDING', 'RADAR_UPGRADED', 'PANICKING', 'AFLAME', 'SMOLDERING', 'BURNED',
  'DOCKING', 'DOCKING_BEGINNING', 'DOCKING_ACTIVE', 'DOCKING_ENDING', 'CARRYING', 'FLOODED', 'LOADED',
  'JETAFTERBURNER', 'JETEXHAUST', 'PACKING', 'UNPACKING', 'DEPLOYED', 'OVER_WATER', 'POWER_PLANT_UPGRADED',
  'CLIMBING', 'SOLD', 'RAPPELLING', 'ARMED', 'POWER_PLANT_UPGRADING', 'SPECIAL_CHEERING',
  'CONTINUOUS_FIRE_SLOW', 'CONTINUOUS_FIRE_MEAN', 'CONTINUOUS_FIRE_FAST', 'RAISING_FLAG', 'CAPTURED',
  'EXPLODED_FLAILING', 'EXPLODED_BOUNCING', 'SPLATTED', 'USING_WEAPON_A', 'USING_WEAPON_B', 'USING_WEAPON_C',
  'PREORDER', 'CENTER_TO_LEFT', 'LEFT_TO_CENTER', 'CENTER_TO_RIGHT', 'RIGHT_TO_CENTER',
  'RIDER1', 'RIDER2', 'RIDER3', 'RIDER4', 'RIDER5', 'RIDER6', 'RIDER7', 'RIDER8',
  'STUNNED_FLAILING', 'STUNNED', 'SECOND_LIFE', 'JAMMED', 'ARMORSET_CRATEUPGRADE_ONE', 'ARMORSET_CRATEUPGRADE_TWO',
  'USER_1', 'USER_2', 'DISGUISED',
];

/** `ACBitsNames` (W3DModelDraw.cpp): the `Flags` of a condition state, in bit order. */
export const ANIMATION_FLAG_NAMES: readonly string[] = [
  'RANDOMSTART', 'START_FRAME_FIRST', 'START_FRAME_LAST', 'ADJUST_HEIGHT_BY_CONSTRUCTION_PERCENT',
  'PRISTINE_BONE_POS_IN_FINAL_FRAME', 'MAINTAIN_FRAME_ACROSS_STATES', 'RESTART_ANIM_WHEN_COMPLETE',
  'MAINTAIN_FRAME_ACROSS_STATES2', 'MAINTAIN_FRAME_ACROSS_STATES3', 'MAINTAIN_FRAME_ACROSS_STATES4',
];

/** Names the INI writes as one word but that read better split in camel case. Other single words stay lowercase. */
const GLUED_WORDS: Readonly<Record<string, string>> = {
  REALLYDAMAGED: 'reallyDamaged',
  FRONTCRUSHED: 'frontCrushed',
  BACKCRUSHED: 'backCrushed',
  ENEMYNEAR: 'enemyNear',
  JETAFTERBURNER: 'jetAfterburner',
  JETEXHAUST: 'jetExhaust',
  PREORDER: 'preOrder',
  RANDOMSTART: 'randomStart',
};

/**
 * 'WEAPONSET_PLAYER_UPGRADE' to 'weaponsetPlayerUpgrade': lower camel case of the snake case. A few
 * one-word names that are really two words (REALLYDAMAGED) are split by `GLUED_WORDS`.
 */
export function toEngineCondition(name: string): string {
  const glued = GLUED_WORDS[name.toUpperCase()];
  if (glued !== undefined) return glued;
  const parts = name.split('_').filter((p) => p.length > 0);
  return parts
    .map((p, i) => {
      const lower = p.toLowerCase();
      return i === 0 ? lower : lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join('');
}

/** Result of applying one list to an existing set. */
export interface BitListResult {
  /** canonical order: known names in table order, then unknown names alphabetically */
  names: string[];
  /** unknown (not in the table) names, as written */
  unknown: string[];
  /** set when plain names were mixed with +/- (the engine throws) */
  mixedOps: boolean;
}

/**
 * Applies a bit-list (`NONE`, `A B`, `+A -B`) to `existing` (INI spelling, upper case). The result is
 * canonical (table order), so `A B` and `B A` are the same set.
 */
export function applyBitList(existing: readonly string[], tokens: readonly string[], table: readonly string[]): BitListResult {
  let set = new Set(existing.map((n) => n.toUpperCase()));
  let foundNormal = false;
  let foundAddOrSub = false;
  let mixedOps = false;
  for (const raw of tokens) {
    const upper = raw.toUpperCase();
    if (upper === 'NONE') {
      if (foundNormal || foundAddOrSub) mixedOps = true;
      set = new Set();
      break;
    }
    if (upper.startsWith('+') || upper.startsWith('-')) {
      if (foundNormal) mixedOps = true;
      foundAddOrSub = true;
      if (upper.startsWith('+')) set.add(upper.slice(1));
      else set.delete(upper.slice(1));
    } else {
      if (foundAddOrSub) mixedOps = true;
      if (!foundNormal) set = new Set();
      foundNormal = true;
      set.add(upper);
    }
  }
  const known = table.filter((n) => set.has(n));
  const unknown = [...set].filter((n) => !table.includes(n)).sort();
  return { names: [...known, ...unknown], unknown, mixedOps };
}

/**
 * Parses a model-condition list into engine names. Unknown names are kept and reported as a warning.
 * `NONE` or an empty list is the empty set (the default / no-condition state).
 */
export function parseConditionList(tokens: readonly string[], where: { file?: string; line?: number } = {}): { conditions: string[]; diagnostics: Diagnostic[] } {
  const r = applyBitList([], tokens, MODEL_CONDITION_NAMES);
  const diagnostics: Diagnostic[] = r.unknown.map((n) => diagWarning('unknown-condition', `unknown model condition "${n}"`, where));
  return { conditions: r.names.map(toEngineCondition), diagnostics };
}
