// Mission 3.4 "Firebreak", headless on the page's start path: a win (the autopilot builds, the driver burns the blocks and kills the repair crews), a loss (idle on Hard, no later than the farm clock), the farm clock itself (Easy, nothing burned),
// the first minutes of an idle Easy game (S3), the repair twist (a ruin's crew stands thirty seconds and the block is back, once; a save and load in the middle of the hold and after it), and how long
// Firestorm's burning ground lasts. On tests/slow-tests.txt by its glob.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned, timerEnd } from './missionDriver';
import { BLOCK_AT, ID, blocksOf, crewsOf, massedBurn, pushBlocks } from './firebreakDriver';

const downBlocks = (run: Run): number[] => BLOCK_AT.map((b) => b.n).filter((n) => !blocksOf(run).has(n));
const armedOf = (run: Run) => owned(run, 1).filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable'));

/** The strike team (no autopilot) shoots the standing blocks among `which` one at a time, nearest first, every 10 s; once none of them stands it goes home to the camp. */
function strike(run: Run, which: number[]): void {
  const live = blocksOf(run);
  const targets = BLOCK_AT.filter((b) => which.includes(b.n) && live.has(b.n));
  const army = armedOf(run);
  if (army.length === 0) return;
  if (targets.length === 0) { run.host.handle({ t: 'command', command: { type: 'move', player: 1, objects: army.map((o) => o.id), to: { x: 3000, y: 1150 } } }); return; }
  const cx = army.reduce((a, o) => a + o.pos.x, 0) / army.length;
  const cy = army.reduce((a, o) => a + o.pos.y, 0) / army.length;
  const t = targets.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0]!;
  run.host.handle({ t: 'command', command: { type: 'attackObject', player: 1, objects: army.map((o) => o.id), target: live.get(t.n)!.id } });
}

/** A checkpoint load and a replay load of the live game's save: same tick, hashes, objective states, timers and mission panel as the live game. */
async function roundTrip(live: Run, o: { difficulty: 'easy'; autopilot?: boolean }): Promise<Run[]> {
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
    expect(downBlocks(r)).toEqual(downBlocks(live));
    expect(crewsOf(r).length).toBe(crewsOf(live).length);
  }
  return [live, byState, byReplay];
}

describe('Firebreak headless', () => {
  // Normal needs the massed push: fed in as they are built, the units take the two open blocks and no more
  for (const { difficulty, clock } of [{ difficulty: 'easy', clock: 16 }, { difficulty: 'normal', clock: 15 }] as const) {
    it(`win: ${difficulty}, slot 1 under the autopilot with the scripted burn has four blocks down at once and ends mission-won inside the ${clock}:00 farm clock`, async () => {
      const run = await startMission(ID, { difficulty, autopilot: true });
      const limit = clock * MINUTE;
      const log: string[] = [];
      let last = '';
      for (let t = 0; t < limit && finalOver(run) === undefined; t++) {
        if (difficulty === 'normal') massedBurn(run, t);
        else if (t % 300 === 0) pushBlocks(run);
        run.host.stepOnce();
        const now = downBlocks(run).join('');
        if (now !== last) { log.push(`${(run.world.tick / MINUTE).toFixed(2)}m:[${now}]`); last = now; }
      }
      const over = finalOver(run);
      process.stderr.write(`[firebreak win ${difficulty}] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), blocks down over time ${log.join(' ')}\n`);
      expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
      expect(run.world.tick).toBeLessThanOrEqual(limit);
      expect(objectiveStates(run)).toEqual({ burn: 'complete' });
      expect(downBlocks(run).length).toBeGreaterThanOrEqual(4);
      expect(run.world.mission?.()?.ended).toBe('win');
      expect(lastMission(run.messages)?.ended).toBe('win');
      expect(gameOverOf(run.messages)?.stats.map((s) => s.player)).toEqual([1, 2]);
    }, 900_000);
  }

  it('loss: Hard, slot 1 idle: the mission ends lost no later than the 14:00 farm clock', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const limit = 16 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[firebreak loss] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min)\n`);
    const over = finalOver(run);
    expect(over).toMatchObject({ over: true, cause: 'mission' });
    expect(over!.winners).not.toContain(1);
    // the machines raze an idle base at about 14:00, so it may or may not still be standing; the clock itself is proved on Easy below
    expect(run.world.tick).toBeLessThanOrEqual(14 * MINUTE + 60);
    // razed, `burn` stays active; timed out, it is failed: either way it was not done
    expect(objectiveStates(run)['burn']).not.toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  it('loss: Easy, the autopilot defends and no block is burned: the 16:00 farm clock runs out with the base standing and the mission ends lost', async () => {
    // an idle base is razed just short of 16:00, so the autopilot holds it
    const run = await startMission(ID, { difficulty: 'easy', autopilot: true });
    for (let t = 0; t < 18 * MINUTE && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[firebreak clock easy] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min)\n`);
    const over = finalOver(run);
    expect(over).toMatchObject({ over: true, cause: 'mission' });
    expect(over!.winners).not.toContain(1);
    expect(run.world.tick).toBeGreaterThanOrEqual(16 * MINUTE);
    expect(run.world.tick).toBeLessThanOrEqual(16 * MINUTE + 60);
    expect(owned(run, 1).some((o) => o.template.kinds.includes('mpCountForVictory'))).toBe(true);
    expect(objectiveStates(run)['burn']).toBe('failed');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  it('first contact: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < 12 * MINUTE && run.contact.tick === null; t++) run.host.stepOnce();
    process.stderr.write(`[firebreak contact easy] first damage to slot 1 at ${run.contact.tick} (${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2)} min)\n`);
    expect(run.contact.tick === null || run.contact.tick >= 6 * MINUTE).toBe(true);
  }, 900_000);

  it('repairs: blocks burned early are rebuilt once by the crews that come at 7:00 (30 s on the ruin, saves load in the middle of the hold and after it) and a rebuilt block counts as standing (mutation: drop `placeObjects` from trigger `rebuild1` and the final-rebuild assertion fails)', async () => {
    const o = { difficulty: 'easy' as const };
    const live = await startMission(ID, o);
    let t = 0;
    const step = (until: number, shoot = true): void => { for (; t < until; t++) { if (t % 300 === 0) strike(live, shoot ? [1, 2] : []); live.host.stepOnce(); } };
    expect(downBlocks(live)).toEqual([]);
    step(5 * MINUTE);
    process.stderr.write(`[firebreak rebuild] blocks down at 5:00 ${JSON.stringify(downBlocks(live))}\n`);
    expect(downBlocks(live)).toEqual([1, 2]);
    expect(crewsOf(live)).toHaveLength(0);
    expect(objectiveStates(live)).toEqual({ burn: 'active' });
    // 7:00: a crew team of two Assemblers per ruin comes out of the yard
    step(7 * MINUTE + 30, false);
    expect(crewsOf(live)).toHaveLength(4);
    // the hold on a ruin: a shown timer runs while the crew stands in the ring
    let held = false;
    for (; t < 9 * MINUTE && !held; t++) { if (t % 300 === 0) strike(live, []); live.host.stepOnce(); held = timerEnd(live, 'rebuild1') !== undefined && downBlocks(live).includes(1); }
    expect(held).toBe(true);
    const mid = await roundTrip(live, o);
    for (let k = 0; k < 300; k++, t++) mid.forEach((w) => w.host.stepOnce());
    const seen = mid.map((w) => [w.world.tick, w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages))]);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
    // 30 s on the ruin and the blocks stand again: the two count against the player
    step(9 * MINUTE, false);
    process.stderr.write(`[firebreak rebuild] blocks down at 9:00 ${JSON.stringify(downBlocks(live))}, rebuild timers ${JSON.stringify(live.world.mission?.()?.timers)}\n`);
    expect(downBlocks(live)).toEqual([]);
    expect(objectiveStates(live)).toEqual({ burn: 'active' });
    const after = await roundTrip(live, o);
    expect(after).toHaveLength(3);
    // shot down again, a block stays down: a ruin is rebuilt once (the crews are still on the ruins)
    step(11 * MINUTE);
    expect(downBlocks(live)).toEqual([1, 2]);
    step(13 * MINUTE);
    expect(downBlocks(live)).toEqual([1, 2]);
    expect(objectiveStates(live)).toEqual({ burn: 'active' });
  }, 900_000);

  it('burning ground: an Ember shell under Firestorm leaves a fire that burns for 16 seconds (480 ticks), twice the 8 seconds of any other fire', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    const first = new Map<number, number>();
    const lastSeen = new Map<number, number>();
    const embers = owned(run, 1).filter((o) => o.template.id === 'u2050.Ember').map((o) => o.id);
    expect(embers.length).toBe(4);
    run.host.handle({ t: 'command', command: { type: 'attackPosition', player: 1, objects: embers, to: { x: 3000, y: 1330 } } });
    for (let t = 0; t < 40 * 30; t++) {
      run.host.stepOnce();
      for (const o of run.world.objects()) if (o.template.id === 'u2050.Field_KilnBurnField') { if (!first.has(o.id)) first.set(o.id, run.world.tick); lastSeen.set(o.id, run.world.tick); }
    }
    const lives = [...first.entries()].filter(([id]) => lastSeen.get(id)! < run.world.tick - 30).map(([id, f]) => lastSeen.get(id)! - f + 1);
    process.stderr.write(`[firebreak fire] ${first.size} fields seen, lifetimes (ticks) ${JSON.stringify(lives)}\n`);
    expect(first.size).toBeGreaterThan(0);
    expect(lives.length).toBeGreaterThan(0);
    for (const l of lives) { expect(l).toBeGreaterThanOrEqual(470); expect(l).toBeLessThanOrEqual(490); }
    // the client draws the fire for as long as the sim burns it: the skin's lifetime is what was just measured
    const skin = JSON.parse(readFileSync(new URL('../../../../content/packs/engine-generic/fx/fields.json', import.meta.url), 'utf8')) as { fields: { object: string; lifetimeTicks: number; fadeTicks?: number; edge?: boolean }[] };
    const row = skin.fields.find((f) => f.object === 'u2050.Field_KilnBurnField')!;
    for (const l of lives) expect(Math.abs(row.lifetimeTicks - l)).toBeLessThanOrEqual(1);
    expect(row.edge).toBe(true);
    expect(row.fadeTicks).toBeGreaterThanOrEqual(90);
  }, 900_000);
});
