// Mission 1.5 "Dark Harbour", headless on the page's start path: a win (the autopilot builds, the army hunts the relay site once `break` opens), a loss (idle, the base falls after the cut) and a
// save and load in the middle of the power cut. On tests/slow-tests.txt like Landfall's.
import { describe, expect, it } from 'vitest';
import { lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned, timerEnd } from './missionDriver';
import { huntNearest } from './landfallDriver';

const ID = 'dark-harbour';

/** Slot 1 as the autopilot plays it, plus the scripted help: once `break` is open, every 30 s the army hunts the nearest object of the machines. */
const drive = (run: Run, tick: number): void => { if (tick % (MINUTE / 2) === 450 && objectiveStates(run)['break'] === 'active') huntNearest(run); };

describe('Dark Harbour headless', () => {
  it('win: Easy, slot 1 under the autopilot with scripted help, holds through the cut, breaks the relay site and ends mission-won inside 25 game minutes', async () => {
    const run = await startMission(ID, { difficulty: 'easy', autopilot: true });
    const limit = 25 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) { drive(run, t); run.host.stepOnce(); }
    process.stderr.write(`[dark-harbour win] ended at tick ${run.world.tick}\n`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(limit);
    expect(objectiveStates(run)).toEqual({ prepare: 'complete', hold: 'complete', break: 'complete' });
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
  }, 900_000);

  it('loss: Hard, slot 1 idle: the machines take the base after the cut, the mission ends lost', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const limit = 25 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[dark-harbour loss] ended at tick ${run.world.tick}\n`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [], cause: 'mission' });
    expect(owned(run, 1).some((o) => o.template.id === 'u2050.CommandHub')).toBe(false);
    expect(objectiveStates(run)['break']).not.toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  it('save and load: two minutes into the power cut, a checkpoint load and a replay load agree with the live game, and carry on the same', async () => {
    const live = await startMission(ID, { difficulty: 'easy', autopilot: true });
    let t = 0;
    const cutAt = 300 * 30 + 30; // `fault` ends 300 s after `open`
    for (; t < cutAt + 2 * MINUTE; t++) { drive(live, t); live.host.stepOnce(); }
    const saved = live.host.saveState();
    expect(saved.world).toBe(true);
    expect(saved.checkpoint).not.toBeNull();
    const savedStates = objectiveStates(live);
    expect(savedStates).toEqual({ prepare: 'complete', hold: 'active', break: 'hidden' });
    expect(timerEnd(live, 'power')).toBe(cutAt + 240 * 30);

    const byState = await restoreMission(ID, { difficulty: 'easy', autopilot: true }, planOf(saved, true));
    const byReplay = await restoreMission(ID, { difficulty: 'easy', autopilot: true }, planOf(saved, false));
    expect(byState.result).toMatchObject({ ok: true });
    expect(byReplay.result).toMatchObject({ ok: true });
    expect((byState.result as { fallback?: unknown }).fallback).toBeUndefined();
    for (const r of [byState, byReplay]) {
      expect(r.world.tick).toBe(saved.tick);
      expect(r.world.hash().toString(16).padStart(8, '0')).toBe(saved.hash);
      expect(r.world.controllersHash().toString(16).padStart(8, '0')).toBe(saved.controllersHash);
      expect(objectiveStates(r)).toEqual(savedStates);
      expect(r.world.mission?.()?.timers).toEqual(live.world.mission?.()?.timers);
    }

    // carry on 300 ticks: the same commands go to all three
    const worlds: Run[] = [live, byState, byReplay];
    for (let k = 0; k < 300; k++, t++) worlds.forEach((w) => { drive(w, t); w.host.stepOnce(); });
    const hashes = worlds.map((w) => [w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages))]);
    expect(hashes[1]).toEqual(hashes[0]);
    expect(hashes[2]).toEqual(hashes[0]);
  }, 900_000);
});
