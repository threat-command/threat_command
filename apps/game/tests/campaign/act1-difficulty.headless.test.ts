// Act 1 (missions 1.1 to 1.5) on Normal: the same scripted player that wins each mission on Easy (see each mission's own headless file) must win it on Normal too (1.3 needs a more careful player, `driveCareful`; 1.1 and 1.2 are not proven on Normal and are skipped there). Easy stays covered by those
// files. Set ACT1_DIFFICULTY=easy or hard to probe another difficulty with the same players; Hard is report-only. On tests/slow-tests.txt.
import { describe, expect, it } from 'vitest';
import { startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates } from './missionDriver';
import { huntNearest, tryEstablish } from './landfallDriver';
import { Assault } from './assaultDriver';
import { driveCareful, driveLantern } from './pineReconDriver';
import { driveLift, standardPlan } from './liftDriver';

type D = 'easy' | 'normal' | 'hard';
const DIFFICULTY = (process.env['ACT1_DIFFICULTY'] ?? 'normal') as D;

/** One game of `id` at `DIFFICULTY` under the Easy-win script, to the end or `limit` ticks: slot 1 must win by the mission, with `goals` complete. */
async function win(id: string, limit: number, goals: string[], step: (run: Run, t: number) => void, autopilot = false): Promise<void> {
  const run = await startMission(id, { difficulty: DIFFICULTY, ...(autopilot ? { autopilot } : {}) });
  for (let t = 0; t < limit && finalOver(run) === undefined; t++) { step(run, t); run.host.stepOnce(); }
  const over = finalOver(run);
  process.stderr.write(`[act1 ${id} ${DIFFICULTY}] ${over === undefined ? 'no result' : `winners ${JSON.stringify(over.winners)} cause ${over.cause}`} at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min) ${JSON.stringify(objectiveStates(run))}\n`);
  expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
  expect(objectiveStates(run)).toMatchObject(Object.fromEntries(goals.map((g) => [g, 'complete'])));
}

describe(`Act 1 winnable on ${DIFFICULTY} (scripted player, headless)`, () => {
  // Not dependable on Normal: over five seeds the massed attack won 0 of 5 with an army of 14 and 1 of 5 with 24; docs/plans/campaign-act1.md section 10. Goes to a playtest.
  it.skipIf(DIFFICULTY === 'normal')('1.1 Landfall', async () => {
    let tries = 0;
    const army = new Assault(8 * MINUTE, 14, 0, true); // against the full Kiln AI single units die one by one: gather 14, then go together
    await win('landfall', 30 * MINUTE, ['establish', 'hold', 'break'], (run, t) => {
      if (t % 6 === 0 && tryEstablish(run, tries)) tries++;
      if (DIFFICULTY !== 'easy') army.drive(run, t);
      else if (t >= 8 * MINUTE && t % (MINUTE / 2) === 450 && objectiveStates(run)['break'] === 'active') huntNearest(run);
    }, true);
  }, 1_800_000);

  // Not proven on Normal: the autopilot's base seals its own barracks (bug 44a6y), so the army never leaves home; docs/plans/campaign-act1.md section 10. Goes to a playtest.
  it.skipIf(DIFFICULTY === 'normal')('1.2 The Ford', async () => {
    const relief = { easy: 6, normal: 9, hard: 10 }[DIFFICULTY] * MINUTE; // the army holds until its relief column lands, then hunts
    await win('ford', 25 * MINUTE, ['hold', 'cross'], (run, t) => { if (t >= relief && t % 150 === 0) huntNearest(run); }, true);
  }, 1_800_000);

  it('1.3 Pine Recon', async () => {
    await win('pine-recon', 15 * MINUTE, ['markA', 'markB', 'markC'], (run, t) => (DIFFICULTY === 'easy' ? driveLantern(run, t) : driveCareful(run, t)));
  }, 900_000);

  it('1.4 Lift', async () => {
    const plan = standardPlan({ A: 'bridge', B: 'head', C: 'head' });
    await win('lift', 19 * MINUTE, ['quota'], (run, t) => driveLift(run, t, plan));
  }, 900_000);

  it('1.5 Dark Harbour', async () => {
    await win('dark-harbour', 25 * MINUTE, ['prepare', 'hold', 'break'], (run, t) => {
      if (t % (MINUTE / 2) === 450 && objectiveStates(run)['break'] === 'active') huntNearest(run);
    }, true);
  }, 1_800_000);
});
