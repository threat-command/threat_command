// Mission 1.4 "Lift" (docs/plans/campaign-rework.md 2.3), headless on the page's start path: a win (the escort leads each convoy one waypoint ahead, A on the bridge road, B and C on the headland road after
// the wake), idle (the trucks never leave the quay, and the last ship ends the run), the quota losses, a leg-by-leg check that no trigger strands a convoy on either road, a driver that secures only the causeway,
// and a save and load with a convoy on the road. Needs Track S's `not` (merged at 3aa8314be). On tests/slow-tests.txt like Landfall's.
import { beforeAll, describe, expect, it } from 'vitest';
import { lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { startMissionDebug } from './missionDebug';
import { MINUTE, finalOver, objectiveStates, owned, timerEnd } from './missionDriver';
import { CONVOYS, ROAD, WP, convoyIds, driveLift, harbourCount, inWaypoint, standardPlan, trucks } from './liftDriver';
import type { Convoy, LiftPlan, Road } from './liftDriver';

const ID = 'lift';
const log = (s: string): void => void process.stderr.write(`${s}\n`);
const LAST_SHIP = { easy: 1080, normal: 960, hard: 900 };

/** Plays the plan to the end or `limit` ticks, noting the first tick each convoy stood in each waypoint. */
function play(run: Run, plan: LiftPlan, limit: number, until: () => boolean = () => false): Record<string, number> {
  const reached: Record<string, number> = {};
  for (let t = 0; t < limit && finalOver(run) === undefined && !until(); t++) {
    driveLift(run, t, plan); run.host.stepOnce();
    if (t % 15 === 0) for (const c of CONVOYS) for (const id of new Set([...ROAD.bridge, ...ROAD.head])) if (reached[`${c}:${id}`] === undefined && inWaypoint(run, c, id) > 0) reached[`${c}:${id}`] = run.world.tick;
  }
  return reached;
}
const alive = (run: Run): number => owned(run, 2).filter((o) => o.template.id.endsWith('Dart')).length;

describe('Lift headless', () => {
  it('win: Easy, the escort leads the convoys one waypoint ahead, and the harbour holds the quota inside the last ship', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    const limit = LAST_SHIP.easy * 30;
    let machinesWoke = false;
    
    const reached = play(run, standardPlan({ A: 'bridge', B: 'head', C: 'head' }), limit, () => {
      if (!machinesWoke && run.world.tick % 15 === 0) machinesWoke = owned(run, 4).some((o) => !o.template.kinds.includes('structure') && Math.hypot(o.pos.x - 500, o.pos.y - 1100) > 150);
      return false;
    });
    log(`[lift win] ended at tick ${run.world.tick}, trucks alive ${alive(run)}, in the harbour ${harbourCount(run)}, arrivals ${JSON.stringify(Object.fromEntries(CONVOYS.map((c) => [c, reached[`${c}:harbour`]])))}`);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThan(limit);
    expect(harbourCount(run)).toBeGreaterThanOrEqual(9);
    expect(objectiveStates(run)['quota']).toBe('complete');
    // 2ftp6wqy2p7h: with all 15 alive the ship holds past the quota, so the bonus can be had
    expect(alive(run)).toBe(15);
    expect(harbourCount(run)).toBe(15);
    expect(objectiveStates(run)['all']).toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
    // the machines woke: their frames left the relay cluster for the headland causeway
    expect(machinesWoke).toBe(true);
  }, 900_000);

  it('idle: Easy, slot 1 does nothing: no truck ever leaves the quay, and the run is lost on the exact tick the last ship leaves', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < 40; t++) run.host.stepOnce();
    const last = timerEnd(run, 'last');
    expect(last).toBe(LAST_SHIP.easy * 30 + 30); // started by `open`, at 1 s
    let farthest = 0;
    for (let t = 0; t < 19 * MINUTE && finalOver(run) === undefined; t++) {
      run.host.stepOnce();
      if (t % 150 === 0) for (const c of CONVOYS) for (const o of trucks(run, c)) farthest = Math.max(farthest, Math.hypot(o.pos.x - WP['quay']!.x, o.pos.y - WP['quay']!.y));
    }
    log(`[lift idle] ended at tick ${run.world.tick}, farthest a truck got from the quay: ${Math.round(farthest)}`);
    expect(farthest).toBeLessThan(WP['quay']!.r);
    expect(alive(run)).toBe(15);
    expect(finalOver(run)).toMatchObject({ over: true, winners: [], cause: 'mission' });
    expect(run.world.tick).toBe(last);
    expect(objectiveStates(run)['quota']).toBe('failed');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  it('the Comets come at 4:00 (7200 ticks) and not before', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    const comets = (): number => owned(run, 1).filter((o) => o.template.id === 'u2050.Comet').length;
    for (let t = 0; t < 7100; t++) run.host.stepOnce();
    expect(comets()).toBe(0);
    for (let t = 0; t < 200; t++) run.host.stepOnce();
    expect(comets()).toBe(2);
  }, 900_000);

  it('quota: the lift is lost on the tick fewer trucks than the quota are left, and not before (Easy 9 of 15, Hard 12 of 15)', async () => {
    for (const [difficulty, quota] of [['easy', 9], ['hard', 12]] as const) {
      const run = await startMissionDebug(ID, { difficulty });
      for (let t = 0; t < 40; t++) run.host.stepOnce();
      const darts = owned(run, 2).filter((o) => o.template.id.endsWith('Dart')).map((o) => o.id);
      expect(darts).toHaveLength(15);
      // down to exactly the quota: still playing
      run.world.enqueue({ type: 'debug.kill', player: 1, objects: darts.slice(0, 15 - quota) });
      for (let t = 0; t < 6; t++) run.host.stepOnce();
      expect(alive(run)).toBe(quota);
      expect(finalOver(run)).toBeUndefined();
      // one more: lost within a few ticks
      run.world.enqueue({ type: 'debug.kill', player: 1, objects: [darts[15 - quota]!] });
      const before = run.world.tick;
      for (let t = 0; t < 40 && finalOver(run) === undefined; t++) run.host.stepOnce();
      log(`[lift quota] ${difficulty}: lost at tick ${run.world.tick} (killed at ${before}) with ${alive(run)} trucks`);
      expect(alive(run)).toBe(quota - 1);
      expect(finalOver(run)).toMatchObject({ over: true, winners: [], cause: 'mission' });
      expect(run.world.tick - before).toBeLessThanOrEqual(30);
      expect(objectiveStates(run)['quota']).toBe('failed');
    }
  }, 900_000);

  it('the escort gone: the lift is lost', async () => {
    const run = await startMissionDebug(ID, { difficulty: 'normal' });
    for (let t = 0; t < 40; t++) run.host.stepOnce();
    run.world.enqueue({ type: 'debug.kill', player: 1, objects: owned(run, 1).map((o) => o.id) });
    for (let t = 0; t < 40 && finalOver(run) === undefined; t++) run.host.stepOnce();
    expect(finalOver(run)).toMatchObject({ over: true, winners: [], cause: 'mission' });
    expect(run.world.tick).toBeLessThan(60);
  }, 900_000);

  // Each case plays one road to the end. The mission ends the moment the quota is in the harbour, so C's legs on the bridge road are played after A is lost (B and C then carry the quota), and the headland road on Hard, where all three are needed.
  interface Case { name: string; difficulty: 'easy' | 'hard'; roads: Record<Convoy, Road>; lost?: Convoy; convoys: Convoy[] }
  const CASES: Case[] = [
    { name: 'bridge road, convoys A and B (Easy)', difficulty: 'easy', roads: { A: 'bridge', B: 'bridge', C: 'bridge' }, convoys: ['A', 'B'] },
    { name: 'bridge road, convoys B and C after A is lost (Easy)', difficulty: 'easy', roads: { A: 'bridge', B: 'bridge', C: 'bridge' }, lost: 'A', convoys: ['B', 'C'] },
    { name: 'headland road, all three convoys (Hard)', difficulty: 'hard', roads: { A: 'head', B: 'head', C: 'head' }, convoys: ['A', 'B', 'C'] },
  ];
  describe.each(CASES)('every leg of the $name', (c) => {
    let reached: Record<string, number> = {};
    let ended = 0;
    beforeAll(async () => {
      const run = await startMissionDebug(ID, { difficulty: c.difficulty });
      if (c.lost !== undefined) {
        run.world.enqueue({ type: 'debug.kill', player: 1, objects: convoyIds(run)[c.lost] });
        for (let t = 0; t < 6; t++) run.host.stepOnce();
      }
      reached = play(run, standardPlan(c.roads), LAST_SHIP[c.difficulty] * 30);
      ended = run.world.tick;
      log(`[lift legs ${c.name}] ended at tick ${ended}: ${c.convoys.map((x) => `${x} harbour ${reached[`${x}:harbour`] ?? 'never'}`).join(', ')}`);
    }, 900_000);
    const legs = c.convoys.flatMap((x) => ROAD[c.roads[x]].slice(1).map((wp, i) => [x, ROAD[c.roads[x]][i]!, wp] as const));
    it.each(legs)('convoy %s goes from %s to %s, after the leg before it', (x, from, to) => {
      const a = reached[`${x}:${from}`];
      const b = reached[`${x}:${to}`];
      expect(a, `convoy ${x} never stood in ${from}`).toBeDefined();
      expect(b, `convoy ${x} was stranded in ${from}: it never reached ${to}`).toBeDefined();
      expect(b!).toBeGreaterThanOrEqual(a!);
    });
    it('the whole road is open: every convoy reaches the harbour inside the last ship', () => {
      for (const x of c.convoys) expect(reached[`${x}:harbour`], `convoy ${x}`).toBeDefined();
      expect(ended).toBeLessThan(LAST_SHIP[c.difficulty] * 30);
    });
  });

  it('a driver that secures only the causeway: the convoy goes up to it and no further', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    const plan: LiftPlan = { ...standardPlan({ A: 'bridge', B: 'bridge', C: 'bridge' }), stopAt: 'causeway' };
    const reached = play(run, plan, 6 * MINUTE);
    log(`[lift causeway only] ${JSON.stringify(reached)} ended ${run.world.tick}`);
    expect(reached['A:causeway']).toBeDefined();
    for (const c of CONVOYS) for (const wp of ['yard', 'sheds', 'westq', 'harbour']) expect(reached[`${c}:${wp}`], `convoy ${c} in ${wp}`).toBeUndefined();
    expect(finalOver(run)).toBeUndefined();
  }, 900_000);

  it('save and load: with convoy A on the road, a checkpoint load and a replay load agree with the live game and carry on the same', async () => {
    const live = await startMission(ID, { difficulty: 'easy' });
    const plan = standardPlan({ A: 'bridge', B: 'head', C: 'head' });
    play(live, plan, 8 * MINUTE, () => inWaypoint(live, 'A', 'sheds') > 0);
    expect(inWaypoint(live, 'A', 'sheds')).toBeGreaterThan(0);
    const saved = live.host.saveState();
    expect(saved.world).toBe(true);
    expect(saved.checkpoint).not.toBeNull();
    log(`[lift save] saved at tick ${saved.tick}`);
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
      expect(owned(r, 2).map((o) => o.id).sort((a, b) => a - b)).toEqual(owned(live, 2).map((o) => o.id).sort((a, b) => a - b));
    }
    // carry on with the orders as they stand: the convoy keeps rolling from the director's state, the same everywhere
    const worlds: Run[] = [live, byState, byReplay];
    for (let k = 0; k < 1800; k++) worlds.forEach((w) => w.host.stepOnce());
    const hashes = worlds.map((w) => [w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages))]);
    expect(hashes[1]).toEqual(hashes[0]);
    expect(hashes[2]).toEqual(hashes[0]);
  }, 900_000);
});
