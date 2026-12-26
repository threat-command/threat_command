// Writes the shape of packages/sim/scenarios/u2050/mission/lien-probe.json from the committed mission (content/campaign/act4/lien.json, Easy), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/lien-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act4/lien-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/lien-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act4/lien.json', 'utf8')) as MissionDoc;
/** The same Ironvale Yards the Act 2 probe at 2.2 pins. */
const ironvale = JSON.parse(readFileSync('packages/sim/scenarios/u2050/mission/rail-ghosts-probe.json', 'utf8')) as { map: unknown };

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.lien-probe',
  description: 'Campaign mission 4.3 Lien (docs/plans/campaign-act4.md section 2): the committed mission (content/campaign/act4/lien.json, Easy) on Ironvale Yards with the 2050 rules: the Null Directive (a, slot 1, idle) at start 2 with its Core and Assembler, against an Argent skirmish AI at Easy (b, slot 2, start 4) with its Command Hub and Mason, and a Kiln skirmish AI at Easy (c, slot 3, start 6) with its Command Bunker and Rigger. Slots 4 and 5 (d, e) are the script players that own the lien guards, the relief columns and the offensives. The intro says its line and the camera pans to the north-west lien at tick 600; the camera pans to the south-east lien at tick 900; Varga is at tick 1350. Run to tick 3700 (2:03), past the first-minute pull and before the first offensive (11:00 on Easy).',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: ironvale.map,
  players: [
    { id: 'a', faction: 'u2050.FactionNullDirective', money: 8000, enemies: ['b', 'c', 'd', 'e'] },
    { id: 'b', faction: 'u2050.FactionArgent', money: 8000, type: 'computer', ai: { difficulty: 'easy' } },
    { id: 'c', faction: 'u2050.FactionKiln', money: 8000, type: 'computer', ai: { difficulty: 'easy' } },
    { id: 'd', faction: 'u2050.FactionArgent', money: 0, type: 'computer' },
    { id: 'e', faction: 'u2050.FactionKiln', money: 0, type: 'computer' },
  ],
  objects: [
    { ref: 'acore', template: 'u2050.Core', owner: 'a', pos: [1094.7, 1900], yawDeg: 0 },
    { ref: 'aas', template: 'u2050.Assembler', owner: 'a', pos: [1141.77, 1929.56], yawDeg: 0 },
    { ref: 'bhq', template: 'u2050.CommandHub', owner: 'b', pos: [3000, 5200], yawDeg: -90 },
    { ref: 'bm', template: 'u2050.Mason', owner: 'b', pos: [3047.07, 5170.44], yawDeg: -90 },
    { ref: 'chq', template: 'u2050.CommandBunker', owner: 'c', pos: [4905.3, 1900], yawDeg: 90 },
    { ref: 'cr', template: 'u2050.Rigger', owner: 'c', pos: [4970.65, 1938], yawDeg: 90 },
  ],
  commands: [],
  run: { maxTicks: 3700 },
  expect: [
    { check: 'event', type: 'missionSay', count: 2 },
    { check: 'event', type: 'missionObjective', count: 0 },
    { check: 'event', type: 'gameOver', count: 0 },
  ],
  noRushTicks: (compileMission(doc, 'easy', undefined).setup.noRushMinutes ?? 0) * 1800,
  mission: compileMission(doc, 'easy', undefined),
};
writeFileSync(OUT, `${JSON.stringify(scenario, null, 2)}\n`);
process.stderr.write(`wrote ${OUT}; compiled hash ${scenario.mission.hash}\n`);
