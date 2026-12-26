// Writes the shape of packages/sim/scenarios/u2050/mission/blackout-probe.json from the committed mission (content/campaign/act4/blackout.json, Easy), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/blackout-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act4/blackout-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/blackout-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act4/blackout.json', 'utf8')) as MissionDoc;
/** The same Brightmesa the Act 3 probe at 3.5 pins. */
const brightmesa = JSON.parse(readFileSync('packages/sim/scenarios/u2050/mission/deep-bore-probe.json', 'utf8')) as { map: unknown };

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.blackout-probe',
  description: 'Campaign mission 4.4 Blackout (docs/plans/campaign-act4.md section 2, 4.4, revised): the committed mission (content/campaign/act4/blackout.json, Easy) on Brightmesa with the 2050 rules: the Null Directive (a, slot 1, idle) at start 3 with its Core and Assembler, against an Argent skirmish AI at Easy (b, slot 2, start 6) with its Command Hub and Mason. Slot 3 is the script player (c) the mission gives the Mesh ring, the feed plants and the relays; the mission places them. The intro line, the survey post and Varga\'s first line come before tick 3700 (2:03); the strike is still at camp. Run to tick 3700, before the first Blackout (2:30).',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: brightmesa.map,
  players: [
    { id: 'a', faction: 'u2050.FactionNullDirective', money: 8000, enemies: ['b', 'c'] },
    { id: 'b', faction: 'u2050.FactionArgent', money: 8000, type: 'computer', ai: { difficulty: 'easy' } },
    { id: 'c', faction: 'u2050.FactionArgent', money: 0, type: 'computer' },
  ],
  objects: [
    { ref: 'acore', template: 'u2050.Core', owner: 'a', pos: [1094.7, 4100], yawDeg: 0 },
    { ref: 'aas', template: 'u2050.Assembler', owner: 'a', pos: [1141.77, 4129.56], yawDeg: 0 },
    { ref: 'bhq', template: 'u2050.CommandHub', owner: 'b', pos: [4905.3, 1900], yawDeg: 90 },
    { ref: 'bm', template: 'u2050.Mason', owner: 'b', pos: [4952.37, 1930.56], yawDeg: 90 },
  ],
  commands: [],
  run: { maxTicks: 3700 },
  expect: [
    { check: 'event', type: 'missionSay', count: 4 },
    { check: 'event', type: 'gameOver', count: 0 },
  ],
  noRushTicks: (compileMission(doc, 'easy', undefined).setup.noRushMinutes ?? 0) * 1800,
  mission: compileMission(doc, 'easy', undefined),
};
writeFileSync(OUT, `${JSON.stringify(scenario, null, 2)}\n`);
process.stderr.write(`wrote ${OUT}; compiled hash ${scenario.mission.hash}\n`);
