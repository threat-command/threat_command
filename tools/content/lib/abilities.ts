// What the faction documents' prose becomes: the types of the assignment maps (`tools/content/assignments.json` `abilities`, `upgrades`, `powers`, `promotions`), the promotion rows
// parsed from the documents' strings, and the placeholder resolver the templates of `archetypes/abilities.json` go through. No ruleset is built here (`build-rules.ts` does that).
// docs/plans/2050-abilities.md section 2 is the design; docs/formats/content-toolchain.md describes the files.
import { FactionDocError } from './factionDocs';

export type Rec = Record<string, unknown>;

/** How one ability line of the document is read: a template (`use`), already true (`covered`), or not built yet (`defer`), each with its reason or settings. */
export type AbilityRef =
  | { use: string; with?: Rec; upgrade?: string; id?: string; also?: string[] }
  | { covered: string }
  | { defer: string };

/** The objects of a faction an upgrade or a promotion acts on: a list of entry slugs, or every entry of a kind, archetype, category or firing a weapon archetype. */
export type Selector = string[] | { kind?: string; notKind?: string; archetype?: string; category?: string; weapon?: string };

export interface UpgradeEffectRef { use: string; with?: Rec; on?: Selector }
export interface UpgradeMapEntry {
  /** `player` (default): bought once for the whole side; `object`: bought on each target. */
  type?: 'player' | 'object';
  /** The targets of every effect that names none of its own. */
  on?: Selector;
  /** Upgrades that cannot be had together with this one (per object). */
  conflicts?: string[];
  effects: UpgradeEffectRef[];
  /** The upgrade is not encoded yet and says why (the gap it waits on): it stays in the report's `notEncoded.upgrades` with this reason. */
  defer?: string;
  /** The upgrade already does what its brief says (a hook of the ruleset gives it): it leaves `notEncoded.upgrades` and the report's `covered` lists it with this reason. */
  covered?: string;
  /**
   * The upgrade is the second step of a one-button pair (hacking-roster B8): the name of the first step, which the structure's bar sells. The second step is in no base bar; owning the first swaps the
   * bar to one that sells this in the first step's slot (`upgrade.commandSet`), so it cannot be bought before the first.
   */
  secondStepOf?: string;
  /** A price of its own, replacing the archetype defaults (`defaults.upgradeCost`): the hack uplink's placeholder 1,500. */
  cost?: { money: number; buildTimeSec?: number };
  /**
   * Fray's Scrap (docs/plans/2050-faction-identity.md section 4.3): the upgrade is a kit, an object upgrade bought with this much scrap and fitted where the unit stands (the `fitKit` command), not with
   * money at a button. Each target gets the component `scrapKits` naming it.
   */
  scrap?: number;
}
/** A power that exists as a card only (FI-7 F0): the card science is built, the power is not yet. The slice that builds it replaces this row with a real mapping. */
export interface PowerDeferred {
  /** `FI-7 <slice>`: the slice that builds it; the toolchain lists the power as not encoded with this reason. */
  defer: string;
  /** The promotion item (card) that buys it. */
  science: string;
}
export type PowerMapEntry = PowerMapBuilt | PowerDeferred;
/** The name the player reads for a power row: the row's `label` when `assignments.json` gives one, else the row's own name. */
export const powerLabelOf = (entry: PowerMapEntry | undefined, name: string): string => (entry !== undefined && 'label' in entry && entry.label !== undefined ? entry.label : name);
export interface PowerMapBuilt {
  use: string;
  /** The structure (slug) that hosts the power: its command set gets the button, its module runs the power. */
  host: string;
  /** The promotion item (name) that buys the power; null for a power the structure has once it stands (plan question Q4). */
  science: string | null;
  levels?: number;
  /** A unit (not a structure) hosts the power: the Snoop's Scan. */
  hostUnit?: boolean;
  /** The name the player reads (buttons, tooltips, the help page) when it is not the design file's row name. The row name stays the key of every id, icon and test, so a retitle changes words only. */
  label?: string;
  /** The power starts paused and the named document upgrade unpauses it (Snoop Scan). */
  unpausedBy?: string;
  /** The power is unlocked by buying the named document upgrade (the hack uplink, docs/components/hack-power.md): its module is locked until the owner holds the upgrade (`requiresUpgrade`), the button needs the upgrade (refusal `prerequisites`), and unlocking makes the power ready that tick (`readyOnUnlock`, default true) or starts its cooldown (false). */
  unlockedBy?: string;
  readyOnUnlock?: boolean;
  /** The power is ready the moment its host is built, instead of charging its reload first (`readyAtStart` on the `power.spawn`). After a use it reloads as usual. */
  readyAtStart?: boolean;
  /** The power's timer is the player's (shared by every structure that has it): a power with no science is ready once its structure stands, as plan question Q4 says of the Satellite Scan. */
  sharedTimer?: boolean;
  /** More promotion items (by name) whose sciences are further levels of the power after the item's own: the Hammerfall science swaps the Thermobaric bomb for a bigger one. */
  extraSciences?: string[];
  /**
   * The power's science is granted by a promotion card of a ladder in generals.json (the generals track, slices L3 to L5), not bought: `science` is the science's name, and when the faction
   * document has no promotion item of that name the toolchain makes the science itself (cost 0, grantable, no prerequisites), on no purchase set. The card's own science (one per ladder
   * and rank) is what a player buys, and it grants this one.
   */
  byCard?: boolean;
  /** The name `byCard` had while only the two capstone powers used it (generals slices L4 and L5); a row written that way means the same. */
  capstone?: boolean;
  with?: Rec;
  /** Values that differ per level: key to one value per level (`$level:<key>` in the template). */
  perLevel?: Record<string, unknown[]>;
}
/** Whether a promotion card (generals.json) grants the power's science, so the toolchain makes it and no purchase set holds it. */
export const grantedByCard = (pm: { byCard?: boolean; capstone?: boolean }): boolean => pm.byCard === true || pm.capstone === true;
export interface PromotionMapEntry { use: string; on: string[]; with?: Rec }

export interface PromotionItem { name: string; levels: number }
/**
 * A promotion row. `rank` is the player's rank level that opens it (`Science_Rank<n>`): `Level 1` opens at rank 2, up to `Level 4` at rank 5, because rank 1 is the start. A row written
 * `"A or B"` or `"A or B or C"` is a set of two or three cards that each exclude the others (`exclusive`); the player takes one. A row written `"A, B"` is a list of cards with no exclusion: all open
 * together and the player may take as many as it has points for (no 2050 document writes one today).
 */
export interface PromotionRow { rank: number; label: string; items: PromotionItem[]; exclusive: boolean }

/** The last `Level <n>` a document may write: the ladder has five ranks, so four picks at ranks 2 to 5. */
export const MAX_PROMOTION_LEVEL = 4;
/** The most cards one exclusive set holds. */
export const MAX_SET_CARDS = 3;

/**
 * `Level 1: "Relay Drop or Blind"` becomes rank 2 with the cards Relay Drop and Blind, which exclude each other; `"A or B or C"` is a set of three. A row without "or" is a list of items
 * (`Level 2: "Needle, Hush"`), all open together and not exclusive. A level is 1 to 4 (ranks 2 to 5); the rows come back in the order the document writes them.
 */
export function parsePromotions(faction: string, rows: Record<string, string>): PromotionRow[] {
  const out: PromotionRow[] = [];
  for (const [label, text] of Object.entries(rows)) {
    const m = /^Level (\d+)$/.exec(label);
    if (m === null) throw new FactionDocError(`${faction}: promotion row "${label}" is not "Level <n>"`);
    const level = Number(m[1]);
    if (level < 1 || level > MAX_PROMOTION_LEVEL) throw new FactionDocError(`${faction}: promotion row "${label}": the ladder has levels 1 to ${MAX_PROMOTION_LEVEL} (ranks 2 to 5)`);
    const exclusive = /\sor\s/.test(text);
    if (exclusive && text.includes(',')) throw new FactionDocError(`${faction}: promotion row "${label}" mixes "or" and a comma; write "A or B or C" (one set) or "A, B" (a list); got "${text}"`);
    const parts = exclusive ? text.split(/\s+or\s+/) : text.split(',');
    if (exclusive && (parts.length < 2 || parts.length > MAX_SET_CARDS)) throw new FactionDocError(`${faction}: promotion row "${label}" must be "A or B" or "A or B or C" (two or three cards); got "${text}"`);
    const items: PromotionItem[] = parts.map((x) => x.trim()).filter((x) => x.length > 0).map((x) => {
      const lv = /^(.+?)\s+(\d)\s*[–-]\s*(\d)$/.exec(x);
      if (lv === null) return { name: x, levels: 1 };
      if (lv[2] !== '1' || Number(lv[3]) < 2) throw new FactionDocError(`${faction}: promotion item "${x}" is not "<name> 1-<n>"`);
      return { name: lv[1]!, levels: Number(lv[3]) };
    });
    out.push({ rank: level + 1, label, items, exclusive });
  }
  return out;
}

/** What the placeholders of a template stand for; a placeholder with nothing to stand for is an error naming it. */
export interface PlaceholderContext {
  /** `$entry`: the entry's Pascal name. */
  entry?: string;
  /** `$ability`: the ability's own name. */
  ability?: string;
  /** `$power`: the power's id. */
  power?: string;
  /** `$upgrade`: the gating upgrade's id. */
  upgrade?: string | null;
  /** `$science`: the promotion item's (first level's) science id; `$science:<n>`: the n-th level's. */
  sciences?: string[];
  /** `$object:<Name>`: the id of a helper object of the template. */
  objects?: Record<string, string>;
  /** `$entryId:<slug>`: the id of an entry of the faction (a drone, a hole, a rider). */
  entryIds?: Record<string, string>;
  /** `$batch:<slug>`: how many of an entry its production building trains at once ("Trained two at a time" reads 2; 1 with no such line). */
  batches?: Record<string, number>;
  /** `$power:<Key>`: the id of one of the template's several special powers. */
  powers?: Record<string, string>;
  /** `$weapon:<Key>`: the id of one of the template's extra weapons (a charge's blast). */
  weapons?: Record<string, string>;
  /** `$level:<key>`: the value of a per-level list at the current level (1-based). */
  level?: number;
  perLevel?: Record<string, unknown[]>;
}

/** The placeholder resolver. Only a string that IS a placeholder is replaced (`$harvester` and other strings pass through; `build-rules` resolves `$harvester`). */
export function resolvePlaceholders(v: unknown, c: PlaceholderContext, where: string): unknown {
  if (typeof v === 'string') {
    if (!v.startsWith('$')) return v;
    const fail = (what: string): never => { throw new Error(`${where}: ${v} ${what}`); };
    if (v === '$entry') return c.entry ?? fail('has no entry here');
    if (v === '$ability') return c.ability ?? fail('has no ability here');
    if (v === '$power') return c.power ?? fail('has no power here');
    if (v === '$upgrade') return c.upgrade ?? fail('needs an upgrade: the mapping names none ("upgrade")');
    if (v === '$gated') return c.upgrade !== undefined && c.upgrade !== null;
    if (v === '$science') return c.sciences?.[0] ?? fail('has no science here');
    let m = /^\$science:(\d+)$/.exec(v);
    if (m !== null) return c.sciences?.[Number(m[1]) - 1] ?? fail('names a level the item does not have');
    m = /^\$object:(\w+)$/.exec(v);
    if (m !== null) return c.objects?.[m[1]!] ?? fail('names a helper object the template does not define');
    m = /^\$entryId:([\w-]+)$/.exec(v);
    if (m !== null) return c.entryIds?.[m[1]!] ?? fail('names an entry the faction does not have');
    m = /^\$batch:([\w-]+)$/.exec(v);
    if (m !== null) return c.batches?.[m[1]!] ?? fail('names an entry the faction does not have');
    m = /^\$power:(\w+)$/.exec(v);
    if (m !== null) return c.powers?.[m[1]!] ?? fail('names a power the template does not define');
    m = /^\$weapon:(\w+)$/.exec(v);
    if (m !== null) return c.weapons?.[m[1]!] ?? fail('names an extra weapon the template does not define');
    m = /^\$level:(\w+)$/.exec(v);
    if (m !== null) {
      const list = c.perLevel?.[m[1]!];
      if (list === undefined || c.level === undefined) return fail('needs perLevel values in the mapping');
      return resolvePlaceholders(list[c.level - 1], c, where);
    }
    if (v === '$harvester') return v;
    return fail('is not a placeholder (entry, ability, power, power:<Key>, upgrade, gated, science, science:<n>, object:<Name>, entryId:<slug>, batch:<slug>, weapon:<Key>, level:<key>)');
  }
  if (Array.isArray(v)) return v.map((x) => resolvePlaceholders(x, c, where));
  if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolvePlaceholders(x, c, where)]));
  return v;
}

/** The ability's own name for ids: the mapping's `id`, else the text before the colon of the prose line without a trailing "(upgrade)" and the like. */
export function abilityNameOf(text: string, id: string | undefined, pascal: (s: string) => string): string {
  if (id !== undefined) return id;
  const head = text.split(':')[0]!.replace(/\([^)]*\)/g, '').trim();
  return pascal(head);
}

/** The slots in the order a weapon set lists them. */
export const SLOT_ORDER = ['primary', 'secondary', 'tertiary'] as const;
export type SlotName = (typeof SLOT_ORDER)[number];

/**
 * The weapon sets of an object: the base set plus, for every non-empty combination of the conditions its abilities use, the base slots overlaid by each condition's slots in the order
 * given (docs/plans/2050-abilities.md 2.4 item 2). A set's `key` is its conditions sorted and joined by `+`; the base set's is ''.
 */
export function weaponSetCrossProduct(base: Record<string, string>, layers: { condition: string; slots: Record<string, string> }[]): { key: string; conditions: string[]; slots: Record<string, string> }[] {
  const conditions = [...new Set(layers.map((l) => l.condition))].sort();
  if (conditions.length > 5) throw new Error(`an object uses ${conditions.length} weapon-set conditions (${conditions.join(', ')}): the cross product is capped at 5`);
  const out: { key: string; conditions: string[]; slots: Record<string, string> }[] = [{ key: '', conditions: [], slots: { ...base } }];
  for (let mask = 1; mask < 1 << conditions.length; mask++) {
    const chosen = conditions.filter((_, i) => (mask & (1 << i)) !== 0);
    const slots = { ...base };
    for (const l of layers) if (chosen.includes(l.condition)) Object.assign(slots, l.slots);
    out.push({ key: chosen.join('+'), conditions: chosen, slots });
  }
  return out;
}
