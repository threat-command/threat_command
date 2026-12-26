// Mission 3.3 "The Line", headless on the page's start path: a win (the scripted player stages on the south motorway, kills the south branch's Assembler at its stop and chases the other), a loss
// (idle on Hard: the crew walks its route and a last relay goes up), each branch's route on its own (so every leg paths), a relay that needs a live Assembler, the Crawler as the only
// factory, the first minutes of an idle Easy game (S3), and a save and load after relay 1 has been placed. On tests/slow-tests.txt by its glob.
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, planOf, restoreMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned } from './missionDriver';
import { startMissionDebug } from './missionDebug';
import { ID, armyOf, assemblers, crawlerOf, driveLine } from './theLineDriver';

/** Where each relay's Reactor stands (content/campaign/act3/the-line.json), by relay team. */
const REACTOR = { relay1: [2660, 1600], relay2: [2490, 2490], relay3a: [1300, 2640], relay4a: [200, 2640], relay3b: [2660, 3200], relay4b: [2640, 4600] } as const;
type Relay = keyof typeof REACTOR;
const relayUp = (run: Run, r: Relay): boolean => owned(run, 2).some((o) => o.template.id === 'u2050.Reactor' && Math.hypot(o.pos.x - REACTOR[r][0], o.pos.y - REACTOR[r][1]) < 5);
const relays = (run: Run): Relay[] => (Object.keys(REACTOR) as Relay[]).filter((r) => relayUp(run, r));
const kill = (run: Run, ids: number[]): void => run.world.enqueue({ type: 'debug.kill', player: 1, objects: ids });
/** The ids of the machine team's Assembler that stands nearest a point (the two teams start at the same yard, so which is which is told by where each one goes). */
const asmIds = (run: Run): number[] => assemblers(run).map((o) => o.id);

/** The player's orders every 10 s, with a Ram queued every 20 s. */
const drive = (run: Run, tick: number): void => { if (tick % 300 === 0) driveLine(run, { train: tick % 600 === 0 }); };

/** A scripted win on one difficulty, by the mission's own condition: both Assemblers destroyed with neither branch's last relay up. */
async function winOn(difficulty: 'easy' | 'normal') {
  const run = await startMission(ID, { difficulty });
  const limit = 10 * MINUTE;
  const log: string[] = [];
  for (let t = 0; t < limit && finalOver(run) === undefined; t++) {
    drive(run, t);
    run.host.stepOnce();
    if (t % 450 === 0) log.push(`${(t / MINUTE).toFixed(1)}m:${assemblers(run).length}asm/${armyOf(run).length}army/${relays(run).join('+')}`);
  }
  process.stderr.write(`[the-line win ${difficulty}] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), army ${armyOf(run).length}, relays up ${relays(run).join(',')}; ${log.join(' ')}\n`);
  expect(finalOver(run)).toMatchObject({ over: true, winners: [1], cause: 'mission' });
  expect(run.world.tick).toBeLessThanOrEqual(limit);
  expect(objectiveStates(run)['cut']).toBe('complete');
  expect(assemblers(run)).toHaveLength(0);
  expect(relays(run)).not.toContain('relay4a');
  expect(relays(run)).not.toContain('relay4b');
  expect(run.world.mission?.()?.ended).toBe('win');
  expect(lastMission(run.messages)?.ended).toBe('win');
  expect(gameOverOf(run.messages)?.stats.map((s) => s.player)).toEqual([1]);
}

describe('The Line headless', () => {
  it('win: Easy, the scripted player stages on the south motorway, kills the south branch\'s Assembler at its stop and then the other one, and the mission ends won inside 10 game minutes', async () => {
    await winOn('easy');
  }, 900_000);

  it('win: Normal, the same scripted player wins: both Assemblers die before either branch finishes its line', async () => {
    await winOn('normal');
  }, 900_000);

  it('loss: Hard, slot 1 idle: the crew walks all four stops, a branch\'s last relay goes up and the mission ends lost with the Crawler alive', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const limit = 12 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[the-line loss] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), relays up ${relays(run).join(',')}\n`);
    expect(finalOver(run)).toMatchObject({ over: true, cause: 'mission' });
    expect(finalOver(run)!.winners).not.toContain(1);
    expect(relays(run).some((r) => r === 'relay4a' || r === 'relay4b')).toBe(true);
    expect(relays(run)).toEqual(expect.arrayContaining(['relay1', 'relay2']));
    expect(crawlerOf(run)).toBeDefined();
    expect(objectiveStates(run)['cut']).not.toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 900_000);

  for (const branch of [{ name: 'west (the Drone Tower branch)', dead: 'asmB', through: ['relay3a', 'relay4a'], not: ['relay3b', 'relay4b'] }, { name: 'south (the War Factory branch)', dead: 'asmA', through: ['relay3b', 'relay4b'], not: ['relay3a', 'relay4a'] }] as const) {
    it(`route: the ${branch.name} walks every leg on its own (the other branch's Assembler killed when the crew splits) and its last relay ends the mission lost`, async () => {
      const run = await startMissionDebug(ID, { difficulty: 'easy' });
      // the two Assemblers are the first two machine objects of their teams: the teams start in file order, asmA first, so the ids tell them apart
      const [a, b] = asmIds(run).sort((x, y) => x - y);
      // the whole crew walks to the overpass and splits there (relay 2 goes up and the branch orders are given); then the other branch's Assembler is killed, so only this branch is left to walk
      for (let t = 0; t < 12 * MINUTE && !relayUp(run, 'relay2'); t++) run.host.stepOnce();
      expect(relayUp(run, 'relay2')).toBe(true);
      kill(run, [(branch.dead === 'asmA' ? a : b) as number]);
      for (let t = 0; t < 12 * MINUTE && finalOver(run) === undefined; t++) run.host.stepOnce();
      const up = relays(run);
      process.stderr.write(`[the-line route ${branch.dead} dead] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), relays up ${up.join(',')}\n`);
      expect(run.world.mission?.()?.ended).toBe('lose');
      expect(up).toEqual(expect.arrayContaining(['relay1', 'relay2', ...branch.through]));
      for (const r of branch.not) expect(up).not.toContain(r);
    }, 900_000);
  }

  it('a relay goes up only while its branch\'s Assembler lives: the south Assembler killed during its stop, no relay 3 goes up on that branch, and the west branch\'s does (mutation: drop `not teamDestroyed asmB` from trigger relay3b and the first assertion fails)', async () => {
    const run = await startMissionDebug(ID, { difficulty: 'easy' });
    const [a, b] = asmIds(run).sort((x, y) => x - y) as [number, number];
    // idle until the south branch's stop timer is running, then kill the south Assembler (asmB's route is south)
    let t = 0;
    for (; t < 10 * MINUTE && run.world.mission?.()?.timers?.find((x) => x.id === 'stop3b') === undefined; t++) run.host.stepOnce();
    expect(run.world.mission?.()?.timers?.find((x) => x.id === 'stop3b')).toBeDefined();
    kill(run, [b]);
    for (let k = 0; k < 70 * 30; k++) run.host.stepOnce();
    process.stderr.write(`[the-line relay needs asm] at tick ${run.world.tick}: relays up ${relays(run).join(',')}, Assemblers left ${assemblers(run).length}\n`);
    expect(relayUp(run, 'relay3b')).toBe(false);
    expect(assemblers(run).map((o) => o.id)).toEqual([a]);
    // the west branch carries on and its relay goes up on its own timer
    for (let k = 0; k < 4 * MINUTE && finalOver(run) === undefined && !relayUp(run, 'relay3a'); k++) run.host.stepOnce();
    expect(relayUp(run, 'relay3a')).toBe(true);
    expect(relayUp(run, 'relay3b')).toBe(false);
  }, 900_000);

  it('the Forge Crawler is the only factory: with no other building standing it builds a Ram, and losing it ends the mission lost', async () => {
    const run = await startMissionDebug(ID, { difficulty: 'easy' });
    expect(owned(run, 1).some((o) => o.template.kinds.includes('structure'))).toBe(false);
    const crawler = crawlerOf(run)!;
    const rams = () => owned(run, 1).filter((o) => o.template.id === 'u2050.Ram').length;
    const before = rams();
    run.host.handle({ t: 'command', command: { type: 'train', player: 1, objects: [crawler.id], template: 'u2050.Ram', count: 1 } });
    for (let t = 0; t < 30 * 30 && rams() === before; t++) run.host.stepOnce();
    process.stderr.write(`[the-line crawler] Rams ${before} -> ${rams()} at tick ${run.world.tick}\n`);
    expect(rams()).toBe(before + 1);
    expect(finalOver(run)).toBeUndefined();
    kill(run, [crawler.id]);
    for (let t = 0; t < 5 * 30 && finalOver(run) === undefined; t++) run.host.stepOnce();
    expect(finalOver(run)).toMatchObject({ over: true, cause: 'mission' });
    expect(finalOver(run)!.winners).not.toContain(1);
    expect(run.world.mission?.()?.ended).toBe('lose');
  }, 900_000);

  it('the opening pulls the player out: the optional scout goal opens at 0:15 and completes when any unit stands in the overpass ring', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    expect(objectiveStates(run)['scout']).toBe('hidden');
    for (let t = 0; t < 16 * 30; t++) run.host.stepOnce();
    expect(objectiveStates(run)['scout']).toBe('active');
    const levy = owned(run, 1).find((o) => o.template.id === 'u2050.Ram')!;
    run.host.handle({ t: 'command', command: { type: 'move', player: 1, objects: [levy.id], to: { x: 2400, y: 2400 } } });
    let t = 0;
    for (; t < 3 * MINUTE && objectiveStates(run)['scout'] !== 'complete'; t++) run.host.stepOnce();
    process.stderr.write(`[the-line scout] one Ram in the overpass ring at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min)\n`);
    expect(objectiveStates(run)['scout']).toBe('complete');
    expect(objectiveStates(run)['cut']).toBe('active');
  }, 900_000);

  it('first contact: Easy, slot 1 idle: nothing of slot 1 is damaged before 2:00', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < 8 * MINUTE && run.contact.tick === null && finalOver(run) === undefined; t++) run.host.stepOnce();
    process.stderr.write(`[the-line contact easy] first damage to slot 1 at ${run.contact.tick} (${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2)} min), game over ${finalOver(run) !== undefined}\n`);
    expect(run.contact.tick === null || run.contact.tick >= 2 * MINUTE).toBe(true);
  }, 900_000);

  it('save and load: after relay 1 is placed (a later object, on the trigger\'s tick), a checkpoint load and a replay load agree with the live game and carry on the same', async () => {
    const o = { difficulty: 'easy' as const };
    const live = await startMission(ID, o);
    let t = 0;
    for (; t < 10 * MINUTE && !relayUp(live, 'relay1'); t++) { drive(live, t); live.host.stepOnce(); }
    expect(relayUp(live, 'relay1')).toBe(true);
    for (let k = 0; k < 30 * 30; k++, t++) { drive(live, t); live.host.stepOnce(); }
    expect(objectiveStates(live)['cut']).toBe('active');
    expect(finalOver(live)).toBeUndefined();
    const saved = live.host.saveState();
    expect(saved.world).toBe(true);
    expect(saved.checkpoint).not.toBeNull();
    const savedStates = objectiveStates(live);
    const savedTimers = live.world.mission?.()?.timers;
    const savedRelays = relays(live);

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
      expect(relays(r)).toEqual(savedRelays);
      expect(lastMission(r.messages)).toEqual(lastMission(live.messages));
    }

    // carry on 300 ticks: the same orders go to all three
    const worlds: Run[] = [live, byState, byReplay];
    for (let k = 0; k < 300; k++, t++) worlds.forEach((w) => { drive(w, t); w.host.stepOnce(); });
    const seen = worlds.map((w) => [w.world.tick, w.world.hash(), w.world.controllersHash(), JSON.stringify(lastMission(w.messages))]);
    process.stderr.write(`[the-line save/load] saved at tick ${saved.tick} with relays ${savedRelays.join(',')}, carried on to ${live.world.tick}\n`);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  }, 900_000);
});
