// The roster-use section of the balance report (RU1 to RU6, plus RU7's hand-written-plan option): the event counting (useTrack.ts), the gates per faction (rosterUse.ts), the options, and the
// plumbing into a real match. The counting tests feed hand-written events, so a number is checked against a value written here, never one derived from the code under test.
import { describe, expect, it } from 'vitest';
import { aiControllerOf } from '@threat-command/sim';
import type { SimEvent } from '@threat-command/sim';
import { commandFor, loadMap, matchId, playMatch } from '../cli/balance/match';
import type { MatchResult, MatchSpec } from '../cli/balance/match';
import { parseOptions, planMatches } from '../cli/balance/plan';
import { MatchRecorder } from '../cli/balance/record';
import type { Recording } from '../cli/balance/record';
import { rosterUseSection } from '../cli/balance/report';
import { rosterInfoOf, rosterIndexOf, rosterUseReport } from '../cli/balance/rosterUse';
import type { RosterInfo } from '../cli/balance/rosterUse';
import { NO_FACTS, TPS, UseTracker, emptyUse } from '../cli/balance/useTrack';
import type { SideUse, TemplateFacts, UseEnv } from '../cli/balance/useTrack';
import { setupAiMatch } from '../cli/mapAi';
import { U2050_FACTIONS } from '../cli/u2050Host';

// ---- a made-up ruleset: the template name says what it is
const FACTS: Record<string, Partial<TemplateFacts>> = {
  Rifle: { unit: true, infantry: true }, Jet: { unit: true, aircraft: true }, Flak: { unit: true, antiAir: true }, Ping: { unit: true, detector: true }, Truck: { unit: true, transport: true },
  Hut: { structure: true, garrison: true }, Wall: { structure: true }, Hacker: { unit: true, infantry: true },
};
const COST: Record<string, number> = { Rifle: 100, Jet: 1600, Flak: 300, Ping: 200, Truck: 400, Hut: 300, Wall: 50, Hacker: 250 };
const env: UseEnv = {
  factsOf: (t) => ({ ...NO_FACTS, ...(FACTS[t] ?? {}) }),
  costOf: (t) => COST[t] ?? 0,
  relation: (a, b) => (a === b ? 'allies' : 'enemies'),
  reloadTicks: (p) => (p === 'Strike' ? 3600 : 0),
  upgradeTargets: (u) => (u === 'Armor' ? ['Rifle'] : u === 'Dud' ? ['Wall'] : []),
  upgradeCost: (u) => (u === 'Armor' ? 250 : u === 'Dud' ? 500 : 0),
};
let nextId = 1;
const created = (tick: number, owner: number, template: string): { id: number; ev: SimEvent } => { const id = nextId++; return { id, ev: { type: 'objectCreated', tick, id, owner, template } as SimEvent }; };
const died = (tick: number, victim: number): SimEvent => ({ type: 'objectDied', tick, victim, killer: null } as SimEvent);
const sec = (s: number): number => s * TPS;

describe('RU2: unit abilities are counted from specialPowerFired', () => {
  it('a unit held for 3 minutes that fired once: held ticks and one use for its template', () => {
    const t = new UseTracker(env, [1, 2]);
    const h = created(0, 1, 'Hacker');
    t.ingest([h.ev, { type: 'specialPowerFired', tick: sec(100), player: 1, power: 'Hack', source: h.id } as SimEvent, died(sec(180), h.id)]);
    const u = t.result(sec(200))[1] as SideUse;
    expect(u.heldTicks['Hacker']).toBe(5400);
    expect(u.firedBy['Hacker']).toBe(1);
    expect((t.result(sec(200))[2] as SideUse).firedBy).toEqual({});
  });
});

describe('RU3: answers to aircraft and to stealth', () => {
  it('enemy aircraft worth 1,600 alive for 60 s with no anti-air for 90 s is one unanswered case at the 60 s mark', () => {
    const t = new UseTracker(env, [1, 2]);
    const jet = created(sec(10), 2, 'Jet');
    t.ingest([jet.ev]);
    t.sampleMinute(5); // 300 s: well past 70 s + 90 s
    const u = t.result(sec(300))[1] as SideUse;
    expect(u.aaCases).toEqual([{ tick: sec(70), answered: false }]);
    expect((t.result(sec(300))[2] as SideUse).aaCases).toEqual([]); // the jet's owner faces no aircraft
  });
  it('anti-air built 80 s after the threat stood answers it; built 100 s after does not', () => {
    const run = (buildAt: number): UseCase[] => {
      const t = new UseTracker(env, [1, 2]);
      t.ingest([created(sec(10), 2, 'Jet').ev, created(buildAt, 1, 'Flak').ev]);
      return (t.result(sec(400))[1] as SideUse).aaCases;
    };
    expect(run(sec(70 + 80))).toEqual([{ tick: sec(70), answered: true }]);
    expect(run(sec(70 + 100))).toEqual([{ tick: sec(70), answered: false }]);
  });
  it('anti-air already standing answers at once; aircraft worth under 1,500 are no threat', () => {
    const t = new UseTracker(env, [1, 2]);
    t.ingest([created(0, 1, 'Flak').ev, created(sec(10), 2, 'Jet').ev]);
    expect((t.result(sec(200))[1] as SideUse).aaCases).toEqual([{ tick: sec(70), answered: true }]);
    const cheap = new UseTracker({ ...env, costOf: (x) => (x === 'Jet' ? 1400 : 0) }, [1, 2]);
    cheap.ingest([created(sec(10), 2, 'Jet').ev]);
    expect((cheap.result(sec(300))[1] as SideUse).aaCases).toEqual([]);
  });
  it('a threat that ends before 60 s is no case', () => {
    const t = new UseTracker(env, [1, 2]);
    const jet = created(sec(10), 2, 'Jet');
    t.ingest([jet.ev, died(sec(50), jet.id)]);
    expect((t.result(sec(300))[1] as SideUse).aaCases).toEqual([]);
  });
  it('the first damage from a stealthed enemy opens the detector question: a detector within 120 s answers, none does not', () => {
    const run = (detectorAt: number | null): UseCase[] => {
      const t = new UseTracker(env, [1, 2]);
      const mine = created(0, 1, 'Wall');
      const enemy = created(0, 2, 'Rifle');
      const evs: SimEvent[] = [mine.ev, enemy.ev, { type: 'stealthRevealed', tick: sec(50), id: enemy.id } as SimEvent, { type: 'damaged', tick: sec(50), victim: mine.id, source: enemy.id, amount: 10 } as SimEvent];
      if (detectorAt !== null) evs.push(created(detectorAt, 1, 'Ping').ev);
      t.ingest(evs);
      return (t.result(sec(400))[1] as SideUse).detectorCases;
    };
    expect(run(sec(50 + 100))).toEqual([{ tick: sec(50), answered: true }]);
    expect(run(null)).toEqual([{ tick: sec(50), answered: false }]);
  });
  it('damage from an enemy that was never stealthed opens no detector question', () => {
    const t = new UseTracker(env, [1, 2]);
    const mine = created(0, 1, 'Wall');
    const enemy = created(0, 2, 'Rifle');
    t.ingest([mine.ev, enemy.ev, { type: 'damaged', tick: sec(50), victim: mine.id, source: enemy.id, amount: 10 } as SimEvent]);
    expect((t.result(sec(400))[1] as SideUse).detectorCases).toEqual([]);
  });
});

describe('RU4: a power is ready, idle, then fired', () => {
  it('ready at 10 s and fired at 250 s: idle 240 s, fired once, reload from the rules', () => {
    const t = new UseTracker(env, [1, 2]);
    const silo = created(0, 1, 'Wall');
    t.ingest([silo.ev, { type: 'specialPowerReady', tick: sec(10), player: 1, power: 'Strike', source: silo.id } as SimEvent, { type: 'specialPowerFired', tick: sec(250), player: 1, power: 'Strike', source: silo.id } as SimEvent]);
    expect((t.result(sec(300))[1] as SideUse).powers['Strike']).toEqual({ firstReady: sec(10), fired: 1, longestIdle: sec(240), reload: 3600 });
  });
  it('a power that never fires sits idle until the game ends', () => {
    const t = new UseTracker(env, [1, 2]);
    t.ingest([{ type: 'specialPowerReady', tick: sec(10), player: 1, power: 'Strike', source: 1 } as SimEvent]);
    expect((t.result(sec(400))[1] as SideUse).powers['Strike']).toMatchObject({ fired: 0, longestIdle: sec(390) });
  });
});

describe('RU5: upgrades and unspent points', () => {
  it('an upgrade is worth the cost of the own objects it changes at the time; counted once per side', () => {
    const t = new UseTracker(env, [1, 2]);
    t.ingest([created(0, 1, 'Rifle').ev, created(0, 1, 'Rifle').ev, created(0, 1, 'Rifle').ev, { type: 'upgradeCompleted', tick: sec(30), player: 1, target: null, upgrade: 'Armor' } as SimEvent, { type: 'upgradeCompleted', tick: sec(31), player: 1, target: null, upgrade: 'Armor' } as SimEvent, { type: 'upgradeCompleted', tick: sec(40), player: 1, target: null, upgrade: 'Dud' } as SimEvent]);
    const u = t.result(sec(60), { 1: 3 })[1] as SideUse;
    expect(u.upgradeBuys).toEqual([{ upgrade: 'Armor', cost: 250, worth: 300 }, { upgrade: 'Dud', cost: 500, worth: 0 }]);
    expect(u.endPurchasePoints).toBe(3);
  });
});

describe('RU6: garrisons and transports', () => {
  it('a base attack with a garrisonable structure standing is answered only if a garrison is manned during it', () => {
    const run = (man: boolean): UseCase[] => {
      const t = new UseTracker(env, [1, 2]);
      const hut = created(0, 1, 'Hut');
      const foe = created(0, 2, 'Rifle');
      const evs: SimEvent[] = [hut.ev, foe.ev, { type: 'damaged', tick: sec(100), victim: hut.id, source: foe.id, amount: 5 } as SimEvent];
      if (man) evs.push({ type: 'garrisoned', tick: sec(110), building: hut.id, unit: 99, entered: true } as SimEvent);
      evs.push({ type: 'damaged', tick: sec(120), victim: hut.id, source: foe.id, amount: 5 } as SimEvent);
      t.ingest(evs);
      return (t.result(sec(300))[1] as SideUse).garrisonAttacks;
    };
    expect(run(true)).toEqual([{ tick: sec(120), answered: true }]);
    expect(run(false)).toEqual([{ tick: sec(120), answered: false }]);
  });
  it('a garrison manned before the attack counts, and an attack with nothing garrisonable standing is no case', () => {
    const t = new UseTracker(env, [1, 2]);
    const hut = created(0, 1, 'Hut');
    const foe = created(0, 2, 'Rifle');
    t.ingest([hut.ev, foe.ev, { type: 'garrisoned', tick: sec(5), building: hut.id, unit: 99, entered: true } as SimEvent, { type: 'damaged', tick: sec(100), victim: hut.id, source: foe.id, amount: 5 } as SimEvent]);
    expect((t.result(sec(300))[1] as SideUse).garrisonAttacks).toEqual([{ tick: sec(100), answered: true }]);
    const w = new UseTracker(env, [1, 2]);
    const wall = created(0, 1, 'Wall');
    const f2 = created(0, 2, 'Rifle');
    w.ingest([wall.ev, f2.ev, { type: 'damaged', tick: sec(100), victim: wall.id, source: f2.id, amount: 5 } as SimEvent]);
    expect((w.result(sec(300))[1] as SideUse).garrisonAttacks).toEqual([]);
  });
  it('minutes with infantry and a transport count from minute 2; riding aboard answers them, a load that stays aboard keeps answering', () => {
    const t = new UseTracker(env, [1, 2]);
    const r = created(0, 1, 'Rifle');
    const tr = created(0, 1, 'Truck');
    t.ingest([r.ev, tr.ev]);
    t.sampleMinute(1); // minute 1 is not counted
    t.sampleMinute(2); // chance, no ride
    t.ingest([{ type: 'contained', tick: sec(150), container: tr.id, passenger: r.id } as SimEvent]);
    t.sampleMinute(3); // chance, rode
    t.sampleMinute(4); // chance, still aboard
    const u = t.result(sec(300))[1] as SideUse;
    expect(u.rideChances).toBe(3);
    expect(u.rideMinutes).toBe(2);
    expect((t.result(sec(300))[2] as SideUse).rideChances).toBe(0);
  });
});

type UseCase = { tick: number; answered: boolean };

// ---- the gates per faction, from hand-made recordings
const rosterInfo: RosterInfo = {
  factions: { Argent: { units: ['u.A1', 'u.A2'], structures: ['u.AS'], exempt: ['u.A2'], abilities: [{ template: 'u.A1', powers: ['Hack'] }], hasDetector: true }, Kiln: { units: ['u.K1'], structures: [], exempt: [], abilities: [], hasDetector: false } },
  unitPowers: ['Hack'],
};
const spec = (over: Partial<MatchSpec> = {}): MatchSpec => ({ factions: ['Argent', 'Kiln'], difficulties: ['normal', 'normal'], map: { kind: 'gen', seed: 1, size: 'S' }, simSeed: 1, minutes: 30, noRushMinutes: 0, ...over });
const sideRec = (player: number, built: string[], use: Partial<SideUse> = {}): Recording['sides'][number] => ({
  player, faction: player === 1 ? 'u2050.FactionArgent' : 'u2050.FactionKiln', stats: { unitsBuilt: 0, unitsLost: 0, unitsKilled: 0, structuresBuilt: 0, structuresLost: 0, structuresKilled: 0, moneyEarned: 0 }, moneySpent: 0, income: {},
  built: Object.fromEntries(built.map((b) => [b, { count: 1, firstAt: 1, lastAt: 1, sumAt: 1 }])), firstAttackTick: null, upgrades: 0, upgradeList: {}, sciences: 0, rank: 1, powersFired: 0, powerList: {}, brownOuts: 0, brownOutEntries: 0, brownOutTicks: 0, brownOutTier3Ticks: 0,
  minutes: [], templates: {}, damageDealt: 0, valueKilled: 0, valueLost: 0, use: { ...emptyUse(), ...use },
});
const result = (s: MatchSpec, a: Recording['sides'][number], b: Recording['sides'][number], winner: 1 | 2 | null, seconds = 1200): MatchResult => ({
  id: JSON.stringify(s), spec: s, command: '', map: { id: 'm', logicHash: 'h' }, outcome: { winner, how: 'elimination' }, ended: true, ticks: seconds * TPS, seconds,
  recording: { sides: [a, b], matrix: {}, gameOverTick: null, winners: null, defeatedAt: {}, templates: {} }, stateHash: '0',
});

describe('rosterUseReport: the gates per faction', () => {
  it('RU1: an unbuilt unit fails, an exempt one does not count, and a long game must field half of the units', () => {
    const all = rosterUseReport([result(spec(), sideRec(1, ['u.A1', 'u.AS']), sideRec(2, ['u.K1']), 1)], rosterInfo).factions;
    const a = all.find((f) => f.faction === 'Argent')!;
    expect(a.neverBuilt).toEqual([]); // u.A2 is exempt
    expect(a.ru1.pass).toBe(true);
    const missing = rosterUseReport([result(spec(), sideRec(1, ['u.A1']), sideRec(2, ['u.K1']), 1)], rosterInfo).factions.find((f) => f.faction === 'Argent')!;
    expect(missing.neverBuilt).toEqual(['u.AS']);
    expect(missing.ru1.pass).toBe(false);
    // a structure the side starts with counts as fielded; a unit nobody made still fails
    const hq = sideRec(1, ['u.A1']);
    hq.templates['u.AS'] = { created: 1, started: 1, damageDealt: 0, valueKilled: 0, kills: 0, valueLost: 0, deaths: 0 };
    const started = rosterUseReport([result(spec(), hq, sideRec(2, ['u.K1']), 1)], rosterInfo).factions.find((f) => f.faction === 'Argent')!;
    expect(started.neverBuilt).toEqual([]);
    expect(started.ru1.pass).toBe(true);
    const stillMissing = rosterUseReport([result(spec(), hq, sideRec(2, []), 1)], rosterInfo).factions.find((f) => f.faction === 'Kiln')!;
    expect(stillMissing.neverBuilt).toEqual(['u.K1']);
    // the median over games longer than 15 min: 1 of 2 non-exempt... units = [u.A1] only, so build nothing of it fails on the share
    const poor = rosterUseReport([result(spec(), sideRec(1, ['u.AS']), sideRec(2, ['u.K1']), 1, 1200), result(spec({ simSeed: 2 }), sideRec(1, ['u.A1', 'u.AS']), sideRec(2, ['u.K1']), 1, 600)], rosterInfo).factions.find((f) => f.faction === 'Argent')!;
    expect(poor.ru1.pass).toBe(false); // u.A1 is built by one of the two sides, but only the long game counts for the median and there the side fielded 0%
  });
  it('RU2: an ability passes at half of the holders and fails below; a unit nobody held for 2 unit-minutes is n/a', () => {
    const held = (fired: number): Partial<SideUse> => ({ heldTicks: { 'u.A1': 3600 }, firedBy: fired > 0 ? { 'u.A1': fired } : {} });
    const pass = rosterUseReport([result(spec(), sideRec(1, [], held(1)), sideRec(2, []), 1), result(spec({ simSeed: 2 }), sideRec(1, [], held(0)), sideRec(2, []), 1)], rosterInfo).factions.find((f) => f.faction === 'Argent')!;
    expect(pass.abilities).toEqual([{ template: 'u.A1', heldSides: 2, usedSides: 1, pass: true }]);
    const fail = rosterUseReport([result(spec(), sideRec(1, [], held(0)), sideRec(2, []), 1)], rosterInfo).factions.find((f) => f.faction === 'Argent')!;
    expect(fail.ru2.pass).toBe(false);
    const brief = rosterUseReport([result(spec(), sideRec(1, [], { heldTicks: { 'u.A1': 3599 } }), sideRec(2, []), 1)], rosterInfo).factions.find((f) => f.faction === 'Argent')!;
    expect(brief.ru2.pass).toBeNull();
  });
  it('RU3: 9 of 10 answered passes, 8 of 10 fails; a faction with no detector ignores detector cases', () => {
    const cases = (yes: number, no: number): UseCase[] => [...Array.from({ length: yes }, () => ({ tick: 1, answered: true })), ...Array.from({ length: no }, () => ({ tick: 1, answered: false }))];
    const g = (yes: number, no: number): ReturnType<typeof rosterUseReport> => rosterUseReport([result(spec(), sideRec(1, [], { aaCases: cases(yes, no) }), sideRec(2, [], { aaCases: cases(yes, no), detectorCases: cases(0, 5) }), 1)], rosterInfo);
    expect(g(9, 1).factions.find((f) => f.faction === 'Argent')!.ru3.pass).toBe(true);
    expect(g(8, 2).factions.find((f) => f.faction === 'Argent')!.ru3.pass).toBe(false);
    const kiln = g(10, 0).factions.find((f) => f.faction === 'Kiln')!;
    expect(kiln.ru3.pass).toBe(true); // Kiln has no detector: its five unanswered detector cases do not count
  });
  it('RU4: fired in 90% of the sides where it was ready for 2 minutes, and median use at least half of the reload allows', () => {
    const power = (fired: number, idle: number, reload = 3600): Partial<SideUse> => ({ powers: { Nuke: { firstReady: 0, fired, longestIdle: idle, reload } } });
    const spec1 = spec({ minutes: 30 });
    const ok = rosterUseReport([result(spec1, sideRec(1, [], power(1, sec(300), 10_000_000)), sideRec(2, []), 1)], rosterInfo).factions.find((f) => f.faction === 'Argent')!;
    expect(ok.powers).toEqual([{ power: 'Nuke', ownedSides: 1, qualifiedSides: 1, firedSides: 1, medianUse: 1, pass: true }]);
    const idle = rosterUseReport([result(spec1, sideRec(1, [], power(0, sec(300), 10_000_000)), sideRec(2, []), 1)], rosterInfo).factions.find((f) => f.faction === 'Argent')!;
    expect(idle.ru4.pass).toBe(false);
    // 1200 s game, reload 100 s: 13 uses allowed (1 + 12); 3 fired is under half
    const slow = rosterUseReport([result(spec1, sideRec(1, [], power(3, sec(5), sec(100))), sideRec(2, []), 1)], rosterInfo).factions.find((f) => f.faction === 'Argent')!;
    expect(slow.powers[0]!.medianUse).toBeCloseTo(3 / 13, 5);
    expect(slow.ru4.pass).toBe(false);
    const unitAbility = rosterUseReport([result(spec1, sideRec(1, [], { powers: { Hack: { firstReady: 0, fired: 0, longestIdle: sec(500), reload: 0 } } }), sideRec(2, []), 1)], rosterInfo).factions.find((f) => f.faction === 'Argent')!;
    expect(unitAbility.powers).toEqual([]); // a unit-hosted power belongs to RU2
  });
  it('RU5: median unspent points over 1 fails; upgrades bought without enough to change fail below 90%', () => {
    const f = (pts: number[], buys: { cost: number; worth: number }[]): ReturnType<typeof rosterUseReport>['factions'][number] => rosterUseReport(pts.map((p, i) => result(spec({ simSeed: i + 1 }), sideRec(1, [], { endPurchasePoints: p, upgradeBuys: i === 0 ? buys.map((b, k) => ({ upgrade: `U${k}`, ...b })) : [] }), sideRec(2, []), 1)), rosterInfo).factions.find((x) => x.faction === 'Argent')!;
    expect(f([0, 1, 5], []).ru5.pass).toBe(true); // median 1
    expect(f([2, 2, 0], []).ru5.pass).toBe(false); // median 2
    const worthy = Array.from({ length: 9 }, () => ({ cost: 100, worth: 100 }));
    expect(f([0], [...worthy, { cost: 100, worth: 99 }]).ru5.pass).toBe(true); // 9 of 10
    expect(f([0], [...worthy.slice(1), { cost: 100, worth: 99 }, { cost: 100, worth: 99 }]).ru5.pass).toBe(false); // 8 of 10
    expect(f([0], [{ cost: 100, worth: -1 }]).ru5.pass).toBe(true); // worth unknown: not counted, points alone decide
  });
  it('RU6: 80% of base attacks garrisoned and half of the rideable minutes', () => {
    const g = (att: UseCase[], chances: number, rode: number): ReturnType<typeof rosterUseReport>['factions'][number] => rosterUseReport([result(spec(), sideRec(1, [], { garrisonAttacks: att, rideChances: chances, rideMinutes: rode }), sideRec(2, []), 1)], rosterInfo).factions.find((x) => x.faction === 'Argent')!;
    const att = (yes: number, no: number): UseCase[] => [...Array.from({ length: yes }, () => ({ tick: 1, answered: true })), ...Array.from({ length: no }, () => ({ tick: 1, answered: false }))];
    expect(g(att(4, 1), 10, 5).ru6.pass).toBe(true);
    expect(g(att(3, 2), 10, 5).ru6.pass).toBe(false);
    expect(g(att(4, 1), 10, 4).ru6.pass).toBe(false);
    expect(g([], 0, 0).ru6.pass).toBeNull();
  });
  it('RU7: only games where exactly one side is `classic` count, for the doctrine side, and a draw is not a win; sides playing the old plan are left out of RU1 to RU6', () => {
    const one = (simSeed: number, winner: 1 | 2 | null): MatchResult => result(spec({ factions: ['Argent', 'Argent'], simSeed, classic: [false, true] }), sideRec(1, ['u.A1']), sideRec(2, ['u.A1']), winner);
    const wins = Array.from({ length: 6 }, (_, i) => one(i + 1, 1));
    const rep = rosterUseReport([...wins, ...Array.from({ length: 4 }, (_, i) => one(i + 10, i === 0 ? null : 2))], rosterInfo);
    expect(rep.planDuels).toHaveLength(1);
    expect(rep.planDuels[0]).toMatchObject({ faction: 'Argent', games: 10, doctrineWins: 6, classicWins: 3, draws: 1, pass: false }); // 60% but the Wilson lower bound is under 50%
    const big = rosterUseReport(Array.from({ length: 96 }, (_, i) => one(i + 1, i < 66 ? 1 : 2)), rosterInfo);
    expect(big.planDuels[0]).toMatchObject({ doctrineWins: 66, classicWins: 30, pass: true }); // 68.8%, lower bound about 59%
    expect(rep.classicSides).toBe(10);
    expect(rep.factions.find((f) => f.faction === 'Argent')!.sides).toBe(10); // only the doctrine side of each game
    // a cross pairing with one classic side is not RU7: the doctrine side would face another faction's plan
    const cross = rosterUseReport([result(spec({ factions: ['Argent', 'Kiln'], classic: [false, true] }), sideRec(1, []), sideRec(2, []), 1)], rosterInfo);
    expect(cross.planDuels).toEqual([]);
    const noDuel = rosterUseReport([result(spec({ classic: [true, true] }), sideRec(1, []), sideRec(2, []), 1)], rosterInfo);
    expect(noDuel.planDuels).toEqual([]);
  });
  it('the report prints PASS, FAIL and n/a per gate and faction', () => {
    const rep = rosterUseReport([result(spec(), sideRec(1, ['u.A1', 'u.AS']), sideRec(2, ['u.K1']), 1)], rosterInfo);
    const text = rosterUseSection(rep).join('\n');
    expect(text).toContain('## Roster use (RU1 to RU6)');
    expect(text).toMatch(/\| RU1 built \| PASS: never built 0/);
    expect(text).toContain('| RU3 answers | n/a: anti-air: no cases');
    expect(text).toContain('| RU6 garrison and transport | n/a:');
  });
});

describe('the recorder runs the counting only when it is given the use environment', () => {
  it('a recorder without it leaves every side use empty; with it the counts reach the recording', () => {
    const evs = [{ type: 'objectCreated', tick: 0, id: 500, owner: 1, template: 'Hacker' } as SimEvent, { type: 'specialPowerFired', tick: 100, player: 1, power: 'Hack', source: 500 } as SimEvent];
    const base = { kindsOf: (t: string) => (t === 'Hacker' ? ['infantry'] : []), costOf: () => 1, relation: (a: number, b: number): 'allies' | 'enemies' => (a === b ? 'allies' : 'enemies') };
    const off = new MatchRecorder(base, [{ player: 1, faction: 'f' }, { player: 2, faction: 'g' }]);
    off.ingest(evs);
    expect(off.result(200).sides[0]!.use).toEqual(emptyUse());
    const on = new MatchRecorder({ ...base, use: env }, [{ player: 1, faction: 'f' }, { player: 2, faction: 'g' }]);
    on.ingest(evs);
    expect(on.result(200, { 1: 2 }).sides[0]!.use).toMatchObject({ firedBy: { Hacker: 1 }, heldTicks: { Hacker: 200 }, endPurchasePoints: 2 });
  });
});

describe('options: --classic and --doctrine', () => {
  it('--classic second marks the second-listed faction and it travels with the faction when the starts swap', () => {
    const specs = planMatches(parseOptions(['--pairings', 'Argent-Kiln', '--classic', 'second', '--mapseeds', '1']));
    expect(specs.map((s) => [s.factions.join('-'), s.classic])).toEqual([['Argent-Kiln', [false, true]], ['Kiln-Argent', [true, false]]]);
  });
  it('a mirror with one classic side is two games (each side takes a turn on start 1), not one', () => {
    const specs = planMatches(parseOptions(['--pairings', 'Argent-Argent', '--classic', 'second', '--mapseeds', '1']));
    expect(specs.map((s) => s.classic)).toEqual([[false, true], [true, false]]);
  });
  it('without --classic a spec carries no classic or doctrine key, so its id and command are unchanged', () => {
    const [s] = planMatches(parseOptions(['--pairings', 'Argent-Kiln', '--starts', 'as-listed', '--mapseeds', '1']));
    expect(Object.keys(s!)).not.toContain('classic');
    expect(Object.keys(s!)).not.toContain('doctrine');
  });
  it('--doctrine all names the six features, a list names its own, and a bad name is refused', () => {
    expect(parseOptions(['--doctrine', 'all']).doctrine).toEqual(['ledger', 'composition', 'abilities', 'powers', 'purchases', 'support']);
    expect(parseOptions(['--doctrine', 'support,ledger']).doctrine).toEqual(['support', 'ledger']);
    expect(() => parseOptions(['--doctrine', 'nope'])).toThrow(/not a feature/);
    expect(() => parseOptions(['--classic', 'third'])).toThrow(/first, second/);
  });
  it('the command that replays a classic match carries the flags, and the match id names them', () => {
    const [s] = planMatches(parseOptions(['--pairings', 'Argent-Kiln', '--classic', 'first', '--doctrine', 'ledger', '--starts', 'as-listed', '--mapseeds', '1']));
    expect(commandFor(s!)).toContain('--classic first --doctrine ledger');
    expect(matchId(s!)).toContain('|classic first|doctrine ledger');
    expect(commandFor({ ...s!, classic: undefined, doctrine: undefined })).not.toContain('--classic');
  });
});

describe('the roster index feeds the real rosterInfo', () => {
  it('every playable faction has units, and at least one has an ability with a rule', () => {
    const info = rosterInfoOf(rosterIndexOf());
    expect(Object.keys(info.factions).sort()).toEqual(['Argent', 'Fray', 'Kiln', 'NullDirective']);
    for (const f of Object.values(info.factions)) expect(f.units.length).toBeGreaterThan(5);
    expect(Object.values(info.factions).flatMap((f) => f.abilities).length).toBeGreaterThan(0);
    expect(info.unitPowers.length).toBeGreaterThan(0);
  });
});

describe('the hand-written plan option reaches the controller (real 2050 world)', () => {
  it('player 2 with `classic` runs without the doctrine; player 1 with `doctrine` has it', async () => {
    const c = await loadMap({ kind: 'gen', seed: 1, size: 'S' });
    const opts = { game: '2050' as const, seed: 1, factions: [U2050_FACTIONS.Argent, U2050_FACTIONS.Argent], doctrine: ['composition' as const] };
    const both = setupAiMatch(c, { ...opts, classic: [false, true] });
    expect(aiControllerOf(both.world, 1)!.doctrine.features).toEqual(['composition']);
    expect(aiControllerOf(both.world, 2)!.doctrine.on).toBe(false);
    const neither = setupAiMatch(c, opts);
    expect(aiControllerOf(neither.world, 2)!.doctrine.features).toEqual(['composition']);
  });
  it('a short real game fills the roster-use counts, and `classic` plays without the abilities doctrine the shipped plans carry (so its game differs from the plain one, and `classic` on neither side is the plain game)', async () => {
    const s: MatchSpec = { factions: ['Argent', 'Kiln'], difficulties: ['normal', 'normal'], map: { kind: 'gen', seed: 1, size: 'S' }, simSeed: 7, minutes: 8, noRushMinutes: 0 }; // sim seed 7 since the crowding fix (2026-12-08; seed 6 played the same game with and without the abilities doctrine); sim seed 5 since the footprint fixes and the faction retune (2026-11-28; seed 3 ends classic and plain on one hash, seed 4 fails too); sim seed 3 since the 2050 AI bases were mirrored (2026-11-27; sim seeds 1, 2 and 6 now end on one hash, 3 to 5 differ). Before: seed 1 again: with Kiln's 2 to 3 Levy wave the doctrine's first effect lands inside minute 8 on seed 1 (classic and plain differ), while seeds 2 to 5 end on one hash
    const plain = await playMatch(s);
    const classic = await playMatch({ ...s, classic: [false, true] });
    expect(classic.stateHash).not.toBe(plain.stateHash);
    expect((await playMatch({ ...s, classic: [false, false] })).stateHash).toBe(plain.stateHash);
    expect(plain.recording.sides[0]!.use.endPurchasePoints).not.toBeNull();
    expect(Object.keys(plain.recording.sides[0]!.use.heldTicks).length).toBeGreaterThan(3);
  }, 300_000);
});
