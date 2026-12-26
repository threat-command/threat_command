// The campaign sweep (docs/plans/2050-kiln-buff-campaign.md step 4): every mission with Kiln in it, played by its scripted player on several seeds, to see what a balance change did to the campaign.
// Opt-in, so it is skipped in every suite run. It reports and does not judge: one `SWEEP` line per game on stderr.
//   SWEEP_MISSIONS=rail-ghosts,redcut SWEEP_SEEDS=64,1,2,3,4,5 SWEEP_DIFFICULTY=normal npx vitest run apps/game/tests/campaign/campaignSweep.headless.test.ts
// For the numbers before a change, run the same command in a copy of the tree holding the old `content/packs/u2050-rules`.
import { describe, it } from 'vitest';
import { startMission } from './missionHost';
import type { Options, Run } from './missionHost';
import { MINUTE, finalOver } from './missionDriver';
import { BootPlayer } from './bootDriver';
import { driveBurned, MILL } from './burnedOutDriver';
import { pushBore } from './deepBoreDriver';
import { massedBurn } from './firebreakDriver';
import { driveMass } from './fiveFingersDriver';
import { driveHold } from './holdTheLoadDriver';
import { huntNearest, tryEstablish } from './landfallDriver';
import { pushCrossings } from './ironTideDriver';
import { pushLien } from './lienDriver';
import { driveLift, standardPlan } from './liftDriver';
import { idsOf, objectiveStates, order } from './missionDriver';
import { driveCareful } from './pineReconDriver';
import { driveRail } from './railGhostsDriver';
import { pushHeads } from './redcutDriver';
import { driveRestore } from './restoreDriver';
import { driveLine } from './theLineDriver';
import { pushHalls } from './turbineHallDriver';

interface Player {
  minutes: number;
  options?: Partial<Options>;
  /** A fresh driver for one game: the orders given before each tick. */
  driver: () => (run: Run, tick: number) => void;
}
const every = (n: number, f: (run: Run) => void): Player['driver'] => () => (run, t) => { if (t % n === 0) f(run); };

/** Each player as the mission's own headless file plays it on Normal. 1.1 and 1.2 have a player that wins on Easy only: sweep them with SWEEP_DIFFICULTY=easy. */
const PLAYERS: Record<string, Player> = {
  landfall: { minutes: 30, options: { autopilot: true }, driver: () => {
    let tries = 0;
    return (run, t) => {
      if (t % 6 === 0 && tryEstablish(run, tries)) tries++;
      if (t >= 8 * MINUTE && t % (MINUTE / 2) === 450 && objectiveStates(run)['break'] === 'active') huntNearest(run);
    };
  } },
  ford: { minutes: 26, options: { autopilot: true }, driver: () => (run, t) => { if (t >= 6 * MINUTE && t % 150 === 0) huntNearest(run); } },
  'pine-recon': { minutes: 15, driver: () => driveCareful },
  lift: { minutes: 19, driver: () => { const plan = standardPlan({ A: 'bridge', B: 'head', C: 'head' }); return (run, t) => driveLift(run, t, plan); } },
  'five-fingers': { minutes: 30, driver: () => (run, t) => driveMass(run, t) },
  'rail-ghosts': { minutes: 14, driver: () => (run, t) => driveRail(run, t, { stops: [{ line: 'e', from: 0 }, { line: 'w', from: 145 }] }) },
  'burned-out': { minutes: 5, driver: () => (run, t) => driveBurned(run, t, MILL) },
  'turbine-hall': { minutes: 15, options: { autopilot: true }, driver: every(300, pushHalls) },
  boot: { minutes: 11, driver: () => { const player = new BootPlayer('hollow'); return (run, t) => { if (t % 30 === 0 && t > 0) player.push(run); }; } },
  lien: { minutes: 35, options: { autopilot: true }, driver: every(300, pushLien) },
  'hold-the-load': { minutes: 22, options: { autopilot: true, general: 'swarm' }, driver: () => (run, t) => { driveHold(run, t, ['cairn', 'hob']); } },
  redcut: { minutes: 20, options: { autopilot: true }, driver: every(300, pushHeads) },
  'iron-tide': { minutes: 20, options: { autopilot: true }, driver: every(300, pushCrossings) },
  'the-line': { minutes: 10, driver: () => (run, t) => { if (t % 300 === 0) driveLine(run, { train: t % 600 === 0 }); } },
  firebreak: { minutes: 15, options: { autopilot: true }, driver: () => (run, t) => massedBurn(run, t) },
  'deep-bore': { minutes: 25, options: { autopilot: true, general: 'standard' }, driver: () => (run, t) => {
    if (t === 600) order(run, idsOf(run, 'Hark').slice(0, 1), { x: 4800, y: 3600 }, 'move');
    pushBore(run, t);
  } },
  restore: { minutes: 25, options: { autopilot: true, side: 'kiln', general: 'ironclad' }, driver: () => driveRestore },
};

const list = (name: string): string[] => (process.env[name] ?? '').split(',').filter((s) => s !== '');
const MISSIONS = list('SWEEP_MISSIONS');
const SEEDS = list('SWEEP_SEEDS').map(Number);
const DIFFICULTY = (process.env['SWEEP_DIFFICULTY'] ?? 'normal') as Options['difficulty'];

describe.skipIf(MISSIONS.length === 0)('campaign sweep', () => {
  for (const id of MISSIONS) {
    for (const seed of SEEDS.length > 0 ? SEEDS : [64, 1, 2, 3, 4, 5]) {
      it(`${id} ${DIFFICULTY} seed ${seed}`, async () => {
        const p = PLAYERS[id];
        if (p === undefined) throw new Error(`no scripted player for "${id}" (known: ${Object.keys(PLAYERS).join(', ')})`);
        const run = await startMission(id, { difficulty: DIFFICULTY, seed, ...p.options });
        const drive = p.driver();
        for (let t = 0; t < p.minutes * MINUTE && finalOver(run) === undefined; t++) { drive(run, t); run.host.stepOnce(); }
        const over = finalOver(run);
        const won = over?.cause === 'mission' && over.winners.includes(1);
        process.stderr.write(`SWEEP ${id} ${DIFFICULTY} ${seed} ${won ? 'WIN' : 'LOSS'} ${(run.world.tick / MINUTE).toFixed(2)}\n`);
      }, 1_800_000);
    }
  }
});
