// Writes the shape of packages/sim/scenarios/u2050/mission/hold-the-load-probe.json from the committed mission (content/campaign/act4/hold-the-load.json, Hard), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/hold-the-load-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act4/hold-the-load-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import resolveMapRef from '../../../packages/mapkit/cli/mapRefs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/hold-the-load-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act4/hold-the-load.json', 'utf8')) as MissionDoc;
const hollowmere = await resolveMapRef('u2050.hollowmere');
if (hollowmere === null) throw new Error('no core map u2050.hollowmere');
const mission = compileMission(doc, 'hard', 'swarm');

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.hold-the-load-probe',
  description: 'Campaign mission 4.5 Hold the Load (docs/plans/campaign-act4.md section 2): the committed mission (content/campaign/act4/hold-the-load.json, Hard, the Swarm general) on Hollowmere with the 2050 rules: the Null Directive (a, slot 1, idle) with its Core and Assembler at start 1, the starting group and the six grid nodes the mission places on the village greens, against an Argent skirmish AI at Hard (b, slot 2, start 4) behind its no-rush time and the Kiln, Fray and Argent script players (c, d and e, slots 3 to 5) whose strike teams the mission spawns. At tick 10 (0:10) MERIDIAN lists the nodes and they are pinged; at 600 (0:20) the optional objective opens, without moving the camera; at 900 (0:30) Varga speaks; at 7650 (4:15) the first strike is named and its green is marked on the radar; at 9000 (5:00) the first Kiln strike spawns at its gate and attack-moves to the green. Nobody defends. Run to tick 9900 (5:30), so the hashes cover the timers, the first warning, the spawn and the march. Needs --map-refs packages/mapkit/cli/mapRefs.ts.',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: { ref: 'u2050.hollowmere', logicHash: hollowmere.logicHash },
  players: [
    { id: 'a', faction: 'u2050.FactionNullDirective', money: doc.setup.cash, enemies: ['b', 'c', 'd', 'e'] },
    { id: 'b', faction: 'u2050.FactionArgent', money: doc.setup.cash, type: 'computer', allies: ['c', 'd', 'e'], ai: { difficulty: 'hard' } },
    { id: 'c', faction: 'u2050.FactionKiln', money: 0, type: 'computer' },
    { id: 'd', faction: 'u2050.FactionFray', money: 0, type: 'computer' },
    { id: 'e', faction: 'u2050.FactionArgent', money: 0, type: 'computer' },
  ],
  objects: [
    { ref: 'acore', template: 'u2050.Core', owner: 'a', pos: [3000, 800], yawDeg: 0 },
    { ref: 'aas', template: 'u2050.Assembler', owner: 'a', pos: [3060, 860], yawDeg: 0 },
    { ref: 'bhq', template: 'u2050.CommandHub', owner: 'b', pos: [3000, 5200], yawDeg: 0 },
  ],
  commands: [],
  run: { maxTicks: 9900 },
  expect: [
    { check: 'event', type: 'missionSay', count: 4 },
    { check: 'event', type: 'missionCamera', count: 0 },
    { check: 'event', type: 'missionPing', count: 7 },
    { check: 'event', type: 'missionObjective', count: 1, minTick: 600, maxTick: 600 },
    { check: 'event', type: 'gameOver', count: 0 },
  ],
  noRushTicks: (mission.setup.noRushMinutes ?? 0) * 1800,
  mission,
};
writeFileSync(OUT, `${JSON.stringify(scenario, null, 2)}\n`);
process.stderr.write(`wrote ${OUT}; compiled hash ${scenario.mission.hash}\n`);
