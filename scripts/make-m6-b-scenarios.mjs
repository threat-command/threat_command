#!/usr/bin/env node
// Writes the hand-authored Milestone 6 WP-B synthetic scenarios (packages/sim/scenarios/synthetic/m6-b-*.json) WITHOUT recorded hashes.
// Run `npm run scenario -- <file> --record` afterwards to add them. Every expectation below is arithmetic from the fixture data
// (packages/sim/tests/fixtures/skirmishB.ts), never read from a run: the comments say where each number comes from.
// The zh variants of these scenarios need a gen.rules/3 pack (real parking geometry from the models) and wait on WP-C.
import { writeFileSync } from 'node:fs';

/** A flat 3,000 x 3,000 map (the fixture's own is 1,200 across: too small for a jet at 6 per tick). */
const simMap = { schema: 'gen.sim-map/0', id: 'fx.air', recipe: { kind: 'flat', cells: [300, 300], height: 0 }, waypoints: [{ name: 'player1Start', pos: [150, 150, 0] }, { name: 'player2Start', pos: [2850, 2850, 0] }] };

const base = (id, description, over) => ({
  schema: 'gen.scenario/2', id, description,
  ruleset: { pack: 'fixture:skirmish', schema: '^3' }, seed: 7, map: { simMap },
  players: [{ id: 'a', faction: 'fx.FactionUsa', money: 100000, enemies: ['b'] }, { id: 'b', faction: 'fx.FactionChina', money: 0, enemies: ['a'] }],
  objects: [], commands: [], ...over,
});
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/synthetic/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);

/** The airfield and what it needs (a power plant and a supply center are its prerequisites in the fixture). */
const homeBase = [
  { ref: 'pp', template: 'fx.PowerPlant', owner: 'a', pos: [300, 300] },
  { ref: 'sc', template: 'fx.SupplyCenter', owner: 'a', pos: [400, 300] },
  { ref: 'af', template: 'fxb.Airfield', owner: 'a', pos: [500, 500] },
];

out('m6-b-raptor-sortie', base('synthetic.m6-b-raptor-sortie',
  'Four Raptors are trained at an airfield (2 x 2 slots, 360 ticks each). The first attacks a heavy dummy 1,500 away at tick 700: it takes off from runway 1 (y = 470), fires exactly one clip '
  + '(4 missiles, 40 damage each, so the target loses 160), comes back, lands and parks again (a fifth `parked`: four first parkings and this one). A jet that is airborne keeps its slot, so a fifth '
  + 'train at tick 2,000, with four jets owning the four slots, is refused noParking. Flight: out and back is 3,000 units at 6 per tick = 500 ticks plus the roll, the climb and the landing, so '
  + 'take-off to landing takes 500..1,100 ticks.',
  {
    objects: [...homeBase, { ref: 'target', template: 'fxb.HeavyDummy', owner: 'b', pos: [2000, 500] }],
    commands: [
      { tick: 3, player: 'a', type: 'train', objects: ['af'], template: 'fxb.Raptor', count: 4, as: 'jet' },
      { tick: 700, player: 'a', type: 'attackObject', objects: ['jet'], target: 'target' },
      { tick: 2000, player: 'a', type: 'train', objects: ['af'], template: 'fxb.Raptor' },
    ],
    run: { maxTicks: 2800, controllers: 'off' },
    expect: [
      { check: 'event', type: 'tookOff', count: 1 },
      { check: 'event', type: 'weaponFired', where: { source: 'jet' }, count: 4 },
      { check: 'event', type: 'landed', count: 1 },
      { check: 'event', type: 'parked', count: 5 },
      { check: 'event', type: 'commandRejected', where: { reason: 'noParking', commandType: 'train' }, count: 1 },
      { check: 'event', type: 'commandRejected', count: 1 },
      { check: 'order', events: [{ event: 'tookOff' }, { event: 'weaponFired', where: { source: 'jet' } }, { event: 'landed' }, { event: 'parked' }] },
      { check: 'interval', from: { event: 'tookOff' }, to: { event: 'landed' }, min: 500, max: 1100 },
      { check: 'health', ref: 'target', min: 99839, max: 99841 },
      { check: 'altitude', ref: 'jet', min: -1, max: 1, fromTick: 2700 },
      { check: 'templateCount', owner: 'a', template: 'fxb.Raptor', min: 4, max: 4, atTick: 2800 },
    ],
  }));

out('m6-b-airfield-heal', base('synthetic.m6-b-airfield-heal',
  'A Raptor parks (160 hp). An enemy rocket tank turns round (180 degrees) and fires its four pods at it (30 damage each: 120 damage, 40 hp left; the reload is 3 s, so a stop at tick 600 comes before the second clip). The airfield heals a parked aircraft 10 hp a second '
  + '(2 hp every 6 ticks, +-1 hp per 30 ticks): the hits land by tick ~560, so at tick 600 it has gained about 20 (40 + 20 = 60, window 56..64), 120 ticks later 40 more (96..104), and a full 160 by tick 960 (120 hp to heal takes 360 ticks).',
  {
    objects: [...homeBase, { ref: 'tank', template: 'fxb.RocketTank', owner: 'b', pos: [650, 480] }],
    commands: [
      { tick: 3, player: 'a', type: 'train', objects: ['af'], template: 'fxb.Raptor', as: 'jet' },
      { tick: 500, player: 'b', type: 'attackObject', objects: ['tank'], target: 'jet' },
      { tick: 600, player: 'b', type: 'stop', objects: ['tank'] },
    ],
    run: { maxTicks: 1200, controllers: 'off' },
    expect: [
      { check: 'event', type: 'commandRejected', count: 0 },
      { check: 'event', type: 'weaponFired', where: { source: 'tank' }, count: 4 },
      { check: 'object', ref: 'jet', field: 'health', min: 56, max: 64, atTick: 600 },
      { check: 'object', ref: 'jet', field: 'health', min: 96, max: 104, atTick: 720 },
      { check: 'object', ref: 'jet', field: 'health', is: 160, atTick: 960 },
      { check: 'alive', ref: 'jet' },
    ],
  }));

out('m6-b-countermeasures', base('synthetic.m6-b-countermeasures',
  'Fifty anti-air launchers with exactly twenty missiles each (1,000 in all, one per launcher every 30 ticks) fire at one jet with flares, EvasionRate 30 %, that has 100,000 hp and a stock of 600 '
  + 'single flares launched one a tick (never reloaded). Every missile gets its draw while a flare is loaded or in the air, so 300 diverted on average (binomial, sigma 14.5, so +-45 is three sigma); each diversion is one `decoyLaunched` '
  + 'with the missile\'s id and each flare one with none, so the total is 600 flares + 300 +- 45 = 855..945. (The vitest twin, tests/combat/countermeasures.test.ts, holds the plan +-30 over its own 1000 draws.) Follow-up to Milestone 6b (projectile collision): a missile now explodes where it first touches the jet or the flare it was diverted to, instead of snapping onto its centre, so the blasts land a little sooner; the counts the scenario pins did not move (1,000 shots, 600 flares, 934 diversions) and the hashes were re-recorded.',
  {
    objects: [
      { ref: 'jet', template: 'fxb.FlareRich', owner: 'a', pos: [1200, 1300, 80] },
      ...Array.from({ length: 50 }, (_, i) => ({ ref: `l${i + 1}`, template: 'fxb.ClipLauncher', owner: 'b', pos: [1000 + (i % 10) * 40, 800 + Math.floor(i / 10) * 40] })),
    ],
    commands: [],
    run: { maxTicks: 1000, controllers: 'off' },
    expect: [
      { check: 'event', type: 'weaponFired', where: { weapon: 'fxb.AaMissileClip' }, count: 1000 },
      { check: 'event', type: 'objectCreated', where: { template: 'fxb.Flare' }, count: 600 },
      { check: 'event', type: 'decoyLaunched', min: 855, max: 945 },
      { check: 'alive', ref: 'jet' },
    ],
  }));

out('m6-b-jet-crash', base('synthetic.m6-b-jet-crash',
  'A jet flying east at 60 high, then circling its goal, is shot down by an anti-air launcher (the jet has 100 hp, a missile does 20: five hits). It falls at half gravity (the fixture\'s FallHowFast 50 %), cannot turn, and: the initial '
  + 'effect runs at once, the secondary 21 ticks (700 ms) later, the ground effect when it lands, the final blow-up 30 ticks (1,000 ms) after that, then it is destroyed. Follow-up to Milestone 6b (projectile collision): the missiles now explode where they touch the jet, so the fifth hit, and with it the whole fall, comes 3 ticks sooner (the initial effect at tick 342, was 345; the final blow-up at 430, was 434); every interval above is unchanged.',
  {
    objects: [
      { ref: 'jet', template: 'fxb.DoomedJet', owner: 'a', pos: [300, 1000, 60] },
      { ref: 'aa', template: 'fxb.Launcher', owner: 'b', pos: [1500, 1300] },
    ],
    commands: [{ tick: 1, player: 'a', type: 'move', objects: ['jet'], to: [1500, 1000] }],
    run: { maxTicks: 900, controllers: 'off' },
    expect: [
      { check: 'alive', ref: 'jet', is: false },
      { check: 'event', type: 'objectCreated', where: { template: 'fxb.MarkInitial' }, count: 1 },
      { check: 'event', type: 'objectCreated', where: { template: 'fxb.MarkSecondary' }, count: 1 },
      { check: 'event', type: 'objectCreated', where: { template: 'fxb.MarkHitGround' }, count: 1 },
      { check: 'event', type: 'objectCreated', where: { template: 'fxb.MarkFinal' }, count: 1 },
      { check: 'event', type: 'objectCreated', where: { template: 'fxb.MarkGroundDeath' }, count: 0 },
      { check: 'order', events: [{ event: 'objectCreated', where: { template: 'fxb.MarkInitial' } }, { event: 'objectCreated', where: { template: 'fxb.MarkSecondary' } }, { event: 'objectCreated', where: { template: 'fxb.MarkHitGround' } }, { event: 'objectCreated', where: { template: 'fxb.MarkFinal' } }, { event: 'objectDestroyed', where: { id: 'jet' } }] },
      { check: 'interval', from: { event: 'objectCreated', where: { template: 'fxb.MarkInitial' } }, to: { event: 'objectCreated', where: { template: 'fxb.MarkSecondary' } }, min: 21, max: 23 },
      { check: 'interval', from: { event: 'objectCreated', where: { template: 'fxb.MarkHitGround' } }, to: { event: 'objectCreated', where: { template: 'fxb.MarkFinal' } }, min: 30, max: 30 },
    ],
  }));
