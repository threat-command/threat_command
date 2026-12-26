// Owner: WP-C. Combat data tables: what the combat components read, served from the compiled content. Weapons and
// armours are the contract's `WeaponDef` / `ArmorDef` (`SimContent.weapons` / `.armors`, already in ticks and per tick,
// compiled once by `compileContent`); this file converts nothing. `combatDataFromContent` is the adapter the assembly
// uses; `combatDataFromDefs` builds the same tables from ready-made defs (tests, synthetic rulesets).

import type { ArmorDef, SimContent, WeaponDef } from '../contracts';

export type BonusField = 'damage' | 'radius' | 'range' | 'rateOfFire' | 'preAttack';
export const BONUS_FIELDS: readonly BonusField[] = ['damage', 'radius', 'range', 'rateOfFire', 'preAttack'];

export interface BonusEntry {
  /** Condition name, engine spelling (`veteran`, `elite`, `hero`, `playerUpgrade` ...). */
  condition: string;
  /** One of `BONUS_FIELDS`; any other field name of a ruleset entry is ignored when bonuses are computed. */
  field: string;
  /** Multiplier (1.25 for 125%). */
  multiplier: number;
}

export const isBonusField = (f: string): f is BonusField => (BONUS_FIELDS as readonly string[]).includes(f);

/** The five multipliers a weapon is fired with (EA `WeaponBonus`). Start at 1; each active condition adds `m - 1`. */
export interface WeaponBonus {
  damage: number;
  radius: number;
  range: number;
  rateOfFire: number;
  preAttack: number;
}

export interface CombatData {
  weapon(id: string): WeaponDef | undefined;
  armor(id: string): ArmorDef | undefined;
  /** Global bonus table (veterancy, garrison, horde ... from the game data). */
  readonly globalBonuses: readonly BonusEntry[];
}

/** Scatter radius and the extra radius against infantry (`native.scatter` of a `gen.rules/1` weapon); 0 when absent. */
export function scatterOf(def: WeaponDef): { radius: number; vsInfantry: number } {
  const s = def.native.scatter as { radius?: unknown; vsInfantry?: unknown } | undefined;
  return {
    radius: typeof s?.radius === 'number' ? s.radius : 0,
    vsInfantry: typeof s?.vsInfantry === 'number' ? s.vsInfantry : 0,
  };
}

/**
 * EA `ScatterTarget` list and `ScatterTargetScalar` (`native.scatter.targets`, `native.scatter.targetScalar`): the fixed offsets the shots of one clip take, each scaled by the
 * scalar. An empty list means the weapon has no pattern.
 */
export function scatterTargetsOf(def: WeaponDef): { scalar: number; targets: readonly { x: number; y: number }[] } {
  const s = def.native.scatter as { targetScalar?: unknown; targets?: unknown } | undefined;
  const list = Array.isArray(s?.targets) ? (s?.targets as { x?: unknown; y?: unknown }[]) : [];
  return {
    scalar: typeof s?.targetScalar === 'number' ? s.targetScalar : 0,
    targets: list.filter((t) => typeof t.x === 'number' && typeof t.y === 'number') as { x: number; y: number }[],
  };
}

/**
 * EA `HistoricBonusTime / Radius / Count / Weapon` (`native.historicBonus`, the time in ticks after unit conversion): when `count` blasts of this weapon (the one being dealt
 * included) land within `radius` of each other inside `timeTicks`, `weapon` is fired at the place. Null when the weapon has none.
 */
export function historicBonusOf(def: WeaponDef): { timeTicks: number; radius: number; count: number; weapon: string } | null {
  const h = def.native.historicBonus as { timeTicks?: unknown; radius?: unknown; count?: unknown; weapon?: unknown } | undefined;
  if (h === undefined || typeof h.count !== 'number' || h.count <= 0 || typeof h.weapon !== 'string' || h.weapon === '' || h.weapon === def.id) return null;
  return {
    timeTicks: typeof h.timeTicks === 'number' ? h.timeTicks : 0,
    radius: typeof h.radius === 'number' ? h.radius : 0,
    count: h.count,
    weapon: h.weapon,
  };
}

/** Shots per barrel before the next barrel is used (`native.shotsPerBarrel`); at least 1. */
export function shotsPerBarrelOf(def: WeaponDef): number {
  const n = def.native.shotsPerBarrel;
  return typeof n === 'number' && n > 0 ? n : 1;
}

/** EA `INT_MAX`: the shot count of a continuous-fire stage the weapon never reaches. */
export const NEVER_SHOTS = 2147483647;

/**
 * Continuous fire of a weapon (`native.continuousFire` of a `gen.rules/1` weapon: `ContinuousFireOne`, `ContinuousFireTwo`, `ContinuousFireCoast`),
 * or null when it has none. `oneShots` consecutive shots at a target speed it up to the "mean" stage, `twoShots` to the "fast" stage; the
 * stages are the weapon bonus conditions `continuousFireMean` and `continuousFireFast`. `coastTicks` keeps the count alive after the last shot.
 */
export function continuousFireOf(def: WeaponDef): { oneShots: number; twoShots: number; coastTicks: number } | null {
  const c = def.native.continuousFire as { oneShots?: unknown; twoShots?: unknown; coastTicks?: unknown } | undefined;
  if (c === undefined || typeof c.oneShots !== 'number' || typeof c.twoShots !== 'number') return null;
  if (c.oneShots >= NEVER_SHOTS && c.twoShots >= NEVER_SHOTS) return null;
  return { oneShots: c.oneShots, twoShots: c.twoShots, coastTicks: typeof c.coastTicks === 'number' ? c.coastTicks : 0 };
}

/** `AcceptableAimDelta` in radians (`native.acceptableAimDeltaRad`); 0 when absent. A weapon with no turret fires when the body points this close to the target. */
export function aimDeltaOf(def: WeaponDef): number {
  const a = def.native.acceptableAimDeltaRad;
  return typeof a === 'number' && a > 0 ? a : 0;
}

/** `RequestAssistRange` (`native.requestAssistRange`): a shot with this weapon asks same-kind objects of the owner within this range to help; 0 = never. */
export function requestAssistRangeOf(def: WeaponDef): number {
  const r = def.native.requestAssistRange;
  return typeof r === 'number' && r > 0 ? r : 0;
}

/** 2050 (FI-6c-7): the scrap each shot of this weapon costs its owner (`native.scrapPerShot`); 0 = the weapon costs none. Zero Hour weapons never carry it. */
export function scrapPerShotOf(def: WeaponDef): number {
  const n = def.native.scrapPerShot;
  return typeof n === 'number' && n > 0 ? n : 0;
}

/** 2050 (K10): `native.fireOclEveryShots`, how many shots apart the weapon's `fireOcl` list runs (1 = every shot). Zero Hour weapons never carry it. */
export function fireOclEveryShotsOf(def: WeaponDef): number {
  const n = def.native.fireOclEveryShots;
  return typeof n === 'number' && n > 1 ? Math.trunc(n) : 1;
}

/** 2050: the id of this weapon's bunker-buster (`native.bunkerBuster`): the weapon fired in its place at a structure when the owner holds the buster's `scrapPerShot`. Null when it has none. */
export function bunkerBusterOf(def: WeaponDef): string | null {
  const id = def.native.bunkerBuster;
  return typeof id === 'string' && id !== '' && id !== def.id ? id : null;
}

/** The global table of the compiled game data. */
export const globalBonusesOf = (content: SimContent): BonusEntry[] => content.gameData.weaponBonuses.map((b) => ({ ...b }));

/** Combat tables from compiled content. Nothing is converted here: the content compiler already did. */
export function combatDataFromContent(content: SimContent): CombatData {
  const weapons = content.weapons ?? new Map<string, WeaponDef>();
  const armors = content.armors ?? new Map<string, ArmorDef>();
  return { weapon: (id) => weapons.get(id), armor: (id) => armors.get(id), globalBonuses: globalBonusesOf(content) };
}

/** Builds tables from ready-made defs (tests, synthetic rulesets). */
export function combatDataFromDefs(weapons: readonly WeaponDef[], armors: readonly ArmorDef[], globalBonuses: readonly BonusEntry[]): CombatData {
  // persist: immutable - lookup tables of the content's definitions
  const w = new Map(weapons.map((d) => [d.id, d] as const));
  const a = new Map(armors.map((d) => [d.id, d] as const));
  return { weapon: (id) => w.get(id), armor: (id) => a.get(id), globalBonuses };
}
