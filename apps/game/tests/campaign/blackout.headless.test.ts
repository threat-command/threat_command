// Mission 4.4 "Blackout", headless on the page's start path: a win on Easy and on Normal (the autopilot builds, the driver fires the mast's Blackout at the wall, pushes the Hub, then takes the
// two relays one Blackout each); a loss on Hard with slot 1 idle by 18:00 (Argent's army or the island clock, as 4.2 and the finale); the first minutes of an idle Easy game (nothing of slot 1 damaged before 6:00); a save and load just after
// the failover is shown; and one Normal run with no Blackout fired, logged and not gated. On tests/slow-tests.txt by its glob.
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, timerEnd } from './missionDriver';
import { ID, driveBlackout, hubOf, newTally } from './blackoutDriver';
import type { Tally } from './blackoutDriver';
import type { MissionDifficulty } from '../../../../packages/packs/src/mission';

const DRIVE_EVERY = 150; // the driver's orders: every 5 s
const TICKS_PER_S = 30;

interface Played { run: Run; over: ReturnType<typeof finalOver>; tally: Tally; failoverAt: number | null; hubDownAt: number | null; brownAt: number | null }

/** Steps a game with the driver on slot 1 (or the autopilot alone when `blackout` is off the driver, not the mast) until the mission is over or the limit, recording when the failover shows and when the Hub falls. */
async function play(difficulty: MissionDifficulty, limitMinutes: number, o: { blackout?: boolean } = {}): Promise<Played> {
  const run = await startMission(ID, { difficulty, autopilot: true });
  const tally = newTally();
  let failoverAt: number | null = null;
  let hubDownAt: number | null = null;
  let brownAt: number | null = null;
  for (let t = 0; t < limitMinutes * MINUTE && finalOver(run) === undefined; t++) {
    if (t % DRIVE_EVERY === 0) driveBlackout(run, tally, o);
    run.host.stepOnce();
    if (failoverAt === null && objectiveStates(run).relays === 'active') failoverAt = run.world.tick;
    if (hubDownAt === null && hubOf(run) === undefined) hubDownAt = run.world.tick;
    if (brownAt === null && (run.world.players[3] as { brownOut?: boolean } | undefined)?.brownOut === true) brownAt = run.world.tick;
  }
  return { run, over: finalOver(run), tally, failoverAt, hubDownAt, brownAt };
}

/**
 * The acceptance numbers for a Blackout win: at least one launch before the Hub fell and the Hub down within 60 s of the launch before it (two more Rail Batteries on Normal make
 * the walk in cost more), and no failover until the Hub falls, although the launch browns slot 3 out.
 */
function expectHubInTime(p: Played): void {
  const { tally } = p;
  expect(tally.fired.length).toBeGreaterThanOrEqual(1);
  // slot 3 is browned out by the launch itself (the Blackout cuts script players too), with the Hub standing
  expect(p.brownAt).not.toBeNull();
  expect(Math.abs((p.brownAt ?? 0) - tally.fired[0]!)).toBeLessThanOrEqual(1);
  expect(p.hubDownAt).not.toBeNull();
  expect(p.failoverAt).not.toBeNull();
  expect(Math.abs((p.failoverAt ?? 0) - p.hubDownAt!)).toBeLessThanOrEqual(2);
  expect(p.failoverAt! - tally.fired[0]!).toBeGreaterThan(5 * TICKS_PER_S);
  process.stderr.write(`[blackout launch ${tally.fired[0]}, slot 3 browned out at ${p.brownAt}, failover shown at ${p.failoverAt}]\n`);
  const before = tally.fired.filter((t) => t <= p.hubDownAt!);
  expect(before.length).toBeGreaterThanOrEqual(1);
  expect(p.hubDownAt! - before[before.length - 1]!).toBeLessThanOrEqual(60 * TICKS_PER_S);
}

describe('Blackout headless', () => {
  it('win: Easy, inside 15 game minutes: the mast fires at the wall, the Hub falls inside 60 s of a launch, the failover shows when it does, and both relays fall', async () => {
    const p = await play('easy', 15);
    const { run, over, tally } = p;
    process.stderr.write(`[blackout win easy] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), launches ${tally.fired.join(',')}, failover ${p.failoverAt}, hub down ${p.hubDownAt}\n`);
    expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(15 * MINUTE);
    expect(objectiveStates(run)).toMatchObject({ hub: 'complete', relays: 'complete' });
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
    expect(gameOverOf(run.messages)?.stats.map((s) => s.player)).toEqual([1, 2]);
    expectHubInTime(p);
  }, 1_800_000);

  it('win: Normal, inside 15 game minutes, the same route', async () => {
    const p = await play('normal', 15);
    const { run, over, tally } = p;
    process.stderr.write(`[blackout win normal] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), launches ${tally.fired.join(',')}, failover ${p.failoverAt}, hub down ${p.hubDownAt}\n`);
    expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(15 * MINUTE);
    expect(objectiveStates(run)).toMatchObject({ hub: 'complete', relays: 'complete' });
    expect(run.world.mission?.()?.ended).toBe('win');
    expectHubInTime(p);
  }, 1_800_000);

  it('loss: Hard, slot 1 idle: the mission is lost by 18:00 (Argent overruns the base, or the island clock) with the Hub standing', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    for (let t = 0; t < 25 * MINUTE && finalOver(run) === undefined; t++) run.host.stepOnce();
    const over = finalOver(run);
    process.stderr.write(`[blackout loss hard] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min)\n`);
    expect(over).toMatchObject({ over: true, cause: 'mission' });
    expect(over!.winners).not.toContain(1);
    expect(run.world.tick).toBeLessThanOrEqual(18 * MINUTE + TICKS_PER_S);
    expect(hubOf(run)).toBeDefined();
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 1_800_000);

  it('first contact: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < 7 * MINUTE && run.contact.tick === null && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[blackout contact easy] first damage to slot 1 at ${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2) + ' min'}\n`);
    expect(run.contact.tick === null || run.contact.tick >= 6 * MINUTE).toBe(true);
  }, 900_000);

  it('pre-build check: slot 3 (the script player the failover watches) is not browned out in the first 300 ticks of an idle game', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    const browned: number[] = [];
    for (let t = 0; t < 300; t++) {
      run.host.stepOnce();
      if ((run.world.players[3] as { brownOut?: boolean } | undefined)?.brownOut === true) browned.push(run.world.tick);
    }
    process.stderr.write(`[blackout slot 3 brown-out ticks, first 300] ${browned.length === 0 ? 'none' : browned.join(',')}\n`);
    expect(browned).toEqual([]);
  }, 300_000);

  it('save and load: just after the failover is shown, a checkpoint load and a replay load agree with the live game and carry on the same', async () => {
    const o = { difficulty: 'easy' as const, autopilot: true };
    const live = await startMission(ID, o);
    const tally = newTally();
    for (let t = 0; t < 15 * MINUTE && objectiveStates(live).relays !== 'active'; t++) {
      if (t % DRIVE_EVERY === 0) driveBlackout(live, tally);
      live.host.stepOnce();
    }
    expect(objectiveStates(live).relays).toBe('active');
    // the Hub's line is done, so the objective strip (the first active primary) moves to the relays
    expect(objectiveStates(live).hub).toBe('complete');
    expect(hubOf(live)).toBeUndefined();
    expect(tally.fired.length).toBeGreaterThanOrEqual(1);
    const saved = live.host.saveState();
    expect(saved.world).toBe(true);
    expect(saved.checkpoint).not.toBeNull();
    const savedStates = objectiveStates(live);
    const savedFired = structuredClone(tally);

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
      expect(lastMission(r.messages)).toEqual(lastMission(live.messages));
    }

    // carry on 300 ticks with the same orders to all three (each with its own copy of the driver's record)
    const worlds: { run: Run; tally: Tally }[] = [{ run: live, tally }, { run: byState, tally: structuredClone(savedFired) }, { run: byReplay, tally: structuredClone(savedFired) }];
    for (let k = 0; k < 300; k++) {
      for (const w of worlds) { if (k % DRIVE_EVERY === 0) driveBlackout(w.run, w.tally); w.run.host.stepOnce(); }
    }
    const seen = worlds.map((w) => [w.run.world.tick, w.run.world.hash(), w.run.world.controllersHash(), JSON.stringify(lastMission(w.run.messages)), timerEnd(w.run, 'island')]);
    process.stderr.write(`[blackout save/load] saved at tick ${saved.tick} (failover shown), carried on to ${live.world.tick}\n`);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  }, 900_000);

  it('logged, not gated: Normal with no Blackout fired (the army goes in anyway): the result and the time, for solar.io\'s play test', async () => {
    const p = await play('normal', 25, { blackout: false });
    const { run, over } = p;
    process.stderr.write(`[blackout no-blackout normal] ${over === undefined ? 'still running' : over.winners.includes(1) ? 'win' : 'loss'} at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), hub ${hubOf(run) === undefined ? 'down' : 'standing'}, launches ${p.tally.fired.length}\n`);
    expect(run.world.tick).toBeGreaterThan(0);
  }, 1_800_000);
});
