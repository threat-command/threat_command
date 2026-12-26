// Mission 3.1 "Redcut", headless on the page's start path: a win (the autopilot builds and fights, the driver sends the crowd at the heads and the Levies claim them, and all four are held for two
// minutes), a loss (idle on Hard: the fallback wake sends the frames and the base falls), the first minutes of an idle Easy game (S3), and a save and load in the middle of the hold. On
// tests/slow-tests.txt by its glob.
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned, timerEnd } from './missionDriver';
import { ID, headsOf, pushHeads } from './redcutDriver';

const heldHeads = (run: Run): number => headsOf(run).filter((o) => o.owner === 1).length;
const ownersOf = (run: Run): string => headsOf(run).map((o) => o.owner).join('');

/** Slot 1 as the autopilot plays it, plus the scripted push (`pushHeads`) every 10 s. */
const drive = (run: Run, tick: number): void => { if (tick % 300 === 0) pushHeads(run); };

describe('Redcut headless', () => {
  for (const difficulty of ['easy', 'normal'] as const) {
    it(`win: ${difficulty}, slot 1 under the autopilot with the scripted push, holds all four heads for two minutes and ends mission-won inside 20 game minutes`, async () => {
      const run = await startMission(ID, { difficulty, autopilot: true });
      const limit = 20 * MINUTE;
      const log: string[] = [];
      let last = ownersOf(run);
      let holdEnd: number | undefined;
      for (let t = 0; t < limit && finalOver(run) === undefined; t++) {
        drive(run, t);
        holdEnd = timerEnd(run, 'hold') ?? holdEnd;
        run.host.stepOnce();
        const now = ownersOf(run);
        if (now !== last) { log.push(`${(run.world.tick / MINUTE).toFixed(2)}m:${now}`); last = now; }
      }
      const over = finalOver(run);
      process.stderr.write(`[redcut win ${difficulty}] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), hold timer end ${holdEnd}, head owners over time ${log.join(' ')}\n`);
      expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
      expect(run.world.tick).toBeLessThanOrEqual(limit);
      // the win is the shown timer running out: no hidden clock behind it
      expect(Math.abs(run.world.tick - holdEnd!)).toBeLessThanOrEqual(2);
      expect(objectiveStates(run)).toEqual({ hold: 'complete', look: 'complete' });
      expect(run.world.mission?.()?.ended).toBe('win');
      expect(lastMission(run.messages)?.ended).toBe('win');
      expect(gameOverOf(run.messages)?.stats.map((s) => s.player)).toEqual([1, 2]);
    }, 900_000);
  }

  it('contested hold: Easy, all four heads held but the garrison pulled out of the ring for three minutes: the heads stay slot 1\'s, the hold does not complete, and it completes once the garrison is back and has held for two minutes (mutation: drop the `areaHas worksRing` condition from trigger `won` and it wins with the ring empty)', async () => {
    const run = await startMission(ID, { difficulty: 'easy', autopilot: true });
    let t = 0;
    for (; t < 20 * MINUTE && heldHeads(run) < 4; t++) { drive(run, t); run.host.stepOnce(); }
    expect(heldHeads(run)).toBe(4);
    const heldAt = run.world.tick;
    // the hold's clock runs only with the ring garrisoned too: wait for it to start
    for (let k = 0; k < 3 * MINUTE && timerEnd(run, 'hold') === undefined; k++, t++) { drive(run, t); run.host.stepOnce(); }
    expect(timerEnd(run, 'hold')).toBeDefined();
    // the garrison leaves: every unit of slot 1 is sent home every second until three minutes have passed (the heads are slot 1's the whole time: nothing retakes them)
    for (let k = 0; k < 3 * MINUTE; k++, t++) {
      if (k % 30 === 0) {
        const units = owned(run, 1).filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('selectable'));
        run.host.handle({ t: 'command', command: { type: 'move', player: 1, objects: units.map((o) => o.id), to: { x: 800, y: 4000 } } });
      }
      run.host.stepOnce();
    }
    const inRing = owned(run, 1).filter((o) => !o.template.kinds.includes('structure') && Math.hypot(o.pos.x - 2400, o.pos.y - 2400) < 400).length;
    process.stderr.write(`[redcut contested] heads held at ${(heldAt / MINUTE).toFixed(2)} min, after three minutes out: tick ${run.world.tick}, heads ${heldHeads(run)}, units in ring ${inRing}, over ${finalOver(run) !== undefined}\n`);
    expect(heldHeads(run)).toBe(4);
    expect(inRing).toBeLessThan(8);
    expect(finalOver(run)).toBeUndefined();
    expect(objectiveStates(run)['hold']).toBe('active');
    // the ring is empty, so the shown timer is gone, not counting on toward a win that will not come
    expect(timerEnd(run, 'hold')).toBeUndefined();
    const backAt = run.world.tick;
    // the garrison comes back and holds: now it completes
    let holdEnd: number | undefined;
    for (let k = 0; k < 15 * MINUTE && finalOver(run) === undefined; k++, t++) { drive(run, t); holdEnd = timerEnd(run, 'hold') ?? holdEnd; run.host.stepOnce(); }
    process.stderr.write(`[redcut contested] won at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min)\n`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    // a full two minutes again from the garrison's return, ending when the restarted shown timer does
    expect(holdEnd!).toBeGreaterThanOrEqual(backAt + 120 * 30);
    expect(Math.abs(run.world.tick - holdEnd!)).toBeLessThanOrEqual(2);
    expect(run.world.tick).toBeGreaterThan(heldAt + 3 * MINUTE + 120 * 30);
  }, 900_000);

  it('loss: Hard, slot 1 idle: the machines take the base and the mission ends lost (the AI gets there at about 8:30, as the pit\'s 9:00 fallback wake would)', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const limit = 25 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[redcut loss] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min)\n`);
    const over = finalOver(run);
    expect(over).toMatchObject({ over: true, cause: 'mission' });
    expect(over!.winners).not.toContain(1);
    expect(owned(run, 1).some((o) => o.template.kinds.includes('mpCountForVictory'))).toBe(false);
    expect(objectiveStates(run)['hold']).not.toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  it('first contact: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < 12 * MINUTE && run.contact.tick === null; t++) run.host.stepOnce();
    process.stderr.write(`[redcut contact easy] first damage to slot 1 at ${run.contact.tick} (${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2)} min)\n`);
    expect(run.contact.tick === null || run.contact.tick >= 6 * MINUTE).toBe(true);
  }, 900_000);

  it('save and load: a minute into the hold, a checkpoint load and a replay load agree with the live game and carry on the same', async () => {
    const o = { difficulty: 'easy' as const, autopilot: true };
    const live = await startMission(ID, o);
    let heldAt: number | null = null;
    let t = 0;
    for (; t < 25 * MINUTE; t++) {
      drive(live, t);
      live.host.stepOnce();
      if (heldAt === null && heldHeads(live) >= 4) heldAt = live.world.tick;
      if (heldAt !== null && live.world.tick >= heldAt + MINUTE && timerEnd(live, 'hold') !== undefined) break;
    }
    expect(heldAt).not.toBeNull();
    expect(objectiveStates(live)['hold']).toBe('active');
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
    process.stderr.write(`[redcut save/load] saved at tick ${saved.tick}, carried on to ${live.world.tick}\n`);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  }, 900_000);
});
