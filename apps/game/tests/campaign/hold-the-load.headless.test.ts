// Mission 4.5 "Hold the Load", headless on the page's start path: wins on Easy and Normal (the autopilot builds and fights, the driver sends the army to each green a strike names), the Hard loss by the
// nodes (slot 1 idle, the strikes take the unguarded greens), the first six minutes of an idle Easy game (S3), the timetable the file promises, and a save and load in the middle of the hold.
// On tests/slow-tests.txt by its glob.
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned, timerEnd } from './missionDriver';
import { ID, NODES, STRIKES, driveHold, nodesHeld } from './holdTheLoadDriver';

type Difficulty = 'easy' | 'normal' | 'hard';
/** The bell (minutes) on each difficulty, as the plan names it. */
const BELL: Record<Difficulty, number> = { easy: 20, normal: 21, hard: 22 };
const GENERAL = 'swarm';

/** Slot 1 as the autopilot plays it, plus the scripted defence (`driveHold`). */
const drive = (run: Run, tick: number, give: string[] = []): void => { driveHold(run, tick, give); };
/** The greens a player writes off on Normal: the army cannot be on both sides of the frozen lake in two minutes, so it keeps the near pair and the west side and gives up the east side's far greens. */
const GIVE: Record<Difficulty, string[]> = { easy: [], normal: ['cairn', 'hob'], hard: [] };

describe('Hold the Load headless', () => {
  for (const difficulty of ['easy', 'normal'] as const) {
    it(`win: ${difficulty}, slot 1 under the autopilot with the scripted defence keeps three nodes to the bell and ends mission-won at ${BELL[difficulty]}:00`, async () => {
      const run = await startMission(ID, { difficulty, autopilot: true, general: GENERAL });
      const limit = (BELL[difficulty] + 1) * MINUTE;
      const lost: Record<string, number> = {};
      for (let t = 0; t < limit && finalOver(run) === undefined; t++) {
        drive(run, t, GIVE[difficulty]);
        run.host.stepOnce();
        if (t % 30 === 0) { const held = nodesHeld(run); for (const n of NODES) if (!held.includes(n) && lost[n] === undefined) lost[n] = Number((run.world.tick / MINUTE).toFixed(2)); }
      }
      const over = finalOver(run);
      process.stderr.write(`[hold-the-load win ${difficulty}] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), nodes held ${JSON.stringify(nodesHeld(run))}, lost at ${JSON.stringify(lost)}\n`);
      expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
      expect(run.world.tick).toBeLessThanOrEqual(limit);
      expect(run.world.tick).toBeGreaterThanOrEqual(BELL[difficulty] * MINUTE);
      expect(nodesHeld(run).length).toBeGreaterThanOrEqual(3);
      expect(objectiveStates(run)['hold']).toBe('complete');
      expect(run.world.mission?.()?.ended).toBe('win');
      expect(lastMission(run.messages)?.ended).toBe('win');
      expect(gameOverOf(run.messages)?.stats.map((s) => s.player)).toEqual([1, 2]);
    }, 1_800_000);
  }

  it('loss: Hard, slot 1 idle: the strikes and Argent take the unguarded nodes and the mission ends lost on the nodes, before the bell', async () => {
    const run = await startMission(ID, { difficulty: 'hard', general: GENERAL });
    const limit = (BELL.hard + 1) * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[hold-the-load loss] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), nodes held ${JSON.stringify(nodesHeld(run))}\n`);
    const over = finalOver(run);
    expect(over).toMatchObject({ over: true, cause: 'mission' });
    expect(over!.winners).not.toContain(1);
    expect(run.world.tick).toBeLessThan(BELL.hard * MINUTE);
    expect(nodesHeld(run).length).toBeLessThan(3);
    expect(objectiveStates(run)['hold']).toBe('failed');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 1_800_000);

  it('first contact: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00, and the first strike comes after it', async () => {
    const run = await startMission(ID, { difficulty: 'easy', general: GENERAL });
    for (let t = 0; t < 12 * MINUTE && run.contact.tick === null; t++) run.host.stepOnce();
    process.stderr.write(`[hold-the-load contact easy] first damage to slot 1 at ${run.contact.tick} (${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2)} min)\n`);
    expect(run.contact.tick).not.toBeNull();
    expect(run.contact.tick!).toBeGreaterThanOrEqual(6 * MINUTE);
  }, 900_000);

  it('timetable: each strike is warned 45 s before it launches (the joint strike 60 s), the first at 6:00 / 5:30 / 5:00, then every 2:00, the joint strike at 14:00 / 13:00 / 12:00 and the bell at 20:00 / 21:00 / 22:00', async () => {
    const want: Record<Difficulty, { first: number; joint: number }> = { easy: { first: 360, joint: 840 }, normal: { first: 330, joint: 780 }, hard: { first: 300, joint: 720 } };
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const run = await startMission(ID, { difficulty, general: GENERAL });
      for (let k = 0; k < 40; k++) run.host.stepOnce();
      const t0 = 30; // the timers start when the `open` trigger fires, at game second 1 (tick 30)
      const secs = (id: string): number => (timerEnd(run, id)! - t0) / 30;
      const first = want[difficulty].first;
      STRIKES.slice(0, 4).forEach((s, i) => {
        expect(secs(s.go)).toBeCloseTo(first + 120 * i, -1);
        expect(secs(s.go) - secs(s.warn)).toBeCloseTo(45, 0);
      });
      const joint = STRIKES[4]!;
      expect(secs(joint.go)).toBeCloseTo(want[difficulty].joint, -1);
      expect(secs(joint.go) - secs(joint.warn)).toBeCloseTo(60, 0);
      expect(secs('bell')).toBeCloseTo(BELL[difficulty] * 60, -1);
    }
  }, 300_000);

  it('save and load: in the middle of the joint strike (a quarter minute after the three columns spawn), a checkpoint load and a replay load agree with the live game and carry on the same', async () => {
    const o = { difficulty: 'easy' as const, autopilot: true, general: GENERAL };
    const live = await startMission(ID, o);
    let t = 0;
    for (; t < 14.25 * MINUTE; t++) { drive(live, t); live.host.stepOnce(); }
    expect(live.world.tick).toBeGreaterThan(timerEnd(live, 'goJoint')!);
    expect(owned(live, 5).length).toBeGreaterThan(0);
    expect(objectiveStates(live)['hold']).toBe('active');
    expect(timerEnd(live, 'bell')).toBeDefined();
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
      expect(nodesHeld(r)).toEqual(nodesHeld(live));
    }

    // carry on 300 ticks: the same orders go to all three
    const worlds: Run[] = [live, byState, byReplay];
    for (let k = 0; k < 300; k++, t++) worlds.forEach((w) => { drive(w, t); w.host.stepOnce(); });
    const seen = worlds.map((w) => [w.world.tick, w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages))]);
    process.stderr.write(`[hold-the-load save/load] saved at tick ${saved.tick}, carried on to ${live.world.tick}, ${owned(live, 1).length} objects\n`);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  }, 1_800_000);
});
