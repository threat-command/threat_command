// The balance harness's event collector: one match's sim events in, per-side and per-template numbers out. Pure (no sim, no ruleset): templates, costs and relations come in through callbacks, so a
// test feeds it hand-written events. Everything is counted from events, never guessed from snapshots.
import type { LoggedCommand, SimEvent } from '@threat-command/sim';
import { StatsTracker, classOf } from '../../../client/src/ui/endStats';
import type { PlayerStats } from '../../../client/src/ui/endStats';
import { UseTracker, acceptedPresses, emptyUse } from './useTrack';
import type { SideUse, UseEnv } from './useTrack';
import type { Wave } from './endgame';

export interface BuildTiming { count: number; firstAt: number; lastAt: number; /** Sum of the ticks, so a mean is exact and merges. */ sumAt: number }
export interface TemplateTally {
  /** Objects of this template that appeared for this side (start objects, built ones and captured ones). */
  created: number;
  /** How many of `created` the side had when the match began (tick 0: its starting headquarters, harvesters, dozers). Never counted in `SideRecord.built`; the harness's "Never built" and RU1 count them as fielded. Absent in recordings made before it existed. */
  started?: number;
  damageDealt: number;
  /** Cost of the enemy objects this template killed. */
  valueKilled: number;
  kills: number;
  /** Cost of the objects of this template that died, and how many. */
  valueLost: number;
  deaths: number;
}
export interface SideRecord {
  player: number;
  faction: string;
  stats: PlayerStats;
  moneySpent: number;
  /** Every positive money change by its reason (supply, crate, refund, bounty ...): the Fray earn by other means than supply deliveries. */
  income: Record<string, number>;
  built: Record<string, BuildTiming>;
  /** First tick this side damaged an enemy object, or null. */
  firstAttackTick: number | null;
  upgrades: number;
  upgradeList: Record<string, number>;
  sciences: number;
  /** The highest player rank level the side reached (1 = the first rank). */
  rank: number;
  powersFired: number;
  powerList: Record<string, number>;
  /** Every `powerChanged` event that had `brownOut` set. Null Directive emits one each time a unit with power upkeep is made or dies, so this over-counts: read `brownOutEntries` for transitions. */
  brownOuts: number;
  /** Transitions from not browned out to browned out. */
  brownOutEntries: number;
  /** Ticks spent browned out, in total and at brown-out tier 3 (a faction with `brownoutTiers`; 0 for the others). The share of time is these over the match's ticks. */
  brownOutTicks: number;
  brownOutTier3Ticks: number;
  /** One sample per whole game minute, taken at the end of the minute (`sampleMinute`). */
  minutes: MinuteSample[];
  templates: Record<string, TemplateTally>;
  damageDealt: number;
  valueKilled: number;
  valueLost: number;
  /** Damage this side dealt to enemy structures, and the last tick it hit one (null: never). */
  structureDamage: number;
  lastStructureHitTick: number | null;
  /** The attack waves the AI sent for this side (endgame.ts). Empty when the run gave no command log. */
  waves: Wave[];
  /** The side's army and victory structures at the end of the game, or null when the run gave none. */
  standing: StandingState | null;
  /** Roster use (RU1 to RU6, rosterUse.ts): what the side did with its roster, counted from events. Empty when the recorder had no `use` environment. */
  use: SideUse;
  /** The side's general: a key of the game's generals, or `standard` for a faction with generals that played none. Absent for a faction without generals and in records made before generals. */
  general?: string;
  /** The tick each player rank above the first was reached (`rankChanged`; a jump over a rank gives each rank passed the same tick). Absent in records made before it existed. */
  rankAt?: Record<number, number>;
  /** The player upgrades the side owned before the first tick (a skirmish mode's or a general's: granted from tick 0, so no `upgradeCompleted` shows them). Absent in records made before it existed. */
  startUpgrades?: string[];
  /** Each science the side bought with purchase points (`sciencePurchased`), with how many times. Absent in records made before it existed. */
  scienceList?: Record<string, number>;
}
/** One whole minute of one side. `supply` is the supply money delivered during the minute; the rest is read from the world at its end. */
export interface MinuteSample {
  /** 1 = the first minute. */
  minute: number;
  supply: number;
  /** Every positive money change during the minute by reason (supply included), so the income after the stashes run out can be told by source. */
  income: Record<string, number>;
  /** Supply centres the side owns and Haulers/Totes/Ferries/Tinkers (anything with a supply truck) it has alive, free spawns included. */
  centres: number;
  harvesters: number;
  /** A supply warehouse with stock a harvester of the side may use lies within that harvester's scan distance. */
  stock: boolean;
  /** Boxes in the stocked warehouses within a harvester's scan distance of the side's supply centres, harvesters or not (0 with no centre); null before a harvester has shown the distance. Absent in runs recorded before it existed. */
  stockLeft?: number | null;
  /** The same count within the harvester's own scan distance (not the AI's doubled one) of a centre: the home dock. Absent in runs recorded before it existed. */
  homeStock?: number | null;
  /** Money in the bank and excess power (production - consumption) at the end of the minute. */
  bank: number;
  excess: number;
  /** The side's army at the end of the minute: the cost of its live units. */
  army: number;
  /** Live structures that count for victory (`mpCountForVictory`) at the end of the minute. */
  victoryStructures: number;
}
/** What the harness reads from the world once a minute for one side (`sampleMinute`). */
export interface MinuteProbe { player: number; centres: number; harvesters: number; stock: boolean; stockLeft: number | null; homeStock: number | null; bank: number; excess: number; army: number; victoryStructures: number }
/** Where a side stood when the game ended (timeout or elimination): its army and the structures that count for victory. */
export interface StandingState { army: number; victoryStructures: number }

/** The first minute is the first trip (every Argent side delivers nothing in it, 36 of 36 on the 96 set), so stall minutes count from this minute on. */
export const STALL_FROM = 2;
/** A minute the side could have earned in: a centre, a harvester and stock within reach. */
export const isEarningMinute = (m: MinuteSample): boolean => m.minute >= STALL_FROM && m.centres > 0 && m.harvesters > 0 && m.stock;
/** A stall minute: an earning minute with no supply delivered all minute. */
export const isStallMinute = (m: MinuteSample): boolean => isEarningMinute(m) && m.supply === 0;

/** The idle-bank window (game minutes, inclusive) and its two limits: excess power below `IDLE_BANK_POWER` while more than `IDLE_BANK_MONEY` sits in the bank. */
export const IDLE_BANK_FROM = 2;
export const IDLE_BANK_TO = 8;
export const IDLE_BANK_POWER = 10;
export const IDLE_BANK_MONEY = 1000;
export const isIdleBank = (m: MinuteSample): boolean => m.minute >= IDLE_BANK_FROM && m.minute <= IDLE_BANK_TO && m.excess < IDLE_BANK_POWER && m.bank > IDLE_BANK_MONEY;

export interface PairCell { kills: number; damage: number }
export interface Recording {
  sides: SideRecord[];
  /** `killer template>victim template` : kills and damage. Same-side hits (friendly fire, a defeated player's cleanup) are not recorded. */
  matrix: Record<string, PairCell>;
  gameOverTick: number | null;
  winners: number[] | null;
  defeatedAt: Record<number, number>;
  /** Every template that appeared: its cost and whether it counts as a unit or a structure. */
  templates: Record<string, { cost: number; cls: 'unit' | 'structure' }>;
}

export interface RecorderEnv {
  kindsOf(template: string): readonly string[];
  costOf(template: string): number;
  relation(a: number, b: number): 'allies' | 'enemies' | 'neutral';
  /** The roster-use counting (useTrack.ts) runs only when this is given. */
  use?: UseEnv;
}

const newTally = (): TemplateTally => ({ created: 0, damageDealt: 0, valueKilled: 0, kills: 0, valueLost: 0, deaths: 0 });

export class MatchRecorder {
  private readonly stats: StatsTracker;
  private readonly obj = new Map<number, { template: string; owner: number; cost: number; counts: boolean; structure: boolean }>();
  private readonly sides = new Map<number, SideRecord>();
  private readonly matrix = new Map<string, PairCell>();
  private readonly defeated = new Map<number, number>();
  private readonly info = new Map<string, { cost: number; cls: 'unit' | 'structure' }>();
  private gameOverTick: number | null = null;
  /** Per side: supply delivered in the minute now running, and the brown-out state since a tick. */
  private readonly supplyNow = new Map<number, number>();
  private readonly incomeNow = new Map<number, Record<string, number>>();
  private readonly power = new Map<number, { on: boolean; tier: number; since: number }>();
  private winners: number[] | null = null;
  private readonly useTrack: UseTracker | null;

  constructor(private readonly env: RecorderEnv, factions: readonly { player: number; faction: string; general?: string }[]) {
    this.stats = new StatsTracker((t) => env.kindsOf(t), (a, b) => env.relation(a, b));
    this.useTrack = env.use === undefined ? null : new UseTracker(env.use, factions.map((f) => f.player));
    for (const f of factions) {
      this.sides.set(f.player, {
        player: f.player, faction: f.faction, stats: this.stats.statsOf(f.player), moneySpent: 0, income: {}, built: {}, firstAttackTick: null, upgrades: 0, upgradeList: {}, sciences: 0, rank: 1, powersFired: 0, powerList: {}, brownOuts: 0, brownOutEntries: 0, brownOutTicks: 0, brownOutTier3Ticks: 0, minutes: [],
        templates: {}, damageDealt: 0, valueKilled: 0, valueLost: 0, structureDamage: 0, lastStructureHitTick: null, waves: [], standing: null, use: emptyUse(),
        ...(f.general === undefined ? {} : { general: f.general }),
      });
    }
  }

  private side(p: number): SideRecord | undefined { return this.sides.get(p); }
  private tally(s: SideRecord, template: string): TemplateTally { return (s.templates[template] ??= newTally()); }
  private cell(key: string): PairCell { let c = this.matrix.get(key); if (c === undefined) { c = { kills: 0, damage: 0 }; this.matrix.set(key, c); } return c; }
  private noteBuilt(s: SideRecord, template: string, tick: number): void {
    const b = s.built[template];
    if (b === undefined) s.built[template] = { count: 1, firstAt: tick, lastAt: tick, sumAt: tick };
    else { b.count++; b.lastAt = tick; b.sumAt += tick; }
  }

  /** One step's events; `commands` are the commands the step ran (the command log's new entries), read for the presses the sim does not announce (`acceptedPresses`). */
  ingest(stepEvents: readonly SimEvent[], commands: readonly LoggedCommand[] = []): void {
    const pressed = this.env.use === undefined || commands.length === 0 ? [] : acceptedPresses(commands, stepEvents, this.env.use);
    const events = pressed.length === 0 ? stepEvents : [...pressed, ...stepEvents];
    this.stats.ingest(stepEvents);
    this.useTrack?.ingest(events);
    this.noteRanksAndCards(events);
    for (const e of events) {
      switch (e.type) {
        case 'objectCreated': {
          const cls = classOf(this.env.kindsOf(e.template));
          const counts = cls !== 'other';
          if (cls !== 'other' && !this.info.has(e.template)) this.info.set(e.template, { cost: this.env.costOf(e.template), cls });
          this.obj.set(e.id, { template: e.template, owner: e.owner, cost: this.env.costOf(e.template), counts, structure: cls === 'structure' });
          const s = this.side(e.owner);
          if (s !== undefined && counts) { const t = this.tally(s, e.template); t.created++; if (e.tick <= 0) t.started = (t.started ?? 0) + 1; }
          break;
        }
        case 'unitProduced': {
          const o = this.obj.get(e.id);
          const s = o === undefined ? undefined : this.side(o.owner);
          if (o !== undefined && s !== undefined && o.counts) this.noteBuilt(s, o.template, e.tick);
          break;
        }
        case 'constructionCompleted': {
          const o = this.obj.get(e.id);
          const s = o === undefined ? undefined : this.side(o.owner);
          if (o !== undefined && s !== undefined && e.builder !== null && o.counts) this.noteBuilt(s, o.template, e.tick);
          break;
        }
        case 'damaged': {
          if (e.source === null) break;
          const src = this.obj.get(e.source);
          const vic = this.obj.get(e.victim);
          if (src === undefined || vic === undefined || !src.counts || src.owner === vic.owner || this.env.relation(src.owner, vic.owner) !== 'enemies') break;
          const s = this.side(src.owner);
          if (s === undefined) break;
          s.damageDealt += e.amount;
          this.tally(s, src.template).damageDealt += e.amount;
          this.cell(`${src.template}>${vic.template}`).damage += e.amount;
          if (s.firstAttackTick === null) s.firstAttackTick = e.tick;
          if (vic.structure) { s.structureDamage += e.amount; s.lastStructureHitTick = e.tick; }
          break;
        }
        case 'objectDied': {
          const v = this.obj.get(e.victim);
          if (v === undefined || !v.counts) break;
          // a defeated player's remaining objects are killed by the rules, not by the enemy: not a loss
          if (e.killer === null && this.defeated.has(v.owner)) break;
          const vs = this.side(v.owner);
          if (vs !== undefined) { const t = this.tally(vs, v.template); t.deaths++; t.valueLost += v.cost; vs.valueLost += v.cost; }
          const k = e.killer === null ? undefined : this.obj.get(e.killer);
          if (k !== undefined && k.counts && k.owner !== v.owner && this.env.relation(k.owner, v.owner) === 'enemies') {
            const ks = this.side(k.owner);
            if (ks !== undefined) { const t = this.tally(ks, k.template); t.kills++; t.valueKilled += v.cost; ks.valueKilled += v.cost; }
            this.cell(`${k.template}>${v.template}`).kills++;
          }
          break;
        }
        case 'moneyChanged': {
          const s = this.side(e.player);
          if (s !== undefined && e.delta < 0) s.moneySpent += -e.delta;
          else if (s !== undefined && e.delta > 0) {
            s.income[e.reason] = (s.income[e.reason] ?? 0) + e.delta;
            const now = this.incomeNow.get(e.player) ?? this.incomeNow.set(e.player, {}).get(e.player)!;
            now[e.reason] = (now[e.reason] ?? 0) + e.delta;
            if (e.reason === 'supply') this.supplyNow.set(e.player, (this.supplyNow.get(e.player) ?? 0) + e.delta);
          }
          break;
        }
        case 'upgradeCompleted': {
          const s = this.side(e.player);
          if (s !== undefined) { s.upgrades++; s.upgradeList[e.upgrade] = (s.upgradeList[e.upgrade] ?? 0) + 1; }
          break;
        }
        case 'rankChanged': { const s = this.side(e.player); if (s !== undefined && e.level > s.rank) s.rank = e.level; break; }
        case 'sciencePurchased': { const s = this.side(e.player); if (s !== undefined) s.sciences++; break; }
        case 'specialPowerFired': { const s = this.side(e.player); if (s !== undefined) { s.powersFired++; s.powerList[e.power] = (s.powerList[e.power] ?? 0) + 1; } break; }
        case 'powerChanged': {
          const s = this.side(e.player);
          if (s === undefined) break;
          if (e.brownOut) s.brownOuts++;
          const was = this.power.get(e.player) ?? { on: false, tier: 0, since: 0 };
          this.closePower(s, was, e.tick);
          if (e.brownOut && !was.on) s.brownOutEntries++;
          this.power.set(e.player, { on: e.brownOut, tier: e.brownoutTier ?? 0, since: e.tick });
          break;
        }
        case 'playerDefeated': this.defeated.set(e.player, e.tick); break;
        case 'gameOver': this.gameOverTick = e.tick; this.winners = [...e.winners]; break;
        default: break;
      }
    }
  }

  /** Notes the upgrades each side owns before the first tick (`SideRecord.startUpgrades`). */
  noteStartUpgrades(owned: Readonly<Record<number, readonly string[]>>): void {
    for (const [p, upgrades] of Object.entries(owned)) { const s = this.side(Number(p)); if (s !== undefined) s.startUpgrades = [...upgrades].sort(); }
  }

  /** When each rank was reached and which sciences were bought (`SideRecord.rankAt`, `scienceList`): read from the same events, apart from the counts above. */
  private noteRanksAndCards(events: readonly SimEvent[]): void {
    for (const e of events) {
      const s = e.type === 'rankChanged' || e.type === 'sciencePurchased' ? this.side(e.player) : undefined;
      if (s === undefined) continue;
      if (e.type === 'rankChanged') { for (let level = 2; level <= e.level; level++) { s.rankAt ??= {}; if (s.rankAt[level] === undefined) s.rankAt[level] = e.tick; } }
      else if (e.type === 'sciencePurchased') { s.scienceList ??= {}; s.scienceList[e.science] = (s.scienceList[e.science] ?? 0) + 1; }
    }
  }

  /** Credits the brown-out interval that ran from `st.since` to `tick`. */
  private closePower(s: SideRecord, st: { on: boolean; tier: number; since: number }, tick: number): void {
    if (!st.on || tick <= st.since) return;
    s.brownOutTicks += tick - st.since;
    if (st.tier === 3) s.brownOutTier3Ticks += tick - st.since;
  }

  /** Closes game minute `minute` for every side: the supply that arrived during it joins what the world says now. Call once per whole minute, after ingesting that minute's events. */
  sampleMinute(minute: number, probes: readonly MinuteProbe[]): void {
    this.useTrack?.sampleMinute(minute);
    for (const p of probes) {
      const s = this.side(p.player);
      if (s === undefined) continue;
      s.minutes.push({ minute, supply: this.supplyNow.get(p.player) ?? 0, income: this.incomeNow.get(p.player) ?? {}, centres: p.centres, harvesters: p.harvesters, stock: p.stock, stockLeft: p.stockLeft, homeStock: p.homeStock, bank: p.bank, excess: p.excess, army: p.army, victoryStructures: p.victoryStructures });
      this.supplyNow.set(p.player, 0);
      this.incomeNow.delete(p.player);
    }
  }

  /** `endTick` closes a brown-out that was still running when the match ended. `end` carries what only the world or the command log knows: the waves (endgame.ts) and each side's standing at the end. */
  result(endTick = 0, purchasePoints: Readonly<Record<number, number>> = {}, end: { waves?: Readonly<Record<number, Wave[]>>; standing?: readonly MinuteProbe[] } = {}): Recording {
    const use = this.useTrack?.result(endTick, purchasePoints);
    if (endTick > 0) for (const [player, st] of this.power) { const s = this.side(player); if (s !== undefined) { this.closePower(s, st, endTick); st.since = endTick; } }
    const sides = [...this.sides.values()].sort((a, b) => a.player - b.player).map((s) => {
      const st = end.standing?.find((p) => p.player === s.player);
      return { ...s, stats: this.stats.statsOf(s.player), use: use?.[s.player] ?? s.use, waves: [...(end.waves?.[s.player] ?? [])], standing: st === undefined ? null : { army: st.army, victoryStructures: st.victoryStructures } };
    });
    return { sides, matrix: Object.fromEntries([...this.matrix].sort((a, b) => (a[0] < b[0] ? -1 : 1))), gameOverTick: this.gameOverTick, winners: this.winners, defeatedAt: Object.fromEntries(this.defeated), templates: Object.fromEntries([...this.info].sort((a, b) => (a[0] < b[0] ? -1 : 1))) };
  }
}
