// Mission 2.5 "Contagion" (content/campaign/act2/contagion.json): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act2/contagion.json', import.meta.url), 'utf8')) as MissionDoc;

describe('contagion (mission 2.5)', () => {
  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(2011467515);
    expect(compileMission(d, 'normal').hash).toBe(3495284192);
    expect(compileMission(d, 'hard').hash).toBe(783314041);
  });

  it('is Act 2, after the three missions before it, on Coldwater, with the Null Directive AI at start 4 and a Haskett script ally on team 1', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'contagion', number: '2.5', act: 2, after: ['rail-ghosts', 'burned-out', 'turbine-hall'], map: { core: 'coldwater' } });
    expect(d.players.find((p) => p.slot === 2)).toMatchObject({ kind: 'ai', faction: 'null-directive', start: 4 });
    expect(d.players.find((p) => p.slot === 3)).toMatchObject({ kind: 'script', faction: 'fray', team: 1 });
  });

  it('wins when the Null Directive Core is gone, and says the closing line that differs when the cell fell', () => {
    const d = doc();
    const wins = d.triggers.filter((t) => t.do.some((a) => a.type === 'end' && a.result === 'win'));
    expect(wins.map((t) => t.id).sort()).toEqual(['won', 'wonCellLost']);
    for (const t of wins) expect(t.when).toContainEqual({ type: 'not', of: { type: 'owns', player: 2, template: 'u2050.Core', count: 1 } });
    expect(wins.find((t) => t.id === 'wonCellLost')?.when).toContainEqual({ type: 'objective', id: 'cell', is: 'failed' });
  });

  it('marks the Core for the player (Kaiya, 2026-12-21): its guard area is a shown ring, and a ping and a line come 45 s after the Hailstorm is owned', () => {
    const d = doc();
    expect(d.areas.find((a) => a.id === 'coreGuard')).toMatchObject({ circle: [3000, 5200, 110], shown: true });
    const mark = d.triggers.find((t) => t.id === 'coreMark');
    expect(mark?.when).toEqual([{ type: 'timerDone', timer: 'cellStrike' }]);
    expect(mark?.do).toEqual([{ type: 'pingStanding', team: 'coreGuard' }, { type: 'say', line: 'coreMarked' }]);
  });
});
