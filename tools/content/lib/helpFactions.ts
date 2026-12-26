// The faction pages of the in-game help (`content/help/u2050/factions/<slug>.md`) and their index (`factions.md`), generated from the faction design
// documents (`docs/skins/2050/<slug>.json`) and the built rules. Nothing here is written by hand: a page follows its design file for the words, and the
// rules for every fact the rules hold. Numbers are tokens (`{{rules:...}}`), so the game reads them from the shipped rules at display time; names, places and
// lists (where a thing is built, what it requires, what upgrades it, what a mode unlocks) are read from the built rules when the page is generated, and the
// committed-files test fails until the page is regenerated. Every token must name an object the build made (a unit or building the design names but the rules
// lack is a problem, not a blank). The three promise checks (`lib/helpChecks.ts`) run here too and add their findings to the problems.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PowerMapEntry } from './abilities';
import { powerLabelOf } from './abilities';
import type { DocStructure, DocUnit, FactionDoc } from './factionDocs';
import { FACTIONS, loadFactionDoc, pascal } from './factionDocs';
import type { NotEncoded } from './helpChecks';
import { allFaults, judge, leaveOut, leftOutProblems, owedProblems, readKnownFaults, readLeftOut, readOwed } from './helpChecks';
import { generalNotes, generalsSection, promotionsSection } from './helpGenerals';
import type { GeneralsFile } from './generals';
import { loadGenerals } from './generals';
import type { RulesFiles } from './rulesFacts';
import { RulesFacts } from './rulesFacts';

export const HELP_DIR = 'content/help/u2050';

export interface HelpFiles { readonly files: Map<string, string>; readonly problems: string[] }

const GENERATED = 'from docs/skins/2050/<slug>.json and the built rules by `npm run content -- build`; edit the design file or the rules, not this page';

/** The rules id of a design entry: `Command Hub` is `u2050.CommandHub` (the same rule `pascal` applies to the shipped packs). */
export function objectId(name: string): string { return `u2050.${pascal(name)}`; }

const list = (names: readonly string[]): string => names.join(', ');
const money = (id: string): string => `{{rules:upgrades/${id}/cost/money|money}}`;

/** A cost token for a unit or building, or null (with a problem) when the rules have no such object. */
function costOf(entry: DocUnit | DocStructure, facts: RulesFacts, where: string, problems: string[]): string | null {
  const id = objectId(entry.name);
  if (!facts.has(id)) { problems.push(`${where}: no object "${id}" in the rules for "${entry.name}"`); return null; }
  const scrapKey = facts.scrapPriceKey(id);
  if (scrapKey !== null) return `{{rules:objects/${id}/components/${scrapKey}/config/scrap}} scrap`;
  return `{{rules:objects/${id}/cost/money|money}}`;
}

/** An entry's heading: its name, and its picture (`{{art:<object id>}}`, drawn beside it) when the rules have the object. */
const heading = (entry: DocUnit | DocStructure, facts: RulesFacts): string => `### ${entry.name}${facts.has(objectId(entry.name)) ? ` {{art:${objectId(entry.name)}}}` : ''}`;

/** The facts of the rules about one unit or building, as the lines a page prints under its facts line (upgrades, kits, research). */
function ruleLines(entry: DocUnit | DocStructure, facts: RulesFacts): string[] {
  const id = objectId(entry.name);
  if (!facts.has(id)) return [];
  const out: string[] = [];
  const priced = (up: string): string => { const u = facts.upgrade(up); return u !== undefined && u.money !== null ? `${facts.label(up)} (${money(up)})` : facts.label(up); };
  const { kits, fitAt } = facts.kitsOf(id);
  if (kits.length > 0) out.push(`**Scrap kits:** ${list(kits.map((k) => `${facts.label(k.upgrade)} ({{rules:objects/${id}/components/scrapKits/config/kits/${k.index}/scrap}} scrap)`))}${fitAt.length > 0 ? `, fitted at ${fitAt.length > 1 ? `${fitAt.slice(0, -1).join(', ')} or ${fitAt[fitAt.length - 1]}` : fitAt[0]}` : ''}`);
  // an upgrade bought nowhere is granted: a promotion card's lasting bonus (`Upgrade_Trait...`) or a general's own; the page names them as such, not as upgrades with a price of nothing
  const all = facts.upgradesAffecting(id);
  const cards = all.filter((u) => u.startsWith('u2050.Upgrade_Trait'));
  const generals = all.filter((u) => u.startsWith('u2050.Upgrade_General'));
  const affecting = all.filter((u) => !cards.includes(u) && !generals.includes(u));
  if (affecting.length > 0) out.push(`**Upgraded by:** ${list(affecting.map(priced))}`);
  if (cards.length > 0) out.push(`**Promotion cards:** ${list(cards.map((u) => facts.label(u)))}`);
  if (generals.length > 0) out.push(`**Changed by general:** ${list(generals.map((u) => facts.label(u)))}`);
  const researches = facts.researchesOf(id);
  if (researches.length > 0) out.push(`**Researches:** ${list(researches.map(priced))}`);
  return out;
}

/** The lines of one unit or building: its facts line (cost, kind, where it is built, what it requires), then its concept, abilities, what the rules say about its upgrades, and matchups. */
function entryLines(entry: DocUnit | DocStructure, cost: string | null, matchup: string | null, facts: RulesFacts, note: string | null = null): string[] {
  const out: string[] = [];
  const id = objectId(entry.name);
  const known = facts.has(id);
  const builders = known ? facts.builtAt(id) : [];
  const builtBy = known && builders.length > 0 && !facts.objects.get(id)!['kinds'].includes('structure') ? 'Built at' : 'Built by';
  const requires = known ? facts.requires(id) : [];
  const parts = [
    cost !== null ? `**Cost** ${cost}` : null,
    `**Kind** ${known ? facts.kindOf(id) : (entry.kind ?? 'Building')}`,
    builders.length > 0 ? `**${builtBy}** ${builders.join(' or ')}` : null,
    requires.length > 0 ? `**Requires** ${requires.join(' and ')}` : null,
    known && facts.kindOf(id) === 'Building' && facts.countsForVictory(id) ? '**Counts for victory**' : null,
  ].filter((x): x is string => x !== null);
  out.push(parts.join(' · '), '');
  if (note !== null) out.push(`*${note}*`, '');
  if (entry.concept) out.push(entry.concept, '');
  if (entry.abilities.length > 0) { for (const a of entry.abilities) out.push(`- ${a}`); out.push(''); }
  for (const line of ruleLines(entry, facts)) out.push(line, '');
  if (matchup !== null) out.push(matchup, '');
  return out;
}

const cap = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

const lower = (s: string): string => (/^[A-Z][a-z]/.test(s) ? `${s.charAt(0).toLowerCase()}${s.slice(1)}` : s);
const stop = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);
/** The first sentence or clause of a concept: up to the first full stop or colon that ends a word. */
const firstSentence = (concept: string): string => (/^(.*?)(?:[.:](?:\s|$))/.exec(concept)?.[1] ?? concept).trim();

/** The text of a mode's list line, in the player's terms: for a unit the mode changes, its ability line tagged with the mode; for a unit it unlocks, its name, the first sentence of its concept and where it is built. The faction's own sentence (when it has one) replaces both. Which units, and where they are built, come from the rules; a unit the rules gate and the design file has no words for is a problem. */
function modeText(mode: string, design: string | undefined, doc: FactionDoc, facts: RulesFacts, factionId: string, problems: string[]): string | null {
  const up = `u2050.Upgrade_Mode${cap(mode)}`;
  const unlocks = facts.modeUnlocks(up, factionId);
  const changes = facts.modeChanges(up, factionId).filter((c) => !unlocks.includes(c));
  const where = `help factions/${doc.faction.slug} ${mode} mode`;
  const entryOf = (id: string): { concept?: string; abilities?: string[] } | undefined => [...doc.units, ...doc.structures, ...doc.support].find((e) => `u2050.${pascal(e.name)}` === id);
  const builtAt = (id: string): string => { const at = facts.builtAt(id); return at.length > 0 ? ` Built at ${at.map((a) => `the ${a}`).join(' or ')}.` : ''; };
  const tag = new RegExp(`^(.+?) \\(${cap(mode)} mode\\): (.+)$`, 'i');
  const parts: string[] = [];
  if (design !== undefined) {
    parts.push(stop(design));
    for (const u of unlocks) { const at = builtAt(u).trim(); if (at !== '') parts.push(at); }
  } else {
    for (const u of unlocks) {
      const concept = entryOf(u)?.concept;
      if (concept === undefined || concept.trim() === '') { problems.push(`${where}: the rules say it unlocks ${facts.label(u)} and the design file has no concept for it`); continue; }
      parts.push(`${facts.label(u)}: ${stop(lower(firstSentence(concept)))}${builtAt(u)}`);
    }
    for (const c of changes) {
      const m = (entryOf(c)?.abilities ?? []).map((a) => tag.exec(a)).find((x) => x !== null);
      if (m === undefined || m === null) { problems.push(`${where}: the rules say it changes ${facts.label(c)} and none of its design ability lines is tagged "(${cap(mode)} mode)"`); continue; }
      parts.push(`${m[1]} on the ${facts.label(c)}: ${stop(m[2]!)}`);
    }
  }
  return parts.length === 0 ? null : parts.join(' ');
}

/** What a power needs and where its button is, as the words in brackets after its name; the cooldown is in the design file's sentence. */
function powerFacts(name: string, facts: RulesFacts): string {
  const id = `u2050.Power_${pascal(name)}`;
  const p = facts.power(id);
  if (p === undefined) return '';
  const parts: string[] = [];
  const cards = p.science === null ? [] : facts.cardsGranting(p.science);
  if (cards.length > 0) {
    // a power a promotion card gives: the rank of the card on each ladder (the Promotions section lists the cards)
    const ranks = [...new Set(cards.map((c) => c.rank))].map((r) => `rank ${r} for ${cards.filter((c) => c.rank === r).map((c) => c.ladder).join(' and ')}`);
    parts.push(`promotion card: ${ranks.join(', ')}`);
  } else if (p.science !== null) parts.push(`${p.rank !== null ? `rank ${p.rank} promotion` : 'promotion'}, purchase points {{rules:sciences/${p.science}/purchaseCost}}`);
  if (p.upgrade !== null) parts.push(`needs ${facts.label(p.upgrade)} (${money(p.upgrade)})`);
  const hosts = p.hosts.filter((h) => !h.startsWith('shortcut:')).map((h) => facts.label(h));
  if (hosts.length > 0) parts.push(`from ${hosts.join(' or ')}`);
  return parts.length === 0 ? '' : ` (${parts.join('; ')})`;
}

/** Where an upgrade is bought and what it costs, as the words in brackets after its name. */
function upgradeFacts(name: string, factionId: string, facts: RulesFacts, fallback: string, where: string, problems: string[]): string {
  const id = `u2050.Upgrade_${pascal(name)}`;
  const u = facts.upgrade(id);
  if (u === undefined) { problems.push(`${where}: no upgrade "${id}" in the rules for "${name}"`); return fallback; }
  if (u.kit) return 'a scrap kit, fitted for scrap';
  const sellers = u.sellers.filter((s) => facts.factionOf(s) === factionId);
  const at = (sellers.length > 0 ? sellers : u.sellers).map((s) => facts.label(s));
  if (at.length === 0) return fallback;
  return `${[...new Set(at)].join(' or ')}${u.money !== null ? `, ${money(id)}` : ''}`;
}

/** One faction's page. */
/** `powerRows` is the faction's `powers` of `assignments.json` (a row's `label` is the name the page shows). */
export function factionPage(doc: FactionDoc, facts: RulesFacts, problems: string[], powerRows: Readonly<Record<string, PowerMapEntry>> = {}, generals: GeneralsFile | null = null): string {
  const f = doc.faction;
  const where = `help factions/${f.slug}`;
  const factionId = `u2050.Faction${pascal(f.name)}`;
  const out: string[] = [
    '---',
    `title: ${f.name}`,
    'group: factions',
    `order: ${f.index}`,
    `generated: ${GENERATED.replace('<slug>', f.slug)}`,
    '---',
    '',
    `# ${f.name}`,
    '',
    f.identity,
    '',
  ];
  if (f.systems && f.systems.length > 0) {
    out.push('## How it plays', '');
    for (const s of f.systems) out.push(`- ${s}`);
    out.push('');
  }
  // the generals and their promotion cards (lib/helpGenerals.ts), generated from generals.json: before the units, so a player meets the choice first
  const notes = generals === null ? new Map<string, string>() : generalNotes(generals, f.slug, doc, where, problems);
  if (generals !== null) out.push(...generalsSection(generals, doc, facts, problems), ...promotionsSection(generals, doc, problems));
  const modes = (['defensive', 'aggressive'] as const).flatMap((m) => { const t = modeText(m, f.modes?.[m], doc, facts, factionId, problems); return t === null ? [] : [`- **${cap(m)}:** ${t}`]; });
  for (const key of Object.keys(f.modes ?? {})) if (key !== 'defensive' && key !== 'aggressive') modes.push(`- **${cap(key)}:** ${f.modes![key]}`);
  if (modes.length > 0) out.push('## Modes', '', ...modes, '');
  if (doc.units.length > 0) {
    out.push('## Units', '');
    for (const u of doc.units) {
      out.push(heading(u, facts), '');
      const cost = costOf(u, facts, `${where} unit "${u.name}"`, problems);
      const matchup = [
        u.strong ? `**Strong against:** ${u.strong}` : null,
        u.weak ? `**Weak against:** ${u.weak}` : null,
        u.counter ? `**Counter:** ${u.counter}` : null,
      ].filter((x): x is string => x !== null);
      out.push(...entryLines(u, cost, matchup.length > 0 ? matchup.join(' · ') : null, facts, notes.get(u.slug) ?? null));
    }
  }
  if (doc.structures.length > 0) {
    out.push('## Buildings', '');
    for (const s of doc.structures) {
      out.push(heading(s, facts), '');
      out.push(...entryLines(s, costOf(s, facts, `${where} building "${s.name}"`, problems), null, facts, notes.get(s.slug) ?? null));
    }
  }
  if (doc.upgrades.length > 0) {
    out.push('## Upgrades', '');
    for (const [name, at, text] of doc.upgrades) out.push(`- **${name}** (${upgradeFacts(name, factionId, facts, at, `${where} upgrade "${name}"`, problems)}): ${text}`);
    out.push('');
  }
  if (doc.powers.length > 0) {
    out.push('## Powers', '');
    for (const [name, text] of doc.powers) out.push(`- **${powerLabelOf(powerRows[name], name)}**${powerFacts(name, facts)}: ${text}`);
    out.push('');
  }
  if (doc.support.length > 0) {
    out.push('## Support', '');
    for (const s of doc.support) out.push(`- **${s.name}** (${s.kind}${s.from ? `, from ${s.from}` : ''}): ${s.role}`);
    out.push('');
  }
  const promotions = Object.entries(doc.promotions);
  if (promotions.length > 0) {
    out.push('## Promotions', '');
    for (const [rank, text] of promotions) out.push(`- **${rank}:** ${text}`);
    out.push('');
  }
  return out.join('\n');
}

/** The index of the faction pages: one link per faction, in the design's order. */
export function factionsIndex(docs: readonly FactionDoc[]): string {
  const lines = [...docs].sort((a, b) => a.faction.index - b.faction.index).map((d) => `- [${d.faction.name}](help:factions/${d.faction.slug}): ${d.faction.identity}`);
  return [
    '---',
    'title: Factions',
    'order: 10',
    `generated: the list comes from docs/skins/2050/*.json by \`npm run content -- build\`; edit the design files, not this page`,
    '---',
    '',
    '# Factions',
    '',
    'Each faction has its own units, buildings, upgrades, powers and support. Its page lists them, with the cost of each unit and building, where it is built and what it needs.',
    '',
    ...lines,
    '',
  ].join('\n');
}

/** The built rules the pages and checks read: the rules files, and the design ability lines no rule delivers. */
export interface HelpRules { readonly files: RulesFiles; readonly notEncodedAbilities: readonly NotEncoded[] }

/** Every faction's page and the index, from the design files and the built rules. A design file that does not load is a problem, and its page is left out. */
export function helpFactionFiles(repo: string, rules: HelpRules): HelpFiles {
  const files = new Map<string, string>();
  const problems: string[] = [];
  const loaded: FactionDoc[] = [];
  const facts = new RulesFacts(rules.files);
  for (const slug of FACTIONS) {
    try { loaded.push(loadFactionDoc(repo, slug)); } catch (e) { problems.push(`help factions/${slug}: ${(e as Error).message}`); }
  }
  const leftOut = readLeftOut(repo);
  const docs = leaveOut(loaded, leftOut);
  problems.push(...leftOutProblems(loaded, leftOut));
  const generals = loadGenerals(repo);
  const assigned = JSON.parse(readFileSync(join(repo, 'tools/content/assignments.json'), 'utf8')) as { factions: Record<string, { powers?: Record<string, PowerMapEntry> }> };
  for (const doc of docs) files.set(`${HELP_DIR}/factions/${doc.faction.slug}.md`, factionPage(doc, facts, problems, assigned.factions[doc.faction.slug]?.powers ?? {}, generals));
  files.set(`${HELP_DIR}/factions.md`, factionsIndex(docs));
  problems.push(...judge(allFaults(docs, facts, rules.notEncodedAbilities), readKnownFaults(repo)), ...owedProblems(docs, readOwed(repo)));
  return { files, problems };
}
