// Mission 1.1 "Landfall" on Redcut Quarry, headless on the page's start path (docs/plans/campaign-rework.md sections 2.1 and 5.2): a win with the power surge, a loss, the first-contact times
// by difficulty (S3), the haul-yard choice, and a mid-mission save and load. It is on tests/slow-tests.txt: each game is minutes of game time through `SimHost`.
import { describe, expect, it } from 'vitest';
import type { MissionDifficulty } from '../../../../packages/packs/src/mission';
import { gameOverOf, lastMission, planOf, restoreLandfall, startLandfall } from './landfallHost';
import type { Run } from './landfallHost';
import { captureWith, huntNearest, tryEstablish } from './landfallDriver';
import { MINUTE, finalOver, objectiveStates, owned } from './missionDriver';

/** Slot 1 as the autopilot plays it, plus the scripted help: the Depot `established` wants, and from minute 8 on (when the Kiln AI's no-rush ends; a hunt inside it loses the army to the pit), once `break` is active, the army hunts the nearest Kiln object (the pit first) every 30 s. */
function drive(run: Run, tick: number, state: { tries: number }): void {
  if (tick % 6 === 0 && tryEstablish(run, state.tries)) state.tries++;
  if (tick >= 8 * MINUTE && tick % (MINUTE / 2) === 450 && objectiveStates(run)['break'] === 'active') huntNearest(run);
}

/** The probe's first unit stands (slot 3). */
const probeThere = (run: Run): boolean => owned(run, 3).length > 0;
/** Power is out for slot 1 and for slot 2 at this tick (the surge, `supplyRatio` is 0 under a power cut). */
const bothDark = (run: Run): boolean => run.world.services.economy.supplyRatio(1) === 0 && run.world.services.economy.supplyRatio(2) === 0;

/** S3 (docs/plans/campaign-rework.md 1.1): the first tick any slot-1 object takes damage while slot 1 sits idle, at least this for a base mission. */
const STANDARD: Record<MissionDifficulty, number> = { easy: 6 * MINUTE, normal: 5 * MINUTE, hard: 4 * MINUTE };
/** The probe's timer (seconds from the intro's tick) by difficulty. */
const PROBE_SECONDS: Record<MissionDifficulty, number> = { easy: 420, normal: 360, hard: 300 };

describe('Landfall headless', () => {
  it('win: Easy, slot 1 under the autopilot with scripted help, the surge fires on both sides, ends mission-won inside 30 game minutes', async () => {
    const run = await startLandfall({ difficulty: 'easy', autopilot: true });
    const state = { tries: 0 };
    const limit = 30 * MINUTE;
    let surgeShown: number | null = null;
    let dark = 0;
    for (let t = 0; t < limit && gameOverOf(run.messages) === undefined; t++) {
      drive(run, t, state);
      run.host.stepOnce();
      if (surgeShown === null && run.world.mission?.()?.timers?.some((x) => x.id === 'surge') === true) surgeShown = run.world.tick;
      if (bothDark(run)) dark++;
    }
    const over = gameOverOf(run.messages);
    process.stderr.write(`[landfall win] ended at tick ${run.world.tick}, surge timer shown at ${surgeShown}, ${dark} ticks dark on both sides, first contact ${run.contact.tick}\n`);
    expect(over).toBeDefined();
    expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(limit);
    expect(objectiveStates(run)).toMatchObject({ establish: 'complete', hold: 'complete', break: 'complete' });
    expect(surgeShown).not.toBeNull();
    expect(dark).toBeGreaterThan(0);
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
    // the end screen counts the two slot players, not the script player
    expect(over!.stats.map((s) => s.player)).toEqual([1, 2]);
  }, 900_000);

  it('loss: Hard, slot 1 idle: the probe comes on its timer, `establish` never completes, the base falls and the mission ends lost for slot 2', async () => {
    const run = await startLandfall({ difficulty: 'hard' });
    let spawnedAt: number | null = null;
    const limit = 35 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) {
      run.host.stepOnce();
      if (spawnedAt === null && probeThere(run)) spawnedAt = run.world.tick;
    }
    process.stderr.write(`[landfall loss] ended at tick ${run.world.tick}, probe at ${spawnedAt}, first contact ${run.contact.tick}\n`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [2], cause: 'mission' });
    expect(spawnedAt).not.toBeNull();
    expect(objectiveStates(run)['establish']).toBe('active');
    expect(objectiveStates(run)['break']).not.toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    it(`first contact: ${difficulty}, slot 1 idle: the probe is spawned on its timer and nothing of slot 1 is damaged before ${STANDARD[difficulty] / MINUTE} minutes`, async () => {
      const run = await startLandfall({ difficulty });
      let spawnedAt: number | null = null;
      for (let t = 0; t < 20 * MINUTE && run.contact.tick === null; t++) {
        run.host.stepOnce();
        if (spawnedAt === null && probeThere(run)) spawnedAt = run.world.tick;
      }
      process.stderr.write(`[landfall contact ${difficulty}] probe at ${spawnedAt}, first damage to slot 1 at ${run.contact.tick}\n`);
      expect(spawnedAt).not.toBeNull();
      expect(spawnedAt!).toBeGreaterThanOrEqual(PROBE_SECONDS[difficulty] * 30);
      expect(spawnedAt!).toBeLessThanOrEqual((PROBE_SECONDS[difficulty] + 4) * 30); // the intro starts the timer at second 2
      expect(run.contact.tick).not.toBeNull();
      expect(run.contact.tick!).toBeGreaterThanOrEqual(STANDARD[difficulty]);
    }, 900_000);
  }

  it('the haul-yard choice: the landing party takes the cannon, and that completes `cannon` and leaves `factory` open (and the War Factory, the other way round)', async () => {
    for (const [template, done, open] of [['u2050.obj.MisfireCannon', 'cannon', 'factory'], ['u2050.obj.WarFactory', 'factory', 'cannon']] as const) {
      const run = await startLandfall({ difficulty: 'easy' });
      for (let t = 0; t < 31 * 30; t++) run.host.stepOnce(); // the yard opens at second 30
      expect(objectiveStates(run)).toMatchObject({ cannon: 'active', factory: 'active' });
      expect(captureWith(run, template)).toBe(true);
      let at: number | null = null;
      for (let t = 0; t < 4 * MINUTE && at === null; t++) { run.host.stepOnce(); if (objectiveStates(run)[done] === 'complete') at = run.world.tick; }
      const wardens = owned(run, 1).filter((o) => o.template.id === 'u2050.Warden').length;
      process.stderr.write(`[landfall ${done}] taken at tick ${at}, ${wardens} of 4 Wardens left\n`);
      expect(at, `${template} is taken inside 4 minutes`).not.toBeNull();
      expect(objectiveStates(run)[open]).toBe('active');
      // the cannon costs soldiers (it shells everyone walking up to it); the War Factory costs none
      if (done === 'cannon') { expect(wardens).toBeGreaterThanOrEqual(1); expect(wardens).toBeLessThan(4); } else expect(wardens).toBe(4);
    }
  }, 900_000);

  it('save and load: one tick after the probe spawns, a checkpoint load and a replay load agree with the live game, and carry on the same', async () => {
    const live = await startLandfall({ difficulty: 'easy', autopilot: true });
    const state = { tries: 0 };
    let t = 0;
    for (; t < 30 * MINUTE && !probeThere(live); t++) { drive(live, t, state); live.host.stepOnce(); }
    expect(probeThere(live)).toBe(true);
    drive(live, t++, state);
    live.host.stepOnce();
    const saved = live.host.saveState();
    expect(saved.world).toBe(true);
    expect(saved.checkpoint).not.toBeNull();
    const savedStates = objectiveStates(live);
    expect(savedStates['hold']).toBe('active');
    const savedMission = lastMission(live.messages);
    expect(savedMission?.objectives.find((o) => o.id === 'hold')?.state).toBe('active');

    const byState = await restoreLandfall({ difficulty: 'easy', autopilot: true }, planOf(saved, true));
    const byReplay = await restoreLandfall({ difficulty: 'easy', autopilot: true }, planOf(saved, false));
    expect(byState.result).toMatchObject({ ok: true });
    expect(byReplay.result).toMatchObject({ ok: true });
    expect((byState.result as { fallback?: unknown }).fallback).toBeUndefined();
    for (const r of [byState, byReplay]) {
      expect(r.world.tick).toBe(saved.tick);
      expect(r.world.hash().toString(16).padStart(8, '0')).toBe(saved.hash);
      expect(r.world.controllersHash().toString(16).padStart(8, '0')).toBe(saved.controllersHash);
      expect(objectiveStates(r)).toEqual(savedStates);
    }

    // carry on 300 ticks: the same commands (the scripted help included) go to all three
    const worlds = [live, byState, byReplay];
    const drivers = [state, { ...state }, { ...state }];
    for (let k = 0; k < 300; k++, t++) {
      worlds.forEach((w, i) => { drive(w, t, drivers[i]!); w.host.stepOnce(); });
    }
    const hashes = worlds.map((w) => [w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages))]);
    expect(hashes[1]).toEqual(hashes[0]);
    expect(hashes[2]).toEqual(hashes[0]);
  }, 900_000);
});
