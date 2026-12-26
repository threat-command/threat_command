// Writes the shape of packages/sim/scenarios/u2050/mission/audit-probe.json from the committed mission (content/campaign/act4/audit.json, Easy), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/audit-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act4/audit-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/audit-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act4/audit.json', 'utf8')) as MissionDoc;
/** The same Saltreach the Lift probe pins. */
const lift = JSON.parse(readFileSync('packages/sim/scenarios/u2050/mission/lift-probe.json', 'utf8')) as { map: unknown };

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.audit-probe',
  description: 'Campaign mission 4.2 Audit (docs/plans/campaign-act4.md, M4.2): the committed mission (content/campaign/act4/audit.json, Easy) on Saltreach with the 2050 rules: the Null Directive (a, slot 1, idle) with its Core and Assembler at start 1 and the four leased Reactors and the search group the mission places (a Stalker and Ripper group, one Audit and two Mites), against a Fray skirmish AI at Easy (b, slot 2, start 3) behind its no-rush time and the Fray script player c (slot 3) whose four cells of stealthed Jacks and Wires stand in the town blocks. The intro says its line and starts the 24:00 window at tick 30; at 450 (0:15) the faults are logged without moving the camera, and at 900 (0:30) Varga speaks. Nobody enters a ring and nothing is marked. Run to tick 2700 (1:30), so the hashes cover the pulls and the hidden cells standing still. Needs --map-refs packages/mapkit/cli/mapRefs.ts.',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: lift.map,
  players: [
    { id: 'a', faction: 'u2050.FactionNullDirective', money: doc.setup.cash, enemies: ['b', 'c'] },
    { id: 'b', faction: 'u2050.FactionFray', money: 10000, type: 'computer', allies: ['c'], ai: { difficulty: 'easy' } },
    { id: 'c', faction: 'u2050.FactionFray', money: 0, type: 'computer' },
  ],
  objects: [
    { ref: 'acore', template: 'u2050.Core', owner: 'a', pos: [800, 800], yawDeg: 0 },
    { ref: 'aas', template: 'u2050.Assembler', owner: 'a', pos: [850, 840], yawDeg: 0 },
    { ref: 'bhq', template: 'u2050.Hideout', owner: 'b', pos: [4000, 4000], yawDeg: 0 },
  ],
  commands: [],
  run: { maxTicks: 2700 },
  expect: [
    { check: 'event', type: 'missionSay', count: 3 },
    { check: 'event', type: 'missionCamera', count: 0 },
    { check: 'event', type: 'gameOver', count: 0 },
  ],
  noRushTicks: (compileMission(doc, 'easy', undefined).setup.noRushMinutes ?? 0) * 1800,
  mission: compileMission(doc, 'easy', undefined),
};
writeFileSync(OUT, `${JSON.stringify(scenario, null, 2)}\n`);
process.stderr.write(`wrote ${OUT}; compiled hash ${scenario.mission.hash}\n`);
