#!/usr/bin/env node
// Writes the hand-authored Milestone 6 WP-C synthetic scenarios (packages/sim/scenarios/synthetic/m6-c-*.json) WITHOUT recorded hashes.
// Run `npm run scenario -- <file> --record` afterwards to add them. Every expected number is derived by hand from the fixture templates
// (packages/sim/tests/fixtures/skirmishC.ts) and EA's rules, in the description of each scenario; none is read back from a run.
import { writeFileSync } from 'node:fs';

const flat = { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } };
const players = [
  { id: 'usa', faction: 'fx.FactionUsa', money: 5000, enemies: ['china'] },
  { id: 'china', faction: 'fx.FactionChina', money: 0, enemies: ['usa'] },
];
const base = (id, description, over) => ({
  schema: 'gen.scenario/2', id, description, ruleset: { pack: 'fixture:skirmish', schema: '^3' }, seed: 5, map: flat, players, objects: [], commands: [], ...over,
});
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/synthetic/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);

// ---- napalm-burn ----------------------------------------------------------------------------------------------------------------------
out('m6-c-napalm-burn', base('synthetic.m6-c-napalm-burn',
  'A fire field (fx.zC6.Field: fireWeapon.periodic, 4 flame damage in a 30 radius, one shot per 500 ms = 15 ticks after an initial 300 ms = 9 ticks) burns a flammable tank 10 away '
  + '(fx.zC6.Burnable: 400 health, flame damage limit 20 within 2000 ms = 60 ticks, aflame 3000 ms = 90 ticks, 3 damage per 500 ms = 15 ticks, burned after 1000 ms = 30 ticks). '
  + 'INDEPENDENT BASIS (EA rules, not a sim run): the field shoots at ticks 9, 24, 39, 54, 69 (9 + 15k), so the tank has 388 at tick 53 (three shots), 384 at tick 54 and 380 at tick 69, where the fifth shot brings the dealt flame damage to the limit '
  + 'of 20 and sets it aflame (one aflame event). The field is killed at tick 70. The fire burns 3 every 15 ticks from tick 69: at ticks 84, 99, 114, 129, 144, 159 (six burns, 18 damage), is burned from tick 99 and goes out at tick 159 (one extinguished event), so the tank has 377 at tick 90 and 362 from tick 159 on.',
  {
    objects: [
      { ref: 'tank', template: 'fx.zC6.Burnable', owner: 'usa', pos: [410, 400] },
      { ref: 'field', template: 'fx.zC6.Field', owner: 'china', pos: [400, 400] },
    ],
    commands: [{ tick: 70, player: 'china', type: 'debug.kill', objects: ['field'] }],
    run: { maxTicks: 260 },
    expect: [
      { check: 'object', ref: 'tank', field: 'health', is: 388, atTick: 53 },
      { check: 'object', ref: 'tank', field: 'health', is: 384, atTick: 54 },
      { check: 'object', ref: 'tank', field: 'health', is: 380, atTick: 80 },
      { check: 'object', ref: 'tank', field: 'health', is: 377, atTick: 90 },
      { check: 'object', ref: 'tank', field: 'health', is: 362, atTick: 200 },
      { check: 'event', type: 'aflame', where: { id: 'tank' }, count: 1 },
      { check: 'event', type: 'extinguished', where: { id: 'tank' }, count: 1 },
      { check: 'alive', ref: 'tank' },
    ],
  }));

// ---- horde ----------------------------------------------------------------------------------------------------------------------------
const horders = (prefix, owner, n, x0, y) => Array.from({ length: n }, (_, i) => ({ ref: `${prefix}${i + 1}`, template: 'fx.zC6.Horder', owner, pos: [x0 + i * 20, y] }));
out('m6-c-horde', base('synthetic.m6-c-horde',
  'Four infantry in a row (20 apart: each has three others within the horde radius of 40, the minimum is two) fire with the horde bonus, two infantry elsewhere (one other member, no horde) do not. '
  + 'Rifle: 5 damage per 500 ms = 15 ticks; the horde bonus is rate of fire x1.5, so floor(15 / 1.5) = 10 ticks. All six are ordered to attack a 1000-health dummy 80 away at tick 1. '
  + 'INDEPENDENT BASIS: a horde member fires 5 damage every 10 ticks once its first horde update has run (within 9 ticks) and every 15 before: between 18 and 21 shots in 200 ticks, i.e. 90..105 damage each and 360..420 for the four, leaving 580..640. '
  + 'A plain pair fires every 15 ticks: 12 to 14 shots each, 60..70 damage, 120..140 for the pair, leaving 860..880. Four infantry without the bonus would do about 260, below the horde group\'s lower bound.',
  {
    objects: [
      ...horders('h', 'usa', 4, 300, 300),
      { ref: 'bagA', template: 'fx.zC6.Dummy', owner: 'china', pos: [340, 380] },
      ...horders('p', 'usa', 2, 800, 300),
      { ref: 'bagB', template: 'fx.zC6.Dummy', owner: 'china', pos: [820, 380] },
    ],
    commands: [
      { tick: 1, player: 'usa', type: 'attackObject', objects: ['h1', 'h2', 'h3', 'h4'], target: 'bagA' },
      { tick: 1, player: 'usa', type: 'attackObject', objects: ['p1', 'p2'], target: 'bagB' },
    ],
    run: { maxTicks: 200 },
    expect: [
      { check: 'object', ref: 'bagA', field: 'health', min: 580, max: 640, atTick: 200 },
      { check: 'object', ref: 'bagB', field: 'health', min: 860, max: 880, atTick: 200 },
    ],
  }));

// ---- crush ----------------------------------------------------------------------------------------------------------------------------
out('m6-c-crush', base('synthetic.m6-c-crush',
  'A China crusher tank (crusher level 2) is ordered east along y = 400 through a USA infantryman standing at (360, 400); a second, level-0 tank is ordered along y = 700 through another. '
  + 'INDEPENDENT BASIS (SquishCollide.cpp:97-122): an enemy crusher whose body reaches the infantryman (it counts as radius 1) and that is moving toward it kills it with crush damage; a crusher level of 0 never does. '
  + 'The crusher (speed 2 per tick) covers the 44 units from x = 300 to the infantryman\'s reach in about 25 ticks, so the infantryman dies (one objectDied with the crushed death, killed by the tank) well before tick 80; the level-0 tank is held back by the infantryman and the infantryman lives. '
  + 'A China infantryman standing in the first tank\'s path further on (x = 500) is its ally and survives.',
  {
    objects: [
      { ref: 'crusher', template: 'fx.zC6.Crusher', owner: 'china', pos: [300, 400] },
      { ref: 'victim', template: 'fx.zC6.Squishy', owner: 'usa', pos: [360, 400] },
      { ref: 'friend', template: 'fx.zC6.Squishy', owner: 'china', pos: [500, 400] },
      { ref: 'light', template: 'fx.zC6.Light', owner: 'china', pos: [300, 700] },
      { ref: 'spared', template: 'fx.zC6.Squishy', owner: 'usa', pos: [360, 700] },
    ],
    commands: [
      { tick: 1, player: 'china', type: 'move', objects: ['crusher'], to: [700, 400] },
      { tick: 1, player: 'china', type: 'move', objects: ['light'], to: [700, 700] },
    ],
    run: { maxTicks: 200 },
    expect: [
      { check: 'alive', ref: 'victim', is: false },
      { check: 'event', type: 'objectDied', where: { victim: 'victim', deathType: 'crushed', killer: 'crusher' }, count: 1 },
      { check: 'alive', ref: 'friend' },
      { check: 'alive', ref: 'spared' },
      { check: 'position', ref: 'crusher', near: [700, 400], within: 20, byTick: 200 },
    ],
  }));

// ---- barracks-heal --------------------------------------------------------------------------------------------------------------------
out('m6-c-barracks-heal', base('synthetic.m6-c-barracks-heal',
  'A damaged USA ranger walks into a barracks that heals over 2000 ms = 60 ticks, and leaves it at full health. The ranger (120 health) is shot once by a China tank (40 damage; the tank is killed at tick 25, before its second shot 30 ticks after the first) and so has 80. '
  + 'At tick 30 it is ordered into the barracks (fx.zC6.Barracks, capacity 4). INDEPENDENT BASIS (HealContain.cpp:62-100): while inside it regains max / 60 = 2 health per tick, so it is back at 120 within 20 ticks of going in, and it comes out through the door 60 ticks after it went in, at 120. '
  + 'It walks 60 units at about 1 per tick, so it is in at tick 150 at the latest and out again by tick 300: one contained and one released event, health 120, not contained at tick 400.',
  {
    objects: [
      { ref: 'barracks', template: 'fx.zC6.Barracks', owner: 'usa', pos: [400, 400] },
      { ref: 'ranger', template: 'fx.zC6.Squishy', owner: 'usa', pos: [470, 400] },
      { ref: 'foe', template: 'fx.Tank', owner: 'china', pos: [470, 330] },
    ],
    commands: [
      { tick: 1, player: 'china', type: 'attackObject', objects: ['foe'], target: 'ranger' },
      { tick: 25, player: 'china', type: 'debug.kill', objects: ['foe'] },
      { tick: 30, player: 'usa', type: 'enter', objects: ['ranger'], target: 'barracks' },
    ],
    run: { maxTicks: 400 },
    expect: [
      { check: 'object', ref: 'ranger', field: 'health', is: 80, atTick: 28 },
      { check: 'event', type: 'contained', where: { passenger: 'ranger' }, count: 1 },
      { check: 'event', type: 'released', where: { passenger: 'ranger' }, count: 1 },
      { check: 'object', ref: 'ranger', field: 'contained', is: 0, atTick: 400 },
      { check: 'object', ref: 'ranger', field: 'health', is: 120, atTick: 400 },
    ],
  }));

// ---- fences ---------------------------------------------------------------------------------------------------------------------------
out('m6-c-fences', base('synthetic.m6-c-fences',
  'A fence (fx.zC6.Fence, 60 long, FenceXOffset 0; a map placement is registered the same way) at (400, 400) facing east makes the cells x 40..45 of row y = 40 obstacles (AIPathfind.cpp:4007 classifyFence: points 400, 405 ... 455 on y = 401). '
  + 'A China tank at (415, 340) is ordered to (415, 470), straight through the fence. INDEPENDENT BASIS: the straight line crosses row 40 at x = 415, inside the fence, so the tank has to leave the fence\'s x range [400, 460) to get across: '
  + 'it is closest to the west end, so it passes the cell just west of the fence (39, 40), and it ends within 20 of (415, 470). Without the obstacle (mutation 24) it would drive straight and never visit cell (39, 40).',
  {
    objects: [
      { ref: 'fence', template: 'fx.zC6.Fence', owner: 'china', pos: [400, 400] },
      { ref: 'tank', template: 'fx.zC6.Light', owner: 'china', pos: [415, 340] },
    ],
    commands: [{ tick: 3, player: 'china', type: 'move', objects: ['tank'], to: [415, 470] }],
    run: { maxTicks: 400 },
    expect: [
      { check: 'pathVia', ref: 'tank', cells: [[39, 40]] },
      { check: 'position', ref: 'tank', near: [415, 470], within: 20, byTick: 400 },
    ],
  }));
