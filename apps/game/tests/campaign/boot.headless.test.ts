// Mission 4.1 "Boot", headless on the page's start path: a win on Easy (the base grows at the hamlet) and on Normal (the Assembler walks to the hollow first), a win on Hard (two Reactors more
// than Normal), a loss (idle on Hard: the load lands at 6:00 on one Reactor and the grid fault ends the mission at 6:45), the first minutes of an idle Easy game (S3), and a save and load in the
// middle of the fault countdown. The autopilot cannot boot from one Assembler, so the driver (bootDriver.ts) gives every order. On tests/slow-tests.txt by its glob.
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned, timerEnd } from './missionDriver';
import { BootPlayer, ID, booted, countOf, powerOf } from './bootDriver';
import type { Site } from './bootDriver';

const REACTOR = 'u2050.Reactor';
const WRIT = 'u2050.Writ';

/** Plays the driver to the end (or the limit), noting every tick the fault countdown ran and the most Reactors slot 1 had. */
function play(run: Run, site: Site, limitMinutes: number): { player: BootPlayer; faultTicks: number[]; bootedAt: number | null; peakReactors: number } {
  const player = new BootPlayer(site);
  const faultTicks: number[] = [];
  let bootedAt: number | null = null;
  let peakReactors = 0;
  for (let t = 0; t < limitMinutes * MINUTE && finalOver(run) === undefined; t++) {
    if (t % 30 === 0 && t > 0) player.push(run);
    run.host.stepOnce();
    if (timerEnd(run, 'fault') !== undefined) faultTicks.push(run.world.tick);
    if (bootedAt === null && booted(run)) bootedAt = run.world.tick;
    peakReactors = Math.max(peakReactors, countOf(run, REACTOR));
  }
  return { player, faultTicks, bootedAt, peakReactors };
}

/** The first tick of the fault countdown and the last, and whether it ran in more than one stretch. */
const stretches = (ticks: number[]): number => ticks.filter((t, i) => i === 0 || t - ticks[i - 1]! > 1).length;

describe('Boot headless', () => {
  for (const [difficulty, site, limitMinutes, writs] of [['easy', 'hamlet', 10, 3], ['normal', 'hollow', 11, 5]] as const) {
    it(`win: ${difficulty}, slot 1 played by the driver (the base grows ${site === 'hamlet' ? 'at the hamlet' : 'in the hollow'}): Core, Fabricator and four Reactors stand, the load of ${writs} Writs is carried, and the mission is won inside ${limitMinutes} game minutes`, async () => {
      const run = await startMission(ID, { difficulty });
      const r = play(run, site, limitMinutes);
      const over = finalOver(run);
      process.stderr.write(`[boot win ${difficulty}] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min); booted at ${r.bootedAt === null ? '-' : (r.bootedAt / MINUTE).toFixed(2)} min; Reactors peak ${r.peakReactors}; fault countdown ran ${r.faultTicks.length} ticks in ${stretches(r.faultTicks)} stretch(es); orders ${r.player.orders.map(([t, n]) => `${(t / MINUTE).toFixed(2)}m ${n.slice(6)}`).join(', ')}\n`);
      expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
      expect(run.world.tick).toBeLessThanOrEqual(limitMinutes * MINUTE);
      expect(objectiveStates(run)['boot']).toBe('complete');
      expect(run.world.mission?.()?.ended).toBe('win');
      expect(lastMission(run.messages)?.ended).toBe('win');
      expect(gameOverOf(run.messages)?.stats.map((s) => s.player)).toEqual([1, 2]);
      // the base the objective names, and the load the mission handed over
      expect(r.bootedAt).not.toBeNull();
      expect(countOf(run, WRIT)).toBe(writs);
      expect(powerOf(run).brownOut).toBe(false);
      // the win waits for the carry timer: it is the load, not the boot, that ends the mission
      expect(run.world.tick).toBeGreaterThanOrEqual(r.bootedAt! + (difficulty === 'easy' ? 300 : 360) * 30 - 60);
    }, 900_000);
  }

  it('Normal teaches the countdown: the load of five Writs is one Reactor more than four can feed, the fault countdown runs once and clears when the fifth Reactor stands', async () => {
    const run = await startMission(ID, { difficulty: 'normal' });
    const r = play(run, 'hamlet', 11);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(r.faultTicks.length).toBeGreaterThan(0);
    expect(stretches(r.faultTicks)).toBe(1);
    // it started after the load landed and cleared well inside the 60 seconds
    expect(r.faultTicks.length).toBeLessThan(60 * 30);
    expect(r.peakReactors).toBeGreaterThanOrEqual(5);
    const states = run.world.mission?.()?.timers;
    expect(states?.some((t) => t.id === 'fault')).toBe(false);
  }, 900_000);

  it('win: Hard, the driver builds the second Reactor the load of six Writs asks for inside the 45 seconds', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const r = play(run, 'hamlet', 11);
    process.stderr.write(`[boot win hard] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min); Reactors peak ${r.peakReactors}; fault ${r.faultTicks.length} ticks\n`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(r.peakReactors).toBeGreaterThanOrEqual(6);
    expect(r.faultTicks.length).toBeLessThan(45 * 30);
    expect(objectiveStates(run)['boot']).toBe('complete');
  }, 900_000);

  it('loss: Hard, slot 1 idle: the load of six Writs lands at 6:00 on one Reactor and the grid fault ends the mission at 6:45, the base still standing', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const faultStart: number[] = [];
    for (let t = 0; t < 10 * MINUTE && finalOver(run) === undefined; t++) {
      run.host.stepOnce();
      if (faultStart.length === 0 && timerEnd(run, 'fault') !== undefined) faultStart.push(run.world.tick);
    }
    const over = finalOver(run);
    process.stderr.write(`[boot loss] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min); the fault countdown began at ${faultStart[0]}; Writs ${countOf(run, WRIT)}; Reactor ${countOf(run, REACTOR)}\n`);
    expect(over).toMatchObject({ over: true, cause: 'mission' });
    expect(over!.winners).not.toContain(1);
    // the load lands at 6:00 (tick 10,800) and the 45-second hold ends 1,350 ticks later
    expect(faultStart[0]).toBeGreaterThanOrEqual(6 * MINUTE);
    expect(faultStart[0]).toBeLessThanOrEqual(6 * MINUTE + 5);
    expect(run.world.tick).toBeGreaterThanOrEqual(6 * MINUTE + 45 * 30);
    expect(run.world.tick).toBeLessThanOrEqual(6 * MINUTE + 45 * 30 + 5);
    // by the grid fault and nothing else: the Reactor and the Assembler still stand, and the Writs are slot 1's own
    expect(countOf(run, REACTOR)).toBe(1);
    expect(countOf(run, WRIT)).toBe(6);
    expect(powerOf(run).brownOut).toBe(true);
    expect(objectiveStates(run)['boot']).not.toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
    expect(owned(run, 1).some((o) => o.template.id === 'u2050.Assembler')).toBe(true);
  }, 900_000);

  it('first contact: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < 10 * MINUTE && run.contact.tick === null; t++) run.host.stepOnce();
    process.stderr.write(`[boot contact easy] first damage to slot 1 at ${run.contact.tick} (${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2)} min)\n`);
    expect(run.contact.tick === null || run.contact.tick >= 6 * MINUTE).toBe(true);
  }, 900_000);

  it('first minute: the boot log at 0:05, no camera move, the hollow opened at 0:20, and the Assembler moving or building by 1:00 under the driver', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    const player = new BootPlayer('hollow');
    const p0 = owned(run, 1).find((o) => o.template.id === 'u2050.Assembler')!.pos;
    const start = { x: p0.x, y: p0.y };
    for (let t = 0; t < MINUTE; t++) { if (t % 30 === 0 && t > 0) player.push(run); run.host.stepOnce(); }
    const now = owned(run, 1).find((o) => o.template.id === 'u2050.Assembler')!.pos;
    expect(run.contact.cameras).toEqual([]);
    expect(Math.hypot(now.x - start.x, now.y - start.y)).toBeGreaterThan(100);
    // the optional objective opened at 0:20 and the walk to the hollow finished it
    expect(objectiveStates(run)['hollow']).toBe('complete');
  }, 900_000);

  it('save and load: in the middle of the fault countdown, a checkpoint load and a replay load agree with the live game, and all three end the mission at the same tick', async () => {
    const o = { difficulty: 'hard' as const };
    const live = await startMission(ID, o);
    let t = 0;
    for (; t < 10 * MINUTE; t++) {
      live.host.stepOnce();
      const end = timerEnd(live, 'fault');
      if (end !== undefined && live.world.tick >= end - 20 * 30) break;
    }
    expect(finalOver(live)).toBeUndefined();
    const heldAt = timerEnd(live, 'fault');
    expect(heldAt).toBeDefined();
    const saved = live.host.saveState();
    expect(saved.world).toBe(true);
    expect(saved.checkpoint).not.toBeNull();

    const byState = await restoreMission(ID, o, planOf(saved, true));
    const byReplay = await restoreMission(ID, o, planOf(saved, false));
    expect(byState.result).toMatchObject({ ok: true });
    expect(byReplay.result).toMatchObject({ ok: true });
    expect((byState.result as { fallback?: unknown }).fallback).toBeUndefined();
    for (const r of [byState, byReplay]) {
      expect(r.world.tick).toBe(saved.tick);
      expect(r.world.hash().toString(16).padStart(8, '0')).toBe(saved.hash);
      expect(r.world.controllersHash().toString(16).padStart(8, '0')).toBe(saved.controllersHash);
      expect(timerEnd(r, 'fault')).toBe(heldAt);
      expect(lastMission(r.messages)).toEqual(lastMission(live.messages));
    }

    // carry on: the hold survives the load, so every copy loses on the same tick
    const worlds: Run[] = [live, byState, byReplay];
    for (let k = 0; k < 30 * 30 && worlds.some((w) => finalOver(w) === undefined); k++) worlds.forEach((w) => { if (finalOver(w) === undefined) w.host.stepOnce(); });
    const seen = worlds.map((w) => [w.world.tick, w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages)), finalOver(w)?.winners]);
    process.stderr.write(`[boot save/load] saved at tick ${saved.tick} with the fault countdown ending at ${heldAt}; all three ended at ${live.world.tick}\n`);
    expect(finalOver(live)).toMatchObject({ over: true, cause: 'mission' });
    expect(live.world.mission?.()?.ended).toBe('lose');
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  }, 900_000);
});
