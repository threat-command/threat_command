// `npm run content -- rules`: the faction documents and the archetype library produce the `u2050` ruleset (`gen.rules/6`, docs/formats/content-toolchain.md).
//
//   archetype (what kind of thing: numbers of ours)  +  the document's own fields (name, cost, where it is built, abilities)  =  one object of the ruleset
//
// The output is a DRAFT: every number the documents do not state comes from an archetype default, and `draft-report.json` lists them for the content owner. Nothing here reads Zero
// Hour data and nothing invents design: an ability the toolchain cannot express is listed as not encoded, never guessed.
import { readFootprints } from './zh-footprints';
import type { FootprintsFile } from './zh-footprints';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { completeRulesFile } from './lib/completeRules';
import { loadArchetypes, validateArchetypes } from './lib/archetypes';
import type { ArchetypeLibrary, ComponentRef, GameBonus, ObjectArchetype, SubdualArchetype, WeaponArchetype } from './lib/archetypes';
import { pascal } from './lib/factionDocs';
import { weaponSetCrossProduct } from './lib/abilities';
import { NO_PAY_STRUCTURES, structurePay, unitExperience, unitSkillPoints } from './lib/veterancy';
import { COMPONENT_TYPE_NEUTRAL, SPECIAL_POWER_NEUTRAL } from '@threat-command/packs/sim';
import { addGuardButtons } from './lib/guard';
import { addGarrisons } from './lib/garrisons';
import { buildObjectives, readObjectives } from './lib/objectives';
import { NS, idOf, loadModel, upgradeIdOf } from './lib/model';
import type { Entry, FactionModel, Role } from './lib/model';
import { planMunitions, munitionFieldsOf } from './build-munitions';
import { applyCards, cardProblems } from './build-cards';
import type { CardRow } from './build-cards';
import { applyGenerals, generalProblems } from './build-generals';
import { entryArchetype, planAbilities, readAbility, unionBonuses, weaponIdOf } from './build-abilities';
import type { AbilityEffects } from './build-abilities';

/** What the entry pays a killer and what its own levels need (task V: from its cost, `lib/veterancy.ts`); a number tuning.json sets for the entry wins. */
function payOf(a: ObjectArchetype, e: Entry, cost: number, isStructure: boolean): Rec {
  const t = e.tuning;
  let experience: Rec | undefined = a.experience === undefined ? undefined : { ...a.experience };
  let skillPointValue: number[] | undefined;
  if (isStructure) {
    if (!NO_PAY_STRUCTURES.has(e.archetype) && cost > 0) { const p = structurePay(cost); experience = p.experience; skillPointValue = p.skillPointValue; }
  } else if (a.experience !== undefined && cost > 0) {
    // every unit pays by its cost; only a trainable one has levels of its own to reach
    const x = unitExperience(cost);
    experience = { ...a.experience, value: x.value, ...(a.experience.trainable ? { required: x.required } : {}) };
    skillPointValue = unitSkillPoints(cost);
  }
  if (t?.experience !== undefined) experience = { ...(experience ?? {}), trainable: a.experience?.trainable ?? true, value: [...t.experience.value], required: [...t.experience.required] };
  if (t?.skillPointValue !== undefined) skillPointValue = [...t.skillPointValue];
  return { ...(experience === undefined ? {} : { experience }), ...(skillPointValue === undefined ? {} : { skillPointValue }) };
}

export const REPO = fileURLToPath(new URL('../..', import.meta.url));

type Rec = Record<string, unknown>;
type Doc = { entries: Rec[] };

export interface DraftReportEntry {
  id: string; archetype: string; kind: string;
  /** What the document supplied. */
  fromDocs: string[];
  /** What came from the archetype: field to value. */
  fromArchetype: Record<string, unknown>;
  /** What `tuning.json` set over the archetype for this entry (hp, buildTimeSec, experience, skillPointValue, vision); absent when it set nothing. */
  fromTuning?: Record<string, unknown>;
}
export interface DraftReport {
  schema: 'gen.content-draft-report/0';
  draft: true;
  note: string;
  totals: Record<string, number>;
  /** One line per object: the numbers taken from archetype defaults. */
  entries: DraftReportEntry[];
  /** Ruleset-wide numbers taken from `archetypes/defaults.json`. */
  rulesetDefaults: Record<string, unknown>;
  /** Ability lines that are already true (an archetype, an override or another mapping gives them), with the reason. They are encoded, so they are not in `notEncoded`. */
  covered: { id: string; ability: string; reason: string }[];
  /** What the toolchain encoded from the prose: ability lines by template, upgrades by effect, powers by level count, promotion items. */
  encoded: { abilities: { id: string; ability: string; use: string }[]; upgrades: { id: string; effects: string[] }[]; powers: { id: string; levels: number }[]; promotions: string[] };
  /** Design the documents state in prose that the toolchain does not encode: ability lines nothing maps or that are deferred (each with its reason), upgrades with no effect, powers not built, promotion items whose science unlocks nothing. */
  notEncoded: { abilities: { id: string; ability: string; reason: string }[]; upgrades: { id: string; description: string; reason: string }[]; powers: { name: string; description: string; reason?: string }[]; promotions: Record<string, string> };
  /** Buttons the command sets could not hold (more than the slots allow). */
  droppedButtons: { set: string; button: string }[];
  /** Content kept out of the player's reach until it works (assignments.json `hidden`), with the reason. */
  hidden: { id: string; reason: string }[];
}

export interface BuiltRules {
  /** The `rules/<kind>.json` documents by kind, completed to `gen.rules/6`. */
  files: Record<string, { schema: string; kind: string; entries: Rec[] }>;
  /** Ids of the objects a match may build, and the upgrades it may research (the roster file). */
  roster: { objects: string[]; upgrades: string[] };
  report: DraftReport;
  models: FactionModel[];
  /** The ids that are the player-buildable base-faction objects, by faction slug. */
  buildable: Record<string, string[]>;
  /** Helper objects of the ability templates (fields, eyes, charges): they draw nothing, `unit-bindings.json` says so (`noModel`). */
  helperObjects: string[];
  /** Helper objects that draw (`model: true`) with no art of another object: they wear the engine's stand-in until the release has a model of their own id, and keep their archetype's footprint. */
  standInObjects: string[];
  /** Every promotion card of every ladder as built (generals.json), for the Field Manual and the tests. */
  cards: CardRow[];
  /** The label and tip of each command the ability templates made, for `ui/strings/en.json`. */
  labels: Record<string, { label: string; tip: string }>;
  /** Decoy buildings to the real structure whose art they wear (`unit-bindings.json` binds them to it). */
  decoyArt: Record<string, string>;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const unique = <T>(xs: T[]): T[] => [...new Set(xs)];
const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const SLOT = { primary: 'primary', secondary: 'secondary', tertiary: 'tertiary' } as const;

export interface BuildOptions {
  repo?: string;
  lib?: ArchetypeLibrary;
  models?: FactionModel[];
  /** The skirmish AI plans (`build-ai`), already complete entries; absent builds a ruleset without plans. */
  plans?: Rec[];
  /** Per-object footprints over the archetype's geometry (`tools/content/footprints.json`, Zero Hour's scale); default: the committed file, null for none. */
  footprints?: FootprintsFile | null;
}

export function buildRules(opts: BuildOptions = {}): BuiltRules {
  const repo = opts.repo ?? REPO;
  // the planner adds derived armours and locomotors (an upgrade's armour set, a faster tread) to the library it is given: it works on a copy
  const lib0 = opts.lib ?? loadArchetypes();
  const lib: ArchetypeLibrary = { ...lib0, armors: { ...lib0.armors }, locomotors: { ...lib0.locomotors } };
  const problems = validateArchetypes(lib);
  if (problems.length > 0) throw new Error(`the archetype library is invalid:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  const models = opts.models ?? loadModel(repo);
  const d = lib.defaults;
  const footprints = opts.footprints === undefined ? readFootprints(repo) : opts.footprints;
  const geometryOf = (id: string, fallback: Rec): Rec => ({ ...(footprints?.objects[id]?.geometry ?? fallback), small: false });

  const armorId = (k: string): string => `${NS}.Armor_${pascal(k)}`;
  const locoId = (k: string): string => `${NS}.Loco_${pascal(k)}`;
  const usedArmors = new Set<string>();
  const usedLocos = new Set<string>();
  const usedWeapons = new Set<string>();

  // what the abilities, upgrades, powers and promotions of the documents become (build-abilities.ts)
  const plan = planAbilities(lib, models);
  for (const k of plan.sharedWeapons) usedWeapons.add(k);

  const report: DraftReport = {
    schema: 'gen.content-draft-report/0', draft: true,
    note: 'DRAFT. Every value under fromArchetype is a default of the archetype library, not a design number: replace it in docs/skins/2050/<faction>.json (when the toolchain reads that field) or in tools/content/archetypes.',
    totals: {}, entries: [], rulesetDefaults: {},
    covered: plan.report.covered, encoded: plan.report.encoded,
    notEncoded: { abilities: plan.report.notEncodedAbilities, upgrades: [], powers: [], promotions: plan.report.unresolvedPromotions }, droppedButtons: [], hidden: [],
  };

  // ── first pass: what each entry's built-in abilities mean (the mapped ones are in the plan) ──
  const effects = new Map<string, AbilityEffects>();
  for (const f of models) {
    for (const e of f.entries) {
      const eff: AbilityEffects = {};
      for (const text of e.abilities) {
        const r = readAbility(text);
        if (r !== null) Object.assign(eff, r);
      }
      effects.set(e.id, eff);
    }
  }

  const objects: Rec[] = [];
  const weapons: Rec[] = [];
  const upgrades: Rec[] = [];
  const commandSets: Rec[] = [...plan.commandSets];
  const commands = new Map<string, Rec>(plan.commands);
  const cmd = (id: string, action: string, extra: Rec = {}): string => {
    if (!commands.has(id)) commands.set(id, { id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], ...extra });
    return id;
  };
  const buildable: Record<string, string[]> = {};
  const rosterObjects: string[] = [];
  const rosterUpgrades: string[] = [];

  /** The turret row of a vehicle (`Entry.turret`): the library's turret row (the Sentinel's pattern) with the class's turn rate, the pitch the model allows, the weapon slots that ride it, no sweep (the sim has not ported it) and the default recentre delay. */
  function turretRow(t: NonNullable<Entry['turret']>): Rec {
    const base = (lib.components['ai.basicTurret']!.config as { turrets: Rec[] }).turrets[0]!;
    return {
      ...clone(base), turnRateDegPerSec: t.turnRateDegPerSec, controlledSlots: [...(t.controls ?? ['primary'])], allowsPitch: t.pitch, recenterMs: 2000,
      fireAngleSweepDeg: { primary: 0, secondary: 0, tertiary: 0 },
    };
  }

  /** A component from the library, with `$harvester` and friends replaced; null when it names a role the faction lacks. */
  function component(ref: ComponentRef, f: FactionModel, e: Entry, a: ObjectArchetype, quantityFor: (structure: Entry) => Rec[]): Rec | null {
    const name = typeof ref === 'string' ? ref : ref.use;
    const t = lib.components[name]!;
    let config = clone(t.config);
    if (t.type.startsWith('ai.')) config = { ...clone(lib.components['ai.common']!.config), ...config };
    if (typeof ref !== 'string' && ref.with !== undefined) config = { ...config, ...clone(ref.with) };
    let dropped = false;
    const subst = (v: unknown): unknown => {
      if (typeof v === 'string' && v === '$harvester') { if (f.harvester === null) dropped = true; return f.harvester; }
      if (typeof v === 'string' && v === '$builder') return f.builder;
      if (Array.isArray(v)) return v.map(subst).filter((x) => x !== null);
      if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, subst(x)]));
      return v;
    };
    config = subst(config) as Rec;
    if (name === 'spawn.freeHarvester' && (config['spawnTemplates'] as unknown[]).length === 0) dropped = true;
    if (dropped) return null;
    if (t.type === 'production' && e.kind === 'structure') (config as Rec)['quantityModifiers'] = quantityFor(e);
    void a;
    return { key: t.key, type: t.type, config };
  }

  /** How a body of this archetype can be disabled: the archetype's own numbers, else its category's in the defaults (infantry and helpers have none). */
  const subdualOf = (a: ObjectArchetype): { cap: number; rate: number; amount: number } => {
    const key = a.kinds.includes('structure') ? 'structure' : a.kinds.includes('aircraft') || a.category === 'aircraft' ? 'aircraft' : a.kinds.includes('vehicle') || a.category === 'vehicle' ? 'vehicle' : null;
    const s: SubdualArchetype | undefined = a.subdual ?? (key === null ? undefined : d.subdual[key]);
    return s === undefined ? { cap: 0, rate: 0, amount: 0 } : { cap: Math.round((a.hp * s.capPercentOfHp) / 100), rate: s.healRateMs, amount: Math.max(1, Math.round((a.hp * s.healPercentOfHp) / 100)) };
  };

  // units built at a structure (by the document's `at`), in document order
  const producedAt = (f: FactionModel, s: Entry): Entry[] => f.entries.filter((u) => f.hidden[u.slug] === undefined && (u.kind === 'unit' || u.producible === true) && u.at.includes(s.name));
  const quantityFor = (f: FactionModel) => (s: Entry): Rec[] => producedAt(f, s).flatMap((u) => { const q = effects.get(u.id)?.quantity; return q === undefined ? [] : [{ object: u.id, quantity: q }]; });

  const playerUpgradesAt = (f: FactionModel, s: Entry): string[][] => f.doc.upgrades.filter((u) => u[1].split(',').map((x) => x.trim()).includes(s.name) && f.hidden[u[0]!] === undefined && plan.upgradeTypes.get(upgradeIdOf(u[0]!)) !== 'object');

  for (const f of models) {
    buildable[f.slug] = [];
    const structures = f.entries.filter((e) => e.kind === 'structure');
    const roleId = (r: string): string | undefined => f.roles[r as Role];

    // upgrades
    for (const u of f.doc.upgrades) {
      const id = upgradeIdOf(u[0]);
      const atStructures = u[1].split(',').map((x) => x.trim()).filter((n) => f.byName.get(n)?.kind === 'structure');
      const type = plan.upgradeTypes.get(id) ?? 'player';
      const own = plan.upgradeCosts.get(id);
      // a scrap kit (Fray) is paid in scrap at the wreck, by the scrapKits component, never in money and never queued: it gets no money price rather than the money default
      const isScrapKit = [...plan.scrapKits.values()].some((ks) => ks.some((k) => k.upgrade === id));
      const cost = isScrapKit ? { money: 0, buildTimeSec: 0 } : { money: own?.money ?? d.upgradeCost.money, buildTimeSec: own?.buildTimeSec ?? d.upgradeCost.buildTimeSec };
      // an upgrade several factions sell under one name (Base Stealth, docs/plans/base-shield.md) is one entry: each faction's document and mapping apply it to its own building
      if (upgrades.some((x) => x.id === id)) continue;
      upgrades.push({ id, label: u[0], type, cost });
      if (f.hidden[u[0]] === undefined) rosterUpgrades.push(id);
      else report.hidden.push({ id, reason: f.hidden[u[0]]! });
      report.entries.push({ id, archetype: 'upgrade', kind: 'upgrade', fromDocs: ['name', 'where'], fromArchetype: { cost: cost.money, buildTimeSec: cost.buildTimeSec, type } });
      if (!plan.resolvedUpgrades.has(id)) report.notEncoded.upgrades.push({ id, description: `${u[0]}: ${u[2]}`, reason: plan.upgradeReasons.get(id) ?? (atStructures.length === 0 ? `bought "${u[1]}", which is not a structure: no button` : 'the effect is prose: the upgrade can be bought and changes nothing yet') });
    }

    for (const e of f.entries) {
      const a = entryArchetype(lib, e);
      const x = plan.entries.get(e.id);
      const eff = effects.get(e.id) ?? {};
      const isStructure = a.kinds.includes('structure');
      const mobile = !isStructure;
      // every mobile unit counts for a Broadcast Mast (EA KINDOF_SCORE: `propagandaTower` lists only objects of a scoring kind, so without it the mast would heal and buff nobody)
      // `machine` (FI-6c-3): what the Jack's Override takes. The kind is data, so a machine on another faction's list needs nothing else.
      // `powered` (EA KINDOF_POWERED): the entry goes offline while its player is browned out; a faction with no power grid has no brown-out, so it carries none
      const kinds = unique(['selectable', ...(isStructure ? [] : ['score']), ...a.kinds, ...(x?.kinds ?? []), ...(e.transport !== undefined ? ['transport'] : []), ...(e.powered && f.roles.power !== undefined ? ['powered'] : []), ...(e.machine ? ['machine'] : []), ...(e.largeFrame ? ['largeFrame'] : [])]).filter((k) => !(e.noVictory && k === 'mpCountForVictory'));
      const docCost = e.cost;
      const pay = payOf(a, e, docCost ?? a.cost.money, isStructure);
      const fromDocs = ['name', 'role', ...(docCost !== null ? ['cost'] : []), ...(e.at.length > 0 ? ['at'] : [])];
      const sd = subdualOf(a);
      const fromArchetype: Record<string, unknown> = {
        ...(e.tuning?.hp === undefined ? { hp: a.hp } : {}), ...(e.tuning?.buildTimeSec === undefined ? { buildTimeSec: a.cost.buildTimeSec } : {}), armor: a.armor, ...(a.locomotor ? { locomotor: a.locomotor, speed: lib.locomotors[a.locomotor]!.speed } : {}),
        ...(docCost === null ? { cost: a.cost.money } : {}), ...(sd.cap > 0 ? { subdualDamageCap: sd.cap } : {}), ...(e.energy !== null ? { energy: e.energy } : {}), ...(e.powerUpkeep !== null ? { powerUpkeep: e.powerUpkeep } : {}), ...(x?.notes ?? {}),
      };
      for (const [slot, w] of Object.entries(a.weapons ?? {})) {
        const wa = lib.weapons[w]!;
        fromArchetype[`weapon.${slot}`] = { archetype: w, damage: wa.damage, type: wa.type, range: wa.range, delayMs: wa.delayMs };
      }

      // every number tuning.json set over the archetype's, for the draft report (nothing here when the entry has no row)
      const fromTuning: Record<string, unknown> = { ...(e.tuning ?? {}) };
      usedArmors.add(a.armor);
      const obj: Rec = {
        id: e.id, label: e.name, faction: f.id, general: null,
        category: a.category === 'structure' ? 'structure' : a.category === 'support' ? 'support' : 'unit',
        kinds,
        cost: { money: docCost ?? a.cost.money, buildTimeSec: a.cost.buildTimeSec, refund: a.cost.refund },
        buildable: e.producible === true ? 'yes' : e.kind === 'support' ? (a.buildable ?? 'no') : (a.buildable ?? 'yes'),
        buildCompletion: a.buildCompletion,
        prerequisites: [...(x?.prerequisites ?? [])] as Rec[],
        vision: { range: a.vision.range, shroudClearRange: a.vision.shroudClearRange, revealToAllRange: 0 },
        geometry: geometryOf(e.id, a.geometry as unknown as Rec),
        armorSets: [{ key: '', conditions: [], armor: armorId(a.armor) }],
        // a faction with no power grid (the document says so) draws no power: its structures consume nothing
        energy: f.roles.power === undefined ? { production: 0, bonus: 0 } : { ...(e.energy ?? a.energy ?? { production: 0, bonus: 0 }), ...(x?.energyBonus === undefined ? {} : { bonus: x.energyBonus }) },
        ...(a.crush !== undefined ? { crush: a.crush } : {}),
        ...pay,
        ...(a.isPrerequisite === true ? { isPrerequisite: true } : {}),
        ...(a.factoryExitWidth !== undefined ? { factoryExitWidth: a.factoryExitWidth } : {}),
        // what the object takes up in a transport: infantry one slot each (EA's `TransportSlotCount`), the archetype's own number where it states one; 0 rides nothing
        ...((a.transportSlots ?? (a.category === 'infantry' ? 1 : 0)) > 0 ? { transportSlots: a.transportSlots ?? 1 } : {}),
        ...(eff.limit !== undefined ? { maxSimultaneousOfType: eff.limit } : a.maxSimultaneousOfType !== undefined ? { maxSimultaneousOfType: a.maxSimultaneousOfType } : {}),
        // Zero Hour's superweapons (EA `MaxSimultaneousOfType = DeterminedBySuperweaponRestriction`, link key `Superweapon`): the limit is the match's superweapon restriction, pooled across a player's superweapons
        ...(kinds.includes('fsSuperweapon') ? { maxSimultaneousBySuperweaponRule: true, maxSimultaneousLinkKey: 'Superweapon' } : {}),
      };

      // prerequisites: the roles the archetype waits for (a role the faction lacks is dropped)
      // (assignments.json `production` `requires` names the structures instead: Argent's Foundry waits for the Muster Point, Kiln's Vesper for the Assembly Plant)
      if (e.requiresObjects !== undefined) for (const target of e.requiresObjects) (obj['prerequisites'] as Rec[]).push({ anyOfObjects: [target] });
      else for (const role of a.needs ?? []) {
        const target = roleId(role);
        if (target !== undefined && target !== e.id) (obj['prerequisites'] as Rec[]).push({ anyOfObjects: [target] });
      }
      // a player upgrade the entry waits for (assignments.json `production` `requiresUpgrade`; a skirmish mode, a bought upgrade): the player must own it
      for (const u of e.requiresUpgrades ?? []) (obj['prerequisites'] as Rec[]).push({ upgrade: u });
      if (mobile && a.locomotor) {
        usedLocos.add(a.locomotor);
        obj['locomotorSets'] = [{ set: 'normal', refs: [locoId(a.locomotor)] }, ...Object.entries({ ...(a.locomotorSets ?? {}), ...(x?.locomotorSets ?? {}) }).map(([set, loco]) => { usedLocos.add(loco); return { set, refs: [locoId(loco)] }; })];
      }
      // armour sets the abilities add (a second life's bunker armour)
      for (const [cond, arm] of Object.entries(x?.armorSets ?? {})) { usedArmors.add(arm); (obj['armorSets'] as Rec[]).push({ key: cond, conditions: [cond], armor: armorId(arm) }); }
      // wreck cover (FI-5f): every infantry object takes less small-arms and sniper damage behind a wreck, so its armour has a `cover` set and it scans for wrecks
      const coversInfantry = a.category === 'infantry' && e.kind === 'unit';
      if (coversInfantry) { usedArmors.add(`${a.armor}Cover`); (obj['armorSets'] as Rec[]).push({ key: 'cover', conditions: ['cover'], armor: armorId(`${a.armor}Cover`) }); }
      // weapon sets: the base slots, and the cross product of the conditions the object's abilities use (`playerUpgrade` ...)
      const baseArchetypes = Object.entries(a.weapons ?? {});
      const base: Record<string, string> = Object.fromEntries(baseArchetypes.map(([slot, w]) => [slot, weaponIdOf(w)]));
      for (const [, w] of baseArchetypes) usedWeapons.add(w);
      Object.assign(base, x?.baseWeapons ?? {});
      if (Object.keys(base).length > 0 || (x?.layers.length ?? 0) > 0) {
        obj['weaponSets'] = weaponSetCrossProduct(base, x?.layers ?? []).map((set) => ({
          key: set.key, conditions: set.conditions, weapons: (['primary', 'secondary', 'tertiary'] as const).filter((slot) => set.slots[slot] !== undefined).map((slot) => ({ slot: SLOT[slot], ref: set.slots[slot]! })),
          shareReloadTime: false, lockSharedAcrossSets: false,
        }));
      }
      const body = { key: 'body', type: isStructure ? 'body.structure' : 'body.active', config: { maxHealth: a.hp, initialHealth: a.hp, subdualDamageCap: sd.cap, subdualHealRateMs: sd.rate, subdualHealAmount: sd.amount } };
      const replaced = new Set(x?.replaces ?? []);
      // an ability may bring its own body (a second life): it takes the object's health and disabling numbers and stands where the plain body would
      const ownBody = (x?.components ?? []).find((c) => String(c['type']).startsWith('body.'));
      const comps: Rec[] = replaced.has('body') && ownBody !== undefined ? [{ ...clone(ownBody), config: { ...clone(ownBody['config'] as Rec), ...body.config } }] : [body];
      for (const ref of a.components) {
        const c = component(ref, f, e, a, quantityFor(f));
        if (c !== null && !replaced.has(String(c['key']))) comps.push(c);
      }
      // tuning.json `productionRate`: the factory builds faster than the stock rate (the Null Directive's Fabricator)
      if (e.tuning?.productionRate !== undefined) {
        const production = comps.find((c) => c['type'] === 'production');
        if (production === undefined) throw new Error(`${e.id}: tuning.json gives a productionRate but the entry has no production component`);
        production['config'] = { ...(production['config'] as Rec), buildRate: e.tuning.productionRate };
      }
      // tuning.json `printSurge`: Rapid Print Surge speeds this factory up (the Fabricator; the Batch's ability archetype sets it for itself)
      if (e.tuning?.printSurge === true) {
        const production = comps.find((c) => c['type'] === 'production');
        if (production === undefined) throw new Error(`${e.id}: tuning.json gives printSurge but the entry has no production component`);
        production['config'] = { ...(production['config'] as Rec), printSurge: true };
      }
      if (eff.horde !== undefined) comps.push({ key: lib.components['horde']!.key, type: lib.components['horde']!.type, config: { ...clone(lib.components['horde']!.config), minCount: eff.horde } });
      // an ability may stand in for the transport's container with its own kind (a helicopter's helix container keeps a roof structure apart from its passengers): it takes the brief's numbers
      const ownContain = e.transport !== undefined && replaced.has('contain') ? (x?.components ?? []).find((c) => String(c['type']).startsWith('container.')) : undefined;
      if (e.transport !== undefined) {   // a carrier the brief describes (2050 visual review rank 19: eleven transports carried nobody)
        const t = lib.components['container.transport']!;
        const payload = e.transport.payload === undefined ? null : { object: f.bySlug.get(e.transport.payload.object)!.id, count: e.transport.payload.count };
        comps.push({
          key: t.key, type: ownContain === undefined ? t.type : ownContain['type'],
          config: {
            ...clone(t.config), ...(ownContain === undefined ? {} : clone(ownContain['config'] as Rec)), containMax: e.transport.slots, passengersAllowedToFire: e.transport.fire === true, healthRegenPercentPerSec: e.transport.heal ?? 0,
            ...(e.transport.vehicles === true ? { allowInsideKindOf: e.transport.vehiclesOnly === true ? ['vehicle'] : ['infantry', 'vehicle'], forbidInsideKindOf: ['aircraft'] } : {}),
            ...(e.transport.inside === undefined ? {} : { allowInsideKindOf: e.transport.inside }), ...(payload !== null ? { initialPayload: payload } : {}),
            ...(e.transport.thrownClear === true ? { damagePercentToUnits: 0, throwRidersClearOnDeath: true } : {}),
          },
        });
      }
      // settings an upgrade changes in a component the archetype gave (a Ferry's supply boost)
      for (const p of x?.patches ?? []) {
        const target = comps.find((c) => c['key'] === p.component);
        if (target === undefined) throw new Error(`${e.id}: an upgrade patches the component "${p.component}", which the object does not have`);
        const cfg = target['config'] as Rec;
        for (const [k, v] of Object.entries(p.set)) { if (!(k in cfg)) throw new Error(`${e.id}: an upgrade patches "${p.component}.${k}", which that component does not have`); cfg[k] = v; }
      }
      // abilities, upgrade effects, powers and promotions: components under their stable keys
      comps.push(...(x?.components ?? []).filter((c) => !(replaced.has('body') && c === ownBody) && c !== ownContain).map(clone));
      // the turret the entry's model carries: its weight class sets the turn rate, and the row goes into the entry's AI component (an ability may have replaced that component, as the Pyre's deploy does)
      if (e.turret !== undefined) {
        const ai = comps.find((c) => String(c['type']).startsWith('ai.') && Array.isArray((c['config'] as Rec)['turrets']));
        if (ai === undefined) throw new Error(`${e.id}: assignments.json gives it a turret, but it has no AI component to hold one`);
        (ai['config'] as Rec)['turrets'] = [turretRow(e.turret)];
      }
      // the power the entry draws while it lives (the Null Directive: every unit; a negative draw supplies power)
      if (e.powerUpkeep !== null) comps.push({ key: 'powerUpkeep', type: 'powerUpkeep', config: { draw: e.powerUpkeep } });
      if (mobile) comps.push(clone(lib.components['physics']!) as unknown as Rec);
      // Fray's Scrap (docs/plans/2050-faction-identity.md section 4.3): the kits the unit takes for scrap, and the wreck every destroyed vehicle and structure leaves (aircraft fall and leave none, and a Ghost Army ghost, which is not a real unit, vanishes with none)
      const kits = plan.scrapKits.get(e.id);
      if (kits !== undefined) comps.push({ key: 'scrapKits', type: 'scrapKits', config: { kits: kits.map((k) => ({ ...k })), fitAt: [roleId('vehicles'), f.bySlug.get('war-rig')?.id, f.bySlug.get('tinker')?.id].filter((x): x is string => typeof x === 'string'), fitRange: 150 } });
      if ((e.kind === 'unit' || e.kind === 'structure' || (e.kind === 'support' && a.category === 'vehicle')) && (a.category === 'vehicle' || a.category === 'structure') && !a.kinds.includes('aircraft') && !a.kinds.includes('ghost')) comps.push(clone(lib.components['wreckOnDeath']!) as unknown as Rec);
      if (coversInfantry) comps.push(clone(lib.components['wreckCover']!) as unknown as Rec);
      comps.push(clone(lib.components['die']!) as unknown as Rec);
      obj['components'] = comps;
      objects.push(obj);
      report.entries.push({ id: e.id, archetype: e.archetype, kind: e.kind, fromDocs, fromArchetype, ...(Object.keys(fromTuning).length === 0 ? {} : { fromTuning }) });
      if (e.kind === 'unit' || e.kind === 'structure') buildable[f.slug]!.push(e.id);
      if (f.hidden[e.slug] !== undefined) { obj['buildable'] = 'no'; report.hidden.push({ id: e.id, reason: f.hidden[e.slug]! }); }
      if ((obj['buildable'] as string) === 'yes' || e.id === roleId('hq')) rosterObjects.push(e.id);
      if (e.id === f.builder) rosterObjects.push(e.id);
    }

    // ── command sets ──
    const hq = f.entries.find((x) => x.id === roleId('hq'))!;
    const sellCmd = cmd(`${NS}.Cmd_Sell`, 'sell');
    const rallyCmd = cmd(`${NS}.Cmd_Rally`, 'setRallyPoint');
    const limit = d.commandSet.unitSlotsMax;
    const objectOf = (id: string): Rec => objects.find((o) => o['id'] === id) as Rec;
    /** Slots 1..n for the buttons, the overflow past the limit reported as dropped. */
    const slotsFor = (setId: string, buttons: string[], max = limit): { slot: number; command: string }[] => {
      const slots = buttons.map((c, i) => ({ slot: i + 1, command: c }));
      if (slots.length <= max) return slots;
      for (const y of slots.slice(max)) report.droppedButtons.push({ set: setId, button: y.command });
      return slots.slice(0, max);
    };
    for (const s of structures) {
      const units = producedAt(f, s);
      // a unit some general adds is on that general's bar only (build-generals.ts strips it from the base bars), so it takes no cell of the base bar: its command is still made
      const addedByGeneral = new Set(f.generals.flatMap((g) => g.adds.map((a) => a.slug)));
      const trains: string[] = units.map((u) => [u, cmd(`${NS}.Cmd_Train${pascal(u.name)}`, 'unitBuild', { object: u.id })] as const).filter(([u]) => !addedByGeneral.has(u.slug)).map(([, c]) => c);
      const others: string[] = [];
      // the second step of a one-button upgrade (`secondStepOf`) is in no base bar: owning the first step swaps in a bar that sells it in the first step's slot
      const secondSteps: { first: string; second: string; command: string }[] = [];
      for (const u of playerUpgradesAt(f, s)) {
        const first = f.upgradeMap[u[0]!]?.secondStepOf;
        const command = cmd(`${NS}.Cmd_Upgrade${pascal(u[0]!)}`, 'playerUpgrade', { upgrade: upgradeIdOf(u[0]!) });
        if (first === undefined) others.push(command); else secondSteps.push({ first, second: u[0]!, command });
      }
      others.push(...(plan.entries.get(s.id)?.buttons ?? []));
      const setId = `${NS}.Set_${pascal(s.name)}`;
      // generals-fray stabilisation: the Chop Shop lists every unit any Fray general adds (the base bar strips them later, build-generals.ts), so its trains alone fill the wide bar and Sell Scrap fell off it. The
      // overflow now comes off the last trains (the units added last in the document), never off an ability or upgrade button.
      const wideMax = d.commandSet.wide.unitSlotsMax;
      const keptTrains = trains.length + others.length > wideMax ? Math.max(0, wideMax - others.length) : trains.length;
      for (const c of trains.slice(keptTrains)) report.droppedButtons.push({ set: setId, button: c });
      const buttons: string[] = [...trains.slice(0, keptTrains), ...others];
      // a structure with more buttons than the narrow bar holds (the headquarters: powers, the hack uplink, the one firewall button, hackers out) gets the wide layout: the bar is 8 wide for it and Rally and Sell sit in
      // the last two cells of its second row (docs/components/hack-power.md "The headquarters' bar"). Past the wide limit a button is dropped and reported, as before.
      const wide = buttons.length + units.filter((u) => addedByGeneral.has(u.slug)).length > limit;
      const slots = slotsFor(setId, buttons, wide ? d.commandSet.wide.unitSlotsMax : limit);
      const makes = units.length > 0;
      if (makes) slots.push({ slot: wide ? d.commandSet.wide.rallySlot : d.commandSet.rallySlot, command: rallyCmd });
      slots.push({ slot: wide ? d.commandSet.wide.sellSlot : d.commandSet.sellSlot, command: sellCmd });
      commandSets.push({ id: setId, slots });
      objectOf(s.id)['commandSet'] = setId;
      for (const step of secondSteps) {
        const firstCmd = `${NS}.Cmd_Upgrade${pascal(step.first)}`;
        if (!slots.some((x) => x.command === firstCmd)) throw new Error(`${f.slug}/${step.second}: secondStepOf "${step.first}", which ${s.name}'s bar does not sell`);
        const swapId = `${setId}_${pascal(step.second)}`;
        commandSets.push({ id: swapId, slots: slots.map((x) => (x.command === firstCmd ? { ...x, command: step.command } : x)) });
        const comps = objectOf(s.id)['components'] as Rec[];
        const t = lib.components['upgrade.commandSet']!;
        comps.splice(Math.max(0, comps.findIndex((x) => x['key'] === 'die')), 0, { key: 'firewall.commandSet', type: t.type, config: { ...clone(t.config), triggeredBy: [upgradeIdOf(step.first)], commandSet: swapId } });
      }
    }
    // the builder constructs every structure a faction can build, in document order (and keeps its own ability buttons after them)
    // a builder has no Rally or Sell, so its bar runs to slot 14 (the bar's last cell); Argent's Mason fills the twelve with structures alone
    // the headquarters goes last, so a button keeps its place for a player who already knows the bar; a lost headquarters can be raised again (solar.io, 2026-12-10, report threat_command-21)
    const buildable2 = [...f.entries.filter((x) => x.id !== hq.id && objectOf(x.id)['category'] === 'structure' && objectOf(x.id)['buildable'] === 'yes'), ...(objectOf(hq.id)['buildable'] === 'yes' ? [hq] : [])];
    const builderEntry = f.entries.find((x) => x.id === f.builder)!;
    const builderSet = `${NS}.Set_${pascal(builderEntry.name)}`;
    commandSets.push({ id: builderSet, slots: slotsFor(builderSet, [...buildable2.map((x) => cmd(`${NS}.Cmd_Build${pascal(x.name)}`, 'dozerConstruct', { object: x.id })), ...(plan.entries.get(f.builder)?.buttons ?? [])], d.commandSet.sellSlot) });
    objectOf(f.builder)['commandSet'] = builderSet;
    // any other object with buttons of its own gets a set of its own: slots 1..n in prose order, a carrier keeping Evacuate at the end
    for (const e of f.entries) {
      const o = objectOf(e.id);
      if (e.kind === 'structure' || e.id === f.builder || o['commandSet'] !== undefined) continue;
      // a unit that is a producer (a document `at` names it: the Forge Crawler builds Rams and Breakers in the field) gets the train buttons first and a Rally button, as a factory does
      const trains = e.kind === 'unit' ? producedAt(f, e).map((u) => cmd(`${NS}.Cmd_Train${pascal(u.name)}`, 'unitBuild', { object: u.id })) : [];
      const own = [...trains, ...(plan.entries.get(e.id)?.buttons ?? [])];
      if (own.length === 0) continue;
      const setId = `${NS}.Set_${pascal(e.name)}`;
      const buttons = e.transport !== undefined ? [...own.filter((c) => c !== `${NS}.Cmd_Evacuate`), cmd(`${NS}.Cmd_Evacuate`, 'evacuate')] : own;
      const slots = slotsFor(setId, buttons);
      if (trains.length > 0) slots.push({ slot: d.commandSet.rallySlot, command: rallyCmd });
      // a structure that is not an entry of the document's structure list (a general's Citadel Blockhouse) can still be sold
      if ((o['kinds'] as string[]).includes('structure')) slots.push({ slot: d.commandSet.sellSlot, command: sellCmd });
      commandSets.push({ id: setId, slots });
      o['commandSet'] = setId;
    }
    // a transport's riders get out with Evacuate
    const carriers = f.entries.filter((x) => x.transport !== undefined);
    if (carriers.length > 0) {
      const transportSet = `${NS}.Set_Transport`;
      if (!commandSets.some((c) => c['id'] === transportSet)) commandSets.push({ id: transportSet, slots: [{ slot: 1, command: cmd(`${NS}.Cmd_Evacuate`, 'evacuate') }] });
      for (const x of carriers) { const o = objectOf(x.id); if (o['commandSet'] === undefined) o['commandSet'] = transportSet; }
    }
    for (const x of buildable2) rosterObjects.push(x.id);
  }

  // decoy buildings (the Tinker's decoy mode): a holographic copy of a real structure for a fraction of its price, which Make Real turns into the building
  const decoyArt: Record<string, string> = {};
  const decoyKinds = new Set(['selectable', 'structure']);
  for (const dc of plan.decoys) {
    const real = objects.find((o) => o['id'] === dc.realId) as Rec;
    const o = clone(real);
    const cost = real['cost'] as { money: number; buildTimeSec: number };
    o['id'] = dc.id;
    o['label'] = `Decoy ${String(real['label'])}`;
    o['general'] = null;
    o['kinds'] = unique([...(real['kinds'] as string[]).filter((k) => decoyKinds.has(k)), 'fsFake']);
    o['cost'] = { money: Math.round((cost.money * dc.costPercent) / 100), buildTimeSec: Math.max(1, Math.round((cost.buildTimeSec * dc.costPercent) / 100)), refund: 0 };
    o['buildable'] = 'yes';
    o['prerequisites'] = [];
    o['energy'] = { production: 0, bonus: 0 };
    o['commandSet'] = dc.commandSet;
    for (const k of ['isPrerequisite', 'factoryExitWidth', 'weaponSets', 'maxSimultaneousOfType', 'experience', 'skillPointValue']) delete o[k];   // a decoy pays nothing, so it cannot be farmed
    const comps = real['components'] as Rec[];
    o['components'] = [
      clone(comps.find((c) => c['key'] === 'body')!),
      { key: 'ab.MakeReal.0', type: 'upgrade.replaceObject', config: { triggeredBy: [dc.makeRealUpgrade], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, replaceObject: dc.realId } },
      clone(lib.components['die']!) as unknown as Rec,
    ];
    objects.push(o);
    rosterObjects.push(dc.id);
    decoyArt[dc.id] = dc.realId;
    report.entries.push({ id: dc.id, archetype: 'decoy', kind: 'decoy', fromDocs: [], fromArchetype: { hp: ((comps.find((c) => c['key'] === 'body') as Rec)['config'] as { maxHealth: number }).maxHealth, buildTimeSec: (o['cost'] as { buildTimeSec: number }).buildTimeSec, cost: (o['cost'] as { money: number }).money, of: dc.realId } });
    plan.labels.set(`${NS}.Cmd_Build${dc.id.slice(NS.length + 1)}`, { label: String(o['label']), tip: `A holographic copy of the ${String(real['label'])} for ${dc.costPercent} percent of its price; Make Real turns it into the building.` });
    const makeReal = cmd(`${NS}.Cmd_UpgradeMakeReal`, 'objectUpgrade', { upgrade: dc.makeRealUpgrade });
    commandSets.push({ id: dc.commandSet, slots: [{ slot: 1, command: makeReal }, { slot: d.commandSet.sellSlot, command: cmd(`${NS}.Cmd_Sell`, 'sell') }] });
  }
  // the builder's decoy set: a construct button per decoy, and the way back to the real buildings
  for (const setId of unique(plan.decoys.map((dc) => dc.builderSet))) {
    const mine = plan.decoys.filter((dc) => dc.builderSet === setId);
    const buttons = [...mine.map((dc) => cmd(`${NS}.Cmd_Build${dc.id.slice(NS.length + 1)}`, 'dozerConstruct', { object: dc.id })), cmd(`${NS}.Cmd_UpgradeRealMode`, 'objectUpgrade', { upgrade: mine[0]!.realModeUpgrade })];
    plan.labels.set(`${NS}.Cmd_UpgradeRealMode`, { label: 'Real Mode', tip: 'Back to building real structures.' });
    commandSets.push({ id: setId, slots: buttons.map((c, i) => ({ slot: i + 1, command: c })) });
  }

  // Guard and Guard Area for every military unit (lib/guard.ts holds the rule): the two buttons close the unit's bar
  const guardCmd = cmd(`${NS}.Cmd_Guard`, 'guard');
  const guardAreaCmd = cmd(`${NS}.Cmd_GuardArea`, 'guardZone');
  plan.labels.set(guardCmd, { label: 'Guard', tip: 'Click the ground or a friendly unit: hold that spot and fight whatever comes near.' });
  plan.labels.set(guardAreaCmd, { label: 'Guard area', tip: 'Drag out a circle on the ground: the squad spreads over it, patrols it and fights whatever enters.' });
  addGuardButtons(objects, commandSets, { guard: guardCmd, guardArea: guardAreaCmd, ns: NS });

  // the generals (tools/content/generals.json, build-generals.ts): their upgrades, prerequisites, bar swaps and tilts, over the bars as they now stand
  const generals = applyGenerals({
    models, lib, objects, upgrades, commandSets, commands, cmd, rosterUpgrades, report,
    purchaseSetsOf: (slug) => plan.factions.get(slug)?.purchaseSets ?? [],
  });
  // the promotion cards (generals.json `cards` and `ladders`, build-cards.ts): the wrapper sciences, the sets, the traits' upgrades; a general's ladder replaces the faction's own sets it was given
  const cards = applyCards({
    models, lib, objects, upgrades, commandSets, cmd, rosterUpgrades, labels: plan.labels, generals, report,
    scienceIds: new Set(plan.sciences.map((s) => String(s['id']))),
  });

  // The words of a unit's own ability button, a wall segment and the Herald: commands no faction document names as a unit or structure, so their tooltip (the plate's
  // description) comes from here. Each label is the one the bar already showed; each tip is the ability line of the unit that carries the button, in the documents' terms.
  const abilityWords: [string, string, string][] = [
    ['Cmd_ArkUnpack', 'Unpack', 'Unpacks the Ark into a Camp where it stands, in 6 seconds (half that with Quick Hitch).'],
    ['Cmd_AuditMark', 'Mark', 'Marks a visible enemy object within 300 for 12 seconds: the Null Directive\'s damage to it rises 25 percent. Reload 30 seconds.'],
    ['Cmd_BreakerHarpoon', 'Harpoon', 'Tethers a vehicle within 175 for 8 seconds: a ground vehicle cannot move, and a helicopter is dragged down. The tether breaks if the Breaker is pulled more than 250 away.'],
    ['Cmd_BreakerThermite', 'Thermite Charge', 'Runs up to an enemy vehicle and plants a thermite charge. 4 seconds later it deals 600 damage that no armour reduces. Reload: 30 seconds.'],
    ['Cmd_BuildArgentWall', 'Argent Wall', 'A wall segment, built in a line to close off a path.'],
    ['Cmd_BuildKilnWall', 'Kiln Wall', 'A wall segment, built in a line to close off a path.'],
    ['Cmd_BuildTankTrap', 'Tank Trap', 'Stops every ground vehicle, its owner\'s too; infantry walk through it. Place a line of them to close a road or gap to vehicles.'],
    ['Cmd_CachePack', 'Pack up', 'Packs the Cache into a Caravan in 6 seconds (half that with Quick Hitch). The Caravan unpacks back into a Cache where it stands.'],
    ['Cmd_CampPack', 'Pack up', 'Packs the Camp back into an Ark in 6 seconds (half that with Quick Hitch). Only a Camp made by unpacking an Ark can do this.'],
    ['Cmd_CaravanUnpack', 'Unpack', 'Unpacks the Caravan into the Cache or Hideout it was packed from, where it stands, in 6 seconds (half that with Quick Hitch).'],
    ['Cmd_CipherTap', 'Tap', 'The Cipher goes inside an enemy structure and stays. The Command Hub then shells that structure about every 10 seconds while the Tap lives.'],
    ['Cmd_CinderLineRun', 'Line run', 'Draw a line up to 600 long: the Cinder flies it, dropping twenty fire bombs evenly along it. Each leaves burning ground for 8 seconds that hurts enemies only. Then it flies home to reload.'],
    ['Cmd_CometLineRun', 'Line run', 'Draw a line up to 1600 long: the Comet flies it at attack speed, dropping six bombs evenly along it, then flies home to reload.'],
    ['Cmd_DrillYardPack', 'Pack up', 'Packs the Drill Yard back into a Hive in 6 seconds (half that with Quick Hitch). Only a Yard made by unpacking a Hive can do this.'],
    ['Cmd_HushPulse', 'Hush Pulse', 'Silences every enemy object within 200 for 5 seconds: it starts no unit ability, and an aura or field it is the source of gives nothing. Weapons and movement are not stopped. Reload 60 seconds.'],
    ['Cmd_HideoutPack', 'Pack up', 'Packs the Hideout into a Caravan in 6 seconds (half that with Quick Hitch). Its powers keep their remaining time, and the Caravan unpacks back into a Hideout.'],
    ['Cmd_HiveUnpack', 'Unpack', 'Unpacks the Hive into a Drill Yard where it stands, in 6 seconds (half that with Quick Hitch).'],
    ['Cmd_JackJackOverride', 'Override', 'An enemy machine within 200 becomes the Jack\'s for 30 seconds and fires on its owner. Reload 45 seconds.'],
    ['Cmd_LancerOverwatch', 'Overwatch', 'The Lancer fires only at aircraft and vehicles while on. Its first shot after 3 seconds without firing does double damage. Any order turns Overwatch off.'],
    ['Cmd_LevyCapture', 'Claim building', 'Holds a neutral or enemy-held structure for 30 seconds (10 on a cannon or drone tower), with no enemy infantry within 120, and it becomes Kiln\'s for good. Enemy infantry nearby pauses the claim; leaving drains it. Town buildings are entered, not claimed.'],
    ['Cmd_MantisPerch', 'Perch', 'Lands the Mantis where it is, to stand as a ground target with 40 percent more weapon range. Any order that moves it lifts it again.'],
    ['Cmd_MenderRecall', 'Recall', 'Puts the infantry the Mender carries out at the exit of the nearest Muster Point of yours.'],
    ['Cmd_MiteTap', 'Tap', 'The Mite goes inside an enemy building and stays. In a power plant it takes half the plant\'s output for the Null Directive; in any other building it draws 2 power and slows the building by a quarter.'],
    ['Cmd_NomadJetPack', 'Jet Pack', 'Launches the Nomad to any point on the map, where it drops in. Anti-air can hit it in flight.'],
    ['Cmd_MagpieEatWreck', 'Eat Wreck', 'Drives up to a wreck, works on it for 3 seconds, and eats it: the Magpie regains half of its full health and the wreck is gone, its scrap lost. Another order cancels it. Not at full health. Reload 5 seconds.'],
    ['Cmd_NomadResurrect', 'Resurrect', 'Rebuilds a ground-vehicle wreck within 100 as a Fray vehicle at half health, after a 5-second channel. Reload 60 seconds.'],
    ['Cmd_PartisanCapture', 'Capture building', 'Captures a neutral building.'],
    ['Cmd_RamCharge', 'Charge', 'Charges for 3 seconds at twice its speed, crushing the light enemy vehicles it runs into. Reload 30 seconds.'],
    ['Cmd_RazorLaunch', 'Launch', 'Throws the Tick the Razor carries up to 250 away. The Tick clamps onto an enemy ground vehicle within 25 of where it lands, or lands free.'],
    ['Cmd_BuzzardLaunch', 'Launch', 'Throws one of the Ticks the Buzzard carries up to 250 away. The Tick clamps onto an enemy ground vehicle within 25 of where it lands, or lands free. The Buzzard builds a new Tick every 20 seconds while it carries fewer than three.'],
    ['Cmd_ReactorGridLease', 'Lease Power', "Needs Grid Lease. While on, the Reactor's 6 power leaves your grid and it pays 40 money every 10 seconds, even into a brown-out. At most 3 Reactors at once."],
    ['Cmd_FusionFurnaceOverdrive', 'Overdrive', 'Needs the Overdrive upgrade. While on, pays 16 money a second and adds 5 heat a second, so the furnace reaches its heat cap in 20 seconds. At the cap it burns itself and the Kiln structures next to it. At most 3 furnaces on at once.'],
    ['Cmd_ChopShopSellScrap', 'Sell Scrap', 'Trades scrap for money at a poor rate.'],
    ['Cmd_RipperPounce', 'Pounce', 'Leaps to a point within 120, over walls and cliffs, to close on an enemy. Anti-air can hit it in flight. Reload 25 seconds.'],
    ['Cmd_SkitterHop', 'Hop', 'Leaps to a point within 250, over walls and cliffs. Anti-air can hit it in flight. Reload 20 seconds.'],
    ['Cmd_SplicerTap', 'Tap', 'The Splicer goes inside an enemy structure and stays, siphoning 3 money a second from its owner to Kiln while the Tap lives.'],
    ['Cmd_StalkerCapture', 'Capture building', 'Captures a neutral building.'],
    ['Cmd_TickDetonate', 'Detonate', 'Blows up the vehicle the Tick is clamped to. Otherwise the Tick blows by itself after 15 seconds, or when the vehicle dies.'],
    ['Cmd_TickLatch', 'Latch', 'Clamps the Tick onto an enemy ground vehicle, which is disabled while the Tick holds it.'],
    ['Cmd_TrainHerald', 'Herald', 'A walking reactor that adds power and keeps the units near it firing at full rate in a brown-out. The Fabricator builds it for the Grid general.'],
    ['Cmd_TrojanDetonate', 'Detonate', 'Sets off the Trojan\'s pulse now: every machine and structure within 120 is disabled for 8 seconds, your own included.'],
    ['Cmd_VesperFlashover', 'Flashover', 'Marks a visible enemy within 300 for 10 seconds: Kiln weapons aimed at it build no heat. Reload 40 seconds.'],
    ['Cmd_VesperGrapple', 'Grapple', 'A zip line to a point within 500, over walls and cliffs, in about 2 seconds. Anti-air can hit her in flight. Reload 20 seconds.'],
    ['Cmd_VesperYank', 'Yank', 'Pulls a visible enemy infantry unit (not a hero) within 250 to her, for up to 4 seconds. It cannot move meanwhile. Reload 20 seconds.'],
    ['Cmd_VigilProjector', 'Projector', 'A hard-light wall 30 ahead of the Vigil for 15 seconds, which blocks movement and shells.'],
    ['Cmd_WardenBrace', 'Brace', 'Kneels behind a hard-light shield that stops direct fire from the front. The Warden cannot move while braced.'],
    ['Cmd_WardenCapture', 'Capture building', 'Captures a neutral building.'],
    ['Cmd_WireTap', 'Tap', 'The Wire goes inside an enemy structure and stays, disabling it for 60 seconds, then letting it work for 90 seconds, over and over, while the Tap lives.'],
    ['Cmd_WraithBlink', 'Blink', 'Teleports to a visible, standable point within 200, over walls and cliffs.'],
    ['Cmd_WraithOverride', 'Override', 'An enemy defence within 180 becomes the Wraith\'s for 20 seconds, and fires on its owner.'],
  ];
  for (const [id, label, tip] of abilityWords) plan.labels.set(`${NS}.${id}`, { label, tip });

  // an object upgrade is bought through the object's own production queue (canResearch answers invalidTarget without one): every object whose command set sells one gets the queue.
  // Without it the Sabre's drones, the Fusion Plant's Plasma Injectors, a roof add-on, a mine field or Make Real could never be bought
  const setsById = new Map(commandSets.map((c) => [String(c['id']), c]));
  for (const o of objects) {
    const set = setsById.get(String(o['commandSet'] ?? ''));
    if (set === undefined || !(set['slots'] as { command: string }[]).some((sl) => commands.get(sl.command)?.['action'] === 'objectUpgrade')) continue;
    const comps = o['components'] as Rec[];
    if (comps.some((c) => c['type'] === 'production')) continue;
    comps.splice(Math.max(0, comps.findIndex((c) => c['key'] === 'die')), 0, clone(lib.components['production']!) as unknown as Rec);
  }

  // munitions (build-munitions.ts): the helpers and creation lists the weapons in use name, and the weapons the fields fire. A library whose weapons name none adds nothing.
  for (const k of planMunitions(lib, [...usedWeapons, ...plan.weapons.map((w) => w.archetype)], plan)) usedWeapons.add(k);

  // helper objects of the templates: a field, an eye, a charge. They are not entries of a document and draw nothing.
  for (const h of plan.helpers) {
    const a = lib.objects[h.archetype]!;
    usedArmors.add(a.armor);
    // a helper that may be disabled (a missile a jamming field subdues) says so in its archetype; the others cannot
    const hsd = a.subdual === undefined ? { cap: 0, rate: 0, amount: 0 } : subdualOf(a);
    const comps: Rec[] = [{ key: 'body', type: 'body.active', config: { maxHealth: a.hp, initialHealth: a.hp, subdualDamageCap: hsd.cap, subdualHealRateMs: hsd.rate, subdualHealAmount: hsd.amount } }];
    for (const ref of a.components) { const c = component(ref, models[0]!, models[0]!.entries[0]!, a, () => []); if (c !== null) comps.push(c); }
    comps.push(...h.components.map(clone), ...(h.noDie === true ? [] : [clone(lib.components['die']!) as unknown as Rec]));
    const hsets = Object.keys(h.weapons).length === 0 && (h.layers ?? []).length === 0 ? [] : weaponSetCrossProduct(h.weapons, h.layers ?? []);
    // a helper that moves (a carrier, a parachute) has the locomotors of its archetype
    const hloco = a.locomotor === undefined || a.locomotor === null ? [] : [{ set: 'normal', refs: [locoId(a.locomotor)] }, ...Object.entries(a.locomotorSets ?? {}).map(([set, loco]) => ({ set, refs: [locoId(loco)] }))];
    for (const l of [...(a.locomotor === undefined || a.locomotor === null ? [] : [a.locomotor]), ...Object.values(a.locomotorSets ?? {})]) usedLocos.add(l);
    objects.push({
      ...(hloco.length === 0 ? {} : { locomotorSets: hloco }),
      ...(hsets.length === 0 ? {} : { weaponSets: hsets.map((set) => ({ key: set.key, conditions: set.conditions, weapons: (['primary', 'secondary', 'tertiary'] as const).filter((slot) => set.slots[slot] !== undefined).map((slot) => ({ slot, ref: set.slots[slot]! })), shareReloadTime: false, lockSharedAcrossSets: false })) }),
      ...((h.transportSlots ?? a.transportSlots) === undefined ? {} : { transportSlots: h.transportSlots ?? a.transportSlots }),
      id: h.id, label: h.label, faction: h.faction, general: null, category: 'support', kinds: unique([...a.kinds, ...(h.kinds ?? [])]), cost: { money: 0, buildTimeSec: 0, refund: 0 }, buildable: 'no', buildCompletion: a.buildCompletion,
      prerequisites: [], vision: { range: a.vision.range, shroudClearRange: a.vision.shroudClearRange, revealToAllRange: 0 }, geometry: geometryOf(h.id, a.geometry as unknown as Rec),
      armorSets: [{ key: '', conditions: [], armor: armorId(a.armor) }], energy: { production: 0, bonus: 0 }, ...(a.crush !== undefined ? { crush: a.crush } : {}), components: comps,
    });
    report.entries.push({ id: h.id, archetype: h.archetype, kind: 'helper', fromDocs: [], fromArchetype: { hp: a.hp } });
  }

  // a helper that wears the art of an object (a carrier that is the Comet): bound to it like a decoy
  for (const h of plan.helpers) if (h.art !== undefined) decoyArt[h.id] = h.art;

  // map and neutral objects the generated maps place
  objects.push({
    id: `${NS}.SupplyDock`, label: 'Supply Dock', faction: `${NS}.Neutral`, category: 'structure', kinds: ['selectable', 'structure', 'supplySource'], cost: { money: 0, buildTimeSec: 0, refund: 0 }, buildable: 'no',
    buildCompletion: 'placedByPlayer', vision: { range: 100, shroudClearRange: 0, revealToAllRange: 0 }, geometry: geometryOf(`${NS}.SupplyDock`, { shape: 'box', majorRadius: 20, minorRadius: 20, height: 10 }),
    armorSets: [{ key: '', conditions: [], armor: armorId('structure') }], energy: { production: 0, bonus: 0 },
    components: [
      { key: 'body', type: 'body.structure', config: { maxHealth: 500, initialHealth: 500, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } },
      clone(lib.components['dock.supplyWarehouse']!), clone(lib.components['onCreate.supplyWarehouse']!), clone(lib.components['die']!),
    ],
  });
  usedArmors.add('structure');
  report.entries.push({ id: `${NS}.SupplyDock`, archetype: 'built-in', kind: 'map', fromDocs: [], fromArchetype: { hp: 500, startingBoxes: 400 } });

  // the neutral scenery the map generator places (tools/content/props.json; content/maps/palettes/u2050.json names them): trees, rocks, civilian buildings, cars, fences. A blocking
  // prop is a structure, so its footprint is a pathfinder obstacle; the rest are inert decor (kinds `inert` and `noCollide`: nothing collides with them and a building may stand on them).
  // hp 0 is indestructible and untargetable; hp > 0 can be attacked on purpose (the skirmish AI never picks a neutral target). Nothing here is selectable or garrisonable.
  const propFile = JSON.parse(readFileSync(join(repo, 'tools/content/props.json'), 'utf8')) as { entries: Record<string, { label: string; class: string; blocking: boolean; hp: number; geometry: Rec }> };
  const propIds: string[] = [];
  for (const [name, p] of Object.entries(propFile.entries)) {
    const id = `${NS}.prop.${name}`;
    propIds.push(id);
    const kinds = p.blocking ? ['structure', 'prop', 'immobile', ...(p.hp > 0 ? [] : ['unattackable'])] : ['prop', 'inert', 'immobile', 'unattackable', 'noCollide'];
    const hp = p.hp > 0 ? p.hp : 100;
    objects.push({
      id, label: p.label, faction: `${NS}.Neutral`, category: 'structure', kinds, cost: { money: 0, buildTimeSec: 0, refund: 0 }, buildable: 'no',
      buildCompletion: 'placedByPlayer', vision: { range: 0, shroudClearRange: 0, revealToAllRange: 0 }, geometry: geometryOf(id, p.geometry),
      armorSets: [{ key: '', conditions: [], armor: armorId('structure') }], energy: { production: 0, bonus: 0 },
      components: [
        { key: 'body', type: p.hp > 0 ? 'body.structure' : 'body.immortal', config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } },
        ...(p.hp > 0 ? [clone(lib.components['die']!) as unknown as Rec] : []),
      ],
    });
    report.entries.push({ id, archetype: 'built-in', kind: 'map', fromDocs: [], fromArchetype: { hp: p.hp, class: p.class } });
  }
  addGarrisons({ repo, ns: NS, lib, objects, commandSets, cmd, standIns: propIds, report });

  // the four capturable map structures (tools/content/objectives.json, lib/objectives.ts): the cannon, the drone tower, the war factory and the solar tower. Their weapons are written with the rest below.
  const objectiveRules = buildObjectives(readObjectives(repo), lib, { armorId, geometryOf, cmd: (id, action) => cmd(id, action) });
  objects.push(...objectiveRules.objects);
  commandSets.push(...objectiveRules.commandSets);
  usedArmors.add('structure');
  for (const id of objectiveRules.ids) report.entries.push({ id, archetype: 'built-in', kind: 'map', fromDocs: [], fromArchetype: { objective: true } });

  // the wreck every destroyed vehicle and structure leaves (Fray's Scrap, docs/components/scrap.md): a neutral blocking structure with health that rots away or breaks (`wreck`); the object that left it
  // sets its scrap. Not buildable, not in any roster.
  objects.push({
    id: `${NS}.Wreck`, label: 'Wreck', faction: `${NS}.Neutral`, category: 'structure', kinds: ['structure', 'prop', 'immobile', 'wreck'], cost: { money: 0, buildTimeSec: 0, refund: 0 }, buildable: 'no',
    buildCompletion: 'placedByPlayer', vision: { range: 0, shroudClearRange: 0, revealToAllRange: 0 }, geometry: geometryOf(`${NS}.Wreck`, { shape: 'box', majorRadius: 14, minorRadius: 10, height: 8 }),
    armorSets: [{ key: '', conditions: [], armor: armorId('structure') }], energy: { production: 0, bonus: 0 }, crush: { crusherLevel: 0, crushableLevel: 2 },
    components: [
      { key: 'body', type: 'body.structure', config: { maxHealth: 300, initialHealth: 300, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } },
      clone(lib.components['wreck']!) as unknown as Rec,
      clone(lib.components['die']!) as unknown as Rec,
    ],
  });
  report.entries.push({ id: `${NS}.Wreck`, archetype: 'built-in', kind: 'map', fromDocs: [], fromArchetype: { hp: 300, class: 'wreck' } });

  // weapons, armours, locomotors that something uses: library weapons by their archetype key, and the clones the abilities made under an entry's own id
  // anti-air reaches flying infantry (the jet-pack Nomad): every weapon that hits an airborne vehicle also hits airborne infantry (docs/decisions.md, "Nomad jet pack")
  const withAirborneInfantry = (targets: string[]): string[] => (targets.includes('airborneVehicle') && !targets.includes('airborneInfantry') ? [...targets, 'airborneInfantry'] : targets);
  const weaponRow = (id: string, w: WeaponArchetype): Rec => {
    // a native row survives (G9): the archetype's own bonus rows and the rows the upgrades give this weapon are one list
    const native: Rec = { ...(w.native ?? {}), ...(w.bunkerBuster === undefined ? {} : { bunkerBuster: weaponIdOf(w.bunkerBuster) }) };
    const own = Array.isArray(native['bonuses']) ? (native['bonuses'] as GameBonus[]) : [];
    delete native['bonuses'];
    return {
      id, damage: { primary: w.damage, primaryRadius: w.radius, secondary: w.secondary ?? 0, secondaryRadius: w.secondaryRadius ?? 0, type: w.type, deathType: w.deathType ?? 'normal' }, range: w.range, minRange: w.minRange, projectile: null, ...munitionFieldsOf(w),
      projectileSpeed: w.speed, delayBetweenShotsMs: { min: w.delayMs, max: w.delayMs }, clipSize: w.clip, clipReloadMs: w.reloadMs, ...(w.autoReload !== undefined ? { autoReload: w.autoReload } : {}), ...native,
      ...(w.aimDeltaDeg !== undefined ? { acceptableAimDeltaDeg: w.aimDeltaDeg } : {}), targets: withAirborneInfantry(w.targets), bonuses: [...own, ...(plan.weaponBonuses.get(id) ?? [])],
    };
  };
  for (const k of [...usedWeapons].sort()) weapons.push(weaponRow(weaponIdOf(k), lib.weapons[k]!));
  for (const w of plan.weapons) weapons.push(weaponRow(w.id, lib.weapons[w.archetype]!));
  for (const w of objectiveRules.weapons) weapons.push(weaponRow(w.id, w.weapon));
  const armors = [...usedArmors].sort().map((k) => ({ id: armorId(k), damagePercent: lib.armors[k]! }));
  const locomotors = [...usedLocos].sort().map((k) => ({ id: locoId(k), ...clone(lib.locomotors[k]!) }));

  // veterancy plumbing, ranks, sciences
  const vet = ['Veteran', 'Elite', 'Heroic'].map((n) => `${NS}.Upgrade_${n}`);
  for (const id of vet) upgrades.push({ id, label: id.split('_')[1], type: 'object', cost: { money: 0, buildTimeSec: 0 }, builtin: true });
  // upgrades a template needs that no document sells (the way back from decoy mode)
  for (const u of plan.extraUpgrades) { upgrades.push({ id: u.id, label: u.label, type: 'object', cost: { money: 0, buildTimeSec: 0 }, builtin: true }); rosterUpgrades.push(u.id); }
  // the skirmish modes (P5 of docs/plans/2050-originality.md): a player upgrade each, granted at the start (never bought: no button, no cost); the factions' `upgrades` mappings hang the bonuses on them
  for (const m of models[0]?.modes ?? []) {
    const id = upgradeIdOf(m.name);
    upgrades.push({ id, label: m.label, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true });
    rosterUpgrades.push(id);
    report.entries.push({ id, archetype: 'upgrade', kind: 'upgrade', fromDocs: [], fromArchetype: { mode: m.key, grantedAtStart: true } });
  }
  const rankSciences = Math.max(d.ranks.length, ...models.map((f) => f.ranks?.length ?? 0)); // Science_Rank<n> for the longest table of the ruleset or of any faction
  const sciences: Rec[] = [...Array.from({ length: rankSciences }, (_, i) => ({ id: `${NS}.Science_Rank${i + 1}`, label: `Rank ${i + 1}` })), ...plan.sciences, ...generals.sciences, ...cards.sciences];
  const factionEntries: Rec[] = [];
  for (const f of models) {
    const hq = roleIdOf(f, 'hq');
    const fx = plan.factions.get(f.slug)!;
    const extra = { intrinsicSciences: [...fx.intrinsic], purchaseScienceSets: (cards.factionSets.get(f.slug) ?? fx.purchaseSets).map((p) => ({ ...p })), powerShortcutSet: fx.shortcutSet, ...(f.brownoutTiers === null ? {} : { brownoutTiers: { ...f.brownoutTiers } }), ...(f.ranks === null ? {} : { ranks: rankRows(f.ranks) }), ...(generals.factionGenerals.has(f.id) ? { generals: generals.factionGenerals.get(f.id) } : {}) };
    factionEntries.push({ id: f.id, label: f.label, side: `${NS}.${f.slug}`, baseSide: f.slug, playable: true, startMoney: 0, startingBuilding: hq, startingUnits: [f.builder], ...extra });
  }
  const nationalism = upgradeIdOf('Unity');
  const workerBoost = upgradeIdOf('Runner Boots');
  // the game-wide weapon bonus table is the union of every row declared: the linked-fire rows, the defaults (veterancy), and what the templates in use declare
  const weaponBonuses = unionBonuses([{ condition: 'horde', field: 'rateOfFire', percent: d.hordeRateOfFirePercent }, { condition: 'nationalism', field: 'rateOfFire', percent: 125 }, ...d.weaponBonuses, ...plan.gameBonuses, ...cards.gameBonuses]);
  const gameData: Rec = {
    id: `${NS}.GameData`, ...clone(d.gameData), valuePerSupplyBox: d.supplyBoxValue, defaultStartingCash: d.startingCash,
    hooks: {
      veteranUpgrade: vet[0], eliteUpgrade: vet[1], heroicUpgrade: vet[2],
      nationalismUpgrade: upgrades.some((u) => u['id'] === nationalism) ? nationalism : null, fanaticismUpgrade: null,
      workerSupplyBoostUpgrade: upgrades.some((u) => u['id'] === workerBoost) ? workerBoost : null, bridgeTemplate: null,
    },
    weaponBonuses,
    ranks: rankRows(d.ranks),
  };
  report.rulesetDefaults = { upgradeCost: d.upgradeCost, supplyBoxValue: d.supplyBoxValue, startingCash: d.startingCash, ranks: d.ranks, hordeRateOfFirePercent: d.hordeRateOfFirePercent, gameData: d.gameData, nationalismRateOfFirePercent: 125, subdual: d.subdual, weaponBonuses };
  for (const f of models) {
    for (const p of f.doc.powers) if (!plan.report.encodedPowerNames.has(`${f.slug}: ${p[0]}`)) report.notEncoded.powers.push({ name: `${f.slug}: ${p[0]}`, description: p[1], ...(plan.report.deferredPowers.has(`${f.slug}: ${p[0]}`) ? { reason: plan.report.deferredPowers.get(`${f.slug}: ${p[0]}`) } : {}) });
  }

  const planned = new Set<string>((opts.plans ?? []).map((p) => String(p['id'])));
  const kindsIn: Record<string, Rec[]> = {
    objects, weapons, armors, locomotors, upgrades, sciences, commandSets, commands: [...commands.values()], factions: factionEntries, gameData: [gameData],
    // written only when something put an entry in (a ruleset with no powers has no `specialPowers` file)
    ...(plan.specialPowers.length > 0 ? { specialPowers: plan.specialPowers } : {}), ...(plan.ocls.length > 0 ? { objectCreationLists: plan.ocls } : {}), ...(plan.crates.length > 0 ? { crates: plan.crates } : {}),
    ...(opts.plans === undefined ? {} : { skirmishAi: opts.plans }),
  };
  // Shipped 2050 data never carries a Zero Hour proper noun as a token: the engine keeps its canonical names and a gen.rules/6 ruleset writes the neutral alias (packs simAliases.ts, plan 3.3).
  for (const o of objects) if (Array.isArray(o['components'])) o['components'] = (o['components'] as Rec[]).map((c) => ({ ...c, type: COMPONENT_TYPE_NEUTRAL[c['type'] as string] ?? c['type'] }));
  for (const p of plan.specialPowers) if (typeof p['power'] === 'string') p['power'] = SPECIAL_POWER_NEUTRAL[p['power']] ?? p['power'];
  const files: BuiltRules['files'] = {};
  for (const [kind, entries] of Object.entries(kindsIn)) {
    const sorted = kind === 'gameData' ? entries : [...entries].sort((a, b) => byId(a as { id: string }, b as { id: string }));
    files[kind] = completeRulesFile(kind, sorted as { id: string }[], planned);
  }
  // what the pack validator cannot see about generals: their upgrades, command sets and price effects (build-generals.ts)
  const generalIssues = generalProblems(files as Record<string, { entries: Rec[] }>);
  if (generalIssues.length > 0) throw new Error(`the generals do not hold together:\n${generalIssues.map((p) => `  ${p}`).join('\n')}`);
  const cardIssues = cardProblems(files as Record<string, { entries: Rec[] }>);
  if (cardIssues.length > 0) throw new Error(`the promotion cards do not hold together:\n${cardIssues.map((p) => `  ${p}`).join('\n')}`);
  report.totals = { objects: objects.length, buildableObjects: Object.values(buildable).reduce((n, l) => n + l.length, 0), weapons: weapons.length, armors: armors.length, locomotors: locomotors.length, upgrades: upgrades.length, commandSets: commandSets.length, commands: commands.size, factions: factionEntries.length, specialPowers: plan.specialPowers.length, objectCreationLists: plan.ocls.length, sciences: sciences.length };
  report.entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { files, roster: { objects: unique(rosterObjects).sort(), upgrades: unique(rosterUpgrades).sort() }, report, models, buildable, cards: cards.table, helperObjects: plan.helpers.filter((h) => h.noModel).map((h) => h.id).sort(), standInObjects: [...plan.helpers.filter((h) => !h.noModel && h.art === undefined).map((h) => h.id), ...propIds, `${NS}.Wreck`].sort(), labels: Object.fromEntries([...plan.labels].sort(([a], [b]) => (a < b ? -1 : 1))), decoyArt };
}

/** The rank rows of a table: level n needs its skill points and grants `Science_Rank<n>` and its promotion points. */
function rankRows(rows: readonly { skillPointsNeeded: number; sciencePurchasePointsGranted: number }[]): Rec[] {
  return rows.map((r, i) => ({ level: i + 1, skillPointsNeeded: r.skillPointsNeeded, sciencesGranted: [`${NS}.Science_Rank${i + 1}`], sciencePurchasePointsGranted: r.sciencePurchasePointsGranted }));
}

function roleIdOf(f: FactionModel, role: Role): string {
  const id = f.roles[role];
  if (id === undefined) throw new Error(`${f.slug}: no ${role}`);
  return id;
}

export { idOf };
export const defaultOut = (): string => join(REPO, 'content/packs/u2050-rules');
