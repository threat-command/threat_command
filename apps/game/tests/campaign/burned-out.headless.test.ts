// Mission 2.3 "Burned Out", headless on the page's start path (docs/plans/campaign-act2.md, "Acceptance for every mission unit"): a win (a scripted player packs the Hideout and settles it in the
// far pocket), a loss (Hard, idle: the yard falls, the Hideout with it), the cost of the near pocket, the first minutes of an idle Easy game (S3) and the twist's timetable. On tests/slow-tests.txt by its glob.
import { describe, expect, it } from 'vitest';
import { lastMission } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned, timerEnd } from './missionDriver';
import { MARL, MILL, driveBurned, startBurned } from './burnedOutDriver';

const SEC = 30;
const hideoutIn = (run: Awaited<ReturnType<typeof startBurned>>, p: { x: number; y: number }) => owned(run, 1).some((o) => o.template.id === 'u2050.Hideout' && Math.hypot(o.pos.x - p.x, o.pos.y - p.y) <= 200);

describe('Burned Out headless', () => {
  it('win: Easy, a scripted player packs the Hideout and settles it at Millrace Flat: the mission ends mission-won inside 5 game minutes', async () => {
    const run = await startBurned({ difficulty: 'easy' });
    const limit = 5 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) { driveBurned(run, t, MILL); run.host.stepOnce(); }
    process.stderr.write(`[burned-out win] ended at tick ${run.world.tick}\n`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(limit);
    expect(objectiveStates(run)).toEqual({ leave: 'complete', settle: 'complete' });
    expect(hideoutIn(run, MILL)).toBe(true);
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
  }, 900_000);

  it('loss: Hard, slot 1 idle: the squads break the yard, and the mission ends lost when the Hideout falls', async () => {
    const run = await startBurned({ difficulty: 'hard' });
    const limit = 16 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[burned-out loss] ended at tick ${run.world.tick}\n`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [2], cause: 'mission' });
    expect(run.world.tick).toBeLessThan(timerEnd(run, 'noose')!); // by the lost Hideout, which nobody can rebuild, not by the noose
    expect(owned(run, 1).filter((o) => o.template.id === 'u2050.Hideout' || o.template.id === 'u2050.Caravan')).toEqual([]);
    expect(timerEnd(run, 'noose')).toBe(30 + 840 * SEC);
    expect(objectiveStates(run)).toEqual({ leave: 'active', settle: 'failed' });
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  it('S3: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00, and the Kites have crossed by then', async () => {
    const run = await startBurned({ difficulty: 'easy' });
    for (let t = 0; t < 6 * MINUTE; t++) run.host.stepOnce();
    process.stderr.write(`[burned-out S3] first damage to slot 1: ${run.contact.tick}\n`);
    expect(run.contact.tick).toBeNull();
    expect(finalOver(run)).toBeUndefined();
    expect(owned(run, 3).filter((o) => o.template.id === 'u2050.Kite')).toHaveLength(2);
  }, 900_000);

  it('twist: the first pack starts the 30 s sweep timer, the Mantis come to the nearer pocket and are not there before', async () => {
    const run = await startBurned({ difficulty: 'easy' });
    const mantis = () => owned(run, 3).filter((o) => o.template.id === 'u2050.Mantis').length;
    let packedAt = -1;
    for (let t = 0; t < 2 * MINUTE; t++) {
      driveBurned(run, t, MILL);
      run.host.stepOnce();
      if (packedAt < 0 && objectiveStates(run)['leave'] === 'complete') { packedAt = run.world.tick; expect(timerEnd(run, 'sweepIn')).toBe(packedAt + 30 * SEC); expect(mantis()).toBe(0); }
      if (packedAt >= 0 && run.world.tick === packedAt + 30 * SEC + 2) break;
    }
    expect(packedAt).toBeGreaterThan(0);
    expect(mantis()).toBe(3);
  }, 900_000);

  it('the near pocket costs: the same player settling at Marl Pit meets the sweep and the Hideout does not hold for the minute', async () => {
    const run = await startBurned({ difficulty: 'easy' });
    for (let t = 0; t < 6 * MINUTE && finalOver(run) === undefined; t++) { driveBurned(run, t, MARL); run.host.stepOnce(); }
    // the Hideout is lost to the sweep, and nobody can build another: the mission ends there, not at the noose
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(objectiveStates(run)['settle']).toBe('failed');
    expect(hideoutIn(run, MARL)).toBe(false);
    expect(run.world.tick).toBeLessThan(6 * MINUTE);
  }, 900_000);
});
