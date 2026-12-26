// One unit duel: equal-cost groups of two 2050 units facing each other on a flat open map, no structures, no AI controller, both groups ordered to attack-move at the other.
// Stepped until a side has no unit left, nothing has been hurt for a while, or the time limit. Built on the sim's own rules (`createSim` with the 2050 parts), so range, armour,
// air-versus-ground targeting and the rest are exactly the game's. Deterministic: the result depends on the spec alone.
import { createSim, flat, hasStatus, realParts } from '@threat-command/sim';
import type { SimEvent, SimObject, World } from '@threat-command/sim';
import { U2050_FACTIONS, readU2050Rules, u2050Content } from '../u2050Host';
import type { U2050FactionName } from '../u2050Host';

export const DUEL_TICKS_PER_SECOND = 30;
/** The tick a `pressA` / `pressB` power is pressed (the sides are 480 apart, so nothing has fired yet). */
export const DUEL_PRESS_TICK = 40;
/** The arena is 160 x 100 cells. The sides start 480 units apart: nothing begins in range of anything but the longest guns, and the slow ones arrive well inside the limit. */
export const DUEL_MAP_CELLS = { x: 160, y: 100 } as const;
export const DUEL_CENTRES = { a: { x: 560, y: 500 }, b: { x: 1040, y: 500 } } as const;
/** A time-out is a draw when the remaining values differ by less than this share of both groups' starting value. */
export const DUEL_DRAW_MARGIN = 0.05;
/** A duel in which nobody has been hurt for this many game seconds is over. */
export const DUEL_STALL_SECONDS = 90;

export interface DuelUnit {
  id: string; faction: U2050FactionName; cost: number; label: string;
  /** What a unit really costs to field: its money cost plus its power upkeep at the faction's price per power point (equal to `cost` when it draws no power). Absent: `cost`. */
  value?: number;
  /** An arena effect, not the unit: it cannot show its worth in an open field. `noRearm` is an aircraft (no airfield to rearm at), `needsStructure` a unit whose weapon or drones need a Mesh node. */
  arenaLimited?: ArenaLimit;
}
export type ArenaLimit = 'noRearm' | 'needsStructure';
/** Units whose weapon, range or drones need a structure (a Mesh node) that the duel arena does not have. Named, because no ruleset flag says it. */
export const NEEDS_STRUCTURE_UNITS: readonly string[] = ['u2050.Conductor', 'u2050.ForwardRelay'];
export interface DuelSpec {
  /** Template ids; `a` starts on the west side, `b` on the east. */
  a: string;
  b: string;
  budget: number;
  simSeed: number;
  seconds: number;
  /** Corrected duel (docs/plans/2050-fi8-balance.md 3.2): group sizes chosen so both groups' values match, upkeep priced in. Absent or false: the stock duel (`floor(budget / cost)` of each, money only). */
  corrected?: boolean;
  /** Upgrade ids both sides hold from the start (`--upgrades`); absent for the stock duel, which has none. */
  upgrades?: string[];
  /** Group sizes in place of `floor(budget / cost)` (`--sizes`). A side named keeps that size; with `corrected` the other side is sized to match its value, otherwise it keeps the budget size. */
  countA?: number;
  countB?: number;
  /** A special power (an id such as `u2050.Ability_ThresherFlakMode`) each side's units press once at the start, to duel a mode. Absent: no press. Pressed at `DUEL_PRESS_TICK`. */
  pressA?: string;
  pressB?: string;
}
export type DuelWinner = 'a' | 'b' | 'draw' | 'noContest';
/** Why a duel was no contest: the side(s) that never hurt the other. */
export type NoContestWhy = 'a-cannot-hit' | 'b-cannot-hit' | 'neither-can-hit';
export interface DuelResult {
  id: string;
  spec: DuelSpec;
  countA: number;
  countB: number;
  /** The groups' starting values (count x cost). */
  valueA: number;
  valueB: number;
  winner: DuelWinner;
  how: 'elimination' | 'timeout' | 'stalled' | 'mutual' | 'noContest';
  why: NoContestWhy | null;
  /** Cost of the units still alive at the end, per side. */
  leftA: number;
  leftB: number;
  damageA: number;
  damageB: number;
  ticks: number;
  seconds: number;
  stateHash: string;
}

export const duelId = (s: DuelSpec): string => `${s.a}|${s.b}|b${s.budget}|seed${s.simSeed}|${s.seconds}s${s.corrected === true ? '|eq' : ''}${s.upgrades === undefined || s.upgrades.length === 0 ? '' : `|up:${s.upgrades.join('+')}`}${s.countA === undefined ? '' : `|nA${s.countA}`}${s.countB === undefined ? '' : `|nB${s.countB}`}${s.pressA === undefined ? '' : `|pA:${s.pressA}`}${s.pressB === undefined ? '' : `|pB:${s.pressB}`}`;

/** How many units of a cost an equal-cost group holds: as many as the budget buys, never fewer than one. */
export const groupSize = (budget: number, cost: number): number => Math.max(1, Math.floor(budget / cost));

interface RuleEntry { id: string; label?: string; faction?: string; category?: string; buildable?: string; kinds: string[]; cost: { money: number }; energy?: { production?: number }; components?: { type: string; config: Record<string, unknown> }[]; weaponSets?: { weapons: unknown[] }[] }
const ruleEntries = (): RuleEntry[] => (readU2050Rules()['objects']?.entries ?? []) as RuleEntry[];

/** What one point of power costs a faction: its cheapest power plant's money per point of production. Null when it has no plant. */
export function powerPrice(faction: string, entries: readonly RuleEntry[] = ruleEntries()): number | null {
  const prices = entries.filter((e) => e.faction === faction && e.category === 'structure' && e.kinds.includes('fsPower') && (e.buildable === 'yes' || e.buildable === 'ignorePrerequisites') && (e.energy?.production ?? 0) > 0).map((e) => e.cost.money / (e.energy!.production as number));
  return prices.length === 0 ? null : Math.min(...prices);
}

/** A unit's cost with its power upkeep priced in: money + draw x the faction's price per power point. A unit that supplies power (negative draw) is not credited. */
export function unitValue(e: RuleEntry, entries: readonly RuleEntry[] = ruleEntries()): number {
  const draw = Number(e.components?.find((c) => c.type === 'powerUpkeep')?.config['draw'] ?? 0);
  if (!(draw > 0)) return e.cost.money;
  const price = powerPrice(e.faction ?? '', entries);
  if (price === null) throw new Error(`${e.id} draws ${draw} power but its faction has no power plant to price it by`);
  return e.cost.money + draw * price;
}

let valueCache: Map<string, number> | null = null;
/** The value of every template id, from the ruleset (cached). */
export function unitValues(): Map<string, number> {
  if (valueCache === null) { const es = ruleEntries(); valueCache = new Map(es.filter((e) => e.category === 'unit').map((e) => [e.id, unitValue(e, es)])); }
  return valueCache;
}

/** Group sizes for two units of value `vA` and `vB` such that both groups are worth the same (within 5% when any size up to three times the budget allows it, else the closest), as near the budget as that allows. */
export function equalGroups(budget: number, vA: number, vB: number): { countA: number; countB: number; mismatch: number } {
  let best: { countA: number; countB: number; mismatch: number; far: number } | null = null;
  const top = Math.max(1, Math.floor((3 * budget) / vA));
  for (let nA = 1; nA <= top; nA++) {
    const ideal = (nA * vA) / vB;
    for (const nB of new Set([Math.max(1, Math.floor(ideal)), Math.max(1, Math.ceil(ideal))])) {
      const a = nA * vA;
      const b = nB * vB;
      const mismatch = Math.abs(a - b) / Math.max(a, b);
      const far = Math.abs((a + b) / 2 - budget) / budget;
      const ok = mismatch <= 0.05;
      const bestOk = best !== null && best.mismatch <= 0.05;
      if (best === null || (ok && !bestOk) || (ok && bestOk && far < best.far) || (!ok && !bestOk && mismatch < best.mismatch)) best = { countA: nA, countB: nB, mismatch, far };
    }
  }
  return { countA: best!.countA, countB: best!.countB, mismatch: best!.mismatch };
}

/** How many units of value `v` match `n` units of value `vFixed`: the nearest whole count, never fewer than one. */
export const matchCount = (n: number, vFixed: number, v: number): number => Math.max(1, Math.round((n * vFixed) / v));

/**
 * The combat units of the 2050 ruleset: buildable units that carry a weapon and are not a dozer, harvester or hacker (their weapons are mine sweeps and the like). Sorted by id.
 */
export function duelRoster(): DuelUnit[] {
  const entries = ruleEntries();
  const byId = new Map(Object.entries(U2050_FACTIONS).map(([name, id]) => [id, name as U2050FactionName]));
  const out: DuelUnit[] = [];
  for (const e of entries) {
    const faction = e.faction === undefined ? undefined : byId.get(e.faction);
    if (faction === undefined || e.category !== 'unit' || (e.buildable !== 'yes' && e.buildable !== 'ignorePrerequisites')) continue;
    if (!e.kinds.includes('canAttack') || e.kinds.some((k) => k === 'dozer' || k === 'harvester' || k === 'hacker')) continue;
    if (!(e.weaponSets ?? []).some((w) => w.weapons.length > 0) || e.cost.money <= 0) continue;
    const value = unitValue(e, entries);
    const arenaLimited: ArenaLimit | undefined = e.kinds.includes('aircraft') ? 'noRearm' : NEEDS_STRUCTURE_UNITS.includes(e.id) ? 'needsStructure' : undefined;
    out.push({ id: e.id, faction, cost: e.cost.money, label: e.label ?? e.id, value, ...(arenaLimited === undefined ? {} : { arenaLimited }) });
  }
  return out.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

/** Positions of `n` units in a block of rows, centred on `c`, `gap` apart. */
export function formation(n: number, c: { x: number; y: number }, gap: number): { x: number; y: number }[] {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  const rows = Math.ceil(n / cols);
  return Array.from({ length: n }, (_, i) => ({ x: c.x + ((i % cols) - (cols - 1) / 2) * gap, y: c.y + (Math.floor(i / cols) - (rows - 1) / 2) * gap }));
}

/** Who won, from what the two sides did. A side that dealt no damage cannot contest the duel, whoever was left standing. */
export function decideDuel(o: { damageA: number; damageB: number; nA: number; nB: number; leftA: number; leftB: number; valueA: number; valueB: number; timedOut: boolean }): { winner: DuelWinner; how: DuelResult['how']; why: NoContestWhy | null } {
  if (o.damageA <= 0 || o.damageB <= 0) return { winner: 'noContest', how: 'noContest', why: o.damageA <= 0 && o.damageB <= 0 ? 'neither-can-hit' : o.damageA <= 0 ? 'a-cannot-hit' : 'b-cannot-hit' };
  if (o.nA === 0 && o.nB === 0) return { winner: 'draw', how: 'mutual', why: null };
  if (o.nB === 0) return { winner: 'a', how: 'elimination', why: null };
  if (o.nA === 0) return { winner: 'b', how: 'elimination', why: null };
  const d = (o.leftA - o.leftB) / (o.valueA + o.valueB);
  return { winner: Math.abs(d) < DUEL_DRAW_MARGIN ? 'draw' : d > 0 ? 'a' : 'b', how: o.timedOut ? 'timeout' : 'stalled', why: null };
}

export function playDuel(spec: DuelSpec): DuelResult {
  const content = u2050Content();
  const ta = content.template(spec.a);
  const tb = content.template(spec.b);
  if (ta === undefined || tb === undefined) throw new Error(`duel ${duelId(spec)}: unknown template ${ta === undefined ? spec.a : spec.b}`);
  const values = spec.corrected === true ? unitValues() : null;
  const costA = values === null ? ta.cost.money : (values.get(spec.a) ?? ta.cost.money);
  const costB = values === null ? tb.cost.money : (values.get(spec.b) ?? tb.cost.money);
  const sized = values === null ? { countA: groupSize(spec.budget, costA), countB: groupSize(spec.budget, costB) } : equalGroups(spec.budget, costA, costB);
  // `--sizes` fixes a named side; in the corrected duel the other side is then the count nearest the same value, not the budget size
  const countA = spec.countA ?? (values !== null && spec.countB !== undefined ? matchCount(spec.countB, costB, costA) : sized.countA);
  const countB = spec.countB ?? (values !== null && spec.countA !== undefined ? matchCount(spec.countA, costA, costB) : sized.countB);
  const map = flat(DUEL_MAP_CELLS.x, DUEL_MAP_CELLS.y);
  const parts = realParts(map, content);
  const world: World = createSim({
    seed: spec.simSeed, content: parts.content ?? content, map,
    players: [
      { index: 1, faction: ta.faction ?? U2050_FACTIONS.Argent, color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: tb.faction ?? U2050_FACTIONS.Kiln, color: 2, money: 0, relations: [{ with: 1, relation: 'enemies' }] },
    ],
    factories: parts.factories, services: parts.services, debugCommands: true,
  });
  parts.bind?.(world);
  const gapOf = (t: { geometry?: { majorRadius?: number } }): number => Math.max(30, (t.geometry?.majorRadius ?? 15) * 2 + 10);
  const place = (template: string, owner: 1 | 2, n: number, centre: { x: number; y: number }, gap: number): void => {
    for (const p of formation(n, centre, gap)) world.enqueue({ type: 'debug.spawn', player: owner, template, owner, pos: { x: p.x, y: p.y, z: 0 }, yaw: owner === 1 ? 0 : Math.PI });
  };
  place(spec.a, 1, countA, DUEL_CENTRES.a, gapOf(ta as never));
  place(spec.b, 2, countB, DUEL_CENTRES.b, gapOf(tb as never));
  const alive = (o: SimObject): boolean => !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying');
  // the placed units only: a unit may carry others of its own side (Conductor's drones) that do not count as the group
  const mine = (owner: number): SimObject[] => world.objects().filter((o) => o.owner === owner && o.template.id === (owner === 1 ? spec.a : spec.b) && alive(o));
  const first = world.step().events as readonly SimEvent[];
  const idsA = mine(1).map((o) => o.id);
  const idsB = mine(2).map((o) => o.id);
  if (idsA.length !== countA || idsB.length !== countB) throw new Error(`duel ${duelId(spec)}: spawned ${idsA.length}/${countA} and ${idsB.length}/${countB} units`);
  for (const upgrade of spec.upgrades ?? []) {
    world.enqueue({ type: 'debug.setUpgrade', player: 1, objects: idsA, upgrade, on: true });
    world.enqueue({ type: 'debug.setUpgrade', player: 2, objects: idsB, upgrade, on: true });
  }
  world.enqueue({ type: 'attackMove', player: 1, objects: idsA, to: { ...DUEL_CENTRES.b } });
  world.enqueue({ type: 'attackMove', player: 2, objects: idsB, to: { ...DUEL_CENTRES.a } });

  const owners = new Map<number, number>();
  for (const e of first) if (e.type === 'objectCreated') owners.set(e.id, e.owner);
  for (const id of idsA) owners.set(id, 1);
  for (const id of idsB) owners.set(id, 2);
  let damageA = 0;
  let damageB = 0;
  let lastHurt = 0;
  const limit = Math.round(spec.seconds * DUEL_TICKS_PER_SECOND);
  const stall = DUEL_STALL_SECONDS * DUEL_TICKS_PER_SECOND;
  let ticks = 1;
  let nA = countA;
  let nB = countB;
  for (let t = 2; t <= limit; t++) {
    if (t === DUEL_PRESS_TICK) { // a unit's powers are ready a second after it appears
      if (spec.pressA !== undefined) world.enqueue({ type: 'specialPower', player: 1, objects: idsA, power: spec.pressA });
      if (spec.pressB !== undefined) world.enqueue({ type: 'specialPower', player: 2, objects: idsB, power: spec.pressB });
    }
    const r = world.step();
    ticks = t;
    for (const e of r.events as readonly SimEvent[]) {
      if (e.type === 'objectCreated') owners.set(e.id, e.owner); // projectiles and drones belong to a side too
      if (e.type !== 'damaged' || e.source === null) continue;
      const src = owners.get(e.source);
      const vic = owners.get(e.victim);
      if (src === undefined || vic === undefined || src === vic) continue;
      if (src === 1) damageA += e.amount; else damageB += e.amount;
      if (e.amount > 0) lastHurt = t;
    }
    nA = mine(1).length;
    nB = mine(2).length;
    if (nA === 0 || nB === 0) break;
    if (t - lastHurt >= stall) break;
  }
  const rnd = (x: number): number => Math.round(x * 100) / 100;
  const leftA = rnd(nA * costA);
  const leftB = rnd(nB * costB);
  const valueA = rnd(countA * costA);
  const valueB = rnd(countB * costB);
  const d = decideDuel({ damageA, damageB, nA, nB, leftA, leftB, valueA, valueB, timedOut: ticks >= limit });
  return { id: duelId(spec), spec, countA, countB, valueA, valueB, ...d, leftA, leftB, damageA: Math.round(damageA), damageB: Math.round(damageB), ticks, seconds: ticks / DUEL_TICKS_PER_SECOND, stateHash: (world.hash() >>> 0).toString(16) };
}
