// Mission 2.1 "Five Fingers", headless on the page's start path: a win (a scripted player masses Barbs and breaks the base, and the Jacks really steal pool vehicles with the Override, which the mission's theft
// switch lets them keep), a loss (idle on Hard, the camp falls), first contact on Easy (idle), and a save and load after a steal. On tests/slow-tests.txt like Act 1's.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MissionDoc } from '../../../../packages/packs/src/mission';
import { gameOverOf, lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned } from './missionDriver';
import { FINGERS, ID, JACK, drive, driveMass, membersOf, poolOf, stealPools } from './fiveFingersDriver';

/** The Kiln recovery column is the script player's (slot 3) team `recovery`: the tick its first unit stands. */
const columnOut = (run: Run): boolean => membersOf(run, 'recovery').length > 0;
/** Slot 1's vehicles taken from the pools. */
const stolen = (run: Run) => FINGERS.flatMap((f) => poolOf(run, f).filter((o) => o.owner === 1));
const HUNT_FROM = 7 * MINUTE;

describe('Five Fingers headless', () => {
  it('opening view: the start view is on the four Jacks, so a player sees them without hunting, and nothing moves the camera in the first minute', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < MINUTE; t++) run.host.stepOnce();
    const jacks = owned(run, 1).filter((o) => o.template.id === JACK);
    expect(jacks).toHaveLength(4);
    const cx = jacks.reduce((n, o) => n + o.pos.x, 0) / 4, cy = jacks.reduce((n, o) => n + o.pos.y, 0) / 4;
    const doc = JSON.parse(readFileSync(new URL('../../../../content/campaign/act2/five-fingers.json', import.meta.url), 'utf8')) as MissionDoc;
    const view = doc.areas.find((a) => a.id === doc.startView)!.circle;
    expect(Math.hypot(view[0] - cx, view[1] - cy)).toBeLessThan(400);
    expect(run.contact.cameras).toEqual([]);
  }, 120_000);

  it('win: Easy, the Jacks steal pool vehicles (kept 5 minutes on), the recovery column comes, and slot 1 ends mission-won inside 30 game minutes', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    const limit = 30 * MINUTE;
    let firstSteal: number | null = null;
    let keptCheck: { id: number; at: number } | null = null;
    let stillMine: boolean | null = null;
    let colAt: number | null = null;
    let doneAt: number | null = null;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) {
      driveMass(run, t);
      run.host.stepOnce();
      if (firstSteal === null && stolen(run).length > 0) { firstSteal = run.world.tick; keptCheck = { id: stolen(run)[0]!.id, at: firstSteal }; }
      if (keptCheck !== null && stillMine === null && run.world.tick >= keptCheck.at + 5 * MINUTE) {
        const o = run.world.get(keptCheck.id);
        stillMine = o !== undefined && o.owner === 1 && run.world.objectsOf(1).some((x) => x.id === keptCheck!.id);
      }
      if (colAt === null && columnOut(run)) colAt = run.world.tick;
      if (doneAt === null && objectiveStates(run)['fingers'] === 'complete') doneAt = run.world.tick;
    }
    const over = finalOver(run);
    process.stderr.write(`[five-fingers win] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min); first steal ${firstSteal}, fingers done ${doneAt}, column ${colAt}, kept 5 min later ${stillMine}\n`);
    expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(limit);
    expect(objectiveStates(run)).toEqual({ fingers: 'complete', break: 'complete' });
    expect(firstSteal).not.toBeNull();
    expect(doneAt).not.toBeNull();
    expect(colAt).not.toBeNull();
    expect(colAt!).toBeGreaterThanOrEqual(doneAt! + 30 * 30);
    expect(stillMine).toBe(true);
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
    expect(gameOverOf(run.messages)?.stats.map((s) => s.player)).toEqual([1, 2]);
  }, 1_800_000);

  it('loss: Hard, slot 1 idle: the Kiln AI takes the camp and the mission ends lost', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const limit = 30 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[five-fingers loss] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min)\n`);
    const over = finalOver(run);
    expect(over).toMatchObject({ over: true, cause: 'mission' });
    expect(over!.winners).not.toContain(1);
    expect(objectiveStates(run)['fingers']).not.toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
    expect(owned(run, 1).some((o) => o.template.id === 'u2050.Hideout')).toBe(false);
  }, 900_000);

  it('first contact: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < 12 * MINUTE && run.contact.tick === null; t++) run.host.stepOnce();
    process.stderr.write(`[five-fingers contact easy] first damage to slot 1 at ${run.contact.tick} (${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2)} min)\n`);
    expect(run.contact.tick).not.toBeNull();
    expect(run.contact.tick!).toBeGreaterThanOrEqual(6 * MINUTE);
  }, 900_000);

  it('save and load: after a steal, a checkpoint load and a replay load agree with the live game and carry on the same', async () => {
    const o = { difficulty: 'easy' as const, autopilot: true };
    const live = await startMission(ID, o);
    let stolenAt: number | null = null;
    let t = 0;
    for (; t < 15 * MINUTE; t++) {
      drive(live, t, HUNT_FROM);
      live.host.stepOnce();
      if (stolenAt === null && stolen(live).length > 0) stolenAt = live.world.tick;
      if (stolenAt !== null && live.world.tick >= stolenAt + 2 * MINUTE) break;
    }
    expect(stolenAt).not.toBeNull();
    const taken = stolen(live).map((v) => v.id);
    expect(taken.length).toBeGreaterThan(0);
    const saved = live.host.saveState();
    expect(saved.world).toBe(true);
    expect(saved.checkpoint).not.toBeNull();
    const savedStates = objectiveStates(live);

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
      // the stolen vehicles are still slot 1's after the load (the ledger and its theft switch came back)
      expect(taken.every((id) => r.world.get(id)?.owner === 1)).toBe(true);
    }

    // carry on 450 ticks: the same orders go to all three, and the Jacks go on stealing in all three, even past the third pool (the theft switch survived the load, or a loaded Jack's press would be refused)
    const worlds: Run[] = [live, byState, byReplay];
    const heldBefore = stolen(live).length;
    for (let k = 0; k < 450; k++, t++) worlds.forEach((w) => { if (k % 150 === 0) stealPools(w); w.host.stepOnce(); });
    const seen = worlds.map((w) => [w.world.tick, w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages)), stolen(w).length]);
    process.stderr.write(`[five-fingers save/load] saved at tick ${saved.tick} with ${heldBefore} stolen, carried on to ${live.world.tick} with ${stolen(live).length}\n`);
    expect(stolen(live).length).toBeGreaterThan(heldBefore);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  }, 900_000);
});
