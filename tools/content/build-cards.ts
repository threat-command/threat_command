// The promotion cards of the generals (docs/plans/2050-generals-build.md section 4 and review amendment 1): `cards` and `ladders` of `tools/content/generals.json` become, in the rules pack,
//   - for each ladder (Standard's and each general's) and rank 2 to 5, a purchase set of three buttons, and for each button a wrapper science `u2050.Science_Card_<Ladder>_R<n>_<Card>`
//     (cost 1, the faction science and that rank as prerequisites, the set's two other cards in `excludes`) that grants what the card is:
//       a power card   `grantsSciences` the power's own science (cost 0, bought by nothing: the power's `requiredScience`);
//       a unit card    `grantsSciences` the unit's `Science_Unit_<Entry>` (build-generals.ts), which the unit's `{ science }` prerequisite waits for;
//       a trait card   `grantsUpgrades` a player upgrade `u2050.Upgrade_Trait<Card>` made only of the closed trait vocabulary (`TRAIT_KEYS`): max health and start veterancy as modules the
//                      upgrade triggers (so units already on the map and units built later both change), weapon bonuses as modules plus a game bonus row, build time, price (units only: production refunds the price paid) and the named
//                      factors as `playerEffects`.
//   - the faction's own purchase sets (Standard) and each general's (`FactionDef.generals[].purchaseScienceSets`).
// The same power sits at different ranks in different ladders, which is why a card is a wrapper and not the power's science itself.
import { factionScienceIdOf, scienceIdOf } from './build-abilities';
import { cardScienceIdOf, generalIdOf, selectObjects } from './build-generals';
import type { GeneralsOutput } from './build-generals';
import type { DraftReport } from './build-rules';
import type { ArchetypeLibrary, GameBonus } from './lib/archetypes';
import { pascal } from './lib/factionDocs';
import { GeneralsError, CARD_RANKS, TRAIT_KEYS } from './lib/generals';
import type { CardSpec, GeneralChange, LadderSpec, TraitSelector } from './lib/generals';
import { NS } from './lib/model';
import type { FactionModel } from './lib/model';

type Rec = Record<string, unknown>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** `Standard`, or the general's key in Pascal case: the ladder's name in ids. */
export const ladderNameOf = (l: { general: string | null }): string => (l.general === null ? 'Standard' : pascal(l.general));
/** `u2050.Science_Card_Skyward_R2_Overwatch` */
export const cardWrapperIdOf = (ladder: string, rank: number | string, card: string): string => `${NS}.Science_Card_${ladder}_R${rank}_${pascal(card)}`;
/** `u2050.Cmd_PromoteCard_Skyward_R2_Overwatch` */
export const cardCommandIdOf = (ladder: string, rank: number | string, card: string): string => `${NS}.Cmd_PromoteCard_${ladder}_R${rank}_${pascal(card)}`;
/** `u2050.Upgrade_TraitWideMesh` */
export const traitUpgradeIdOf = (card: string): string => `${NS}.Upgrade_Trait${pascal(card)}`;
/** The set of a ladder's rank: Standard keeps the names the faction's own sets always had (`Set_PromoteArgentLevel1`). */
export const cardSetIdOf = (f: FactionModel, ladder: string, rank: number): string => `${NS}.Set_Promote${pascal(f.label)}${ladder === 'Standard' ? '' : ladder}Level${rank - 1}`;

export interface CardsInput {
  models: readonly FactionModel[];
  lib: ArchetypeLibrary;
  objects: Rec[];
  upgrades: Rec[];
  commandSets: Rec[];
  cmd: (id: string, action: string, extra?: Rec) => string;
  rosterUpgrades: string[];
  labels: Map<string, { label: string; tip: string }>;
  /** The ids of the sciences the abilities step already made (a power's own science is made there when its row says `byCard`). */
  scienceIds: ReadonlySet<string>;
  /** `applyGenerals`' output: the generals' ladders are written into it. */
  generals: GeneralsOutput;
  report: DraftReport;
}

/** One card of one ladder, as built: what the Field Manual lists and the tests count. */
export interface CardRow { faction: string; ladder: string; rank: number; card: string; kind: CardSpec['kind']; text: string; science: string; command: string; grants: string[] }
export interface CardsOutput {
  sciences: Rec[];
  gameBonuses: GameBonus[];
  /** The faction's own (Standard) purchase sets by faction slug, for a faction with ladders; the faction's old sets are replaced. */
  factionSets: Map<string, { rank: number; commandSet: string }[]>;
  table: CardRow[];
}

const comps = (o: Rec): Rec[] => o['components'] as Rec[];
const insertBeforeDie = (o: Rec, c: Rec): void => { const list = comps(o); list.splice(Math.max(0, list.findIndex((x) => x['key'] === 'die')), 0, c); };
const asChange = (s: TraitSelector): GeneralChange => ({ ...s, percent: 0 });

export function applyCards(input: CardsInput): CardsOutput {
  const { models, lib, objects, upgrades, commandSets, cmd, labels } = input;
  const out: CardsOutput = { sciences: [], gameBonuses: [], factionSets: new Map(), table: [] };
  const problems: string[] = [];
  const objectsById = new Map(objects.map((o) => [String(o['id']), o]));
  const traitFaction = new Map<string, string>();
  const traitWrapper = new Map<string, string>();

  for (const f of models) {
    if (f.ladders.length === 0) continue;
    const at = `faction ${f.slug}`;
    if (f.promotionRows.length > 0) problems.push(`${at}: its document still has promotion rows; once generals.json has ladders for it the cards are all in that file`);
    if (!f.ladders.some((l) => l.general === null)) problems.push(`${at}: no Standard ladder ("general": null)`);
    for (const g of f.generals) if (!f.ladders.some((l) => l.general === g.key)) problems.push(`${at}: general ${g.key} has no ladder`);
    const facSci = factionScienceIdOf(f);

    for (const ladder of f.ladders) {
      const lname = ladderNameOf(ladder);
      const where = `${at} ladder ${lname}`;
      const general = ladder.general === null ? null : f.generals.find((g) => g.key === ladder.general);
      if (ladder.general !== null && general === undefined) { problems.push(`${where}: no such general in ${f.slug}`); continue; }
      const used = new Set<string>();
      const unitCards = new Set<string>();
      const sets: { rank: number; commandSet: string }[] = [];
      for (const r of CARD_RANKS) {
        const rank = Number(r);
        const names = ladder.ranks[r]!;
        const ids = names.map((n) => cardWrapperIdOf(lname, rank, n));
        const slots: { slot: number; command: string }[] = [];
        names.forEach((name, n) => {
          const card = f.cards[name];
          if (card === undefined) { problems.push(`${where}: rank ${r} names "${name}", which is not in cards`); return; }
          if (used.has(name)) problems.push(`${where}: "${name}" is on the ladder twice`);
          used.add(name);
          const wrapper = ids[n]!;
          const grants: Rec = {};
          const label = `${where} rank ${r} "${name}"`;
          const text = card.kind === 'power' && general !== null && general !== undefined ? card.textByGeneral?.[general.key] ?? card.text : card.text;
          if (card.kind === 'power') {
            const pm = f.powerMap[card.power];
            let science: string | null = null;
            if (pm !== undefined) {
              if ('defer' in pm || pm.science === null) problems.push(`${label}: the power ${card.power} has no science to grant (it is deferred or needs none)`);
              else if (card.science !== undefined) problems.push(`${label}: the power ${card.power} is in assignments.json; its card names no "science"`);
              else if (!(pm.byCard === true || pm.capstone === true)) problems.push(`${label}: the power ${card.power} is bought as a promotion item of the document (or needs none); a card grants a power whose assignments.json row says "byCard": true`);
              else science = scienceIdOf(pm.science, null);
            } else if (card.science === undefined) problems.push(`${label}: the power ${card.power} is not in assignments.json (a card for a power another slice is building names its "science")`);
            else science = scienceIdOf(card.science, null);
            if (science !== null) {
              grants['grantsSciences'] = [science];
              if (!input.scienceIds.has(science) && !out.sciences.some((s) => s['id'] === science)) out.sciences.push({ id: science, label: card.science ?? card.power, prerequisites: [], purchaseCost: 0, grantable: true, unmapped: [] });
            }
          } else if (card.kind === 'unit') {
            const e = f.bySlug.get(card.unit);
            const add = general?.adds.find((a) => a.slug === card.unit);
            if (general === null || general === undefined) problems.push(`${label}: Standard has no unit card (a unit card belongs to the general that adds the unit)`);
            else if (e === undefined || add === undefined || add.from !== 'card' || add.waitsFor !== undefined) problems.push(`${label}: "${card.unit}" is not an add of general ${general.key} with "from": "card" (and no waitsFor)`);
            else { grants['grantsSciences'] = [cardScienceIdOf(e)]; unitCards.add(card.unit); }
          } else {
            const up = compileTrait(f, name, card, wrapper, label);
            if (up !== null) grants['grantsUpgrades'] = [up];
          }
          const command = cmd(cardCommandIdOf(lname, rank, name), 'purchaseScience', { sciences: [wrapper] });
          labels.set(command, { label: card.label ?? name, tip: text });
          slots.push({ slot: n + 1, command });
          out.sciences.push({ id: wrapper, label: card.label ?? name, prerequisites: [facSci, `${NS}.Science_Rank${rank}`], purchaseCost: 1, grantable: true, excludes: ids.filter((_, m) => m !== n), ...grants, unmapped: [] });
          out.table.push({ faction: f.slug, ladder: lname, rank, card: name, kind: card.kind, text, science: wrapper, command, grants: [...((grants['grantsSciences'] as string[] | undefined) ?? []), ...((grants['grantsUpgrades'] as string[] | undefined) ?? [])] });
        });
        const setId = cardSetIdOf(f, lname, rank);
        commandSets.push({ id: setId, slots, unmapped: [] });
        sets.push({ rank, commandSet: setId });
      }
      if (general !== null && general !== undefined) {
        for (const a of general.adds) if (a.from === 'card' && a.waitsFor === undefined && f.bySlug.has(a.slug) && !unitCards.has(a.slug)) problems.push(`${where}: general ${general.key} adds "${a.slug}" from a card, and no card of its ladder grants it`);
        const own = input.generals.factionGenerals.get(f.id)?.find((x) => x.id === generalIdOf(general.key));
        if (own !== undefined) own.purchaseScienceSets = sets;
      } else out.factionSets.set(f.slug, sets);
    }
  }

  /** Makes the trait's upgrade (once per card name) and returns its id; null when the card is refused. */
  function compileTrait(f: FactionModel, name: string, card: Extract<CardSpec, { kind: 'trait' }>, wrapper: string, label: string): string | null {
    const upId = traitUpgradeIdOf(name);
    const first = traitFaction.get(name);
    if (first !== undefined) {
      if (first !== f.slug) problems.push(`${label}: the trait is another faction's (${first}); a trait card is made for one faction`);
      if (card.effects.startVeterancy !== undefined && traitWrapper.get(name) !== wrapper) problems.push(`${label}: a trait with startVeterancy sits on one ladder only (its units ask for that card's own science)`);
      return upId;
    }
    traitFaction.set(name, f.slug);
    traitWrapper.set(name, wrapper);
    const e = card.effects;
    for (const k of Object.keys(e)) if (!(TRAIT_KEYS as readonly string[]).includes(k)) problems.push(`${label}: unknown trait key "${k}"`);
    const playerEffects: Rec = {};
    const pick = (sel: TraitSelector, w: string): string[] => selectObjects(f, objectsById, asChange(sel), w, problems);
    if (e.cost !== undefined) {
      playerEffects['cost'] = e.cost.map((c, i) => {
        const objects = pick(c, `${label} effects.cost[${i}]`);
        // production refunds the price paid; a structure's cancel (buildAssistant) still refunds the price now
        for (const id of objects) if (((objectsById.get(id)?.['kinds'] as string[] | undefined) ?? []).includes('structure')) problems.push(`${label} effects.cost[${i}]: ${id} is a structure; a trait price change reaches units only (a cancelled structure refunds the current price)`);
        return { objects, percent: c.percent };
      });
    }
    if (e.buildTime !== undefined) playerEffects['buildTime'] = e.buildTime.map((c, i) => ({ objects: pick(c, `${label} effects.buildTime[${i}]`), percent: c.percent }));
    if (e.factors !== undefined) playerEffects['factors'] = { ...e.factors };
    upgrades.push({ id: upId, label: card.label ?? name, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, ...(Object.keys(playerEffects).length === 0 ? {} : { playerEffects }) });
    input.rosterUpgrades.push(upId);
    input.report.entries.push({ id: upId, archetype: 'upgrade', kind: 'upgrade', fromDocs: [], fromArchetype: { trait: name, grantedBy: 'card' } });
    const key = pascal(name);
    (e.health ?? []).forEach((c, i) => {
      for (const id of pick(c, `${label} effects.health[${i}]`)) {
        const o = objectsById.get(id)!;
        const body = comps(o).find((x) => String(x['key']) === 'body');
        const hp = (body?.['config'] as { maxHealth?: number } | undefined)?.maxHealth;
        if (hp === undefined) { problems.push(`${label} effects.health[${i}]: ${id} has no body to add health to`); continue; }
        const t = lib.components['upgrade.maxHealth']!;
        insertBeforeDie(o, { key: `trait.${key}.health.${i}`, type: t.type, config: { ...clone(t.config), triggeredBy: [upId], addMaxHealth: Math.round((hp * c.percent) / 100), changeType: 'preserveRatio' } });
      }
    });
    (e.weaponBonus ?? []).forEach((c, i) => {
      const condition = `trait.${key}.${i}`;
      const t = lib.components['upgrade.weaponBonus']!;
      for (const id of pick(c, `${label} effects.weaponBonus[${i}]`)) {
        insertBeforeDie(objectsById.get(id)!, { key: `trait.${key}.bonus.${i}`, type: t.type, config: { ...clone(t.config), triggeredBy: [upId], condition } });
      }
      out.gameBonuses.push({ condition, field: c.field, percent: 100 + c.percent });
    });
    (e.startVeterancy ?? []).forEach((c, i) => {
      const t = lib.components['onCreate.veterancy']!;
      for (const id of pick(c, `${label} effects.startVeterancy[${i}]`)) insertBeforeDie(objectsById.get(id)!, { key: `trait.${key}.vet.${i}`, type: t.type, config: { ...clone(t.config), startingLevel: c.level, scienceRequired: wrapper } });
    });
    return upId;
  }

  if (problems.length > 0) throw new GeneralsError(`the promotion cards cannot be built:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  return out;
}

/**
 * What the pack validator does not check about cards, over the finished rules: every ladder holds four sets of three card buttons, each card's science is cost 1 with its rank, the faction
 * science and the two rivals in `excludes` (symmetric), and what it grants exists; a trait upgrade carries no price change. `files` is `BuiltRules.files`.
 */
export function cardProblems(files: Record<string, { entries: Rec[] }>): string[] {
  const problems: string[] = [];
  const entries = (kind: string): Rec[] => files[kind]?.entries ?? [];
  const sciences = new Map(entries('sciences').map((s) => [String(s['id']), s]));
  const upgradeIds = new Set(entries('upgrades').map((u) => String(u['id'])));
  const setById = new Map(entries('commandSets').map((s) => [String(s['id']), s]));
  const commandById = new Map(entries('commands').map((c) => [String(c['id']), c]));
  const check = (who: string, sets: { rank: number; commandSet: string }[]): void => {
    // a ladder of the faction's own old sets (no card wrappers: Kiln, Fray, the Null Directive, or a general with no ladder yet) is not this check's
    const wraps = sets.some((s) => ((setById.get(s.commandSet)?.['slots'] as { command: string }[] | undefined) ?? []).some((x) => String((commandById.get(x.command)?.['sciences'] as string[] | undefined)?.[0]).startsWith(`${NS}.Science_Card_`)));
    if (!wraps) return;
    if (sets.map((s) => s.rank).join() !== '2,3,4,5') problems.push(`${who}: its ladder has ranks ${sets.map((s) => s.rank).join(',')}, not 2,3,4,5`);
    for (const s of sets) {
      const slots = (setById.get(s.commandSet)?.['slots'] as { command: string }[] | undefined) ?? [];
      if (slots.length !== 3) { problems.push(`${who}: rank ${s.rank} (${s.commandSet}) holds ${slots.length} cards, not 3`); continue; }
      const ids = slots.map((x) => (commandById.get(x.command)?.['sciences'] as string[] | undefined)?.[0] ?? '?');
      for (const id of ids) {
        const sc = sciences.get(id);
        if (sc === undefined) { problems.push(`${who}: rank ${s.rank} card ${id} is not a science of the rules`); continue; }
        if (sc['purchaseCost'] !== 1) problems.push(`${id}: a card costs 1 point`);
        if (!((sc['prerequisites'] as string[]) ?? []).includes(`${NS}.Science_Rank${s.rank}`)) problems.push(`${id}: a rank ${s.rank} card needs Science_Rank${s.rank}`);
        const rivals = ids.filter((x) => x !== id).sort();
        if (JSON.stringify([...((sc['excludes'] as string[]) ?? [])].sort()) !== JSON.stringify(rivals)) problems.push(`${id}: excludes ${JSON.stringify(sc['excludes'])}, not its two rivals ${JSON.stringify(rivals)}`);
        const grantedSciences = (sc['grantsSciences'] as string[] | undefined) ?? [];
        const grantedUpgrades = (sc['grantsUpgrades'] as string[] | undefined) ?? [];
        if (grantedSciences.length + grantedUpgrades.length === 0) problems.push(`${id}: a card grants nothing`);
        for (const g of grantedSciences) if (!sciences.has(g)) problems.push(`${id}: grantsSciences names ${g}, which is not a science of the rules`);
        for (const g of grantedUpgrades) if (!upgradeIds.has(g)) problems.push(`${id}: grantsUpgrades names ${g}, which is not an upgrade of the rules`);
        for (const g of grantedSciences) if (((sciences.get(g)?.['purchaseCost'] as number | undefined) ?? 0) !== 0 && sc['grantable'] !== true) problems.push(`${id}: it grants ${g}, which a player could also buy`);
      }
    }
  };
  for (const fac of entries('factions')) {
    const generals = (fac['generals'] as { id: string; purchaseScienceSets: { rank: number; commandSet: string }[] }[] | undefined) ?? [];
    if (generals.length === 0) continue;
    check(`${String(fac['id'])} Standard`, fac['purchaseScienceSets'] as { rank: number; commandSet: string }[]);
    for (const g of generals) check(`${String(fac['id'])} ${g.id}`, g.purchaseScienceSets);
  }
  return problems;
}
