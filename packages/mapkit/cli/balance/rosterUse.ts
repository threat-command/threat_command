// The roster-use section of the balance report (docs/plans/2050-ai-roster.md, gates RU1 to RU6, and RU7 when a side plays the hand-written plan). Two halves: `useEnvOf` reads the ruleset
// for the recorder (useTrack.ts counts from events), and `rosterUseReport` turns the per-side counts of many matches into pass or fail per faction. A gate with nothing to measure reads
// n/a (null), never a pass.
import { buildRosterIndex, capabilityOf, MECHANICS, powerHostsOf } from '@threat-command/sim';
import type { PowerHost, RosterIndex, RosterRules, World } from '@threat-command/sim';
import { classOf } from '../../../client/src/ui/endStats';
import { U2050_FACTIONS, readU2050Rules } from '../u2050Host';
import { wilson } from './aggregate';
import type { Rate } from './aggregate';
import type { MatchResult } from './match';
import { HELD_TICKS, NO_FACTS, POWER_IDLE_TICKS, SILENT_POWER_MECHANICS } from './useTrack';
import type { TemplateFacts, UseEnv } from './useTrack';

/** The gates' numbers, as the plan states them. */
export const RU1_MEDIAN_FIELDED = 0.5;
export const RU1_LONG_GAME_SECONDS = 15 * 60;
export const RU2_USE_RATE = 0.5;
export const RU3_ANSWER_RATE = 0.9;
export const RU4_FIRE_RATE = 0.9;
export const RU4_MEDIAN_USE = 0.5;
export const RU5_MAX_UNSPENT = 1;
export const RU5_WORTH_RATE = 0.9;
export const RU6_GARRISON_RATE = 0.8;
export const RU6_RIDE_RATE = 0.5;
export const RU7_WIN_RATE = 0.6;

let rulesCache: RosterRules | null = null;
/** The parts of the committed 2050 ruleset the roster reads (built once per process). */
function rosterRulesOf(): RosterRules {
  if (rulesCache === null) {
    const files = readU2050Rules();
    const e = (k: string): readonly Record<string, unknown>[] => (files[k]?.entries ?? []) as Record<string, unknown>[];
    rulesCache = { objects: e('objects'), specialPowers: e('specialPowers'), upgrades: e('upgrades'), sciences: e('sciences'), commands: e('commands'), commandSets: e('commandSets') };
  }
  return rulesCache;
}

let indexCache: RosterIndex | null = null;
/** The roster index of the committed 2050 ruleset (built once per process). */
export function rosterIndexOf(): RosterIndex {
  if (indexCache === null) indexCache = buildRosterIndex(rosterRulesOf());
  return indexCache;
}

/** Every object of the committed 2050 ruleset that hosts a special power, buildable or not (the completeness check's hosts: `powerHostsOf`). */
export function powerHostsOfU2050(): PowerHost[] {
  return powerHostsOf(rosterRulesOf());
}

/** What the recorder needs to know about the ruleset, from a live world. */
export function useEnvOf(world: World): UseEnv {
  const index = rosterIndexOf();
  const mech = new Map(index.objects.map((o) => [o.id, o.mechanics]));
  const upgrades = new Map(index.upgrades.map((u) => [u.id, u]));
  const silent = new Set(index.powers.filter((p) => SILENT_POWER_MECHANICS.has(p.mechanic)).map((p) => p.id));
  const facts = new Map<string, TemplateFacts>();
  return {
    factsOf(template) {
      let f = facts.get(template);
      if (f !== undefined) return f;
      const t = world.content.template(template);
      if (t === undefined) f = NO_FACTS;
      else {
        const cls = classOf(t.kinds);
        const cap = capabilityOf(t, world.content);
        const m = mech.get(template) ?? [];
        f = { unit: cls === 'unit', structure: cls === 'structure', aircraft: cap.aircraft, infantry: cap.infantry, antiAir: cap.hitsAir, detector: cap.detector, garrison: m.includes('component:container.garrison'), transport: m.includes('component:container.transport') };
      }
      facts.set(template, f);
      return f;
    },
    costOf: (t) => world.content.template(t)?.cost.money ?? 0,
    relation: (a, b) => world.relationship(a, b),
    reloadTicks: (p) => world.content.specialPowers.get(p)?.reloadTicks ?? 0,
    upgradeTargets: (u) => upgrades.get(u)?.changes ?? [],
    silentPower: (p) => silent.has(p),
    upgradeCost: (u) => upgrades.get(u)?.cost ?? world.content.upgrades.get(u)?.cost.money ?? 0,
  };
}

/** One faction's roster as the report needs it. */
export interface FactionRoster {
  units: string[];
  structures: string[];
  /** Objects that use a mechanic solar.io exempted: they may stay unbuilt. */
  exempt: string[];
  /** Unit-hosted powers whose mechanic has a rule (or a planned one): the unit's abilities (RU2). */
  abilities: { template: string; powers: string[] }[];
  hasDetector: boolean;
}
export interface RosterInfo {
  factions: Record<string, FactionRoster>;
  /** Every power a unit hosts: RU2 judges these, RU4 judges the rest. */
  unitPowers: string[];
}

/** The roster per short faction name, from the roster index. Pure: tests pass a hand-made index. */
export function rosterInfoOf(index: RosterIndex): RosterInfo {
  const powerStatus = new Map(index.powers.map((p) => [p.id, MECHANICS[p.mechanic]?.status ?? 'engine']));
  const factions: Record<string, FactionRoster> = {};
  const unitPowers = new Set<string>();
  for (const [name, id] of Object.entries(U2050_FACTIONS)) {
    const mine = index.objects.filter((o) => o.faction === id);
    const abilities = mine.filter((o) => o.category === 'unit').map((o) => ({ template: o.id, powers: o.powers.filter((p) => { const s = powerStatus.get(p); return s === 'existing' || s === 'planned'; }) })).filter((a) => a.powers.length > 0);
    for (const o of mine) if (o.category === 'unit') for (const p of o.powers) unitPowers.add(p);
    factions[name] = {
      units: mine.filter((o) => o.category === 'unit').map((o) => o.id).sort(), structures: mine.filter((o) => o.category === 'structure').map((o) => o.id).sort(),
      exempt: mine.filter((o) => o.mechanics.some((m) => MECHANICS[m]?.status === 'exempt')).map((o) => o.id).sort(), abilities, hasDetector: mine.some((o) => o.mechanics.includes('component:stealthDetector')),
    };
  }
  return { factions, unitPowers: [...unitPowers].sort() };
}

export interface GateResult {
  /** True: passes; false: fails; null: nothing to measure in this run. */
  pass: boolean | null;
  measured: string;
}
export interface AbilityRow { template: string; heldSides: number; usedSides: number; pass: boolean | null }
export interface PowerRow { power: string; ownedSides: number; qualifiedSides: number; firedSides: number; medianUse: number | null; pass: boolean | null }
export interface FactionUse {
  faction: string;
  /** Sides counted (sides that played the hand-written plan are left out). */
  sides: number;
  ru1: GateResult; ru2: GateResult; ru3: GateResult; ru4: GateResult; ru5: GateResult; ru6: GateResult;
  abilities: AbilityRow[];
  powers: PowerRow[];
  neverBuilt: string[];
}
/** RU7: the doctrine side against the hand-written plan of the same faction. */
export interface PlanDuel { faction: string; games: number; doctrineWins: number; classicWins: number; draws: number; rate: Rate; pass: boolean }
export interface RosterUseReport { factions: FactionUse[]; planDuels: PlanDuel[]; classicSides: number }

const pctText = (x: number): string => `${(x * 100).toFixed(0)}%`;
const ratio = (k: number, n: number): number | null => (n === 0 ? null : k / n);
function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}
const rateGate = (k: number, n: number, need: number, what: string): GateResult => (n === 0 ? { pass: null, measured: `${what}: no cases` } : { pass: k / n >= need, measured: `${what} ${k}/${n} (${pctText(k / n)}, needs ${pctText(need)})` });
const both = (a: GateResult, b: GateResult): GateResult => {
  const parts = [a, b].filter((g) => g.pass !== null);
  return { pass: parts.length === 0 ? null : parts.every((g) => g.pass === true), measured: `${a.measured}; ${b.measured}` };
};

/** The gates per faction over every side of every match (cross and mirror pairings alike). Sides that played the hand-written plan are not counted: they are what RU7 measures against. */
export function rosterUseReport(results: readonly MatchResult[], info: RosterInfo): RosterUseReport {
  const unitPowers = new Set(info.unitPowers);
  type Row = { r: MatchResult; side: MatchResult['recording']['sides'][number] };
  const byFaction = new Map<string, Row[]>();
  let classicSides = 0;
  for (const r of results) {
    for (const side of r.recording.sides) {
      if (r.spec.classic?.[side.player - 1] === true) { classicSides++; continue; }
      const faction = r.spec.factions[side.player - 1] as string;
      (byFaction.get(faction) ?? byFaction.set(faction, []).get(faction)!).push({ r, side });
    }
  }
  const factions: FactionUse[] = [];
  for (const faction of [...byFaction.keys()].sort()) {
    const rows = byFaction.get(faction)!;
    const ros: FactionRoster = info.factions[faction] ?? { units: [], structures: [], exempt: [], abilities: [], hasDetector: false };
    const exempt = new Set(ros.exempt);

    // RU1 built
    // an object the side starts the match with (its headquarters) is fielded without being built
    const startedOf = (side: Row['side'], t: string): boolean => (side.templates[t]?.started ?? 0) > 0;
    const builtAny = new Set(rows.flatMap((x) => [...Object.keys(x.side.built), ...Object.entries(x.side.templates).filter(([, tt]) => (tt.started ?? 0) > 0).map(([t]) => t)]));
    const neverBuilt = [...ros.units, ...ros.structures].filter((t) => !exempt.has(t) && !builtAny.has(t)).sort();
    const units = ros.units.filter((t) => !exempt.has(t));
    const longShares = rows.filter((x) => x.r.seconds > RU1_LONG_GAME_SECONDS && units.length > 0).map((x) => units.filter((t) => x.side.built[t] !== undefined || startedOf(x.side, t)).length / units.length);
    const med = median(longShares);
    const ru1: GateResult = ros.units.length + ros.structures.length === 0 ? { pass: null, measured: 'no roster' } : {
      pass: neverBuilt.length === 0 && (med === null || med >= RU1_MEDIAN_FIELDED),
      measured: `never built ${neverBuilt.length}${neverBuilt.length > 0 ? ` (${neverBuilt.slice(0, 6).map((t) => t.replace(/^u2050\./, '')).join(', ')}${neverBuilt.length > 6 ? ', ...' : ''})` : ''}; median side fields ${med === null ? 'n/a (no game over 15 min)' : `${pctText(med)} of units (needs ${pctText(RU1_MEDIAN_FIELDED)}, ${longShares.length} sides)`}`,
    };

    // RU2 abilities
    const abilities: AbilityRow[] = ros.abilities.map((a) => {
      const held = rows.filter((x) => (x.side.use.heldTicks[a.template] ?? 0) >= HELD_TICKS);
      const used = held.filter((x) => (x.side.use.firedBy[a.template] ?? 0) > 0);
      return { template: a.template, heldSides: held.length, usedSides: used.length, pass: held.length === 0 ? null : used.length / held.length >= RU2_USE_RATE };
    });
    const judged = abilities.filter((a) => a.pass !== null);
    const failing = judged.filter((a) => a.pass === false);
    const ru2: GateResult = judged.length === 0 ? { pass: null, measured: `no ability unit held for 2 unit-minutes (${abilities.length} with a rule)` } : {
      pass: failing.length === 0,
      measured: `${judged.length - failing.length} of ${judged.length} abilities used by at least ${pctText(RU2_USE_RATE)} of holders${failing.length > 0 ? `; below: ${failing.slice(0, 5).map((a) => `${a.template.replace(/^u2050\./, '')} ${a.usedSides}/${a.heldSides}`).join(', ')}${failing.length > 5 ? ', ...' : ''}` : ''}`,
    };

    // RU3 answers
    const aa = rows.flatMap((x) => x.side.use.aaCases);
    const det = ros.hasDetector ? rows.flatMap((x) => x.side.use.detectorCases) : [];
    const ru3 = both(rateGate(aa.filter((c) => c.answered).length, aa.length, RU3_ANSWER_RATE, 'anti-air'), ros.hasDetector ? rateGate(det.filter((c) => c.answered).length, det.length, RU3_ANSWER_RATE, 'detector') : { pass: null, measured: 'detector: faction has none' });

    // RU4 powers (the ones no unit hosts)
    const powerIds = [...new Set(rows.flatMap((x) => Object.keys(x.side.use.powers)))].filter((p) => !unitPowers.has(p)).sort();
    const powers: PowerRow[] = powerIds.map((power) => {
      const owners = rows.filter((x) => x.side.use.powers[power] !== undefined);
      const qualified = owners.filter((x) => (x.side.use.powers[power] as { longestIdle: number }).longestIdle >= POWER_IDLE_TICKS);
      const fired = qualified.filter((x) => (x.side.use.powers[power] as { fired: number }).fired > 0);
      const uses = owners.map((x) => {
        const u = x.side.use.powers[power] as { firstReady: number; fired: number; reload: number };
        const allowed = 1 + (u.reload > 0 ? Math.floor((x.r.ticks - u.firstReady) / u.reload) : 0);
        return u.fired / allowed;
      });
      const m = median(uses);
      const rate = ratio(fired.length, qualified.length);
      return { power, ownedSides: owners.length, qualifiedSides: qualified.length, firedSides: fired.length, medianUse: m, pass: owners.length === 0 ? null : (rate === null || rate >= RU4_FIRE_RATE) && (m === null || m >= RU4_MEDIAN_USE) };
    });
    const pj = powers.filter((p) => p.pass !== null);
    const pf = pj.filter((p) => p.pass === false);
    const ru4: GateResult = pj.length === 0 ? { pass: null, measured: 'no structure or science power became ready' } : {
      pass: pf.length === 0,
      measured: `${pj.length - pf.length} of ${pj.length} powers fired as asked (${pctText(RU4_FIRE_RATE)} of sides where ready 2 min, median use at least ${pctText(RU4_MEDIAN_USE)} of reload)${pf.length > 0 ? `; below: ${pf.slice(0, 5).map((p) => `${p.power.replace(/^u2050\./, '')} ${p.firedSides}/${p.qualifiedSides}`).join(', ')}${pf.length > 5 ? ', ...' : ''}` : ''}`,
    };

    // RU5 purchases
    const points = rows.map((x) => x.side.use.endPurchasePoints).filter((p): p is number => p !== null);
    const medPoints = median(points);
    const buys = rows.flatMap((x) => x.side.use.upgradeBuys).filter((b) => b.worth >= 0);
    const worthy = buys.filter((b) => b.worth >= b.cost).length;
    const unspent: GateResult = medPoints === null ? { pass: null, measured: 'unspent points: not read' } : { pass: medPoints <= RU5_MAX_UNSPENT, measured: `median unspent points ${medPoints} (at most ${RU5_MAX_UNSPENT})` };
    const ru5 = both(unspent, rateGate(worthy, buys.length, RU5_WORTH_RATE, 'upgrades bought with enough to change'));

    // RU6 garrison and transport
    const att = rows.flatMap((x) => x.side.use.garrisonAttacks);
    const chances = rows.reduce((n, x) => n + x.side.use.rideChances, 0);
    const rode = rows.reduce((n, x) => n + x.side.use.rideMinutes, 0);
    const ru6 = both(rateGate(att.filter((c) => c.answered).length, att.length, RU6_GARRISON_RATE, 'base attacks with a garrison manned'), rateGate(rode, chances, RU6_RIDE_RATE, 'minutes with infantry and a transport where infantry rode'));

    factions.push({ faction, sides: rows.length, ru1, ru2, ru3, ru4, ru5, ru6, abilities, powers, neverBuilt });
  }

  // RU7: only matches where exactly one side plays the hand-written plan
  const duelRows = new Map<string, { games: number; d: number; c: number; draws: number }>();
  for (const r of results) {
    const cl = r.spec.classic;
    if (cl === undefined || cl[0] === cl[1] || r.spec.factions[0] !== r.spec.factions[1]) continue; // RU7 is against the SAME faction's hand-written plan
    const doctrinePlayer = cl[0] ? 2 : 1;
    const faction = r.spec.factions[doctrinePlayer - 1] as string;
    const t = duelRows.get(faction) ?? { games: 0, d: 0, c: 0, draws: 0 };
    t.games++;
    if (r.outcome.winner === null) t.draws++; else if (r.outcome.winner === doctrinePlayer) t.d++; else t.c++;
    duelRows.set(faction, t);
  }
  const planDuels: PlanDuel[] = [...duelRows.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([faction, t]) => {
    const rate = wilson(t.d, t.games);
    return { faction, games: t.games, doctrineWins: t.d, classicWins: t.c, draws: t.draws, rate, pass: rate.rate !== null && rate.rate >= RU7_WIN_RATE && rate.lo > 0.5 };
  });
  return { factions, planDuels, classicSides };
}
