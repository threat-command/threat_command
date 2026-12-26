// Mission F "Restore" (content/campaign/act5/restore.json), headless on the page's start path: a win on Easy and Normal for each of the three sides (the autopilot plus the driver in
// restoreDriver.ts), the Hard idle run for each side, and the first six minutes of an idle Easy game (nothing of slot 1 damaged before 6:00). The allies are slots 2 and 3, on slot 1's
// team, so a win names all three. On tests/slow-tests.txt by its glob.
import { describe, expect, it } from 'vitest';
import { gameOverOf, lastMission, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, finalOver, objectiveStates, owned } from './missionDriver';
import { ID, driveRestore } from './restoreDriver';

type Side = 'argent' | 'kiln' | 'fray';
/** Each side's general (the picked faction's own: the mission takes a general of the side, not the default). */
const GENERAL: Record<Side, string> = { argent: 'hardlight', kiln: 'ironclad', fray: 'ghost-cell' };
const SIDES: Side[] = ['argent', 'kiln', 'fray'];
/** The person and the two allies (slots 2 and 3, team 1, whichever two sides they are). */
const WINNERS = [1, 2, 3];

function play(run: Run, limit: number, drive: boolean): void {
  for (let t = 0; t < limit && finalOver(run) === undefined; t++) {
    if (drive) driveRestore(run, t);
    run.host.stepOnce();
  }
}

const coreStanding = (run: Run): boolean => owned(run, 5).some((o) => o.template.id === 'u2050.Core');
/** A unit only the side has in its starting group: the pick reached the game (the person is that faction from the first tick). */
const STARTER: Record<Side, string> = { argent: 'u2050.Lancer', kiln: 'u2050.Levy', fray: 'u2050.Jack' };

describe('Restore (mission F) headless', () => {
  for (const side of SIDES) {
    for (const difficulty of ['easy', 'normal'] as const) {
      it(`win: ${side}, ${difficulty}: slot 1 under the autopilot and the driver breaks the core inside 25 game minutes; both allies are named winners with it`, async () => {
        const run = await startMission(ID, { difficulty, side, general: GENERAL[side], autopilot: true });
        expect(owned(run, 1).map((o) => o.template.id)).toContain(STARTER[side]);
        const limit = 25 * MINUTE;
        play(run, limit, true);
        const over = finalOver(run);
        process.stderr.write(`[restore win ${side} ${difficulty}] ended at ${(run.world.tick / MINUTE).toFixed(2)} min; winners ${JSON.stringify(over?.winners)}; objectives ${JSON.stringify(objectiveStates(run))}\n`);
        expect(over).toMatchObject({ over: true, cause: 'mission' });
        expect(over?.winners).toEqual(WINNERS);
        expect(run.world.tick).toBeLessThanOrEqual(limit);
        expect(objectiveStates(run)['restore']).toBe('complete');
        expect(coreStanding(run)).toBe(false);
        expect(run.world.mission?.()?.ended).toBe('win');
        expect(lastMission(run.messages)?.ended).toBe('win');
        expect(gameOverOf(run.messages)?.winners).toEqual(WINNERS);
      }, 900_000);
    }
  }

  it('allies: on Easy the person gets the Easy help and neither ally does; the allies are their own sides, building and fighting', async () => {
    const run = await startMission(ID, { difficulty: 'easy', side: 'argent', general: GENERAL.argent });
    // the world's player table is by player number (0 is nobody)
    expect(run.world.players[1]?.assist).not.toBeNull();
    expect(run.world.players[2]?.assist).toBeNull();
    expect(run.world.players[3]?.assist).toBeNull();
    for (let t = 0; t < 3 * MINUTE; t++) run.host.stepOnce();
    for (const p of [2, 3]) {
      expect(owned(run, p).some((o) => o.template.kinds.includes('structure'))).toBe(true);
      expect(owned(run, p).some((o) => !o.template.kinds.includes('structure'))).toBe(true);
    }
  }, 900_000);

  for (const side of SIDES) {
    it(`loss: Hard, slot 1 idle, ${side}: the idle base falls to the machines before the core seal (the lock at 26:00 is not reached); the mission ends lost and the machines win`, async () => {
      const run = await startMission(ID, { difficulty: 'hard', side, general: GENERAL[side] });
      play(run, 27 * MINUTE, false);
      const over = finalOver(run);
      process.stderr.write(`[restore hard idle ${side}] ended at ${(run.world.tick / MINUTE).toFixed(2)} min; winners ${JSON.stringify(over?.winners)}; slot 1 structures ${owned(run, 1).filter((o) => o.template.kinds.includes('structure')).length}\n`);
      expect(over).toMatchObject({ over: true, cause: 'mission' });
      expect(over?.winners).toEqual([4]);
      expect(run.world.mission?.()?.ended).toBe('lose');
      expect(lastMission(run.messages)?.ended).toBe('lose');
    }, 900_000);
  }

  it('first minutes: Easy, slot 1 idle: nothing of slot 1 is damaged before 6:00', async () => {
    const run = await startMission(ID, { difficulty: 'easy', side: 'kiln', general: GENERAL.kiln });
    for (let t = 0; t < 6 * MINUTE && run.contact.tick === null; t++) run.host.stepOnce();
    process.stderr.write(`[restore contact easy idle] first damage to slot 1 at ${run.contact.tick === null ? '-' : (run.contact.tick / MINUTE).toFixed(2)} min\n`);
    expect(run.contact.tick === null || run.contact.tick >= 6 * MINUTE).toBe(true);
  }, 900_000);
});
