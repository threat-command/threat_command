#!/usr/bin/env node
// Writes the hand-authored Milestone 6b WP-A synthetic scenarios (packages/sim/scenarios/synthetic/m6b-a-*.json) WITHOUT recorded hashes.
// Run `npm run scenario -- packages/sim/scenarios/synthetic/m6b-a-*.json --record` afterwards to add them. Every expected number is derived by hand from the fixture
// templates (packages/sim/tests/fixtures/m6bA.ts, fixture:m6b) and EA's rules, in the description of each scenario; none is read back from a run.
// The map is 200 x 200 cells of 10 = 2,000 across; the aim point is (1000, 1000) unless the description says otherwise.
import { writeFileSync } from 'node:fs';

const flat = { synthetic: { kind: 'flat', cells: [200, 200], height: 0 } };
const players = (usa = {}) => [
  { id: 'usa', faction: 'fx.FactionUsa', money: 5000, enemies: ['china'], ...usa },
  { id: 'china', faction: 'fx.FactionChina', money: 5000, enemies: ['usa'] },
];
const base = (id, description, over) => ({
  schema: 'gen.scenario/4', id, description, ruleset: { pack: 'fixture:m6b', schema: '^4' }, seed: 7, map: flat, players: players(), objects: [], commands: [], ...over,
});
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/synthetic/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
const fire = (tick, object, power, pos) => ({ tick, player: 'usa', type: 'specialPower', objects: [object], power, pos });

// ---- shared-timer ---------------------------------------------------------------------------------------------------------------------
out('m6b-a-shared-timer', base('synthetic.m6b-a-shared-timer',
  'Two fxa.StrikeCenter structures (power.spawn on fxa.PowerStrike, reload 120,000 ms = 3,600 ticks, shared-synced, needs fxa.SciStrike) share one countdown. The player has one purchase point at rank 1 '
  + 'and buys the science at tick 100: both centres are ready at once. The first centre fires at tick 200 (specialPowerFired once, and a bomber appears); the player\'s shared table then holds 200 + 3,600 = 3,800: '
  + 'neither centre is ready at tick 300 or 3,799, both are at 3,800. The SECOND centre fires at tick 4,000 (the table, not the module, decides), so the power has fired twice by the end. '
  + 'INDEPENDENT BASIS: EA Player.cpp shared special-power table (resetOrStartSpecialPowerReadyFrame), SpecialPowerModule.cpp (isReady for a shared power reads the table).',
  {
    players: players({ rank: 1 }),
    objects: [{ ref: 'a', template: 'fxa.StrikeCenter', owner: 'usa', pos: [200, 200] }, { ref: 'b', template: 'fxa.StrikeCenter', owner: 'usa', pos: [400, 200] }],
    commands: [{ tick: 100, player: 'usa', type: 'purchaseScience', science: 'fxa.SciStrike' }, fire(200, 'a', 'fxa.PowerStrike', [1000, 1000]), fire(4000, 'b', 'fxa.PowerStrike', [1000, 1000])],
    run: { maxTicks: 4100 },
    expect: [
      { check: 'power', player: 'usa', power: 'fxa.PowerStrike', ready: true, atTick: 150 },
      { check: 'power', player: 'usa', power: 'fxa.PowerStrike', ready: false, atTick: 300 },
      { check: 'power', player: 'usa', power: 'fxa.PowerStrike', ready: false, atTick: 3799 },
      { check: 'power', player: 'usa', power: 'fxa.PowerStrike', ready: true, atTick: 3800 },
      { check: 'power', player: 'usa', power: 'fxa.PowerStrike', fired: 1, atTick: 3999 },
      { check: 'power', player: 'usa', power: 'fxa.PowerStrike', fired: 2 },
      { check: 'event', type: 'specialPowerFired', count: 2 },
    ],
  }));

// ---- a10 (the strike aircraft) --------------------------------------------------------------------------------------------------------
out('m6b-a-a10', base('synthetic.m6b-a-a10',
  'The strike (fxa.OclStrike: one fxa.Bomber, three fxa.Bomb, DeliveryDistance 450, DropDelay 200 ms = 6 ticks) fired at tick 100 at (1000, 1000) from a centre at (200, 200), science owned from the start. '
  + 'INDEPENDENT BASIS (arithmetic): the four edge distances to (1000, 1000) tie at 1,000 and EA takes the first (y = 0): the bomber is made at (1000, -675) (1.5 x 450 behind the edge), heading +y at 300 per s = 10 per tick, '
  + 'and has moved once by the end of tick 100: y = -665 + 10 (t - 100). It is within 450 of the target (y > 550) first at t - 100 = 122 (y = 555), which ends the approach; DeliveringState drops on its first update, '
  + 'the next tick (123), then every 7 ticks (the delay counts 6 down, the 7th drops): 123, 130, 137. At 144 the payload is empty (the delay ran out), the delivery ends (payloadDelivered once) and the bomber heads off the map. '
  + 'The first bomb is tagged by the power (the death.powerCompletion of EA\'s DeliverPayloadNugget::create: formation 0 item 0): specialPowerCompleted once, when it lands (a bomb falls from 100 to below 5: 52 ticks at 64/900 per tick^2). '
  + 'The bomber flies out of the map (+y, past 2,000) and is deleted: gone by tick 500.',
  {
    players: players({ sciences: ['fxa.SciStrike'] }),
    objects: [{ ref: 'a', template: 'fxa.StrikeCenter', owner: 'usa', pos: [200, 200] }],
    commands: [fire(100, 'a', 'fxa.PowerStrike', [1000, 1000])],
    run: { maxTicks: 500 },
    expect: [
      { check: 'event', type: 'specialPowerFired', count: 1 },
      { check: 'event', type: 'released', count: 3 },
      { check: 'interval', from: { event: 'specialPowerFired' }, to: { event: 'released' }, min: 123, max: 123 },
      { check: 'interval', from: { event: 'specialPowerFired' }, to: { event: 'payloadDelivered' }, min: 144, max: 144 },
      { check: 'event', type: 'payloadDelivered', count: 1 },
      { check: 'event', type: 'specialPowerCompleted', count: 1 },
      { check: 'order', events: [{ event: 'specialPowerFired' }, { event: 'released' }, { event: 'payloadDelivered' }, { event: 'specialPowerCompleted' }] },
      { check: 'templateCount', owner: 'usa', template: 'fxa.Bomber', min: 0, max: 0, atTick: 500 },
      { check: 'templateCount', owner: 'usa', template: 'fxa.Bomb', min: 0, max: 0, atTick: 500 },
    ],
  }));

// ---- paradrop -------------------------------------------------------------------------------------------------------------------------
out('m6b-a-paradrop', base('synthetic.m6b-a-paradrop',
  'A paradrop (fxa.OclParadrop: one bomber carrying five fxa.Ranger each in an fxa.Chute, DeliveryDistance 100, DropDelay 200 ms = 6 ticks, ParachuteDirectly) fired at tick 100 (the centre\'s own 90-tick countdown has run) '
  + 'at (1000, 1000). INDEPENDENT BASIS (EA ParachuteContain.cpp, DeliverPayloadAIUpdate.cpp): every chute leaves the bomber 7 ticks after the last (5 chute releases), falls free until it has dropped ParachuteOpenDist 25, opens, '
  + 'steers to the target (ParachuteDirectly: setOverrideDestination), and on reaching the ground lets its rider out (5 more releases) and dies. The five Rangers are owned by the caster and alive at the end and no chute is left. '
  + '(Where each one lands, within 60 of the target and unhurt, is checked by packages/sim/tests/payload/deliverPayload.test.ts: a scenario check cannot name an object an OCL made.)',
  {
    objects: [{ ref: 'c', template: 'fxa.DropCenter', owner: 'usa', pos: [200, 200] }],
    commands: [fire(100, 'c', 'fxa.PowerParadrop', [1000, 1000])],
    run: { maxTicks: 700 },
    expect: [
      { check: 'event', type: 'released', count: 10 },
      { check: 'templateCount', owner: 'usa', template: 'fxa.Ranger', min: 5, max: 5, atTick: 700 },
      { check: 'templateCount', owner: 'usa', template: 'fxa.Chute', min: 0, max: 0, atTick: 700 },
    ],
  }));

// ---- carpet bomb (damage) -------------------------------------------------------------------------------------------------------------
out('m6b-a-carpet-bomb', base('synthetic.m6b-a-carpet-bomb',
  'A carpet run (fxa.OclCarpet: five bombs of 100 damage in radius 40, DeliveryDistance 120, a drop every 7 ticks) over an enemy fxa.Bank (700 hp, a 25-radius box, base armour: normal 100 %) at the aim point (1000, 1000). '
  + 'ESTIMATED bound (the hover bomber brakes into its stop at the target, so the drop places bunch near it and are not a hand sum): the aircraft drops while within 120 of the target, 900 to 1,100 on its line, '
  + 'and a bomb reaches the bank when it lands within 40 + 25 sqrt 2 = 75.4 of its centre. At least one bomb and at most the five do, so the bank has between 700 - 500 = 200 and 700 - 100 = 600 left, in whole hundreds; and the first bomb that '
  + 'lands (about 52 ticks after the first drop) is the start of it: nothing is hurt before tick 100 + 106 + 52.',
  {
    objects: [{ ref: 'c', template: 'fxa.DropCenter', owner: 'usa', pos: [200, 200] }, { ref: 'bank', template: 'fxa.Bank', owner: 'china', pos: [1000, 1000] }],
    commands: [fire(100, 'c', 'fxa.PowerCarpet', [1000, 1000])],
    run: { maxTicks: 500 },
    expect: [
      { check: 'object', ref: 'bank', field: 'health', is: 700, atTick: 250 },
      { check: 'object', ref: 'bank', field: 'health', min: 200, max: 600 },
      { check: 'event', type: 'released', count: 5 },
      { check: 'alive', ref: 'bank' },
    ],
  }));

// ---- cash hack ------------------------------------------------------------------------------------------------------------------------
out('m6b-a-cash-hack', base('synthetic.m6b-a-cash-hack',
  'fxa.HackCenter (power.cashHack: MoneyAmount 1000, 2000 with fxa.SciHack2, 4000 with fxa.SciHack3) fired at an enemy bank at tick 100 (its 90-tick countdown has run). The player starts with 100 money and fxa.SciHack2: '
  + 'EA\'s findAmountToSteal takes the first listed level it holds (the INI lists the highest first), 2000; the victim has 5,000. INDEPENDENT BASIS: CashHackSpecialPower.cpp '
  + 'withdraw(min(amount, victim cash)) from the target player, deposit to the caster: the thief has 100 + 2,000 = 2,100, the victim 3,000. A second use at tick 150 is refused (not ready: 90 ticks to reload).',
  {
    players: [{ id: 'usa', faction: 'fx.FactionUsa', money: 100, rank: 3, sciences: ['fxa.SciHack2'], enemies: ['china'] }, { id: 'china', faction: 'fx.FactionChina', money: 5000, enemies: ['usa'] }],
    objects: [{ ref: 'hack', template: 'fxa.HackCenter', owner: 'usa', pos: [200, 200] }, { ref: 'bank', template: 'fxa.Bank', owner: 'china', pos: [600, 200] }],
    commands: [
      { tick: 100, player: 'usa', type: 'specialPower', objects: ['hack'], power: 'fxa.PowerCashHack', target: 'bank' },
      { tick: 150, player: 'usa', type: 'specialPower', objects: ['hack'], power: 'fxa.PowerCashHack', target: 'bank' },
    ],
    run: { maxTicks: 200 },
    expect: [
      { check: 'money', player: 'usa', is: 100, atTick: 99 },
      { check: 'money', player: 'usa', is: 2100, atTick: 101 },
      { check: 'money', player: 'china', is: 3000, atTick: 101 },
      { check: 'money', player: 'usa', is: 2100 },
      { check: 'event', type: 'specialPowerFired', count: 1 },
      { check: 'event', type: 'commandRejected', count: 1 },
    ],
  }));

// ---- particle cannon ------------------------------------------------------------------------------------------------------------------
out('m6b-a-particle-cannon', base('synthetic.m6b-a-particle-cannon',
  'fxa.BeamTower (particleUplinkCannon with the stock USA data: BeginChargeTime 5000 ms = 150 ticks, RaiseAntennaTime 4667 = 141, ReadyDelayTime 2000 = 60, TotalFiringTime 10000 = 300, WidthGrowTime 2000 = 60, BeamTravelTime 2500 = 75, '
  + 'DamagePerSecond 400, TotalDamagePulses 40, DamageRadiusScalar 3.4, beam width 26; the power reloads in 240,000 ms = 7,200 ticks) fired by a human at tick 7,300 at (1000, 1000). Two enemy fxa.Target (100,000 hp, armour: particleBeam 50 %) '
  + 'stand at (1020, 1000) and (1300, 1000). INDEPENDENT BASIS (ParticleUplinkCannonUpdate.cpp): the power is ready at 7,200; the human\'s beam does not move; it is born at 7,300 + 75 and gives 40 pulses of 10 x 400 / 40 = 100 at '
  + '75 + 9 k (k = 0..39), each over radius 26 x 3.4 x the beam width scalar (0 at birth, (t - birth) / 60 while it widens, 1 until 300 ticks after birth, then 1 - (t - 300 - birth) / 60). The near target (20 from the beam) is inside the radius '
  + '(radius >= 20 needs width 0.2262) on pulses 2..38 = 37 pulses: 37 x 100 x 50 % = 1,850 damage: 98,150 left. The far one is never in range. The power recharges at once: ready again at 7,300 + 7,200 = 14,500.',
  {
    objects: [
      { ref: 'tower', template: 'fxa.BeamTower', owner: 'usa', pos: [300, 300] },
      { ref: 'near', template: 'fxa.Target', owner: 'china', pos: [1020, 1000] },
      { ref: 'far', template: 'fxa.Target', owner: 'china', pos: [1300, 1000] },
    ],
    commands: [fire(7300, 'tower', 'fxa.PowerBeam', [1000, 1000])],
    run: { maxTicks: 7900 },
    expect: [
      { check: 'power', player: 'usa', power: 'fxa.PowerBeam', ready: true, atTick: 7200 },
      { check: 'power', player: 'usa', power: 'fxa.PowerBeam', ready: false, atTick: 7301 },
      { check: 'object', ref: 'near', field: 'health', is: 100000, atTick: 7374 },
      { check: 'object', ref: 'near', field: 'health', is: 98150 },
      { check: 'object', ref: 'far', field: 'health', is: 100000 },
      { check: 'event', type: 'specialPowerFired', count: 1 },
    ],
  }));

// ---- neutron missile ------------------------------------------------------------------------------------------------------------------
out('m6b-a-neutron-missile', base('synthetic.m6b-a-neutron-missile',
  'fxa.NukeLauncher (power.spawn with OCL FireWeapon, missileLauncherBuilding doors, the stock Neutron Missile data; the power reloads in 360,000 ms = 10,800 ticks) fired at tick 10,801 at (1000, 1000). Targets (100,000 hp, '
  + 'explosion 100 %) at (1030, 1000), (1135, 1000) and (1300, 1000). INDEPENDENT BASIS (NeutronMissileUpdate.cpp, NeutronMissileSlowDeathUpdate.cpp): the missile climbs 160, flies to the point 500 over the target, '
  + 'is put exactly on it, falls straight down and is killed by HeightDie below 100: the blasts are centred on (1000, 1000) whatever the flight. Ring 6 (1180 ms = 35.4 ticks, so the 36th tick after the slow death starts) deals '
  + '3500 inside 60 (the first target, 30 away) and 3500 x (1 - (135 - 60) / (210 - 60 + 0.01)) = 1750.117 at 135 (the second); nothing at 300. Rings 1-5 and 7-9 do no damage. The doors: ready 10,800, open from 10,800, '
  + 'closing from tick 10,801 + 61.',
  {
    objects: [
      { ref: 'launcher', template: 'fxa.NukeLauncher', owner: 'usa', pos: [300, 300] },
      { ref: 'a', template: 'fxa.Target', owner: 'china', pos: [1030, 1000] },
      { ref: 'b', template: 'fxa.Target', owner: 'china', pos: [1135, 1000] },
      { ref: 'c', template: 'fxa.Target', owner: 'china', pos: [1300, 1000] },
    ],
    commands: [fire(10801, 'launcher', 'fxa.PowerNuke', [1000, 1000])],
    run: { maxTicks: 11200 },
    expect: [
      { check: 'power', player: 'usa', power: 'fxa.PowerNuke', ready: true, atTick: 10800 },
      { check: 'power', player: 'usa', power: 'fxa.PowerNuke', ready: false, atTick: 10802 },
      { check: 'object', ref: 'a', field: 'health', is: 100000, atTick: 10900 },
      { check: 'object', ref: 'a', field: 'health', is: 96500 },
      { check: 'object', ref: 'b', field: 'health', min: 98249.88, max: 98249.89 },
      { check: 'object', ref: 'c', field: 'health', is: 100000 },
      { check: 'event', type: 'projectileLaunched', count: 1 },
    ],
  }));

// ---- emp pulse ------------------------------------------------------------------------------------------------------------------------
out('m6b-a-emp-pulse', base('synthetic.m6b-a-emp-pulse',
  'An fxa.EmpPulse (emp: Lifetime 500 ms = 15 ticks, StartFadeTime 300 ms = 9, DisabledDuration 5000 ms = 150, radius 60, DoesNotAffect ALLIES, DoesNotAffectMyOwnBuildings) owned by the player is placed at (1000, 1000). '
  + 'INDEPENDENT BASIS (EMPUpdate.cpp): in the update of tick 9 it disables with type emp everything in range that is a vehicle or a faction structure: the enemy truck (1000, 1030) and the enemy factory (1040, 1000); not the '
  + 'enemy infantry (neither), the lamp (a structure that is not a faction structure), the player\'s own truck (an ally; DoesNotAffect ALLIES) or factory (DoesNotAffectMyOwnBuildings), nor the far truck (200 away). '
  + 'Disabled until tick 9 + 150 = 159: the world clears the flag at the end of tick 158 so that the updates of tick 159 run enabled, so a value recorded after tick 157 is still disabled and one after tick 158 is not.',
  {
    objects: [
      { ref: 'pulse', template: 'fxa.EmpPulse', owner: 'usa', pos: [1000, 1000] },
      { ref: 'truck', template: 'fxa.Truck', owner: 'china', pos: [1000, 1030] },
      { ref: 'factory', template: 'fxa.Factory', owner: 'china', pos: [1040, 1000] },
      { ref: 'infantry', template: 'fxa.Ranger', owner: 'china', pos: [1000, 1020] },
      { ref: 'lamp', template: 'fxa.Lamp', owner: 'china', pos: [1000, 1040] },
      { ref: 'mine', template: 'fxa.Truck', owner: 'usa', pos: [1030, 1000] },
      { ref: 'ownFactory', template: 'fxa.Factory', owner: 'usa', pos: [960, 1000] },
      { ref: 'far', template: 'fxa.Truck', owner: 'china', pos: [1200, 1000] },
    ],
    run: { maxTicks: 200 },
    expect: [
      { check: 'object', ref: 'truck', field: 'disabled', is: 0, atTick: 8 },
      { check: 'object', ref: 'truck', field: 'disabled', is: 1, atTick: 9 },
      { check: 'object', ref: 'truck', field: 'disabled', is: 1, atTick: 157 },
      { check: 'object', ref: 'truck', field: 'disabled', is: 0, atTick: 158 },
      { check: 'object', ref: 'factory', field: 'disabled', is: 1, atTick: 100 },
      { check: 'object', ref: 'infantry', field: 'disabled', is: 0, atTick: 100 },
      { check: 'object', ref: 'lamp', field: 'disabled', is: 0, atTick: 100 },
      { check: 'object', ref: 'mine', field: 'disabled', is: 0, atTick: 100 },
      { check: 'object', ref: 'ownFactory', field: 'disabled', is: 0, atTick: 100 },
      { check: 'object', ref: 'far', field: 'disabled', is: 0, atTick: 100 },
    ],
  }));

// ---- leaflet drop ---------------------------------------------------------------------------------------------------------------------
out('m6b-a-leaflet-drop', base('synthetic.m6b-a-leaflet-drop',
  'An fxa.Leaflet (leafletDrop: DisabledDuration 20000 ms = 600 ticks, AffectRadius 110; HeightDie below 5) owned by the player is placed at (1000, 1000) at height 60. INDEPENDENT BASIS (LeafletDropBehavior.cpp): when it dies '
  + '(HeightDie, from 60: g n (n + 1) / 2 > 55 first at n = 39 with g = 64/900 per tick^2, the 39th tick after its first update) every ENEMY infantry or vehicle within 110 is disabled (emp) for 600 ticks: the enemy ranger '
  + '(1050, 1000) and truck (1000, 1060); not the structure (1000, 940), the player\'s own truck (960, 1000) or the far truck (1300, 1000). The disable lasts through the 600th tick after the landing.',
  {
    objects: [
      { ref: 'leaflet', template: 'fxa.Leaflet', owner: 'usa', pos: [1000, 1000, 60] },
      { ref: 'ranger', template: 'fxa.Ranger', owner: 'china', pos: [1050, 1000] },
      { ref: 'truck', template: 'fxa.Truck', owner: 'china', pos: [1000, 1060] },
      { ref: 'factory', template: 'fxa.Factory', owner: 'china', pos: [1000, 940] },
      { ref: 'mine', template: 'fxa.Truck', owner: 'usa', pos: [960, 1000] },
      { ref: 'far', template: 'fxa.Truck', owner: 'china', pos: [1300, 1000] },
    ],
    run: { maxTicks: 800 },
    expect: [
      { check: 'object', ref: 'truck', field: 'disabled', is: 0, atTick: 20 },
      { check: 'object', ref: 'truck', field: 'disabled', is: 1, atTick: 100 },
      { check: 'object', ref: 'ranger', field: 'disabled', is: 1, atTick: 100 },
      { check: 'object', ref: 'truck', field: 'disabled', is: 0, atTick: 700 },
      { check: 'object', ref: 'factory', field: 'disabled', is: 0, atTick: 100 },
      { check: 'object', ref: 'mine', field: 'disabled', is: 0, atTick: 100 },
      { check: 'object', ref: 'far', field: 'disabled', is: 0, atTick: 100 },
    ],
  }));

// ---- spectre --------------------------------------------------------------------------------------------------------------------------
out('m6b-a-spectre', base('synthetic.m6b-a-spectre',
  'fxa.SpecCenter (spectreGunshipDeployment + the power; the power reloads in 30,000 ms = 900 ticks) fires at tick 910 at (1000, 1000) with an enemy fxa.Target (100,000 hp) at (1040, 1000). INDEPENDENT BASIS '
  + '(SpectreGunshipDeploymentUpdate.cpp, SpectreGunshipUpdate.cpp): the gunship is made at the (0, 0) corner (EA tests x < width / 2, and 1000 < 1000 is false: the lo corner), the power is spent for 900 ticks, and it is '
  + 'ORBITING the first tick it is within GunshipOrbitRadius 250 of the target, for OrbitTime 10000 ms = 300 ticks, then departs and is deleted off the map. ESTIMATED bounds (a wings aircraft accelerating at 0.1 per tick^2 from rest '
  + 'to 9.67 per tick covers the 1,414 from the corner in 160 to 260 ticks): the gunship is gone by tick 1,900. The target is 40 from the reticle (on the aim point, radius 25) but the reticle test measures to the target\'s bounding circle (a 25-radius box: 35.4), 4.6 away, so '
  + 'it is in the reticle: the gunner (10 per shot, a shot every 330 ms = 10 ticks, at most 30 in the 300-tick orbit) and the howitzer (200 per shell, one every 9 ticks once the aim has sat on the spot for 12, at most 33) hurt it: '
  + 'ESTIMATED, at least 10 and at most 30 x 10 + 33 x 200 = 6,900 damage, in whole tens.',
  {
    objects: [{ ref: 'c', template: 'fxa.SpecCenter', owner: 'usa', pos: [200, 200] }, { ref: 'target', template: 'fxa.Target', owner: 'china', pos: [1040, 1000] }],
    commands: [fire(910, 'c', 'fxa.PowerSpectre', [1000, 1000])],
    run: { maxTicks: 1900 },
    expect: [
      { check: 'power', player: 'usa', power: 'fxa.PowerSpectre', ready: false, atTick: 1000 },
      { check: 'power', player: 'usa', power: 'fxa.PowerSpectre', ready: true, atTick: 1811 },
      { check: 'templateCount', owner: 'usa', template: 'fxa.Gunship', min: 1, max: 1, atTick: 1000 },
      { check: 'templateCount', owner: 'usa', template: 'fxa.Gunship', min: 0, max: 0 },
      { check: 'object', ref: 'target', field: 'health', min: 93100, max: 99990 },
    ],
  }));
