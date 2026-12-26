// Mission 3.2 "Iron Tide", headless on the page's start path: wins on every difficulty (the autopilot builds and fights, the driver pushes the column at the open crossings, three
// are broken), with the roundhouse relay armed at 2:00 before the third break; a loss (idle on Hard: the crossing window runs out at 5:30, with the AI still inside its no-rush time);
// the window restarting on each break; the relay and its Sentinels armed at 2:00 whatever the breaks (a crossing broken first gets no Sentinel); a relay that is destroyed (its
// Sentinels do not go dark yet: a faction id issue, see the comment below the relay kill test); the first minutes of an idle Easy game (S3); and a save and load after the Sentinels are placed.
// On tests/slow-tests.txt by its glob.
import { describe, expect, it } from 'vitest';
import { disabledMask } from '@threat-command/packs/sim';
import { gameOverOf, lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned, timerEnd } from './missionDriver';
import { ID, pushCrossings } from './ironTideDriver';
import type { MissionDifficulty } from '../../../../packages/packs/src/mission';

const WINDOW_TICKS = 420 * 30; // Easy's crossing window, 7:00
const ARM_TICK = 120 * 30; // the roundhouse relay: 2:00 after the mission opens (the open trigger is at tick 30)
const CROSSING_OBJECTIVES = ['cross23', 'cross56', 'cross34', 'cross45'];
const UNDERPOWERED = disabledMask(['underpowered']);

const broken = (run: Run): number => CROSSING_OBJECTIVES.filter((id) => objectiveStates(run)[id] === 'complete').length;
/** The relay Reactor and the Sentinels belong to slot 4, a second Null Directive script player: its only draw is the Sentinels, so they stay powered (slot 3's many guards put it in brownout tier 3). */
const machine = (run: Run, template: string): number => owned(run, 4).filter((o) => o.template.id === `u2050.${template}`).length;
const underpowered = (run: Run, template: string): number => owned(run, 4).filter((o) => o.template.id === `u2050.${template}` && ((o.disabled[0] ?? 0) & UNDERPOWERED) !== 0).length;
/** Slot 1 as the autopilot plays it, plus the scripted push (`pushCrossings`) every 10 s. */
const drive = (run: Run, tick: number): void => { if (tick % 300 === 0) pushCrossings(run); };

/** A scripted win on one difficulty: the window reset on each break is checked, and the relay's tick and the third break's tick are returned. */
async function winOn(difficulty: MissionDifficulty) {
  const run = await startMission(ID, { difficulty, autopilot: true });
  const limit = 20 * MINUTE;
  const breaks: number[] = [];
  let relayAt: number | null = null;
  let count = 0;
  for (let t = 0; t < limit && finalOver(run) === undefined; t++) {
    drive(run, t);
    run.host.stepOnce();
    if (relayAt === null && machine(run, 'Reactor') === 1) relayAt = run.world.tick;
    const now = broken(run);
    if (now !== count) {
      breaks.push(run.world.tick);
      const left = (timerEnd(run, 'window') ?? 0) - run.world.tick;
      // a break starts the 7:00 window again (Easy's; Normal and Hard run their own lengths, checked by the packs test)
      if (difficulty === 'easy') { expect(left).toBeGreaterThanOrEqual(WINDOW_TICKS - 60); expect(left).toBeLessThanOrEqual(WINDOW_TICKS + 60); }
      count = now;
    }
  }
  const over = finalOver(run);
  process.stderr.write(`[iron-tide win ${difficulty}] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), breaks at ${breaks.map((b) => (b / MINUTE).toFixed(2)).join(', ')} min, relay at ${relayAt === null ? '-' : (relayAt / MINUTE).toFixed(2)} min\n`);
  return { run, over, relayAt, thirdBreak: breaks[2] ?? null };
}

describe('Iron Tide headless', () => {
  it('win: Easy, the autopilot and the scripted push break three crossings and the mission is won inside 20 game minutes; each break starts the window again; the relay is armed before the third break', async () => {
    const { run, over, relayAt, thirdBreak } = await winOn('easy');
    expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(20 * MINUTE);
    expect(broken(run)).toBeGreaterThanOrEqual(3);
    expect(objectiveStates(run)['break']).toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
    expect(gameOverOf(run.messages)?.stats.map((s) => s.player)).toEqual([1, 2]);
    expect(relayAt).not.toBeNull();
    expect(thirdBreak).not.toBeNull();
    expect(relayAt!).toBeLessThan(thirdBreak!);
  }, 900_000);

  it('win: Normal, the scripted win meets the relay before its third break', async () => {
    const { over, relayAt, thirdBreak } = await winOn('normal');
    expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(relayAt).not.toBeNull();
    expect(relayAt!).toBeLessThan(thirdBreak!);
  }, 900_000);

  it('win: Hard, the scripted win meets the relay before its third break', async () => {
    const { over, relayAt, thirdBreak } = await winOn('hard');
    expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(relayAt).not.toBeNull();
    expect(relayAt!).toBeLessThan(thirdBreak!);
  }, 900_000);

  it('loss: Hard, slot 1 idle: the crossing window runs out at 5:30, the mission ends lost on the window (not on the AI: no base is lost, and the AI is still in its no-rush time)', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const limit = 12 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    const over = finalOver(run);
    process.stderr.write(`[iron-tide loss hard] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min)\n`);
    expect(over).toMatchObject({ over: true, cause: 'mission' });
    expect(over!.winners).not.toContain(1);
    expect(run.world.tick).toBeGreaterThanOrEqual(330 * 30);
    expect(run.world.tick).toBeLessThanOrEqual(330 * 30 + 90);
    expect(objectiveStates(run)['break']).toBe('failed');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  it('first contact: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < 7 * MINUTE && run.contact.tick === null && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[iron-tide contact easy] first damage to slot 1 at ${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2) + ' min'}\n`);
    expect(run.contact.tick === null || run.contact.tick >= 6 * MINUTE).toBe(true);
  }, 900_000);

  it('arm: the relay and its four Sentinels are placed at 2:00 with nothing broken; with a crossing broken first (Normal, before 2:00), that crossing gets no Sentinel; the Sentinels are powered while the relay stands', async () => {
    // (a) idle: the relay and the four Sentinels appear at 2:00, and they are not underpowered while the relay stands
    const idle = await startMission(ID, { difficulty: 'easy' });
    let relayAt: number | null = null;
    for (let t = 0; t < 3 * MINUTE && (relayAt === null || idle.world.tick < relayAt + 30); t++) {
      idle.host.stepOnce();
      if (relayAt === null && machine(idle, 'Reactor') === 1) relayAt = idle.world.tick;
    }
    // counted 30 ticks after the relay: the neutral Misfire Cannons (range 480) at crossings 34 and 56 shoot the Sentinels there within about a minute, so a later count measures them
    process.stderr.write(`[iron-tide arm idle] relay placed at tick ${relayAt} (${relayAt === null ? '-' : (relayAt / MINUTE).toFixed(2) + ' min'}), sentinels ${machine(idle, 'Sentinel')}, underpowered ${underpowered(idle, 'Sentinel')}\n`);
    expect(relayAt).not.toBeNull();
    expect(relayAt!).toBeGreaterThanOrEqual(ARM_TICK);
    expect(relayAt!).toBeLessThanOrEqual(ARM_TICK + 90);
    expect(machine(idle, 'Sentinel')).toBe(4);
    expect(underpowered(idle, 'Sentinel')).toBe(0);

    // (b) Normal, one crossing broken before 2:00: the Sentinel for it is never placed
    const run = await startMission(ID, { difficulty: 'normal', autopilot: true });
    let breakAt: number | null = null;
    for (let t = 0; t < ARM_TICK && breakAt === null; t++) { drive(run, t); run.host.stepOnce(); if (broken(run) >= 1) breakAt = run.world.tick; }
    expect(breakAt).not.toBeNull();
    expect(breakAt!).toBeLessThan(ARM_TICK);
    const firstBroken = CROSSING_OBJECTIVES.find((id) => objectiveStates(run)[id] === 'complete')!;
    const at = firstBroken === 'cross23' ? { x: 1095, y: 3000 } : firstBroken === 'cross56' ? { x: 4905, y: 3000 } : firstBroken === 'cross34' ? { x: 2047, y: 4650 } : { x: 3953, y: 4650 };
    let relay2: number | null = null;
    for (let t = 0; t < 3 * MINUTE && (relay2 === null || run.world.tick < relay2 + 30) && finalOver(run) === undefined; t++) {
      run.host.stepOnce();
      if (relay2 === null && machine(run, 'Reactor') === 1) relay2 = run.world.tick;
    }
    const near = owned(run, 4).filter((o) => o.template.id === 'u2050.Sentinel' && Math.hypot(o.pos.x - at.x, o.pos.y - at.y) < 400);
    process.stderr.write(`[iron-tide arm after break] ${firstBroken} broken at ${(breakAt! / MINUTE).toFixed(2)} min, relay at ${relay2 === null ? '-' : (relay2 / MINUTE).toFixed(2) + ' min'}, sentinels ${machine(run, 'Sentinel')}, near the broken crossing ${near.length}\n`);
    expect(relay2).not.toBeNull();
    expect(relay2!).toBeGreaterThanOrEqual(ARM_TICK);
    expect(relay2!).toBeLessThanOrEqual(ARM_TICK + 90);
    expect(machine(run, 'Sentinel')).toBe(3);
    expect(near).toHaveLength(0);
  }, 900_000);

  /** Kills the roundhouse relay with the column (`attackObject` on the Reactor) and returns whether it is gone. */
  function killRelay(run: Run): boolean {
    const reactor = owned(run, 4).find((o) => o.template.id === 'u2050.Reactor');
    if (reactor === undefined) return false;
    const army = owned(run, 1).filter((o) => o.template.kinds.includes('canAttack') && !o.template.kinds.includes('structure'));
    run.host.handle({ t: 'command', command: { type: 'attackObject', player: 1, objects: army.map((o) => o.id), target: reactor.id } });
    for (let t = 0; t < 6 * MINUTE && owned(run, 4).some((o) => o.id === reactor.id && o.template.id === 'u2050.Reactor'); t++) run.host.stepOnce();
    return !owned(run, 4).some((o) => o.id === reactor.id);
  }

  it('relay killed: the column can destroy the roundhouse relay once it is armed', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < ARM_TICK + 90; t++) run.host.stepOnce();
    expect(machine(run, 'Reactor')).toBe(1);
    const dead = killRelay(run);
    process.stderr.write(`[iron-tide relay kill] reactor destroyed: ${dead} at tick ${run.world.tick}\n`);
    expect(dead).toBe(true);
  }, 900_000);

  // Not checked here: the relay's death does not darken the Sentinels yet, because the machine player's faction is the short id 'null-directive' (the short-id issue, Redcut and Act 2 too).

  it('save and load: after the relay and its Sentinels are placed, a checkpoint load and a replay load agree with the live game and carry on the same', async () => {
    const o = { difficulty: 'easy' as const };
    const live = await startMission(ID, o);
    for (let t = 0; t < ARM_TICK + 300; t++) live.host.stepOnce();
    expect(machine(live, 'Reactor')).toBe(1);
    expect(machine(live, 'Sentinel')).toBe(4);
    expect(finalOver(live)).toBeUndefined();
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
      expect(machine(r, 'Sentinel')).toBe(4);
      expect(lastMission(r.messages)).toEqual(lastMission(live.messages));
    }

    // carry on 300 ticks: the same orders go to all three (none: the game is idle)
    const worlds: Run[] = [live, byState, byReplay];
    for (let k = 0; k < 300; k++) worlds.forEach((w) => w.host.stepOnce());
    const seen = worlds.map((w) => [w.world.tick, w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages))]);
    process.stderr.write(`[iron-tide save/load] saved at tick ${saved.tick}, carried on to ${live.world.tick}\n`);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  }, 900_000);
});
