// The generals and promotions of a faction's Field Manual page, and the one-line notes on the entries a general adds or gives up. Generated from `tools/content/generals.json` and the built rules,
// apart from the faction page's own generator (`helpFactions.ts` only calls these functions). A number is a rules token wherever the rules hold it: a general's price and build-time changes
// and its factors are read from its player upgrade (`upgrades/u2050.Upgrade_General<Key>/playerEffects/...`, formats `change` and `factor`). Two kinds of number stay as authored in
// generals.json because the rules hold them only as per-unit sums: a health change (each unit's `addMaxHealth`) and the figures inside a promotion card's one-line text, which the page reuses word for word.
import type { DocStructure, DocSupport, DocUnit, FactionDoc } from './factionDocs';
import { pascal } from './factionDocs';
import type { CardSpec, GeneralChange, GeneralSpec, GeneralsFile, LadderSpec } from './generals';
import { CARD_RANKS } from './generals';
import type { RulesFacts } from './rulesFacts';

type Entry = DocUnit | DocStructure | DocSupport;

/** The rules id of a general's player upgrade (`u2050.Upgrade_GeneralSkyward`). */
export const generalUpgradeId = (key: string): string => `u2050.Upgrade_General${pascal(key)}`;

const STANDARD = 'Standard';

/** The general-only and given-up notes the page puts under an entry's facts line: one short line each, by the entry's design slug. */
export function generalNotes(file: GeneralsFile, factionSlug: string, doc: FactionDoc, where: string, problems: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const generals = file.generals.filter((g) => g.faction === factionSlug);
  const slugs = new Set([...doc.units, ...doc.structures, ...doc.support].map((e) => e.slug));
  const parts = new Map<string, string[]>();
  const add = (slug: string, text: string): void => { parts.set(slug, [...(parts.get(slug) ?? []), text]); };
  for (const g of generals) {
    for (const a of g.adds) {
      if (!slugs.has(a.slug)) continue; // an entry the design file does not hold yet (`waitsFor`) has no page entry to mark
      const rank = a.from === 'card' ? rankOfUnitCard(file, g, a.slug) : null;
      const noLadders = !(file.ladders ?? []).some((l) => l.faction === factionSlug); // the faction's cards are not written yet (Kiln until K13): its card units have no rank to name
      if (a.from === 'card' && rank === null && !noLadders) problems.push(`${where}: ${g.label} adds "${a.slug}" from a card, but no card of its ladder unlocks it`);
      add(a.slug, `${g.label} only: ${a.from === 'start' ? 'available from the start' : `unlocked by ${rank === null ? 'a promotion card' : `a rank ${rank} promotion card`}`}`);
    }
  }
  for (const [slug, texts] of parts) out.set(slug, `${texts.join('; ')}.`);
  const gone = new Map<string, string[]>();
  for (const g of generals) for (const slug of g.removes) if (slugs.has(slug)) gone.set(slug, [...(gone.get(slug) ?? []), g.label]);
  for (const [slug, who] of gone) out.set(slug, `Not fielded by ${orList(who)}.`);
  return out;
}

const orList = (xs: readonly string[]): string => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);
const andList = (xs: readonly string[]): string => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function ladderOf(file: GeneralsFile, factionSlug: string, general: string | null): LadderSpec | undefined {
  return (file.ladders ?? []).find((l) => l.faction === factionSlug && l.general === general);
}

/** The rank whose card of this general's ladder unlocks the unit, or null. */
function rankOfUnitCard(file: GeneralsFile, g: GeneralSpec, slug: string): string | null {
  const ladder = ladderOf(file, g.faction, g.key);
  for (const rank of CARD_RANKS) for (const name of ladder?.ranks[rank] ?? []) { const c = file.cards?.[name]; if (c?.kind === 'unit' && c.unit === slug) return rank; }
  return null;
}

const KIND_WORDS: Readonly<Record<string, string>> = {
  aircraft: 'aircraft', vehicle: 'vehicles', infantry: 'infantry', drone: 'drones', structure: 'structures', fsBaseDefense: 'base defences', defensiveWall: 'walls', canAttack: 'armed units', largeFrame: 'large units',
};

/** The words for the units a change reaches: its kinds, then the named entries (the kinds `vehicle` without `aircraft` are "ground vehicles"). Plural names after kinds, as is when alone. */
function whoOf(c: Pick<GeneralChange, 'kinds' | 'notKinds' | 'objects'>, doc: FactionDoc, where: string, problems: string[]): string {
  const names = (c.objects ?? []).map((slug) => [...doc.units, ...doc.structures, ...doc.support].find((e: Entry) => e.slug === slug)?.name ?? slug);
  const kinds = (c.kinds ?? []).map((k) => {
    if (KIND_WORDS[k] === undefined) { problems.push(`${where}: no words for the kind "${k}" in a general's change (add it to KIND_WORDS in tools/content/lib/helpGenerals.ts)`); return k; }
    return k === 'vehicle' && (c.notKinds ?? []).includes('aircraft') ? 'ground vehicles' : KIND_WORDS[k]!;
  });
  return andList([...kinds, ...names.map((n) => (kinds.length > 0 ? `${n}s` : n))]);
}

const upper = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
const signed = (n: number): string => `${n > 0 ? '+' : ''}${n}%`;

const FACTOR_WORDS: Readonly<Record<string, string>> = {
  'air.rearm': 'Aircraft rearm speed', 'mesh.reach': 'Mesh reach', 'mesh.bonus': 'Mesh range bonus', 'drone.replace': 'Drone replacement time',
  'upkeep.small': 'Small units draw', 'upkeep.large': 'Large units draw', 'tap.take': 'Taps take', 'blackout.duration': 'The Blackout lasts',
  'heat.cap': 'Heat cap', 'heat.bonus': 'Damage bonus of hot units', 'fire.duration': 'Burning ground lasts', 'fire.radius': 'Fire field radius',
};

/** Factors that read better as a sentence than as a percentage: the sentence is built from the authored value, which the build has already checked against the rules. */
const FACTOR_TEXT: Readonly<Record<string, (v: number) => string>> = {
  'heat.armour': (v) => `Hot vehicles take up to ${Math.round(20 * v)}% less damage, the more the hotter they run`,
  'heat.start': (v) => `Soldiers leave production at ${Math.round(100 * v)}% of their heat cap`,
  'fire.friendlyHeat': () => 'Kiln units in Kiln fire gain heat instead of taking damage',
  'heat.splash': () => 'Hot Kiln units no longer burn each other',
};

/** The lines of what a general changes about the faction, with the rules' numbers as tokens (a health change as authored). */
function tiltLines(g: GeneralSpec, doc: FactionDoc, facts: RulesFacts, where: string, problems: string[]): string[] {
  const out: string[] = [];
  const up = generalUpgradeId(g.key);
  const effects = (facts.upgrades.get(up)?.['playerEffects'] ?? {}) as Record<string, unknown>;
  if (!facts.upgrades.has(up)) problems.push(`${where}: the rules have no upgrade "${up}" for the general`);
  const t = g.tilt ?? {};
  for (const c of t.health ?? []) out.push(`${upper(whoOf(c, doc, where, problems))}: health ${signed(c.percent)}`);
  for (const c of t.speed ?? []) out.push(`${upper(whoOf(c, doc, where, problems))}: speed ${signed(c.percent)}`);
  for (const [field, word] of [['cost', 'price'], ['buildTime', 'build time']] as const) {
    (t[field] ?? []).forEach((c, i) => {
      const rule = (effects[field] as { percent?: number }[] | undefined)?.[i];
      if (rule?.percent !== c.percent) { problems.push(`${where}: the rules' ${field} change ${i} of ${up} is not the ${c.percent}% generals.json says`); return; }
      out.push(`${upper(whoOf(c, doc, where, problems))}: ${word} {{rules:upgrades/${up}/playerEffects/${field}/${i}/percent|change}}`);
    });
  }
  for (const [name, factor] of Object.entries(t.factors ?? {})) {
    const rule = (effects['factors'] as Record<string, number> | undefined)?.[name];
    if (rule !== factor) { problems.push(`${where}: the rules' factor ${name} of ${up} is not the ${factor} generals.json says`); continue; }
    const sentence = FACTOR_TEXT[name];
    out.push(sentence !== undefined ? sentence(factor) : `${FACTOR_WORDS[name] ?? name} {{rules:upgrades/${up}/playerEffects/factors/${name}|factor}}`);
  }
  for (const [slug, quantity] of Object.entries(t.quantity ?? {})) out.push(`${[...doc.units, ...doc.structures].find((e) => e.slug === slug)?.name ?? slug} are built ${quantity} at a time`);
  for (const [slug, lines] of Object.entries(g.grants?.abilities ?? {})) {
    const name = [...doc.units, ...doc.structures, ...doc.support].find((e: Entry) => e.slug === slug)?.name ?? slug;
    for (const line of Object.keys(lines)) out.push(`${name} gets ${line.replace(/ \([^)]*general\)/, '')}`);
  }
  return out;
}

const nameOf = (doc: FactionDoc, slug: string): string => [...doc.units, ...doc.structures, ...doc.support].find((e: Entry) => e.slug === slug)?.name ?? slug;

/** The `## Generals` section: what a general is, then one block per choice (Standard first): tagline, what it starts with, what its promotion cards add, what it gives up, and its tilt. */
export function generalsSection(file: GeneralsFile, doc: FactionDoc, facts: RulesFacts, problems: string[]): string[] {
  const generals = file.generals.filter((g) => g.faction === doc.faction.slug);
  if (generals.length === 0) return [];
  const slugs = new Set([...doc.units, ...doc.structures, ...doc.support].map((e) => e.slug));
  const out: string[] = [
    '## Generals', '',
    `Before a match you pick a general for ${doc.faction.name}, or stay with Standard. The general decides which units you can build, gives your whole army a lean toward one way of fighting, and has its own set of promotion cards (see Promotions below). Your opponents see which general you picked, and it cannot change during the match. A computer player set to Random draws one of the generals when the game starts and keeps it hidden. [Ranks and powers](help:ranks) explains how you earn promotions.`, '',
  ];
  out.push('**Standard**', '', 'No general. The plain faction and the best choice for a first game.', '');
  out.push('**Starts with** the whole roster, and none of the units only a general adds · **Gives up** nothing · **Tilt** none', '');
  for (const g of generals) {
    const where = `help factions/${doc.faction.slug} general ${g.key}`;
    out.push(`**${g.label}**`, '', g.tagline, '');
    const start = g.adds.filter((a) => a.from === 'start' && slugs.has(a.slug)).map((a) => nameOf(doc, a.slug));
    const card = g.adds.filter((a) => a.from === 'card' && slugs.has(a.slug)).map((a) => `${nameOf(doc, a.slug)} (${rankOfUnitCard(file, g, a.slug) === null ? 'a promotion card' : `rank ${rankOfUnitCard(file, g, a.slug)} card`})`);
    const factsLine = [
      `**Starts with** ${start.length > 0 ? andList(start) : 'no new unit'}`,
      card.length > 0 ? `**Promotion cards add** ${andList(card)}` : null,
      `**Gives up** ${g.removes.length > 0 ? andList(g.removes.map((s) => nameOf(doc, s))) : 'nothing'}`,
    ].filter((x): x is string => x !== null);
    out.push(factsLine.join(' · '), '');
    const tilt = tiltLines(g, doc, facts, where, problems);
    if (tilt.length > 0) { out.push('How it leans:', ''); for (const l of tilt) out.push(`- ${l}`); out.push(''); }
  }
  return out;
}

/** The `## Promotions` section: for each ladder, ranks 2 to 5 and the three cards of each rank, with the card's own one-line text. One card is kept per rank. */
export function promotionsSection(file: GeneralsFile, doc: FactionDoc, problems: string[]): string[] {
  const ladders = file.generals.some((g) => g.faction === doc.faction.slug) ? [null, ...file.generals.filter((g) => g.faction === doc.faction.slug).map((g) => g.key)] : [];
  if (ladders.length === 0) return [];
  // a faction whose generals have no ladders yet (Kiln until its card slice, K13) keeps the page without a promotions section
  if (!(file.ladders ?? []).some((l) => l.faction === doc.faction.slug)) return [];
  const out: string[] = [
    '## Promotions', '',
    `Each rank from the second to the fifth gives you one promotion point, and a card costs it. At every rank you are offered three cards and keep **one**: the other two are gone for the match, so pick for the army you are building. The cards depend on your general. A card is a power, a unit or a lasting bonus for your whole army. [Ranks and powers](help:ranks) has the rank thresholds and how the cards are picked.`, '',
  ];
  for (const key of ladders) {
    const label = key === null ? STANDARD : file.generals.find((g) => g.key === key)!.label;
    const ladder = ladderOf(file, doc.faction.slug, key);
    if (ladder === undefined) { problems.push(`help factions/${doc.faction.slug}: no promotion ladder for ${label}`); continue; }
    out.push(`**${label} promotions**`, '');
    for (const rank of CARD_RANKS) {
      const names = ladder.ranks[rank] ?? [];
      out.push(`**Rank ${rank}: keep one of three**`, '');
      for (const n of names) {
        const card: CardSpec | undefined = file.cards?.[n];
        if (card === undefined) { problems.push(`help factions/${doc.faction.slug} ${label} rank ${rank}: no card "${n}"`); continue; }
        out.push(`- **${card.label ?? n}**: ${card.kind === 'power' && key !== null ? card.textByGeneral?.[key] ?? card.text : card.text}`);
      }
      out.push('');
    }
  }
  return out;
}
