// The archetype library (`tools/content/archetypes/*.json`, `gen.archetypes/0`): the engine components, weapons, armours, locomotors and object shapes the ruleset is built from. The library
// is data; this module reads it, checks it, and nothing else. `docs/formats/content-toolchain.md` describes every field.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export interface WeaponArchetype {
  type: string; damage: number; radius: number;
  /** The outer ring of a blast (EA `SecondaryDamage`/`SecondaryDamageRadius`): what an object takes beyond the primary radius and inside this one. Left out, a blast has no outer ring. */
  secondary?: number; secondaryRadius?: number;
  range: number; minRange: number; delayMs: number; clip: number; reloadMs: number; speed: number; targets: string[]; autoReload?: 'yes' | 'no' | 'returnToBase';
  /** Ruleset weapon keys copied as they are (EA's names: a suicide bomb's `damageDealtAtSelfPosition` and `radiusDamageAffects` with `suicide`). */
  native?: Record<string, unknown>;
  /**
   * Munitions (`archetypes/munitions.json`, docs/plans/2050-projectiles.md decision 3.4), by library key. `projectile` is a projectile entry: the weapon's shot flies as that object. `fireOcl`
   * and `detonationOcl` are list entries: the creation list run at the firer when it fires, and at the projectile when it detonates (the sim runs them for 2050 weapons only).
   * Left out, the weapon builds as it always did.
   */
  projectile?: string; fireOcl?: string; detonationOcl?: string;
  /** A library weapon key: the bunker-buster fired in this weapon's place at a structure when its owner holds the buster's `scrapPerShot` (the ruleset's `bunkerBuster`). The buster must carry `scrapPerShot`. */
  bunkerBuster?: string;
  /** The weapon's death type where it is not the plain one (a poison weapon kills with `poisoned`); the ruleset's `damage.deathType`. */
  deathType?: string;
  /** How far off the target a unit that cannot stop (a jet) may point and still fire (EA `AcceptableAimDelta`; Zero Hour's jet missiles 30, its bombs 45). Left out, the rules carry 0 and the sim holds a 2 degree tolerance that a circling jet seldom meets. */
  aimDeltaDeg?: number;
}
export interface LocomotorArchetype {
  surfaces: string[]; speed: number; acceleration: number; braking: number; turnRateDegPerSec: number; appearance: string; zAxis: string; lift?: number; preferredHeight?: number;
  /** Fliers: whether a flier may push itself while airborne (EA `AllowAirborneMotiveForce`; without it a Ferry hung at its height and never moved), friction in the air, and the height
   *  from which it counts as an air target. Unstated locomotor keys take EA's defaults (`lib/completeRules.ts` `deriveLocomotor`). */
  allowAirborneMotiveForce?: boolean; apply2DFrictionWhenAirborne?: boolean; airborneTargetingHeight?: number;
  /** Wings (jets): the slowest the aircraft may fly, the speed at which it turns fully, and the circle it flies to hold a point (EA `MinSpeed`, `MinTurnSpeed`, `CirclingRadius`). Left out they are 0, and a jet slows to a crawl over its target. */
  minSpeed?: number; minTurnSpeed?: number; circlingRadius?: number;
  /** A parachute's: the fastest it may fall, how close to its goal it counts as there (in 3D), and how fast a wing holds its height. */
  speedLimitZ?: number; closeEnoughDist?: number; closeEnoughDist3D?: boolean; preferredHeightDamping?: number;
}
export type ComponentRef = string | { use: string; with?: Record<string, unknown> };
export interface ObjectArchetype {
  category: 'infantry' | 'vehicle' | 'aircraft' | 'structure' | 'support';
  kinds: string[]; hp: number; armor: string;
  geometry: { shape: 'sphere' | 'cylinder' | 'box'; majorRadius: number; minorRadius: number; height: number };
  vision: { range: number; shroudClearRange: number };
  locomotor?: string | null; weapons?: Record<string, string>;
  /** Locomotor sets besides `normal` for a helper object (a parachute's `freefall`): set name to a locomotor archetype. */
  locomotorSets?: Record<string, string>;
  cost: { money: number; buildTimeSec: number; refund: number };
  buildable?: 'yes' | 'no'; buildCompletion: 'appearsAtRallyPoint' | 'placedByPlayer';
  tier?: 1 | 2; needs?: string[]; role?: string; isPrerequisite?: boolean;
  energy?: { production: number; bonus: number }; factoryExitWidth?: number; transportSlots?: number;
  /** How many of this archetype a player may own at once, a structure under construction counted (the headquarters: 1, so a lost one is raised again but no second stands beside it). */
  maxSimultaneousOfType?: number;
  /** Crush levels (`crush` of the ruleset object): a crusher of level above 0 runs infantry down; the crushable level is what a heavier crusher needs to beat. Left out: 0 and 0. */
  crush?: { crusherLevel: number; crushableLevel: number };
  /** The body's disabling limit where this archetype states its own (`defaults.subdual` gives the category's): the cap in percent of hp, how often it heals and by how many percent of hp. */
  subdual?: SubdualArchetype;
  experience?: { value: number[]; required: number[]; trainable: boolean };
  components: ComponentRef[];
}
export interface SubdualArchetype { capPercentOfHp: number; healRateMs: number; healPercentOfHp: number }
export interface ComponentTemplate { key: string; type: string; config: Record<string, unknown> }

/** A button an ability puts on the command set of the object that has it (`tools/content/archetypes/abilities.json`, docs/formats/content-toolchain.md "Abilities"). */
export interface AbilityButton {
  action: string;
  /** The weapon slot of a `fireWeapon` / `switchWeapon` button. */
  slot?: 'primary' | 'secondary' | 'tertiary';
  /** The command's name part where the ability has more than one button (`u2050.Cmd_<Entry><as>`); default: the ability's own name. */
  as?: string;
  options?: string[];
  /** Options that apply only when the ability is gated by an upgrade (`needUpgrade`). */
  gatedOptions?: string[];
  /** One command for every object that has it (`u2050.Cmd_<as>`, Evacuate) instead of one per entry. */
  shared?: boolean;
  /** The button's label where it is not the ability's own name (the text of the prose line before its colon). */
  label?: string;
  /** The button's tooltip where the ability's prose line is not what it should say (a power that needs an upgrade says so). */
  tip?: string;
  /** Which of the template's `powers` a `specialPower` button fires (the key of that entry); left out, the template's single `power`. */
  power?: string;
  /** The document upgrade (by name) an `objectUpgrade` button buys: one command per upgrade, shared by every entry that has it (`u2050.Cmd_Upgrade<Name>`). */
  upgrade?: string;
}
/**
 * A component a template adds; `if: "gated"` only when the mapping names an upgrade. Strings in `with` may hold the placeholders of `lib/abilities.ts`. `replaces` names the archetype
 * components (by their key) this one stands in for: a deployed artillery piece's `ai.deployStyle` takes the place of the archetype's `ai.basic` (key `ai`).
 */
export interface TemplateComponent { use: string; with?: Record<string, unknown>; if?: 'gated'; replaces?: string[] }
/** An object a template creates (a field, an eye, a charge): an archetype of the library plus the components it carries. It draws nothing (no-model binding) unless `model` is true. */
export interface HelperObject {
  archetype: string; components?: ComponentRef[]; model?: boolean;
  /** The helper's whole id where one object serves every entry that has the template (a faction's mine: `u2050.KilnMine`); left out, it is `u2050.<Entry><Name>`. */
  id?: string;
  /** The helper's weapons by slot (a gunship's gunner): a `$weapon:<Key>` of the template. */
  weapons?: Record<string, string>;
  /** Weapon sets of its own by condition (a mob member's rifle once the upgrade is bought): the slots that change. */
  weaponLayers?: { condition: string; slots: Record<string, string> }[];
  /** Transport slots the helper takes in a container (a gunner aboard a gunship takes one). */
  transportSlots?: number;
  /** The helper wears the art of this object (`$entryId:comet`, or an id): a carrier that copies the Comet's binding needs no model of its own. */
  art?: string;
  /** Kinds besides the archetype's. */
  kinds?: string[];
  /** The helper has no plain `death.destroy`: its own death module (a missile's slow death) ends it. */
  noDie?: boolean;
}
/**
 * An entry of `archetypes/munitions.json`. A `projectile` is the object a weapon launches (flies on its own components); a `field` is ground a creation list leaves (it lives `lifetimeMs` and fires
 * `weapon`, a library weapon, at itself); a `list` is a creation list that creates one field. Both objects are helpers: they draw nothing (`noModel`), and only those some weapon names are built.
 */
export interface ProjectileMunition { role: 'projectile'; archetype: string; components: ComponentRef[]; kinds?: string[]; label: string }
export interface FieldMunition { role: 'field'; archetype: string; weapon: string; lifetimeMs: number; kinds?: string[]; label: string; /** More components the field helper carries (Slag's slow). */ components?: ComponentRef[] }
export interface ListMunition { role: 'list'; creates: string }
export type MunitionEntry = ProjectileMunition | FieldMunition | ListMunition;

export interface GameBonus { condition: string; field: string; percent: number }

export interface AbilityTemplate {
  family: 'ability'; kind: string;
  /** A sentence added to the tooltip of the Build button of the entry that has the ability (what a passive income building pays and how often): the numbers are the template's own, a test holds them to the components. */
  tipNote?: string;
  /** The special power the ability is: its token and reload (the entry's `u2050.Ability_<Entry><Ability>`). */
  power?: { token: string; reloadMs: number };
  /** An ability that is several special powers (timed and remote charges): key to token and reload; the power's id is `u2050.Ability_<Entry><key>`, `$power:<key>` in the template. */
  powers?: Record<string, { token: string; reloadMs: number }>;
  /** Weapons that belong to no slot of the entry (a charge's blast): key to a library weapon, id `u2050.Weapon_<Entry><key>`, `$weapon:<key>` in the template. */
  extraWeapons?: Record<string, { use: string; id?: string }>;
  /** Locomotor sets the object gets besides `normal`: set name to a locomotor archetype (a bomber's `supersonic`). */
  locomotorSets?: Record<string, string>;
  /** Weapon-set layers an ability adds besides the slots of `weapons` (a rider swap: one set per rider flag); `shared` slots name a library weapon used under its own id. */
  weaponLayers?: { condition: string; slots: Record<string, { use: string; as?: string; shared?: boolean }> }[];
  /** Armour sets the object gets besides its own: condition to an armour archetype (a second life's `secondLife`). */
  armorSets?: Record<string, string>;
  /** Kinds the ability adds to the object (a mine sweeper has the kind `canAttack` once it has a weapon). */
  kinds?: string[];
  /**
   * Decoy buildings (the Tinker's decoy mode): a cheap holographic copy of each named structure, built from a second command set the `mode` upgrade swaps in, and turned into the real
   * building by the `makeReal` upgrade bought on the decoy. `mode` and `makeReal` are document upgrades (they become object upgrades); a builtin upgrade `Real Mode` swaps the first set back.
   */
  decoys?: { of: string[]; costPercent: number; makeReal: string; mode: string };
  /** Document upgrades (by name) that are bought on each object that has the ability, not once for the player: the upgrade becomes `object` and its effect is resolved by this template. */
  objectUpgrades?: string[];
  /** Builtin object upgrades the ability grants itself (no document sells them; `id` is the short id without the namespace). */
  builtinUpgrades?: { id: string; label: string }[];
  /** Weapons the object gets, by slot: a library weapon archetype each, id `u2050.Weapon_<Entry><as or ability name>`. */
  weapons?: Record<string, { use: string; as?: string }>;
  /** The weapon-set condition those weapons belong to (`playerUpgrade`); left out they join the base set. */
  weaponCondition?: string;
  components?: TemplateComponent[];
  objects?: Record<string, HelperObject>;
  buttons?: AbilityButton[];
  gameBonuses?: GameBonus[];
  /** Whole `crates` and `objectCreationLists` entries the ability needs (ids written out, placeholders allowed); the kinds are written only when something adds an entry. */
  crates?: Record<string, unknown>[];
  objectCreationLists?: Record<string, unknown>[];
}
export interface UpgradeEffectTemplate {
  family: 'upgradeEffect'; kind: string;
  /** The library component the effect adds to each target; the upgrade's id goes into its `triggeredBy` when it has that key. */
  component?: string;
  with?: Record<string, unknown>;
  /** More components the effect adds after `component` (a stealth upgrade: the module that may stealth, then the one that lets it), each with its own `with`; their keys are the effect's key with `.1`, `.2` ... */
  also?: ComponentRef[];
  /** The first component is added without the upgrade as its trigger (a stealth module that waits for `upgrade.stealth`, not for the upgrade itself); the `also` components carry the trigger. */
  untriggered?: boolean;
  /** A row for the weapon bonus table of every weapon the target fires (`upgrade.weaponBonus`). */
  weaponBonus?: GameBonus;
  /**
   * Weapons the target gets while it holds the weapon-set condition (`playerUpgrade`, set by an `upgrade.weaponSet` component), by slot: a library weapon archetype each, id
   * `u2050.Weapon_<Entry><as>`. The slots not named keep the target's own weapons, so a kit can add a gun without taking one away. Other effects' weapon bonus rows reach these weapons too.
   */
  weaponLayer?: { condition: string; slots: Record<string, { use: string; as: string }> };
  gameBonuses?: GameBonus[];
  /** The target's armour while the object holds the condition (`playerUpgrade`): its own armour with the listed damage types set to a percent, and/or those types scaled by a percent. The derived armour is `<own><Name>`. */
  armorSet?: { condition: string; name: string; set?: Record<string, number>; scale?: { percent: number; types: string[] } };
  /** A locomotor set the target gets (`normalUpgraded`): its own locomotor with speed, acceleration and braking scaled by `speedPercent`. */
  locomotorSet?: { set: string; speedPercent: number };
  /** Settings of a component the archetype already gives the target (by its key) that the upgrade changes (`$upgrade` stands for the upgrade's id): the supply boost of a Ferry. */
  patch?: { component: string; set: Record<string, unknown> };
  /** A setting of the effect's component taken from the target's hit points: `addMaxHealth` = percent of them. */
  hpPercent?: { field: string; percent: number };
  /** Library weapon archetypes the effect uses under their own ids (`u2050.Weapon_<Archetype>`): a death weapon the `with` names. */
  weapons?: string[];
  /** The power-grid bonus the target gets once the effect's component (`upgrade.powerPlant`) fires. */
  energyBonus?: number;
}
export interface PowerTemplate {
  family: 'power'; kind: string; token: string; reloadMs: number;
  /** Radius of the cursor the player aims with. */
  radius?: number;
  /** The module that runs the power on its host when `components` is left out (a `power.spawn`). */
  module?: string;
  /**
   * The components the power puts on its host, in order (keys `pw.<Power>.<n>`). A `power.spawn` among them gets the power, its creation lists by level and the level sciences filled in;
   * the others take their settings from `with` (`$power` stands for the power's id, `$science:<n>` for a level's science, `$level:<key>` for a per-level value).
   */
  components?: TemplateComponent[];
  /** What the creation list of each level does: create this object (`$object:<Name>`) at the target, or run these steps (placeholders allowed); `location` is where it is made. */
  ocl?: { createObject?: string; steps?: Record<string, unknown>[]; location: string };
  /**
   * Extra creation lists a power mapping may select instead of the default, by name: `u2050.OCL_<Power><Name>`. `assignments.json` points at one with the spawn module's `upgradeOcls`
   * (`{ science, ocl }`), which the sim checks against the player's sciences at the press (the Skyward Relay Drop's two Talons).
   */
  oclVariants?: Record<string, { createObject?: string; steps?: Record<string, unknown>[] }>;
  objects?: Record<string, HelperObject>;
  /** Weapons the helper objects fire or die with: key to a library weapon, id `u2050.Weapon_<Power><Key>`, `$weapon:<Key>` in the template. */
  extraWeapons?: Record<string, { use: string; id?: string }>;
  /** Components added to other entries of the faction (a Recon Drone that lives for a while and sees stealth): by slug or by selector. */
  entryComponents?: { on: string[] | { kind?: string; archetype?: string; category?: string }; unless?: string; components: TemplateComponent[]; locomotorSets?: Record<string, string>; kinds?: string[] }[];
  /** The power is a construct button: the player places this object (`$entryId:warren`) and the power creates it (the Breakout). */
  construct?: string;
  /** Options of the power's button on the host and in the shortcut bar (default `needTargetPos`, `needSpecialPowerScience`). */
  options?: string[];
  /** Several buttons for one power (the three battle plans): each has a name part and its options. */
  buttons?: { as: string; label?: string; options: string[] }[];
  /** False for a passive power (a bounty): no button, no shortcut. */
  shortcut?: boolean;
  /** The power is launched from its host only: the host gets the button, the shortcut bar none (the hack: it names an enemy and the hackers are in the building). */
  hostOnly?: boolean;
  /** FI-7 A3: the power is pressed from the shortcut bar only (Recall acts on the selection, so a button on the host that is selected would always be refused). */
  shortcutOnly?: boolean;
  /** The power's timer is shown to every player (a superweapon). */
  publicTimer?: boolean;
  /** Every level is a power of its own (`u2050.Power_<Name><n>`, each requiring its level's science) with its own module on the host: the bounty. */
  levelPowers?: boolean;
  /** The host gets `onCreate.specialPower`, so a power with no science is ready once the structure stands. */
  onCreate?: boolean;
  /** The helper objects are the same for every level (a level changes only the creation list): no object per level. */
  sharedObjects?: boolean;
  gameBonuses?: GameBonus[];
}
export type AbilityLibEntry = AbilityTemplate | UpgradeEffectTemplate | PowerTemplate;

export interface ArchetypeLibrary {
  components: Record<string, ComponentTemplate>;
  armors: Record<string, Record<string, number>>;
  locomotors: Record<string, LocomotorArchetype>;
  weapons: Record<string, WeaponArchetype>;
  objects: Record<string, ObjectArchetype>;
  /** Projectile and field helpers and the creation lists that make fields (`munitions.json`). */
  munitions: Record<string, MunitionEntry>;
  /** The ability, upgrade-effect and power templates (`abilities.json`). */
  abilities: Record<string, AbilityLibEntry>;
  defaults: Defaults;
}

/** Numbers that belong to no object: the ruleset-wide defaults (`archetypes/defaults.json`). */
export interface Defaults {
  upgradeCost: { money: number; buildTimeSec: number };
  supplyBoxValue: number;
  startingCash: number;
  ranks: { skillPointsNeeded: number; sciencePurchasePointsGranted: number }[];
  hordeRateOfFirePercent: number;
  gameData: Record<string, unknown>;
  ai: { gatherers: { easy: number; normal: number; hard: number }; escalationSeconds: Record<string, number>; waveAt: Record<string, number>; launchSeconds: Record<string, number>; gift: number };
  commandSet: { unitSlotsMax: number; rallySlot: number; sellSlot: number; wide: { unitSlotsMax: number; rallySlot: number; sellSlot: number } };
  /** How a body can be disabled, by the kind of object (`vehicle`, `aircraft`, `structure`; infantry have none). */
  subdual: Record<string, SubdualArchetype>;
  /** Rows of the game-wide weapon bonus table that no template declares: veterancy, the linked-fire bonus. */
  weaponBonuses: GameBonus[];
}

export const ARCHETYPE_SCHEMA = 'gen.archetypes/0';
import { openMapBuild, withoutOpenMapArchetypes } from './openMap';
const DIR_DEFAULT = new URL('../archetypes/', import.meta.url);

type Doc = { schema?: string; kind?: string; entries?: Record<string, unknown> };

function read(dir: URL | string, file: string): Doc {
  const path = typeof dir === 'string' ? join(dir, file) : new URL(file, dir);
  return JSON.parse(readFileSync(path, 'utf8')) as Doc;
}

/** Reads every `*.json` of the directory, grouped by its `kind`. */
export function loadArchetypes(dir: URL | string = DIR_DEFAULT, openMap?: boolean): ArchetypeLibrary {
  const names = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const lib: ArchetypeLibrary = { components: {}, armors: {}, locomotors: {}, weapons: {}, objects: {}, munitions: {}, abilities: {}, defaults: undefined as unknown as Defaults };
  for (const name of names) {
    const doc = read(dir, name);
    if (doc.schema !== ARCHETYPE_SCHEMA) throw new Error(`${name}: schema must be "${ARCHETYPE_SCHEMA}"`);
    const entries = doc.entries ?? {};
    switch (doc.kind) {
      case 'components': Object.assign(lib.components, entries); break;
      case 'armors': Object.assign(lib.armors, entries); break;
      case 'locomotors': Object.assign(lib.locomotors, entries); break;
      case 'weapons': Object.assign(lib.weapons, entries); break;
      case 'objects': Object.assign(lib.objects, entries); break;
      case 'munitions': Object.assign(lib.munitions, entries); break;
      case 'abilities': Object.assign(lib.abilities, entries); break;
      case 'defaults': lib.defaults = entries as unknown as Defaults; break;
      default: throw new Error(`${name}: unknown kind "${String(doc.kind)}"`);
    }
  }
  return openMapBuild(openMap) ? lib : withoutOpenMapArchetypes(lib);
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Every problem of a library, as `where: what` lines; an empty list is a valid library. */
export function validateArchetypes(lib: ArchetypeLibrary): string[] {
  const out: string[] = [];
  const num = (where: string, field: string, v: unknown, min = 0): void => { if (!finite(v) || v < min) out.push(`${where}: ${field} must be a number of at least ${min}`); };
  if (lib.defaults === undefined) out.push('defaults: the library has no defaults.json');
  for (const [id, w] of Object.entries(lib.weapons)) {
    const at = `weapon ${id}`;
    num(at, 'damage', w.damage); num(at, 'radius', w.radius); num(at, 'range', w.range, 1); num(at, 'minRange', w.minRange); num(at, 'delayMs', w.delayMs, 1); num(at, 'clip', w.clip); num(at, 'reloadMs', w.reloadMs); num(at, 'speed', w.speed, 1);
    if (w.secondary !== undefined || w.secondaryRadius !== undefined) {
      num(at, 'secondary', w.secondary); num(at, 'secondaryRadius', w.secondaryRadius);
      if ((w.secondaryRadius ?? 0) < w.radius) out.push(`${at}: secondaryRadius must be at least the primary radius`);
    }
    if (w.minRange >= w.range) out.push(`${at}: minRange must be below range`);
    if (!Array.isArray(w.targets) || w.targets.length === 0) out.push(`${at}: targets must name at least one target class`);
    if (typeof w.type !== 'string' || w.type === '') out.push(`${at}: type is required`);
  }
  for (const [id, a] of Object.entries(lib.armors)) for (const [t, p] of Object.entries(a)) num(`armor ${id}`, `${t} percent`, p);
  for (const [id, l] of Object.entries(lib.locomotors)) {
    const at = `locomotor ${id}`;
    num(at, 'speed', l.speed, 0); num(at, 'acceleration', l.acceleration, 0); num(at, 'braking', l.braking, 0); num(at, 'turnRateDegPerSec', l.turnRateDegPerSec, 0);
    if (!Array.isArray(l.surfaces) || l.surfaces.length === 0) out.push(`${at}: surfaces is required`);
  }
  for (const [id, o] of Object.entries(lib.objects)) {
    const at = `object ${id}`;
    num(at, 'hp', o.hp, 1); num(at, 'cost.money', o.cost?.money); num(at, 'cost.buildTimeSec', o.cost?.buildTimeSec, 0);
    if (lib.armors[o.armor] === undefined) out.push(`${at}: armor "${o.armor}" is not in the library`);
    if (o.locomotor !== undefined && o.locomotor !== null && lib.locomotors[o.locomotor] === undefined) out.push(`${at}: locomotor "${o.locomotor}" is not in the library`);
    if (o.category !== 'structure' && o.category !== 'support' && (o.locomotor === undefined || o.locomotor === null)) out.push(`${at}: a mobile archetype needs a locomotor`);
    for (const [slot, w] of Object.entries(o.weapons ?? {})) if (lib.weapons[w] === undefined) out.push(`${at}: weapon "${w}" of slot ${slot} is not in the library`);
    if ((o.kinds.includes('canAttack')) && Object.keys(o.weapons ?? {}).length === 0) out.push(`${at}: kind canAttack without a weapon`);
    if (!o.kinds.includes('canAttack') && Object.keys(o.weapons ?? {}).length > 0) out.push(`${at}: has a weapon but not the kind canAttack`);
    for (const c of o.components) {
      const name = typeof c === 'string' ? c : c.use;
      if (lib.components[name] === undefined) out.push(`${at}: component "${name}" is not in the library`);
    }
    if (o.experience !== undefined && (o.experience.value.length !== 4 || o.experience.required.length !== 4)) out.push(`${at}: experience needs four levels`);
    if (o.crush !== undefined) { num(at, 'crush.crusherLevel', o.crush.crusherLevel); num(at, 'crush.crushableLevel', o.crush.crushableLevel); }
  }
  const d = lib.defaults;
  if (d !== undefined) {
    for (const [cat, s] of Object.entries(d.subdual ?? {})) { num(`defaults.subdual.${cat}`, 'capPercentOfHp', s.capPercentOfHp); num(`defaults.subdual.${cat}`, 'healRateMs', s.healRateMs); num(`defaults.subdual.${cat}`, 'healPercentOfHp', s.healPercentOfHp); }
    for (const b of d.weaponBonuses ?? []) if (typeof b.condition !== 'string' || typeof b.field !== 'string' || !finite(b.percent)) out.push(`defaults.weaponBonuses: ${JSON.stringify(b)} needs a condition, a field and a percent`);
  }
  out.push(...validateAbilityTemplates(lib), ...validateMunitions(lib));
  return out;
}

/** Problems of the `munitions.json` entries and of the weapons that name them. */
function validateMunitions(lib: ArchetypeLibrary): string[] {
  const out: string[] = [];
  for (const [id, m] of Object.entries(lib.munitions)) {
    const at = `munition ${id}`;
    if (m.role === 'projectile' || m.role === 'field') {
      if (lib.objects[m.archetype] === undefined) out.push(`${at}: archetype "${m.archetype}" is not in the library`);
      if (typeof m.label !== 'string' || m.label === '') out.push(`${at}: label is required`);
    }
    if (m.role === 'projectile') {
      for (const c of m.components) { const name = typeof c === 'string' ? c : c.use; if (lib.components[name] === undefined) out.push(`${at}: component "${name}" is not in the library`); }
      if (!m.components.some((c) => ['dumbProjectile', 'ai.missile'].includes(lib.components[typeof c === 'string' ? c : c.use]?.type ?? ''))) out.push(`${at}: a projectile needs a flight component (a dumbProjectile or ai.missile)`);
    } else if (m.role === 'field') {
      if (lib.weapons[m.weapon] === undefined) out.push(`${at}: weapon "${m.weapon}" is not in the library`);
      if (!finite(m.lifetimeMs) || m.lifetimeMs <= 0) out.push(`${at}: a field needs a lifetime (lifetimeMs above 0)`);
    } else if (m.role === 'list') {
      if (lib.munitions[m.creates]?.role !== 'field') out.push(`${at}: creates "${m.creates}", which is not a field entry`);
    } else out.push(`${at}: role must be projectile, field or list`);
  }
  for (const [id, w] of Object.entries(lib.weapons)) {
    const at = `weapon ${id}`;
    if (w.projectile !== undefined && lib.munitions[w.projectile]?.role !== 'projectile') out.push(`${at}: projectile "${w.projectile}" is not a projectile entry of munitions.json`);
    for (const [field, key] of [['fireOcl', w.fireOcl], ['detonationOcl', w.detonationOcl]] as const) if (key !== undefined && lib.munitions[key]?.role !== 'list') out.push(`${at}: ${field} "${key}" is not a list entry of munitions.json`);
    if (w.detonationOcl !== undefined && w.projectile === undefined) out.push(`${at}: detonationOcl needs a projectile (the list runs where the projectile detonates)`);
    if (w.bunkerBuster !== undefined && lib.weapons[w.bunkerBuster] === undefined) out.push(`${at}: bunkerBuster "${w.bunkerBuster}" is not a weapon of the library`);
    if (w.bunkerBuster !== undefined && lib.weapons[w.bunkerBuster]?.native?.['scrapPerShot'] === undefined) out.push(`${at}: bunkerBuster "${w.bunkerBuster}" has no scrapPerShot (its price)`);
  }
  return out;
}

const SLOTS = ['primary', 'secondary', 'tertiary'];

/** Problems of the `abilities.json` templates: a family that is none of the three, a component, weapon or archetype the library lacks, a button with a missing slot. */
function validateAbilityTemplates(lib: ArchetypeLibrary): string[] {
  const out: string[] = [];
  const componentName = (c: ComponentRef): string => (typeof c === 'string' ? c : c.use);
  for (const [id, t] of Object.entries(lib.abilities)) {
    const at = `ability template ${id}`;
    if (t.family !== 'ability' && t.family !== 'upgradeEffect' && t.family !== 'power') { out.push(`${at}: family must be ability, upgradeEffect or power`); continue; }
    if (typeof t.kind !== 'string' || t.kind === '') out.push(`${at}: kind is required`);
    const needComponent = (name: string): void => { if (lib.components[name] === undefined) out.push(`${at}: component "${name}" is not in the library`); };
    if (t.family === 'ability') {
      for (const c of t.components ?? []) needComponent(c.use);
      for (const [k, w] of Object.entries(t.extraWeapons ?? {})) if (lib.weapons[w.use] === undefined) out.push(`${at}: extra weapon ${k} names "${w.use}", which is not in the library`);
      for (const [set, loco] of Object.entries(t.locomotorSets ?? {})) if (lib.locomotors[loco] === undefined) out.push(`${at}: locomotor set ${set} names "${loco}", which is not in the library`);
      for (const [cond, arm] of Object.entries(t.armorSets ?? {})) if (lib.armors[arm] === undefined) out.push(`${at}: armour set ${cond} names "${arm}", which is not in the library`);
      for (const [i, layer] of (t.weaponLayers ?? []).entries()) for (const [slot, w] of Object.entries(layer.slots)) {
        if (!SLOTS.includes(slot)) out.push(`${at}: weapon layer ${i} slot "${slot}" is not primary, secondary or tertiary`);
        if (lib.weapons[w.use] === undefined) out.push(`${at}: weapon layer ${i} slot ${slot} names "${w.use}", which is not in the library`);
      }
      for (const [k, p] of Object.entries({ ...(t.power === undefined ? {} : { power: t.power }), ...(t.powers ?? {}) })) if (typeof p.token !== 'string' || p.token === '' || !finite(p.reloadMs)) out.push(`${at}: power ${k} needs a token and a reload`);
      for (const b of t.buttons ?? []) if (b.power !== undefined && t.powers?.[b.power] === undefined) out.push(`${at}: a button names the power "${b.power}", which the template does not define`);
      for (const [slot, w] of Object.entries(t.weapons ?? {})) {
        if (!SLOTS.includes(slot)) out.push(`${at}: weapon slot "${slot}" is not primary, secondary or tertiary`);
        if (lib.weapons[w.use] === undefined) out.push(`${at}: weapon "${w.use}" of slot ${slot} is not in the library`);
      }
    }
    if (t.family === 'upgradeEffect') {
      if (t.component !== undefined) needComponent(t.component);
      for (const c of t.also ?? []) needComponent(componentName(c));
      if (t.component === undefined && t.weaponBonus === undefined && t.patch === undefined) out.push(`${at}: an upgrade effect needs a component, a weaponBonus or a patch`);
      if (t.armorSet !== undefined && (t.armorSet.name === '' || (t.armorSet.set === undefined && t.armorSet.scale === undefined))) out.push(`${at}: an armorSet needs a name and a set or a scale`);
      if (t.armorSet?.scale !== undefined && !finite(t.armorSet.scale.percent)) out.push(`${at}: armorSet.scale.percent must be a number`);
      if (t.locomotorSet !== undefined && !finite(t.locomotorSet.speedPercent)) out.push(`${at}: locomotorSet.speedPercent must be a number`);
      for (const w of t.weapons ?? []) if (lib.weapons[w] === undefined) out.push(`${at}: weapon "${w}" is not in the library`);
      for (const [slot, w] of Object.entries(t.weaponLayer?.slots ?? {})) {
        if (!SLOTS.includes(slot)) out.push(`${at}: weaponLayer slot "${slot}" is not primary, secondary or tertiary`);
        if (lib.weapons[w.use] === undefined) out.push(`${at}: weaponLayer slot ${slot} names "${w.use}", which is not in the library`);
      }
    }
    if (t.family === 'power') {
      if (t.components === undefined && t.module === undefined && t.ocl === undefined) out.push(`${at}: a power needs components, a module or a creation list`);
      if (t.module !== undefined) needComponent(t.module);
      for (const c of t.components ?? []) needComponent(c.use);
      if (typeof t.token !== 'string' || t.token === '') out.push(`${at}: token is required`);
      const spawns = (t.components ?? [{ use: t.module ?? 'power.spawn' }]).some((c) => c.use === 'power.spawn');
      if (spawns && (t.ocl === undefined || (typeof t.ocl.createObject !== 'string' && !Array.isArray(t.ocl.steps)))) out.push(`${at}: a power.spawn needs ocl.createObject or ocl.steps`);
      for (const [k, w] of Object.entries(t.extraWeapons ?? {})) if (lib.weapons[w.use] === undefined) out.push(`${at}: extra weapon ${k} names "${w.use}", which is not in the library`);
      for (const ec of t.entryComponents ?? []) for (const c of ec.components) needComponent(c.use);
    }
    if (t.family !== 'upgradeEffect') {
      for (const [name, h] of Object.entries(t.objects ?? {})) {
        if (lib.objects[h.archetype] === undefined) out.push(`${at}: object ${name} names archetype "${h.archetype}", which is not in the library`);
        for (const c of h.components ?? []) needComponent(componentName(c));
      }
      for (const b of t.family === 'ability' ? t.buttons ?? [] : []) {
        if (typeof b.action !== 'string' || b.action === '') out.push(`${at}: a button needs an action`);
        if ((b.action === 'switchWeapon' || b.action === 'fireWeapon') && (b.slot === undefined || !SLOTS.includes(b.slot))) out.push(`${at}: a ${b.action} button needs a weapon slot`);
      }
    }
    for (const g of t.gameBonuses ?? []) if (typeof g.condition !== 'string' || typeof g.field !== 'string' || !finite(g.percent)) out.push(`${at}: gameBonuses row ${JSON.stringify(g)} needs a condition, a field and a percent`);
  }
  return out;
}
