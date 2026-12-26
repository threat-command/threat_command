// The faction documents read together with the assignments: one `Entry` per object of the ruleset, with the id it gets, its archetype, and the roles of its faction. Everything the
// builders (`build-rules`, `build-strings`, `build-ai`, `bind-units`) need to agree on lives here, so none of them re-derives an id.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FACTIONS, loadFactionDoc, pascal } from './factionDocs';
import type { DocStructure, DocSupport, DocUnit, FactionDoc, FactionSlug } from './factionDocs';
import { grantedByCard, parsePromotions } from './abilities';
import { loadTuning } from './tuning';
import type { EntryTuning, Tuning } from './tuning';
import type { AbilityRef, PowerMapEntry, PromotionMapEntry, PromotionRow, Selector, UpgradeMapEntry } from './abilities';
import { GENERAL_UPGRADE_PREFIX, generalUpgradeName, loadGenerals } from './generals';
import type { CardSpec, GeneralSpec, GeneralsFile, LadderSpec } from './generals';

export const NS = 'u2050';

/** The slot form of an assignments.json `weapon` value: each named slot takes a library weapon (null empties it), an unnamed slot keeps the archetype's. A plain string is `{ primary }`. */
export interface WeaponSlots { primary?: string | null; secondary?: string | null }
export type EntryKind = 'unit' | 'structure' | 'support';
export type Role = 'hq' | 'power' | 'infantry' | 'vehicles' | 'air' | 'supply' | 'tech';

export interface Entry {
  faction: FactionSlug;
  kind: EntryKind;
  slug: string;
  name: string;
  /** `u2050.CommandHub` */
  id: string;
  archetype: string;
  /** A locomotor the faction document's wording calls for where the archetype's default is another (assignments.json `locomotor`), else null. */
  locomotor: string | null;
  /** The primary weapon the faction document's brief calls for where the archetype's default contradicts it (assignments.json `weapon`): a weapon archetype, null for an
   *  entry the brief gives no weapon (a jammer), undefined to keep the archetype's. */
  weapon?: string | null | WeaponSlots;
  /** The numbers `tuning.json` gives the entry over its archetype's (hp, build time, experience, skill points, vision), absent when it has no row. */
  tuning?: EntryTuning;
  /** What the brief says the entry carries (assignments.json `transport`): its capacity in infantry, whether riders fire from inside, and the health it heals riders by (percent a second). */
  transport?: TransportMap;
  /** The turret the entry's model carries (assignments.json `turret`): its weight class, whether its barrel pitches, which weapon slots ride it; absent for a hull-fixed gun. */
  turret?: TurretMap & { turnRateDegPerSec: number };
  /** The armour archetype the brief calls for where the archetype's default is another (assignments.json `armor`), else null. */
  armor: string | null;
  /** The power grid numbers the brief calls for (assignments.json `energy`), else null. */
  energy: { production: number; bonus: number } | null;
  /** The entry shuts down while its player is browned out (assignments.json `powered`): the kind `powered`, as Zero Hour's Patriot and Particle Cannon have it. */
  powered: boolean;
  /** The entry is a machine (assignments.json `machine`): the kind `machine`, which the Jack's Override takes (docs/components/blink-override.md). */
  machine: boolean;
  /** The entry is a large frame (assignments.json `largeFrame`): the kind `largeFrame`, the Null Directive's large size class (Mandate, Writ). Small is kind `infantry`. */
  largeFrame: boolean;
  /** The entry does not count for victory (assignments.json `noVictory`): its archetype's `mpCountForVictory` is dropped, as for walls and defences. */
  noVictory: boolean;
  /** The power the entry draws while it lives (assignments.json `powerUpkeep`: the component `powerUpkeep`; negative = it supplies power), else null. */
  powerUpkeep: number | null;
  /** How each of the entry's ability lines is read (assignments.json `abilities`, by the document's exact prose); a line absent from the map is unmapped. */
  abilityMap: Record<string, AbilityRef>;
  /** The cost the document states, or null (a support object has none). */
  cost: number | null;
  /** The structures this unit is built at (names as the document writes them), or []. A support entry gets its `at` from assignments.json `production`. */
  at: string[];
  /** The player upgrades the player must own to build this entry (assignments.json `production` `requiresUpgrade`), as ids: one `{ upgrade }` prerequisite each. Absent: none. */
  requiresUpgrades?: string[];
  /** The structures the player must own to build this entry (assignments.json `production` `requires`), as ids, INSTEAD of the roles the archetype waits for (`needs`): one `anyOfObjects` prerequisite each. Absent: the archetype's roles. */
  requiresObjects?: string[];
  /** assignments.json `production` sets it: the entry is buildable ('yes') where the document's kind would leave it 'no' (a support entry). */
  producible?: boolean;
  abilities: string[];
  role: string;
  concept: string;
  /** The document entry itself, for the builders that need more of it. */
  doc: DocUnit | DocStructure | DocSupport;
}

/** What an assignment says a carrier carries: capacity in infantry, whether riders fire, the heal rate, whether vehicles may ride too, and who is aboard from the start. */
export interface TransportMap { slots: number; /** The riders come out alive, each on its own free spot, when the carrier is destroyed (the Ark). */ thrownClear?: boolean; fire?: boolean; heal?: number; vehicles?: boolean; /** Only vehicles ride (a heavy-lift carrier: no infantry). */ vehiclesOnly?: boolean; /** The kinds that may ride, in place of infantry (the Razor carries a Tick, kind `latcher`). */ inside?: string[]; payload?: { object: string; count: number } }

/** One row of a rank table: the skill points the rank needs and the promotion points reaching it gives. */
export interface RankRow { skillPointsNeeded: number; sciencePurchasePointsGranted: number }

/** What an assignment says a vehicle's turret is: the weight class names a turn rate in `turretClasses`; `pitch` is true where the model has a BARREL node under its TURRET; `controls` lists the weapon slots whose muzzle rides the turret (default `primary`). */
export interface TurretMap { class: string; pitch: boolean; controls?: ('primary' | 'secondary' | 'tertiary')[] }

export interface FactionModel {
  slug: FactionSlug;
  doc: FactionDoc;
  /** `u2050.FactionArgent` */
  id: string;
  label: string;
  /** Role to the id of the faction's structure that plays it; absent roles are not in the map. */
  roles: Partial<Record<Role, string>>;
  builder: string;
  harvester: string | null;
  baseDefense: string;
  /** The deficit thresholds of the faction's tiered brown-out (assignments.json `brownoutTiers`), else null: the single brown-out. */
  brownoutTiers: { fireDeficit: number; offlineDeficit: number } | null;
  /** The faction's own rank table (assignments.json `ranks`), else null: it plays the ruleset's (`archetypes/defaults.json` `ranks`). */
  ranks: RankRow[] | null;
  entries: Entry[];
  bySlug: Map<string, Entry>;
  byName: Map<string, Entry>;
  /** The upgrades the faction document sells that assignments.json gives effects (by the document's upgrade name). */
  upgradeMap: Record<string, UpgradeMapEntry>;
  /** The price of each upgrade whose price assignments.json sets (`upgradePrices`, tiers resolved), by the document's upgrade name. */
  upgradePrices: Record<string, UpgradePrice>;
  /** The skirmish modes (assignments.json `modes`, the same list for every faction): each names a player upgrade a player is granted at the start; the faction's `upgradeMap` hangs the bonuses on it. */
  modes: ModeSpec[];
  /** The faction's generals (`tools/content/generals.json`, docs/plans/2050-generals-build.md): each is a player upgrade granted at the start (`generalUpgradeName`), whose `grants` are already merged into `upgradeMap` and the entries' `abilityMap`. */
  generals: GeneralSpec[];
  /** The cards of the generals file by name (every faction sees them all; a ladder names the ones it uses) and this faction's ladders: Standard's (`general: null`) and its generals'. */
  cards: Record<string, CardSpec>;
  ladders: LadderSpec[];
  /** assignments.json `hidden`: entry slugs and upgrade names kept out of the player's reach, with the reason. */
  hidden: Record<string, string>;
  /** The special powers assignments.json builds (by the document's power name). */
  powerMap: Record<string, PowerMapEntry>;
  /** What the promotion items do beyond being sciences (by item name). */
  promotionMap: Record<string, PromotionMapEntry>;
  /** The document's promotion rows, parsed: rank, and the items with their levels. */
  promotionRows: PromotionRow[];
}

export interface FactionAssignments {
  roles: Record<string, string>; builder: string; harvester: string | null; baseDefense: string; assign: Record<string, string>;
  locomotor?: Record<string, string>; weapon?: Record<string, string | null | WeaponSlots>; transport?: Record<string, TransportMap>; turret?: Record<string, TurretMap>;
  /** By entry slug, then by the document's exact ability line. */
  abilities?: Record<string, Record<string, AbilityRef | string>>;
  armor?: Record<string, string>;
  /** The price of each upgrade the document sells, by the document's upgrade name: a tier of `upgradeTiers` or its own `{ money, buildTimeSec }`. An upgrade not named costs the archetype default. */
  upgradePrices?: Record<string, string | UpgradePrice>;
  energy?: Record<string, { production: number; bonus: number }>;
  /** Entry slugs that need power: they go offline (disabled `underpowered`) while the faction's power is short. A faction with no power grid draws none, so nothing of it is powered. */
  powered?: string[];
  /** Entry slugs that are machines (FI-6c-3): the kind `machine`, which the Jack's Override (`requireKinds: ["machine"]`) takes. The Null Directive lists every unit. */
  machine?: string[];
  /** Entry slugs that are large frames: the kind `largeFrame`, which a general's "large units" selector and the Null upkeep ledger read. Only the Null Directive lists any. */
  largeFrame?: string[];
  /** Entry slugs that do not count for victory (FI-8 C4a: the Null Directive's Reactors). The victory check then needs another structure standing. */
  noVictory?: string[];
  /** By entry slug: the power the entry draws while it lives (the component `powerUpkeep`; a negative number supplies power). The Null Directive's table; the factions without one draw nothing. */
  powerUpkeep?: Record<string, number>;
  /** The faction's brown-out has tiers by deficit (demand minus supply): 1 any deficit, 2 from `fireDeficit` (units fire slower), 3 from `offlineDeficit` (`powered` objects offline). */
  brownoutTiers?: { fireDeficit: number; offlineDeficit: number };
  /** A rank table of this faction's own, in place of the ruleset's: one row per rank from the first (which needs 0 skill points), the skill points each needs and the promotion points it gives. */
  ranks?: RankRow[];
  /**
   * By entry slug: where and on what terms the entry is built, for an entry the document does not list as a unit built at a structure (a support entry such as the Null Directive's
   * Herald). `at` names the structures (as the document writes them); `requiresUpgrade` names a player upgrade (as an `upgrades` mapping or a mode spells it, `Mode Aggressive`) the
   * player must own: the object gets an `{ upgrade }` prerequisite and the button is restricted ("Requires Aggressive mode") for a player without it. Without `requiresUpgrade` the entry is
   * built at its structures like any unit.
   */
  production?: Record<string, { at: string[]; requiresUpgrade?: string | string[]; requires?: string[] }>;
  /**
   * Content that does nothing yet, kept out of the player's reach until it works: by entry slug (a unit or structure: its object stays in the rules but is not buildable, has no button and is
   * not in the roster) or by upgrade name (the upgrade stays defined but has no button and is not in the roster). The value is the reason, written into the draft report. Delete the row when the
   * thing works.
   */
  hidden?: Record<string, string>;
  upgrades?: Record<string, UpgradeMapEntry>;
  powers?: Record<string, PowerMapEntry>;
  promotions?: Record<string, PromotionMapEntry>;
}
/**
 * A skirmish mode (P5 of docs/plans/2050-originality.md): `name` is the upgrade's name as an `upgrades` mapping spells it (`Mode Defensive` is the player upgrade `u2050.Upgrade_ModeDefensive`),
 * `key` what the setup and a save call the mode, `label` what the person reads. The upgrade is not bought: the player is granted it at the start of the match.
 */
export interface ModeSpec { key: string; name: string; label: string; desc: string }
export interface UpgradePrice { money: number; buildTimeSec?: number }
export interface Assignments {
  factions: Record<string, FactionAssignments>; modes?: ModeSpec[];
  /** The generals of every faction (generals.json): `loadModel` fills it; their `grants` join the faction's `upgrades` and `abilities` before anything is read. */
  generals?: GeneralSpec[];
  /** The promotion cards and ladders of the generals file (generals.json): `loadModel` fills them. */
  cards?: Record<string, CardSpec>;
  ladders?: LadderSpec[];
  /** Named upgrade price tiers (review step 2, task U): a faction's `upgradePrices` names a tier or gives its own price. */
  upgradeTiers?: Record<string, UpgradePrice>;
  /** The turret weight classes a faction's `turret` rows name: the turn rate of each, in degrees a second. */
  turretClasses?: Record<string, { turnRateDegPerSec: number }>;
}

export class ModelError extends Error {}

export const idOf = (name: string): string => `${NS}.${pascal(name)}`;
export const upgradeIdOf = (name: string): string => `${NS}.Upgrade_${pascal(name)}`;
export const factionIdOf = (name: string): string => `${NS}.Faction${pascal(name)}`;

import { OPEN_MAP_UPGRADES, openMapBuild } from './openMap';

export function loadAssignments(repo: string, openMap?: boolean): Assignments {
  const a = JSON.parse(readFileSync(join(repo, 'tools/content/assignments.json'), 'utf8')) as Assignments;
  if (openMapBuild(openMap)) return a;
  // the open map's upgrade is mapped in every faction but not part of a fog-of-war build (lib/openMap.ts)
  for (const f of Object.values(a.factions)) {
    for (const name of OPEN_MAP_UPGRADES) {
      if (f.upgrades !== undefined) delete f.upgrades[name];
      const prices = (f as { upgradePrices?: Record<string, unknown> }).upgradePrices;
      if (prices !== undefined) delete prices[name];
    }
  }
  return a;
}

/** The faction's assignments with its generals' `grants` merged in: a general's upgrade mapping is `upgrades["General <key>"]`, its ability mappings sit among the entry's (`upgrade` defaults to the general's own). */
function withGenerals(slug: string, a: FactionAssignments, gens: GeneralSpec[]): FactionAssignments {
  if (gens.length === 0) return a;
  const upgrades: Record<string, UpgradeMapEntry> = { ...(a.upgrades ?? {}) };
  const abilities: Record<string, Record<string, AbilityRef | string>> = Object.fromEntries(Object.entries(a.abilities ?? {}).map(([k, v]) => [k, { ...v }]));
  for (const g of gens) {
    const name = generalUpgradeName(g.key);
    if (upgrades[name] !== undefined) throw new ModelError(`${slug}: assignments.json already maps the upgrade "${name}" that general ${g.key} owns`);
    if (g.grants?.upgrade !== undefined) upgrades[name] = g.grants.upgrade;
    for (const [entrySlug, lines] of Object.entries(g.grants?.abilities ?? {})) {
      for (const [text, ref] of Object.entries(lines)) {
        if (abilities[entrySlug]?.[text] !== undefined) throw new ModelError(`${slug}/${entrySlug}: general ${g.key} maps the ability line "${text}", which assignments.json maps already`);
        (abilities[entrySlug] ??= {})[text] = 'use' in ref && ref.upgrade === undefined ? { ...ref, upgrade: name } : ref;
      }
    }
  }
  return { ...a, upgrades, abilities };
}

const atNames = (at: string | null | undefined): string[] => (at === undefined || at === null || at === '' ? [] : at.split(',').map((s) => s.trim()).filter((s) => s.length > 0));

export function buildModel(docs: Record<FactionSlug, FactionDoc>, assignments: Assignments, tuning: Tuning = {}): FactionModel[] {
  const out: FactionModel[] = [];
  const allIds = new Map<string, string>();
  for (const slug of FACTIONS) {
    const doc = docs[slug];
    const a0 = assignments.factions[slug];
    if (a0 === undefined) throw new ModelError(`assignments.json has no entry for faction ${slug}`);
    const gens = (assignments.generals ?? []).filter((g) => g.faction === slug);
    const generalNames = gens.map((g) => generalUpgradeName(g.key));
    const a = withGenerals(slug, a0, gens);
    const entries: Entry[] = [];
    const add = (kind: EntryKind, d: DocUnit | DocStructure | DocSupport): void => {
      const archetype = a.assign[d.slug];
      if (archetype === undefined) throw new ModelError(`${slug}/${d.slug}: no archetype in assignments.json`);
      const id = idOf(d.name);
      const where = `${slug}/${d.slug}`;
      const previous = allIds.get(id);
      if (previous !== undefined) throw new ModelError(`${where}: id ${id} is already ${previous}`);
      allIds.set(id, where);
      const anyd = d as DocUnit;
      entries.push({
        faction: slug, kind, slug: d.slug, name: d.name, id, archetype, locomotor: a.locomotor?.[d.slug] ?? null, ...(a.weapon !== undefined && d.slug in a.weapon ? { weapon: a.weapon[d.slug] } : {}), ...(a.transport?.[d.slug] !== undefined ? { transport: a.transport[d.slug] } : {}), ...(a.turret?.[d.slug] !== undefined ? { turret: { ...a.turret[d.slug]!, turnRateDegPerSec: assignments.turretClasses?.[a.turret[d.slug]!.class]?.turnRateDegPerSec ?? NaN } } : {}), ...(tuning[slug]?.[d.slug] !== undefined ? { tuning: tuning[slug]![d.slug] } : {}), armor: a.armor?.[d.slug] ?? null, energy: a.energy?.[d.slug] ?? null, powered: a.powered?.includes(d.slug) === true, machine: a.machine?.includes(d.slug) === true, largeFrame: a.largeFrame?.includes(d.slug) === true, noVictory: a.noVictory?.includes(d.slug) === true, powerUpkeep: a.powerUpkeep !== undefined && d.slug in a.powerUpkeep ? (a.powerUpkeep[d.slug] as number) : null, abilityMap: {}, cost: typeof anyd.cost === 'number' ? anyd.cost : null, at: atNames(anyd.at), abilities: [...(anyd.abilities ?? [])],
        role: d.role, concept: (d as DocUnit).concept ?? '', doc: d,
      });
    };
    doc.units.forEach((u) => add('unit', u));
    doc.structures.forEach((s) => add('structure', s));
    doc.support.forEach((s) => add('support', s));
    const bySlug = new Map(entries.map((e) => [e.slug, e]));
    const byName = new Map(entries.map((e) => [e.name, e]));
    for (const slugKey of Object.keys(a.assign)) if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: assignments.json names "${slugKey}", which the document does not have`);
    for (const slugKey of Object.keys(a.locomotor ?? {})) if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: assignments.json locomotor names "${slugKey}", which the document does not have`);
    for (const slugKey of Object.keys(a.transport ?? {})) if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: assignments.json transport names "${slugKey}", which the document does not have`);
    for (const [slugKey, t] of Object.entries(a.turret ?? {})) {
      if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: assignments.json turret names "${slugKey}", which the document does not have`);
      if (assignments.turretClasses?.[t.class] === undefined) throw new ModelError(`${slug}/${slugKey}: turret class "${t.class}" is not one of assignments.json turretClasses`);
      if (t.controls !== undefined && t.controls.length === 0) throw new ModelError(`${slug}/${slugKey}: a turret that controls no weapon slot does nothing`);
    }
    for (const slugKey of Object.keys(tuning[slug] ?? {})) if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: tuning.json names "${slugKey}", which the document does not have`);
    for (const slugKey of Object.keys(a.weapon ?? {})) if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: assignments.json weapon names "${slugKey}", which the document does not have`);
    for (const slugKey of Object.keys(a.armor ?? {})) if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: assignments.json armor names "${slugKey}", which the document does not have`);
    for (const [slugKey, p] of Object.entries(a.production ?? {})) {
      const entry = bySlug.get(slugKey);
      if (entry === undefined) throw new ModelError(`${slug}: assignments.json production names "${slugKey}", which the document does not have`);
      // a structure is placed by the builder, not trained anywhere: its production row only carries `requiresUpgrade`, with `at` empty
      const placed = entry.kind === 'structure';
      if (!Array.isArray(p.at) || (p.at.length === 0 && !placed)) throw new ModelError(`${slug}/${slugKey}: production needs "at", a list of structure names`);
      if (placed && p.at.length > 0) throw new ModelError(`${slug}/${slugKey}: a structure is placed by the builder; its production row has "at": []`);
      for (const s of p.at) if (byName.get(s)?.kind !== 'structure') throw new ModelError(`${slug}/${slugKey}: production at "${s}" is not a structure of the document`);
      const upgradeNames = new Set([...Object.keys(a.upgrades ?? {}), ...(assignments.modes ?? []).map((m) => m.name), ...generalNames]);
      const need = p.requiresUpgrade === undefined ? [] : Array.isArray(p.requiresUpgrade) ? p.requiresUpgrade : [p.requiresUpgrade];
      for (const u of need) if (!upgradeNames.has(u)) throw new ModelError(`${slug}/${slugKey}: production requiresUpgrade "${u}" is neither an upgrade of the faction nor a mode`);
      if (!placed) {
        entry.at = [...p.at];
        entry.producible = true;
      }
      if (need.length > 0) entry.requiresUpgrades = need.map(upgradeIdOf);
      if (p.requires !== undefined) {
        if (!Array.isArray(p.requires) || p.requires.length === 0) throw new ModelError(`${slug}/${slugKey}: production requires is a list of structures (slugs of the document)`);
        for (const s of p.requires) if (bySlug.get(s)?.kind !== 'structure') throw new ModelError(`${slug}/${slugKey}: production requires "${s}", which is not a structure of the document`);
        entry.requiresObjects = p.requires.map((s) => bySlug.get(s)!.id);
      }
    }
    for (const slugKey of a.powered ?? []) if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: assignments.json powered names "${slugKey}", which the document does not have`);
    for (const slugKey of a.noVictory ?? []) if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: assignments.json noVictory names "${slugKey}", which the document does not have`);
    for (const slugKey of a.machine ?? []) if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: assignments.json machine names "${slugKey}", which the document does not have`);
    for (const slugKey of a.largeFrame ?? []) if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: assignments.json largeFrame names "${slugKey}", which the document does not have`);
    for (const [slugKey, draw] of Object.entries(a.powerUpkeep ?? {})) {
      if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: assignments.json powerUpkeep names "${slugKey}", which the document does not have`);
      if (!Number.isInteger(draw)) throw new ModelError(`${slug}/${slugKey}: powerUpkeep needs an integer draw (negative supplies power)`);
    }
    if (a.brownoutTiers !== undefined) {
      const t = a.brownoutTiers;
      if (!Number.isInteger(t.fireDeficit) || !Number.isInteger(t.offlineDeficit) || t.fireDeficit < 1 || t.offlineDeficit < t.fireDeficit) throw new ModelError(`${slug}: brownoutTiers needs integers 1 <= fireDeficit <= offlineDeficit`);
    }
    if (a.ranks !== undefined) {
      const rows = a.ranks;
      if (!Array.isArray(rows) || rows.length < 2 || rows[0]?.skillPointsNeeded !== 0) throw new ModelError(`${slug}: ranks needs at least two rows, the first needing 0 skill points`);
      rows.forEach((r, i) => {
        if (!Number.isInteger(r.skillPointsNeeded) || !Number.isInteger(r.sciencePurchasePointsGranted) || r.sciencePurchasePointsGranted < 0) throw new ModelError(`${slug}: ranks[${i}] needs integer skillPointsNeeded and sciencePurchasePointsGranted (0 or more)`);
        if (i > 0 && r.skillPointsNeeded <= (rows[i - 1] as RankRow).skillPointsNeeded) throw new ModelError(`${slug}: ranks[${i}] must need more skill points than the rank before it`);
      });
    }
    for (const [slugKey, e] of Object.entries(a.energy ?? {})) {
      if (!bySlug.has(slugKey)) throw new ModelError(`${slug}: assignments.json energy names "${slugKey}", which the document does not have`);
      if (!Number.isFinite(e.production) || !Number.isFinite(e.bonus)) throw new ModelError(`${slug}/${slugKey}: energy needs numeric production and bonus`);
    }
    for (const [slugKey, t] of Object.entries(a.transport ?? {})) {
      const p = t.payload;
      if (p !== undefined && (!bySlug.has(p.object) || !Number.isInteger(p.count) || p.count < 1)) throw new ModelError(`${slug}/${slugKey}: transport payload needs an entry of the document and a count of at least 1`);
    }
    const upgradeNames = new Set([...doc.upgrades.map((u) => u[0]), ...(assignments.modes ?? []).map((m) => m.name), ...generalNames]);
    const upgradePrices: Record<string, UpgradePrice> = {};
    for (const [upName, raw] of Object.entries(a.upgradePrices ?? {})) {
      if (!upgradeNames.has(upName)) throw new ModelError(`${slug}: assignments.json upgradePrices names "${upName}", which the document does not sell`);
      const price = typeof raw === 'string' ? assignments.upgradeTiers?.[raw] : raw;
      if (price === undefined) throw new ModelError(`${slug}/${upName}: the price tier "${String(raw)}" is not in upgradeTiers`);
      if (!Number.isInteger(price.money) || price.money < 0 || (price.buildTimeSec !== undefined && (!Number.isInteger(price.buildTimeSec) || price.buildTimeSec < 1))) throw new ModelError(`${slug}/${upName}: an upgrade price needs a whole money amount and, if given, a whole build time of at least 1 second`);
      upgradePrices[upName] = { ...price };
    }
    const promotionRows = parsePromotions(slug, doc.promotions);
    const itemNames = new Set(promotionRows.flatMap((r) => r.items.map((i) => i.name)));
    // abilities: by entry, by the document's exact prose line
    for (const [slugKey, lines] of Object.entries(a.abilities ?? {})) {
      const entry = bySlug.get(slugKey);
      if (entry === undefined) throw new ModelError(`${slug}: assignments.json abilities names "${slugKey}", which the document does not have`);
      for (const [text, raw] of Object.entries(lines)) {
        const where = `${slug}/${slugKey}`;
        if (!entry.abilities.includes(text)) throw new ModelError(`${where}: assignments.json maps the ability line "${text}", which is not one of the entry's abilities in the document`);
        const ref: AbilityRef = typeof raw === 'string' ? { use: raw } : raw;
        const forms = ['use', 'covered', 'defer'].filter((k) => k in ref);
        if (forms.length !== 1) throw new ModelError(`${where}: the mapping of "${text}" needs exactly one of use, covered or defer`);
        if ('covered' in ref && (typeof ref.covered !== 'string' || ref.covered === '')) throw new ModelError(`${where}: "${text}" is covered without a reason`);
        if ('defer' in ref && (typeof ref.defer !== 'string' || ref.defer === '')) throw new ModelError(`${where}: "${text}" is deferred without a reason`);
        if ('use' in ref && ref.upgrade !== undefined && !upgradeNames.has(ref.upgrade) && !ref.upgrade.startsWith(GENERAL_UPGRADE_PREFIX)) throw new ModelError(`${where}: "${text}" names the upgrade "${ref.upgrade}", which the faction document does not sell`);
        if ('use' in ref) for (const k of ref.also ?? []) if (!bySlug.has(k)) throw new ModelError(`${where}: "${text}" names the entry "${k}" in also, which the document does not have`);
        entry.abilityMap[text] = ref;
      }
    }
    const selectorSlugs = (sel: Selector | undefined, where: string): void => {
      if (Array.isArray(sel)) for (const k of sel) if (!bySlug.has(k)) throw new ModelError(`${where}: names "${k}", which the document does not have`);
    };
    for (const [name, u] of Object.entries(a.upgrades ?? {})) {
      if (!upgradeNames.has(name)) throw new ModelError(`${slug}: assignments.json upgrades names "${name}", which the faction document does not sell`);
      if (u.defer !== undefined || u.covered !== undefined) {
        const reason = u.defer ?? u.covered;
        if (u.defer !== undefined && u.covered !== undefined) throw new ModelError(`${slug}/${name}: an upgrade is deferred or covered, not both`);
        if (typeof reason !== 'string' || reason === '' || (u.effects ?? []).length > 0) throw new ModelError(`${slug}/${name}: a deferred or covered upgrade needs a reason and no effects`);
        continue;
      }
      if (!Array.isArray(u.effects) || u.effects.length === 0) throw new ModelError(`${slug}/${name}: an upgrade mapping needs effects`);
      if (u.type !== undefined && u.type !== 'player' && u.type !== 'object') throw new ModelError(`${slug}/${name}: upgrade type must be player or object`);
      selectorSlugs(u.on, `${slug}/${name}: on`);
      for (const k of u.conflicts ?? []) if (!upgradeNames.has(k)) throw new ModelError(`${slug}/${name}: conflicts names the upgrade "${k}", which the faction document does not sell`);
      for (const fx of u.effects) { selectorSlugs(fx.on, `${slug}/${name}: effect on`); if (fx.on === undefined && u.on === undefined) throw new ModelError(`${slug}/${name}: an effect needs targets (on)`); }
    }
    for (const [name, pw] of Object.entries(a.powers ?? {})) {
      if (!doc.powers.some((p) => p[0] === name)) throw new ModelError(`${slug}: assignments.json powers names "${name}", which the faction document does not list`);
      if ('defer' in pw) {
        // a card whose power waits for its slice (FI-7 F0): it names the slice and the promotion item that buys it, and nothing else
        if (typeof pw.defer !== 'string' || !/^FI-7 \S+/.test(pw.defer)) throw new ModelError(`${slug}/${name}: a deferred power names its slice, "FI-7 <slice>"`);
        if (!itemNames.has(pw.science)) throw new ModelError(`${slug}/${name}: the science "${pw.science}" is not a promotion item of the document`);
        continue;
      }
      const host = bySlug.get(pw.host);
      if (host === undefined || (host.kind === 'unit' && pw.hostUnit !== true)) throw new ModelError(`${slug}/${name}: the host "${pw.host}" is not a structure of the document (a unit hosts a power only with "hostUnit": true)`);
      if (pw.unpausedBy !== undefined && !upgradeNames.has(pw.unpausedBy)) throw new ModelError(`${slug}/${name}: unpausedBy names the upgrade "${pw.unpausedBy}", which the faction document does not sell`);
      if (pw.unlockedBy !== undefined && !upgradeNames.has(pw.unlockedBy)) throw new ModelError(`${slug}/${name}: unlockedBy names the upgrade "${pw.unlockedBy}", which the faction document does not sell`);
      if (grantedByCard(pw) && (pw.science === null || (pw.levels ?? 1) !== 1 || (pw.extraSciences ?? []).length > 0)) throw new ModelError(`${slug}/${name}: a power a card grants (byCard) names its science and has one level and no extra sciences`);
      if (pw.science !== null && !itemNames.has(pw.science) && !grantedByCard(pw)) throw new ModelError(`${slug}/${name}: the science "${pw.science}" is not a promotion item of the document`);
      const item = pw.science === null ? { levels: 1 } : promotionRows.flatMap((r) => r.items).find((i) => i.name === pw.science) ?? { levels: 1 };
      let want = item.levels;
      for (const x of pw.extraSciences ?? []) {
        if (!itemNames.has(x)) throw new ModelError(`${slug}/${name}: extraSciences names "${x}", which is not a promotion item of the document`);
        want += promotionRows.flatMap((r) => r.items).find((i) => i.name === x)!.levels;
      }
      if ((pw.levels ?? 1) !== want) throw new ModelError(`${slug}/${name}: levels ${pw.levels ?? 1} but the promotion item "${pw.science}" (and its extra sciences) has ${want}`);
      for (const [k, v] of Object.entries(pw.perLevel ?? {})) if (!Array.isArray(v) || v.length !== want) throw new ModelError(`${slug}/${name}: perLevel ${k} needs ${want} values`);
    }
    for (const [name, pm] of Object.entries(a.promotions ?? {})) {
      if (!itemNames.has(name)) throw new ModelError(`${slug}: assignments.json promotions names "${name}", which is not a promotion item of the document`);
      for (const k of pm.on) if (!bySlug.has(k)) throw new ModelError(`${slug}/${name}: promotion names "${k}", which the document does not have`);
    }
    for (const name of Object.keys(a.hidden ?? {})) if (!bySlug.has(name) && !doc.upgrades.some((u) => u[0] === name)) throw new ModelError(`${slug}: assignments.json hidden names "${name}", which is neither an entry nor an upgrade of the document`);
    const roles: Partial<Record<Role, string>> = {};
    for (const [role, target] of Object.entries(a.roles)) {
      const e = bySlug.get(target);
      if (e === undefined) throw new ModelError(`${slug}: role ${role} names "${target}", which the document does not have`);
      roles[role as Role] = e.id;
    }
    for (const must of ['hq'] as const) if (roles[must] === undefined) throw new ModelError(`${slug}: the roles need a ${must}`);
    for (const k of [a.builder, a.baseDefense, ...(a.harvester === null ? [] : [a.harvester])]) if (!bySlug.has(k)) throw new ModelError(`${slug}: "${k}" in assignments.json is not an entry of the document`);
    out.push({
      slug, doc, id: factionIdOf(doc.faction.name), label: doc.faction.name, roles, builder: bySlug.get(a.builder)!.id, harvester: a.harvester === null ? null : bySlug.get(a.harvester)!.id,
      baseDefense: bySlug.get(a.baseDefense)!.id, brownoutTiers: a.brownoutTiers === undefined ? null : { ...a.brownoutTiers }, ranks: a.ranks === undefined ? null : a.ranks.map((r) => ({ ...r })), entries, bySlug, byName,
      upgradeMap: a.upgrades ?? {}, upgradePrices, modes: assignments.modes ?? [], generals: gens, cards: assignments.cards ?? {}, ladders: (assignments.ladders ?? []).filter((l) => l.faction === slug), hidden: a.hidden ?? {}, powerMap: a.powers ?? {}, promotionMap: a.promotions ?? {}, promotionRows,
    });
  }
  return out;
}

/** `generals`: the generals file to build with (a test general in the tests); default the committed `tools/content/generals.json`. */
export function loadModel(repo: string, openMap?: boolean, generals?: GeneralsFile): FactionModel[] {
  const docs = Object.fromEntries(FACTIONS.map((s) => [s, loadFactionDoc(repo, s, openMap)])) as Record<FactionSlug, FactionDoc>;
  const assignments = loadAssignments(repo, openMap);
  const file = generals ?? loadGenerals(repo);
  assignments.generals = file.generals;
  assignments.cards = file.cards;
  assignments.ladders = file.ladders;
  return buildModel(docs, assignments, loadTuning(repo, FACTIONS));
}
