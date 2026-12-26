// Writes the shape of packages/sim/scenarios/u2050/mission/firebreak-probe.json from the committed mission (content/campaign/act3/firebreak.json, Easy), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/firebreak-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act3/firebreak-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/firebreak-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act3/firebreak.json', 'utf8')) as MissionDoc;

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.firebreak-probe',
  description: 'Campaign mission 3.4 Firebreak (docs/plans/campaign-act3.md section 2): the committed mission (content/campaign/act3/firebreak.json, Easy) on Brightmesa with the 2050 rules: Kiln (a, slot 1, idle) at start 1 with its Command Bunker and Rigger and the 6 Brands and 4 Embers the mission places, against a Null Directive skirmish AI at Easy (b, slot 2, start 4) and the machine script player c (slot 3) whose guards stand at four of the six solar blocks. The six blocks are the neutral stand-in structures (u2050.garrison.CivWarehouse, one per array cluster) and each has a second copy that is placed only after a repair crew has stood on its ruin. The intro says its line at tick 30 and starts the 16:00 farm clock; at tick 900 (0:30) the first-minute pull says the Lisk line. Run to tick 2700 (1:30), so the hashes cover the pull and the blocks and guards standing with nobody shooting. Needs --map-refs packages/mapkit/cli/mapRefs.ts.',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: { ref: 'u2050.brightmesa', logicHash: 'f74a64ad90da8c22f776ae9393eeb9857e0e3b374903dd06dc53512a23c3a8ea' },
  players: [
    { id: 'a', faction: 'u2050.FactionKiln', money: 6000, enemies: ['b', 'c'] },
    { id: 'b', faction: 'u2050.FactionNullDirective', money: 10000, type: 'computer', allies: ['c'], ai: { difficulty: 'easy' } },
    { id: 'c', faction: 'u2050.FactionNullDirective', money: 0, type: 'computer' },
  ],
  objects: [
    { ref: 'ahq', template: 'u2050.CommandBunker', owner: 'a', pos: [3000, 800], yawDeg: 0 },
    { ref: 'ar', template: 'u2050.Rigger', owner: 'a', pos: [2935, 762], yawDeg: 0 },
    { ref: 'bcore', template: 'u2050.Core', owner: 'b', pos: [3000, 5200], yawDeg: 180 },
    { ref: 'bas', template: 'u2050.Assembler', owner: 'b', pos: [3047, 5229], yawDeg: 180 },
  ],
  commands: [],
  run: { maxTicks: 2700 },
  expect: [
    { check: 'event', type: 'missionSay', count: 2 },
    { check: 'event', type: 'missionCamera', count: 0 },
    { check: 'event', type: 'gameOver', count: 0 },
  ],
  noRushTicks: (compileMission(doc, 'easy', undefined).setup.noRushMinutes ?? 0) * 1800,
  mission: compileMission(doc, 'easy', undefined),
};
writeFileSync(OUT, `${JSON.stringify(scenario, null, 2)}\n`);
process.stderr.write(`wrote ${OUT}; compiled hash ${scenario.mission.hash}\n`);
