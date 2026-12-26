#!/usr/bin/env node
// Writes the hand-authored Milestone 6 WP-C scenarios on the real data (packages/sim/scenarios/zh/m6-c-*.json) WITHOUT recorded hashes.
// Run `npm run scenario -- <file> --packs <imported packs at gen.rules/3> --record` afterwards. Every expected number is derived by hand from the INI values
// quoted in each description and EA's rules, none is read back from a run.
import { writeFileSync } from 'node:fs';

const flat = { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } };
const zhBase = (id, description, over) => ({
  schema: 'gen.scenario/1', id, description, ruleset: { pack: 'zh-rules', schema: '^3' }, seed: 5, map: flat,
  players: [{ id: 'usa', faction: 'zh.FactionAmerica', enemies: ['china'] }, { id: 'china', faction: 'zh.FactionChina', enemies: ['usa'] }], objects: [], commands: [], ...over,
});
const outZh = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/zh/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);

outZh('m6-c-napalm-burn', zhBase('zh.m6-c-napalm-burn',
  'A stock fire field (zh.FireFieldSmall: SmallFireFieldWeapon, 5 flame damage in a 30 radius every 250 ms = 8 ticks, no initial delay) burns a Humvee 10 away (240 health, HumveeArmor takes 50 percent of flame, FlammableUpdate: limit 20 flame damage within 2000 ms, aflame 5000 ms = 150 ticks, 3 damage per 500 ms = 15 ticks, no burned delay). '
  + 'INDEPENDENT BASIS (Weapon.ini / Armor.ini / object INI values above, EA rules): the field shoots at ticks 1, 9, 17 ... (1 + 8k), each shot deals 2.5 after armour, so the Humvee has 237.5 at tick 8, 235 at tick 9, 222.5 at tick 56 (seven shots) and 220 at tick 57, where the eighth shot brings the dealt flame damage to 20 and sets it aflame (one aflame event). '
  + 'The field is killed at tick 60 (the next shot would be at 65). The fire deals 1.5 (3 at 50 percent) at ticks 72, 87, ... 207 (ten burns, ignition + 15k up to ignition + 150) and goes out at tick 207 (one extinguished event): 220 at tick 71, 218.5 at tick 72, 205 from tick 207 on.',
  {
    objects: [
      { ref: 'humvee', template: 'zh.AmericaVehicleHumvee', owner: 'usa', pos: [410, 400] },
      { ref: 'field', template: 'zh.FireFieldSmall', owner: 'china', pos: [400, 400] },
    ],
    commands: [{ tick: 60, player: 'china', type: 'debug.kill', objects: ['field'] }],
    run: { maxTicks: 300 },
    expect: [
      { check: 'object', ref: 'humvee', field: 'health', is: 237.5, atTick: 8 },
      { check: 'object', ref: 'humvee', field: 'health', is: 235, atTick: 9 },
      { check: 'object', ref: 'humvee', field: 'health', is: 222.5, atTick: 56 },
      { check: 'object', ref: 'humvee', field: 'health', is: 220, atTick: 57 },
      { check: 'object', ref: 'humvee', field: 'health', is: 220, atTick: 71 },
      { check: 'object', ref: 'humvee', field: 'health', is: 218.5, atTick: 72 },
      { check: 'object', ref: 'humvee', field: 'health', is: 205, atTick: 250 },
      { check: 'event', type: 'aflame', where: { id: 'humvee' }, count: 1 },
      { check: 'event', type: 'extinguished', where: { id: 'humvee' }, count: 1 },
    ],
  }));

outZh('m6-c-crush', zhBase('zh.m6-c-crush',
  'A China Battlemaster (CrusherLevel 2) is ordered east along y = 400 through a USA Ranger (SquishCollide) standing at (360, 400) and then on to (700, 400); a China Red Guard stands beside its path at (500, 470). '
  + 'INDEPENDENT BASIS (SquishCollide.cpp:97-129): an enemy crusher whose body reaches the Ranger (radius 1) and that moves toward it kills it with crush damage and the crushed death; an ally is spared.',
  {
    objects: [
      { ref: 'tank', template: 'zh.ChinaTankBattleMaster', owner: 'china', pos: [300, 400] },
      { ref: 'victim', template: 'zh.AmericaInfantryRanger', owner: 'usa', pos: [360, 400] },
      { ref: 'friend', template: 'zh.ChinaInfantryRedguard', owner: 'china', pos: [500, 470] },
    ],
    commands: [{ tick: 1, player: 'china', type: 'move', objects: ['tank'], to: [700, 400] }],
    run: { maxTicks: 700 },
    expect: [
      { check: 'alive', ref: 'victim', is: false },
      { check: 'event', type: 'objectDied', where: { victim: 'victim', deathType: 'crushed', killer: 'tank' }, count: 1 },
      { check: 'alive', ref: 'friend' },
      { check: 'position', ref: 'tank', near: [700, 400], within: 30, byTick: 700 },
    ],
  }));

outZh('m6-c-barracks-heal', zhBase('zh.m6-c-barracks-heal',
  'A USA Ranger (180 health, HumanArmor takes 150 percent of flame) stands in a stock fire field for two shots (ticks 1 and 9: 5 x 1.5 = 7.5 each), so it has 165 once the field is killed at tick 12. At tick 14 it is ordered into the stock barracks (HealContain, TimeForFullHeal 2000 ms = 60 ticks). '
  + 'INDEPENDENT BASIS (HealContain.cpp:62-100): inside it regains max / 60 = 3 per tick, so it is back at 180 within 5 ticks of going in and comes out 60 ticks after it went in: one contained and one released event, health 180 and not contained at tick 500.',
  {
    objects: [
      { ref: 'barracks', template: 'zh.AmericaBarracks', owner: 'usa', pos: [400, 400] },
      { ref: 'ranger', template: 'zh.AmericaInfantryRanger', owner: 'usa', pos: [520, 400] },
      { ref: 'field', template: 'zh.FireFieldSmall', owner: 'china', pos: [520, 400] },
    ],
    commands: [
      { tick: 12, player: 'china', type: 'debug.kill', objects: ['field'] },
      { tick: 14, player: 'usa', type: 'enter', objects: ['ranger'], target: 'barracks' },
    ],
    run: { maxTicks: 500 },
    expect: [
      { check: 'object', ref: 'ranger', field: 'health', is: 165, atTick: 13 },
      { check: 'event', type: 'contained', where: { passenger: 'ranger' }, count: 1 },
      { check: 'event', type: 'released', where: { passenger: 'ranger' }, count: 1 },
      { check: 'object', ref: 'ranger', field: 'contained', is: 0, atTick: 500 },
      { check: 'object', ref: 'ranger', field: 'health', is: 180, atTick: 500 },
    ],
  }));

outZh('m6-c-fences', zhBase('zh.m6-c-fences',
  'A stock brick wall (zh.BrickWall01: FenceWidth 30, FenceXOffset 0, 2 thick) at (400, 400) makes the cells x 40..42 of row y = 40 obstacles (points 400, 405 ... 425 on y = 401). '
  + 'A China Battlemaster at (405, 340) is ordered to (405, 470), straight through it. INDEPENDENT BASIS (AIPathfind.cpp:4007 classifyFence): the straight line crosses the row at x = 405, inside the fence, so the tank has to pass west of cell 40, i.e. through cell (39, 40), the first free cell of the row there, and arrives within 30 of (405, 470).',
  {
    objects: [
      { ref: 'wall', template: 'zh.BrickWall01', owner: 'china', pos: [400, 400] },
      { ref: 'tank', template: 'zh.ChinaTankBattleMaster', owner: 'china', pos: [405, 340] },
    ],
    commands: [{ tick: 3, player: 'china', type: 'move', objects: ['tank'], to: [405, 470] }],
    run: { maxTicks: 500 },
    expect: [
      { check: 'pathVia', ref: 'tank', cells: [[39, 40]] },
      { check: 'position', ref: 'tank', near: [405, 470], within: 30, byTick: 500 },
    ],
  }));

const reds = (prefix, n, x0, y) => Array.from({ length: n }, (_, i) => ({ ref: `${prefix}${i + 1}`, template: 'zh.ChinaInfantryRedguard', owner: 'china', pos: [x0 + i * 16, y] }));
outZh('m6-c-horde', zhBase('zh.m6-c-horde',
  'Five Red Guards in a row 16 apart (HordeUpdate: Count 5, Radius 30, KindOf INFANTRY, RubOffRadius 60; the middle one has the four others within reach, the rest are pulled in by it) fire with the horde bonus (GameData HORDE rate of fire 150 percent), three Red Guards elsewhere (at most two others, no horde) do not. '
  + 'RedguardMachineGun: 15 smallArms damage per 1000 ms = 30 ticks, 7.5 on a power plant (StructureArmor takes 50 percent of smallArms, 800 health); with the bonus the delay is floor(30 / 1.5) = 20 ticks. All eight are ordered to attack a USA power plant 80 away at tick 1. '
  + 'INDEPENDENT BASIS: the first horde update comes within 30 ticks, so a horde member fires between 14 and 16 shots in 300 ticks (the first at tick 2 or 3, then every 30 until the bonus, then every 20), 105..120 damage each and 525..600 for five, leaving 200..275. A plain Red Guard fires 9 or 10 times (every 30 ticks from tick 3), 67.5..75 each and 202.5..225 for three, leaving 575..597.5.',
  {
    objects: [
      ...reds('h', 5, 300, 300),
      { ref: 'plantA', template: 'zh.AmericaPowerPlant', owner: 'usa', pos: [340, 380] },
      ...reds('p', 3, 800, 300),
      { ref: 'plantB', template: 'zh.AmericaPowerPlant', owner: 'usa', pos: [820, 380] },
    ],
    commands: [
      { tick: 1, player: 'china', type: 'attackObject', objects: ['h1', 'h2', 'h3', 'h4', 'h5'], target: 'plantA' },
      { tick: 1, player: 'china', type: 'attackObject', objects: ['p1', 'p2', 'p3'], target: 'plantB' },
    ],
    run: { maxTicks: 300 },
    expect: [
      { check: 'object', ref: 'plantA', field: 'health', min: 200, max: 275, atTick: 300 },
      { check: 'object', ref: 'plantB', field: 'health', min: 575, max: 597.5, atTick: 300 },
    ],
  }));
