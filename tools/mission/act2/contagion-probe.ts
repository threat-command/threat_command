// Writes the shape of packages/sim/scenarios/u2050/mission/contagion-probe.json from the committed mission (content/campaign/act2/contagion.json, Easy), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/contagion-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act2/contagion-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/contagion-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act2/contagion.json', 'utf8')) as MissionDoc;
/** The same Coldwater Basin the Act 2 probe at 2.4 pins. */
const turbine = JSON.parse(readFileSync('packages/sim/scenarios/u2050/mission/turbine-hall-probe.json', 'utf8')) as { map: unknown };

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.contagion-probe',
  description: 'Campaign mission 2.5 Contagion (docs/plans/campaign-act2.md section 2): the committed mission (content/campaign/act2/contagion.json, Easy) on Coldwater Basin with the 2050 rules: the Fray (a, slot 1, idle) at start 1 with its Hideout and a Tinker, a Null Directive skirmish AI at Easy (b, slot 2) at start 4 with its Core, the Haskett cell script player (c, slot 3, Fray, with its Hideout, Camp and two FlakNests the mission places), and the Null Directive script player (d, slot 4). `open` at tick 30 says the intro and starts the six strike timers; `pull` at 20 s says Haskett\'s line, pans to the inner hall, spawns the relay crew and opens the optional `relay` objective. Run to tick 1800.',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: turbine.map,
  players: [
    { id: 'a', faction: 'u2050.FactionFray', money: 10000, enemies: ['b', 'd'] },
    { id: 'b', faction: 'u2050.FactionNullDirective', money: 10000, type: 'computer', ai: { difficulty: 'easy' } },
    { id: 'c', faction: 'u2050.FactionFray', money: 0, type: 'computer' },
    { id: 'd', faction: 'u2050.FactionNullDirective', money: 0, type: 'computer' },
  ],
  objects: [
    { ref: 'ahq', template: 'u2050.Hideout', owner: 'a', pos: [3000, 800], yawDeg: 0 },
    { ref: 'at', template: 'u2050.Tinker', owner: 'a', pos: [3079, 792], yawDeg: 0 },
    { ref: 'bcore', template: 'u2050.Core', owner: 'b', pos: [3000, 5200], yawDeg: 0 },
  ],
  commands: [],
  run: { maxTicks: 1800 },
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
