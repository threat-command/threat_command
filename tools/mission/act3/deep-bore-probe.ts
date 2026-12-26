// Writes the shape of packages/sim/scenarios/u2050/mission/deep-bore-probe.json from the committed mission (content/campaign/act3/deep-bore.json, Easy), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/deep-bore-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act3/deep-bore-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/deep-bore-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act3/deep-bore.json', 'utf8')) as MissionDoc;
/** Brightmesa, the core map the mission plays on, with the logic hash the map compiler gives it (the scenario runner refuses a difference). */
const MAP = { ref: 'u2050.brightmesa', logicHash: 'f74a64ad90da8c22f776ae9393eeb9857e0e3b374903dd06dc53512a23c3a8ea' };

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.deep-bore-probe',
  description: 'Campaign mission 3.5 Deep Bore (docs/plans/campaign-act3.md section 2): the committed mission (content/campaign/act3/deep-bore.json, Easy) on Brightmesa with the 2050 rules: Kiln (a, slot 1, idle) at start 2 with the Fusion Silo, the four Fusion Furnaces and the 2 Harks and 8 Levies the mission places, against a Null Directive skirmish AI at Easy (b, slot 2, start 5) and the machine script player c (slot 3) whose guards stand at the east rim and whose three grid cores sit behind them. The intro says its line at tick 30; at tick 600 (0:20) the first-minute pull opens the optional `find` and says the Ostrow line; the Lisk look line comes when a unit reaches the look area. Run to tick 2700 (1:30), so the hashes cover the first-minute pull and the silo charging from the first tick with nobody firing it. Needs --map-refs packages/mapkit/cli/mapRefs.ts.',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: MAP,
  players: [
    { id: 'a', faction: 'u2050.FactionKiln', money: 10000, enemies: ['b', 'c'] },
    { id: 'b', faction: 'u2050.FactionNullDirective', money: 10000, type: 'computer', allies: ['c'], ai: { difficulty: 'easy' } },
    { id: 'c', faction: 'u2050.FactionNullDirective', money: 0, type: 'computer' },
  ],
  objects: [
    { ref: 'ahq', template: 'u2050.CommandBunker', owner: 'a', pos: [1094.7, 1900], yawDeg: 0 },
    { ref: 'bcore', template: 'u2050.Core', owner: 'b', pos: [4905.3, 4100], yawDeg: 0 },
  ],
  commands: [],
  run: { maxTicks: 2700 },
  expect: [
    { check: 'event', type: 'missionSay', count: 2 },
    { check: 'event', type: 'missionObjective', count: 1, minTick: 600, maxTick: 600 },
    { check: 'event', type: 'gameOver', count: 0 },
  ],
  noRushTicks: (compileMission(doc, 'easy', undefined).setup.noRushMinutes ?? 0) * 1800,
  mission: compileMission(doc, 'easy', undefined),
};
writeFileSync(OUT, `${JSON.stringify(scenario, null, 2)}\n`);
process.stderr.write(`wrote ${OUT}; compiled hash ${scenario.mission.hash}\n`);
