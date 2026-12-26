// Mission 2.2 "Rail Ghosts" (docs/plans/campaign-act2.md section 2), headless on the page's start path: a win (the strike group waits in the east line's cutting and wrecks the 1:30, 3:30 and 5:30 trains, Easy),
// the two ways to lose on Hard (idle, so the armoured train comes up the road and takes the group; or hiding until the timetable ends), S3 (nothing of slot 1 is damaged before 2:00 while idle, Easy),
// the Cache that packs into a Caravan, and the first-minute beats. Needs E1's `atLeast` and E2's validator (a508f408d). On tests/slow-tests.txt through its `*.headless.test.ts` name.
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, startMission } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned, timerEnd } from './missionDriver';
import { EASY_PLAN, TIMETABLE, caravan, driveHide, driveRail, haulers, packCache, strike } from './railGhostsDriver';

const startRail = (o: { difficulty: 'easy' | 'normal' | 'hard' }) => startMission('rail-ghosts', o);
const log = (s: string): void => void process.stderr.write(`${s}\n`);
const LAST = { easy: 825, normal: 795, hard: 720 };
const id = (o: { template: { id: string } }): string => o.template.id.slice('u2050.'.length);

describe('Rail Ghosts headless', () => {
  it('win: Easy, the strike group in the east cutting wrecks three trains, ends mission-won inside 10 game minutes', async () => {
    const run = await startRail({ difficulty: 'easy' });
    const limit = 10 * MINUTE;
    const downAt: number[] = [];
    let wreckedBefore = 0;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) {
      driveRail(run, t, EASY_PLAN); run.host.stepOnce();
      if (t % 30 === 0) { const alive = haulers(run).length; if (alive < wreckedBefore) downAt.push(run.world.tick); wreckedBefore = alive; }
    }
    log(`[rail-ghosts win] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), strike group left ${strike(run).length} of 20, first damage to slot 1 at ${String(run.contact.tick)}`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(limit);
    expect(objectiveStates(run)).toMatchObject({ trains: 'complete' });
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
    // the win is the trains: the strike group did not need to be spared, but it was not wiped out either
    expect(strike(run).length).toBeGreaterThanOrEqual(10);
    // the first train leaves at 2:15 and was taken in the cutting (its haulers were wrecked before the 4:15 departure)
    expect(downAt[0]).toBeGreaterThan(135 * 30);
    expect(downAt[0]).toBeLessThan(255 * 30);
  }, 900_000);

  // Kaiya's Normal run: she could not tell how many trains she had, and one truck slipping out spoiled a whole one.
  it('Normal: east then west wins, the view counts the convoys wrecked, and one counts with a single truck or escort still standing', async () => {
    const run = await startRail({ difficulty: 'normal' });
    const tally = () => run.world.mission?.()?.objectives.find((o) => o.id === 'trains')?.tally;
    run.host.stepOnce();
    expect(tally()).toEqual({ done: 0, need: 4 });
    let survivorCounted = false;
    for (let t = 1; t < 13 * MINUTE && finalOver(run) === undefined; t++) {
      driveRail(run, t, { stops: [{ line: 'e', from: 0 }, { line: 'w', from: 145 }] }); run.host.stepOnce();
      if (t % 30 !== 0) continue;
      const left = (run.world.missionState?.teams ?? []).filter((x) => /^train\d$/.test(x.id) && x.members.length > 0)
        .map((x) => x.members.filter((m) => owned(run, 2).some((o) => o.id === m && (o.slots.body?.health ?? 0) > 0)).length);
      expect(tally()!.done).toBe(left.filter((n) => n <= 1).length);
      if (left.includes(1)) survivorCounted = true;
    }
    expect(survivorCounted).toBe(true);
    expect(tally()).toEqual({ done: 4, need: 4 });
    expect(finalOver(run)).toMatchObject({ winners: [1], cause: 'mission' });
  }, 900_000);

  it('loss: Hard, slot 1 idle: the armoured train comes up the road at 10:00 and takes the strike group, before the timetable ends', async () => {
    const run = await startRail({ difficulty: 'hard' });
    for (let t = 0; t < 40; t++) run.host.stepOnce();
    expect(timerEnd(run, 'last')).toBe(LAST.hard * 30 + 30); // started by `open`, at 1 s
    const limit = (LAST.hard + 60) * 30;
    let armouredAt = -1;
    for (let t = 40; t < limit && finalOver(run) === undefined; t++) {
      run.host.stepOnce();
      if (armouredAt < 0 && owned(run, 2).some((o) => id(o) === 'Thresher')) armouredAt = run.world.tick;
    }
    log(`[rail-ghosts loss] Hard idle ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), armoured train spawned at ${armouredAt}, strike group left ${strike(run).length}, first damage ${String(run.contact.tick)}`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [], cause: 'mission' });
    expect(armouredAt).toBeGreaterThanOrEqual(600 * 30);
    expect(armouredAt).toBeLessThanOrEqual(600 * 30 + 60);
    expect(run.world.tick).toBeGreaterThan(armouredAt);
    expect(run.world.tick).toBeLessThan(timerEnd(run, 'last') ?? 0);
    expect(objectiveStates(run)).toMatchObject({ trains: 'failed' });
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  it('loss: Hard, the group and the Cache hide in the south yard: nothing finds them, and the run ends lost on the exact tick `last` ends', async () => {
    const run = await startRail({ difficulty: 'hard' });
    for (let t = 0; t < 40; t++) { driveHide(run, t); run.host.stepOnce(); }
    const last = timerEnd(run, 'last')!;
    expect(last).toBe(LAST.hard * 30 + 30);
    for (let t = 40; t < (LAST.hard + 60) * 30 && finalOver(run) === undefined; t++) { driveHide(run, t); run.host.stepOnce(); }
    log(`[rail-ghosts hide] ended at tick ${run.world.tick}, strike group left ${strike(run).length}, ${caravan(run).map(id).join(',')}, first damage ${String(run.contact.tick)}`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [], cause: 'mission' });
    expect(run.world.tick).toBe(last);
    expect(strike(run).length).toBeGreaterThanOrEqual(15);
    expect(caravan(run).map(id)).toEqual(['Caravan']);
    expect(objectiveStates(run)).toMatchObject({ trains: 'failed' });
    expect(run.world.mission?.()?.ended).toBe('lose');
  }, 900_000);

  it('S3: Easy, slot 1 idle: nothing of slot 1 is damaged before 2:00, and the first train (haulers only) leaves at 2:15, not before, and runs its line', async () => {
    const run = await startRail({ difficulty: 'easy' });
    let firstTrain = -1;
    for (let t = 0; t < 140 * 30; t++) { run.host.stepOnce(); if (firstTrain < 0 && haulers(run).length > 0) firstTrain = run.world.tick; }
    log(`[rail-ghosts S3] at 2:20: first damage to slot 1 ${String(run.contact.tick)}, ${haulers(run).length} haulers on the line`);
    expect(run.contact.tick).toBeNull();
    // 2:15: the first train is on the board and rolling (four Haulers, no escort), and the ring towers stand
    expect(haulers(run).length).toBe(4);
    expect(owned(run, 2).filter((o) => id(o) === 'Hark')).toHaveLength(2);
    expect(firstTrain).toBeGreaterThanOrEqual(135 * 30);
    expect(firstTrain).toBeLessThanOrEqual(135 * 30 + 3);
    // the board now counts down to the second train, at 3:15
    expect(timerEnd(run, 'next')).toBeGreaterThanOrEqual(195 * 30);
    expect(timerEnd(run, 'next')).toBeLessThanOrEqual(195 * 30 + 3);
  }, 900_000);

  it('the Cache packs into a Caravan, moves, and unpacks into a Cache where it is parked', async () => {
    const run = await startRail({ difficulty: 'easy' });
    expect(caravan(run).map(id)).toEqual(['Cache']);
    packCache(run);
    for (let t = 0; t < 400; t++) run.host.stepOnce();
    expect(caravan(run).map(id)).toEqual(['Caravan']);
    run.host.handle({ t: 'command', command: { type: 'move', player: 1, objects: caravan(run).map((o) => o.id), to: { x: 3000, y: 1200 } } });
    for (let t = 0; t < 700; t++) run.host.stepOnce();
    run.host.handle({ t: 'command', command: { type: 'specialPower', player: 1, objects: caravan(run).map((o) => o.id), power: 'u2050.Ability_CaravanUnpack' } as never });
    for (let t = 0; t < 400; t++) run.host.stepOnce();
    const [c] = caravan(run);
    expect(c && id(c)).toBe('Cache');
    expect(Math.hypot(c!.pos.x - 3000, c!.pos.y - 1200)).toBeLessThan(60);
    expect(gameOverOf(run.messages)).toBeUndefined();
  }, 900_000);
});
