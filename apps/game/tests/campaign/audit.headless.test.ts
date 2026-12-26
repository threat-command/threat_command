// Mission 4.2 "Audit", headless on the page's start path: wins on Easy and Normal (the autopilot builds, the driver hunts the four cells with the Audit, then chases the last one), the Hard loss by the
// window (slot 1 builds and defends but does not hunt), an idle Hard game, the first minutes of an idle Easy game (S3), the Fray AI's own taps on the leased Reactors, and a save and load after a cell
// has been marked. On tests/slow-tests.txt by its glob.
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned } from './missionDriver';
import { CELLS, ID, cellMembers, cellsAlive, driveAudit, standing } from './auditDriver';
import type { Cell } from './auditDriver';

type Difficulty = 'easy' | 'normal' | 'hard';

/** The events the sim emits as the world steps, kept by type (the host drops the per-tick messages), for the Taps. */
function watch(run: Run, types: string[]): { type: string; tick: number; [k: string]: unknown }[] {
  const seen: { type: string; tick: number; [k: string]: unknown }[] = [];
  const orig = run.world.step.bind(run.world);
  (run.world as { step: unknown }).step = (o?: unknown) => {
    const r = (orig as (o?: unknown) => { events: { type: string; tick: number }[] })(o);
    for (const e of r.events) if (types.includes(e.type)) seen.push(e as never);
    return r;
  };
  return seen;
}

/** Plays the mission as the autopilot plus the driver, to the end or `limit` ticks; returns the minute each cell fell and whether the runner's objective ever opened. */
async function hunt(difficulty: Difficulty, limit: number, route: Cell[] = CELLS) {
  const run = await startMission(ID, { difficulty, autopilot: true });
  const members = cellMembers(run);
  const fell: Partial<Record<Cell, number>> = {};
  let catchOpened = false;
  for (let t = 0; t < limit && finalOver(run) === undefined; t++) {
    driveAudit(run, t, members, route);
    run.host.stepOnce();
    if (t % 30 === 0) {
      const alive = cellsAlive(run, members);
      for (const c of CELLS) if (alive[c].length === 0 && fell[c] === undefined) fell[c] = Number((run.world.tick / MINUTE).toFixed(2));
      catchOpened ||= objectiveStates(run)['catch'] === 'active';
    }
  }
  const last = cellsAlive(run, members);
  for (const c of CELLS) if (last[c].length === 0 && fell[c] === undefined) fell[c] = Number((run.world.tick / MINUTE).toFixed(2));
  return { run, fell, catchOpened, members };
}

/** A checkpoint load and a replay load of the live game's save: same tick, hashes, objective states, timers and mission panel as the live game. */
async function roundTrip(live: Run, o: { difficulty: Difficulty; autopilot?: boolean }, members: Map<number, Cell>): Promise<Run[]> {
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
    expect(objectiveStates(r)).toEqual(objectiveStates(live));
    expect(r.world.mission?.()?.timers).toEqual(live.world.mission?.()?.timers);
    expect(lastMission(r.messages)).toEqual(lastMission(live.messages));
    expect(standing(cellsAlive(r, members))).toEqual(standing(cellsAlive(live, members)));
  }
  return [live, byState, byReplay];
}

describe('Audit headless', () => {
  it('takes orders again from the bridge piece where a walk to the bank leaves it: the Audit that stuck there hid the runner cell, and the window shut', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    // where the Audit came to rest after a move to (3210, 2990), a hair off the corner the order pointed at, beside the channel's bridge
    const audit = run.world.create('u2050.Audit', 1, { x: 3209.9, y: 2990.3, z: 60 }, 0);
    run.world.buildComplete(audit);
    const to = { x: 3250, y: 2830 };
    run.host.handle({ t: 'command', command: { type: 'move', player: 1, objects: [audit.id], to } });
    for (let t = 0; t < 10 * 30; t++) run.host.stepOnce();
    expect(Math.hypot(audit.pos.x - to.x, audit.pos.y - to.y)).toBeLessThan(40);
  }, 300_000);

  it('warns of the neutral Misfire Cannon before it can reach the unit that walked up to it', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    const seen = watch(run, ['missionSay', 'damaged']);
    const stalker = owned(run, 1).find((o) => o.template.id === 'u2050.Stalker')!;
    run.host.handle({ t: 'command', command: { type: 'move', player: 1, objects: [stalker.id], to: { x: 2365, y: 900 } } });
    const hit = (): { tick: number } | undefined => seen.find((e) => e.type === 'damaged' && e['victim'] === stalker.id);
    for (let t = 0; t < 3 * MINUTE && hit() === undefined; t++) run.host.stepOnce();
    const warned = seen.find((e) => e.type === 'missionSay' && e['line'] === 'cannon');
    process.stderr.write(`[audit cannon] warned at tick ${warned?.tick}, first shell on the Stalker at ${hit()?.tick ?? 'none'}\n`);
    expect(warned).toBeDefined();
    expect(hit()).toBeDefined();
    expect(warned!.tick).toBeLessThan(hit()!.tick);
  }, 300_000);

  it('warns at the second Misfire Cannon too, when a unit walks up to it after the first', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    const seen = watch(run, ['missionSay']);
    const [north, south] = owned(run, 1).filter((o) => o.template.id === 'u2050.Stalker');
    const warnings = (): number => seen.filter((e) => e['line'] === 'cannon').length;
    run.host.handle({ t: 'command', command: { type: 'move', player: 1, objects: [north!.id], to: { x: 2365, y: 900 } } });
    for (let t = 0; t < 3 * MINUTE && warnings() < 1; t++) run.host.stepOnce();
    expect(warnings()).toBe(1);
    run.host.handle({ t: 'command', command: { type: 'move', player: 1, objects: [south!.id], to: { x: 2435, y: 3900 } } });
    for (let t = 0; t < 4 * MINUTE && warnings() < 2; t++) run.host.stepOnce();
    expect(warnings()).toBe(2);
  }, 300_000);

  for (const [difficulty, window] of [['easy', 24], ['normal', 22]] as const) {
    it(`win: ${difficulty}, slot 1 under the autopilot with the scripted hunt (each ring, the Audit with the army, then the runner) ends mission-won inside the ${window}:00 window, the last cell having run`, async () => {
      const { run, fell, catchOpened } = await hunt(difficulty, window * MINUTE);
      const over = finalOver(run);
      process.stderr.write(`[audit win ${difficulty}] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), cells fell at ${JSON.stringify(fell)}\n`);
      expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
      expect(run.world.tick).toBeLessThanOrEqual(window * MINUTE);
      expect(objectiveStates(run)).toEqual({ hunt: 'complete', catch: 'complete' });
      expect(Object.keys(fell).sort()).toEqual(['A', 'B', 'C', 'D']);
      // the twist: the runner's objective opened when the third cell fell
      expect(catchOpened).toBe(true);
      expect(run.world.mission?.()?.ended).toBe('win');
      expect(lastMission(run.messages)?.ended).toBe('win');
      expect(gameOverOf(run.messages)?.stats.map((s) => s.player)).toEqual([1, 2]);
    }, 900_000);
  }

  it('loss: Hard, slot 1 builds and defends but does not hunt: the 18:00 window shuts with the base still standing and the mission ends lost', async () => {
    const run = await startMission(ID, { difficulty: 'hard', autopilot: true });
    const limit = 19 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[audit loss hard] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min)\n`);
    const over = finalOver(run);
    expect(over).toMatchObject({ over: true, cause: 'mission' });
    expect(over!.winners).not.toContain(1);
    // the clock ended it, at 18:00, and slot 1's base was still there
    expect(run.world.tick).toBeGreaterThanOrEqual(18 * MINUTE);
    expect(run.world.tick).toBeLessThanOrEqual(18 * MINUTE + 60);
    expect(owned(run, 1).some((o) => o.template.kinds.includes('mpCountForVictory'))).toBe(true);
    expect(objectiveStates(run)['hunt']).toBe('failed');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  it('loss: Hard, slot 1 idle: the Fray army ends the game before the window can (its no-rush window is 8:00, so nothing reaches slot 1 before that)', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const limit = 18 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    const over = finalOver(run);
    process.stderr.write(`[audit idle hard] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), first damage ${run.contact.tick}\n`);
    expect(over).toBeDefined();
    expect(over!.winners).toEqual([2]);
    expect(run.contact.tick).toBeGreaterThanOrEqual(8 * MINUTE);
    expect(run.world.tick).toBeLessThan(18 * MINUTE);
    expect(objectiveStates(run)['hunt']).not.toBe('complete');
  }, 900_000);

  it('first contact: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < 12 * MINUTE && run.contact.tick === null; t++) run.host.stepOnce();
    process.stderr.write(`[audit contact easy] first damage to slot 1 at ${run.contact.tick} (${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2)} min)\n`);
    expect(run.contact.tick === null || run.contact.tick >= 6 * MINUTE).toBe(true);
  }, 900_000);

  it('taps: the Fray AI sends a hacker to tap a leased Reactor on its own (no scripted tap), on Easy and on Normal, once its no-rush window has ended', async () => {
    for (const [difficulty, noRush] of [['easy', 10], ['normal', 9]] as const) {
      const run = await startMission(ID, { difficulty });
      const events = watch(run, ['tapPlaced', 'tapDetected', 'tapEnded']);
      const lease = new Set(owned(run, 1).filter((o) => o.template.id === 'u2050.Reactor').map((o) => o.id));
      expect(lease.size).toBe(4);
      for (let t = 0; t < (noRush + 5) * MINUTE && finalOver(run) === undefined; t++) run.host.stepOnce();
      const placed = events.filter((e) => e.type === 'tapPlaced');
      process.stderr.write(`[audit taps ${difficulty}] ${JSON.stringify(events.map((e) => [e.type, (e.tick / MINUTE).toFixed(2), e.building]))}\n`);
      process.stderr.write(`[audit taps ${difficulty}] ended ${finalOver(run)?.tick}\n`);
      expect(placed.length).toBeGreaterThan(0);
      expect(placed[0]!.tick).toBeGreaterThanOrEqual(noRush * MINUTE);
      expect(placed[0]).toMatchObject({ by: 2 });
      expect(lease.has(placed[0]!.building as number)).toBe(true);
    }
  }, 900_000);

  it('save and load: after the first ring has marked its cell (a radar ping and a pan) and the cell has fallen, a checkpoint load and a replay load match the live game, and stay equal 300 ticks on', async () => {
    const o = { difficulty: 'easy' as const, autopilot: true };
    const live = await startMission(ID, o);
    const members = cellMembers(live);
    let t = 0;
    for (; t < 6 * MINUTE; t++) {
      driveAudit(live, t, members);
      live.host.stepOnce();
      if (cellsAlive(live, members).A.length === 0 && live.contact.cameras.some((c) => Math.hypot(c.x - 1502, c.y - 2284) < 200)) break;
    }
    // cameras: none in the opening, so the first is the pan to the cell the ring marked
    expect(live.contact.cameras.length).toBeGreaterThanOrEqual(1);
    expect(standing(cellsAlive(live, members))).toEqual(['B', 'C', 'D']);
    const mid = await roundTrip(live, o, members);
    for (let k = 0; k < 300; k++) mid.forEach((w) => { driveAudit(w, w.world.tick, members); w.host.stepOnce(); });
    const seen = mid.map((w) => [w.world.tick, w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages))]);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  }, 900_000);
});
