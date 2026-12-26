// Mission 4.3 "Lien", headless on the page's start path: a win on Easy and on Normal (the autopilot builds and fights, the driver takes the army to the north-west lien and then into
// Argent's yard, and one of the two AIs is defeated); a loss on Hard with slot 1 idle, by the joint offensives; the first minutes of an idle Easy game (nothing of slot 1 damaged before 6:00);
// and a save and load while the north-west hold is running. On tests/slow-tests.txt by its glob.
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, timerEnd } from './missionDriver';
import { ID, pushLien } from './lienDriver';
import type { MissionDifficulty } from '../../../../packages/packs/src/mission';

const PUSH_EVERY = 300; // the driver's orders: every 10 s
const holdRunning = (run: Run): boolean => objectiveStates(run).lienA !== 'complete' && timerEnd(run, 'holdA') !== undefined;

/** A scripted game on one difficulty: the autopilot on slot 1 and the driver's push every 10 s, until the mission is over or the limit. */
async function winOn(difficulty: MissionDifficulty, limitMinutes: number) {
  const run = await startMission(ID, { difficulty, autopilot: true });
  for (let t = 0; t < limitMinutes * MINUTE && finalOver(run) === undefined; t++) {
    if (t % PUSH_EVERY === 0) pushLien(run);
    run.host.stepOnce();
  }
  process.stderr.write(`[lien win ${difficulty}] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), lienA ${objectiveStates(run).lienA}\n`);
  return { run, over: finalOver(run) };
}

describe('Lien headless', () => {
  it('win: Easy, the scripted game defeats one AI inside 25 game minutes; the north-west lien is called on the way', async () => {
    const { run, over } = await winOn('easy', 25);
    expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(25 * MINUTE);
    expect(objectiveStates(run).defeat).toBe('complete');
    expect(objectiveStates(run).lienA).toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
    expect(gameOverOf(run.messages)?.stats.map((s) => s.player)).toEqual([1, 2, 3]);
  }, 1_800_000);

  it('win: Normal, the scripted game defeats one AI inside 35 game minutes (the Normal knobs: Kiln at easy, the relief and the offensives at Easy size, a 75 s cut)', async () => {
    const { run, over } = await winOn('normal', 35);
    expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(35 * MINUTE);
    expect(objectiveStates(run).defeat).toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('win');
  }, 1_800_000);

  it('loss: Hard, slot 1 idle: the joint offensives reach the base and it is lost (not by the AIs: the first offensive lands at 7:00, the mission ends lost by then or soon after, with the defeat objective still open)', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const limit = 25 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    const over = finalOver(run);
    process.stderr.write(`[lien loss hard] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min)\n`);
    expect(over).toMatchObject({ over: true, cause: 'mission' });
    expect(over!.winners).not.toContain(1);
    expect(run.world.tick).toBeGreaterThanOrEqual(7 * MINUTE);
    expect(objectiveStates(run).defeat).toBe('active');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 1_800_000);

  it('first contact: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < 7 * MINUTE && run.contact.tick === null && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[lien contact easy] first damage to slot 1 at ${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2) + ' min'}\n`);
    expect(run.contact.tick === null || run.contact.tick >= 6 * MINUTE).toBe(true);
  }, 900_000);

  it('save and load: during the north-west hold, a checkpoint load and a replay load agree with the live game and carry on the same', async () => {
    const o = { difficulty: 'easy' as const, autopilot: true };
    const live = await startMission(ID, o);
    // run until the hold has been going for 10 s (the timer's end is 30 s after it began, so 20 s remain)
    let holdAt: number | null = null;
    for (let t = 0; t < 10 * MINUTE && holdAt === null; t++) {
      if (t % PUSH_EVERY === 0) pushLien(live);
      live.host.stepOnce();
      const end = timerEnd(live, 'holdA');
      if (holdRunning(live) && end !== undefined && end - live.world.tick <= 20 * 30) holdAt = live.world.tick;
    }
    expect(holdAt).not.toBeNull();
    expect(objectiveStates(live).lienA).toBe('active');
    const saved = live.host.saveState();
    expect(saved.world).toBe(true);
    expect(saved.checkpoint).not.toBeNull();
    const savedStates = objectiveStates(live);
    const savedHold = timerEnd(live, 'holdA');

    const byState = await restoreMission(ID, o, planOf(saved, true));
    const byReplay = await restoreMission(ID, o, planOf(saved, false));
    expect(byState.result).toMatchObject({ ok: true });
    expect(byReplay.result).toMatchObject({ ok: true });
    expect((byState.result as { fallback?: unknown }).fallback).toBeUndefined();
    for (const r of [byState, byReplay]) {
      expect(r.world.tick).toBe(saved.tick);
      expect(r.world.hash().toString(16).padStart(8, '0')).toBe(saved.hash);
      expect(r.world.controllersHash().toString(16).padStart(8, '0')).toBe(saved.controllersHash);
      expect(objectiveStates(r)).toEqual(savedStates);
      expect(timerEnd(r, 'holdA')).toBe(savedHold);
      expect(lastMission(r.messages)).toEqual(lastMission(live.messages));
    }

    // carry on 300 ticks with the same orders to all three: the army holds the lien
    const worlds: Run[] = [live, byState, byReplay];
    for (let k = 0; k < 300; k++) worlds.forEach((w) => w.host.stepOnce());
    const seen = worlds.map((w) => [w.world.tick, w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages))]);
    process.stderr.write(`[lien save/load] saved at tick ${saved.tick} (hold ends ${savedHold}), carried on to ${live.world.tick}\n`);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  }, 900_000);
});
