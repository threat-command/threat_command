// Writes packages/sim/scenarios/zh/m3b-alpine-train.json (real data). No hashes: record afterwards with --record.
// A real train: the Alpine Assault locomotive on its 19,213-unit loop of waypoints, with the 12 cars of its template, running over an enemy bulldozer standing on the rails.
import { writeFileSync } from 'node:fs';

const doc = {
  schema: 'gen.scenario/4',
  id: 'zh.m3b-alpine-train',
  description:
    "The map's own locomotive zh.TrainEngineAlpine is placed where Alpine Assault puts it, (-209, 1604), beside the start of its 212-point looping track (Waypoint 300 at (-149, 1492); 19,213 units round). " +
    'INDEPENDENT BASIS (Railroad data in the pack and RailroadBehavior): it creates the 12 cars of its CarriageTemplateName list (5 TrainCoal, 4 TrainTank, 2 TrainCarFlat, 1 TrainCabUngarrisonable); the conductor accelerates (s = (s + 0.02) * 1.03 a tick, limit 5), ' +
    'so after 400 ticks it has run 1,765 units along the track and the locomotive, 80 (twice its radius of 40) behind the conductor, is on the track near (144, 2234); ' +
    'an enemy bulldozer standing on the rails 1000 units along, at (-165, 1794), is hit at a speed of 1 or more, the speed at which EA kills outright, and dies.',
  ruleset: { pack: 'zh-rules', schema: '^1' },
  seed: 1,
  map: { stockMap: 'zh.alpine-assault' },
  players: [
    { id: 'usa', faction: 'zh.FactionAmerica', enemies: ['china'] },
    { id: 'china', faction: 'zh.FactionChina', enemies: ['usa'] },
  ],
  objects: [
    { ref: 'engine', template: 'zh.TrainEngineAlpine', owner: 'china', pos: [-209.41814, 1604.4421] },
    { ref: 'dozer', template: 'zh.AmericaVehicleDozer', owner: 'usa', pos: [-165.2, 1794.2] },
  ],
  commands: [],
  run: { maxTicks: 400 },
  expect: [
    { check: 'templateCount', owner: 'china', template: 'zh.TrainCoal', min: 5, max: 5, atTick: 5 },
    { check: 'templateCount', owner: 'china', template: 'zh.TrainTank', min: 4, max: 4, atTick: 5 },
    { check: 'templateCount', owner: 'china', template: 'zh.TrainCarFlat', min: 2, max: 2, atTick: 5 },
    { check: 'alive', ref: 'dozer', is: false },
    { check: 'alive', ref: 'engine', is: true },
    { check: 'position', ref: 'engine', near: [144, 2234], within: 60, byTick: 400 },
  ],
};
writeFileSync('packages/sim/scenarios/zh/m3b-alpine-train.json', JSON.stringify(doc, null, 2) + '\n');
