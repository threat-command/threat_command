#!/usr/bin/env node
// Writes the hand-authored Milestone 7 WP-A scenarios (packages/sim/scenarios/{synthetic,zh}/m7-*.json) WITHOUT recorded hashes.
// Run `npm run scenario -- <files> [--packs <packs>] --record` afterwards. Every expected number is derived by hand from the values quoted in each
// description (fixture values, or the stock pack values read from the INI via the plan's verified facts F11), none is read back from a run.
// Each overlay scenario has a `-base` twin without its overlay (and without the apply): the twin carries the golden hashes, and
// tests/scenario/m7Revert.test.ts runs the overlay file with its overlay removed and requires the same hashes and content hash.
import { writeFileSync } from 'node:fs';

const out = (dir, name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/${dir}/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
const flat = (cells = [120, 80]) => ({ synthetic: { kind: 'flat', cells, height: 0 } });
const mini = { pack: 'fixture:mini', schema: '^3' };
const players2 = (a, b) => [{ id: 'usa', faction: a, enemies: ['china'] }, { id: 'china', faction: b, enemies: ['usa'] }];

// ── synthetic / fixture:mini: live damage, revert, clone ─────────────────────────────────────────────────────────────────────────────────────
const liveDamage = (id, description, commands, expect, extra = {}) => ({
  schema: 'gen.scenario/3', id, description, ruleset: mini, seed: 7, map: flat(),
  players: players2('fx.A', 'fx.B'),
  objects: [
    { ref: 'tank', template: 'fx.Crusader', owner: 'usa', pos: [100, 400] },
    { ref: 'dummy', template: 'fx.Dummy', owner: 'china', pos: [160, 400] },
  ],
  commands: [{ tick: 1, player: 'usa', type: 'attackObject', objects: ['tank'], target: 'dummy' }, ...commands],
  run: { maxTicks: 400 },
  hashes: { every: 30, values: [] },
  expect,
  ...extra,
});

const X2 = {
  schema: 'gen.overlay/1', id: 'm7-damage-x2-fx', label: 'Double fx.CrusaderGun damage', targets: { pack: 'fixture:mini', schema: '^3' },
  patches: [{ op: 'mul', kind: 'weapons', entry: 'fx.CrusaderGun', path: 'damage.primary', value: 2 }],
};
const BASIS_DAMAGE = 'BASIS (fixture values, typed by hand): the Crusader fires fx.CrusaderGun (60 damage, 2000 ms = 60 ticks between shots) at a 500 HP Dummy 60 away, armour fx.TankArmor takes 100 percent of armorPiercing; its first shot is at tick 6 (the order at tick 1, the turn-and-aim of a body with no turret) and then every 60 ticks: 6, 66, 126, 186, 246, 306 ...';

out('synthetic', 'm7-live-damage-base', liveDamage('synthetic.m7-live-damage-base',
  `The base twin of m7-live-damage: no overlay. ${BASIS_DAMAGE} Nine shots of 60 are needed for 500 HP (8 give 480), so the Dummy dies at the 9th shot, tick 6 + 8 x 60 = 486 (the run is 400 ticks, so it is alive with 500 - 7 x 60 = 80 at the end). Health after the shot at tick 306 is 500 - 6 x 60 = 140.`,
  [],
  [
    { check: 'object', ref: 'dummy', field: 'health', is: 380, atTick: 125 }, // shots at 6 and 66 so far: 500 - 120
    { check: 'object', ref: 'dummy', field: 'health', is: 320, atTick: 126 },
    { check: 'object', ref: 'dummy', field: 'health', is: 140, atTick: 306 },
    { check: 'object', ref: 'dummy', field: 'health', is: 80, atTick: 400 },
    { check: 'event', type: 'overlayApplied', count: 0 },
  ]));

out('synthetic', 'm7-live-damage', liveDamage('synthetic.m7-live-damage',
  `A live mid-fight weapon damage change. ${BASIS_DAMAGE} At tick 100 an overlay.apply carries the stack [m7-damage-x2-fx] (fx.CrusaderGun damage.primary x 2 = 120). The shots at 6 and 66 hit for 60 (health 380 at tick 125: 500 - 120); the shots from tick 126 on hit for 120: health 380 - 120 = 260 at 126, 140 at 186, 20 at 246, and the 4th post-change shot at tick 306 kills (20 - 120 < 0). The kill is 306 - 100 = 206 ticks after the apply (the base twin would need until tick 486). The hashes before tick 100 equal the base twin's (tests/scenario/m7Revert.test.ts).`,
  [{ tick: 100, player: 'usa', type: 'overlay.apply', stack: [X2] }],
  [
    { check: 'object', ref: 'dummy', field: 'health', is: 380, atTick: 125 },
    { check: 'object', ref: 'dummy', field: 'health', is: 260, atTick: 126 },
    { check: 'object', ref: 'dummy', field: 'health', is: 140, atTick: 186 },
    { check: 'object', ref: 'dummy', field: 'health', is: 20, atTick: 246 },
    { check: 'alive', ref: 'dummy', is: false },
    { check: 'event', type: 'overlayApplied', count: 1 },
    { check: 'interval', from: { event: 'overlayApplied' }, to: { event: 'objectDied' }, min: 206, max: 206 },
  ]));

out('synthetic', 'm7-live-revert', liveDamage('synthetic.m7-live-revert',
  `Apply, then revert in the same tick. The run of m7-live-damage-base with two commands at tick 100: overlay.apply [m7-damage-x2-fx] and overlay.apply [] (Vanilla). The live diff is empty again before the world's hash is taken, so every recorded hash equals the base twin's, byte for byte (decision M7-D4), and the Dummy keeps the base arithmetic: 140 at tick 306, 80 at 400. ${BASIS_DAMAGE}`,
  [{ tick: 100, player: 'usa', type: 'overlay.apply', stack: [X2] }, { tick: 100, player: 'usa', type: 'overlay.apply', stack: [] }],
  [
    { check: 'object', ref: 'dummy', field: 'health', is: 140, atTick: 306 },
    { check: 'object', ref: 'dummy', field: 'health', is: 80, atTick: 400 },
    { check: 'event', type: 'overlayApplied', count: 2 },
  ]));

// clone: "only this unit". The Crusader and the Comanche share fx.CrusaderGun (60 damage); at tick 100 the Crusader alone gets a clone at 120.
const CLONE = {
  schema: 'gen.overlay/1', id: 'm7-clone-fx', label: 'Only fx.Crusader hits harder', targets: { pack: 'fixture:mini', schema: '^3' },
  patches: [
    { op: 'clone', kind: 'weapons', entry: 'ov.CrusaderGun_MOD_Crusader', from: 'fx.CrusaderGun' },
    { op: 'set', kind: 'weapons', entry: 'ov.CrusaderGun_MOD_Crusader', path: 'damage.primary', value: 120 },
    { op: 'set', kind: 'objects', entry: 'fx.Crusader', path: 'weaponSets[key=].weapons[slot=primary].ref', value: 'ov.CrusaderGun_MOD_Crusader' },
  ],
};
out('synthetic', 'm7-live-clone', {
  schema: 'gen.scenario/3', id: 'synthetic.m7-live-clone',
  description: 'The clone rule, live ("only this unit"). A Crusader and a Comanche share fx.CrusaderGun (60 damage, 60 ticks between shots) and each shoots its own 500 HP Dummy 60 away. At tick 100 the stack [m7-clone-fx] clones the gun for the Crusader alone (damage 120) and points only the Crusader at it. Both fire from tick 1 (the order) and then every 60 ticks (1, 61, 121, 181, 241); a shot lands 5 ticks later (60 away at 400 per second = 13.3 per tick, rounded up), so hits land at 6, 66, 126, 186, 246. The Crusader has hit at 6 and 66 for 60, so its Dummy has 380 at tick 125, and then 260 at 126, 140 at 186 and 20 at 246 (120 a hit from the clone). The Comanche keeps the stock gun, so every one of its hits is 60: it flies, so its shots land a few ticks after the Crusader\'s (the run is read at tick 260, when all five have landed) and its Dummy has 500 - 5 x 60 = 200 there, where a single 120 hit would leave 140 or less. The shots from the clone are the Crusader\'s at 121, 181 and 241 (3); the stock gun fires the other 2 + 5 = 7 of the 10 shots.',
  ruleset: mini, seed: 7, map: flat(),
  players: players2('fx.A', 'fx.B'),
  objects: [
    { ref: 'tank', template: 'fx.Crusader', owner: 'usa', pos: [100, 400] },
    { ref: 'dummyA', template: 'fx.Dummy', owner: 'china', pos: [160, 400] },
    { ref: 'heli', template: 'fx.Comanche', owner: 'usa', pos: [100, 700] },
    { ref: 'dummyB', template: 'fx.Dummy', owner: 'china', pos: [160, 700] },
  ],
  commands: [
    { tick: 1, player: 'usa', type: 'attackObject', objects: ['tank'], target: 'dummyA' },
    { tick: 1, player: 'usa', type: 'attackObject', objects: ['heli'], target: 'dummyB' },
    { tick: 100, player: 'usa', type: 'overlay.apply', stack: [CLONE] },
  ],
  run: { maxTicks: 260 },
  hashes: { every: 30, values: [] },
  expect: [
    { check: 'object', ref: 'dummyA', field: 'health', is: 380, atTick: 125 },
    { check: 'object', ref: 'dummyA', field: 'health', is: 260, atTick: 126 },
    { check: 'object', ref: 'dummyA', field: 'health', is: 20, atTick: 246 },
    { check: 'object', ref: 'dummyA', field: 'health', is: 20, atTick: 260 },
    { check: 'object', ref: 'dummyB', field: 'health', is: 200, atTick: 260 },
    { check: 'event', type: 'weaponFired', where: { weapon: 'ov.CrusaderGun_MOD_Crusader' }, count: 3 },
    { check: 'event', type: 'weaponFired', where: { weapon: 'fx.CrusaderGun' }, count: 7 },
    { check: 'event', type: 'overlayApplied', count: 1 },
  ],
});

// ── synthetic / fixture:base: pre-compile overlays (cost, range) ──────────────────────────────────────────────────────────────────────────
const base = { pack: 'fixture:base', schema: '^3' };
const COST = {
  schema: 'gen.overlay/1', id: 'm7-cost-fx', label: 'Cheaper fx.Tank', targets: { pack: 'fixture:base', schema: '^3' },
  patches: [{ op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'cost.money', value: 300 }],
};
const costScenario = (id, description, overlays, expect) => ({
  schema: 'gen.scenario/3', id, description, ruleset: base, seed: 5, map: flat(),
  players: [{ id: 'usa', faction: 'fx.FactionUsa', enemies: ['china'], money: 1700 }, { id: 'china', faction: 'fx.FactionChina', enemies: ['usa'] }],
  objects: [
    { ref: 'wf', template: 'fx.WarFactory', owner: 'usa', pos: [300, 300] },
    { ref: 'plant', template: 'fx.PowerPlant', owner: 'usa', pos: [900, 600] },
  ],
  commands: [
    { tick: 1, player: 'usa', type: 'setRally', objects: ['wf'], to: [500, 300] },
    { tick: 1, player: 'usa', type: 'train', objects: ['wf'], template: 'fx.Tank', count: 6 },
  ],
  run: { maxTicks: 1850 },
  hashes: { every: 30, values: [] },
  ...(overlays === null ? {} : { overlays }),
  expect,
});
const COST_BASIS = 'BASIS (fixture values, typed by hand, the production arithmetic of m5-a-factory-rally): the USA has 1,700 money, a completed war factory and a power plant (production 5 against the factory\'s 1: full power); six tanks are ordered at tick 1 and each entry is paid when it is queued, so the number that queues is floor(1700 / cost) and the rest are refused cannotAfford. A tank takes 10 s = 300 frames, then the door opens for 2000 ms = 60 ticks: the first tank exists on tick 361 (productionStarted to unitProduced is 360 ticks) and each next one 361 ticks later (722, 1083, 1444, 1805).';
out('synthetic', 'm7-cost-base', costScenario('synthetic.m7-cost-base',
  `The base twin of m7-cost-overlay: fx.Tank costs 800. ${COST_BASIS} At 800 each, floor(1700 / 800) = 2 tanks queue (1,600 withdrawn, 100 left) and the order for six is refused (cannotAfford) from the third tank on; the two tanks exist on ticks 361 and 722, and there are 2 at the end of the run (tick 1850).`,
  null,
  [
    { check: 'money', player: 'usa', is: 100, atTick: 2 },
    { check: 'event', type: 'productionQueued', count: 2 },
    { check: 'event', type: 'commandRejected', where: { reason: 'cannotAfford' }, count: 1 }, // the order for six is refused once, for the 3rd tank on
    { check: 'templateCount', owner: 'usa', template: 'fx.Tank', min: 1, max: 1, atTick: 361 },
    { check: 'templateCount', owner: 'usa', template: 'fx.Tank', min: 2, max: 2, atTick: 722 },
    { check: 'templateCount', owner: 'usa', template: 'fx.Tank', min: 2, max: 2 },
    { check: 'event', type: 'unitProduced', count: 2 },
  ]));
out('synthetic', 'm7-cost-overlay', costScenario('synthetic.m7-cost-overlay',
  `An overlay lowers fx.Tank to 300 before the content is compiled (packages/sim/tests/fixtures/overlays/m7-cost-fx.json, inline here). ${COST_BASIS} At 300 each, floor(1700 / 300) = 5 tanks queue (1,500 withdrawn, 200 left) and the order is refused (cannotAfford) for the sixth tank, so 5 tanks exist by tick 1805 against the base twin's 2. Run without its overlay this file gives the base twin's hashes (tests/scenario/m7Revert.test.ts).`,
  [COST],
  [
    { check: 'money', player: 'usa', is: 200, atTick: 2 },
    { check: 'event', type: 'productionQueued', count: 5 },
    { check: 'event', type: 'commandRejected', where: { reason: 'cannotAfford' }, count: 1 }, // the 6th tank
    { check: 'templateCount', owner: 'usa', template: 'fx.Tank', min: 4, max: 4, atTick: 1804 },
    { check: 'templateCount', owner: 'usa', template: 'fx.Tank', min: 5, max: 5, atTick: 1805 },
    { check: 'templateCount', owner: 'usa', template: 'fx.Tank', min: 5, max: 5 },
    { check: 'event', type: 'unitProduced', count: 5 },
  ]));

// range: an immobile Patriot (structure) against a tank 265 away, beyond the gun's 200 and inside 230 = 200 x 1.15
const RANGE = {
  schema: 'gen.overlay/1', id: 'm7-range-patriot', label: 'Longer fx.PatriotGun', targets: { pack: 'fixture:base', schema: '^3' },
  patches: [{ op: 'mul', kind: 'weapons', entry: 'fx.PatriotGun', path: 'range', value: 1.15 }],
};
const rangeScenario = (id, description, overlays, expect) => ({
  schema: 'gen.scenario/3', id, description, ruleset: base, seed: 5, map: flat(),
  players: [{ id: 'usa', faction: 'fx.FactionUsa', enemies: ['china'] }, { id: 'china', faction: 'fx.FactionChina', enemies: ['usa'] }],
  objects: [
    { ref: 'pat', template: 'fx.Patriot', owner: 'usa', pos: [400, 400] },
    { ref: 'plant', template: 'fx.PowerPlant', owner: 'usa', pos: [300, 300] },
    { ref: 'foe', template: 'fx.Tank', owner: 'china', pos: [615, 400] },
  ],
  commands: [{ tick: 1, player: 'usa', type: 'debug.reveal', toPlayer: 'usa' }], // sight (200) is not what is tested: the whole map is revealed
  run: { maxTicks: 300 },
  hashes: { every: 30, values: [] },
  ...(overlays === null ? {} : { overlays }),
  expect,
});
const RANGE_BASIS = 'BASIS (fixture values, typed by hand, EA\'s idle mood check): the Patriot (a structure) is powered by the plant and cannot move; an idle unit picks a target by the distance between centres within its weapon\'s reach, which is range less the 2.5 undersize (AIUpdate WITHIN_ATTACK_RANGE; Weapon.cpp:461): fx.PatriotGun has range 200, so 197.5. The target tank stands 215 away: beyond 197.5, inside 230 - 2.5 = 227.5 (range x 1.15), and the shot itself is in range once chosen (the gap between the bounding circles is 215 - 35.355 - 18.028 = 161.6). The map is revealed so that sight (200) is not what is tested.';
out('synthetic', 'm7-range-base', rangeScenario('synthetic.m7-range-base',
  `The base twin of m7-range-overlay. ${RANGE_BASIS} With the stock range the target is out of reach: the Patriot never fires and the tank keeps its 400 health.`,
  null,
  [
    { check: 'event', type: 'weaponFired', count: 0 },
    { check: 'object', ref: 'foe', field: 'health', is: 400 },
  ]));
out('synthetic', 'm7-range-overlay', rangeScenario('synthetic.m7-range-overlay',
  `An overlay multiplies fx.PatriotGun range by 1.15 (200 to 230) before the content is compiled. ${RANGE_BASIS} With range 230 the target is in reach: the Patriot fires one shot per 15 ticks at 30 damage (armorPiercing against the tank's armour, 100 percent), and the 400 HP tank dies on the 14th shot (13 x 30 = 390 < 400), 14 x 15 = 210 ticks after the first, well inside the 300-tick run. Run without its overlay this file gives the base twin's hashes.`,
  [RANGE],
  [
    { check: 'event', type: 'weaponFired', where: { source: 'pat' }, count: 14 },
    { check: 'alive', ref: 'foe', is: false },
    { check: 'event', type: 'objectDied', count: 1 },
  ]));

// ── zh / the stock ruleset (zh-rules) ────────────────────────────────────────────────────────────────────────────────────────────────────────
const zhRules = { pack: 'zh-rules', schema: '^3' };
const GATE = 'content/overlays/m7-gate.json';
const zhPlayers = (extra = {}) => [{ id: 'usa', faction: 'zh.FactionAmerica', enemies: ['china'], ...extra }, { id: 'china', faction: 'zh.FactionChina', enemies: ['usa'] }];
const zhBase = (id, description, over) => ({
  schema: 'gen.scenario/3', id, description, ruleset: zhRules, seed: 5, map: flat([120, 120]), players: zhPlayers(), objects: [], commands: [], hashes: { every: 30, values: [] }, ...over,
});

// cost: the gate overlay lowers the Crusader from 900 to 675, so $2,700 buys 4 instead of 3
const ZH_COST_BASIS = 'BASIS (stock INI values, plan fact F11): zh.AmericaTankCrusader costs 900 and builds in 10 s = 300 frames; the gate overlay (content/overlays/m7-gate.json) sets its cost to 675. The USA has $2,700, a completed war factory (needs 1 power) and a power plant (produces 5): full power. Four Crusaders are ordered at tick 1 and each is paid when queued: floor(2700 / 900) = 3 queue at 900 (the 4th order is refused cannotAfford, money 0), and all 4 queue at 675 (4 x 675 = 2,700, money 0). The war factory door opens for 3250 ms = 98 ticks and a unit takes 300 + 98 + 1 = 399 ticks from one to the next (the cycle of the synthetic m5-a-factory-rally: 300 frames then the door), so the Crusaders exist on ticks 399, 798, 1197 and 1596.';
const zhCost = (id, description, overlays, expect) => zhBase(id, description, {
  players: zhPlayers({ money: 2700 }),
  objects: [
    { ref: 'wf', template: 'zh.AmericaWarFactory', owner: 'usa', pos: [400, 400] },
    { ref: 'plant', template: 'zh.AmericaPowerPlant', owner: 'usa', pos: [700, 700] },
  ],
  commands: [
    { tick: 1, player: 'usa', type: 'setRally', objects: ['wf'], to: [600, 400] },
    { tick: 1, player: 'usa', type: 'train', objects: ['wf'], template: 'zh.AmericaTankCrusader', count: 4 },
  ],
  run: { maxTicks: 1650 },
  ...(overlays === null ? {} : { overlays }),
  expect,
});
out('zh', 'm7-crusader-cost-base', zhCost('zh.m7-crusader-cost-base',
  `The base twin of m7-crusader-cost: no overlay, the Crusader costs 900. ${ZH_COST_BASIS} At 900: 3 Crusaders queue (money 0 from tick 2) and exist on ticks 399, 798 and 1197; there are 3 at the end of the run (tick 1650).`,
  null,
  [
    { check: 'money', player: 'usa', is: 0, atTick: 2 },
    { check: 'event', type: 'productionQueued', count: 3 },
    { check: 'event', type: 'commandRejected', where: { reason: 'cannotAfford' }, count: 1 },
    { check: 'templateCount', owner: 'usa', template: 'zh.AmericaTankCrusader', min: 2, max: 2, atTick: 798 },
    { check: 'templateCount', owner: 'usa', template: 'zh.AmericaTankCrusader', min: 3, max: 3 },
    { check: 'event', type: 'unitProduced', count: 3 },
  ]));
out('zh', 'm7-crusader-cost', zhCost('zh.m7-crusader-cost',
  `The gate overlay applied before the content is compiled: the Crusader costs 675. ${ZH_COST_BASIS} At 675: all 4 Crusaders queue (money 0 from tick 2) and exist on ticks 399, 798, 1197 and 1596, so there are 4 at the end of the run against the base twin's 3. Run without its overlay this file gives the base twin's hashes (tests/scenario/m7Revert.test.ts).`,
  [GATE],
  [
    { check: 'money', player: 'usa', is: 0, atTick: 2 },
    { check: 'event', type: 'productionQueued', count: 4 },
    { check: 'event', type: 'commandRejected', where: { reason: 'cannotAfford' }, count: 0 },
    { check: 'templateCount', owner: 'usa', template: 'zh.AmericaTankCrusader', min: 3, max: 3, atTick: 1595 },
    { check: 'templateCount', owner: 'usa', template: 'zh.AmericaTankCrusader', min: 4, max: 4, atTick: 1596 },
    { check: 'templateCount', owner: 'usa', template: 'zh.AmericaTankCrusader', min: 4, max: 4 },
    { check: 'event', type: 'unitProduced', count: 4 },
  ]));

// range: the gate overlay lifts the Tomahawk missile's range 350 -> 402.5
const ZH_RANGE_BASIS = 'BASIS (stock INI values, plan fact F11, EA Weapon.cpp:461 and :2159): zh.TomahawkMissileWeapon has range 350 (reach 347.5 between bounding circles after the 2.5 undersize), a 250 ms = 8 ticks pre-attack delay and one missile per clip; the gate overlay multiplies its range by 1.15 (402.5: reach 400). The Tomahawk (box 15 x 10: bounding radius 18.03) is ordered to attack a China power plant (immobile, 1500 HP; box 27 x 34: radius 43.41) 440 away between centres, a gap of 440 - 18.03 - 43.41 = 378.6: beyond 347.5, inside 400 (about 380 apart, the plan\'s case). zh.TomahawkLocomotor runs at 30 per second = 1 per tick with an acceleration of 1000 per second squared (it is at speed within 2 ticks). The map is revealed so that sight is not what is tested.';
const zhRange = (id, description, overlays, expect) => zhBase(id, description, {
  objects: [
    { ref: 'toma', template: 'zh.AmericaVehicleTomahawk', owner: 'usa', pos: [400, 400] },
    { ref: 'plant', template: 'zh.ChinaPowerPlant', owner: 'china', pos: [840, 400] },
  ],
  commands: [
    { tick: 1, player: 'usa', type: 'debug.reveal', toPlayer: 'usa' },
    { tick: 1, player: 'usa', type: 'attackObject', objects: ['toma'], target: 'plant' },
  ],
  run: { maxTicks: 60 },
  ...(overlays === null ? {} : { overlays }),
  expect,
});
out('zh', 'm7-tomahawk-range-base', zhRange('zh.m7-tomahawk-range-base',
  `The base twin of m7-tomahawk-range: stock range. ${ZH_RANGE_BASIS} At stock range the gap is 378.6 - 347.5 = 31.1 too long, so the Tomahawk first drives 31.1 units (31.1 ticks at 1 per tick plus the 2 ticks to reach speed: 33 ticks) before it can begin its wind-up, which the overlay twin starts at once. The wind-up itself (the pre-attack delay and aiming) is the same in both runs and was not derived: the overlay twin's first missile leaves on tick 43, so the base twin's leaves on tick 76 (43 + 33, tests/scenario/m7Live.test.ts reads both ticks), and nothing is fired in the 60 ticks of this run.`,
  null,
  [
    { check: 'event', type: 'weaponFired', count: 0 },
    { check: 'object', ref: 'plant', field: 'health', is: 1500 },
  ]));
out('zh', 'm7-tomahawk-range', zhRange('zh.m7-tomahawk-range',
  `The gate overlay applied before the content is compiled: Tomahawk range x 1.15. ${ZH_RANGE_BASIS} With the overlay the plant is already in reach (378.6 < 400): the Tomahawk stays where it is and fires within the first 60 ticks (its first missile leaves on tick 43), 33 ticks sooner than the base twin, which needs 0.15 x 350 = 52.5 more reach, of which 31.1 was missing, at 1 per tick plus 2 ticks to reach speed. Run without its overlay this file gives the base twin's hashes.`,
  [GATE],
  [
    { check: 'event', type: 'weaponFired', where: { source: 'toma' }, min: 1 },
    { check: 'position', ref: 'toma', near: [400, 400], within: 1 },
  ]));

// live damage on the stock ruleset: the Crusader's gun x 1.5 at tick 100
const ZH_X15 = {
  schema: 'gen.overlay/1', id: 'm7-crusader-gun-x1-5', label: 'Crusader gun x 1.5', targets: { pack: 'zh-rules', schema: '^3' },
  patches: [{ op: 'mul', kind: 'weapons', entry: 'zh.CrusaderTankGun', path: 'damage.primary', value: 1.5 }],
};
const ZH_LIVE_BASIS = 'BASIS (stock INI values, plan fact F11): zh.CrusaderTankGun deals 60 armorPiercing every 2000 ms = 60 ticks; zh.ChinaPowerPlant has 1500 HP and StructureArmor takes 100 percent of armorPiercing. The Crusader is ordered at tick 1: it fires on ticks 1, 61, 121 ... and a shell lands 5 ticks later: it explodes where it first touches the plant (the projectile collision of the follow-up to Milestone 6b; it used to fly on to the aim point and land on the 9th tick). The plant is a box with a half-length of 27 along the line, 100 away, so its near face is 73 from the tank and the shell, a sphere of radius 2, touches it 71 out; a shot of about 100 at 400 per second (13.33 a tick) has 8 path points 14.3 apart and the 5th is at 71.4. So hits land on ticks 6, 66, 126, 186 ...: 6 + 60k.';
const zhLive = (id, description, commands, expect) => zhBase(id, description, {
  objects: [
    { ref: 'tank', template: 'zh.AmericaTankCrusader', owner: 'usa', pos: [400, 400] },
    { ref: 'plant', template: 'zh.ChinaPowerPlant', owner: 'china', pos: [500, 400] },
  ],
  commands: [{ tick: 1, player: 'usa', type: 'attackObject', objects: ['tank'], target: 'plant' }, ...commands],
  run: { maxTicks: 1100 },
  expect,
});
out('zh', 'm7-live-damage-base', zhLive('zh.m7-live-damage-base',
  `The base twin of m7-live-damage. ${ZH_LIVE_BASIS} 25 hits of 60 are needed for 1500 HP, so the plant dies at hit 25, tick 6 + 24 x 60 = 1446, after the 1100-tick run: it has 1500 - 60 x 19 = 360 at the end (hits 6 ... 1086 are 19).`,
  [],
  [
    { check: 'object', ref: 'plant', field: 'health', is: 1380, atTick: 125 },
    { check: 'object', ref: 'plant', field: 'health', is: 1320, atTick: 126 },
    { check: 'object', ref: 'plant', field: 'health', is: 360, atTick: 1100 },
    { check: 'event', type: 'overlayApplied', count: 0 },
  ]));
out('zh', 'm7-live-damage', zhLive('zh.m7-live-damage',
  `A live apply on the stock ruleset: at tick 100 the stack [Crusader gun x 1.5] makes every later hit 90. ${ZH_LIVE_BASIS} The hits at 6 and 66 are 60 (health 1380 at tick 125); from tick 126 each hit is 90: 1290 at 126, 1200 at 186, 1110 at 246. 1380 / 90 = 15.33, so 16 hits of 90 are needed: the 16th lands on tick 126 + 15 x 60 = 1026 and kills (the base twin would need until tick 1446), 926 ticks after the apply. No shell is in flight at tick 100 (the shot at 61 landed at 66, the next is fired at 121).`,
  [{ tick: 100, player: 'usa', type: 'overlay.apply', stack: [ZH_X15] }],
  [
    { check: 'object', ref: 'plant', field: 'health', is: 1380, atTick: 125 },
    { check: 'object', ref: 'plant', field: 'health', is: 1290, atTick: 126 },
    { check: 'object', ref: 'plant', field: 'health', is: 1200, atTick: 186 },
    { check: 'object', ref: 'plant', field: 'health', is: 1110, atTick: 246 },
    { check: 'alive', ref: 'plant', is: false },
    { check: 'event', type: 'overlayApplied', count: 1 },
    { check: 'interval', from: { event: 'overlayApplied' }, to: { event: 'objectDied' }, min: 926, max: 926 },
  ]));
