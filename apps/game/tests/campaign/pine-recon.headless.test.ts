// Mission 1.3 "Pine Recon" (docs/plans/campaign-rework.md 2.2), headless on the page's start path: a win (the Lantern and the squad, Easy), the three ways to lose (idle to dawn on Hard, the Lantern killed,
// an air-only run that must NOT win), the Lantern's point defence on Hard, the battery that moves after the first mark, and a save and load in the middle of an uplink.
// Needs Track S's `areaHas.forSeconds`, `timer` and `not` (merged at 3aa8314be). On tests/slow-tests.txt like Landfall's.
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { startMissionDebug } from './missionDebug';
import { finalOver, objectiveStates, owned, timerEnd } from './missionDriver';
import { FALL, batteryAt, driveAirOnly, driveLantern, lantern } from './pineReconDriver';

const ID = 'pine-recon';
const log = (s: string): void => void process.stderr.write(`${s}\n`);
const wardens = (run: Run): number => owned(run, 1).filter((o) => o.template.id.endsWith('Warden')).length;
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
const heldTimers = (run: Run): string[] => (run.world.mission?.()?.timers ?? []).map((t) => t.id).filter((id) => id.startsWith('uplink'));

describe('Pine Recon headless', () => {
  it('win: Easy, the Lantern and the squad mark the three batteries inside dawn, and the battery that moved is marked where it ended up', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    const limit = 840 * 30;
    let wardensAtFirstMark: number | undefined;
    let movedToFall = false;
    for (let t = 0; t < limit && gameOverOf(run.messages) === undefined; t++) {
      driveLantern(run, t); run.host.stepOnce();
      if (wardensAtFirstMark === undefined && objectiveStates(run)['markA'] === 'complete') wardensAtFirstMark = wardens(run);
      if (t % 30 === 0 && dist(batteryAt(run, 'B'), FALL) < 250 && objectiveStates(run)['markB'] === 'active') movedToFall = true;
    }
    log(`[pine-recon win] ended at tick ${run.world.tick}, Wardens at the first mark ${String(wardensAtFirstMark)}, battery B reached the fall-back clearing: ${String(movedToFall)}`);
    expect(gameOverOf(run.messages)).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(limit);
    expect(objectiveStates(run)).toMatchObject({ markA: 'complete', markB: 'complete', markC: 'complete' });
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
    // the squad matters: at least 75% of the Wardens are alive when battery A is marked
    expect(wardensAtFirstMark).toBeGreaterThanOrEqual(5);
    // the twist: after the first mark one battery packed up and drove to the fall-back clearing
    expect(movedToFall).toBe(true);
  }, 900_000);

  it('loss: Hard, slot 1 idle: the mission ends lost on the exact tick `dawn` ends, with the open marks failed', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    for (let t = 0; t < 40; t++) run.host.stepOnce();
    const dawn = timerEnd(run, 'dawn');
    expect(dawn).toBe(720 * 30 + 30); // started by `open`, at 1 s
    for (let t = 0; t < 800 * 30 && finalOver(run) === undefined; t++) run.host.stepOnce();
    log(`[pine-recon loss] ended at tick ${run.world.tick}`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [], cause: 'mission' });
    expect(run.world.tick).toBe(dawn);
    expect(objectiveStates(run)).toMatchObject({ markA: 'failed', markB: 'failed', markC: 'failed' });
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  it('air only: Easy, the Kites and the Shade fly to every position and nothing marks; the run ends lost at dawn', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    const dawn = 840 * 30 + 30;
    for (let t = 0; t < dawn + 60 && finalOver(run) === undefined; t++) { driveAirOnly(run, t); run.host.stepOnce(); }
    log(`[pine-recon air only] ended at tick ${run.world.tick} ${JSON.stringify(objectiveStates(run))}`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [], cause: 'mission' });
    expect(run.world.tick).toBe(dawn);
    expect(Object.values(objectiveStates(run)).filter((s) => s === 'complete')).toHaveLength(0);
    expect(run.world.mission?.()?.ended).toBe('lose');
  }, 900_000);

  it('the Lantern killed: the mission is lost on the next tick', async () => {
    const run = await startMissionDebug(ID, { difficulty: 'easy' });
    for (let t = 0; t < 120; t++) run.host.stepOnce();
    const lan = lantern(run)!;
    expect(finalOver(run)).toBeUndefined();
    run.world.enqueue({ type: 'debug.kill', player: 1, objects: [lan.id] });
    const killedAt = run.world.tick;
    for (let t = 0; t < 150 && finalOver(run) === undefined; t++) run.host.stepOnce();
    log(`[pine-recon lantern killed] killed at tick ${killedAt}, ended at tick ${run.world.tick}`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [], cause: 'mission' });
    expect(run.world.tick - killedAt).toBeLessThanOrEqual(3);
    expect(run.world.mission?.()?.ended).toBe('lose');
  }, 900_000);

  it('point defence: Hard, the same squad comes through battery A with more Wardens when the Lantern is with it than when it is left at the drop', async () => {
    const results: Record<string, number> = {};
    for (const withLantern of [true, false]) {
      const run = await startMission(ID, { difficulty: 'hard' });
      for (let t = 0; t < 100 * 30 && gameOverOf(run.messages) === undefined; t++) { driveLantern(run, t, withLantern); run.host.stepOnce(); }
      results[withLantern ? 'with' : 'without'] = wardens(run);
      log(`[pine-recon point defence] Hard, Lantern ${withLantern ? 'with the squad' : 'at the drop'}: ${wardens(run)} of 6 Wardens at 100 s, ${JSON.stringify(objectiveStates(run))}`);
    }
    expect(results['with']).toBeGreaterThanOrEqual(3);
    expect(results['with']! - results['without']!).toBeGreaterThanOrEqual(3);
  }, 900_000);

  it('save and load: in the middle of an uplink, a checkpoint load and a replay load agree with the live game and complete the mark on the same tick', async () => {
    const live = await startMission(ID, { difficulty: 'easy' });
    let t = 0;
    for (; t < 400 * 30 && !(heldTimers(live).includes('uplinkA') && objectiveStates(live)['markA'] === 'active'); t++) { driveLantern(live, t); live.host.stepOnce(); }
    expect(heldTimers(live)).toContain('uplinkA');
    expect(objectiveStates(live)['markA']).toBe('active');
    log(`[pine-recon save] saved at tick ${live.world.tick}, uplinkA ends at ${String(timerEnd(live, 'uplinkA'))}`);
    const saved = live.host.saveState();
    expect(saved.world).toBe(true);
    expect(saved.checkpoint).not.toBeNull();

    const byState = await restoreMission(ID, { difficulty: 'easy' }, planOf(saved, true));
    const byReplay = await restoreMission(ID, { difficulty: 'easy' }, planOf(saved, false));
    expect(byState.result).toMatchObject({ ok: true });
    expect(byReplay.result).toMatchObject({ ok: true });
    expect((byState.result as { fallback?: unknown }).fallback).toBeUndefined();
    for (const r of [byState, byReplay]) {
      expect(r.world.tick).toBe(saved.tick);
      expect(r.world.hash().toString(16).padStart(8, '0')).toBe(saved.hash);
      expect(r.world.controllersHash().toString(16).padStart(8, '0')).toBe(saved.controllersHash);
      expect(objectiveStates(r)).toEqual(objectiveStates(live));
      expect(r.world.mission?.()?.timers).toEqual(live.world.mission?.()?.timers);
    }

    // carry on, with the orders as they stand (no new ones): the Lantern holds, the mark completes on the same tick everywhere
    const worlds: Run[] = [live, byState, byReplay];
    const markedAt: number[] = [-1, -1, -1];
    for (let k = 0; k < 1500; k++) worlds.forEach((w, i) => { w.host.stepOnce(); if (markedAt[i] < 0 && objectiveStates(w)['markA'] === 'complete') markedAt[i] = w.world.tick; });
    log(`[pine-recon save] markA complete at ticks ${markedAt.join(', ')}`);
    expect(markedAt[0]).toBeGreaterThan(0);
    expect(markedAt[1]).toBe(markedAt[0]);
    expect(markedAt[2]).toBe(markedAt[0]);
    const hashes = worlds.map((w) => [w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages))]);
    expect(hashes[1]).toEqual(hashes[0]);
    expect(hashes[2]).toEqual(hashes[0]);
  }, 900_000);
});
