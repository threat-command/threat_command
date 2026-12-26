// The inputs of the 2050 unit guide, read from the repo as they ship: the generated rules (`content/packs/u2050-rules/rules/*.json`), their UI strings
// (`ui/strings/en.json`), the theme's icon index (`apps/game/src/ui/theme2050/iconIndex.json`), the draft report (which design lines the rules do not
// run yet, which entries are hidden) and the faction design files (`docs/skins/2050/<faction>.json`, read only for their mode lines). Read only: nothing
// here writes to the repo.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FACTION_KEYS = ['argent', 'kiln', 'fray', 'null-directive'] as const;
export type FactionKey = (typeof FACTION_KEYS)[number];
export const FACTION_IDS: Readonly<Record<FactionKey, string>> = {
  argent: 'u2050.FactionArgent', kiln: 'u2050.FactionKiln', fray: 'u2050.FactionFray', 'null-directive': 'u2050.FactionNullDirective',
};

export const RULES_DIR = 'content/packs/u2050-rules/rules';
export const STRINGS_FILE = 'content/packs/u2050-rules/ui/strings/en.json';
export const DRAFT_REPORT_FILE = 'content/packs/u2050-rules/draft-report.json';
export const ICON_INDEX_FILE = 'apps/game/src/ui/theme2050/iconIndex.json';
export const ICON_DIR = 'docs/skins/2050';

export interface Component { key: string; type: string; config: Record<string, unknown> }
export interface RObject {
  id: string; label: string | null; faction: string; category: string; kinds: string[];
  cost: { money: number; buildTimeSec: number }; buildable: string;
  prerequisites: { anyOfObjects?: string[]; upgrade?: string }[];
  commandSet: string | null; vision: { range: number }; energy: { production: number; bonus: number };
  maxSimultaneousOfType: number;
  armorSets: { conditions: string[]; armor: string }[];
  weaponSets: { conditions: string[]; weapons: { slot: string; ref: string }[] }[];
  locomotorSets: { set: string; refs: string[] }[];
  components: Component[];
}
export interface RWeapon {
  id: string;
  damage: { primary: number; primaryRadius: number; secondary: number; secondaryRadius: number; type: string };
  range: number; minRange: number; delayBetweenShotsMs: { min: number; max: number }; clipSize: number; clipReloadMs: number;
  targets: string[]; bonuses: { condition: string; field: string; percent: number }[]; damageDealtAtSelfPosition?: boolean;
}
export interface RArmor { id: string; damagePercent: Record<string, number> }
export interface RUpgrade { id: string; label: string | null; type: string; cost: { money: number; buildTimeSec: number }; builtin: boolean }
export interface RCommand { id: string; action: string; object: string | null; upgrade: string | null; specialPower: string | null; sciences: string[]; weaponSlot: string | null; options: string[] }
export interface RCommandSet { id: string; slots: { slot: number; command: string }[] }
export interface RPower { id: string; power: string; reloadMs: number; requiredScience: string | null }
export interface RScience { id: string; label: string | null; prerequisites: string[]; purchaseCost: number }
export interface RLoco { id: string; speed: number; surfaces: string[] }
export interface RFaction {
  id: string; label: string; startingBuilding: string; purchaseScienceSets: { rank: number; commandSet: string }[]; powerShortcutSet: string | null;
  brownoutTiers?: { fireDeficit: number; offlineDeficit: number };
}
export interface RGameData { weaponBonuses: { condition: string; field: string; percent: number }[]; [k: string]: unknown }
export interface DraftReport {
  notEncoded: { abilities: { id: string; ability: string; reason: string }[] };
  hidden: { id: string; reason: string }[];
}
export interface DesignFaction {
  faction: { name: string; slug: string; identity: string; systems?: string[]; modes?: Record<string, string> };
  /** Only the names are read: they give the order the design lists its entries in. */
  units: { name: string }[];
  structures: { name: string }[];
  support: { name: string; role?: string }[];
}

export interface GuideData {
  repo: string;
  objects: RObject[];
  byId: Map<string, RObject>;
  weapons: Map<string, RWeapon>;
  armors: Map<string, RArmor>;
  upgrades: Map<string, RUpgrade>;
  commands: Map<string, RCommand>;
  commandSets: Map<string, RCommandSet>;
  powers: Map<string, RPower>;
  sciences: Map<string, RScience>;
  locomotors: Map<string, RLoco>;
  factions: RFaction[];
  gameData: RGameData;
  /** UI strings by lowercase key (`u2050.anvil.role`). */
  strings: Map<string, string>;
  /** Ruleset id to `<faction>/<slug>` of its icon under docs/skins/2050/<faction>/icon. */
  icons: Record<string, string>;
  draft: DraftReport;
  design: Record<FactionKey, DesignFaction>;
}

const readJson = (repo: string, path: string): unknown => JSON.parse(readFileSync(join(repo, path), 'utf8'));
const entries = <T>(repo: string, kind: string): T[] => (readJson(repo, `${RULES_DIR}/${kind}.json`) as { entries: T[] }).entries;
const byIdMap = <T extends { id: string }>(list: T[]): Map<string, T> => new Map(list.map((e) => [e.id, e]));

/** Everything the guide reads, from a checkout of the repo. */
export function loadGuideData(repo: string): GuideData {
  const objects = entries<RObject>(repo, 'objects');
  const strings = new Map((readJson(repo, STRINGS_FILE) as { strings: { key: string; value: string }[] }).strings.map((s) => [s.key.toLowerCase(), s.value]));
  const design = Object.fromEntries(FACTION_KEYS.map((k) => [k, readJson(repo, `docs/skins/2050/${k}.json`) as DesignFaction])) as Record<FactionKey, DesignFaction>;
  return {
    repo,
    objects,
    byId: byIdMap(objects),
    weapons: byIdMap(entries<RWeapon>(repo, 'weapons')),
    armors: byIdMap(entries<RArmor>(repo, 'armors')),
    upgrades: byIdMap(entries<RUpgrade>(repo, 'upgrades')),
    commands: byIdMap(entries<RCommand>(repo, 'commands')),
    commandSets: byIdMap(entries<RCommandSet>(repo, 'commandSets')),
    powers: byIdMap(entries<RPower>(repo, 'specialPowers')),
    sciences: byIdMap(entries<RScience>(repo, 'sciences')),
    locomotors: byIdMap(entries<RLoco>(repo, 'locomotors')),
    factions: entries<RFaction>(repo, 'factions'),
    gameData: entries<RGameData>(repo, 'gameData')[0]!,
    strings,
    icons: (readJson(repo, ICON_INDEX_FILE) as { icons: Record<string, string> }).icons,
    draft: readJson(repo, DRAFT_REPORT_FILE) as DraftReport,
    design,
  };
}

/** The faction key of a rules faction id, or null for neutral objects. */
export function factionKeyOf(factionId: string): FactionKey | null {
  for (const k of FACTION_KEYS) if (FACTION_IDS[k] === factionId) return k;
  return null;
}

/**
 * The 2050 entries the guide must show: every object of the four factions the rules mark buildable, plus each faction's starting headquarters (not
 * buildable, but the building every game starts from). Read straight from the rules, so it is also what the coverage test checks the page against.
 */
export function expectedEntryIds(objects: readonly RObject[], factions: readonly RFaction[]): string[] {
  const hq = new Set(factions.map((f) => f.startingBuilding));
  return objects.filter((o) => factionKeyOf(o.faction) !== null && (o.buildable === 'yes' || hq.has(o.id))).map((o) => o.id);
}
