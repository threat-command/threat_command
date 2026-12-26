// Mission 1.2 "The Ford", headless on the page's start path: a win (the autopilot holds to the relief, then hunts the Kiln camp) and a loss (idle, the base falls). It is on tests/slow-tests.txt like
// Landfall's: each game is minutes of game time through `SimHost`.
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, order, owned } from './missionDriver';
import { huntNearest } from './landfallDriver';

const ID = 'ford';

/** Slot 1 as the autopilot plays it, plus the scripted help: from minute 6 (the Easy relief lands), every 5 s the army hunts the nearest attackable object of the Kiln AI (often enough to hold against the autopilot's own orders). */
const drive = (run: Run, tick: number): void => { if (tick >= 6 * MINUTE && tick % 150 === 0) huntNearest(run); };

describe('Ford headless', () => {
  it('win: Easy, slot 1 under the autopilot with scripted help, holds to the relief and ends mission-won inside 26 game minutes', async () => {
    const run = await startMission(ID, { difficulty: 'easy', autopilot: true });
    // The hunt is a blunt script and this seed is its slowest (25:48); seeds 1-5 win in 11 to 19 minutes.
    const limit = 26 * MINUTE;
    for (let t = 0; t < limit && gameOverOf(run.messages) === undefined; t++) { drive(run, t); run.host.stepOnce(); }
    const over = gameOverOf(run.messages);
    process.stderr.write(`[ford win] ended at tick ${run.world.tick}\n`);
    expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(limit);
    expect(objectiveStates(run)).toMatchObject({ hold: 'complete', cross: 'complete' });
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
    expect(over!.stats.map((s) => s.player)).toEqual([1, 2]);
  }, 900_000);

  it('loss: Hard, slot 1 idle: the waves take the base, the mission ends lost for slot 2', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const limit = 25 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[ford loss] ended at tick ${run.world.tick}, first contact ${run.contact.tick}\n`);
    expect(run.contact.tick!).toBeGreaterThanOrEqual(3 * MINUTE);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [2], cause: 'mission' });
    expect(owned(run, 1).some((o) => o.template.id === 'u2050.CommandHub')).toBe(false);
    expect(objectiveStates(run)['cross']).not.toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  // Kaiya's Normal run: a wave was announced and nothing arrived before the relief. The waves walked under the neutral turrets on Mill Island and died there.
  it('the hold is attacked on Normal: with slot 1 idle, a wave reaches the outpost inside 5 minutes, and more than one wave does before the relief', async () => {
    const run = await startMission(ID, { difficulty: 'normal' });
    const reached = new Set<number>();
    for (let t = 0; t < 9 * MINUTE; t++) {
      run.host.stepOnce();
      if (t % 150 !== 0) continue;
      for (const o of owned(run, 3)) if (Math.hypot(o.pos.x - 1100, o.pos.y - 820) < 500) reached.add(o.id);
    }
    expect(run.contact.tick!).toBeLessThanOrEqual(5 * MINUTE);
    expect(reached.size).toBeGreaterThanOrEqual(15); // wave 1 is 8 units: more than it alone
  }, 900_000);

  it('warns before the Misfire Cannon fires: units sent to the east War Factory hear it while still whole', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    // the events as the world steps (the host drops the per-tick messages)
    const seen: { type: string; tick: number; line?: string; victim?: number }[] = [];
    const step = run.world.step.bind(run.world);
    (run.world as { step: unknown }).step = (o?: unknown) => {
      const r = (step as (o?: unknown) => { events: typeof seen })(o);
      seen.push(...r.events.filter((e) => e.type === 'missionSay' || e.type === 'damaged'));
      return r;
    };
    run.host.stepOnce();
    const wardens = new Set(owned(run, 1).filter((o) => o.template.id === 'u2050.Warden').map((o) => o.id));
    order(run, [...wardens], { x: 2020, y: 1040 });
    const hit = () => seen.find((e) => e.type === 'damaged' && wardens.has(e.victim!));
    for (let t = 0; t < 2 * MINUTE && hit() === undefined; t++) run.host.stepOnce();
    const warned = seen.find((e) => e.type === 'missionSay' && e.line === 'cannon');
    process.stderr.write(`[ford cannon] warned at tick ${warned?.tick}, first hit on a Warden ${hit()?.tick ?? 'none'}\n`);
    expect(warned).toBeDefined();
    expect(hit()).toBeDefined();
    expect(warned!.tick).toBeLessThan(hit()!.tick);
  }, 900_000);

  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    it(`first contact: ${difficulty}, slot 1 idle: the first wave is on its hidden timer and nothing of slot 1 is damaged before 3:00`, async () => {
      const run = await startMission(ID, { difficulty });
      let wave: number | null = null;
      for (let t = 0; t < 12 * MINUTE && run.contact.tick === null; t++) {
        run.host.stepOnce();
        if (wave === null && owned(run, 3).length > 0) wave = run.world.tick;
      }
      process.stderr.write(`[ford contact ${difficulty}] first wave at ${wave}, first damage to slot 1 at ${run.contact.tick}\n`);
      expect(wave).not.toBeNull();
      expect(wave!).toBeGreaterThanOrEqual(({ easy: 210, normal: 195, hard: 180 })[difficulty] * 30);
      expect(run.contact.tick).not.toBeNull();
      expect(run.contact.tick!).toBeGreaterThanOrEqual(3 * MINUTE);
    }, 900_000);
  }
});
