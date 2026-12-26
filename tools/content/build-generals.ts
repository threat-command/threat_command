// The generals step of the content toolchain (docs/plans/2050-generals-build.md sections 1 to 3): `tools/content/generals.json` becomes, in the rules pack,
//   - one player upgrade per general, `u2050.Upgrade_General<Key>`, cost 0, granted at tick 0 (the lobby's grant, as for a mode), with the tilt's `playerEffects`;
//   - an `{ upgrade }` prerequisite on each unit it adds and a `{ withoutUpgrade }` prerequisite on each unit it removes, and the `general` field on an object only one general can field;
//   - a generated command set for every command set that lists an added or removed entry (structures and builders alike), swapped in by an `upgrade.commandSet` module the general's upgrade
//     triggers; the base set (Standard, and every other general) never lists an entry some general adds;
//   - the tilt's health as `upgrade.maxHealth` modules, its quantity as the factory's production quantity;
//   - `FactionDef.generals` with the general's promotion ladder, the strings, and (checked here, kept by hand) the lobby manifest `content/games/2050.json` `setup.generals`.
// The pack validator does not know that a general's upgrade and command sets exist, so `generalProblems` checks it over the finished files and the build fails on any line.
import { pascal } from './lib/factionDocs';
import { GeneralsError, KNOWN_FACTORS } from './lib/generals';
import type { GeneralAdd, GeneralChange, GeneralManifestEntry, GeneralSpec, GeneralsFile } from './lib/generals';
import { generalUpgradeName } from './lib/generals';
import { NS, upgradeIdOf } from './lib/model';
import type { Entry, FactionModel } from './lib/model';
import type { ArchetypeLibrary } from './lib/archetypes';
import type { DraftReport } from './build-rules';

type Rec = Record<string, unknown>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** `u2050.GeneralSkyward`: what `FactionDef.generals[].id` and the `general` field of an object a general alone can field hold. */
export const generalIdOf = (key: string): string => `${NS}.General${pascal(key)}`;
/** `u2050.Science_Unit_Stratos`: the science a card unit waits for besides its general's upgrade. */
export const cardScienceIdOf = (e: { name: string }): string => `${NS}.Science_Unit_${pascal(e.name)}`;
/** `u2050.Upgrade_GeneralSkyward` */
export const generalUpgradeIdOf = (key: string): string => upgradeIdOf(generalUpgradeName(key));

/** `setup.generals` of `content/games/2050.json` for these generals, in file order. */
export function generalManifest(file: GeneralsFile, models: readonly FactionModel[]): GeneralManifestEntry[] {
  return file.generals.map((g) => ({ key: g.key, faction: models.find((m) => m.slug === g.faction)!.id, label: g.label, upgrade: generalUpgradeIdOf(g.key) }));
}

/** What the compile step needs from `buildRules`: the arrays it is filling and the helpers that make commands. */
export interface GeneralsInput {
  models: readonly FactionModel[];
  lib: ArchetypeLibrary;
  objects: Rec[];
  upgrades: Rec[];
  commandSets: Rec[];
  commands: Map<string, Rec>;
  cmd: (id: string, action: string, extra?: Rec) => string;
  rosterUpgrades: string[];
  /** The faction's own promotion sets by faction slug: a general's ladder repeats them until its own cards exist (slice L3). */
  purchaseSetsOf: (slug: string) => { rank: number; commandSet: string }[];
  report: DraftReport;
}

export interface FactionGeneralOut { id: string; label: string; upgrade: string; purchaseScienceSets: { rank: number; commandSet: string }[] }
export interface GeneralsOutput {
  /** The underlying science of each card unit (`u2050.Science_Unit_<Entry>`): cost 0, not intrinsic, bought by nothing; the card slice grants it. */
  sciences: Rec[];
  /** `FactionDef.generals` by faction id; a faction with no general has no entry. */
  factionGenerals: Map<string, FactionGeneralOut[]>;
}

const FIXED_ACTIONS = new Set(['sell', 'setRallyPoint', 'guard', 'guardZone']);

/** The kind of button an entry has and the sets that hold it: a unit's train button on each structure the document names, a structure's build button on the builder. */
interface Place { command: string; action: 'unitBuild' | 'dozerConstruct'; object: string; sets: string[] }

function checkGeneral(f: FactionModel, g: GeneralSpec, problems: string[]): void {
  const at = `general ${g.key} (${f.slug})`;
  const roleIds = new Set<string>([...Object.values(f.roles), f.builder, ...(f.harvester === null ? [] : [f.harvester])]);
  const seen = new Set<string>();
  for (const a of g.adds) {
    const e = f.bySlug.get(a.slug);
    if (seen.has(a.slug)) problems.push(`${at}: adds "${a.slug}" twice`);
    seen.add(a.slug);
    if (e === undefined) {
      if (a.waitsFor === undefined) problems.push(`${at}: adds "${a.slug}", which the faction document does not have (while the entry is still to be built, add "waitsFor": "<the slice>")`);
    } else if (a.waitsFor !== undefined) problems.push(`${at}: "${a.slug}" is in the document now: drop its waitsFor and wire it`);
    else if (roleIds.has(e.id)) problems.push(`${at}: adds "${a.slug}", a role of the faction (headquarters, builder, harvester or a base structure)`);
    if (g.removes.includes(a.slug)) problems.push(`${at}: adds and removes "${a.slug}"`);
  }
  for (const r of g.removes) {
    const e = f.bySlug.get(r);
    if (e === undefined) { problems.push(`${at}: removes "${r}", which the faction document does not have`); continue; }
    // the air structure is the one role a general may give up (Ironclad has no air force): the faction needs every other one to play at all
    if (roleIds.has(e.id) && e.id !== f.roles['air']) problems.push(`${at}: removes "${r}", a role of the faction (headquarters, builder, harvester or a base structure, the air structure apart)`);
    if (f.hidden[r] !== undefined) problems.push(`${at}: removes "${r}", which is hidden (not buildable) already`);
  }
  // an entry the general adds is batched on its factory; any other entry (the Host's Levy) is batched for this player by `playerEffects.quantity`, so it must exist in the document
  for (const slug of Object.keys(g.tilt?.quantity ?? {})) if (!g.adds.some((a) => a.slug === slug) && !f.bySlug.has(slug)) problems.push(`${at}: tilt.quantity names "${slug}", which the faction document does not have`);
  for (const [slug, lines] of Object.entries(g.grants?.abilities ?? {})) if (!f.bySlug.has(slug)) problems.push(`${at}: grants.abilities names "${slug}", which the faction document does not have (${Object.keys(lines).length} line(s))`);
}

/** The ids of the faction's objects a cost, build-time or health change reaches (objects that cost nothing are never selected). */
export function selectObjects(f: FactionModel, objectsById: Map<string, Rec>, c: GeneralChange, where: string, problems: string[]): string[] {
  const ids = new Set<string>();
  for (const e of f.entries) {
    const o = objectsById.get(e.id);
    if (o === undefined || ((o['cost'] as { money: number }).money ?? 0) <= 0) continue;
    const kinds = o['kinds'] as string[];
    if ((c.kinds ?? []).some((k) => kinds.includes(k)) && !(c.notKinds ?? []).some((k) => kinds.includes(k))) ids.add(e.id);
  }
  for (const slug of c.objects ?? []) {
    const e = f.bySlug.get(slug);
    if (e === undefined) problems.push(`${where}: objects names "${slug}", which the faction document does not have`);
    else ids.add(e.id);
  }
  if (ids.size === 0) problems.push(`${where}: selects no object of ${f.slug}`);
  return [...ids].sort();
}

/**
 * Compiles the generals into the arrays `buildRules` is filling. Runs after the command sets and the guard buttons are made, so a generated set copies the final bar. Throws a `GeneralsError`
 * listing every problem when the file asks for something the faction cannot do.
 */
export function applyGenerals(input: GeneralsInput): GeneralsOutput {
  const { models, lib, objects, upgrades, commandSets, commands, cmd } = input;
  const out: GeneralsOutput = { factionGenerals: new Map(), sciences: [] };
  const newSciences = out.sciences;
  const problems: string[] = [];
  const objectsById = new Map(objects.map((o) => [String(o['id']), o]));
  const setsById = new Map(commandSets.map((s) => [String(s['id']), s]));
  const limitOfBar = lib.defaults.commandSet;

  for (const f of models) {
    const gens = f.generals;
    if (gens.length === 0) continue;
    for (const g of gens) checkGeneral(f, g, problems);
    if (problems.length > 0) continue;

    const placeOf = (e: Entry): Place | null => {
      const o = objectsById.get(e.id);
      if (o === undefined) return null;
      if (o['category'] === 'structure') {
        const builderSet = objectsById.get(f.builder)?.['commandSet'];
        return typeof builderSet === 'string' ? { command: `${NS}.Cmd_Build${pascal(e.name)}`, action: 'dozerConstruct', object: e.id, sets: [builderSet] } : null;
      }
      const sets = e.at.map((n) => f.byName.get(n)).filter((s): s is Entry => s !== undefined).map((s) => objectsById.get(s.id)?.['commandSet']).filter((s): s is string => typeof s === 'string');
      return sets.length === 0 ? null : { command: `${NS}.Cmd_Train${pascal(e.name)}`, action: 'unitBuild', object: e.id, sets };
    };
    const actionOf = (command: string): string => String(commands.get(command)?.['action'] ?? '');
    const contentOf = (set: Rec): string[] => (set['slots'] as { slot: number; command: string }[]).filter((s) => !FIXED_ACTIONS.has(actionOf(s.command))).sort((a, b) => a.slot - b.slot).map((s) => s.command);
    const fixedOf = (set: Rec): { slot: number; command: string }[] => (set['slots'] as { slot: number; command: string }[]).filter((s) => FIXED_ACTIONS.has(actionOf(s.command)));
    /** How many buttons the bar holds before its first fixed one (Rally, Sell, Guard); a bar with none (a builder's) runs to the last cell. */
    const capacityOf = (set: Rec): number => {
      const fixed = fixedOf(set);
      return fixed.length === 0 ? limitOfBar.sellSlot : Math.min(...fixed.map((s) => s.slot)) - 1;
    };
    const rebuild = (set: Rec, content: string[], id: string): Rec => {
      if (content.length > capacityOf(set)) problems.push(`${id}: ${content.length} buttons do not fit the ${capacityOf(set)} cells of the bar`);
      return { id, slots: [...content.map((command, i) => ({ slot: i + 1, command })), ...fixedOf(set).map((s) => ({ ...s }))].sort((a, b) => a.slot - b.slot) };
    };

    // who adds what, and the one general that owns an entry only it adds
    const adders = new Map<string, GeneralSpec[]>();
    for (const g of gens) for (const a of g.adds) if (f.bySlug.has(a.slug)) adders.set(a.slug, [...(adders.get(a.slug) ?? []), g]);
    const addedButtons = new Set<string>();
    for (const [slug, who] of adders) {
      // one `{ upgrade }` prerequisite per adder would all be required at once, and nothing in the sim asks for any one of several upgrades: an entry two generals add could never be built
      if (who.length > 1) problems.push(`${f.slug}: "${slug}" is added by ${who.map((x) => x.key).join(' and ')}: an entry is added by one general only (the sim has no any-of-upgrades prerequisite, so two { upgrade } prerequisites could never both hold)`);
      for (const g of who) if ((g.tilt?.quantity ?? {})[slug] !== undefined && who.length > 1) problems.push(`general ${g.key} (${f.slug}): tilt.quantity on "${slug}", which ${who.filter((x) => x !== g).map((x) => x.key).join(' and ')} can also build (the batch size belongs to the factory and is the same for every player who builds the entry)`);
      const p = placeOf(f.bySlug.get(slug)!);
      if (p === null) problems.push(`${f.slug}: a general adds "${slug}", which no structure of the document builds and no builder constructs`); else addedButtons.add(p.command);
    }

    // the base bars: no button of an entry some general adds (a Standard player cannot build it, and the bar says so by not showing it)
    for (const set of commandSets) {
      if (!contentOf(set).some((c) => addedButtons.has(c))) continue;
      const rebuilt = rebuild(set, contentOf(set).filter((c) => !addedButtons.has(c)), String(set['id']));
      set['slots'] = rebuilt['slots'];
    }

    const factionGenerals: FactionGeneralOut[] = [];
    for (const g of gens) {
      const upId = generalUpgradeIdOf(g.key);
      const ownId = generalIdOf(g.key);
      const tiltOf = g.tilt ?? {};

      // the upgrade: granted at tick 0, never bought
      const playerEffects: Rec = {};
      for (const kind of ['cost', 'buildTime'] as const) {
        const list = tiltOf[kind] ?? [];
        if (list.length === 0) continue;
        playerEffects[kind] = list.map((c, i) => ({ objects: selectObjects(f, objectsById, c, `general ${g.key} tilt.${kind}[${i}]`, problems), percent: c.percent }));
      }
      // quantity on an entry the general does not add: this player's batch size (read in production before the factory's own modifier)
      const levied = Object.entries(tiltOf.quantity ?? {}).filter(([slug]) => !g.adds.some((a) => a.slug === slug) && f.bySlug.has(slug));
      if (levied.length > 0) playerEffects['quantity'] = levied.map(([slug, quantity]) => ({ object: f.bySlug.get(slug)!.id, quantity }));
      if (tiltOf.factors !== undefined) playerEffects['factors'] = { ...tiltOf.factors };
      upgrades.push({ id: upId, label: g.label, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, ...(Object.keys(playerEffects).length === 0 ? {} : { playerEffects }) });
      input.rosterUpgrades.push(upId);
      input.report.entries.push({ id: upId, archetype: 'upgrade', kind: 'upgrade', fromDocs: [], fromArchetype: { general: g.key, grantedAtStart: true } });

      // adds and removes: the prerequisite on the object
      const comps = (o: Rec): Rec[] => o['components'] as Rec[];
      const insertBeforeDie = (o: Rec, c: Rec): void => { const list = comps(o); list.splice(Math.max(0, list.findIndex((x) => x['key'] === 'die')), 0, c); };
      const prereq = (o: Rec, p: Rec): void => { const list = o['prerequisites'] as Rec[]; if (!list.some((x) => JSON.stringify(x) === JSON.stringify(p))) list.push(p); };
      const addedHere: { add: GeneralAdd; e: Entry }[] = [];
      for (const a of g.adds) {
        const e = f.bySlug.get(a.slug);
        if (e === undefined) {
          input.report.notEncoded.upgrades.push({ id: upId, description: `${g.label} adds "${a.slug}" (${a.from})`, reason: `waits for ${a.waitsFor ?? '?'}` });
          continue;
        }
        addedHere.push({ add: a, e });
        const o = objectsById.get(e.id)!;
        prereq(o, { upgrade: upId });
        // a card unit also waits for its own science, which only a card of the general grants (slice L3): until then it cannot be built
        if (a.from === 'card') prereq(o, { science: cardScienceIdOf(e) });
        if (!newSciences.some((x) => x['id'] === cardScienceIdOf(e)) && a.from === 'card') newSciences.push({ id: cardScienceIdOf(e), label: `${e.name} (card)` });
        if ((adders.get(a.slug) ?? []).length === 1) o['general'] = ownId;
      }
      const removed: Entry[] = [];
      for (const slug of g.removes) {
        const e = f.bySlug.get(slug)!;
        const o = objectsById.get(e.id);
        if (o === undefined) continue;
        removed.push(e);
        prereq(o, { withoutUpgrade: upId });
      }

      // health: one module per change and object, triggered by the general's upgrade
      (tiltOf.health ?? []).forEach((c, i) => {
        for (const id of selectObjects(f, objectsById, c, `general ${g.key} tilt.health[${i}]`, problems)) {
          const o = objectsById.get(id)!;
          const body = comps(o).find((x) => String(x['key']) === 'body');
          const hp = (body?.['config'] as { maxHealth?: number } | undefined)?.maxHealth;
          if (hp === undefined) { problems.push(`general ${g.key} tilt.health[${i}]: ${id} has no body to add health to`); continue; }
          const t = lib.components['upgrade.maxHealth']!;
          insertBeforeDie(o, { key: `general.${g.key}.health.${i}`, type: t.type, config: { ...clone(t.config), triggeredBy: [upId], addMaxHealth: Math.round((hp * c.percent) / 100), changeType: 'preserveRatio' } });
        }
      });

      // speed: one module per change and object, triggered by the general's upgrade (K0 types the config, K4 reads it)
      (tiltOf.speed ?? []).forEach((c, i) => {
        for (const id of selectObjects(f, objectsById, c, `general ${g.key} tilt.speed[${i}]`, problems)) {
          insertBeforeDie(objectsById.get(id)!, { key: `general.${g.key}.speed.${i}`, type: 'upgrade.speed', config: { triggeredBy: [upId], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, factor: 1 + c.percent / 100 } });
        }
      });

      // quantity: the factory builds the added entry in batches
      for (const [slug, quantity] of Object.entries(tiltOf.quantity ?? {})) {
        if (!g.adds.some((a) => a.slug === slug)) continue;
        const e = f.bySlug.get(slug);
        if (e === undefined) continue;
        for (const s of e.at.map((n) => f.byName.get(n)).filter((x): x is Entry => x !== undefined)) {
          const production = comps(objectsById.get(s.id)!).find((x) => x['type'] === 'production');
          const config = production?.['config'] as { quantityModifiers?: { object: string; quantity: number }[] } | undefined;
          if (config === undefined) { problems.push(`general ${g.key} tilt.quantity: ${s.id} has no production to batch ${slug} in`); continue; }
          const list = (config.quantityModifiers ??= []);
          const had = list.find((q) => q.object === e.id);
          if (had === undefined) list.push({ object: e.id, quantity }); else had.quantity = quantity;
        }
      }

      // the bars: a set for every command set that lists a removed entry or should list an added one
      const removedButtons = new Set<string>();
      for (const e of removed) { const p = placeOf(e); if (p !== null) removedButtons.add(p.command); }
      const addsBySet = new Map<string, Place[]>();
      for (const { e } of addedHere) {
        const p = placeOf(e)!;
        for (const s of p.sets) addsBySet.set(s, [...(addsBySet.get(s) ?? []), p]);
      }
      const touched = new Set<string>(addsBySet.keys());
      for (const set of commandSets) if (contentOf(set).some((c) => removedButtons.has(c)) && objects.some((o) => o['commandSet'] === set['id'] && (o['faction'] === f.id))) touched.add(String(set['id']));
      for (const setId of [...touched].sort()) {
        const base = setsById.get(setId);
        if (base === undefined) { problems.push(`general ${g.key}: the command set ${setId} does not exist`); continue; }
        const owners = objects.filter((o) => o['commandSet'] === setId && o['faction'] === f.id);
        const swapId = `${setId}_${pascal(g.key)}`;
        let content = contentOf(base).filter((c) => !removedButtons.has(c));
        for (const p of addsBySet.get(setId) ?? []) {
          if (content.includes(p.command)) continue;
          cmd(p.command, p.action, { object: p.object });
          let at = content.length;
          for (let i = content.length - 1; i >= 0; i--) if (actionOf(content[i]!) === p.action) { at = i + 1; break; }
          content = [...content.slice(0, at), p.command, ...content.slice(at)];
        }
        const swap = rebuild(base, content, swapId);
        commandSets.push(swap);
        setsById.set(swapId, swap);
        for (const o of owners) {
          // one swap per general and object: a captured production structure follows its new owner (packages/sim/src/upgrades/index.ts)
          if (comps(o).some((x) => x['type'] === 'upgrade.commandSet' && !String(x['key']).startsWith('general.'))) { problems.push(`general ${g.key}: ${String(o['id'])} already has an upgrade.commandSet of its own: the swaps would fight`); continue; }
          const t = lib.components['upgrade.commandSet']!;
          insertBeforeDie(o, { key: `general.${g.key}.commandSet`, type: t.type, config: { ...clone(t.config), triggeredBy: [upId], commandSet: swapId } });
        }
      }

      factionGenerals.push({ id: ownId, label: g.label, upgrade: upId, purchaseScienceSets: input.purchaseSetsOf(f.slug).map((p) => ({ ...p })) });
    }
    out.factionGenerals.set(f.id, factionGenerals);
  }
  if (problems.length > 0) throw new GeneralsError(`the generals cannot be built:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  return out;
}

/**
 * What the pack validator does not check about generals, over the finished rules: each general's upgrade and command sets exist, every prerequisite names an upgrade, and no price change
 * hangs on an upgrade a match can get later. `files` is `BuiltRules.files`.
 */
export function generalProblems(files: Record<string, { entries: Rec[] }>): string[] {
  const problems: string[] = [];
  const entries = (kind: string): Rec[] => files[kind]?.entries ?? [];
  const upgradeById = new Map(entries('upgrades').map((u) => [String(u['id']), u]));
  const setIds = new Set(entries('commandSets').map((s) => String(s['id'])));
  const generalUpgrades = new Set<string>();
  const generalIds = new Set<string>();
  for (const f of entries('factions')) {
    for (const g of (f['generals'] as { id: string; upgrade: string; purchaseScienceSets: { commandSet: string }[] }[] | undefined) ?? []) {
      generalUpgrades.add(g.upgrade);
      generalIds.add(g.id);
      const up = upgradeById.get(g.upgrade);
      if (up === undefined) problems.push(`${String(f['id'])} general ${g.id}: its upgrade ${g.upgrade} is not in the rules`);
      else if (up['type'] !== 'player') problems.push(`${String(f['id'])} general ${g.id}: ${g.upgrade} is not a player upgrade`);
      for (const s of g.purchaseScienceSets) if (!setIds.has(s.commandSet)) problems.push(`${String(f['id'])} general ${g.id}: its promotion set ${s.commandSet} is not in the rules`);
    }
  }
  for (const o of entries('objects')) {
    const id = String(o['id']);
    if (typeof o['general'] === 'string' && !generalIds.has(o['general'])) problems.push(`${id}: its general ${o['general']} is no faction's general`);
    for (const p of (o['prerequisites'] as Rec[]) ?? []) {
      for (const key of ['upgrade', 'withoutUpgrade'] as const) if (typeof p[key] === 'string' && !upgradeById.has(p[key] as string)) problems.push(`${id}: its ${key} prerequisite ${String(p[key])} is not in the rules`);
    }
    for (const c of (o['components'] as Rec[]) ?? []) {
      if (c['type'] !== 'upgrade.commandSet') continue;
      const cfg = c['config'] as { triggeredBy: string[]; commandSet: string | null };
      if (!cfg.triggeredBy.some((t) => generalUpgrades.has(t))) continue;
      if (cfg.commandSet === null || !setIds.has(cfg.commandSet)) problems.push(`${id}: its general swap names the command set ${String(cfg.commandSet)}, which is not in the rules`);
    }
  }
  // a price change in the middle of a match is safe for a queued unit (production refunds the price paid), so a general's upgrade and a trait a card grants may carry a cost effect;
  // an upgrade bought at a structure or granted by a power may not (the card toolchain keeps trait prices off structures)
  const cardGranted = new Set(entries('sciences').flatMap((s) => (s['grantsUpgrades'] as string[] | undefined) ?? []));
  for (const u of upgradeById.values()) {
    const cost = (u['playerEffects'] as { cost?: unknown[] } | undefined)?.cost;
    const id = String(u['id']);
    if (cost !== undefined && cost.length > 0 && !generalUpgrades.has(id) && !cardGranted.has(id)) problems.push(`${id}: a cost effect may only hang on a general's own upgrade or a trait a card grants, never on one bought or granted by a power`);
  }
  for (const s of entries('sciences')) {
    for (const up of (s['grantsUpgrades'] as string[] | undefined) ?? []) {
      if (!upgradeById.has(up)) problems.push(`${String(s['id'])}: grantsUpgrades names ${up}, which is not in the rules`);
      else if (generalUpgrades.has(up)) problems.push(`${String(s['id'])}: a science may not grant the general upgrade ${up}`);
    }
  }
  return problems;
}

/** The words of each general for `ui/strings/en.json`: `general.<key>.name`, `.tagline`, `.desc`, and the upgrade's own name and tip (what a prerequisite refusal and a tooltip read). */
export function generalStrings(models: readonly FactionModel[]): [string, string, string][] {
  const rows: [string, string, string][] = [];
  for (const f of models) {
    for (const g of f.generals) {
      rows.push(['general', `${g.key}.name`, g.label], ['general', `${g.key}.tagline`, g.tagline], ['general', `${g.key}.desc`, g.desc]);
      rows.push([generalUpgradeIdOf(g.key), 'name', g.label], [generalUpgradeIdOf(g.key), 'desc', g.tagline]);
    }
  }
  return rows;
}

export { KNOWN_FACTORS };
