// The balance harness plays generals (`npm run balance -- --generals ...`, docs/tools/balance.md, docs/plans/2050-generals-build.md section 5 "Harness"): the plan, the match ids and commands, the
// record field (and records without it), the grant on the real ruleset, and the report's three sections. Hand-made results for the report; one real one-minute match for the grant.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { aggregate } from '../cli/balance/aggregate';
import { generalCoverage, generalPairings, generalReport, generalSection, rankTimes } from '../cli/balance/generalReport';
import type { GeneralEnv } from '../cli/balance/generalReport';
import { parseGeneralSets, upgradesOfSpec } from '../cli/balance/generals';
import { commandFor, matchId, playMatch } from '../cli/balance/match';
import type { MatchResult, MatchSpec } from '../cli/balance/match';
import { parseOptions, planMatches } from '../cli/balance/plan';
import { MatchRecorder } from '../cli/balance/record';
import type { Recording, SideRecord } from '../cli/balance/record';
import { markdownReport } from '../cli/balance/report';
import { HELD_TICKS, emptyUse } from '../cli/balance/useTrack';

const plan = (...args: string[]): MatchSpec[] => planMatches(parseOptions(args));
const spec = (over: Partial<MatchSpec> = {}): MatchSpec => ({ factions: ['Argent', 'Kiln'], difficulties: ['normal', 'normal'], map: { kind: 'gen', seed: 1, size: 'S' }, simSeed: 1, minutes: 30, noRushMinutes: 0, ...over });

describe('the plan', () => {
  it('without --generals no spec names a general, the counts are the base\'s (48 default, 768 gate), and no faction has a mode (Argent, Kiln, Fray and the Null Directive have generals)', () => {
    const d = plan();
    expect(d).toHaveLength(48);
    expect(plan('--gate')).toHaveLength(768);
    for (const s of [...d, ...plan('--gate')]) {
      expect(s).not.toHaveProperty('generals');
      expect(matchId(s)).not.toContain('generals');
      s.factions.forEach((f, i) => { expect(s.modes?.[i] ?? '', f).toBe(''); });
    }
  });

  it('--generals Argent=skyward seats the general on every Argent side, travelling with the faction when the starts swap', () => {
    const p = plan('--pairings', 'Argent-Kiln', '--mapseeds', '1', '--generals', 'Argent=skyward');
    expect(p.map((s) => [s.factions.join('-'), s.generals])).toEqual([['Argent-Kiln', ['skyward', '']], ['Kiln-Argent', ['', 'skyward']]]);
    expect(p.map((s) => s.modes)).toEqual([undefined, undefined]); // K11: Kiln has generals, so neither side takes a mode
    expect(plan('--pairings', 'Argent-NullDirective', '--mapseeds', '1', '--generals', 'Argent=skyward').map((s) => s.modes)).toEqual([undefined, undefined]); // N8: the Null Directive has generals too, so no side takes a mode
    expect(plan('--pairings', 'Argent-Argent', '--mapseeds', '1', '--generals', 'argent:hardlight')[0]?.generals).toEqual(['hardlight', 'hardlight']);
  });

  it('--generals all plans Standard, then each of the three generals of each faction that has them, as their own sets of matches', () => {
    const p = plan('--pairings', 'Argent-Kiln', '--mapseeds', '1', '--generals', 'all');
    expect(p).toHaveLength(14); // Standard (2 starts) + three Argent generals + three Kiln generals (K11), each from both starts; Fray is not in this pairing
    expect(p.map((s) => (s.generals ?? []).find((g) => g !== '') ?? 'standard')).toEqual(['standard', 'standard', 'skyward', 'skyward', 'hardlight', 'hardlight', 'netrunner', 'netrunner', 'ironclad', 'ironclad', 'host', 'host', 'firestorm', 'firestorm']);
    expect(new Set(p.map(matchId)).size).toBe(14);
    // N8: every faction has generals now: the Null Directive mirror plans Standard and its three, each from both starts, with the mirror's two starts folded together
    expect(plan('--pairings', 'NullDirective-NullDirective', '--mapseeds', '1', '--generals', 'all')).toHaveLength(4);
    // Fray has generals (F11) and so has the Null Directive (N8): the pairing plans Standard, Fray's three and the Null Directive's three, from both starts
    expect(plan('--pairings', 'Fray-NullDirective', '--mapseeds', '1', '--generals', 'all')).toHaveLength(14);
    expect(plan('--pairings', 'Kiln-Fray', '--mapseeds', '1', '--generals', 'all')).toHaveLength(14); // Standard (2 starts) + three Kiln generals + three Fray generals, each from both starts
  });

  it('an unknown general, an unknown faction and a repeated faction are errors that name the valid keys', () => {
    expect(() => plan('--generals', 'Argent=sky')).toThrow(/"sky" is not a general of Argent.*Argent: standard, skyward, hardlight, netrunner/);
    expect(() => plan('--generals', 'Kiln=skyward')).toThrow(/"skyward" is not a general of Kiln.*Kiln: standard, ironclad, host, firestorm/);
    expect(() => plan('--generals', 'Fray=ironclad')).toThrow(/"ironclad" is not a general of Fray.*Fray: standard, wreckers, ghost-cell, sky-rats/);
    expect(() => plan('--generals', 'NullDirective=ironclad')).toThrow(/"ironclad" is not a general of NullDirective.*NullDirective: standard, swarm, colossus, grid/);
    expect(() => plan('--generals', 'Nobody=skyward')).toThrow(/not a faction/);
    expect(() => plan('--generals', 'Argent=skyward,Argent=hardlight')).toThrow(/names Argent twice/);
    expect(() => plan('--generals')).toThrow(/wants Faction=key entries or all/);
    expect(() => parseGeneralSets('Argent')).toThrow(/is not Faction=key/);
  });

  it('--generals all --gate is the gate set plus each general of Argent, Kiln, Fray and the Null Directive against the other three factions at Standard, from both starts, on every map and sim seed', () => {
    const base = plan('--gate');
    const g = plan('--gate', '--generals', 'all');
    expect(g.slice(0, base.length).map(matchId)).toEqual(base.map(matchId)); // the plain gate set comes first, unchanged
    const extra = g.slice(base.length);
    expect(extra).toHaveLength(4 * 3 * (3 * 96 + 48)); // four factions with generals (Argent, Kiln, Fray, N8: the Null Directive) x three generals x (three cross pairings of 96 games + the mirror of 48)
    const sets = { Argent: ['skyward', 'hardlight', 'netrunner'], Kiln: ['ironclad', 'host', 'firestorm'], Fray: ['wreckers', 'ghost-cell', 'sky-rats'], NullDirective: ['swarm', 'colossus', 'grid'] } as const;
    for (const [owner, keys] of Object.entries(sets)) for (const key of keys) for (const other of ['Argent', 'Kiln', 'Fray', 'NullDirective'].filter((f) => f !== owner)) {
      const games = extra.filter((s) => s.factions.includes(other as never) && s.factions.includes(owner as never) && s.generals?.includes(key));
      expect(games, `${owner} ${key} against ${other}`).toHaveLength(96);
      for (const s of games) expect(s.generals?.[s.factions.indexOf(other as never)]).toBe(''); // the opponent is Standard
    }
    for (const key of ['swarm', 'colossus', 'grid']) for (const other of ['Argent', 'Kiln', 'Fray']) {
      const games = extra.filter((s) => s.factions.includes(other as never) && s.factions.includes('NullDirective') && s.generals?.includes(key));
      expect(games, `${key} against ${other}`).toHaveLength(96);
      for (const s of games) expect(s.generals?.[s.factions.indexOf(other as never)]).toBe(''); // the opponent is Standard
    }
  });

  it('a match\'s printed command plans exactly that match again, general included', () => {
    for (const s of plan('--pairings', 'Argent-Kiln,Argent-Argent', '--mapseeds', '1', '--generals', 'all')) {
      expect(planMatches(parseOptions(commandFor(s).replace('npm run balance -- ', '').split(' ')))).toEqual([s]);
    }
  });
});

describe('the plan: a general against Standard in the Argent mirror (--versus)', () => {
  it('--versus Argent=skyward:standard plays the Argent mirror with the generals swapping starts with the sides: 96 games over the gate seeds, 48 with Skyward on start 1', () => {
    const p = plan('--gate', '--pairings', 'Argent-Argent', '--versus', 'Argent=skyward:standard');
    expect(p).toHaveLength(96);
    expect(p.every((s) => s.factions[0] === 'Argent' && s.factions[1] === 'Argent')).toBe(true);
    expect(p.filter((s) => s.generals?.[0] === 'skyward' && s.generals[1] === '')).toHaveLength(48);
    expect(p.filter((s) => s.generals?.[0] === '' && s.generals[1] === 'skyward')).toHaveLength(48);
    expect(new Set(p.map(matchId)).size).toBe(96);
    expect(plan('--pairings', 'Argent-Argent', '--mapseeds', '1', '--versus', 'Argent=hardlight:standard', '--starts', 'as-listed').map((s) => s.generals)).toEqual([['hardlight', '']]);
  });

  it('plays only the mirror of its faction, adds no plain run, and several entries are several sets; with --generals the plain run and the mirror both come', () => {
    expect(plan('--mapseeds', '1', '--versus', 'Argent=skyward:standard').every((s) => s.factions[0] === 'Argent' && s.factions[1] === 'Argent')).toBe(true);
    const two = plan('--pairings', 'Argent-Argent', '--mapseeds', '1', '--versus', 'Argent=skyward:standard,Argent=hardlight:netrunner');
    expect(two.map((s) => s.generals)).toEqual([['skyward', ''], ['', 'skyward'], ['hardlight', 'netrunner'], ['netrunner', 'hardlight']]);
    const both = plan('--pairings', 'Argent-Argent,Argent-Kiln', '--mapseeds', '1', '--generals', 'Argent=skyward', '--versus', 'Argent=hardlight:standard');
    expect(both.filter((s) => s.factions[0] === s.factions[1] && s.generals?.[0] !== s.generals?.[1])).toHaveLength(2);
    expect(both.filter((s) => s.generals?.[0] === 'skyward' || s.generals?.[1] === 'skyward')).toHaveLength(3); // the mirror (one match) and Argent-Kiln from both starts
  });

  it('refuses what is not a mixed mirror and names the valid generals', () => {
    expect(() => plan('--versus', 'Argent=sky:standard')).toThrow(/"sky" is not a general of Argent.*Argent: standard, skyward, hardlight, netrunner/);
    expect(() => plan('--versus', 'Argent=skyward:skyward')).toThrow(/gives both sides skyward/);
    expect(() => plan('--versus', 'Kiln=skyward:standard')).toThrow(/"skyward" is not a general of Kiln/);
    expect(() => plan('--versus', 'Fray=skyward:standard')).toThrow(/"skyward" is not a general of Fray/);
    expect(() => plan('--versus', 'NullDirective=skyward:standard')).toThrow(/"skyward" is not a general of NullDirective/);
    expect(() => plan('--versus', 'Argent=skyward')).toThrow(/is not Faction=first:second/);
    expect(() => plan('--versus')).toThrow(/wants Faction=first:second/);
    expect(() => plan('--pairings', 'Argent-Kiln', '--versus', 'Argent=skyward:standard')).toThrow(/add Argent-Argent to --pairings/);
  });

  it('a mixed-mirror match\'s printed command plans exactly that match again', () => {
    for (const s of plan('--pairings', 'Argent-Argent', '--mapseeds', '1', '--versus', 'Argent=skyward:standard,Argent=hardlight:netrunner')) {
      expect(commandFor(s)).toContain('--generals 1:Argent=');
      expect(planMatches(parseOptions(commandFor(s).replace('npm run balance -- ', '').split(' ')))).toEqual([s]);
    }
  });
});

describe('the match id and the grant', () => {
  it('the id names each side\'s general, so two runs with different generals never share an id, and Standard keeps the id it had', () => {
    const a = spec({ generals: ['skyward', ''] });
    const b = spec({ generals: ['hardlight', ''] });
    expect(matchId(a)).toContain('|generals Argent=skyward');
    expect(new Set([matchId(a), matchId(b), matchId(spec())]).size).toBe(3);
    expect(matchId(spec())).toBe('Argent-Kiln|normal:normal|gen-S-1|seed1|30m');
    // a mixed mirror still says which start had which
    expect(matchId(spec({ factions: ['Argent', 'Argent'], generals: ['skyward', ''] }))).not.toBe(matchId(spec({ factions: ['Argent', 'Argent'], generals: ['', 'skyward'] })));
  });

  it('the general is granted as the player upgrade the lobby\'s table names, a mode as its upgrade, and a side with both is refused', () => {
    expect(upgradesOfSpec(spec({ generals: ['skyward', ''], modes: ['', 'defensive'] }))).toEqual([['u2050.Upgrade_GeneralSkyward'], ['u2050.Upgrade_ModeDefensive']]);
    expect(upgradesOfSpec(spec({ generals: ['netrunner', ''] }))).toEqual([['u2050.Upgrade_GeneralNetrunner'], []]);
    expect(upgradesOfSpec(spec())).toBeUndefined();
    expect(() => upgradesOfSpec(spec({ generals: ['skyward', ''], modes: ['defensive', ''] }))).toThrow(/mode "defensive" and the general "skyward"/);
    expect(() => upgradesOfSpec(spec({ generals: ['nope', ''] }))).toThrow(/"nope" is not one of Argent's \(skyward, hardlight, netrunner\)/);
  });

  it('on the real ruleset an Argent side with Skyward owns its upgrade from tick 0 and no mode upgrade; the record says so; Standard owns nothing', async () => {
    const sky = await playMatch(spec({ factions: ['Argent', 'NullDirective'], generals: ['skyward', ''], minutes: 1 })); // N8: no faction is left with modes
    expect(sky.recording.sides[0]).toMatchObject({ faction: 'u2050.FactionArgent', general: 'skyward', startUpgrades: ['u2050.Upgrade_GeneralSkyward'] });
    expect(sky.recording.sides[1]).toMatchObject({ general: 'standard', startUpgrades: [] }); // the Null Directive at Standard owns nothing
    expect(sky.id).toContain('|generals Argent=skyward');
    const std = await playMatch(spec({ factions: ['Argent', 'NullDirective'], minutes: 1 }));
    expect(std.recording.sides[0]).toMatchObject({ general: 'standard', startUpgrades: [] });
    expect(std.stateHash).not.toBe(sky.stateHash);
    const iron = await playMatch(spec({ generals: ['', 'ironclad'], minutes: 1 })); // K11: a Kiln side owns its general's upgrade from tick 0 and no mode upgrade
    expect(iron.recording.sides[1]).toMatchObject({ faction: 'u2050.FactionKiln', general: 'ironclad', startUpgrades: ['u2050.Upgrade_GeneralIronclad'] });
    const grid = await playMatch(spec({ factions: ['Argent', 'NullDirective'], generals: ['', 'grid'], minutes: 1 })); // N8: the Null Directive's general is granted the same way
    expect(grid.recording.sides[1]).toMatchObject({ faction: 'u2050.FactionNullDirective', general: 'grid', startUpgrades: ['u2050.Upgrade_GeneralGrid'] });
  }, 120_000);
});

describe('the record', () => {
  const kinds = (): MatchRecorder => new MatchRecorder({ kindsOf: () => [], costOf: () => 0, relation: () => 'enemies' }, [{ player: 1, faction: 'Argent', general: 'skyward' }, { player: 2, faction: 'Kiln' }]);
  const rank = (tick: number, player: number, level: number): SimEvent => ({ type: 'rankChanged', tick, player, level });
  const bought = (tick: number, player: number, science: string): SimEvent => ({ type: 'sciencePurchased', tick, player, science, cost: 1 });

  it('a side carries its general; a faction without generals carries none', () => {
    const out = kinds().result();
    expect(out.sides[0]?.general).toBe('skyward');
    expect(out.sides[1]).not.toHaveProperty('general');
  });

  it('the tick of each rank is kept, a jump over a rank gives the rank passed the same tick, and a later event never moves a tick already set', () => {
    const r = kinds();
    r.ingest([rank(900, 1, 2), rank(2000, 1, 4), rank(2000, 1, 3), rank(5000, 2, 2)]);
    r.ingest([rank(9999, 1, 4)]);
    const [a, b] = r.result().sides as [SideRecord, SideRecord];
    expect(a.rankAt).toEqual({ 2: 900, 3: 2000, 4: 2000 });
    expect(a.rank).toBe(4);
    expect(b.rankAt).toEqual({ 2: 5000 });
  });

  it('the sciences bought are kept by side', () => {
    const r = kinds();
    r.ingest([bought(1, 1, 'u2050.Science_Blind'), bought(2, 1, 'u2050.Science_Blind'), bought(3, 2, 'u2050.Science_Stoke')]);
    const [a, b] = r.result().sides as [SideRecord, SideRecord];
    expect(a.scienceList).toEqual({ 'u2050.Science_Blind': 2 });
    expect(b.scienceList).toEqual({ 'u2050.Science_Stoke': 1 });
    expect(a.sciences).toBe(2);
  });
});

// ---- hand-made results for the report
const SKY = 'u2050.Upgrade_GeneralSkyward';
const HARD = 'u2050.Upgrade_GeneralHardlight';
const env: GeneralEnv = {
  info: {
    factions: { Argent: { units: ['u2050.Talon', 'u2050.Vigil', 'u2050.Comet', 'u2050.Kite', 'u2050.Lancer', 'u2050.Stratos'], structures: ['u2050.Hub', 'u2050.Pad'], exempt: ['u2050.Pad'], abilities: [{ template: 'u2050.Lancer', powers: ['u2050.Power_Lance'] }], hasDetector: false }, Kiln: { units: ['u2050.Ember'], structures: [], exempt: [], abilities: [], hasDetector: false } },
    unitPowers: ['u2050.Power_Lance'],
  },
  gates: { 'u2050.Talon': { needs: [SKY], without: [], sciences: [] }, 'u2050.Vigil': { needs: [], without: [SKY], sciences: [] }, 'u2050.Comet': { needs: [], without: [HARD], sciences: [] }, 'u2050.Stratos': { needs: [SKY], without: [], sciences: ['u2050.Science_Unit_Stratos'] } },
  upgrades: { 'Argent/skyward': SKY, 'Argent/hardlight': HARD },
  cards: { Argent: ['u2050.Science_Blind', 'u2050.Science_Recall'], Kiln: [] },
};
const side = (player: number, faction: string, over: Partial<SideRecord> = {}): SideRecord => ({
  player, faction, stats: { unitsBuilt: 0, unitsLost: 0, unitsKilled: 0, structuresBuilt: 0, structuresLost: 0, structuresKilled: 0, moneyEarned: 0 }, moneySpent: 0, income: {}, built: {}, firstAttackTick: null, upgrades: 0, upgradeList: {}, sciences: 0, rank: 1, powersFired: 0, powerList: {}, brownOuts: 0, brownOutEntries: 0, brownOutTicks: 0, brownOutTier3Ticks: 0, minutes: [],
  templates: {}, damageDealt: 0, valueKilled: 0, valueLost: 0, structureDamage: 0, lastStructureHitTick: null, waves: [], standing: null, use: emptyUse(), ...over,
});
const built = (...ts: string[]): SideRecord['built'] => Object.fromEntries(ts.map((t) => [t, { count: 1, firstAt: 100, lastAt: 100, sumAt: 100 }]));
const fake = (s: MatchSpec, winner: 1 | 2 | null, sides: [SideRecord, SideRecord], seconds = 600): MatchResult => ({
  id: matchId(s), spec: s, command: commandFor(s), map: { id: 'm', logicHash: 'h' }, outcome: { winner, how: winner === null ? 'draw' : 'elimination' }, ended: true, ticks: seconds * 30, seconds,
  recording: { sides, matrix: {}, gameOverTick: null, winners: winner === null ? [] : [winner], defeatedAt: {}, templates: {} } satisfies Recording, stateHash: '0',
});
const A = (general: string | undefined, over: Partial<SideRecord> = {}): SideRecord => side(1, 'u2050.FactionArgent', { ...(general === undefined ? {} : { general }), ...over });
const K = (over: Partial<SideRecord> = {}): SideRecord => side(2, 'u2050.FactionKiln', over);
const Ka = (over: Partial<SideRecord> = {}): SideRecord => side(1, 'u2050.FactionKiln', over);
const Aa = (general: string, over: Partial<SideRecord> = {}): SideRecord => side(2, 'u2050.FactionArgent', { general, ...over });

describe('the report: win rate per general', () => {
  const results = [
    fake(spec({ generals: ['skyward', ''] }), 1, [A('skyward'), K()]),
    fake(spec({ generals: ['skyward', ''], simSeed: 2 }), 2, [A('skyward'), K()]),
    fake(spec({ factions: ['Kiln', 'Argent'], generals: ['', 'skyward'] }), 2, [Ka(), Aa('skyward')]), // swapped start: Skyward on start 2 wins
    fake(spec({ generals: ['hardlight', ''] }), 2, [A('hardlight'), K()]),
    fake(spec(), 1, [A('standard'), K()]),
  ];
  it('is one row per matchup with its game count and Wilson interval: Skyward against Kiln is 2 wins of 3 games', () => {
    const rows = generalPairings(results);
    const sky = rows.find((r) => r.label === 'Argent/skyward v Kiln normal');
    expect(sky).toMatchObject({ games: 3, aWins: 2, bWins: 1, draws: 0, aGeneral: 'skyward' });
    expect(sky?.aRate.n).toBe(3);
    expect(sky?.aRate.rate).toBeCloseTo(2 / 3, 10);
    expect(rows.map((r) => r.label)).toEqual(['Argent/hardlight v Kiln normal', 'Argent/skyward v Kiln normal', 'Argent/standard v Kiln normal']);
    expect(rows.find((r) => r.label === 'Argent/hardlight v Kiln normal')).toMatchObject({ games: 1, aWins: 0, bWins: 1 });
  });
  it('a mixed mirror is its own row, Skyward against Standard with the win rate for Skyward from both starts, and not a row of the plain pairing table', () => {
    const mixed = [
      fake(spec({ factions: ['Argent', 'Argent'], generals: ['skyward', ''] }), 1, [A('skyward'), Aa('standard')]),
      fake(spec({ factions: ['Argent', 'Argent'], generals: ['', 'skyward'] }), 2, [A('standard'), Aa('skyward')]),
      fake(spec({ factions: ['Argent', 'Argent'], generals: ['skyward', ''], simSeed: 2 }), 2, [A('skyward'), Aa('standard')]),
    ];
    const rows = generalPairings(mixed);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ label: 'Argent/skyward v Argent/standard normal', mirror: false, games: 3, aWins: 2, bWins: 1, aGeneral: 'skyward', bGeneral: 'standard' });
    expect(aggregate({ results: mixed }).pairings).toEqual([]);
    expect(aggregate({ results: [...mixed, fake(spec({ factions: ['Argent', 'Argent'], generals: ['skyward', 'skyward'] }), 1, [A('skyward'), Aa('skyward')])] }).pairings.map((p) => [p.label, p.games])).toEqual([['Argent v Argent normal mirror', 1]]);
  });
  it('is empty for a run whose records name no general (an older run), and the older records still aggregate', () => {
    const old = [fake(spec(), 1, [A(undefined), K()]), fake(spec({ simSeed: 2 }), 2, [A(undefined), K()])];
    expect(generalPairings(old)).toEqual([]);
    expect(generalCoverage(old, env)).toEqual([]);
    expect(rankTimes(old).map((r) => r.side)).toEqual(['Argent', 'Kiln']);
    expect(aggregate({ results: old }).pairings).toHaveLength(1);
    expect(generalSection(generalReport(old, env))).toEqual([]);
  });
});

describe('the report: the time each rank was reached', () => {
  it('is the median tick over the sides that reached it, with how many did, per side and general', () => {
    const results = [
      fake(spec({ generals: ['skyward', ''] }), 1, [A('skyward', { rankAt: { 2: 5400, 3: 12600 } }), K({ rankAt: { 2: 6000 } })]),
      fake(spec({ generals: ['skyward', ''], simSeed: 2 }), 1, [A('skyward', { rankAt: { 2: 6600 } }), K()]),
      fake(spec({ generals: ['skyward', ''], simSeed: 3 }), 1, [A('skyward', { rankAt: { 2: 9000, 3: 15000, 4: 21000, 5: 30000 } }), K()]),
    ];
    const rows = rankTimes(results);
    const sky = rows.find((r) => r.side === 'Argent/skyward');
    expect(sky?.sides).toBe(3);
    expect(sky?.ranks).toEqual([{ rank: 2, reached: 3, medianTick: 6600 }, { rank: 3, reached: 2, medianTick: 13800 }, { rank: 4, reached: 1, medianTick: 21000 }, { rank: 5, reached: 1, medianTick: 30000 }]);
    expect(rows.find((r) => r.side === 'Kiln')?.ranks[0]).toEqual({ rank: 2, reached: 1, medianTick: 6000 });
    expect(rows.find((r) => r.side === 'Kiln')?.ranks[3]).toEqual({ rank: 5, reached: 0, medianTick: null });
  });
});

describe('the report: never built, never fired, cards never bought, per general', () => {
  const sky = (over: Partial<SideRecord> = {}): SideRecord => A('skyward', { startUpgrades: [SKY], ...over });
  it('leaves out what the general gave up, what another general adds and what is exempt; lists the rest unbuilt', () => {
    const results = [fake(spec({ generals: ['skyward', ''] }), 1, [sky({ built: built('u2050.Kite', 'u2050.Hub') }), K()])];
    const [c] = generalCoverage(results, env);
    expect(c).toMatchObject({ faction: 'Argent', general: 'skyward', sides: 1, startUpgrades: [SKY] });
    // Vigil is given up by Skyward; Pad is exempt; Kite and Hub were built: Comet, Lancer, Stratos and Talon remain
    expect(c?.neverBuilt).toEqual(['u2050.Comet', 'u2050.Lancer', 'u2050.Stratos', 'u2050.Talon']);
    const hard = generalCoverage([fake(spec({ generals: ['hardlight', ''] }), 1, [A('hardlight'), K()])], env)[0];
    // Hardlight gives up the Comet and cannot have the Talon or Stratos (Skyward's); the Vigil is its to build
    expect(hard?.neverBuilt).toEqual(['u2050.Hub', 'u2050.Kite', 'u2050.Lancer', 'u2050.Vigil']);
    const std = generalCoverage([fake(spec(), 1, [A('standard'), K()])], env)[0];
    expect(std?.neverBuilt).not.toContain('u2050.Talon');
  });
  it('lists an ability held two unit-minutes and never used, and a power a side had and never fired', () => {
    const held = { ...emptyUse(), heldTicks: { 'u2050.Lancer': HELD_TICKS }, powers: { 'u2050.Power_Blind': { firstReady: 100, fired: 0, longestIdle: 5000, reload: 0 }, 'u2050.Power_Recall': { firstReady: 100, fired: 2, longestIdle: 5000, reload: 0 } } };
    const [c] = generalCoverage([fake(spec({ generals: ['skyward', ''] }), 1, [sky({ use: held }), K()])], env);
    expect(c?.neverFired).toEqual(['u2050.Lancer', 'u2050.Power_Blind']);
    const used = { ...held, firedBy: { 'u2050.Lancer': 1 } };
    expect(generalCoverage([fake(spec({ generals: ['skyward', ''] }), 1, [sky({ use: used }), K()])], env)[0]?.neverFired).toEqual(['u2050.Power_Blind']);
  });
  it('lists the cards the general could buy that no side of it bought, its own unit cards included', () => {
    const results = [fake(spec({ generals: ['skyward', ''] }), 1, [sky({ scienceList: { 'u2050.Science_Blind': 1 } }), K()])];
    const [c] = generalCoverage(results, env);
    expect(c?.cards).toBe(3); // Blind, Recall and Skyward's Stratos card
    expect(c?.cardsNeverBought).toEqual(['u2050.Science_Recall', 'u2050.Science_Unit_Stratos']);
  });
  it('the Generals section prints the three tables, and markdownReport adds it only when generals were asked for or one was not Standard', () => {
    const results = [fake(spec({ generals: ['skyward', ''] }), 1, [sky({ rankAt: { 2: 5400 }, built: built('u2050.Kite') }), K()])];
    const rep = generalReport(results, env);
    const text = generalSection(rep).join('\n');
    expect(text).toContain('## Generals');
    expect(text).toContain('| Argent/skyward v Kiln normal | 1 | 1 | 0 | 0 |');
    expect(text).toContain('| Argent/skyward | 1 | 3:00 (1/1) | never (0/1) | never (0/1) | never (0/1) |');
    expect(text).toContain('- **Argent/skyward** (1 sides)');
    expect(text).toContain('  - owned from tick 0: Upgrade_GeneralSkyward');
    expect(text).toContain('  - never built (5): Comet, Hub, Lancer, Stratos, Talon');
    expect(text).toContain('  - cards never bought (3 of 3): Science_Blind, Science_Recall, Science_Unit_Stratos');
    const o = parseOptions(['--generals', 'Argent=skyward']);
    const agg = aggregate({ results });
    expect(markdownReport(agg, o, results, 'x', undefined, rep)).toContain('### Game time each promotion rank was reached');
    expect(markdownReport(agg, parseOptions([]), results, 'x', undefined, generalReport([fake(spec(), 1, [A('standard'), K()])], env))).not.toContain('## Generals');
    expect(markdownReport(agg, parseOptions([]), results, 'x', undefined, rep)).toContain('## Generals'); // a general that is not Standard
  });
});
