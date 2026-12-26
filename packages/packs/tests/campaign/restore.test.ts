// Mission F "Restore" (content/campaign/act5/restore.json): its compiled hash on each side and difficulty, pinned (nine: three sides by three difficulties), and the shape the
// headless test, the probes and the side pick rely on. The map, spacing and words checks run in `npm run mission -- validate` and `npm run content -- check`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act5/restore.json', import.meta.url), 'utf8')) as MissionDoc;
/** Each side's general, as the headless test and the board pass it. */
const GENERAL = { argent: 'hardlight', kiln: 'ironclad', fray: 'ghost-cell' } as const;

describe('restore (mission F)', () => {
  it('pins its compiled hash on each side and difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy', GENERAL.argent, 'argent').hash).toBe(2347635524);
    expect(compileMission(d, 'normal', GENERAL.argent, 'argent').hash).toBe(797395645);
    expect(compileMission(d, 'hard', GENERAL.argent, 'argent').hash).toBe(3398837557);
    expect(compileMission(d, 'easy', GENERAL.kiln, 'kiln').hash).toBe(32299808);
    expect(compileMission(d, 'normal', GENERAL.kiln, 'kiln').hash).toBe(3781844841);
    expect(compileMission(d, 'hard', GENERAL.kiln, 'kiln').hash).toBe(1238167755);
    expect(compileMission(d, 'easy', GENERAL.fray, 'fray').hash).toBe(2983692363);
    expect(compileMission(d, 'normal', GENERAL.fray, 'fray').hash).toBe(3345437070);
    expect(compileMission(d, 'hard', GENERAL.fray, 'fray').hash).toBe(356709015);
  });

  it('is the finale: act 5, on Coldwater, picked from three sides', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'restore', number: 'F', act: 5, words: 'restore', map: { core: 'coldwater' }, sides: ['argent', 'kiln', 'fray'], after: ['hold-the-load'] });
  });

  it('gives the person the picked side, and the two other sides as allies on the person\'s team, with the Null Directive machines against them', () => {
    const d = doc();
    const slots = (side: 'argent' | 'kiln' | 'fray') => compileMission(d, 'easy', GENERAL[side], side).players
      .filter((p) => p.kind !== 'script').map((p) => [p.slot, p.faction, p.team]);
    expect(slots('argent')).toEqual([[1, 'argent', 1], [2, 'kiln', 1], [3, 'fray', 1], [4, 'null-directive', 2]]);
    expect(slots('kiln')).toEqual([[1, 'kiln', 1], [2, 'argent', 1], [3, 'fray', 1], [4, 'null-directive', 2]]);
    expect(slots('fray')).toEqual([[1, 'fray', 1], [2, 'argent', 1], [3, 'kiln', 1], [4, 'null-directive', 2]]);
  });

  it('wins when the core falls, and loses when slot 1 is defeated or the core seal runs out', () => {
    const d = doc();
    const won = d.triggers.find((t) => t.do.some((a) => a.type === 'end' && a.result === 'win'));
    expect(won?.when).toEqual([{ type: 'teamDestroyed', team: 'core' }]);
    expect(d.triggers.find((t) => t.id === 'lost')?.when).toEqual([{ type: 'playerDefeated', player: 1 }]);
    expect(d.triggers.find((t) => t.id === 'lockOut')?.when).toEqual([{ type: 'timerDone', timer: 'lock' }]);
    expect(d.timers).toEqual([{ id: 'lock', shown: true }, { id: 'shed', shown: true }]);
  });
});
