// Writes the shape of packages/sim/scenarios/u2050/mission/five-fingers-probe.json from the committed mission (content/campaign/act2/five-fingers.json, Easy), without its hashes (the pack is found with --packs content/packs).
// Then: npm run scenario -- packages/sim/scenarios/u2050/mission/five-fingers-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act2/five-fingers-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';

const OUT = 'packages/sim/scenarios/u2050/mission/five-fingers-probe.json';
const doc = JSON.parse(readFileSync('content/campaign/act2/five-fingers.json', 'utf8')) as MissionDoc;
/** The same Marrowdyke the P1 witness pins. */
const witness = JSON.parse(readFileSync('packages/sim/scenarios/u2050/witness/jack-witness-marrowdyke.json', 'utf8')) as { map: unknown };

const scenario = {
  schema: 'gen.scenario/6',
  id: 'u2050.mission.five-fingers-probe',
  description: 'Campaign mission 2.1 Five Fingers (docs/plans/campaign-act2.md, M2.1): the committed mission (content/campaign/act2/five-fingers.json, Easy) on Marrowdyke with the 2050 rules: the Fray (a, slot 1) with a Hideout and a Tinker at start 3 and the mission\'s camp crew and four Jacks, a Kiln skirmish AI at Easy (b, slot 2) at start 1 behind its no-rush time, and the Kiln script player c (slot 3) whose five motor pools the mission spawns at 30 ticks. The mission\'s theft switch (setup.overrideTheft) is written at the start. `open` says the intro at 30 ticks and `pull` says Haskett\'s line and pans to the first pool at 450 ticks. The first steal: a Jack (pj) placed at the north yard presses the Override on a Kiln Hauler (ph) at 1400, after its 45 second reload, and the Hauler is Fray\'s at 1450. Run to tick 1500, so the hashes cover the switch, the pools and their guards, the camp, and the first steal. Needs --map-refs packages/mapkit/cli/mapRefs.ts.',
  ruleset: { pack: 'u2050-rules', schema: '^6' },
  seed: 64,
  map: witness.map,
  players: [
    { id: 'a', faction: 'u2050.FactionFray', money: doc.setup.cash, enemies: ['b', 'c'] },
    { id: 'b', faction: 'u2050.FactionKiln', money: 10000, type: 'computer', allies: ['c'], ai: { difficulty: 'easy' } },
    { id: 'c', faction: 'u2050.FactionKiln', money: 0, type: 'computer' },
  ],
  objects: [
    { ref: 'ahq', template: 'u2050.Hideout', owner: 'a', pos: [4000, 4000], yawDeg: 0 },
    { ref: 'at', template: 'u2050.Tinker', owner: 'a', pos: [4079, 3992], yawDeg: 0 },
    { ref: 'bhq', template: 'u2050.CommandBunker', owner: 'b', pos: [800, 800], yawDeg: 0 },
    { ref: 'br', template: 'u2050.Rigger', owner: 'b', pos: [860, 760], yawDeg: 0 },
    { ref: 'pj', template: 'u2050.Jack', owner: 'a', pos: [2300, 3420], yawDeg: 0 },
    { ref: 'ph', template: 'u2050.Hauler', owner: 'c', pos: [2330, 3470], yawDeg: 0 },
  ],
  commands: [{ tick: 1400, player: 'a', type: 'specialPower', objects: ['pj'], power: 'u2050.Ability_JackJackOverride', target: 'ph' }],
  run: { maxTicks: 1500 },
  expect: [
    { check: 'event', type: 'missionSay', count: 2 },
    { check: 'event', type: 'missionObjective', count: 0 },
    { check: 'owner', ref: 'ph', is: 'c', atTick: 1390 },
    { check: 'owner', ref: 'ph', is: 'a', atTick: 1450 },
    { check: 'event', type: 'gameOver', count: 0 },
  ],
  noRushTicks: (compileMission(doc, 'easy', undefined).setup.noRushMinutes ?? 0) * 1800,
  mission: compileMission(doc, 'easy', undefined),
};
writeFileSync(OUT, `${JSON.stringify(scenario, null, 2)}\n`);
process.stderr.write(`wrote ${OUT}; compiled hash ${scenario.mission.hash}\n`);
