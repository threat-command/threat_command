// The challenge scenarios, slice A (docs/plans/challenges.md section 5): the eight definitions and their fixed setups, the facts tracker, the judge and the stored best results. All pure: no DOM, no sim.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { SimEvent } from '@threat-command/sim';
import { REPO, generals2050, modes2050, rules2050 } from '../../../../scripts/testSaves/lib';
import { setupProblems, slotsForGame, superweaponChoiceOf } from '../../src/ui/theme2050/setupModel';
import { CHALLENGES, challengeOf, challengeSetup } from '../../src/ui/theme2050/challenges/defs';
import { ChallengeTracker, templateSetsOf } from '../../src/ui/theme2050/challenges/facts';
import type { ChallengeFacts, ChallengeInput } from '../../src/ui/theme2050/challenges/facts';
import { ChallengeJudge, judge } from '../../src/ui/theme2050/challenges/judge';
import { challengeTotals, decodeChallenges, encodeChallenges, mergeBest } from '../../src/ui/theme2050/challenges/store';
import { challengeWords } from '../../src/ui/theme2050/challenges/words';
import type { ChallengeBest, ChallengeId } from '../../src/ui/theme2050/challenges/types';

const IDS: ChallengeId[] = ['argent-clean-sweep', 'argent-overwatch', 'kiln-iron-tide', 'kiln-three-fronts', 'fray-headhunter', 'fray-five-finger', 'null-grid-discipline', 'null-consensus'];
const def = (id: ChallengeId) => challengeOf(id)!;
const S = 30;

const facts = (over: Partial<ChallengeFacts> = {}): ChallengeFacts => ({
  tick: 0, seconds: 0, outcome: null, endedAt: null, trainedLost: 0, structuresLost: 0, machinesTaken: 0, brownoutTicks: 0,
  hqKilledAt: null, objectivesHeld: 0, objectivesTotal: 0, holdStartedAt: null, holdCompletedAt: null, ...over,
});
const won = (seconds: number, over: Partial<ChallengeFacts> = {}): ChallengeFacts => facts({ tick: seconds * S, seconds, outcome: 'victory', endedAt: seconds * S, ...over });
const lost = (seconds: number, over: Partial<ChallengeFacts> = {}): ChallengeFacts => facts({ tick: seconds * S, seconds, outcome: 'defeat', endedAt: seconds * S, ...over });
const at = (seconds: number, over: Partial<ChallengeFacts> = {}): ChallengeFacts => facts({ tick: seconds * S, seconds, ...over });

describe('the definitions', () => {
  it('has the eight challenges in the plan order, two per faction', () => {
    expect(CHALLENGES.map((c) => c.id)).toEqual(IDS);
    expect(CHALLENGES.map((c) => c.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(CHALLENGES.map((c) => c.pips)).toEqual([1, 3, 2, 3, 2, 2, 2, 3]);
    for (const f of ['argent', 'kiln', 'fray', 'null'] as const) expect(CHALLENGES.filter((c) => c.faction === f)).toHaveLength(2);
    expect(new Set(CHALLENGES.map((c) => c.map)).size).toBe(8);
    expect(CHALLENGES.map((c) => c.card)).toEqual(IDS.map((i) => `challenge.${i}`));
    expect(challengeOf('nope')).toBeUndefined();
  });

  it('keeps the thresholds of the plan table', () => {
    expect(def('argent-clean-sweep').goal).toEqual({ kind: 'winMetric', metric: 'trainedLost', better: 'lower', tiers: [null, 15, 6] });
    expect(def('argent-overwatch').goal).toEqual({ kind: 'survive', tiersSeconds: [600, 840, 1080] });
    expect(def('kiln-iron-tide').goal).toEqual({ kind: 'winBy', tiersSeconds: [1200, 900, 660] });
    expect(def('kiln-three-fronts').goal).toEqual({ kind: 'winMetric', metric: 'structuresLost', better: 'lower', tiers: [null, 8, 3] });
    expect(def('fray-headhunter').goal).toEqual({ kind: 'killHq', tiersSeconds: [1080, 780, 540] });
    expect(def('fray-five-finger').goal).toEqual({ kind: 'winMetric', metric: 'machinesTaken', better: 'higher', tiers: [null, 3, 8] });
    expect(def('null-grid-discipline').goal).toEqual({ kind: 'winMetric', metric: 'brownoutSeconds', better: 'lower', tiers: [null, 60, 0] });
    expect(def('null-consensus').goal).toEqual({ kind: 'hold', holdSeconds: 180, tiersSeconds: [1800, 1320, 960] });
  });
});

describe('the setups', () => {
  const rules = rules2050();
  const objective = templateSetsOf((rules.files['objects']?.entries ?? []) as { id: string; kinds?: string[] }[]).objective;

  it.each(IDS)('%s: every slot is pinned (two different random functions give equal slots), nothing blocks the start', (id) => {
    const s = challengeSetup(def(id));
    expect(setupProblems(s)).toEqual([]);
    const a = slotsForGame(s, () => 0, modes2050(), generals2050());
    const b = slotsForGame(s, () => 0.9999, modes2050(), generals2050());
    const c = slotsForGame(s, (() => { let n = 0; return () => ((n += 0.37) % 1); })(), modes2050(), generals2050());
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect(a[0]).toMatchObject({ kind: 'human' });
    expect(a.filter((x) => x.kind === 'human')).toHaveLength(1);
    expect(s.map).toEqual({ source: 'core', slug: def(id).map });
  });

  it.each(IDS)('%s: the map exists and has every start the setup uses', (id) => {
    const s = challengeSetup(def(id));
    const map = JSON.parse(readFileSync(`${REPO}content/maps/core/${def(id).map}/map.json`, 'utf8')) as { players: unknown[] };
    expect(s.starts).toBe(map.players.length);
    for (const x of s.model.slots) if (x.mode !== 'closed') expect(x.start).toBeLessThanOrEqual(map.players.length);
  });

  it('matches the plan table slot by slot', () => {
    const view = (id: ChallengeId) => {
      const s = challengeSetup(def(id));
      return {
        cash: s.model.cash, noRush: s.model.noRush ?? null, sw: superweaponChoiceOf(s),
        slots: slotsForGame(s, () => 0, modes2050(), generals2050()).map((x) => ({ d: x.difficulty ?? null, f: x.faction, st: x.start, t: x.team ?? 0, g: x.general ?? null, m: x.mode ?? null })),
      };
    };
    const A = 'u2050.FactionArgent', K = 'u2050.FactionKiln', F = 'u2050.FactionFray', N = 'u2050.FactionNullDirective';
    const v = view('argent-clean-sweep');
    expect(v).toMatchObject({ cash: 15000, noRush: 5, sw: 'none' });
    expect(v.slots.map((x) => [x.f, x.st, x.d, x.m])).toEqual([[A, 1, null, null], [K, 2, 'easy', null]]); // a Kiln slot takes a general, never a mode: the old Defensive (cooled defences) is Ironclad, the old Aggressive (Forge Crawler) is The Host, docs/plans/2050-generals-kiln-fray-null.md
    expect(v.slots[1]!.g).toBe('ironclad');
    expect(v.slots[0]!.g).toBe('standard');
    const o = view('argent-overwatch');
    expect(o).toMatchObject({ cash: 30000, noRush: 3, sw: 'one' });
    expect(o.slots.map((x) => [x.f, x.st, x.d, x.t, x.m])).toEqual([[A, 1, null, 0, null], [K, 2, 'hard', 1, null], [N, 3, 'hard', 1, null]]); // N8: a Null Directive slot takes a general, never a mode: the challenge's stored mode is not carried, its general is Standard
    expect(o.slots[2]!.g).toBe('standard');
    expect(o.slots[0]!.g).toBe('hardlight');
    expect(o.slots[1]!.g).toBe('host');
    const i = view('kiln-iron-tide');
    expect(i).toMatchObject({ cash: 7500, noRush: null, sw: 'none' });
    expect(i.slots.map((x) => [x.f, x.st, x.d, x.m])).toEqual([[K, 1, null, null], [A, 2, 'normal', null]]);
    expect(i.slots[0]!.g).toBe('host');
    // Fray takes a general, not a mode: a challenge's old Fray Aggressive is Wreckers (War Rig) and its old Defensive is Ghost Cell (wreck walls), docs/plans/2050-generals-kiln-fray-null.md
    const t = view('kiln-three-fronts');
    expect(t).toMatchObject({ cash: 15000, noRush: 5, sw: 'one' });
    expect(t.slots.map((x) => [x.f, x.st, x.d, x.t, x.m ?? x.g])).toEqual([[K, 1, null, 0, 'ironclad'], [A, 2, 'normal', 0, 'skyward'], [F, 3, 'normal', 0, 'ghost-cell'], [N, 4, 'normal', 0, 'standard']]);
    const h = view('fray-headhunter');
    expect(h).toMatchObject({ cash: 15000, noRush: null, sw: 'none' });
    expect(h.slots.map((x) => [x.f, x.st, x.d, x.m])).toEqual([[F, 1, null, null], [N, 2, 'normal', null]]);
    expect(h.slots[0]!.g).toBe('wreckers');
    const w = view('fray-five-finger');
    expect(w).toMatchObject({ noRush: 5, sw: 'none' });
    expect(w.slots.map((x) => [x.f, x.st, x.d, x.m])).toEqual([[F, 1, null, null], [K, 3, 'normal', null]]);
    expect(w.slots[0]!.g).toBe('ghost-cell');
    expect(w.slots[1]!.g).toBe('host');
    const g = view('null-grid-discipline');
    expect(g).toMatchObject({ noRush: 3, sw: 'none' });
    expect(g.slots.map((x) => [x.f, x.st, x.d, x.m])).toEqual([[N, 1, null, null], [K, 4, 'normal', null]]); // the challenge file still names Kiln's Defensive mode; Kiln has generals, not modes, so the setup carries none
    expect(g.slots[1]!.g).toBe('ironclad');
    const c = view('null-consensus');
    expect(c).toMatchObject({ noRush: 3, sw: 'none' });
    expect(c.slots.map((x) => [x.f, x.d, x.m ?? x.g])).toEqual([[N, null, 'standard'], [F, 'normal', 'wreckers'], [A, 'normal', 'standard']]);
    expect(c.slots.every((x) => x.t === 0)).toBe(true);
  });

  it.each(IDS)('%s: every general a slot names is a general of its faction in the rules, and the slot plays it (it never falls back to Standard)', (id) => {
    const s = challengeSetup(def(id));
    const playing = s.model.slots.map((x, i) => ({ x, name: s.generals?.[i] ?? 'standard' })).filter((e) => e.x.mode !== 'closed');
    const resolved = slotsForGame(s, () => 0, modes2050(), generals2050()).filter((x) => x.kind !== 'closed');
    expect(resolved).toHaveLength(playing.length);
    playing.forEach((e, i) => {
      if (e.name === 'standard') return;
      expect(generals2050().some((g) => g.key === e.name && g.faction === resolved[i]!.faction), `${id} slot ${i} names "${e.name}"`).toBe(true);
      expect(resolved[i]!.general, `${id} slot ${i}`).toBe(e.name);
    });
  });

  it('no Kiln or Fray slot of any challenge plays Standard: their old modes are generals now', () => {
    for (const id of IDS) {
      const s = challengeSetup(def(id));
      const resolved = slotsForGame(s, () => 0, modes2050(), generals2050()).filter((x) => x.kind !== 'closed' && (x.faction === 'u2050.FactionKiln' || x.faction === 'u2050.FactionFray'));
      for (const x of resolved) expect(x.general, `${id} ${x.faction}`).not.toBe('standard');
    }
  });

  it('null-consensus finds 8 objectives on Ashgrove, and no other challenge map needs a count', () => {
    const map = JSON.parse(readFileSync(`${REPO}content/maps/core/${def('null-consensus').map}/map.json`, 'utf8')) as { objects: { template: string }[] };
    expect(map.objects.filter((o) => objective.has(o.template))).toHaveLength(8);
  });
});

describe('the template sets', () => {
  it('reads structures, command centres and objectives from the rules kinds', () => {
    const sets = templateSetsOf([
      { id: 'a', kinds: ['structure', 'selectable'] }, { id: 'b', kinds: ['structure', 'commandCenter'] }, { id: 'c', kinds: ['structure', 'objective', 'capturable'] }, { id: 'd', kinds: ['machine', 'vehicle'] }, { id: 'e' },
    ]);
    expect([...sets.structure].sort()).toEqual(['a', 'b', 'c']);
    expect([...sets.commandCenter]).toEqual(['b']);
    expect([...sets.objective]).toEqual(['c']);
  });
});

const sets = templateSetsOf([
  { id: 'hub', kinds: ['structure', 'commandCenter'] }, { id: 'core', kinds: ['structure', 'commandCenter'] }, { id: 'fab', kinds: ['structure'] }, { id: 'tower', kinds: ['structure', 'objective', 'capturable'] },
  { id: 'tank', kinds: ['machine', 'vehicle'] }, { id: 'drone', kinds: ['machine', 'drone'] }, { id: 'ferry', kinds: ['machine', 'vehicle'] },
]);
const pose = (template: string, owner: number, dead = false) => ({ template, owner, construction: -1, dead, x: 0, y: 0 });
const input = (over: Partial<ChallengeInput> = {}): ChallengeInput => ({ cur: new Map(), outcome: null, events: [], tick: 0, local: 1, ...sets, objectivesTotal: 0, ...over });
const created = (id: number, template: string, owner: number, tick = 0): SimEvent => ({ type: 'objectCreated', tick, id, template, owner });
const produced = (id: number, template: string, tick = 1): SimEvent => ({ type: 'unitProduced', tick, producer: 900, id, template });
const died = (victim: number, tick: number, killer: number | null = 77): SimEvent => ({ type: 'objectDied', tick, victim, killer, deathType: 'normal' });
const taken = (id: number, from: number, to: number, reason: string, tick = 5): SimEvent => ({ type: 'ownerChanged', tick, id, from, to, reason } as SimEvent);

describe('the tracker', () => {
  it('counts only trained units of yours that die; drones, free ferries and the enemy own losses do not count', () => {
    const t = new ChallengeTracker();
    const f = t.facts(input({
      tick: 100,
      events: [created(900, 'fab', 1), created(10, 'tank', 1), produced(10, 'tank'), created(11, 'drone', 1), created(12, 'ferry', 1), created(20, 'tank', 2), produced(20, 'tank'),
        died(10, 50), died(11, 51), died(12, 52), died(20, 53)],
    }));
    expect(f.trainedLost).toBe(1);
    expect(t.facts(input({ tick: 101, events: [died(10, 101)] })).trainedLost).toBe(1);
  });

  it('counts your own structures that die, not the enemy\'s and not your units', () => {
    const t = new ChallengeTracker();
    const f = t.facts(input({ tick: 100, events: [created(1, 'fab', 1), created(2, 'fab', 1), created(3, 'fab', 2), created(4, 'tank', 1), died(1, 10), died(3, 11), died(4, 12), died(2, 13)] }));
    expect(f.structuresLost).toBe(2);
    expect(f.trainedLost).toBe(0);
  });

  it('counts machines taken from an enemy for good: not an override, a revert, a debug move or a structure, and each unit once', () => {
    const t = new ChallengeTracker();
    const f = t.facts(input({
      tick: 100,
      events: [created(1, 'tank', 2), created(2, 'tank', 2), created(3, 'tank', 2), created(4, 'tank', 2), created(5, 'tower', 2), created(6, 'tank', 0), created(7, 'tank', 2), created(8, 'tank', 1),
        taken(1, 2, 1, 'defect'), taken(2, 2, 1, 'override'), taken(3, 2, 1, 'revert'), taken(4, 2, 1, 'debug'), taken(5, 2, 1, 'capture'), taken(6, 0, 1, 'recrew'), taken(7, 2, 1, 'hijack'),
        taken(7, 1, 2, 'defect', 6), taken(7, 2, 1, 'defect', 7), taken(8, 1, 2, 'defect')],
    }));
    expect(f.machinesTaken).toBe(2);
  });

  it('reads an enemy HQ that dies out of sight from the owner map, not the snapshot, and ignores your own and non-HQ deaths', () => {
    const t = new ChallengeTracker();
    expect(t.facts(input({ tick: 10, events: [created(1, 'hub', 1), created(2, 'fab', 2), created(3, 'core', 2), died(1, 5), died(2, 6)] })).hqKilledAt).toBeNull();
    const f = t.facts(input({ tick: 40, cur: new Map(), events: [died(3, 33)] }));
    expect(f.hqKilledAt).toBe(33);
    expect(t.facts(input({ tick: 50, events: [created(9, 'core', 2), died(9, 45)] })).hqKilledAt).toBe(33);
  });

  it('falls back to the snapshot for an object it never saw created (the start objects)', () => {
    const t = new ChallengeTracker();
    const cur = new Map([[1, pose('hub', 1, true)], [2, pose('core', 2, true)], [3, pose('fab', 1, true)]]);
    const f = t.facts(input({ tick: 20, cur, events: [died(1, 10), died(2, 12), died(3, 14)] }));
    expect(f.hqKilledAt).toBe(12);
    expect(f.structuresLost).toBe(2);
    const g = new ChallengeTracker().facts(input({ tick: 20, cur: new Map(), prev: new Map([[2, pose('core', 2)]]), events: [died(2, 12)] }));
    expect(g.hqKilledAt).toBe(12);
  });

  it('remembers an enemy HQ it saw in an earlier frame, so a death the snapshot no longer shows still counts (the start objects have no created event)', () => {
    const t = new ChallengeTracker();
    expect(t.facts(input({ tick: 10, cur: new Map([[3, pose('core', 2)], [4, pose('fab', 1)]]) })).hqKilledAt).toBeNull();
    // the HQ has left the snapshot (fog), and its death is the only word of it
    const f = t.facts(input({ tick: 90, cur: new Map(), events: [died(3, 80), died(4, 81)] }));
    expect(f.hqKilledAt).toBe(80);
    expect(f.structuresLost).toBe(1);
  });

  it('takes an owner change in the snapshot as the truth afterwards', () => {
    const t = new ChallengeTracker();
    t.facts(input({ tick: 10, cur: new Map([[5, pose('tank', 2)]]) }));
    // taken by you without any event reaching the client; it dies as yours
    const f = t.facts(input({ tick: 20, cur: new Map([[5, pose('tank', 1)]]), events: [died(5, 19)] }));
    expect(f.trainedLost).toBe(0);
    expect(f.structuresLost).toBe(0);
  });

  it('follows a replaced object (a pack and unpack) to its new id', () => {
    const t = new ChallengeTracker();
    const f = t.facts(input({ tick: 20, events: [created(1, 'fab', 1), { type: 'objectReplaced', tick: 5, from: 1, to: 2 } as SimEvent, created(2, 'fab', 1, 5), died(2, 9)] }));
    expect(f.structuresLost).toBe(1);
  });

  it('counts brown-out ticks of the local player from the tier events, and from a power event without tiers', () => {
    const t = new ChallengeTracker();
    t.facts(input({ tick: 100, events: [{ type: 'brownoutTierChanged', tick: 100, player: 1, tier: 1, previous: 0 } as SimEvent] }));
    t.facts(input({ tick: 160, events: [] }));
    const f = t.facts(input({ tick: 220, events: [{ type: 'brownoutTierChanged', tick: 200, player: 1, tier: 0, previous: 1 } as SimEvent, { type: 'brownoutTierChanged', tick: 210, player: 2, tier: 3, previous: 0 } as SimEvent] }));
    expect(f.brownoutTicks).toBe(100);
    const u = new ChallengeTracker();
    u.facts(input({ tick: 10, events: [{ type: 'powerChanged', tick: 10, player: 1, production: 0, consumption: 5, brownOut: true } as SimEvent] }));
    expect(u.facts(input({ tick: 40 })).brownoutTicks).toBe(30);
  });

  it('holds every objective for the hold time without a break, and completes at the exact tick', () => {
    const t = new ChallengeTracker();
    const objs = (n: number) => new Map(Array.from({ length: 3 }, (_, i) => [i + 1, pose('tower', i < n ? 1 : 2)] as const));
    const inp = (tick: number, n: number) => input({ tick, cur: objs(n), objectivesTotal: 3, holdTicks: 100 });
    expect(t.facts(inp(10, 2)).holdStartedAt).toBeNull();
    expect(t.facts(inp(20, 3)).holdStartedAt).toBe(20);
    expect(t.facts(inp(90, 3)).holdStartedAt).toBe(20);
    expect(t.facts(inp(100, 2)).holdStartedAt).toBeNull();
    expect(t.facts(inp(110, 3)).holdStartedAt).toBe(110);
    const done = t.facts(inp(300, 3));
    expect(done.holdCompletedAt).toBe(210);
    expect(t.facts(inp(310, 0)).holdCompletedAt).toBe(210);
    expect(t.facts(inp(320, 3)).objectivesHeld).toBe(3);
    // a dead objective of yours does not count
    const u = new ChallengeTracker();
    expect(u.facts(input({ tick: 5, cur: new Map([[1, pose('tower', 1, true)]]), objectivesTotal: 1, holdTicks: 10 })).objectivesHeld).toBe(0);
  });

  it('latches the outcome and the tick it came at, and stops counting afterwards', () => {
    const t = new ChallengeTracker();
    t.facts(input({ tick: 50, events: [created(1, 'fab', 1), created(2, 'fab', 1), died(1, 40)] }));
    const f = t.facts(input({ tick: 60, outcome: 'victory', events: [died(2, 60)] }));
    expect(f).toMatchObject({ outcome: 'victory', endedAt: 60, structuresLost: 2 });
    const g = t.facts(input({ tick: 90, outcome: 'victory', events: [created(3, 'fab', 1), died(3, 80)] }));
    expect(g).toMatchObject({ outcome: 'victory', endedAt: 60, structuresLost: 2, tick: 60, seconds: 2 });
  });
});

describe('the judge: win and a count', () => {
  const clean = def('argent-clean-sweep'); // lower, silver <= 15, gold <= 6
  it('earns the tier by the count when the game is won, and the win alone is bronze', () => {
    expect(judge(clean, won(600, { trainedLost: 40 }))).toMatchObject({ earned: 'bronze', failed: false, final: true, metric: 40 });
    expect(judge(clean, won(600, { trainedLost: 15 })).earned).toBe('silver');
    expect(judge(clean, won(600, { trainedLost: 7 })).earned).toBe('silver');
    expect(judge(clean, won(600, { trainedLost: 6 }))).toMatchObject({ earned: 'gold', metric: 6 });
    expect(judge(clean, won(600, { trainedLost: 0 })).earned).toBe('gold');
  });
  it('earns nothing before the win, and shows the medal still within reach', () => {
    expect(judge(clean, at(300, { trainedLost: 3 }))).toMatchObject({ earned: null, failed: false, final: false, reachable: 'gold', metric: 3 });
    expect(judge(clean, at(300, { trainedLost: 10 })).reachable).toBe('silver');
    expect(judge(clean, at(300, { trainedLost: 16 })).reachable).toBe('bronze');
  });
  it('fails on defeat', () => {
    expect(judge(clean, lost(300, { trainedLost: 1 }))).toMatchObject({ earned: null, failed: true, final: true, reachable: null });
  });
  it('judges a higher-is-better count the other way round', () => {
    const d = def('fray-five-finger');
    expect(judge(d, won(900, { machinesTaken: 0 })).earned).toBe('bronze');
    expect(judge(d, won(900, { machinesTaken: 3 })).earned).toBe('silver');
    expect(judge(d, won(900, { machinesTaken: 7 })).earned).toBe('silver');
    expect(judge(d, won(900, { machinesTaken: 8 })).earned).toBe('gold');
    expect(judge(d, at(300, { machinesTaken: 1 })).reachable).toBe('gold');
    expect(judge(d, at(300, { machinesTaken: 1 }))).toMatchObject({ metric: 1, earned: null });
  });
  it('reads the other counters from the facts', () => {
    expect(judge(def('kiln-three-fronts'), won(900, { structuresLost: 3 })).earned).toBe('gold');
    expect(judge(def('kiln-three-fronts'), won(900, { structuresLost: 4 })).earned).toBe('silver');
    expect(judge(def('kiln-three-fronts'), won(900, { structuresLost: 9 })).earned).toBe('bronze');
    const g = def('null-grid-discipline');
    expect(judge(g, won(900, { brownoutTicks: 0 }))).toMatchObject({ earned: 'gold', metric: 0 });
    expect(judge(g, won(900, { brownoutTicks: 60 * S }))).toMatchObject({ earned: 'silver', metric: 60 });
    expect(judge(g, won(900, { brownoutTicks: 61 * S })).earned).toBe('bronze');
  });
});

describe('the judge: win by a time', () => {
  const tide = def('kiln-iron-tide'); // by 20:00 / 15:00 / 11:00
  it('earns the tier by the game time of the win', () => {
    expect(judge(tide, won(660))).toMatchObject({ earned: 'gold', final: true, metric: 660 });
    expect(judge(tide, won(661)).earned).toBe('silver');
    expect(judge(tide, won(900)).earned).toBe('silver');
    expect(judge(tide, won(901)).earned).toBe('bronze');
    expect(judge(tide, won(1200)).earned).toBe('bronze');
  });
  it('fails a win after the bronze limit, and a defeat, and fails the moment the limit passes', () => {
    expect(judge(tide, won(1201))).toMatchObject({ earned: null, failed: true, final: true });
    expect(judge(tide, lost(300)).failed).toBe(true);
    expect(judge(tide, at(1200))).toMatchObject({ failed: false, final: false, reachable: 'bronze' });
    expect(judge(tide, at(1201))).toMatchObject({ failed: true, final: true, reachable: null });
  });
  it('lets the reachable medal fall with the clock', () => {
    expect(judge(tide, at(100)).reachable).toBe('gold');
    expect(judge(tide, at(661)).reachable).toBe('silver');
    expect(judge(tide, at(901)).reachable).toBe('bronze');
    expect(judge(tide, at(100))).toMatchObject({ metric: 100, seconds: 100, earned: null });
  });
});

describe('the judge: survive', () => {
  const ow = def('argent-overwatch'); // 10:00 / 14:00 / 18:00
  it('earns each tier as the clock passes it, final at gold', () => {
    expect(judge(ow, at(599))).toMatchObject({ earned: null, final: false, failed: false, reachable: 'gold' });
    expect(judge(ow, at(600))).toMatchObject({ earned: 'bronze', final: false, reachable: 'gold' });
    expect(judge(ow, at(840)).earned).toBe('silver');
    expect(judge(ow, at(1080))).toMatchObject({ earned: 'gold', final: true, reachable: null, failed: false });
  });
  it('is final on defeat: the earned medal stands, and no medal fails', () => {
    expect(judge(ow, lost(700))).toMatchObject({ earned: 'bronze', failed: false, final: true });
    expect(judge(ow, lost(500))).toMatchObject({ earned: null, failed: true, final: true });
  });
  it('counts a victory as having survived all of it', () => {
    expect(judge(ow, won(300))).toMatchObject({ earned: 'gold', final: true, failed: false });
  });
});

describe('the judge: kill the HQ', () => {
  const hh = def('fray-headhunter'); // by 18:00 / 13:00 / 9:00
  it('earns by the tick of the kill, final at the kill', () => {
    expect(judge(hh, at(500, { hqKilledAt: 500 * S }))).toMatchObject({ earned: 'gold', final: true, metric: 500 });
    expect(judge(hh, at(800, { hqKilledAt: 780 * S })).earned).toBe('silver');
    expect(judge(hh, at(1100, { hqKilledAt: 1080 * S })).earned).toBe('bronze');
  });
  it('fails once the limit passes without a kill, or on defeat, and a late kill is no medal', () => {
    expect(judge(hh, at(1081))).toMatchObject({ failed: true, final: true });
    expect(judge(hh, lost(300))).toMatchObject({ failed: true, final: true });
    expect(judge(hh, at(1100, { hqKilledAt: 1090 * S }))).toMatchObject({ earned: null, failed: true });
    expect(judge(hh, at(300))).toMatchObject({ earned: null, failed: false, final: false, reachable: 'gold' });
  });
  it('keeps a kill made before a defeat', () => {
    expect(judge(hh, lost(600, { hqKilledAt: 500 * S }))).toMatchObject({ earned: 'gold', failed: false, final: true });
  });
});

describe('the judge: hold', () => {
  const co = def('null-consensus'); // hold completes by 30:00 / 22:00 / 16:00
  it('earns by the game time the hold completes', () => {
    expect(judge(co, at(970, { holdCompletedAt: 960 * S }))).toMatchObject({ earned: 'gold', final: true, metric: 960 });
    expect(judge(co, at(1400, { holdCompletedAt: 1320 * S })).earned).toBe('silver');
    expect(judge(co, at(1790, { holdCompletedAt: 1800 * S })).earned).toBe('bronze');
  });
  it('fails on defeat or once the limit passes with no completed hold', () => {
    expect(judge(co, lost(900, { holdStartedAt: 400 * S }))).toMatchObject({ failed: true, final: true });
    expect(judge(co, at(1801, { holdStartedAt: 1700 * S }))).toMatchObject({ failed: true, final: true });
    expect(judge(co, at(1500, { holdStartedAt: 1400 * S }))).toMatchObject({ failed: false, final: false, reachable: 'bronze' });
    expect(judge(co, at(600))).toMatchObject({ failed: false, reachable: 'gold' });
  });
  it('fails if the match ends in a win before the hold completed', () => {
    expect(judge(co, won(700))).toMatchObject({ failed: true, final: true, earned: null });
  });
});

describe('the latched judge', () => {
  it('only ever raises the medal, and keeps final and failed once reached', () => {
    const j = new ChallengeJudge(def('argent-overwatch'));
    expect(j.update(at(300)).earned).toBeNull();
    expect(j.update(at(700)).earned).toBe('bronze');
    expect(j.update(at(500)).earned).toBe('bronze');
    expect(j.update(lost(900))).toMatchObject({ earned: 'silver', final: true });
    expect(j.update(at(950))).toMatchObject({ earned: 'silver', final: true });
  });
  it('stays failed', () => {
    const j = new ChallengeJudge(def('kiln-iron-tide'));
    expect(j.update(at(1300)).failed).toBe(true);
    expect(j.update(at(10))).toMatchObject({ failed: true, final: true, earned: null });
  });
  it('keeps the first final verdict of a win goal even if the count keeps changing', () => {
    const j = new ChallengeJudge(def('argent-clean-sweep'));
    expect(j.update(won(600, { trainedLost: 3 })).earned).toBe('gold');
    expect(j.update(won(600, { trainedLost: 30 }))).toMatchObject({ earned: 'gold', metric: 3 });
  });
});

describe('the store', () => {
  const best = (medal: ChallengeBest['medal'], metric: number): ChallengeBest => ({ medal, metric, tick: 100, at: 1 });
  const text = (v: unknown): string => JSON.stringify(v);

  it('reads nothing, bad JSON and the wrong version as an empty store', () => {
    for (const bad of [null, '', 'nope{', '[]', '7', 'null', text({ v: 2, best: { 'argent-clean-sweep': best('gold', 1) } }), text({ best: {} })]) expect(decodeChallenges(bad)).toEqual({ v: 1, best: {} });
  });
  it('drops an unknown id, an unknown medal and a bad entry, keeping the good ones', () => {
    const s = decodeChallenges(text({ v: 1, best: {
      'argent-clean-sweep': best('silver', 9), 'who-is-this': best('gold', 1), 'kiln-iron-tide': { medal: 'platinum', metric: 1, tick: 1, at: 1 },
      'fray-headhunter': { medal: 'gold', metric: 'x', tick: 1, at: 1 }, 'argent-overwatch': null, 'null-consensus': { medal: 'bronze', metric: 1500, tick: 45000, at: 5 },
    } }));
    expect(Object.keys(s.best).sort()).toEqual(['argent-clean-sweep', 'null-consensus']);
    expect(s.best['argent-clean-sweep']).toEqual(best('silver', 9));
  });
  it('round-trips through encode', () => {
    const s = { v: 1 as const, best: { 'argent-clean-sweep': best('gold', 2) } };
    expect(decodeChallenges(encodeChallenges(s))).toEqual(s);
  });
  it('keeps the higher medal, and on a tie the better metric; a worse run never overwrites', () => {
    const lower = def('argent-clean-sweep');
    expect(mergeBest(lower, undefined, best('bronze', 30))).toEqual(best('bronze', 30));
    expect(mergeBest(lower, best('silver', 10), best('bronze', 2))).toEqual(best('silver', 10));
    expect(mergeBest(lower, best('bronze', 30), best('gold', 5))).toEqual(best('gold', 5));
    expect(mergeBest(lower, best('silver', 10), best('silver', 8))).toEqual(best('silver', 8));
    expect(mergeBest(lower, best('silver', 8), best('silver', 10))).toEqual(best('silver', 8));
    const higher = def('fray-five-finger');
    expect(mergeBest(higher, best('silver', 4), best('silver', 6))).toEqual(best('silver', 6));
    expect(mergeBest(higher, best('silver', 6), best('silver', 4))).toEqual(best('silver', 6));
    expect(mergeBest(def('kiln-iron-tide'), best('gold', 600), best('gold', 650))).toEqual(best('gold', 600));
  });
  it('counts the medals', () => {
    expect(challengeTotals({})).toEqual({ gold: 0, silver: 0, bronze: 0, tried: 0, total: 8 });
    expect(challengeTotals({ 'argent-clean-sweep': best('gold', 1), 'kiln-iron-tide': best('gold', 1), 'fray-headhunter': best('silver', 1), 'null-consensus': best('bronze', 1) })).toEqual({ gold: 2, silver: 1, bronze: 1, tried: 4, total: 8 });
  });
});

describe('the words', () => {
  it('parses a card into brief, setup line, goal and the three tier lines', () => {
    const w = challengeWords('Brief: Win clean. Setup: A map. Goal: Win the match. Bronze: Win. Silver: 15 or fewer. Gold: 6 or fewer.');
    expect(w).toEqual({ brief: 'Win clean.', setup: 'A map.', goal: 'Win the match.', bronze: 'Win.', silver: '15 or fewer.', gold: '6 or fewer.' });
    expect(challengeWords('nothing here')).toEqual({ brief: '', setup: '', goal: '', bronze: '', silver: '', gold: '' });
  });
});
