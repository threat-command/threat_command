// Writes the shape of packages/sim/scenarios/u2050/mission/boot-probe.json from the committed mission (content/campaign/act4/boot.json, Hard), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/boot-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act4/boot-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import resolveMapRef from '../../../packages/mapkit/cli/mapRefs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/boot-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act4/boot.json', 'utf8')) as MissionDoc;
const hollowmere = await resolveMapRef('u2050.hollowmere');
if (hollowmere === null) throw new Error('no core map u2050.hollowmere');
const mission = compileMission(doc, 'hard', undefined);

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.boot-probe',
  description: 'Campaign mission 4.1 Boot (docs/plans/campaign-act4.md section 2): the committed mission (content/campaign/act4/boot.json, Hard) on Hollowmere with the 2050 rules: the Null Directive (a, slot 1, idle, no base) at start 1 with the Assembler and the Reactor the mission places at the south-west hamlet, against a Kiln skirmish AI at Hard (b, slot 2, start 4). The boot log says its line at tick 150 (0:05); at tick 600 (0:20) the first-minute pull opens the optional objective, says the MERIDIAN line, and the Varga line follows at 0:30. Slot 1 never builds, so at 6:00 (tick 10,800) the mission lands the load of six Writs on one Reactor: the grid browns out, the hold starts with the shown fault countdown, MERIDIAN and Varga speak, the camera pans to the hamlet, and the 45-second hold ends the mission lost at tick 12,151. The run goes to tick 12,300, so the hashes cover the timed brownout hold on real content from its first tick to the game over. Needs --map-refs packages/mapkit/cli/mapRefs.ts.',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: { ref: 'u2050.hollowmere', logicHash: hollowmere.logicHash },
  players: [
    { id: 'a', faction: 'u2050.FactionNullDirective', money: doc.setup.cash, enemies: ['b'] },
    { id: 'b', faction: 'u2050.FactionKiln', money: doc.setup.cash, type: 'computer', ai: { difficulty: 'hard' } },
  ],
  objects: [
    { ref: 'bhq', template: 'u2050.CommandBunker', owner: 'b', pos: [3000, 5200], yawDeg: 0 },
  ],
  commands: [],
  run: { maxTicks: 12300 },
  expect: [
    { check: 'event', type: 'missionSay', count: 7 },
    { check: 'event', type: 'missionCamera', count: 1 },
    { check: 'event', type: 'missionObjective', count: 1, minTick: 600, maxTick: 600 },
    { check: 'event', type: 'gameOver', count: 1 },
  ],
  noRushTicks: (mission.setup.noRushMinutes ?? 0) * 1800,
  mission,
};
writeFileSync(OUT, `${JSON.stringify(scenario, null, 2)}\n`);
process.stderr.write(`wrote ${OUT}; compiled hash ${scenario.mission.hash}\n`);
