// The build-order coverage check (docs/plans/2050-ai-roster-d2.md, "The shape" 1): the build order is data, and this check keeps it complete. A faction's plan must name every unit and structure a
// player can build, every purchasable promotion card and every upgrade a player can buy, or say in the build order why not (`notBuilt`, `notBought`, `notBoughtUpgrades`). Run by `npm run content -- check`; the pure function is tested on fixtures.
import { buildableRosterIds } from '@threat-command/sim';
import type { BuildOrder } from './build-ai';
import { ladderNameOf } from './build-cards';
import { loadBuildOrder, resolveGeneral, skillSetsOf, standardOrder } from './build-ai';
import { generalUpgradeName } from './lib/generals';
import { upgradeIdOf } from './lib/model';
import type { BuiltRules } from './build-rules';
import type { FactionModel } from './lib/model';

type Rec = Readonly<Record<string, unknown>>;

export interface CoverageInput {
  /** The faction's slug (`argent`): names the file in a problem line. */
  faction: string;
  /** `u2050.FactionArgent`. */
  factionId: string;
  order: BuildOrder;
  /** Slug to object id, for every entry of the faction document. */
  idOfSlug: ReadonlyMap<string, string>;
  /** Ids the engine orders itself, not the plan: the faction's builder and harvester (the AI makes them from `sideInfo` and its economy, and a plan never lists them). */
  engineOrdered?: readonly string[];
  /** The `objects` and `sciences` entries of the compiled ruleset. */
  objects: readonly Rec[];
  sciences: readonly Rec[];
  /** The names of the faction document's `upgrades` list (the upgrades the faction sells). */
  docUpgrades: readonly string[];
  /** Upgrade names assignments.json hides from the player (`hidden`) and the skirmish modes' upgrade names (granted in the lobby, never bought): neither can be bought, so neither is covered. */
  unbuyableUpgrades?: readonly string[];
  /** The `upgrades` entries of the compiled ruleset. */
  upgrades: readonly Rec[];
  /**
   * The general whose plan this is (2050): its player upgrade, its promotion ladder (`Standard`, `Skyward`: the middle of `Card_<Ladder>_R2_<Card>`) and every general upgrade of the faction. Absent: Standard, the faction with no general,
   * which the faction's other generals' units and cards are not part of. The check is then on what this general's player can build and buy.
   */
  general?: { key: string; upgrade: string; ladder: string; factionUpgrades: readonly string[] };
  /** The faction's general upgrades (a Standard plan is checked against what a player owning none of them can build). Read when `general` is absent. */
  generalUpgrades?: readonly string[];
}

/** The ladder a card science belongs to (`Card_Skyward_R2_Overwatch` is Skyward's), or null for a science that is no card. */
export const cardLadderOf = (science: string): string | null => /^Card_([A-Za-z]+)_R\d_/.exec(science)?.[1] ?? null;

/**
 * Whether a player of the general (or of none: `upgrade` null) may build the object: the object's `upgrade` prerequisites that name a general upgrade are all this general's, and no `withoutUpgrade` names it.
 * Returns the reason when not. Modes and other upgrades are not the general's business and are never a reason.
 */
export function generalRefusal(prerequisites: readonly Rec[], upgrade: string | null, generalUpgrades: readonly string[]): string | null {
  for (const p of prerequisites) {
    const need = p['upgrade'];
    if (typeof need === 'string' && generalUpgrades.includes(need) && need !== upgrade) return `it needs the general ${need.replace(/^u2050\.Upgrade_General/, '')}`;
    const without = p['withoutUpgrade'];
    if (typeof without === 'string' && upgrade !== null && without === upgrade) return `the general ${without.replace(/^u2050\.Upgrade_General/, '')} gives it up`;
  }
  return null;
}

/** Every slug the build order asks for: build list, steps, defences, team units and walls. */
export function slugsNamedBy(order: BuildOrder): Set<string> {
  const named = new Set<string>();
  for (const b of order.buildList) named.add(b.slug);
  for (const s of order.steps) named.add(s.slug);
  for (const d of Array.isArray(order.defense) ? order.defense : [order.defense]) named.add(d.slug);
  for (const t of order.teams) for (const u of t.units) named.add(u.slug);
  for (const w of order.walls ?? []) named.add(w.slug);
  return named;
}

/** The purchasable sciences (promotion cards) of one faction: a price above 0 and the faction's root science among the prerequisites. With `ladder`, only the cards of that ladder (and no other card: a general's player cannot buy a rival ladder's). */
export function purchasableSciencesOf(sciences: readonly Rec[], factionId: string, ladder?: string): string[] {
  const root = `u2050.Science_${factionId.replace(/^u2050\.Faction/, '')}`;
  return sciences.filter((s) => Number(s['purchaseCost']) > 0 && ((s['prerequisites'] as string[] | undefined) ?? []).includes(root)).map((s) => String(s['id']).replace(/^u2050\.Science_/, '')).filter((id) => ladder === undefined || (cardLadderOf(id) ?? ladder) === ladder).sort();
}

/** What a player of the faction can buy: the upgrades the faction document sells, minus those hidden or granted as a mode, that the compiled ruleset defines (a player upgrade, or an object upgrade such as a scrap kit). */
export function purchasableUpgradesOf(docUpgrades: readonly string[], unbuyable: readonly string[], upgrades: readonly Rec[]): string[] {
  const defined = new Set(upgrades.filter((u) => u['type'] === 'player' || u['type'] === 'object').map((u) => String(u['id'])));
  return docUpgrades.filter((name) => !unbuyable.includes(name) && defined.has(upgradeIdOf(name))).sort();
}

/** The upgrades the build order buys: its `upgrades` list and the scrap kits of `kits` (each is fitted to a vehicle by the kits pass). */
export function upgradesBoughtBy(order: BuildOrder): Set<string> {
  const bought = new Set<string>();
  for (const u of order.upgrades ?? []) bought.add(u.name);
  for (const d of order.kits?.defaults ?? []) for (const k of d.kits) bought.add(k);
  for (const a of order.kits?.answers ?? []) bought.add(a.kit);
  return bought;
}

/** The failure lines for one faction's build order; empty when it is complete. */
export function coverageProblemsOf(inp: CoverageInput): string[] {
  const out: string[] = [];
  const who = inp.general === undefined ? 'Standard' : `general ${inp.general.key}`;
  const where = inp.general === undefined ? `${inp.faction} build order` : `${inp.faction} build order, general ${inp.general.key}`;
  const named = slugsNamedBy(inp.order);
  const slugOfId = new Map([...inp.idOfSlug].map(([slug, id]) => [id, slug]));
  const engine = new Set(inp.engineOrdered ?? []);
  // what this player can build: the roster less what a general's upgrade takes away or only another general's player owns (`generalRefusal`)
  const generalUpgrades = inp.general?.factionUpgrades ?? inp.generalUpgrades ?? [];
  const prereqsOf = new Map(inp.objects.map((o) => [String(o['id']), ((o['prerequisites'] as Rec[] | undefined) ?? [])]));
  const refusalOf = (id: string): string | null => generalRefusal(prereqsOf.get(id) ?? [], inp.general?.upgrade ?? null, generalUpgrades);
  const buildable = new Set(buildableRosterIds(inp.objects, inp.factionId).filter((id) => !engine.has(id) && refusalOf(id) === null));
  const buildableSlugs = new Set([...buildable].map((id) => slugOfId.get(id) ?? id));
  // a plan must not ask for what its player cannot build (the team would wait for ever and hold its slot)
  for (const slug of [...named].sort()) {
    const id = inp.idOfSlug.get(slug);
    const why = id === undefined ? null : refusalOf(id);
    if (why !== null) out.push(`${where}: "${slug}" is named in the build order, but ${who} cannot build it (${why})`);
  }
  const notBuilt = inp.order.notBuilt ?? [];
  const seen = new Set<string>();
  for (const n of notBuilt) {
    if (seen.has(n.slug)) out.push(`${where}: notBuilt lists "${n.slug}" twice`);
    seen.add(n.slug);
    if (typeof n.reason !== 'string' || n.reason.trim() === '') out.push(`${where}: notBuilt "${n.slug}" has no reason`);
    if (!inp.idOfSlug.has(n.slug)) out.push(`${where}: notBuilt names "${n.slug}", which is not an entry of the faction document`);
    else if (!buildableSlugs.has(n.slug)) out.push(`${where}: notBuilt names "${n.slug}", which is not buildable (nothing to cover)`);
    if (named.has(n.slug)) out.push(`${where}: "${n.slug}" is named in the build order and also listed in notBuilt`);
  }
  for (const slug of [...buildableSlugs].sort()) {
    if (!named.has(slug) && !seen.has(slug)) out.push(`${where}: "${slug}" is buildable but named nowhere in the build order (buildList, steps, defense, teams, walls) and not in notBuilt`);
  }

  const bought = new Set(skillSetsOf(inp.order.sciences).flat());
  const purchasable = purchasableSciencesOf(inp.sciences, inp.factionId, inp.general?.ladder ?? 'Standard');
  // a card of another ladder is not on this player's ladder (`canPurchaseScience` refuses it): a draw of it would buy nothing
  for (const c of [...bought].sort()) {
    const ladder = cardLadderOf(c);
    if (ladder !== null && ladder !== (inp.general?.ladder ?? 'Standard')) out.push(`${where}: the sciences sets name "${c}", a card of the ${ladder} ladder, which ${who} cannot buy`);
  }
  const notBought = inp.order.notBought ?? [];
  const seenSci = new Set<string>();
  for (const n of notBought) {
    if (seenSci.has(n.science)) out.push(`${where}: notBought lists "${n.science}" twice`);
    seenSci.add(n.science);
    if (typeof n.reason !== 'string' || n.reason.trim() === '') out.push(`${where}: notBought "${n.science}" has no reason`);
    if (!purchasable.includes(n.science)) out.push(`${where}: notBought names "${n.science}", which is not a purchasable science of ${who}`);
    if (bought.has(n.science)) out.push(`${where}: science "${n.science}" is in a sciences set and also listed in notBought`);
  }
  for (const s of purchasable) {
    if (!bought.has(s) && !seenSci.has(s)) out.push(`${where}: science "${s}" is purchasable but in none of the sciences sets and not in notBought`);
  }

  const boughtUp = upgradesBoughtBy(inp.order);
  const buyable = purchasableUpgradesOf(inp.docUpgrades, inp.unbuyableUpgrades ?? [], inp.upgrades);
  const notBoughtUp = inp.order.notBoughtUpgrades ?? [];
  const seenUp = new Set<string>();
  for (const n of notBoughtUp) {
    if (seenUp.has(n.upgrade)) out.push(`${where}: notBoughtUpgrades lists "${n.upgrade}" twice`);
    seenUp.add(n.upgrade);
    if (typeof n.reason !== 'string' || n.reason.trim() === '') out.push(`${where}: notBoughtUpgrades "${n.upgrade}" has no reason`);
    if (!buyable.includes(n.upgrade)) out.push(`${where}: notBoughtUpgrades names "${n.upgrade}", which is not an upgrade a player of the faction can buy`);
    if (boughtUp.has(n.upgrade)) out.push(`${where}: upgrade "${n.upgrade}" is bought by the build order and also listed in notBoughtUpgrades`);
  }
  for (const u of buyable) {
    if (!boughtUp.has(u) && !seenUp.has(u)) out.push(`${where}: upgrade "${u}" can be bought but the build order buys it nowhere (upgrades, kits) and it is not in notBoughtUpgrades`);
  }
  return out;
}

/**
 * The check over the factions that have a build order file: `npm run content -- check` and `build` fail on any line. It runs once for Standard and once for each general of the faction (docs/plans/2050-ai-roster-d2.md: "the coverage
 * check runs once per general"): the build order's own lists are Standard's, and each general's overlay (`resolveGeneral`) is checked as that general's player would play it. Every general of the faction needs an overlay, and an overlay needs a general.
 */
/** `orderOf`: where a faction's build order comes from (the committed file; a test hands in an edited copy). */
export function buildOrderCoverageProblems(repo: string, models: readonly FactionModel[], built: BuiltRules, factions: readonly string[], orderOf: (repo: string, faction: string) => BuildOrder = loadBuildOrder): string[] {
  const objects = built.files['objects']?.entries ?? [];
  const sciences = built.files['sciences']?.entries ?? [];
  const upgrades = built.files['upgrades']?.entries ?? [];
  const out: string[] = [];
  for (const m of models.filter((x) => factions.includes(x.slug))) {
    const file = orderOf(repo, m.slug);
    const generalUpgrades = m.generals.map((g) => upgradeIdOf(generalUpgradeName(g.key)));
    const base: Omit<CoverageInput, 'order' | 'general'> = {
      faction: m.slug, factionId: m.id, idOfSlug: new Map([...m.bySlug].map(([slug, e]) => [slug, e.id])),
      engineOrdered: [m.builder, ...(m.harvester === null ? [] : [m.harvester])], objects, sciences,
      docUpgrades: m.doc.upgrades.map((u) => u[0]), unbuyableUpgrades: [...Object.keys(m.hidden), ...m.modes.map((x) => x.name)], upgrades, generalUpgrades,
    };
    out.push(...coverageProblemsOf({ ...base, order: standardOrder(file) }));
    for (const key of Object.keys(file.generals ?? {})) if (!m.generals.some((g) => g.key === key)) out.push(`${m.slug} build order: "generals" has "${key}", which is not a general of the faction (tools/content/generals.json)`);
    for (const g of m.generals) {
      if (file.generals?.[g.key] === undefined) { out.push(`${m.slug} build order: the general "${g.key}" has no entry in "generals" (its computer player would play Standard's plan with a general it cannot use)`); continue; }
      out.push(...coverageProblemsOf({ ...base, order: resolveGeneral(file, g.key), general: { key: g.key, upgrade: upgradeIdOf(generalUpgradeName(g.key)), ladder: ladderNameOf({ general: g.key }), factionUpgrades: generalUpgrades } }));
    }
  }
  return out;
}
