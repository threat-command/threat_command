// The synthetic skirmish AI scenarios (packages/sim/scenarios/synthetic/m6-a-*.json, m6-ai-*.json, determinism-m6.json) as code, so that the committed files can be regenerated
// (UPDATE_SCENARIOS=1 on tests/aiplayer/scenarios.test.ts) and checked against their source. They run `fixture:skirmish` with WP-A's plans (tests/fixtures/skirmishA.ts); every
// expectation's basis is in its description, as arithmetic from the plan's literal numbers, never read off a run. The real-data twins run at integration.
//
// Reading the plan's numbers (AI_PLAN in skirmishA.ts), Normal: escalation +1 per 300 ticks, first at r1 in [1, 60] (the random first offset); the wave flag at escalation 3,
// checked every 150 ticks from r2; a launch every 270 ticks from r3; the launch flag cleared within 30 ticks. All r are the scripts' own random offsets in [0, 60]: a script
// whose delay is positive is first evaluated at tick max(1, offset), the AI's first update being tick 1.

import type { ScenarioCheck, ScenarioV2 } from '@threat-command/packs/sim';
import { skirmishSimMap } from '../fixtures/skirmish';

type Difficulty = 'easy' | 'normal' | 'hard';
type Obj = { ref: string; template: string; owner: string; pos: [number, number] };

const obj = (ref: string, template: string, owner: string, x: number, y: number): Obj => ({ ref, template, owner, pos: [x, y] });
const setup = (id: string, description: string, seed: number, players: ScenarioV2['players'], objects: Obj[], maxTicks: number, expect: ScenarioCheck[]): ScenarioV2 => ({
  schema: 'gen.scenario/2',
  id: `synthetic.${id}`,
  description,
  ruleset: { pack: 'fixture:skirmish', schema: '^3' },
  seed,
  map: { simMap: skirmishSimMap() } as ScenarioV2['map'],
  players,
  objects,
  commands: [],
  run: { maxTicks },
  expect,
});

/** China's base at start 2 (1050,1050): command centre and dozers; USA's at start 1 (150,150). */
const chinaBase = (p: string, dozers = 2): Obj[] => [obj(`${p}cc`, 'fx.ChinaCommandCenter', p, 1050, 1050), ...Array.from({ length: dozers }, (_, i) => obj(`${p}d${i + 1}`, 'fx.Dozer', p, 1000 + i * 12, 1000))];
const usaBase = (p: string, dozers = 2): Obj[] => [obj(`${p}cc`, 'fx.CommandCenter', p, 150, 150), ...Array.from({ length: dozers }, (_, i) => obj(`${p}d${i + 1}`, 'fx.Dozer', p, 200 + i * 12, 200))];
const gaia = { id: 'g', faction: 'fx.AiUsa', money: 0 } as const;

const ESC = { easy: 600, normal: 300, hard: 300 } as const; // ticks between escalation steps
const WAVE_AT = { easy: 5, normal: 3, hard: 1 } as const;
const LAUNCH = { easy: 630, normal: 270, hard: 90 } as const;

/** Bounds of the first wave flag and first launch (arithmetic in the description of the waves scenarios). */
function waveWindows(d: Difficulty): { flag: [number, number]; launch1: [number, number] } {
  const period = ESC[d];
  const reach = (WAVE_AT[d] - 1) * period; // the counter reaches the threshold at r1 + reach, r1 in [1, 60]
  // "Wave Set" is evaluated every 150 ticks from r2 in [1, 60]: the first evaluation at or after the counter is within 149 ticks of it
  const flagLo = Math.max(1, reach + 1);
  const flagHi = reach + 60 + 149;
  // "Wave Execute" every LAUNCH ticks from r3: the first evaluation at or after the flag is within LAUNCH - 1 ticks of it
  return { flag: [flagLo, flagHi], launch1: [flagLo, flagHi + LAUNCH[d] - 1] };
}

function wavesScenario(d: Difficulty): ScenarioV2 {
  const w = waveWindows(d);
  const lo = (n: number): number => w.launch1[0] + (n - 1) * LAUNCH[d];
  const hi = (n: number): number => w.launch1[1] + (n - 1) * LAUNCH[d];
  const t = d === 'easy' ? 3000 : 1500;
  const sample = t;
  const escLo = Math.floor((sample - 60) / ESC[d]) + 1;
  const escHi = Math.floor(sample / ESC[d]) + 1;
  const run = Math.max(hi(3) + 60, t);
  const checks: ScenarioCheck[] = [
    { check: 'aiEvent', player: 'b', type: 'aiCounter', where: { name: '_ESCALATION', value: 1 }, minTick: 1, maxTick: 60 },
    { check: 'aiState', player: 'b', counter: '_ESCALATION', min: escLo, max: escHi, atTick: t },
    { check: 'aiEvent', player: 'b', type: 'aiFlag', where: { name: '_ATTACK_WAVE', value: true }, minTick: w.flag[0], maxTick: w.flag[1] },
    { check: 'aiState', player: 'b', flag: '_ATTACK_WAVE', is: false, atTick: Math.max(1, w.flag[0] - 1) },
    { check: 'aiEvent', player: 'b', type: 'aiFlag', where: { name: '_LAUNCH_ATTACK', value: true }, nth: 1, minTick: lo(1), maxTick: hi(1) },
    { check: 'aiEvent', player: 'b', type: 'aiFlag', where: { name: '_LAUNCH_ATTACK', value: true }, nth: 2, minTick: lo(2), maxTick: hi(2) },
    { check: 'aiEvent', player: 'b', type: 'aiFlag', where: { name: '_LAUNCH_ATTACK', value: true }, nth: 3, minTick: lo(3), maxTick: hi(3) },
    { check: 'aiEvent', player: 'b', type: 'aiFlag', where: { name: '_LAUNCH_ATTACK', value: false }, nth: 1, minTick: lo(1) + 1, maxTick: hi(1) + 31 },
    { check: 'event', type: 'aiUnsupported', count: 0 },
  ];
  return setup(
    `m6-a-ai-waves-${d[0]}`,
    `A ${d} China AI of the fixture plan (tests/fixtures/skirmishA.ts) with nobody to fight, for ${run} ticks. Every script of a positive delay is first evaluated at its own random offset r in [1, 60] and then every delay ticks. `
      + `Escalation: +1 every ${ESC[d]} ticks from r1, so the counter at tick ${t} is between floor((${t} - 60) / ${ESC[d]}) + 1 = ${escLo} and floor(${t} / ${ESC[d]}) + 1 = ${escHi}. `
      + `The wave flag rises at escalation ${WAVE_AT[d]}, i.e. from r1 + ${(WAVE_AT[d] - 1) * ESC[d]}, at the next "Wave Set" evaluation (every 150 ticks from r2): within [${w.flag[0]}, ${w.flag[1]}]. `
      + `A launch (the launch flag going up) follows at the next "Wave Execute" evaluation (every ${LAUNCH[d]} ticks from r3): the first within [${w.launch1[0]}, ${w.launch1[1]}], and the n-th ${LAUNCH[d]} ticks apart exactly (tests/aiplayer/waves.test.ts pins that). `
      + 'The launch flag is cleared by "Launch Clear" (every 30 ticks) within 31 ticks of going up.',
    11 + d.length,
    [{ id: 'a', faction: 'fx.AiUsa', money: 5000, enemies: ['b'] }, { id: 'b', faction: 'fx.AiChina', money: 10000, ai: { difficulty: d } }, gaia],
    [...usaBase('a', 1), ...chinaBase('b'), obj('dock', 'fx.SupplyDock', 'g', 880, 1000)],
    run,
    checks,
  );
}

function opening(): ScenarioV2 {
  return setup(
    'm6-a-ai-opening-n',
    'A Normal China AI (two dozers, 10,000 credits) at start 2 opposite an inert USA base, a supply dock 170 units from its command centre. The AI takes EA\'s skirmish gift of 2,200 at its first tick (script "Give AI Money", '
      + 'delay 0, one-shot: the tick-1 update issues ai.giveMoney). The first structure is the power plant, placed at the first planner pass after the "Build Power" script first fires: that script has a 2-second delay and a first offset in [0, 60], '
      + 'the planner\'s own first pass is tick 2 (structure timer 2), so the placement tick is in [2, 61]. '
      + 'The plant takes 10 s x 30 = 300 frames at full speed; with no power produced or used (the 0 / 0 quirk of M5 S1) construction runs at minLowEnergyProductionSpeed 0.5, so from the first constructionBegan to the first constructionCompleted '
      + 'is 300 / 0.5 = 600 ticks (+-1). A supply centre (priced 1,500, 20 s), a barracks (600), a war factory (2,000, needs a supply centre) and the defence follow; '
      + 'a Normal supply centre wants 2 gatherers + 1 free = 3 trucks. By tick 4200 those are built and no build command was refused.',
    21,
    [{ id: 'a', faction: 'fx.AiUsa', money: 5000, enemies: ['b'] }, { id: 'b', faction: 'fx.AiChina', money: 10000, ai: { difficulty: 'normal' } }, gaia],
    [...usaBase('a', 1), ...chinaBase('b'), obj('dock', 'fx.SupplyDock', 'g', 880, 1000)],
    4200,
    [
      { check: 'aiEvent', player: 'b', type: 'aiScript', where: { script: 'Give AI Money' }, minTick: 1, maxTick: 2 },
      { check: 'event', type: 'moneyChanged', where: { player: 2, reason: 'ai', delta: 2200 }, count: 1 },
      { check: 'aiEvent', player: 'b', type: 'aiBuildChosen', where: { template: 'fx.ChinaPowerPlant' }, nth: 1, minTick: 2, maxTick: 61 },
      { check: 'interval', from: { event: 'constructionBegan' }, to: { event: 'constructionCompleted' }, min: 599, max: 601 },
      { check: 'templateCount', owner: 'b', template: 'fx.zAiChinaSupplyCenter', complete: true, min: 1, max: 1 },
      { check: 'templateCount', owner: 'b', template: 'fx.ChinaBarracks', complete: true, min: 1, max: 1 },
      { check: 'templateCount', owner: 'b', template: 'fx.WarFactory', complete: true, min: 1, max: 1 },
      { check: 'templateCount', owner: 'b', template: 'fx.Truck', min: 3, max: 3 },
      { check: 'templateCount', owner: 'b', template: 'fx.Truck', min: 0, max: 0, atTick: 100 },
      { check: 'event', type: 'commandRejected', where: { commandType: 'build' }, count: 0 },
      { check: 'event', type: 'aiUnsupported', count: 0 },
    ],
  );
}

function difficulty(): ScenarioV2 {
  const forbidden = (p: number, ok: Difficulty): ScenarioCheck[] => {
    const scripts: Record<Difficulty, string[]> = { easy: ['Escalation Easy', 'Wave Set Easy', 'Wave Execute Easy'], normal: ['Escalation Normal', 'Wave Set Normal', 'Wave Execute Normal'], hard: ['Escalation Hard', 'Wave Set Hard', 'Wave Execute Hard'] };
    return (['easy', 'normal', 'hard'] as const).filter((d) => d !== ok).flatMap((d) => scripts[d].map((s): ScenarioCheck => ({ check: 'event', type: 'aiScript', where: { player: p, script: s }, count: 0 })));
  };
  const own = (p: number, d: Difficulty): ScenarioCheck => ({ check: 'event', type: 'aiScript', where: { player: p, script: `Escalation ${d[0]?.toUpperCase()}${d.slice(1)}` }, min: 1 });
  const at = 1800;
  const lo = (d: Difficulty): number => Math.floor((at - 60) / ESC[d]) + 1;
  const hi = (d: Difficulty): number => Math.floor(at / ESC[d]) + 1;
  return setup(
    'm6-a-ai-difficulty',
    'Three AIs of the fixture plan at once, Easy, Normal and Hard, on bases in three corners with nobody in range of anybody (they are not enemies of each other; the human a is inert). Each runs only the scripts flagged for its difficulty: '
      + 'the "Escalation", "Wave Set" and "Wave Execute" scripts exist once per difficulty, so the other two difficulties\' scripts never fire for it (aiScript events, per player index: e = 2, n = 3, h = 4). '
      + `Escalation also differs in pace: Easy every 600 ticks, Normal and Hard every 300, so at tick ${at} the counters are Easy ${lo('easy')}..${hi('easy')} (floor((${at} - 60) / 600) + 1 .. floor(${at} / 600) + 1), Normal and Hard ${lo('normal')}..${hi('normal')}.`,
    31,
    [
      { id: 'a', faction: 'fx.AiUsa', money: 5000 },
      { id: 'e', faction: 'fx.AiChina', money: 10000, ai: { difficulty: 'easy' } },
      { id: 'n', faction: 'fx.AiChina', money: 10000, ai: { difficulty: 'normal' } },
      { id: 'h', faction: 'fx.AiChina', money: 10000, ai: { difficulty: 'hard' } },
    ],
    [
      ...usaBase('a', 1),
      obj('ecc', 'fx.ChinaCommandCenter', 'e', 1050, 1050), obj('ed', 'fx.Dozer', 'e', 1000, 1000),
      obj('ncc', 'fx.ChinaCommandCenter', 'n', 1050, 150), obj('nd', 'fx.Dozer', 'n', 1000, 200),
      obj('hcc', 'fx.ChinaCommandCenter', 'h', 150, 1050), obj('hd', 'fx.Dozer', 'h', 200, 1000),
    ],
    at,
    [
      own(2, 'easy'), own(3, 'normal'), own(4, 'hard'),
      ...forbidden(2, 'easy'), ...forbidden(3, 'normal'), ...forbidden(4, 'hard'),
      { check: 'aiState', player: 'e', counter: '_ESCALATION', min: lo('easy'), max: hi('easy'), atTick: at },
      { check: 'aiState', player: 'n', counter: '_ESCALATION', min: lo('normal'), max: hi('normal'), atTick: at },
      { check: 'aiState', player: 'h', counter: '_ESCALATION', min: lo('hard'), max: hi('hard'), atTick: at },
      { check: 'event', type: 'aiUnsupported', count: 0 },
    ],
  );
}

function rebuild(): ScenarioV2 {
  const rotated = [1120.7106781186548, 979.2893218813452]; // the barracks entry (100 west of the command centre, turned by 3 pi / 4)
  const killTick = 100;
  const sc = setup(
    'm6-a-ai-rebuild',
    `A Normal China AI with a finished power plant and barracks (the barracks stands on its build-list position) and four dozers (so one is free whenever the planner wants one). At tick ${killTick} the barracks is killed (debug.kill). `
      + 'The "Build Barracks" script marks the barracks entry for priority build at once (no barracks, a power plant stands), but the planner will not build a lost structure again before RebuildDelayTimeSeconds 30 = 900 ticks '
      + `after it noticed the loss. It notices at a planner pass, at most 60 ticks after the death (the planner looks every 60 ticks). So the new barracks is chosen (aiBuildChosen) no earlier than tick ${killTick + 900} `
      + `and no later than ${killTick + 900 + 60} + 150 = ${killTick + 900 + 210} (the structure timer of the previous placement is at most 90 ticks and the pass interval 60).`,
    41,
    [{ id: 'a', faction: 'fx.AiUsa', money: 5000, enemies: ['b'] }, { id: 'b', faction: 'fx.AiChina', money: 10000, ai: { difficulty: 'normal' } }, gaia],
    [
      ...usaBase('a', 1), ...chinaBase('b', 4), obj('bpp', 'fx.ChinaPowerPlant', 'b', 979, 1121),
      { ref: 'bbar', template: 'fx.ChinaBarracks', owner: 'b', pos: [rotated[0] as number, rotated[1] as number] },
      obj('dock', 'fx.SupplyDock', 'g', 880, 1000),
    ],
    killTick + 1200,
    [
      { check: 'aiEvent', player: 'b', type: 'aiBuildChosen', where: { template: 'fx.ChinaBarracks' }, nth: 1, minTick: killTick + 900, maxTick: killTick + 900 + 210 },
      { check: 'event', type: 'aiBuildChosen', where: { template: 'fx.ChinaBarracks' }, count: 1 },
      { check: 'alive', ref: 'bbar', is: false },
      { check: 'event', type: 'commandRejected', where: { commandType: 'build' }, count: 0 },
    ],
  );
  return { ...sc, commands: [{ tick: killTick, player: 'a', type: 'debug.kill', objects: ['bbar'] }] };
}

/** Two AIs against each other: USA (human slot index 1 is a computer too) and China, Normal both, a dock each. */
function match(id: string, ticks: number, seed: number, a: Difficulty, b: Difficulty, description: string, expect: ScenarioCheck[]): ScenarioV2 {
  return setup(
    id,
    description,
    seed,
    [{ id: 'a', faction: 'fx.AiUsa', money: 10000, enemies: ['b'], ai: { difficulty: a } }, { id: 'b', faction: 'fx.AiChina', money: 10000, ai: { difficulty: b } }, gaia],
    [...usaBase('a'), ...chinaBase('b'), obj('dockA', 'fx.SupplyDock', 'g', 300, 260), obj('dockB', 'fx.SupplyDock', 'g', 880, 1000)],
    ticks,
    expect,
  );
}

/**
 * Two fixture AIs to a verdict (WP-A and WP-D together): the victory service ends the game. The fixture's AI-built structures do not carry `mpCountForVictory`, so each side also owns
 * a fx.Hq (WP-D's counting structure) placed inside its base; the AI treats it as one more structure of its own and never builds on it. Player a is an Easy USA AI with no money
 * (it still takes EA's skirmish gift at tick 1 and builds a little), player b a Hard China AI with 100,000: the Hard AI launches a wave every 90 ticks, so it overwhelms the one defence
 * the Easy side can raise. BEHAVIOURAL bound: the Hard side destroys a's Hq, which defeats a, and the game is over with b as the only winner by tick 12,000 (measured once at tick
 * 6,163; the bound is about twice that). Everything a owns dies with the verdict, b's Hq stands, the verdict is announced exactly once and no AI feature is unsupported.
 * The command-replay twin reproduces the same world, victory included, with the controllers off.
 */
function victory(): ScenarioV2 {
  return setup(
    'm6-ai-victory',
    'An Easy USA AI with no money against a Hard China AI with 100,000 on fixture:skirmish, each also owning an fx.Hq (a structure that counts for victory, placed inside its base). '
      + "BEHAVIOURAL bound (measured once at tick 6,163 with this seed, bound about twice that; 14 of 18 odd seeds from 55 to 89 end between ticks 4,275 and 6,793, the other four stall on the Easy side's defence, so the seed is part of the scenario): the Hard AI destroys the Easy side's Hq, the Easy player is defeated, and the game is over with the Hard player as the only winner by tick 12,000. "
      + "The verdict is announced once (one playerDefeated, one gameOver), the loser's objects all die with it, the winner's Hq stands, nothing the plan uses is unsupported. "
      + 'Regenerate with UPDATE_SCENARIOS=1 on tests/aiplayer/scenarios.test.ts.',
    61,
    [{ id: 'a', faction: 'fx.AiUsa', money: 0, enemies: ['b'], ai: { difficulty: 'easy' } }, { id: 'b', faction: 'fx.AiChina', money: 100000, ai: { difficulty: 'hard' } }, gaia],
    [...usaBase('a'), ...chinaBase('b'), obj('ahq', 'fx.Hq', 'a', 250, 150), obj('bhq', 'fx.Hq', 'b', 950, 1050), obj('dockA', 'fx.SupplyDock', 'g', 300, 260), obj('dockB', 'fx.SupplyDock', 'g', 880, 1000)],
    12000,
    [
      { check: 'victory', winners: ['b'], defeated: ['a'], minTick: 1, maxTick: 12000 },
      { check: 'event', type: 'gameOver', count: 1 },
      { check: 'event', type: 'playerDefeated', count: 1 },
      { check: 'alive', ref: 'ahq', is: false },
      { check: 'alive', ref: 'bhq', is: true },
      { check: 'count', owner: 'a', min: 0, max: 0 },
      { check: 'aiEvent', player: 'b', type: 'aiFlag', where: { name: '_LAUNCH_ATTACK', value: true }, nth: 2, minTick: 1, maxTick: 6000 },
      { check: 'event', type: 'aiUnsupported', count: 0 },
    ],
  );
}

export function scenarioFiles(): Record<string, ScenarioV2> {
  const normal = match(
    'm6-ai-usa-china-normal', 9000, 51, 'normal', 'normal',
    'USA against China, both Normal AIs of the fixture plan with two dozers, 10,000 credits and a supply dock each, for 9,000 ticks (five minutes). BEHAVIOURAL bounds (arithmetic of the plan, then measured once): both place all five structures of the plan\'s build list '
      + '(a power plant, a supply centre, a barracks, a war factory and a defence: all in reach in five minutes with two dozers and 10,000 credits) and launch at least 2 waves (the first within 1,079 ticks, then every 270); '
      + 'nothing the plan uses is unsupported; no placement is refused. The match is deterministic (recorded world and controller hashes); the command-replay twin gives the same world hashes with the controllers off. gameOver needs the victory service (WP-D) and is checked at integration.',
    (() => {
      const c: ScenarioCheck[] = [];
      for (const p of ['a', 'b']) {
        c.push({ check: 'aiEvent', player: p, type: 'aiBuildChosen', nth: 5, minTick: 1, maxTick: 9000 });
        c.push({ check: 'aiEvent', player: p, type: 'aiFlag', where: { name: '_LAUNCH_ATTACK', value: true }, nth: 2, minTick: 1, maxTick: 2000 });
      }
      c.push({ check: 'event', type: 'aiUnsupported', count: 0 }, { check: 'event', type: 'commandRejected', where: { commandType: 'build' }, count: 0 });
      return c;
    })(),
  );
  const hardEasy = match(
    'm6-ai-hard-vs-easy', 12000, 61, 'easy', 'hard',
    'A Hard China AI against an Easy USA AI, 12,000 ticks. BEHAVIOURAL bounds (plan 8, measured once with a reason: the Hard AI launches a wave every 90 ticks from the first minute while the Easy one waits for escalation 5 at about tick 2,400 '
      + 'and launches every 630, so Hard has launched far more waves by the end): Hard launches at least 20 waves by tick 12,000, Easy no more than 16. The fixture\'s weapons are literal numbers; '
      + 'the real outcome (China wins before tick 54,000) is the real-data twin\'s at integration.',
    [
      { check: 'aiEvent', player: 'b', type: 'aiFlag', where: { name: '_LAUNCH_ATTACK', value: true }, nth: 20, minTick: 1, maxTick: 12000 },
      { check: 'event', type: 'aiFlag', where: { player: 1, name: '_LAUNCH_ATTACK', value: true }, max: 16 },
      { check: 'event', type: 'aiUnsupported', count: 0 },
    ],
  );
  const det = match(
    'determinism-m6', 18000, 71, 'normal', 'normal',
    'Two fixture AIs for 18,000 ticks (ten minutes): the determinism scenario of Milestone 6. The same scenario run twice gives the same per-tick world and controller hashes (tests/aiplayer/scenarios.test.ts), and in the browser the same hashes as in Node (integration).',
    [{ check: 'event', type: 'aiUnsupported', count: 0 }, { check: 'aiEvent', player: 'a', type: 'aiTeamActivated', nth: 1, minTick: 1, maxTick: 18000 }, { check: 'aiEvent', player: 'b', type: 'aiTeamActivated', nth: 1, minTick: 1, maxTick: 18000 }],
  );
  return {
    'm6-a-ai-opening-n': opening(),
    'm6-a-ai-waves-e': wavesScenario('easy'),
    'm6-a-ai-waves-n': wavesScenario('normal'),
    'm6-a-ai-waves-h': wavesScenario('hard'),
    'm6-a-ai-difficulty': difficulty(),
    'm6-a-ai-rebuild': rebuild(),
    'm6-ai-usa-china-normal': normal,
    'm6-ai-hard-vs-easy': hardEasy,
    'm6-ai-victory': victory(),
    'determinism-m6': det,
  };
}
