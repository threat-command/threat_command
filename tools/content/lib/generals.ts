// The authored source of the 2050 generals (`tools/content/generals.json`, docs/plans/2050-generals-build.md section 1): what the file may say, how it is read and refused. The compile step
// that turns it into the rules pack is `build-generals.ts`; this module has no idea what a faction or a ruleset holds, so the model can read it without a cycle.
//
// A general is a player upgrade granted at tick 0 (`u2050.Upgrade_General<Key>`) that adds units, removes units and tilts the faction. "Standard" is not an entry: it is the faction with none.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AbilityRef, UpgradeMapEntry } from './abilities';
import type { FactionSlug } from './factionDocs';
import { FACTIONS } from './factionDocs';

export const GENERALS_FILE = 'tools/content/generals.json';
export const GENERALS_SCHEMA = 'gen.generals/0';

/** The keys the lobby and a save use for "no general" and "a random one"; no general may take them. */
export const RESERVED_GENERAL_KEYS: readonly string[] = ['standard', 'random'];

/**
 * The named per-player multipliers the sim reads (`playerFactor`, packages/sim/src/player/factors.ts): `air.rearm` (a jet's reload takes time / factor), `mesh.reach` (every Mesh node's
 * distance and radius), `mesh.reach.stratos` (the same for a node whose aura opts into it: the Stratos, so Overwatch widens one node and not the whole Mesh), `mesh.bonus` (what the Mesh's
 * weapon bonus gives) and `drone.replace` (the wait before a spawner makes a replacement for a dead drone is multiplied by it: 0.5 is twice as fast). A tilt naming any other factor would be
 * read by nothing, so the build refuses it.
 */
export const KNOWN_FACTORS: readonly string[] = [
  // argent
  'air.rearm', 'mesh.reach', 'mesh.reach.stratos', 'mesh.bonus', 'drone.replace',
  // kiln (docs/plans/2050-generals-kiln-build.md section 1.3)
  'heat.armour', 'heat.start', 'heat.start.plant', 'heat.cap', 'heat.bonus', 'heat.splash', 'fire.friendlyHeat', 'fire.duration', 'fire.radius', 'crawler.train',
  // fray (docs/plans/2050-generals-fray-build.md section 1.2)
  'scrap.yield', 'scrap.yield.air', 'scrap.strip', 'kit.cost', 'rig.sweep',
  'decoy.duration', 'hijack.speed', 'steal.veteran', 'mirage.radius', 'tick.restock',
  // null-directive
  'upkeep', 'upkeep.small', 'upkeep.large', 'power.output', 'tap.take', 'blackout.duration', 'batch.print',
];

/** The factors whose reader asks "does any owned upgrade name it" (`playerFactorNamed`): there 0 is a value ("no splash"), so the build accepts it. Every other factor must be positive (`playerFactor` ignores 0). */
export const PRESENCE_FACTORS: readonly string[] = ['heat.splash']; // keep in step with packages/packs/src/validateRules.ts

/** Whether `v` is a value the build accepts for the factor `name`: positive, or 0 for a presence factor. */
export const factorValueOk = (name: string, v: unknown): boolean => typeof v === 'number' && Number.isFinite(v) && (v > 0 || (v === 0 && PRESENCE_FACTORS.includes(name)));

/** A unit or structure a general brings. `from: start` is on the bar from the first minute; `from: card` waits for a promotion card (slice L3 wires that card's science). */
export interface GeneralAdd {
  /** The entry's slug in the faction document (`talon`). */
  slug: string;
  from: 'start' | 'card';
  /** Set while the entry is not in the faction document yet (the slice that builds it has not merged): the add is skipped and listed in the draft report. The build fails once the entry exists, so the line cannot be forgotten. */
  waitsFor?: string;
}

/**
 * Which objects a cost, build-time or health change reaches: the faction's objects of any of `kinds` (EA kind names, as the object's `kinds` list holds them) that have none of `notKinds`,
 * plus the entries named in `objects` (document slugs). `percent` is as authored: 25 is 25 percent more, -20 is a fifth off. Objects that cost nothing (helpers, missiles) are never selected.
 */
export interface GeneralChange { kinds?: string[]; notKinds?: string[]; objects?: string[]; percent: number }

/** The closed tilt vocabulary. An entry the build does not know fails it. */
export interface GeneralTilt {
  /** `upgrade.maxHealth` on each selected template, triggered by the general's upgrade. */
  health?: GeneralChange[];
  /** `playerEffects.cost` on the general's upgrade. Only a general's own upgrade (granted at tick 0) may carry a price change: a queued unit's refund uses the current price, so a price must never move in mid-match. */
  cost?: GeneralChange[];
  /** `playerEffects.buildTime` on the general's upgrade. */
  buildTime?: GeneralChange[];
  /** `upgrade.speed` on each selected template, triggered by the general's upgrade (`percent` as authored: -10 is a tenth slower). */
  speed?: GeneralChange[];
  /** Units built in batches. An entry this general adds: the production quantity on the factory (no other general may have the entry). An entry it does not add (the Host's Levy): `playerEffects.quantity` on the general's upgrade. */
  quantity?: Record<string, number>;
  /** `playerEffects.factors`: `KNOWN_FACTORS` to a positive multiplier (0 for a `PRESENCE_FACTORS` name). */
  factors?: Record<string, number>;
}

/** Effects hung on the general's own upgrade, in the forms `assignments.json` already uses. */
export interface GeneralGrants {
  /** The general's own `upgrades` mapping: `{ on, effects: [{ use, with?, on? }] }`, applied as the upgrade this general owns. */
  upgrade?: UpgradeMapEntry;
  /** By entry slug, then by the document's exact ability line: an ability that works only for this general (`upgrade` defaults to the general's own). */
  abilities?: Record<string, Record<string, AbilityRef>>;
}

export interface GeneralSpec {
  /** What the lobby, a save, a URL and the harness call it: lowercase letters, digits and hyphens. */
  key: string;
  /** The faction's slug (`argent`). */
  faction: FactionSlug;
  /** The lobby's and the Field Manual's words. */
  label: string;
  tagline: string;
  desc: string;
  adds: GeneralAdd[];
  /** Slugs of the entries this general cannot build: gone from the bar and refused by a `{ withoutUpgrade }` prerequisite. */
  removes: string[];
  grants?: GeneralGrants;
  tilt?: GeneralTilt;
}

/** What a trait card may change: the closed list of the design (docs/plans/2050-generals-build.md section 4). `cost` is on it since K7: a queued unit records the price factor it was bought at and a cancel refunds that, so a mid-match price change cannot misrefund. */
export const TRAIT_KEYS = ['health', 'cost', 'buildTime', 'weaponBonus', 'startVeterancy', 'factors'] as const;
/** The weapon-bonus fields a trait may raise (`gameData.weaponBonuses`): damage, range and rate of fire. */
export const BONUS_FIELDS: readonly string[] = ['damage', 'range', 'rateOfFire'];
export const START_LEVELS: readonly string[] = ['veteran', 'elite', 'heroic'];

/** Which objects a trait reaches: the faction's objects of any of `kinds` without any of `notKinds`, plus the entries named in `objects` (document slugs). */
export interface TraitSelector { kinds?: string[]; notKinds?: string[]; objects?: string[] }
export interface TraitEffects {
  /** `upgrade.maxHealth` on each selected template, triggered by the trait's upgrade; `percent` as authored (25 is 25 percent more). */
  health?: (TraitSelector & { percent: number })[];
  /** `playerEffects.cost` on the trait's upgrade (-30 is 30 percent cheaper). A unit queued before the card is bought refunds the price it was bought at (production's `paidFactor`). */
  cost?: (TraitSelector & { percent: number })[];
  /** `playerEffects.buildTime` on the trait's upgrade (-30 is a third less time, as in a general's tilt). */
  buildTime?: (TraitSelector & { percent: number })[];
  /** `upgrade.weaponBonus` on each selected template with a condition of the trait's own, and the matching `gameData.weaponBonuses` row; `percent` 15 is 15 percent more. */
  weaponBonus?: (TraitSelector & { field: 'damage' | 'range' | 'rateOfFire'; percent: number })[];
  /** `onCreate.veterancy` on each selected template, gated on the card's own science: what the faction builds from then on leaves production at that level. */
  startVeterancy?: (TraitSelector & { level: 'veteran' | 'elite' | 'heroic' })[];
  /** `playerEffects.factors` on the trait's upgrade (`KNOWN_FACTORS` to a positive multiplier). */
  factors?: Record<string, number>;
}

/**
 * A card of a promotion set. Its name is the key of `GeneralsFile.cards`; `text` is the one line the panel shows, in numbers. `art` is the card's picture, `<faction>/<slug>` of
 * docs/skins/2050/<faction>/icon/<slug>.webp: scripts/make-2050-icon-index.ts lists it in the icon index under `u2050.Card_<Card>` (and a trait's upgrade, `u2050.Upgrade_Trait<Card>`),
 * which the deck, the Rank panel and the bar look up by the card's name. Without it a power card wears its power's picture, a unit card its unit's, and a trait the shared stand-in.
 * The picture only: the compile step never reads it, so it reaches no rules file and no hash.
 * `label` is the name the player reads where it differs from the key (two ladders may print "Long Barrels" under the keys `Ironclad Long Barrels` and `Standard Long Barrels`); without it the key is printed.
 */
export type CardSpec =
  | { kind: 'power'; power: string; text: string; label?: string; art?: string; /** A general's own line in place of `text` (the Skyward Relay Drop drops Talons where Standard's drops Kites). */ textByGeneral?: Record<string, string>; /** The power has no row in assignments.json yet (another slice builds it): the card grants the science that power will require. */ science?: string }
  | { kind: 'unit'; unit: string; text: string; label?: string; art?: string }
  | { kind: 'trait'; text: string; label?: string; art?: string; effects: TraitEffects };

/** `argent/card-hot-pads`: a faction folder and a file slug of docs/skins/2050. */
export const CARD_ART = /^(argent|kiln|fray|null-directive)\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** One promotion ladder: Standard (`general: null`) or one general's. `ranks` maps the rank (2 to 5) to the three cards bought at it, by name. */
export interface LadderSpec { faction: FactionSlug; general: string | null; ranks: Record<string, string[]> }

export interface GeneralsFile { schema: typeof GENERALS_SCHEMA; note?: string; generals: GeneralSpec[]; cards?: Record<string, CardSpec>; ladders?: LadderSpec[] }

export const CARD_RANKS: readonly string[] = ['2', '3', '4', '5'];

export class GeneralsError extends Error {}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string' && x !== '');

/** An ability mapping may name a general's upgrade (`General firestorm`) before generals.json holds the general (K10 maps Firestorm's burning ground while K12 adds it): `generalProblems` (build-generals.ts) checks the id once the pack is built. */
export const GENERAL_UPGRADE_PREFIX = 'General ';

/** The upgrade name an `assignments.json`-style mapping spells it by (`General skyward` is the upgrade `u2050.Upgrade_GeneralSkyward`). */
export const generalUpgradeName = (key: string): string => `${GENERAL_UPGRADE_PREFIX}${key}`;

const TILT_KEYS = ['health', 'cost', 'buildTime', 'speed', 'quantity', 'factors'] as const;
const ENTRY_KEYS = ['key', 'faction', 'label', 'tagline', 'desc', 'adds', 'removes', 'grants', 'tilt'] as const;

/** Reads the shape of the file; the message lists every problem. What the entries say about a faction (slugs, kinds, bars) is checked by the compile step, which has the faction. */
export function parseGeneralsFile(raw: unknown): GeneralsFile {
  const problems: string[] = [];
  const bad = (where: string, what: string): void => { problems.push(`${where}: ${what}`); };
  if (!isRec(raw)) throw new GeneralsError(`${GENERALS_FILE}: not an object`);
  for (const k of Object.keys(raw)) if (!['schema', 'note', 'generals', 'cards', 'ladders'].includes(k)) bad(GENERALS_FILE, `unknown key "${k}"`);
  if (raw['schema'] !== GENERALS_SCHEMA) bad(GENERALS_FILE, `schema must be "${GENERALS_SCHEMA}"`);
  if (!Array.isArray(raw['generals'])) throw new GeneralsError(`${GENERALS_FILE}: generals must be a list`);
  const keys = new Set<string>();
  (raw['generals'] as unknown[]).forEach((g, i) => {
    const at = `generals[${i}]`;
    if (!isRec(g)) { bad(at, 'not an object'); return; }
    const where = typeof g['key'] === 'string' ? `general "${g['key']}"` : at;
    for (const k of Object.keys(g)) if (!(ENTRY_KEYS as readonly string[]).includes(k)) bad(where, `unknown key "${k}" (the promotion cards are the file's top-level "cards" and "ladders")`);
    if (typeof g['key'] !== 'string' || !/^[a-z][a-z0-9-]*$/.test(g['key'])) bad(where, 'key must be lowercase letters, digits and hyphens');
    else if (RESERVED_GENERAL_KEYS.includes(g['key'])) bad(where, `"${g['key']}" is a reserved key (the lobby's own choice)`);
    else if (keys.has(g['key'])) bad(where, 'duplicate key');
    else keys.add(g['key']);
    if (!FACTIONS.includes(g['faction'] as FactionSlug)) bad(where, `faction must be one of ${FACTIONS.join(', ')}`);
    for (const k of ['label', 'tagline', 'desc'] as const) if (typeof g[k] !== 'string' || (g[k] as string).trim() === '') bad(where, `${k} must be words`);
    if (!Array.isArray(g['adds'])) bad(where, 'adds must be a list');
    else (g['adds'] as unknown[]).forEach((a, j) => {
      if (!isRec(a) || typeof a['slug'] !== 'string' || (a['from'] !== 'start' && a['from'] !== 'card')) { bad(`${where} adds[${j}]`, 'needs { slug, from: "start" | "card" }'); return; }
      for (const k of Object.keys(a)) if (!['slug', 'from', 'waitsFor'].includes(k)) bad(`${where} adds[${j}]`, `unknown key "${k}"`);
      if (a['waitsFor'] !== undefined && (typeof a['waitsFor'] !== 'string' || a['waitsFor'] === '')) bad(`${where} adds[${j}]`, 'waitsFor must say what the entry waits for');
    });
    if (!isStrings(g['removes'])) bad(where, 'removes must be a list of slugs');
    if (g['grants'] !== undefined) {
      const gr = g['grants'];
      if (!isRec(gr)) bad(where, 'grants must be an object');
      else {
        for (const k of Object.keys(gr)) if (!['upgrade', 'abilities'].includes(k)) bad(`${where} grants`, `unknown key "${k}"`);
        if (gr['upgrade'] !== undefined && (!isRec(gr['upgrade']) || !Array.isArray(gr['upgrade']['effects']))) bad(`${where} grants.upgrade`, 'needs effects: [{ use, ... }]');
        if (isRec(gr['upgrade']) && gr['upgrade']['type'] !== undefined && gr['upgrade']['type'] !== 'player') bad(`${where} grants.upgrade`, 'the general\'s upgrade is a player upgrade');
        if (gr['abilities'] !== undefined && (!isRec(gr['abilities']) || !Object.values(gr['abilities']).every((m) => isRec(m)))) bad(`${where} grants.abilities`, 'is { slug: { "ability line": mapping } }');
      }
    }
    if (g['tilt'] !== undefined) {
      const t = g['tilt'];
      if (!isRec(t)) bad(where, 'tilt must be an object');
      else {
        for (const k of Object.keys(t)) if (!(TILT_KEYS as readonly string[]).includes(k)) bad(`${where} tilt`, `unknown tilt key "${k}" (the vocabulary is ${TILT_KEYS.join(', ')})`);
        for (const k of ['health', 'cost', 'buildTime', 'speed'] as const) {
          const list = t[k];
          if (list === undefined) continue;
          if (!Array.isArray(list) || list.length === 0) { bad(`${where} tilt.${k}`, 'must be a list of changes'); continue; }
          list.forEach((c, j) => {
            const w = `${where} tilt.${k}[${j}]`;
            if (!isRec(c)) { bad(w, 'not an object'); return; }
            for (const kk of Object.keys(c)) if (!['kinds', 'notKinds', 'objects', 'percent'].includes(kk)) bad(w, `unknown key "${kk}"`);
            for (const kk of ['kinds', 'notKinds', 'objects'] as const) if (c[kk] !== undefined && !isStrings(c[kk])) bad(w, `${kk} must be a list of names`);
            if (c['kinds'] === undefined && c['objects'] === undefined) bad(w, 'selects nothing: name kinds or objects');
            if (c['notKinds'] !== undefined && c['kinds'] === undefined) bad(w, 'notKinds needs kinds');
            if (typeof c['percent'] !== 'number' || !Number.isFinite(c['percent']) || c['percent'] === 0 || c['percent'] <= -100) bad(w, 'percent is a number other than 0, above -100 (25 is 25 percent more)');
          });
        }
        if (t['quantity'] !== undefined && (!isRec(t['quantity']) || !Object.values(t['quantity']).every((n) => Number.isInteger(n) && (n as number) >= 2))) bad(`${where} tilt.quantity`, 'is { slug: whole number of 2 or more }');
        if (t['factors'] !== undefined) {
          if (!isRec(t['factors'])) bad(`${where} tilt.factors`, 'must be an object');
          else for (const [name, v] of Object.entries(t['factors'])) {
            if (!KNOWN_FACTORS.includes(name)) bad(`${where} tilt.factors`, `unknown factor "${name}" (the sim reads ${KNOWN_FACTORS.join(', ')})`);
            if (!factorValueOk(name, v)) bad(`${where} tilt.factors.${name}`, 'must be a positive number (0 is allowed for a presence factor only)');
          }
        }
      }
    }
  });
  parseCards(raw, keys, bad);
  if (problems.length > 0) throw new GeneralsError(`${GENERALS_FILE} is invalid:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  return raw as unknown as GeneralsFile;
}

const NAME = /^[A-Z][A-Za-z0-9' -]*$/;

/** The shape of `cards` and `ladders` (what the cards say about a faction's objects and powers is checked by the compile step, which has the faction). */
function parseCards(raw: Record<string, unknown>, generalKeys: ReadonlySet<string>, bad: (where: string, what: string) => void): void {
  const cards = raw['cards'];
  const ladders = raw['ladders'];
  if (cards === undefined && ladders === undefined) return;
  if (!isRec(cards)) { bad(GENERALS_FILE, 'cards must be an object { "Card name": { kind, ... } }'); return; }
  const selector = (c: Record<string, unknown>, w: string, extra: string[]): void => {
    for (const kk of Object.keys(c)) if (!['kinds', 'notKinds', 'objects', ...extra].includes(kk)) bad(w, `unknown key "${kk}"`);
    for (const kk of ['kinds', 'notKinds', 'objects'] as const) if (c[kk] !== undefined && !isStrings(c[kk])) bad(w, `${kk} must be a list of names`);
    if (c['kinds'] === undefined && c['objects'] === undefined) bad(w, 'selects nothing: name kinds or objects');
    if (c['notKinds'] !== undefined && c['kinds'] === undefined) bad(w, 'notKinds needs kinds');
  };
  const percent = (c: Record<string, unknown>, w: string): void => {
    if (typeof c['percent'] !== 'number' || !Number.isFinite(c['percent']) || c['percent'] === 0 || c['percent'] <= -100) bad(w, 'percent is a number other than 0, above -100 (25 is 25 percent more)');
  };
  for (const [name, card] of Object.entries(cards)) {
    const w = `card "${name}"`;
    if (!NAME.test(name)) bad(w, 'the name starts with a capital letter and is made of letters, digits, spaces, hyphens and apostrophes');
    if (!isRec(card)) { bad(w, 'not an object'); continue; }
    if (typeof card['text'] !== 'string' || card['text'].trim() === '') bad(w, 'text must be the one line the panel shows');
    if (card['label'] !== undefined && (typeof card['label'] !== 'string' || card['label'].trim() === '')) bad(w, 'label must be the name the panel prints');
    if (card['art'] !== undefined && (typeof card['art'] !== 'string' || !CARD_ART.test(card['art']))) bad(w, 'art names the card\'s picture as "<faction>/<slug>" ("argent/card-hot-pads")');
    if (card['kind'] === 'power') {
      for (const k of Object.keys(card)) if (!['kind', 'power', 'text', 'label', 'art', 'science', 'textByGeneral'].includes(k)) bad(w, `unknown key "${k}"`);
      if (typeof card['power'] !== 'string' || card['power'] === '') bad(w, 'a power card names its power ("power": "Relay Drop")');
      if (card['science'] !== undefined && (typeof card['science'] !== 'string' || card['science'] === '')) bad(w, 'science must name the science the power will require');
      if (card['textByGeneral'] !== undefined) {
        if (!isRec(card['textByGeneral'])) bad(w, 'textByGeneral must be { "<general key>": "one line" }');
        else for (const [key, text] of Object.entries(card['textByGeneral'])) {
          if (!generalKeys.has(key)) bad(`${w} textByGeneral`, `"${key}" is not a general of generals.json`);
          if (typeof text !== 'string' || text.trim() === '') bad(`${w} textByGeneral.${key}`, 'must be the one line the panel shows');
        }
      }
    } else if (card['kind'] === 'unit') {
      for (const k of Object.keys(card)) if (!['kind', 'unit', 'text', 'label', 'art'].includes(k)) bad(w, `unknown key "${k}"`);
      if (typeof card['unit'] !== 'string' || card['unit'] === '') bad(w, 'a unit card names its entry ("unit": "stratos")');
    } else if (card['kind'] === 'trait') {
      for (const k of Object.keys(card)) if (!['kind', 'text', 'label', 'art', 'effects'].includes(k)) bad(w, `unknown key "${k}"`);
      const e = card['effects'];
      if (!isRec(e) || Object.keys(e).length === 0) { bad(w, 'a trait card needs effects'); continue; }
      for (const k of Object.keys(e)) if (!(TRAIT_KEYS as readonly string[]).includes(k)) bad(w, `unknown trait key "${k}" (the vocabulary is ${TRAIT_KEYS.join(', ')})`);
      for (const k of ['health', 'cost', 'buildTime'] as const) {
        const list = e[k];
        if (list === undefined) continue;
        if (!Array.isArray(list) || list.length === 0) { bad(`${w} effects.${k}`, 'must be a list of changes'); continue; }
        list.forEach((c, j) => { if (!isRec(c)) { bad(`${w} effects.${k}[${j}]`, 'not an object'); return; } selector(c, `${w} effects.${k}[${j}]`, ['percent']); percent(c, `${w} effects.${k}[${j}]`); });
      }
      if (e['weaponBonus'] !== undefined) {
        const list = e['weaponBonus'];
        if (!Array.isArray(list) || list.length === 0) bad(`${w} effects.weaponBonus`, 'must be a list of changes');
        else list.forEach((c, j) => {
          const ww = `${w} effects.weaponBonus[${j}]`;
          if (!isRec(c)) { bad(ww, 'not an object'); return; }
          selector(c, ww, ['percent', 'field']); percent(c, ww);
          if (!BONUS_FIELDS.includes(c['field'] as string)) bad(ww, `field must be one of ${BONUS_FIELDS.join(', ')}`);
        });
      }
      if (e['startVeterancy'] !== undefined) {
        const list = e['startVeterancy'];
        if (!Array.isArray(list) || list.length === 0) bad(`${w} effects.startVeterancy`, 'must be a list of changes');
        else list.forEach((c, j) => {
          const ww = `${w} effects.startVeterancy[${j}]`;
          if (!isRec(c)) { bad(ww, 'not an object'); return; }
          selector(c, ww, ['level']);
          if (!START_LEVELS.includes(c['level'] as string)) bad(ww, `level must be one of ${START_LEVELS.join(', ')}`);
        });
      }
      if (e['factors'] !== undefined) {
        if (!isRec(e['factors'])) bad(`${w} effects.factors`, 'must be an object');
        else for (const [fname, v] of Object.entries(e['factors'])) {
          if (!KNOWN_FACTORS.includes(fname)) bad(`${w} effects.factors`, `unknown factor "${fname}" (the sim reads ${KNOWN_FACTORS.join(', ')})`);
          if (!factorValueOk(fname, v)) bad(`${w} effects.factors.${fname}`, 'must be a positive number (0 is allowed for a presence factor only)');
        }
      }
    } else bad(w, 'kind must be "power", "unit" or "trait"');
  }
  if (!Array.isArray(ladders)) { bad(GENERALS_FILE, 'ladders must be a list'); return; }
  const seen = new Set<string>();
  ladders.forEach((l, i) => {
    const at = `ladders[${i}]`;
    if (!isRec(l)) { bad(at, 'not an object'); return; }
    for (const k of Object.keys(l)) if (!['faction', 'general', 'ranks'].includes(k)) bad(at, `unknown key "${k}"`);
    if (!FACTIONS.includes(l['faction'] as FactionSlug)) bad(at, `faction must be one of ${FACTIONS.join(', ')}`);
    if (l['general'] !== null && (typeof l['general'] !== 'string' || !generalKeys.has(l['general']))) bad(at, 'general is a key of the generals above, or null for Standard');
    const id = `${String(l['faction'])}/${String(l['general'])}`;
    if (seen.has(id)) bad(at, `a second ladder for ${id}`);
    seen.add(id);
    if (!isRec(l['ranks'])) { bad(at, 'ranks must be { "2": [three cards], ... "5": [...] }'); return; }
    for (const r of CARD_RANKS) {
      const names = l['ranks'][r];
      if (!isStrings(names) || names.length !== 3 || new Set(names).size !== 3) bad(`${at} rank ${r}`, 'must name three different cards');
      else for (const n of names) if (!(n in cards)) bad(`${at} rank ${r}`, `names "${n}", which is not in cards`);
    }
    for (const k of Object.keys(l['ranks'])) if (!CARD_RANKS.includes(k)) bad(`${at} ranks`, `rank "${k}": the ladder has ranks 2 to 5`);
  });
}

/** The committed file, or an empty one when the repo has none (a checkout of a game with no generals). */
export function loadGenerals(repo: string): GeneralsFile {
  const path = join(repo, GENERALS_FILE);
  if (!existsSync(path)) return { schema: GENERALS_SCHEMA, generals: [] };
  return parseGeneralsFile(JSON.parse(readFileSync(path, 'utf8')));
}

/** `setup.generals` of `content/games/2050.json` as the lobby reads it, in file order: the faction is the ruleset's faction id (`u2050.FactionArgent`), as `setup.sides` has it. */
export interface GeneralManifestEntry { key: string; faction: string; label: string; upgrade: string }
