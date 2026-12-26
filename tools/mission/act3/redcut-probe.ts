// Writes the shape of packages/sim/scenarios/u2050/mission/redcut-probe.json from the committed mission (content/campaign/act3/redcut.json, Easy), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/redcut-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act3/redcut-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/redcut-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act3/redcut.json', 'utf8')) as MissionDoc;
/** The same Redcut Quarry the Act 1 probe at 1.1 pins. */
const landfall = JSON.parse(readFileSync('packages/sim/scenarios/u2050/mission/landfall-probe.json', 'utf8')) as { map: unknown };

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.redcut-probe',
  description: 'Campaign mission 3.1 Redcut (docs/plans/campaign-act3.md section 2): the committed mission (content/campaign/act3/redcut.json, Easy) on Redcut Quarry with the 2050 rules: Kiln (a, slot 1, idle) at start 2 (the north-west pit on the radar) with its Command Bunker and Rigger and the 12 Levies and 2 Rams the mission places, against a Null Directive skirmish AI at Easy (b, slot 2, start 4) and the machine script player c (slot 3) whose 3 Spindles and 4 Stalkers guard the four crusher heads. The intro says its line at tick 30; at tick 600 (0:20) the first-minute pull opens the optional `look` and says the Lisk line; the trade line comes at tick 1500 (0:50). Run to tick 2700 (1:30), so the hashes cover the first-minute pull and the guards standing over the heads with nobody there. Needs --map-refs packages/mapkit/cli/mapRefs.ts.',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: landfall.map,
  players: [
    { id: 'a', faction: 'u2050.FactionKiln', money: 10000, enemies: ['b', 'c'] },
    { id: 'b', faction: 'u2050.FactionNullDirective', money: 10000, type: 'computer', allies: ['c'], ai: { difficulty: 'easy' } },
    { id: 'c', faction: 'u2050.FactionNullDirective', money: 0, type: 'computer' },
  ],
  objects: [
    { ref: 'ahq', template: 'u2050.CommandBunker', owner: 'a', pos: [800, 4000], yawDeg: -90 },
    { ref: 'ar', template: 'u2050.Rigger', owner: 'a', pos: [734.65, 3961.95], yawDeg: -90 },
    { ref: 'bcore', template: 'u2050.Core', owner: 'b', pos: [4000, 800], yawDeg: 90 },
    { ref: 'bas', template: 'u2050.Assembler', owner: 'b', pos: [4047.07, 829.56], yawDeg: 90 },
  ],
  commands: [],
  run: { maxTicks: 2700 },
  expect: [
    { check: 'event', type: 'missionSay', count: 3 },
    { check: 'event', type: 'missionObjective', count: 1, minTick: 600, maxTick: 600 },
    { check: 'event', type: 'gameOver', count: 0 },
  ],
  noRushTicks: (compileMission(doc, 'easy', undefined).setup.noRushMinutes ?? 0) * 1800,
  mission: compileMission(doc, 'easy', undefined),
};
writeFileSync(OUT, `${JSON.stringify(scenario, null, 2)}\n`);
process.stderr.write(`wrote ${OUT}; compiled hash ${scenario.mission.hash}\n`);
