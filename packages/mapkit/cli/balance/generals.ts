// The generals of the 2050 game as the balance harness plays them (docs/plans/2050-generals-build.md section 5, "Harness"). A faction with generals (Argent) takes a general and no mode; the
// general is the player upgrade the lobby's table names (`content/games/2050.json` `setup.generals`, the very table the page sends the sim as `generalUpgrades`), owned from tick 0, and
// Standard is no entry. This file reads that table with the page's own manifest reader, so the harness cannot disagree with the lobby about which generals exist or what each grants.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { contentSetOf, generalUpgradeTable } from '../../../client/src/content/contentSet';
import type { GeneralEntry } from '../../../client/src/content/contentSet';
import { U2050_FACTIONS, U2050_FACTION_NAMES } from '../u2050Host';
import type { U2050FactionName } from '../u2050Host';

/** What a slot without a general plays: Standard, the faction as it is. It is the absence of an upgrade, so it never appears in a spec or a match id. */
export const STANDARD = 'standard';

let cache: readonly GeneralEntry[] | null = null;
/** The game's generals, read once from the committed manifest. */
export function generalEntries(): readonly GeneralEntry[] {
  if (cache === null) cache = contentSetOf(JSON.parse(readFileSync(fileURLToPath(new URL('../../../../content/games/2050.json', import.meta.url)), 'utf8'))).generals;
  return cache;
}

/** The generals of a faction (empty: the faction has none and takes a mode instead). */
export const generalsOf = (faction: U2050FactionName, entries: readonly GeneralEntry[] = generalEntries()): GeneralEntry[] => entries.filter((g) => g.faction === U2050_FACTIONS[faction]);
export const hasGenerals = (faction: U2050FactionName, entries: readonly GeneralEntry[] = generalEntries()): boolean => generalsOf(faction, entries).length > 0;

/** Factions that have generals, each with its keys: the text an error names so the person can fix the command. */
export const validGeneralsText = (entries: readonly GeneralEntry[] = generalEntries()): string => {
  const parts = U2050_FACTION_NAMES.filter((f) => hasGenerals(f, entries)).map((f) => `${f}: ${STANDARD}, ${generalsOf(f, entries).map((g) => g.key).join(', ')}`);
  return parts.length === 0 ? 'no faction has generals' : parts.join('; ');
};

/** One run's generals: the key each faction that has generals plays in it (absent: Standard). `--generals all` is several of these. */
export type GeneralSet = Partial<Record<U2050FactionName, string>>;

/**
 * The `--generals` text as the sets of matches it names. `all` is Standard, then each general of each faction that has generals as its own set (the other factions Standard); a list of
 * `Faction=key` (or `Faction:key`) is one set. An unknown faction or key, a faction without generals, or the same faction twice is an error that names what is valid.
 */
export function parseGeneralSets(text: string, entries: readonly GeneralEntry[] = generalEntries()): GeneralSet[] {
  const t = text.trim();
  if (t === 'all') {
    const sets: GeneralSet[] = [{}];
    for (const f of U2050_FACTION_NAMES) for (const g of generalsOf(f, entries)) sets.push({ [f]: g.key });
    return sets;
  }
  const fail = (why: string): never => { throw new Error(`--generals ${why} (generals: ${validGeneralsText(entries)}; or all)`); };
  const set: GeneralSet = {};
  for (const e of t.split(',').map((s) => s.trim()).filter((s) => s !== '')) {
    const [fText, key, ...rest] = e.split(/[=:]/);
    const faction = U2050_FACTION_NAMES.find((f) => f.toLowerCase() === (fText ?? '').trim().toLowerCase());
    if (fText === undefined || key === undefined || rest.length > 0) return fail(`entry "${e}" is not Faction=key`);
    if (faction === undefined) return fail(`entry "${e}": "${fText}" is not a faction (${U2050_FACTION_NAMES.join(', ')})`);
    if (!hasGenerals(faction, entries)) return fail(`entry "${e}": ${faction} has no generals (it takes a mode: --modes)`);
    const k = key.trim().toLowerCase();
    if (k !== STANDARD && !generalsOf(faction, entries).some((g) => g.key === k)) return fail(`entry "${e}": "${key}" is not a general of ${faction}`);
    if (set[faction] !== undefined) return fail(`names ${faction} twice (use all to play every general)`);
    set[faction] = k;
  }
  if (Object.keys(set).length === 0) return fail('wants Faction=key entries or all');
  return [set];
}

/** A mixed mirror: the two sides of one faction play different generals (`Argent=skyward:standard`: the first-listed side plays Skyward, the second Standard), from both starts unless `--starts as-listed`. */
export interface VersusSet { faction: U2050FactionName; first: string; second: string }

/**
 * The `--versus` text (`Argent=skyward:standard,Argent=hardlight:netrunner`) as mixed mirrors, and the positional form a match's printed command uses (`1:Argent=skyward,2:Argent=standard`,
 * see `generalsArgOf`). Both keys are a general of the faction or `standard`; two equal keys are not a mixed mirror (that is `--generals Argent=key`), and an unknown key is an error that names the valid ones.
 */
export function parseVersus(text: string, entries: readonly GeneralEntry[] = generalEntries()): VersusSet[] {
  const fail = (why: string): never => { throw new Error(`--versus ${why} (generals: ${validGeneralsText(entries)})`); };
  const factionOf = (e: string, fText: string | undefined): U2050FactionName => {
    const faction = U2050_FACTION_NAMES.find((f) => f.toLowerCase() === (fText ?? '').trim().toLowerCase());
    if (faction === undefined) return fail(`entry "${e}": "${fText}" is not a faction (${U2050_FACTION_NAMES.join(', ')})`);
    if (!hasGenerals(faction, entries)) return fail(`entry "${e}": ${faction} has no generals (it takes a mode: --modes)`);
    return faction;
  };
  const keyOf = (e: string, faction: U2050FactionName, key: string | undefined): string => {
    const k = (key ?? '').trim().toLowerCase();
    if (k !== STANDARD && !generalsOf(faction, entries).some((g) => g.key === k)) return fail(`entry "${e}": "${key}" is not a general of ${faction}`);
    return k;
  };
  const parts = text.split(',').map((s) => s.trim()).filter((s) => s !== '');
  if (parts.length === 0) return fail('wants Faction=first:second entries');
  if (parts.every((e) => /^[12]:/.test(e))) {
    // positional: both starts of one faction
    const [a, b, ...rest] = parts;
    const one = /^1:([^=:]+)=([^=:]+)$/.exec(a ?? '');
    const two = /^2:([^=:]+)=([^=:]+)$/.exec(b ?? '');
    if (one === null || two === null || rest.length > 0) return fail(`entries "${parts.join(',')}" are not 1:Faction=key,2:Faction=key`);
    const faction = factionOf(a as string, one[1]);
    if (factionOf(b as string, two[1]) !== faction) return fail(`entries "${parts.join(',')}" name two factions`);
    const first = keyOf(a as string, faction, one[2]);
    const second = keyOf(b as string, faction, two[2]);
    if (first === second) return fail(`entries "${parts.join(',')}" give both sides ${first} (--generals ${faction}=${first} does that)`);
    return [{ faction, first, second }];
  }
  return parts.map((e) => {
    const m = /^([^=:]+)=([^=:]+):([^=:]+)$/.exec(e);
    if (m === null) return fail(`entry "${e}" is not Faction=first:second`);
    const faction = factionOf(e, m[1]);
    const first = keyOf(e, faction, m[2]);
    const second = keyOf(e, faction, m[3]);
    if (first === second) return fail(`entry "${e}" gives both sides ${first} (--generals ${faction}=${first} does that)`);
    return { faction, first, second };
  });
}

/** The general a side plays in a match, as a spec records it: '' for no general or Standard. */
export const generalKeyOf = (spec: { generals?: readonly string[] }, i: 0 | 1): string => {
  const g = spec.generals?.[i] ?? '';
  return g === STANDARD ? '' : g;
};

/** The upgrade a general grants at tick 0: what the lobby's table names, as the sim host's `modeGrant` looks it up. An unknown key is an error, never Standard. */
export function generalUpgradeOf(faction: U2050FactionName, key: string, entries: readonly GeneralEntry[] = generalEntries()): string | null {
  if (key === '' || key === STANDARD) return null;
  const upgrade = generalUpgradeTable(generalsOf(faction, entries))[key];
  if (upgrade === undefined) throw new Error(`the general "${key}" is not one of ${faction}'s (${generalsOf(faction, entries).map((g) => g.key).join(', ') || 'none'})`);
  return upgrade;
}

/**
 * The player upgrades each side owns from tick 0: the general's (a faction with generals) or the mode's, as the page's slot grants them. Undefined when no side owns any, so a match without
 * modes or generals starts as it always did. A side with both a mode and a general is refused, as the sim host refuses a slot with both.
 */
export function upgradesOfSpec(spec: { factions: readonly [U2050FactionName, U2050FactionName]; modes?: readonly [string, string]; generals?: readonly [string, string] }): string[][] | undefined {
  const sides = ([0, 1] as const).map((i) => {
    const mode = spec.modes?.[i] ?? '';
    const general = generalKeyOf(spec, i);
    if (mode !== '' && general !== '') throw new Error(`${spec.factions[i]} has the mode "${mode}" and the general "${general}": a side has one or the other, never both`);
    if (general !== '') return [generalUpgradeOf(spec.factions[i], general) as string];
    return mode === '' ? [] : [`u2050.Upgrade_Mode${mode[0]!.toUpperCase()}${mode.slice(1)}`];
  });
  return sides.every((s) => s.length === 0) ? undefined : sides;
}
