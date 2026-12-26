// What the faction documents' abilities, upgrades, special powers and promotions become (docs/plans/2050-abilities.md section 2.4): templates of `archetypes/abilities.json` applied to the
// entries `assignments.json` maps them to, resolved to plain ruleset data (components with stable keys, weapons, helper objects, commands, powers, sciences). `build-rules.ts` puts the
// result into the objects and kinds it writes; nothing here touches an object itself.
import { pascal } from './lib/factionDocs';
import { NS, upgradeIdOf } from './lib/model';
import type { Entry, FactionModel } from './lib/model';
import { abilityNameOf, grantedByCard, parsePromotions, resolvePlaceholders } from './lib/abilities';
import type { PlaceholderContext, Rec, Selector } from './lib/abilities';
import type { AbilityButton, AbilityLibEntry, AbilityTemplate, ArchetypeLibrary, ComponentRef, GameBonus, ObjectArchetype, PowerTemplate, TemplateComponent, UpgradeEffectTemplate } from './lib/archetypes';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const unique = <T>(xs: T[]): T[] => [...new Set(xs)];

export const weaponIdOf = (archetypeKey: string): string => `${NS}.Weapon_${pascal(archetypeKey)}`;
/** The science of a promotion item: `u2050.Science_Vigil`, and `u2050.Science_NaniteRepair2` for level 2 of an item with levels. */
export const scienceIdOf = (item: string, level: number | null): string => `${NS}.Science_${pascal(item)}${level === null ? '' : String(level)}`;
export const factionScienceIdOf = (f: FactionModel): string => `${NS}.Science_${pascal(f.label)}`;
export const itemSciences = (name: string, levels: number): string[] => (levels === 1 ? [scienceIdOf(name, null)] : Array.from({ length: levels }, (_, i) => scienceIdOf(name, i + 1)));

// ── the three ability sentences the toolchain has always read (they stay built-in; the report counts them as encoded) ──
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
export interface AbilityEffects { quantity?: number; horde?: number; limit?: number }
export function readAbility(text: string): AbilityEffects | null {
  let m = /^Trained (\w+) at a time$/i.exec(text);
  if (m !== null && NUMBER_WORDS[m[1]!.toLowerCase()] !== undefined) return { quantity: NUMBER_WORDS[m[1]!.toLowerCase()]! };
  m = /^Linked: fires faster with (\d+) or more/i.exec(text);
  if (m !== null) return { horde: Number(m[1]) };
  if (/^Limit one per player$/i.test(text)) return { limit: 1 };
  return null;
}

/** An entry's archetype with the assignments applied: running gear, primary weapon and armour where the brief calls for another (the one place that reads those three maps). */
export function entryArchetype(lib: ArchetypeLibrary, e: Entry): ObjectArchetype {
  const a0 = lib.objects[e.archetype];
  if (a0 === undefined) throw new Error(`${e.faction}/${e.slug}: archetype "${e.archetype}" is not in the library`);
  if (e.locomotor !== null && lib.locomotors[e.locomotor] === undefined) throw new Error(`${e.faction}/${e.slug}: locomotor "${e.locomotor}" is not in the library`);
  const slots = e.weapon === undefined ? undefined : weaponSlotsOf(e.weapon);
  for (const [slot, w] of Object.entries(slots ?? {})) {
    if (slot !== 'primary' && slot !== 'secondary') throw new Error(`${e.faction}/${e.slug}: weapon slot "${slot}" is not primary or secondary`);
    if (w !== null && w !== undefined && lib.weapons[w] === undefined) throw new Error(`${e.faction}/${e.slug}: weapon "${w}" is not in the library`);
  }
  if (e.armor !== null && lib.armors[e.armor] === undefined) throw new Error(`${e.faction}/${e.slug}: armor "${e.armor}" is not in the library`);
  const a1 = e.locomotor === null ? a0 : { ...a0, locomotor: e.locomotor };
  // a weapon the brief gives an entry whose archetype has none (a transport's door guns) makes it an attacker
  let a2 = a1;
  if (slots !== undefined) {
    // null keeps no weapon at all (a jammer), as before; a string or the slot form changes only the slots it names
    const weapons: Record<string, string> = e.weapon === null ? {} : { ...(a1.weapons ?? {}) };
    for (const [slot, w] of Object.entries(slots)) { if (w === null || w === undefined) delete weapons[slot]; else weapons[slot] = w; }
    a2 = { ...a1, weapons, ...(Object.keys(weapons).length > 0 && !a1.kinds.includes('canAttack') ? { kinds: [...a1.kinds, 'canAttack'] } : {}) };
  }
  const a3 = e.armor === null ? a2 : { ...a2, armor: e.armor };
  const t = e.tuning;
  if (t === undefined) return a3;
  return {
    ...a3,
    ...(t.hp === undefined ? {} : { hp: t.hp }),
    ...(t.buildTimeSec === undefined ? {} : { cost: { ...a3.cost, buildTimeSec: t.buildTimeSec } }),
    ...(t.vision === undefined ? {} : { vision: { range: t.vision, shroudClearRange: t.vision } }),
    ...(t.experience === undefined ? {} : { experience: { trainable: a3.experience?.trainable ?? true, value: [...t.experience.value], required: [...t.experience.required] } }),
  };
}

/** The weapon slots an assignments.json `weapon` value sets: a plain string is the primary slot, null empties the primary, the slot form names each slot it changes. */
function weaponSlotsOf(w: NonNullable<Entry['weapon']> | null): Record<string, string | null | undefined> {
  if (w === null) return { primary: null };
  return typeof w === 'string' ? { primary: w } : { ...w };
}

export interface WeaponLayer { condition: string; slots: Record<string, string> }
/** Everything the abilities, upgrades and powers add to one object. */
export interface EntryExtras {
  /** Weapons the object has whatever its upgrades (an ability with no weaponCondition): slot to weapon id. */
  baseWeapons: Record<string, string>;
  /** Weapons that belong to a weapon-set condition (`playerUpgrade`). */
  layers: WeaponLayer[];
  /** Components with their stable keys (`ab.<AbilityId>.<n>`, `up.<Upgrade>.<n>`, `pw.<Power>.<n>`, `pr.<Item>.<n>`). */
  components: Rec[];
  /** The commands the object's button bar gets, in order (abilities in prose order, object upgrades, then powers). */
  buttons: string[];
  /** What the report lists under the object's `fromArchetype`. */
  notes: Record<string, unknown>;
  /** Keys of archetype components these abilities stand in for (a deployed gun's `ai.deployStyle` replaces `ai`). */
  replaces: string[];
  /** Kinds the abilities add. */
  kinds: string[];
  /** Locomotor sets besides `normal`: set to locomotor archetype. */
  locomotorSets: Record<string, string>;
  /** Armour sets besides the base: condition to armour archetype. */
  armorSets: Record<string, string>;
  /** Settings the upgrades change in components the archetype gives the object: component key to the settings (`$upgrade` already resolved). */
  patches: { component: string; set: Rec }[];
  /** The power-grid bonus an upgraded power plant gives (`energy.bonus`). */
  energyBonus?: number;
  /** Prerequisites besides the archetype's: a promotion that names the unit makes it require the science. */
  prerequisites: Rec[];
}
/** A decoy building (the Tinker's decoy mode): the copy of a real structure `build-rules` makes, which wears the real one's art. */
export interface DecoyOut { id: string; realId: string; faction: string; builder: string; costPercent: number; makeRealUpgrade: string; commandSet: string; builderSet: string; realModeUpgrade: string }
export interface HelperOut { id: string; label: string; faction: string; archetype: string; components: Rec[]; noModel: boolean; weapons: Record<string, string>; layers?: { condition: string; slots: Record<string, string> }[]; transportSlots?: number; art?: string; kinds?: string[]; noDie?: boolean }
export interface FactionExtras { intrinsic: string[]; purchaseSets: { rank: number; commandSet: string }[]; shortcutSet: string | null }

export interface AbilityPlan {
  entries: Map<string, EntryExtras>;
  commands: Map<string, Rec>;
  /** Weapons made for one entry: a clone of a library weapon archetype under its own id. */
  weapons: { id: string; archetype: string }[];
  /** Library weapons some set uses under their own id (a rider swap's rifle): the ruleset must carry them. */
  sharedWeapons: Set<string>;
  /** Rows for the bonus table of a weapon, by weapon id. */
  weaponBonuses: Map<string, GameBonus[]>;
  helpers: HelperOut[];
  decoys: DecoyOut[];
  /** Builtin upgrades some template needs that no document sells (`Real Mode`, the way back from decoy mode). */
  extraUpgrades: { id: string; label: string }[];
  /** The label and tip of each command the abilities made (`ui/strings/en.json` files them). */
  labels: Map<string, { label: string; tip: string }>;
  ocls: Rec[]; specialPowers: Rec[]; crates: Rec[]; sciences: Rec[]; commandSets: Rec[];
  /** The type each mapped upgrade has (default player). */
  upgradeTypes: Map<string, 'player' | 'object'>;
  /** The kits each entry takes for scrap (`scrapKits`), by object id, in document order. */
  scrapKits: Map<string, { upgrade: string; scrap: number }[]>;
  /** Upgrades whose effect is encoded (an ability row names them, or their `upgrades` mapping resolved): they leave `notEncoded.upgrades`. */
  resolvedUpgrades: Set<string>;
  /** Upgrades the mapping defers or says are already true, with the reason the report prints. */
  upgradeReasons: Map<string, string>;
  /** The price a mapped upgrade names for itself (`cost` of its mapping); the others cost the archetype default. */
  upgradeCosts: Map<string, { money: number; buildTimeSec?: number }>;
  factions: Map<string, FactionExtras>;
  /** Rows of the game-wide weapon bonus table that the templates in use declare. */
  gameBonuses: GameBonus[];
  report: {
    covered: { id: string; ability: string; reason: string }[];
    encoded: { abilities: { id: string; ability: string; use: string }[]; upgrades: { id: string; effects: string[] }[]; powers: { id: string; levels: number }[]; promotions: string[] };
    notEncodedAbilities: { id: string; ability: string; reason: string }[];
    /** Power names (`argent: Nanite Repair`) that are encoded. */
    encodedPowerNames: Set<string>;
    /** Powers that exist as cards only (`argent: Relay Drop`) to the reason the report prints (`deferred: FI-7 A1`). */
    deferredPowers: Map<string, string>;
    /** Promotion rows (`argent Level 1`) to the items whose science unlocks nothing yet. */
    unresolvedPromotions: Record<string, string>;
  };
}


export function planAbilities(lib: ArchetypeLibrary, models: FactionModel[]): AbilityPlan {
  const plan: AbilityPlan = {
    entries: new Map(), commands: new Map(), weapons: [], sharedWeapons: new Set(), weaponBonuses: new Map(), helpers: [], decoys: [], extraUpgrades: [], labels: new Map(), ocls: [], specialPowers: [], crates: [], sciences: [], commandSets: [], upgradeTypes: new Map(), scrapKits: new Map(),
    resolvedUpgrades: new Set(), upgradeReasons: new Map(), upgradeCosts: new Map(), factions: new Map(), gameBonuses: [],
    report: { covered: [], encoded: { abilities: [], upgrades: [], powers: [], promotions: [] }, notEncodedAbilities: [], encodedPowerNames: new Set(), deferredPowers: new Map(), unresolvedPromotions: {} },
  };
  const extras = (id: string): EntryExtras => {
    let x = plan.entries.get(id);
    if (x === undefined) { x = { baseWeapons: {}, layers: [], components: [], buttons: [], notes: {}, replaces: [], kinds: [], locomotorSets: {}, armorSets: {}, patches: [], prerequisites: [] }; plan.entries.set(id, x); }
    return x;
  };
  const cmd = (id: string, action: string, extra: Rec = {}): string => {
    if (!plan.commands.has(id)) plan.commands.set(id, { id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], ...extra });
    return id;
  };
  const template = <F extends AbilityLibEntry['family']>(name: string, family: F, where: string): Extract<AbilityLibEntry, { family: F }> => {
    const t = lib.abilities[name];
    if (t === undefined) throw new Error(`${where}: names the template "${name}", which archetypes/abilities.json does not have`);
    if (t.family !== family) throw new Error(`${where}: "${name}" is a ${t.family} template, a ${family} template is needed here`);
    return t as Extract<AbilityLibEntry, { family: F }>;
  };
  const declare = (rows: GameBonus[] | undefined): void => { for (const r of rows ?? []) plan.gameBonuses.push(r); };

  /** A library component with the template's `with`, the placeholders, and the mapping's overrides applied; `used` collects the override keys that matched. */
  const makeComponent = (ref: ComponentRef, ctx: PlaceholderContext, overrides: Rec, used: Set<string>, key: string, where: string): Rec => {
    const name = typeof ref === 'string' ? ref : ref.use;
    const t = lib.components[name];
    if (t === undefined) throw new Error(`${where}: component "${name}" is not in the library`);
    let config: Rec = clone(t.config);
    if (t.type.startsWith('ai.')) config = { ...clone(lib.components['ai.common']!.config), ...config };
    if (typeof ref !== 'string' && ref.with !== undefined) config = { ...config, ...clone(ref.with) };
    for (const [k, v] of Object.entries(overrides)) if (k in config) { config[k] = clone(v); used.add(k); }
    config = resolvePlaceholders(config, ctx, where) as Rec;
    return { key, type: t.type, config };
  };
  const checkUsed = (overrides: Rec | undefined, used: Set<string>, where: string): void => {
    for (const k of Object.keys(overrides ?? {})) if (!used.has(k)) throw new Error(`${where}: with.${k} matches no setting of the template`);
  };

  // ── 1. abilities ──
  for (const f of models) {
    for (const e of f.entries) {
      const entryName = pascal(e.name);
      const names = new Set<string>();
      for (const text of e.abilities) {
        const where = `${f.slug}/${e.slug} "${text}"`;
        if (readAbility(text) !== null) { plan.report.encoded.abilities.push({ id: e.id, ability: text, use: 'builtin' }); continue; }
        const ref = e.abilityMap[text];
        if (ref === undefined) { plan.report.notEncodedAbilities.push({ id: e.id, ability: text, reason: 'unmapped: no entry in assignments.json abilities' }); continue; }
        if ('covered' in ref) { plan.report.covered.push({ id: e.id, ability: text, reason: ref.covered }); continue; }
        if ('defer' in ref) { plan.report.notEncodedAbilities.push({ id: e.id, ability: text, reason: `deferred: ${ref.defer}` }); continue; }
        const t = template(ref.use, 'ability', where);
        const name = abilityNameOf(text, ref.id, pascal);
        if (names.has(name)) throw new Error(`${where}: the ability name "${name}" is already used by another line of ${e.slug} (name one with "id")`);
        names.add(name);
        const upgradeId = ref.upgrade === undefined ? null : upgradeIdOf(ref.upgrade);
        applyAbility(f, e, entryName, name, text, ref.use, t, upgradeId, ref.with, ref.also ?? [], where);
        if (upgradeId !== null) plan.resolvedUpgrades.add(upgradeId);
        plan.report.encoded.abilities.push({ id: e.id, ability: text, use: ref.use });
      }
    }
  }

  function applyAbility(f: FactionModel, e: Entry, entryName: string, name: string, text: string, useName: string, t: AbilityTemplate, upgradeId: string | null, withs: Rec | undefined, also: string[], where: string): void {
    const x = extras(e.id);
    const abilityId = `${entryName}${name}`;
    const powerId = `${NS}.Ability_${abilityId}`;
    const used = new Set<string>();
    const objects: Record<string, string> = Object.fromEntries(Object.entries(t.objects ?? {}).map(([n, h]) => [n, h.id ?? `${NS}.${entryName}${n}`]));
    const powers: Record<string, string> = Object.fromEntries(Object.keys(t.powers ?? {}).map((k) => [k, `${NS}.Ability_${entryName}${k}`]));
    const extraWeaponIds: Record<string, string> = Object.fromEntries(Object.entries(t.extraWeapons ?? {}).map(([k, w]) => [k, w.id ?? `${NS}.Weapon_${entryName}${k}`]));
    const entryIds: Record<string, string> = Object.fromEntries(f.entries.map((en) => [en.slug, en.id]));
    const ctx: PlaceholderContext = { entry: entryName, ability: name, power: powerId, upgrade: upgradeId, objects, powers, weapons: extraWeaponIds, entryIds };
    // helper objects the ability makes
    for (const [n, h] of Object.entries(t.objects ?? {})) {
      const comps = (h.components ?? []).map((c, i) => makeComponent(c, ctx, withs ?? {}, used, typeof c === 'string' ? lib.components[c]?.key ?? c : lib.components[c.use]?.key ?? c.use, `${where}, object ${n} component ${i}`));
      if (!plan.helpers.some((hh) => hh.id === objects[n])) plan.helpers.push({ id: objects[n]!, label: h.id === undefined ? `${e.name} ${n}` : `${f.label} ${n}`, faction: f.id, archetype: h.archetype, components: comps, noModel: h.model !== true && h.art === undefined, weapons: Object.fromEntries(Object.entries(h.weapons ?? {}).map(([slot, w]) => [slot, resolvePlaceholders(w, ctx, where) as string])), ...(h.transportSlots === undefined ? {} : { transportSlots: h.transportSlots }), ...(h.art === undefined ? {} : { art: resolvePlaceholders(h.art, ctx, where) as string }), ...(h.kinds === undefined ? {} : { kinds: h.kinds }), ...(h.noDie === true ? { noDie: true } : {}), ...(h.weaponLayers === undefined ? {} : { layers: h.weaponLayers.map((l) => ({ condition: l.condition, slots: Object.fromEntries(Object.entries(l.slots).map(([slot, w]) => [slot, resolvePlaceholders(w, ctx, where) as string])) })) }) });
    }
    // components with their stable keys
    let idx = 0;
    for (const c of t.components ?? []) {
      if (c.if === 'gated' && upgradeId === null) continue;
      const key = `ab.${abilityId}.${idx}`;
      x.components.push(makeComponent(c, ctx, withs ?? {}, used, key, `${where}, component ${c.use}`));
      for (const r of c.replaces ?? []) if (!x.replaces.includes(r)) x.replaces.push(r);
      // the same components on other entries the mapping names (`also`): every Fray building that leaves a hole when it falls
      for (const slug of also) {
        const other = f.bySlug.get(slug)!;
        const ox = extras(other.id);
        ox.components.push(makeComponent(c, { ...ctx, entry: pascal(other.name) }, withs ?? {}, new Set(), key, `${where}, also ${slug}`));
        for (const r of c.replaces ?? []) if (!ox.replaces.includes(r)) ox.replaces.push(r);
      }
      idx++;
    }
    checkUsed(withs, used, where);
    const addWeapon = (id: string, archetype: string): void => {
      const had = plan.weapons.find((w) => w.id === id);
      if (had === undefined) plan.weapons.push({ id, archetype });
      else if (had.archetype !== archetype) throw new Error(`${where}: the weapon ${id} is made from two archetypes`);
    };
    // weapons: one clone of a library archetype per slot, under the entry's own id
    for (const [slot, w] of Object.entries(t.weapons ?? {})) {
      const wid = `${NS}.Weapon_${entryName}${w.as ?? name}`;
      addWeapon(wid, w.use);
      if (t.weaponCondition === undefined) x.baseWeapons[slot] = wid;
      else x.layers.push({ condition: t.weaponCondition, slots: { [slot]: wid } });
      const wa = lib.weapons[w.use]!;
      x.notes[`ability.${useName}.weapon.${slot}`] = { archetype: w.use, damage: wa.damage, type: wa.type, range: wa.range, delayMs: wa.delayMs };
    }
    // weapons that belong to no slot of the entry (a charge's blast)
    for (const [k, w] of Object.entries(t.extraWeapons ?? {})) {
      addWeapon(extraWeaponIds[k]!, w.use);
      const wa = lib.weapons[w.use]!;
      x.notes[`ability.${useName}.weapon.${k}`] = { archetype: w.use, damage: wa.damage, type: wa.type, radius: wa.radius };
    }
    // weapon-set layers of their own (one set per rider flag)
    for (const layer of t.weaponLayers ?? []) {
      const slots: Record<string, string> = {};
      for (const [slot, w] of Object.entries(layer.slots)) {
        if (w.shared === true) { slots[slot] = weaponIdOf(w.use); plan.sharedWeapons.add(w.use); }
        else { const wid = `${NS}.Weapon_${entryName}${w.as ?? name}`; addWeapon(wid, w.use); slots[slot] = wid; }
      }
      x.layers.push({ condition: layer.condition, slots });
    }
    for (const k of t.kinds ?? []) if (!x.kinds.includes(k)) x.kinds.push(k);
    for (const [set, loco] of Object.entries(t.locomotorSets ?? {})) x.locomotorSets[set] = loco;
    for (const [cond, arm] of Object.entries(t.armorSets ?? {})) x.armorSets[cond] = arm;
    // the ability as a special power of its own (or several)
    const power = (id: string, p: { token: string; reloadMs: number }): void => {
      plan.specialPowers.push({ id, power: p.token, reloadMs: p.reloadMs, requiredScience: null, publicTimer: false, sharedSyncedTimer: false, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: 0, shortcutPower: false });
      x.notes[`ability.${useName}.power.${id.split('Ability_')[1]}`] = { token: p.token, reloadMs: p.reloadMs };
    };
    if (t.power !== undefined) power(powerId, t.power);
    for (const [k, p] of Object.entries(t.powers ?? {})) power(powers[k]!, p);
    // builtin upgrades the ability grants itself (a headquarters' radar)
    for (const u of t.builtinUpgrades ?? []) {
      const id = `${NS}.${u.id}`;
      if (!plan.extraUpgrades.some((x) => x.id === id)) plan.extraUpgrades.push({ id, label: u.label });
    }
    // upgrades bought on each object that has the ability
    for (const n of t.objectUpgrades ?? []) {
      if (!f.doc.upgrades.some((u) => u[0] === n)) throw new Error(`${where}: the template makes "${n}" an object upgrade, which the faction document does not sell`);
      const id = upgradeIdOf(n);
      plan.upgradeTypes.set(id, 'object');
      plan.resolvedUpgrades.add(id);
    }
    // decoy buildings: object upgrades for the mode switch and Make Real, a copy of each named structure, and the builtin way back
    if (t.decoys !== undefined) {
      const d = t.decoys;
      for (const n of [d.mode, d.makeReal]) {
        if (!f.doc.upgrades.some((u) => u[0] === n)) throw new Error(`${where}: the template needs the upgrade "${n}", which the faction document does not sell`);
        plan.upgradeTypes.set(upgradeIdOf(n), 'object');
        plan.resolvedUpgrades.add(upgradeIdOf(n));
      }
      const realMode = `${NS}.Upgrade_RealMode`;
      if (!plan.extraUpgrades.some((u) => u.id === realMode)) plan.extraUpgrades.push({ id: realMode, label: 'Real Mode' });
      for (const slug of d.of) {
        const real = f.bySlug.get(slug);
        if (real === undefined || real.kind !== 'structure') throw new Error(`${where}: the decoy of "${slug}" needs a structure of the document`);
        plan.decoys.push({ id: `${NS}.Decoy${pascal(real.name)}`, realId: real.id, faction: f.id, builder: e.id, costPercent: d.costPercent, makeRealUpgrade: upgradeIdOf(d.makeReal), commandSet: `${NS}.Set_Decoy${pascal(real.name)}`, builderSet: `${NS}.Set_${entryName}Decoy`, realModeUpgrade: realMode });
      }
    }
    // buttons
    const head = text.split(':')[0]!.replace(/\([^)]*\)/g, '').trim();
    for (const b of t.buttons ?? []) {
      const bpower = b.power !== undefined ? powers[b.power] ?? null : t.power !== undefined ? powerId : null;
      if (b.power !== undefined && bpower === null) throw new Error(`${where}: a button names the power "${b.power}", which the template does not define`);
      const id = abilityButton(b, entryName, name, upgradeId, bpower);
      if (!x.buttons.includes(id)) x.buttons.push(id);
      // the entries that share the components (`also`) share the buttons that belong to no entry in particular: an object upgrade, Evacuate
      if (b.upgrade !== undefined || b.shared === true) for (const slug of also) { const ox = extras(f.bySlug.get(slug)!.id); if (!ox.buttons.includes(id)) ox.buttons.push(id); }
      // an object upgrade's button is named and explained by its own upgrade row (build-strings), never by the ability line it sits under:
      // "Escort drone upgrades" on three buttons hid which drone each one buys
      if (b.upgrade !== undefined && b.label === undefined) continue;
      if (!plan.labels.has(id)) plan.labels.set(id, { label: b.label ?? head, tip: b.tip ?? (b.label === undefined ? text : '') });
    }
    // the Build button's tooltip says what the building does for its owner (`Pays $300 every 24 seconds.`)
    if (t.tipNote !== undefined && e.kind === 'structure') plan.labels.set(`${NS}.Cmd_Build${entryName}`, { label: e.name, tip: `${e.concept} ${t.tipNote}`.trim() });
    // rows the template declares for the game-wide bonus table, and whole crate / OCL entries
    declare(t.gameBonuses);
    // a template used by several entries files its crates and lists once (they are named by id, not by entry)
    for (const c of t.crates ?? []) { const r = resolvePlaceholders(c, ctx, where) as Rec; if (!plan.crates.some((x) => x['id'] === r['id'])) plan.crates.push(r); }
    for (const o of t.objectCreationLists ?? []) { const r = resolvePlaceholders(o, ctx, where) as Rec; if (!plan.ocls.some((x) => x['id'] === r['id'])) plan.ocls.push(r); }
  }

  function abilityButton(b: AbilityButton, entryName: string, name: string, upgradeId: string | null, powerId: string | null): string {
    if (b.upgrade !== undefined) return cmd(`${NS}.Cmd_Upgrade${pascal(b.upgrade)}`, 'objectUpgrade', { upgrade: upgradeIdOf(b.upgrade), options: [...(b.options ?? [])] });
    const id = b.shared === true ? `${NS}.Cmd_${b.as ?? name}` : `${NS}.Cmd_${entryName}${b.as ?? name}`;
    const options = [...(b.options ?? []), ...(upgradeId !== null ? b.gatedOptions ?? [] : [])];
    return cmd(id, b.action, { weaponSlot: b.slot ?? null, options, upgrade: options.includes('needUpgrade') ? upgradeId : null, specialPower: b.action.startsWith('specialPower') ? powerId : null });
  }

  // ── 2. upgrade effects ──
  const bonusRows = new Map<string, Map<string, { row: GameBonus; by: string }>>();
  const addBonusRow = (weaponId: string, row: GameBonus, by: string): void => {
    let m = bonusRows.get(weaponId);
    if (m === undefined) { m = new Map(); bonusRows.set(weaponId, m); }
    const key = `${row.condition}/${row.field}`;
    const had = m.get(key);
    if (had !== undefined && had.row.percent !== row.percent) throw new Error(`upgrades ${had.by} and ${by} give the weapon ${weaponId} different ${row.condition} ${row.field} rows (${had.row.percent} and ${row.percent}): give one of them a distinct weapon ("weapon" in assignments.json)`);
    if (had === undefined) m.set(key, { row, by });
  };
  const weaponIdsOf = (e: Entry): string[] => {
    const a = entryArchetype(lib, e);
    const x = plan.entries.get(e.id);
    return unique([...Object.values(a.weapons ?? {}).map(weaponIdOf), ...Object.values(x?.baseWeapons ?? {}), ...(x?.layers ?? []).flatMap((l) => Object.values(l.slots))]);
  };
  /** An entry a player can build (not hidden; a unit, a structure, a sub-faction's addition, or a support entry assignments.json makes producible): the weapons an upgrade's bonus has to reach. A helper (a drone another unit launches) is not one. */
  const isBuildable = (f: FactionModel, e: Entry): boolean => f.hidden[e.slug] === undefined && (e.kind === 'unit' || e.kind === 'structure' || e.producible === true);
  const targets = (f: FactionModel, sel: Selector, where: string): Entry[] => {
    if (Array.isArray(sel)) return sel.map((s) => f.bySlug.get(s) ?? (() => { throw new Error(`${where}: "${s}" is not an entry of the faction`); })());
    const picked = f.entries.filter((e) => {
      const a = entryArchetype(lib, e);
      if (sel.kind !== undefined && !a.kinds.includes(sel.kind)) return false;
      if (sel.notKind !== undefined && a.kinds.includes(sel.notKind)) return false;
      if (sel.archetype !== undefined && e.archetype !== sel.archetype) return false;
      if (sel.category !== undefined && a.category !== sel.category) return false;
      if (sel.weapon !== undefined && !Object.values(a.weapons ?? {}).includes(sel.weapon)) return false;
      return true;
    });
    if (picked.length === 0) throw new Error(`${where}: the selector ${JSON.stringify(sel)} matches no entry of the faction`);
    return picked;
  };
  /** An armour of the library derived from an existing one (the target's own): damage types set to a percent and/or scaled; the derived key is `<base><Name>` and joins the library. */
  const derivedArmor = (base: string, d: NonNullable<UpgradeEffectTemplate['armorSet']>, where: string): string => {
    const key = `${base}${pascal(d.name)}`;
    if (lib.armors[key] === undefined) {
      const row = { ...(lib.armors[base] ?? (() => { throw new Error(`${where}: armour "${base}" is not in the library`); })()) };
      for (const [t, p] of Object.entries(d.set ?? {})) row[t] = p;
      if (d.scale !== undefined) for (const t of d.scale.types) { if (row[t] === undefined) throw new Error(`${where}: armorSet scales the damage type "${t}", which armour "${base}" does not list`); row[t] = Math.round((row[t]! * d.scale.percent) / 100); }
      lib.armors[key] = row;
    }
    return key;
  };
  /** A locomotor of the library derived from the target's own: faster by a percent. */
  const derivedLocomotor = (base: string, d: NonNullable<UpgradeEffectTemplate['locomotorSet']>, where: string): string => {
    const key = `${base}Boosted${d.speedPercent}`;
    if (lib.locomotors[key] === undefined) {
      const b = lib.locomotors[base] ?? (() => { throw new Error(`${where}: locomotor "${base}" is not in the library`); })();
      lib.locomotors[key] = { ...clone(b), speed: Math.round((b.speed * d.speedPercent) / 100), acceleration: Math.round((b.acceleration * d.speedPercent) / 100), braking: Math.round((b.braking * d.speedPercent) / 100) };
    }
    return key;
  };
  /** Adds an upgrade effect's component (and weapon rows, armour and locomotor sets, patches) to each target; `triggeredBy` gets the upgrade, `conflictsWith` the mapping's conflicts. */
  const applyEffect = (f: FactionModel, t: UpgradeEffectTemplate, key: string, by: string, owner: { upgradeId: string | null; sciences: string[]; conflicts: string[] }, withs: Rec | undefined, on: Entry[], where: string): void => {
    const rowOverride: Rec = {};
    const w = { ...(withs ?? {}) };
    if (t.weaponBonus !== undefined) for (const k of ['condition', 'field', 'percent']) if (k in w) { rowOverride[k] = w[k]; delete w[k]; }
    const row: GameBonus | null = t.weaponBonus === undefined ? null : { ...t.weaponBonus, ...rowOverride } as GameBonus;
    // an upgrade that reaches no object does nothing (a slug list left empty, or a selector nothing matches any more): refuse the build instead of shipping it
    if (on.length === 0) throw new Error(`${where}: the effect selects no object`);
    for (const wk of t.weapons ?? []) plan.sharedWeapons.add(wk);
    for (const e of on) {
      const used = new Set<string>();
      const a = entryArchetype(lib, e);
      const ctx: PlaceholderContext = { entry: pascal(e.name), upgrade: owner.upgradeId, sciences: owner.sciences };
      if (t.component !== undefined) {
        const refs: ComponentRef[] = [{ use: t.component, ...(t.with === undefined ? {} : { with: t.with }) }, ...(t.also ?? [])];
        refs.forEach((ref, i) => {
          const comp = makeComponent(ref, ctx, w, used, i === 0 ? key : `${key}.${i}`, `${where}, ${e.slug}`);
          const cfg = comp['config'] as Rec;
          const trigger = !(i === 0 && t.untriggered === true);
          if (trigger && owner.upgradeId !== null && Array.isArray(cfg['triggeredBy']) && (cfg['triggeredBy'] as unknown[]).length === 0) cfg['triggeredBy'] = [owner.upgradeId];
          if (trigger && owner.conflicts.length > 0 && Array.isArray(cfg['conflictsWith'])) cfg['conflictsWith'] = owner.conflicts;
          if (i === 0 && t.hpPercent !== undefined && !(t.hpPercent.field in w)) cfg[t.hpPercent.field] = Math.round((a.hp * t.hpPercent.percent) / 100);
          extras(e.id).components.push(comp);
        });
      }
      checkUsed(w, used, `${where}, ${e.slug}`);
      const x = extras(e.id);
      if (t.armorSet !== undefined) {
        const arm = derivedArmor(a.armor, t.armorSet, `${where}, ${e.slug}`);
        if (x.armorSets[t.armorSet.condition] !== undefined && x.armorSets[t.armorSet.condition] !== arm) throw new Error(`${where}, ${e.slug}: two effects give the armour set "${t.armorSet.condition}" different armours (${x.armorSets[t.armorSet.condition]} and ${arm})`);
        x.armorSets[t.armorSet.condition] = arm;
      }
      if (t.locomotorSet !== undefined) {
        if (a.locomotor === undefined || a.locomotor === null) throw new Error(`${where}, ${e.slug}: a locomotor set needs an object that moves`);
        const loco = derivedLocomotor(a.locomotor, t.locomotorSet, `${where}, ${e.slug}`);
        if (x.locomotorSets[t.locomotorSet.set] !== undefined && x.locomotorSets[t.locomotorSet.set] !== loco) throw new Error(`${where}, ${e.slug}: two effects give the locomotor set "${t.locomotorSet.set}" different locomotors`);
        x.locomotorSets[t.locomotorSet.set] = loco;
      }
      if (t.patch !== undefined) x.patches.push({ component: t.patch.component, set: resolvePlaceholders(t.patch.set, ctx, `${where}, ${e.slug}`) as Rec });
      if (t.energyBonus !== undefined) x.energyBonus = t.energyBonus;
      if (t.weaponLayer !== undefined) {
        const slots: Record<string, string> = {};
        for (const [slot, w] of Object.entries(t.weaponLayer.slots)) {
          const wid = `${NS}.Weapon_${pascal(e.name)}${w.as}`;
          if (!plan.weapons.some((pw) => pw.id === wid)) plan.weapons.push({ id: wid, archetype: w.use });
          slots[slot] = wid;
          const wa = lib.weapons[w.use]!;
          x.notes[`upgrade.${by}.weapon.${slot}`] = { archetype: w.use, damage: wa.damage, type: wa.type, range: wa.range, delayMs: wa.delayMs };
        }
        if (!x.layers.some((l) => l.condition === t.weaponLayer!.condition && Object.entries(slots).every(([k, v]) => l.slots[k] === v))) x.layers.push({ condition: t.weaponLayer.condition, slots });
      }
      if (row !== null) for (const wid of weaponIdsOf(e)) addBonusRow(wid, row, by);
    }
    // a weapon bonus that reaches no weapon of a buildable unit changes nothing (the units moved to other weapon ids, or have none)
    if (row !== null && !on.some((e) => isBuildable(f, e) && weaponIdsOf(e).length > 0)) throw new Error(`${where}: the weapon bonus ${row.condition}/${row.field} lands on no weapon fired by a buildable unit (${on.map((e) => e.slug).join(', ')})`);
    declare(t.gameBonuses);
  };

  for (const f of models) {
    for (const [upName, price] of Object.entries(f.upgradePrices)) plan.upgradeCosts.set(upgradeIdOf(upName), price);
    for (const [upName, um] of Object.entries(f.upgradeMap)) {
      const upgradeId = upgradeIdOf(upName);
      const where = `${f.slug}/${upName}`;
      plan.upgradeTypes.set(upgradeId, um.type ?? 'player');
      if (um.cost !== undefined) plan.upgradeCosts.set(upgradeId, um.cost);
      if (um.defer !== undefined) { plan.upgradeReasons.set(upgradeId, `deferred: ${um.defer}`); continue; }
      if (um.covered !== undefined) { plan.upgradeReasons.set(upgradeId, um.covered); plan.resolvedUpgrades.add(upgradeId); plan.report.covered.push({ id: upgradeId, ability: `${upName}: ${f.doc.upgrades.find((u) => u[0] === upName)![2]}`, reason: um.covered }); continue; }
      const conflicts = (um.conflicts ?? []).map(upgradeIdOf);
      const effectNames: string[] = [];
      um.effects.forEach((fx, i) => {
        const t = template(fx.use, 'upgradeEffect', `${where} effect ${i}`);
        const on = targets(f, fx.on ?? um.on!, `${where} effect ${i}`);
        applyEffect(f, t, `up.${pascal(upName)}.${i}`, upName, { upgradeId, sciences: [], conflicts }, fx.with, on, `${where} effect ${i}`);
        if (um.type === 'object' && um.scrap !== undefined) {
          for (const e of on) {
            const kits = plan.scrapKits.get(e.id) ?? [];
            if (!kits.some((k) => k.upgrade === upgradeId)) kits.push({ upgrade: upgradeId, scrap: um.scrap });
            plan.scrapKits.set(e.id, kits);
          }
        } else if (um.type === 'object') for (const e of on) { const x = extras(e.id); const c = cmd(`${NS}.Cmd_Upgrade${pascal(upName)}`, 'objectUpgrade', { upgrade: upgradeId }); if (!x.buttons.includes(c)) x.buttons.push(c); }
        effectNames.push(fx.use);
      });
      plan.resolvedUpgrades.add(upgradeId);
      plan.report.encoded.upgrades.push({ id: upgradeId, effects: effectNames });
    }
  }
  for (const [wid, m] of bonusRows) plan.weaponBonuses.set(wid, [...m.values()].map((v) => v.row));

  // ── 3. special powers ──
  const addWeapon = (id: string, archetype: string, where: string): void => {
    const had = plan.weapons.find((w) => w.id === id);
    if (had === undefined) plan.weapons.push({ id, archetype });
    else if (had.archetype !== archetype) throw new Error(`${where}: the weapon ${id} is made from two archetypes`);
  };
  for (const f of models) {
    const shortcutCmds: string[] = [];
    for (const [pName, pm] of Object.entries(f.powerMap)) {
      const where = `${f.slug}/${pName}`;
      // a power that is a card only (FI-7 F0): its science is built in section 4, the power waits for its slice and is listed as not encoded with the slice as the reason
      if ('defer' in pm) { plan.report.deferredPowers.set(`${f.slug}: ${pName}`, `deferred: ${pm.defer}`); continue; }
      const t = template(pm.use, 'power', where) as PowerTemplate;
      const host = f.bySlug.get(pm.host)!;
      const allItems = f.promotionRows.flatMap((r) => r.items);
      const item = pm.science === null ? null : allItems.find((i) => i.name === pm.science) ?? null;
      // a power a promotion card grants: the science is made here (cost 0, bought by nothing) and sits on no purchase set (see `PowerMapEntry.byCard`)
      if (item === null && pm.science !== null && grantedByCard(pm) && !plan.sciences.some((s) => s.id === scienceIdOf(pm.science!, null))) {
        plan.sciences.push({ id: scienceIdOf(pm.science, null), label: pm.science, prerequisites: [], purchaseCost: 0, grantable: true, unmapped: [] });
      }
      const sciences = [...(item === null ? (pm.science !== null && grantedByCard(pm) ? [scienceIdOf(pm.science, null)] : []) : itemSciences(item.name, item.levels)), ...(pm.extraSciences ?? []).flatMap((n) => { const x = allItems.find((i) => i.name === n)!; return itemSciences(x.name, x.levels); })];
      const levels = pm.levels ?? 1;
      const powerName = pascal(pName);
      const powerId = `${NS}.Power_${powerName}`;
      const idAt = (lv: number): string => (t.levelPowers === true ? `${powerId}${lv}` : powerId);
      const oclId = (lv: number): string => `${NS}.OCL_${powerName}${levels === 1 ? '' : String(lv)}`;
      const perLevel = pm.perLevel;
      const objectIdOf = (thing: string, lv: number): string => t.objects?.[thing]?.id ?? `${NS}.${powerName}${thing}${perLevel !== undefined && lv > 1 && t.sharedObjects !== true ? String(lv) : ''}`;
      const weaponIds: Record<string, string> = Object.fromEntries(Object.entries(t.extraWeapons ?? {}).map(([k, w]) => [k, w.id ?? `${NS}.Weapon_${powerName}${k}`]));
      const entryIds: Record<string, string> = Object.fromEntries(f.entries.map((en) => [en.slug, en.id]));
      const batches: Record<string, number> = Object.fromEntries(f.entries.map((en) => [en.slug, en.abilities.reduce((q, text) => readAbility(text)?.quantity ?? q, 1)]));
      for (const [k, w] of Object.entries(t.extraWeapons ?? {})) addWeapon(weaponIds[k]!, w.use, where);
      const hostX = extras(host.id);
      const ctxAt = (lv: number, objects: Record<string, string>): PlaceholderContext => ({ entry: powerName, power: idAt(lv), objects, weapons: weaponIds, entryIds, batches, sciences, level: lv, ...(perLevel === undefined ? {} : { perLevel }) });
      // helper objects and the creation list of each level
      const oclSteps: Rec[] = [];
      /** The keys of the mapping's `with` that matched a setting of a helper object's component or of the host's module (an unmatched key is an error). */
      const usedWith = new Set<string>();
      for (let lv = 1; lv <= levels; lv++) {
        const objects = Object.fromEntries(Object.keys(t.objects ?? {}).map((n) => [n, objectIdOf(n, lv)]));
        const ctx = ctxAt(lv, objects);
        const used = usedWith;
        for (const [n, h] of Object.entries(t.objects ?? {})) {
          const comps = (h.components ?? []).map((c, i) => makeComponent(c, ctx, pm.with ?? {}, used, typeof c === 'string' ? lib.components[c]?.key ?? c : lib.components[c.use]?.key ?? c.use, `${where}, object ${n} component ${i}`));
          const id = objects[n]!;
          if (!plan.helpers.some((hh) => hh.id === id)) plan.helpers.push({ id, label: h.id === undefined ? `${pName} ${n}${lv > 1 && perLevel !== undefined ? ` ${lv}` : ''}` : `${f.label} ${n}`, faction: f.id, archetype: h.archetype, components: comps, noModel: h.model !== true && h.art === undefined, weapons: Object.fromEntries(Object.entries(h.weapons ?? {}).map(([slot, w]) => [slot, resolvePlaceholders(w, ctx, where) as string])), ...(h.transportSlots === undefined ? {} : { transportSlots: h.transportSlots }), ...(h.art === undefined ? {} : { art: resolvePlaceholders(h.art, ctx, where) as string }), ...(h.kinds === undefined ? {} : { kinds: h.kinds }), ...(h.noDie === true ? { noDie: true } : {}), ...(h.weaponLayers === undefined ? {} : { layers: h.weaponLayers.map((l) => ({ condition: l.condition, slots: Object.fromEntries(Object.entries(l.slots).map(([slot, w]) => [slot, resolvePlaceholders(w, ctx, where) as string])) })) }) });
        }
        if (t.ocl !== undefined) {
          // a step with `_minLevel` is part of the creation list from that level on (Drop Pods: a pod for each of four, then six, then eight riders)
          const steps = t.ocl.steps !== undefined
            ? (resolvePlaceholders(t.ocl.steps.filter((st) => st['_minLevel'] === undefined || lv >= Number(st['_minLevel'])).map((st) => { const { _minLevel: _drop, ...rest } = st; return rest; }), ctx, where) as Rec[])
            : [{ kind: 'createObject', objects: [resolvePlaceholders(t.ocl.createObject, ctx, where) as string], count: 1, minHealthPercent: 100, maxHealthPercent: 100 }];
          oclSteps.push({ id: oclId(lv), steps, unmapped: [] });
        }
      }
      plan.ocls.push(...oclSteps);
      // a mapping may select another creation list by science (`with.upgradeOcls`); each variant is its own OCL, `u2050.OCL_<Power><Name>`
      for (const [name, variant] of Object.entries(t.oclVariants ?? {})) {
        const ctx = ctxAt(1, Object.fromEntries(Object.keys(t.objects ?? {}).map((n) => [n, objectIdOf(n, 1)])));
        const steps = variant.steps !== undefined
          ? (resolvePlaceholders(variant.steps, ctx, where) as Rec[])
          : [{ kind: 'createObject', objects: [resolvePlaceholders(variant.createObject, ctx, where) as string], count: 1, minHealthPercent: 100, maxHealthPercent: 100 }];
        plan.ocls.push({ id: `${NS}.OCL_${powerName}${pascal(name)}`, steps, unmapped: [] });
      }
      // components added to other entries (the Recon Drone's lifetime and detector, the stealth module a Fray unit needs to be granted stealth)
      (t.entryComponents ?? []).forEach((ec, n) => {
        for (const e of targets(f, ec.on, `${where} entryComponents ${n}`)) {
          if (ec.unless !== undefined && (extras(e.id).components.some((c) => c['type'] === ec.unless) || entryArchetype(lib, e).components.some((c) => lib.components[typeof c === 'string' ? c : c.use]?.type === ec.unless))) continue;
          const ctx = ctxAt(1, Object.fromEntries(Object.keys(t.objects ?? {}).map((n2) => [n2, objectIdOf(n2, 1)])));
          ec.components.forEach((c, i) => extras(e.id).components.push(makeComponent(c, { ...ctx, entry: pascal(e.name) }, {}, new Set(), `pw.${powerName}.e${n}${i === 0 ? '' : `.${i}`}`, `${where}, ${e.slug}`)));
          for (const c of ec.components) for (const r of c.replaces ?? []) if (!extras(e.id).replaces.includes(r)) extras(e.id).replaces.push(r);
          for (const [set, loco] of Object.entries(ec.locomotorSets ?? {})) extras(e.id).locomotorSets[set] = loco;
          for (const k of ec.kinds ?? []) if (!extras(e.id).kinds.includes(k)) extras(e.id).kinds.push(k);
        }
      });
      // the host's modules (one set per level when every level is a power of its own)
      const compDefs: TemplateComponent[] = t.components ?? [{ use: t.module ?? 'power.spawn' }];
      let idx = 0;
      for (let lv = 1; lv <= (t.levelPowers === true ? levels : 1); lv++) {
        const ctx = ctxAt(lv, Object.fromEntries(Object.keys(t.objects ?? {}).map((n) => [n, objectIdOf(n, lv)])));
        for (const c of compDefs) {
          const comp = makeComponent(c, ctx, pm.with ?? {}, usedWith, `pw.${powerName}.${idx++}`, `${where}, ${c.use}`);
          const cfg = comp['config'] as Rec;
          if (c.use === 'power.spawn') {
            cfg['specialPower'] = idAt(lv);
            cfg['ocl'] = oclId(1);
            // the mapping's own rows first (they win over a level's), then the levels' sciences, highest first
            const mappedOcls = (cfg['upgradeOcls'] as { science: string; ocl: string }[] | undefined) ?? [];
            cfg['upgradeOcls'] = [...mappedOcls, ...sciences.slice(1).map((science, i) => ({ science, ocl: oclId(i + 2) })).reverse()];
            cfg['createLocation'] = t.ocl?.location ?? 'createAtLocation';
            if (pm.readyAtStart === true) cfg['readyAtStart'] = true;
          } else if ('specialPower' in cfg && cfg['specialPower'] === null) cfg['specialPower'] = idAt(lv);
          if (pm.unpausedBy !== undefined && 'startsPaused' in cfg) cfg['startsPaused'] = true;
          if (pm.unlockedBy !== undefined && 'requiresUpgrade' in cfg) {
            cfg['requiresUpgrade'] = upgradeIdOf(pm.unlockedBy);
            if (pm.readyOnUnlock !== undefined) cfg['readyOnUnlock'] = pm.readyOnUnlock;
          }
          hostX.components.push(comp);
        }
      }
      checkUsed(pm.with, usedWith, where);
      // (a power that starts paused is not given the module: it would pause it a second time, and the upgrade's one unpause would not be enough)
      if (t.onCreate !== false && pm.unpausedBy === undefined && pm.unlockedBy === undefined && !hostX.components.some((c) => c['type'] === 'onCreate.specialPower') && !entryArchetype(lib, host).components.some((c) => lib.components[typeof c === 'string' ? c : c.use]?.type === 'onCreate.specialPower')) {
        hostX.components.push(makeComponent('onCreate.specialPower', ctxAt(1, {}), {}, new Set(), `pw.${powerName}.create`, where));
      }
      if (pm.unpausedBy !== undefined) {
        const upId = upgradeIdOf(pm.unpausedBy);
        hostX.components.push(makeComponent({ use: 'upgrade.unpausePower', with: { triggeredBy: [upId], specialPower: powerId } }, ctxAt(1, {}), {}, new Set(), `pw.${powerName}.unpause`, where));
        plan.resolvedUpgrades.add(upId);
      }
      // a power bought with an upgrade (the hack uplink): its module is locked until the upgrade is owned (the module's `requiresUpgrade`), so the upgrade is encoded
      if (pm.unlockedBy !== undefined) plan.resolvedUpgrades.add(upgradeIdOf(pm.unlockedBy));
      for (const [k, v] of Object.entries(t.extraWeapons ?? {})) hostX.notes[`power.${powerName}.weapon.${k}`] = { archetype: v.use, damage: lib.weapons[v.use]!.damage, type: lib.weapons[v.use]!.type, radius: lib.weapons[v.use]!.radius };
      // the specialPowers entries
      for (let lv = 1; lv <= (t.levelPowers === true ? levels : 1); lv++) {
        plan.specialPowers.push({ id: idAt(lv), power: t.token, reloadMs: t.reloadMs, requiredScience: (t.levelPowers === true ? sciences[lv - 1] : sciences[0]) ?? null, publicTimer: t.publicTimer === true, sharedSyncedTimer: pm.sharedTimer === true, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: t.radius ?? 0, shortcutPower: t.shortcut !== false && t.hostOnly !== true });
      }
      // the buttons on the host and in the shortcut bar
      if (t.shortcut !== false) {
        const buttons = t.buttons ?? [{ as: '', options: t.options ?? ['needTargetPos', 'needSpecialPowerScience'] }];
        for (const b of buttons) {
          const options = [...b.options, ...(pm.unlockedBy === undefined ? [] : ['needUpgrade'])];
          const object = t.construct === undefined ? null : (resolvePlaceholders(t.construct, ctxAt(1, {}), where) as string);
          const hostCmd = cmd(`${NS}.Cmd_Power${powerName}${b.as}`, object === null ? 'specialPower' : 'specialPowerConstruct', { specialPower: powerId, ...(object === null ? {} : { object }), sciences: sciences.slice(0, 1), options, ...(pm.unlockedBy === undefined ? {} : { upgrade: upgradeIdOf(pm.unlockedBy) }) });
          if (t.shortcutOnly !== true) hostX.buttons.push(hostCmd);
          if (t.hostOnly !== true) shortcutCmds.push(cmd(`${NS}.Cmd_Shortcut${powerName}${b.as}`, object === null ? 'specialPowerFromShortcut' : 'specialPowerConstructFromShortcut', { specialPower: powerId, ...(object === null ? {} : { object }), sciences: sciences.slice(0, 1), options }));
          if (b.label !== undefined) { plan.labels.set(hostCmd, { label: b.label, tip: '' }); if (t.hostOnly !== true) plan.labels.set(`${NS}.Cmd_Shortcut${powerName}${b.as}`, { label: b.label, tip: '' }); }
        }
      }
      declare(t.gameBonuses);
      plan.report.encodedPowerNames.add(`${f.slug}: ${pName}`);
      plan.report.encoded.powers.push({ id: powerId, levels });
    }
    // the shortcut bar: one button per power, in document order
    plan.factions.set(f.slug, { intrinsic: [], purchaseSets: [], shortcutSet: null });
    if (shortcutCmds.length > 0) {
      const setId = `${NS}.Set_Shortcut${pascal(f.label)}`;
      plan.commandSets.push({ id: setId, slots: shortcutCmds.map((c, i) => ({ slot: i + 1, command: c })), unmapped: [] });
      plan.factions.get(f.slug)!.shortcutSet = setId;
    }
  }

  // ── 4. promotions: sciences, purchase sets, and what each item unlocks ──
  // Up to four levels (the five-rank ladder, docs/plans/2050-generals-build.md section 4): level n opens at rank n+1. A level is a set of one to three cards, one science each (cost 1; prerequisites
  // the faction science and the level's rank). A set written "A or B (or C)" has each card exclude the others, so the sim refuses a second with `excluded`; a set written "A, B" has no exclusion. A card unlocks the power its science names (`assignments.json` powers, or a deferred row until its slice).
  for (const f of models) {
    const fx = plan.factions.get(f.slug)!;
    const facSci = factionScienceIdOf(f);
    plan.sciences.push({ id: facSci, label: f.label, prerequisites: [], purchaseCost: 0, grantable: false, unmapped: [] });
    fx.intrinsic.push(facSci);
    for (const row of parsePromotions(f.slug, f.doc.promotions)) {
      const rankScience = `${NS}.Science_Rank${row.rank}`;
      const slots: Rec[] = [];
      const unresolved: string[] = [];
      if (row.exclusive && row.items.some((item) => item.levels !== 1)) throw new Error(`${f.slug}: ${row.label}: a card has no levels`);
      const cardIds = row.items.map((item) => itemSciences(item.name, item.levels)[0]!);
      row.items.forEach((item, n) => {
        const ids = itemSciences(item.name, item.levels);
        ids.forEach((id, i) => {
          plan.sciences.push({ id, label: item.levels === 1 ? item.name : `${item.name} ${i + 1}`, prerequisites: [facSci, rankScience, ...(i > 0 ? [ids[i - 1]!] : [])], purchaseCost: 1, grantable: true, ...(row.exclusive ? { excludes: cardIds.filter((_, m) => m !== n) } : {}), unmapped: [] });
          const c = cmd(`${NS}.Cmd_Promote${pascal(item.name)}${item.levels === 1 ? '' : String(i + 1)}`, 'purchaseScience', { sciences: [id] });
          slots.push({ slot: slots.length + 1, command: c });
        });
        const pm = f.promotionMap[item.name];
        const powerRow = Object.values(f.powerMap).find((p) => p.science === item.name || ('extraSciences' in p && (p.extraSciences ?? []).includes(item.name)));
        const powered = powerRow !== undefined && !('defer' in powerRow);
        // an item that names a unit of the faction unlocks it: the unit requires the science
        const unit = item.levels === 1 ? f.byName.get(item.name) : undefined;
        const unlocks = unit !== undefined && unit.kind === 'unit';
        if (unlocks) extras(unit.id).prerequisites.push({ science: ids[0]! });
        if (pm !== undefined) {
          const t = template(pm.use, 'upgradeEffect', `${f.slug}/${item.name}`);
          applyEffect(f, t, `pr.${pascal(item.name)}.0`, item.name, { upgradeId: null, sciences: ids, conflicts: [] }, pm.with, targets(f, pm.on, `${f.slug}/${item.name}`), `${f.slug}/${item.name}`);
          plan.report.encoded.promotions.push(`${f.slug}: ${item.name}`);
        } else if (powered || unlocks) plan.report.encoded.promotions.push(`${f.slug}: ${item.name}`);
        else unresolved.push((item.levels === 1 ? item.name : `${item.name} 1–${item.levels}`) + (powerRow !== undefined && 'defer' in powerRow ? ` (deferred: ${powerRow.defer})` : ''));
      });
      const setId = `${NS}.Set_Promote${pascal(f.label)}Level${row.rank - 1}`;
      plan.commandSets.push({ id: setId, slots, unmapped: [] });
      fx.purchaseSets.push({ rank: row.rank, commandSet: setId });
      if (unresolved.length > 0) plan.report.unresolvedPromotions[`${f.slug} ${row.label}`] = unresolved.join(', ');
    }
  }

  // ── 5. the game-wide weapon bonus table: the union of what the templates in use declare ──
  plan.gameBonuses = unionBonuses(plan.gameBonuses);
  return plan;
}

/** The rows of a bonus table without repeats; two rows for one condition and field with different percents are an error. */
export function unionBonuses(rows: GameBonus[]): GameBonus[] {
  const seen = new Map<string, GameBonus>();
  const out: GameBonus[] = [];
  for (const r of rows) {
    const k = `${r.condition}/${r.field}`;
    const had = seen.get(k);
    if (had !== undefined) {
      if (had.percent !== r.percent) throw new Error(`two game bonus rows for ${r.condition} ${r.field} disagree (${had.percent} and ${r.percent})`);
      continue;
    }
    seen.set(k, r);
    out.push(r);
  }
  return out;
}
