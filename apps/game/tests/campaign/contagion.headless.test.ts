// Mission 2.5 "Contagion", headless on the page's start path: a win (the autopilot builds and fights, the driver builds the Hailstorm, presses Contagion on the Core's guard and sends the
// army at the Core through the hole), a loss (Hard, idle: the strike waves take the base), and the first minutes of an idle Easy game (S3). On tests/slow-tests.txt by its glob.
import { describe, expect, it } from 'vitest';
import { lastMission, startMission } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned } from './missionDriver';
import { ID, coreOf, driveArmy, pressContagion, tryBuildHailstorm } from './contagionDriver';

describe('Contagion headless', () => {
  it('win: Easy, the autopilot plus the driver build a Hailstorm, press Contagion on the Core\'s guard, and the army goes in after the press and kills the Core: the mission ends mission-won inside 30 game minutes', async () => {
    const run = await startMission(ID, { difficulty: 'easy', autopilot: true, general: 'wreckers' });
    const limit = 30 * MINUTE;
    const presses: number[] = [];
    let coreDown: number | null = null;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) {
      if (t % 30 === 0) {
        tryBuildHailstorm(run, t / 30);
        if (pressContagion(run)) presses.push(run.world.tick);
      }
      if (t % 60 === 0) driveArmy(run, presses.length > 0);
      run.host.stepOnce();
      if (coreDown === null && coreOf(run.world) === undefined) coreDown = run.world.tick;
    }
    const over = finalOver(run);
    process.stderr.write(`[contagion win] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), core down at ${coreDown}, presses at ${presses.join(',')}, objectives ${JSON.stringify(objectiveStates(run))}\n`);
    expect(presses.length, 'the Contagion was pressed on the Core').toBeGreaterThan(0);
    expect(coreDown, 'the Core fell').not.toBeNull();
    expect(over).toMatchObject({ over: true, winners: [1], cause: 'mission' });
    expect(run.world.tick).toBeLessThanOrEqual(limit);
    expect(objectiveStates(run)).toMatchObject({ core: 'complete' });
    expect(run.world.mission?.()?.ended).toBe('win');
    expect(lastMission(run.messages)?.ended).toBe('win');
  }, 1_800_000);

  it('no Contagion: Easy, the army attack-moves the Core at 3:00 without pressing Contagion, and the guard holds it: at 10:00 the Core still stands and the mission is not won', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    const cutoff = 10 * MINUTE;
    for (let t = 0; t < cutoff && finalOver(run) === undefined; t++) {
      if (t >= 3 * MINUTE && t % 60 === 0) driveArmy(run, true);
      run.host.stepOnce();
    }
    const over = finalOver(run);
    const guard = owned(run, 4).filter((o) => o.template.kinds.includes('machine')).length;
    process.stderr.write(`[contagion no-contagion] at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min): core ${coreOf(run.world) ? 'standing' : 'down'}, guard machines alive ${guard}, fray army ${owned(run, 1).filter((o) => !o.template.kinds.includes('structure')).length}, over ${JSON.stringify(over ?? null)}\n`);
    expect(coreOf(run.world), 'the Core is still standing at the cutoff').toBeDefined();
    expect(over?.winners ?? [], 'the army does not win without the Contagion').not.toContain(1);
  }, 900_000);

  it('loss: Hard, slot 1 idle: the strike waves take the base and the mission ends lost', async () => {
    const run = await startMission(ID, { difficulty: 'hard' });
    const limit = 30 * MINUTE;
    for (let t = 0; t < limit && finalOver(run) === undefined; t++) run.host.stepOnce();
    const units = (owner: number) => owned(run, owner).filter((o) => !o.template.kinds.includes('structure')).length;
    process.stderr.write(`[contagion loss] ended at tick ${run.world.tick} (${(run.world.tick / MINUTE).toFixed(2)} min), units alive: null directive AI ${units(2)}, strike waves (script) ${units(4)}\n`);
    const over = finalOver(run);
    expect(over).toMatchObject({ over: true, cause: 'mission' });
    expect(over!.winners).not.toContain(1);
    expect(owned(run, 1).some((o) => o.template.id === 'u2050.Hideout')).toBe(false);
    expect(objectiveStates(run)['core']).not.toBe('complete');
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lastMission(run.messages)?.ended).toBe('lose');
  }, 1_800_000);

  it('first contact: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00', async () => {
    const run = await startMission(ID, { difficulty: 'easy' });
    for (let t = 0; t < 12 * MINUTE && run.contact.tick === null; t++) run.host.stepOnce();
    process.stderr.write(`[contagion contact easy] first damage to slot 1 at ${run.contact.tick} (${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2)} min)\n`);
    expect(run.contact.tick).not.toBeNull();
    expect(run.contact.tick!).toBeGreaterThanOrEqual(6 * MINUTE);
  }, 900_000);
});
