// The unit duels (`npm run balance -- duels`, docs/tools/balance.md "Unit duels"): equal-cost group sizing, winner detection, no contest, the plan, the aggregate and determinism.
// Real duels use the 2050 ruleset on a flat arena and take about a tenth of a second each. The break-and-restore proofs are in the commit notes.
import { describe, expect, it } from 'vitest';
import { decideDuel, duelId, duelRoster, equalGroups, formation, groupSize, matchCount, playDuel, powerPrice, unitValue, unitValues } from '../cli/balance/duel';
import type { DuelResult, DuelSpec, DuelUnit } from '../cli/balance/duel';
import { aggregateDuels, duelFingerprint, duelReport, median, parseDuelOptions, planDuels, selectRoster, sidesOf } from '../cli/balance/duels';

const spec = (a: string, b: string, over: Partial<DuelSpec> = {}): DuelSpec => ({ a: `u2050.${a}`, b: `u2050.${b}`, budget: 3000, simSeed: 1, seconds: 180, ...over });

describe('equal-cost groups', () => {
  it('buy as many units as the budget allows, never fewer than one', () => {
    expect(groupSize(3000, 125)).toBe(24);
    expect(groupSize(3000, 1600)).toBe(1);
    expect(groupSize(3000, 2500)).toBe(1);
    expect(groupSize(3000, 5000)).toBe(1); // dearer than the budget: still one
    expect(groupSize(3000, 1000)).toBe(3);
    expect(groupSize(100, 150)).toBe(1);
  });

  it('the duel spawns exactly those counts, and they stand apart', () => {
    const r = playDuel(spec('Ripper', 'Anvil', { seconds: 1 }));
    expect([r.countA, r.countB]).toEqual([24, 1]); // Ripper 125, Anvil 1590
    expect([r.valueA, r.valueB]).toEqual([3000, 1590]);
    const f = formation(24, { x: 0, y: 0 }, 30);
    expect(new Set(f.map((p) => `${p.x},${p.y}`)).size).toBe(24);
    expect(formation(1, { x: 5, y: 7 }, 30)).toEqual([{ x: 5, y: 7 }]);
  });
});

describe('winner detection', () => {
  it('a known-lopsided pair has the same winner from either side of the arena', () => {
    // one Anvil (1590) against Darts (385 each, seven of them for the 3,000 budget) in the open: the tank wins from the west and the east, and loses no health. (Anvil against Rattlers was the pair until the Rattler
    // became a 475 raider: six of them for the budget now beat the Anvil from either side, which is the same side-independence with the other winner; a Magpie against an Anvil is NOT side-independent.)
    const west = playDuel(spec('Anvil', 'Dart'));
    const east = playDuel(spec('Dart', 'Anvil'));
    expect(west.winner).toBe('a');
    expect(west.how).toBe('elimination');
    expect(west.leftA).toBeGreaterThan(0);
    expect(west.leftB).toBe(0);
    expect(west.leftA).toBe(1590);
    expect(east.winner).toBe('b');
    expect(east.leftA).toBe(0);
    expect(east.leftB).toBeGreaterThan(0);
  });

  it('decideDuel: elimination, mutual, and a time-out settled on the value left', () => {
    const base = { damageA: 10, damageB: 10, nA: 1, nB: 1, leftA: 500, leftB: 500, valueA: 1000, valueB: 1000, timedOut: true };
    expect(decideDuel({ ...base, nB: 0, leftB: 0 })).toEqual({ winner: 'a', how: 'elimination', why: null });
    expect(decideDuel({ ...base, nA: 0, leftA: 0 })).toEqual({ winner: 'b', how: 'elimination', why: null });
    expect(decideDuel({ ...base, nA: 0, nB: 0, leftA: 0, leftB: 0 })).toEqual({ winner: 'draw', how: 'mutual', why: null });
    expect(decideDuel({ ...base, leftA: 900, leftB: 300 })).toEqual({ winner: 'a', how: 'timeout', why: null });
    expect(decideDuel({ ...base, leftA: 300, leftB: 900, timedOut: false })).toEqual({ winner: 'b', how: 'stalled', why: null });
    expect(decideDuel({ ...base, leftA: 520, leftB: 480 }).winner).toBe('draw'); // within the 5% margin
  });
});

describe('no contest', () => {
  it('a side that never hurts the other makes the duel no contest, not a loss', () => {
    const base = { nA: 1, nB: 0, leftA: 100, leftB: 0, valueA: 100, valueB: 100, timedOut: false };
    expect(decideDuel({ ...base, damageA: 50, damageB: 0 })).toEqual({ winner: 'noContest', how: 'noContest', why: 'b-cannot-hit' }); // a even wiped b out
    expect(decideDuel({ ...base, damageA: 0, damageB: 50 }).why).toBe('a-cannot-hit');
    expect(decideDuel({ ...base, damageA: 0, damageB: 0 }).why).toBe('neither-can-hit');
  });

  it('in the sim: a Comet bomber against ground infantry that cannot shoot up is no contest, seen from both sides', () => {
    const r = playDuel(spec('Comet', 'Ripper'));
    expect(r.winner).toBe('noContest');
    expect(r.why).toBe('b-cannot-hit');
    expect(r.damageB).toBe(0);
    expect(r.damageA).toBeGreaterThan(0);
    const [a, b] = sidesOf(r);
    expect([a.outcome, b.outcome]).toEqual(['noContest', 'noContest']);
    expect([a.cantHit, b.cantHit]).toEqual([false, true]);
    expect(a.unopposedKill).toBeGreaterThan(0); // the bomber did destroy something for free; that is recorded, not scored
    expect(b.unopposedKill).toBeNull();
  });
});

describe('upgrades and group sizes (--upgrades, --sizes)', () => {
  it('options parse bare names, and a bad size is an error', () => {
    const o = parseDuelOptions(['--upgrades', 'TungstenRounds', '--sizes', 'Dart=3,Sabre=1']);
    expect(o.upgrades).toEqual(['u2050.Upgrade_TungstenRounds']);
    expect(o.sizes).toEqual({ 'u2050.Dart': 3, 'u2050.Sabre': 1 });
    expect(() => parseDuelOptions(['--sizes', 'Dart=0'])).toThrow(/--sizes/);
    expect(parseDuelOptions([]).upgrades).toEqual([]);
  });

  it('a plain spec keeps its id; an upgraded, sized one does not share it', () => {
    expect(duelId(spec('Dart', 'Sabre'))).toBe('u2050.Dart|u2050.Sabre|b3000|seed1|180s');
    expect(duelId(spec('Dart', 'Sabre', { upgrades: ['u2050.Upgrade_TungstenRounds'], countA: 3 }))).toBe('u2050.Dart|u2050.Sabre|b3000|seed1|180s|up:u2050.Upgrade_TungstenRounds|nA3');
  });

  it('in the sim: three Darts with Tungsten Rounds kill a Ram that three plain Darts cannot', () => {
    const base = spec('Dart', 'Ram', { budget: 100000, seconds: 120, countA: 3, countB: 1 });
    const plain = playDuel(base);
    const upgraded = playDuel({ ...base, upgrades: ['u2050.Upgrade_TungstenRounds'] });
    expect([plain.winner, upgraded.winner]).toEqual(['b', 'a']);
    expect([upgraded.countA, upgraded.countB]).toEqual([3, 1]);
  });

  it('--sizes with the corrected duel fixes the named side and sizes the other to the same value; with --stock the other keeps the budget size', () => {
    const fixed = playDuel(spec('Mandate', 'Stalker', { seconds: 1, corrected: true, countA: 1 }));
    expect([fixed.countA, fixed.countB]).toEqual([1, 8]);
    expect(fixed.id).toBe('u2050.Mandate|u2050.Stalker|b3000|seed1|1s|eq|nA1');
    const both = playDuel(spec('Mandate', 'Stalker', { seconds: 1, corrected: true, countA: 1, countB: 3 }));
    expect([both.countA, both.countB]).toEqual([1, 3]);
    const stock = playDuel(spec('Mandate', 'Stalker', { seconds: 1, countA: 1 }));
    expect([stock.countA, stock.countB]).toEqual([1, 20]);
    expect([matchCount(1, 1865, 233.33), matchCount(1, 100, 1000)]).toEqual([8, 1]);
  });

  it('the plan carries upgrades and sizes onto the corrected specs, and onto --stock ones', () => {
    const roster = duelRoster().filter((u) => u.id === 'u2050.Dart' || u.id === 'u2050.Sabre');
    const o = parseDuelOptions(['--upgrades', 'TungstenRounds', '--sizes', 'Dart=3', '--same-faction']);
    const plan = planDuels(roster, o);
    expect(plan.length).toBe(2);
    expect(plan.every((d) => d.corrected === true && d.upgrades?.join() === 'u2050.Upgrade_TungstenRounds')).toBe(true);
    expect(plan.map((d) => [d.countA, d.countB])).toEqual([[3, undefined], [undefined, 3]]);
    const stock = planDuels(roster, parseDuelOptions(['--stock', '--upgrades', 'TungstenRounds', '--same-faction']));
    expect(stock.every((d) => d.corrected === undefined && d.upgrades?.length === 1)).toBe(true);
  });
});

describe('determinism', () => {
  it('the same spec played twice is the same duel bit for bit; the seed is part of the spec', () => {
    const a = playDuel(spec('Sabre', 'Ram'));
    const b = playDuel(spec('Sabre', 'Ram'));
    expect(duelFingerprint(a)).toBe(duelFingerprint(b));
    expect(a.id).not.toBe(playDuel(spec('Sabre', 'Ram', { simSeed: 2 })).id);
  });
});

describe('the roster and the plan', () => {
  const roster = duelRoster();
  const unit = (id: string): DuelUnit => roster.find((u) => u.id === `u2050.${id}`)!;

  it('holds every faction\'s combat units and no dozer, harvester, hacker or unarmed unit', () => {
    expect(roster.length).toBeGreaterThan(40);
    expect(new Set(roster.map((u) => u.faction))).toEqual(new Set(['Argent', 'Kiln', 'Fray', 'NullDirective']));
    for (const id of ['Sabre', 'Ram', 'Ripper', 'Partisan', 'Comet']) expect(unit(id)).toBeDefined();
    for (const id of ['Mason', 'Tote', 'Ferry', 'Cipher', 'Ark', 'Snoop']) expect(roster.find((u) => u.id === `u2050.${id}`)).toBeUndefined();
  });

  it('plans every ordered cross-faction pair once per seed, and same-faction pairs only on request', () => {
    const pick = ['Sabre', 'Vigil', 'Ram', 'Ripper'].map(unit); // two Argent, one Kiln, one NullDirective
    const o = { budget: 3000, seeds: 2, seconds: 180, sameFaction: false };
    const cross = planDuels(pick, o);
    expect(cross.length).toBe((4 * 3 - 2) * 2); // 12 ordered pairs less the 2 Argent ones, twice
    expect(cross.some((s) => s.a === 'u2050.Sabre' && s.b === 'u2050.Ram')).toBe(true);
    expect(cross.some((s) => s.a === 'u2050.Ram' && s.b === 'u2050.Sabre')).toBe(true);
    expect(cross.some((s) => s.a === 'u2050.Sabre' && s.b === 'u2050.Vigil')).toBe(false);
    expect(cross.some((s) => s.a === s.b)).toBe(false);
    expect(planDuels(pick, { ...o, sameFaction: true }).length).toBe(12 * 2);
  });

  it('options: defaults, a faction and unit selection, and clear errors', () => {
    expect(parseDuelOptions([])).toMatchObject({ budget: 3000, seeds: 1, seconds: 180, jobs: 1, sameFaction: false });
    const o = parseDuelOptions(['--factions', 'Argent,Kiln', '--units', 'Sabre,u2050.Ram,Vigil', '--budget', '1500', '--seeds', '2', '--jobs', '3']);
    expect(selectRoster(o).map((u) => u.id)).toEqual(['u2050.Ram', 'u2050.Sabre', 'u2050.Vigil']);
    expect(o).toMatchObject({ budget: 1500, seeds: 2, jobs: 3 });
    expect(() => parseDuelOptions(['--factions', 'Mars'])).toThrow(/--factions/);
    expect(() => parseDuelOptions(['--budget', '0'])).toThrow(/--budget/);
    expect(() => parseDuelOptions(['--nope'])).toThrow(/unknown option/);
    expect(() => selectRoster(parseDuelOptions(['--units', 'Nonesuch']))).toThrow(/not a 2050 combat unit/);
  });
});

// ---- the aggregate, on hand-made duels (no sim)
const fake = (a: DuelUnit, b: DuelUnit, winner: DuelResult['winner'], over: Partial<DuelResult> = {}): DuelResult => {
  const s = { a: a.id, b: b.id, budget: 3000, simSeed: 1, seconds: 180 };
  const lost = winner === 'a' ? { leftA: a.cost, leftB: 0 } : winner === 'b' ? { leftA: 0, leftB: b.cost } : { leftA: 0, leftB: 0 };
  return { id: `${a.id}|${b.id}`, spec: s, countA: 1, countB: 1, valueA: a.cost, valueB: b.cost, winner, how: winner === 'noContest' ? 'noContest' : 'elimination', why: winner === 'noContest' ? 'b-cannot-hit' : null, ...lost, damageA: 10, damageB: winner === 'noContest' ? 0 : 10, ticks: 100, seconds: 3, stateHash: '0', ...over };
};
const mk = (id: string, faction: DuelUnit['faction'], cost = 1000): DuelUnit => ({ id: `u2050.${id}`, faction, cost, label: id });

describe('the aggregate', () => {
  it('scores a unit that wins everything high, one that loses everything low, and leaves no-contest duels out of both', () => {
    const star = mk('Star', 'Argent');
    const dud = mk('Dud', 'Kiln');
    const mid = mk('Mid', 'Fray');
    const air = mk('Air', 'NullDirective');
    const roster = [star, dud, mid, air];
    const results: DuelResult[] = [];
    for (let s = 0; s < 10; s++) {
      results.push(fake(star, dud, 'a'), fake(dud, star, 'b'), fake(star, mid, 'a'), fake(mid, star, 'b'), fake(mid, dud, 'a'), fake(dud, mid, 'b'));
      results.push(fake(air, star, 'noContest')); // air bombed a thing that could not answer: a free kill, not a win
    }
    const agg = aggregateDuels(results, roster, 3000);
    const u = (n: string) => agg.units.find((x) => x.id === `u2050.${n}`)!;
    expect(u('Star').winRate).toBe(1);
    expect(u('Star').efficiency).toBe(1);
    expect(u('Star').contested).toBe(40);
    expect(u('Dud').winRate).toBe(0);
    expect(u('Mid').winRate).toBe(0.5);
    expect(u('Air').contested).toBe(0);
    expect(u('Air').noContest).toBe(10);
    expect(u('Air').unopposed).toBe(10);
    expect(u('Air').unopposedKill).toBe(1);
    expect(u('Star').noContest).toBe(10);
    expect(u('Star').cantHit).toBe(10);
    expect(agg.flags.find((f) => f.unit === 'u2050.Air')?.kind).toBe('never-contests');
    expect(agg.matrix['u2050.Star']?.['u2050.Dud']).toBe(1);
    expect(agg.matrix['u2050.Dud']?.['u2050.Star']).toBe(0);
  });

  it('ranks the outliers and keeps specialists out of the medians', () => {
    const units = ['A1', 'A2', 'A3', 'A4'].map((n) => mk(n, 'Argent'));
    const foes = ['K1', 'K2', 'K3', 'K4'].map((n) => mk(n, 'Kiln'));
    const results: DuelResult[] = [];
    for (let s = 0; s < 3; s++) for (const a of units) for (const k of foes) {
      // A1 beats everything, A4 loses to everything, A2 and A3 split with the Kiln by name
      const aWins = a.id.endsWith('A1') ? true : a.id.endsWith('A4') ? false : (a.id.endsWith('A2') ? ['K1', 'K2'] : ['K3', 'K4']).some((n) => k.id.endsWith(n));
      results.push(fake(a, k, aWins ? 'a' : 'b'), fake(k, a, aWins ? 'b' : 'a'));
    }
    const agg = aggregateDuels(results, [...units, ...foes], 3000);
    expect(agg.outliers[0]?.unit).toMatch(/A1|A4|K[1-4]/);
    expect(agg.flags.some((f) => f.unit === 'u2050.A1' && f.kind === 'strong-vs-game')).toBe(true);
    expect(agg.flags.some((f) => f.unit === 'u2050.A4' && f.kind === 'weak-vs-game')).toBe(true);
    expect(agg.flags.some((f) => f.unit === 'u2050.A2' && f.kind === 'strong-vs-game')).toBe(false);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
    const text = duelReport(agg, parseDuelOptions([]), 'test', 1);
    expect(text).toContain('## The imbalances, ranked');
    expect(text).toContain('| A1 |');
  });

  it('a unit that cannot hurt most of the field is a specialist: listed and flagged, never ranked against the all-rounders', () => {
    const aa = mk('Aa', 'Argent');
    const foes = ['F1', 'F2', 'F3', 'F4'].map((n) => mk(n, 'Fray'));
    const results: DuelResult[] = [];
    for (const f of foes) for (let s = 0; s < 4; s++) results.push(fake(aa, f, f.id.endsWith('F1') ? 'a' : 'noContest', { why: 'a-cannot-hit', damageA: f.id.endsWith('F1') ? 10 : 0, damageB: 10 }));
    const agg = aggregateDuels(results, [aa, ...foes], 3000);
    const u = agg.units.find((x) => x.id === aa.id)!;
    expect(u.specialist).toBe(true);
    expect(agg.flags.some((f) => f.unit === aa.id && f.kind === 'counters-little')).toBe(true);
    expect(agg.outliers.some((o) => o.unit === aa.id)).toBe(false);
  });
});

describe('the corrected duel: equal-value groups, upkeep priced in', () => {
  const entry = (id: string, faction: string, money: number, draw?: number, plant?: number) => ({
    id, faction, category: plant === undefined ? 'unit' : 'structure', buildable: 'yes', kinds: plant === undefined ? ['canAttack'] : ['structure', 'fsPower'], cost: { money },
    ...(plant === undefined ? {} : { energy: { production: plant } }), ...(draw === undefined ? {} : { components: [{ type: 'powerUpkeep', config: { draw } }] }),
  });

  it('sizes a 1,615 against a 150 pair to equal value: two of the first, twenty-one of the second (stock: one against twenty)', () => {
    const g = equalGroups(3000, 1615, 150);
    expect([g.countA, g.countB]).toEqual([2, 21]); // 3,230 against 3,150
    expect(g.mismatch).toBeCloseTo(0.0248, 3);
    expect([groupSize(3000, 1615), groupSize(3000, 150)]).toEqual([1, 20]); // 1,615 against 3,000: the lopsidedness the correction removes
    expect(equalGroups(9000, 1615, 150)).toMatchObject({ countA: 6, countB: 64 }); // 9,690 against 9,600
  });

  it('is symmetric, and takes the closest match when nothing is within 5%', () => {
    const ab = equalGroups(3000, 700, 1100);
    const ba = equalGroups(3000, 1100, 700);
    expect([ab.countA, ab.countB]).toEqual([ba.countB, ba.countA]);
    expect(ab.mismatch).toBeLessThanOrEqual(0.05);
    expect(equalGroups(3000, 5000, 4900)).toMatchObject({ countA: 1, countB: 1 });
  });

  it('prices upkeep at the cheapest power plant per point, and does not credit a supplier', () => {
    const rules = [entry('p.Reactor', 'F', 250, undefined, 6), entry('p.Big', 'F', 900, undefined, 6), entry('p.Stalker', 'F', 150, 2), entry('p.Mandate', 'F', 1615, 6), entry('p.Herald', 'F', 400, -8), entry('p.Plain', 'F', 300), entry('p.Orphan', 'G', 100, 1)];
    expect(powerPrice('F', rules as never)).toBeCloseTo(41.6667, 3);
    expect(powerPrice('G', rules as never)).toBeNull();
    const v = (id: string) => unitValue(rules.find((r) => r.id === id) as never, rules as never);
    expect(v('p.Stalker')).toBeCloseTo(233.333, 2);
    expect(v('p.Mandate')).toBeCloseTo(1865, 2);
    expect(v('p.Herald')).toBe(400);
    expect(v('p.Plain')).toBe(300);
    expect(() => v('p.Orphan')).toThrow(/no power plant/);
  });

  it('the real ruleset: a Stalker is worth about 233 and a Mandate about 1,865, a unit with no upkeep is worth its cost', () => {
    const v = unitValues();
    expect(v.get('u2050.Stalker')).toBeCloseTo(233.33, 1);
    expect(v.get('u2050.Mandate')).toBeCloseTo(1865, 0);
    expect(v.get('u2050.Sabre')).toBe(duelRoster().find((u) => u.id === 'u2050.Sabre')!.cost);
    const roster = duelRoster();
    expect(roster.find((u) => u.id === 'u2050.Stalker')!.value).toBeCloseTo(233.33, 1);
    expect(roster.filter((u) => u.arenaLimited === 'noRearm').map((u) => u.id)).toEqual(expect.arrayContaining(['u2050.Shrike', 'u2050.Mantis', 'u2050.Shade']));
    expect(roster.filter((u) => u.arenaLimited === 'needsStructure').map((u) => u.id)).toEqual(['u2050.Conductor', 'u2050.ForwardRelay']);
  });

  it('a corrected duel spawns the equal-value counts (Mandate against Stalker with upkeep), the stock duel the old ones', () => {
    const c = playDuel(spec('Mandate', 'Stalker', { seconds: 1, corrected: true }));
    expect([c.countA, c.countB]).toEqual([2, 16]);
    expect(c.valueA).toBeCloseTo(3730, 0);
    expect(c.valueB).toBeCloseTo(3733.33, 1);
    expect(c.id).toContain('|eq');
    const stock = playDuel(spec('Mandate', 'Stalker', { seconds: 1 }));
    expect([stock.countA, stock.countB]).toEqual([1, 20]);
    expect(stock.id).not.toContain('|eq');
    expect(duelId(spec('Mandate', 'Stalker'))).toBe('u2050.Mandate|u2050.Stalker|b3000|seed1|180s');
  });

  it('--stock turns it off; the plan is corrected by default', () => {
    expect(parseDuelOptions([]).stock).toBe(false);
    expect(parseDuelOptions(['--stock']).stock).toBe(true);
    const roster = [mk('A', 'Argent'), mk('K', 'Kiln')];
    expect(planDuels(roster, parseDuelOptions([])).every((d) => d.corrected === true)).toBe(true);
    expect(planDuels(roster, parseDuelOptions(['--stock'])).every((d) => d.corrected === undefined)).toBe(true);
  });

  it('faction cells count judged units only in the corrected aggregate, everyone in the stock one, and the gap between groups is reported', () => {
    const a1 = mk('A1', 'Argent');
    const jet: DuelUnit = { ...mk('Jet', 'Argent'), arenaLimited: 'noRearm' };
    const k1 = mk('K1', 'Kiln');
    const results: DuelResult[] = [];
    for (let i = 0; i < 10; i++) results.push(fake(a1, k1, 'b'), fake(k1, a1, 'a'), fake(jet, k1, 'a'), fake(k1, jet, 'b'));
    const stock = aggregateDuels(results, [a1, jet, k1], 3000, 'stock');
    const fixed = aggregateDuels(results, [a1, jet, k1], 3000, 'corrected');
    expect(stock.factionMatrix['Argent']?.['Kiln']).toBe(0.5); // the jet's wins offset the Argent unit's losses
    expect(fixed.factionMatrix['Argent']?.['Kiln']).toBe(0); // the jet is apart
    expect(fixed.apart).toEqual([{ unit: 'u2050.Jet', faction: 'Argent', why: 'noRearm' }]);
    expect(stock.apart).toEqual([]);
    expect(fixed.sizing).toMatchObject({ mode: 'corrected', maxMismatch: 0 });
    const gap = [{ ...fake(a1, k1, 'a'), valueA: 2000, valueB: 1800 }];
    expect(aggregateDuels(gap, [a1, k1], 3000, 'corrected').sizing.maxMismatch).toBe(0.1);
    expect(duelReport(fixed, parseDuelOptions([]), 'test', 1)).toContain('Jet | Argent | noRearm');
  });
});
