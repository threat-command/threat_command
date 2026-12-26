#!/usr/bin/env node
// Writes the GLA milestone WP-C synthetic mechanism scenarios (packages/sim/scenarios/synthetic/gla-c-*.json) on `fixture:glaC` WITHOUT recorded hashes. Run
// `npm run scenario -- packages/sim/scenarios/synthetic/gla-c-*.json --record` afterwards to add them. Every expectation is typed by hand from a stated BASIS (the fixture's literal
// values, which are the stock INI numbers, and EA's rules), never read from a run. The real-data twins (`zh/gla-c-*`) are written by `scripts/make-gla-zh-scenarios.mjs` for integration.
import { readFileSync, writeFileSync } from 'node:fs';

const players = [
  { id: 'gla', faction: 'fxg.FactionGla', money: 5000, enemies: ['usa', 'china'] },
  { id: 'usa', faction: 'fx.FactionUsa', money: 5000, enemies: ['gla', 'china'] },
  { id: 'china', faction: 'fx.FactionChina', money: 5000, enemies: ['gla', 'usa'] },
  { id: 'civ', faction: 'fx.FactionUsa', money: 0 },
];
const base = (id, description, over) => ({
  schema: 'gen.scenario/5', id: `synthetic.${id}`, description,
  ruleset: { pack: 'fixture:glaC', schema: '^5' }, seed: 11,
  map: { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } },
  players, objects: [], commands: [], run: { maxTicks: 300 }, ...over,
});
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/synthetic/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
const o = (ref, template, owner, x, y) => ({ ref, template, owner, pos: [x, y] });
const sabotage = (tick, who, target) => ({ tick, player: 'gla', type: 'enterAndCollide', objects: [who], target, kind: 'sabotage' });

// ── disguise ──────────────────────────────────────────────────────────────────────────────────────────────────────
out('gla-c-disguise', base('gla-c-disguise',
  'A Bomb Truck disguises as a Crusader (docs/components/stealth.md "Disguise"; EA StealthUpdate.cpp:939-1121). BASIS: the order is given at tick 3; DisguiseTransitionTime 2,000 ms = 60 ticks, the model changes at its halfway point '
  + '(30 updates), so the enemy viewer perceives truckA as a USA fxgc.Crusader from about tick 34 (the check at tick 20 sees the truck, those at 60 and 130 the copy) and the owner (gla) always sees the truck. '
  + 'truckA stands next to a USA tank that has nothing else to shoot: it takes the truck for a friend (the disguise is of a USA player) and fires no shot in 140 ticks. truckB stands 40 from a USA scanner (range 100, '
  + 'rate 15 ticks): a scan before the halfway point does nothing (EA drops only a disguise whose model has changed), one after it reveals the truck: one `undisguised` event with reason detected, the template goes at '
  + 'once, the model 15 ticks later (RevealTransitionTime 1,000 ms = 30), so by tick 130 the viewer perceives the truck again.',
  {
    objects: [
      o('truckA', 'fxgc.BombTruck', 'gla', 300, 300), o('far', 'fxgc.Crusader', 'usa', 900, 900), o('usatank', 'fxgc.Crusader', 'usa', 360, 300),
      o('truckB', 'fxgc.BombTruck', 'gla', 300, 700), o('scanner', 'fxgc.Scanner', 'usa', 340, 700),
    ],
    commands: [
      { tick: 3, player: 'gla', type: 'specialPower', objects: ['truckA'], power: 'fxgc.PowerDisguise', target: 'far' },
      { tick: 3, player: 'gla', type: 'specialPower', objects: ['truckB'], power: 'fxgc.PowerDisguise', target: 'far' },
    ],
    run: { maxTicks: 140 },
    expect: [
      { check: 'disguise', viewer: 'usa', ref: 'truckA', as: null, atTick: 20 },
      { check: 'disguise', viewer: 'usa', ref: 'truckA', as: 'fxgc.Crusader', atTick: 60 },
      { check: 'disguise', viewer: 'usa', ref: 'truckA', as: 'fxgc.Crusader', atTick: 130 },
      { check: 'disguise', viewer: 'china', ref: 'truckA', as: 'fxgc.Crusader', atTick: 130 },
      { check: 'disguise', viewer: 'gla', ref: 'truckA', as: null, atTick: 60 },
      { check: 'event', type: 'weaponFired', where: { source: 'usatank' }, max: 0 },
      { check: 'disguise', viewer: 'usa', ref: 'truckB', as: null, atTick: 130 },
      { check: 'event', type: 'undisguised', where: { id: 'truckB', reason: 'detected' }, count: 1 },
      { check: 'event', type: 'disguised', count: 2 },
    ],
  }));

// ── booby trap ───────────────────────────────────────────────────────────────────────────────────────────────────
out('gla-c-booby-trap', base('gla-c-booby-trap',
  'A Rebel traps a civilian building and an enemy Ranger entering it sets the trap off (docs/components/booby-trap.md; EA Object.cpp:932-975, OpenContain.cpp:289). BASIS: the Rebel (gla) walks to the hut and plants the '
  + 'sticky bomb at tick ~2 plus the walk; the Ranger (usa, 120 health) is ordered in at tick 200. The trap is a geometry blast: 100 inside the hut\'s radius + 10, 40 out to radius + 30 (the hut is a 25 x 25 box, radius '
  + '35.36); the Ranger touches the hut at its edge, so it takes at least 40 and is left with 90 or less. One boobyTrapDetonated event, victim the Ranger. The Rebel\'s own side would not have set it off.',
  {
    objects: [o('hut', 'fxgc.Hut', 'civ', 600, 600), o('rebel', 'fxgc.Rebel', 'gla', 520, 600), o('ranger', 'fx.Ranger', 'usa', 540, 700)],
    commands: [
      { tick: 3, player: 'gla', type: 'specialPower', objects: ['rebel'], power: 'fxgc.PowerBoobyTrap', target: 'hut' },
      { tick: 200, player: 'usa', type: 'enter', objects: ['ranger'], target: 'hut' },
    ],
    run: { maxTicks: 420 },
    expect: [
      { check: 'event', type: 'boobyTrapDetonated', where: { target: 'hut', victim: 'ranger' }, count: 1 },
      { check: 'health', ref: 'ranger', min: 1, max: 90 },
    ],
  }));

// ── hijack ──────────────────────────────────────────────────────────────────────────────────────────────────────────
out('gla-c-hijack', base('gla-c-hijack',
  'A Hijacker takes an enemy vehicle and is put back on the ground alive when it dies (docs/components/hijack.md; EA ConvertToHijackedVehicleCrateCollide.cpp, HijackerUpdate.cpp). BASIS: the Hijacker (gla) walks 100 to the '
  + 'USA jeep (a vehicle with an eject-pilot die module); on contact (within 150 ticks at 30 units a second) the jeep is gla\'s (one hijacked event) and the Hijacker is hidden inside but alive. At tick 300 the jeep is '
  + 'killed: the Hijacker is alive again, within 20 of where the jeep stood. A USA tank, which cannot eject a pilot, is taken by the second Hijacker, who is used up (the vehicle is gla\'s, the Hijacker dead).',
  {
    objects: [
      o('hij', 'fxgc.Hijacker', 'gla', 100, 100), o('jeep', 'fxgc.Jeep', 'usa', 200, 100),
      o('hij2', 'fxgc.Hijacker', 'gla', 100, 500), o('tank', 'fx.Tank', 'usa', 200, 500),
    ],
    commands: [
      { tick: 3, player: 'gla', type: 'enterAndCollide', objects: ['hij'], target: 'jeep', kind: 'hijack' },
      { tick: 3, player: 'gla', type: 'enterAndCollide', objects: ['hij2'], target: 'tank', kind: 'hijack' },
      { tick: 300, player: 'gla', type: 'debug.kill', objects: ['jeep'] },
    ],
    run: { maxTicks: 340 },
    expect: [
      { check: 'owner', ref: 'jeep', is: 'gla', atTick: 250 },
      { check: 'owner', ref: 'tank', is: 'gla' },
      { check: 'event', type: 'hijacked', count: 2 },
      { check: 'alive', ref: 'hij', is: true },
      { check: 'alive', ref: 'hij2', is: false },
      { check: 'position', ref: 'hij', near: [250, 100], within: 120 },
    ],
  }));

// ── car bomb ────────────────────────────────────────────────────────────────────────────────────────────────────
out('gla-c-car-bomb', base('gla-c-car-bomb',
  'A Terrorist turns a civilian car into a car bomb (docs/components/car-bomb.md; EA ConvertToCarBombCrateCollide.cpp). BASIS: the Terrorist (gla) walks 100 to the civilian car (a neutral vehicle with a car-bomb weapon '
  + 'set) and on contact (within 150 ticks) the car is gla\'s with the weapon-set flag carBomb on; the Terrorist is gone (one carBombMade event). The second car belongs to USA, an enemy: the button takes neutral and '
  + 'allied targets only, so a second Terrorist ordered at it is refused and the car stays USA\'s.',
  {
    objects: [o('t', 'fxgc.Terrorist', 'gla', 100, 100), o('car', 'fxgc.Car', 'civ', 200, 100), o('t2', 'fxgc.Terrorist', 'gla', 100, 500), o('enemycar', 'fxgc.Car', 'usa', 200, 500)],
    commands: [
      { tick: 3, player: 'gla', type: 'enterAndCollide', objects: ['t'], target: 'car', kind: 'carBomb' },
      { tick: 3, player: 'gla', type: 'enterAndCollide', objects: ['t2'], target: 'enemycar', kind: 'carBomb' },
    ],
    run: { maxTicks: 250 },
    expect: [
      { check: 'owner', ref: 'car', is: 'gla', atTick: 200 },
      { check: 'setFlag', ref: 'car', set: 'weapon', flag: 'carBomb', is: true },
      { check: 'event', type: 'carBombMade', count: 1 },
      { check: 'alive', ref: 't', is: false },
      { check: 'owner', ref: 'enemycar', is: 'usa' },
      { check: 'alive', ref: 't2', is: true },
      { check: 'event', type: 'commandRejected', count: 1 },
    ],
  }));

// ── sabotage ────────────────────────────────────────────────────────────────────────────────────────────────────────
out('gla-c-sabotage-power', base('gla-c-sabotage-power',
  'A Saboteur takes the enemy\'s power away (docs/components/sabotage.md, docs/components/power-sabotage.md; EA SabotagePowerPlantCrateCollide.cpp, Energy.cpp:87). BASIS: the Saboteur walks 90 to the USA power plant and '
  + 'is used up on contact (T, within 150 ticks of the order at tick 3); USA is browned out for SabotagePowerDuration 30,000 ms = 900 ticks from T, so it is out of power at tick 300 and tick 900 and has it again at '
  + 'tick 1250 (T + 900 <= 1100). The radio (consumes 2) is disabled for the same span.',
  {
    objects: [o('sab', 'fxgc.Saboteur', 'gla', 510, 600), o('plant', 'fxgc.Plant', 'usa', 600, 600), o('radio', 'fxg.Radio', 'usa', 700, 600)],
    commands: [sabotage(3, 'sab', 'plant')],
    run: { maxTicks: 1300 },
    expect: [
      { check: 'player', player: 'usa', field: 'brownOut', is: false, atTick: 2 },
      { check: 'player', player: 'usa', field: 'brownOut', is: true, atTick: 300 },
      { check: 'player', player: 'usa', field: 'brownOut', is: true, atTick: 900 },
      { check: 'player', player: 'usa', field: 'brownOut', is: false, atTick: 1250 },
      { check: 'object', ref: 'radio', field: 'disabled', is: true, atTick: 300 },
      { check: 'object', ref: 'radio', field: 'disabled', is: false, atTick: 1250 },
      { check: 'event', type: 'sabotaged', where: { building: 'powerPlant' }, count: 1 },
      { check: 'alive', ref: 'sab', is: false },
    ],
  }));
out('gla-c-sabotage-supply', base('gla-c-sabotage-supply',
  'A Saboteur robs the enemy\'s supply centre (EA SabotageSupplyCenterCrateCollide.cpp). BASIS: StealCashAmount is 1,000; USA has 5,000 and GLA 5,000; after the contact gla has 6,000 and usa 4,000 and china is untouched '
  + '(mutation 20: the cash comes from the building\'s owner, not from somebody else).',
  {
    objects: [o('sab', 'fxgc.Saboteur', 'gla', 510, 600), o('depot', 'fxgc.Depot', 'usa', 600, 600)],
    commands: [sabotage(3, 'sab', 'depot')],
    run: { maxTicks: 300 },
    expect: [
      { check: 'money', player: 'gla', is: 6000, atTick: 280 },
      { check: 'money', player: 'usa', is: 4000, atTick: 280 },
      { check: 'money', player: 'china', is: 5000, atTick: 280 },
      { check: 'event', type: 'sabotaged', where: { building: 'supplyCenter' }, count: 1 },
    ],
  }));
out('gla-c-sabotage-factory', base('gla-c-sabotage-factory',
  'A Saboteur stops an enemy barracks (EA SabotageMilitaryFactoryCrateCollide.cpp). BASIS: USA queues a Ranger (5 s = 150 ticks) at tick 3; the Saboteur is on it at T (T >= 50, 90 units at 30 a second); the barracks is '
  + 'disabled for SabotageDuration 30,000 ms = 900 ticks, so its queue does not move until T + 900 >= 950: no Ranger exists at tick 950 (at most 150 - 50 ticks are left to build, none can be spent before 950 - T... the '
  + 'pause holds them all), the disabled flag is on at tick 500 and off at tick 1300, and exactly one Ranger has been produced by the end (T + 900 + at most 100 <= 1250).',
  {
    objects: [o('sab', 'fxgc.Saboteur', 'gla', 510, 600), o('rax', 'fxgc.Barracks', 'usa', 600, 600)],
    commands: [{ tick: 3, player: 'usa', type: 'train', objects: ['rax'], template: 'fx.Ranger' }, sabotage(3, 'sab', 'rax')],
    run: { maxTicks: 1500 },
    expect: [
      { check: 'object', ref: 'rax', field: 'disabled', is: true, atTick: 500 },
      { check: 'templateCount', owner: 'usa', template: 'fx.Ranger', min: 0, max: 0, atTick: 950 },
      { check: 'object', ref: 'rax', field: 'disabled', is: false, atTick: 1300 },
      { check: 'templateCount', owner: 'usa', template: 'fx.Ranger', min: 1, max: 1, atTick: 1500 },
      { check: 'event', type: 'sabotaged', where: { building: 'militaryFactory' }, count: 1 },
    ],
  }));
out('gla-c-sabotage-internet', base('gla-c-sabotage-internet',
  'A Saboteur shuts an Internet Center (EA SabotageInternetCenterCrateCollide.cpp). BASIS: SabotageDuration 15,000 ms = 450 ticks; the contact T is within 150 ticks of the order at tick 3, so the centre is disabled at '
  + 'tick 300 and enabled again at tick 800 (T + 450 <= 600).',
  {
    objects: [o('sab', 'fxgc.Saboteur', 'gla', 510, 600), o('net', 'fxgc.Net', 'usa', 600, 600)],
    commands: [sabotage(3, 'sab', 'net')],
    run: { maxTicks: 850 },
    expect: [
      { check: 'object', ref: 'net', field: 'disabled', is: false, atTick: 2 },
      { check: 'object', ref: 'net', field: 'disabled', is: true, atTick: 300 },
      { check: 'object', ref: 'net', field: 'disabled', is: false, atTick: 800 },
      { check: 'event', type: 'sabotaged', where: { building: 'internetCenter' }, count: 1 },
    ],
  }));
out('gla-c-sabotage-command-center', base('gla-c-sabotage-command-center',
  'A Saboteur resets a command centre\'s powers (EA SabotageCommandCenterCrateCollide.cpp: every special power module `startPowerRecharge`). BASIS: the power reloads in 3,000 ms = 90 ticks; the centre is built at tick 0 '
  + 'so the power is ready at tick 90 (specialPowerReady #1); the Saboteur starts 300 away and arrives at T = 300 > 90, so it takes the power away and the reload runs again: ready at T + 90 (specialPowerReady #2), both '
  + 'before the run ends at 600.',
  {
    objects: [o('hq', 'fxgc.Hq', 'usa', 600, 600), o('sab', 'fxgc.Saboteur', 'gla', 210, 600)],
    commands: [sabotage(3, 'sab', 'hq')],
    run: { maxTicks: 650 },
    expect: [
      { check: 'event', type: 'specialPowerReady', where: { power: 'fxgc.PowerHq' }, count: 2 },
      { check: 'event', type: 'sabotaged', where: { building: 'commandCenter' }, count: 1 },
    ],
  }));
out('gla-c-sabotage-superweapon', base('gla-c-sabotage-superweapon',
  'A Saboteur resets a superweapon (EA SabotageSuperweaponCrateCollide.cpp). BASIS: the power reloads in 4,500 ms = 135 ticks: ready at tick 135 (#1); the Saboteur starts 400 away and arrives after 135 (T = 400), the '
  + 'reload runs again and the power is ready at T + 135 = 535 (#2), before the run ends at 700.',
  {
    objects: [o('silo', 'fxgc.Silo', 'usa', 700, 600), o('sab', 'fxgc.Saboteur', 'gla', 290, 600)],
    commands: [sabotage(3, 'sab', 'silo')],
    run: { maxTicks: 700 },
    expect: [
      { check: 'event', type: 'specialPowerReady', where: { power: 'fxgc.PowerSilo' }, count: 2 },
      { check: 'event', type: 'sabotaged', where: { building: 'superweapon' }, count: 1 },
    ],
  }));
out('gla-c-sabotage-fake', base('gla-c-sabotage-fake',
  'A Saboteur blows up a fake building (EA SabotageFakeBuildingCrateCollide.cpp: its full health in unresistable damage, death type detonated). BASIS: the fake has 400 health; the contact is within 150 ticks; it is dead '
  + 'by tick 250 and the Saboteur is used up.',
  {
    objects: [o('sab', 'fxgc.Saboteur', 'gla', 510, 600), o('fake', 'fxgc.Fake', 'usa', 600, 600), o('wall', 'fxgc.Wall', 'usa', 600, 900)],
    commands: [sabotage(3, 'sab', 'fake')],
    run: { maxTicks: 250 },
    expect: [
      { check: 'alive', ref: 'fake', is: false },
      { check: 'alive', ref: 'wall', is: true },
      { check: 'alive', ref: 'sab', is: false },
      { check: 'event', type: 'sabotaged', where: { building: 'fakeBuilding' }, count: 1 },
    ],
  }));

// ── the skirmish AI (fixture:glaC plan, tests/fixtures/glaCPlan.ts) ───────────────────────────────────────────────────────────────────────────────────
// the same 120 x 120-cell skirmish map the Milestone 6 synthetic AI scenarios use (start waypoints, approach paths, areas)
const SKIRMISH_MAP = JSON.parse(readFileSync(new URL('../packages/sim/scenarios/synthetic/m6-ai-usa-china-normal.json', import.meta.url), 'utf8')).map;
const aiBase = (id, description, over) => ({
  schema: 'gen.scenario/5', id: `synthetic.${id}`, description,
  ruleset: { pack: 'fixture:glaC', schema: '^5' }, seed: 51, map: SKIRMISH_MAP,
  players: [
    { id: 'gla', faction: 'fxgc.AiGla', money: 10000, enemies: ['usa'], ai: { difficulty: 'normal' } },
    { id: 'usa', faction: 'fx.FactionUsa', money: 0 },
    { id: 'civ', faction: 'fx.FactionUsa', money: 0 },
  ],
  objects: [], commands: [], run: { maxTicks: 3000 }, ...over,
});
const glaBase = [
  o('gcc', 'fx.CommandCenter', 'gla', 150, 150), o('gd1', 'fx.Dozer', 'gla', 200, 200), o('gd2', 'fx.Dozer', 'gla', 212, 200),
  o('r1', 'fxgc.Stalker', 'gla', 230, 230), o('r2', 'fxgc.Stalker', 'gla', 240, 230), o('hq', 'fxgc.Hq', 'gla', 300, 150), o('ucc', 'fx.CommandCenter', 'usa', 1050, 1050),
];
out('gla-ai-kinds', aiBase('gla-ai-kinds',
  'The nine script kinds of the GLA lists on the fixture plan `fxgc.AiGla` (docs/components/skirmish-ai.md "GLA"), one script per kind with a pinned outcome. BASIS: the AI builds a power plant and a barracks, then queues '
  + 'teamTunnel (two Stalkers, recruited from the two pre-placed ones) once a barracks stands. At tick 1500 the player fires the Hq\'s power (specialPowerConstruct): `playerTriggeredSpecialPower` is true once '
  + '(counter _FIRED = 1) and `teamIncreasePriority` runs; the start object it makes lives 3 s = 90 ticks, its death is the power completing, `playerCompletedSpecialPower` raises _TUNNEL_READY and the Guard script '
  + 'orders teamGuardInTunnelNetwork (flag _GUARDING; the AI has no tunnel, so the order stands and nothing else happens). At tick 1800 both Stalkers are ordered into CombatZone (400..800); the team crosses the line '
  + 'together: `teamEnteredAreaEntirely` is true for the tick they cross and the next (counter _ENTERED, once) and draws a random timer from the controller\'s stream (_TA, 300..400 ticks); `teamSomeHaveObjectStatus` (stealthed: a Stalker that stands still hides, delay 1 ms) is true from the first look (_STEALTHY >= 1, _TB). When _TA runs out (at most 400 ticks later, the team is at its place by then) the Nearest script asks for a power plant next to the team: the team stands on both sides of the civilian wall, '
  + 'so its middle is inside the wall, the place is illegal and a legal spot near by is found (a priority build: aiBuildChosen for fx.PowerPlant twice in all). No component reports unsupported.',
  {
    objects: [...glaBase, o('wall', 'fxgc.Wall', 'civ', 600, 600)],
    commands: [
      { tick: 1500, player: 'gla', type: 'specialPowerConstruct', objects: ['hq'], power: 'fxgc.PowerHq', pos: [350, 250], yawDeg: 0 },
      { tick: 1800, player: 'gla', type: 'move', objects: ['r1'], to: [570, 600] },
      { tick: 1800, player: 'gla', type: 'move', objects: ['r2'], to: [630, 600] },
    ],
    run: { maxTicks: 3600 },
    expect: [
      { check: 'aiEvent', player: 'gla', type: 'aiCounter', where: { name: '_FIRED', value: 1 }, nth: 1, minTick: 1500, maxTick: 1520 },
      { check: 'aiEvent', player: 'gla', type: 'aiFlag', where: { name: '_TUNNEL_READY', value: true }, nth: 1, minTick: 1590, maxTick: 1640 },
      { check: 'aiEvent', player: 'gla', type: 'aiFlag', where: { name: '_GUARDING', value: true }, nth: 1, minTick: 1590, maxTick: 1645 },
      { check: 'aiEvent', player: 'gla', type: 'aiCounter', where: { name: '_ENTERED' }, nth: 1, minTick: 1800, maxTick: 3600 },
      { check: 'aiEvent', player: 'gla', type: 'aiCounter', where: { name: '_STEALTHY' }, nth: 1, minTick: 1, maxTick: 3600 },
      { check: 'aiEvent', player: 'gla', type: 'aiBuildChosen', where: { template: 'fx.PowerPlant' }, nth: 2, minTick: 1800, maxTick: 3600 },
      { check: 'event', type: 'specialPowerCompleted', where: { player: 1 }, count: 1 },
      { check: 'event', type: 'aiUnsupported', count: 0 },
    ],
  }));

out('gla-ai-tunnel-guard', aiBase('gla-ai-tunnel-guard',
  'A GLA team guards its tunnel network from inside (`teamGuardInTunnelNetwork`, EA AITNGuard.cpp; docs/components/skirmish-ai.md "GLA"). BASIS: as gla-ai-kinds the AI forms teamTunnel (two Stalkers) and the player\'s power at '
  + 'tick 1500 completes at ~1590, which orders the guard. Two tunnels of the player stand at (400,300) and (450,300): the Stalkers (AITNGuardReturnState) walk into the nearest and are both inside the network '
  + '(contained x2). At tick 2400 a USA Ranger is sent to (460,330), 30 from a tunnel and well inside the guard range (vision 150 x 1.1): within a scan period (guardEnemyScanTicks) the members inside come out '
  + '(released >= 2) and attack it; Stalkers have the Ranger gun, a Ranger has 120 health, so it is dead before tick 3600; then the team goes back in (contained x4 in all).',
  {
    objects: [...glaBase, o('tA', 'fxg.TunnelA', 'gla', 400, 300), o('tB', 'fxg.TunnelB', 'gla', 450, 300), o('enemy', 'fx.Ranger', 'usa', 900, 300)],
    commands: [
      { tick: 1500, player: 'gla', type: 'specialPowerConstruct', objects: ['hq'], power: 'fxgc.PowerHq', pos: [350, 250], yawDeg: 0 },
      { tick: 2400, player: 'usa', type: 'move', objects: ['enemy'], to: [460, 330] },
    ],
    run: { maxTicks: 4200 },
    expect: [
      { check: 'aiEvent', player: 'gla', type: 'aiFlag', where: { name: '_GUARDING', value: true }, nth: 1, minTick: 1590, maxTick: 1645 },
      { check: 'contained', ref: 'r1', in: 'tunnels', atTick: 2300 },
      { check: 'contained', ref: 'r2', in: 'tunnels', atTick: 2300 },
      { check: 'alive', ref: 'enemy', is: false },
      { check: 'event', type: 'released', min: 2 },
      { check: 'contained', ref: 'r1', in: 'tunnels', atTick: 4200 },
      { check: 'contained', ref: 'r2', in: 'tunnels', atTick: 4200 },
      { check: 'event', type: 'aiUnsupported', count: 0 },
    ],
  }));

out('gla-ai-disguise', aiBase('gla-ai-disguise',
  'The AI disguises its Bomb Truck on the nearest enemy vehicle of a type (`teamAllUseCommandButtonOnNearestObjectType` with `Command_DisguiseAsVehicle`, then `teamHunt`; EA StealthUpdate.cpp:939). BASIS: the faction '
  + 'fxgc.AiGlaTrucks builds a power plant and a barracks, forms teamTrucks around the pre-placed Bomb Truck, and its Disguise script (every 3 s) presses the disguise button at the nearest USA fxgc.Crusader (the one '
  + 'at (700,700), nearer than the one at (1000,1000) from the base at (150,150)): the truck is disguised (one `disguised` event, as fxgc.Crusader of USA, 60 ticks of transition, halfway 30). It then hunts; within '
  + 'RevealDistanceFromTarget 100 of its victim it gives itself away: one `undisguised` event with reason nearTarget. The AI reports no unsupported kind and no command is refused.',
  {
    players: [
      { id: 'gla', faction: 'fxgc.AiGlaTrucks', money: 10000, enemies: ['usa'], ai: { difficulty: 'normal' } },
      { id: 'usa', faction: 'fx.FactionUsa', money: 0 },
      { id: 'civ', faction: 'fx.FactionUsa', money: 0 },
    ],
    objects: [
      o('gcc', 'fx.CommandCenter', 'gla', 150, 150), o('gd1', 'fx.Dozer', 'gla', 200, 200), o('gd2', 'fx.Dozer', 'gla', 212, 200), o('truck', 'fxgc.BombTruck', 'gla', 230, 230),
      o('ucc', 'fx.CommandCenter', 'usa', 1050, 1050), o('near', 'fxgc.Crusader', 'usa', 700, 700), o('farc', 'fxgc.Crusader', 'usa', 1000, 1000),
    ],
    run: { maxTicks: 3000 },
    expect: [
      { check: 'event', type: 'disguised', where: { id: 'truck', as: 'fxgc.Crusader', asPlayer: 2 }, count: 1 },
      { check: 'event', type: 'undisguised', where: { id: 'truck', reason: 'nearTarget' }, count: 1 },
      { check: 'event', type: 'commandRejected', count: 0 },
      { check: 'event', type: 'aiUnsupported', count: 0 },
    ],
  }));

// the long game: the GLA plan with the new kinds against the fixture China plan, both Normal, as the Milestone 6 synthetic AI game
const pairing = (id, description, over) => ({
  schema: 'gen.scenario/5', id: `synthetic.${id}`, description,
  ruleset: { pack: 'fixture:glaCAi', schema: '^5' }, seed: 51, map: SKIRMISH_MAP,
  players: [
    { id: 'a', faction: 'fxgc.AiGlaWar', money: 10000, enemies: ['b'], ai: { difficulty: 'normal' } },
    { id: 'b', faction: 'fx.AiChina', money: 10000, ai: { difficulty: 'normal' } },
    { id: 'g', faction: 'fx.FactionUsa', money: 0 },
  ],
  objects: [
    o('acc', 'fx.CommandCenter', 'a', 150, 150), o('ad1', 'fx.Dozer', 'a', 200, 200), o('ad2', 'fx.Dozer', 'a', 212, 200),
    o('bcc', 'fx.ChinaCommandCenter', 'b', 1050, 1050), o('bd1', 'fx.Dozer', 'b', 1000, 1000), o('bd2', 'fx.Dozer', 'b', 1012, 1000),
    o('dockA', 'fx.SupplyDock', 'g', 300, 260), o('dockB', 'fx.SupplyDock', 'g', 880, 1000),
  ],
  commands: [], run: { maxTicks: 18000 }, ...over,
});
out('gla-ai-vs-china', pairing('gla-ai-vs-china',
  'FIXTURE twin of the GLA pairings (G-D6; the 12 real-data pairings are written by scripts/make-gla-ai-pairings.mjs for integration): the GLA fixture plan fxgc.AiGlaWar (the fixture USA plan plus the script kinds of the GLA lists) '
  + 'against the fixture China plan, both Normal, for 18,000 ticks (ten minutes). BEHAVIOURAL bounds (the fixture plan\'s arithmetic): each side launches at least two attack waves (the AI flag _LAUNCH_ATTACK rises twice, the first '
  + 'within 1,079 ticks and then every 270, so well within the run), builds at least five structures, nothing the plan uses is unsupported, no placement is refused. The GLA kinds that have something to read in this game '
  + '(a Stalker team with the stealthed status; the random timers) report through counters. The match is deterministic (recorded world and controller hashes); the command-replay twin gives the same world hashes with the '
  + 'controllers off (`--replay`).',
  {
    expect: [
      { check: 'aiEvent', player: 'a', type: 'aiBuildChosen', nth: 5, minTick: 1, maxTick: 18000 },
      { check: 'aiEvent', player: 'a', type: 'aiFlag', where: { name: '_LAUNCH_ATTACK', value: true }, nth: 2, minTick: 1, maxTick: 3000 },
      { check: 'aiEvent', player: 'b', type: 'aiBuildChosen', nth: 5, minTick: 1, maxTick: 18000 },
      { check: 'aiEvent', player: 'b', type: 'aiFlag', where: { name: '_LAUNCH_ATTACK', value: true }, nth: 2, minTick: 1, maxTick: 3000 },
      { check: 'aiEvent', player: 'a', type: 'aiCounter', where: { name: '_GLA_RANDOM' }, nth: 3, minTick: 1, maxTick: 18000 },
      { check: 'event', type: 'aiUnsupported', count: 0 },
      { check: 'event', type: 'commandRejected', where: { commandType: 'build' }, count: 0 },
    ],
  }));

console.log('gla-c mechanism scenarios written');
