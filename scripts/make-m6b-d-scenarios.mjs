#!/usr/bin/env node
// Writes the hand-authored Milestone 6b WP-D synthetic AI scenarios (packages/sim/scenarios/synthetic/m6b-ai-*.json) WITHOUT recorded hashes; run
// `npm run scenario -- <file> --record` afterwards. Every expected number is derived by hand in the description; none is read back from a run.
// The fixture AI plan (tests/fixtures/m6b.ts, `fx.FactionUsa`): buy from the skill set {SciStrike, SciPlans}; every 5 seconds "if the strike is ready fire it at the most valuable spot".
import { writeFileSync } from 'node:fs';

const flat = { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } };
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/synthetic/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
const players = (rank) => [
  { id: 'usa', faction: 'fx.FactionUsa', money: 5000, rank, enemies: ['china'], ai: { difficulty: 'normal' } },
  { id: 'china', faction: 'fx.FactionChina', money: 5000, enemies: ['usa'] },
];
const base = (id, description, rank, over) => ({
  schema: 'gen.scenario/4', id, description, ruleset: { pack: 'fixture:m6b', schema: '^4' }, seed: 17, map: flat, players: players(rank), objects: [], commands: [], ...over,
});

out('m6b-ai-skillset', base('synthetic.m6b-ai-skillset',
  'The AI buys its skill set once, in order, spending points as it goes (mutation 24: a set picked again each time). A usa computer player at rank 3 has 3 purchase points (1 + 1 + 1 from ranks 1 to 3, '
  + 'the base fixture\'s Rank.ini). The side\'s only skill set is {SciStrike, SciPlans}, 1 point each: after the third tick (EA: nothing before frame 2) both are bought and one point is left; SciBeam, '
  + 'which is not in the set, never is. INDEPENDENT BASIS (AIPlayer.cpp:2932-3004 doUpgradesAndSkills): the set is walked in order, each science bought if capable and the points spent in the same pass.',
  3,
  {
    run: { maxTicks: 120 },
    expect: [
      { check: 'science', player: 'usa', science: 'fx.SciStrike', owns: false, atTick: 1 },
      { check: 'science', player: 'usa', science: 'fx.SciStrike', owns: true, atTick: 10 },
      { check: 'science', player: 'usa', science: 'fx.SciPlans', owns: true, atTick: 10 },
      { check: 'science', player: 'usa', science: 'fx.SciBeam', owns: false },
      { check: 'rank', player: 'usa', field: 'purchasePoints', is: 1, atTick: 110 },
    ],
  }));

out('m6b-ai-power-at-most-cost', base('synthetic.m6b-ai-power-at-most-cost',
  'The AI fires a ready superweapon at the enemy (mutations 21 and 22; the spot itself is checked by tests/aiplayer/m6b.test.ts against an independent float32 reference, because a scenario cannot read a '
  + 'power\'s target). A usa computer player at rank 3 owns a Strike Center; china has four bunkers (an overlay sets their cost to 1000). The AI buys SciStrike at tick 3, which makes the shared-synced '
  + 'power ready at once; its "fire the strike" script is evaluated every 150 ticks (5 s) from a random offset in the first 60 ticks, so it fires within the first 210 ticks and exactly once by tick 400 '
  + '(the reload is 7,200 ticks). After firing the power is not ready. INDEPENDENT BASIS (ScriptActions.cpp:4166 doSkirmishFireSpecialPowerAtMostCost: one shot per team instance, the first ready module; '
  + 'SpecialPowerModule: a shot recharges the shared timer).',
  3,
  {
    // the fixture's structures are free, so an overlay gives the bunker a cost (the search values objects by cost)
    overlays: [{ schema: 'gen.overlay/1', id: 'm6b-ai-costs', label: 'Bunkers worth 1000', targets: { pack: 'fixture:m6b', schema: '^4' }, patches: [{ op: 'set', kind: 'objects', entry: 'fx.Bunker', path: 'cost.money', value: 1000 }] }],
    objects: [
      { ref: 'center', template: 'fx.StrikeCenter', owner: 'usa', pos: [200, 200] },
      { ref: 'b1', template: 'fx.Bunker', owner: 'china', pos: [400, 300] },
      { ref: 'b2', template: 'fx.Bunker', owner: 'china', pos: [460, 330] },
      { ref: 'b3', template: 'fx.Bunker', owner: 'china', pos: [700, 340] },
      { ref: 'b4', template: 'fx.Bunker', owner: 'china', pos: [430, 500] },
    ],
    run: { maxTicks: 400 },
    expect: [
      { check: 'science', player: 'usa', science: 'fx.SciStrike', owns: true, atTick: 10 },
      { check: 'power', player: 'usa', power: 'fx.PowerStrike', fired: 0, atTick: 2 },
      { check: 'power', player: 'usa', power: 'fx.PowerStrike', fired: 1, atTick: 400 },
      { check: 'power', player: 'usa', power: 'fx.PowerStrike', ready: false, atTick: 400 },
    ],
  }));
console.log('written');
