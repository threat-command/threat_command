// Writes the shape of packages/sim/scenarios/u2050/mission/burned-out-probe.json from the committed mission (content/campaign/act2/burned-out.json, Easy), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/burned-out-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act2/burned-out-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/burned-out-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act2/burned-out.json', 'utf8')) as MissionDoc;
/** The same Hollow Pines the Act 1 probe pins. */
const pine = JSON.parse(readFileSync('packages/sim/scenarios/u2050/mission/pine-recon-probe.json', 'utf8')) as { map: unknown };

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.burned-out-probe',
  description: 'Campaign mission 2.3 Burned Out (docs/plans/campaign-act2.md section 2): the committed mission (content/campaign/act2/burned-out.json, Easy) on Hollow Pines with the 2050 rules: the Fray (a, slot 1) with a Hideout at start 1 and the units and Camp the mission places, against a Kiln skirmish AI at Easy (b, slot 2, start 2) and the Argent script player c (slot 3). The scripted player packs the Hideout at tick 60 (it stands as a Caravan by about tick 240); the packed trigger completes `leave`, starts the 30 s sweep timer and says its two lines; the mission starts the noose at tick 30, sends the Kites over at 45 s and pans to both pockets; the sweep spawns at the ridge gate and heads for the nearer pocket once its timer runs out (tick 1141). Run to tick 1620, so the hashes cover the first pack, the sweep spawn and the Kite pass with the camera moving to both pockets. Needs --map-refs packages/mapkit/cli/mapRefs.ts.',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: pine.map,
  players: [
    { id: 'a', faction: 'u2050.FactionFray', money: 1500, enemies: ['b', 'c'] },
    { id: 'b', faction: 'u2050.FactionKiln', money: 10000, type: 'computer', allies: ['c'], ai: { difficulty: 'easy' } },
    { id: 'c', faction: 'u2050.FactionArgent', money: 0, type: 'computer' },
  ],
  objects: [
    { ref: 'ahq', template: 'u2050.Hideout', owner: 'a', pos: [720, 720], yawDeg: 0 },
    { ref: 'at', template: 'u2050.Tinker', owner: 'a', pos: [770, 700], yawDeg: 0 },
    { ref: 'bhq', template: 'u2050.CommandBunker', owner: 'b', pos: [2480, 2480], yawDeg: 90 },
    { ref: 'br', template: 'u2050.Rigger', owner: 'b', pos: [2420, 2440], yawDeg: 90 },
  ],
  commands: [{ tick: 60, player: 'a', type: 'specialPower', objects: ['ahq'], power: 'u2050.Ability_HideoutPack' }],
  run: { maxTicks: 1620 },
  expect: [
    { check: 'event', type: 'missionSay', count: 6 },
    { check: 'event', type: 'missionObjective', count: 1, minTick: 241, maxTick: 241 },
    { check: 'event', type: 'missionSay', count: 1, minTick: 1141, maxTick: 1141 },
    { check: 'event', type: 'gameOver', count: 0 },
  ],
  noRushTicks: (compileMission(doc, 'easy', undefined).setup.noRushMinutes ?? 0) * 1800,
  mission: compileMission(doc, 'easy', undefined),
};
writeFileSync(OUT, `${JSON.stringify(scenario, null, 2)}\n`);
process.stderr.write(`wrote ${OUT}; compiled hash ${scenario.mission.hash}\n`);
