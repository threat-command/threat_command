// Writes the shape of packages/sim/scenarios/u2050/mission/iron-tide-probe.json from the committed mission (content/campaign/act3/iron-tide.json, Easy), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/iron-tide-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act3/iron-tide-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/iron-tide-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act3/iron-tide.json', 'utf8')) as MissionDoc;
/** The same Ironvale Yards the Act 2 probe at 2.2 pins. */
const ironvale = JSON.parse(readFileSync('packages/sim/scenarios/u2050/mission/rail-ghosts-probe.json', 'utf8')) as { map: unknown };

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.iron-tide-probe',
  description: 'Campaign mission 3.2 Iron Tide (docs/plans/campaign-act3.md section 2): the committed mission (content/campaign/act3/iron-tide.json, Easy) on Ironvale Yards with the 2050 rules: Kiln (a, slot 1, idle) at start 1 with its Command Bunker and Rigger, against an Argent skirmish AI at Easy (b, slot 2, start 4) with its Command Hub and Mason, and the machine script player c (slot 3) whose guard teams hold the four crossings, and d (slot 4), a second Null Directive script player that owns the relay and the Sentinels. The intro says its line at tick 30 and opens the window and the relay timer (2:00, no break resets it); no opening line moves the camera; the first-minute pull (Lisk) is at tick 900; Varga is at tick 1830. At 2:00 (tick 3630) the roundhouse relay and the Sentinels at the four unbroken crossings are placed (A5). Run to tick 3700 (2:03), so the hashes cover the placement. Needs --map-refs packages/mapkit/cli/mapRefs.ts.',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: ironvale.map,
  players: [
    { id: 'a', faction: 'u2050.FactionKiln', money: 10000, enemies: ['b', 'c', 'd'] },
    { id: 'b', faction: 'u2050.FactionArgent', money: 10000, type: 'computer', ai: { difficulty: 'easy' } },
    { id: 'c', faction: 'u2050.FactionNullDirective', money: 0, type: 'computer' },
    { id: 'd', faction: 'u2050.FactionNullDirective', money: 0, type: 'computer' },
  ],
  objects: [
    { ref: 'ahq', template: 'u2050.CommandBunker', owner: 'a', pos: [3000, 800], yawDeg: 90 },
    { ref: 'ar', template: 'u2050.Rigger', owner: 'a', pos: [3065.35, 838], yawDeg: 90 },
    { ref: 'bhq', template: 'u2050.CommandHub', owner: 'b', pos: [3000, 5200], yawDeg: -90 },
    { ref: 'bm', template: 'u2050.Mason', owner: 'b', pos: [3047.07, 5170.44], yawDeg: -90 },
  ],
  commands: [],
  run: { maxTicks: 3700 },
  expect: [
    { check: 'event', type: 'missionSay', count: 4 },
    { check: 'event', type: 'missionObjective', count: 0 },
    { check: 'event', type: 'gameOver', count: 0 },
  ],
  noRushTicks: (compileMission(doc, 'easy', undefined).setup.noRushMinutes ?? 0) * 1800,
  mission: compileMission(doc, 'easy', undefined),
};
writeFileSync(OUT, `${JSON.stringify(scenario, null, 2)}\n`);
process.stderr.write(`wrote ${OUT}; compiled hash ${scenario.mission.hash}\n`);
