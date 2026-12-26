// Mission 2.4 "Turbine Hall", headless on the page's start path: a win (the autopilot builds and fights, the driver takes the halls and holds three for three minutes), a loss (idle on Hard, the base falls),
// the first minute of first contact on Easy (idle), and a save and load in the middle of the hold. On tests/slow-tests.txt like Act 1's.
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned, timerEnd } from './missionDriver';
import { ID, hallsOf, pushHalls } from './turbineHallDriver';

const heldHalls = (run: Run): number => hallsOf(run).filter((o) => o.owner === 1).length;

/** Slot 1 as the autopilot plays it, plus the scripted push (`pushHalls`): every 10 s the army goes for the nearest hall it does not hold, and the Partisans take it. */
const drive = (run: Run, tick: number): void => { if (tick % 300 === 0) pushHalls(run); };

describe('Turbine Hall headless', () => {
  it('win: Easy, slot 1 under the autopilot with the scripted push, holds three halls for three minutes and ends mission-won inside 15 game minutes', async () => {
    const run = await startMission(ID, { difficulty: 'easy', autopilot: true });
    const limit = 15 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) { drive(run, t); run.host.stepOnce(); }
    const over = finalOver(run);
    process.stderr.write(`[turbine-hall win] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), halls held ${heldHalls(run)}\n`);
    expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(limit);
    expect(objectiveStates(run)).toEqual({ hold: 'complete' });
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
    expect(gameOverOf(run.messages)?.stats.map((s) => s.player)).toEqual([1, 2, 3]);
  }, 900_000);

  it('loss: Hard, slot 1 idle: the Argent and Kiln AIs take the base and the mission ends lost', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const limit = 25 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[turbine-hall loss] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min)\n`);
    const over = finalOver(run);
    expect(over).toMatchObject({ over: true, cause: 'mission' });
    expect(over!.winners).not.toContain(1);
    expect(owned(run, 1).some((o) => o.template.id === 'u2050.Hideout')).toBe(false);
    expect(objectiveStates(run)['hold']).not.toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  it('first contact: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < 12 * MINUTE && run.contact.tick === null; t++) run.host.stepOnce();
    process.stderr.write(`[turbine-hall contact easy] first damage to slot 1 at ${run.contact.tick} (${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2)} min)\n`);
    expect(run.contact.tick).not.toBeNull();
    expect(run.contact.tick!).toBeGreaterThanOrEqual(6 * MINUTE);
  }, 900_000);

  it('save and load: a minute into the hold, a checkpoint load and a replay load agree with the live game and carry on the same', async () => {
    const o = { difficulty: 'easy' as const, autopilot: true };
    const live = await startMission(ID, o);
    let heldAt: number | null = null;
    let t = 0;
    for (; t < 25 * MINUTE; t++) {
      drive(live, t);
      live.host.stepOnce();
      if (heldAt === null && heldHalls(live) >= 3) heldAt = live.world.tick;
      if (heldAt !== null && live.world.tick >= heldAt + MINUTE) break;
    }
    expect(heldAt).not.toBeNull();
    expect(objectiveStates(live)).toEqual({ hold: 'active' });
    expect(timerEnd(live, 'hold')).toBeDefined();
    const saved = live.host.saveState();
    expect(saved.world).toBe(true);
    expect(saved.checkpoint).not.toBeNull();
    const savedStates = objectiveStates(live);
    const savedTimers = live.world.mission?.()?.timers;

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
      expect(r.world.mission?.()?.timers).toEqual(savedTimers);
      expect(lastMission(r.messages)).toEqual(lastMission(live.messages));
    }

    // carry on 300 ticks: the same orders go to all three
    const worlds: Run[] = [live, byState, byReplay];
    for (let k = 0; k < 300; k++, t++) worlds.forEach((w) => { drive(w, t); w.host.stepOnce(); });
    const seen = worlds.map((w) => [w.world.tick, w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages))]);
    process.stderr.write(`[turbine-hall save/load] saved at tick ${saved.tick}, carried on to ${live.world.tick}\n`);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  }, 900_000);
});
