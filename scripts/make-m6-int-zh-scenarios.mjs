#!/usr/bin/env node
// Writes the Milestone 6 integration scenarios on the real data (packages/sim/scenarios/zh/m6-a-ai-opening-n.json, m6-ai-usa-china-normal.json, m6-ai-hard-vs-easy.json and its
// swapped twin) WITHOUT recorded hashes. Run `npm run scenario -- <file> --packs <imported packs at gen.rules/3> --record` afterwards.
// Every bound is arithmetic of the compiled stock scripts (the oracle: packages/importer/tests/realdata/ai.real.test.ts GEN-C-A4, the escalation clocks and the wave thresholds)
// or of the stock object data, written in each description; the run was measured once afterwards and sits inside every bound.
import { writeFileSync } from 'node:fs';

const MAP = 'zh.tournament-desert';
const ROSTER = 'content/rosters/zh-core-m6.json';
const base = (id, description, seed, usa, china, maxTicks, expect) => ({
  schema: 'gen.scenario/2', id, description, ruleset: { pack: 'zh-rules', schema: '^3' }, seed,
  map: { stockMap: MAP },
  players: [{ id: 'usa', faction: 'zh.FactionAmerica', enemies: ['china'] }, { id: 'china', faction: 'zh.FactionChina', enemies: ['usa'] }],
  objects: [],
  skirmish: { map: MAP, spawnMapObjects: true, players: [{ id: 'usa', faction: 'zh.FactionAmerica', start: 1, ai: { difficulty: usa } }, { id: 'china', faction: 'zh.FactionChina', start: 2, ai: { difficulty: china } }] },
  roster: ROSTER, commands: [], run: { maxTicks }, expect,
});
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/zh/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
const launch = { name: '_LAUNCH_ATTACK', value: true };
const built = (player, template, nth, minTick, maxTick) => ({ check: 'aiEvent', player, type: 'aiBuildChosen', where: { template }, nth, minTick, maxTick });
const counter = (player, name, atTick, min, max) => ({ check: 'aiState', player, counter: name, atTick, min, max });
const have = (owner, template, atTick) => ({ check: 'templateCount', owner, template, complete: true, atTick, min: 1, max: 4 });
const common = [
  { check: 'event', type: 'commandRejected', where: { commandType: 'build' }, count: 0 },
  { check: 'event', type: 'aiUnsupported', max: 8 },
];

// ---- opening, Normal against Normal -----------------------------------------------------------------------------------------------------------------------------------------
out('m6-a-ai-opening-n', base('zh.m6-a-ai-opening-n',
  'Both sides are the stock Normal skirmish AI on Tournament Desert (USA start 1, China start 2, 10,000 credits, the core roster of M6) for 6,000 ticks (three and a half minutes). '
  + 'BOUNDS derived from the compiled stock scripts (the GEN-C-A4 oracle) and the stock object data, then confirmed by one run. '
  + 'Build order: the first action of the "Base Building - Normal" scripts is the power plant, so it is chosen in the first ticks (at most tick 10; the AI starts on tick 2). The dozer then needs to walk to the spot and build for 10 s (300 ticks, buildTimeSec 10 for the USA and China power plants), '
  + 'and the supply centre follows the finished plant: chosen between ticks 600 and 1,200 (measured 897 USA, 853 China; the USA also chooses its barracks that tick, China its war factory and barracks about 540 ticks later once the supply centre stands). '
  + 'By tick 3,000 each side owns a complete power plant, supply centre, barracks and war factory (war factories build 15 s = 450 ticks; measured done at 2,201 and 2,086). '
  + 'Escalation (oracle: Normal "Time Escalation" step every 10 s = 300 ticks, first step a few ticks after the AI starts; attack wave 1 needs _ESCALATION >= 15; wave 1 "Execute" has delay 90 s = 2,700 ticks): '
  + '_ESCALATION is 10 or 11 at tick 3,000 (10 + 0..1 steps) and 15 or 16 at tick 4,500; _ATTACK_WAVE is still 0 at tick 4,000 and is 1 at tick 4,500 (the Set script has a 5 s delay after the 15th step at about tick 4,260); '
  + 'the Execute script is evaluated at ticks about 0, 2,700 and 5,400 and fires on the first of those after wave 1 is set: _LAUNCH_ATTACK turns true once between ticks 5,401 and 5,470 (measured 5,457 USA, 5,418 China), and not before. '
  + 'The unsupported kinds the stock Normal opening reaches are teamUseCommandButtonAbility, teamLoadTransports and teamExitAll (special powers and transports are M6b): at most 8 reports; no placement is refused.',
  7, 'normal', 'normal', 6000, [
    built('usa', 'zh.AmericaPowerPlant', 1, 2, 10), built('china', 'zh.ChinaPowerPlant', 1, 2, 10),
    built('usa', 'zh.AmericaSupplyCenter', 1, 600, 1200), built('china', 'zh.ChinaSupplyCenter', 1, 600, 1200),
    built('usa', 'zh.AmericaBarracks', 1, 600, 1200), built('china', 'zh.ChinaBarracks', 1, 1100, 1700),
    built('usa', 'zh.AmericaWarFactory', 1, 1300, 1900), built('china', 'zh.ChinaWarFactory', 1, 1100, 1700),
    have('usa', 'zh.AmericaPowerPlant', 3000), have('usa', 'zh.AmericaSupplyCenter', 3000), have('usa', 'zh.AmericaBarracks', 3000), have('usa', 'zh.AmericaWarFactory', 3000),
    have('china', 'zh.ChinaPowerPlant', 3000), have('china', 'zh.ChinaSupplyCenter', 3000), have('china', 'zh.ChinaBarracks', 3000), have('china', 'zh.ChinaWarFactory', 3000),
    counter('usa', '_ESCALATION', 3000, 10, 11), counter('china', '_ESCALATION', 3000, 10, 11),
    counter('usa', '_ESCALATION', 4500, 15, 16), counter('china', '_ESCALATION', 4500, 15, 16),
    counter('usa', '_ATTACK_WAVE', 4000, 0, 0), counter('china', '_ATTACK_WAVE', 4000, 0, 0),
    counter('usa', '_ATTACK_WAVE', 4500, 1, 1), counter('china', '_ATTACK_WAVE', 4500, 1, 1),
    { check: 'aiEvent', player: 'usa', type: 'aiFlag', where: launch, nth: 1, minTick: 5401, maxTick: 5470 },
    { check: 'aiEvent', player: 'china', type: 'aiFlag', where: launch, nth: 1, minTick: 5401, maxTick: 5470 },
    { check: 'aiEvent', player: 'usa', type: 'aiTeamActivated', nth: 2, minTick: 1, maxTick: 4000 },
    { check: 'aiEvent', player: 'china', type: 'aiTeamActivated', nth: 2, minTick: 1, maxTick: 4000 },
    ...common,
  ]));

// ---- Normal against Normal, to a verdict -----------------------------------------------------------------------------------------------------------------------------------
out('m6-ai-usa-china-normal', base('zh.m6-ai-usa-china-normal',
  'Both sides are the stock Normal skirmish AI on Tournament Desert (core roster, 10,000 credits) for 54,000 ticks (the plan\'s thirty minutes). The game reaches gameOver: BEHAVIOURAL bounds, not derived to the tick. '
  + 'Reason for the lower bound: the first attack wave is launched at tick 5,401 or later (oracle: wave 1 Execute delay 90 s, see m6-a-ai-opening-n) and the bases are 1,500 apart (a Crusader at 5.3 units per second needs about 280 s = 8,400 ticks, a Ranger more), so nothing can end before tick 7,000. '
  + 'Reason for the upper bound: the plan allows thirty minutes (54,000 ticks); the measured verdict falls at tick 16,313 and seeds 1 to 6 of the same setup end between 20,640 and 37,116 (USA wins every one, so the winner here is a measured fact of the setup, not a rule of the AI: it needs only the USA command centre and the buildings that count for victory to outlast China\'s). '
  + 'The Normal clock launches an attack every 2,700 ticks from 5,401 (waves 2 to 4 need escalation 50, 75 and 100, which at 300 ticks a step is ticks 15,000, 22,500 and 30,000): each side launches at least 3 waves by tick 16,000 (launches at about 5,400, 8,100, 10,800, 13,500) and defeat leaves the victory service with one side: '
  + 'the loser is defeated and the winner announced once. Two things this scenario found and fixed in the engine: (1) a computer player\'s units did not hunt buildings that cannot shoot (EA lets them: PartitionFilterRejectBuildings m_acquireEnemies) so a side that had killed every enemy unit could never finish; '
  + '(2) a missile used its launch velocity as its top speed (the ini has no MaxSpeed, EA flies it with its locomotor), ran out of fuel short of its target and dealt no damage, so a Tomahawk could not kill a Gattling Cannon.',
  7, 'normal', 'normal', 54000, [
    { check: 'victory', winners: ['usa'], defeated: ['china'], minTick: 7000, maxTick: 54000 },
    { check: 'event', type: 'gameOver', count: 1 },
    { check: 'aiEvent', player: 'usa', type: 'aiFlag', where: launch, nth: 3, minTick: 1, maxTick: 16000 },
    { check: 'aiEvent', player: 'china', type: 'aiFlag', where: launch, nth: 3, minTick: 1, maxTick: 16000 },
    ...common,
  ]));

// ---- Hard against Easy ---------------------------------------------------------------------------------------------------------------------------------------------------------
const hardEasy = (name, hardSide, description, winnerMin, winnerMax, maxTicks) => {
  const easySide = hardSide === 'usa' ? 'china' : 'usa';
  const wins = hardSide;
  out(name, base(`zh.${name}`, description, 7, hardSide === 'usa' ? 'hard' : 'easy', hardSide === 'usa' ? 'easy' : 'hard', maxTicks, [
    // oracle (GEN-C-A4): Hard wave 1 needs _ESCALATION >= 1, Execute delay 30 s = 900 ticks, evaluated at about 0, 900, 1,800 ...: the first launch is at about tick 900 and one follows every 900 ticks
    { check: 'aiEvent', player: hardSide, type: 'aiFlag', where: launch, nth: 1, minTick: 880, maxTick: 960 },
    { check: 'aiEvent', player: hardSide, type: 'aiFlag', where: launch, nth: 10, minTick: 8900, maxTick: 9300 },
    // oracle: Easy wave 1 needs _ESCALATION >= 15 at 20 s a step (tick about 8,460), Execute delay 210 s = 6,300 ticks: evaluated at about 0, 6,300 and 12,600; the first launch is the one at about 12,600
    { check: 'aiEvent', player: easySide, type: 'aiFlag', where: launch, nth: 1, minTick: 12600, maxTick: 12700 },
    { check: 'victory', winners: [wins], defeated: [easySide], minTick: winnerMin, maxTick: winnerMax },
    { check: 'event', type: 'gameOver', count: 1 },
    ...common,
  ]));
};
hardEasy('m6-ai-hard-vs-easy', 'china',
  'The fixture twin (synthetic.m6-ai-hard-vs-easy: Hard China against Easy USA) on the stock data: Tournament Desert, core roster, 20,000 ticks. Difficulty is wired the right way round on real data: the Hard AI launches an attack from tick 900 and then every 900 ticks '
  + '(Hard wave 1 needs _ESCALATION >= 1, its Execute delay is 30 s, oracle GEN-C-A4; the 10th launch is at about tick 9,000), the Easy AI waits for _ESCALATION 15 at 20 s a step (about tick 8,460) and its 210 s Execute delay, so its first launch is at about tick 12,600. '
  + 'The outcome the fixture could only state as a bound: Hard China defeats Easy USA and the victory service announces gameOver once, between ticks 10,000 and 20,000 (measured 13,295; seeds 1, 2, 3 of this setup end at 13,112, 13,017, 13,073). '
  + 'The mirror (Hard USA against Easy China) is m6-ai-hard-vs-easy-swapped, so a wiring that favoured a seat instead of a difficulty would fail one of the two.',
  10000, 20000, 20000);
hardEasy('m6-ai-hard-vs-easy-swapped', 'usa',
  'The mirror of m6-ai-hard-vs-easy: Hard USA against Easy China, 36,000 ticks. Same launch arithmetic (Hard from tick 900 every 900 ticks, Easy from about 12,600), Hard USA wins: gameOver once between ticks 10,000 and 36,000 (measured 23,058; seeds 1, 2, 3 end at 10,242, 10,886, 32,282). '
  + 'It takes longer than Hard China because the Hard USA waves are mostly artillery (Tomahawks) and a base with a Gattling Cannon and Battlemasters has to be worn down; this scenario depends on the missile top-speed fix and the computer-player building hunt (see m6-ai-usa-china-normal).',
  10000, 36000, 36000);

// ---- Fences from a stock map -----------------------------------------------------------------------------------------------------------------------------------------------
const plains = base('zh.m6-c-fences-plains',
  'Tournament Plains carries 164 fence objects (read off its map file: zh.ChainLinkFence05 x 88, zh.PicketFence02 x 48, zh.PicketFence01 x 20, zh.ChainLinkFenceNoTrespassing x 2, zh.BrickWall04 x 2, zh.StatueAngel x 4). '
  + 'The skirmish setup spawns them with the map\'s other objects (the importer\'s `fence` config reaches the world), so the three big kinds exist as exactly those counts after one tick, and the stock Normal AI of both sides builds its opening across the map\'s fence lines (a power plant chosen on the first ticks, a supply centre, barracks and war factory by tick 3,000) without a refused placement. '
  + 'Fences as path obstacles are proved on the flat map by m6-c-fences (a Battlemaster routed round a stock brick wall); the 3,000-tick game here is the stock-map half.',
  7, 'normal', 'normal', 3000, [
    { check: 'event', type: 'objectCreated', where: { template: 'zh.ChainLinkFence05' }, count: 88 },
    { check: 'event', type: 'objectCreated', where: { template: 'zh.PicketFence02' }, count: 48 },
    { check: 'event', type: 'objectCreated', where: { template: 'zh.PicketFence01' }, count: 20 },
    built('usa', 'zh.AmericaPowerPlant', 1, 2, 10), built('china', 'zh.ChinaPowerPlant', 1, 2, 10),
    have('usa', 'zh.AmericaBarracks', 3000), have('china', 'zh.ChinaBarracks', 3000),
    ...common,
  ]);
out('m6-c-fences-plains', { ...plains, map: { stockMap: 'zh.tournament-plains' }, skirmish: { ...plains.skirmish, map: 'zh.tournament-plains' } });
