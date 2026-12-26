#!/usr/bin/env node
// Writes the hand-authored GLA milestone WP-B synthetic scenarios (packages/sim/scenarios/synthetic/gla-b-*.json) WITHOUT recorded hashes.
// Run `npm run scenario -- packages/sim/scenarios/synthetic/gla-b-*.json --record` afterwards to add them.
// Every expectation is typed by hand from a stated BASIS (the fixture's literal values in packages/sim/tests/fixtures/glaB.ts and EA's rules), never read from a run. The zh twins
// (zh/gla-b-*) need the gen.rules/5 import (WP-D) and are not in this commit.
import { writeFileSync } from 'node:fs';

const base = (id, description, over) => ({
  schema: 'gen.scenario/5', id, description,
  ruleset: { pack: 'fixture:gla', schema: '^5' }, seed: 11,
  map: { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } },
  players: [{ id: 'gla', faction: 'fxg.FactionGla', money: 5000, enemies: ['usa'] }, { id: 'usa', faction: 'fx.FactionUsa', money: 5000, enemies: ['gla'] }],
  objects: [], commands: [], run: { maxTicks: 300 }, ...over,
});
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/synthetic/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
const obj = (ref, template, owner, x, y) => ({ ref, template, owner, pos: [x, y] });

// ── 1. tunnels: the shared capacity, exit at the other tunnel, the cave-in ───────────────
const rebels = Array.from({ length: 11 }, (_, i) => obj(`r${i + 1}`, 'fxg.Rebel', 'gla', i < 6 ? 60 + i * 10 : 360 + (i - 6) * 10, 150));
out('gla-b-tunnel', base('synthetic.gla-b-tunnel',
  'container.tunnel on the player network (EA TunnelContain / TunnelTracker). BASIS: gameData.maxTunnelCapacity 10 is shared by both tunnels. Ten Rebels are ordered in 70 ticks apart (r1-r6 at tunnel t1, r7-r10 at t2; each walks 50 to 65 units at 1 a tick), so all ten are inside by tick 740, 100 ticks after the last order. At tick 760 an eleventh is ordered at t1 and refused: one commandRejected tunnelFull, it stays out. At tick 800 r1, who went in at t1, is ordered out of t2 (the list is the network\'s): it stands at t2\'s exit path, 40 in front of (400,100) and walks to 60, so it ends within 25 of (460,100) and nine are inside. Destroying t1 at tick 900 keeps all nine (t2 stands, the passengers are re-pointed); destroying t2 at 1000 is the cave-in: one caveIn event, the network is empty, r2-r10 are dead, only r1 and r11 live.',
  {
    objects: [obj('t1', 'fxgb.Tunnel', 'gla', 100, 100), obj('t2', 'fxgb.Tunnel', 'gla', 400, 100), ...rebels],
    commands: [
      ...rebels.slice(0, 10).map((r, i) => ({ tick: 2 + 70 * i, player: 'gla', type: 'enter', objects: [r.ref], target: i < 6 ? 't1' : 't2' })),
      { tick: 760, player: 'gla', type: 'enter', objects: ['r11'], target: 't1' },
      { tick: 800, player: 'gla', type: 'exit', objects: ['t2'], passenger: 'r1' },
      { tick: 900, player: 'gla', type: 'debug.kill', objects: ['t1'] },
      { tick: 1000, player: 'gla', type: 'debug.kill', objects: ['t2'] },
    ],
    run: { maxTicks: 1150 },
    expect: [
      { check: 'tunnel', player: 'gla', max: 10, atTick: 10 },
      { check: 'tunnel', player: 'gla', count: 10, atTick: 740 },
      { check: 'contained', ref: 'r1', in: 'tunnels', atTick: 740 },
      { check: 'contained', ref: 'r10', in: 'tunnels', atTick: 740 },
      { check: 'contained', ref: 'r11', in: 'tunnels', is: false, atTick: 850 },
      { check: 'event', type: 'commandRejected', count: 1, where: { reason: 'tunnelFull' } },
      { check: 'contained', ref: 'r1', in: 'tunnels', is: false, atTick: 850 },
      { check: 'tunnel', player: 'gla', count: 9, atTick: 850 },
      { check: 'tunnel', player: 'gla', count: 9, atTick: 950 },
      { check: 'contained', ref: 'r2', in: 'tunnels', atTick: 950 },
      { check: 'tunnel', player: 'gla', count: 0, atTick: 1060 },
      { check: 'event', type: 'caveIn', count: 1 },
      { check: 'alive', ref: 'r1' },
      { check: 'alive', ref: 'r2', is: false },
      { check: 'alive', ref: 'r10', is: false },
      { check: 'alive', ref: 'r11' },
      { check: 'position', ref: 'r1', near: [460, 100], within: 25 },
    ],
  }));

// ── 2. tunnel healing ─────────────────────────────────────────────────────────────────────
out('gla-b-tunnel-heal', base('synthetic.gla-b-tunnel-heal',
  'The tunnel heals its network (EA TunnelTracker::healObject, TimeForFullHeal 5,000 ms = 150 ticks). BASIS: fxgb.Wounded has 100 max HP and starts at 1 HP, one tunnel stands. It is ordered in at tick 2, walks 40 units (1 a tick, boards when it has come to a stop beside the footprint) and is inside by tick 40 at the latest, not yet at tick 8: entry tick E is between 8 and 40. From E on it gains 100/150 = 0.667 HP a tick: at tick 104 it has 1 + 0.667 x (104 - E), which for E in 8..40 is 43.7 to 64.7; at tick 130, 61.0 to 82.0 (less than full either way); and 150 ticks after E at the latest, tick 190, it is full.',
  {
    objects: [obj('t', 'fxgb.Tunnel', 'gla', 100, 100), obj('w', 'fxgb.Wounded', 'gla', 60, 100)],
    commands: [{ tick: 2, player: 'gla', type: 'enter', objects: ['w'], target: 't' }],
    run: { maxTicks: 200 },
    expect: [
      { check: 'contained', ref: 'w', in: 'tunnels', is: false, atTick: 8 },
      { check: 'contained', ref: 'w', in: 'tunnels', atTick: 40 },
      { check: 'object', ref: 'w', field: 'health', is: 1, atTick: 8 },
      { check: 'object', ref: 'w', field: 'health', min: 43, max: 65, atTick: 104 },
      { check: 'object', ref: 'w', field: 'health', min: 61, max: 82.5, atTick: 130 },
      { check: 'object', ref: 'w', field: 'health', is: 100, atTick: 195 },
    ],
  }));

// ── 3. the Combat Bike ────────────────────────────────────────────────────────────────────
out('gla-b-combat-bike', base('synthetic.gla-b-combat-bike',
  'container.riderChange (EA RiderChangeContain): the Combat Bike. BASIS: fxgb.Bike starts with a Rebel (RIDER2, weapon flag weaponRider2). A Kell walking into it replaces the Rebel (RIDER3, weaponRider3 on, weaponRider2 off, the Rebel stands beside it). A Terrorist replaces Kell (it walks about 45 units at 1 a tick, so it is aboard by tick 90) and puts the bike on its sluggish locomotor (15 per second = 0.5 a tick, against 90 = 3 a tick): ordered 300 units east at tick 100 it has covered 45 by tick 190 plus the start-up lurch the locomotor makes in its first ticks (about 20), so it is within 20 of (365,300) and never more than 90 from where it started; the normal set would be 270 away. Separately a second bike has its rider ordered out at tick 100: the empty bike scuttles (1,500 ms = 45 ticks) and is gone by tick 150, still there at 143. Five riderChanged events: two payloads, Kell, the Terrorist (a replaced rider leaves without one), and the second bike emptied.',
  {
    objects: [
      obj('bike', 'fxgb.Bike', 'gla', 300, 300), obj('kell', 'fxgb.Kell', 'gla', 330, 300), obj('terr', 'fxgb.Terrorist', 'gla', 330, 340),
      obj('bike2', 'fxgb.Bike', 'gla', 300, 500),
    ],
    commands: [
      { tick: 2, player: 'gla', type: 'enter', objects: ['kell'], target: 'bike' },
      { tick: 30, player: 'gla', type: 'enter', objects: ['terr'], target: 'bike' },
      { tick: 100, player: 'gla', type: 'move', objects: ['bike'], to: [600, 300] },
      { tick: 100, player: 'gla', type: 'evacuate', objects: ['bike2'] },
    ],
    run: { maxTicks: 190 },
    expect: [
      { check: 'rider', ref: 'bike', template: 'fxgb.Rebel', atTick: 1 },
      { check: 'setFlag', ref: 'bike', set: 'weapon', flag: 'weaponRider2', is: true, atTick: 1 },
      { check: 'rider', ref: 'bike', template: 'fxgb.Kell', atTick: 25 },
      { check: 'setFlag', ref: 'bike', set: 'weapon', flag: 'weaponRider3', is: true, atTick: 25 },
      { check: 'setFlag', ref: 'bike', set: 'weapon', flag: 'weaponRider2', is: false, atTick: 25 },
      { check: 'rider', ref: 'bike', template: 'fxgb.Terrorist', atTick: 90 },
      { check: 'setFlag', ref: 'bike', set: 'weapon', flag: 'weaponRider5', is: true, atTick: 90 },
      { check: 'setFlag', ref: 'bike', set: 'weapon', flag: 'weaponRider3', is: false, atTick: 90 },
      { check: 'event', type: 'riderChanged', count: 5 },
      { check: 'position', ref: 'bike', near: [365, 300], within: 20 },
      { check: 'maxExcursion', ref: 'bike', from: [300, 300], atMost: 90 },
      { check: 'exists', template: 'fxgb.Bike', player: 'gla', count: 2, atTick: 143 },
      { check: 'exists', template: 'fxgb.Bike', player: 'gla', count: 1, atTick: 150 },
      { check: 'alive', ref: 'bike2', is: false },
    ],
  }));

// ── 4. the Battle Bus ─────────────────────────────────────────────────────────────────────
const riders = [1, 2, 3].map((i) => obj(`p${i}`, 'fxgb.Rebel', 'gla', 300 - 14 * i, 300)); // 14, 28 and 42 units west of the bus: aboard by tick 70
out('gla-b-battle-bus', base('synthetic.gla-b-battle-bus',
  'body.undead and slowDeath.battleBus (EA UndeadBody / BattleBusSlowDeathBehavior). BASIS: fxgb.Bus has 400 HP and a 650 HP second life with 50 % armour (SECOND_LIFE), three Rebels (100 HP) aboard, and takes 500-damage shots every 30 ticks from a Smasher 120 away (auto-acquire off: only the order at tick 100 moves it; the Rebels, 14 to 42 units from the bus at 1 a tick, are aboard by tick 95). The first shot (raw 500 against 400 HP) is cut to 399, leaves 1 HP and starts the second life: 650 HP, the secondLife armour flag on, and each passenger takes 50 % of its 100 max HP from the throw (a damaged event of 50 apiece; the real death of the bus later takes the remaining 50 with DamagePercentToUnits 100, a second event of 50, so two each). The next two shots do 500 x 50 % = 250 each (650 to 400 to 150); the fourth takes the last 150 and is an ordinary death. So the bus takes damage events of exactly 399, 250, 250 and 150, and dies 90 ticks after the first shot (three shot intervals of 30; the delayed damage lands a tick or two after the shot: 90 to 95). The hulk is destroyed DestructionDelay (1,000 ms = 30 ticks) after it died. (The shot ticks themselves depend on how fast the Smasher turns, so they are not pinned.)',
  {
    objects: [obj('bus', 'fxgb.Bus', 'gla', 300, 300), ...riders, obj('smasher', 'fxgb.Smasher', 'usa', 420, 300)],
    commands: [
      ...riders.map((r) => ({ tick: 2, player: 'gla', type: 'enter', objects: [r.ref], target: 'bus' })),
      { tick: 100, player: 'usa', type: 'attackObject', objects: ['smasher'], target: 'bus' },
    ],
    run: { maxTicks: 400 },
    expect: [
      { check: 'object', ref: 'bus', field: 'health', is: 400, atTick: 99 },
      { check: 'contained', ref: 'p1', in: 'bus', atTick: 95 },
      { check: 'contained', ref: 'p3', in: 'bus', atTick: 95 },
      { check: 'object', ref: 'p3', field: 'health', is: 100, atTick: 99 },
      { check: 'setFlag', ref: 'bus', set: 'armor', flag: 'secondLife', is: false, atTick: 99 },
      { check: 'event', type: 'damaged', count: 1, where: { victim: 'bus', amount: 399 } },
      { check: 'event', type: 'damaged', count: 2, where: { victim: 'bus', amount: 250 } },
      { check: 'event', type: 'damaged', count: 1, where: { victim: 'bus', amount: 150 } },
      { check: 'event', type: 'damaged', count: 2, where: { victim: 'p1', amount: 50 } },
      { check: 'event', type: 'damaged', count: 2, where: { victim: 'p3', amount: 50 } },
      { check: 'interval', from: { event: 'weaponFired', where: { source: 'smasher' } }, to: { event: 'objectDied', where: { victim: 'bus' } }, min: 90, max: 95 },
      { check: 'interval', from: { event: 'objectDied', where: { victim: 'bus' } }, to: { event: 'objectDestroyed', where: { id: 'bus' } }, min: 30, max: 30 },
      { check: 'alive', ref: 'bus', is: false },
    ],
  }));

// ── 5. Jarmen Kell's snipe and the re-crew ────────────────────────────────────────────────
out('gla-b-kell-snipe', base('synthetic.gla-b-kell-snipe',
  'killPilot damage and the infantry re-crew (EA ActiveBody.cpp:389-443, PhysicsUpdate.cpp:1206-1227). BASIS: the sniper (SnipeGun, range 200, one shot a second) is ordered at a vehicle 150 away: the shot makes it unmanned and neutral without touching its 400 HP (one vehicleSniped, owner neutral, disabled); the player stops the sniper at tick 40 (it would keep firing at a vehicle that is no longer an enemy). At tick 70 a Rebel is ordered into it: it walks about 50 units at 1 a tick and takes the vehicle (owner gla, one recrewed event), and the Rebel is gone. A second sniper shoots a Combat Bike that is moving (ordered 500 units away at tick 5): a moving bike is killed.',
  {
    objects: [
      obj('sniper', 'fxg.Sniper', 'gla', 100, 100), obj('tank', 'fxgb.Victim', 'usa', 250, 100), obj('rebel', 'fxgb.Rebel', 'gla', 200, 160),
      obj('sniper2', 'fxg.Sniper', 'gla', 150, 330), obj('bike', 'fxgb.Bike', 'usa', 100, 300),
    ],
    commands: [
      { tick: 2, player: 'gla', type: 'attackObject', objects: ['sniper'], target: 'tank' },
      { tick: 5, player: 'usa', type: 'move', objects: ['bike'], to: [600, 300] },
      { tick: 10, player: 'gla', type: 'attackObject', objects: ['sniper2'], target: 'bike' },
      { tick: 40, player: 'gla', type: 'stop', objects: ['sniper'] },
      { tick: 70, player: 'gla', type: 'enter', objects: ['rebel'], target: 'tank' },
    ],
    run: { maxTicks: 260 },
    expect: [
      { check: 'owner', ref: 'tank', is: 'usa', atTick: 1 },
      { check: 'owner', ref: 'tank', is: 'neutral', atTick: 60 },
      { check: 'object', ref: 'tank', field: 'disabled', is: true, atTick: 60 },
      { check: 'object', ref: 'tank', field: 'health', is: 400, atTick: 60 },
      { check: 'event', type: 'vehicleSniped', count: 1, where: { vehicle: 'tank' } },
      { check: 'owner', ref: 'tank', is: 'gla' },
      { check: 'object', ref: 'tank', field: 'disabled', is: false },
      { check: 'event', type: 'recrewed', count: 1, where: { vehicle: 'tank' } },
      { check: 'alive', ref: 'rebel', is: false },
      { check: 'alive', ref: 'bike', is: false },
    ],
  }));

// ── 6. the mob ────────────────────────────────────────────────────────────────────────────
const mob = [0, 1, 2].map((i) => obj(`m${i + 1}`, 'fxgb.Member', 'gla', 280 + 15 * i, 330));
out('gla-b-mob', base('synthetic.gla-b-mob',
  'mobMemberSlaved (EA MobMemberSlavedUpdate): members stay with a moving nexus. BASIS: MustCatchUpRadius is 40, so a member more than 40 (3-D, centre to centre) from the nexus runs to it, panic set when it lags; a member acts every 16th tick. The nexus reclaims the three members placed beside it (one per 9-tick exit delay) and is ordered 300 units east at tick 60; by tick 900 (it walks 30 per second: 300 units in 300 ticks, so it has long arrived; its own crowd keeps it within 60 of the point) every member stands near it: within 100 of (600,300), where a member that ignored the radius would still be near x = 300. (The unit test pins the 40 radius itself.)',
  {
    objects: [obj('nexus', 'fxgb.Nexus', 'gla', 300, 300), ...mob],
    commands: [{ tick: 60, player: 'gla', type: 'move', objects: ['nexus'], to: [600, 300] }],
    run: { maxTicks: 900 },
    expect: [
      { check: 'position', ref: 'nexus', near: [600, 300], within: 60 },
      ...mob.map((m) => ({ check: 'position', ref: m.ref, near: [600, 300], within: 100 })),
      { check: 'alive', ref: 'm1' },
      { check: 'alive', ref: 'm2' },
      { check: 'alive', ref: 'm3' },
    ],
  }));

out('gla-b-mob-spawn', base('synthetic.gla-b-mob-spawn',
  'The nexus makes its mob (EA SpawnBehavior with a QueueProductionExitUpdate). BASIS: SpawnNumber 10, InitialBurst 5, exit delay 300 ms = 9 ticks: five members at once, then one every 9 ticks, ten in all at tick 45.',
  {
    objects: [obj('nexus', 'fxgb.Nexus', 'gla', 300, 300)],
    run: { maxTicks: 100 },
    expect: [
      { check: 'exists', template: 'fxgb.Member', player: 'gla', count: 5, atTick: 8 },
      { check: 'exists', template: 'fxgb.Member', player: 'gla', count: 6, atTick: 12 },
      { check: 'exists', template: 'fxgb.Member', player: 'gla', count: 9, atTick: 40 },
      { check: 'exists', template: 'fxgb.Member', player: 'gla', count: 10, atTick: 50 },
      { check: 'exists', template: 'fxgb.Member', player: 'gla', count: 10 },
    ],
  }));

// ── 7. the Toxin Truck ────────────────────────────────────────────────────────────────────
out('gla-b-toxin-truck', base('synthetic.gla-b-toxin-truck',
  'spawnAfterCooldown (EA FireOCLAfterWeaponCooldownUpdate). BASIS: the truck\'s secondary weapon fires every 3 ticks (100 ms); MinShotsToCreateOCL is 4, OCLLifetimePerSecond 10,000 ms of life per second fired. It sprays from tick 3 and is stopped at tick 62: 20 shots in 60 ticks = 2 seconds, so the puddle lives 20 seconds = 600 ticks. It appears a few ticks after the stop (once the weapon could have fired again), so it exists at tick 120 and 640, and is gone by tick 690 (it was made by tick 70 and dies at 670 at the latest).',
  {
    objects: [obj('truck', 'fxgb.ToxinTruck', 'gla', 100, 100), obj('victim', 'fxgb.Victim', 'usa', 150, 100)],
    commands: [
      { tick: 2, player: 'gla', type: 'attackObject', objects: ['truck'], target: 'victim' },
      { tick: 62, player: 'gla', type: 'stop', objects: ['truck'] },
    ],
    run: { maxTicks: 720 },
    expect: [
      { check: 'exists', template: 'fxgb.PoisonField', player: 'gla', count: 0, atTick: 60 },
      { check: 'exists', template: 'fxgb.PoisonField', player: 'gla', count: 1, atTick: 120 },
      { check: 'exists', template: 'fxgb.PoisonField', player: 'gla', count: 1, atTick: 640 },
      { check: 'exists', template: 'fxgb.PoisonField', player: 'gla', count: 0, atTick: 690 },
      { check: 'event', type: 'objectCreated', count: 1, where: { template: 'fxgb.PoisonField' } },
    ],
  }));

// ── 8. the transport keys ─────────────────────────────────────────────────────────────────
const gunners = (bus, y) => [0, 1].map((i) => obj(`${bus}g${i + 1}`, 'fxgb.Gunner', 'gla', 100 + 14 * (i + 1), y));
out('gla-b-transport-keys', base('synthetic.gla-b-transport-keys',
  'TransportContain keys (EA TransportContain.cpp, Weapon.cpp:1832): WeaponBonusPassedToPassengers. BASIS: two buses each carry two Gunners (rifle 5 damage, +100 % under the playerUpgrade bonus, one shot per 500 ms = 15 ticks) that shoot a 400 HP target 60 away from inside (a passenger fires without turning). The Bonus Bus passes its bonus set on, the plain Bus does not. The Gunners board by tick 130 and open fire within about 60 ticks, so both buses get the bonus (the upgrade) only at tick 200, after some shots: until then every shot does 5 to either target; from then on a Gunner of the Bonus Bus does 5 x 200 % = 10 a shot and one of the plain Bus still 5. So the Bonus Bus target takes both 5s and 10s, and the plain Bus target never takes a 10.',
  {
    objects: [
      obj('busA', 'fxgb.BonusBus', 'gla', 200, 200), ...gunners('a', 200), obj('targetA', 'fxgb.Victim', 'usa', 260, 200),
      obj('busB', 'fxgb.Bus', 'gla', 200, 500), ...gunners('b', 500), obj('targetB', 'fxgb.Victim', 'usa', 260, 500),
    ],
    commands: [
      ...['ag1', 'ag2'].map((r) => ({ tick: 2, player: 'gla', type: 'enter', objects: [r], target: 'busA' })),
      ...['bg1', 'bg2'].map((r) => ({ tick: 2, player: 'gla', type: 'enter', objects: [r], target: 'busB' })),
      { tick: 200, player: 'gla', type: 'debug.setUpgrade', objects: ['busA', 'busB'], upgrade: 'fxgb.UpgradeBusBonus', on: true },
    ],
    run: { maxTicks: 400 },
    expect: [
      { check: 'contained', ref: 'ag1', in: 'busA', atTick: 130 },
      { check: 'contained', ref: 'bg2', in: 'busB', atTick: 130 },
      { check: 'event', type: 'damaged', where: { victim: 'targetA', amount: 5 }, min: 8 },
      { check: 'event', type: 'damaged', where: { victim: 'targetA', amount: 10 }, min: 20 },
      { check: 'event', type: 'damaged', where: { victim: 'targetB', amount: 5 }, min: 30 },
      { check: 'event', type: 'damaged', where: { victim: 'targetB', amount: 10 }, count: 0 },
    ],
  }));
console.log('wrote 9 scenarios');
