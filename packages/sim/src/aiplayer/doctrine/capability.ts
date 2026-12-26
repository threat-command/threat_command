// What a template can do, read from the loaded rules (docs/plans/2050-ai-roster.md section 1, as the sim sees it): cost, health, armour, what its weapons can hit and how fast they
// hurt, and the components that make it a detector, a stealth carrier or a support unit. The composition features score with it. It names no unit: every test is a weapon target
// token, a damage type, a kind flag or an engine component type, which every faction shares.
//
// Arithmetic: + - * / only (docs/components/dmath.md); the caller sorts before it compares.

import type { ArmorDef, SimContent, TemplateDef, WeaponDef } from '../../contracts';
import { isNonHealthDamage } from '../../combat/damage';
import { isDozerTemplate, isHarvesterTemplate, isUnitTemplate } from '../objects';

/** The game runs at 30 ticks per second; the scores below only compare, so the unit cancels. */
export const TICKS_PER_SECOND = 30;

export interface WeaponCap {
  /** Damage one shot does, splash counted. */
  readonly damage: number;
  /** Ticks per shot, clip reloads averaged in. */
  readonly shotTicks: number;
  readonly damageType: string;
  readonly range: number;
  readonly hitsAir: boolean;
  readonly hitsGround: boolean;
  readonly hitsVehicle: boolean;
  readonly hitsStructure: boolean;
  /** The shot kills the unit that fires it (a suicide blast that reaches its own firer): the unit's damage from this weapon is one shot, not a rate. */
  readonly spends: boolean;
}

export interface Capability {
  readonly id: string;
  readonly cost: number;
  readonly hp: number;
  readonly armor: string | null;
  readonly aircraft: boolean;
  readonly infantry: boolean;
  readonly structure: boolean;
  readonly weapons: readonly WeaponCap[];
  readonly hitsAir: boolean;
  readonly hitsGround: boolean;
  /** Longest range among the weapons that can hit the ground (0 when none). */
  readonly groundRange: number;
  readonly detector: boolean;
  readonly stealth: boolean;
  /**
   * Innate stealth the unit keeps while it fights: the engine's own stealth (no power behind it) that no firing or ability order breaks. Against an enemy with no detector
   * it cannot be hit at all, which is the one thing raw damage per tick does not show.
   */
  readonly fightStealth: boolean;
  /** Its default weapon set holds a weapon that kills the unit when it fires (`spends` on that weapon): a unit that dies with its one shot. */
  readonly spends: boolean;
  /** Heals, shields, or hands out an aura. */
  readonly support: boolean;
  /** Carries an aura that works on the enemy's side (a jammer): worth taking along to a defended base, not to an open field. */
  readonly jammer: boolean;
  /** A unit the doctrine leaves to its plan line: unique, a hero, or one a later feature drives (an ability or a hack). */
  readonly pinned: boolean;
}

const SUPPORT_COMPONENTS = ['autoHeal', 'coverShield', 'heraldField', 'lattice', 'propagandaTower', 'grantStealth'];
/** Components of the abilities that a later feature (R5) drives: a unit that has one keeps its plan line. */
const ABILITY_COMPONENTS = ['power.ability', 'specialAbility', 'commandButtonHunt', 'hijacker', 'stickyBomb', 'overcharge', 'ai.hackInternet', 'container.hackers', 'container.internetHack',
  'jetPack', 'power.hackPower', 'power.cashHack', 'power.blackout', 'power.spawn', 'battlePlan'];

// persist: cache - per compiled template, derived from the rules only (the same content gives the same record), rebuilt on demand after a load
const cache = new WeakMap<TemplateDef, Capability>();

const has = (t: TemplateDef, types: readonly string[]): boolean => t.components.some((c) => types.includes(c.type));

/** Stealth conditions that end when the unit fires, uses an ability, or is ordered to: a unit that drops them in a fight is revealed by its own attack. */
const FIGHT_BREAKING_CONDITIONS = ['firingPrimary', 'firingSecondary', 'firingTertiary', 'usingAbility'];

/**
 * True when the template has a stealth module that switches itself on (`innateStealth`, and not a disguise that an order must start: vision/stealth.ts enables a
 * `disguisesAsTeam` module only when it is woken) and whose forbidden conditions do not include a fight. The rule is the same for every unit.
 */
function holdsStealthInFight(t: TemplateDef): boolean {
  return t.components.some((c) => {
    if (c.type !== 'stealth') return false;
    const cfg = c.config as { innateStealth?: unknown; disguisesAsTeam?: unknown; stealthForbiddenConditions?: unknown } | null;
    if (cfg?.innateStealth !== true || cfg.disguisesAsTeam === true) return false;
    const forbidden = Array.isArray(cfg.stealthForbiddenConditions) ? cfg.stealthForbiddenConditions : [];
    return !forbidden.some((f) => FIGHT_BREAKING_CONDITIONS.includes(f as string));
  });
}

function maxHealth(t: TemplateDef): number {
  for (const c of t.components) {
    if (!c.type.startsWith('body.')) continue;
    const v = (c.config as { maxHealth?: unknown } | null)?.maxHealth;
    if (typeof v === 'number') return v;
  }
  return 1;
}

/**
 * True when a shot kills its own firer: a `suicide` blast (radiusDamageAffects) that reaches the firer. The engine (combat/radiusDamage.ts) kills the firer outright when the weapon has
 * no radius, and otherwise when the blast is centred on the firer (`damageDealtAtSelfPosition`) or its radius reaches the range it fires from (the target is in range, so the
 * firer stands inside the blast centred on the target).
 */
function killsFirer(w: WeaponDef): boolean {
  if (!w.radiusDamageAffects.includes('suicide')) return false;
  const radius = Math.max(w.primaryRadius, w.secondaryRadius);
  return radius <= 0 || w.native['damageDealtAtSelfPosition'] === true || radius >= w.range;
}

export function weaponCap(w: WeaponDef): WeaponCap {
  const avg = (w.delayMinTicks + w.delayMaxTicks) / 2;
  const delay = avg > 0 ? avg : 1;
  const shotTicks = w.clipSize > 0 ? (w.clipSize * delay + w.clipReloadTicks) / w.clipSize : delay;
  const splash = 1 + Math.min(1, w.primaryRadius / 100);
  // a shot that changes no health (a designator's `status`, a kill-garrisoned or subdual shot) does no damage, whatever its number says (the engine's own rule, combat/damage.ts)
  const damage = isNonHealthDamage(w.damageType) ? 0 : w.primaryDamage * splash;
  return {
    damage, shotTicks, damageType: w.damageType, range: w.range,
    hitsAir: w.targets.includes('airborneVehicle'),
    hitsGround: w.targets.includes('ground'),
    hitsVehicle: w.targets.includes('ground') || w.targets.includes('vehicle'),
    hitsStructure: w.targets.includes('ground') || w.targets.includes('structure'),
    spends: killsFirer(w),
  };
}

/** The default weapon set: the one with no condition key, else the first. */
function defaultWeapons(t: TemplateDef, content: SimContent): WeaponCap[] {
  const sets = t.weaponSets ?? [];
  const set = sets.find((s) => s.key === '') ?? sets[0];
  if (set === undefined) return [];
  const out: WeaponCap[] = [];
  for (const w of set.weapons) {
    const def = content.weapons?.get(w.ref);
    if (def !== undefined) out.push(weaponCap(def));
  }
  return out;
}

export function capabilityOf(t: TemplateDef, content: SimContent): Capability {
  const known = cache.get(t);
  if (known !== undefined) return known;
  const weapons = defaultWeapons(t, content);
  const armorSet = (t.armorSets ?? []).find((s) => s.key === '') ?? (t.armorSets ?? [])[0];
  let groundRange = 0;
  for (const w of weapons) if (w.hitsGround && w.range > groundRange) groundRange = w.range;
  const cap: Capability = {
    id: t.id, cost: t.cost.money, hp: maxHealth(t), armor: armorSet?.armor ?? null,
    aircraft: t.kinds.includes('aircraft'), infantry: t.kinds.includes('infantry'), structure: t.kinds.includes('structure'),
    weapons, hitsAir: weapons.some((w) => w.hitsAir), hitsGround: weapons.some((w) => w.hitsGround), groundRange,
    detector: has(t, ['stealthDetector']), stealth: has(t, ['stealth']), fightStealth: holdsStealthInFight(t), spends: weapons.some((w) => w.spends), support: has(t, SUPPORT_COMPONENTS), jammer: t.components.some((c) => c.type === 'aura' && (c.config as { side?: string }).side === 'enemy'),
    pinned: t.kinds.includes('hero') || t.maxSimultaneousOfType > 0 || has(t, ABILITY_COMPONENTS),
  };
  cache.set(t, cap);
  return cap;
}

/** Damage per tick of a template's weapon set `key` (the default set when it has no such key), summed over its weapons: what the vehicle does with that set active. */
export function weaponSetDps(t: TemplateDef, key: string, content: SimContent): number {
  const sets = t.weaponSets ?? [];
  const set = sets.find((s) => s.key === key) ?? sets.find((s) => s.key === '') ?? sets[0];
  if (set === undefined) return 0;
  let dps = 0;
  for (const w of set.weapons) {
    const def = content.weapons?.get(w.ref);
    if (def === undefined) continue;
    const cap = weaponCap(def);
    dps += cap.damage / cap.shotTicks;
  }
  return dps;
}

/** A moving, armed, buildable-in-principle unit the doctrine may put in a team slot (not a worker, a harvester, a structure or an object that only supports). */
export function isArmedUnit(t: TemplateDef, cap: Capability): boolean {
  return isUnitTemplate(t) && !isDozerTemplate(t) && !isHarvesterTemplate(t) && cap.weapons.length > 0 && cap.cost > 0;
}

/** Damage one weapon's shot does to a target of `armor`, 0 when its target tokens exclude the class. */
export function weaponShot(w: WeaponCap, armor: ArmorDef | undefined, cls: 'air' | 'infantry' | 'vehicle' | 'defence'): number {
  const hits = cls === 'air' ? w.hitsAir : cls === 'defence' ? w.hitsStructure : cls === 'vehicle' ? w.hitsVehicle : w.hitsGround;
  if (!hits) return 0;
  const mult = armor?.multiplier[w.damageType] ?? 1;
  return w.damage * mult;
}

/** Damage per tick one weapon does to a target of `armor`, 0 when its target tokens exclude the class. */
export function weaponDps(w: WeaponCap, armor: ArmorDef | undefined, cls: 'air' | 'infantry' | 'vehicle' | 'defence'): number {
  return weaponShot(w, armor, cls) / w.shotTicks;
}
