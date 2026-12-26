// What the shipped rules say about a unit, a building, an upgrade or a power, as the facts the Field Manual prints: where a thing is built, what it requires, what
// upgrades it, what an upgrade costs and where it is bought, what a power needs, what a mode unlocks. Read from the built rules, so a rules change reaches the manual
// when the manual is regenerated (`npm run content -- build`) and the committed-files test fails until it is. Numbers are not read here: the pages print them as
// `{{rules:...}}` tokens, which the game fills from the shipped rules when it shows the page. This module only supplies names, ids and lists.
type Rec = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export type RulesFiles = Readonly<Record<string, { readonly entries: readonly Rec[] }>>;

/** The upgrades the manual does not list as upgrades: the lobby modes (they have their own section), the engine's ranks and the radar. */
export const NOT_LISTED_UPGRADES: ReadonlySet<string> = new Set([
  'u2050.Upgrade_ModeAggressive', 'u2050.Upgrade_ModeDefensive', 'u2050.Upgrade_CommandRadar', 'u2050.Upgrade_Veteran', 'u2050.Upgrade_Elite', 'u2050.Upgrade_Heroic',
]);

const MODE_NAMES: Readonly<Record<string, string>> = { 'u2050.Upgrade_ModeAggressive': 'Aggressive mode', 'u2050.Upgrade_ModeDefensive': 'Defensive mode' };

/** One scrap kit of a unit: the upgrade it fits, the scrap it costs, and the index that names it in the unit's `scrapKits` component. */
export interface KitFact { readonly upgrade: string; readonly scrap: number; readonly index: number }

/** What an upgrade is and where the rules sell it. */
export interface UpgradeFact {
  readonly id: string;
  readonly label: string;
  /** The money cost, or null for an upgrade that has none in the rules. */
  readonly money: number | null;
  /** The ids of the objects whose command set buys it. */
  readonly sellers: readonly string[];
  /** True when the upgrade is a scrap kit (fitted at a workshop for scrap, not bought). */
  readonly kit: boolean;
}

/** What a power needs before it can be used. */
export interface PowerFact {
  readonly id: string;
  /** The science that buys it, or null. */
  readonly science: string | null;
  /** The rank (2 or 3) the science needs, or null. */
  readonly rank: number | null;
  /** The upgrade a hack-type power needs first, or null. */
  readonly upgrade: string | null;
  /** The objects whose command set holds its button. */
  readonly hosts: readonly string[];
  /** True when some command set (a host's, or the shortcut bar's) holds a button for it. */
  readonly hasButton: boolean;
}

const tail = (id: string): string => id.replace(/^u2050\./, '');

export class RulesFacts {
  readonly objects: ReadonlyMap<string, Rec>;
  readonly commands: ReadonlyMap<string, Rec>;
  readonly commandSets: ReadonlyMap<string, Rec>;
  readonly upgrades: ReadonlyMap<string, Rec>;
  readonly powers: ReadonlyMap<string, Rec>;
  readonly sciences: ReadonlyMap<string, Rec>;
  readonly factions: ReadonlyMap<string, Rec>;
  readonly armors: ReadonlyMap<string, Rec>;
  readonly weapons: ReadonlyMap<string, Rec>;
  /** The ids of the objects whose command set holds a command, by command id. */
  private readonly holders = new Map<string, string[]>();
  /** The commands that buy an upgrade, by upgrade id: the command and the object whose set holds it. */
  private readonly sellerOf = new Map<string, { command: Rec; object: string }[]>();

  constructor(files: RulesFiles) {
    const index = (kind: string): Map<string, Rec> => new Map((files[kind]?.entries ?? []).map((e) => [String(e['id']), e as Rec]));
    this.objects = index('objects');
    this.commands = index('commands');
    this.commandSets = index('commandSets');
    this.upgrades = index('upgrades');
    this.powers = index('specialPowers');
    this.sciences = index('sciences');
    this.factions = index('factions');
    this.armors = index('armors');
    this.weapons = index('weapons');
    const set = (id: string | null | undefined): Rec | undefined => (id === null || id === undefined ? undefined : this.commandSets.get(id));
    const hold = (cmdId: string, holder: string): void => { const l = this.holders.get(cmdId) ?? []; if (!l.includes(holder)) l.push(holder); this.holders.set(cmdId, l); };
    for (const o of this.objects.values()) {
      for (const s of (set(o['commandSet'])?.['slots'] ?? []) as Rec[]) hold(String(s['command']), String(o['id']));
      // a set an upgrade swaps in is the object's buttons too (a general's Flight Deck): what only that set builds is still built there
      for (const c of (o['components'] ?? []) as Rec[]) {
        if (c['type'] !== 'upgrade.commandSet') continue;
        const cfg = (c['config'] ?? {}) as Rec;
        for (const id of [cfg['commandSet'], cfg['commandSetAlt']]) {
          for (const s of (set(typeof id === 'string' ? id : null)?.['slots'] ?? []) as Rec[]) hold(String(s['command']), String(o['id']));
        }
      }
    }
    // the shortcut bar of a faction holds its powers' buttons (a power with no host building)
    for (const f of this.factions.values()) {
      for (const s of (set(f['powerShortcutSet'])?.['slots'] ?? []) as Rec[]) hold(String(s['command']), `shortcut:${String(f['id'])}`);
    }
    for (const [cmdId, holders] of this.holders) {
      const c = this.commands.get(cmdId);
      const up = c?.['upgrade'];
      if ((c?.['action'] === 'playerUpgrade' || c?.['action'] === 'objectUpgrade') && typeof up === 'string') {
        for (const h of holders) { const l = this.sellerOf.get(up) ?? []; l.push({ command: c as Rec, object: h }); this.sellerOf.set(up, l); }
      }
    }
  }

  has(objectId: string): boolean { return this.objects.has(objectId); }

  label(id: string): string {
    return String((this.objects.get(id) ?? this.upgrades.get(id) ?? this.sciences.get(id))?.['label'] ?? tail(id));
  }

  /** The faction id (`u2050.FactionArgent`) an object belongs to, or ''. */
  factionOf(objectId: string): string { return String(this.objects.get(objectId)?.['faction'] ?? ''); }

  /** `Infantry`, `Vehicle`, `Aircraft` or `Building`, from the object's kinds. */
  kindOf(objectId: string): string {
    const k: string[] = this.objects.get(objectId)?.['kinds'] ?? [];
    if (k.includes('structure')) return 'Building';
    if (k.includes('aircraft')) return 'Aircraft';
    if (k.includes('infantry')) return 'Infantry';
    return 'Vehicle';
  }

  countsForVictory(objectId: string): boolean { return ((this.objects.get(objectId)?.['kinds'] ?? []) as string[]).includes('mpCountForVictory'); }

  /** The objects whose command set has a button that builds `objectId` (a production building, or a builder unit for a structure), by label, sorted. */
  builtAt(objectId: string): string[] {
    const out = new Set<string>();
    for (const [cmdId, holders] of this.holders) {
      const c = this.commands.get(cmdId);
      if (c === undefined || c['object'] !== objectId || (c['action'] !== 'unitBuild' && c['action'] !== 'dozerConstruct')) continue;
      for (const h of holders) if (this.objects.has(h)) out.add(this.label(h));
    }
    return [...out].sort();
  }

  /** What an object needs before it can be built, as words: `Foundry`, `Aggressive mode`, `Muster Point or Drill Yard`; one entry per prerequisite. */
  requires(objectId: string): string[] {
    const out: string[] = [];
    for (const p of (this.objects.get(objectId)?.['prerequisites'] ?? []) as Rec[]) {
      if (Array.isArray(p['anyOfObjects'])) out.push((p['anyOfObjects'] as string[]).map((i) => this.label(i)).join(' or '));
      else if (typeof p['upgrade'] === 'string') out.push(MODE_NAMES[p['upgrade']] ?? this.label(p['upgrade']));
    }
    return out;
  }

  /** The key of an object's `scrapPrice` component (it is bought with scrap, not money), or null for a money-priced object. */
  scrapPriceKey(objectId: string): string | null {
    const c = ((this.objects.get(objectId)?.['components'] ?? []) as Rec[]).find((x) => x['type'] === 'scrapPrice');
    return c === undefined ? null : String(c['key']);
  }

  /** The scrap kits an object carries (its `scrapKits` component), in order, and the objects that fit them. */
  kitsOf(objectId: string): { kits: KitFact[]; fitAt: string[] } {
    const c = ((this.objects.get(objectId)?.['components'] ?? []) as Rec[]).find((x) => x['type'] === 'scrapKits');
    if (c === undefined) return { kits: [], fitAt: [] };
    const kits = ((c['config']['kits'] ?? []) as Rec[]).map((k, index) => ({ upgrade: String(k['upgrade']), scrap: Number(k['scrap']), index }));
    return { kits, fitAt: ((c['config']['fitAt'] ?? []) as string[]).map((i) => this.label(i)) };
  }

  /** The upgrade ids a unit or building is changed by: named in its components, other than its own kits, the modes and the engine's. */
  upgradesAffecting(objectId: string): string[] {
    const o = this.objects.get(objectId);
    if (o === undefined) return [];
    const kit = new Set(this.kitsOf(objectId).kits.map((k) => k.upgrade));
    const needed = new Set(((o['prerequisites'] ?? []) as Rec[]).flatMap((p) => (typeof p['upgrade'] === 'string' ? [p['upgrade'] as string] : [])));
    const sold = new Set(this.researchesOf(objectId));
    const seen = new Set<string>();
    for (const c of (o['components'] ?? []) as Rec[]) {
      if (c['type'] === 'scrapKits') continue;
      for (const m of JSON.stringify(c).matchAll(/u2050\.Upgrade_\w+/g)) seen.add(m[0]);
    }
    return [...seen].filter((u) => this.upgrades.has(u) && !NOT_LISTED_UPGRADES.has(u) && !kit.has(u) && !needed.has(u) && !sold.has(u)).sort();
  }

  /** The upgrades an object's own command set buys (a building's research), in button order. */
  researchesOf(objectId: string): string[] {
    const slots = (this.commandSets.get(String(this.objects.get(objectId)?.['commandSet'] ?? ''))?.['slots'] ?? []) as Rec[];
    const out: string[] = [];
    for (const s of slots) {
      const c = this.commands.get(String(s['command']));
      if ((c?.['action'] === 'playerUpgrade' || c?.['action'] === 'objectUpgrade') && typeof c['upgrade'] === 'string' && !NOT_LISTED_UPGRADES.has(c['upgrade']) && !out.includes(c['upgrade'])) out.push(c['upgrade']);
    }
    return out;
  }

  /** An upgrade of the rules by id: its label, money cost, the objects that buy it, and whether it is a scrap kit. */
  upgrade(id: string): UpgradeFact | undefined {
    const u = this.upgrades.get(id);
    if (u === undefined) return undefined;
    const kit = [...this.objects.values()].some((o) => this.kitsOf(String(o['id'])).kits.some((k) => k.upgrade === id));
    const money = (u['cost'] as Rec | undefined)?.['money'];
    return { id, label: String(u['label']), money: typeof money === 'number' ? money : null, sellers: [...new Set((this.sellerOf.get(id) ?? []).map((s) => s.object))], kit };
  }

  /** The objects, by faction id, that buy an upgrade (with the command), for the double-charge check. */
  sellersOf(upgradeId: string): { command: string; object: string }[] {
    return (this.sellerOf.get(upgradeId) ?? []).map((s) => ({ command: String(s.command['id']), object: s.object }));
  }

  /** A power of the rules by its id (`u2050.Power_Blind`): what it needs and where its button is. */
  power(id: string): PowerFact | undefined {
    const p = this.powers.get(id);
    if (p === undefined) return undefined;
    const science = typeof p['requiredScience'] === 'string' ? (p['requiredScience'] as string) : null;
    const rank = science === null ? null : ((this.sciences.get(science)?.['prerequisites'] ?? []) as string[]).map((q) => /Science_Rank(\d+)$/.exec(q)?.[1]).filter((n): n is string => n !== undefined).map(Number)[0] ?? null;
    const buttons = [...this.commands.values()].filter((c) => c['specialPower'] === id || c['specialPower'] === id.replace('.Power_', '.Ability_'));
    const hosts = [...new Set(buttons.flatMap((c) => this.holders.get(String(c['id'])) ?? []))];
    const upgrade = buttons.map((c) => c['upgrade']).find((u): u is string => typeof u === 'string') ?? null;
    return { id, science, rank, upgrade, hosts, hasButton: hosts.length > 0 };
  }

  /**
   * The promotion cards that grant a science (`u2050.Science_Card_<Ladder>_R<rank>_<Card>` lists it in `grantsSciences`): the ladder (`Skyward`, `Standard`) and the rank each is bought at.
   * A power a card gives is bought there, not with the science's own (zero) points.
   */
  cardsGranting(scienceId: string): { ladder: string; rank: number }[] {
    const out: { ladder: string; rank: number }[] = [];
    for (const s of this.sciences.values()) {
      if (!((s['grantsSciences'] ?? []) as string[]).includes(scienceId)) continue;
      const m = /^u2050\.Science_Card_([A-Za-z]+)_R(\d+)_/.exec(String(s['id']));
      if (m !== null) out.push({ ladder: m[1]!, rank: Number(m[2]) });
    }
    return out.sort((a, b) => a.rank - b.rank || a.ladder.localeCompare(b.ladder));
  }

  /** The objects of one faction that the mode `upgradeId` unlocks (their prerequisites name it). */
  modeUnlocks(upgradeId: string, factionId: string): string[] {
    return [...this.objects.values()]
      .filter((o) => o['faction'] === factionId && ((o['prerequisites'] ?? []) as Rec[]).some((p) => p['upgrade'] === upgradeId))
      .map((o) => String(o['id']));
  }

  /** The objects of one faction the mode `upgradeId` changes (a component is triggered by it or requires it), other than looks. */
  modeChanges(upgradeId: string, factionId: string): string[] {
    return [...this.objects.values()]
      .filter((o) => o['faction'] === factionId && ((o['components'] ?? []) as Rec[]).some((c) => c['type'] !== 'upgrade.modelCondition' && (((c['config']?.['triggeredBy'] ?? []) as string[]).includes(upgradeId) || c['config']?.['requiresUpgrade'] === upgradeId)))
      .map((o) => String(o['id']));
  }
}
