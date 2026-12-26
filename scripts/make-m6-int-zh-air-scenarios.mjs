#!/usr/bin/env node
// Writes the Milestone 6 integration scenarios for WP-B's air work on the real data (packages/sim/scenarios/zh/m6-b-raptor-sortie.json, m6-b-countermeasures.json) WITHOUT
// recorded hashes. Run `npm run scenario -- <file> --packs <imported packs at gen.rules/3> --record` afterwards.
// The bounds are arithmetic of the stock object, weapon and locomotor data quoted in each description; the run was measured once afterwards and sits inside every bound.
import { writeFileSync } from 'node:fs';

const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/zh/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
const flat = { synthetic: { kind: 'flat', cells: [250, 120], height: 0 } };
const real = (id, description, seed, players, objects, commands, maxTicks, expect) => ({
  schema: 'gen.scenario/2', id, description, ruleset: { pack: 'zh-rules', schema: '^3' }, seed, map: flat, players, objects, commands, run: { maxTicks, controllers: 'off' }, expect,
});
const duo = (usa) => [{ id: 'usa', faction: 'zh.FactionAmerica', money: 100000, enemies: ['china'], ...usa }, { id: 'china', faction: 'zh.FactionChina', money: 0, enemies: ['usa'] }];

out('m6-b-raptor-sortie', real('zh.m6-b-raptor-sortie',
  'The stock USA airfield (zh.AmericaAirfield: parkingPlace 2 rows x 2 columns = 4 slots, two runways, approach height 50, from the importer\'s parking geometry) trains four Raptors (20 s = 600 ticks each, one after another; measured ready at ticks 663, 1,324, 1,985, 2,646, each parking within 30 ticks). '
  + 'The first, ordered at tick 1,200, takes off, fires one clip of RaptorJetMissileWeapon (clip 4, 150 ms = 5 ticks between missiles, 100 damage, jetMissiles against StructureArmor 100 percent) at a China Barracks (1,000 health) 1,500 away, so the Barracks loses exactly 400 and stands at 600; it comes back, lands and parks again (a fifth `parked`: four first parkings and this one). '
  + 'A jet that is airborne or parked keeps its slot (keepsParkingSpaceWhenAirborne), so a fifth train at tick 2,800 with four jets owning the four slots is refused noParking. '
  + 'Flight: Raptor speed 175 per second = 5.83 per tick; it opens fire at the weapon range 320, so it needs at least (1,500 - 320) / 5.83 = 202 ticks to get there and as many back, 405 ticks out and back, plus the roll, the climb, the turn and the landing: take-off to landing lies between 405 and 700 ticks (measured 461).',
  7, duo({}), [
    { ref: 'pp', template: 'zh.AmericaPowerPlant', owner: 'usa', pos: [300, 300] },
    { ref: 'sc', template: 'zh.AmericaSupplyCenter', owner: 'usa', pos: [400, 300] },
    { ref: 'af', template: 'zh.AmericaAirfield', owner: 'usa', pos: [500, 500] },
    { ref: 'target', template: 'zh.ChinaBarracks', owner: 'china', pos: [2000, 500] },
  ], [
    { tick: 3, player: 'usa', type: 'train', objects: ['af'], template: 'zh.AmericaJetRaptor', count: 4, as: 'jet' },
    { tick: 1200, player: 'usa', type: 'attackObject', objects: ['jet'], target: 'target' },
    { tick: 2800, player: 'usa', type: 'train', objects: ['af'], template: 'zh.AmericaJetRaptor' },
  ], 3000, [
    { check: 'event', type: 'tookOff', count: 1 },
    { check: 'event', type: 'weaponFired', where: { source: 'jet' }, count: 4 },
    { check: 'event', type: 'landed', count: 1 },
    { check: 'event', type: 'parked', count: 5 },
    { check: 'event', type: 'commandRejected', where: { reason: 'noParking', commandType: 'train' }, count: 1 },
    { check: 'event', type: 'commandRejected', count: 1 },
    { check: 'order', events: [{ event: 'tookOff' }, { event: 'weaponFired', where: { source: 'jet' } }, { event: 'landed' }, { event: 'parked' }] },
    { check: 'interval', from: { event: 'tookOff' }, to: { event: 'landed' }, min: 405, max: 700 },
    { check: 'health', ref: 'target', min: 599, max: 601 },
    { check: 'templateCount', owner: 'usa', template: 'zh.AmericaJetRaptor', min: 4, max: 4, atTick: 3000 },
  ]));

out('m6-b-countermeasures', real('zh.m6-b-countermeasures',
  'ReactionLaunchLatency from the real data. USA owns Upgrade_AmericaCountermeasures; two Raptors fly east at 120 above the ground past one China Stinger soldier each. '
  + 'zh.AirF_AmericaJetRaptor (the Air Force general\'s) has ReactionLaunchLatency 100 ms = 3 ticks in the stock countermeasures module, zh.AmericaJetRaptor has 0. The missile reports itself to the jet as it launches (tick 10, where the soldiers\' weapon is ready); '
  + 'the jet\'s countermeasures update runs before that report in the tick, so a latency of 0 launches the volley on the next tick (gap 1) and a latency of 3 ticks launches it when reactionTick = 10 + 3 is reached (gap 3). '
  + 'The gap is measured from the soldier\'s `weaponFired` to the jet\'s first `decoyLaunched` (a flare: the diversion of the missile itself follows 200 ms = 6 ticks after the report). '
  + 'Both missiles must be diverted for the gap to exist (30 percent evasion, one draw per missile); the seed is the one whose first two draws divert both: measured over seeds 1 to 14, seed 8 is the only one that does it for both on the first missile (wherever the first jet is diverted the gap is 3, the second jet\'s is 1).',
  8, duo({ upgrades: ['zh.Upgrade_AmericaCountermeasures'] }), [
    { ref: 'jetA', template: 'zh.AirF_AmericaJetRaptor', owner: 'usa', pos: [600, 300, 120] },
    { ref: 'jetB', template: 'zh.AmericaJetRaptor', owner: 'usa', pos: [1600, 300, 120] },
    { ref: 'sA', template: 'zh.GLAInfantryStingerSoldier', owner: 'china', pos: [600, 200] },
    { ref: 'sB', template: 'zh.GLAInfantryStingerSoldier', owner: 'china', pos: [1600, 200] },
  ], [
    { tick: 3, player: 'china', type: 'attackObject', objects: ['sA'], target: 'jetA' },
    { tick: 3, player: 'china', type: 'attackObject', objects: ['sB'], target: 'jetB' },
    { tick: 3, player: 'usa', type: 'move', objects: ['jetA'], to: [3000, 300] },
    { tick: 3, player: 'usa', type: 'move', objects: ['jetB'], to: [3000, 300] },
  ], 120, [
    { check: 'interval', from: { event: 'weaponFired', where: { source: 'sA' } }, to: { event: 'decoyLaunched', where: { source: 'jetA' } }, min: 3, max: 3 },
    { check: 'interval', from: { event: 'weaponFired', where: { source: 'sB' } }, to: { event: 'decoyLaunched', where: { source: 'jetB' } }, min: 1, max: 1 },
    { check: 'event', type: 'commandRejected', count: 0 },
  ]));
