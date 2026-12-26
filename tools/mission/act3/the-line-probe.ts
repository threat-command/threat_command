// Writes the shape of packages/sim/scenarios/u2050/mission/the-line-probe.json from the committed mission (content/campaign/act3/the-line.json, Easy), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/the-line-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act3/the-line-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import resolveMapRef from '../../../packages/mapkit/cli/mapRefs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/the-line-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act3/the-line.json', 'utf8')) as MissionDoc;
const ashgrove = await resolveMapRef('u2050.ashgrove');
if (ashgrove === null) throw new Error('no core map u2050.ashgrove');

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.the-line-probe',
  description: 'Campaign mission 3.3 The Line (docs/plans/campaign-act3.md section 2): the committed mission (content/campaign/act3/the-line.json, Easy) on Ashgrove Interchange with the 2050 rules: Kiln (a, slot 1, idle, no base) at start 2 with the Forge Crawler, 6 Rams, 10 Levies and 4 Breakers the mission places in the south-west suburb, against the machine line crew (b, a script player: two Assemblers and their escorts) from start 4. The intro says its line at tick 30 and leaves the camera with the person; at tick 450 (0:15) the first-minute pull opens the optional objective and says the Lisk line. The crew reaches station 1 at about 1:30 (its stop timer starts) and the first relay, a Reactor and a Sentinel placed with `placeObjects`, goes up when the 60 s stop ends, so the hashes cover a later object placed on real content. Run to tick 5400 (3:00). Needs --map-refs packages/mapkit/cli/mapRefs.ts.',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: { ref: 'u2050.ashgrove', logicHash: ashgrove.logicHash },
  players: [
    { id: 'a', faction: 'u2050.FactionKiln', money: doc.setup.cash, enemies: ['b'] },
    { id: 'b', faction: 'u2050.FactionNullDirective', money: 0, type: 'computer' },
  ],
  objects: [],
  commands: [],
  run: { maxTicks: 5400 },
  expect: [
    { check: 'event', type: 'missionSay', count: 3 },
    { check: 'event', type: 'missionCamera', count: 0 },
    { check: 'event', type: 'missionObjective', count: 1, minTick: 450, maxTick: 450 },
    { check: 'event', type: 'gameOver', count: 0 },
  ],
  mission: compileMission(doc, 'easy', undefined),
};
writeFileSync(OUT, `${JSON.stringify(scenario, null, 2)}\n`);
process.stderr.write(`wrote ${OUT}; compiled hash ${scenario.mission.hash}\n`);
