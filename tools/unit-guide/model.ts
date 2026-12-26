// The 2050 unit guide as data: one view per faction, one entry per buildable unit and building (and each faction's starting headquarters), built from
// the shipped rules. Numbers come from the rules; words come from the rules' UI strings (which the content build writes from the design files). Where
// the two disagree, the rules' number is shown and the difference is listed on the card. Pure: GuideData in, Guide out.
import type { Component, FactionKey, GuideData, RArmor, RCommand, RObject, RWeapon } from './data';
import { FACTION_KEYS, FACTION_IDS, expectedEntryIds, factionKeyOf } from './data';
import { factionMechanics } from './mechanics';
import type { Mechanic } from './mechanics';

export type Kind = 'infantry' | 'vehicle' | 'aircraft' | 'structure';
export const KIND_LABEL: Readonly<Record<Kind, string>> = { infantry: 'Infantry', vehicle: 'Vehicle', aircraft: 'Aircraft', structure: 'Building' };

export interface Fact { label: string; value: string }
export type Tone = 'neutral' | 'accent' | 'warn' | 'ok' | 'err';
export interface Tag { text: string; tone: Tone; title?: string }
export interface WeaponView {
  name: string; damage: number; radius: number; type: string; typeLabel: string; range: number; minRange: number;
  everySec: number; clip: number; dps: number; targets: string; hitsAir: boolean; hitsGround: boolean; utility: boolean;
  /** A one-off blast at the unit itself (the Tick's bomb, the Trojan's charge): no rate of fire, the unit is spent. */
  blast: boolean;
  /** When this weapon is in use, if not always ("With Capacitor Banks", "In Defensive mode"). */
  when: string | null;
  notes: string[];
}
export interface AbilityView { name: string; icon: string | null; text: string; facts: Fact[]; kind: 'button' | 'tap' | 'weapon' }
export interface TraitView { text: string; facts: Fact[]; notInGame: boolean }
export interface UpgradeView { id: string; name: string; icon: string | null; desc: string; cost: string; where: string[] }
export interface Cell { key: string; label: string; pct: number | null }
export interface Threat { name: string; faction: string; anchor: string; perK: number }
export interface Entry {
  id: string; anchor: string; name: string; faction: FactionKey; kind: Kind; role: string; desc: string; icon: string | null;
  cost: number; buildSec: number; builtAt: { name: string; anchor: string | null }[]; requires: string[]; tags: Tag[];
  health: number; armour: string; armourNotes: string[]; takes: Cell[]; deals: Cell[] | null;
  speed: number | null; speedLabel: string | null; vision: number; power: string | null;
  weapons: WeaponView[]; abilities: AbilityView[]; traits: TraitView[];
  strong: string | null; weak: string | null; counter: string | null;
  upgrades: UpgradeView[]; kits: UpgradeView[]; builds: { name: string; anchor: string | null; icon: string | null }[]; researches: UpgradeView[]; powers: string[];
  threats: Threat[]; rework: string | null; textVsRules: string[]; search: string;
}
export interface PowerView { id: string; name: string; icon: string | null; desc: string; reloadSec: number; unlock: string; from: string[] }
export interface PromotionView { rank: string; items: { name: string; icon: string | null }[] }
export interface FactionUpgrade extends UpgradeView { time: number; affects: string[] }
export interface FactionView {
  key: FactionKey; name: string; identity: string; mechanics: Mechanic[];
  units: Entry[]; structures: Entry[]; upgrades: FactionUpgrade[]; kits: FactionUpgrade[]; powers: PowerView[]; promotions: PromotionView[];
  hidden: { name: string; reason: string }[]; reworkNote: string | null;
}
export interface Guide { factions: FactionView[]; entryIds: string[]; takesTypes: { key: string; label: string }[]; dealsClasses: { key: string; label: string }[] }

export interface Notes {
  frayRework: { source: string; faction: string; entries: Record<string, string> };
  hidden: Record<string, string>;
}

/** Plain names of the damage types the 2050 weapons use, in the order the cards list them. */
export const DAMAGE_LABEL: Readonly<Record<string, string>> = {
  smallArms: 'Bullets', armorPiercing: 'Anti-armour', explosion: 'Explosive', flame: 'Fire', laser: 'Energy', sniper: 'Sniper', jetMissiles: 'Air missiles',
  poison: 'Toxin', melee: 'Melee', radiation: 'Radiation', crush: 'Crush', disarm: 'Mine clearing', killGarrisoned: 'Garrison clearing', status: 'Disable',
};
/** Damage types that do no harm of their own; their weapons are tools (mine clearing, clearing a garrison), not damage. */
const UTILITY_TYPES = new Set(['disarm', 'killGarrisoned', 'status', 'surrender', 'hazardCleanup', 'subdualBuilding', 'subdualMissile', 'subdualVehicle']);
/** The target classes the Deals row reports, each the armour that class wears in the rules. */
export const DEALS_CLASSES: readonly { key: string; label: string; armour: string; air: boolean; structure: boolean }[] = [
  { key: 'infantry', label: 'Infantry', armour: 'u2050.Armor_Infantry', air: false, structure: false },
  { key: 'vehicle', label: 'Vehicles', armour: 'u2050.Armor_Vehicle', air: false, structure: false },
  { key: 'heavy', label: 'Tanks', armour: 'u2050.Armor_Heavy', air: false, structure: false },
  { key: 'aircraft', label: 'Aircraft', armour: 'u2050.Armor_Aircraft', air: true, structure: false },
  { key: 'structure', label: 'Buildings', armour: 'u2050.Armor_Structure', air: false, structure: true },
  { key: 'defence', label: 'Defences', armour: 'u2050.Armor_Defense', air: false, structure: true },
];
const ARMOUR_LABEL: Readonly<Record<string, string>> = {
  'u2050.Armor_Heavy': 'Heavy', 'u2050.Armor_Vehicle': 'Vehicle', 'u2050.Armor_Infantry': 'Infantry', 'u2050.Armor_InfantryCover': 'Infantry in cover',
  'u2050.Armor_InfantrySealed': 'Sealed suits', 'u2050.Armor_MachineInfantry': 'Machine', 'u2050.Armor_MachineInfantryCover': 'Machine in cover',
  'u2050.Armor_MachineShield': 'Shielded machine', 'u2050.Armor_MachineShieldCover': 'Shielded machine in cover', 'u2050.Armor_Aircraft': 'Aircraft',
  'u2050.Armor_AircraftDecoy': 'Aircraft with decoys', 'u2050.Armor_Drone': 'Drone', 'u2050.Armor_Defense': 'Defence', 'u2050.Armor_DefenseFortified': 'Fortified defence',
  'u2050.Armor_DefenseLattice': 'Lattice defence', 'u2050.Armor_Structure': 'Structure', 'u2050.Armor_StructureFortified': 'Fortified structure',
  'u2050.Armor_Wall': 'Wall', 'u2050.Armor_WallFortified': 'Fortified wall',
};
/** Upgrades the guide does not list as upgrades: the lobby modes (shown as modes) and the engine's own ranks and radar. */
const NOT_LISTED = new Set(['u2050.Upgrade_ModeAggressive', 'u2050.Upgrade_ModeDefensive', 'u2050.Upgrade_CommandRadar', 'u2050.Upgrade_Veteran', 'u2050.Upgrade_Elite', 'u2050.Upgrade_Heroic']);

const round = (n: number, places = 1): number => Math.round(n * 10 ** places) / 10 ** places;
const secs = (ms: number): string => `${round(ms / 1000)} s`;
const money = (n: number): string => `$${n.toLocaleString('en-US')}`;
/** `TwinCannon` becomes `Twin cannon`. */
export function humanize(pascal: string): string {
  const words = pascal.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(' ');
  return words.map((w, i) => (i === 0 || /^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase())).join(' ');
}
const tail = (id: string): string => id.replace(/^u2050\.(\w+?_)?/, '');
export const anchorOf = (id: string): string => id.replace(/^u2050\./, '').toLowerCase();
const cap = (s: string): string => (s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1));
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Lookups built once over the whole ruleset. */
class Index {
  readonly setUsers = new Map<string, string[]>();
  readonly producers = new Map<string, string[]>();
  readonly sellers = new Map<string, string[]>();
  readonly refs = new Map<string, Set<string>>();
  readonly scienceRank = new Map<string, string>();
  readonly hosts = new Map<string, string[]>();
  constructor(readonly d: GuideData) {
    for (const o of d.objects) if (o.commandSet !== null) this.push(this.setUsers, o.commandSet, o.id);
    for (const o of d.objects) {
      for (const cmd of this.commandsOf(o)) {
        if ((cmd.action === 'unitBuild' || cmd.action === 'dozerConstruct') && cmd.object !== null) this.push(this.producers, cmd.object, o.id);
        if ((cmd.action === 'playerUpgrade' || cmd.action === 'objectUpgrade') && cmd.upgrade !== null) this.push(this.sellers, cmd.upgrade, o.id);
      }
      const text = JSON.stringify({ c: o.components, p: o.prerequisites });
      for (const m of text.matchAll(/u2050\.Upgrade_\w+/g)) {
        let s = this.refs.get(m[0]);
        if (s === undefined) { s = new Set(); this.refs.set(m[0], s); }
        s.add(o.id);
      }
      for (const c of o.components) {
        const sp = c.config['specialPower'];
        if (typeof sp === 'string' && !(this.hosts.get(sp) ?? []).includes(o.id)) this.push(this.hosts, sp, o.id);
      }
    }
    for (const f of d.factions) {
      for (const s of f.purchaseScienceSets) {
        for (const cmd of this.commandsOfSet(s.commandSet)) {
          for (const sci of cmd.sciences) this.scienceRank.set(sci, this.rankName(sci) ?? `Rank ${s.rank}`);
        }
      }
    }
  }
  private push(m: Map<string, string[]>, k: string, v: string): void { const a = m.get(k); if (a === undefined) m.set(k, [v]); else if (!a.includes(v)) a.push(v); }
  commandsOfSet(setId: string | null): RCommand[] {
    const set = setId === null ? undefined : this.d.commandSets.get(setId);
    return (set?.slots ?? []).map((s) => this.d.commands.get(s.command)).filter((c): c is NonNullable<typeof c> => c !== undefined);
  }
  commandsOf(o: RObject): RCommand[] { return this.commandsOfSet(o.commandSet); }
  /** "Rank 8" for a science that names `u2050.Science_Rank8` among its prerequisites (the naming the help and the design use). */
  rankName(scienceId: string): string | null {
    const sci = this.d.sciences.get(scienceId);
    const r = sci?.prerequisites.map((p) => /Science_Rank(\d+)$/.exec(p)?.[1]).find((x) => x !== undefined);
    return r === undefined ? null : `Rank ${r}`;
  }
}

class Builder {
  readonly ix: Index;
  readonly entryIds: Set<string>;
  readonly kindOfId = new Map<string, Kind>();
  constructor(readonly d: GuideData, readonly notes: Notes) {
    this.ix = new Index(d);
    this.entryIds = new Set(expectedEntryIds(d.objects, d.factions));
  }
  str(key: string): string | null { return this.d.strings.get(key.toLowerCase()) ?? null; }
  name(id: string): string {
    const o = this.d.byId.get(id);
    return this.str(`${id}.name`) ?? o?.label ?? humanize(tail(id));
  }
  upgradeName(id: string): string { return this.str(`${id}.name`) ?? this.d.upgrades.get(id)?.label ?? humanize(tail(id)); }
  icon(id: string): string | null { return this.d.icons[id] ?? null; }
  anchorIfEntry(id: string): string | null { return this.entryIds.has(id) ? anchorOf(id) : null; }

  kindOf(o: RObject): Kind {
    if (o.kinds.includes('structure')) return 'structure';
    if (o.kinds.includes('aircraft')) return 'aircraft';
    if (o.kinds.includes('infantry')) return 'infantry';
    return 'vehicle';
  }
  health(o: RObject): number {
    const body = o.components.find((c) => c.type === 'body.active' || c.type === 'body.structure');
    return num(body?.config['maxHealth']) ?? 0;
  }
  speed(o: RObject): { speed: number; label: string } | null {
    const set = o.locomotorSets.find((s) => s.set === 'normal') ?? o.locomotorSets[0];
    const loco = set?.refs[0] === undefined ? undefined : this.d.locomotors.get(set.refs[0]);
    if (loco === undefined || loco.speed <= 0) return null;
    const air = loco.surfaces.includes('air');
    const s = loco.speed;
    const label = air ? (s <= 90 ? 'slow for an aircraft' : s <= 160 ? 'medium' : 'fast')
      : s <= 30 ? 'very slow' : s <= 40 ? 'slow' : s <= 55 ? 'medium' : s <= 72 ? 'fast' : 'very fast';
    return { speed: s, label };
  }

  /** The upgrade that turns a component on: the first of its `triggeredBy`, or the upgrade a `requiresUpgrade` names. */
  triggerOf(c: Component): string | null {
    const t = c.config['triggeredBy'];
    if (Array.isArray(t) && typeof t[0] === 'string') return t[0];
    const r = c.config['requiresUpgrade'];
    return typeof r === 'string' ? r : null;
  }
  whenLabel(upgradeId: string | null): string {
    if (upgradeId === 'u2050.Upgrade_ModeDefensive') return 'In Defensive mode';
    if (upgradeId === 'u2050.Upgrade_ModeAggressive') return 'In Aggressive mode';
    return upgradeId === null ? 'With an upgrade' : `With ${this.upgradeName(upgradeId)}`;
  }

  weapon(o: RObject, w: RWeapon, when: string | null): WeaponView {
    const every = (w.delayBetweenShotsMs.min + w.delayBetweenShotsMs.max) / 2 / 1000;
    const dmg = w.damage.primary;
    const clip = w.clipSize > 0 ? w.clipSize : 0;
    const cycle = clip > 0 ? ((clip - 1) * every * 1000 + w.clipReloadMs) / 1000 : every;
    const dps = cycle > 0 ? (dmg * (clip > 0 ? clip : 1)) / cycle : dmg;
    const t = new Set(w.targets);
    const hitsAir = t.has('airborneVehicle');
    const hitsGround = t.has('ground') || t.has('structure') || t.has('vehicle');
    const targets = t.has('mine') && t.size === 1 ? 'Mines'
      : t.has('structure') && t.size === 1 ? 'Buildings only'
        : t.has('vehicle') && t.size === 1 ? 'Vehicles only'
          : hitsAir && hitsGround ? 'Ground and air' : hitsAir ? 'Air only' : 'Ground';
    const notes: string[] = [];
    for (const b of w.bonuses) {
      if (b.condition === 'playerUpgrade') {
        const ups = o.components.filter((c) => c.type === 'upgrade.weaponBonus').map((c) => this.triggerOf(c)).filter((u): u is string => u !== null);
        const names = [...new Set(ups)].map((u) => this.upgradeName(u));
        notes.push(`+${b.percent - 100}% ${b.field === 'damage' ? 'damage' : b.field} with ${names.length > 0 ? names.join(' or ') : 'an upgrade'}`);
      }
    }
    if (w.damage.secondary > 0 && w.damage.secondaryRadius > 0) notes.push(`${w.damage.secondary} splash out to ${w.damage.secondaryRadius}`);
    return {
      name: humanize(tail(w.id)), damage: dmg, radius: w.damage.primaryRadius, type: w.damage.type, typeLabel: DAMAGE_LABEL[w.damage.type] ?? humanize(w.damage.type),
      range: w.range, minRange: w.minRange, everySec: round(every, 2), clip, dps: round(dps), targets, hitsAir, hitsGround,
      utility: UTILITY_TYPES.has(w.damage.type) || dmg <= 0, blast: w.damageDealtAtSelfPosition === true, when, notes,
    };
  }
  weapons(o: RObject): WeaponView[] {
    const out: WeaponView[] = [];
    const seen = new Set<string>();
    const base = o.weaponSets.find((s) => s.conditions.length === 0);
    for (const ref of base?.weapons ?? []) {
      const w = this.d.weapons.get(ref.ref);
      if (w !== undefined && !seen.has(w.id)) { seen.add(w.id); out.push(this.weapon(o, w, null)); }
    }
    for (const set of o.weaponSets.filter((s) => s.conditions.length > 0)) {
      let when: string;
      if (set.conditions.includes('playerUpgrade')) {
        const ups = o.components.filter((c) => c.type === 'upgrade.weaponSet').map((c) => this.triggerOf(c));
        when = this.whenLabel(ups[0] ?? null);
      } else if (set.conditions.includes('mineClearingDetail')) when = 'While clearing mines';
      else when = humanize(set.conditions.join(' '));
      for (const ref of set.weapons) {
        const w = this.d.weapons.get(ref.ref);
        if (w !== undefined && !seen.has(w.id)) { seen.add(w.id); out.push(this.weapon(o, w, when)); }
      }
    }
    return out;
  }
  armourOf(o: RObject): RArmor | undefined {
    const base = o.armorSets.find((s) => s.conditions.length === 0) ?? o.armorSets[0];
    return base === undefined ? undefined : this.d.armors.get(base.armor);
  }
  armourNotes(o: RObject): string[] {
    const out: string[] = [];
    const base = this.armourOf(o);
    // what the other armour changes, type by type ("Toxin 100 → 25%"), so the note says what it buys rather than naming another armour
    const change = (armor: string): string => {
      const alt = this.d.armors.get(armor);
      if (base === undefined || alt === undefined) return (ARMOUR_LABEL[armor] ?? humanize(tail(armor))).toLowerCase();
      const changed = Object.keys(DAMAGE_LABEL).filter((t) => !UTILITY_TYPES.has(t) && (alt.damagePercent[t] ?? 100) !== (base.damagePercent[t] ?? 100));
      if (changed.length === 0) return 'no change to the damage types shown';
      // a flat cut across many types reads better as one number ("about 25% less damage of every kind") than as seven pairs
      const ratios = changed.map((t) => (alt.damagePercent[t] ?? 100) / Math.max(1, base.damagePercent[t] ?? 100));
      const flat = changed.length >= 4 && ratios.every((r) => Math.abs(r - ratios[0]!) < 0.06) && ratios[0]! < 1;
      if (flat) return `about ${Math.round((1 - ratios[0]!) * 100)}% less damage of every kind`;
      return changed.map((t) => `${DAMAGE_LABEL[t]} ${base.damagePercent[t] ?? 100} → ${alt.damagePercent[t] ?? 100}%`).join(', ');
    };
    for (const s of o.armorSets.filter((a) => a.conditions.length > 0)) {
      if (s.conditions.includes('cover')) out.push(`Behind a wreck: ${change(s.armor)}`);
      else if (s.conditions.includes('playerUpgrade')) {
        const ups = o.components.filter((c) => c.type === 'upgrade.armorSet').map((c) => this.triggerOf(c));
        out.push(`${this.whenLabel(ups[0] ?? null)}: ${change(s.armor)}`);
      }
    }
    return out;
  }
  deals(weapons: WeaponView[]): Cell[] | null {
    const live = weapons.filter((w) => !w.utility);
    if (live.length === 0) return null;
    return DEALS_CLASSES.map((cls) => {
      const armour = this.d.armors.get(cls.armour);
      let best: number | null = null;
      for (const w of live) {
        const reach = cls.air ? w.hitsAir : w.hitsGround && (w.targets !== 'Vehicles only' || cls.key === 'vehicle' || cls.key === 'heavy') && (w.targets !== 'Buildings only' || cls.structure);
        if (!reach) continue;
        const pct = armour?.damagePercent[w.type] ?? 100;
        best = best === null ? pct : Math.max(best, pct);
      }
      return { key: cls.key, label: cls.label, pct: best };
    });
  }

  /** The design's ability lines for an entry, in order (`u2050.anvil.ability.1` ...). */
  abilityLines(id: string): string[] {
    const out: string[] = [];
    for (let i = 1; i < 40; i++) {
      const v = this.str(`${id}.ability.${i}`);
      if (v === null) break;
      out.push(v);
    }
    return out;
  }
  /** The ability line that describes a button, matched by its label (`Harpoon: ...`, `Taps an enemy ...` for Tap, `Hold to claim: ...` for Claim building). */
  matchLine(label: string, lines: readonly string[]): number {
    const stem = (w: string): string => w.toLowerCase().replace(/[^a-z]/g, '').replace(/s$/, '').replace(/e$/, '');
    const words = label.split(/\s+/).map(stem).filter((w) => w.length > 2 && w !== 'building');
    const exact = lines.findIndex((l) => l.toLowerCase().startsWith(label.toLowerCase()));
    if (exact >= 0) return exact;
    return lines.findIndex((l) => {
      const head = (l.includes(':') ? l.slice(0, l.indexOf(':')) : l).split(/\s+/).slice(0, 4).map(stem);
      return words.some((w) => head.includes(w));
    });
  }

  abilityFacts(o: RObject, power: string | null, kind: AbilityView['kind'], weaponSlot: string | null): Fact[] {
    const facts: Fact[] = [];
    const add = (label: string, v: number | null, unit = ''): void => { if (v !== null && v > 0) facts.push({ label, value: `${round(v)}${unit}` }); };
    const comps = kind === 'tap' ? o.components.filter((c) => c.type === 'tap') : o.components.filter((c) => power !== null && c.config['specialPower'] === power);
    for (const c of comps) {
      const k = c.config;
      switch (c.type) {
        case 'tether': add('Range', num(k['range'])); add('Holds', num(k['seconds']), ' s'); add('Breaks past', num(k['leash'])); break;
        case 'ramCharge': add('Lasts', num(k['seconds']), ' s'); add('Speed ×', num(k['speedFactor'])); break;
        case 'holdToClaim': add('Takes', num(k['seconds']), ' s'); add('Enemy infantry blocks within', num(k['contestRange'])); break;
        case 'pack': case 'unpack': add('Takes', num(k['seconds']), ' s'); break;
        case 'lineRun': add('Bombs', num(k['bombs'])); break;
        case 'overwatch': add('Primes in', num(k['primeSeconds']), ' s'); break;
        case 'brace': add('Shield arc', num(k['arcDegrees']), '°'); break;
        case 'specialAbility': { const t = num(k['preparationTimeMs']); add('Takes', t === null ? null : t / 1000, ' s'); break; }
        case 'perch': { const b = this.d.gameData.weaponBonuses.find((x) => x.condition === 'perched' && x.field === 'range'); if (b) facts.push({ label: 'Range', value: `+${b.percent - 100}%` }); break; }
        case 'tap': {
          add('Up to', num(k['limit']), ' Taps');
          const effect = k['effect'];
          if (effect === 'siphon') add('Siphons', num(k['ratePerSecond']), ' money/s');
          else if (effect === 'disable') { add('Off for', num(k['disableSeconds']), ' s'); add('Then on for', num(k['cooldownSeconds']), ' s'); }
          else if (effect === 'shell') { const p = num(k['periodTicks']); add('A shell every', p === null ? null : p / 30, ' s'); }
          else if (effect === 'power') add('Takes', num(k['percent']), '% of its power');
          break;
        }
        default: add('Range', num(k['range'])); add('Lasts', num(k['seconds']), ' s');
      }
    }
    if (kind === 'weapon' && weaponSlot !== null) {
      for (const set of o.weaponSets) {
        const ref = set.weapons.find((w) => w.slot === weaponSlot);
        const w = ref === undefined ? undefined : this.d.weapons.get(ref.ref);
        if (w !== undefined) { add('Damage', w.damage.primary); add('Radius', w.damage.primaryRadius); add('Range', w.range); break; }
      }
    }
    if (power !== null) {
      const p = this.d.powers.get(power);
      // a toggle (Brace, Overwatch, Perch) has a token reload of a second or two; only a real wait is worth a line
      if (p !== undefined && p.reloadMs >= 3000) facts.push({ label: 'Reload', value: secs(p.reloadMs) });
    }
    return facts;
  }

  /** "Help text says reload 20 s; the rules say 25 s." for each number a line states that the rules contradict. */
  compareText(name: string, text: string, facts: Fact[]): string[] {
    const out: string[] = [];
    const fact = (label: string): number | null => { const f = facts.find((x) => x.label === label); return f === undefined ? null : Number.parseFloat(f.value); };
    const reload = /reload (\d+(?:\.\d+)?) ?s\b/i.exec(text);
    const rr = fact('Reload');
    if (reload && rr !== null && Number(reload[1]) !== rr) out.push(`${name}: the text says reload ${reload[1]} s, the rules say ${rr} s`);
    const within = /\bwithin (\d+)\b/i.exec(text);
    const rg = fact('Range');
    if (within && rg !== null && Number(within[1]) !== rg) out.push(`${name}: the text says within ${within[1]}, the rules say range ${rg}`);
    return out;
  }

  entry(o: RObject): Entry {
    const faction = factionKeyOf(o.faction)!;
    const kind = this.kindOf(o);
    const key = o.id;
    const name = this.name(o.id);
    const lines = this.abilityLines(key);
    const used = new Set<number>();
    const textVsRules: string[] = [];
    const abilities: AbilityView[] = [];
    const powers: string[] = [];
    const researches: UpgradeView[] = [];
    const builds: Entry['builds'] = [];
    for (const cmd of this.ix.commandsOf(o)) {
      const label = this.str(`${cmd.id}.label`) ?? humanize(tail(cmd.id));
      if (cmd.action === 'unitBuild' || cmd.action === 'dozerConstruct') {
        if (cmd.object !== null && this.d.byId.has(cmd.object)) builds.push({ name: this.name(cmd.object), anchor: this.anchorIfEntry(cmd.object), icon: this.icon(cmd.object) });
        continue;
      }
      if ((cmd.action === 'playerUpgrade' || cmd.action === 'objectUpgrade') && cmd.upgrade !== null) {
        if (!NOT_LISTED.has(cmd.upgrade)) researches.push(this.upgradeView(cmd.upgrade, o.faction));
        continue;
      }
      const isPower = cmd.specialPower !== null && cmd.specialPower.startsWith('u2050.Power_');
      if (cmd.action === 'specialPower' && isPower && kind === 'structure') { powers.push(this.str(`${cmd.specialPower}.name`) ?? label); continue; }
      if (!['specialPower', 'tapBuilding', 'fireWeapon'].includes(cmd.action)) continue;
      const akind: AbilityView['kind'] = cmd.action === 'tapBuilding' ? 'tap' : cmd.action === 'fireWeapon' ? 'weapon' : 'button';
      const li = this.matchLine(label, lines.map((l, i) => (used.has(i) ? '' : l)));
      let text = '';
      if (li >= 0) {
        used.add(li);
        const line = lines[li]!;
        text = line.toLowerCase().startsWith(`${label.toLowerCase()}:`) ? cap(line.slice(label.length + 1).trim()) : line;
      } else text = this.str(`${cmd.id}.tip`) ?? (cmd.specialPower !== null ? this.str(`${cmd.specialPower}.desc`) ?? '' : '');
      const facts = this.abilityFacts(o, cmd.specialPower, akind, cmd.weaponSlot);
      textVsRules.push(...this.compareText(label, text, facts));
      const icon = this.icon(cmd.id) ?? (cmd.specialPower !== null ? this.icon(cmd.specialPower) : null);
      abilities.push({ name: label, icon, text, facts, kind: akind });
    }
    const deferred = new Set(this.d.draft.notEncoded.abilities.filter((a) => a.id === o.id && a.reason.startsWith('deferred')).map((a) => a.ability));
    const heat = o.components.find((c) => c.type === 'heat');
    const traits: TraitView[] = lines.filter((_, i) => !used.has(i)).map((text) => {
      const facts: Fact[] = [];
      if (heat !== undefined && /^Heat:/.test(text)) {
        const capN = num(heat.config['cap']);
        const per = num(heat.config['perShot']);
        if (capN !== null) facts.push({ label: 'Cap', value: String(capN) });
        if (capN !== null && per !== null && per > 0) facts.push({ label: 'From cold to cap', value: `about ${Math.ceil(capN / per)} shots` });
      }
      return { text, facts, notInGame: deferred.has(text) };
    });

    const weapons = this.weapons(o);
    const armour = this.armourOf(o);
    const sp = this.speed(o);
    const tags = this.tags(o, kind);
    const rework = this.notes.frayRework.entries[o.id] ?? null;
    if (rework !== null) tags.push({ text: 'Rework coming', tone: 'warn', title: 'Changes in the Fray rework (FI-6c)' });

    const upgradeIds = [...(this.ix.refs.entries())].filter(([, objs]) => objs.has(o.id)).map(([u]) => u);
    const sellsHere = new Set(researches.map((r) => r.id));
    const kitIds = new Set(this.kitsOf(o).map((k) => k.id));
    const upgrades = upgradeIds
      .filter((u) => !NOT_LISTED.has(u) && !sellsHere.has(u) && !kitIds.has(u) && this.d.upgrades.has(u) && !o.prerequisites.some((p) => p.upgrade === u))
      .map((u) => this.upgradeView(u, o.faction));

    const builtAt = (this.ix.producers.get(o.id) ?? []).map((p) => ({ name: this.name(p), anchor: this.anchorIfEntry(p) }));
    const requires: string[] = [];
    for (const p of o.prerequisites) {
      if (p.anyOfObjects !== undefined && p.anyOfObjects.length > 0) requires.push(p.anyOfObjects.map((x) => this.name(x)).join(' or '));
      if (p.upgrade !== undefined) requires.push(p.upgrade === 'u2050.Upgrade_ModeAggressive' ? 'Aggressive mode' : p.upgrade === 'u2050.Upgrade_ModeDefensive' ? 'Defensive mode' : this.upgradeName(p.upgrade));
    }
    const upkeep = o.components.find((c) => c.type === 'powerUpkeep');
    const draw = num(upkeep?.config['draw']);
    const power = o.energy.production > 0
      ? `Makes ${o.energy.production} power${o.energy.bonus > 0 ? ` (+${o.energy.bonus} upgraded)` : ''}`
      : o.energy.production < 0 ? `Uses ${-o.energy.production} power`
        : draw !== null && draw > 0 ? `Draws ${draw} power while it lives` : draw !== null && draw < 0 ? `Supplies ${-draw} power in the field` : null;

    const entry: Entry = {
      id: o.id, anchor: anchorOf(o.id), name, faction, kind,
      role: this.str(`${key}.role`) ?? this.supportRole(faction, name) ?? '', desc: this.str(`${key}.desc`) ?? '', icon: this.icon(o.id),
      cost: o.cost.money, buildSec: o.cost.buildTimeSec, builtAt, requires, tags,
      health: this.health(o), armour: armour === undefined ? '' : ARMOUR_LABEL[armour.id] ?? humanize(tail(armour.id)), armourNotes: this.armourNotes(o),
      takes: [], deals: this.deals(weapons),
      speed: sp?.speed ?? null, speedLabel: sp?.label ?? null, vision: o.vision.range, power,
      weapons, abilities, traits,
      strong: this.str(`${key}.strong`), weak: this.str(`${key}.weak`), counter: this.str(`${key}.counter`),
      upgrades, kits: this.kitsOf(o), builds, researches, powers,
      threats: [], rework, textVsRules, search: '',
    };
    return entry;
  }

  /** The design's one-line role of a support entry (walls, the Herald), which the strings do not carry. */
  supportRole(k: FactionKey, name: string): string | null {
    return this.d.design[k].support.find((s) => s.name === name)?.role ?? null;
  }

  tags(o: RObject, kind: Kind): Tag[] {
    const t: Tag[] = [];
    const comp = (type: string): Component | undefined => o.components.find((c) => c.type === type);
    if (this.d.factions.some((f) => f.startingBuilding === o.id)) t.push({ text: 'HQ', tone: 'accent', title: 'Every game starts with it' });
    if (o.prerequisites.some((p) => p.upgrade === 'u2050.Upgrade_ModeAggressive')) t.push({ text: 'Aggressive mode', tone: 'accent', title: 'Only a player who picked Aggressive in the lobby can build it' });
    if (o.kinds.includes('fsSuperweapon')) t.push({ text: 'Superweapon', tone: 'err' });
    if (o.kinds.includes('hero')) t.push({ text: 'Hero', tone: 'accent' });
    if (o.maxSimultaneousOfType > 0) t.push({ text: `Limit ${o.maxSimultaneousOfType}`, tone: 'neutral', title: `At most ${o.maxSimultaneousOfType} per player` });
    const stealth = o.components.find((c) => c.type === 'stealth' && c.config['innateStealth'] === true);
    if (stealth !== undefined) {
      const forb = (stealth.config['stealthForbiddenConditions'] as string[] | undefined) ?? [];
      t.push({ text: 'Stealth', tone: 'neutral', title: forb.includes('moving') ? 'Hidden while it stands still, unless a detector is near' : forb.length > 0 ? 'Hidden until it fires, unless a detector is near' : 'Always hidden, unless a detector is near' });
    }
    const det = comp('stealthDetector');
    if (det !== undefined) t.push({ text: 'Detector', tone: 'neutral', title: `Reveals stealthed units within ${num(det.config['detectionRange']) ?? '?'}` });
    if (o.kinds.includes('hacker')) t.push({ text: 'Hacker', tone: 'neutral', title: 'Can sit in the headquarters to power the hack, or Tap an enemy building' });
    if (o.components.some((c) => c.type === 'aura' && c.config['condition'] === 'mesh')) t.push({ text: 'Mesh node', tone: 'neutral', title: 'Projects the Mesh: Argent units nearby get more weapon range' });
    if (comp('heat') !== undefined) t.push({ text: 'Heat', tone: 'neutral', title: 'Hits harder as it heats up; burns itself and nearby Kiln units at the cap' });
    const tr = comp('container.transport');
    if (tr !== undefined) t.push({ text: `Carries ${num(tr.config['containMax']) ?? '?'}`, tone: 'neutral' });
    const ga = comp('container.garrison');
    if (ga !== undefined) t.push({ text: `Holds ${num(ga.config['containMax']) ?? '?'}`, tone: 'neutral', title: 'Infantry can garrison it' });
    if (o.kinds.includes('fsBaseDefense')) t.push({ text: 'Defence', tone: 'neutral' });
    if (o.kinds.includes('defensiveWall')) t.push({ text: 'Wall', tone: 'neutral' });
    if (kind !== 'structure' && o.kinds.includes('dozer')) t.push({ text: 'Builder', tone: 'neutral' });
    if (o.kinds.includes('harvester')) t.push({ text: 'Harvester', tone: 'neutral' });
    return t;
  }

  /** An upgrade as a card lists it; `faction` keeps "where" to that faction's own buildings (Base Stealth is sold at every headquarters). */
  upgradeView(id: string, faction: string): UpgradeView {
    const u = this.d.upgrades.get(id);
    return {
      id, name: this.upgradeName(id), icon: this.icon(id), desc: this.str(`${id}.desc`) ?? '',
      cost: u === undefined ? '' : u.cost.money > 0 ? money(u.cost.money) : 'Free',
      where: (this.ix.sellers.get(id) ?? []).filter((s) => this.d.byId.get(s)?.faction === faction).map((s) => this.name(s)),
    };
  }
  kitsOf(o: RObject): UpgradeView[] {
    const c = o.components.find((x) => x.type === 'scrapKits');
    if (c === undefined) return [];
    const at = ((c.config['fitAt'] as string[] | undefined) ?? []).map((x) => this.name(x));
    return ((c.config['kits'] as { upgrade: string; scrap: number }[] | undefined) ?? []).map((k) => ({ ...this.upgradeView(k.upgrade, o.faction), cost: `${k.scrap} scrap`, where: at }));
  }

  /** The other factions' units that take a target down fastest for their money: best weapon's damage a second against its armour, per $1,000. */
  threats(target: Entry, all: readonly Entry[]): Threat[] {
    const o = this.d.byId.get(target.id)!;
    const armour = this.armourOf(o);
    const air = target.kind === 'aircraft';
    const out: Threat[] = [];
    for (const a of all) {
      if (a.faction === target.faction || a.kind === 'structure' || a.cost <= 0) continue;
      let best = 0;
      for (const w of a.weapons) {
        if (w.utility || w.blast || w.when !== null) continue;
        const reach = air ? w.hitsAir : w.hitsGround && (w.targets !== 'Buildings only' || target.kind === 'structure') && (w.targets !== 'Vehicles only' || target.kind === 'vehicle');
        if (!reach) continue;
        best = Math.max(best, w.dps * ((armour?.damagePercent[w.type] ?? 100) / 100));
      }
      if (best > 0) out.push({ name: a.name, faction: a.faction, anchor: a.anchor, perK: round((best / a.cost) * 1000) });
    }
    return out.sort((x, y) => y.perK - x.perK || x.name.localeCompare(y.name)).slice(0, 3);
  }

  /** The design's order for a faction's entries (its units, then its structures, then its support), so the page reads like the help. */
  orderOf(k: FactionKey): Map<string, number> {
    const doc = this.d.design[k];
    const ids = [...doc.units, ...doc.structures, ...(doc.support ?? [])].map((e) => `u2050.${e.name.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join('')}`);
    return new Map(ids.map((id, i) => [id, i]));
  }

  powersOf(k: FactionKey, entries: readonly Entry[]): PowerView[] {
    const f = this.d.factions.find((x) => x.id === FACTION_IDS[k])!;
    const ids: string[] = [];
    const needs = new Map<string, string>();
    const sets = [f.powerShortcutSet, ...entries.map((e) => this.d.byId.get(e.id)!.commandSet)];
    for (const s of sets) {
      for (const cmd of this.ix.commandsOfSet(s)) {
        if (cmd.specialPower === null || !cmd.specialPower.startsWith('u2050.Power_')) continue;
        if (!ids.includes(cmd.specialPower)) ids.push(cmd.specialPower);
        if (cmd.upgrade !== null) needs.set(cmd.specialPower, cmd.upgrade);
      }
    }
    return ids.map((id) => {
      const p = this.d.powers.get(id);
      const from = (this.ix.hosts.get(id) ?? []).filter((h) => this.entryIds.has(h)).map((h) => this.name(h));
      const sci = p?.requiredScience ?? null;
      const up = needs.get(id);
      const unlock = sci !== null ? `${this.ix.scienceRank.get(sci) ?? 'Promotion'}: ${this.d.sciences.get(sci)?.label ?? humanize(tail(sci))}`
        : up !== undefined ? `Buy ${this.upgradeName(up)}`
          : from.length > 0 && !from.every((n) => entries.find((e) => e.name === n)?.tags.some((t) => t.text === 'HQ')) ? `Build the ${from.join(' or ')}` : 'Ready from the start';
      return { id, name: this.str(`${id}.name`) ?? humanize(tail(id)), icon: this.icon(id), desc: this.str(`${id}.desc`) ?? '', reloadSec: round((p?.reloadMs ?? 0) / 1000), unlock, from };
    });
  }

  promotionsOf(k: FactionKey): PromotionView[] {
    const f = this.d.factions.find((x) => x.id === FACTION_IDS[k])!;
    return f.purchaseScienceSets.map((s) => {
      const cmds = this.ix.commandsOfSet(s.commandSet);
      const sci = cmds.flatMap((c) => c.sciences);
      const rank = (sci[0] !== undefined ? this.ix.rankName(sci[0]) : null) ?? `Rank ${s.rank}`;
      // "Barrage 1", "Barrage 2", "Barrage 3" read as one line, "Barrage 1–3", with the first level's picture
      const items: { name: string; icon: string | null; base: string; levels: string[] }[] = [];
      for (const x of sci) {
        const label = this.d.sciences.get(x)?.label ?? humanize(tail(x));
        const m = /^(.*\S)\s+(\d+)$/.exec(label);
        const base = m?.[1] ?? label;
        const hit = m === null ? undefined : items.find((i) => i.base === base && i.levels.length > 0);
        if (hit !== undefined) hit.levels.push(m![2]!);
        else items.push({ name: label, icon: this.icon(x), base, levels: m === null ? [] : [m[2]!] });
      }
      return { rank, items: items.map((i) => ({ name: i.levels.length > 1 ? `${i.base} ${i.levels[0]}–${i.levels[i.levels.length - 1]}` : i.name, icon: i.icon })) };
    });
  }

  factionUpgrades(entries: readonly Entry[]): { upgrades: FactionUpgrade[]; kits: FactionUpgrade[] } {
    const upgrades: FactionUpgrade[] = [];
    const kits: FactionUpgrade[] = [];
    // only this faction's own entries: a shared upgrade (Base Stealth) is referenced by every faction's headquarters
    const mine = new Set(entries.map((e) => e.id));
    const affects = (id: string, exclude: readonly string[]): string[] => [...(this.ix.refs.get(id) ?? [])]
      .filter((x) => mine.has(x) && !exclude.includes(this.name(x))).map((x) => this.name(x));
    for (const e of entries) {
      for (const r of e.researches) {
        if (upgrades.some((u) => u.id === r.id)) continue;
        upgrades.push({ ...r, time: this.d.upgrades.get(r.id)?.cost.buildTimeSec ?? 0, affects: affects(r.id, r.where) });
      }
      for (const kt of e.kits) {
        if (kits.some((u) => u.id === kt.id)) continue;
        const takers = entries.filter((x) => x.kits.some((y) => y.id === kt.id)).map((x) => x.name);
        kits.push({ ...kt, time: 0, affects: takers });
      }
    }
    return { upgrades, kits };
  }
}

/** Every search word of an entry, lower case. */
function searchText(e: Entry, factionName: string): string {
  return [
    e.name, e.role, e.desc, KIND_LABEL[e.kind], factionName, e.armour, ...e.tags.map((t) => t.text), ...e.weapons.map((w) => `${w.name} ${w.typeLabel} ${w.targets}`),
    ...e.abilities.map((a) => `${a.name} ${a.text}`), ...e.traits.map((t) => t.text), e.strong ?? '', e.weak ?? '', e.counter ?? '',
    ...e.upgrades.map((u) => u.name), ...e.kits.map((u) => u.name), ...e.researches.map((u) => u.name), ...e.powers, ...e.builds.map((b) => b.name), e.rework ?? '',
  ].join(' ').toLowerCase().replace(/\s+/g, ' ');
}

/** The whole guide from the shipped data and the hand-written notes. */
export function buildGuide(d: GuideData, notes: Notes): Guide {
  const b = new Builder(d, notes);
  const ids = expectedEntryIds(d.objects, d.factions);
  const all = ids.map((id) => b.entry(d.byId.get(id)!));
  // the Takes row lists every damage type a shipped weapon of these entries deals, utility types aside, in the label table's order
  const usedTypes = new Set(all.flatMap((e) => e.weapons.filter((w) => !w.utility).map((w) => w.type)));
  const takesTypes = Object.keys(DAMAGE_LABEL).filter((t) => usedTypes.has(t)).map((key) => ({ key, label: DAMAGE_LABEL[key]! }));
  for (const e of all) {
    const armour = b.armourOf(d.byId.get(e.id)!);
    e.takes = takesTypes.map((t) => ({ key: t.key, label: t.label, pct: armour?.damagePercent[t.key] ?? null }));
    e.threats = b.threats(e, all);
  }
  const factions = FACTION_KEYS.map((k): FactionView => {
    const order = b.orderOf(k);
    const mine = all.filter((e) => e.faction === k).sort((x, y) => (order.get(x.id) ?? 999) - (order.get(y.id) ?? 999) || x.name.localeCompare(y.name));
    const name = d.factions.find((f) => f.id === FACTION_IDS[k])?.label ?? k;
    for (const e of mine) e.search = searchText(e, name);
    const { upgrades, kits } = b.factionUpgrades(mine);
    const hidden = d.draft.hidden.filter((h) => factionKeyOf(d.byId.get(h.id)?.faction ?? '') === k).map((h) => ({ name: b.name(h.id), reason: notes.hidden[h.id] ?? h.reason }));
    return {
      key: k, name, identity: b.str(`u2050.faction${k.replace(/-/g, '')}.desc`) ?? d.design[k].faction.identity,
      mechanics: factionMechanics(k, d, (id) => b.name(id), (id) => b.upgradeName(id)),
      units: mine.filter((e) => e.kind !== 'structure'), structures: mine.filter((e) => e.kind === 'structure'),
      upgrades, kits, powers: b.powersOf(k, mine), promotions: b.promotionsOf(k), hidden,
      reworkNote: k === 'fray' ? notes.frayRework.faction : null,
    };
  });
  return { factions, entryIds: ids, takesTypes, dealsClasses: DEALS_CLASSES.map((c) => ({ key: c.key, label: c.label })) };
}

/** The ids the rules expect that the guide does not show: empty when every entry is covered. */
export function missingEntries(guide: Guide, d: GuideData): string[] {
  const shown = new Set(guide.factions.flatMap((f) => [...f.units, ...f.structures].map((e) => e.id)));
  return expectedEntryIds(d.objects, d.factions).filter((id) => !shown.has(id));
}
