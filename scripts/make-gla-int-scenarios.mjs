#!/usr/bin/env node
// Writes the scenarios of the GLA integration: the synthetic `gla-ai-worker-split` (fixture:glaW) and the three real-data AI twins `zh/gla-ai-{worker-split,tunnel-guard,disguise}` that waited for
// WP-A and WP-B. Without recorded hashes: `npm run scenario -- <files> --packs <v5 pack> --record` adds them. Every expectation is stated with its basis; the real ones are the AI plans of the
// stock data (`skirmishAi.json`) played out by the engine, so they pin what the plan does, with the numbers measured at integration named in each description.
import { readFileSync, writeFileSync } from 'node:fs';

const SKIRMISH_MAP = JSON.parse(readFileSync(new URL('../packages/sim/scenarios/synthetic/m6-ai-usa-china-normal.json', import.meta.url), 'utf8')).map;
const o = (ref, template, owner, x, y) => ({ ref, template, owner, pos: [x, y] });
const write = (dir, name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/${dir}/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);

// ── synthetic: the AI needs a free dozer while every worker it has is gathering ───────────────────────────────────────────────────────────────────────
write('synthetic', 'gla-ai-worker-split', {
  schema: 'gen.scenario/5', id: 'synthetic.gla-ai-worker-split',
  description: 'The AI keeps its gatherers gathering while a worker builds (AIPlayer::findDozer, AIPlayer.cpp:3236-3243; onUnitProduced :1097). BASIS: the fixture plan fxgw.AiGla owns a Supply Stash from the start (which makes its '
    + 'free worker) and an Hq whose exit is the supply-centre exit, as the GLA Command Center\'s is: whatever it trains is sent gathering. The plan builds a Barracks, a Stinger Site, a Demo Trap and a second Barracks. '
    + 'A worker that gathers is not taken as the dozer (EA skips a worker that is ferrying or forced into wanting), so when the planner finds none free it queues a worker as a DOZER, trained with gather:false so the exit does '
    + 'not send it gathering too. Measured on the fixed engine: all four buildings stand at tick 3,000, exactly 4 workers exist (the free one and three trained) and the gatherers deliver 3 times (75 each). '
    + 'Mutations: without gather:false every dozer the AI asks for goes gathering at once and another is queued (7 workers at tick 3,000, bound 4..5 broken); if a gathering worker may be taken as the dozer (mutation 8) '
    + 'the AI never trains one (3 workers) and the deliveries fall to 2, so both bounds below break.',
  ruleset: { pack: 'fixture:glaW', schema: '^5' }, seed: 51, map: SKIRMISH_MAP,
  players: [
    { id: 'gla', faction: 'fxgw.AiGla', money: 10000, enemies: ['usa'], ai: { difficulty: 'normal' } },
    { id: 'usa', faction: 'fx.FactionUsa', money: 0 },
    { id: 'civ', faction: 'fx.FactionUsa', money: 0 },
  ],
  objects: [
    o('hq', 'fxgw.Hq', 'gla', 150, 150), o('stash', 'fxg.StashA', 'gla', 250, 100),
    o('ucc', 'fx.CommandCenter', 'usa', 1050, 1050), o('dock', 'fx.SupplyDock', 'civ', 450, 200),
  ],
  commands: [],
  run: { maxTicks: 3000 },
  expect: [
    { check: 'templateCount', owner: 'gla', template: 'fxg.BarracksV', min: 2, max: 2, atTick: 3000 },
    { check: 'templateCount', owner: 'gla', template: 'fxg.WorkerA', min: 4, max: 5, atTick: 3000 },
    { check: 'templateCount', owner: 'gla', template: 'fxg.TrapA', min: 1, max: 1, atTick: 3000 },
    { check: 'templateCount', owner: 'gla', template: 'fxg.StingerSite', min: 1, max: 1, atTick: 3000 },
    { check: 'event', type: 'supplyDelivered', min: 3 },
    { check: 'event', type: 'aiUnsupported', count: 0 },
  ],
});

// ── real data: the stock GLA plans on Tournament Desert (the pairings' setup) ─────────────────────────────────────────────────────────────────────────
const real = (id, description, glaDifficulty, maxTicks, expect) => ({
  schema: 'gen.scenario/5', id: `zh.${id}`, description,
  ruleset: { pack: 'zh-rules', schema: '^5' }, seed: 7, map: { stockMap: 'zh.tournament-desert' },
  players: [{ id: 'p1', faction: 'zh.FactionGLA', enemies: ['p2'] }, { id: 'p2', faction: 'zh.FactionAmerica', enemies: ['p1'] }],
  objects: [],
  skirmish: {
    map: 'zh.tournament-desert', spawnMapObjects: true,
    players: [{ id: 'p1', faction: 'zh.FactionGLA', start: 1, ai: { difficulty: glaDifficulty } }, { id: 'p2', faction: 'zh.FactionAmerica', start: 2, ai: { difficulty: 'normal' } }],
  },
  roster: 'content/rosters/zh-all-sides.json', commands: [], run: { maxTicks }, expect,
});

write('zh', 'gla-ai-worker-split', real('gla-ai-worker-split',
  'The stock GLA plan keeps its gatherers gathering while workers build (AIPlayer::findDozer, :3236-3243; onUnitProduced :1097), on the real data: FactionGLA (Normal, seed 7) against FactionAmerica (Normal) on Tournament Desert. '
  + 'BASIS: the plan wants gatherers at its Supply Stash (sideInfo gatherers plus the free one); a GLA worker delivers 75 (one box) and the USA\'s deliveries are 600 each. By tick 6,000 the base stands (a Barracks, an Arms Dealer, '
  + 'a Supply Stash, three Tunnel Networks and two Stinger Sites) with 7 workers, and the gatherers have made 85 deliveries of 75 (measured; only the GLA\'s are 75). If the planner took gathering '
  + 'workers for its buildings (mutation 8) the deliveries fall to 79, below the bound of 83; if a dozer it queued were sent gathering by the exit, workers would pile up (the loop of gla-ai-demo-vs-stealth).',
  'normal', 6000, [
    { check: 'templateCount', owner: 'p1', template: 'zh.GLABarracks', min: 1, max: 1, atTick: 6000 },
    { check: 'templateCount', owner: 'p1', template: 'zh.GLAArmsDealer', min: 1, max: 1, atTick: 6000 },
    { check: 'templateCount', owner: 'p1', template: 'zh.GLASupplyStash', min: 1, max: 1, atTick: 6000 },
    { check: 'templateCount', owner: 'p1', template: 'zh.GLATunnelNetwork', min: 3, max: 3, atTick: 6000 },
    { check: 'templateCount', owner: 'p1', template: 'zh.GLAStingerSite', min: 2, max: 2, atTick: 6000 },
    { check: 'templateCount', owner: 'p1', template: 'zh.GLAInfantryWorker', min: 7, max: 8, atTick: 6000 },
    { check: 'event', type: 'supplyDelivered', where: { amount: 75 }, min: 83 },
    { check: 'event', type: 'aiUnsupported', count: 0 },
  ]));

write('zh', 'gla-ai-tunnel-guard', real('gla-ai-tunnel-guard',
  'A GLA team guards from inside its tunnel network on the real data (teamGuardInTunnelNetwork, EA AITNGuard.cpp; script "GLA Behavior: Guard Tunnel"). FactionGLA at HARD (seed 7) against FactionAmerica (Normal) on Tournament Desert. '
  + 'BASIS: the team "GLA H 3W Tunnel Guards" (two Technicals, two Quad Cannons and four Tunnel Defenders, production condition: attack wave 3) is activated at tick 9,045 and its hook orders it into the network: the network of '
  + 'the player is empty at tick 5,000 and holds 8 at tick 10,000, one passenger for each of the eight members (capacity 10, game data maxTunnelCapacity; a second team, "5W Tunnel Guards", fills it at 20,658).',
  'hard', 14000, [
    { check: 'aiEvent', player: 'p1', type: 'aiTeamActivated', where: { team: 'GLA H 3W Tunnel Guards' }, nth: 1, minTick: 8000, maxTick: 10000 },
    { check: 'tunnel', player: 'p1', count: 0, atTick: 5000 },
    { check: 'tunnel', player: 'p1', count: 8, atTick: 10000 },
    { check: 'event', type: 'aiUnsupported', count: 0 },
  ]));

write('zh', 'gla-ai-disguise', real('gla-ai-disguise',
  'The stock GLA plan disguises its Bomb Trucks on the nearest enemy tank (teamAllUseCommandButtonOnNearestObjectType "Command_DisguiseAsVehicle" on "Tanks", the "GLA Bomb Truck Attack" scripts), on the real data: FactionGLA at HARD '
  + '(seed 7) against FactionAmerica (Normal) on Tournament Desert, 32,000 ticks. BASIS: the Bomb Truck teams of attack wave 5 are activated from tick 18,841; the first USA Paladin the AI knows appears around tick 25,000, and the '
  + 'trucks copy it: three disguised events (ticks 25,650, 26,108 and 29,217), each as zh.AmericaTankPaladin of the USA player, and the USA reveals them again (undisguised, reason detected, ticks 27,027 and 30,623). The same '
  + 'game has the Saboteur teams at work: the USA power plant is sabotaged (sabotaged, building powerPlant, ticks 30,537 and 31,420). The numbers are measured on the first integration run.',
  'hard', 32000, [
    { check: 'event', type: 'disguised', where: { as: 'zh.AmericaTankPaladin', asPlayer: 2 }, min: 3 },
    { check: 'event', type: 'undisguised', where: { reason: 'detected' }, min: 2 },
    { check: 'event', type: 'sabotaged', where: { building: 'powerPlant' }, min: 1 },
    { check: 'event', type: 'aiUnsupported', count: 0 },
  ]));

console.log('gla integration scenarios written');
